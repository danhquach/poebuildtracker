import { checkBinding, compareGear, compareGems, comparePassives, type GearResult, type GemResult, type PassiveResult } from '../core/compare';
import { nextSteps, type Step } from '../core/nextSteps';
import type { CharacterSnapshot, Guide, LogState, Stage } from '../core/types';
import { guideTitle } from './format';

export type Warning = 'looks-like-guide' | 'class-mismatch' | 'stale';

/** Everything the window draws; built in the main process and sent over IPC. */
export interface ViewModel {
  header: string;
  syncLine: string;
  guideLine: string;
  warning?: Warning;
  warningText?: string;
  guides: { key: string; title: string }[];
  guideKey?: string;
  stageTabs: string[];
  stage?: string;
  gems: GemResult[];
  gear: GearResult[];
  passivesLine: string;
  nextSteps: Step[];
  notices: string[];
}

export { guideTitle };

const fileName = (p: string) => p.slice(Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) + 1);

export function age(fromIso: string, now: Date): string {
  const min = Math.floor((now.getTime() - Date.parse(fromIso)) / 60_000);
  if (!(min >= 1)) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 48 * 60) return `${Math.floor(min / 60)}h ago`;
  return `${Math.floor(min / 1440)}d ago`;
}

function passivesLine(p: PassiveResult | undefined): string {
  if (!p) return '';
  if (p.taken !== undefined) {
    const since = p.since ? ` · counted from the log since ${p.since}` : '';
    return `PASSIVES ${p.taken} / ${p.total} guide nodes (follow in-game planner)${since}`;
  }
  if (p.allocated !== undefined) return `PASSIVES ${p.allocated} allocated (from PoB) · ${p.total} guide nodes`;
  return `PASSIVES ${p.total} guide nodes`;
}

export function buildViewModel(
  guide: Guide | undefined,
  stage: Stage | undefined,
  snap: CharacterSnapshot | undefined,
  log: LogState | undefined,
  opts: { guides?: Guide[]; now?: Date; pobFile?: string; guideLoadedAt?: string } = {},
): ViewModel {
  const now = opts.now ?? new Date();
  const char = log?.active ? log.chars[log.active] : undefined;

  const who = char ? [char.name, `${char.className} Lv ${char.level}`] : snap ? [`${snap.className} Lv ${snap.level}`] : [];
  const where = [log?.act !== undefined ? `Act ${log.act}` : undefined, log?.zone].filter((x): x is string => !!x);
  const header = [...who, ...where].join(' · ');

  let warning: Warning | undefined;
  let warningText: string | undefined;
  if (snap?.looksLikeGuide) {
    warning = 'looks-like-guide';
    warningText = 'This looks like a guide, not your character: paste your own PoB code';
  } else if (snap) {
    const b = checkBinding(snap, char);
    if (b.reason === 'class-mismatch') {
      warning = b.reason;
      warningText = `This code is a ${snap.className}, but ${char!.name} in the game is a ${char!.className}: paste their code`;
    } else if (b.reason === 'stale') {
      warning = b.reason;
      warningText = 'Character changed since last sync: paste a new code';
    }
  }

  // Review Focus 3: a code for another character would give wrong ✓/✗, so nothing is compared.
  const compare = snap && stage && warning !== 'class-mismatch';
  const gems = compare ? compareGems(stage, snap) : [];
  const gear = compare ? compareGear(stage, snap) : [];
  const passives = stage
    ? comparePassives(stage, char, { since: log?.firstSeen, treeNodeCount: compare ? snap.treeNodeCount : undefined })
    : undefined;

  return {
    header,
    syncLine: (snap ? `Character synced ${age(snap.takenAt, now)} (Lv ${snap.level})` : 'No character yet: paste a PoB code') + (opts.pobFile ? ` · watching ${fileName(opts.pobFile)}` : ''),
    guideLine: guide
      ? `Guide: ${guideTitle(guide.title)} · ${guide.stages.length} stage${guide.stages.length === 1 ? '' : 's'} · ${opts.guideLoadedAt ? `loaded ${age(opts.guideLoadedAt, now)}` : "from the game's Build Planner"}`
      : 'No guide yet: load a Mobalytics .build zip',
    ...(warning ? { warning, warningText } : {}),
    guides: (opts.guides ?? (guide ? [guide] : [])).map((g) => ({ key: g.key, title: g.title })),
    ...(guide ? { guideKey: guide.key } : {}),
    stageTabs: guide?.stages.map((s) => s.name) ?? [],
    ...(stage ? { stage: stage.name } : {}),
    gems,
    gear,
    passivesLine: passivesLine(passives),
    nextSteps: passives ? nextSteps(gems, gear, compare ? passives : { total: passives.total }) : [],
    notices: (guide?.skipped ?? []).map((p) => `Skipped ${p.split(/[\\/]/).pop()}: not a valid .build file`),
  };
}
