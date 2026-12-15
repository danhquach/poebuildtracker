import { describe, expect, it } from 'vitest';
import { readDat, type DatColumn } from '../../src/main/datTable';
import { makeDat } from './fakeInstall';

const COLUMNS: DatColumn[] = [
  { name: 'Id', type: 'string' },
  { name: 'Count', type: 'i32' },
  { name: 'Tags', type: 'foreignrow', array: true },
  { name: 'Range', type: 'i32', interval: true },
  { name: 'Link', type: 'foreignrow' },
  { name: null, type: 'bool' },
  { name: 'Hidden', type: 'bool' },
  { name: 'Name', type: 'string' },
];

describe('readDat', () => {
  const bytes = makeDat(COLUMNS, [
    { Id: 'Metadata/Test/One', Link: 3, Hidden: false, Name: 'Tëst Ône' },
    { Id: 'Metadata/Test/Two', Link: null, Hidden: true, Name: '' },
  ]);

  it('reads strings, foreign keys and bools by column name', () => {
    const t = readDat('Words', bytes, COLUMNS);
    expect(t.rowCount).toBe(2);
    expect(t.strings('Id')).toEqual(['Metadata/Test/One', 'Metadata/Test/Two']);
    expect(t.strings('Name')).toEqual(['Tëst Ône', '']);
    expect(t.keys('Link')).toEqual([3, null]);
    expect(t.bools('Hidden')).toEqual([false, true]);
  });

  it('rejects a table whose rows differ from the schema (game patch)', () => {
    expect(() => readDat('Words', bytes, COLUMNS.slice(0, -1))).toThrow(/schema says/);
  });

  it('rejects an unknown column or one of another type', () => {
    const t = readDat('Words', bytes, COLUMNS);
    expect(() => t.strings('Nope')).toThrow(/no string column Nope/);
    expect(() => t.strings('Link')).toThrow();
    expect(() => t.keys('Tags')).toThrow();
  });

  it('rejects bytes that are not a table', () => {
    expect(() => readDat('Words', new Uint8Array(32), COLUMNS)).toThrow(/not a \.datc64/);
    expect(() => readDat('Words', new Uint8Array(4), COLUMNS)).toThrow(/not a \.datc64/);
  });

  it('reads an empty table', () => {
    const t = readDat('Words', makeDat(COLUMNS, []), COLUMNS);
    expect(t.rowCount).toBe(0);
    expect(t.strings('Id')).toEqual([]);
  });
});
