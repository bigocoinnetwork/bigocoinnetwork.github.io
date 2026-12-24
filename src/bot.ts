import { SUITS, type Card } from "./cards";
import { canTouch, type Action, type PlayerView } from "./game";
import { extendMeld, handPoints, meldPoints, resolveMeld, swapJoker, type Ruleset } from "./rules";

const keyOf = (c: Card) => (c.joker ? "J" : `${c.suit}-${c.rank}`);

type Candidate = { keys: string[]; points: number };
export type Plan = { groups: string[][]; points: number; used: number };

/** Every small meld the cards could form. Longer runs are covered by joining runs of three to five. */
function candidates(cards: Card[], rules: Ruleset): Candidate[] {
  const byKey = new Map(cards.map((c) => [keyOf(c), c]));
  const jokers = cards.filter((c) => c.joker);
  const found = new Map<string, Candidate>();
  const consider = (slots: string[]) => {
    const have = slots.filter((k) => byKey.has(k));
    if (slots.length - have.length > jokers.length) return;
    const group = [...have.map((k) => byKey.get(k)!), ...jokers.slice(0, slots.length - have.length)];
    const meld = resolveMeld(group, rules);
    if (!meld) return;
    const keys = group.map(keyOf).sort();
    found.set(keys.join(), { keys, points: meldPoints(meld, rules) });
  };
  for (const suit of SUITS) {
    for (let len = 3; len <= 5; len++) {
      for (let start = 1; start + len - 1 <= 14; start++) {
        consider(Array.from({ length: len }, (_, i) => `${suit}-${start + i === 14 ? 1 : start + i}`));
      }
    }
  }
  for (let rank = 1; rank <= 13; rank++) {
    const all = SUITS.map((s) => `${s}-${rank}`);
    consider(all);
    for (const omit of all) consider(all.filter((k) => k !== omit));
  }
  return [...found.values()];
}

function solve(cards: Card[], rules: Ruleset, mustUse?: Card): Plan {
  const options = candidates(cards, rules);
  const counts = new Map<string, number>();
  for (const c of cards) counts.set(keyOf(c), (counts.get(keyOf(c)) ?? 0) + 1);
  const order = [...counts.keys()].sort((a, b) => (a === "J" ? 1 : b === "J" ? -1 : a < b ? -1 : 1));
  if (mustUse) { order.splice(order.indexOf(keyOf(mustUse)), 1); order.unshift(keyOf(mustUse)); }
  type Best = { score: number; picks: Candidate[] };
  const memo = new Map<string, Best>();
  // Points first; laying more cards breaks ties.
  const search = (at: number, forced: boolean): Best => {
    while (at < order.length && !counts.get(order[at]!)) at++;
    if (at >= order.length) return { score: 0, picks: [] };
    const state = `${at}|${order.map((k) => counts.get(k)).join("")}`;
    const known = forced ? undefined : memo.get(state);
    if (known) return known;
    const key = order[at]!;
    let best: Best = { score: forced ? -Infinity : 0, picks: [] };
    for (const option of options) {
      if (!option.keys.includes(key)) continue;
      const need = new Map<string, number>();
      for (const k of option.keys) need.set(k, (need.get(k) ?? 0) + 1);
      if ([...need].some(([k, n]) => (counts.get(k) ?? 0) < n)) continue;
      for (const [k, n] of need) counts.set(k, counts.get(k)! - n);
      const rest = search(at, false);
      for (const [k, n] of need) counts.set(k, counts.get(k)! + n);
      const score = option.points + option.keys.length * 0.01 + rest.score;
      if (score > best.score) best = { score, picks: [option, ...rest.picks] };
    }
    if (!forced) {
      const count = counts.get(key)!;
      counts.set(key, 0);
      const skip = search(at + 1, false);
      counts.set(key, count);
      if (skip.score > best.score) best = skip;
      memo.set(state, best);
    }
    return best;
  };
  const { picks, score } = search(0, !!mustUse);
  if (score === -Infinity) return { groups: [], points: 0, used: 0 };
  const pool = [...cards];
  const groups = picks.map((p) => p.keys.map((k) => pool.splice(pool.findIndex((c) => keyOf(c) === k), 1)[0]!.id));
  // Two copies can share a key; make sure the exact required card is the one laid down.
  if (mustUse && !groups.flat().includes(mustUse.id)) {
    for (const g of groups) {
      const i = g.findIndex((id) => keyOf(cards.find((c) => c.id === id)!) === keyOf(mustUse));
      if (i >= 0) { g[i] = mustUse.id; break; }
    }
  }
  return { groups, points: picks.reduce((n, p) => n + p.points, 0), used: groups.flat().length };
}

