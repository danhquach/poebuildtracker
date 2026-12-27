# PoE2 Build Tracker — Design

Date: 2026-12-14 · Status: approved (revised after senior review)

## 1. Intent

A Windows desktop app that, while the user plays Path of Exile 2, shows **what their character is
missing compared with a build guide** and **what to do next in the current act**. It does the job of
Mobalytics' "Build Priority Tracking" view, but runs offline and reads guides the user already has.
It is deliberately much lighter than Path of Building (PoB): no damage maths, no tree editor.

Why: Mobalytics needs its website plus a GGG account link. The in-game build planner already guides
passives but **not skill gems, supports or gear**. That gap is the product.

## 2. Goals, non-goals, anti-goals

**Goals (v1)**
1. Load a guide from the game's own BuildPlanner folder (Mobalytics' in-game `.build` export).
2. Load the character from a PoB2 export code (paste). Optional: a maxroll PoB link when online.
3. Know the current act, zone, level and allocated passives by reading the game log, offline.
4. For the current guide stage, show, in priority order:
   1. **Gems:** each skill gem and its supports — have / missing / owned but under a different skill.
   2. **Gear:** per slot — base item match and % of the guide's mod lines matched.
   3. **Passives:** guide nodes taken vs not taken (the in-game planner does the rest).
5. A "next steps" list for the current act: missing items first, then "upcoming at level N".

**Non-goals (v1):** DPS/defence calculation, passive-tree view or editor, trade search, in-game
overlay, writing guides, GGG OAuth login, multiple characters at once.

**Anti-goals (a failure even if it works)**
- Turning into a PoB clone (calc engine, tree editor).
- Needing internet to view anything already loaded.
- Sending the user's data anywhere. The only network call is the optional maxroll link fetch.
- Putting raw `Client.txt` content into the project or test fixtures. That includes other players' chat, the
  Windows user name in paths, and server IPs.

## 3. Constraints

- Target: the user's Windows PC. Development: macOS. The `.exe` is built from the Mac (or CI).
- Paths can't be hard-coded. Seen on the user's PC:
  - Documents is redirected to OneDrive: `C:\Users\<user>\OneDrive\Documents`.
  - Steam is on another drive: `D:\STEAM\steamapps\common\Path of Exile 2\logs\Client.txt`.
- GGG OAuth needs an approved app registration, so it's out of v1 (Section 9).
- The log is large: the sample is 9,137 lines / 1 MB since May 2026, and it is append-only.

## 4. Approaches considered

**Stack (picked: A)**
- **A. Electron + TypeScript.** One language, easy Windows build from the Mac, easy file watching. ~100 MB install. **Picked.**
- B. Tauri (Rust + web UI): ~10 MB, but adds Rust and needs a Windows/CI build.
- C. Local web page + small server: simplest, but a browser tab, and never an overlay.
- Rejected: forking PoB (Lua). It's the "too much like PoB" outcome.

**Character sync (picked: A)**
- **A. Manual PoB2 code now, GGG OAuth later.** Works today. **Picked.**
- B. OAuth from day one: real auto-sync, but blocked until GGG approves the app.

## 5. Inputs (all verified against the user's real files)

