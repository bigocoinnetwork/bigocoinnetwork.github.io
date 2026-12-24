import { describe, expect, it } from "vitest";
import { createDeck } from "../src/cards";
import { bestPlan, chooseAction } from "../src/bot";
import { applyAction, createGame, standings, startNextRound, viewFor, type Action, type GameState } from "../src/game";
import { CLASSIC, FAMILY_BASELINE, resolveMeld, type Ruleset } from "../src/rules";
import { card, cards } from "./helpers";

const ids = (text: string) => cards(text).map((c) => c.id);

/** A two-player position with known hands. */
function position(o: { hand: string; other?: string; discard?: string; stock?: string; phase?: "draw" | "play"; opened?: boolean; table?: string[]; rules?: Ruleset; rounds?: number }): GameState {
  const s = createGame({ names: ["A", "B"], seed: 1, rules: o.rules, rounds: o.rounds });
  s.players[0]!.hand = cards(o.hand);
  s.players[0]!.opened = o.opened ?? false;
  s.players[1]!.hand = cards(o.other ?? "2c 5d");
  s.discard = cards(o.discard ?? "");
  s.stock = cards(o.stock ?? "3d 4s");
  s.phase = o.phase ?? "play";
  s.melds = (o.table ?? []).map((t, i) => ({ ...resolveMeld(cards(t), s.rules)!, id: `t${i}`, owner: "p2" }));
  return s;
}
const act = (s: GameState, ...actions: Action[]) => actions.reduce((state, a) => applyAction(state, "p1", a), s);

describe("deal", () => {
  it("gives the starter 15 cards and everyone else 14", () => {
    const s = createGame({ names: ["A", "B", "C", "D"], seed: 7 });
    expect(s.players.map((p) => p.hand.length)).toEqual([15, 14, 14, 14]);
    expect(s.stock).toHaveLength(106 - 57);
    expect(s.phase).toBe("play");
  });
  it("is reproducible from a seed", () => {
    expect(createGame({ names: ["A", "B"], seed: 5 })).toEqual(createGame({ names: ["A", "B"], seed: 5 }));
  });
  it("requires four players for teams", () => expect(() => createGame({ names: ["A", "B"], teams: true, seed: 1 })).toThrow(/four/));
});

describe("opening", () => {
  const hand = "10h 11h 12h 7c 7h 7s 2d";
  it("accepts exactly 51 points and removes the cards from the hand", () => {
    const s = act(position({ hand }), { type: "meld", groups: [ids("10h 11h 12h"), ids("7c 7h 7s")] });
    expect(s.players[0]!.opened).toBe(true);
    expect(s.players[0]!.hand).toHaveLength(1);
    expect(s.melds).toHaveLength(2);
  });
  it("rejects fewer than the opening points and changes nothing", () => {
    const s = position({ hand });
    expect(() => act(s, { type: "meld", groups: [ids("10h 11h 12h")] })).toThrow(/51 points.*30/);
    expect(s.players[0]!.hand).toHaveLength(7);
  });
  it("rejects cards that are not in the hand, or used twice", () => {
    const s = position({ hand });
    expect(() => act(s, { type: "meld", groups: [ids("10h 11h 12h"), ids("13s 12s 11s")] })).toThrow(/not in your hand/);
    expect(() => act(s, { type: "meld", groups: [ids("10h 11h 12h"), ids("10h 11h 12h")] })).toThrow(/not in your hand/);
  });
  it("requires a card to be kept for the discard", () => {
    expect(() => act(position({ hand: "10h 11h 12h 7c 7h 7s" }), { type: "meld", groups: [ids("10h 11h 12h"), ids("7c 7h 7s")] })).toThrow(/Keep one card/);
  });
  it("does not allow layoffs or joker swaps before opening", () => {
    const s = position({ hand: "10h 2d", table: ["7h J 9h"] });
    expect(() => act(s, { type: "layoff", cardId: card("10h").id, meldId: "t0" })).toThrow(/Open before/);
    expect(() => act(s, { type: "swapJoker", cardId: card("10h").id, meldId: "t0" })).toThrow(/Open before/);
  });
});

