# Tracker Feedback Round 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Detailed next steps, a Load-guide input for Mobalytics `.build` zips/files, and character updates without re-pasting (watched PoB2 save file + clipboard Sync button).

**Architecture:**
- Pure logic stays in `src/core/` (gear detail, next-step wording, code-or-XML parsing) and is unit-tested with the existing fixtures.
- New main-process units are small and injectable: `src/main/zip.ts` (zip reader), `src/main/guideImport.ts` (collect + copy guide files), `src/main/pobWatch.ts` (debounced file watch). `main.ts` only wires them to IPC.
- The renderer gets a two-row input area (Character, Guide) and a second, dim detail line per next step.

**Tech Stack:** existing: TypeScript strict, Vitest, esbuild, Electron, `fast-xml-parser`. Zip via built-in `node:zlib` (`inflateRawSync`). No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-14-tracker-feedback-design.md` (extends `docs/superpowers/specs/2026-12-14-poe2-build-tracker-design.md`).

## Global Constraints

- Offline. The only network call stays the optional maxroll fetch. No fetching of Mobalytics or poe.ninja.
- No new runtime or dev dependency.
- Untrusted text (guide files, PoB XML, clipboard) is rendered with `textContent` only, never as HTML.
- Limits: `.build` file ≤ 5 MB (existing `MAX_BUILD_FILE`); PoB code/XML text ≤ 4 MB (existing paste cap); zip ≤ 50 MB, ≤ 200 entries.
- Imported guides live in `<userData>/guides/<folder>/`; file names are basenames only.
- Windows target; no hard-coded user paths. Paths shown in the window go through `tidy()` (home → `~`).
- Git: branch `feat/feedback-round-1`, one PR. `security-devops` PII gate on `main..HEAD` before every push. No real character codes, account names or character names in committed fixtures. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Checks: `npm test`, `npm run lint`, `npm run build`.

## Review Focus

1. **PoB2 save file read mid-write or briefly invalid**: keep the old snapshot, show a notice, recover on the next save. Test in Task 5.
2. **Zip with junk**: folders, non-`.build` entries, oversize entries, unsupported compression, a truncated/non-zip file. Bad entries are skipped; a non-zip gives a clear error, never a crash. Test in Task 3.
3. **Hostile entry names** (`../../evil.build`, `C:\\x\\evil.build`, `a/b.build`): written as basenames inside the guide folder, never outside it. Test in Task 4.
4. **Sync with no PoB code on the clipboard** (empty, a URL, random text, over 4 MB): inline error, old snapshot kept. Test in Task 2.
5. **Loading the same guide twice**: replaces the folder; the guide list shows it once. Test in Task 4.

---

### Task 1: Gear detail in comparison

**Files:**
- Modify: `src/core/compare.ts` (`GearResult`, `compareGear`)
- Test: `test/core/compare.test.ts`

**Interfaces:**
- Produces: `GearResult` gains `missing: string[]` (guide mod lines not matched by the current item, as the guide writes them with `{…}` tags removed and trimmed; all guide mods when the slot is empty; `[]` for a unique slot) and `modsTotal: number` (`want.mods.length`). Everything else unchanged.

- [ ] **Step 1: Write failing tests** in the `gear` describe:
  ```ts
  it('lists the guide mods the item lacks, as the guide writes them', () => {
    const h = gear.find((r) => r.slot === 'Helmet')!;
    expect(h.modsTotal).toBe(h.missing.length + Math.round((h.pct / 100) * h.modsTotal));
    expect(h.missing.every((m) => !m.includes('{'))).toBe(true);
  });
  it('empty slot → every guide mod missing; unique slot → none listed', () => {
    // reuse the synthetic stage/character of 'unique by name, empty slot 0, …'
    expect(emptyRow.missing).toEqual(emptyWant.mods);
    expect(uniqueRow.missing).toEqual([]);
  });
  it('a gated slot still reports pct and missing for the current item', () => {
    expect(gatedRow.upcoming).toBeDefined();
    expect(gatedRow.missing.length).toBe(gatedRow.modsTotal - Math.round((gatedRow.pct / 100) * gatedRow.modsTotal));
  });
  ```
  Build `emptyRow`/`uniqueRow`/`gatedRow` from the existing synthetic test at the `unique by name…` case (lift its stage/character to `describe` scope).
- [ ] **Step 2: Run** `npx vitest run test/core/compare.test.ts`. Expected: FAIL (`missing` undefined).
- [ ] **Step 3: Implement.** In `compareGear`, compute `missing = want.unique ? [] : want.mods.filter((m) => !have.has(normMod(m))).map(stripTags)` with `stripTags = (s) => s.replace(/\{[^{}]*\}/g, '').trim()`; empty slot → all mods (stripped).
- [ ] **Step 4: Run** the file, then `npm test` and `npm run lint`. Expected: PASS, no type errors (view/renderer tests may need `missing`/`modsTotal` added to hand-built `GearResult`s, e.g. `test/core/nextSteps.test.ts` helper).
- [ ] **Step 5: Commit** `feat: report the guide mods each gear slot is missing`.

### Task 2: Detailed next steps, and code-or-XML input parsing

**Files:**
- Modify: `src/core/nextSteps.ts`, `src/core/pobCode.ts`, `src/renderer/view.ts` (`ViewModel.nextSteps` type), `src/renderer/app.ts` (render detail), `src/renderer/styles.css` (`.detail`)
- Test: `test/core/nextSteps.test.ts`, `test/core/pobCode.test.ts`, `test/renderer/view.test.ts`

**Interfaces:**
- Consumes: `GearResult.missing`, `GearResult.modsTotal` (Task 1).
- Produces:
  - `export interface Step { text: string; detail?: string; later?: boolean }` in `src/core/nextSteps.ts`; `nextSteps(gems, gear, passives): Step[]`; `ViewModel.nextSteps: Step[]`.
  - `parseCharacterInput(text: string, takenAt: string): CharacterSnapshot` in `src/core/pobCode.ts`: trimmed text starting with `<` is parsed as PoB XML via `parseCharacter`; otherwise `decodePobCode` first. Over 4 MB or empty → `PobCodeError('not a valid PoB code')`. Any parse failure surfaces as `PobCodeError`.

Wording (order unchanged from today: missing skills, missing supports, gear < 50% lowest first, passives, upcoming by level):
| Case | text | detail |
|---|---|---|
| missing skill, guide level N | `Get Spark` | `cut an Uncut Skill Gem, level ≥ N` (no level → `cut an Uncut Skill Gem`) |
| missing support | `Add Chain to Spark` | `level ≥ N` only when the guide gives one |
| gear, empty slot | `Helmet: Iron Hat (empty)` | `needs: <missing joined by ", ">` (omitted if none) |
| gear, right base, 0 matched, ≥1 mod | `Weapon 1: Withered Wand (right base, 0/3 mods)` | `missing: …` |
| gear, other | `Helmet: Iron Hat (40%)` | `missing: …` |
| gear, unique wanted | `Amulet: The Everlasting Gaze (0%)` | `unique` |
| gear gated by level, pct < 50 | as above | detail + ` (guide item at level N)` — and **not** repeated under Upcoming |
| gear gated, pct ≥ 50 | `Upcoming: <want> at level N` | — , `later: true` |
| passives | `17 guide passive nodes not taken` | — |
| upcoming gems | `Upcoming: Pierce at level 20` | — , `later: true` |

Missing-mod list shows at most 4, then `, +K more`. Gear `want` empty → `any` (as today).

- [ ] **Step 1: Rewrite** `test/core/nextSteps.test.ts` to the table: same inputs as the existing `orders and words the steps` test (gear helper gains `missing`, `modsTotal`), expecting `Step[]`, plus cases for right-base 0/N, empty slot, unique, gated < 50 (one entry, with the level suffix, no Upcoming duplicate), the +K more cut, and a skill with no level.
- [ ] **Step 2: Add** to `test/core/pobCode.test.ts`: `parseCharacterInput` equals `parseCharacter(decodePobCode(code))` for `pob-character.txt`; equals it for the decoded XML text too; throws `PobCodeError` for `''`, `'https://poe.ninja/x'`, `'hello'`, and `'a'.repeat(4 * 1024 * 1024 + 1)` (Review Focus 4).
- [ ] **Step 3: Run** both files. Expected: FAIL.
- [ ] **Step 4: Implement** `nextSteps` and `parseCharacterInput`; update `ViewModel.nextSteps` type.
- [ ] **Step 5: Renderer.** In `app.ts` each step is an `li` (class `later` when `later`) with the text, and when `detail` a child `span.detail` on its own line (`display:block`, dim, smaller). Text only via `el()`.
- [ ] **Step 6: Run** `npm test`, `npm run lint`, `npm run build`. Expected: all pass (adjust `view.test.ts` where it reads `nextSteps` as strings).
- [ ] **Step 7: Commit** `feat: next steps say what to chase`.

### Task 3: Zip reader

**Files:**
- Create: `src/main/zip.ts`, `test/fixtures/guide-zip/ed-contagion.zip` (+ `junk.zip`)
- Test: `test/main/zip.test.ts`

**Interfaces:**
- Produces: `readZip(buf: Buffer, opts?: { maxEntries?: number; maxEntryBytes?: number }): { name: string; data: Buffer }[]`. Defaults 200 entries, 5 MB per entry. `name` is the entry path as stored (callers take the basename). Throws `ZipError('not a zip file')` when no end-of-central-directory record is found or the central directory is out of bounds.

Approach: find the EOCD (`0x06054b50`) scanning back from the end (≤ 65 557 bytes); walk central-directory headers (`0x02014b50`); for each, read the local header (`0x04034b50`) to find data start; method 0 → copy, 8 → `inflateRawSync(data, { maxOutputLength: maxEntryBytes })`. Skip (don't throw) directory entries (name ends `/`), other methods, encrypted entries (flag bit 0), entries whose declared or actual size exceeds the cap, and entries whose bounds fall outside the buffer. No zip64.

- [ ] **Step 1: Make fixtures** (committed, generated from the existing anonymised fixtures only):
  `cd test/fixtures && zip -r guide-zip/ed-contagion.zip ed-contagion` (keeps the `ed-contagion/` folder entry and paths) and `junk.zip` = one stored (`zip -0`) `.build` + a `readme.txt` + a folder entry.
- [ ] **Step 2: Write failing tests**: `ed-contagion.zip` → 4 entries ending `.build` whose data equal the fixture files byte-for-byte; `junk.zip` → the stored `.build` and `readme.txt` returned, no folder entry; `maxEntryBytes: 10` → oversize entries skipped; a `Buffer.from('not a zip')` and the first 100 bytes of `ed-contagion.zip` → `ZipError` (Review Focus 2); `maxEntries: 2` → at most 2.
- [ ] **Step 3: Run** `npx vitest run test/main/zip.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement** `readZip` and `ZipError`.
- [ ] **Step 5: Run** the file and `npm run lint`. Expected: PASS.
- [ ] **Step 6: Commit** `feat: read .build files from a zip with node:zlib`.

