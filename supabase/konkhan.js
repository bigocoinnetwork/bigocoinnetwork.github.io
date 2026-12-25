// src/cards.ts
var SUITS = ["clubs", "diamonds", "hearts", "spades"];
function createDeck() {
  const cards = [];
  for (const deck of [0, 1]) {
    for (const suit of SUITS) {
      for (let rank = 1; rank <= 13; rank++) cards.push({ id: `${deck}-${suit}-${rank}`, deck, suit, rank });
    }
  }
  cards.push({ id: "joker-0", deck: 0, joker: true }, { id: "joker-1", deck: 1, joker: true });
  return cards;
}
function shuffle(items, random2) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random2() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 1831565813 >>> 0;
    let t = a;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// src/rules.ts
var CLASSIC = {
  name: "Classic",
  openingPoints: 51,
  aceHighPoints: 10,
  aceLowPoints: 10,
  aceLowRun: true,
  aceHighRun: true,
  pickupBeforeOpening: true,
  noReturnDiscard: true,
  layoffOnAnyPlayer: true,
  jokerSwap: true,
  burnFourCardSet: true,
  jokerPenalty: 25,
  unopenedPenalty: null,
  winnerBonus: -25,
  dealCount: 14
};
var FAMILY_BASELINE = { ...CLASSIC, name: "Family baseline", burnFourCardSet: false, unopenedPenalty: 100 };
function slotPoints(rank, rules) {
  if (rank === 1) return rules.aceLowPoints;
  if (rank === 14) return rules.aceHighPoints;
  return Math.min(rank, 10);
}
var meldPoints = (meld, rules) => meld.slots.reduce((sum, s) => sum + slotPoints(s.rank, rules), 0);
var handPoints = (hand, rules) => hand.reduce((sum, c) => sum + (c.joker ? rules.jokerPenalty : slotPoints(c.rank === 1 ? 14 : c.rank, rules)), 0);
function resolveMeld(cards, rules) {
  const naturals = cards.filter((c) => !c.joker);
  const jokers = cards.filter((c) => c.joker);
  if (cards.length < 3 || naturals.length <= jokers.length) return null;
  if (new Set(cards.map((c) => c.id)).size !== cards.length) return null;
  const suits = new Set(naturals.map((c) => c.suit));
  if (new Set(naturals.map((c) => c.rank)).size === 1) {
    if (cards.length > 4 || suits.size !== naturals.length) return null;
    const rank = naturals[0].rank === 1 ? 14 : naturals[0].rank;
    const free = SUITS.filter((s) => !suits.has(s));
    const slots = naturals.map((card) => ({ card, suit: card.suit, rank }));
    jokers.forEach((card, i) => slots.push({ card, suit: free[i], rank }));
    return { kind: "set", slots };
  }
  if (suits.size !== 1 || cards.length > 13) return null;
  const suit = naturals[0].suit;
  let best = null;
  const first = rules.aceLowRun ? 1 : 2;
  const last = rules.aceHighRun ? 14 : 13;
  for (let start2 = first; start2 + cards.length - 1 <= last; start2++) {
    const spare = [...jokers];
    const slots = [];
    for (let rank = start2; rank < start2 + cards.length; rank++) {
      const card = naturals.find((c) => c.rank === (rank === 14 ? 1 : rank)) ?? spare.shift();
      if (!card) break;
      slots.push({ card, suit, rank });
    }
    if (slots.length !== cards.length || new Set(slots.map((s) => s.card.id)).size !== cards.length) continue;
    const meld = { kind: "run", slots };
    if (!best || meldPoints(meld, rules) > meldPoints(best, rules)) best = meld;
  }
  return best;
}
function extendMeld(meld, card, rules) {
  const naturals = meld.slots.filter((s) => !s.card.joker).length + (card.joker ? 0 : 1);
  if (naturals <= meld.slots.length + 1 - naturals) return null;
  if (meld.kind === "set") {
    const resolved = resolveMeld([...meld.slots.map((s) => s.card), card], rules);
    return resolved?.kind === "set" ? { ...meld, slots: resolved.slots } : null;
  }
  if (meld.slots.length >= 13) return null;
  const { suit, rank: low } = meld.slots[0];
  const high = meld.slots.at(-1).rank;
  const canHigh = high < (rules.aceHighRun ? 14 : 13);
  const canLow = low > (rules.aceLowRun ? 1 : 2);
  const fits = (rank) => card.joker || card.suit === suit && card.rank === (rank === 14 ? 1 : rank);
  if (canHigh && fits(high + 1)) return { ...meld, slots: [...meld.slots, { card, suit, rank: high + 1 }] };
  if (canLow && fits(low - 1)) return { ...meld, slots: [{ card, suit, rank: low - 1 }, ...meld.slots] };
  return null;
}
function swapJoker(meld, card, rules) {
  if (!rules.jokerSwap || card.joker) return null;
  for (const [i, slot] of meld.slots.entries()) {
    if (!slot.card.joker) continue;
    const rankFits = card.rank === (slot.rank === 14 ? 1 : slot.rank);
    const suitFits = meld.kind === "run" ? card.suit === slot.suit : !meld.slots.some((s) => !s.card.joker && s.suit === card.suit);
    if (!rankFits || !suitFits) continue;
    const slots = meld.slots.with(i, { card, suit: card.suit, rank: slot.rank });
    return { meld: { ...meld, slots }, joker: slot.card };
  }
  return null;
}
var isBurned = (meld, rules) => rules.burnFourCardSet && meld.kind === "set" && meld.slots.length === 4 && meld.slots.every((s) => !s.card.joker);

