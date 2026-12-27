# Strip Poker

A Marinara Engine agent package: Texas Hold'em for Conversation chats where clothing covers bets once chips run
short. It is made from the official Poker package 1.0.10 and installs next to it. Poker itself is not changed.

Target: **Marinara Engine v2.5.4 staging** (`1739d86442`, Capability API 1.878).

| Path | What it is |
| --- | --- |
| `releases/v1.0.0/` | Built package, `install.mjs` and `SHA256SUMS` |
| `install.mjs` | Installs the newest release, or takes it out |
| `src/` | Everything that differs from Poker, laid out as in Marinara-Agents, and `feature.json` (id, version, permissions) |
| `build.mjs` | Builds the package with Marinara-Agents' own build script |
| `tests/` | Node tests that run the built package |

Poker's code comes from [Marinara-Agents](https://github.com/Pasta-Devs/Marinara-Agents) `e54e4ac4`, under its AGPL-3.0
(`LICENSE`), which also covers this folder.

## Install

Stop Marinara Engine, then from this folder (Node 24, nothing else needed):

```sh
node install.mjs --data-dir <Marinara-Engine>/packages/server/data
```

Start the Engine, open a Conversation chat and type `/strippoker`, or write "let's play strip poker".

- The script checks every file against the manifest first, and stops if one differs or if the Engine is running. If your
  Engine isn't on port 7860, add `--port <port>`.
- It copies the package to `capability-packages/versions/strip-poker/1.1.0/` and lists it in
  `capability-packages/installed.json`. The old list is kept as `installed.json.before-strip-poker-<time>`.
- Strip Poker goes first in that list. The Engine opens the first game whose name is in a message, and "strip poker" also
  contains "poker".
- To update, run it again from a newer release. To remove it, add `--uninstall`.

## Playing

**Stakes.** *Normal* uses Poker's stack. *Short stack* starts everyone at 20 big blinds, adjustable. *No chips* plays for
clothing alone.

**Clothing.** The setup screen reads each player's active Wardrobe outfit in this chat and splits it into items. Edit,
add or remove items before the deal; the top item is put up first. The lists belong to the game: cards and the Wardrobe
are never written to.

**With chips.** Each item is worth the same number of chips, 5 big blinds unless you change it.

- Chips go in first. What they can't cover is covered by as few items as will do it, each counted in full: an item worth 50
  used to call 40 puts 50 in the pot. The extra 10 counts towards that player's next bets in the hand.
- Win any part of the pot and your items come back, with the chips. Otherwise they come off. The winner gets no chips for
  other players' items.
- A bet nobody called comes back, items included.
- You're out when you have no chips and no clothing.

**No chips.** Everyone antes one item per hand. The winner, or each tied winner, keeps theirs; everyone else loses it, folded
or not. There is nothing to bet, so you check or fold.

**End.** The game ends when one player has anything left, or at the hand limit. At the limit, the most chips plus clothing
value wins.

**After each hand** the outcome is posted in the chat, the characters react knowing what everyone still wears, and a picture
of the table is attached to the outcome message. The picture uses the connection of the chat's Illustrator agent, or else
the default image connection, with up to four players' avatars as references, the persona's included. If it fails, the reason goes in the Engine's
log and the game carries on. When every player's card,
the persona's included, states an age of 18 or over, the picture shows exactly what each player still has on. The proof
has to be the card's age field or an "Age: N" line; a prose age ("a 30-year-old") never counts, because it can be
someone else's. If any card has no such age, an unreadable one, any age under 18 anywhere in it, or words that point
younger (teen, high school, 7th grader and similar), that picture keeps 1.0.0's guard: a blanket for anyone whose clothes
don't cover them or who wears only revealing items, and nudity in the negative prompt.

A character whose card gives an age under 18 can't be seated.

## Rebuild against a newer Engine

You need a checkout of each upstream repository with its dependencies installed:

```sh
git clone -b staging https://github.com/Pasta-Devs/Marinara-Engine
git clone https://github.com/Pasta-Devs/Marinara-Agents
(cd Marinara-Engine && corepack pnpm install --frozen-lockfile --ignore-scripts && corepack pnpm --filter @marinara-engine/shared build)
(cd Marinara-Agents && npm ci)
```

1. Raise `version` in `src/feature.json` and add an entry to `CHANGELOG.md`.
2. `node build.mjs --engine <Marinara-Engine> --agents <Marinara-Agents>` writes `build/package/`. The Capability API,
   Engine version and commit in the manifest come from the Engine checkout.
3. Test it: `STRIP_POKER_PACKAGE=build/package node --test tests/*.test.mjs`
4. Add `--release` to the build command to write `releases/v<version>/` too. It never overwrites a release.

If the build script upstream has changed so much that `build.mjs` can't add the package, it stops and names the line it
looked for.

## Merge upstream Poker fixes

The files copied from Poker keep its internal names (`pokerEngine`, `PokerState`), so a fix usually applies as it is.
In the Marinara-Agents checkout:

```sh
git diff e54e4ac4..HEAD -- sources/engine/packages/shared/src/features/turn-games/poker \
  sources/engine/packages/client/src/components/chat/PokerBoard.tsx \
  sources/engine/packages/client/src/components/chat/PokerSetup.tsx \
  sources/engine/packages/client/src/hooks/use-poker.ts \
  sources/engine/packages/client/src/stores/poker-game.store.ts > poker.patch
sed -e 's#sources/engine/#src/engine/#g' -e 's#turn-games/poker/#turn-games/strip-poker/#g' \
  -e 's#/Poker\(Board\|Setup\)\.tsx#/StripPoker\1.tsx#g' -e 's#/use-poker\.ts#/use-strip-poker.ts#g' \
  -e 's#/poker-game\.store\.ts#/strip-poker-game.store.ts#g' poker.patch > strip.patch
```

Then, in this repository: `git apply --3way --directory=projects/strip-poker strip.patch`. Without the upstream blobs
Git can't merge three ways; use `--reject` instead and apply what is left by hand.

Next, record games from the new Poker and check that Strip Poker without clothing still plays them the same:

```sh
node tests/poker-parity.mjs <Marinara-Agents>/packages/poker
STRIP_POKER_PACKAGE=build/package node --test tests/poker-parity.test.mjs
```

Finish with the rebuild steps above, and put the new Poker commit in this file and in `CHANGELOG.md`.

## Tests

`node --test tests/*.test.mjs` runs the newest release without installing anything. `python3 scripts/validate.py` at the
repository root runs it too.

- `engine.test.mjs`: betting with clothing, side pots, item value, losing and keeping items, elimination, antes and folds,
  the three stakes.
- `server.test.mjs`: outfits, the outcome message, reactions, pictures.
- `install.test.mjs`: install, update, uninstall and every refusal.
- `poker-parity.test.mjs`: 300 recorded games of Poker 1.0.10, played move for move. Upstream has no tests of Poker's
  rules to run instead.
