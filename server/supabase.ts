import { handle, type Backend } from "../src/online/service";
import type { Room } from "../src/online/room";

// The Supabase edge function. It is the only thing that can read the tables: browsers have no access to them.
declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (req: globalThis.Request) => Promise<globalThis.Response>): void };

const url = Deno.env.get("SUPABASE_URL")!;
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const headers = { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" };
const MAX_TABLES = 2000;

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${url}/rest/v1/rpc/${name}`, { method: "POST", headers, body: JSON.stringify(args) });
  if (!res.ok) throw new Error(`${name}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

const db: Backend = {
  load: (code) => rpc<Room | null>("konkhan_load", { p_code: code }),
  insert: (room) => rpc<boolean>("konkhan_insert", { p_room: room, p_max: MAX_TABLES }),
  replace: (code, from, room) => rpc<boolean>("konkhan_replace", { p_code: code, p_from: from, p_room: room }),
  async notify(messages) {
    if (!messages.length) return;
    await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: "POST", headers,
      body: JSON.stringify({ messages: messages.map((m) => ({ topic: `konkhan-${m.channel}`, event: "table", payload: m.snapshot })) }),
    });
  },
};

const ORIGINS = ["https://konkhan.fiksuapp.com"];

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  const cors = {
    "access-control-allow-origin": ORIGINS.includes(origin) ? origin : ORIGINS[0]!,
    "access-control-allow-headers": "content-type, apikey, authorization", "access-control-max-age": "86400", vary: "origin",
  };
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "Use POST." });
  const text = await req.text();
  if (text.length > 4000) return reply(413, { error: "That request is too large." });
  let body: unknown;
  try { body = JSON.parse(text); } catch { return reply(400, { error: "That request is not valid." }); }
  try { return reply(200, await handle(body, db)); }
  catch (e) { console.error(e); return reply(500, { error: "The table server had a problem. Try again." }); }
});
