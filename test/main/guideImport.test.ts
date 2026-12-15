import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { groupGuides } from '../../src/core/buildGuide';
import { mkdirSync, writeFileSync } from 'node:fs';
import { collectBuildFiles, guideRoots, importGuide, importedGuideKeys, readGuideFiles, removeImportedGuide } from '../../src/main/guideImport';

// fileURLToPath, not URL.pathname: on Windows the pathname is "/D:/…".
const fxPath = (f: string) => fileURLToPath(new URL(`../fixtures/${f}`, import.meta.url));
const read = (p: string) => readFile(p);
const edFiles = () => readdirSync(fxPath('ed-contagion')).map((f) => ({ name: f, content: readFileSync(join(fxPath('ed-contagion'), f), 'utf8') }));

let root: string;
let guidesDir: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pbt-guides-'));
  guidesDir = join(root, 'data', 'guides');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const walk = (d: string): string[] => readdirSync(d, { recursive: true }).map((p) => String(p).replace(/\\/g, '/'));

describe('collectBuildFiles', () => {
  it('a zip gives its .build files by basename; other files are dropped', async () => {
    const files = await collectBuildFiles([fxPath('guide-zip/ed-contagion.zip'), fxPath('guide-zip/junk.zip')], read);
    expect(files.map((f) => f.name).sort()).toEqual([...edFiles().map((f) => f.name), 'stored.build'].sort());
    expect(files.find((f) => f.name.startsWith('Act 1'))!.content).toBe(edFiles().find((f) => f.name.startsWith('Act 1'))!.content);
  });

  it('loose .build paths are read too', async () => {
    const files = await collectBuildFiles(edFiles().map((f) => join(fxPath('ed-contagion'), f.name)), read);
    expect(files).toHaveLength(4);
  });

  it('a non-zip .zip → a clear error', async () => {
    await expect(collectBuildFiles(['/x/broken.zip'], async () => Buffer.from('nope'))).rejects.toThrow('broken.zip is not a zip file');
  });
});

describe('importGuide', () => {
  it('writes the guide into one folder and returns the key it loads with', async () => {
    const r = await importGuide(edFiles(), guidesDir);
    expect(r.stages).toBe(4);
    const written = readdirSync(join(guidesDir, r.folder));
    expect(written.sort()).toEqual(edFiles().map((f) => f.name).sort());
    const [g] = groupGuides(written.map((f) => ({ path: f, folder: `guides/${r.folder}`, content: readFileSync(join(guidesDir, r.folder, f), 'utf8') })));
    expect(r.key).toBe(g!.key);
  });

  it('Review Focus 3: hostile names stay inside the guide folder', async () => {
    const act1 = edFiles()[0]!.content;
    const r = await importGuide(
      [
        { name: '../../evil.build', content: act1 },
        { name: 'C:\\x\\evil2.build', content: act1 },
        { name: 'a/b.build', content: act1 },
      ],
      guidesDir,
    );
    expect(walk(root).sort()).toEqual(['data', 'data/guides', `data/guides/${r.folder}`, ...['b.build', 'evil.build', 'evil2.build'].map((f) => `data/guides/${r.folder}/${f}`)].sort());
  });

  it('Review Focus 5: importing twice keeps one copy', async () => {
    await importGuide(edFiles(), guidesDir);
    const r = await importGuide(edFiles(), guidesDir);
    expect(readdirSync(guidesDir)).toEqual([r.folder]);
    expect(readdirSync(join(guidesDir, r.folder))).toHaveLength(4);
  });

  it('bad files next to good ones are reported as skipped', async () => {
    const r = await importGuide([...edFiles(), { name: 'broken.build', content: '{oops' }], guidesDir);
    expect(r.stages).toBe(4);
    expect(r.skipped).toEqual(['broken.build']);
  });

  it('an oversize loose .build is passed on empty, so it is reported as skipped', async () => {
    const files = await collectBuildFiles(['/x/huge.build'], async () => Buffer.alloc(5 * 1024 * 1024 + 1, 32));
    expect(files).toEqual([{ name: 'huge.build', content: '' }]);
  });

  it('the imported copy wins over the same guide in the Build Planner', async () => {
    const bp = join(root, 'bp');
    mkdirSync(bp);
    for (const f of edFiles()) writeFileSync(join(bp, f.name), f.content);
    const edited = edFiles().map((f) => (f.name.startsWith('Act 1') ? { ...f, content: f.content.replace('"skills":[', '"skills":[{"id":"Metadata/Items/Gems/SkillGemSpark"},') } : f));
    const r = await importGuide(edited, join(root, 'ud', 'guides'));
    const [g] = groupGuides(await readGuideFiles(guideRoots(bp, join(root, 'ud'))));
    expect(g!.key).toBe(r.key);
    expect(g!.stages[0]!.skills[0]!.id).toBe('SkillGemSpark');
  });

  it('only invalid files → no valid .build files, nothing written', async () => {
    await expect(importGuide([{ name: 'bad.build', content: '{oops' }, { name: 'empty.build', content: '' }], guidesDir)).rejects.toThrow('no valid .build files');
    expect(() => readdirSync(guidesDir)).toThrow();
  });
});

const plantsFiles = () => readdirSync(fxPath('plants')).map((f) => ({ name: f, content: readFileSync(join(fxPath('plants'), f), 'utf8') }));

describe('removeImportedGuide / importedGuideKeys', () => {
  it('removes only that imported guide; other imports and the Build Planner folder stay', async () => {
    const ed = await importGuide(edFiles(), guidesDir);
    const plants = await importGuide(plantsFiles(), guidesDir);
    const planner = join(root, 'planner', 'ed');
    mkdirSync(planner, { recursive: true });
    for (const f of edFiles()) writeFileSync(join(planner, f.name), f.content);
    expect(await importedGuideKeys(guidesDir)).toEqual(new Set([ed.key, plants.key]));

    expect(await removeImportedGuide(ed.key, guidesDir)).toBe(true);
    expect(walk(guidesDir).filter((p) => !p.includes('/'))).toEqual([plants.folder]);
    expect(readdirSync(planner).length).toBe(edFiles().length);
    expect(await importedGuideKeys(guidesDir)).toEqual(new Set([plants.key]));
  });

  it('a loose .build straight in guides/ never takes the whole folder with it', async () => {
    const plants = await importGuide(plantsFiles(), guidesDir);
    const [loose] = edFiles();
    writeFileSync(join(guidesDir, loose!.name), loose!.content);
    const keys = [...(await importedGuideKeys(guidesDir))].filter((k) => k !== plants.key);
    for (const k of keys) await removeImportedGuide(k, guidesDir);
    expect(walk(guidesDir)).toContain(plants.folder);
  });

  it('an unknown key or a missing folder removes nothing', async () => {
    await importGuide(edFiles(), guidesDir);
    const before = walk(guidesDir);
    expect(await removeImportedGuide('nope#nope', guidesDir)).toBe(false);
    expect(walk(guidesDir)).toEqual(before);
    expect(await removeImportedGuide('x', join(root, 'missing'))).toBe(false);
    expect(await importedGuideKeys(join(root, 'missing'))).toEqual(new Set());
  });
});
