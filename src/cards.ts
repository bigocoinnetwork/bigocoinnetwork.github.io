export type Suit = "clubs" | "diamonds" | "hearts" | "spades";
export type Rank = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13;
export type Card = { id: string; deck: 0 | 1; suit?: Suit; rank?: Rank; joker?: true };

export const SUITS: Suit[] = ["clubs", "diamonds", "hearts", "spades"];

/** Two 52-card decks plus two jokers: 106 cards. */
export function createDeck(): Card[] {
  const cards: Card[] = [];
  for (const deck of [0, 1] as const) {
    for (const suit of SUITS) {
      for (let rank = 1; rank <= 13; rank++) cards.push({ id: `${deck}-${suit}-${rank}`, deck, suit, rank: rank as Rank });
    }
  }
  cards.push({ id: "joker-0", deck: 0, joker: true }, { id: "joker-1", deck: 1, joker: true });
  return cards;
}

export function shuffle<T>(items: T[], random: () => number): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

/** Small deterministic generator, so a round can be replayed exactly from its seed. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
