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
- It copies the package to `capability-packages/versions/strip-poker/1.2.0/` and lists it in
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

**No chips.** Everyone antes one item per hand, and bets are counted in items: a bet of 2 puts up your next 2 items. The
winner, or each tied winner, keeps theirs. Everyone else loses what they put in that someone matched, folded or not; an
over-bet nobody could match comes back.

**End.** The game ends when one player has anything left, or at the hand limit. At the limit, the most chips plus clothing
value wins.

**Names.** Every player, the persona included, plays under their card's name.

**After each hand** the outcome is posted in the chat and the characters react to exactly what came off. Setup's
*Reactions* choose everyone or only the winner and whoever lost clothing. The last hand is followed by a recap of who
won and what everyone ends up in.

**Pictures.** Setup's *Pictures* draw every hand, only when clothes come off, at the end of the game, or only when you
ask. The board's picture button opens the prompt and draws the table at any time; a hand whose picture failed offers
*Redraw* (one failed try is always retried first). Each picture starts from the game's last one, then up to four in all
of the players' avatars, the persona's included, so the table stays the same from hand to hand. The picture uses the
connection of the chat's Illustrator agent, or else the default image connection.

While a game runs, the chat's illustrating agents (the Illustrator, and any agent whose id says illustrator) are paused
so their pictures don't compete with the table's. They are put back when the game ends, or after an abandoned game, when
the next one ends.

**Ages.** When every player's card, the persona's included, states an age of 18 or over (its age field, or an "Age: N"
line in its description or personality), the picture shows exactly what each still wears, and the prompt can be edited.
Otherwise the picture keeps 1.0.0's covered look and the prompt is shown as it is. The setup screen marks those players
*Blanket*, with a box that saves an age to the card. A character whose card gives an age under 18 can't be seated.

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
