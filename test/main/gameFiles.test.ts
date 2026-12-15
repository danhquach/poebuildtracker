import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gameDirFromLog, openGameFiles } from '../../src/main/gameFiles';

// Made-up Bundles2 folders. Chunks use Kraken's "stored" block (header 0x4C 0x06, then raw bytes),
// which the real ooz decoder accepts, so no game data or compressor is needed.
const GRANULARITY = 0x40000;

function concat(parts: Uint8Array[]): Uint8Array {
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
function bundle(payload: Uint8Array, firstChunk = 0x4c): Uint8Array {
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
async function makeInstall(dir: string, files: Record<string, Uint8Array>, opts: { corruptData?: boolean } = {}): Promise<void> {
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

function filled(size: number, seed: number): Uint8Array {
  return Uint8Array.from({ length: size }, (_, i) => (i * 31 + seed) & 0xff);
}

describe('openGameFiles', () => {
  let dir: string;
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'pbt-game-')); });
  afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

  // 300 KB + 100 KB: the second file starts in chunk 1, and the first crosses the chunk boundary.
  const first = filled(300_000, 1);
  const second = filled(100_000, 7);

  it('reads files by path, across chunk boundaries', async () => {
    await makeInstall(dir, { 'Art/2DItems/Test/First.dds': first, 'Data/Balance/Second.datc64': second });
    const game = await openGameFiles(dir);
    expect(await game.read('Art/2DItems/Test/First.dds')).toEqual(first);
    expect(await game.read('Data/Balance/Second.datc64')).toEqual(second);
  });

  it('matches paths in any case', async () => {
    await makeInstall(dir, { 'Art/2DItems/Test/First.dds': first });
    const game = await openGameFiles(dir);
    expect(await game.read('art/2ditems/TEST/first.DDS')).toEqual(first);
  });

  it('returns null for a path the index does not list', async () => {
    await makeInstall(dir, { 'Art/2DItems/Test/First.dds': first });
    const game = await openGameFiles(dir);
    expect(await game.read('Art/2DItems/Test/Missing.dds')).toBeNull();
  });

  it('rejects when there is no Bundles2 folder', async () => {
    await expect(openGameFiles(dir)).rejects.toThrow();
  });

  it('rejects a file whose data bundle cannot be decoded', async () => {
    await makeInstall(dir, { 'Art/2DItems/Test/First.dds': first }, { corruptData: true });
    const game = await openGameFiles(dir);
    await expect(game.read('Art/2DItems/Test/First.dds')).rejects.toThrow('Failed to decode');
  });

  it('reads each bundle from disk once while it stays cached', async () => {
    await makeInstall(dir, { 'A/One.dds': first, 'A/Two.dds': second });
    const reads: string[] = [];
    const { readFile } = await import('node:fs/promises');
    const game = await openGameFiles(dir, (p) => { reads.push(p); return readFile(p); });
    await game.read('A/One.dds');
    await game.read('A/Two.dds');
    expect(reads.filter((p) => p.endsWith('Pack_0.bundle.bin'))).toHaveLength(1);
  });
});

describe('gameDirFromLog', () => {
  it('is two folders up from Client.txt', () => {
    expect(gameDirFromLog('D:\\SteamLibrary\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt'))
      .toBe('D:\\SteamLibrary\\steamapps\\common\\Path of Exile 2');
  });
});
