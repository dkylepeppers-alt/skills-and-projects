# Templates

The six content templates below pass against **Engine v2.5.4** at `1d64edd2b2a1d78143671fb9532148bdf0076de1` (Zod 4). The map hierarchy profile also passes the companion Agents model at `30e9d7a1874e0ab84252a88e195f75569808347d`. The two extension templates pass the Engine's extension importer, schema and `scripts/lint-extension.mjs`, and run in `scripts/marinara-extension-stub.mjs` (see `scripts/test-extension-tools.mjs`). The agent-package template passes the package-manifest and agent-definition checks. Replace content while preserving each format's actual shape; run the validator after edits.

| File | What it demonstrates |
|---|---|
| `lorebook.marinara.json` | Native envelope, nested folders, recursion keys, weighted exclusion group, picture-aware decision trigger and Outlet. |
| `character.marinara.json` | V2 card with Marinara extensions, Public Face, a wardrobe (default outfit and a keyword-tagged one), macros and example dialogue. |
| `persona.marinara.json` | Native persona with fields read by persona macros, including Public Face. |
| `map-template.json` | Eight locations, emoji icons, three child presentation styles, layers, hidden link and model memory. |
| `preset.marinara.json` | Native preset, explicit enabled flags/order IDs, group, `skipWrap`, character/history markers, choice defaults and mode prompts. |
| `regex-scripts.json` | Current `marinara.regex-scripts` wrapper and one display-only regex; legacy bare arrays remain importable. |
| `extension-browser/` | Sandboxed Browser Extension ("Scene Notes"): per-chat private notes in a Marinara-rendered panel, a Command Center entry, context subscription, storage namespaced by chat, cleanup. No capabilities. |
| `extension-server/` | Server Extension ("Uptime Log"): storage, a managed interval timer and cleanup. Needs Seatbelt or Bubblewrap on the host. |
| `agent-package/` | Catalog builder inputs, separate from native Agent-config transfers. Manifest and definitions pass the release schemas, but placeholder hashes must be regenerated before installation. |

The original four content templates share the Ashen Vale setting. Their destination-dependent character/lore IDs are empty: link in the app, or use the map's actual portable-lore workflow for bundled remapping. These samples are schema-tested; no live application import test is implied.

Game, avatar and extension formats use their own tools/parsers. See the matching references for pinned upstream examples rather than wrapping them in a generic native envelope.