### 5.1 Guide — `.build` files
- Location: `<Documents>\My Games\Path of Exile 2\BuildPlanner\`. Each guide is either a
  subfolder (e.g. `[1.0] Plants Oracle League Starter (Level 1 to Endgame)\`) or loose files with a
  shared suffix (`Act 1 - [0.5.5] ED Contagion Campaign Le.build` … `Act 4 - …`). File names are cut at
  40 characters in total, so suffixes differ between files of one guide (`…League Sta`, `…Leagu`, `…Plants`).
  **Group files into one guide by the JSON `link` field** (identical in all 7 sample files). If `link` is missing,
  group by the containing folder. **Stage name** = the file name before the first `" - "`.
- One file = one **stage**. Seen: `ACT 1`…`ACT 4`, `Interludes`, `Endgame`,
  `Expensive Uber Endgame` (case varies: `ACT 1` / `Act 1`).
- JSON fields:
  - `name`, `author`, `link` (guide URL), `ascendancy` (e.g. `Druid1`).
  - `skills[]`: `{ id: "Metadata/Items/Gems/SkillGemVolcano", level_interval?: [14,100],
    support_skills?: [{ id, level_interval? }] }`. A `support_skills` entry is usually a support gem but can be a
    skill gem (e.g. `Blasphemy ← TemporalChains`, `CastOnCritical ← DetonateDead`). Treat each entry as "a gem
    linked to this skill", whatever its type.
  - `inventory_slots[]`: `{ inventory_id: "Weapon1"|"Helm1"|"BodyArmour1"|"Gloves1"|"Boots1"|"Amulet1"|
    "Belt1"|"Ring1"|"Ring2"|"Flask1"|"Charm1", slot_x, slot_y, level_interval?, additional_text?:
    "Base Name\n1. mod\n2. mod", unique_name? }`. Flasks and charms repeat `inventory_id` and differ by `slot_x`.
  - `passives[]`: `{ id: "spells6" }`, string ids that may repeat. **Count distinct ids.**
- Gems are ids only, with **no display names** (`SupportGemArcaneTempo` = "Rapid Casting I",
  `SupportGemFireInfusion` = "Fire Attunement"). Names come from a bundled table (§8).
- **Tiered supports:** ids end in `Two`/`Three` for tiers II/III (`SupportGemZenithTwo`). The character may have
  tier I (`SupportGemZenith`).
- Gem and support **sources (where to get them) are not in the file**. They appear only in the guide's text.

### 5.2 Character — PoB2 export code
- Format: URL-safe base64 → zlib → XML (`<PathOfBuilding2>`). Verified by decoding both samples.
- Use:
  - `<Build className level ascendClassName>`.
  - `<Skills activeSkillSet>`: use only the SkillSet whose `id` equals `activeSkillSet`. In it, `<Skill><Gem gemId nameSpec .../>`: the first gem in a `<Skill>` is the active skill, the rest are its supports.
  - `<Items>`: each item's text (ignore the `<ModRange>` child tags). Line 1 is `Rarity: NORMAL|MAGIC|RARE|UNIQUE`.
    - Name lines: RARE/UNIQUE have a name line then a base line (`Sample Visor` / `Horned Crown`). NORMAL has only the base. MAGIC has one line with the base inside (`Beryl Lazuli Ring of Excitement`), so its base matches if the line contains the guide's base name.
    - Everything between the name/base lines and the `Implicits: N` line is header (Armour, Evasion, Energy Shield,
      Spirit, Charm Slots, Unique ID, Item Level, Quality, LevelReq…), so skip it. Every item in both samples has an
      `Implicits:` line.
    - `Implicits: N`: the next N lines are implicit mods (ignored). Every line after them is an explicit mod.
    - Strip `{…}` tags (e.g. `{fractured}`) before matching.
    - The wording matches the guide's: the PoB line `+10% to Cold Resistance` and the guide line `+6% to Cold Resistance` both become `+#% to Cold Resistance`. Checked on the samples.
  - `<Slot name="Weapon 1"|"Helmet"|"Body Armour"|... itemId>`: `itemId="0"` means empty.
- Ignore `<Tree>`: its node ids are numbers (`1755,…`) that don't match the guide's string ids. Passives come from the log.
- **Binding:** a pasted snapshot belongs to the log's active character at paste time. If its `className` differs from that character's class in the log, warn and let the user pick the character.
- A guide author's PoB code looks the same as a character's. Warn when items are named `Example …` or
  there are several titled SkillSets: "this looks like a guide, not your character".
- maxroll link (optional): `https://maxroll.gg/poe2/pob/<id>` → `GET https://maxroll.gg/poe2/api/pob/<id>` (plain-text code; the address Path of Building 2 uses, since PBT-8)
  returns the code as plain text. It worked with the user's link on 2026-12-14.
  It's an **unofficial endpoint** that can change without notice: on any failure, show "paste the code instead".

### 5.3 Game log — `Client.txt`
Line prefix: `YYYY/MM/DD HH:MM:SS <ms> <hex> [LEVEL Client <pid>] `. **Allow-list parsing:** only lines matching
one of these anchored patterns are read; everything else (chat, paths, IPs) is skipped and never stored.

