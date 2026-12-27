import { checkBinding, compareGear, compareGems, comparePassives, type GearResult, type GemResult, type PassiveResult, type SupportResult } from '../core/compare';
import { nextSteps, type Step } from '../core/nextSteps';
import type { CharacterSnapshot, Guide, LogState, Stage } from '../core/types';
import { guideTitle } from './format';

export type Warning = 'looks-like-guide' | 'class-mismatch' | 'stale';

/** Icon URLs from the game's own art; undefined (text only) when there is none yet. */
export interface IconLookup {
  gem(id: string): string | undefined;
  item(base: string | undefined, unique?: string): string | undefined;
}
export type GemView = Omit<GemResult, 'supports'> & { icon?: string; supports: (SupportResult & { icon?: string })[] };
export type GearView = GearResult & { wantIcon?: string; haveIcon?: string };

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
  gems: GemView[];
  gear: GearView[];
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

const withIcon = <T>(row: T, key: string, url: string | undefined): T => (url ? { ...row, [key]: url } : row);

function withGemIcons(gems: GemResult[], icons: IconLookup | undefined): GemView[] {
  if (!icons) return gems;
  return gems.map((g) => withIcon({ ...g, supports: g.supports.map((s) => withIcon(s, 'icon', icons.gem(s.id))) }, 'icon', icons.gem(g.skill)));
}

/** Rows follow the stage's gear in order: the guide's item art, and the character's own (a unique's, else its base's). */
function withGearIcons(gear: GearResult[], stage: Stage, snap: CharacterSnapshot, icons: IconLookup | undefined): GearView[] {
  if (!icons) return gear;
  return gear.map((r, i) => {
    const want = stage.gear[i];
    const item = r.have !== undefined ? snap.items[r.from ?? r.slot] : undefined;
    const row = withIcon<GearView>(r, 'wantIcon', want ? icons.item(want.base, want.unique) : undefined);
    return withIcon(row, 'haveIcon', item ? icons.item(item.base, item.rarity === 'UNIQUE' ? item.name : undefined) : undefined);
  });
}

export function buildViewModel(
  guide: Guide | undefined,
  stage: Stage | undefined,
  snap: CharacterSnapshot | undefined,
  log: LogState | undefined,
  opts: { guides?: Guide[]; now?: Date; pobFile?: string; guideLoadedAt?: string; icons?: IconLookup } = {},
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
      warningText = `Character changed since last sync: ${opts.pobFile ? 're-import and save in PoB2' : 'paste a new code'}`;
    }
  }

  // Review Focus 3: a code for another character would give wrong ✓/✗, so nothing is compared.
  const compare = snap && stage && warning !== 'class-mismatch';
  // The log follows level-ups live; a snapshot can be hours old.
  const level = snap ? Math.max(snap.level, char?.level ?? 0) : 0;
  const gems = compare ? compareGems(stage, snap, level) : [];
  const gear = compare ? compareGear(stage, snap, level) : [];
  const passives = stage
    ? comparePassives(stage, char, { since: log?.firstSeen, treeNodeCount: compare ? snap.treeNodeCount : undefined })
    : undefined;

  return {
    header,
    syncLine: (snap ? `Character synced ${age(snap.takenAt, now)} (Lv ${snap.level})` : 'No character yet: paste a PoB code, or Watch your PoB2 save file to sync automatically') + (opts.pobFile ? ` · watching ${fileName(opts.pobFile)}` : ''),
    guideLine: guide
      ? `Guide: ${guideTitle(guide.title)} · ${guide.stages.length} stage${guide.stages.length === 1 ? '' : 's'} · ${opts.guideLoadedAt ? `loaded ${age(opts.guideLoadedAt, now)}` : "from the game's Build Planner"}`
      : 'No guide yet: load a Mobalytics .build zip',
    ...(warning ? { warning, warningText } : {}),
    guides: (opts.guides ?? (guide ? [guide] : [])).map((g) => ({ key: g.key, title: g.title })),
    ...(guide ? { guideKey: guide.key } : {}),
    stageTabs: guide?.stages.map((s) => s.name) ?? [],
    ...(stage ? { stage: stage.name } : {}),
    gems: withGemIcons(gems, opts.icons),
    gear: compare ? withGearIcons(gear, stage, snap, opts.icons) : gear,
    passivesLine: passivesLine(passives),
    nextSteps: passives ? nextSteps(gems, gear, compare ? passives : { total: passives.total }) : [],
    notices: (guide?.skipped ?? []).map((p) => `Skipped ${p.split(/[\\/]/).pop()}: not a valid .build file`),
  };
}
