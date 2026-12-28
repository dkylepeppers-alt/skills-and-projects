# Changelog

## 1.3.1 — 2026-12-28

- `/strippoker` starts a game in Roleplay chats too. The Strip Poker button above the message box is gone.

## 1.3.0 — 2026-12-28

- Strip Poker can be played in Roleplay chats: a button above the message box starts it, results are narration, reactions
  follow the scene's style, and the roleplay's own replies know the table.
- More realistic talk. Not everyone reacts to every hand, characters answer each other, and a scarf no longer gets the
  same reaction as a shirt. They remember losing streaks and how the hand was played.
- Table talk during a hand comes at the big moments instead of one stock line after every move. Setup: *Table talk*.
- The chat's own model voices its characters. Before, the default model for agents did when one was set.
- The recent chat is sent with everyone's name on their lines, so guessed clothes land on the right person.
- A character dealer takes part in the table talk instead of announcing every hand and flop.
- Fixed: the board's capped height had no effect. It now scrolls, with the buttons always in reach, and your cards and the
  hand's result come before the seats.
- Built against Engine staging `6277626769`.

## 1.2.0 — 2026-12-28

- The board's picture button shows the prompt and draws the table at any time; a failed hand picture offers Redraw. The
  prompt is editable when every card at the table states an age of 18 or over.
- Setup chooses when pictures are drawn (every hand, when clothes come off, at the end, only when asked) and who reacts
  (everyone, or the winner and whoever lost clothing).
- Each picture starts from the game's previous one, and a failed one is tried once more.
- The chat's Illustrator (and other illustrating agents) are paused during a game and put back after it.
- Setup marks players drawn under the blanket and can save an age to their card (not to a card that gives one under 18).
- Without chips, bets and raises are counted in articles of clothing.
- The persona plays under its card's name, not "You".
- Reactions name exactly what came off; the last hand is followed by a recap and the game's final picture.
- Built against Engine staging `d22aaf0bd8`.

## 1.1.1 — 2026-12-27

- Fixed: a hand's picture was sometimes generated and then lost ("Maximum call stack size exceeded"), because the
  returned picture, several megabytes long, was split with a regular expression. It is now split with plain string
  work, so every picture the image connection returns is kept.
- Built against Engine staging `7768808083`.

## 1.1.0 — 2026-12-27

- The persona's avatar goes with the picture's references, like the characters' avatars (up to four in all).
- When every seat's card states an adult age (its age field, or an "Age: N" line in its description or personality),
  the picture shows exactly what each still wears, without the blanket or the nudity terms. Otherwise it keeps 1.0.0's
  covered picture.
- Players with no Wardrobe outfit are dressed from the recent chat and their card by one model call, else in everyday
  clothes, so the setup screen is never empty.
- The board folds down to its header line and scrolls inside a capped height, so the conversation stays in view.
- Built against Engine staging `c90ec3280c`.

## 1.0.0 — 2026-12-27

First release, from Poker 1.0.10 (Marinara-Agents `e54e4ac4`), built against Engine staging `1739d86442`.

- Clothing covers bets once chips run short. Three ways to play: Poker's stack, a short stack, or no chips at all.
- Starting clothes come from each player's active Wardrobe outfit and can be changed in the setup screen.
- After each hand the outcome goes into the chat, the characters react, and a picture of the table is added.
- Fixes a fault that Poker 1.0.10 has: when the big blind has less than the small blind put up, the small blind can
  neither check nor call.
