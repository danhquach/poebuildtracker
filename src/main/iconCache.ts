import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { decodeDds } from './dds';
import { openGameFiles, type GameFiles } from './gameFiles';
import type { PassiveTree } from '../core/passives';
import type { TreeMap } from '../core/treeMap';
import { readIconIndex, type IconIndex } from './iconPaths';
import { readPassiveTree, readTreeMap } from './passiveTree';
import { encodePng, fitWithin, flaskIcon } from './png';

/** Longest side of a cached icon: twice the largest size the window shows, for high-DPI screens. */
export const ICON_PX = 64;

export interface IconCache {
  /** Icon paths for this game version (read from the cache, or built from the game tables once). */
  index(): Promise<IconIndex>;
  /** The game's passives for this game version, cached the same way. */
  passives(): Promise<PassiveTree>;
  /** Where each passive sits on the tree, cached the same way. */
  treeMap(): Promise<TreeMap>;
  /** A cached PNG for an in-game .dds path, made on first use; undefined when it can't be made. */
  png(ddsPath: string): Promise<string | undefined>;
}

/** Changes whenever a patch rewrites the game's file index. */
export async function gameVersionKey(gameDir: string): Promise<string> {
  const s = await stat(join(gameDir, 'Bundles2', '_.index.bin'));
  return `${s.size}-${Math.floor(s.mtimeMs)}`;
}

/** `Art/2DItems/Gems/Arc.dds` → `art@2ditems@gems@arc.png` (the game's paths are case-insensitive). */
export function pngName(ddsPath: string): string {
  return ddsPath.toLowerCase().replace(/\.dds$/, '').split('/').map((s) => s.replace(/[^a-z0-9._-]/g, '_')).join('@') + '.png';
}

async function writeAtomic(path: string, data: Uint8Array | string): Promise<void> {
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, data);
  await rename(tmp, path);
}

/**
 * Icons cached under `<root>/<game version>/`; `root` should be a folder of its own. Older versions' folders are removed. The game files are only
 * opened when something isn't cached yet. Reads the game folder, never writes to it.
 */
export async function openIconCache(root: string, gameDir: string, open: (dir: string) => Promise<GameFiles> = openGameFiles): Promise<IconCache> {
  const key = await gameVersionKey(gameDir);
  const dir = join(root, key);
  await mkdir(dir, { recursive: true });
  // Only folders named like a version key, so a wrong root can never lose other files.
  for (const old of await readdir(root)) {
    if (old !== key && /^\d+-\d+$/.test(old)) await rm(join(root, old), { recursive: true, force: true });
  }

  let game: Promise<GameFiles> | undefined;
  const files = () => (game ??= open(gameDir));
  /** Reads `name` from the cache, or makes it from the game files and caches it. A failure is tried again on the next call. */
  function cached<T>(name: string, make: (g: GameFiles) => Promise<T>): () => Promise<T> {
    let value: Promise<T> | undefined;
    return () => (value ??= (async () => {
      const file = join(dir, name);
      try {
        return JSON.parse(await readFile(file, 'utf8')) as T;
      } catch {
        const built = await make(await files());
        await writeAtomic(file, JSON.stringify(built));
        return built;
      }
    })().catch((err: unknown) => { value = undefined; throw err; }));
  }
  const pending = new Map<string, Promise<string | undefined>>();

  async function readDds(path: string): Promise<Uint8Array> {
    const g = await files();
    let bytes = await g.read(path);
    // A few art files are a "*Art/…" pointer to another file.
    if (bytes?.[0] === 0x2a) bytes = await g.read(new TextDecoder().decode(bytes.subarray(1)).replace(/\0+$/, '').trim());
    if (!bytes) throw new Error(`${path} not in the game files`);
    return bytes;
  }

  async function makePng(ddsPath: string): Promise<string | undefined> {
    const out = join(dir, pngName(ddsPath));
    try {
      await stat(out);
      return out;
    } catch {
      // not cached yet
    }
    try {
      let img = decodeDds(await readDds(ddsPath));
      if (/\/flasks\//i.test(ddsPath)) img = flaskIcon(img);
      await writeAtomic(out, encodePng(fitWithin(img, ICON_PX)));
      return out;
    } catch {
      return undefined;
    }
  }

  return {
    index: cached('index.json', readIconIndex),
    passives: cached('passives.json', readPassiveTree),
    treeMap: cached('tree-map.json', readTreeMap),
    png(ddsPath) {
      let p = pending.get(ddsPath);
      if (!p) pending.set(ddsPath, (p = makePng(ddsPath)));
      return p;
    },
  };
}
