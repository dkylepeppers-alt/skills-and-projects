# Strip Poker 1.2.0 — design

Approved by the user in conversation on 2026-12-28.

## Why

Live games showed pictures that were inconsistent from hand to hand, came at times the player didn't choose, and competed
with the chat's Illustrator agent. No-chips games had nothing to decide but fold or check. A persona taken from the
character library (Jake) was named "You" at the table and in the results.

## Goals

1. **Illustrate button.** On the board, at any time (mid-hand included). It opens the picture prompt the package would
   send, in an editable box, with Draw. Edits apply to that one picture only.
2. **Redraw.** A hand whose picture failed shows the same box, labelled Redraw.
3. **When to draw** (setup option, kept in the game config): `every hand` (default) · `when clothes come off` ·
   `game end only` · `manual only`.
4. **Same scene each hand.** The previous picture of this game goes first in the references, then the seats' avatars,
   up to four in all.
5. **Retry once** automatically before a picture counts as failed.
6. **Illustrator paused during a game.** When a game starts, the package takes `illustrator` out of the chat's
   `metadata.activeAgentIds` and records that. It is put back when the game ends, or, after an abandoned game, when
   the next game in that chat starts.
7. **Blanket marker in setup.** A seat whose card states no age is marked; a box beside it saves an age to the card's
   age field.
8. **The persona's name, not "You".** The server resolves the human seat's name itself (persona library or character
   library) and passes it in the game config; the engine and every message use it. The board drops the "(you)" tag.
9. **Betting without chips, in clothing.** Each article counts 1. Bet and raise any number of articles; the ante stays one
   article. A hand's losers lose all they put in; winners keep theirs. Bots get the same legal actions.
10. **Reactions** name the exact item lost. Setup option: everyone reacts (default) or only the winner(s) and loser(s).
11. **End-of-game wrap-up.** A final picture (when the draw setting allows any) plus a recap message: who won, who is left
    wearing what.
12. **Folded board header** shows the hand number and "drawing…" while a picture is in progress.

## Non-goals

- The Engine's own "You" label for user messages in the bot context (turn-game-bot-runner.service.ts) — Engine code, not
  this package.
- Changing the age rules (see below).

## Constraints

- The age rules are unchanged: a card stating an age under 18 cannot play; uncovered pictures only when every seat's
  card states an age of 18 or over (provenAdult). In a guarded picture the user may edit the prompt, but the negative
  prompt's nudity terms are fixed and not editable.
- The engine copy stays under Poker 1.0.10's names so upstream fixes merge.
- Built against the Engine checkout on the phone (staging 7768808083), Agents build from staging.
- Release as 1.2.0 in `releases/v1.2.0`; validator points at it.

## Approaches

- **No-chips betting.** (a) Make "none" a chip game whose stack is 0 and whose `itemValue` is 1, so the existing
  clothing-as-chips code does the betting; the ante stays. (b) A separate betting path counted in items. Picked (a): the
  clothing-commit code already exists and is tested in normal mode; (b) duplicates it.
- **Manual pictures.** (a) Server routes: GET the prompt for the current table, POST a draw with an edited prompt.
  (b) Client builds the prompt. Picked (a): the prompt and the age decision live on the server.
- **Illustrator pause.** (a) Edit the chat's `activeAgentIds`. (b) Ask the Engine for a hook. Picked (a): no hook exists.

## Left to the builder

Layout of the prompt box and the setup options; the wording of the recap; how the "drawing…" state is polled (the board
already polls the hand's picture part).
