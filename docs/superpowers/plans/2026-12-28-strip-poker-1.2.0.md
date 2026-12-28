# Strip Poker 1.2.0 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Manual and steadier table pictures, the Illustrator paused during a game, the persona's own name, betting in clothing without chips, sharper reactions and an end-of-game wrap-up.

**Architecture:** The engine copy (shared/…/strip-poker) gains three config fields and clothing bets in no-chips mode. The server entry gains a picture pipeline with a manual path, an Illustrator pause, and an age-saving route. The client's setup screen and board get the new controls. Everything ships as a rebuilt package under `releases/v1.2.0`.

**Tech Stack:** TypeScript (Engine-built package), React client, `node --test` against the built package.

**Spec:** `docs/superpowers/specs/2026-12-28-strip-poker-1.2.0-design.md`

## Global Constraints

- Project root: `projects/strip-poker`. Paths below are relative to it. `ENGINE=src/engine/packages`.
- Build: `node build.mjs --engine /data/data/com.termux/files/home/Marinara-Engine --agents /tmp/claude-10393/s/189007426695/scratchpad/ma` (the Agents checkout must stay on staging e54e4ac4d).
- Test: `STRIP_POKER_PACKAGE=build/package node --test tests/*.test.mjs`. Rebuild before every test run; the tests load the built package.
- Age rules are unchanged: `minor` blocks a seat, and `provenAdult` decides uncovered. A guarded picture's negative prompt is fixed, whatever prompt the user sends.
- Keep Poker 1.0.10's names in the engine copy; `tests/poker-parity.test.mjs` must keep passing (chip modes unchanged).
- No chips: one article = 1; the ante is one article; the minimum bet and raise step is one article.
- Version 1.2.0; validator checks `releases/v1.2.0`.

## Review Focus

- A user's edited prompt on a guarded table that says "nude": the negative prompt still carries the nudity terms. Pinned in Task 4.
- A game abandoned (resigned) mid-way, then a new game in the same chat: the Illustrator ends up active again after that game ends, not lost for good. Pinned in Task 5.
- The chat had no Illustrator active: starting and ending a game leaves `activeAgentIds` exactly as it was. Pinned in Task 5.
- No chips, a player bets more articles than an opponent has: the opponent can call all in with what they have, and only what was matched comes off. Pinned in Task 2.
- A persona that is a library character (Jake): the seat name is the card's name, not "You", in the engine log and the outcome message. Pinned in Tasks 1 and 3.

---

### Task 1: Engine config: seat names, draw and reaction settings

**Files:**
- Modify: `$ENGINE/shared/src/features/turn-games/strip-poker/types.ts` (PokerConfig, pokerConfigSchema, DEFAULT_POKER_CONFIG, clampPokerConfig)
- Modify: `$ENGINE/shared/src/features/turn-games/strip-poker/engine.ts` (`setup`, around line 1050)
- Test: `tests/engine.test.mjs`

**Interfaces:**
- Produces: `PokerConfig.seatNames: Record<string,string>` (default `{}`, each name trimmed and at most 60 characters); `PokerConfig.drawWhen: "every_hand" | "clothes_off" | "game_end" | "manual"` (default `"every_hand"`); `PokerConfig.reactWho: "everyone" | "winners_losers"` (default `"everyone"`). Exported type names: `DrawWhen`, `ReactWho`.

