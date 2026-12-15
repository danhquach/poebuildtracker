import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gameDirFromLog, openGameFiles } from '../../src/main/gameFiles';
import { makeInstall } from './fakeInstall';

function filled(size: number, seed: number): Uint8Array {
  return Uint8Array.from({ length: size }, (_, i) => (i * 31 + seed) & 0xff);
}

describe('openGameFiles', () => {
  let dir: string;
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'pbt-game-')); });
  afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

  // 300 KB + 100 KB: the second file starts in chunk 1, and the first crosses the chunk boundary.
  const first = filled(300_000, 1);
  const second = filled(100_000, 7);

  it('reads files by path, across chunk boundaries', async () => {
    await makeInstall(dir, { 'Art/2DItems/Test/First.dds': first, 'Data/Balance/Second.datc64': second });
    const game = await openGameFiles(dir);
    expect(await game.read('Art/2DItems/Test/First.dds')).toEqual(first);
    expect(await game.read('Data/Balance/Second.datc64')).toEqual(second);
  });

  it('matches paths in any case', async () => {
    await makeInstall(dir, { 'Art/2DItems/Test/First.dds': first });
    const game = await openGameFiles(dir);
    expect(await game.read('art/2ditems/TEST/first.DDS')).toEqual(first);
  });

  it('returns null for a path the index does not list', async () => {
    await makeInstall(dir, { 'Art/2DItems/Test/First.dds': first });
    const game = await openGameFiles(dir);
    expect(await game.read('Art/2DItems/Test/Missing.dds')).toBeNull();
  });

  it('rejects when there is no Bundles2 folder', async () => {
    await expect(openGameFiles(dir)).rejects.toThrow();
  });

  it('rejects a file whose data bundle cannot be decoded', async () => {
    await makeInstall(dir, { 'Art/2DItems/Test/First.dds': first }, { corruptData: true });
    const game = await openGameFiles(dir);
    await expect(game.read('Art/2DItems/Test/First.dds')).rejects.toThrow('Failed to decode');
  });

  it('reads each bundle from disk once while it stays cached', async () => {
    await makeInstall(dir, { 'A/One.dds': first, 'A/Two.dds': second });
    const reads: string[] = [];
    const { readFile } = await import('node:fs/promises');
    const game = await openGameFiles(dir, (p) => { reads.push(p); return readFile(p); });
    await game.read('A/One.dds');
    await game.read('A/Two.dds');
    expect(reads.filter((p) => p.endsWith('Pack_0.bundle.bin'))).toHaveLength(1);
  });
});

describe('gameDirFromLog', () => {
  it('is two folders up from Client.txt', () => {
    expect(gameDirFromLog('D:\\SteamLibrary\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt'))
      .toBe('D:\\SteamLibrary\\steamapps\\common\\Path of Exile 2');
  });
});
