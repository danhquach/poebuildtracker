import { describe, expect, it, vi } from 'vitest';
import { RELEASES_API, checkForUpdate, isNewer } from '../../src/main/updates';

const reply = (status: number, body: string) => vi.fn(async () => new Response(body, { status })) as unknown as typeof fetch;
const release = (tag: string, url = `https://github.com/danhquach/poebuildtracker/releases/tag/${tag}`) => JSON.stringify({ tag_name: tag, html_url: url });

describe('isNewer', () => {
  it.each([
    ['0.2.1', '0.2.0', true],
    ['0.10.0', '0.9.9', true],
    ['1.0.0', '0.99.99', true],
    ['0.2.0', '0.2.0', false],
    ['0.1.9', '0.2.0', false],
  ])('%s vs %s → %s', (a, b, want) => expect(isNewer(a, b)).toBe(want));
});

describe('checkForUpdate', () => {
  it('a newer release → its version and page', async () => {
    const f = reply(200, release('v0.2.2'));
    expect(await checkForUpdate('0.2.1', { enabled: true, fetchFn: f })).toEqual({ version: '0.2.2', url: 'https://github.com/danhquach/poebuildtracker/releases/tag/v0.2.2' });
    expect(f).toHaveBeenCalledWith(RELEASES_API, expect.objectContaining({ headers: expect.objectContaining({ 'User-Agent': 'poebuildtracker' }) }));
  });

  it('unticked → no request at all', async () => {
    const f = reply(200, release('v9.9.9'));
    expect(await checkForUpdate('0.2.1', { enabled: false, fetchFn: f })).toBeUndefined();
    expect(f).not.toHaveBeenCalled();
  });

  it.each([
    ['the same version', reply(200, release('v0.2.1'))],
    ['an older version', reply(200, release('v0.2.0'))],
    ['a pre-release tag', reply(200, release('v0.3.0-beta.1'))],
    ['an odd tag', reply(200, release('latest'))],
    ['a foreign page', reply(200, release('v0.3.0', 'https://evil.example/releases/v0.3.0'))],
    ['another repo', reply(200, release('v0.3.0', 'https://github.com/someone/else/releases/tag/v0.3.0'))],
    ['a 404', reply(404, 'Not Found')],
    ['bad JSON', reply(200, '{nope')],
    ['a huge body', reply(200, JSON.stringify({ tag_name: 'v0.3.0', pad: 'x'.repeat(2 * 1024 * 1024) }))],
    ['a network error', vi.fn(async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch],
  ])('%s → nothing', async (_name, f) => {
    expect(await checkForUpdate('0.2.1', { enabled: true, fetchFn: f })).toBeUndefined();
  });
});
