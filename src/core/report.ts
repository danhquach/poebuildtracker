import type { buildState } from './stateExport';

/** Raise it when a field is renamed or removed; adding one is free. */
export const REPORT_VERSION = 1;
export const MAX_DESCRIPTION = 1000;
/** GitHub refuses an issue over 65,536 characters; the rest is room for the form's own text. */
const MAX_REPORT = 60_000;
/** Windows opens no link over 2,081 characters. */
const MAX_URL = 2000;
const NEW_ISSUE = 'https://github.com/danhquach/poebuildtracker/issues/new';

export interface ReportInput {
  description: string;
  state: ReturnType<typeof buildState>;
  notices: string[];
  /** The user's own names (characters, PoB file, Windows user): removed in any letter case. */
  mine: string[];
  /** Other players in the game log. Many are plain words ("Frost"), so only the exact letter case counts. */
  others: string[];
}
/** `data`: the whole report, as JSON. */
export interface Report { title: string; data: string }

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whole names only: "Eva" stays in "Evasion", but goes from "Eva_v2.build". The longest name wins. */
function nameRe(names: string[], flags: string): RegExp | undefined {
  const list = [...new Set(names.map((n) => n.trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
  return list.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.map(escapeRe).join('|')})(?![\\p{L}\\p{N}])`, flags) : undefined;
}

/** From where a path starts to the end of its line: folder names can hold spaces, so nothing marks where a path ends. */
const PATH = /(?:(?<!\p{L})[a-z]:[\\/]|\\\\|(?<!:)\/\/|~[\\/]|%\w+%[\\/]|file:|[\\/](?:Users|home|Volumes|mnt)[\\/]).*/giu;
const cutPaths = (s: string) => s.replace(PATH, '[path]');

/** Paths come out of every text in the report. */
function deepCut<T>(v: T): T {
  if (typeof v === 'string') return cutPaths(v) as T;
  if (Array.isArray(v)) return v.map(deepCut) as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deepCut(x)])) as T;
  return v;
}

/** What a problem report holds. Fields are listed one by one, so a new `state.json` field never gets in by itself. */
export function buildReport({ description, state, notices, mine, others }: ReportInput): Report {
  const [own, other] = [nameRe(mine, 'giu'), nameRe(others, 'gu')];
  // Names are only looked for in free text: gem and item texts come from the game, and a player called "Contagion" would spoil them.
  const clean = (s: string) => {
    let out = cutPaths(s);
    if (own) out = out.replace(own, '[name]');
    return other ? out.replace(other, '[name]') : out;
  };
  const text = clean(description.trim());
  const { character: c, guide: g } = state;
  const report = {
    reportVersion: REPORT_VERSION,
    appVersion: state.appVersion,
    description: text,
    warning: state.warning,
    notices: notices.map(clean),
    guide: g && { name: clean(g.name), stage: g.stage === null ? null : clean(g.stage) },
    character: { class: c.class, ascendancy: c.ascendancy, level: c.level },
    passives: { matched: state.passives.matched, guideTotal: state.passives.guideTotal, complete: state.passives.complete },
    ...deepCut({ nextSteps: state.nextSteps, gems: state.gems, gear: state.gear }),
  };
  const line = text.replace(/\s+/g, ' ');
  const chars = [...line];
  return { title: `Report: ${chars.length > 60 ? `${chars.slice(0, 60).join('')}…` : line}`, data: JSON.stringify(report, null, 1) };
}

export const tooLong = (r: Report) => r.data.length > MAX_REPORT;

/** The pre-filled "new issue" page. The form puts the label on, whoever files it.
 *  `paste`: the report doesn't fit in a link, so it is left out whole and the user pastes it. */
export function reportLink(r: Report): { url: string; paste: boolean } {
  const url = (fields: Record<string, string>) => `${NEW_ISSUE}?${new URLSearchParams({ template: 'problem-report.yml', ...fields })}`;
  const full = url({ title: r.title, report: r.data });
  return full.length <= MAX_URL ? { url: full, paste: false } : { url: url({ title: r.title }), paste: true };
}