// src/game.ts
var RuleError = class extends Error {
};
function fail(message) {
  throw new RuleError(message);
}
function createGame({ names, rules = CLASSIC, teams = false, rounds = 6, seed }) {
  if (names.length < 2 || names.length > 4) fail("Kon Khan supports 2\u20134 players.");
  if (teams && names.length !== 4) fail("Team play needs four players.");
  return deal({
    players: names.map((name, i) => ({ id: `p${i + 1}`, name, hand: [], opened: false, total: 0, team: teams ? i % 2 : i })),
    teams,
    rules,
    rounds,
    round: 1,
    starter: 0,
    current: 0,
    phase: "play",
    stock: [],
    discard: [],
    melds: [],
    turn: {},
    results: [],
    log: [],
    seed,
    nextMeldId: 1
  });
}
function deal(state) {
  const deck = shuffle(createDeck(), nextRandom(state));
  for (const p of state.players) {
    p.hand = deck.splice(-state.rules.dealCount);
    p.opened = false;
  }
  state.players[state.starter].hand.push(deck.pop());
  return Object.assign(state, { stock: deck, discard: [], melds: [], turn: {}, log: [], current: state.starter, phase: "play" });
}
function nextRandom(state) {
  if (state.seed === "secure") return () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
  const random2 = seededRandom(state.seed);
  state.seed = Math.floor(random2() * 4294967296);
  return random2;
}
function startNextRound(state) {
  if (state.phase !== "roundEnd") fail("The round is still being played.");
  const next = structuredClone(state);
  next.round++;
  next.starter = (next.starter + 1) % next.players.length;
  return deal(next);
}
function applyAction(state, playerId2, action) {
  if (state.phase === "roundEnd" || state.phase === "matchEnd") fail("The round has finished.");
  if (state.players[state.current]?.id !== playerId2) fail("It is not your turn.");
  const s = structuredClone(state);
  const player = s.players[s.current];
  const log = (type, extra = {}) => {
    s.log.push({ round: s.round, playerId: playerId2, type, ...extra });
  };
  if (action.type === "drawStock" || action.type === "takeDiscard") {
    if (s.phase !== "draw") fail("You have already drawn.");
  } else if (s.phase !== "play") fail("Draw a card first.");
  switch (action.type) {
    case "drawStock": {
      if (!s.stock.length) recycle(s);
      const card = s.stock.pop();
      if (!card) {
        log("blocked");
        return finishRound(s);
      }
      player.hand.push(card);
      s.turn = { drawnId: card.id, from: "stock" };
      s.phase = "play";
      log("stock");
      return s;
    }
    case "takeDiscard": {
      const card = s.discard.at(-1) ?? fail("The discard pile is empty.");
      if (s.turn.discardRefused) fail("You returned that card. Draw from the stock.");
      if (!player.opened && !s.rules.pickupBeforeOpening) fail("You can take a discard only after opening.");
      s.discard.pop();
      player.hand.push(card);
      s.turn = { drawnId: card.id, from: "discard", ...player.opened ? {} : { mustUseId: card.id } };
      s.phase = "play";
      log("take", { card });
      return s;
    }
    case "returnDiscard": {
      if (!s.turn.mustUseId) fail("There is no card to return.");
      const card = takeFromHand(player, s.turn.mustUseId);
      s.discard.push(card);
      s.turn = { discardRefused: true };
      s.phase = "draw";
      log("return", { card });
      return s;
    }
    case "meld": {
      if (!action.groups.length) fail("Choose cards to lay down.");
      const melds = action.groups.map((ids) => resolveMeld(ids.map((id) => takeFromHand(player, id)), s.rules) ?? fail("Those cards do not form a valid set or run."));
      const points = melds.reduce((sum, m) => sum + meldPoints(m, s.rules), 0);
      if (!player.opened) {
        if (points < s.rules.openingPoints) fail(`Your first laydown needs ${s.rules.openingPoints} points. This one has ${points}.`);
        if (s.turn.mustUseId && !action.groups.flat().includes(s.turn.mustUseId)) fail("Your opening must use the card you took from the discard pile.");
      }
      requireDiscardLeft(s, player);
      log(player.opened ? "meld" : "open", { points });
      player.opened = true;
      delete s.turn.mustUseId;
      for (const m of melds) placeMeld(s, { ...m, id: `m${s.nextMeldId++}`, owner: playerId2 }, log);
      return s;
    }
    case "layoff": {
      const { index, meld } = findMeld(s, action.meldId);
      if (!player.opened) fail("Open before adding to melds on the table.");
      if (!canTouch(s, player, meld)) fail("In these rules you can add only to your own side's melds.");
      const card = takeFromHand(player, action.cardId);
      const extended = extendMeld(meld, card, s.rules) ?? fail("That card does not fit there.");
      requireDiscardLeft(s, player);
      s.melds.splice(index, 1);
      log("layoff", { card });
      placeMeld(s, extended, log, index);
      return s;
    }
    case "swapJoker": {
      const { index, meld } = findMeld(s, action.meldId);
      if (!player.opened) fail("Open before taking a joker.");
      const card = takeFromHand(player, action.cardId);
      const swapped = swapJoker(meld, card, s.rules) ?? fail("That card does not replace a joker there.");
      player.hand.push(swapped.joker);
      s.melds.splice(index, 1);
      log("swap", { card });
      placeMeld(s, swapped.meld, log, index);
      return s;
    }
    case "discard": {
      if (s.turn.mustUseId) fail("Open with the card you took, or return it and draw from the stock.");
      if (isReturn(s, action.cardId)) fail("You cannot discard the card you just took from the pile.");
      const card = takeFromHand(player, action.cardId);
      s.discard.push(card);
      log("discard", { card });
      if (!player.hand.length) {
        log("win");
        return finishRound(s, playerId2);
      }
      s.current = (s.current + 1) % s.players.length;
      s.phase = "draw";
      s.turn = {};
      return s;
    }
  }
}
var canTouch = (s, player, meld) => s.rules.layoffOnAnyPlayer || s.players.find((p) => p.id === meld.owner)?.team === player.team;
var isReturn = (s, cardId) => s.rules.noReturnDiscard && s.turn.from === "discard" && s.turn.drawnId === cardId;
function takeFromHand(player, cardId) {
  const i = player.hand.findIndex((c) => c.id === cardId);
  if (i < 0) fail("That card is not in your hand.");
  return player.hand.splice(i, 1)[0];
}
function findMeld(s, id) {
  const index = s.melds.findIndex((m) => m.id === id);
  return { index, meld: s.melds[index] ?? fail("That meld is no longer on the table.") };
}
function requireDiscardLeft(s, player) {
  if (!player.hand.some((c) => !isReturn(s, c.id))) fail("Keep one card to discard.");
}
function placeMeld(s, meld, log, index = s.melds.length) {
  if (!isBurned(meld, s.rules)) {
    s.melds.splice(index, 0, meld);
    return;
  }
  s.discard.unshift(...meld.slots.map((x) => x.card));
  log("burn");
}
function recycle(s) {
  const top = s.discard.pop();
  s.stock = shuffle(s.discard, nextRandom(s));
  s.discard = top ? [top] : [];
}
function finishRound(s, winnerId) {
  const points = {};
  for (const p of s.players) {
    points[p.id] = p.id === winnerId ? s.rules.winnerBonus : !p.opened && s.rules.unopenedPenalty !== null ? s.rules.unopenedPenalty : handPoints(p.hand, s.rules);
    p.total += points[p.id];
  }
  s.results.push({ round: s.round, winnerId, points });
  s.turn = {};
  s.phase = s.round >= s.rounds ? "matchEnd" : "roundEnd";
  return s;
}
function viewFor(state, playerId2) {
  const { players, stock, seed: _seed, ...open } = state;
  const me = players.find((p) => p.id === playerId2) ?? fail("Unknown player.");
  return {
    ...open,
    me: playerId2,
    hand: me.hand,
    stockCount: stock.length,
    // Buried discards are hidden too; only the top card matters.
    discard: state.discard.slice(-1),
    turn: players[state.current]?.id === playerId2 ? state.turn : {},
    players: players.map(({ hand, ...p }) => ({ ...p, count: hand.length }))
  };
}

