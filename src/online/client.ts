import { useCallback, useEffect, useRef, useState } from "react";
import type { PlayerView } from "../game";
import { ONLINE_KEY, ONLINE_URL } from "./address";
import type { Request, Response, Snapshot } from "./protocol";

const URL_BASE = import.meta.env.VITE_ONLINE_URL ?? ONLINE_URL;
const KEY = import.meta.env.VITE_ONLINE_KEY ?? ONLINE_KEY;
export const onlineReady = !!URL_BASE;

export type Session = { code: string; token: string };
const STORE = "konkhan.online.v1";
export function loadSession(): Session | null {
  try { return JSON.parse(localStorage.getItem(STORE) ?? "null") as Session | null; } catch { return null; }
}
export function saveSession(session: Session | null) {
  try { session ? localStorage.setItem(STORE, JSON.stringify(session)) : localStorage.removeItem(STORE); } catch { /* the seat still works until this page closes */ }
}

export async function ask(request: Request): Promise<Response> {
  try {
    // Running beside the database makes a move about four times faster for players far from it.
    // Plain text needs no permission check first, which would double the requests.
    const res = await fetch(`${URL_BASE}/functions/v1/konkhan?forceFunctionRegion=eu-central-1`, { method: "POST", headers: { "content-type": "text/plain" }, body: JSON.stringify(request), signal: AbortSignal.timeout(12_000) });
    const body = (await res.json()) as Response;
    return res.ok || body.error ? body : { error: "The table server had a problem. Try again." };
  } catch {
    return { error: "No connection to the table. Check your internet and try again." };
  }
}

/** Listens on this seat's private channel (Supabase Realtime), reconnecting until stopped. */
function listen(channel: string, onTable: (s: Snapshot) => void, onLive: (live: boolean) => void): () => void {
  let socket: WebSocket | null = null, beat = 0, retry = 0, tries = 0, stopped = false;
  const topic = `realtime:konkhan-${channel}`;
  const connect = () => {
    const ws = new WebSocket(`${URL_BASE.replace(/^http/, "ws")}/realtime/v1/websocket?apikey=${encodeURIComponent(KEY)}&vsn=1.0.0`);
    socket = ws;
    let ref = 0, unanswered = 0;
    const send = (to: string, event: string, payload: unknown) => ws.send(JSON.stringify({ topic: to, event, payload, ref: String(++ref) }));
    ws.onopen = () => {
      send(topic, "phx_join", { config: { broadcast: { self: false, ack: false }, presence: { key: "" }, postgres_changes: [], private: false } });
      beat = window.setInterval(() => { if (unanswered++ > 1) ws.close(); else send("phoenix", "heartbeat", {}); }, 25_000);
    };
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as { topic: string; event: string; payload: { status?: string; event?: string; payload?: Snapshot } };
      unanswered = 0;
      if (m.topic !== topic) return;
      if (m.event === "phx_reply" && m.payload.status === "ok") { tries = 0; onLive(true); }
      else if (m.event === "broadcast" && m.payload.event === "table" && m.payload.payload) onTable(m.payload.payload);
      else if (m.event === "phx_error" || m.event === "phx_close" || m.payload.status === "error") ws.close();
    };
    ws.onclose = () => {
      clearInterval(beat);
      if (stopped || socket !== ws) return;
      onLive(false);
      retry = window.setTimeout(connect, Math.min(15_000, 1000 * 2 ** tries++));
    };
  };
  connect();
  return () => { stopped = true; clearTimeout(retry); clearInterval(beat); socket?.close(); };
}

const PACE = 750;
type Body = Request extends infer R ? (R extends { token: string } ? Omit<R, "code" | "token" | "version"> : never) : never;

/** Keeps one seat in step with its table: live messages, a slow check in case one is lost, and moves replayed at a readable pace. */
export function useTable(session: Session, first: Snapshot | null, onGone: () => void) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(first);
  const [queue, setQueue] = useState<PlayerView[]>(first?.frames ?? []);
  const [live, setLive] = useState(false);
  const [waitingSince, setWaitingSince] = useState(() => Date.now() - (first?.idleMs ?? 0));
  const version = useRef(first?.version ?? 0);
  const gone = useRef(onGone);
  gone.current = onGone;

  const accept = useCallback((s: Snapshot) => {
    if (s.version <= version.current) return;
    const missed = version.current !== 0 && s.version > version.current + 1;
    const fresh = version.current === 0;
    version.current = s.version;
    setSnapshot(s);
    setWaitingSince(Date.now() - s.idleMs);
    setQueue((q) => (!s.frames.length ? [] : missed || fresh ? s.frames.slice(-1) : [...q, ...s.frames]));
  }, []);

  const request = useCallback(async (body: Body): Promise<string | null> => {
    const r = await ask({ ...body, ...session, version: version.current } as Request);
    if (r.gone) { gone.current(); return null; }
    if (r.snapshot) accept(r.snapshot);
    return r.error ?? null;
  }, [session, accept]);

  const channel = snapshot?.channel;
  useEffect(() => (channel ? listen(channel, accept, (on) => { setLive(on); if (on) void request({ op: "view" }); }) : undefined), [channel, accept, request]);
  useEffect(() => {
    const check = () => { if (document.visibilityState === "visible") void request({ op: "view" }); };
    check();
    const timer = setInterval(check, live ? 60_000 : 4000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", check); window.removeEventListener("online", check); };
  }, [live, request]);
  useEffect(() => {
    if (queue.length < 2) return;
    const timer = setTimeout(() => setQueue((q) => (q.length > 1 ? q.slice(1) : q)), PACE);
    return () => clearTimeout(timer);
  }, [queue]);

  return { snapshot, view: queue[0] ?? null, replaying: queue.length > 1, live, waitingSince, request };
}
