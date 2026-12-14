import { describe, expect, it, vi } from 'vitest';
import { fetchMaxrollCode } from '../../src/main/maxroll';

const URL_OK = 'https://maxroll.gg/poe2/pob/abc123';
const reply = (status: number, body: string) => vi.fn(async () => new Response(body, { status })) as unknown as typeof fetch;

describe('fetchMaxrollCode', () => {
  it('returns the code from the planner JSON', async () => {
    const f = reply(200, JSON.stringify({ data: JSON.stringify({ pobCode: 'abc' }) }));
    expect(await fetchMaxrollCode(URL_OK, f)).toBe('abc');
    expect(f).toHaveBeenCalledWith('https://planners.maxroll.gg/profiles/poe2/abc123', expect.anything());
  });

  it.each([
    ['a 403', reply(403, 'Forbidden')],
    ['bad JSON', reply(200, '{nope')],
    ['bad inner JSON', reply(200, JSON.stringify({ data: '{nope' }))],
    ['no pobCode', reply(200, JSON.stringify({ data: JSON.stringify({ other: 1 }) }))],
    ['no data', reply(200, '{}')],
    ['a huge body', reply(200, JSON.stringify({ data: JSON.stringify({ pobCode: 'x'.repeat(5 * 1024 * 1024) }) }))],
    ['a network error', vi.fn(async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch],
  ])('%s → paste the code instead', async (_n, f) => {
    await expect(fetchMaxrollCode(URL_OK, f)).rejects.toThrow(/paste the code instead/);
  });

  it.each([
    'https://evil.example/poe2/pob/abc',
    'http://maxroll.gg/poe2/pob/abc',
    'https://maxroll.gg/poe2/pob/abc/../x',
    'https://maxroll.gg.evil.example/poe2/pob/abc',
    'https://maxroll.gg/poe2/build-guides/abc',
    '',
  ])('never fetches %s', async (url) => {
    const f = reply(200, '{}');
    await expect(fetchMaxrollCode(url, f)).rejects.toThrow(/paste the code instead/);
    expect(f).not.toHaveBeenCalled();
  });
});
