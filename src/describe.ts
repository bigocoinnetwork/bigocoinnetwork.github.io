import type { Card } from "./cards";
import type { Action, LogEntry } from "./game";
import type { Ruleset } from "./rules";

export const SUIT_SIGN = { clubs: "♣\uFE0E", diamonds: "♦\uFE0E", hearts: "♥\uFE0E", spades: "♠\uFE0E" } as const;
const FACE: Record<number, string> = { 1: "A", 11: "J", 12: "Q", 13: "K", 14: "A" };
const FACE_NAME: Record<number, string> = { 1: "Ace", 11: "Jack", 12: "Queen", 13: "King", 14: "Ace" };
export const rankText = (rank: number) => FACE[rank] ?? String(rank);
export const cardText = (c: Card) => (c.joker ? "a joker" : `${rankText(c.rank!)}${SUIT_SIGN[c.suit!]}`);
export const cardName = (c: Card) => (c.joker ? "Joker" : `${FACE_NAME[c.rank!] ?? c.rank} of ${c.suit}`);

export function describeLog(e: LogEntry, name: string, isMe: boolean): string {
  const who = isMe ? "You" : name;
  const card = e.card ? cardText(e.card) : "";
  switch (e.type) {
    case "stock": return `${who} drew from the stock.`;
    case "take": return `${who} took ${card} from the discard pile.`;
    case "return": return `${who} returned ${card} to the pile.`;
    case "open": return `${who} opened with ${e.points} points.`;
    case "meld": return `${who} laid down ${e.points} points.`;
    case "layoff": return `${who} added ${card} to a meld.`;
    case "swap": return `${who} gave ${card} and took a joker.`;
    case "burn": return `${who} completed four suits, and the set was burned.`;
    case "discard": return `${who} discarded ${card}.`;
    case "win": return `${who} went out.`;
    case "blocked": return "No cards are left to draw. The round ends without a winner.";
  }
}

export function describeHint(a: Action, hand: Card[], opened: boolean): string {
  const card = "cardId" in a ? cardText(hand.find((c) => c.id === a.cardId)!) : "";
  switch (a.type) {
    case "drawStock": return "Hint: draw from the stock.";
    case "takeDiscard": return "Hint: take the discard. You can use it now.";
    case "returnDiscard": return "Hint: return the card. You cannot open with it.";
    case "meld": return opened ? "Hint: lay down the selected cards." : "Hint: you can open. The melds are set aside for you.";
    case "layoff": return `Hint: add ${card} to the highlighted meld.`;
    case "swapJoker": return `Hint: give ${card} for the joker in the highlighted meld.`;
    case "discard": return `Hint: discard ${card}.`;
  }
}

/** The rules page is written from the ruleset itself, so it always matches how the game plays. */
export function describeRules(r: Ruleset): { title: string; items: string[] }[] {
  const ace = r.aceHighPoints === r.aceLowPoints ? `Aces count ${r.aceHighPoints}.` : `An ace counts ${r.aceHighPoints}, or ${r.aceLowPoints} in A-2-3.`;
  return [
    { title: "The aim", items: ["Get rid of every card in your hand by laying down melds and adding to those on the table. The lowest total after the last round wins."] },
    { title: "The deal", items: [`Two packs and two jokers, 106 cards. Each player gets ${r.dealCount}, and the starting player gets one more.`, "The starting player does not draw on the first turn. The start passes to the next player each round."] },
    { title: "Your turn", items: ["Draw one card, from the stock or the discard pile.", "Lay down melds, or add to melds on the table, if you can.", "Finish by discarding one card. You must always keep a card for the discard, even when going out."] },
    { title: "Melds", items: ["Set: three or four cards of one rank, all in different suits.", "Run: three or more cards in order, in one suit.", `${r.aceLowRun && r.aceHighRun ? "An ace can be low (A-2-3) or high (Q-K-A)" : r.aceHighRun ? "An ace is high only (Q-K-A)" : "An ace is low only (A-2-3)"}, but a run cannot wrap around.`] },
    { title: "Opening", items: [`Your first laydown must be worth at least ${r.openingPoints} points, in one or more melds.`, `Jack, queen and king count 10. ${ace}`, "Until you open, you cannot add to other melds."] },
    { title: "The discard pile", items: [
      r.pickupBeforeOpening ? "Before opening, you may take the top discard only if you open with it that same turn. If you cannot, return it and draw from the stock." : "You may take the top discard only after you have opened.",
      ...(r.noReturnDiscard ? ["You cannot take a card and discard it again in the same turn."] : []),
      "When the stock runs out, the discards are shuffled into a new one."] },
    { title: "Jokers", items: ["A joker stands for any card and takes its value. Every meld needs more real cards than jokers.", r.jokerSwap ? "Once open, you can take a joker from the table by giving the card it stands for." : "Jokers stay where they were played."] },
    { title: "On the table", items: [
      r.layoffOnAnyPlayer ? "Once open, you can add cards to anyone's melds." : "Once open, you can add cards only to melds made by you or your partner.",
      r.burnFourCardSet ? "A set with all four real suits is burned: it leaves the table and goes under the discard pile." : "Four-card sets stay on the table."] },
    { title: "Scoring", items: [
      `Going out scores ${r.winnerBonus}.`, `Everyone else scores the cards still in hand. A joker counts ${r.jokerPenalty}.`,
      ...(r.unopenedPenalty === null ? [] : [`A player who never opened scores ${r.unopenedPenalty}, whatever they hold.`]),
      "In team play, partners' scores are added together."] },
  ];
}
