import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DatColumn } from '../../src/main/datTable';

// Made-up Bundles2 folders. Chunks use Kraken's "stored" block (header 0x4C 0x06, then raw bytes),
// which the real ooz decoder accepts, so no game data or compressor is needed.
const GRANULARITY = 0x40000;

export function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function u32(...vals: number[]): Uint8Array {
  const b = new Uint8Array(vals.length * 4);
  const v = new DataView(b.buffer);
  vals.forEach((x, i) => v.setInt32(i * 4, x, true));
  return b;
}

/** A .bundle.bin holding `payload` (format: poe-tool-dev/ggpk.discussion "Bundle scheme"). */
export function bundle(payload: Uint8Array, firstChunk = 0x4c): Uint8Array {
  const chunks: Uint8Array[] = [];
  for (let o = 0; o < payload.length; o += GRANULARITY) {
    chunks.push(concat([new Uint8Array([chunks.length ? 0x4c : firstChunk, 0x06]), payload.subarray(o, o + GRANULARITY)]));
  }
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const head = new Uint8Array(60);
  const v = new DataView(head.buffer);
  v.setInt32(0, payload.length, true);
  v.setInt32(4, total, true);
  v.setInt32(8, 48 + chunks.length * 4, true);
  v.setInt32(12, 8, true); // Kraken
  v.setBigInt64(20, BigInt(payload.length), true);
  v.setBigInt64(28, BigInt(total), true);
  v.setInt32(36, chunks.length, true);
  v.setInt32(40, GRANULARITY, true);
  return concat([head, u32(...chunks.map((c) => c.length)), ...chunks]);
}

/** MurmurHash64A, seed 0x1337b33f, of the lower-case path: the index's file key. */
function pathHash(path: string): bigint {
  const data = new TextEncoder().encode(path.toLowerCase());
  const m = 0xc6a4a7935bd1e995n;
  const mul = (a: bigint) => BigInt.asUintN(64, a * m);
  let h = 0x1337b33fn ^ mul(BigInt(data.length));
  const tail = data.length & 7;
  const view = new DataView(data.buffer);
  for (let o = 0; o < data.length - tail; o += 8) {
    let k = mul(view.getBigUint64(o, true));
    k ^= k >> 47n;
    h = mul(h ^ mul(k));
  }
  if (tail) {
    for (let i = tail - 1; i >= 0; i--) h ^= BigInt(data[data.length - tail + i]!) << BigInt(8 * i);
    h = mul(h);
  }
  h ^= h >> 47n;
  h = mul(h);
  return h ^ (h >> 47n);
}

/** Writes Bundles2/_.index.bin and one data bundle with `files` packed back to back. */
export async function makeInstall(dir: string, files: Record<string, Uint8Array>, opts: { corruptData?: boolean } = {}): Promise<void> {
  const name = new TextEncoder().encode('Data/Pack_0');
  const data = concat(Object.values(files));
  const entries: Uint8Array[] = [];
  let offset = 0;
  for (const [path, bytes] of Object.entries(files)) {
    const e = new Uint8Array(20);
    const v = new DataView(e.buffer);
    v.setBigUint64(0, pathHash(path), true);
    v.setInt32(8, 0, true);
    v.setInt32(12, offset, true);
    v.setInt32(16, bytes.length, true);
    entries.push(e);
    offset += bytes.length;
  }
  const index = concat([u32(1, name.length), name, u32(data.length), u32(entries.length), ...entries, u32(0)]);
  await mkdir(join(dir, 'Bundles2', 'Data'), { recursive: true });
  await writeFile(join(dir, 'Bundles2', '_.index.bin'), bundle(index));
  await writeFile(join(dir, 'Bundles2', 'Data', 'Pack_0.bundle.bin'), bundle(data, opts.corruptData ? 0x00 : 0x4c));
}


/** A made-up DDS: DX10 header with a DXGI format (28 RGBA, 87 BGRA), or a legacy header with a FourCC such as "DXT5". */
export function makeDds(width: number, height: number, pixels: number[], opts: { dxgi?: number; fourCC?: string; legacyMask?: number } = {}): Uint8Array {
  const dx10 = opts.fourCC === undefined && opts.legacyMask === undefined;
  const head = new Uint8Array(dx10 ? 148 : 128);
  const v = new DataView(head.buffer);
  v.setUint32(0, 0x20534444, true);
  v.setUint32(4, 124, true);
  v.setUint32(12, height, true);
  v.setUint32(16, width, true);
  v.setUint32(76, 32, true);
  if (opts.legacyMask !== undefined) {
    v.setUint32(80, 0x41, true); // RGB + alpha
    v.setUint32(88, 32, true);
    v.setUint32(92, opts.legacyMask, true);
  } else {
    v.setUint32(80, 0x4, true);
    const cc = opts.fourCC ?? 'DX10';
    for (let i = 0; i < 4; i++) head[84 + i] = cc.charCodeAt(i);
    if (dx10) v.setUint32(128, opts.dxgi ?? 28, true);
  }
  return concat([head, Uint8Array.from(pixels)]);
}

const FIELD: Record<string, number> = { bool: 1, i16: 2, u16: 2, i32: 4, u32: 4, f32: 4, enumrow: 4, string: 8, row: 8, foreignrow: 16 };

/** A made-up .datc64 table. Each row sets some columns by name (string, foreign key or null, an array's length, bool, i32/u16); the rest stay zero. */
export function makeDat(columns: DatColumn[], rows: Record<string, string | number | boolean | null>[]): Uint8Array {
  const sizes = columns.map((c) => (c.array ? 16 : FIELD[c.type]! * (c.interval ? 2 : 1)));
  const rowLength = sizes.reduce((a, b) => a + b, 0);
  const fixed = new Uint8Array(rows.length * rowLength);
  const fv = new DataView(fixed.buffer);
  const strings: Uint8Array[] = [new Uint8Array(8).fill(0xbb)];
  let varLen = 8;
  rows.forEach((row, r) => {
    let at = r * rowLength;
    columns.forEach((c, i) => {
      const v = c.name ? row[c.name] : undefined;
      if (v !== undefined) {
        if (c.type === 'string') {
          const s = new Uint8Array((String(v).length + 2) * 2);
          for (let k = 0; k < String(v).length; k++) new DataView(s.buffer).setUint16(k * 2, String(v).charCodeAt(k), true);
          fv.setUint32(at, varLen, true);
          strings.push(s);
          varLen += s.length;
        } else if (c.type === 'foreignrow' || c.type === 'row') {
          fv.setUint32(at, v === null ? 0xfefefefe : Number(v), true);
          if (v === null) fv.setUint32(at + 4, 0xfefefefe, true);
        } else if (c.type === 'bool') fixed[at] = v ? 1 : 0;
        else if (c.type === 'i32') fv.setInt32(at, Number(v), true);
        else if (c.type === 'u16') fv.setUint16(at, Number(v), true);
      }
      at += sizes[i]!;
    });
  });
  const count = new Uint8Array(4);
  new DataView(count.buffer).setUint32(0, rows.length, true);
  return concat([count, fixed, ...strings]);
}
