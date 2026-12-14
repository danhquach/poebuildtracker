import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodePobCode } from '../../src/core/pobCode';
import type { CharacterSnapshot } from '../../src/core/types';
import { PobWatcher } from '../../src/main/pobWatch';

const xml = decodePobCode(readFileSync(new URL('../fixtures/pob-character.txt', import.meta.url), 'utf8').trim());

describe('PobWatcher', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = (contents: string[]) => {
    const read = vi.fn(async () => contents.shift() ?? xml);
    const snaps: CharacterSnapshot[] = [];
    const errors: string[] = [];
    const w = new PobWatcher('C:\\Builds\\My Witch.xml', read, (s) => snaps.push(s), (e) => errors.push(e), 750);
    return { w, read, snaps, errors };
  };

  it('two triggers within the debounce → one read', async () => {
    const { w, read, snaps } = setup([xml]);
    w.trigger();
    await vi.advanceTimersByTimeAsync(300);
    w.trigger();
    await vi.advanceTimersByTimeAsync(800);
    expect(read).toHaveBeenCalledTimes(1);
    expect(snaps).toHaveLength(1);
    expect(snaps[0]!.level).toBe(15);
  });

  it('Review Focus 1: a half-written save → one error, no snapshot; the next good save → a snapshot', async () => {
    const { w, snaps, errors } = setup([xml.slice(0, 500), xml]);
    w.trigger();
    await vi.advanceTimersByTimeAsync(800);
    expect(snaps).toHaveLength(0);
    expect(errors).toEqual(["Couldn't read My Witch.xml: not a valid PoB code"]);
    w.trigger();
    await vi.advanceTimersByTimeAsync(800);
    expect(snaps).toHaveLength(1);
    expect(errors).toHaveLength(1);
  });

  it('a read error is reported, not thrown', async () => {
    const read = vi.fn(async () => { throw new Error('EBUSY'); });
    const errors: string[] = [];
    const w = new PobWatcher('/x/a.xml', read, () => {}, (e) => errors.push(e));
    await w.flush();
    expect(errors).toEqual(["Couldn't read a.xml: the file can't be opened"]);
  });

  it('flush reads now; close cancels a pending read', async () => {
    const { w, read, snaps } = setup([xml]);
    await w.flush();
    expect(snaps).toHaveLength(1);
    w.trigger();
    w.close();
    await vi.advanceTimersByTimeAsync(2000);
    expect(read).toHaveBeenCalledTimes(1);
  });
});
