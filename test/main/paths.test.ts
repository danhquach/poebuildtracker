import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STANDALONE_LOG, buildPlannerDir, discoverClientLog, gameDirFromLog, parseLibraryFolders, parseRegQuery, type Fs } from '../../src/main/paths';

const fakeFs = (files: Record<string, string>): Fs => ({
  exists: async (p) => p in files,
  read: async (p) => {
    if (!(p in files)) throw new Error('ENOENT');
    return files[p]!;
  },
});

const VDF = `"libraryfolders"
{
\t"0"
\t{
\t\t"path"\t\t"C:\\\\Program Files (x86)\\\\Steam"
\t\t"apps" { "228980" "1" }
\t}
\t"1"
\t{
\t\t"path"\t\t"D:\\\\STEAM"
\t\t"apps" { "2694490" "1" }
\t}
}`;
const STEAM = 'c:/program files (x86)/steam';
const VDF_PATH = 'c:\\program files (x86)\\steam\\steamapps\\libraryfolders.vdf';
const ON_D = 'D:\\STEAM\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt';

describe('discoverClientLog', () => {
  it('finds the game in a Steam library on another drive', async () => {
    expect(parseLibraryFolders(VDF)).toEqual(['C:\\Program Files (x86)\\Steam', 'D:\\STEAM']);
    expect(await discoverClientLog(fakeFs({ [VDF_PATH]: VDF, [ON_D]: '' }), STEAM)).toBe(ON_D);
  });

  it('falls back to the standalone install, then to none', async () => {
    expect(await discoverClientLog(fakeFs({ [VDF_PATH]: VDF, [STANDALONE_LOG]: '' }), STEAM)).toBe(STANDALONE_LOG);
    expect(await discoverClientLog(fakeFs({ [STANDALONE_LOG]: '' }), undefined)).toBe(STANDALONE_LOG);
    expect(await discoverClientLog(fakeFs({ [VDF_PATH]: VDF }), STEAM)).toBeUndefined();
    expect(await discoverClientLog(fakeFs({}), undefined)).toBeUndefined();
  });

  it('with no vdf, checks the Steam folder itself', async () => {
    const inSteam = 'c:\\program files (x86)\\steam\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt';
    expect(await discoverClientLog(fakeFs({ [inSteam]: '' }), STEAM)).toBe(inSteam);
  });

  it('reads the Steam path from reg query output', () => {
    const out = '\r\nHKEY_CURRENT_USER\\Software\\Valve\\Steam\r\n    SteamPath    REG_SZ    c:/program files (x86)/steam\r\n\r\n';
    expect(parseRegQuery(out)).toBe(STEAM);
    expect(parseRegQuery('ERROR: The system was unable to find the specified registry key or value.')).toBeUndefined();
  });
});

it('BuildPlanner sits under the given Documents folder', () => {
  expect(buildPlannerDir(join('X', 'OneDrive', 'Documents'))).toBe(join('X', 'OneDrive', 'Documents', 'My Games', 'Path of Exile 2', 'BuildPlanner'));
});

describe('gameDirFromLog', () => {
  it('is two folders up from Client.txt', () => {
    expect(gameDirFromLog('D:\\SteamLibrary\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt'))
      .toBe('D:\\SteamLibrary\\steamapps\\common\\Path of Exile 2');
  });
});