describe("discard pile", () => {
  const base = { hand: "10h 11h 7c 7h 7s 2d", discard: "12h", phase: "draw" as const };
  it("must be used to open when taken before opening", () => {
    const s = act(position(base), { type: "takeDiscard" });
    expect(() => act(s, { type: "discard", cardId: card("2d").id })).toThrow(/return it/);
    const opened = act(s, { type: "meld", groups: [ids("10h 11h 12h"), ids("7c 7h 7s")] }, { type: "discard", cardId: card("2d").id });
    expect(opened.results[0]?.winnerId).toBe("p1");
  });
  it("must be part of the opening, not just held", () => {
    const s = act(position({ ...base, hand: "10h 11h 12h' 7c 7h 7s 2d" }), { type: "takeDiscard" });
    expect(() => act(s, { type: "meld", groups: [ids("10h 11h 12h'"), ids("7c 7h 7s")] })).toThrow(/must use the card/);
  });
  it("can be returned once, after which the stock must be used", () => {
    const s = act(position(base), { type: "takeDiscard" }, { type: "returnDiscard" });
    expect(s.discard.at(-1)?.id).toBe(card("12h").id);
    expect(() => act(s, { type: "takeDiscard" })).toThrow(/Draw from the stock/);
    expect(act(s, { type: "drawStock" }).phase).toBe("play");
  });
  it("cannot be taken and thrown straight back", () => {
    const s = act(position({ hand: "2d 9c", opened: true, discard: "12h", phase: "draw" }), { type: "takeDiscard" });
    expect(() => act(s, { type: "discard", cardId: card("12h").id })).toThrow(/just took/);
  });
  it("is closed before opening when the rule is off", () => {
    expect(() => act(position({ ...base, rules: { ...CLASSIC, pickupBeforeOpening: false } }), { type: "takeDiscard" })).toThrow(/after opening/);
  });
});

describe("table play", () => {
  it("swaps a joker into the hand", () => {
    const s = act(position({ hand: "8h 2d", opened: true, table: ["7h J 9h"] }), { type: "swapJoker", cardId: card("8h").id, meldId: "t0" });
    expect(s.players[0]!.hand.some((c) => c.joker)).toBe(true);
    expect(s.melds[0]!.slots.map((x) => x.card.id)).toEqual(ids("7h 8h 9h"));
  });
  it("burns a completed four-suit set under the discard pile", () => {
    const s = act(position({ hand: "7d 2d", opened: true, discard: "3c", table: ["7h 7s 7c"] }), { type: "layoff", cardId: card("7d").id, meldId: "t0" });
    expect(s.melds).toHaveLength(0);
    expect(s.discard).toHaveLength(5);
    expect(s.discard.at(-1)?.id).toBe(card("3c").id);
  });
  it("can limit layoffs to your own side", () => {
    const s = position({ hand: "10h 2d", opened: true, table: ["7h 8h 9h"], rules: { ...CLASSIC, layoffOnAnyPlayer: false } });
    expect(() => act(s, { type: "layoff", cardId: card("10h").id, meldId: "t0" })).toThrow(/own side/);
  });
  it("rejects moves out of turn or before drawing", () => {
    const s = position({ hand: "2d 3c", phase: "draw" });
    expect(() => applyAction(s, "p2", { type: "drawStock" })).toThrow(/not your turn/);
    expect(() => act(s, { type: "discard", cardId: card("2d").id })).toThrow(/Draw a card/);
  });
});

