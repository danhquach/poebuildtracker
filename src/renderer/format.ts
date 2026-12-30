import type { GemResult, SupportResult } from '../core/compare';
import type { UpdateState } from '../main/autoUpdate';

/** Guide titles are link slugs: "deadrabbit-crossbow-lich" → "Deadrabbit Crossbow Lich". */
export function guideTitle(slug: string): string {
  // A real name (from the .build files) is shown as it is.
  if (/\s/.test(slug)) return slug;
  return slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

const NOTE: Record<string, string> = { elsewhere: 'under another skill', upgrade: 'upgrade the tier' };

/** The notes after a skill's name: the character's own gem level (nothing when unknown), then what to do. */
export function skillNotes(g: Pick<GemResult, 'status' | 'level' | 'granted' | 'levelMin'>): string[] {
  const todo = g.status === 'upcoming' ? `at level ${g.levelMin}` : NOTE[g.status];
  return [...(g.level ? [`Lv ${g.level}`] : []), ...(g.granted ? ['granted'] : []), ...(todo ? [todo] : [])];
}

/** A matched support goes by the tier the character has; the hover text names the other tier. */
export function supportText(s: SupportResult): { name: string; title: string } {
  if (s.status === 'have' && s.own) return { name: s.own.name, title: `have (guide: ${s.name})` };
  if (s.status === 'upgrade' && s.own) return { name: s.name, title: `${NOTE.upgrade} (yours: ${s.own.name})` };
  return { name: s.name, title: s.status === 'upcoming' ? `at level ${s.levelMin}` : (NOTE[s.status] ?? s.status) };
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
