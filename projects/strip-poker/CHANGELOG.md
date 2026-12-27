# Changelog

## 1.1.0 — 2026-12-27

- The persona's avatar now goes with the picture's references, like the characters' avatars (up to four in all).
- When every seat's card states an age of 18 or over, the picture shows exactly what each player still wears, without
  the blanket or the nudity terms in the negative prompt. A missing or unreadable age, or a word in the card that points
  under 18, keeps 1.0.0's covered picture. Only an age field or an "Age: N" line starting a line of the description
  or personality proves an age; every age anywhere in the card, nested fields included, must be 18 or over. An age field
  written as a word under 18 ("sixteen") now blocks the seat too.
  Characters whose card gives an age under 18 still can't be seated.
- Built against Engine staging `c90ec3280c`.

## 1.0.0 — 2026-12-27

First release, from Poker 1.0.10 (Marinara-Agents `e54e4ac4`), built against Engine staging `1739d86442`.

- Clothing covers bets once chips run short. Three ways to play: Poker's stack, a short stack, or no chips at all.
- Starting clothes come from each player's active Wardrobe outfit and can be changed in the setup screen.
- After each hand the outcome goes into the chat, the characters react, and a picture of the table is added.
- Fixes a fault that Poker 1.0.10 has: when the big blind has less than the small blind put up, the small blind can
  neither check nor call.
