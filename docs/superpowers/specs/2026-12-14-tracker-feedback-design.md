# Tracker feedback round 1 — Design (short)

Date: 2026-12-14. Extends [2026-12-14-poe2-build-tracker-design.md](2026-12-14-poe2-build-tracker-design.md).

## Intent
After the first real use the user raised three points: next steps don't say what to chase, the guide can't be loaded from the app, and the character only refreshes by re-pasting a code. Goal: open the app, load the guide once, and have each next step name exactly what to get, with the character staying current without re-pasting.

## Goals
1. **Detailed next steps.** Each step names what to chase:
   - Missing skill: `Get <Skill> (cut an Uncut Skill Gem, level ≥ N)`. N comes from the guide's `level_interval`, else it's left out.
   - Missing support: `Add <Support> to <Skill>`, plus its level gate when the guide has one.
   - Gear under 50%: `<Slot>: <base or unique>, missing <mod>, <mod>… (<pct>%)`. Mods are shown as the guide writes them (with the guide's numbers, `{…}` tags removed), so the user sees the target values. No item in the slot → `empty`. When the base is right but no mods match, say so (`right base, 0/3 mods`) instead of a bare 0%.
   - Gear gated by level still shows what the current item is missing, plus `(guide item at level N)`.
   - Passives: count only (node names aren't available).
2. **Two inputs.** *Character* (PoB code / maxroll link, as now) and *Guide*: a **Load guide** button opens a file picker for a Mobalytics `.build` zip or one or more `.build` files. Each input shows what's loaded and how old it is.
3. **Character auto-update.** **Watch PoB file** lets the user pick a saved PoB2 build (`.xml`) once; the app re-reads it whenever it changes (import in PoB2, Ctrl+S). A **Sync** button reads a PoB code from the clipboard as a fallback; this also covers poe.ninja's PoB export (verified 2026-12-14: a poe.ninja export code decodes and parses with the existing `parseCharacter`).

## Non-goals
- Fetching a Mobalytics link (Cloudflare blocks automated fetches).
- A guide from a PoB code (Mobalytics only offers `.build`).
- GGG OAuth character import (needs an app registration; still "later").
- A clipboard watcher (fires on any copy; too easy to trigger by accident).

## Approaches (character update)
| Option | Trade-off | Picked |
|---|---|---|
| Watch the saved PoB2 build file | Auto, offline; needs a save in PoB2 | **Yes** |
| Sync button reading the clipboard | One click, offline; still a manual copy | Yes, as fallback |
| Clipboard watcher | No click; fires on unrelated copies | No |
| GGG OAuth API | Truly live; blocked on GGG approval | Later |

## Design
- **Guide import:** the chosen files are copied into `%APPDATA%\poebuildtracker\guides\<guide>/` and loaded next to the Build Planner folder through the existing `groupGuides` (grouped by `link`). A loaded guide is picked by default until the user picks another. Same limits as now: 5 MB per file; bad files are listed as skipped. Zip read with Node's built-in `zlib` (small central-directory reader, no new dependency); entries other than `*.build` are ignored; zip-slip safe (basename only).
- **PoB file watch:** the path is saved in settings. On change (debounced), the file is read and parsed with the existing `parseCharacter` (a PoB build file is the same XML as a decoded code), then bound like a paste. A parse error keeps the old snapshot and shows a notice. **Watch PoB file** is also offered on the paste drawer.
- **Sync button:** reads the clipboard in the main process (`clipboard.readText`) and runs the same path as a paste; shows the error inline when the clipboard has no code.
- **Next steps:** `nextSteps` returns `{ text, detail? }`; the renderer shows `detail` as a second dim line. Gear detail needs `missing: string[]` added to `GearResult` by `compareGear`.

## Constraints
Offline (only maxroll stays a network call), Windows target, no new runtime dependency, untrusted file content stays text-only in the window.

## Left to the builder
Exact layout of the two input rows; debounce time; wording of notices.
