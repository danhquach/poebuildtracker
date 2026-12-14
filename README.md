# PoE2 Build Tracker

Offline Windows desktop app for Path of Exile 2: shows which gems, supports and gear your character is missing compared with a build guide (the game's BuildPlanner `.build` files), plus next steps for your current act. Lighter than Path of Building, with no damage calculation.

Status: core parsers (PBT-1) and guide comparison with next steps (PBT-2). See [docs/superpowers/specs/2026-12-14-poe2-build-tracker-design.md](docs/superpowers/specs/2026-12-14-poe2-build-tracker-design.md).

## Development

- `npm test`: unit tests (Vitest). `npm run lint`: type check. `npm run build`: bundle.
- `npm run fixtures`: rebuild `test/fixtures/` from the git-ignored `samples/` folder.
- `npm run gem-names`: regenerate `src/core/gemNames.json` after a game patch.

## Credits

Gem names from [Path of Building Community](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2) (MIT); gem data © Grinding Gear Games.
