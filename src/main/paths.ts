import { join, win32 } from 'node:path';

/** File access, injectable so tests can fake a Windows disk. */
export interface Fs {
  exists(p: string): Promise<boolean>;
  read(p: string): Promise<string>;
}

const GAME_LOG = ['steamapps', 'common', 'Path of Exile 2', 'logs', 'Client.txt'];
export const STANDALONE_LOG = 'C:\\Program Files (x86)\\Grinding Gear Games\\Path of Exile 2\\logs\\Client.txt';

/** `reg query HKCU\\Software\\Valve\\Steam /v SteamPath` output → the path, or undefined. */
export function parseRegQuery(out: string): string | undefined {
  return /^\s*SteamPath\s+REG_\w*SZ\s+(.+?)\s*$/m.exec(out)?.[1];
}

/** The library folders listed in Steam's `libraryfolders.vdf` (`"path"  "D:\\\\STEAM"`). */
export function parseLibraryFolders(vdf: string): string[] {
  return [...vdf.matchAll(/"path"\s+"((?:[^"\\]|\\.)*)"/gi)].map((m) => m[1]!.replace(/\\(.)/g, '$1'));
}

/** Steam libraries (from the registry's Steam path) first, then the standalone install. */
export async function discoverClientLog(fs: Fs, steamPath: string | undefined): Promise<string | undefined> {
  const candidates: string[] = [];
  if (steamPath) {
    const libs = [steamPath];
    const vdf = win32.join(steamPath, 'steamapps', 'libraryfolders.vdf');
    try {
      if (await fs.exists(vdf)) libs.unshift(...parseLibraryFolders(await fs.read(vdf)));
    } catch {
      // An unreadable vdf leaves the Steam folder itself as the only library.
    }
    for (const lib of libs) candidates.push(win32.join(lib, ...GAME_LOG));
  }
  candidates.push(STANDALONE_LOG);
  for (const c of new Set(candidates)) if (await fs.exists(c)) return c;
  return undefined;
}

/** The install folder from the Client.txt path (`<game>\\logs\\Client.txt`). */
export function gameDirFromLog(logPath: string): string {
  return win32.dirname(win32.dirname(logPath));
}

/** `documentsDir` comes from Windows' known Documents folder, so a OneDrive-redirected one works. */
export function buildPlannerDir(documentsDir: string): string {
  return join(documentsDir, 'My Games', 'Path of Exile 2', 'BuildPlanner');
}
