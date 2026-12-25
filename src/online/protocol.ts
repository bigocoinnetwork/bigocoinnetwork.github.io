import type { Action, PlayerView } from "../game";
import type { Ruleset } from "../rules";

export type Settings = { size: number; teams: boolean; rounds: number; rules: Ruleset };
export type SeatInfo = { name: string; bot: boolean };

/** Everything one person at a table is told. `frames` replays the moves since the last snapshot, oldest first. */
export type Snapshot = {
  code: string; version: number; you: number; host: number; channel: string;
  settings: Settings; seats: SeatInfo[]; frames: PlayerView[];
  /** How long the table has waited for the current move, when this was sent. */
  idleMs: number;
};

export type Request =
  | { op: "create"; name: string; settings: Settings }
  | { op: "join"; code: string; name: string }
  | ({ code: string; token: string } & (
    | { op: "view" | "leave" | "partners" | "start" }
    | { op: "kick"; seat: number }
    | { op: "act"; version: number; action: Action }
    | { op: "next" | "again" | "nudge"; version: number }));

/** `gone` means this browser no longer has a seat at that table. */
export type Response = { snapshot?: Snapshot; token?: string; error?: string; gone?: boolean };

/** Others may play for someone who has not moved for this long. */
export const IDLE_MS = 45_000;
/** No letters or digits that look or sound alike. */
export const CODE_LETTERS = "ACDEFGHJKMNPQRTUVWXY34679";
export const CODE_LENGTH = 6;
export const cleanCode = (text: string) => [...text.toUpperCase()].filter((c) => CODE_LETTERS.includes(c)).join("").slice(0, CODE_LENGTH);