// src/online/protocol.ts
var IDLE_MS = 45e3;
var CODE_LETTERS = "ACDEFGHJKMNPQRTUVWXY34679";
var CODE_LENGTH = 6;
var cleanCode = (text) => [...text.toUpperCase()].filter((c) => CODE_LETTERS.includes(c)).join("").slice(0, CODE_LENGTH);

// src/bot.ts
var keyOf = (c) => c.joker ? "J" : `${c.suit}-${c.rank}`;
function candidates(cards, rules) {
  const byKey = new Map(cards.map((c) => [keyOf(c), c]));
  const jokers = cards.filter((c) => c.joker);
  const found = /* @__PURE__ */ new Map();
  const consider = (slots) => {
    const have = slots.filter((k) => byKey.has(k));
    if (slots.length - have.length > jokers.length) return;
    const group = [...have.map((k) => byKey.get(k)), ...jokers.slice(0, slots.length - have.length)];
    const meld = resolveMeld(group, rules);
    if (!meld) return;
    const keys = group.map(keyOf).sort();
    found.set(keys.join(), { keys, points: meldPoints(meld, rules) });
  };
  for (const suit of SUITS) {
    for (let len = 3; len <= 5; len++) {
      for (let start2 = 1; start2 + len - 1 <= 14; start2++) {
        consider(Array.from({ length: len }, (_, i) => `${suit}-${start2 + i === 14 ? 1 : start2 + i}`));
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
function solve(cards, rules, mustUse) {
  const options = candidates(cards, rules);
  const counts = /* @__PURE__ */ new Map();
  for (const c of cards) counts.set(keyOf(c), (counts.get(keyOf(c)) ?? 0) + 1);
  const order = [...counts.keys()].sort((a, b) => a === "J" ? 1 : b === "J" ? -1 : a < b ? -1 : 1);
  if (mustUse) {
    order.splice(order.indexOf(keyOf(mustUse)), 1);
    order.unshift(keyOf(mustUse));
  }
  const memo = /* @__PURE__ */ new Map();
  const search = (at, forced) => {
    while (at < order.length && !counts.get(order[at])) at++;
    if (at >= order.length) return { score: 0, picks: [] };
    const state = `${at}|${order.map((k) => counts.get(k)).join("")}`;
    const known = forced ? void 0 : memo.get(state);
    if (known) return known;
    const key2 = order[at];
    let best = { score: forced ? -Infinity : 0, picks: [] };
    for (const option of options) {
      if (!option.keys.includes(key2)) continue;
      const need = /* @__PURE__ */ new Map();
      for (const k of option.keys) need.set(k, (need.get(k) ?? 0) + 1);
      if ([...need].some(([k, n]) => (counts.get(k) ?? 0) < n)) continue;
      for (const [k, n] of need) counts.set(k, counts.get(k) - n);
      const rest = search(at, false);
      for (const [k, n] of need) counts.set(k, counts.get(k) + n);
      const score2 = option.points + option.keys.length * 0.01 + rest.score;
      if (score2 > best.score) best = { score: score2, picks: [option, ...rest.picks] };
    }
    if (!forced) {
      const count = counts.get(key2);
      counts.set(key2, 0);
      const skip = search(at + 1, false);
      counts.set(key2, count);
      if (skip.score > best.score) best = skip;
      memo.set(state, best);
    }
    return best;
  };
  const { picks, score } = search(0, !!mustUse);
  if (score === -Infinity) return { groups: [], points: 0, used: 0 };
  const pool = [...cards];
  const groups = picks.map((p) => p.keys.map((k) => pool.splice(pool.findIndex((c) => keyOf(c) === k), 1)[0].id));
  if (mustUse && !groups.flat().includes(mustUse.id)) {
    for (const g of groups) {
      const i = g.findIndex((id) => keyOf(cards.find((c) => c.id === id)) === keyOf(mustUse));
      if (i >= 0) {
        g[i] = mustUse.id;
        break;
      }
    }
  }
  return { groups, points: picks.reduce((n, p) => n + p.points, 0), used: groups.flat().length };
}
function bestPlan(hand, rules, opts = {}) {
  const plan = solve(hand, rules, opts.mustUse);
  const used = new Set(plan.groups.flat());
  if (hand.some((c) => !used.has(c.id) && c.id !== opts.notDiscardable)) return plan;
  let best = { groups: [], points: 0, used: 0 };
  for (const keep of hand) {
    if (keep.id === opts.mustUse?.id || keep.id === opts.notDiscardable) continue;
    const next = solve(hand.filter((c) => c !== keep), rules, opts.mustUse);
    if (next.points > best.points) best = next;
  }
  return best;
}
function chooseAction(view) {
  const { rules, hand, turn } = view;
  const me = view.players.find((p) => p.id === view.me);
  const top = view.discard.at(-1);
  if (view.phase === "draw") {
    if (!top || turn.discardRefused || !me.opened && !rules.pickupBeforeOpening) return { type: "drawStock" };
    const withTop = bestPlan([...hand, top], rules, { mustUse: top, notDiscardable: rules.noReturnDiscard ? top.id : void 0 });
    if (!me.opened) return { type: withTop.points >= rules.openingPoints ? "takeDiscard" : "drawStock" };
    const fitsTable = hand.length > 1 && view.melds.some((m) => canTouch(view, me, m) && extendMeld(m, top, rules));
    return { type: fitsTable || withTop.points > bestPlan(hand, rules).points ? "takeDiscard" : "drawStock" };
  }
  const locked = rules.noReturnDiscard && turn.from === "discard" ? turn.drawnId : void 0;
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
function chooseDiscard(hand, rules, plan, locked) {
  const inPlan = new Set(plan.groups.flat());
  const usefulness = (card) => {
    if (card.joker) return 1e3;
    let value = inPlan.has(card.id) ? 100 : 0;
    const seen = /* @__PURE__ */ new Set();
    for (const other of hand) {
      if (other === card || other.joker || seen.has(keyOf(other)) || keyOf(other) === keyOf(card)) continue;
      seen.add(keyOf(other));
      if (other.rank === card.rank) value += 6;
      else if (other.suit === card.suit) {
        const gap = Math.min(Math.abs(other.rank - card.rank), Math.abs((other.rank === 1 ? 14 : other.rank) - (card.rank === 1 ? 14 : card.rank)));
        if (gap <= 2) value += gap === 1 ? 7 : 4;
      }
    }
    return value - handPoints([card], rules) * 0.3;
  };
  return hand.filter((c) => c.id !== locked).reduce((a, b) => usefulness(b) < usefulness(a) ? b : a);
}

// src/online/room.ts
var BOT_NAMES = ["Ashur", "Ninwe", "Sargon", "Shamiran", "Nineb"];
var fail2 = (message) => {
  throw new RuleError(message);
};
var playerId = (seat) => `p${seat + 1}`;
var seatOf = (game) => game.current;
var playing = (game) => !!game && (game.phase === "draw" || game.phase === "play");
function cleanName(name) {
  const text = typeof name === "string" ? [...name.replace(/[\p{C}\s]+/gu, " ").trim()].slice(0, 16).join("").trim() : "";
  return text || fail2("Enter your name.");
}
var pick = (value, allowed, fallback) => allowed.includes(value) ? value : fallback;
function cleanSettings(input) {
  const s = input ?? {};
  const r = s.rules ?? {};
  const flag = (key2) => pick(r[key2], [true, false], CLASSIC[key2]);
  const size = pick(s.size, [2, 3, 4], 4);
  return {
    size,
    teams: size === 4 && s.teams === true,
    rounds: pick(s.rounds, [1, 3, 6, 8], 3),
    rules: {
      ...CLASSIC,
      name: pick(r.name, ["Classic", "Family baseline", "Our family"], "Our family"),
      openingPoints: pick(r.openingPoints, [41, 51, 61, 81], 51),
      aceHighPoints: pick(r.aceHighPoints, [10, 11], 10),
      aceLowPoints: pick(r.aceLowPoints, [1, 10, 11], 10),
      unopenedPenalty: pick(r.unopenedPenalty, [null, 100, 200], null),
      pickupBeforeOpening: flag("pickupBeforeOpening"),
      layoffOnAnyPlayer: flag("layoffOnAnyPlayer"),
      jokerSwap: flag("jokerSwap"),
      burnFourCardSet: flag("burnFourCardSet")
    }
  };
}
function cleanAction(input) {
  const a = input ?? {};
  const text = (v) => typeof v === "string" ? v.slice(0, 40) : fail2("That move is not valid.");
  switch (a.type) {
    case "drawStock":
    case "takeDiscard":
    case "returnDiscard":
      return { type: a.type };
    case "discard":
      return { type: a.type, cardId: text(a.cardId) };
    case "layoff":
    case "swapJoker":
      return { type: a.type, cardId: text(a.cardId), meldId: text(a.meldId) };
    case "meld": {
      const groups = Array.isArray(a.groups) && a.groups.length <= 8 ? a.groups : fail2("That move is not valid.");
      return { type: a.type, groups: groups.map((g) => Array.isArray(g) && g.length <= 14 ? g.map(text) : fail2("That move is not valid.")) };
    }
    default:
      return fail2("That move is not valid.");
  }
}
var freshName = (name, seats, except = -1) => {
  const taken = (n) => seats.some((s, i) => i !== except && s.name.toLowerCase() === n.toLowerCase());
  if (!taken(name)) return name;
  for (let i = 2; ; i++) if (!taken(`${name} ${i}`)) return `${name} ${i}`;
};
var newRoom = (code, seat, settings, now) => ({ code, version: 1, host: 0, settings, seats: [seat], game: null, movedAt: now });
function join(room, seat) {
  const next = structuredClone(room);
  if (!next.game) {
    if (next.seats.length >= next.settings.size) fail2("This table is full.");
    next.seats.push({ ...seat, name: freshName(seat.name, next.seats) });
    return { room: next, states: [] };
  }
  const at = next.seats.findIndex((s) => s.bot);
  if (at < 0) fail2("This table is full.");
  next.seats[at] = { ...seat, name: freshName(seat.name, next.seats, at) };
  next.game.players[at].name = next.seats[at].name;
  return { room: next, states: [next.game] };
}
function leave(room, seat, now) {
  const next = structuredClone(room);
  if (next.game) next.seats[seat] = { ...next.seats[seat], bot: true, tokenHash: "", channel: "" };
  else next.seats.splice(seat, 1);
  if (!next.seats.some((s) => !s.bot)) return { room: null, states: [] };
  if (next.host === seat || !next.seats[next.host] || next.seats[next.host].bot) next.host = next.seats.findIndex((s) => !s.bot);
  else if (!next.game && seat < next.host) next.host--;
  return advance(next, now, next.game ? [next.game] : []);
}
function kick(room, by, seat, now) {
  if (by !== room.host) fail2("Only the host can remove a player.");
  if (room.game) fail2("The game has started.");
  if (seat === by || !room.seats[seat]) fail2("That seat is empty.");
  return leave(room, seat, now);
}
function changePartners(room, by) {
  if (by !== room.host) fail2("Only the host can change partners.");
  if (room.game || room.seats.length < 3) fail2("Partners can change once three people are here.");
  const next = structuredClone(room);
  const [host] = next.seats.splice(next.host, 1);
  next.seats = [host, ...next.seats.slice(1), next.seats[0]];
  next.host = 0;
  return { room: next, states: [] };
}
function start(room, by, now) {
  if (by !== room.host) fail2("Only the host can start the game.");
  if (room.game) fail2("The game has started.");
  const next = structuredClone(room);
  while (next.seats.length < next.settings.size) {
    const name = BOT_NAMES.find((n) => !next.seats.some((s) => s.name.toLowerCase() === n.toLowerCase()));
    next.seats.push({ name, bot: true, tokenHash: "", channel: "" });
  }
  const { rules, teams, rounds } = next.settings;
  next.game = createGame({ names: next.seats.map((s) => s.name), rules, teams, rounds, seed: "secure" });
  return advance(next, now, [next.game]);
}
function act(room, seat, action, now) {
  if (!room.game) fail2("The game has not started.");
  const game = applyAction(room.game, playerId(seat), action);
  return advance({ ...room, game }, now, [game]);
}
function nextRound(room, now) {
  if (!room.game) fail2("The game has not started.");
  const game = startNextRound(room.game);
  return advance({ ...room, game }, now, [game]);
}
function again(room) {
  if (room.game?.phase !== "matchEnd") fail2("The match is not over.");
  const next = structuredClone(room);
  const host = next.seats[next.host];
  next.seats = next.seats.filter((s) => !s.bot);
  next.host = next.seats.indexOf(host);
  next.game = null;
  return { room: next, states: [] };
}
function nudge(room, by, now) {
  const { game } = room;
  if (!playing(game)) return fail2("Nobody is being waited for.");
  if (seatOf(game) === by) fail2("It is your turn.");
  if (now - room.movedAt < IDLE_MS) fail2("Give them a little longer.");
  const states = [];
  let state = game;
  while (playing(state) && seatOf(state) === seatOf(game)) {
    state = botMove(state);
    states.push(state);
  }
  return advance({ ...room, game: state }, now, states);
}
var botMove = (game) => {
  const id = playerId(seatOf(game));
  return applyAction(game, id, chooseAction(viewFor(game, id)));
};
function advance(room, now, states) {
  let game = room.game;
  while (playing(game) && room.seats[seatOf(game)].bot) {
    game = botMove(game);
    states.push(game);
  }
  return { room: { ...room, game, movedAt: now }, states };
}
var slim = (game, seat) => {
  const view = viewFor(game, playerId(seat));
  return { ...view, log: view.log.slice(-1) };
};
function snapshotFor(room, seat, states, now) {
  const shown = states.length ? states : room.game ? [room.game] : [];
  return {
    code: room.code,
    version: room.version,
    you: seat,
    host: room.host,
    channel: room.seats[seat].channel,
    settings: room.settings,
    seats: room.seats.map(({ name, bot }) => ({ name, bot })),
    frames: shown.slice(-24).map((g) => slim(g, seat)),
    idleMs: Math.max(0, now - room.movedAt)
  };
}

// src/online/service.ts
var random = (letters, length) => [...crypto.getRandomValues(new Uint32Array(length))].map((n) => letters[n % letters.length]).join("");
var secret = () => random("abcdefghijklmnopqrstuvwxyz0123456789", 40);
async function hash(text) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function handle(body, db2, now = Date.now()) {
  try {
    return await run(body ?? {}, db2, now);
  } catch (e) {
    if (e instanceof RuleError) return { error: e.message };
    throw e;
  }
}
async function run(q, db2, now) {
  if (q.op === "create" || q.op === "join") {
    const token = secret();
    const seat2 = { name: cleanName(q.name), bot: false, tokenHash: await hash(token), channel: secret() };
    if (q.op === "create") {
      const settings = cleanSettings(q.settings);
      for (let i = 0; i < 4; i++) {
        const room2 = newRoom(random(CODE_LETTERS, CODE_LENGTH), seat2, settings, now);
        if (await db2.insert(room2)) return { token, snapshot: snapshotFor(room2, 0, [], now) };
      }
      return { error: "No table could be opened. Try again in a minute." };
    }
    const code2 = cleanCode(String(q.code ?? ""));
    const done = await change(db2, code2, now, (room2) => join(room2, seat2), (room2) => room2.seats.findIndex((s) => s.tokenHash === seat2.tokenHash));
    return done ? { token, snapshot: done } : { error: "There is no table with that code." };
  }
  const code = cleanCode(String(q.code ?? "")), tokenHash = await hash(String(q.token ?? ""));
  const find = (room2) => room2.seats.findIndex((s) => !s.bot && s.tokenHash === tokenHash);
  const room = await db2.load(code);
  const me = room ? find(room) : -1;
  if (!room || me < 0) return { gone: true };
  if (q.op === "view") return { snapshot: snapshotFor(room, me, [], now) };
  const versioned = q.op === "act" || q.op === "next" || q.op === "again" || q.op === "nudge";
  const stale = (r) => versioned && r.version !== q.version;
  if (stale(room)) return { snapshot: snapshotFor(room, me, [], now) };
  const snapshot = await change(db2, code, now, (r) => {
    const by = find(r);
    if (by < 0) return null;
    if (stale(r)) return null;
    switch (q.op) {
      case "leave":
        return leave(r, by, now);
      case "partners":
        return changePartners(r, by);
      case "start":
        return start(r, by, now);
      case "kick":
        return kick(r, by, Number(q.seat), now);
      case "act":
        return act(r, by, cleanAction(q.action), now);
      case "next":
        return nextRound(r, now);
      case "again":
        return again(r);
      case "nudge":
        return nudge(r, by, now);
      default:
        throw new RuleError("Unknown request.");
    }
  }, find, room);
  if (snapshot) return { snapshot };
  if (q.op === "leave") return { gone: true };
  const latest = await db2.load(code);
  const seat = latest ? find(latest) : -1;
  return latest && seat >= 0 ? { snapshot: snapshotFor(latest, seat, [], now) } : { gone: true };
}
async function change(db2, code, now, step, seatFor, first) {
  for (let i = 0; i < 6; i++) {
    const room = i === 0 && first ? first : await db2.load(code);
    const changed = room && step(room);
    if (!room || !changed) return null;
    const next = changed.room && { ...changed.room, version: room.version + 1 };
    if (!await db2.replace(code, room.version, next)) continue;
    if (!next) return null;
    const me = seatFor(next);
    const others = next.seats.flatMap((s, i2) => s.bot || i2 === me ? [] : [{ channel: s.channel, snapshot: snapshotFor(next, i2, changed.states, now) }]);
    await db2.notify(others).catch(() => void 0);
    return me >= 0 ? snapshotFor(next, me, changed.states, now) : null;
  }
  throw new RuleError("The table is busy. Try again.");
}

// server/supabase.ts
var url = Deno.env.get("SUPABASE_URL");
var key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
var headers = { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" };
var MAX_TABLES = 2e3;
async function rpc(name, args) {
  const res = await fetch(`${url}/rest/v1/rpc/${name}`, { method: "POST", headers, body: JSON.stringify(args) });
  if (!res.ok) throw new Error(`${name}: ${res.status} ${await res.text()}`);
  return await res.json();
}
var db = {
  load: (code) => rpc("konkhan_load", { p_code: code }),
  insert: (room) => rpc("konkhan_insert", { p_room: room, p_max: MAX_TABLES }),
  replace: (code, from, room) => rpc("konkhan_replace", { p_code: code, p_from: from, p_room: room }),
  async notify(messages) {
    if (!messages.length) return;
    await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers,
      body: JSON.stringify({ messages: messages.map((m) => ({ topic: `konkhan-${m.channel}`, event: "table", payload: m.snapshot })) })
    });
  }
};
var ORIGINS = ["https://konkhan.fiksuapp.com"];
Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  const cors = {
    "access-control-allow-origin": ORIGINS.includes(origin) ? origin : ORIGINS[0],
    "access-control-allow-headers": "content-type, apikey, authorization",
    "access-control-max-age": "86400",
    vary: "origin"
  };
  const reply = (status, body2) => new Response(JSON.stringify(body2), { status, headers: { ...cors, "content-type": "application/json" } });
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "Use POST." });
  const text = await req.text();
  if (text.length > 4e3) return reply(413, { error: "That request is too large." });
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return reply(400, { error: "That request is not valid." });
  }
  try {
    return reply(200, await handle(body, db));
  } catch (e) {
    console.error(e);
    return reply(500, { error: "The table server had a problem. Try again." });
  }
});
