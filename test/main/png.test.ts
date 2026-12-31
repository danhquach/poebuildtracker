import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { Rgba } from '../../src/main/dds';
import { crc32, crop, disc, encodePng, fitWithin, flaskIcon } from '../../src/main/png';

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

describe('crop', () => {
  const grid = img(3, 2, [1, 2, 3, 4, 5, 6].map((n) => [n, n, n, 255]));

  it('takes the part between two pixels, both included, and stops at the edge', () => {
    expect(crop(grid, [1, 0, 2, 1])).toEqual(img(2, 2, [2, 3, 5, 6].map((n) => [n, n, n, 255])));
    expect(crop(grid, [2, 1, 9, 9])).toEqual(img(1, 1, [[6, 6, 6, 255]]));
    expect(() => crop(grid, [5, 0, 9, 1])).toThrow(/outside/);
  });
});

describe('disc', () => {
  it('cuts the corners off and leaves the source alone', () => {
    const square = img(8, 8, new Array(64).fill([9, 9, 9, 200]));
    const { data } = disc(square);
    const alpha = (x: number, y: number) => data[(y * 8 + x) * 4 + 3];
    expect([alpha(0, 0), alpha(7, 7), alpha(4, 4), alpha(1, 4)]).toEqual([0, 0, 200, 200]);
    expect(square.data[3]).toBe(200);
  });
});
