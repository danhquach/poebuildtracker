import { FileLoader, type BundleLoader } from 'pathofexile-dat/bundles.js';
import { readFile } from 'node:fs/promises';
import { join, win32 } from 'node:path';

/** Read-only access to the files packed in the game's Bundles2 folder. */
export interface GameFiles {
  /** A file's bytes by its in-game path (any case), or null when the index doesn't list it. */
  read(path: string): Promise<Uint8Array | null>;
}

/** Bundles are re-read from disk, so keep the last few: icons in one folder share a bundle. */
const CACHED_BUNDLES = 4;

/** The install folder from the Client.txt path (`<game>\\logs\\Client.txt`). */
export function gameDirFromLog(logPath: string): string {
  return win32.dirname(win32.dirname(logPath));
}

/** Opens `<gameDir>/Bundles2/_.index.bin`. Rejects when it is missing or can't be decoded. Never writes. */
export async function openGameFiles(gameDir: string, read: (p: string) => Promise<Uint8Array> = readFile): Promise<GameFiles> {
  const cache = new Map<string, Promise<Uint8Array>>();
  const bundles: BundleLoader = {
    fetchFile(name) {
      let bin = cache.get(name);
      if (bin) cache.delete(name);
      else bin = read(join(gameDir, 'Bundles2', name));
      cache.set(name, bin);
      while (cache.size > CACHED_BUNDLES) cache.delete(cache.keys().next().value!);
      bin.catch(() => cache.delete(name));
      return bin;
    },
  };
  const loader = await FileLoader.create(bundles);
  return { read: (path) => loader.tryGetFileContents(path) };
}
