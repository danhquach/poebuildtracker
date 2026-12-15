/** An image as 8-bit RGBA rows, top to bottom. */
export interface Rgba { width: number; height: number; data: Uint8Array }

const DDS_MAGIC = 0x20534444; // "DDS "
const DX10 = 0x30315844; // "DX10"
const DDPF_FOURCC = 0x4;
const DDPF_RGB = 0x40;
// DXGI formats the game's icons use (uncompressed 8-bit RGBA / BGRA, linear or sRGB).
const RGBA_FORMATS = new Set([28, 29]);
const BGRA_FORMATS = new Set([87, 91]);

/** The top mip level of an uncompressed 32-bit DDS. Throws on any other format, so the caller can fall back to text. */
export function decodeDds(bytes: Uint8Array): Rgba {
  if (bytes.length < 128) throw new Error('not a DDS file');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint32(0, true) !== DDS_MAGIC || v.getUint32(4, true) !== 124) throw new Error('not a DDS file');
  const height = v.getUint32(12, true);
  const width = v.getUint32(16, true);
  const pfFlags = v.getUint32(80, true);
  const fourCC = v.getUint32(84, true);
  let offset = 128;
  let bgra: boolean;
  if (pfFlags & DDPF_FOURCC) {
    if (fourCC !== DX10 || bytes.length < 148) throw new Error(`unsupported DDS format ${fourCC.toString(16)}`);
    const dxgi = v.getUint32(128, true);
    offset = 148;
    if (RGBA_FORMATS.has(dxgi)) bgra = false;
    else if (BGRA_FORMATS.has(dxgi)) bgra = true;
    else throw new Error(`unsupported DDS format dxgi ${dxgi}`);
  } else if (pfFlags & DDPF_RGB && v.getUint32(88, true) === 32) {
    const rMask = v.getUint32(92, true);
    if (rMask === 0x000000ff) bgra = false;
    else if (rMask === 0x00ff0000) bgra = true;
    else throw new Error('unsupported DDS channel layout');
  } else {
    throw new Error('unsupported DDS format');
  }
  if (!width || !height || width > 4096 || height > 4096) throw new Error('bad DDS size');
  const size = width * height * 4;
  if (offset + size > bytes.length) throw new Error('DDS file is cut short');
  const data = bytes.slice(offset, offset + size);
  if (bgra) for (let i = 0; i < size; i += 4) { const b = data[i]!; data[i] = data[i + 2]!; data[i + 2] = b; }
  return { width, height, data };
}
