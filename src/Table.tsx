import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { arrange, chooseAction, sortHand } from "./bot";
import { Back, Face } from "./CardView";
import type { Card } from "./cards";
import { cardName, describeHint, describeLog } from "./describe";
import { applyAction, canTouch, RuleError, standings, startNextRound, viewFor, type Action, type GameState, type PlayerView } from "./game";
import { extendMeld, meldPoints, resolveMeld, swapJoker, type Meld } from "./rules";

const BOT_DELAY = 850;
const attempt = (change: () => void): string | null => {
  try { change(); return null; } catch (e) { if (e instanceof RuleError) return e.message; throw e; }
};

/** A game in this browser, against computer players. */
export function LocalTable({ game, setGame, onLeave, onAgain }: { game: GameState; setGame: (g: GameState) => void; onLeave: () => void; onAgain: () => void }) {
  const me = "p1";
  const view = useMemo(() => viewFor(game, me), [game]);
  useEffect(() => {
    const id = game.players[game.current]!.id;
    if (id === me || game.phase === "roundEnd" || game.phase === "matchEnd") return;
    const timer = setTimeout(() => setGame(applyAction(game, id, chooseAction(viewFor(game, id)))), BOT_DELAY);
    return () => clearTimeout(timer);
  }, [game, setGame]);
  return <Table view={view} onLeave={onLeave} onAgain={onAgain}
    send={async (action) => attempt(() => setGame(applyAction(game, me, action)))}
    onNext={() => setGame(startNextRound(game))} />;
}

type Props = {
  view: PlayerView;
  /** Makes a move. Resolves to the reason if it was refused. */
  send: (action: Action) => Promise<string | null>;
  onNext: () => void; onLeave: () => void; onAgain: () => void;
  /** The table is still catching up, so no move can be made yet. */
  busy?: boolean;
  /** Shown above the hand, such as a lost connection. */
  notice?: ReactNode;
};

