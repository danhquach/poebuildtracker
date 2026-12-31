/** The block-compressed formats the game's passive tree art uses. Both store 4×4 pixels at a time. */
export type BlockFormat = 'bc1' | 'bc7';
export const BLOCK_BYTES: Record<BlockFormat, number> = { bc1: 8, bc7: 16 };

/** Decodes the blocks of an image (row by row) to RGBA. The caller checks there are enough bytes. */
export function decodeBlocks(format: BlockFormat, bytes: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height * 4);
  const block = new Uint8Array(64);
  const decode = format === 'bc1' ? bc1Block : bc7Block;
  let at = 0;
  for (let by = 0; by < height; by += 4) {
    for (let bx = 0; bx < width; bx += 4, at += BLOCK_BYTES[format]) {
      decode(bytes, at, block);
      // Blocks on the right and bottom edge can reach past the image.
      const cols = Math.min(4, width - bx);
      for (let y = 0; y < 4 && by + y < height; y++) out.set(block.subarray(y * 16, y * 16 + cols * 4), ((by + y) * width + bx) * 4);
    }
  }
  return out;
}

/** BC1 (DXT1): two 5:6:5 colours, and 2 bits per pixel to pick one of them or a mix. */
function bc1Block(b: Uint8Array, at: number, out: Uint8Array): void {
  const c0 = b[at]! | (b[at + 1]! << 8);
  const c1 = b[at + 2]! | (b[at + 3]! << 8);
  const rgb = (c: number) => {
    const [r, g, bl] = [c >> 11, (c >> 5) & 63, c & 31];
    return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (bl << 3) | (bl >> 2)];
  };
  const [p, q] = [rgb(c0), rgb(c1)];
  const mix = (a: number, d: number, n: number) => p.map((v, i) => Math.round((v * a + q[i]! * d) / n));
  // In the second kind of block the last colour is see-through.
  const colors = c0 > c1 ? [p, q, mix(2, 1, 3), mix(1, 2, 3)] : [p, q, mix(1, 1, 2), [0, 0, 0]];
  for (let i = 0; i < 16; i++) {
    const pick = (b[at + 4 + (i >> 2)]! >> ((i & 3) * 2)) & 3;
    out.set(colors[pick]!, i * 4);
    out[i * 4 + 3] = c0 <= c1 && pick === 3 ? 0 : 255;
  }
}

// The BC7 tables below are part of the format (Direct3D 11 "BC7 Format Mode Reference").
interface Mode { subsets: number; shapeBits: number; rotationBits: number; selectBit: number; color: number; alpha: number; pBit?: 'each' | 'shared'; index: number; index2: number }
const MODES: Mode[] = [
  { subsets: 3, shapeBits: 4, rotationBits: 0, selectBit: 0, color: 4, alpha: 0, pBit: 'each', index: 3, index2: 0 },
  { subsets: 2, shapeBits: 6, rotationBits: 0, selectBit: 0, color: 6, alpha: 0, pBit: 'shared', index: 3, index2: 0 },
  { subsets: 3, shapeBits: 6, rotationBits: 0, selectBit: 0, color: 5, alpha: 0, index: 2, index2: 0 },
  { subsets: 2, shapeBits: 6, rotationBits: 0, selectBit: 0, color: 7, alpha: 0, pBit: 'each', index: 2, index2: 0 },
  { subsets: 1, shapeBits: 0, rotationBits: 2, selectBit: 1, color: 5, alpha: 6, index: 2, index2: 3 },
  { subsets: 1, shapeBits: 0, rotationBits: 2, selectBit: 0, color: 7, alpha: 8, index: 2, index2: 2 },
  { subsets: 1, shapeBits: 0, rotationBits: 0, selectBit: 0, color: 7, alpha: 7, pBit: 'each', index: 4, index2: 0 },
  { subsets: 2, shapeBits: 6, rotationBits: 0, selectBit: 0, color: 5, alpha: 5, pBit: 'each', index: 2, index2: 0 },
];
/** How far from the first endpoint to the second each index is, in 64ths; by index size in bits. */
const WEIGHTS: Record<number, number[]> = {
  2: [0, 21, 43, 64],
  3: [0, 9, 18, 27, 37, 46, 55, 64],
  4: [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64],
};
/** Which of two subsets each pixel is in: one bit per pixel, the first pixel highest. */
const SHAPES_2 = `
  3333 1111 7777 1337 0113 377f 137f 0137 0013 37ff 017f 0017 17ff 00ff 0fff 000f
  08ef 7100 008e 7310 3100 08ce 008c 7331 3110 088c 6666 366c 17e8 0ff0 718e 399c
  5555 0f0f 5a5a 33cc 3c3c 55aa 6969 5aa5 73ce 13c8 324c 3bdc 6996 3cc3 6699 0660
  4e40 2720 0272 04e4 6c93 36c9 639c 39c6 6cc9 6339 7e81 18e7 0f33 33f0 22ee 4477
`.trim().split(/\s+/).map((s) => [...parseInt(s, 16).toString(2).padStart(16, '0')].map(Number));
/** Which of three subsets each pixel is in: one digit per pixel. */
const SHAPES_3 = `
  0011001102212222 0001001122112221 0000200122112211 0222002200110111 0000000011221122 0011001100220022 0022002211111111 0011001122112211
  0000000011112222 0000111111112222 0000111122222222 0012001200120012 0112011201120112 0122012201220122 0011011211221222 0011200122002220
  0001001101121122 0111001120012200 0000112211221122 0022002200221111 0111011102220222 0001000122212221 0000001101220122 0000110022102210
  0122012200110000 0012001211222222 0110122112210110 0000011012211221 0022110211020022 0110011020022222 0011012201220011 0000200022112221
  0000000211221222 0222002200120011 0011001200220222 0120012001200120 0000111122220000 0120120120120120 0120201212010120 0011220011220011
  0011112222000011 0101010122222222 0000000021212121 0022112200221122 0022001100220011 0220122102201221 0101222222220101 0000212121212121
  0101010101012222 0222011102220111 0002111200021112 0000211221122112 0222011101110222 0002111211120002 0110011001102222 0000000021122112
  0110011022222222 0022001100110022 0022112211220022 0000000000002112 0002000100020001 0222122202221222 0101222222222222 0111201122012220
`.trim().split(/\s+/).map((s) => [...s].map(Number));
// The pixel of the second (and third) subset whose index has one bit less; one hex digit per shape.
const anchors = (s: string) => [...s].map((c) => parseInt(c, 16));
const ANCHOR_2 = anchors('fffffffffffffffff282288f28228822ff6828ff28222ff66268ff22fffff22f');
const ANCHOR_3A = anchors('33ff83ff88666533338f336a588685ff8f356a8ff3f5ffff3f55585a5a8dfc33');
const ANCHOR_3B = anchors('f883ff38fffffff8f8f3f8f83f6affa8f3faa89a6f8f3668f3ffffffffff3ff8');

