import type { Card, Suit } from "./cards";
import { rankText } from "./describe";
import type { Slot } from "./rules";

const RED = "#a92f22", BLACK = "#17233b", GOLD = "#d9a441", BLUE = "#1f5597", CREAM = "#fbf6e8";
const ink = (suit?: Suit) => (suit === "hearts" || suit === "diamonds" ? RED : BLACK);

/** Suit signs drawn as shapes, so they look the same on every device. Each fills a 20 x 20 box. */
const SUIT_PATH: Record<Suit, string> = {
  hearts: "M10 18.500C4.500 13.500 1 10.300 1 6.200A4.600 4.600 0 0 1 10 4.700 4.600 4.600 0 0 1 19 6.200C19 10.300 15.500 13.500 10 18.500z",
  diamonds: "M10 1C12 4.500 14.500 7.500 17.500 10 14.500 12.500 12 15.500 10 19 8 15.500 5.500 12.500 2.500 10 5.500 7.500 8 4.500 10 1z",
  spades: "M10 1C14 6 19 8.500 19 12.600A4.100 4.100 0 0 1 11.300 14.600C11.500 16.500 12.300 18 13.500 19H6.500C7.700 18 8.500 16.500 8.700 14.600A4.100 4.100 0 0 1 1 12.600C1 8.500 6 6 10 1z",
  clubs: "M10 1A4.200 4.200 0 0 1 13.300 7.800 4.200 4.200 0 1 1 11.200 13.500C11.400 16 12.200 17.800 13.700 19H6.300C7.800 17.800 8.600 16 8.800 13.500A4.200 4.200 0 1 1 6.700 7.800 4.200 4.200 0 0 1 10 1z",
};
export function SuitSign({ suit, x, y, size, turned }: { suit: Suit; x: number; y: number; size: number; turned?: boolean }) {
  return <path d={SUIT_PATH[suit]} fill={ink(suit)} transform={`translate(${x} ${y})${turned ? " rotate(180)" : ""} scale(${size / 20}) translate(-10 -10)`} />;
}

const L = 44, M = 63, R = 82;
/** Pip positions as on a printed card; the lower half is turned. */
const PIPS: Record<number, [number, number][]> = {
  2: [[M, 28], [M, 112]], 3: [[M, 28], [M, 70], [M, 112]],
  4: [[L, 28], [R, 28], [L, 112], [R, 112]], 5: [[L, 28], [R, 28], [M, 70], [L, 112], [R, 112]],
  6: [[L, 28], [R, 28], [L, 70], [R, 70], [L, 112], [R, 112]], 7: [[L, 28], [R, 28], [M, 49], [L, 70], [R, 70], [L, 112], [R, 112]],
  8: [[L, 28], [R, 28], [M, 49], [L, 70], [R, 70], [M, 91], [L, 112], [R, 112]],
  9: [[L, 24], [R, 24], [L, 54], [R, 54], [M, 70], [L, 86], [R, 86], [L, 116], [R, 116]],
  10: [[L, 24], [R, 24], [M, 39], [L, 54], [R, 54], [L, 86], [R, 86], [M, 101], [L, 116], [R, 116]],
};

function Rays({ n, inner, outer, width, fill, turn = 0 }: { n: number; inner: number; outer: number; width: number; fill: string; turn?: number }) {
  return <g fill={fill}>{Array.from({ length: n }, (_, i) => <path key={i} d={`M0 ${-outer}L${width} ${-inner}L0 0L${-width} ${-inner}z`} transform={`rotate(${turn + (i * 360) / n})`} />)}</g>;
}
export function Star({ x, y, r, a = GOLD, b = "#b5482f" }: { x: number; y: number; r: number; a?: string; b?: string }) {
  return <g transform={`translate(${x} ${y})`}><Rays n={4} inner={r * 0.34} outer={r * 0.86} width={r * 0.17} fill={b} turn={45} /><Rays n={4} inner={r * 0.32} outer={r} width={r * 0.22} fill={a} /><circle r={r * 0.17} fill={CREAM} /></g>;
}

