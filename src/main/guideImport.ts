import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { groupGuides } from '../core/buildGuide';
import { ZipError, readZip } from './zip';

const MAX_BUILD_FILE = 5 * 1024 * 1024;
const MAX_ZIP = 50 * 1024 * 1024;

/** The last path segment, for both separators: a zip entry or a pasted name never picks the folder. */
const baseName = (p: string) => p.slice(Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) + 1);

/** `.zip` paths are opened and their `.build` entries taken; `.build` paths are read as they are. */
export async function collectBuildFiles(paths: string[], read: (p: string) => Promise<Buffer>): Promise<{ name: string; content: string }[]> {
  const out: { name: string; content: string }[] = [];
  for (const p of paths) {
    if (/\.zip$/i.test(p)) {
      const buf = await read(p);
      let entries: { name: string; data: Buffer }[];
      try {
        if (buf.length > MAX_ZIP) throw new ZipError();
        entries = readZip(buf, { maxEntryBytes: MAX_BUILD_FILE });
      } catch (e) {
        if (e instanceof ZipError) throw new Error(`${baseName(p)} is not a zip file`);
        throw e;
      }
      for (const e of entries) if (/\.build$/i.test(e.name)) out.push({ name: baseName(e.name), content: e.data.toString('utf8') });
    } else if (/\.build$/i.test(p)) {
      const buf = await read(p);
      // An oversize file is passed on empty, so the guide lists it as skipped.
      out.push({ name: baseName(p), content: buf.length <= MAX_BUILD_FILE ? buf.toString('utf8') : '' });
    }
  }
  return out;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'guide';

/** Copies one guide (the one with the most stages) into `guidesDir/<slug>/`, replacing an earlier copy.
 *  `key` is the guide's key when loaded from disk with folder `guides/<slug>`. */
export async function importGuide(files: { name: string; content: string }[], guidesDir: string): Promise<{ key: string; folder: string; stages: number; skipped: string[] }> {
  const named = files.map((f) => ({ ...f, name: baseName(f.name) })).filter((f) => f.name && f.name !== '.' && f.name !== '..');
  const guides = groupGuides(named.map((f) => ({ path: f.name, folder: 'imported', content: f.content })));
  const guide = guides.sort((a, b) => b.stages.length - a.stages.length)[0];
  if (!guide?.stages.length) throw new Error('no valid .build files');

  const folder = slug(guide.title);
  const dir = join(guidesDir, folder);
  const keep = new Set(guide.stages.map((s) => s.file));
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  for (const f of named) if (keep.has(f.name)) await writeFile(join(dir, f.name), f.content);
  // The key as the guide loads from disk (a link-less guide is keyed by its folder there).
  const [onDisk] = groupGuides(named.filter((f) => keep.has(f.name)).map((f) => ({ path: f.name, folder: `guides/${folder}`, content: f.content })));
  const key = onDisk?.key ?? guide.key;
  return { key, folder, stages: guide.stages.length, skipped: guide.skipped.map(baseName) };
}

/** Where guides are read from. The imported copy comes first, so it wins over the same guide in the Build Planner. */
export function guideRoots(buildPlanner: string, userData: string): { dir: string; prefix: string }[] {
  return [
    { dir: join(userData, 'guides'), prefix: 'guides/' },
    { dir: buildPlanner, prefix: '' },
  ];
}

/** Every `.build` under the roots; a missing root is skipped. Imported folders are named `guides/<folder>`. */
export async function readGuideFiles(roots: { dir: string; prefix: string }[]): Promise<{ path: string; folder: string; content: string }[]> {
  const files: { path: string; folder: string; content: string }[] = [];
  for (const { dir, prefix } of roots) {
    let names: string[];
    try {
      names = (await readdir(dir, { recursive: true })).filter((n) => /\.build$/i.test(n));
    } catch {
      continue;
    }
    for (const name of names) {
      const full = join(dir, name);
      const folder = prefix + dirname(name);
      try {
        // An oversized file is passed on empty, so it is listed as skipped rather than read.
        const content = (await stat(full)).size > MAX_BUILD_FILE ? '' : await readFile(full, 'utf8');
        files.push({ path: prefix + name, folder, content });
      } catch {
        files.push({ path: prefix + name, folder, content: '' });
      }
    }
  }
  return files;
}

/** Each imported guide folder with the key it loads under. */
async function importedFolders(guidesDir: string): Promise<{ folder: string; key: string }[]> {
  const files = await readGuideFiles([{ dir: guidesDir, prefix: 'guides/' }]);
  const out: { folder: string; key: string }[] = [];
  for (const folder of new Set(files.map((f) => f.folder))) {
    for (const g of groupGuides(files.filter((f) => f.folder === folder))) out.push({ folder, key: g.key });
  }
  return out;
}

/** Keys of the guides the user loaded (copies under `guidesDir`), for the Clear button. */
export async function importedGuideKeys(guidesDir: string): Promise<Set<string>> {
  return new Set((await importedFolders(guidesDir)).map((f) => f.key));
}

/** Deletes the imported copy of one guide. Only folders inside `guidesDir` are touched: never the Build Planner. */
export async function removeImportedGuide(key: string, guidesDir: string): Promise<boolean> {
  const hits = (await importedFolders(guidesDir)).filter((f) => f.key === key);
  for (const { folder } of hits) {
    const name = folder.slice('guides/'.length);
    // Only a direct subfolder of guidesDir: never guidesDir itself ('.'), a parent, or a nested path.
    const target = join(guidesDir, name);
    if (!name || name === '.' || name.includes('..') || /[\\/]/.test(name) || dirname(target) !== join(guidesDir) || basename(target) !== name) continue;
    await rm(target, { recursive: true, force: true });
  }
  return hits.length > 0;
}