export function Table({ view, send, onNext, onLeave, onAgain, busy = false, notice }: Props) {
  const { rules, hand, turn } = view;
  const ME = view.me;
  const seat = view.players.findIndex((p) => p.id === ME);
  const me = view.players[seat]!;
  // Play passes left, so the others are listed from the next player on.
  const others = [...view.players.slice(seat + 1), ...view.players.slice(0, seat)];
  const [sending, setSending] = useState(false);
  const theirs = view.current !== seat;
  const myTurn = !theirs && !busy && !sending && (view.phase === "draw" || view.phase === "play");
  const over = view.phase === "roundEnd" || view.phase === "matchEnd";
  const top = view.discard.at(-1);

  const [order, setOrder] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [groups, setGroups] = useState<string[][]>([]);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [hinted, setHinted] = useState<string | null>(null);
  const [showScores, setShowScores] = useState(false);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const press = useRef<{ id: string; x: number; y: number; moved: boolean } | null>(null);
  const dragged = useRef(false);

  useEffect(() => { setOrder([]); setSelected([]); setGroups([]); setMessage(null); setHinted(null); setShowScores(false); }, [view.round]);

  // Keep the player's own arrangement; new cards join at the end.
  const byId = new Map(hand.map((c) => [c.id, c]));
  const arranged = [...order.filter((id) => byId.has(id)), ...sortHand(hand.filter((c) => !order.includes(c.id)), "suit").map((c) => c.id)];
  const staged = groups.filter((g) => g.every((id) => byId.has(id)));
  const stagedIds = new Set(staged.flat());
  const chosen = selected.filter((id) => byId.has(id) && !stagedIds.has(id));
  const pointsOf = (ids: string[]) => { const m = resolveMeld(ids.map((id) => byId.get(id)!), rules); return m ? meldPoints(m, rules) : null; };
  const chosenPoints = chosen.length >= 3 ? pointsOf(chosen) : null;
  const stagedPoints = staged.reduce((n, g) => n + (pointsOf(g) ?? 0), 0);
  const total = stagedPoints + (chosenPoints ?? 0);
  const single = chosen.length === 1 ? byId.get(chosen[0]!)! : null;
  const canPlay = myTurn && view.phase === "play";
  const canDraw = myTurn && view.phase === "draw";
  const canDiscard = canPlay && !!single && !turn.mustUseId;
  const canTake = canDraw && !!top && !turn.discardRefused && (me.opened || rules.pickupBeforeOpening);

  const accepts = (meld: Meld, card: Card): Action | null => {
    if (!canPlay || !me.opened) return null;
    if (swapJoker(meld, card, rules)) return { type: "swapJoker", cardId: card.id, meldId: meld.id };
    return canTouch(view, me, meld) && extendMeld(meld, card, rules) ? { type: "layoff", cardId: card.id, meldId: meld.id } : null;
  };

  const act = async (action: Action) => {
    if (sending) return;
    setSending(true);
    const refused = await send(action);
    setSending(false);
    if (refused) { setMessage({ text: refused, bad: true }); return; }
    setOrder(arranged); setSelected([]); setMessage(null); setHinted(null);
    if (action.type === "meld" || action.type === "discard" || action.type === "returnDiscard") setGroups([]);
  };
  const playOn = (meld: Meld, card: Card | null) => {
    if (!card) { setMessage({ text: "Select one card from your hand, then tap the meld." }); return; }
    act(accepts(meld, card) ?? { type: "layoff", cardId: card.id, meldId: meld.id });
  };
  const layDown = () => act({ type: "meld", groups: chosenPoints ? [...staged, chosen] : staged });
  const toggle = (id: string) => {
    setMessage(null); setHinted(null);
    if (stagedIds.has(id)) setGroups(staged.filter((g) => !g.includes(id)));
    else setSelected(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
  };
  const hint = () => {
    const action = chooseAction(view);
    setMessage({ text: describeHint(action, hand, me.opened) });
    setHinted("meldId" in action ? action.meldId : null);
    setSelected("cardId" in action ? [action.cardId] : []);
    setGroups(action.type === "meld" ? action.groups : []);
  };

  const onDown = (e: PointerEvent, id: string) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragged.current = false;
    press.current = { id, x: e.clientX, y: e.clientY, moved: false };
  };
  const onMove = (e: PointerEvent) => {
    const p = press.current;
    if (!p) return;
    if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 8) return;
    p.moved = true;
    setDrag({ id: p.id, x: e.clientX, y: e.clientY });
  };
  const onUp = (e: PointerEvent) => {
    const p = press.current;
    // Clear now: a card that leaves the hand never receives the click that follows.
    press.current = null;
    setDrag(null);
    if (!p?.moved) return;
    dragged.current = true;
    setTimeout(() => { dragged.current = false; });
    const target = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-drop]");
    const [kind, value] = (target?.dataset.drop ?? "").split(":");
    if (kind === "discard") act({ type: "discard", cardId: p.id });
    else if (kind === "meld") { const meld = view.melds.find((m) => m.id === value); if (meld) playOn(meld, byId.get(p.id)!); }
    else if (kind === "card" && value !== p.id) {
      const from = arranged.indexOf(p.id), to = arranged.indexOf(value!);
      const next = arranged.filter((id) => id !== p.id);
      next.splice(next.indexOf(value!) + (from < to ? 1 : 0), 0, p.id);
      setOrder(next);
    }
  };
  const onCardClick = (id: string) => {
    if (!dragged.current) toggle(id);
    dragged.current = false;
  };

  const last = view.log.at(-1);
  const lastText = last ? describeLog(last, view.players.find((p) => p.id === last.playerId)!.name, last.playerId === ME) : "";
  const prompt = over ? "" : theirs ? `${view.players[view.current]!.name} is playing.`
    : canDraw ? (turn.discardRefused ? "Draw from the stock." : "Your turn. Draw a card.")
    : turn.mustUseId ? `Open with ${cardName(byId.get(turn.mustUseId)!)} now, or return it.`
    : me.opened ? "Lay down cards, or discard to finish."
    : `Reach ${rules.openingPoints} points to open, or discard one.`;

  return <div className="table">
    <header className="bar">
      <button onClick={onLeave}>Leave</button>
      <span>Round {view.round} of {view.rounds}</span>
      <button onClick={() => setShowScores(true)}>Scores</button>
    </header>

    <ul className="seats">{others.map((p) =>
      <li key={p.id} className={view.players[view.current]!.id === p.id && !over ? "active" : ""}>
        <span className="mini"><Back /></span>
        <span className="who"><strong>{p.name}</strong><small>{p.count} {p.count === 1 ? "card" : "cards"}{view.teams && p.team === me.team ? ", partner" : ""}</small></span>
        <span className={`state ${p.opened ? "open" : ""}`}>{p.opened ? "Open" : "Not open"}</span>
      </li>)}</ul>

    <section className="felt" aria-label="Table">
      <div className="piles">
        <button className={`pile ${canDraw ? "ready" : ""}`} disabled={!canDraw} onClick={() => act({ type: "drawStock" })} aria-label={`Draw from the stock, ${view.stockCount} cards left`}>
          <Back /><small>{canDraw ? "Draw" : "Stock"} · {view.stockCount}</small>
        </button>
        <button className={`pile ${canTake || canDiscard ? "ready" : ""}`} data-drop="discard" disabled={!canTake && !canDiscard}
          onClick={() => act(canDraw ? { type: "takeDiscard" } : { type: "discard", cardId: single!.id })}
          aria-label={canPlay ? "Discard the selected card" : top ? `Take ${cardName(top)} from the discard pile` : "Discard pile, empty"}>
          {top ? <Face card={top} /> : <span className="face empty" />}<small>{canTake ? "Take" : canDiscard ? "Discard here" : "Discards"}</small>
        </button>
      </div>
      <div className="melds">
        {!view.melds.length && <p className="quiet">No melds on the table yet.</p>}
        {view.melds.map((m) => <button key={m.id} data-drop={`meld:${m.id}`} className={`meld ${hinted === m.id || (single && accepts(m, single)) ? "accepts" : ""}`} onClick={() => playOn(m, single)} disabled={!canPlay}
          aria-label={`${m.kind === "set" ? "Set" : "Run"} by ${view.players.find((p) => p.id === m.owner)!.name}: ${m.slots.map((s) => cardName(s.card)).join(", ")}`}>
          <small>{m.owner === ME ? "You" : view.players.find((p) => p.id === m.owner)!.name}</small>
          <span className="row">{m.slots.map((s) => <Face key={s.card.id} card={s.card} slot={s} />)}</span>
        </button>)}
      </div>
    </section>

    <section className={`mine ${myTurn ? "active" : ""}`} aria-label="Your hand">
      {notice}
      <div className="status" aria-live="polite">
        <p className={message?.bad ? "bad" : ""}>{message?.text ?? prompt}</p>
        {!message && lastText && <small>{lastText}</small>}
      </div>
      {staged.length > 0 && <div className="staged"><span>Set aside: {stagedPoints} points</span>{staged.map((g) =>
        <button key={g[0]} onClick={() => setGroups(staged.filter((x) => x !== g))} aria-label="Put these cards back in your hand"><span className="row">{resolveMeld(g.map((id) => byId.get(id)!), rules)!.slots.map((s) => <Face key={s.card.id} card={s.card} slot={s} />)}</span></button>)}</div>}
      <div className="hand">{arranged.filter((id) => !stagedIds.has(id)).map((id, i) => {
        const c = byId.get(id)!;
        return <button key={id} data-drop={`card:${id}`} style={{ animationDelay: `${i * 25}ms` }} className={`${chosen.includes(id) ? "sel" : ""} ${turn.drawnId === id ? "new" : ""} ${drag?.id === id ? "gone" : ""}`} aria-pressed={chosen.includes(id)} aria-label={cardName(c)}
          onPointerDown={(e) => onDown(e, id)} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { press.current = null; setDrag(null); }} onClick={() => onCardClick(id)}><Face card={c} /></button>;
      })}</div>
      <div className="tools">
        <div className="sort" role="group" aria-label="Arrange your hand">
          <button onClick={() => setOrder(arrange(hand, rules))}>Melds</button>
          <button onClick={() => setOrder(sortHand(hand, "suit").map((c) => c.id))}>Suit</button>
          <button onClick={() => setOrder(sortHand(hand, "rank").map((c) => c.id))}>Rank</button>
        </div>
        <button onClick={hint} disabled={!myTurn}>Hint</button>
        {turn.mustUseId && <button onClick={() => act({ type: "returnDiscard" })}>Return card</button>}
        {!me.opened && chosenPoints !== null && total < rules.openingPoints && <button onClick={() => { setGroups([...staged, chosen]); setSelected([]); }}>Set aside {chosenPoints}</button>}
        {canPlay && (chosenPoints !== null || staged.length > 0) && (me.opened || total >= rules.openingPoints)
          ? <button className="primary" onClick={layDown}>{me.opened ? "Lay down" : `Open with ${total}`}</button>
          : <button className="primary" disabled={!canDiscard} onClick={() => single && act({ type: "discard", cardId: single.id })}>Discard</button>}
      </div>
    </section>

    {drag && byId.has(drag.id) && <span className="ghost" style={{ left: drag.x, top: drag.y }}><Face card={byId.get(drag.id)!} /></span>}
    {((over && !busy) || showScores) && <Scores view={view} over={over} onClose={() => setShowScores(false)} onAgain={onAgain} onLeave={onLeave} onNext={onNext} />}
  </div>;
}