| Pattern (after prefix) | Meaning |
|---|---|
| `Generating level (\d+) area "([^"]+)"` | area level + code. `G<n>_…` → Act n (`G1_town`, `G1_14`). Other codes (e.g. `Conquerors_Prison`) → keep the last act. |
| `\[SCENE\] Set Source \[(.+)\]` | zone name. Ignore `(null)`, `(unknown)` and the bare `Act n` values. |
| `: (\S+) \((\w+)\) is now level (\d+)` | character name, class, level |
| `Successfully allocated passive skill id: (\S+), name: (.+)` | +1 passive, same id format as the guide |
| `Successfully unallocated passive skill id: (\S+), name: (.+)` | −1 passive |
| `\[BuildPlanner\] Successfully loaded build 'file:(.+)'` | which **guide** is in use in game (store the file name only). It fires for every stage file of the guide in the same second, so it does **not** say which stage is active. |

- Several characters share one log (the sample has three). Track state **per
  character name**: the latest "is now level" line sets the active character. Passive events belong
  to the active character.

## 6. How it works

### 6.1 Path discovery (first run, then saved in settings)
- Documents: ask Windows for the known Documents folder (handles OneDrive).
- `Client.txt`: read Steam's `libraryfolders.vdf` (from the Steam install path in the registry) and check
  each library for `steamapps\common\Path of Exile 2\logs\Client.txt`. Then try the standalone default
  `C:\Program Files (x86)\Grinding Gear Games\Path of Exile 2\logs\Client.txt`. Else let the user browse.

### 6.2 Log reading
- First run: scan the whole file once. Store the per-character state and the byte offset.
- Then tail from the stored offset on file change. If the file is smaller than the offset, it was rotated or
  cleared: rescan.
- Passive state per character = net of allocate/unallocate events. A character's passive count can be
  wrong if the log was cleared after they started. Show "passives counted from log since <date>".
- Cross-check: the PoB snapshot's tree node count minus 1 (the class start) should equal the log count at the
  snapshot's time. The sample matches: 18 = 19 − 1. If they differ, show the snapshot's count and a note.

### 6.3 Picking the guide stage
- Default: the stage whose name matches the current act ("Act 2" ↔ `ACT 2`/`Act 2`).
- The log's BuildPlanner line only says which guide is loaded. Use it to pre-select the guide, never the stage.
- Always allow a manual stage pick, which wins until the act changes. Interludes/Endgame have no reliable act
  signal, so they are manual.

### 6.4 Comparison rules
- **Gem id normalising:** compare on the last path segment (`SkillGemContagion`), because both sources mix
  `Metadata/Items/Gem/` and `Metadata/Items/Gems/`.
- **Tiers:** strip a trailing `Two`/`Three` to get family + tier (1/2/3). The same family at the same or a higher
  tier = ✓. A lower tier = "upgrade: Zenith I → II".
- **Skill gem:** ✓ if the character has it in any `<Skill>`.
- **Support:** ✓ if it's in the same `<Skill>` as that guide skill. "Owned, under another skill" if found elsewhere.
  ✗ otherwise.
- **level_interval** (gems and gear slots, flasks and charms included): if the min level > character level (the log's or the snapshot's, whichever is higher) → "upcoming at level N" (not missing). Passives have no gates.
- A support whose guide skill is missing: listed as missing under that skill.
- **Gear slot map:** Weapon1→"Weapon 1", Offhand1→"Weapon 2", Helm1→Helmet, BodyArmour1→"Body Armour", Gloves1→Gloves,
  Boots1→Boots, Amulet1→Amulet, Ring1→"Ring 1", Ring2→"Ring 2", Belt1→Belt,
  Flask1(slot_x n)→"Flask n+1", Charm1(slot_x n)→"Charm n+1".
