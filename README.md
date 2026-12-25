# Kon Khan

The Assyrian family card game for desktop and mobile, at https://konkhan.fiksuapp.com/. Free, with no ads and no betting.

## Status (v0.4.0)

Working: the complete rules engine, matches of 1–8 rounds against computer players, 2–4 players, 2 against 2, configurable family rules, hints, tap and drag controls, scoring, and a saved game in the browser.

Built and tested locally, hidden until its server is set in `src/online/address.ts`: online family tables, joined by link or code, for 2–4 people with computer players in the empty seats.

Not built: accounts, matchmaking with strangers, chat, leaderboards, Assyrian translation, offline play.

## Run

Requires Node.js 22+.

```bash
npm install
npm run dev
```

`npm run typecheck`, `npm test` and `npm run build` all run on GitHub before each publish to GitHub Pages. A push to `main` publishes the site.

## Code

| File | Contents |
| --- | --- |
| `src/cards.ts` | The 106-card deck and a seeded shuffle |
| `src/rules.ts` | Rulesets; validating, extending and scoring melds |
| `src/game.ts` | Turns, rounds and scoring. `applyAction` is the only way to change a round |
| `src/bot.ts` | Computer player, hints, hand arranging |
| `src/Table.tsx`, `src/App.tsx` | Interface |
| `src/online/room.ts`, `src/online/service.ts` | Online tables: seats, turns, hidden cards. Runs only on the server |
| `src/online/client.ts`, `src/online/Online.tsx` | Live updates, reconnecting, the lobby |
| `server/supabase.ts`, `supabase/konkhan.sql` | The Supabase edge function and its private table |
| `src/CardView.tsx` | Card faces and back, drawn as SVG |
| `src/Intro.tsx`, `src/gateScene.ts` | The interactive palace gate (WebGL 2, with a plain fallback) |
| `tools/bake_gate.py` | Sculpts the gate's relief and colour maps in `src/assets` |

`applyAction(state, playerId, action)` validates every move and `viewFor(state, playerId)` removes hidden cards. Online, both run on the server, so a browser never receives another player's cards.

## Online tables

To run them locally, use two terminals:

```bash
npm run dev:server
```

```bash
VITE_ONLINE_URL=http://localhost:8787 npm run dev
```

To deploy: apply `supabase/konkhan.sql`, run `npm run build:server`, deploy `supabase/konkhan.js` as the function `konkhan` without JWT checks (each seat has its own secret), then fill in `src/online/address.ts`. Tables unused for three days are deleted.

## Rules: what is confirmed

Kon Khan varies between households. The **Classic** preset follows the card rules published at [konkan.pro](https://konkan.pro/gamerules/) and [konkan.io](https://konkan.io/rules). It has not been approved by a reference family; keep ranked play off until it has.

| Question | Classic | Basis |
| --- | --- | --- |
| Points to open | 51 | Both sites |
| Ace | 10, high or low | konkan.pro |
| Discard before opening | Only to open that turn | konkan.io |
| Discarding the card just taken | Not allowed | konkan.io |
| Taking jokers | Once open, for the exact card | konkan.pro |
| Four-suit set | Burned | konkan.pro |
| Scoring | Winner −25; others their hand; joker 25 | konkan.pro |

Our own choices, where no source was found: a set with a joker is not burned; burned cards go under the discard pile; partners' hands both count; a round with no cards left to draw ends without a winner; the start passes to the next player each round.

Not implemented: the special "KonKan" hand (a ten-card run plus a meld), the lower "announced joker" penalty, and Motune, for which no published rules were found.
