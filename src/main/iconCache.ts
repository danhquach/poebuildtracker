import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { decodeDds, type Rgba } from './dds';
import { openGameFiles, type GameFiles } from './gameFiles';
import type { PassiveTree } from '../core/passives';
import type { TreeMap } from '../core/treeMap';
import { readIconIndex, type IconIndex } from './iconPaths';
import { readPassiveTree, readTreeArt, readTreeMap, type TreeArtFiles } from './passiveTree';
import { crop, disc, encodePng, fitWithin, flaskIcon } from './png';

/** Longest side of a cached icon: twice the largest size the window shows, for high-DPI screens. */
export const ICON_PX = 64;
/** The same for the passive tree's pictures, which the map can zoom in on. */
export const TREE_PX = 256;

export interface IconCache {
  /** Icon paths for this game version (read from the cache, or built from the game tables once). */
  index(): Promise<IconIndex>;
  /** The game's passives for this game version, cached the same way. */
  passives(): Promise<PassiveTree>;
  /** Where each passive sits on the tree, cached the same way. */
  treeMap(): Promise<TreeMap>;
  /** Which pictures the tree is drawn with, cached the same way. */
  treeArt(): Promise<TreeArtFiles>;
  /** A cached PNG of one of those pictures, by its number; undefined when it can't be made. */
  treePng(picture: number): Promise<string | undefined>;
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

  async function makePng(ddsPath: string, name: string, prepare: (img: Rgba) => Rgba): Promise<string | undefined> {
    const out = join(dir, name);
    try {
      await stat(out);
      return out;
    } catch {
      // not cached yet
    }
    try {
      await writeAtomic(out, encodePng(prepare(decodeDds(await readDds(ddsPath)))));
      return out;
    } catch {
      return undefined;
    }
  }

  /** Makes each PNG once, also when it is asked for twice at the same time. */
  function png(ddsPath: string, name: string, prepare: (img: Rgba) => Rgba): Promise<string | undefined> {
    let p = pending.get(name);
    if (!p) pending.set(name, (p = makePng(ddsPath, name, prepare)));
    return p;
  }
  const treeArt = cached('tree-art.json', readTreeArt);

  return {
    index: cached('index.json', readIconIndex),
    passives: cached('passives.json', readPassiveTree),
    treeMap: cached('tree-map.json', readTreeMap),
    treeArt,
    async treePng(picture) {
      const art = (await treeArt()).files[picture];
      return art && png(art.dds, `tree@${pngName(art.dds)}`, (img) => fitWithin(art.box ? crop(img, art.box) : disc(img), TREE_PX));
    },
    png: (ddsPath) => png(ddsPath, pngName(ddsPath), (img) => fitWithin(/\/flasks\//i.test(ddsPath) ? flaskIcon(img) : img, ICON_PX)),
  };
}
