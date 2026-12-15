import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ico = readFileSync(fileURLToPath(new URL('../../build/icon.ico', import.meta.url)));

describe('build/icon.ico', () => {
  it('is an icon file with 16 to 256 px PNG images, each where its entry says', () => {
    expect(ico.readUInt16LE(2)).toBe(1);
    const n = ico.readUInt16LE(4);
    const sizes: number[] = [];
    for (let i = 0; i < n; i++) {
      const e = 6 + i * 16;
      sizes.push(ico.readUInt8(e) || 256);
      const len = ico.readUInt32LE(e + 8);
      const off = ico.readUInt32LE(e + 12);
      expect(ico.subarray(off, off + 8).toString('latin1')).toBe('\x89PNG\r\n\x1a\n');
      expect(off + len).toBeLessThanOrEqual(ico.length);
      expect(ico.readUInt32BE(off + 16)).toBe(sizes[i]);
    }
    expect(sizes).toEqual([16, 24, 32, 48, 64, 128, 256]);
  });
});
