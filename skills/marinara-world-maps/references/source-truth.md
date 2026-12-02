# Source authority and refresh procedure

Rechecked 2026-11-29. The contract below is the latest **released** Engine and the
Agents commit that contains World Maps 1.8.1. Unreleased staging is recorded separately
and does not change these files.

- [Marinara Engine v2.5.3](https://github.com/Pasta-Devs/Marinara-Engine/tree/6e367fca698cc50a97bc42305a46d42a70f66228): `6e367fca698cc50a97bc42305a46d42a70f66228`. Tag `v2.5.3`, published 2026-11-28. Shared package depends on Zod `^4.6.7`. Node range is `>=24 <27`.
- [Marinara Agents](https://github.com/Pasta-Devs/Marinara-Agents/tree/ed8a62e0f85cfe0e1590e1615a50dfb1c7ba8634): `ed8a62e0f85cfe0e1590e1615a50dfb1c7ba8634`. World Maps `packages/hierarchical-maps/manifest.json` is version **1.8.1** (2026-11-17), manifest schema 2, Capability API **1.380**, `engine.min` `2.5.1`, `engine.maxExclusive` `4.0.0`, `builtAgainst` Engine 2.5.1 commit `3f9868540ed9264ddd228cf1b559cf1b7f2ce4de`.

Unreleased after v2.5.3, not the authoring target:

- Engine `origin/main` is two README-only commits after the tag (`c5d019fa65`, then merge `743be3a042` of #9951, 2026-11-28 5:01 PM CST). `git diff --stat v2.5.3 origin/main` is `README.md | 2 +-`. No authoring impact. `CHANGELOG.md` `## [Unreleased]` is empty.
- Engine `origin/staging` (`44b0c707`, 2026-11-29 7:01 AM CST) is 11 commits ahead of main: #9950 (README), #9953 (Playwright 1.65), #9954 (dependency bump), #9957 (mobile landscape Home). None touch authoring.
- Agents `origin/main` is the release pin `ed8a62e0` (2026-11-28 4:42 PM CST); nothing after the release.

Do not infer package compatibility from an Engine version alone. Engine v2.5.3
`supportedCapabilityApi` is `{ major: 1, minor: 837 }` (v2.5.2: 816; v2.5.1: 341).
`getCapabilityApiCompatibilityIssue` rejects a schema-2 package whose minor is above
the running Engine. World Maps 1.380 therefore installs on 2.5.2 and later and is rejected by
2.5.1 even though the manifest says `engine.min` `2.5.1`. Read the installed manifest
before promising an install. The spatial-context schema blob is unchanged from v2.5.1
through v2.5.3; the 5,000-location cap arrived in Engine v2.5.0 (`f043ebe59`) and World Maps 1.5.0.
Engines before v2.5.0 cap a map at 500 and skip a larger map when a game starts;
`validate-map.mjs` warns `legacy_location_cap` above 500.

## Read the implementation in this order

In Engine, paths below are relative to the repository root. In Agents, prefix
every path below with `packages/hierarchical-maps/src/engine/packages/`.

| Claim | Repository | Exact relative path |
| --- | --- | --- |
| Definition types, trimming, defaults, strict keys | Engine | `packages/shared/src/schemas/spatial-context.schema.ts` |
| Structural checks, destinations, directed routes, transition acceptance | Engine | `packages/shared/src/utils/spatial-context.ts` |
| Library import selection and immediate record creation | Agents | `client/src/features/spatial-context/SpatialMapLibrary.tsx` |
| Native export, artwork parsing, chat-workspace import | Agents | `client/src/features/spatial-context/SpatialMapWorkspace.tsx` |
| Lore whitelist, fingerprint, parser, matching, remapping and persistence | Agents | `client/src/features/spatial-context/portable-lore.ts` |
| Profile normalization, template/shared-world transformations, prompt defaults | Agents | `maps-shared/src/maps-model.ts` |
| Owner projection and prompt formatting | Agents | `maps-shared/src/runtime-prompt.ts` |
| Shared-world selection, one-effective-definition resolution and relinking constraints | Agents | `server/src/services/spatial-context/shared-world.service.ts`, `server/src/routes/spatial-context.routes.ts` |
| Assistant movement, discovery, per-message/swipe state | Agents | `server/src/services/spatial-context/state-resolution.ts` |
| Save checks against real lore/history | Agents | `server/src/services/spatial-context/definition.service.ts` |
| AI draft schema, size specs, normalization | Agents | `server/src/services/spatial-context/ai-draft.ts` |
| Gallery lookup and reference merge ordering | Engine | `packages/server/src/services/image/spatial-location-reference.ts` |
| Forced location lore eligibility and budgets | Engine | `packages/server/src/services/lorebook/index.ts` |
| Forced entry activation gates | Engine | `packages/server/src/services/lorebook/keyword-scanner.ts` |

Follow call sites when claiming an image provider limit, prompt macro expansion,
deletion protection, active-map save gate, or import transaction. A type declaration
or prompt sentence alone is not evidence of enforcement.

## Confirmed distinctions

- The schema allows 5,000 stored nodes, including archived nodes (`SPATIAL_CONTEXT_LIMITS.maxLocations` and `SPATIAL_MAP_LOCATION_LIMIT`). The owner prompt indexes the first 50 active nodes in definition order, reports how many names were omitted, and separately takes 50 resolved one-hop destinations. This is not adaptive ranking. The retired cap is 500, from before World Maps 1.5.0.
- An assistant `spatial_move` commits the current place, an existing one-hop destination, or a farther active place when `resolveSpatialRoute` finds a path of active containment and available links (maximum 64 locations). Hidden and blocked links are not opened. The turn prompt still says a known arrival through a newly revealed or secret route is recorded directly. That sentence is not what the move consumer does. Name-only location guidance, without a move directive, remains one hop. Do not encode the prompt's secret-route sentence as an unlocking mechanism.
- `awarenessSummary` is stored, edited in the location inspector, and copied from AI drafts. `buildOwnerSpatialProjection` does not read it.
- Roleplay agent context `currentLocation` is `{ path, description }` from the owner projection (`agentCurrentLocationFromProjection`). The Illustrator reads that block under Tracker data. It does not include `modelMemory`. Game owner mode does not fill this agent field.
- Current Engine location-forced lore has a preliminary 2,048 estimated-token budget (`CURRENT_LOCATION_LORE_TOKEN_BUDGET`) before merging with ordinary activations and applying further budgets. An entry skipped by that preliminary path may still activate ordinarily. This is not a size limit on the portable bundle and not an unconditional ban on its content. The lorebook service file changed between v2.5.1 and v2.5.2; this constant is still present at the v2.5.3 pin.
- A parser accepting an artwork data-URL prefix is not an image decode. `parseBundledArtwork` skips malformed records and keeps the last accepted record for a duplicate `sourceImageId`. Import can continue with failures restoring some images. Library import restores referenced images into Global Gallery; chat import can restore chat-owned images to that chat. `sourceImageId` is the remapping key. `global-gallery:<id>` references can be preserved on a template; other chat Gallery IDs are dropped from template data.
- Profile normalization uses the base schema and fallback/repair logic. Do not claim that every invalid profile rejects the whole map. Link-style keys that survive normalization are `spatialLinkPresentationKey` values: the two location IDs sorted with `localeCompare` and joined with `|`.
- World Maps 1.8.0 (`ffde8ea4`, `maps-model.ts` lines 49–50) calls Zod 3 `.innerType()` on `spatialContextDefinitionSchema`. Zod 4 does not provide that method. `scripts/engine-contract-bridge.mjs` adds it only when it is missing, cloning the Engine schema without its refinement checks, which is what Zod 3 returned. Engine parsing of the original schema is unchanged. Loading World Maps 1.8.0 without that shim throws `innerType is not a function`. World Maps 1.8.1 (`ed8a62e0`, lines 56–59) reads `.shape ?? innerType().shape` and loads under Zod 4 without the shim; the shim is kept for 1.8.0.

## Avoid circular proof

Run the script's regressions, then run `tests/source-contract.mjs` against a real
checkout when available. That test imports the actual schema, structural functions
and portable-lore module; it must not replace them with another local copy of the
same validator. Record revisions and test output. If dependencies/source cannot be
loaded, report source inspection and structural preflight separately.

Run from this skill's directory with Node 24 and Zod 4.6.x. Node 24 strips the
TypeScript in the checkouts. Do not add a second TypeScript loader; it re-enters
the same module and fails. The source-contract hook resolves `@marinara-engine/shared`
through `scripts/engine-contract-bridge.mjs` and rewrites relative `.js` specifiers
to the sibling `.ts` source.

```bash
node --test tests/regression.test.mjs
node tests/source-contract.mjs --engine /path/to/Marinara-Engine --agents /path/to/Marinara-Agents --zod /path/to/node_modules/zod/index.js --fixture /path/to/map.world-map.json
```

Check out Engine `6e367fca698cc50a97bc42305a46d42a70f66228` and Agents
`ed8a62e0f85cfe0e1590e1615a50dfb1c7ba8634`. `--zod` redirects dependency resolution
without modifying source checkouts. Use Zod 4.6.x; Zod 3 crashes this Engine before
a map check. The sample lore importer test uses an in-memory API checked by real
destination schemas; it is not a live app import. The bridge always loads the
checkout's spatial schema and utility sources, never a built `packages/shared/dist/`,
so a stale build cannot stand in for the pinned commit.
Node may warn that Agents files are typeless because that repository does not set
`"type": "module"`. Leave the upstream package untouched; Node reparses those files
as ESM and the check can still pass.

## Live round trip on the release

Checked 2026-11-08 on a throwaway Engine v2.5.2 (`fc0333c3`, production `pnpm build` /
`pnpm start`, empty `DATA_DIR`) with World Maps 1.8.0 installed by
`POST /api/capability-packages/hierarchical-maps/install` against the pinned catalog
and then restarted. The package reported active, ready, Capability API 1.380. No model
provider was configured. This is separate from `tests/source-contract.mjs`.

The World Maps library file picker imported both skill templates and one throwaway
route map:

- `templates/world-map.export.json` opened **Restore portable map lore** (1 book, 1
  entry). **Import separate copies** created `Salt House Lore - Salt House (World Map)`,
  appended the import provenance to the description, set `generatedBy` `import`,
  `sourceAgentId` `hierarchical-maps`, `imagePath` null, and tags `World Map` plus
  `World Map: Salt House`. Location text, links, and the hierarchy profile matched the
  file. `lorebookEntryIds` became the new entry id. Omitted book settings were filled
  (`scanDepth` 2, `recursiveScanning` false, `maxRecursionDepth` 3,
  `excludeFromVectorization` true, vector defaults). The entry kept its content, keys,
  position, order, and role; omitted entry settings were filled, including `depth` 4
  and `preventRecursion` true.
- The editor **Download export** (linked entries, include artwork) wrote
  `formatVersion` 4, the same profile, and `artwork: []`. The new fingerprint was
  `entry-v1:32d24ca745675831`, not the source's `entry-v1:c1c6f7848f0525a6`, because
  the export fingerprints the filled destination entry. `originalId` values were the
  destination ids.
- `templates/map-template.json` has no root `name`. The library named it from the
  filename, `map template`. Every location field and the hierarchy profile matched.
- A throwaway map with one PNG data URL restored that image into Global Gallery and
  rewrote `referenceImageId` to `global-gallery:<id>` with `useReferenceImage` still
  true. The link key `far-place|room-b` survived.

Library import persisted the template immediately. The editor Save control stayed
disabled until a further edit. Putting the route map on a Roleplay chat with
`enableAgents` and `activeAgentIds: ["hierarchical-maps"]` saved `enabled: true` and
raised `revision` from 0 to 1. `POST /api/chats/:id/spatial-context/turn` then:

- accepted a one-hop parent move and returned no `travel` object
- rejected a hidden link and a blocked link, with and without `travel_now`, as
  `spatial_destination_unreachable`
- `travel_now` to a farther place committed the target by `room-a → root → room-b →
  far-place`
- `step_by_step` committed only the next hop and listed the remainder
- the same `travel_now` back from `far-place` failed because that available link is
  not bidirectional

A local OpenAI-compatible mock at `http://127.0.0.1:8799/v1` (provider `custom`,
model `mock-spatial`, key `local-mock-not-a-real-key`) answered `POST /api/generate`.
The saved assistant text omitted the command. Results:

- `MOVE:far-place` produced `[spatial_move: destination_id="far-place"]`. The stream
  event `spatial_transition_committed` stored `far-place` with command id
  `assistant:<messageId>:0`. The route was the available multi-hop path.
- `MOVE:hidden-place` and `MOVE:blocked-place` produced the same command form. No
  transition event was emitted and the stored location stayed `room-a`.

In the chat story map, clicking the Second Room marker and **Travel now**, then
sending `Look around the room.`, stored `room-b`. The mock reply was `The party
stays where it is.` and did not contain `spatial_move`, so the stored move came
from the queued marker. The story map then showed Second Room as the current place.

A 96×64 PNG (blue band, green band, red square) imported through the library file
picker was added to Global Gallery. The location inspector image
`Painted Room location reference` decoded at naturalWidth 96 and naturalHeight 64
from `/api/global-gallery/file/<id>.png`. The CSS box was larger than the file.

Refresh affected reference claims AND tests after upstream changes. Keep a mismatch
as evidence until understood; never weaken a test merely to make local code pass.
Do not edit upstream sources or file an issue while only authoring a personal map.
