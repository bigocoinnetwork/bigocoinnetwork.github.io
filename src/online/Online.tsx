import { useEffect, useRef, useState } from "react";
import { Table } from "../Table";
import { useTable, type Session } from "./client";
import { CODE_LENGTH, cleanCode, IDLE_MS, type Snapshot } from "./protocol";

export function JoinPage({ name, setName, invite, onJoin, onOpen }: { name: string; setName: (n: string) => void; invite: string; onJoin: (code: string) => Promise<string | null>; onOpen: () => void }) {
  const [code, setCode] = useState(invite);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (invite) setCode(invite); }, [invite]);
  const join = async () => { setBusy(true); setError(null); const refused = await onJoin(code); if (refused) { setError(refused); setBusy(false); } };
  return <form className="page" onSubmit={(e) => { e.preventDefault(); void join(); }}>
    <h1>{invite ? "Join the family table" : "Play with family"}</h1>
    <label className="field"><span>Your name</span><input value={name} maxLength={16} required autoComplete="given-name" onChange={(e) => setName(e.target.value)} /></label>
    <label className="field"><span>Table code</span><input className="code" value={code} required minLength={CODE_LENGTH} autoComplete="off" autoCapitalize="characters" spellCheck={false} onChange={(e) => setCode(cleanCode(e.target.value))} /></label>
    {error && <p className="bad" role="alert">{error}</p>}
    <button className="primary big" disabled={busy}>{busy ? "Joining" : "Join the table"}</button>
    {!invite && <div className="other"><p className="note">No code yet? Open a table, then send its link to your family.</p><button type="button" className="secondary" onClick={onOpen}>Open a table</button></div>}
  </form>;
}

export function OnlineTable({ session, first, onHome, onGone }: { session: Session; first: Snapshot | null; onHome: () => void; onGone: () => void }) {
  const { snapshot, view, replaying, live, waitingSince, request } = useTable(session, first, onGone);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [idle, setIdle] = useState(false);
  const [slow, setSlow] = useState(false);

  const waitedOn = view && !replaying && (view.phase === "draw" || view.phase === "play") ? view.current : -1;
  const absent = snapshot && waitedOn >= 0 && waitedOn !== snapshot.you && !snapshot.seats[waitedOn]!.bot ? snapshot.seats[waitedOn]!.name : null;
  useEffect(() => {
    setIdle(false);
    if (!absent) return;
    const timer = setTimeout(() => setIdle(true), Math.max(0, waitingSince + IDLE_MS + 1000 - Date.now()));
    return () => clearTimeout(timer);
  }, [absent, waitingSince]);
  // Connecting takes a moment, so say it is lost only when it stays that way.
  useEffect(() => {
    if (live) { setSlow(false); return; }
    const timer = setTimeout(() => setSlow(true), 5000);
    return () => clearTimeout(timer);
  }, [live]);
  const run = async (body: Parameters<typeof request>[0]) => setError(await request(body));

  const exit = leaving && <LeaveDialog started={!!view} onStay={() => setLeaving(false)} onHome={onHome}
    onLeave={async () => { const refused = await request({ op: "leave" }); if (refused) { setLeaving(false); setError(refused); } }} />;

  if (!snapshot) return <div className="shell"><main><div className="page"><h1>Finding your table</h1>
    {slow && <p className="note">This is taking longer than usual. Check your internet connection.</p>}
    <button className="secondary" onClick={onHome}>Home</button></div></main></div>;
  if (!view) return <><Lobby snapshot={snapshot} error={error} onLeave={() => setLeaving(true)} run={run} />{exit}</>;

  const notice = error ? <p className="notice bad" role="alert">{error}</p>
    : slow ? <p className="notice">Live updates are reconnecting. The table still refreshes every few seconds.</p>
    : idle && absent ? <p className="notice"><span>{absent} has not moved for a while.</span><button onClick={() => void run({ op: "nudge" })}>Play this turn for {absent}</button></p> : null;
  return <>
    <Table view={view} busy={replaying} notice={notice} send={(action) => { setError(null); return request({ op: "act", action }); }}
      onNext={() => void run({ op: "next" })} onAgain={() => void run({ op: "again" })} onLeave={() => setLeaving(true)} />
    {exit}
  </>;
}

