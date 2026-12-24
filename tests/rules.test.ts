import { describe, expect, it } from "vitest";
import { createDeck } from "../src/cards";
import { CLASSIC, extendMeld, handPoints, isBurned, meldPoints, resolveMeld, swapJoker } from "../src/rules";
import { cards, card } from "./helpers";

const meld = (text: string, rules = CLASSIC) => resolveMeld(cards(text), rules);
const points = (text: string, rules = CLASSIC) => meldPoints(meld(text, rules)!, rules);

describe("deck", () => {
  it("has 106 unique cards including two jokers", () => {
    const deck = createDeck();
    expect(new Set(deck.map((c) => c.id)).size).toBe(106);
    expect(deck.filter((c) => c.joker)).toHaveLength(2);
  });
});

describe("melds", () => {
  it.each(["7h 8h 9h", "9h 7h 8h", "1h 2h 3h", "12h 13h 1h", "7h 7s 7c", "7h 7s 7c 7d", "7h J 9h", "7h 7s J", "1c 2c 3c 4c 5c 6c 7c 8c 9c 10c 11c 12c 13c"])("accepts %s", (t) => expect(meld(t)).not.toBeNull());
  it.each([
    "7h 8h", "7h 8h 9s", "7h 7h' 7c", "7h 7h' 8h", "7h 8h 10h", "13h 1h 2h",
    "1h 2h 3h 9h", "1h 12h 13h 5h", // accepted by the v0.1.0 validator
    "7h J J'", "7h 8h J J'", // needs more naturals than jokers
    "7h 7s 7c 7d J",
  ])("rejects %s", (t) => expect(meld(t)).toBeNull());
  it("scores jokers as the card they stand for, placed for most points", () => {
    expect(points("7h J 9h")).toBe(24);
    expect(points("7h 8h J")).toBe(24); // 9, not 6
    expect(points("12h 13h J")).toBe(30);
  });
  it("uses the configured ace values", () => {
    const rules = { ...CLASSIC, aceHighPoints: 11, aceLowPoints: 1 };
    expect(points("1h 2h 3h", rules)).toBe(6);
    expect(points("12h 13h 1h", rules)).toBe(31);
    expect(points("1h 1s 1c", rules)).toBe(33);
    expect(points("1h 2h 3h")).toBe(15);
  });
});

describe("table changes", () => {
  const extend = (m: string, c: string) => extendMeld(meld(m)!, card(c), CLASSIC)?.slots.map((s) => s.rank) ?? null;
  it("adds to either end of a run, including aces", () => {
    expect(extend("7h 8h 9h", "10h")).toEqual([7, 8, 9, 10]);
    expect(extend("2h 3h 4h", "1h")).toEqual([1, 2, 3, 4]);
    expect(extend("11h 12h 13h", "1h")).toEqual([11, 12, 13, 14]);
    expect(extend("7h 8h 9h", "11h")).toBeNull();
    expect(extend("7h 8h 9h", "10s")).toBeNull();
    expect(extend("12h 13h 1h", "2h")).toBeNull();
  });
  it("completes a set but never past four suits", () => {
    expect(extend("7h 7s 7c", "7d")).toHaveLength(4);
    expect(extend("7h 7s 7c", "7h'")).toBeNull();
    expect(extend("7h 7s 7c 7d", "J")).toBeNull();
  });
  it("keeps naturals ahead of jokers when a joker is added", () => {
    expect(extend("7h J 9h", "J'")).toBeNull();
    expect(extend("7h J 9h 10h", "J'")).toHaveLength(5);
  });
  it("gives up a joker only for the card it stands for", () => {
    const run = meld("7h J 9h")!;
    expect(swapJoker(run, card("8h"), CLASSIC)?.joker.joker).toBe(true);
    expect(swapJoker(run, card("8s"), CLASSIC)).toBeNull();
    const set = meld("7h 7s J")!;
    expect(swapJoker(set, card("7c"), CLASSIC)).not.toBeNull();
    expect(swapJoker(set, card("7d"), CLASSIC)).not.toBeNull();
    expect(swapJoker(set, card("7h'"), CLASSIC)).toBeNull();
    expect(swapJoker(run, card("8h"), { ...CLASSIC, jokerSwap: false })).toBeNull();
  });
  it("burns only natural four-suit sets, and only when the rule is on", () => {
    expect(isBurned(meld("7h 7s 7c 7d")!, CLASSIC)).toBe(true);
    expect(isBurned(meld("7h 7s 7c J")!, CLASSIC)).toBe(false);
    expect(isBurned(meld("7h 7s 7c 7d")!, { ...CLASSIC, burnFourCardSet: false })).toBe(false);
  });
  it("counts hand penalties", () => expect(handPoints(cards("1h 13s 5c J"), CLASSIC)).toBe(50));
});
