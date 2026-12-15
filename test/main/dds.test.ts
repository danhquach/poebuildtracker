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
    expect(() => decodeDds(makeDds(2, 2, RGBA, { dxgi: 98 }))).toThrow(/dxgi 98/);
    expect(() => decodeDds(makeDds(2, 2, RGBA))).toThrow(/cut short/);
    expect(() => decodeDds(new Uint8Array(200))).toThrow(/not a DDS/);
    expect(() => decodeDds(makeDds(0, 1, []))).toThrow(/size/);
  });
});
