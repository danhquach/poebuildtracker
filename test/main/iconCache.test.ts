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

  it("makes the tree's pictures from the art list: frames cut out, icons round", async () => {
    const none = { Ascendancy: null, NodeFrameArt: null };
    const graph = new Uint8Array(14 + 17 + 4 + 16);
    const v = new DataView(graph.buffer);
    graph.set([3, 0, 1, 1]); // version 3, one orbit; no class starts
    v.setInt32(8, 1, true); // one group, at 0, 0
    v.setInt32(29, 1, true); // one node
    v.setInt32(33, 1, true);
    const list = '"UI/F" "Art/F.dds" 0 0 99 49';
    await makeInstall(game, install({
      'Data/Balance/PassiveSkills.datc64': makeDat(schema.tables.PassiveSkills, [{ ...none, Id: 'spells1', PassiveSkillGraphId: 1, Name: 'Spell Damage', Icon_DDSFile: 'Art/I.dds' }]),
      'Data/Balance/PassiveSkillTrees.datc64': makeDat(schema.tables.PassiveSkillTrees, [{ Id: 'Default', PassiveSkillGraph: 'G' }]),
      'Data/Balance/PassiveSkillTreeUIArt.datc64': makeDat(schema.tables.PassiveSkillTreeUIArt, [{ Id: 'Character' }]),
      'Data/Balance/PassiveSkillTreeNodeFrameArt.datc64': makeDat(schema.tables.PassiveSkillTreeNodeFrameArt, [{ Id: 'F', Normal: 'UI/F', CanAllocate: 'UI/F', Active: 'UI/F' }]),
      'Data/Balance/Ascendancy.datc64': makeDat(schema.tables.Ascendancy, []),
      'Art/UIImages1.txt': new Uint8Array(Uint16Array.from(list, (c) => c.charCodeAt(0)).buffer),
      'G.psg': graph.subarray(0, 49),
      'Art/F.dds': BIG,
      'Art/I.dds': makeDds(4, 4, new Array(16).fill(0), { fourCC: 'DXT5' }),
    }));
    const cache = await openIconCache(root, game, open);
    const { files, nodes } = await cache.treeArt();
    expect([files.map((f) => f.dds), nodes]).toEqual([['Art/I.dds', 'Art/F.dds'], { spells1: [0, 0] }]);
    const bytes = await readFile((await cache.treePng(1))!);
    const png = new DataView(bytes.buffer, bytes.byteOffset);
    expect([png.getUint32(16), png.getUint32(20)]).toEqual([100, 50]);
    // Damaged or unknown: nothing, and the others still work.
    expect([await cache.treePng(0), await cache.treePng(7)]).toEqual([undefined, undefined]);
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
