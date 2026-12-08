# v1.1.1 validation record

Recorded 2026-12-08 for the files listed in `SHA256SUMS`. Target: Marinara Engine v2.5.3,
`6e367fca698cc50a97bc42305a46d42a70f66228`. Node 24.22.3. `Command-X.marinara.json` is byte-identical to v1.1.0.

This release fixes the eight findings from the automated review of PR #46. Each was checked against the code and
the v2.5.3 source before it was changed:

- `{{banned …}}` is deleted by the macro engine (`macro-engine.ts`: `/^banned(?:\s+[\s\S]*)?$/i`).
- A lorebook's `tokenBudget` defaults to 2048 (`lorebook.schema.ts`) and is applied per book in
  `services/lorebook/index.ts`. 0 disables it.

## Passed

- `node --test tests/core.test.mjs`: 17/17. New since v1.1.0:
  - the guard refuses `banned`, `banned from leaving`, `Banned words`, and still accepts `bannedwords are fine`
  - a reasserted belief moves to the end (A, not-A, A ends on A) and keeps its id
  - lists grow past 12 without eviction
  - a reassertion still reports its recipient as changed, so the entry is rewritten
  - only whispers the saved message shows as delivered are recorded; open lines always count; no saved
    activity means no whispered effect
  - a saved expiry queue is reused only with the current format marker and while expiry is on
  - the effects book body carries `tokenBudget: 0`
- `node tests/extension.browser.mjs` (Playwright 1.63.0, Chromium, mock Engine API). Every v1.1.0 scenario,
  plus:
  - a book with `tokenBudget` 2048 gets `PATCH /api/lorebooks/:id {tokenBudget: 0}` on the next write
  - when Jon's entry is written and Mia's fails (HTTP 500), Jon's entry id is kept. The error notice appears, and
    Retry writes Mia's entry without duplicating Jon's (2 entries).
  - a belief whispered to Jon that the app rejects shows "Whisper not delivered: Jon", and it is not added to
    the record or his entry
  - the only console error is the browser logging that deliberate 500
- The skill's `validate-artifact.ts` (zod 4.6.7, tsx 4.20.6) against the v2.5.3 checkout:
  - the extension passes through the folder importer and `createPersonalExtensionSchema`, with the expected
    full-page-access warning
  - the lorebook, 2 folders and 9 entries pass
- `lint-extension.mjs`: no errors.
- The effects book body (with `tokenBudget: 0`), `{tokenBudget: 0}` as an update, and the entry bodies parse with
  the Engine's `createLorebookSchema`, `updateLorebookSchema`, `createLorebookEntrySchema` and
  `updateLorebookEntrySchema`.
- `python3 scripts/validate.py` passes with v1.0.0, v1.1.0 and v1.1.1 checksums.

## Not verified

- No live run. Everything listed under "Not verified" in v1.1.0's record still applies. The upgrade path from an
  installed 1.0.0 or 1.1.0 (the dropped expiry queue, and lifting the cap on an existing effects book) has been
  checked only against the mock.
