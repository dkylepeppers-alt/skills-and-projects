# Marinara authoring reference

Checked against [Engine 2.5.4 main](https://github.com/Pasta-Devs/Marinara-Engine/tree/1d64edd2b2a1d78143671fb9532148bdf0076de1) and [the private authoring baseline](https://github.com/dkylepeppers-alt/skills-and-projects/tree/b3f0bc586afdb1fb3697bc36792f81dbbcfc1289/skills/marinara-engine-authoring). No checkout or other skill is required. For future upgrades compare shared schemas character, wardrobe and lorebook, shared utils/lorebook-keyword-matching, server services import/marinara.importer, characters/card-export and lorebook/{lorebook-export,keyword-scanner,prompt-injector,character-book-sync}. Check the target version before promising newer features.

## Native card

Use [character.marinara.json](character.marinara.json). Replace all example values and stamp exportedAt with current UTC ISO time. Keep the double data nesting. Summary is a library blurb. Put indispensable facts in description. Put appearance and backstory under extensions. publicFace is a separate account suitable for limited agent context. Exclude secrets from it. Keep talkativeness in 0–1. A depth_prompt is a brief recurring anchor. Keep system_prompt and post_history_instructions empty unless a distinct behavior requires them.

- For visual prompts use imageAppearanceEnabled with imageAppearance and optional imageNegativeTags. Keep stable traits separate from removable clothing. wardrobe.items require unique id, name, mode and prose for useful output. outfit adds to appearance, transformation replaces it. triggerTags are a subset of tags. Chat selections stay outside the card.
- For conversation mode use optional convoDisplayName, aboutMe and convoBehavior with instruction and insertionStrategy such as constant_after. Avoid creating a second backstory. cardFieldAlternatives are per-field replacements with unique id, field, value and chatIds set to [] for transfer. They are separate from alternate_greetings.
- Preserve native data.avatar (image data URL), sprites, spriteCatalog, gallery and metadata next to the V2 spec when supplied. Preserve existing artwork and review captions. For a plain V2 JSON export remove the outer envelope, append backstory and appearance once to description, remove duplicate extensions and disclose unsupported media or engine-only fields. Keep raw V2 data distinct from native lore.
- For one portable character book put character_book inside the inner card data. Use name, description, scan_depth, token_budget, recursive_scanning, extensions and entries. Give entries unique numeric id, name, comment, keys, secondary_keys, selective, constant, enabled, content, insertion_order, case_sensitive, position and extensions. Prefer before_char or after_char. For depth use at_depth with depth and role. ST numeric depth is 4, native depth is 2. Use the character editor's Import Embedded Lorebook if no local linked book exists. Never fabricate a database link or activate a second copy.

## Native book

Use [lorebook.marinara.json](lorebook.marinara.json). Pick world, character, npc, spellbook or uncategorized. Keep portable books non-global and unbound. After import attach to the intended character or chat. Scope all alone does not create that attachment. Recheck local IDs on migration. Give folders unique IDs, parent before child, no cycles. Entry folderId must resolve. Keep description for routing and content for model-visible facts.

| Control | Authoring decision |
|---|---|
| scanDepth | Recent messages, 0 scans all, null on entry inherits book |
| tokenBudget | 0 removes book cap. Keep a finite budget by default. Constants consume it too |
| keys | Any primary. Prefer case-insensitive whole words. Include inflections explicitly |
| selective | After primary match, `and` and `or` each require any secondary. `and_all` requires all, `not` requires none, `not_all` requires at least one absent |
| position | 0 before history, 1 after, 2 at depth with role, 7 only through a matching {{outlet::name}} and outletName |
| order | Lower first. Reserve early numbers for essential continuity |
| timing | sticky sustains, cooldown blocks repeats, delay postpones eligibility, ephemeral limits lifetime. Leave null unless needed |
| group | Use an exclusive group and groupWeight for competing variants. Keep essential facts deterministic |
| recursion | Turn on recursiveScanning with a small maxRecursionDepth. Set preventRecursion false only on intended seeds. excludeRecursion blocks recursive activation. delayUntilRecursion requires a recursive pass |
| routing | Prefer deterministic keys. Additional matching sources, filters, schedule and activationConditions need matching runtime context. Keep vector search optional |
| decisions | decisionMode off by default. require gates a match and trigger allows decision-based activation. Keep decisionStatement precise and within 500 characters. Use decisionPictures and decisionMediaWithin only with a configured decision workflow |
| pictures | Up to four entry images with dataUrl (PNG, JPEG, WebP) and caption up to 500 characters each. Budget roughly 256 tokens plus caption per injected image. Preserve valid exported cover and crop settings |

Test the sample with “East Weir” alone, “East Weir spindle”, and “West Weir spindle”. Expect the location, both entries, and neither respectively. Check that no other context supplies a missing key. For a new book construct equivalent probes per entry and test overlapping names. Use the Engine scan preview when available.