function Lobby({ snapshot: s, error, onLeave, run }: { snapshot: Snapshot; error: string | null; onLeave: () => void; run: (body: { op: "start" | "partners" } | { op: "kick"; seat: number }) => Promise<void> }) {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const { size, teams, rounds, rules } = s.settings;
  const host = s.you === s.host;
  const empty = size - s.seats.length;
  const link = `${location.origin}${location.pathname}#${s.code}`;
  const share = async () => {
    if (navigator.share && matchMedia("(pointer: coarse)").matches) { await navigator.share({ title: "Kon Khan", text: "Join our Kon Khan table", url: link }).catch(() => undefined); return; }
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { /* the link is on the page to copy by hand */ }
  };
  const start = async () => { setBusy(true); await run({ op: "start" }); setBusy(false); };
  return <div className="shell"><main><section className="page lobby">
    <h1>{host ? "Your table is open" : `${s.seats[s.host]!.name}'s table`}</h1>
    <div className="ticket"><span>Table code</span><strong>{s.code}</strong><small>{link}</small>
      <button className="secondary" onClick={() => void share()}>{copied ? "Link copied" : "Send the link"}</button></div>
    <div className="places"><h2>{s.seats.length} of {size} here</h2>
      <ul aria-live="polite">{Array.from({ length: size }, (_, i) => {
        const p = s.seats[i];
        const notes = [i === s.you && p ? "you" : "", i === s.host && p ? "host" : "", teams ? `team ${(i % 2) + 1}` : ""].filter(Boolean).join(", ");
        return <li key={i} className={p ? "" : "free"}><strong>{p?.name ?? "Empty seat"}</strong>{notes && <small>{notes}</small>}
          {host && p && i !== s.you && <button onClick={() => void run({ op: "kick", seat: i })} aria-label={`Remove ${p.name}`}>Remove</button>}</li>;
      })}</ul>
      {host && teams && s.seats.length > 2 && <button onClick={() => void run({ op: "partners" })}>Change partners</button>}</div>
    <p className="note">{rules.name} rules, {rounds} {rounds === 1 ? "round" : "rounds"}, {rules.openingPoints} points to open{teams ? ", two against two" : ""}.</p>
    {error && <p className="bad" role="alert">{error}</p>}
    {host ? <>{empty > 0 && <p className="note">If you start now, {empty === 1 ? "a computer player takes the empty seat" : `computer players take the ${empty} empty seats`}. Family can still take over a computer's seat later.</p>}
      <div className="actions"><button className="primary big" disabled={busy} onClick={() => void start()}>Deal the cards</button><button className="secondary" onClick={onLeave}>Leave</button></div></>
      : <><p className="lead">Waiting for {s.seats[s.host]!.name} to deal the cards.</p><button className="secondary" onClick={onLeave}>Leave</button></>}
  </section></main></div>;
}

function LeaveDialog({ started, onStay, onHome, onLeave }: { started: boolean; onStay: () => void; onHome: () => void; onLeave: () => Promise<void> }) {
  const box = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { box.current?.showModal(); }, []);
  return <dialog ref={box} onCancel={(e) => { e.preventDefault(); onStay(); }}>
    <h2>Leave the table?</h2>
    <p>You can go home and keep your seat, then return from the front page.{started ? " If you give it up, a computer player takes over your cards." : ""}</p>
    <div className="actions"><button className="primary" onClick={onStay}>Stay</button><button className="secondary" onClick={onHome}>Keep my seat</button>
      <button disabled={busy} onClick={() => { setBusy(true); void onLeave(); }}>Give up my seat</button></div>
  </dialog>;
}
