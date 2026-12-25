import { useEffect, useState } from "react";
import { describeRules } from "./describe";
import { Intro } from "./Intro";
import { createGame, type GameState } from "./game";
import { RULESETS, type Ruleset } from "./rules";
import { LocalTable } from "./Table";
import { ask, loadSession, onlineReady, saveSession, type Session } from "./online/client";
import { CODE_LENGTH, cleanCode, type Snapshot } from "./online/protocol";
import { JoinPage, OnlineTable } from "./online/Online";

const SAVE = "konkhan.game.v1";
const PREFS = "konkhan.prefs.v1";
type Preset = keyof typeof RULESETS | "custom";
type Prefs = { name: string; players: number; teams: boolean; rounds: number; preset: Preset; custom: Ruleset };
const DEFAULTS: Prefs = { name: "", players: 4, teams: false, rounds: 3, preset: "classic", custom: { ...RULESETS.classic, name: "Our family" } };

function load<T>(key: string): T | null {
  try { return JSON.parse(localStorage.getItem(key) ?? "null") as T | null; } catch { return null; }
}
function save(key: string, value: unknown) {
  try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage can be blocked; the game still works */ }
}
const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]!;
const rulesOf = (p: Prefs) => (p.preset === "custom" ? p.custom : RULESETS[p.preset]);

const invited = () => { const code = cleanCode(location.hash); return onlineReady && location.hash.length === CODE_LENGTH + 1 && code.length === CODE_LENGTH ? code : ""; };
const setHash = (code: string) => history.replaceState(null, "", code ? `#${code}` : location.pathname + location.search);

type Screen = "home" | "setup" | "rules" | "table" | "join" | "online";

export function App() {
  const [session, setSession] = useState<Session | null>(() => (onlineReady ? loadSession() : null));
  const [first, setFirst] = useState<Snapshot | null>(null);
  const [invite, setInvite] = useState(invited);
  const [screen, setScreen] = useState<Screen>(() => (!invite ? "home" : invite === session?.code ? "online" : "join"));
  const [shared, setShared] = useState(false);
  const [game, setGame] = useState<GameState | null>(() => load(SAVE));
  const [prefs, setPrefs] = useState<Prefs>(() => ({ ...DEFAULTS, ...load<Prefs>(PREFS) }));
  useEffect(() => save(SAVE, game), [game]);
  useEffect(() => save(PREFS, prefs), [prefs]);
  useEffect(() => { window.scrollTo(0, 0); }, [screen]);

  useEffect(() => {
    const follow = () => { const code = invited(); if (code) { setInvite(code); setScreen(code === session?.code ? "online" : "join"); } };
    addEventListener("hashchange", follow);
    return () => removeEventListener("hashchange", follow);
  }, [session]);
  const sit = (next: Session | null, snapshot: Snapshot | null = null) => {
    saveSession(next); setSession(next); setFirst(snapshot); setInvite(""); setHash(next?.code ?? "");
    setScreen(next ? "online" : "home");
  };
  const join = async (code: string): Promise<string | null> => {
    const r = await ask({ op: "join", code, name: prefs.name });
    if (r.token && r.snapshot) sit({ code: r.snapshot.code, token: r.token }, r.snapshot);
    return r.error ?? null;
  };
  const openTable = async (): Promise<string | null> => {
    const r = await ask({ op: "create", name: prefs.name, settings: { size: prefs.players, teams: prefs.teams && prefs.players === 4, rounds: prefs.rounds, rules: rulesOf(prefs) } });
    if (r.token && r.snapshot) sit({ code: r.snapshot.code, token: r.token }, r.snapshot);
    return r.error ?? null;
  };
  const newGame = (online: boolean) => { setShared(online); setScreen("setup"); };

  const start = () => {
    const names = [prefs.name.trim() || "You", "Ashur", "Ninwe", "Sargon"].slice(0, prefs.players);
    setGame(createGame({ names, rules: rulesOf(prefs), teams: prefs.teams && prefs.players === 4, rounds: prefs.rounds, seed: newSeed() }));
    setScreen("table");
  };

  if (screen === "table" && game) return <LocalTable game={game} setGame={setGame} onLeave={() => setScreen("home")} onAgain={() => { setGame(null); setScreen("setup"); }} />;
  if (screen === "online" && session) return <OnlineTable key={session.token} session={session} first={first} onHome={() => { setHash(""); setFirst(null); setScreen("home"); }} onGone={() => sit(null)} />;
  const unfinished = game && game.phase !== "matchEnd";

  return <div className={`shell ${screen}`}>
    <header>
      <button className="brand" onClick={() => setScreen("home")}><span className="mark" lang="syr" aria-hidden="true">ܟ</span><span className="wordmark">Kon Khan</span></button>
      <nav><button onClick={() => setScreen("rules")}>Rules</button><button onClick={() => newGame(false)}>New game</button></nav>
    </header>
    <main>
      {screen === "home" && <>
        <Intro>
          {session && <button className="primary" onClick={() => { setHash(session.code); setScreen("online"); }}>Return to table {session.code}</button>}
          {unfinished && <button className={session ? "secondary" : "primary"} onClick={() => setScreen("table")}>Continue round {game.round}</button>}
          <button className={unfinished || session ? "secondary" : "primary"} onClick={() => newGame(false)}>{unfinished ? "New game" : "Play now"}</button>
          {onlineReady && !session && <button className="secondary" onClick={() => setScreen("join")}>Play with family</button>}
          {!onlineReady && <button className="secondary" onClick={() => setScreen("rules")}>Learn the rules</button>}
        </Intro>
        <div className="frieze" />
        <section className="facts">
          <div><h2>Your family's rules</h2><p>Two packs, two jokers, and 51 points to open. Every household plays the rest differently. Change the ace, the jokers, burned sets and the scoring to match yours.</p></div>
          <div><h2>Two to four players</h2><p>Play alone against up to three opponents, or as partners, two against two.{onlineReady && " Send your family a link to play together from anywhere."}</p></div>
          <div><h2>Free, always</h2><p>No ads, no betting and no account.</p></div>
        </section>
      </>}
      {screen === "setup" && <Setup prefs={prefs} setPrefs={setPrefs} shared={shared} onStart={start} onOpen={openTable} replaces={!!unfinished} />}
      {screen === "join" && <JoinPage name={prefs.name} setName={(name) => setPrefs({ ...prefs, name })} invite={invite} onJoin={join} onOpen={() => newGame(true)} />}
      {screen === "rules" && <section className="page">
        <h1>How to play</h1>
        <p className="lead">These are the <strong>{rulesOf(prefs).name}</strong> rules, the ones chosen for your next game. Families differ, so you can change them when you start a game.</p>
        {describeRules(rulesOf(prefs)).map((s) => <div className="rule" key={s.title}><h2>{s.title}</h2><ul>{s.items.map((i) => <li key={i}>{i}</li>)}</ul></div>)}
        <button className="primary" onClick={() => newGame(false)}>Start a game</button>
      </section>}
    </main>
    <footer>Kon Khan is free to play, with no ads and no betting.</footer>
  </div>;
}