/** The best laydown from a hand that still leaves a legal discard. */
export function bestPlan(hand: Card[], rules: Ruleset, opts: { mustUse?: Card; notDiscardable?: string } = {}): Plan {
  const plan = solve(hand, rules, opts.mustUse);
  const used = new Set(plan.groups.flat());
  if (hand.some((c) => !used.has(c.id) && c.id !== opts.notDiscardable)) return plan;
  let best: Plan = { groups: [], points: 0, used: 0 };
  for (const keep of hand) {
    if (keep.id === opts.mustUse?.id || keep.id === opts.notDiscardable) continue;
    const next = solve(hand.filter((c) => c !== keep), rules, opts.mustUse);
    if (next.points > best.points) best = next;
  }
  return best;
}

/** One legal action for the player to move. Works only from what that player can see. */
export function chooseAction(view: PlayerView): Action {
  const { rules, hand, turn } = view;
  const me = view.players.find((p) => p.id === view.me)!;
  const top = view.discard.at(-1);

  if (view.phase === "draw") {
    if (!top || turn.discardRefused || (!me.opened && !rules.pickupBeforeOpening)) return { type: "drawStock" };
    const withTop = bestPlan([...hand, top], rules, { mustUse: top, notDiscardable: rules.noReturnDiscard ? top.id : undefined });
    if (!me.opened) return { type: withTop.points >= rules.openingPoints ? "takeDiscard" : "drawStock" };
    const fitsTable = hand.length > 1 && view.melds.some((m) => canTouch(view, me, m) && extendMeld(m, top, rules));
    return { type: fitsTable || withTop.points > bestPlan(hand, rules).points ? "takeDiscard" : "drawStock" };
  }

  const locked = rules.noReturnDiscard && turn.from === "discard" ? turn.drawnId : undefined;
  const mustUse = hand.find((c) => c.id === turn.mustUseId);
  const plan = bestPlan(hand, rules, { mustUse, notDiscardable: locked });
  if (!me.opened) {
    if (plan.points >= rules.openingPoints) return { type: "meld", groups: plan.groups };
    if (mustUse) return { type: "returnDiscard" };
  } else {
    if (plan.groups.length) return { type: "meld", groups: plan.groups };
    for (const meld of view.melds) {
      const card = hand.find((c) => swapJoker(meld, c, rules));
      if (card) return { type: "swapJoker", cardId: card.id, meldId: meld.id };
    }
    for (const card of [...hand].sort((a, b) => handPoints([b], rules) - handPoints([a], rules))) {
      if (!hand.some((c) => c !== card && c.id !== locked)) continue;
      const meld = view.melds.find((m) => canTouch(view, me, m) && extendMeld(m, card, rules));
      if (meld) return { type: "layoff", cardId: card.id, meldId: meld.id };
    }
  }
  return { type: "discard", cardId: chooseDiscard(hand, rules, plan, locked).id };
}

export function chooseDiscard(hand: Card[], rules: Ruleset, plan: Plan, locked?: string): Card {
  const inPlan = new Set(plan.groups.flat());
  const usefulness = (card: Card): number => {
    if (card.joker) return 1000;
    let value = inPlan.has(card.id) ? 100 : 0;
    const seen = new Set<string>();
    for (const other of hand) {
      if (other === card || other.joker || seen.has(keyOf(other)) || keyOf(other) === keyOf(card)) continue;
      seen.add(keyOf(other));
      if (other.rank === card.rank) value += 6;
      else if (other.suit === card.suit) {
        const gap = Math.min(Math.abs(other.rank! - card.rank!), Math.abs((other.rank === 1 ? 14 : other.rank!) - (card.rank === 1 ? 14 : card.rank!)));
        if (gap <= 2) value += gap === 1 ? 7 : 4;
      }
    }
    return value - handPoints([card], rules) * 0.3;
  };
  return hand.filter((c) => c.id !== locked).reduce((a, b) => (usefulness(b) < usefulness(a) ? b : a));
}

/** Card ids grouped the way a player would hold them: melds first, the rest by suit. */
export function arrange(hand: Card[], rules: Ruleset): string[] {
  const melded = solve(hand, rules).groups.flatMap((ids) => resolveMeld(ids.map((id) => hand.find((c) => c.id === id)!), rules)!.slots.map((s) => s.card.id));
  return [...melded, ...sortHand(hand, "suit").filter((c) => !melded.includes(c.id)).map((c) => c.id)];
}
const SUIT_ORDER = { clubs: 0, diamonds: 1, spades: 2, hearts: 3 };
export function sortHand(hand: Card[], by: "suit" | "rank"): Card[] {
  const value = (c: Card) => c.joker ? 9999 : by === "suit" ? SUIT_ORDER[c.suit!] * 20 + c.rank! : c.rank! * 20 + SUIT_ORDER[c.suit!];
  return [...hand].sort((a, b) => value(a) - value(b));
}
