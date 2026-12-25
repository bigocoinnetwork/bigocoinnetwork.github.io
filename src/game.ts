import { createDeck, seededRandom, shuffle, type Card } from "./cards";
import {
  CLASSIC, extendMeld, handPoints, isBurned, meldPoints, resolveMeld, swapJoker,
  type Meld, type ResolvedMeld, type Ruleset,
} from "./rules";

export type Player = { id: string; name: string; hand: Card[]; opened: boolean; total: number; team: number };
export type RoundResult = { round: number; winnerId?: string; points: Record<string, number> };
export type Turn = {
  /** Card drawn this turn, and from where. */
  drawnId?: string;
  from?: "stock" | "discard";
  /** Taken from the discard before opening: must be part of this turn's opening. */
  mustUseId?: string;
  /** The player put the discard back and must now use the stock. */
  discardRefused?: boolean;
};
export type LogEntry = {
  round: number; playerId: string;
  type: "stock" | "take" | "return" | "open" | "meld" | "layoff" | "swap" | "burn" | "discard" | "win" | "blocked";
  card?: Card; points?: number;
};
/** A number replays exactly. "secure" cannot be guessed from a dealt hand, so shared tables must use it. */
export type Seed = number | "secure";
export type GameState = {
  players: Player[]; teams: boolean; rules: Ruleset; rounds: number; round: number;
  starter: number; current: number; phase: "draw" | "play" | "roundEnd" | "matchEnd";
  stock: Card[]; discard: Card[]; melds: Meld[]; turn: Turn;
  results: RoundResult[]; log: LogEntry[]; seed: Seed; nextMeldId: number;
};
export type Action =
  | { type: "drawStock" }
  | { type: "takeDiscard" }
  | { type: "returnDiscard" }
  /** One or more melds, each a list of card ids. The first laydown must reach the opening points. */
  | { type: "meld"; groups: string[][] }
  | { type: "layoff"; cardId: string; meldId: string }
  | { type: "swapJoker"; cardId: string; meldId: string }
  | { type: "discard"; cardId: string };

export class RuleError extends Error {}
function fail(message: string): never { throw new RuleError(message); }

export type GameOptions = { names: string[]; rules?: Ruleset; teams?: boolean; rounds?: number; seed: Seed };

export function createGame({ names, rules = CLASSIC, teams = false, rounds = 6, seed }: GameOptions): GameState {
  if (names.length < 2 || names.length > 4) fail("Kon Khan supports 2–4 players.");
  if (teams && names.length !== 4) fail("Team play needs four players.");
  return deal({
    players: names.map((name, i) => ({ id: `p${i + 1}`, name, hand: [], opened: false, total: 0, team: teams ? i % 2 : i })),
    teams, rules, rounds, round: 1, starter: 0, current: 0, phase: "play",
    stock: [], discard: [], melds: [], turn: {}, results: [], log: [], seed, nextMeldId: 1,
  });
}

function deal(state: GameState): GameState {
  const deck = shuffle(createDeck(), nextRandom(state));
  for (const p of state.players) { p.hand = deck.splice(-state.rules.dealCount); p.opened = false; }
  // The starting player holds one extra card and begins by playing, not drawing.
  state.players[state.starter]!.hand.push(deck.pop()!);
  return Object.assign(state, { stock: deck, discard: [], melds: [], turn: {}, log: [], current: state.starter, phase: "play" });
}

/** A fresh generator per shuffle, advancing the stored seed. */
function nextRandom(state: GameState): () => number {
  if (state.seed === "secure") return () => crypto.getRandomValues(new Uint32Array(1))[0]! / 4294967296;
  const random = seededRandom(state.seed);
  state.seed = Math.floor(random() * 4294967296);
  return random;
}

export function startNextRound(state: GameState): GameState {
  if (state.phase !== "roundEnd") fail("The round is still being played.");
  const next = structuredClone(state);
  next.round++;
  next.starter = (next.starter + 1) % next.players.length;
  return deal(next);
}

