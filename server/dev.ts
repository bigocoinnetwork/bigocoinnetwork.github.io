import { createServer } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { handle, type Backend } from "../src/online/service";
import type { Room } from "../src/online/room";

// Local stand-in for Supabase: the same service, with tables in memory and the same live-message format.
const rooms = new Map<string, Room>();
const listeners = new Map<string, Set<WebSocket>>();
const db: Backend = {
  load: async (code) => structuredClone(rooms.get(code) ?? null),
  insert: async (room) => !rooms.has(room.code) && !!rooms.set(room.code, room),
  replace: async (code, from, room) => {
    if (rooms.get(code)?.version !== from) return false;
    if (room) rooms.set(code, room); else rooms.delete(code);
    return true;
  },
  notify: async (messages) => {
    for (const { channel, snapshot } of messages) {
      const topic = `realtime:konkhan-${channel}`;
      for (const ws of listeners.get(topic) ?? []) ws.send(JSON.stringify({ topic, event: "broadcast", payload: { type: "broadcast", event: "table", payload: snapshot }, ref: null }));
    }
  },
};

const server = createServer(async (req, res) => {
  let text = "";
  for await (const part of req) text += part;
  res.setHeader("access-control-allow-origin", "*").setHeader("content-type", "application/json");
  res.end(JSON.stringify(await handle(JSON.parse(text || "{}"), db)));
});
new WebSocketServer({ server }).on("connection", (ws) => {
  ws.on("message", (data) => {
    const m = JSON.parse(String(data)) as { topic: string; event: string; ref: string };
    if (m.event === "phx_join") listeners.set(m.topic, (listeners.get(m.topic) ?? new Set()).add(ws));
    ws.send(JSON.stringify({ topic: m.topic, event: "phx_reply", payload: { status: "ok", response: {} }, ref: m.ref }));
  });
  ws.on("close", () => { for (const set of listeners.values()) set.delete(ws); });
});
const port = Number(process.env.PORT ?? 8787);
server.listen(port, () => console.log(`Table server on http://localhost:${port}`));
