---
name: marinara-engine-authoring
description: Use when creating, editing, converting, packaging, validating, or debugging content for Marinara Engine or Marinara Agents. Covers lorebooks (Outlets, entry reference images, decision pictures, cover pictures), character cards and personas, portrait and sprite packages, 2D/3D avatars (PNGTuber, mesh, VRM, MMD, GLB/FBX), hierarchical maps, prompt presets and macros, regex scripts, custom agents and tools, personal extensions, themes, downloadable capability packages, Game rulesets, creature/tile/board packs, world kits, world files, and story scripts. Trigger for Marinara content requests even when no file format is named, including .marinara.json, .world-map.json, .ruleset.json, .worldkit.json, .world.json, .tilepack.json, .creatures.json, .experience.json, .mavatar, .vrm, .pmx, and Marinara-directed SillyTavern conversions.
---

# Marinara Engine Authoring

Everything the user can put *into* Marinara Engine, plus the packages that extend it. Two source repos own the truth:

- **`Pasta-Devs/Marinara-Engine`** — the app. Owns the zod schemas for every content type (`packages/shared/src/schemas/`), the import/export routes (`packages/server/src/routes/`), the importers (`packages/server/src/services/import/`), and the user docs (`docs/`).
- **`Pasta-Devs/Marinara-Agents`** — the downloadable Agent catalog. Owns package manifests, agent definitions, and the map package's own schemas.

Checked baseline: **Engine v2.5.3** (released 2026-11-28), release commit `6e367fca698cc50a97bc42305a46d42a70f66228`; companion Agents commit `ed8a62e0f85cfe0e1590e1615a50dfb1c7ba8634`. See `references/source-baseline.json` for the pinned repositories. A request to update this skill means audit it against the requested **Engine source release**, including schemas, import/export boundaries and runtime consumers; copying an older skills-repository package is not that audit. Preserve user-authored additions while reconciling source changes.

## Private skills and projects workflow

