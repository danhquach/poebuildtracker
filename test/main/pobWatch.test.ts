import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodePobCode } from '../../src/core/pobCode';
import type { CharacterSnapshot } from '../../src/core/types';
import { PobWatcher, shouldBind } from '../../src/main/pobWatch';

const xml = decodePobCode(readFileSync(new URL('../fixtures/pob-sample-character.txt', import.meta.url), 'utf8').trim());

describe('PobWatcher', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = (contents: string[]) => {
    const read = vi.fn(async () => ({ text: contents.shift() ?? xml, mtime: '2026-12-14T09:00:00.000Z' }));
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
    expect(snaps[0]!.takenAt).toBe('2026-12-14T09:00:00.000Z');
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

  it('shouldBind: a file older than the current snapshot never replaces it', () => {
    expect(shouldBind(undefined, '2026-12-14T09:00:00Z')).toBe(true);
    expect(shouldBind('2026-12-14T08:00:00Z', '2026-12-14T09:00:00Z')).toBe(true);
    expect(shouldBind('2026-12-14T10:00:00Z', '2026-12-14T09:00:00Z')).toBe(false);
    // The same save, read again: an app update may read more from it.
    expect(shouldBind('2026-12-14T09:00:00Z', '2026-12-14T09:00:00Z')).toBe(true);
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