### Task 4: Guide import

**Files:**
- Create: `src/main/guideImport.ts`
- Modify: `src/main/main.ts` (`loadGuides` reads several roots)
- Test: `test/main/guideImport.test.ts`

**Interfaces:**
- Consumes: `readZip`, `ZipError` (Task 3); `groupGuides` (existing).
- Produces:
  - `collectBuildFiles(paths: string[], read: (p: string) => Promise<Buffer>): Promise<{ name: string; content: string }[]>` — `.zip` paths expanded via `readZip`; keeps entries/paths ending `.build` (case-insensitive); `name` = basename (split on `/` and `\\`); files > 5 MB skipped. A zip that throws → `Error('<basename> is not a zip file')`.
  - `importGuide(files: { name: string; content: string }[], guidesDir: string): Promise<{ key: string; folder: string; stages: number }>` — runs `groupGuides` on the files (folder `imported`); 0 guides or 0 valid stages → `Error('no valid .build files')`; more than one guide → takes the one with the most stages. Folder = the guide's `title` slug (`[^a-z0-9-]` → `-`, lower case, max 80 chars, fallback `guide`). Removes `guidesDir/<folder>` then writes each file of that guide as `guidesDir/<folder>/<basename>`. Returns the guide's `key` as `groupGuides` computes it when loaded from disk.
  - `main.ts`: `loadGuides(roots: string[])` concatenates files from the BuildPlanner dir and `<userData>/guides` (folders prefixed by root index so keys can't collide); the "No BuildPlanner folder" notice only when no root yields guides.

- [ ] **Step 1: Write failing tests** (temp dir via `mkdtempSync`, as in `store.test.ts`):
  - zip fixture → `collectBuildFiles` gives 4 `{name, content}` with basenames; loose `.build` paths too; `readme.txt` dropped.
  - `importGuide` writes 4 files into one folder and returns `stages: 4` and a `key` equal to `groupGuides` over the written files.
  - names `../../evil.build`, `C:\\x\\evil.build`, `a/b.build` → files land only inside `guidesDir/<folder>` (walk `guidesDir`'s parent: nothing new outside) (Review Focus 3).
  - importing the same files twice → one folder, 4 files (Review Focus 5).
  - only invalid `.build` content → rejects `no valid .build files`, nothing written.
- [ ] **Step 2: Run** `npx vitest run test/main/guideImport.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `guideImport.ts`, then change `loadGuides` in `main.ts` as above.
- [ ] **Step 4: Run** `npm test`, `npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: import a Mobalytics .build zip as a guide`.

### Task 5: PoB file watch, Sync button, two-row inputs

**Files:**
- Create: `src/main/pobWatch.ts`
- Modify: `src/main/main.ts`, `src/main/preload.ts`, `src/renderer/app.ts`, `src/renderer/index.html`, `src/renderer/styles.css`, `src/renderer/view.ts`, `README.md` (usage steps 2, 4, 5)
- Test: `test/main/pobWatch.test.ts`, `test/renderer/view.test.ts`

**Interfaces:**
- Consumes: `parseCharacterInput` (Task 2), `collectBuildFiles`, `importGuide` (Task 4).
- Produces:
  - `class PobWatcher { constructor(path: string, read: (p: string) => Promise<string>, onSnap: (s: CharacterSnapshot) => void, onError: (msg: string) => void, debounceMs = 750); trigger(): void; flush(): Promise<void>; close(): void }` — `trigger` (re)starts the debounce; when it fires, reads and parses with `parseCharacterInput`; success → `onSnap`; failure → `onError('Couldn\'t read <basename>: <reason>')` and no `onSnap`. `flush` runs a pending read now (for tests and first load). Reads > 4 MB fail the same way.
  - IPC (preload `api`): `sync(): Promise<VM | { error: string }>` (`snapshot:sync` — `clipboard.readText()` → same path as paste); `watchPob(): Promise<void>` (`pob:watch` — open dialog, filter `PoB build` `xml`, saves `settings.pobFile`, starts watching, reads once); `loadGuide(): Promise<{ error?: string }>` (`guide:load` — open dialog, `multiSelections`, filters `.build`/`.zip`; `collectBuildFiles` + `importGuide` into `<userData>/guides`; sets `settings.guidePick = { key, loadedFile: logState.loadedGuideFile }` and `settings.guideLoadedAt[key] = now`; reloads guides; pushes).
  - `buildViewModel` opts gain `pobFile?: string`, `guideLoadedAt?: string`; `ViewModel` gains `guideLine: string`. `syncLine` gets ` · watching <basename>` when `pobFile`. `guideLine`: `Guide: <title as shown in the picker> · <n> stages · loaded <age>` when `guideLoadedAt`, else `… · from the game's Build Planner`; no guide → `No guide yet: load a Mobalytics .build zip`.
  - Main: watch with `fs.watchFile(path, { interval: 1000 })` → `trigger()` (survives PoB's save-by-replace); on start, if `settings.pobFile` exists, watch and `flush()`. Watch errors go to the notices list (cleared on the next good read). A snapshot from the file binds like a paste (`bindSnapshot` takes a parsed snapshot).

Layout (inputs section replaces today's sync section; header guide picker and stage tabs unchanged):
```
CHARACTER  Character synced 3 min ago (Lv 15) · watching CharA.xml   [Sync] [Paste code] [Watch PoB file]
GUIDE      Guide: Ed Contagion · 4 stages · loaded 2h ago               [Load guide]
```
Sync/Load errors show in the existing `#paste-error`-style alert under the row they belong to.

- [ ] **Step 1: Write failing tests** for `PobWatcher` with fake timers and a fake `read`: two `trigger()` calls within the debounce → one read; invalid XML then valid → `onError` once, then `onSnap` once, and the invalid read never calls `onSnap` (Review Focus 1); `close()` cancels a pending read.
- [ ] **Step 2: Write failing tests** in `view.test.ts`: `syncLine` with `pobFile: 'C:\\x\\CharA.xml'` ends ` · watching CharA.xml`; `guideLine` for the ED fixture with and without `guideLoadedAt`, and with no guide.
- [ ] **Step 3: Run** both files. Expected: FAIL.
- [ ] **Step 4: Implement** `PobWatcher` and the view-model fields.
- [ ] **Step 5: Wire** `main.ts` handlers, `preload.ts` bridge (fixed channels, no arguments for the three new calls), `index.html`/`app.ts`/`styles.css` layout above. Update README usage to: load guide via **Load guide** (Build Planner still works); character via **Watch PoB file**, **Sync** (copy from PoB2 or poe.ninja's PoB export) or **Paste code**.
- [ ] **Step 6: Run** `npm test`, `npm run lint`, `npm run build`. Expected: all pass.
- [ ] **Step 7: Manual check** (`run` skill, fixtures): `POE_LOG=test/fixtures/client.txt POE_BUILDPLANNER=/nonexistent npm start` → Load guide with `test/fixtures/guide-zip/ed-contagion.zip` → guide line + 4 tabs; Watch PoB file on a temp copy of the decoded `pob-character.txt` XML → synced; edit the file's `level` → synced line updates within ~2 s; write garbage → notice, data kept; copy `pob-character.txt` → Sync → synced; copy `hello` → Sync → error. Screenshot each; stop the app afterwards.
- [ ] **Step 8: Commit** `feat: load guide, watch the PoB2 save file, clipboard sync`.

### Task 6: Ship

- [ ] **Step 1:** `npm test && npm run lint && npm run build` on the branch. Expected: green.
- [ ] **Step 2:** Dispatch `security-devops` on `main..HEAD` + PR text + commit messages (fixtures: no real character/account names, no user paths). Block until ✅.
- [ ] **Step 3:** Push `feat/feedback-round-1`, open the PR (body notes the PII gate passed), turn on Auto-fix. Merge only on the user's say-so.
