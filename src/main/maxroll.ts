const LINK = /^https:\/\/maxroll\.gg\/poe2\/pob\/([A-Za-z0-9]+)$/;
export const MAXROLL_FAIL = 'maxroll link failed: paste the code instead';

/**
 * `https://maxroll.gg/poe2/pob/<id>` → the PoB code, via maxroll's unofficial planner endpoint.
 * Any other link is refused before any request; any failure or unexpected shape throws `MAXROLL_FAIL`.
 */
export async function fetchMaxrollCode(url: string, fetchFn: typeof fetch = fetch): Promise<string> {
  const id = LINK.exec(url.trim())?.[1];
  if (!id) throw new Error(MAXROLL_FAIL);
  try {
    const res = await fetchFn(`https://planners.maxroll.gg/profiles/poe2/${id}`, { redirect: 'error' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as { data?: unknown };
    const data = typeof body?.data === 'string' ? JSON.parse(body.data) : undefined;
    const code = data?.pobCode;
    if (typeof code !== 'string' || !code) throw new Error('no pobCode');
    return code;
  } catch {
    throw new Error(MAXROLL_FAIL);
  }
}