/** The only way to change a round. Returns a new state, or throws RuleError and changes nothing. */
export function applyAction(state: GameState, playerId: string, action: Action): GameState {
  if (state.phase === "roundEnd" || state.phase === "matchEnd") fail("The round has finished.");
  if (state.players[state.current]?.id !== playerId) fail("It is not your turn.");
  const s = structuredClone(state);
  const player = s.players[s.current]!;
  const log = (type: LogEntry["type"], extra: Partial<LogEntry> = {}) => { s.log.push({ round: s.round, playerId, type, ...extra }); };

  if (action.type === "drawStock" || action.type === "takeDiscard") {
    if (s.phase !== "draw") fail("You have already drawn.");
  } else if (s.phase !== "play") fail("Draw a card first.");

  switch (action.type) {
    case "drawStock": {
      if (!s.stock.length) recycle(s);
      const card = s.stock.pop();
      if (!card) { log("blocked"); return finishRound(s); }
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
      s.turn = { drawnId: card.id, from: "discard", ...(player.opened ? {} : { mustUseId: card.id }) };
      s.phase = "play";
      log("take", { card });
      return s;
    }
    case "returnDiscard": {
      if (!s.turn.mustUseId) fail("There is no card to return.");
      const card = takeFromHand(player, s.turn.mustUseId!);
      s.discard.push(card);
      s.turn = { discardRefused: true };
      s.phase = "draw";
      log("return", { card });
      return s;
    }
    case "meld": {
      if (!action.groups.length) fail("Choose cards to lay down.");
      const melds = action.groups.map((ids): ResolvedMeld =>
        resolveMeld(ids.map((id) => takeFromHand(player, id)), s.rules) ?? fail("Those cards do not form a valid set or run."));
      const points = melds.reduce((sum, m) => sum + meldPoints(m, s.rules), 0);
      if (!player.opened) {
        if (points < s.rules.openingPoints) fail(`Your first laydown needs ${s.rules.openingPoints} points. This one has ${points}.`);
        if (s.turn.mustUseId && !action.groups.flat().includes(s.turn.mustUseId)) fail("Your opening must use the card you took from the discard pile.");
      }
      requireDiscardLeft(s, player);
      log(player.opened ? "meld" : "open", { points });
      player.opened = true;
      delete s.turn.mustUseId;
      for (const m of melds) placeMeld(s, { ...m, id: `m${s.nextMeldId++}`, owner: playerId }, log);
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
      if (!player.hand.length) { log("win"); return finishRound(s, playerId); }
      s.current = (s.current + 1) % s.players.length;
      s.phase = "draw";
      s.turn = {};
      return s;
    }
  }
}

export const canTouch = (s: { rules: Ruleset; players: Pick<Player, "id" | "team">[] }, player: Pick<Player, "team">, meld: Meld): boolean =>
  s.rules.layoffOnAnyPlayer || s.players.find((p) => p.id === meld.owner)?.team === player.team;

const isReturn = (s: GameState, cardId: string) => s.rules.noReturnDiscard && s.turn.from === "discard" && s.turn.drawnId === cardId;

function takeFromHand(player: Player, cardId: string): Card {
  const i = player.hand.findIndex((c) => c.id === cardId);
  if (i < 0) fail("That card is not in your hand.");
  return player.hand.splice(i, 1)[0]!;
}

function findMeld(s: GameState, id: string): { index: number; meld: Meld } {
  const index = s.melds.findIndex((m) => m.id === id);
  return { index, meld: s.melds[index] ?? fail("That meld is no longer on the table.") };
}

/** Every turn, the winning one included, ends with a legal discard. */
function requireDiscardLeft(s: GameState, player: Player): void {
  if (!player.hand.some((c) => !isReturn(s, c.id))) fail("Keep one card to discard.");
}

function placeMeld(s: GameState, meld: Meld, log: (t: LogEntry["type"]) => void, index = s.melds.length): void {
  if (!isBurned(meld, s.rules)) { s.melds.splice(index, 0, meld); return; }
  // Burned cards go under the discard pile, so they return to play only when the stock is rebuilt.
  s.discard.unshift(...meld.slots.map((x) => x.card));
  log("burn");
}

function recycle(s: GameState): void {
  const top = s.discard.pop();
  s.stock = shuffle(s.discard, nextRandom(s));
  s.discard = top ? [top] : [];
}

function finishRound(s: GameState, winnerId?: string): GameState {
  const points: Record<string, number> = {};
  for (const p of s.players) {
    points[p.id] = p.id === winnerId ? s.rules.winnerBonus
      : !p.opened && s.rules.unopenedPenalty !== null ? s.rules.unopenedPenalty : handPoints(p.hand, s.rules);
    p.total += points[p.id]!;
  }
  s.results.push({ round: s.round, winnerId, points });
  s.turn = {};
  s.phase = s.round >= s.rounds ? "matchEnd" : "roundEnd";
  return s;
}

/** Sides ordered best first: the lowest total wins. */
export function standings(state: { players: Pick<Player, "id" | "name" | "team" | "total">[] }): { team: number; names: string[]; ids: string[]; total: number }[] {
  const sides = new Map<number, { team: number; names: string[]; ids: string[]; total: number }>();
  for (const p of state.players) {
    const side = sides.get(p.team) ?? { team: p.team, names: [], ids: [], total: 0 };
    side.names.push(p.name); side.ids.push(p.id); side.total += p.total;
    sides.set(p.team, side);
  }
  return [...sides.values()].sort((a, b) => a.total - b.total);
}

export type PlayerView = Omit<GameState, "players" | "stock" | "seed"> & {
  me: string; hand: Card[]; stockCount: number;
  players: (Omit<Player, "hand"> & { count: number })[];
};

/** What one player may know. Opponents' hands, the stock order and the shuffle seed never leave the engine. */
export function viewFor(state: GameState, playerId: string): PlayerView {
  const { players, stock, seed: _seed, ...open } = state;
  const me = players.find((p) => p.id === playerId) ?? fail("Unknown player.");
  return {
    ...open, me: playerId, hand: me.hand, stockCount: stock.length,
    // Buried discards are hidden too; only the top card matters.
    discard: state.discard.slice(-1),
    turn: players[state.current]?.id === playerId ? state.turn : {},
    players: players.map(({ hand, ...p }) => ({ ...p, count: hand.length })),
  };
}
