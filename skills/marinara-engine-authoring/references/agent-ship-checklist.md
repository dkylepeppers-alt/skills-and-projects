# Shipping a package

Contents: [Setup](#setup) · [Checklist](#new-package-checklist) · [Build](#build) · [Validate](#validate) · [Version lanes](#engine-version-lanes) · [Visibility](#visibility-tiers) · [Validation scope](#what-validation-checks) · [PR gates](#pr-gates).

## Setup

Node 24+, git, `zip`/`unzip`. Feature packages also need a neighboring Marinara Engine checkout:

```
Developer/
├── Marinara-Engine/
└── Marinara-Agents/
```

Set `MARINARA_ENGINE_ROOT` if it lives elsewhere. Run `npm ci` after a fresh checkout and whenever `package.json` or `package-lock.json` changes.

## New package checklist

1. Directory `packages/<id>/` with `manifest.json`.
2. `agents.json` defining at least one agent whose `id` equals the package id, with a `description` matching `manifest.description`.
3. An entry in `scripts/catalog-package-guidance.mjs` giving `modes` and the `activation` sentence — otherwise the description ships without activation guidance.
4. Correct category, modes, entrypoints, permissions, engine range, and `restartRequired`.
5. Run the builder to produce `files[]`, the ZIP artifact, `locales/en.json`, and the catalog entry.
6. A README row in the matching store section, and a user-facing `packages/<id>/README.md` (`CONTRIBUTING.md` → **Package user documentation**). Validation looks for the literal string `](packages/<id>/manifest.json)` in `README.md`.
   Also add Agent Organizer store data: a `store/store.json` entry (`section`, 1-60 character `tagline`, optional `featured`), a 2400 × 900 `store/banners/<id>.webp`, and a `store/icons/src/<id>.svg` unless the package is an app; then `node scripts/build-store.mjs`. Validation fails without them (see `agent-packages.md`).
7. Update the package-count assertion near the end of `scripts/validate-catalog.mjs` when the published set changes. At Agents `30e9d7a`, it asserts 47 total: 27 without server entrypoints, 20 features, 0 rulesets; previews are excluded. Its “agent-only” count includes client-only packages, so read the actual predicate rather than equating it with the JSON-only build lane.
8. Manual install evidence in the PR.

For an existing package's minor/major bump, add the new version to `packages/<id>/CHANGELOG.md` using the repository's release-note format before building; the catalog builder rejects missing notes. Patch bumps may omit notes. Catalog lane builders generate `notes.json` sidecars from these changelogs.

## Build

```bash
node scripts/build-agent-catalog.mjs [id …]     # agent-only packages
node scripts/build-feature-packages.mjs [id …]  # Engine-derived feature packages
node scripts/build-ruleset-packages.mjs         # ruleset data packages (always rebuilds all)
node scripts/sync-package-locales.mjs           # after changing manifest/agents strings
node scripts/build-documentation.mjs            # after changing documentation.json or a guide it lists
```

The agent builder skips any package with a `server` or `client` entrypoint so it cannot strip their executable payload from `files[]` or the archive. Use that package's designated feature/custom builder; a skipped package has not been rebuilt.

`generatedAt` is preserved across rebuilds so a no-op rebuild is byte-identical. If `git status` shows only a `generatedAt` diff, discard it. Refresh it deliberately with `MARINARA_CATALOG_STAMP_GENERATED_AT=1`.

## Validate

```bash
npm run check
node scripts/test-catalog-lanes.mjs
node scripts/validate-package-locales.mjs
node scripts/validate-catalog.mjs
node scripts/tests/catalog-release-notes.regression.mjs
git diff --check
```

`npm run check` runs formatting, lint and `scripts/check-node-imports.mjs`. `sources/engine/` is now package-owned code that need not match Engine `staging`; the former vendored-engine drift check is gone. Builds also delete `artifacts/` files that no catalog on the branch or on `main` names, so fetch `origin/main` before building. Translated package UIs are also protected by `scripts/package-ui-translation-baseline.json`: removing a shipped translation key fails localization validation unless the baseline is updated with a reason.

`npm run format` applies Prettier. Generated bundles, artifacts, catalogs, and captured Engine snapshots are excluded from formatting — rebuild them instead.

Then install or update through **Agents → Agent Organizer** in a compatible Engine checkout and verify the supported modes, restart behavior, uninstall cleanup, and an offline restart where relevant. Describe exactly what was tested. Do not tick checklist items you did not personally verify.

## Engine version lanes

`engine.min` (inclusive) and `engine.maxExclusive` are the only lane control. The builder publishes an entry into every Engine-major lane the range intersects:

- `>=2.3.0 <3.0.0` → v2 only
- `>=2.3.0 <4.0.0` → v2 and v3
- `>=3.2.0 <3.3.0` → v3 only

`catalog/catalog.json` is an exact v2 alias for older Engine releases. Never hand-place or copy entries between lanes. For `schemaVersion: 2`, `builtAgainst.engineVersion` must fall inside the declared range. Set `engine.min` to the earliest Engine whose required behavior you can demonstrate, and declare the Capability API that behavior needs; a checkout's branch name alone does not establish a minimum version. Do not lower either requirement to force visibility for an incompatible Engine.

Engine v2.5.4 (`1d64edd`) supports Capability API 1.876; 2.5.3 stops at 1.837 and 2.5.2 at 1.816. New packages declare `engine.min: "2.5.4"`. The loader accepts manifest schemas 1 and 2, checks the Engine range separately from the schema-2 API requirement, and does not offer incompatible newer package versions as updates. The API minor can demand a newer Engine than `engine.min` says: at Agents `30e9d7a`, World Maps (min 2.5.1, API 1.865), Long-Term Memory (2.5.3, 1.866), the trackers (2.5.3, 1.852-1.854), Noodle, Conversation Calls and Quartermaster (2.5.3, 1.867) and Slurp (2.5.3, 1.868) install only on 2.5.4. State that in user-facing copy; verify the actual manifest and archive before promising a successful install. The manifest schema and installer remain the authority over README shorthand.

## Visibility tiers

`scripts/catalog-incomplete.mjs`:

| Set | stable (`main`) | staging |
|---|---|---|
| `INCOMPLETE_PACKAGE_IDS` | hidden | hidden |
| `STAGING_ONLY_PACKAGE_IDS` | hidden | visible, installable |

Both keep the package building normally. At Agents `30e9d7a`, `pixelforge` is incomplete and `modern-life-sim`, `ruleset-2e-remaster-orc` and `ruleset-5e-2014` are staging-only; Blackjack and Wordle are the latest to graduate. Read the file for the current sets. Promotion path is `INCOMPLETE` → `STAGING_ONLY` → neither; an id may not sit in both. Staging-only packages are cut from the published lanes and written to a preview overlay under `catalog/preview/`, which stable Engines never request.

Graduating a package: delete the id from both sets, rebuild, update the count assertion and README sections, land it all in one PR.

For local testing, `MARINARA_CATALOG_INCLUDE_INCOMPLETE=1` publishes everything into the normal lanes. Never commit a catalog generated that way.

## What validation checks

Every versioned lane and the legacy alias; package count and identity; engine compatibility; categories; README coverage; manifests against the schema; permissions; entrypoints; declared file hashes and sizes; ZIP checksums and contents; generated JavaScript syntax; runtime registration; per-package contracts.

## PR gates

- Branch from `staging`; open an issue first; `Closes #<n>` in the description.
- Open a draft PR when work starts, mark ready only after local validation and self-review.
- Ready PRs need the catalog check, the Otome Hearth browser check, CodeQL, Code Quality, and the **Dottore Review** status, which CodeRabbit's review sets (Dottore reviews while CodeRabbit is rate limited). Dependency changes also need the low-severity audit.
- Outside and first-time contributors need an approving review from `SpicyMarinara`. Only `SpicyMarinara` promotes `staging` → `main`.
- Never auto-check validation or test-plan boxes — they are a human verification list.
- Give prose written for people (PR text, changelogs, READMEs) the plain-prose pass in `.agents/skills/declauding/SKILL.md`; never apply it to prompts, story text or UI copy.
- Explain why the change is needed, not just which files moved.
- Commit payload, manifest, ZIP, catalog entry, and captured Engine sources together.
- Never commit credentials, private user data, local model files, or unreviewed executable archives.

Changes to permissions, archive handling, install/update behavior, executable entrypoints, or Engine snapshots are security-sensitive and need explicit validation notes.

Pinned evidence: companion [`AGENTS.md`](https://github.com/Pasta-Devs/Marinara-Agents/blob/30e9d7a1874e0ab84252a88e195f75569808347d/AGENTS.md), [`validate-catalog.mjs`](https://github.com/Pasta-Devs/Marinara-Agents/blob/30e9d7a1874e0ab84252a88e195f75569808347d/scripts/validate-catalog.mjs), [`catalog-lanes.mjs`](https://github.com/Pasta-Devs/Marinara-Agents/blob/30e9d7a1874e0ab84252a88e195f75569808347d/scripts/catalog-lanes.mjs), and Engine [`capability-package.schema.ts`](https://github.com/Pasta-Devs/Marinara-Engine/blob/1d64edd2b2a1d78143671fb9532148bdf0076de1/packages/shared/src/schemas/capability-package.schema.ts) / [`package-manager.service.ts`](https://github.com/Pasta-Devs/Marinara-Engine/blob/1d64edd2b2a1d78143671fb9532148bdf0076de1/packages/server/src/services/capability-packages/package-manager.service.ts).
