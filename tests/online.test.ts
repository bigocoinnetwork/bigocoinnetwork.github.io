import { describe, expect, it } from "vitest";
import { chooseAction } from "../src/bot";
import { CLASSIC, FAMILY_BASELINE } from "../src/rules";
import { IDLE_MS, type Response, type Settings, type Snapshot } from "../src/online/protocol";
import { cleanSettings, type Room } from "../src/online/room";
import { handle, type Backend } from "../src/online/service";

function memory() {
  const rooms = new Map<string, string>();
  const sent: { channel: string; snapshot: Snapshot }[] = [];
  const db: Backend = {
    load: async (code) => (rooms.has(code) ? (JSON.parse(rooms.get(code)!) as Room) : null),
    insert: async (room) => { if (rooms.has(room.code)) return false; rooms.set(room.code, JSON.stringify(room)); return true; },
    replace: async (code, from, room) => {
      if (!rooms.has(code) || (JSON.parse(rooms.get(code)!) as Room).version !== from) return false;
      room ? rooms.set(code, JSON.stringify(room)) : rooms.delete(code);
      return true;
    },
    notify: async (messages) => { sent.push(...messages); },
  };
  return { db, sent, rooms, room: (code: string) => JSON.parse(rooms.get(code)!) as Room };
}
const settings: Settings = { size: 4, teams: false, rounds: 1, rules: CLASSIC };
type Person = { token: string; code: string };

async function table(names: string[], options: Partial<Settings> = {}) {
  const m = memory();
  const first = await handle({ op: "create", name: names[0], settings: { ...settings, ...options } }, m.db);
  const code = first.snapshot!.code;
  const people: Person[] = [{ token: first.token!, code }];
  for (const name of names.slice(1)) {
    const r = await handle({ op: "join", code, name }, m.db);
    people.push({ token: r.token!, code });
  }
  const ask = (i: number, body: object, now?: number): Promise<Response> => handle({ ...people[i], ...body }, m.db, now);
  return { ...m, code, people, ask };
}
const last = (r: Response) => r.snapshot!.frames.at(-1)!;