function Setup({ prefs, setPrefs, shared, onStart, onOpen, replaces }: { prefs: Prefs; setPrefs: (p: Prefs) => void; shared: boolean; onStart: () => void; onOpen: () => Promise<string | null>; replaces: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = async () => { setBusy(true); setError(null); const refused = await onOpen(); if (refused) { setError(refused); setBusy(false); } };
  const set = (patch: Partial<Prefs>) => setPrefs({ ...prefs, ...patch });
  const setRule = (patch: Partial<Ruleset>) => set({ custom: { ...prefs.custom, ...patch } });
  const c = prefs.custom;
  return <form className="page" onSubmit={(e) => { e.preventDefault(); if (shared) void open(); else onStart(); }}>
    <h1>{shared ? "Open a family table" : "New game"}</h1>
    <label className="field"><span>Your name</span><input value={prefs.name} maxLength={16} required={shared} placeholder={shared ? "" : "You"} autoComplete="given-name" onChange={(e) => set({ name: e.target.value })} /></label>
    <Choice label="Table" value={prefs.players === 4 && prefs.teams ? "teams" : String(prefs.players)} options={[["2", "2 players"], ["3", "3 players"], ["4", "4 players"], ["teams", "2 against 2"]]}
      onChange={(v) => set(v === "teams" ? { players: 4, teams: true } : { players: Number(v), teams: false })} />
    <Choice label="Length" value={String(prefs.rounds)} options={[["1", "1 round"], ["3", "3 rounds"], ["6", "6 rounds"], ["8", "8 rounds"]]} onChange={(v) => set({ rounds: Number(v) })} />
    <Choice label="Rules" value={prefs.preset} options={[["classic", "Classic"], ["family", "Family baseline"], ["custom", "Our family's"]]} onChange={(v) => set({ preset: v as Preset })} />
    <p className="note">{prefs.preset === "classic" ? "Four-suit sets are burned, and everyone scores the cards left in hand." : prefs.preset === "family" ? "Four-suit sets stay on the table, and a player who never opens scores 100." : "Set each rule the way you play at home."}</p>
    {prefs.preset === "custom" && <fieldset className="custom">
      <legend>Our family's rules</legend>
      <Choice label="Points to open" value={String(c.openingPoints)} options={[["41", "41"], ["51", "51"], ["61", "61"], ["81", "81"]]} onChange={(v) => setRule({ openingPoints: Number(v) })} />
      <Choice label="High ace" value={String(c.aceHighPoints)} options={[["10", "10"], ["11", "11"]]} onChange={(v) => setRule({ aceHighPoints: Number(v) })} />
      <Choice label="Ace in A-2-3" value={String(c.aceLowPoints)} options={[["1", "1"], ["10", "10"], ["11", "11"]]} onChange={(v) => setRule({ aceLowPoints: Number(v) })} />
      <Choice label="Never opened" value={String(c.unopenedPenalty)} options={[["null", "Count the hand"], ["100", "100"], ["200", "200"]]} onChange={(v) => setRule({ unopenedPenalty: v === "null" ? null : Number(v) })} />
      {([["pickupBeforeOpening", "Take the discard before opening, if you open with it"], ["jokerSwap", "Take jokers from the table"], ["burnFourCardSet", "Burn sets with all four suits"], ["layoffOnAnyPlayer", "Add cards to other players' melds"]] as const).map(([key, label]) =>
        <label className="check" key={key}><input type="checkbox" checked={c[key]} onChange={(e) => setRule({ [key]: e.target.checked })} /><span>{label}</span></label>)}
    </fieldset>}
    {shared && <p className="note">You get a link to send to your family. Computer players take any seats still empty when you start.</p>}
    {error && <p className="bad" role="alert">{error}</p>}
    <button className="primary big" disabled={busy}>{!shared ? "Deal the cards" : busy ? "Opening the table" : "Open the table"}</button>
    {replaces && !shared && <p className="note">This replaces the game you have in progress.</p>}
  </form>;
}

function Choice({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return <fieldset className="choice"><legend>{label}</legend><div>{options.map(([v, text]) =>
    <label key={v}><input type="radio" name={label} checked={v === value} onChange={() => onChange(v)} /><span>{text}</span></label>)}</div></fieldset>;
}