/** BC7: one of eight layouts per block, each a trade between colour depth, alpha and separate regions ("subsets"). */
function bc7Block(b: Uint8Array, at: number, out: Uint8Array): void {
  let pos = 0;
  const bits = (n: number) => {
    let v = 0;
    for (let i = 0; i < n; i++, pos++) v |= ((b[at + (pos >> 3)]! >> (pos & 7)) & 1) << i;
    return v;
  };
  let mode = 0;
  while (mode < 8 && !bits(1)) mode++;
  const m = MODES[mode];
  // A reserved layout: decoders give transparent black.
  if (!m) return void out.fill(0);

  const shape = bits(m.shapeBits);
  const rotation = bits(m.rotationBits);
  const select = bits(m.selectBit);
  const ends = Array.from({ length: m.subsets * 2 }, () => [0, 0, 0, 255]);
  for (let c = 0; c < 3; c++) for (const e of ends) e[c] = bits(m.color);
  if (m.alpha) for (const e of ends) e[3] = bits(m.alpha);
  const p = m.pBit === 'each' ? ends.map(() => bits(1)) : m.pBit === 'shared' ? [bits(1), bits(1)].flatMap((v) => [v, v]) : undefined;
  ends.forEach((e, i) => {
    for (let c = 0; c < (m.alpha ? 4 : 3); c++) {
      let size = c === 3 ? m.alpha : m.color;
      let v = e[c]!;
      if (p) { v = (v << 1) | p[i]!; size++; }
      v <<= 8 - size;
      e[c] = v | (v >> size);
    }
  });

  const subset = m.subsets === 2 ? SHAPES_2[shape]! : m.subsets === 3 ? SHAPES_3[shape]! : undefined;
  const short = m.subsets === 2 ? [0, ANCHOR_2[shape]!] : m.subsets === 3 ? [0, ANCHOR_3A[shape]!, ANCHOR_3B[shape]!] : [0];
  const first = Array.from({ length: 16 }, (_, i) => WEIGHTS[m.index]![bits(short.includes(i) ? m.index - 1 : m.index)]!);
  const second = m.index2 ? Array.from({ length: 16 }, (_, i) => WEIGHTS[m.index2]![bits(i ? m.index2 : m.index2 - 1)]!) : first;
  const [color, alpha] = select ? [second, first] : [first, second];
  for (let i = 0; i < 16; i++) {
    const s = (subset?.[i] ?? 0) * 2;
    for (let c = 0; c < 4; c++) {
      const w = (c === 3 ? alpha : color)[i]!;
      out[i * 4 + c] = ((64 - w) * ends[s]![c]! + w * ends[s + 1]![c]! + 32) >> 6;
    }
    // Some blocks keep one colour channel in the more precise alpha slot.
    if (rotation) [out[i * 4 + 3], out[i * 4 + rotation - 1]] = [out[i * 4 + rotation - 1]!, out[i * 4 + 3]!];
  }
}
