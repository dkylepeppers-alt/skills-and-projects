# Changelog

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
