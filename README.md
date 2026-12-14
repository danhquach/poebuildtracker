# PoE2 Build Tracker

Offline Windows desktop app for Path of Exile 2: shows which gems, supports and gear your character is missing compared with a build guide (the game's BuildPlanner `.build` files), plus next steps for your current act. Lighter than Path of Building, with no damage calculation.

Status: v0.1 — core parsers, guide comparison and the desktop window. See [docs/superpowers/specs/2026-12-14-poe2-build-tracker-design.md](docs/superpowers/specs/2026-12-14-poe2-build-tracker-design.md).

## Download and use (Windows)

1. Download `PoE2-Build-Tracker-<version>-portable.exe` from [Releases](https://github.com/danhquach/poebuildtracker/releases) and run it. Nothing is installed. Windows SmartScreen may warn because the file isn't signed: choose **More info → Run anyway**. To check the download came from this repo's CI: `gh attestation verify PoE2-Build-Tracker-<version>-portable.exe --repo danhquach/poebuildtracker` (or compare with `SHA256SUMS.txt`).
2. In the game, open the **Build Planner** and load a guide. The app reads every `.build` file in `Documents\My Games\Path of Exile 2\BuildPlanner` (a OneDrive Documents folder works) and picks the guide you loaded.
3. The app finds the game log (`Client.txt`) in your Steam libraries on any drive, or in the standalone install. If it can't, click **Choose Client.txt**.
4. In Path of Building 2, import your character and copy its code (**Import/Export Build → Generate**). In the app, click **Paste code**, paste it and press **Load code**. A `https://maxroll.gg/poe2/pob/…` link also works.
5. Play. The header follows your character, act and zone live. Gems and gear come from the pasted code: paste a new one when the app says your character changed.

Everything stays on your PC. The only network request is the optional maxroll link. Settings and snapshots are JSON files in `%APPDATA%\poebuildtracker`.

## Development

- `npm test`: unit tests (Vitest). `npm run lint`: type check. `npm run build`: bundle into `dist/`. `npm start`: build and open the app.
- `npm run dist`: portable Windows `.exe` in `release/`. A `v*` tag does this in CI and attaches it to a GitHub release.
- Off Windows, point the app at fixtures: `POE_LOG=test/fixtures/client.txt POE_BUILDPLANNER=test/fixtures/ed-contagion npm start`.
- `npm run fixtures`: rebuild `test/fixtures/` from the git-ignored `samples/` folder.
- `npm run gem-names`: regenerate `src/core/gemNames.json` after a game patch.

## Credits

Gem names from [Path of Building Community](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2) (MIT); gem data © Grinding Gear Games.
