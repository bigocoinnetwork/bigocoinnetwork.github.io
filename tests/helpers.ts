import { createDeck, type Card, type Suit } from "../src/cards";

/** "7h" is the seven of hearts; "7h'" is the copy from the second deck; "J"/"J'" are the jokers. */
const suits: Record<string, Suit> = { c: "clubs", d: "diamonds", h: "hearts", s: "spades" };
export const card = (code: string): Card => {
  const deck = code.endsWith("'") ? 1 : 0;
  const text = code.replace("'", "");
  const id = text === "J" ? `joker-${deck}` : `${deck}-${suits[text.slice(-1)]}-${text.slice(0, -1)}`;
  return createDeck().find((c) => c.id === id)!;
};
export const cards = (text: string): Card[] => (text ? text.split(" ").map(card) : []);
