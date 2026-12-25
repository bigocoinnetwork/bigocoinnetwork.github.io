import { RuleError } from "../game";
import { CODE_LENGTH, CODE_LETTERS, cleanCode, type Response, type Snapshot } from "./protocol";
import { act, again, changePartners, cleanAction, cleanName, cleanSettings, join, kick, leave, newRoom, nextRound, nudge, snapshotFor, start, type Change, type Room, type Seat } from "./room";

/** Where tables are kept and how players are told. Supabase in production, memory in tests and local development. */
export type Backend = {
  load(code: string): Promise<Room | null>;
  /** False when the code is taken or no more tables can be opened. */
  insert(room: Room): Promise<boolean>;
  /** Saves only if the stored version is still `from`; null removes the table. */
  replace(code: string, from: number, room: Room | null): Promise<boolean>;
  notify(messages: { channel: string; snapshot: Snapshot }[]): Promise<void>;
};

const random = (letters: string, length: number) => [...crypto.getRandomValues(new Uint32Array(length))].map((n) => letters[n % letters.length]).join("");
const secret = () => random("abcdefghijklmnopqrstuvwxyz0123456789", 40);
async function hash(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Every request a browser can make. The body is untrusted. */
export async function handle(body: unknown, db: Backend, now = Date.now()): Promise<Response> {
  try { return await run((body ?? {}) as Record<string, unknown>, db, now); }
  catch (e) {
    if (e instanceof RuleError) return { error: e.message };
    throw e;
  }
}

async function run(q: Record<string, unknown>, db: Backend, now: number): Promise<Response> {
  if (q.op === "create" || q.op === "join") {
    const token = secret();
    const seat: Seat = { name: cleanName(q.name), bot: false, tokenHash: await hash(token), channel: secret() };
    if (q.op === "create") {
      const settings = cleanSettings(q.settings);
      for (let i = 0; i < 4; i++) {
        const room = newRoom(random(CODE_LETTERS, CODE_LENGTH), seat, settings, now);
        if (await db.insert(room)) return { token, snapshot: snapshotFor(room, 0, [], now) };
      }
      return { error: "No table could be opened. Try again in a minute." };
    }
    const code = cleanCode(String(q.code ?? ""));
    const done = await change(db, code, now, (room) => join(room, seat), (room) => room.seats.findIndex((s) => s.tokenHash === seat.tokenHash));
    return done ? { token, snapshot: done } : { error: "There is no table with that code." };
  }

  const code = cleanCode(String(q.code ?? "")), tokenHash = await hash(String(q.token ?? ""));
  const find = (room: Room) => room.seats.findIndex((s) => !s.bot && s.tokenHash === tokenHash);
  const room = await db.load(code);
  const me = room ? find(room) : -1;
  if (!room || me < 0) return { gone: true };
  if (q.op === "view") return { snapshot: snapshotFor(room, me, [], now) };

  // Someone else moved first: show the table as it is now, and let the player choose again.
  const versioned = q.op === "act" || q.op === "next" || q.op === "again" || q.op === "nudge";
  const stale = (r: Room) => versioned && r.version !== q.version;
  if (stale(room)) return { snapshot: snapshotFor(room, me, [], now) };
  const snapshot = await change(db, code, now, (r) => {
    const by = find(r);
    if (by < 0) return null;
    if (stale(r)) return null;
    switch (q.op) {
      case "leave": return leave(r, by, now);
      case "partners": return changePartners(r, by);
      case "start": return start(r, by, now);
      case "kick": return kick(r, by, Number(q.seat), now);
      case "act": return act(r, by, cleanAction(q.action), now);
      case "next": return nextRound(r, now);
      case "again": return again(r);
      case "nudge": return nudge(r, by, now);
      default: throw new RuleError("Unknown request.");
    }
  }, find, room);
  if (snapshot) return { snapshot };
  if (q.op === "leave") return { gone: true };
  const latest = await db.load(code);
  const seat = latest ? find(latest) : -1;
  return latest && seat >= 0 ? { snapshot: snapshotFor(latest, seat, [], now) } : { gone: true };
}

/** Applies a change, repeating it on the newest state if someone else saved in between. */
async function change(db: Backend, code: string, now: number, step: (room: Room) => Change | null, seatFor: (room: Room) => number, first?: Room): Promise<Snapshot | null> {
  for (let i = 0; i < 6; i++) {
    const room = i === 0 && first ? first : await db.load(code);
    const changed = room && step(room);
    if (!room || !changed) return null;
    const next = changed.room && { ...changed.room, version: room.version + 1 };
    if (!(await db.replace(code, room.version, next))) continue;
    if (!next) return null;
    const me = seatFor(next);
    const others = next.seats.flatMap((s, i) => (s.bot || i === me ? [] : [{ channel: s.channel, snapshot: snapshotFor(next, i, changed.states, now) }]));
    // The move is saved. If a message is lost, browsers also ask for the latest table themselves.
    await db.notify(others).catch(() => undefined);
    return me >= 0 ? snapshotFor(next, me, changed.states, now) : null;
  }
  throw new RuleError("The table is busy. Try again.");
}