function Scores({ view: game, over, onNext, onClose, onAgain, onLeave }: { view: PlayerView; over: boolean; onNext: () => void; onClose: () => void; onAgain: () => void; onLeave: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { box.current?.showModal(); }, []);
  const result = game.results.at(-1);
  const sides = standings(game);
  const best = sides.filter((s) => s.total === sides[0]!.total);
  const ended = game.phase === "matchEnd";
  const winner = game.players.find((p) => p.id === result?.winnerId);
  const title = ended ? (best.length > 1 ? "The match is a draw" : best[0]!.ids.includes(game.me) ? "You win the match" : `${best[0]!.names.join(" and ")} ${best[0]!.names.length > 1 ? "win" : "wins"} the match`)
    : over ? (winner ? `${winner.id === game.me ? "You" : winner.name} went out` : "No winner this round") : "Scores";
  return <dialog ref={box} onCancel={(e) => { if (over) e.preventDefault(); else onClose(); }}>
    <h2>{title}</h2>
    <div className="scroll"><table>
      <thead><tr><th scope="col">Round</th>{game.players.map((p) => <th scope="col" key={p.id}>{p.name}</th>)}</tr></thead>
      <tbody>{game.results.map((r) => <tr key={r.round}><th scope="row">{r.round}</th>{game.players.map((p) => <td key={p.id} className={r.winnerId === p.id ? "won" : ""}>{r.points[p.id]}</td>)}</tr>)}
        {!game.results.length && <tr><td colSpan={game.players.length + 1}>No rounds finished yet.</td></tr>}</tbody>
      <tfoot><tr><th scope="row">Total</th>{game.players.map((p) => <td key={p.id}>{p.total}</td>)}</tr></tfoot>
    </table></div>
    {game.teams && <p>{sides.map((s) => `${s.names.join(" and ")}: ${s.total}`).join(". ")}.</p>}
    <p className="note">The lowest total wins.</p>
    <div className="actions">{ended ? <><button className="primary" onClick={onAgain}>Play again</button><button className="secondary" onClick={onLeave}>Home</button></>
      : over ? <button className="primary" onClick={onNext}>Deal round {game.round + 1}</button> : <button className="primary" onClick={onClose}>Back to the table</button>}</div>
  </dialog>;
}
