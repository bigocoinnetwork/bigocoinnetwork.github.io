import { SUITS, type Card, type Suit } from "./cards";

export type Ruleset = {
  name: string;
  /** Points needed in a player's first laydown. */
  openingPoints: number;
  /** Ace value after a king, in a set, and as a hand penalty. */
  aceHighPoints: number;
  /** Ace value in A-2-3. */
  aceLowPoints: number;
  aceLowRun: boolean;
  aceHighRun: boolean;
  /** Before opening, the top discard may be taken only to open with it that same turn. */
  pickupBeforeOpening: boolean;
  /** The card just taken from the discard pile cannot be discarded in the same turn. */
  noReturnDiscard: boolean;
  /** Add cards to anyone's melds; otherwise only to your own or your partner's. */
  layoffOnAnyPlayer: boolean;
  /** Take a joker from the table by giving the card it stands for. */
  jokerSwap: boolean;
  /** A set holding all four natural suits leaves the table. */
  burnFourCardSet: boolean;
  jokerPenalty: number;
  /** Flat penalty for a player who never opened; null counts the hand instead. */
  unopenedPenalty: number | null;
  winnerBonus: number;
  dealCount: number;
};

/** Follows the card rules most consistently published for the community game. Provisional. */
export const CLASSIC: Ruleset = {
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
  dealCount: 14,
};

/** The baseline shipped in the v0.1.0 starter. */
export const FAMILY_BASELINE: Ruleset = { ...CLASSIC, name: "Family baseline", burnFourCardSet: false, unopenedPenalty: 100 };

export const RULESETS = { classic: CLASSIC, family: FAMILY_BASELINE } as const;

export type MeldKind = "set" | "run";
/** `rank` is the slot's position: 1 is a low ace, 14 a high ace. For a joker it is the card it stands for. */
export type Slot = { card: Card; suit: Suit; rank: number };
export type ResolvedMeld = { kind: MeldKind; slots: Slot[] };
export type Meld = ResolvedMeld & { id: string; owner: string };

export function slotPoints(rank: number, rules: Ruleset): number {
  if (rank === 1) return rules.aceLowPoints;
  if (rank === 14) return rules.aceHighPoints;
  return Math.min(rank, 10);
}
export const meldPoints = (meld: ResolvedMeld, rules: Ruleset): number =>
  meld.slots.reduce((sum, s) => sum + slotPoints(s.rank, rules), 0);

export const handPoints = (hand: Card[], rules: Ruleset): number =>
  hand.reduce((sum, c) => sum + (c.joker ? rules.jokerPenalty : slotPoints(c.rank === 1 ? 14 : c.rank!, rules)), 0);

/** Reads cards, in any order, as the highest-scoring legal meld, placing jokers; null if there is none. */
export function resolveMeld(cards: Card[], rules: Ruleset): ResolvedMeld | null {
  const naturals = cards.filter((c) => !c.joker);
  const jokers = cards.filter((c) => c.joker);
  // Every meld needs more natural cards than jokers.
  if (cards.length < 3 || naturals.length <= jokers.length) return null;
  if (new Set(cards.map((c) => c.id)).size !== cards.length) return null;
  const suits = new Set(naturals.map((c) => c.suit));

  if (new Set(naturals.map((c) => c.rank)).size === 1) {
    if (cards.length > 4 || suits.size !== naturals.length) return null;
    const rank = naturals[0]!.rank === 1 ? 14 : naturals[0]!.rank!;
    const free = SUITS.filter((s) => !suits.has(s));
    const slots = naturals.map((card): Slot => ({ card, suit: card.suit!, rank }));
    jokers.forEach((card, i) => slots.push({ card, suit: free[i]!, rank }));
    return { kind: "set", slots };
  }

  if (suits.size !== 1 || cards.length > 13) return null;
  const suit = naturals[0]!.suit!;
  let best: ResolvedMeld | null = null;
  const first = rules.aceLowRun ? 1 : 2;
  const last = rules.aceHighRun ? 14 : 13;
  for (let start = first; start + cards.length - 1 <= last; start++) {
    const spare = [...jokers];
    const slots: Slot[] = [];
    for (let rank = start; rank < start + cards.length; rank++) {
      const card = naturals.find((c) => c.rank === (rank === 14 ? 1 : rank)) ?? spare.shift();
      if (!card) break;
      slots.push({ card, suit, rank });
    }
    // Full length with every card used exactly once means no natural was left out or used twice.
    if (slots.length !== cards.length || new Set(slots.map((s) => s.card.id)).size !== cards.length) continue;
    const meld: ResolvedMeld = { kind: "run", slots };
    if (!best || meldPoints(meld, rules) > meldPoints(best, rules)) best = meld;
  }
  return best;
}

/** The meld with `card` added, or null. Jokers already on the table keep the card they stand for. */
export function extendMeld<M extends ResolvedMeld>(meld: M, card: Card, rules: Ruleset): M | null {
  const naturals = meld.slots.filter((s) => !s.card.joker).length + (card.joker ? 0 : 1);
  if (naturals <= meld.slots.length + 1 - naturals) return null;
  if (meld.kind === "set") {
    const resolved = resolveMeld([...meld.slots.map((s) => s.card), card], rules);
    return resolved?.kind === "set" ? { ...meld, slots: resolved.slots } : null;
  }
  if (meld.slots.length >= 13) return null;
  const { suit, rank: low } = meld.slots[0]!;
  const high = meld.slots.at(-1)!.rank;
  const canHigh = high < (rules.aceHighRun ? 14 : 13);
  const canLow = low > (rules.aceLowRun ? 1 : 2);
  const fits = (rank: number) => card.joker || (card.suit === suit && card.rank === (rank === 14 ? 1 : rank));
  if (canHigh && fits(high + 1)) return { ...meld, slots: [...meld.slots, { card, suit, rank: high + 1 }] };
  if (canLow && fits(low - 1)) return { ...meld, slots: [{ card, suit, rank: low - 1 }, ...meld.slots] };
  return null;
}

/** The meld with its joker replaced by `card`, plus the freed joker, or null. */
export function swapJoker<M extends ResolvedMeld>(meld: M, card: Card, rules: Ruleset): { meld: M; joker: Card } | null {
  if (!rules.jokerSwap || card.joker) return null;
  for (const [i, slot] of meld.slots.entries()) {
    if (!slot.card.joker) continue;
    const rankFits = card.rank === (slot.rank === 14 ? 1 : slot.rank);
    // In a set the joker stands for any suit that is still missing.
    const suitFits = meld.kind === "run" ? card.suit === slot.suit : !meld.slots.some((s) => !s.card.joker && s.suit === card.suit);
    if (!rankFits || !suitFits) continue;
    const slots = meld.slots.with(i, { card, suit: card.suit!, rank: slot.rank });
    return { meld: { ...meld, slots }, joker: slot.card };
  }
  return null;
}

export const isBurned = (meld: ResolvedMeld, rules: Ruleset): boolean =>
  rules.burnFourCardSet && meld.kind === "set" && meld.slots.length === 4 && meld.slots.every((s) => !s.card.joker);
