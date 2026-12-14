import type { UpdateState } from '../main/autoUpdate';
/** Guide titles are link slugs: "deadrabbit-crossbow-lich" → "Deadrabbit Crossbow Lich". */
export function guideTitle(slug: string): string {
  // A real name (from the .build files) is shown as it is.
  if (/\s/.test(slug)) return slug;
  return slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/** The update banner's text and button (none: no button). */
export function updateBanner(u: UpdateState | undefined, current: string): { text: string; button?: string } | undefined {
  switch (u?.state) {
    case undefined: return undefined;
    case 'checking': return { text: 'Checking for updates…' };
    case 'latest': return { text: `You have the latest version (v${current}).` };
    case 'failed': return { text: "Couldn't check for updates. Try again later." };
    case 'available': return { text: `v${u.version} is available (you have v${current})`, button: 'Download' };
    case 'downloading': return { text: `Downloading v${u.version}… ${u.percent}%` };
    case 'ready': return { text: `v${u.version} is ready to install`, button: 'Restart to update' };
  }
}
