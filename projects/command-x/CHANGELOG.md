# Changelog

## 1.1.0 — 2026-12-08

For Marinara Engine v2.5.3. Compared with the 1.0.0 baseline in `releases/v1.0.0/`.

### Extension

- **Command sets.** Several sets per turn, each with its own recipients and rows, so one character gets one set of
  commands and another gets a different set in the same message. The preview groups lines by set.
- **Active-effects record.** BELIEVE and FORGET are written to a lorebook the chat owns: one locked, always-on
  entry per recipient, limited to that character's turns when the recipient is a card. The panel lists them with
  remove buttons. The book or an entry is recreated if it was deleted in the app.
- **Expiry no longer erases lasting effects.** A message with visible text never expires. One holding a BELIEVE or
  FORGET expires only once the record holds it. The expiry queue is cleared when expiry is turned off.
- **Recipients are required.** A set with nobody picked is an error instead of a line with no addressee.
- **Macro guard** updated for v2.5.3: `character`, `speaker`, `publicface`, `datetime`, `persona_about`,
  `lastGenerationType`, the case and trim macros and the rest, card references, `random:`/`roll:`/`var:` and
  similar prefixes, `::`, and a leading `#`, `/` or `@`. Every `{` and `}` is removed from field text. Single
  words get a warning about preset and chat variables.
- **Order.** Rows can be reordered. The default order is Belief, Emotion, Thought, Basic, Memory.
- **Send refuses a chat-box draft**, which used to be sent along with the payloads without showing in the
  preview. Fill appends after the draft.
- Per-chat settings are kept for the 60 most recently used chats.
- Phone layout respects the notch, home bar and on-screen keyboard (`env(safe-area-inset-*)`,
  `--mari-visual-viewport-*`).
- Alt+Shift+X is ignored while typing in a text box outside the panel, so Mac users can type `˛`.
- Version 1.1.0, comments updated for 2.5.3.

### Lorebook

All entry and folder IDs are unchanged. Content and descriptions were rewritten.

- **No onset or origin.** Portrayal rules name the phrasing to avoid ("suddenly", "from within", "unbidden", "a
  new thought", "something shifts", "as if it had always been there", "it feels like her own" and more), with
  wrong and right examples. The execution beat, emotion and thought entries open the recipient already in the
  middle of it. They give no reason or an ordinary one of their own, and never "for some reason" or "on a whim".
- **New reminder entry** at depth 0 (`cxReminderD0aLq7Wm3Zp`), next to the latest message.
- **Whispers.** A whisper whose text begins with `{{COMMAND}}` is a payload, not something heard. A narrator
  doesn't react to it.
- **Pronouns.** "You" is the recipient and "I/me" is `{{user}}`. In THOUGHT, "I" is the recipient.
- **Only `{{user}}` sends commands**; the model never writes a `{{COMMAND}}` line or acts for `{{user}}`.
- **BELIEVE**: a new belief replaces only an earlier one it contradicts. **FORGET**: measured in story time.
  Both refer to the "Active Command-X effects" entries.
- A line without `to=` goes to the character `{{user}}` is addressing.

### Project

- Source split into `core.js` (pure, tested) and `panel.js`, built by `build.mjs` into a folder and a
  reproducible ZIP.
- Unit tests and a Chromium end-to-end check against a mock Engine.

## 1.0.0 — recorded baseline

The extension (seventh export) and lorebook as uploaded on 2026-12-08, stored unchanged in `releases/v1.0.0/`.
