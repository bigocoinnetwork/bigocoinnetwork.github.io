import { chooseAction } from "../bot";
import { applyAction, createGame, RuleError, startNextRound, viewFor, type Action, type GameState, type PlayerView } from "../game";
import { CLASSIC, type Ruleset } from "../rules";
import { IDLE_MS, type Settings, type Snapshot } from "./protocol";

export type Seat = { name: string; bot: boolean; tokenHash: string; channel: string };
export type Room = { code: string; version: number; host: number; settings: Settings; seats: Seat[]; game: GameState | null; movedAt: number };
/** The new room, and each state the table passed through on the way. Null once nobody is left. */
export type Change = { room: Room | null; states: GameState[] };

const BOT_NAMES = ["Ashur", "Ninwe", "Sargon", "Shamiran", "Nineb"];
const fail = (message: string): never => { throw new RuleError(message); };
const playerId = (seat: number) => `p${seat + 1}`;
const seatOf = (game: GameState) => game.current;
const playing = (game: GameState | null): game is GameState => !!game && (game.phase === "draw" || game.phase === "play");

export function cleanName(name: unknown): string {
  const text = typeof name === "string" ? [...name.replace(/[\p{C}\s]+/gu, " ").trim()].slice(0, 16).join("").trim() : "";
  return text || fail("Enter your name.");
}

const pick = <T>(value: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback);

/** Settings come from a browser, so every value is checked against what the setup page offers. */
export function cleanSettings(input: unknown): Settings {
  const s = (input ?? {}) as Partial<Settings>;
  const r = (s.rules ?? {}) as Partial<Ruleset>;
  const flag = (key: "pickupBeforeOpening" | "layoffOnAnyPlayer" | "jokerSwap" | "burnFourCardSet") => pick(r[key], [true, false], CLASSIC[key]);
  const size = pick(s.size, [2, 3, 4], 4);
  return {
    size, teams: size === 4 && s.teams === true, rounds: pick(s.rounds, [1, 3, 6, 8], 3),
    rules: {
      ...CLASSIC,
      name: pick(r.name, ["Classic", "Family baseline", "Our family"], "Our family"),
      openingPoints: pick(r.openingPoints, [41, 51, 61, 81], 51),
      aceHighPoints: pick(r.aceHighPoints, [10, 11], 10),
      aceLowPoints: pick(r.aceLowPoints, [1, 10, 11], 10),
      unopenedPenalty: pick(r.unopenedPenalty, [null, 100, 200], null),
      pickupBeforeOpening: flag("pickupBeforeOpening"), layoffOnAnyPlayer: flag("layoffOnAnyPlayer"),
      jokerSwap: flag("jokerSwap"), burnFourCardSet: flag("burnFourCardSet"),
    },
  };
}

export function cleanAction(input: unknown): Action {
  const a = (input ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v.slice(0, 40) : fail("That move is not valid."));
  switch (a.type) {
    case "drawStock": case "takeDiscard": case "returnDiscard": return { type: a.type };
    case "discard": return { type: a.type, cardId: text(a.cardId) };
    case "layoff": case "swapJoker": return { type: a.type, cardId: text(a.cardId), meldId: text(a.meldId) };
    case "meld": {
      const groups = Array.isArray(a.groups) && a.groups.length <= 8 ? a.groups : fail("That move is not valid.");
      return { type: a.type, groups: groups.map((g: unknown) => (Array.isArray(g) && g.length <= 14 ? g.map(text) : fail("That move is not valid."))) };
    }
    default: return fail("That move is not valid.");
  }
}

const freshName = (name: string, seats: Seat[], except = -1): string => {
  const taken = (n: string) => seats.some((s, i) => i !== except && s.name.toLowerCase() === n.toLowerCase());
  if (!taken(name)) return name;
  for (let i = 2; ; i++) if (!taken(`${name} ${i}`)) return `${name} ${i}`;
};

export const newRoom = (code: string, seat: Seat, settings: Settings, now: number): Room =>
  ({ code, version: 1, host: 0, settings, seats: [seat], game: null, movedAt: now });

/** A seat before the game starts, or the place of a computer player once it has. */
export function join(room: Room, seat: Seat): Change {
  const next = structuredClone(room);
  if (!next.game) {
    if (next.seats.length >= next.settings.size) fail("This table is full.");
    next.seats.push({ ...seat, name: freshName(seat.name, next.seats) });
    return { room: next, states: [] };
  }
  const at = next.seats.findIndex((s) => s.bot);
  if (at < 0) fail("This table is full.");
  next.seats[at] = { ...seat, name: freshName(seat.name, next.seats, at) };
  next.game.players[at]!.name = next.seats[at]!.name;
  return { room: next, states: [next.game] };
}