/** Palace figures in the profile style of Assyrian reliefs: king, queen in a mural crown, and guard. */
function Figure({ rank, suit }: { rank: number; suit: Suit }) {
  const robe = ink(suit) === RED ? "#a9382a" : BLUE, second = ink(suit) === RED ? BLUE : "#a9382a";
  return <g strokeLinejoin="round" strokeLinecap="round">
    <path d="M3 60C5 47 16 42 28 42S52 46 57 60z" fill={robe} />
    <path d="M12 60C14 51 22 46 30 45M20 60C22 54 28 50 36 48" stroke={GOLD} strokeWidth="2.200" fill="none" />
    <path d="M40 44L57 60H46z" fill={second} />
    {[8, 16, 24, 32, 40, 48].map((x) => <circle key={x} cx={x} cy="57.500" r="1.500" fill={GOLD} />)}
    <path d={rank === 12 ? "M24 16C10 17 8 30 11 46 15 50 22 49 25 44L29 24z" : "M25 17C14 17 10 26 12 34 14 40 22 41 27 37z"} fill="#221c1c" />
    {(rank === 12 ? [22, 28, 34, 40] : [24, 30]).map((y) => <path key={y} d={`M13 ${y}q3 -3 5.500 0t5.500 0`} stroke="#5b4a40" strokeWidth="1.300" fill="none" />)}
    <path d="M24 16H40.500L41.500 21.500 46 28 42.500 29.500 43 32.500 41 34 41.500 37 32 41 25 35z" fill="#d79c6b" />
    <path d="M33 23.500Q37.500 20.500 41 23.500 37.500 25.500 33 23.500z" fill={CREAM} /><circle cx="37.500" cy="23.300" r="1.400" fill="#221c1c" /><path d="M32 20.500Q37 17.800 41 20" stroke="#221c1c" strokeWidth="1.700" fill="none" />
    {rank !== 12 && <><path d={rank === 13 ? "M28 30L42.500 33.500 44 52Q36 56 29 52z" : "M28 30L42.500 33.500 42 43Q36 46 29 42z"} fill="#221c1c" />
      {(rank === 13 ? [38, 43, 48] : [38]).map((y) => <path key={y} d={`M30.500 ${y}q2 -2 4 0t4 0 4 0`} stroke="#6b574a" strokeWidth="1.300" fill="none" />)}</>}
    {rank === 12 && <><path d="M38 33.500h3.500" stroke={RED} strokeWidth="1.800" /><circle cx="27" cy="34" r="2.600" fill={GOLD} /><path d="M24 43Q32 48 40 43" stroke={GOLD} strokeWidth="2.600" fill="none" /></>}
    {rank === 13 && <><path d="M22 17L25.500 4.500 29 3.500 31 -2.500 33 3.500 36.500 4.500 42 17z" fill={CREAM} stroke={GOLD} strokeWidth="1.300" /><path d="M24 10.500H39" stroke={second} strokeWidth="2.600" /><path d="M22 16H42" stroke={GOLD} strokeWidth="4" /><path d="M23 17L12 26" stroke={GOLD} strokeWidth="2.200" /></>}
    {rank === 12 && <path d="M21 17V6h4v3.500h3V6h4v3.500h3V6h4v3.500h2V17z" fill={GOLD} stroke="#8a5f17" strokeWidth=".8" />}
    {rank === 11 && <><path d="M21 18C22 8 28 6 31.500 -3 35 6 41 8 42 18z" fill="#b9854a" stroke="#74491d" strokeWidth=".9" /><path d="M21 17H42" stroke={GOLD} strokeWidth="3" /><path d="M53 60V6" stroke="#74491d" strokeWidth="2" /><path d="M53 -3L56 7H50z" fill="#aab4c2" /></>}
  </g>;
}

export function Face({ card, slot }: { card: Card; slot?: Slot }) {
  if (card.joker) {
    return <span className="face"><svg viewBox="0 0 100 140" aria-hidden="true">
      <rect width="100" height="140" fill="#163b6b" /><rect x="5" y="5" width="90" height="130" rx="6" fill="none" stroke={GOLD} strokeWidth="2" />
      <g transform="translate(50 62)"><Rays n={16} inner={20} outer={39} width={4} fill="#2c67ab" /></g><Star x={50} y={62} r={34} />
      <Star x={18} y={20} r={12} />
      {slot ? <><rect x="9" y="102" width="50" height="30" rx="5" fill={CREAM} /><text x="29" y="125" className="ixs" textAnchor="middle" fill={ink(slot.suit)}>{rankText(slot.rank)}</text><SuitSign suit={slot.suit} x={48} y={117} size={15} /></>
        : <text x="50" y="124" className="jk" textAnchor="middle" fill={GOLD}>Joker</text>}
    </svg></span>;
  }
  const suit = card.suit!, rank = card.rank!;
  return <span className="face"><svg viewBox="0 0 100 140" aria-hidden="true">
    <rect width="100" height="140" fill={CREAM} />
    <text x="17" y="30" className="ix" textAnchor="middle" fill={ink(suit)} letterSpacing={rank === 10 ? -3 : 0}>{rankText(rank)}</text>
    <SuitSign suit={suit} x={17} y={46} size={21} />
    {rank === 1 && <><g transform="translate(62 74)" opacity=".9"><Rays n={16} inner={20} outer={35} width={3.500} fill={GOLD} /><circle r="25" fill={CREAM} /></g><SuitSign suit={suit} x={62} y={74} size={38} /></>}
    {PIPS[rank]?.map(([x, y], i) => <SuitSign key={i} suit={suit} x={x} y={y} size={rank > 8 ? 17 : 19} turned={y > 70} />)}
    {rank > 10 && <>
      <rect x="33" y="8" width="60" height="124" rx="4" fill="#f0e2bd" stroke={GOLD} strokeWidth="2" />
      <svg x="34" y="9" width="58" height="122" viewBox="0 0 58 122"><g transform="translate(0 4) scale(.965)"><Figure rank={rank} suit={suit} /></g><g transform="translate(58 118) rotate(180) scale(.965)"><Figure rank={rank} suit={suit} /></g><path d="M0 61H58" stroke={GOLD} strokeWidth="2.500" /></svg>
    </>}
  </svg></span>;
}

/** Card back: the star and rosettes of the palace friezes. */
export function Back() {
  return <span className="face" aria-hidden="true"><svg viewBox="0 0 100 140">
    <rect width="100" height="140" fill={CREAM} /><rect x="6" y="6" width="88" height="128" rx="6" fill="#8c2f22" /><rect x="11" y="11" width="78" height="118" rx="3" fill="none" stroke={GOLD} strokeWidth="1.600" />
    {[[24, 24], [76, 24], [24, 116], [76, 116]].map(([x, y]) => <g key={`${x}${y}`} transform={`translate(${x} ${y})`}><Rays n={8} inner={5} outer={9} width={2.600} fill={GOLD} /><circle r="2.500" fill={CREAM} /></g>)}
    <circle cx="50" cy="70" r="33" fill="#163b6b" stroke={GOLD} strokeWidth="2" /><Star x={50} y={70} r={29} b="#e8dcc0" />
  </svg></span>;
}
