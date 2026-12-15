import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import schema from '../../src/main/datSchema.json';
import { openGameFiles } from '../../src/main/gameFiles';
import { gemIconPath, itemIconPath, readIconIndex, type IconIndex } from '../../src/main/iconPaths';
import { makeDat, makeInstall } from './fakeInstall';

// Made-up rows laid out with the bundled PoE2 schema, so a schema update that breaks the lookup fails here.
const art = [
  'Art/2DItems/Test/BoltSkillGem.dds', // 0
  'Art/2DItems/Test/Basetypes/TestVest.dds', // 1
  'Art/2DItems/Test/Uniques/TestVestUnique.dds', // 2
  'Art/2DItems/Test/Uniques/Testbrand.dds', // 3
  'Art/2DItems/Test/Uniques/TestbrandAlt.dds', // 4
  'Art/2DItems/Test/SupportGem.dds', // 5
  '', // 6: no art
];

function tables(overrides: { baseColumns?: typeof schema.tables.BaseItemTypes } = {}): Record<string, Uint8Array> {
  return {
    'Data/Balance/BaseItemTypes.datc64': makeDat(overrides.baseColumns ?? schema.tables.BaseItemTypes, [
      { Id: 'Metadata/Items/Gems/SkillGemTestBolt', Name: 'Test Bolt', ItemVisualIdentity: 0 },
      { Id: 'Metadata/Items/Gem/SupportGemTestAid', Name: 'Test Aid', ItemVisualIdentity: 5 },
      { Id: 'Metadata/Items/Armours/TestVestUniqueCopy', Name: 'Test Vest', ItemVisualIdentity: 2 },
      { Id: 'Metadata/Items/Armours/TestVest', Name: 'Test Vest', ItemVisualIdentity: 1 },
      { Id: 'Metadata/Items/Armours/TestNoArt', Name: 'Test Plain', ItemVisualIdentity: null },
      { Id: 'Metadata/Items/Armours/TestEmptyArt', Name: 'Test Empty', ItemVisualIdentity: 6 },
    ]),
    'Data/Balance/ItemVisualIdentity.datc64': makeDat(schema.tables.ItemVisualIdentity, art.map((DDSFile, i) => ({ Id: `Test${i}`, DDSFile }))),
    'Data/Balance/UniqueStashLayout.datc64': makeDat(schema.tables.UniqueStashLayout, [
      { WordsKey: 0, ItemVisualIdentityKey: 4, IsAlternateArt: true },
      { WordsKey: 0, ItemVisualIdentityKey: 3, IsAlternateArt: false },
      { WordsKey: null, ItemVisualIdentityKey: 2, IsAlternateArt: false },
    ]),
    'Data/Balance/Words.datc64': makeDat(schema.tables.Words, [{ Text: 'Testbrand' }]),
  };
}

describe('readIconIndex', () => {
  let dir: string;
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'pbt-icons-')); });
  afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

  async function index(files = tables()): Promise<IconIndex> {
    await makeInstall(dir, files);
    return readIconIndex(await openGameFiles(dir));
  }

  it('maps gems by id, whichever Gem/ or Gems/ folder the id uses', async () => {
    const idx = await index();
    expect(gemIconPath(idx, 'Metadata/Items/Gems/SkillGemTestBolt')).toBe(art[0]);
    expect(gemIconPath(idx, 'Metadata/Items/Gem/SkillGemTestBolt')).toBe(art[0]);
    expect(gemIconPath(idx, 'SupportGemTestAid')).toBe(art[5]);
    expect(gemIconPath(idx, 'SkillGemUnknown')).toBeUndefined();
  });

  it('maps base types by name, preferring the Basetypes art over a unique-art copy', async () => {
    const idx = await index();
    expect(itemIconPath(idx, 'Test Vest')).toBe(art[1]);
    expect(idx.bases).not.toHaveProperty('Test Plain');
    expect(idx.bases).not.toHaveProperty('Test Empty');
    expect(idx.bases).not.toHaveProperty('Test Bolt');
  });

  it('maps uniques by name, skipping alternate art', async () => {
    const idx = await index();
    expect(itemIconPath(idx, 'Test Vest', 'Testbrand')).toBe(art[3]);
    expect(Object.keys(idx.uniques)).toEqual(['Testbrand']);
  });

  it("finds a magic item's base type inside its name", async () => {
    const idx = await index();
    expect(itemIconPath(idx, 'Shiny Test Vest of the Test')).toBe(art[1]);
    expect(itemIconPath(idx, 'Nothing Known Here')).toBeUndefined();
  });

  it('falls back to the base for an unknown unique, and to nothing for unknown names', async () => {
    const idx = await index();
    expect(itemIconPath(idx, 'Test Vest', 'Not A Unique')).toBe(art[1]);
    expect(itemIconPath(idx, 'Not A Base')).toBeUndefined();
    expect(itemIconPath(idx, undefined)).toBeUndefined();
    expect(itemIconPath(idx, 'constructor', '__proto__')).toBeUndefined();
    expect(gemIconPath(idx, 'toString')).toBeUndefined();
  });

  it('rejects when a table is missing', async () => {
    const files = tables();
    delete files['Data/Balance/Words.datc64'];
    await expect(index(files)).rejects.toThrow(/Words not found/);
  });

  it('rejects when a patch changed a table layout', async () => {
    const files = tables({ baseColumns: [...schema.tables.BaseItemTypes, { name: 'NewColumn', type: 'i32' }] });
    await expect(index(files)).rejects.toThrow(/BaseItemTypes: rows are \d+ bytes, schema says \d+/);
  });

  it('is plain JSON, so it survives a cache round trip', async () => {
    const idx = await index();
    expect(JSON.parse(JSON.stringify(idx))).toEqual(idx);
  });
});