export function leave(room: Room, seat: number, now: number): Change {
  const next = structuredClone(room);
  if (next.game) next.seats[seat] = { ...next.seats[seat]!, bot: true, tokenHash: "", channel: "" };
  else next.seats.splice(seat, 1);
  if (!next.seats.some((s) => !s.bot)) return { room: null, states: [] };
  if (next.host === seat || !next.seats[next.host] || next.seats[next.host]!.bot) next.host = next.seats.findIndex((s) => !s.bot);
  else if (!next.game && seat < next.host) next.host--;
  return advance(next, now, next.game ? [next.game] : []);
}

export function kick(room: Room, by: number, seat: number, now: number): Change {
  if (by !== room.host) fail("Only the host can remove a player.");
  if (room.game) fail("The game has started.");
  if (seat === by || !room.seats[seat]) fail("That seat is empty.");
  return leave(room, seat, now);
}

/** Turns the other three seats, so the host sits across from someone else. */
export function changePartners(room: Room, by: number): Change {
  if (by !== room.host) fail("Only the host can change partners.");
  if (room.game || room.seats.length < 3) fail("Partners can change once three people are here.");
  const next = structuredClone(room);
  const [host] = next.seats.splice(next.host, 1);
  next.seats = [host!, ...next.seats.slice(1), next.seats[0]!];
  next.host = 0;
  return { room: next, states: [] };
}

export function start(room: Room, by: number, now: number): Change {
  if (by !== room.host) fail("Only the host can start the game.");
  if (room.game) fail("The game has started.");
  const next = structuredClone(room);
  while (next.seats.length < next.settings.size) {
    const name = BOT_NAMES.find((n) => !next.seats.some((s) => s.name.toLowerCase() === n.toLowerCase()))!;
    next.seats.push({ name, bot: true, tokenHash: "", channel: "" });
  }
  const { rules, teams, rounds } = next.settings;
  next.game = createGame({ names: next.seats.map((s) => s.name), rules, teams, rounds, seed: "secure" });
  return advance(next, now, [next.game]);
}

export function act(room: Room, seat: number, action: Action, now: number): Change {
  if (!room.game) fail("The game has not started.");
  const game = applyAction(room.game!, playerId(seat), action);
  return advance({ ...room, game }, now, [game]);
}

export function nextRound(room: Room, now: number): Change {
  if (!room.game) fail("The game has not started.");
  const game = startNextRound(room.game!);
  return advance({ ...room, game }, now, [game]);
}

/** Back to the lobby with the same people, ready for another match. */
export function again(room: Room): Change {
  if (room.game?.phase !== "matchEnd") fail("The match is not over.");
  const next = structuredClone(room);
  const host = next.seats[next.host]!;
  next.seats = next.seats.filter((s) => !s.bot);
  next.host = next.seats.indexOf(host);
  next.game = null;
  return { room: next, states: [] };
}

/** Plays one turn for a person who has stopped responding. They keep their seat. */
export function nudge(room: Room, by: number, now: number): Change {
  const { game } = room;
  if (!playing(game)) return fail("Nobody is being waited for.");
  if (seatOf(game) === by) fail("It is your turn.");
  if (now - room.movedAt < IDLE_MS) fail("Give them a little longer.");
  const states: GameState[] = [];
  let state = game;
  while (playing(state) && seatOf(state) === seatOf(game)) { state = botMove(state); states.push(state); }
  return advance({ ...room, game: state }, now, states);
}

const botMove = (game: GameState): GameState => {
  const id = playerId(seatOf(game));
  return applyAction(game, id, chooseAction(viewFor(game, id)));
};

/** Computer players move at once; the browsers replay their moves at a readable pace. */
function advance(room: Room, now: number, states: GameState[]): Change {
  let game = room.game;
  while (playing(game) && room.seats[seatOf(game)]!.bot) { game = botMove(game); states.push(game); }
  return { room: { ...room, game, movedAt: now }, states };
}

/** The log only feeds the last-move line, so shared tables do not send all of it. */
const slim = (game: GameState, seat: number): PlayerView => {
  const view = viewFor(game, playerId(seat));
  return { ...view, log: view.log.slice(-1) };
};

export function snapshotFor(room: Room, seat: number, states: GameState[], now: number): Snapshot {
  const shown = states.length ? states : room.game ? [room.game] : [];
  return {
    code: room.code, version: room.version, you: seat, host: room.host, channel: room.seats[seat]!.channel,
    settings: room.settings, seats: room.seats.map(({ name, bot }) => ({ name, bot })),
    frames: shown.slice(-24).map((g) => slim(g, seat)), idleMs: Math.max(0, now - room.movedAt),
  };
}
