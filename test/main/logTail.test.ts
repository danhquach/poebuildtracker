import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyLogLines, createLogState } from '../../src/core/clientLog';
import { LogTailer, readFromFile, restoreLogState, type ReadFrom } from '../../src/main/logTail';
import { Store } from '../../src/main/store';

const LOG = readFileSync(new URL('../fixtures/client.txt', import.meta.url), 'utf8');
const fresh = (text: string) => applyLogLines(createLogState(), text.split('\n'));
const P = '2026/12/13 14:00:00 1 ab [INFO Client 1] ';

/** An in-memory file; `size` is in characters (the test text is ASCII). */
function memFile(initial = '') {
  const f = { text: initial, reads: 0 };
  const readFrom: ReadFrom = async (_p, offset) => {
    f.reads++;
    return { text: f.text.slice(offset), size: f.text.length };
  };
  return { f, readFrom };
}

describe('LogTailer', () => {
  it('a first poll equals a full scan', async () => {
    const { readFrom } = memFile(LOG);
    expect(await new LogTailer('x', readFrom).poll(createLogState())).toEqual(fresh(LOG));
  });

  it('appended lines are applied once each', async () => {
    const { f, readFrom } = memFile(`${P}: CharA (Witch) is now level 2\n`);
    const t = new LogTailer('x', readFrom);
    let s = await t.poll(createLogState());
    f.text += `${P}Successfully allocated passive skill id: a1, name: A\n`;
    s = await t.poll(s);
    s = await t.poll(s); // nothing new
    f.text += `${P}Successfully allocated passive skill id: a2, name: B\n${P}Successfully unallocated passive skill id: a1, name: A\n`;
    s = await t.poll(s);
    expect([...s.chars.CharA!.passives]).toEqual(['a2']);
    expect(s.chars.CharA!.level).toBe(2);
  });

  it('Review Focus 1: a file that shrank is rescanned from 0, equal to a fresh scan', async () => {
    const { f, readFrom } = memFile(LOG);
    const t = new LogTailer('x', readFrom);
    let s = await t.poll(createLogState());
    expect(s.chars.CharA).toBeDefined();
    f.text = `${P}: CharB (Druid) is now level 3\n`;
    s = await t.poll(s);
    expect(s).toEqual(fresh(f.text));
    expect(s.chars.CharA).toBeUndefined();
    expect(t.offset).toBe(f.text.length);
  });

  it('Review Focus 2: a half line waits for its newline and is applied exactly once', async () => {
    const { f, readFrom } = memFile(`${P}: CharA (Witch) is now lev`);
    const t = new LogTailer('x', readFrom);
    let s = await t.poll(createLogState());
    expect(s.chars.CharA).toBeUndefined();
    f.text += 'el 7\n';
    s = await t.poll(s);
    expect(s.chars.CharA!.level).toBe(7);
    f.text += `${P}Successfully allocated passive skill id: a1, name: A\n`;
    s = await t.poll(s);
    expect(s).toEqual(fresh(f.text));
  });
});

it('a saved state resumes where it stopped, with names kept as plain keys', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pbt-'));
  try {
    const { f, readFrom } = memFile(`${P}: __proto__ (Witch) is now level 2\n`);
    const t = new LogTailer('x', readFrom);
    const store = new Store(dir);
    store.save('log', { offset: t.offset, state: await t.poll(createLogState()) });
    const saved = store.load<{ offset: number; state: ReturnType<typeof createLogState> }>('log', { offset: 0, state: createLogState() });
    f.text += `${P}Successfully allocated passive skill id: a1, name: A\n`;
    const s = await new LogTailer('x', readFrom, saved.offset).poll(restoreLogState(saved.state));
    expect(s).toEqual(fresh(f.text));
    expect(s.chars['__proto__']!.passives.has('a1')).toBe(true);
    expect(({} as Record<string, unknown>).passives).toBeUndefined();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('a huge newline-less run is dropped, and the next full line still applies', async () => {
  const { f, readFrom } = memFile('x'.repeat(100_000));
  const t = new LogTailer('x', readFrom);
  let s = await t.poll(createLogState());
  f.text += `yyy\n${P}: CharA (Witch) is now level 2\n`;
  s = await t.poll(s);
  expect(s.chars.CharA!.level).toBe(2);
});

describe('readFromFile', () => {
  it('reads to the last newline and reports where to resume', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pbt-'));
    try {
      const p = join(dir, 'Client.txt');
      writeFileSync(p, 'one\ntw');
      expect(await readFromFile(p, 0)).toEqual({ text: 'one\n', size: 4 });
      appendFileSync(p, 'o – é\n');
      const r = await readFromFile(p, 4);
      expect(r.text).toBe('two – é\n');
      expect(await readFromFile(p, r.size)).toEqual({ text: '', size: r.size });
      writeFileSync(p, 'x\n');
      expect((await readFromFile(p, r.size)).size).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
