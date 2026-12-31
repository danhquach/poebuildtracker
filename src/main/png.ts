import { deflateSync } from 'node:zlib';
import type { Rgba } from './dds';

/**
 * Flask art is three 1×2 frames side by side: glass, a fill mask and the liquid. The game draws the liquid
 * inside the glass, so the icon is the liquid with the glass laid over it. Other images pass through.
 */
export function flaskIcon(img: Rgba): Rgba {
  const w = Math.floor(img.width / 3);
  if (w < 1 || Math.abs(w * 2 - img.height) > img.height / 50) return img;
  const out = new Uint8Array(w * img.height * 4);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < w; x++) {
      const glass = (y * img.width + x) * 4;
      const liquid = (y * img.width + x + img.width - w) * 4;
      const o = (y * w + x) * 4;
      const ga = img.data[glass + 3]! / 255;
      const la = img.data[liquid + 3]! / 255;
      const a = ga + la * (1 - ga);
      for (let c = 0; c < 3; c++) {
        out[o + c] = a ? Math.round((img.data[glass + c]! * ga + img.data[liquid + c]! * la * (1 - ga)) / a) : 0;
      }
      out[o + 3] = Math.round(a * 255);
    }
  }
  return { width: w, height: img.height, data: out };
}

/** Cuts the corners off, with a soft edge: node icons are square, their frames round. */
export function disc(img: Rgba): Rgba {
  const data = img.data.slice();
  const r = Math.min(img.width, img.height) / 2;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const inside = r - Math.hypot(x + 0.5 - img.width / 2, y + 0.5 - img.height / 2) + 0.5;
      if (inside < 1) data[(y * img.width + x) * 4 + 3]! *= Math.max(0, inside);
    }
  }
  return { ...img, data };
}

/** The part of an image from one pixel to another, both included. */
export function crop(img: Rgba, [x1, y1, x2, y2]: [number, number, number, number]): Rgba {
  const width = Math.min(x2 + 1, img.width) - x1;
  const height = Math.min(y2 + 1, img.height) - y1;
  if (width < 1 || height < 1) throw new Error('outside the image');
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const from = ((y1 + y) * img.width + x1) * 4;
    data.set(img.data.subarray(from, from + width * 4), y * width * 4);
  }
  return { width, height, data };
}

/** Shrinks to fit a max × max box (never enlarges), averaging each source area with alpha weighting. */
export function fitWithin(img: Rgba, max: number): Rgba {
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  if (scale === 1) return img;
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));
  const out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor((y * img.height) / height);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * img.height) / height));
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor((x * img.width) / width);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * img.width) / width));
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const i = (sy * img.width + sx) * 4;
          const al = img.data[i + 3]!;
          r += img.data[i]! * al; g += img.data[i + 1]! * al; b += img.data[i + 2]! * al; a += al;
        }
      }
      const o = (y * width + x) * 4;
      const n = (y1 - y0) * (x1 - x0);
      if (a) { out[o] = Math.round(r / a); out[o + 1] = Math.round(g / a); out[o + 2] = Math.round(b / a); }
      out[o + 3] = Math.round(a / n);
    }
  }
  return { width, height, data: out };
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + body.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  v.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
  return out;
}

/** An 8-bit RGBA PNG. */
export function encodePng(img: Rgba): Uint8Array {
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, img.width);
  v.setUint32(4, img.height);
  ihdr.set([8, 6, 0, 0, 0], 8); // 8-bit, RGBA, deflate, no filter method, no interlace
  const stride = img.width * 4;
  const raw = new Uint8Array((stride + 1) * img.height);
  for (let y = 0; y < img.height; y++) raw.set(img.data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