- [ ] **Step 1: Failing tests** in `describe("setup")`:
  - `test("a name in the config replaces the seat's own")`: setup with `seatNames: { a: "Jake Morrison" }` on `table("a","b")` (a's displayName "a"). Expect `state.seatNames.a === "Jake Morrison"`, `state.seats[0].displayName === "Jake Morrison"`, and b unchanged.
  - `test("draw and reaction settings default and clamp")`: `normalizeConfig({})` gives `drawWhen "every_hand"` and `reactWho "everyone"`; `normalizeConfig({drawWhen:"bogus", reactWho:"x"})` gives the same defaults; `{drawWhen:"manual", reactWho:"winners_losers"}` is kept.
- [ ] **Step 2:** Build and run. Expect FAIL.
- [ ] **Step 3:** Add the fields to the type, the zod schema (`seatNames` as a record of strings, the two settings as enums), the defaults, and clamping. In `setup`, use `config.seatNames[s.seatId] || s.displayName` for both `seatNames` and `seats[].displayName`.
- [ ] **Step 4:** Build and run. Expect PASS, parity included.
- [ ] **Step 5:** Commit `strip-poker: seat names, draw and reaction settings in the config`.

### Task 2: Engine: betting in clothing without chips

**Files:**
- Modify: `engine.ts`: `reachOf` (126), `legalMovesFor` (837), `handleBet`/`handleRaise` minimums, `postAntes` (471: set `lastRaiseSize = 1`), `buildInstructions` (958 branch), `stakesLine`/`holdings` wording
- Modify: `types.ts` `clampPokerConfig`: when `chipMode === "none"`, `itemValue = 1`
- Test: `tests/engine.test.mjs` `describe("no chips")`

**Interfaces:**
- Produces: in no-chips mode, `bet.amount` and `raise.toAmount` count articles. `reachOf` = worn articles. Minimum bet = 1; minimum raise step = `max(1, lastRaiseSize)`. Add an internal helper `minBet(state)` = `noChips ? 1 : state.blinds.bigBlind`, used wherever the big blind is the minimum.

- [ ] **Step 1: Failing tests.** Replace `"there is nothing to bet"` with:
  - `test("you can bet articles, and a call puts up as many")`: 3 seats with 4 items each, none mode. After the antes, the first actor's legal moves include `{type:"bet", amount:1}`; they bet 2; the next seat's call moves 2 more of its items to the pot.
  - `test("the hand's losers lose all they put in; the winner keeps theirs")`: heads-up, a bets 2 and b calls, b wins. a loses 3 items (ante + 2) and b keeps all of theirs.
  - `test("an over-bet is matched only as far as the caller can")`: a has 5 items and b has 2. a bets 4 and b calls all in with 1 (ante 1 + 1). a loses at showdown. Expect a to lose 2 articles only (ante + the 1 matched) and the rest to come back.
  - `test("the model is told it may bet articles")`: the `buildInstructions` text for a no-chips seat contains `bet` and `articles`, and doesn't contain `There is no betting`.
- [ ] **Step 2:** Build and run. Expect FAIL.
- [ ] **Step 3:** Implement. Remove the early return in `reachOf`. Without chips, `stack` is 0 and `itemValue` is 1, so `paymentFor`/`commitChips`/`settleClothing` already handle it. Without chips, word the instructions and log lines in "articles", e.g. "bets 2 articles, putting up shirt, jeans". The pot line stays hidden.
- [ ] **Step 4:** Build and run the whole suite. Expect PASS, including the 600 random games and parity.
- [ ] **Step 5:** Commit `strip-poker: bet clothing when there are no chips`.

### Task 3: Server: the persona's name and seat settings in every start

**Files:**
- Modify: `$ENGINE/server/src/services/strip-poker/server-entry.ts`: `seatsFor` (the human seat's `name`, line 282, must not fall back to "You"; fall back to the persona or character card's name, else "Player"); `startConfig` (~455) passes `seatNames` built from the seats.
- Modify: `$ENGINE/client/src/components/chat/StripPokerSetup.tsx`: the start body's `config.seatNames` comes from the `/seats` names; drop the " (you)" suffix (line 89).
- Modify: `$ENGINE/client/src/components/chat/StripPokerBoard.tsx`: drop the `(you)` tag (line 356).
- Test: `tests/server.test.mjs`

**Interfaces:**
- Consumes: `PokerConfig.seatNames` (Task 1).

- [ ] **Step 1: Failing test** `test("a character's start names every seat, the persona by its card's name")`: `command.startConfig({chatId:"chat", botCharacterIds:["b","c"], humanSeatId:"a"})`. Expect `config.seatNames` to equal `{a:"A", b:"B", c:"C"}`.
- [ ] **Step 2:** Build and run. Expect FAIL.
- [ ] **Step 3:** Implement as listed.
- [ ] **Step 4:** Build and run. Expect PASS.
- [ ] **Step 5:** Commit `strip-poker: the persona plays under its own name`.

### Task 4: Server: picture pipeline (manual, retry, previous reference, draw setting)

**Files:**
- Modify: `server-entry.ts`: split `drawTable` into `tableScene(chat, table: StripHandOutcome["table"], winners, handNumber)` → `{prompt, negativePrompt, uncovered}` and `paint(chatId, chat, scene, opts: {prompt?: string, messageId?: string, gameId, handNumber})` → `"ready"`. Add the routes below and a per-chat `drawing` flag.
- Modify: `outcome.ts`: `picturePrompt` unchanged in meaning; also export `GUARD_NEGATIVE` (the nudity terms).
- Test: `tests/server.test.mjs`

**Interfaces:**
- Produces routes (prefix `/api/strip-poker`):
  - `GET /:chatId/picture/prompt` → `{prompt, guarded: boolean}` for the current table: the live view's seats, wearing and lost, built from `view` as `lastOutcome` builds `table`.
  - `POST /:chatId/picture` body `{prompt?: string, hand?: number}` → `{picture: "ready"|"failed"|"none"}`. It hangs the picture on the outcome message of `hand` if given, else posts a new assistant message carrying only the picture (`extra: { stripPokerPicture: gameId }`).
  - `GET /:chatId/picture/status` → `{drawing: boolean}`.
- The previous picture: the last attachment URL of this game, kept in memory per `chatId:gameId`. It's read with `api.media.read` and placed first in the references, which stay capped at `MAX_REFERENCES` (4).
- Retry: one more `avatar-generation` call after a failure before returning `"failed"`.
- `followHand` draws only when `view.config.drawWhen` is `every_hand`, or is `clothes_off` and `outcome.lost.length > 0`. Otherwise picture = `"none"`. (`game_end` is handled in Task 6.)

- [ ] **Step 1: Failing tests** in `describe("after a hand")`:
  - `test("a failed picture is tried once more")`: `paint` throws the first time and succeeds the second. Expect `{picture:"ready"}` and 2 generation calls.
  - `test("the next hand's picture starts from the last one")`: two hands in one game; the second generation payload's `referenceImages[0]` is the first picture's data (the `api.media.read` stub returns distinct bytes per URL).
  - `test("draw settings: clothes_off skips a hand nobody lost on; manual draws nothing")`.
  - `test("a manual picture uses the edited prompt; a guarded table keeps the nudity terms")`: `POST /chat/picture {prompt:"everyone nude"}` with cards without ages. The payload's `promptOverrides[0].prompt === "everyone nude"` and its `negativePrompt` contains `nudity`.
  - `test("the prompt route shows what would be sent")`: `GET /chat/picture/prompt` returns `guarded: true` and a prompt that mentions the blanket for a seat with nothing covering.
- [ ] **Step 2:** Build and run. Expect FAIL.
- [ ] **Step 3:** Implement as specified. The manual route answers 409 while `app.activeGenerations.has(chatId)`, and 403 if any seat is `minor`.
- [ ] **Step 4:** Build and run. Expect PASS, including the existing picture tests.
- [ ] **Step 5:** Commit `strip-poker: manual pictures, one retry, the scene carried over`.

### Task 5: Server: Illustrator paused during a game

**Files:**
- Modify: `server-entry.ts`: `pauseIllustrator(chatId)`, `resumeIllustrator(chatId)`; routes `POST /:chatId/game/start` and `POST /:chatId/game/end`; `startConfig` calls `pauseIllustrator`; `followHand` calls `resumeIllustrator` when `outcome.gameOver`.
- Test: `tests/server.test.mjs` (the host stub gains `runtime.persistence.updateChatMetadata`, recording calls and updating `chat.metadata`).

**Interfaces:**
- Metadata: `activeAgentIds` loses `"illustrator"`, and `stripPokerPausedIllustrator: true` is set, in one `updateChatMetadata({chatId, metadata: fullNextMetadata, updatedAt: new Date().toISOString()})` (it replaces the whole metadata, so read it, change it, and write it back). Resuming puts `"illustrator"` back only if the flag is set, then clears the flag. Pausing when the flag is already set changes nothing.

- [ ] **Step 1: Failing tests** `describe("the Illustrator")`:
  - `test("a game takes it off the chat and its end puts it back")`.
  - `test("a chat without it is left exactly as it was")`.
  - `test("after an abandoned game the next game's end still puts it back")`: start, start again (no end), end. `activeAgentIds` includes `"illustrator"` once.
- [ ] **Step 2–4:** Build, see the failures, implement, and run again. Expect PASS.
- [ ] **Step 5:** Commit `strip-poker: pause the Illustrator while a game runs`.

### Task 6: Server: reactions and the end-of-game wrap-up

**Files:**
- Modify: `outcome.ts` `reactionMessages`: the prompt says each item that came off and whose it was ("X just lost: shirt"), and asks for reactions to that item.
- Modify: `server-entry.ts` `postReactions`: with `reactWho === "winners_losers"`, only `outcome.winnerSeatIds` and the seats in `outcome.lost` react (still characters only, still never the persona).
- Modify: `outcome.ts`: export `recapText(outcome)` → a message headed `**Strip Poker — game over**` that names the winner and lists each player with what they still wear.
- Modify: `server-entry.ts` `followHand`: when `outcome.gameOver`, post `recapText` after the reactions and draw a final picture unless `drawWhen === "manual"`. `game_end` draws only here.
- Test: `tests/server.test.mjs`

- [ ] **Step 1: Failing tests:**
  - `test("reactions are told exactly what came off")`: the model prompt contains `lost: boots`, or whatever the stub loss is.
  - `test("winners_losers: only the winner and the loser react")`: the model prompt lists only those characters.
  - `test("the last hand posts a recap and a final picture")`: hand with `gameOver`. Messages include one starting `**Strip Poker — game over**`. With `drawWhen "game_end"` there's exactly one generation call.
- [ ] **Step 2–4:** Build, see the failures, implement, and run again. Expect PASS.
- [ ] **Step 5:** Commit `strip-poker: reactions to the item lost, a recap at the end`.

### Task 7: Server and client: age marker and setup options

**Files:**
- Modify: `server-entry.ts`: `seatsFor` adds `blanket: boolean` (`!adult`) to each seat; route `POST /:chatId/seats/:seatId/age` body `{age:number}` (an integer 18–120, else 400). It writes the age field through `engineCall("PATCH", "/api/characters/:id", …)` for a character card, or `/api/characters/personas/:id` for a persona card. Check `saveCard` (Engine `routes/characters.routes.ts:422`) for whether `data.extensions` merges or replaces, and send the card's full `extensions` with `age` set.
- Modify: `$ENGINE/client/src/hooks/use-strip-poker.ts`: `StripPokerSeat.blanket`; `useSaveStripPokerAge()`; `startGame` first posts `game/start`.
- Modify: `StripPokerSetup.tsx`: a "blanket" chip and an age box with Save on those seats; selects for **Pictures** (Every hand / When clothes come off / At the end / Only when I ask) and **Reactions** (Everyone / Winner and loser); both go into `config`.
- Test: `tests/server.test.mjs`

- [ ] **Step 1: Failing tests:**
  - `test("seats without a stated adult age are marked for the blanket")`.
  - `test("saving an age writes the card's age field; under 18 is refused")`: the PATCH payload's `data.extensions.age` is 30; age 16 gets a 400 and no PATCH.
- [ ] **Step 2–4:** Build, see the failures, implement, and run again. Expect PASS. Then run `npx tsc --noEmit -p` on the Engine client checkout for the client files, if the build doesn't type-check them.
- [ ] **Step 5:** Commit `strip-poker: mark blanket seats, save an age, choose pictures and reactions`.

### Task 8: Client board: Illustrate, Redraw, header status, clothing bets

**Files:**
- Modify: `StripPokerBoard.tsx`, `use-strip-poker.ts`.

**Interfaces:**
- Consumes the routes from Task 4: `GET picture/prompt`, `POST picture`, `GET picture/status`.

- [ ] **Step 1:** Add an **Illustrate** button in the header. It opens a panel with a textarea pre-filled from `GET picture/prompt`, a "Covered (blanket)" note when `guarded`, and **Draw**, which calls `POST picture` with the edited prompt. When a hand's picture part answered `"failed"`, the recap shows **Redraw**, which opens the same panel with `hand` set.
- [ ] **Step 2:** In the folded header, show "Hand N" and, while `picture/status` says drawing (polled every 3 s while folded and a follow-up or manual draw is running), "drawing…".
- [ ] **Step 2b:** When you resign from the board, the board also posts `game/end`, so the Illustrator comes back.
- [ ] **Step 3:** Without chips, the bet and raise controls count articles ("Bet 2 articles"). Their bounds come from the view's legal moves, as in chip modes.
- [ ] **Step 4:** Build. Install in a scratch copy is not possible, so check the client through the release on the phone in Task 9, with a headless screenshot of the board (playwright-core at `/home/dev/Comiccreator/node_modules/playwright-core`, the secret sent as a header).
- [ ] **Step 5:** Commit `strip-poker: illustrate and redraw on the board`.

### Task 9: Release 1.2.0

**Files:** `src/feature.json` (1.2.0), `CHANGELOG.md`, `README.md` (the new options and the age box), `scripts/validate.py` (→ `releases/v1.2.0`), `releases/v1.2.0/` via `--release`.

- [ ] **Step 1:** Bump, write the changelog, and build with `--release`.
- [ ] **Step 2:** Run the full suite and `python3 scripts/validate.py`. Both must pass.
- [ ] **Step 3:** Commit on branch `strip-poker-1.2.0` and open the PR. Installing on the phone needs the user's go-ahead: stopping Marinara, checking staging first.
