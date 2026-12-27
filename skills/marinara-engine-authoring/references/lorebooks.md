# Lorebooks

Contents: [Book fields](#book-fields) · [Folders](#folders) · [Entries](#entry-fields) · [Images](#images) · [Authoring patterns](#authoring-patterns-worth-using) · [In-app organization](#in-app-organization) · [SillyTavern](#differences-from-sillytavern)

Schema: `packages/shared/src/schemas/lorebook.schema.ts`. Docs: `docs/lorebooks/`. Template: `templates/lorebook.marinara.json` (validated against the real schema).

Verified against Engine **v2.5.4** (released 2026-12-20), commit `1d64edd2b2a1d78143671fb9532148bdf0076de1`. Source contracts: [schema](https://github.com/Pasta-Devs/Marinara-Engine/blob/1d64edd2b2a1d78143671fb9532148bdf0076de1/packages/shared/src/schemas/lorebook.schema.ts), [native importer](https://github.com/Pasta-Devs/Marinara-Engine/blob/1d64edd2b2a1d78143671fb9532148bdf0076de1/packages/server/src/services/import/marinara.importer.ts), [scan orchestration](https://github.com/Pasta-Devs/Marinara-Engine/blob/1d64edd2b2a1d78143671fb9532148bdf0076de1/packages/server/src/services/lorebook/index.ts). Defaults below describe the create API; import behavior is called out separately. Source code wins over prose docs.

File shape: the `marinara_lorebook` envelope with `data: { lorebook, entries[], folders[] }`.

## Book fields

| Field | Default | Notes |
|---|---|---|
| `name` | — | required, 1–200 chars |
| `description` | `""` | |
| `category` | `"uncategorized"` | `world` \| `character` \| `npc` \| `spellbook` \| `uncategorized` |
| `scanDepth` | `2` | recent messages scanned for keys; `0` scans all history |
| `tokenBudget` | `2048` | book cap on injected lore; `0` removes this cap, not a disable switch; chat-wide budgets still apply |
| `entryLimit` | 100 | max entries activated per generation |
| `recursiveScanning` | `false` | let activated entries trigger further entries |
| `maxRecursionDepth` | `3` | 1–10 |
| `excludeFromVectorization` | unset | book-level semantic-search opt-out. Since 2.5.3 the schema leaves it optional: an unset value follows **Settings → Advanced → Features → Vectors on for new lorebooks** (off by default, so the book is excluded; `LOREBOOK_NEW_BOOK_VECTORS` sets it from the environment). Write it explicitly in authored files |
| `vectorQueryDepth`, `vectorScoreThreshold`, `vectorMaxResults` | 10 / 0.3 / 10 | semantic search tuning |
| `vectorIncludeAssistant` | `false` | include assistant messages in the semantic-search query |
| `characterId` / `characterIds` | `null` / `[]` | mutually exclusive — using both is a validation error |
| `personaId` / `personaIds` | `null` / `[]` | same rule |
| `chatId` | `null` | chat-scoped book |
| `isGlobal` | `false` | cannot be combined with any character or persona target |
| `enabled` | `true` | |
| `hiddenFromLibrary` | `false` | |
| `scope` | `{ mode: "all", chatIds: [] }` | `all` \| `disabled` \| `specific` |
| `tags` | `[]` | |
| `generatedBy` | `null` | forced to `"import"` on import; `lorebook-maker` is normalized to `agent` |
| `sourceAgentId` | `null` | source agent identity; do not invent an installation-local ID |
| `imagePath` | `null` | the book's cover picture (2.5.3), a server path set by uploading in the app; not portable |
| `imageCrop` | `null` | crop of the cover (the avatar-crop shape); `null` shows it uncropped, and a new upload resets it |

Leave the character/persona/chat links empty when authoring offline — those IDs do not exist until the target is in the app.

**Native-import differences.** Write real JSON booleans, not strings: several lorebook and entry flags use `Boolean(value)`, so `"false"` becomes true. Since 2.5.3 an omitted book `excludeFromVectorization` follows the **Vectors on for new lorebooks** setting (before, it imported as false, i.e. vectors on); write it explicitly. `hiddenFromLibrary` is not copied by the importer. The **cover picture does not travel**: native export writes the server `imagePath` and `imageCrop` without embedding the file, and native import copies neither, so set the cover again in the app after import. (Chub downloads through the in-app browser do bring their picture.) Scope links and `sourceAgentId` are copied without cross-install ID remapping; folder IDs are remapped. Use unlinked scope fields for a portable authored book.

## Folders

`folders[]` entries carry `id`, `name`, `parentFolderId`, `order`, `enabled`. Nesting survives import: the importer creates every folder at root first, builds an old-ID → new-ID remap, then re-parents through the same cycle guard the app uses. A dangling or cyclic parent silently leaves that folder at root rather than failing the import — so a wrong `parentFolderId` produces a flat book, not an error.

Entries point at folders through `folderId` using the exported folder `id`. `null` means root.

## Entry fields

Required: `name` (1–200). Everything else defaults.

**Content and matching**

`content`, `description`, `keys[]`, `secondaryKeys[]`, `selective`, `selectiveLogic` (`and` | `and_all` | `or` | `not` | `not_all`), `matchWholeWords`, `caseSensitive`, `useRegex`, `probability` (percent, `null` = always), `scanDepth` (`null` inherits the book; `0` scans all history; positive values scan that many recent messages).

`description` is routing metadata for the Knowledge Router, not injected lore. Put model-visible facts in `content`.

`additionalMatchingSources[]` scans extra fields for this entry's keys: `character_name`, `character_description`, `character_personality`, `character_scenario`, `character_tags`, `persona_description`, `persona_tags`.

**Filters**

`characterFilterMode` / `characterFilterIds`, `characterTagFilterMode` / `characterTagFilters`, `generationTriggerFilterMode` / `generationTriggerFilters` — each mode is `any` | `include` | `exclude`. Generation triggers are the `{{lastGenerationType}}` labels (`normal`, `continue`, `regenerate`, `impersonate`, `guided`, `autonomous`, `turn_game`, `preview`, `game_setup`, `lorebook_scan`, `retry_agents`, and more over time).

**Placement**

`position` accepts only `0`, `1`, `2`, `7`:

| Value | Meaning |
|---|---|
| `0` | Before chat history |
| `1` | After chat history |
| `2` | At depth — injected *inside* recent messages, `depth` messages back (default 4) |
| `7` | Outlet — not injected at all; collected by `{{outlet::name}}` |

`order` (default 100) sets insertion order among co-activated entries; lower is earlier, and lower survives trimming first when the budget is tight. `role` (`system` | `user` | `assistant`) only matters at position 2.

Before (`0`) and After (`1`) land where the preset puts its lorebook markers. A **Lorebook Marker (All)** places whatever an earlier Before/After marker has not already placed, so alone it emits both together; the built-in Universal Preset has one before chat history. A preset with no lorebook marker gets a warning, and Before/After lore does not reach the model.

**`order` only ranks entries within one placement.** Every Before entry sits above every After entry regardless of numbers (as long as the preset keeps Before above After), depth entries go into history deepest first, and Outlets go wherever their macro is. Since 2.5.3 the editor sorts entries in this **Prompt order** by default (`packages/shared/src/utils/lorebook-prompt-order.ts`), a drag only renumbers `order` inside the entry's own group, and **Check lorebook** / **Keyword test** use the same order. Number `order` per placement group, not across the whole book.

Position 2 reads as an interruption dropped into the conversation. Use it for a rule the model keeps dropping or a fact that just changed — not for ordinary lore.

For Outlets, set `outletName` to an exact case-sensitive string and put `{{outlet::that_name}}` in a prompt section. Entries sharing an outlet name are joined in `order`, separated by newlines. Outlet entries still obey every normal activation rule; only entries active this generation are collected. An outlet with nothing active resolves to empty, and outlet content cannot call another outlet. Outlet macros work in preset sections and the Conversation prompt; in a Conversation, an Outlet entry whose name the prompt never uses goes into the ordinary lore block. Game chats leave outlets empty.

**Timing** — all start unset. Timing is kept per swipe: a reroll starts from the state before the reply it replaces.

| Field | Counts | Effect |
|---|---|---|
| `sticky` | messages | stays active this many more messages after triggering |
| `cooldown` | messages | cannot re-trigger for this many messages |
| `delay` | messages | cannot trigger until this many messages into the chat |
| `ephemeral` | fresh activations | disables itself in this chat after this many; sticky-held turns do not decrement it; `0`/`null` = unlimited |

**Recursion**

`preventRecursion` defaults to **`true`** — an entry does not seed further entries unless you turn it off. `excludeRecursion` keeps an entry from being matched *by* recursion. `delayUntilRecursion` makes an entry activate only on a recursion pass, which is how a parent-region entry seeds its children without the children firing on their own.

Recursion also needs `recursiveScanning: true` on the book. A "recursion seed" that does nothing is almost always one of these three flags left at its default.

**Grouping and control**

`group` (only one eligible entry per group activates), `groupWeight`, `tag` (free-text label), `locked` (blocks the Lorebook Keeper agent from editing it), `constant` (no keyword needed; other gates and budgets still apply), `enabled`, `excludeFromVectorization`.

**Decision activation**

`decisionStatement` (≤500 chars) plus `decisionMode`: `off` (default) | `require` | `trigger`. The statement is a true/false claim about the recent chat, answered by the user's **Decision model**.

- `require` — the entry still needs its ordinary route (keys, `constant`, semantic match, attached map location) *and* a yes. Filters passing mentions, or makes a `constant` entry situational.
- `trigger` — a yes is an extra route in, even with no key match. Catches paraphrases and situations.

No Decision model, or no answer, reads as no: `require` admits nothing new and `trigger` adds nothing; an existing sticky hold may still retain the entry. Never gate lore the story depends on behind `require`, and give important `trigger` entries ordinary keys too. The entry's own `sticky` / `cooldown` hold or rest the statement without asking again. Write statements as observable facts about the latest message, naming who — "In the latest message, a dragon is physically present", not "Is there a dragon?". `{{user}}` / `{{char}}` work inside the statement. Decision activation only applies to chat turns; game setup and agents' own lorebook scans have no affirmative decision answers.

`require` is asked only for an otherwise eligible candidate. `trigger` need not be asked when an ordinary route or sticky hold already admits the entry. Content decisions are planned only for entries about to activate, after activation decisions; recursive discovery can require several batches. Peek Prompt uses available answers without asking. A decision block inside `content` trims text after activation rather than replacing the entry's activation field, so it does not avoid entry timing or budget processing.

On import an unknown `decisionMode` silently becomes `off` and the statement is cut to 500 characters, so a typo just disables the feature. This is distinct from a `{{#if decision:"…"}}` block inside `content`, which trims the text of an entry that already activated (see `macros.md`).

**Decision pictures (2.5.3).** Two fields let a picture-reading Decision model look at the chat's pictures while it answers the statement:

| Field | Default | Range | Effect |
|---|---|---|---|
| `decisionPictures` | `0` | 0–3 | how many of the newest chat pictures go with the statement |
| `decisionMediaWithin` | `null` | 1–50 or `null` | ask only when a picture is in the newest N messages; with none there, the statement reads as **no** and is not asked. `null` asks every time |

Only the built-in picture-reading decision models use them (Liquid d1, Valen-Decision, Winnow); with any other Decision model the UI greys them out and the statement is asked with text alone. Lorebook entries take pictures only; the `clips` option exists for agent activation questions, not entries. Entries sharing one statement are asked once, with the most pictures any of them wants. Each picture makes the question slower. The create schema rejects out-of-range values; import (`parseLorebookDecisionActivation`) rounds and clamps them, and a non-numeric value becomes `0` / `null`. Native export/import keeps both fields.

Write picture statements about what is visible: "The newest picture in the chat shows an ash-wraith". Combine `trigger` with ordinary keys so the entry still works on text turns; remember that `decisionMediaWithin` also suppresses the *text* question when no picture is recent, so do not set it on a statement that should be asked on text alone.

**Structured extras**

`relationships` (string→string map), `dynamicState` (free-form record), `activationConditions[]` (`{ field, operator, value }` with operators `equals`, `not_equals`, `contains`, `not_contains`, `gt`, `lt`), `schedule` (`{ activeTimes[], activeDates[], activeLocations[] }`, or `null`).

Conditions read game-state fields, not arbitrary prompt variables. With no game state, conditions and schedules pass. Schedule lists match substrings of the current `time`, `date`, and `location`, ignoring case; a missing corresponding game-state field does not block the entry. These are not wall-clock schedules. See the [keyword scanner](https://github.com/Pasta-Devs/Marinara-Engine/blob/1d64edd2b2a1d78143671fb9532148bdf0076de1/packages/server/src/services/lorebook/keyword-scanner.ts).

## Images

Three different pictures attach to lorebooks: entry reference images (below), the decision pictures above (read from the chat, not stored on the entry), and the book's cover (`imagePath`, library display only; it never reaches a model).

**Entry reference images: storage and files**

`images[]` — up to 4 (`MAX_LOREBOOK_ENTRY_IMAGES`) reference images eligible to be sent when the entry activates. In the database each is `{ path, caption }` with a server-generated path; in an export file each is `{ dataUrl, caption }` (the schema's extra `outfitOnly`, `asAvatar`, `avatarCrop` and `notReference` flags are for card wardrobes, not entries), a base64 PNG, JPEG, or WebP of at most 5 MiB with a caption of at most 500 characters. The importer verifies every image's bytes before creating anything, and **one bad image fails the whole lorebook import**. When authoring offline, leave `images` as `[]` and attach art in the app, unless you have real image files to embed. JSON export embeds at most 64 MiB of image bytes and skips missing files; do not use exported server paths as portable assets.

**To the chat model.** References are sent as separate user-role messages before history, not at the entry's text depth; several providers refuse images in system blocks. The [image delivery helper](https://github.com/Pasta-Devs/Marinara-Engine/blob/1d64edd2b2a1d78143671fb9532148bdf0076de1/packages/server/src/services/generation/lorebook-image-prompt.ts) caps a turn at **16 images / 20 MiB**; unavailable or excess references are omitted. Use a vision-capable model. Delivery depends on placement: Before/After content must actually be emitted, and an Outlet entry's images go only when a surviving `{{outlet::name}}` used it this turn.

**Budget cost.** Each image is estimated at **256 tokens plus its caption** against the book's `tokenBudget` ([prompt injector](https://github.com/Pasta-Devs/Marinara-Engine/blob/1d64edd2b2a1d78143671fb9532148bdf0076de1/packages/server/src/services/lorebook/prompt-injector.ts)). Text claims the budget first (constants, then by `order`); a second pass adds each kept entry's images, in the same order, while they fit. A tight budget therefore drops pictures before lore text. Size the budget for the images you expect to fire together.

**Image-only entries.** An entry with images and empty `content` is valid and, since 2.5.3, is no longer dropped when the book has a token budget: it costs nothing in the text pass and is kept if at least one image fits in the image pass. Entries sharing an ID each keep their own pictures. This makes keyed "visual reference" entries practical (a character's outfit, a building's facade) without adding prose to the prompt.

**To image generation (2.5.3, #9721).** While an entry with images is active, its pictures also go as reference images with every illustration, `[illustrate:]`, retry, the Gallery's **Illustrate**, and a selfie a character sends in a reply, on image services that take references (GPT Image, Gemini, OpenRouter, NanoGPT, xAI). They come after the location picture and the avatars, within the usual six-reference limit, in entry order; the image prompt names them as "reference images for *Entry*: *caption*" and says the written scene prompt is authoritative. **Regenerate image** sends the same files again. Stability AI, Arli AI, SD Web UI and Draw Things do not get them. The same Outlet rule applies: an unused Outlet sends nothing. There is no per-entry opt-out; remove the images from the entry to stop them. Slurp (with **Lorebook context** on under Backstage → Engine link) separately sends matching entries' reference images to its image connection, avatars and companions first, six in total.

Authoring consequences:

- Captions are model-visible and name the reference for the image generator. Make them identify the subject and the angle ("Hollow's dry fountain, seen from the tavern door"), not describe mood.
- One strong image per subject beats four similar ones: avatars and the location picture take reference slots first.
- Key visual entries narrowly and give them a short `sticky` so a scene keeps its look across illustrations without every mention of a place pulling in art.
- An Outlet entry's art is withheld when the Outlet is not used, which lets a preset branch decide whether a visual reference goes out.

## Authoring patterns worth using

- **Tree structure.** A region entry with `preventRecursion: false` seeding child entries with `delayUntilRecursion: true`. Keeps the token budget on what the scene actually touched.
- **Mutual exclusion.** Variants of the same fact share a `group` and split `groupWeight`; only one fires. `sticky` holds the winning variant; `cooldown` rests it after activation rather than preserving it.
- **Rules through an Outlet.** Place activated narration constraints precisely with `{{outlet::name}}`. Outlet entries still consume lorebook token and entry budgets.
- **Sticky for scene facts.** A fact that must survive a few turns after its keyword stops appearing.
- **Situational constants.** A `constant` entry with `decisionMode: "require"` — combat rules with "A fight is happening in the latest message" — stays out of the prompt on quiet turns, though its statement is asked each turn. Pair it with `sticky` so it holds through the scene without being asked again.
- **Agent-only reference lore**. In **Chat Settings → Agents**, an agent's **Attach lorebook for the specific agent** gives that agent, in that chat, its own **Reference lorebook** (stored as chat metadata `agentLorebookAttachments: { [agentKey]: { enabled, lorebookId } }`). Matching entries follow the normal trigger rules but go only to that agent, not the main reply; agents running together may still see them. Use it for tracker or director lore that should not reach the story prompt. It is an in-app link, not part of the book file.
- **Shared text in one place.** `{{include::Entry name}}` pastes another entry's content from the same book, even a disabled one, so boilerplate can live in a single "include-only" entry. Includes copy text only, never the source entry's images. See `macros.md`.
- **Visual reference entries.** An image-only entry (empty `content`, one captioned image, narrow keys, short `sticky`) gives both the vision chat model and the Illustrator the look of a place, prop or outfit without spending text budget. See [Images](#images).
- **Picture-triggered lore.** `decisionMode: "trigger"` with `decisionPictures: 1` and a statement about the newest picture activates lore for what a generated or uploaded image shows. Keep ordinary keys as the text route.

## In-app organization

These live in the app, not in the book file; mention them in handoff notes rather than encoding them.

- **Lorebook Sets** (2.5.3): a named group of books in the Lorebooks panel. A set points at books and copies nothing. Picking it in a new roleplay's **Attach Lorebooks** step or an agent's fixed source lorebooks (Knowledge Router etc.) replaces the picks there; later changes affect only that chat or agent. A multi-book setting pack ships as several `marinara_lorebook` files; tell the user to make a set from them after import.
- **Per-chat entry switches**: **Chat Settings → Lorebooks →** pencil (**Edit lorebook entries**). Each entry's switch there affects only that chat; other edits there change the book.
- **Lorebook Library**, cover pictures, and **Most tokens** / **Fewest tokens** sorts. A book's size counts every entry, disabled ones included.
- **Chub**: **Download** in the Lorebooks panel imports Chub lorebooks with their entries, picture and chosen tags (through the ST importer).
- **Settings profiles**: **Save current chat settings into this profile** now saves the chat's lorebooks as the profile's `lorebookIds`.
- **Individual Roleplay groups** (2.5.3): an entry with a character or character-tag filter reaches only those characters' turns, in replies and Peek prompt.
- **Semantic search**: rebuild vectors after import; keyword activation works immediately. The embedding model is set on the model's **Edit model → More → Semantic search (embeddings)** (or an **Embedding provider** account), with **Test embedding**. Since 2.5.3, **Connections → Built-in model → Built-in model (embeddings)** can download and run Qwen3-Embedding-0.6B or EmbeddingGemma-300M locally. When a book's vectors came from a model other than the Embeddings default, the editor shows how many entries chats skip and offers **Re-vectorize with**.
- **Lorebook Keeper / custom Lorebook Writer**: new-entry order can be **Fixed** (100) or **Growing** (each new entry gets the next number above the highest), which keeps saved memories in chronological order; `{{lorebooksize::ID}}` is deprecated in the macro picker in favor of **Growing**.

## Differences from SillyTavern

Marinara reads ST World Info and V2 `character_book` (both through `importSTLorebook`), but native and foreign position numbers differ. Since 2.5.3:

| ST position | Native result |
|---|---|
| `0` before_char | `0` Before |
| `1` after_char | `1` After |
| `2` / `3` Author's Note top / bottom | `2` @ Depth, **depth 4, role system** (where ST puts the Author's Note); `3` gets `order + 1` so it lands just after `2` |
| `4` @D | `2` @ Depth with the entry's own depth and role |
| `5` / `6` example messages top / bottom | `1` After (examples follow the character definitions) |
| `7` Outlet | `7` Outlet |

Before 2.5.3, ST `2`/`5` became Before and `3`/`6` became After. The importer reports moved Author's Note / example-message entries as import notes. **Outlet `7` and `outletName` are supported on both paths.** Do not apply ST position numbers to native files.

Also since 2.5.3, an ST entry with no `preventRecursion` imports with it **off**, as in SillyTavern and the V2 card spec (native files still default it on). Tags sent by the online browser are imported. Category guessing reads only an entry's name and keys, as whole words.

The [compatible exporter](https://github.com/Pasta-Devs/Marinara-Engine/blob/1d64edd2b2a1d78143671fb9532148bdf0076de1/packages/server/src/services/lorebook/lorebook-export.ts) retains ordinary matching/placement/timing/group fields, `ephemeral`, `locked`, recursion flags, regex, and entry vector exclusion (`vectorized`). It also preserves `decisionStatement` / `decisionMode` / `decisionPictures` / `decisionMediaWithin` and reference images under `extensions.marinaraImages`; Marinara reads these back, while foreign consumers need not understand them. It drops folder structure, book scope/category/scan and vector tuning, entry context filters/additional matching sources, and structured extras (`relationships`, `dynamicState`, `activationConditions`, `schedule`). Prefer native export for Marinara fidelity.

The [ST importer](https://github.com/Pasta-Devs/Marinara-Engine/blob/1d64edd2b2a1d78143671fb9532148bdf0076de1/packages/server/src/services/import/st-lorebook.importer.ts) also recognizes slash-delimited regex keys, normalizes their pattern bodies, and escapes literal companion keys when mixing them with regex. Verify whole-word and case behavior after importing complex ST key lists.

**Import behavior changes in 2.5.2** ([changelog](https://github.com/Pasta-Devs/Marinara-Engine/blob/1d64edd2b2a1d78143671fb9532148bdf0076de1/CHANGELOG.md), #8786):

- Embedded card books keep Outlet entries and outlet names when the card is saved. SillyTavern and Chub cards import each entry's real `extensions` placement, depth, role, probability, selective logic, group and weight, sticky/cooldown/delay, scan depth, matching and recursion options instead of defaults; Compatible export writes them back in ST shape.
- Importing and reimporting an embedded book use the card book's own `token_budget`. A book carrying Marinara's card default of 512 now imports at **512, not 2048**, and fits fewer entries; set an explicit budget on the card's book if it needs more.
- **Reimport Embedded Lorebook** replaces the entries and applies the card book's settings, but keeps the linked book's name, category and max recursion depth.
- A native book from another install that was global but scoped only to chats missing here imports as **not global, scope `all`**: the user adds it to chats. Only character, persona and chat links that exist on this install are kept.
- JSON cards and `.charx` files with a byte-order mark now import.

After importing, semantic search needs its vectors rebuilt; keyword activation works immediately (see [In-app organization](#in-app-organization)).
