# v1.1.0 validation record

Recorded 2026-12-08 for the files listed in `SHA256SUMS`. Target: Marinara Engine v2.5.3,
`6e367fca698cc50a97bc42305a46d42a70f66228`. Node 24.22.3.

## Passed

- `node --test tests/core.test.mjs`: 14/14. Covers:
  - default type order and the macro guard (v2.5.3 macro names, prefixes, card references, leading `#`, `/`, `@`)
  - brace stripping and the required recipient
  - command sets in whisper and open-line output, skipped empty sets, and per-set errors
  - row reordering and routing
  - expiry rules: visible text never expires, and BELIEVE and FORGET only once recorded
  - the active-effects record: entry text, request bodies, character filters, removal and deduplication
  - anchors and per-chat storage pruning
  - the built script parses inside the Engine's full-page wrapper, uses only `marinara.fetch`, and sends
    `x-marinara-csrf: 1` on writes
  - the ZIP is reproducible and uses the Engine's export layout
  - the lorebook keeps every v1.0.0 entry and folder ID and setting, adds the depth-0 reminder, and drops the
    onset wording
- The skill's `validate-artifact.ts` (zod 4.6.7, tsx 4.20.6) against the v2.5.3 checkout:
  - `Command-X/manifest.json`: personal extension ok through the Engine's folder importer and
    `createPersonalExtensionSchema`. Extension lint ok. One expected warning: full page access runs unsandboxed.
  - `Command-X.marinara.json`: the lorebook, 2 folders and 9 entries ok.
- `lint-extension.mjs` on `Command-X/manifest.json`: no errors.
- The effects lorebook and entry request bodies built by `core.js` parse with the Engine's own
  `createLorebookSchema`, `createLorebookEntrySchema` and `updateLorebookEntrySchema` (from
  `packages/shared/src/schemas/lorebook.schema.ts`). A card recipient gets `characterFilterMode: "include"` with
  its ID; a name that isn't a card gets `"any"`.
- `node tests/extension.browser.mjs` (Playwright 1.63.0, Chromium, 412×900, mock Engine API). The built script ran
  inside the Engine's full-page wrapper with a host shim that mirrors `createFullPageExtensionApi`. Checked:
  - the panel lists the chat's two cards, not the persona
  - a set with nobody picked is an error
  - two rows reorder
  - a second set starts empty
  - `{{user}}` as a payload is refused
  - a chat-box draft blocks Send
  - two sets, Mia (thought, belief) and Jon (basic), go out as one message with three whispers in panel order
  - the effects book is created for the chat with the CSRF header
  - only Mia gets an entry, filtered to her card
  - a later send to one card in an Individual group posts with `/send` and then `/guided respond for "Mia"`
  - Mia's existing entry is patched with the FORGET and its anchor, not duplicated
  - the panel lists both effects; removing one patches the entry, and clearing Mia deletes it
  - cleanup removes the launcher and panel, with no page errors
- The release folder, ZIP and lorebook are byte-identical to `build/` (same bytes as `SHA256SUMS`).
- `python3 scripts/validate.py` passes with this project's tests and both releases' checksums added.

## Not verified

- No live run. Not checked: importing the folder as an External Extension, approving its hash, the panel against
  the real API or on a phone, whisper delivery and `roleplayCommandActivity` from a real generation, character
  filters on the effects entries in a live prompt, and expiry hiding messages through the real
  `bulk-hidden` route. On first use, check the prompt inspector for the "Active Command-X effects" entry on the
  recipient's turn and its absence on other characters' turns in an Individual group.
- Whether the rewritten lorebook actually stops onset narration ("suddenly", "from within"…) on a given model.
  That needs real chats.
