const LINK = /^https:\/\/maxroll\.gg\/poe2\/pob\/([A-Za-z0-9]+)$/;
const MAX_BODY = 4 * 1024 * 1024;
export const MAXROLL_FAIL = 'maxroll link failed: paste the code instead';

/**
 * `https://maxroll.gg/poe2/pob/<id>` → the PoB code, from the address Path of Building 2 downloads Maxroll links from
 * (`https://maxroll.gg/poe2/api/pob/<id>`, plain text).
 * Any other link is refused before any request; any failure or unexpected shape throws `MAXROLL_FAIL`.
 */
export async function fetchMaxrollCode(url: string, fetchFn: typeof fetch = fetch): Promise<string> {
  const id = LINK.exec(url.trim())?.[1];
  if (!id) throw new Error(MAXROLL_FAIL);
  try {
    const res = await fetchFn(`https://maxroll.gg/poe2/api/pob/${id}`, { redirect: 'error', signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (Number(res.headers.get('content-length')) > MAX_BODY) throw new Error('too big');
    const text = await res.text();
    if (text.length > MAX_BODY) throw new Error('too big');
    // A PoB code is URL-safe base64; anything else (an HTML challenge page, an empty body) is a failure.
    const code = text.trim();
    if (!/^[A-Za-z0-9+/_=-]+$/.test(code)) throw new Error('not a PoB code');
    return code;
  } catch {
    throw new Error(MAXROLL_FAIL);
  }
}
