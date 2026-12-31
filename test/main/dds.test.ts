import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decodeDds } from '../../src/main/dds';
import { makeDds } from './fakeInstall';

const RGBA = [10, 20, 30, 255, 40, 50, 60, 128];

describe('decodeDds', () => {
  it('reads DX10 RGBA (the format the game uses)', () => {
    expect(decodeDds(makeDds(2, 1, RGBA))).toEqual({ width: 2, height: 1, data: Uint8Array.from(RGBA) });
    expect(decodeDds(makeDds(2, 1, RGBA, { dxgi: 29 })).data).toEqual(Uint8Array.from(RGBA));
  });

  it('swaps BGRA to RGBA', () => {
    expect(decodeDds(makeDds(1, 1, [30, 20, 10, 255], { dxgi: 87 })).data).toEqual(Uint8Array.from([10, 20, 30, 255]));
  });

  it('reads legacy uncompressed 32-bit headers in either channel order', () => {
    expect(decodeDds(makeDds(1, 1, [10, 20, 30, 255], { legacyMask: 0x000000ff })).data).toEqual(Uint8Array.from([10, 20, 30, 255]));
    expect(decodeDds(makeDds(1, 1, [30, 20, 10, 255], { legacyMask: 0x00ff0000 })).data).toEqual(Uint8Array.from([10, 20, 30, 255]));
  });

  it('ignores the smaller mip levels after the first image', () => {
    expect(decodeDds(makeDds(1, 1, [1, 2, 3, 4, 9, 9, 9, 9])).data).toEqual(Uint8Array.from([1, 2, 3, 4]));
  });

  it('rejects compressed, cut-short and non-DDS files', () => {
    expect(() => decodeDds(makeDds(4, 4, new Array(16).fill(0), { fourCC: 'DXT5' }))).toThrow(/unsupported/);
    expect(() => decodeDds(makeDds(2, 2, RGBA, { dxgi: 95 }))).toThrow(/dxgi 95/);
    expect(() => decodeDds(makeDds(2, 2, RGBA))).toThrow(/cut short/);
    expect(() => decodeDds(new Uint8Array(200))).toThrow(/not a DDS/);
    expect(() => decodeDds(makeDds(0, 1, []))).toThrow(/size/);
  });
});

describe('decodeDds: compressed blocks', () => {
  /** Made-up bytes, the same on every run. */
  function noise(seed = 1) {
    return () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return (seed >> 16) & 255;
    };
  }
  const hash = (data: Uint8Array) => createHash('sha256').update(data).digest('hex').slice(0, 16);

  // The expected images were compared with macOS's own decoder, pixel by pixel: 256 blocks for each BC7 mode, so every shape comes up.
  it('reads every BC7 mode', () => {
    const next = noise();
    const got = Array.from({ length: 8 }, (_, mode) => {
      const bytes = Array.from({ length: 4096 }, next);
      for (let i = 0; i < bytes.length; i += 16) bytes[i] = (bytes[i]! & ~((2 << mode) - 1)) | (1 << mode);
      return hash(decodeDds(makeDds(64, 64, bytes, { dxgi: 98 })).data);
    });
    expect(got).toEqual([
      'e338068ec1012cc0',
      'd2e995901a033e5b',
      '37471a92e18756f6',
      '9de9ceb5e08146a9',
      '4dd30f8657a34b73',
      '5192adb079c7ec0d',
      'd24d075ab8f8d094',
      '7c4ce36a5f83ee4a',
    ]);
  });

  it('reads BC1: two colours, the mixes between them, and see-through pixels', () => {
    // Red and blue, and the pixels of the first row pick colours 0 to 3.
    const row = 0b11100100;
    const opaque = decodeDds(makeDds(4, 4, [0x00, 0xf8, 0x1f, 0x00, row, 0, 0, 0], { dxgi: 71 })).data;
    expect([...opaque.subarray(0, 16)]).toEqual([255, 0, 0, 255, 0, 0, 255, 255, 170, 0, 85, 255, 85, 0, 170, 255]);
    const holes = decodeDds(makeDds(4, 4, [0x1f, 0x00, 0x00, 0xf8, row, 0, 0, 0], { dxgi: 71 })).data;
    expect([...holes.subarray(0, 16)]).toEqual([0, 0, 255, 255, 255, 0, 0, 255, 128, 0, 128, 255, 0, 0, 0, 0]);
  });

  it('cuts the blocks that reach past the edge', () => {
    const red = [0x00, 0xf8, 0, 0, 0, 0, 0, 0];
    const blue = [0x1f, 0x00, 0, 0, 0, 0, 0, 0];
    const { width, height, data } = decodeDds(makeDds(5, 2, [...red, ...blue], { dxgi: 71 }));
    expect([width, height, data.length]).toEqual([5, 2, 40]);
    expect([...data.subarray(12, 24)]).toEqual([255, 0, 0, 255, 0, 0, 255, 255, 255, 0, 0, 255]);
  });

  it('rejects a cut-short file, and gives nothing for a block of no known mode', () => {
    expect(() => decodeDds(makeDds(8, 4, new Array(16).fill(1), { dxgi: 98 }))).toThrow(/cut short/);
    expect(decodeDds(makeDds(4, 4, new Array(16).fill(0), { dxgi: 98 })).data).toEqual(new Uint8Array(64));
  });
});
