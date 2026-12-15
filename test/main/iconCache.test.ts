import { mkdtemp, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import schema from '../../src/main/datSchema.json';
import { openGameFiles, type GameFiles } from '../../src/main/gameFiles';
import { gemIconPath } from '../../src/main/iconPaths';
import { openIconCache, pngName } from '../../src/main/iconCache';
import { makeDat, makeDds, makeInstall } from './fakeInstall';

const GEM_ART = 'Art/2DItems/Test/BoltSkillGem.dds';
const BIG = makeDds(128, 64, new Array(128 * 64 * 4).fill(200));

function install(extra: Record<string, Uint8Array> = {}): Record<string, Uint8Array> {
  return {
    'Data/Balance/BaseItemTypes.datc64': makeDat(schema.tables.BaseItemTypes, [{ Id: 'Metadata/Items/Gems/SkillGemTestBolt', Name: 'Test Bolt', ItemVisualIdentity: 0 }]),
    'Data/Balance/ItemVisualIdentity.datc64': makeDat(schema.tables.ItemVisualIdentity, [{ Id: 'Test0', DDSFile: GEM_ART }]),
    'Data/Balance/UniqueStashLayout.datc64': makeDat(schema.tables.UniqueStashLayout, []),
    'Data/Balance/Words.datc64': makeDat(schema.tables.Words, []),
    [GEM_ART]: BIG,
    ...extra,
  };
}

describe('openIconCache', () => {
  let game: string;
  let root: string;
  let opens: number;
  const open = (dir: string): Promise<GameFiles> => { opens++; return openGameFiles(dir); };

  beforeEach(async () => {
    game = await mkdtemp(join(tmpdir(), 'pbt-game-'));
    root = await mkdtemp(join(tmpdir(), 'pbt-icons-'));
    opens = 0;
  });
  afterEach(async () => {
    await rm(game, { recursive: true, force: true });
    await rm(root, { recursive: true, force: true });
  });

  it('builds the index once, then reads it from the cache without opening the game files', async () => {
    await makeInstall(game, install());
    const first = await (await openIconCache(root, game, open)).index();
    expect(gemIconPath(first, 'SkillGemTestBolt')).toBe(GEM_ART);
    expect(opens).toBe(1);
    const again = await (await openIconCache(root, game, open)).index();
    expect(again).toEqual(first);
    expect(opens).toBe(1);
  });

  it('makes a PNG that fits 64 px on first use and serves it from the cache after', async () => {
    await makeInstall(game, install());
    const png = await (await openIconCache(root, game, open)).png(GEM_ART);
    expect(png).toMatch(/art@2ditems@test@boltskillgem\.png$/);
    const bytes = await readFile(png!);
    const v = new DataView(bytes.buffer, bytes.byteOffset);
    expect([v.getUint32(16), v.getUint32(20)]).toEqual([64, 32]);
    expect(await (await openIconCache(root, game, open)).png(GEM_ART)).toBe(png);
    expect(opens).toBe(1);
  });

  it('makes each PNG once when it is asked for twice at the same time', async () => {
    await makeInstall(game, install());
    let reads = 0;
    const cache = await openIconCache(root, game, async (dir) => {
      const g = await openGameFiles(dir);
      return { read: (p) => { reads++; return g.read(p); } };
    });
    const [a, b] = await Promise.all([cache.png(GEM_ART), cache.png(GEM_ART)]);
    expect(a).toBe(b);
    expect(reads).toBe(1);
  });

  it('starts a new cache folder after a patch and removes the old one', async () => {
    await makeInstall(game, install());
    await (await openIconCache(root, game, open)).index();
    const [before] = await readdir(root);
    const index = join(game, 'Bundles2', '_.index.bin');
    await writeFile(index, Buffer.concat([await readFile(index), Buffer.alloc(0)]));
    await utimes(index, new Date(), new Date(Date.now() + 60_000));
    await (await openIconCache(root, game, open)).index();
    const after = await readdir(root);
    expect(after).toHaveLength(1);
    expect(after[0]).not.toBe(before);
    expect(opens).toBe(2);
  });

  it('leaves anything in the root that is not a version folder', async () => {
    await makeInstall(game, install());
    await writeFile(join(root, 'settings.json'), '{}');
    await (await import('node:fs/promises')).mkdir(join(root, 'logs'));
    await (await openIconCache(root, game, open)).index();
    expect((await readdir(root)).sort()).toEqual(expect.arrayContaining(['logs', 'settings.json']));
  });

  it('follows a "*" pointer to another art file', async () => {
    await makeInstall(game, install({ 'Art/2DItems/Test/Pointer.dds': new TextEncoder().encode('*' + GEM_ART) }));
    expect(await (await openIconCache(root, game, open)).png('Art/2DItems/Test/Pointer.dds')).toBeDefined();
  });

  it('gives undefined for art it cannot read or decode, and writes nothing for it', async () => {
    const dxt = makeDds(4, 4, new Array(16).fill(0), { fourCC: 'DXT5' });
    await makeInstall(game, install({ 'Art/2DItems/Test/Compressed.dds': dxt }));
    const cache = await openIconCache(root, game, open);
    expect(await cache.png('Art/2DItems/Test/Compressed.dds')).toBeUndefined();
    expect(await cache.png('Art/2DItems/Test/Missing.dds')).toBeUndefined();
    const [dir] = await readdir(root);
    expect(await readdir(join(root, dir!))).toEqual([]);
  });

  it('rejects when there is no game install', async () => {
    await expect(openIconCache(root, game, open)).rejects.toThrow();
  });
});

describe('pngName', () => {
  it('flattens the path, lower case, to safe characters', () => {
    expect(pngName('Art/2DItems/Gems/New/Arc Skill+Gem.dds')).toBe('art@2ditems@gems@new@arc_skill_gem.png');
    expect(pngName('../../Evil/..\\x.dds')).toBe('..@..@evil@.._x.png');
  });
});