- **Gear match:**
  - Unique: name equal → 100%, else 0%.
  - Otherwise base equal → "right base"; mod % = guide mod lines matched / guide mod lines. A line matches if
    the character has a mod with the same text once numbers are replaced by `#`.
  - Empty slot = 0%.
  - Rings and charms match in any slot of their kind (best fit for the set; a charm's base outweighs its mods).
  - "Next item" = the slot with the lowest % that has no future level gate.
- **Passives:** compare distinct guide ids, excluding `Ascendancy*Start`, with the distinct ids allocated per the log
  → "30 of 47 guide nodes taken, 17 not taken". **No "points left" figure:** quest-reward points aren't in the
  log, so unspent points can't be known.

### 6.5 Next steps (current act)
Ordered list:
1. missing skill gems, each with its missing supports;
2. missing supports of skills the character has;
3. gear slots below 50% that are usable now, lowest first;
4. guide passive nodes not taken (count);
5. "upcoming" items sorted by level, level-gated gear slots below 50% included.

### 6.6 Freshness
- Show the character snapshot's age.
- If the log level > snapshot level, or the log shows a level-up after the snapshot, show "Character changed
  since last sync — paste a new code". Gems and gear can't be seen from the log.

## 7. Screen (single window)

```
[Guide: ED Contagion ▾]  [Act 1][Act 2][Act 3][Act 4]      <Character> · Witch Lv 15 · Act 1 · Ogham Village
Character synced 2h ago (Lv 15) [Paste code] [maxroll link]  ⚠ changed since sync

GEMS                                   GEAR                              NEXT STEPS (Act 1)
✓ Contagion  + Rapid Casting ✓          Wand    Withered Wand   0% ←next   1. Get Skeletal Sniper
              + Magnified Area ✓        Body    Feathered Robe  50%        2. Add Fire Attunement to Sniper
✗ Skeletal Sniper + Fire Attunement ✗  Helmet  Twig Circlet    33%        3. Wand: Withered Wand (+chaos lvl)
◐ Zenith I (under Chaos Bolt)           ...                                4. 17 guide nodes not taken
PASSIVES 30 / 47 guide nodes (follow in-game planner)                    Upcoming: Bonestorm at Lv 14
```

## 8. Tech and storage
- Electron + TypeScript. Settings and snapshots are JSON in `%APPDATA%\<app>\`. No database.
- Portable Windows `.exe` (packaging tool: builder's call).
- **Gem name table:** a static `gems.json` (`{ "SupportGemArcaneTempo": "Rapid Casting I", … }`) generated once
  by a small script from PoB2's `src/Data/Gems.lua` (`name` per `gameId`). PoB's code is MIT, and the file says
  "Gem data (c) Grinding Gear Games", so credit both in the README. Regenerate it each game patch. Unknown id →
  de-camel it (`SkillGemFrostBomb` → "Frost Bomb").
- Tests: unit tests for the three parsers and the comparison rules. Fixtures are already in `samples/`:
  - `plants-oracle-0.5.5.zip`: 7 `.build` stages;
  - `pob-guide-code.txt`: a guide's PoB code, for the "looks like a guide" warning;
  - `pob-character-code.txt`: the user's real Lv 15 Witch;
  - `client-nochat.txt`: the real log with chat removed. It still has the Windows user name and server IPs.
  - **`samples/` is git-ignored.** Committed fixtures are built from the allow-listed line types only, with
    character names replaced and BuildPlanner paths reduced to file names.
  - `ed-contagion-0.5.5.zip`: the 4 ED Contagion stages that match the character and log (`link` =
    `…/deadrabbit-crossbow-lich`, ascendancy `Witch3`, off-hand slot id `Offhand1`). Thin end-to-end check done:
    Act 1 vs the user's character gives all 7 skills and their supports ✓, matching what Mobalytics showed for the
    same character.
  - `mobalytics-ed-contagion-page.txt`: the guide page's text, including the gem sources (§9).
  - Still unchecked: act detection past Act 1 (the log only has `G1_*`), and whether ascendancy allocations are logged.
    These guides have no ascendancy nodes.
- Windows-only parts (registry, Known Folders, Steam `libraryfolders.vdf`, tailing the file) sit behind small interfaces: mocks in tests on the Mac, and the user checks them on the Windows PC.

## 9. Later (not v1)
- GGG OAuth auto-sync (the user applies for an app registration in parallel).
- Gem sources / guide notes: paste the guide's "Skill Gem Order" text and show it next to each gem.
  PoB's `QuestRewards.lua` only covers stat and passive-point rewards, not gems, so it can't supply this.
- In-game overlay. Passive node names (needs tree data mapping string ids to names).

## 10. Left to the builder
UI library, file-watch method, packaging tool, exact module layout, styling. Anything marked "builder's call".
