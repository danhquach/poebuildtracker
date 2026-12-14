# PoE2 Build Tracker

Offline Windows desktop app for Path of Exile 2: shows which gems, supports and gear your character is missing compared with a build guide (the game's BuildPlanner `.build` files), plus next steps for your current act. Lighter than Path of Building, with no damage calculation.

Status: v0.1 — core parsers, guide comparison and the desktop window. See [docs/superpowers/specs/2026-12-14-poe2-build-tracker-design.md](docs/superpowers/specs/2026-12-14-poe2-build-tracker-design.md).

## Download and use (Windows)

1. Download `PoE2-Build-Tracker-<version>-portable.exe` from [Releases](https://github.com/danhquach/poebuildtracker/releases) and run it. Nothing is installed. Windows SmartScreen may warn because the file isn't signed: choose **More info → Run anyway**. To check the download came from this repo's CI: `gh attestation verify PoE2-Build-Tracker-<version>-portable.exe --repo danhquach/poebuildtracker` (or compare with `SHA256SUMS.txt`).
2. Load the guide: download the guide's `.build` zip from Mobalytics, then click **Load guide** in the app and pick the zip (or the `.build` files). The app keeps a copy, so this is done once. Guides loaded in the game's **Build Planner** (`Documents\My Games\Path of Exile 2\BuildPlanner`, OneDrive works) show up too.
3. The app finds the game log (`Client.txt`) in your Steam libraries on any drive, or in the standalone install. If it can't, click **Choose Client.txt**.
4. Give the app your character, one of three ways:
   - **Watch PoB file** (easiest): import your character in Path of Building 2, save the build, and pick that saved file once. Every time you re-import and save (Ctrl+S) in PoB2, the app updates by itself.
   - **Sync**: copy a PoB code (PoB2 **Import/Export Build → Generate**, or the Path of Building export on your poe.ninja character page), then click **Sync**.
   - **Paste code**: paste a code or a `https://maxroll.gg/poe2/pob/…` link.
5. Play. The header follows your character, act and zone live, and so do passives. Gems and gear come from PoB: when the app says your character changed, save in PoB2 again (or Sync). The game log doesn't record gems or gear, and Mobalytics/poe.ninja links can't be read by the app.

Everything stays on your PC. The app makes two kinds of network request: the optional maxroll link, and an update check against this repo's GitHub releases at start and once a day (untick **Check for updates** at the bottom of the window to turn it off). When a newer release is out, a banner offers **Download**, which opens the release page; replace your `.exe` with the new one. Settings and snapshots are JSON files in `%APPDATA%\poebuildtracker`.

## Development

- `npm test`: unit tests (Vitest). `npm run lint`: type check. `npm run build`: bundle into `dist/`. `npm start`: build and open the app.
- `npm run dist`: portable Windows `.exe` in `release/`. A `v*` tag does this in CI and attaches it to a GitHub release.
- Off Windows, point the app at fixtures: `POE_LOG=test/fixtures/client.txt POE_BUILDPLANNER=test/fixtures/ed-contagion npm start`.
- `npm run fixtures`: rebuild `test/fixtures/` from the git-ignored `samples/` folder.
- `npm run gem-names`: regenerate `src/core/gemNames.json` after a game patch.

## Credits

Gem names from [Path of Building Community](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2) (MIT); gem data © Grinding Gear Games.
