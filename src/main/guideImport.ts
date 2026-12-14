import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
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
      if (buf.length <= MAX_BUILD_FILE) out.push({ name: baseName(p), content: buf.toString('utf8') });
    }
  }
  return out;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'guide';

/** Copies one guide (the one with the most stages) into `guidesDir/<slug>/`, replacing an earlier copy.
 *  `key` is the guide's key when loaded from disk with folder `guides/<slug>`. */
export async function importGuide(files: { name: string; content: string }[], guidesDir: string): Promise<{ key: string; folder: string; stages: number }> {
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
  const key = guide.key === 'imported' ? `guides/${folder}` : guide.key;
  return { key, folder, stages: guide.stages.length };
}