describe("round end", () => {
  it("scores the winner's bonus and the cards left in other hands", () => {
    const s = act(position({ hand: "2d", opened: true, other: "13h J 4c", rounds: 2 }), { type: "discard", cardId: card("2d").id });
    expect(s.phase).toBe("roundEnd");
    expect(s.results[0]).toEqual({ round: 1, winnerId: "p1", points: { p1: -25, p2: 39 } });
    const next = startNextRound(s);
    expect(next.players.map((p) => p.hand.length)).toEqual([14, 15]);
    expect(next.players.map((p) => p.total)).toEqual([-25, 39]);
  });
  it("uses the flat penalty for an unopened player when set", () => {
    const s = act(position({ hand: "2d", opened: true, rules: FAMILY_BASELINE, rounds: 1 }), { type: "discard", cardId: card("2d").id });
    expect(s.results[0]!.points.p2).toBe(100);
    expect(s.phase).toBe("matchEnd");
  });
  it("rebuilds an empty stock from the discards, keeping the top card", () => {
    const s = act(position({ hand: "2d", stock: "", discard: "3c 4c 5c", phase: "draw" }), { type: "drawStock" });
    expect(s.discard.map((c) => c.id)).toEqual(ids("5c"));
    expect(s.stock).toHaveLength(1);
  });
  it("ends without a winner when no card can be drawn", () => {
    const s = act(position({ hand: "2d", stock: "", discard: "3c", phase: "draw", rounds: 1 }), { type: "drawStock" });
    expect(s.phase).toBe("matchEnd");
    expect(s.results[0]!.winnerId).toBeUndefined();
  });
  it("adds partners' totals in team play", () => {
    const s = createGame({ names: ["A", "B", "C", "D"], teams: true, seed: 1 });
    s.players.forEach((p, i) => { p.total = [10, 5, 20, 7][i]!; });
    expect(standings(s).map((x) => [x.names, x.total])).toEqual([[["B", "D"], 12], [["A", "C"], 30]]);
  });
});

describe("player view", () => {
  it("never contains another hand, the stock or the seed", () => {
    const s = createGame({ names: ["A", "B", "C"], seed: 99 });
    const text = JSON.stringify(viewFor(s, "p1"));
    for (const hidden of [...s.players[1]!.hand, ...s.players[2]!.hand, ...s.stock]) expect(text).not.toContain(`"${hidden.id}"`);
    expect(text).not.toContain("seed");
  });
});

describe("planner", () => {
  it("finds the best split and leaves a discard", () => {
    const plan = bestPlan(cards("10h 11h 12h 7c 7h 7s 2d"), CLASSIC);
    expect(plan.points).toBe(51);
    expect(bestPlan(cards("10h 11h 12h 7c 7h 7s"), CLASSIC).used).toBe(3);
  });
});

describe("full matches played by computer players", () => {
  const allIds = createDeck().map((c) => c.id).sort().join();
  const inPlay = (s: GameState) =>
    [...s.players.flatMap((p) => p.hand), ...s.stock, ...s.discard, ...s.melds.flatMap((m) => m.slots.map((x) => x.card))].map((c) => c.id).sort().join();
  const setups: [string, Ruleset, number, boolean][] = [
    ["classic, 2 players", CLASSIC, 2, false], ["classic, 3 players", CLASSIC, 3, false],
    ["classic, teams", CLASSIC, 4, true], ["family baseline, 4 players", FAMILY_BASELINE, 4, false],
    ["strict variant", { ...CLASSIC, aceHighPoints: 11, aceLowPoints: 1, layoffOnAnyPlayer: false, pickupBeforeOpening: false, jokerSwap: false }, 4, true],
  ];
  it.each(setups)("%s: every card is accounted for after every move", (_name, rules, count, teams) => {
    let won = 0, rounds = 0, longest = 0;
    for (let seed = 1; seed <= 12; seed++) {
      let s = createGame({ names: Array.from({ length: count }, (_, i) => `P${i}`), rules, teams, rounds: 3, seed });
      let moves = 0;
      while (s.phase !== "matchEnd") {
        if (s.phase === "roundEnd") { s = startNextRound(s); moves = 0; continue; }
        const id = s.players[s.current]!.id;
        s = applyAction(s, id, chooseAction(viewFor(s, id)));
        if (inPlay(s) !== allIds) throw new Error(`cards lost or duplicated, seed ${seed}`);
        longest = Math.max(longest, ++moves);
        if (moves > 5000) throw new Error(`round does not end, seed ${seed}`);
      }
      rounds += s.results.length;
      won += s.results.filter((r) => r.winnerId).length;
    }
    console.log(`${_name}: ${won}/${rounds} rounds won, longest ${longest} moves`);
    expect(rounds).toBe(36);
    expect(won).toBeGreaterThan(30);
  }, 120_000);
});
