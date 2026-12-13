# Meridian Campaign Room 1.1
A single-player hex wargame for Marinara Engine. One player runs a faction. The other sides use seeded rules. The same simulation powers the offline HTML edition and the browser extension.

## First game
Open Meridian.html in a JavaScript-enabled browser, or tap **Meridian** after installing the extension. The Salt Charter starts immediately. To configure your own game, choose **Files → New campaign**.

1. Choose Orchard Line for a short tactical game. Use the preset first, then change the situation, victory rule, scale, landscape, seed, faction count and turn limit. Changing the scale resets the default size and formation count. The situation text goes into the chat brief. Terrain generation uses the landscape, size and seed.
2. Give each side a unique name and color. Choose which one to play and assign personalities. Balanced weighs nearby sites, Builder prefers unclaimed sites, Guardian often stays on a held objective, and Bold favors contested territory. Set every pair's relationship. Starting replaces autosave. Keep an export of any game you want to preserve.
3. Choose **Forces**, tap a formation and tap a destination on the map. Check the movement cost, then tap **March**. Repeat for other formations. Choose a formation again to replace or clear its order. Tap **End turn → Resolve all sides**. Review **History** to see what happened.
4. Drag to pan and pinch to zoom. **Fit** shows the whole board. **Locate** enlarges the selected formation or hex. **Find** searches place names or cell codes. The Land button cycles through control and supply. Stars mark home sites, diamonds mark other objectives, and rectangular counters show factions. Tap a stack to inspect its members. Grid numbers appear in the selected cell panel.
5. Use **Files → Export save** to move between devices or editions. Use **Load file** to resume. The three manual slots and autosave live in the current browser profile and origin. Local HTML storage and downloads depend on the Android browser. If a file viewer shows a blank page, open the HTML in a browser or use the extension. Avoid playing two tabs against the same autosave.

## Install in Marinara
Use Meridian.personal-extension.zip intact. Keep the source kit separate.

1. On your Marinara server, set `ENABLE_EXTERNAL_EXTENSIONS=true` in .env and restart the service. For remote phone access set a private `ADMIN_SECRET` on the server and enter it under **Settings → Advanced → Admin Access**.
2. Turn on **Allow third-party extension imports** under **Settings → Advanced → Danger Zone**.
3. Open **Settings → Addons → External Extensions → Import Extension File** and select the extension ZIP. Review the code and the requested full page access, approve the exact imported hash, and enable. The Meridian button appears near the lower right. The × closes the campaign overlay.
4. Full page access allows unsandboxed code in the Marinara page. Meridian uses it for the touch canvas, file controls and browser storage. It makes no network calls and reads no chats or credentials. Disable the extension to remove its interface. Export saves before clearing site storage. Updates require fresh approval.

