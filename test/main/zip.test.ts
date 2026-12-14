import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ZipError, readZip } from '../../src/main/zip';

const fx = (f: string) => readFileSync(new URL(`../fixtures/${f}`, import.meta.url));
const ed = fx('guide-zip/ed-contagion.zip');

describe('readZip', () => {
  it('reads the deflated .build files byte-for-byte, keeping their paths', () => {
    const builds = readZip(ed).filter((e) => e.name.endsWith('.build'));
    expect(builds).toHaveLength(4);
    for (const f of readdirSync(new URL('../fixtures/ed-contagion', import.meta.url))) {
      const e = builds.find((b) => b.name === `ed-contagion/${f}`);
      expect(e, f).toBeDefined();
      expect(e!.data.equals(fx(`ed-contagion/${f}`))).toBe(true);
    }
  });

  it('stored entries are read; folder entries are skipped', () => {
    const names = readZip(fx('guide-zip/junk.zip')).map((e) => e.name);
    expect(names.sort()).toEqual(['readme.txt', 'stored.build']);
  });

  it('caps: oversize entries skipped, entry count limited', () => {
    expect(readZip(ed, { maxEntryBytes: 10 })).toEqual([]);
    expect(readZip(ed, { maxEntries: 2 }).length).toBeLessThanOrEqual(2);
  });

  it('a total output cap bounds what a zip bomb can expand to', () => {
    const out = readZip(ed, { maxTotalBytes: 5000 });
    expect(out.reduce((n, e) => n + e.data.length, 0)).toBeLessThanOrEqual(5000);
    expect(out.length).toBeLessThan(4);
  });

  it('Review Focus 2: not a zip, or a cut-off zip → ZipError', () => {
    expect(() => readZip(Buffer.from('not a zip'))).toThrow(ZipError);
    expect(() => readZip(ed.subarray(0, 100))).toThrow(ZipError);
    expect(() => readZip(Buffer.alloc(0))).toThrow(ZipError);
  });
});