Use [dkylepeppers-alt/skills-and-projects](https://github.com/dkylepeppers-alt/skills-and-projects)
as the user's canonical private home for these skills and their project sources.
Read its current `AGENTS.md`, relevant README, and existing files before editing;
compare repository and installed skill revisions before reconciling differences.

- Maintain reusable packages under `skills/marinara-engine-authoring/` and
  `skills/marinara-world-maps/`; keep project-specific content under
  `projects/<short-name>/`.
- For Nevermore, use `projects/nevermore/source/` for source material and
  `projects/nevermore/art/` for artwork. Inspect the project guide and release
  history to identify the current baseline; do not assume an old chat attachment
  or a hard-coded release version is current.
- Follow the repository's branch, validation and Git LFS conventions. Build in
  ignored `build/` folders and preserve released snapshots under
  `projects/<short-name>/releases/<version>/`. Treat Nevermore's `toolkit/`
  as a release-specific snapshot.
- Keep repository skill copies and installed personal skills aligned when
  updating a skill; verify each save separately and report any access or sync gap.
  Preserve source IDs, lore bindings, artwork and unfinished-work status.
- The private repository owns authored project history; the upstream Engine and
  Agents implementations remain authoritative for schemas and runtime behavior.
  Keep upstream checkouts read-only during personal content work.
- A request for an explanation or review does not authorize project edits.
  Make task-scoped changes when requested; do not silently change maps, regenerate
  art, publish publicly, or treat this workflow as blanket merge permission.
  If repository access fails, state the gap and use supplied files provisionally.

## Route by artifact

| The user wants | Read |
|---|---|
| A lorebook / worldbook, entries, keys, timing, Outlets, entry reference images, decision pictures, cover pictures, Lorebook Sets | `references/lorebooks.md` |
| A character card, persona, or group | `references/characters-personas.md` |
| A character identity sheet, facial-expression portraits, matching full-body portraits, sprite filenames, or a portable portrait package | `references/portrait-workflow.md` and, when packaging a native character file, `references/characters-personas.md` |
| A PNGTuber, mesh/VRM/MMD/GLB/FBX avatar, blink/talk faces, avatar settings, or .mavatar/.save/.vrm/.vrma/.pmx/.vmd/.glb/.fbx files | `references/avatars.md` |
| A hierarchical / spatial map | `references/maps.md` |
| A prompt preset, sections, markers, generation parameters | `references/presets-and-prompts.md` |
| Macros, `{{#if}}` conditionals, preset variables | `references/macros.md` |
| Regex scripts, custom tools, personal/External extensions, themes | `references/extensions-and-scripts.md`; for extension JavaScript (browser and server APIs, quickstarts, debugging) also the Engine guides it links in `docs/extending/` |
| A downloadable Agent package | `references/agent-packages.md` |
| An in-app custom Agent, its file/folder export, activation, capabilities, or output contract | `references/agent-definition.md` and `references/agent-prompt-craft.md` |
| A Game ruleset, creature/tile/board pack, world kit, generated world, Experience map pack, or world-bound story script | `references/game-content.md` |
| To know what file shape imports at all | `references/export-envelopes.md` |

Version floor: **every build targets Engine 2.5.3 or later.** Do not ask which version the user runs, do not author fallbacks or compatibility branches for 2.5.2 or older, and assume every feature in these references is available, including those added in 2.5.3: Public Face (`extensions.publicFace`, persona `publicFace`, `{{publicFace}}` / `{{personaPublicFace}}`), persona Other names (`nameAliases`), card field alternative `label` and appearance `imageAppearance*`, ID-macro field selectors (`{{<ID>.field}}` / `.all`), the `memory_recall` preset marker, regex `trimScope`, decision media (`decisionPictures` / `decisionMediaWithin`, `pictures:N`) and Capability API up to **1.837**; and those added in 2.5.2: per-chat card field alternatives (`extensions.cardFieldAlternatives`), persona `summary` / `mes_example`, uncapped character `summary`, `{{date|time|weekday.world_state}}` macros, `{{characters}}` including inactive members, creator notes never reaching the model, presets no longer setting token limits, chat-settings-profile `personaId` / `lorebookIds`, MMD and GLB/FBX avatars, Capability API above 1.341 and the Agent Organizer store. The references track the pinned v2.5.3 source; when a later release is the target, check that release for changes rather than an older one. Capability API compatibility is a separate gate from the Engine version range: a package declares the minor its features need (v2.5.3 supports up to 1.837).

Data-folder note: 2.5.3 stores data in storage format 11 (personas stored as character cards), which 2.5.2 and older refuse to open. On first start Marinara converts the persona files and keeps a `.pre-v11` copy of each. If a user is still upgrading to 2.5.3, tell them to make a full backup (**Download Backup**) first; there is no downgrade path except restoring it or the `.pre-v11` copies (Engine `docs/UPGRADING.md`). Slurp, Noodle and Calls must be updated before use on 2.5.3 (Slurp 0.4.19+, Noodle 1.5.18+, Calls 1.1.9+), or they read blank personas. Never suggest editing the format number.

Coverage: the six content templates (lorebook, character, persona, map, preset, regex) are checked against the v2.5.3 release schemas with Zod 4. The validator also checks agent-package manifests and `agents.json`, Personal/External extension packages (through the Engine's own folder importer, plus `scripts/lint-extension.mjs`), custom tools, `.ruleset.json` packages (through the Engine's own reader), story-script structure and chat settings profiles; `scripts/marinara-extension-stub.mjs` runs extension code offline. the map's hierarchy profile is checked against the pinned Agents model through the validator's Zod 4 bridge shim. World Maps 1.8.1 builds its definition schema under both Zod majors, so the shim is only needed for 1.8.0 and is harmless to keep; re-verify before removing it (see `scripts/README.md`). Themes, in-app custom Agent configs, other Game content and avatar binaries have their own import paths, listed in their references. Schema acceptance is distinct from importer normalization, asset decoding, runtime behavior and a live UI import test. Personal extensions, themes, custom Agents and tools also have file/folder workflows; do not assume everything outside `.marinara.json` is UI-only.

Several often apply at once. A "setting pack" is usually a lorebook plus a map plus one or two cards, and the cross-links between them matter — read all three.

## Working discipline

**Do not author from memory.** Check the actual schema and consuming importer/parser for each field. Strict objects reject unknown keys; other boundaries strip, normalize or preserve them. Importers may default a field differently from its API create schema. Field presence in a type declaration alone does not prove a feature works or round-trips.

**Validate before delivering.** If a Marinara-Engine checkout is available, run the artifact through the actual schema — see `scripts/README.md`. This catches the failure modes that matter (dangling parent IDs, duplicate layer orders, unknown enum values) far faster than an import attempt does.

**Choose the artifact's real format.** Prefer native exports for the content they carry, but verify their actual omissions and ID remapping. Character native exports do not carry avatar model files; preset import discards generation parameters. Maps, Game assets, ruleset packages, avatar binaries and extension ZIPs use separate contracts. Consult `references/export-envelopes.md` rather than wrapping every artifact in `.marinara.json` or promising universal losslessness.

**Start from the matching template or upstream example.** The six content templates and the browser/server extension templates are checked against v2.5.3. Agent-package templates are builder inputs: regenerate their file hashes before distributing them. For large Game contracts or binary formats, start from the pinned examples/tools in the relevant reference, not a fabricated generic envelope.

## Content that references other content

Marinara artifacts point at each other by ID, and IDs are assigned at import time. That constrains what can be authored offline:

- A map location's `lorebookEntryIds` must resolve in the destination. Either link in the app or use the current portable map lore bundle and its reviewed restore/remapping workflow (`references/maps.md`). Do not substitute a flat guessed lore format.
- A lorebook's `characterIds` / `personaIds` are the same problem. Leave them empty and link in the Lorebooks panel.
- A character's `character_book` is embedded lore that travels with the card — this one *does* work offline, and is the right vehicle for lore that belongs to one character.
- `{{21-character-card-ID}}` macros need the real card ID from the app; they cannot be pre-filled.

Say this plainly when handing over a multi-part pack, rather than shipping IDs that will dangle.

## Coming from SillyTavern

Marinara imports SillyTavern World Info, character cards and install folders through dedicated mappings. Some ST extensions preserve Outlet 7, ephemeral/recursion flags, decisions and embedded lore images; support differs by exporter. Compatible character PNG and JSON also retain different assets/onboarding. Check the exact conversion route in the relevant reference and record losses, rather than treating every Compatible export alike.
