import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { Rgba } from '../../src/main/dds';
import { crc32, encodePng, fitWithin, flaskIcon } from '../../src/main/png';

function img(width: number, height: number, px: number[][]): Rgba {
  return { width, height, data: Uint8Array.from(px.flat()) };
}

/** Parses an RGBA PNG made with filter 0 back to pixels, checking every chunk's CRC. */
function parsePng(png: Uint8Array): Rgba {
  expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const v = new DataView(png.buffer, png.byteOffset);
  let o = 8;
  let width = 0, height = 0;
  const idat: Uint8Array[] = [];
  const types: string[] = [];
  while (o < png.length) {
    const len = v.getUint32(o);
    const type = String.fromCharCode(...png.subarray(o + 4, o + 8));
    expect(v.getUint32(o + 8 + len)).toBe(crc32(png.subarray(o + 4, o + 8 + len)));
    if (type === 'IHDR') { width = v.getUint32(o + 8); height = v.getUint32(o + 12); expect([...png.subarray(o + 16, o + 21)]).toEqual([8, 6, 0, 0, 0]); }
    if (type === 'IDAT') idat.push(png.subarray(o + 8, o + 8 + len));
    types.push(type);
    o += 12 + len;
  }
  expect(types).toEqual(['IHDR', 'IDAT', 'IEND']);
  const raw = inflateSync(Buffer.concat(idat));
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    expect(raw[y * (width * 4 + 1)]).toBe(0);
    data.set(raw.subarray(y * (width * 4 + 1) + 1, (y + 1) * (width * 4 + 1)), y * width * 4);
  }
  return { width, height, data };
}

describe('encodePng', () => {
  it('round-trips pixels through a valid PNG', () => {
    const src = img(2, 2, [[255, 0, 0, 255], [0, 255, 0, 128], [0, 0, 255, 0], [9, 8, 7, 6]]);
    expect(parsePng(encodePng(src))).toEqual(src);
  });

  it('matches the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
});

describe('fitWithin', () => {
  it('shrinks to fit the box, keeping the aspect ratio', () => {
    const out = fitWithin(img(4, 2, new Array(8).fill([100, 100, 100, 255])), 2);
    expect([out.width, out.height]).toEqual([2, 1]);
  });

  it('averages each area and keeps transparent pixels from tinting the colour', () => {
    const out = fitWithin(img(2, 1, [[200, 0, 0, 255], [0, 0, 255, 0]]), 1);
    expect([...out.data]).toEqual([200, 0, 0, 128]);
  });

  it('never enlarges', () => {
    const src = img(1, 1, [[1, 2, 3, 4]]);
    expect(fitWithin(src, 64)).toBe(src);
  });
});

describe('flaskIcon', () => {
  // Three 1×2 frames: glass (half-transparent white), a mask, the liquid (red).
  const frames = img(3, 2, [
    [255, 255, 255, 128], [0, 0, 0, 255], [255, 0, 0, 255],
    [255, 255, 255, 0], [0, 0, 0, 255], [255, 0, 0, 0],
  ]);

  it('lays the glass over the liquid', () => {
    const out = flaskIcon(frames);
    expect([out.width, out.height]).toEqual([1, 2]);
    expect([...out.data]).toEqual([255, 128, 128, 255, 0, 0, 0, 0]);
  });

  it('leaves art that is not three 1×2 frames alone', () => {
    const square = img(2, 2, new Array(4).fill([1, 2, 3, 4]));
    expect(flaskIcon(square)).toBe(square);
  });
});
