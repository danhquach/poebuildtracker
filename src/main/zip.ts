import { inflateRawSync } from 'node:zlib';

export class ZipError extends Error {
  constructor(message = 'not a zip file') {
    super(message);
    this.name = 'ZipError';
  }
}

const EOCD = 0x06054b50;
const CEN = 0x02014b50;
const LOC = 0x04034b50;
const MAX_COMMENT = 0xffff;

/** Reads a plain (non-zip64) zip. Folders, encrypted entries, other compression methods,
 *  oversize entries and entries that point outside the buffer are skipped. */
export function readZip(buf: Buffer, opts: { maxEntries?: number; maxEntryBytes?: number; maxTotalBytes?: number } = {}): { name: string; data: Buffer }[] {
  const maxEntries = opts.maxEntries ?? 200;
  const maxEntryBytes = opts.maxEntryBytes ?? 5 * 1024 * 1024;
  let budget = opts.maxTotalBytes ?? 50 * 1024 * 1024;

  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - MAX_COMMENT); i--) {
    if (buf.readUInt32LE(i) === EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipError();
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdStart = buf.readUInt32LE(eocd + 16);
  if (cdStart + cdSize > eocd) throw new ZipError();

  const out: { name: string; data: Buffer }[] = [];
  let p = cdStart;
  for (let n = 0; n < count && out.length < maxEntries; n++) {
    if (p + 46 > eocd || buf.readUInt32LE(p) !== CEN) throw new ZipError();
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;

    const limit = Math.min(maxEntryBytes, budget);
    if (name.endsWith('/') || flags & 1 || usize > limit) continue;
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== LOC) continue;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    if (start + csize > buf.length) continue;
    const raw = buf.subarray(start, start + csize);
    try {
      // The declared size can lie: the output itself is capped too.
      const data = method === 0 && csize <= limit ? Buffer.from(raw) : method === 8 ? inflateRawSync(raw, { maxOutputLength: limit }) : undefined;
      if (!data) continue;
      budget -= data.length;
      out.push({ name, data });
    } catch {
      // Corrupt or oversize data: skip the entry.
    }
  }
  return out;
}
