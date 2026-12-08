# Changelog

## 1.1.1 — 2026-12-08

Fixes from review of 1.1.0. The lorebook is unchanged.

- **No silent loss of effects.** A list is no longer capped at 12; effects stay until removed in the panel, which
  suggests a cleanup past 12. The effects book is created with `tokenBudget` 0, and an existing book's 2048-token
  default cap is lifted on the next write, so a long record is never cut from the prompt.
- **Reasserting a belief** moves it to the end, so A, not-A, A ends on A.
- **Only delivered effects are recorded.** With whisper routing, a card's BELIEVE or FORGET is recorded only when
  the saved message shows its whisper delivered. A message with an undelivered one never expires.
- **Sync is robust.** Every recipient a send addresses is written, so an entry lost to a failed write or deleted in
  the app is restored before its message may expire. Entries written before a failure are kept, so Retry patches
  them instead of creating duplicates.
- **Upgrade.** An expiry queue saved by 1.0.0 is discarded (it was built without the eligibility rules); the queue
  now carries a format marker.
- **Macro guard** refuses `banned` followed by anything: the app deletes the whole `{{banned …}}` block.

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