[Upstream extension guide](https://github.com/Pasta-Devs/Marinara-Engine/blob/main/docs/extending/writing-personal-extensions.md)

## Command roster and service records

Open **Forces → Command roster & records**. Every faction has three named parent commands. Tactical companies belong to battalions, operational brigades to corps, and strategic armies to theaters. Initially, every three successive formations start a new group, cycling through the three commands. The player edits their own side.

Tap **Rename** to name a command. Tap a formation to name it and change its parent, or choose **Show on map**. A numeric ID stays with each formation even when its name changes. Guard all, Recover all and Clear all replace the orders of every current member. Individual orders entered afterward take precedence. The bottom of the roster retains the final records of dissolved formations.

- A turn with movement earns one XP. A contest instead earns two. Green becomes Seasoned at 4 and Veteran at 12. XP caps at 20. Each promotion adds 0.45 to the formation's contest rating before readiness and chance.
- Readiness begins at 100. Moving costs 12. Guard restores 10, Recover restores 35. A contest costs another 18 and beginning resolution with empty supply costs 8 unless Recover replenishes it first. The final value stays between 0 and 100. Below 60 is Tired and below 30 is Exhausted. AI formations prioritize recovery below 30. Readiness scales contest rating from 65% to 100%.
- Service records count turns, actual hexes moved and contests. The chat brief includes names, commands, ranks and readiness for friendly formations. Other sides' private records stay out of the brief.
- Version 1 saves and scenarios migrate when opened. Existing units start with unknown recruitment dates, fresh service counters and full readiness. Keep a copy of your original save. Version 2 exports require Meridian 1.1 or later.

## Campaign rules

| Scale | Formation | Turn | Default hex | Movement | Vision | Supply radius | Income per site |
|---|---|---|---|---:|---:|---:|---:|
| Tactical | Company | 30 minutes | 250 m | 3 | 3 | 5 | 2 |
| Operational | Brigade | Day | 10 km | 4 | 4 | 8 | 3 |
| Strategic | Army | Week | 75 km | 6 | 6 | 12 | 5 |

Scale is fixed for the campaign. Changing an imported map's distance label preserves its actual hex layout. Range rules use hex counts. The board supports 20–40,000 cells with 2–12 factions, 1–12 starting formations each, up to 30 per side and up to 200 objectives. Larger boards and many simultaneous routes take longer on phones.

- **Orders** resolve simultaneously in movement steps. March follows the lowest terrain cost and stays active until arrival or replacement. A plain, town or road costs 1, woods or marsh 2, ridge 3. Water blocks movement. Rain subtracts one movement point to a minimum of three. Mist reduces vision by two to a minimum of one.
- **Contests** stop opposing stacks that meet. Surviving enemies can occupy the same cell across turns. Losses depend on opposing strength, morale, supply, group size, terrain, guard and a seeded roll. Unassigned formations guard. Guard adds two protection. Recover restores two morale, two supply and one strength, or three strength in supply. Strength caps at 10, supply at 5 and morale at 8. Zero strength removes a formation.
- **Supply** uses straight hex distance to allied or own sites, including across water. In range, gain two supply. Outside, lose one. Empty supply costs one morale and strength down to one. Recruiting costs eight credits and requires control of your home.
- **Control** changes at the end of movement and contests. A surviving side can claim enemy or unclaimed sites if no rivals remain. Mixed neutral occupants block transfer. Friendly ownership persists. The strongest formation determines the claimant among allies on an unclaimed site, with lower ID breaking ties. Each held site gives one point and scale income per turn.
- **Diplomacy** is symmetric for each pair. Alliances share vision and supply while keeping separate scores. Neutrals coexist. Factions → Diplomacy is an immediate referee override. Site ownership and scores are public. Enemy counters disappear outside vision, leaving a question mark for up to four turns. Files → Fog toggles full information for all sides and clears earlier sightings. Saves contain the complete state.
- **Victory** in The Salt Charter goes to the highest point total at the limit, including ties. Orchard Line requires a strict majority for three consecutive turns, with points at timeout. The Long Frost rewards every side retaining its home and a formation at timeout. Last side with a formation or its own home wins early in these modes. Open table continues until manually ended. Ending manually ranks by points.
- **Rewind** restores the state just before resolution, including pending orders. It keeps lore edits. Up to 24 previous resolutions are retained in memory until reload or campaign change. Exported saves include the history log.

## Building a scenario
Use **Files → New campaign**. Choose a generated coast, highlands, woodland or plains board, or **Load map from file** for a Meridian board or numbered Marinara World Maps JSON. The adapter accepts qCCRR and vCCRR location IDs in definition.locations. It extracts cell names, descriptions and approximate terrain, reconstructs odd-row adjacency and skips atlas navigation nodes. Check the distance field and review water and roads. Arbitrary hierarchy trees, custom link rules and background art do not transfer.

On turn one, tap a cell, open **Files → Edit board** and name it or write notes. Choose a brush and tap cells to paint. Tap **Done editing** when finished. Toggle objectives on vacant land. Move a home before placing individual formations because moving the home regroups that side. Map changes clear pending orders. Keep sites reachable by land. Painting water can isolate a site.

**Files → Schedule events** sets post-scoring bulletins, relationships, credits, reinforcements or next-turn weather. Events run in listed order even if random events are off. Reinforcements require a held home and a free roster slot. Example campaign arc for The Salt Charter follows.

| After turn | Effect | Bulletin |
|---|---|---|
| 2 | Mist | The ferries have stopped ringing their bells. |
| 4 | Neutral between Aster and Brass League | The assembly grants a temporary truce. |
| 6 | Grant 8 credits to Nacre | The harbor guild releases its reserve. |
| 8 | Enemy between Aster and Brass League | The truce expires without a renewal. |

**Export board** saves geography and place notes only. **Export scenario** saves turn-one sides, selected player, relationships, events, geography, lore and placements with pending orders cleared. Start from a fresh setup before spending credits if you want equal budgets. **Export save** includes live orders. Open scenarios and saves with **Load file**.

## Lore and chat
The four Charterlands entries are built in. The source kit includes Charterlands.marinara.json for separate import into Marinara's lorebook manager. Importing the same book into Meridian again duplicates its entries.

Use **Lore → Import lorebook** with a native Marinara JSON export. Enabled entries with text outside disabled folders are copied. Constant entries and literal case-insensitive primary keywords match the campaign name, your faction, selected cell code, name, notes, terrain, weather and latest reports. Secondary conditions, regex, recursion, vector retrieval and probability are outside this version. **Write note** defaults to the selected hex code.

**Brief for Marinara chat** produces editable text with the current situation, standings, visible formations, last report and up to six matching entries of 700 characters each. Copy it into chat. The game stays authoritative. Narration does not silently change the board. Review imported text before sharing it.

## Build and verification
Open the project source directory. Run `python3 build.py` to regenerate the standalone HTML, manifest, extension script and installable ZIP. Run `node test.cjs` for the simulation checks. Optional local hex files can be supplied as additional arguments. No dependencies are required beyond Python 3 and recent Node.js.

The test run covered 12 campaigns, 253 deterministic turn pairs, a 40,000-cell board for one turn, save validation, diplomacy, water and lore. A Chromium-based desktop harness at 390 × 790 exercised setup, orders, a scheduled weather event, resolution, rewind, brief generation and reload. A mock extension host exercised launcher and cleanup. Live Marinara installation and physical Android performance remain unverified.

## Development plan
1. **Compatibility and balance.** Verify import, enable, disable and re-enable in a running Marinara installation. Test Android file selection and exports, measure large-board turn times and compare outcomes across seeded AI tournaments. Preserve existing saves with migration tests.
2. **Campaign continuity.** Formation records and commands shipped in 1.1.0. Let a strategic region open an operational board and an operational encounter open a tactical board. Freeze the parent clock, commit results once, and reconcile elapsed time, strength, territory and resources. Test conservation and rollback before enabling this in campaigns.
3. **Faction politics.** Add negotiated treaties, coalition objectives, public opinion, faction-specific economies and private briefings. Make each AI explain its decisions using only what it could observe. Add asymmetric victory conditions and event triggers based on ownership, resources and past choices.
4. **Marinara integration.** Add opt-in chat association and lorebook refresh where host APIs permit. Preview proposed narrative changes as explicit state differences. Require acceptance and log each change for replay.
5. **Scenario packs.** Keep maps and stories independent of engine releases. Add validation for disconnected objectives, starting balance, trigger conflicts and missing lore references. Test each pack on a clean install and keep private geography outside distribution builds.
