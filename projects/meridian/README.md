# Meridian Campaign Room

Turn-based hex campaigns with a shared engine for standalone browsers and Marinara. The current release is **[1.1.0](releases/v1.1.0/)**.

- [Download the standalone HTML](releases/v1.1.0/Meridian.html) using GitHub's Download raw file button. Open the saved file in a browser.
- [Download the Marinara extension](releases/v1.1.0/Meridian.personal-extension.zip) and import the ZIP intact.
- [Read the installation and play guide](Meridian-Guide.md) or the [upgrade notes](releases/v1.1.0/HANDOFF.md).

## Roadmap

| Phase | Status | Scope |
| --- | --- | --- |
| 1 | Shipped | Playable simulation, configurable sides, procedural boards, scenario events, turns, lore imports and saves |
| 2 | Shipped in 1.1.0 | Persistent formation identity, experience, readiness, service history, faction → command → formation hierarchy and group orders |
| 3 | Next | Linked strategic, operational and tactical campaigns. Freeze the parent, record participants, reconcile time and resources, reject duplicate results and support rollback |
| 4 | Planned | Negotiated diplomacy, public opinion, coalitions, asymmetric objectives |
| 5 | Planned | Opt-in Marinara chat and lore refresh with reviewable state changes |
| 6 | Planned | Independent scenario packs, authoring checks and balance tests |

## Development

Use Node 24 and Python 3.12. No package installation is needed. From this directory run

```sh
node test.cjs
python3 build.py
node --check build/extension.js
node ../../skills/marinara-engine-authoring/scripts/lint-extension.mjs build/manifest.json
```

The build reads only the named JS modules, stylesheet and Charterlands data. Generated files go to ignored `build/`. Keep local maps and saves outside the repository. Run `python3 scripts/validate.py` at repository root for integration and release integrity checks. Never replace a released snapshot.

`engine.js` resolves turns. `service.js` owns the command hierarchy and service rules. `campaign.js` handles import, validation, storage and briefs. `map.js` renders hexes. `ui.js` binds controls for both clients. The extension uses full page access for the canvas and file controls. No external AI service is required.
