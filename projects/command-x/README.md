# Command-X

A Marinara Engine extension and lorebook. You build `{{COMMAND}}` lines in a phone-style panel and send them
through the chat box. The lorebook tells the model how a recipient carries them out: as their own action, feeling,
thought, belief or lost time, never as something that arrived from outside.

Target: **Marinara Engine v2.5.3** (`6e367fca698cc50a97bc42305a46d42a70f66228`).

| Path | What it is |
| --- | --- |
| `src/extension/core.js` | Pure logic: payload text, macro guard, command sets, routing, active-effects record, expiry rules |
| `src/extension/panel.js` | The panel, chat-box delivery, lorebook writes and storage (runs inside the Engine's full-page wrapper) |
| `src/extension/extension.css`, `manifest.json` | Styles and the extension manifest |
| `src/lorebook/Command-X.marinara.json` | The lorebook (native Marinara export) |
| `build.mjs` | Builds `build/`; `--release X.Y.Z` also writes `releases/vX.Y.Z/` with `SHA256SUMS` |
| `tests/` | Node unit tests and a Chromium end-to-end check against a mock Engine |
| `releases/v1.0.0/` | The files as uploaded before any change here (recorded baseline) |
| `releases/v1.1.0/` | First release of the changes below (superseded) |
| `releases/v1.1.1/` | Current release: 1.1.0 plus review fixes |

## Install

1. **Extension.** Full page access only stays on for **External Extensions**. A Personal Extension that asks for
   it is switched back off at restart (Engine changelog #8113). Start the server with
   `ENABLE_EXTERNAL_EXTENSIONS=true`, turn on External Extensions in **Settings → Danger Zone**, then use
   **Import Extension Folder** on `releases/v1.1.1/Command-X/`. Approve the content hash and enable it.
   `Command-X.personal-extension.zip` holds the same three files in the Engine's own export layout.
2. **Lorebook.** **Lorebooks → Import** `releases/v1.1.1/Command-X.marinara.json`, then assign it to the chats or
   characters that use Command-X. It keeps the same IDs as 1.0.0, so importing over the old copy updates it.
3. Open the panel with the Command-X button or **Alt+Shift+X**.

## Using it

- **Command sets.** Each set has its own recipients and its own rows. Add a set with **+ Set** (up to 6) to send
  one set to Mia and another to Jon in the same turn. Each set needs at least one recipient.
- **Rows.** Belief, Emotion, Thought, Basic and Memory, in that order by default (inner state first, the action
  next, forgetting last). Use the arrows to reorder; lines are sent in the order shown.
- **Delivery.** In a Roleplay chat with commands and Whisper on, a card recipient gets a private
  `[whisper: …]` tag. Names that aren't cards, Merged groups, Conversation chats or **Open line only** get an open
  `{{COMMAND}} {{to=Name}} …` line that everyone reads. At most 24 whispers fit in one message.
  In an Individual group, when the whole send is whispers to one card, Command-X posts with `/send` and then
  asks that card to answer (`/guided respond for "Name"`).
- **Send and Fill.** Send refuses while the chat box has a draft in it, so nothing extra rides along unseen.
  Fill puts the lines in the chat box (after any draft) without sending.
- **Macro guard.** Field text has its braces removed. Text the Engine would read as one of its own macros
  (`{{user}}`, `{{character}}`, `{{random:…}}`, `{{banned …}}`, a card reference, a leading `#`, `/` or `@`, and
  the rest) is refused with a message. A single word gets a soft warning: a preset or chat variable with that
  name would replace it. For the same reason, don't create preset or chat variables named `COMMAND`, `BELIEVE`, `FORGET`,
  `THOUGHT` or `EMOTION`.

## Active-effects record

Beliefs and forgotten time have to outlast their message, which scrolls out of context or gets summarized. With
**Keep an active-effects record** on (the default), every BELIEVE and FORGET you send is also written to a
lorebook the chat owns, `Command-X effects — <chat name>`:

- One locked, always-on entry per recipient, so the Lorebook Keeper agent leaves it alone. A card's entry is
  limited to that character's turns. In a Merged group everyone shares one prompt, so everyone sees it.
- Beliefs are listed as held; sending one again moves it to the end, after anything it contradicted. A forgotten
  stretch is recorded with the last lines of the latest message as its end point.
- Only what reached its recipient is recorded. A whisper the app rejected records nothing, and its message never
  expires.
- Nothing is dropped automatically, and the book has no token cap (`tokenBudget` 0), so a long record is never cut
  from the prompt. Past 12 items in a list the panel suggests removing what no longer applies.
- The panel's **Active effects** list shows each one with a remove button, plus one to clear a person. Removing a
  person's last effect deletes their entry. If a write fails, the panel says so and offers Retry; entries already
  written are kept, so Retry never duplicates them.

**Expire sent commands** hides a sent message from the AI after a number of replies. It never hides a message
that has visible text, and hides one holding a BELIEVE or FORGET only once the record has it. An expiry queue
saved by 1.0.0 is discarded on upgrade, because it was built without these rules.

## Lorebook

Nine always-on entries: overview, portrayal rules, syntax sheet, execution beat, and playbooks for emotion, memory,
belief and thought. The ninth is a two-line reminder at depth 0, next to the latest message, where it holds
better late in long chats. The rules target onset narration directly: no "suddenly", "from within", "a new
thought", "as if it had always been there" and the like, with wrong and right examples. They also say that a whisper
beginning with `{{COMMAND}}` is a payload, not something heard. Finally, only `{{user}}` sends commands, and the
model never writes one.

Roleplay background agents (trackers, Lorebook Keeper) read every whisper. If you use them, check that they don't
record "{{user}} whispered to Mia" as a story event.

## Build and test

```bash
node build.mjs                         # build/ (ignored)
node --test tests/core.test.mjs        # unit tests, ID preservation, built-script checks, ZIP reproducibility
node tests/extension.browser.mjs       # Chromium + mock Engine; needs Playwright
node build.mjs --release 1.2.0         # after bumping manifest.json; never overwrites a release
```

The Engine schema check uses the skill's validator (`skills/marinara-engine-authoring/scripts/README.md`) with a
v2.5.3 checkout:

```bash
node --import tsx ../../skills/marinara-engine-authoring/scripts/validate-artifact.ts \
  build/Command-X/manifest.json build/Command-X.marinara.json
```
