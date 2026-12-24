import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { Back, Face } from "./CardView";
import { createDeck } from "./cards";
import { cardName } from "./describe";
import { layoutFor, type Scene } from "./gateScene";

const deck = createDeck();
const HAND = ["0-hearts-11", "0-hearts-12", "0-hearts-13", "0-hearts-1", "joker-0"].map((id) => deck.find((c) => c.id === id)!);

/** The palace gate. The pointer carries a torch; the seal opens the doors and brings out the cards. */
export function Intro({ children }: { children: ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLElement>(null);
  const scene = useRef<Scene | null>(null);
  const opened = useRef(false);
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [flat, setFlat] = useState(false);
  const [turned, setTurned] = useState<number[]>([]);
  const [place, setPlace] = useState({ x: 0, y: 0, scale: 0.5 });

  useEffect(() => {
    let gone = false;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fail = () => { if (!gone) setFlat(true); };
    import("./gateScene").then((m) => m.createScene(canvas.current!, still, fail)).then((s) => {
      if (gone) { s?.destroy(); return; }
      if (!s) { fail(); return; }
      scene.current = s;
      if (opened.current) s.open();
      setReady(true);
    }).catch(fail);
    const measure = () => { const e = box.current; if (e) setPlace(layoutFor(e.clientWidth, e.clientHeight)); };
    const sizes = new ResizeObserver(measure); sizes.observe(box.current!); measure();
    return () => { gone = true; sizes.disconnect(); scene.current?.destroy(); scene.current = null; };
  }, []);

  const move = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    scene.current?.point(e.clientX - r.left, e.clientY - r.top);
    box.current!.style.setProperty("--tilt", String(((e.clientX - r.left) / r.width - 0.5) * 2));
  };
  const enter = () => { opened.current = true; setOpen(true); scene.current?.open(); };
  const size = Math.max(64, Math.min(132, 150 * place.scale));

  return <section ref={box} className={`intro ${open ? "open" : ""} ${ready ? "ready" : ""} ${flat ? "flat" : ""}`} onPointerMove={move} onPointerDown={move}
    style={{ "--gx": `${place.x}px`, "--gy": `${place.y}px`, "--cw": `${size}px` } as CSSProperties}>
    <canvas ref={canvas} aria-hidden="true" />
    <div className="title"><h1>Gather at the table.</h1><p>Kon Khan, the Assyrian family card game</p></div>
    {!open ? <button className="seal" style={{ width: Math.max(72, 168 * place.scale), height: Math.max(72, 168 * place.scale) }} onClick={enter}><span>Open the gate</span></button>
      : <div className="fan">{HAND.map((c, i) => <button key={c.id} style={{ "--i": i - 2 } as CSSProperties} className={turned.includes(i) ? "turned" : ""}
        aria-label={`Turn over the ${cardName(c)}`} onClick={() => setTurned(turned.includes(i) ? turned.filter((x) => x !== i) : [...turned, i])}>
        <span className="flip"><Face card={c} /><Back /></span></button>)}</div>}
    <div className="enter">{children}</div>
  </section>;
}