describe("online tables", () => {
  it("seats people, keeps names distinct and refuses a full table", async () => {
    const t = await table(["Maryam", "maryam"], { size: 2 });
    expect((await t.ask(0, { op: "view" })).snapshot!.seats.map((s) => s.name)).toEqual(["Maryam", "maryam 2"]);
    expect((await handle({ op: "join", code: t.code.toLowerCase(), name: "Third" }, t.db)).error).toBe("This table is full.");
    expect((await handle({ op: "join", code: "AAAAAA", name: "x" }, t.db)).error).toMatch(/no table/);
    expect((await handle({ op: "join", code: t.code, name: "  " }, t.db)).error).toMatch(/name/);
  });

  it("plays a full match to the end for two people and two computers", async () => {
    const t = await table(["A", "B"]);
    expect((await t.ask(1, { op: "start" })).error).toMatch(/host/);
    let now = last(await t.ask(0, { op: "start" }));
    let turns = 0;
    while (now.phase === "draw" || now.phase === "play") {
      expect(++turns).toBeLessThan(2000);
      const r = await t.ask(now.current, { op: "view" });
      now = last(await t.ask(now.current, { op: "act", version: r.snapshot!.version, action: chooseAction(last(r)) }));
    }
    expect(now.phase).toBe("matchEnd");
    const v = (await t.ask(1, { op: "view" })).snapshot!.version;
    const lobby = await t.ask(1, { op: "again", version: v });
    expect(lobby.snapshot!.frames).toEqual([]);
    expect(lobby.snapshot!.seats).toHaveLength(2);
  });

  it("never sends another player's cards, the stock, the seed or anyone's secrets", async () => {
    const t = await table(["A", "B", "C"], { size: 3 });
    const mine = await t.ask(0, { op: "start" });
    const room = t.room(t.code);
    const messages = [{ seat: 0, text: JSON.stringify(mine) }, ...t.sent.filter((m) => m.snapshot.frames.length).map((m) => ({ seat: m.snapshot.you, text: JSON.stringify(m.snapshot) }))];
    expect(messages.map((m) => m.seat)).toEqual([0, 1, 2]);
    for (const { seat, text } of messages) {
      const hidden = [...room.game!.stock, ...room.game!.players.flatMap((p, i) => (i === seat ? [] : p.hand))];
      for (const c of hidden) expect(text).not.toContain(`"${c.id}"`);
      for (const c of room.game!.players[seat]!.hand) expect(text).toContain(`"${c.id}"`);
      expect(text).not.toMatch(/tokenHash|"seed"|"stock":/);
      room.seats.forEach((s, i) => { if (i !== seat) expect(text).not.toContain(s.channel); });
    }
    expect(t.rooms.get(t.code)).not.toContain(t.people[0]!.token);
    expect(room.game!.seed).toBe("secure");
  });

  it("refuses moves out of turn, malformed moves and strangers", async () => {
    const t = await table(["A", "B"], { size: 2 });
    const version = (await t.ask(0, { op: "start" })).snapshot!.version;
    expect((await t.ask(1, { op: "act", version, action: { type: "drawStock" } })).error).toBe("It is not your turn.");
    for (const action of [null, { type: "win" }, { type: "meld", groups: "x" }, { type: "meld", groups: [[1]] }, { type: "discard" }, { type: "discard", cardId: "nope" }])
      expect((await t.ask(0, { op: "act", version, action })).error).toBeTruthy();
    expect(await handle({ op: "view", code: t.code, token: "guess" }, t.db)).toEqual({ gone: true });
    expect(await handle({ op: "view", code: t.code, token: "" }, t.db)).toEqual({ gone: true });
    expect(t.room(t.code).version).toBe(version);
  });

  it("does not apply a move twice, or one made on an old table", async () => {
    const t = await table(["A", "B"], { size: 2 });
    const r = await t.ask(0, { op: "start" });
    const move = { op: "act", version: r.snapshot!.version, action: { type: "discard", cardId: last(r).hand[0]!.id } };
    const [a, b] = await Promise.all([t.ask(0, move), t.ask(0, move)]);
    expect([a.error, b.error]).toEqual([undefined, undefined]);
    expect(t.room(t.code).version).toBe(r.snapshot!.version + 1);
    expect(t.room(t.code).game!.players[0]!.hand).toHaveLength(14);
  });

  it("keeps everyone who joins at the same moment", async () => {
    const t = await table(["A"]);
    const all = await Promise.all(["B", "C", "D", "E"].map((name) => handle({ op: "join", code: t.code, name }, t.db)));
    expect(all.filter((r) => r.token)).toHaveLength(3);
    expect(new Set(t.room(t.code).seats.map((s) => s.name)).size).toBe(4);
  });

  it("lets a computer take over when someone leaves, and a person take that seat back", async () => {
    const t = await table(["A", "B"], { size: 2 });
    await t.ask(0, { op: "start" });
    expect((await t.ask(0, { op: "leave" })).gone).toBe(true);
    const seen = (await t.ask(1, { op: "view" })).snapshot!;
    expect(seen.host).toBe(1);
    expect(seen.seats[0]!.bot).toBe(true);
    expect(seen.frames[0]!.current).toBe(1);
    const back = await handle({ op: "join", code: t.code, name: "A" }, t.db);
    expect(back.snapshot!.you).toBe(0);
    expect(back.snapshot!.frames[0]!.hand.length).toBeGreaterThan(0);
    await handle({ op: "leave", code: t.code, token: back.token }, t.db);
    await t.ask(1, { op: "leave" });
    expect(t.rooms.size).toBe(0);
  });

  it("plays for an absent person only after the wait", async () => {
    const t = await table(["A", "B"], { size: 2 });
    const version = (await t.ask(0, { op: "start" })).snapshot!.version;
    const started = t.room(t.code).movedAt;
    expect((await t.ask(1, { op: "nudge", version }, started + IDLE_MS - 1)).error).toMatch(/longer/);
    expect((await t.ask(0, { op: "nudge", version }, started + IDLE_MS)).error).toMatch(/your turn/);
    const after = await t.ask(1, { op: "nudge", version }, started + IDLE_MS);
    expect(last(after).current).toBe(1);
    expect(after.snapshot!.seats[0]!.bot).toBe(false);
  });

  it("lets only the host remove people and change partners", async () => {
    const t = await table(["A", "B", "C", "D"], { teams: true });
    expect((await t.ask(1, { op: "partners" })).error).toMatch(/host/);
    const names = (r: Response) => r.snapshot!.seats.map((s) => s.name);
    expect(names(await t.ask(0, { op: "partners" }))).toEqual(["A", "C", "D", "B"]);
    expect((await t.ask(1, { op: "kick", seat: 0 })).error).toMatch(/host/);
    expect((await t.ask(0, { op: "kick", seat: 9 })).error).toMatch(/empty/);
    expect(names(await t.ask(0, { op: "kick", seat: 1 }))).toEqual(["A", "D", "B"]);
    expect(await t.ask(2, { op: "view" })).toEqual({ gone: true });
  });

  it("accepts only settings the setup page offers", () => {
    expect(cleanSettings({ size: 4, teams: true, rounds: 6, rules: FAMILY_BASELINE })).toEqual({ size: 4, teams: true, rounds: 6, rules: FAMILY_BASELINE });
    const odd = cleanSettings({ size: 99, teams: "yes", rounds: 1e9, rules: { ...CLASSIC, openingPoints: -5, dealCount: 60, winnerBonus: "x", name: "<b>" } });
    expect(odd).toEqual({ size: 4, teams: false, rounds: 3, rules: { ...CLASSIC, name: "Our family" } });
    expect(cleanSettings(null).size).toBe(4);
  });
});
