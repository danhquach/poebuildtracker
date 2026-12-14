import { describe, expect, it, vi } from 'vitest';
import { fetchMaxrollCode } from '../../src/main/maxroll';

const URL_OK = 'https://maxroll.gg/poe2/pob/abc123';
const reply = (status: number, body: string) => vi.fn(async () => new Response(body, { status })) as unknown as typeof fetch;

describe('fetchMaxrollCode', () => {
  it('returns the plain-text code from the address PoB2 uses', async () => {
    const f = reply(200, 'QUJD-REVG_MTIz\n');
    expect(await fetchMaxrollCode(URL_OK, f)).toBe('QUJD-REVG_MTIz');
    expect(f).toHaveBeenCalledWith('https://maxroll.gg/poe2/api/pob/abc123', expect.anything());
  });

  it.each([
    ['a 403', reply(403, 'Forbidden')],
    ['an HTML page', reply(200, '<!doctype html><title>Just a moment...</title>')],
    ['an empty body', reply(200, '  ')],
    ['a 404', reply(404, 'Not Found')],
    ['a huge body', reply(200, 'A'.repeat(4 * 1024 * 1024 + 1))],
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
