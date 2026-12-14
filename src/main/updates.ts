export const RELEASES_API = 'https://api.github.com/repos/danhquach/poebuildtracker/releases/latest';
const RELEASE_PAGE = /^https:\/\/github\.com\/danhquach\/poebuildtracker\/releases\/tag\/v\d+\.\d+\.\d+$/;
const TAG = /^v(\d+)\.(\d+)\.(\d+)$/;
const MAX_BODY = 1024 * 1024;

const parts = (v: string) => v.split('.').map(Number);

/** `X.Y.Z` strings, compared part by part as numbers. */
export function isNewer(latest: string, current: string): boolean {
  const [a, b] = [parts(latest), parts(current)];
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return false;
}

/** The latest GitHub release, when it is newer than `current`. Unticked → no request. Any failure → undefined:
 *  an update check never shows an error. Only this repo's release pages are returned, for the Download button. */
export async function checkForUpdate(current: string, opts: { enabled: boolean; fetchFn?: typeof fetch }): Promise<{ version: string; url: string } | undefined> {
  if (!opts.enabled) return undefined;
  try {
    const res = await (opts.fetchFn ?? fetch)(RELEASES_API, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'poebuildtracker' },
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok || Number(res.headers.get('content-length')) > MAX_BODY) return undefined;
    const text = await res.text();
    if (text.length > MAX_BODY) return undefined;
    const body = JSON.parse(text) as { tag_name?: unknown; html_url?: unknown };
    const tag = typeof body.tag_name === 'string' ? TAG.exec(body.tag_name) : null;
    const url = body.html_url;
    if (!tag || typeof url !== 'string' || !RELEASE_PAGE.test(url) || !url.endsWith('/' + tag[0])) return undefined;
    const version = tag.slice(1).join('.');
    return isNewer(version, current) ? { version, url } : undefined;
  } catch {
    return undefined;
  }
}
