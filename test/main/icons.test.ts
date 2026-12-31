import { describe, expect, it, vi } from 'vitest';
import type { IconCache } from '../../src/main/iconCache';
import type { IconIndex } from '../../src/main/iconPaths';
import { ICONS_LOADING, ICONS_OFF, Icons } from '../../src/main/icons';

const INDEX: IconIndex = {
  gems: { SkillGemTestBolt: 'Art/Test/Bolt.dds' },
  bases: { 'Test Vest': 'Art/Test/Vest.dds' },
  uniques: { Testbrand: 'Art/Test/Testbrand.dds' },
};

const MAP = { nodes: [], edges: [] };
const ART = { frames: [[0, 0, 0]] as [number, number, number][], nodes: { spells1: [0, 1] as [number, number] }, emblems: [], files: [{ dds: 'Art/Frame.dds' }, { dds: 'Art/Icon.dds' }] };
const TREE = { nodes: [{ id: 'spells1', num: 7, name: 'Spell Damage' }] };

function fakeCache(opts: { fail?: Set<string> } = {}) {
  const made: string[] = [];
  const cache: IconCache = {
    index: async () => INDEX,
    passives: async () => TREE,
    treeMap: async () => MAP,
    treeArt: async () => ART,
    treePng: async (n) => (ART.files[n] ? `/cache/v1/tree${n}.png` : undefined),
    png: async (dds) => {
      made.push(dds);
      return opts.fail?.has(dds) ? undefined : `/cache/v1/${dds.split('/').pop()!.toLowerCase().replace('.dds', '.png')}`;
    },
  };
  return { cache, made };
}

const settle = () => new Promise((r) => setTimeout(r, 80));

describe('Icons', () => {
  it('says it is loading, then gives URLs once each PNG is made, with one redraw for the batch', async () => {
    const { cache, made } = fakeCache();
    const changed = vi.fn();
    const icons = new Icons(async () => cache, changed);
    expect(icons.notice).toBe(ICONS_LOADING);
    await icons.ready;
    expect(icons.notice).toBeUndefined();
    expect(changed).toHaveBeenCalledTimes(1);

    expect(icons.gem('Metadata/Items/Gems/SkillGemTestBolt')).toBeUndefined();
    expect(icons.item('Test Vest')).toBeUndefined();
    await settle();
    expect(changed).toHaveBeenCalledTimes(2);
    expect(icons.gem('Metadata/Items/Gem/SkillGemTestBolt')).toBe('poe-icon://icons/bolt.png');
    expect(icons.item('Test Vest', 'Testbrand')).toBeUndefined(); // the unique's art is a new file
    await settle();
    expect(icons.item('Test Vest', 'Testbrand')).toBe('poe-icon://icons/testbrand.png');
    expect(made).toEqual(['Art/Test/Bolt.dds', 'Art/Test/Vest.dds', 'Art/Test/Testbrand.dds']);
  });

  it('serves only files it made, by name', async () => {
    const { cache } = fakeCache();
    const icons = new Icons(async () => cache, () => {});
    await icons.ready;
    icons.gem('SkillGemTestBolt');
    await settle();
    expect(icons.file('bolt.png')).toBe('/cache/v1/bolt.png');
    expect(icons.file('../settings.json')).toBeUndefined();
    expect(icons.file('vest.png')).toBeUndefined();
  });

  it('asks for a failed PNG once and leaves the name as text', async () => {
    const { cache, made } = fakeCache({ fail: new Set(['Art/Test/Vest.dds']) });
    const icons = new Icons(async () => cache, () => {});
    await icons.ready;
    icons.item('Test Vest');
    await settle();
    expect(icons.item('Test Vest')).toBeUndefined();
    expect(made).toEqual(['Art/Test/Vest.dds']);
  });

  it('gives nothing for unknown names', async () => {
    const { cache, made } = fakeCache();
    const icons = new Icons(async () => cache, () => {});
    await icons.ready;
    expect(icons.gem('SkillGemUnknown')).toBeUndefined();
    expect(icons.item(undefined)).toBeUndefined();
    expect(made).toEqual([]);
  });

  it('turns icons off with one notice when the game files cannot be read', async () => {
    const changed = vi.fn();
    const icons = new Icons(async () => { throw new Error('no game'); }, changed);
    await icons.ready;
    expect(icons.notice).toBe(ICONS_OFF);
    expect(icons.gem('SkillGemTestBolt')).toBeUndefined();
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('turns icons off when the index cannot be built (a patch changed a table)', async () => {
    const icons = new Icons(async () => ({ ...fakeCache().cache, index: async () => { throw new Error('schema'); } }), () => {});
    await icons.ready;
    expect(icons.notice).toBe(ICONS_OFF);
    expect(icons.passives).toBe(TREE);
    expect([icons.treeMap, icons.mapState]).toEqual([MAP, 'ready']);
  });

  it('keeps the icons when only the passives cannot be read', async () => {
    const icons = new Icons(async () => ({ ...fakeCache().cache, passives: async () => { throw new Error('schema'); } }), () => {});
    await icons.ready;
    expect(icons.notice).toBeUndefined();
    expect(icons.passives).toBeUndefined();
  });

  it('says when there will be no tree map', async () => {
    const noMap = new Icons(async () => ({ ...fakeCache().cache, treeMap: async () => { throw new Error('graph'); } }), () => {});
    expect(noMap.mapState).toBe('loading');
    await noMap.ready;
    expect([noMap.mapState, noMap.passives, noMap.notice]).toEqual(['failed', TREE, undefined]);
    const noGame = new Icons(async () => { throw new Error('no game'); }, () => {});
    await noGame.ready;
    expect(noGame.mapState).toBe('failed');
  });

  it("gives the window the tree's pictures by number, without their files", async () => {
    const icons = new Icons(async () => fakeCache().cache, () => {});
    const { files: _, ...art } = ART;
    expect(await icons.treeArt()).toEqual(art);
    expect(await icons.treePicture('1')).toBe('/cache/v1/tree1.png');
    for (const bad of ['2', '-1', '1.5', '', '../settings.json', '999999']) expect(await icons.treePicture(bad)).toBeUndefined();
  });

  it("keeps the tree's pictures when the item icons cannot be read, and the map when the pictures cannot", async () => {
    const noItems = new Icons(async () => ({ ...fakeCache().cache, index: async () => { throw new Error('schema'); } }), () => {});
    expect(await noItems.treeArt()).toBeDefined();
    const noArt = new Icons(async () => ({ ...fakeCache().cache, treeArt: async () => { throw new Error('schema'); }, treePng: async () => { throw new Error('schema'); } }), () => {});
    expect([await noArt.treeArt(), await noArt.treePicture('0'), noArt.mapState]).toEqual([undefined, undefined, 'ready']);
    const noGame = new Icons(async () => { throw new Error('no game'); }, () => {});
    expect(await noGame.treeArt()).toBeUndefined();
  });
});
