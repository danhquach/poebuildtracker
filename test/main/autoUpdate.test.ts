import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { UpdateController, type UpdateState } from '../../src/main/autoUpdate';

function fakeUpdater(onCheck: (u: EventEmitter) => void = () => {}) {
  const u = Object.assign(new EventEmitter(), {
    checkForUpdates: vi.fn(async () => onCheck(u)),
    quitAndInstall: vi.fn(),
  });
  return u;
}

function setup(o: { updater?: ReturnType<typeof fakeUpdater>; enabled?: boolean; fallback?: () => Promise<{ version: string; url: string } | undefined> } = {}) {
  const seen: (UpdateState | undefined)[] = [];
  const openPage = vi.fn();
  const fallback = vi.fn(o.fallback ?? (async () => undefined));
  const c = new UpdateController({ updater: o.updater, fallback, enabled: () => o.enabled ?? true, onChange: (s) => seen.push(s), openPage });
  return { c, seen, openPage, fallback };
}

describe('UpdateController (installed app)', () => {
  it('available → downloading with progress → ready → Restart installs', async () => {
    const u = fakeUpdater((e) => {
      e.emit('update-available', { version: '0.3.1' });
      e.emit('download-progress', { percent: 41.6 });
      e.emit('update-downloaded', { version: '0.3.1' });
    });
    const { c, seen } = setup({ updater: u });
    await c.check(false);
    expect(seen).toEqual([
      { state: 'downloading', version: '0.3.1', percent: 0 },
      { state: 'downloading', version: '0.3.1', percent: 42 },
      { state: 'ready', version: '0.3.1' },
    ]);
    c.act();
    expect(u.quitAndInstall).toHaveBeenCalledOnce();
  });

  it('automatic check, up to date → nothing shown', async () => {
    const { c, seen } = setup({ updater: fakeUpdater((e) => e.emit('update-not-available', {})) });
    await c.check(false);
    expect(seen).toEqual([undefined]);
  });

  it('Check now, up to date → "checking" then "latest"', async () => {
    const { c, seen } = setup({ updater: fakeUpdater((e) => e.emit('update-not-available', {})) });
    await c.check(true);
    expect(seen).toEqual([{ state: 'checking' }, { state: 'latest' }]);
  });

  it('errors: silent when automatic, "failed" on Check now (event or rejected promise)', async () => {
    const a = setup({ updater: fakeUpdater((e) => e.emit('error', new Error('offline'))) });
    await a.c.check(false);
    expect(a.c.state).toBeUndefined();
    const b = setup({ updater: fakeUpdater((e) => e.emit('error', new Error('offline'))) });
    await b.c.check(true);
    expect(b.c.state).toEqual({ state: 'failed' });
    const r = fakeUpdater();
    r.checkForUpdates.mockRejectedValueOnce(new Error('offline'));
    const d = setup({ updater: r });
    await d.c.check(true);
    expect(d.c.state).toEqual({ state: 'failed' });
  });

  it('automatic checks off → no request; Check now still checks', async () => {
    const u = fakeUpdater((e) => e.emit('update-not-available', {}));
    const { c } = setup({ updater: u, enabled: false });
    await c.check(false);
    expect(u.checkForUpdates).not.toHaveBeenCalled();
    await c.check(true);
    expect(u.checkForUpdates).toHaveBeenCalledOnce();
  });

  it('a download in progress or ready is kept: no re-check, not cleared by turning checks off or a late error', async () => {
    const u = fakeUpdater((e) => e.emit('update-downloaded', { version: '0.3.1' }));
    const { c } = setup({ updater: u });
    await c.check(false);
    await c.check(true);
    expect(u.checkForUpdates).toHaveBeenCalledOnce();
    c.disable();
    u.emit('error', new Error('late'));
    expect(c.state).toEqual({ state: 'ready', version: '0.3.1' });
  });
});

describe('UpdateController (dev build: no updater)', () => {
  it('a newer release → banner that opens the release page', async () => {
    const rel = { version: '0.3.1', url: 'https://github.com/danhquach/poebuildtracker/releases/tag/v0.3.1' };
    const { c, openPage } = setup({ fallback: async () => rel });
    await c.check(false);
    expect(c.state).toEqual({ state: 'available', ...rel });
    c.act();
    expect(openPage).toHaveBeenCalledWith(rel.url);
  });

  it('nothing newer: silent when automatic, "latest" on Check now; off → no request', async () => {
    const a = setup();
    await a.c.check(false);
    expect(a.c.state).toBeUndefined();
    await a.c.check(true);
    expect(a.c.state).toEqual({ state: 'latest' });
    const b = setup({ enabled: false });
    await b.c.check(false);
    expect(b.fallback).not.toHaveBeenCalled();
  });

  it('turning checks off drops the banner', async () => {
    const { c } = setup({ fallback: async () => ({ version: '0.3.1', url: 'u' }) });
    await c.check(false);
    c.disable();
    expect(c.state).toBeUndefined();
  });
});
