import type { GearResult, GemResult, SupportResult } from '../core/compare';
import { evaluate, type Warning } from '../core/evaluate';
import type { Step } from '../core/nextSteps';
import { groupPassives, type PassiveGroup, type PassiveLists, type PassiveResult, type PassiveTree } from '../core/passives';
import type { TreeMap } from '../core/treeMap';
import type { CharacterSnapshot, Guide, LogState, Stage } from '../core/types';
import { guideTitle } from './format';

export type { Warning };

/** Icon URLs from the game's own art; undefined (text only) when there is none yet. */
export interface IconLookup {
  gem(id: string): string | undefined;
  item(base: string | undefined, unique?: string): string | undefined;
}
export type GemView = Omit<GemResult, 'supports'> & { icon?: string; supports: (SupportResult & { icon?: string })[] };
/** `goto`: the board row the step is about, "gem:<skill id>" or "gear:<slot>", or "passives" for the passives window. */
export type StepView = Step & { goto?: string };
/** One list in the passives window. */
export type PassiveListStatus = keyof PassiveLists | 'next' | 'gap';
export interface PassiveListView { status: PassiveListStatus; title: string; hint: string; count: number; rows: PassiveGroup[] }
/** `stage`: the guide's nodes for the stage, which the map draws as the path. `compared`: false when there is no character to compare. */
export interface PassivesView { note?: string; compared: boolean; incomplete: boolean; lists: PassiveListView[]; stage: string[]; taken: string[] }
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
  passives?: PassivesView;
  nextSteps: StepView[];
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
    const parts = [
      `PASSIVES ${p.incomplete ? 'at least ' : ''}${p.taken} / ${p.total} guide nodes`,
      ...(p.offGuide?.length ? [`${p.offGuide.length} off the guide`] : []),
      ...(p.refund?.length ? [`${p.refund.length} to refund`] : []),
      ...(p.ahead?.length ? [`${p.ahead.length} ahead`] : []),
      ...(p.incomplete ? [`check incomplete${p.since ? ` (log since ${p.since})` : ''}`] : []),
    ];
    return parts.join(' · ');
  }
  if (p.otherClass) return `PASSIVES not compared: the guide is for a ${p.otherClass}`;
  if (p.allocated !== undefined) return `PASSIVES ${p.allocated} allocated (from PoB) · ${p.total} guide nodes`;
  return `PASSIVES ${p.total} guide nodes`;
}

const LISTS: [PassiveListStatus, string, string][] = [
  ['next', 'Next', 'Your tree reaches these now.'],
  ['offGuide', 'Off the guide', 'No stage from here on uses these: refund them.'],
  ['refund', 'To refund', 'An earlier stage used these, and the guide drops them by this stage.'],
  ['missing', 'To take', 'In this stage and not taken yet.'],
  ['gap', 'To connect', "Not in the guide, but its path needs them: the game's tree has changed since the guide was made."],
  ['link', 'Connecting', 'Taken and not in the guide, but guide nodes would be cut off without them.'],
  ['ahead', 'Ahead', 'Taken early: a later stage uses these.'],
];
const INCOMPLETE = {
  sync: "This check is incomplete: some passives were taken before the game log starts. Sync your character from PoB to fill them in. Until then, nodes you haven't taken aren't listed.",
  'game-files': "This check is incomplete: some passives were taken before the game log starts, and your PoB nodes couldn't all be looked up in the game files. Nodes you haven't taken aren't listed.",
};

function passivesView(p: PassiveResult | undefined, stage: Stage | undefined): PassivesView | undefined {
  if (!p || !stage?.passives.length) return undefined;
  const compared = p.taken !== undefined;
  const nodes = { ...p, gap: p.path?.gap, next: p.path?.next };
  const lists = LISTS.map(([status, title, hint]) => ({ status, title, hint, count: nodes[status]?.length ?? 0, rows: groupPassives(nodes[status] ?? []) }));
  const note = p.incomplete ? INCOMPLETE[p.incomplete]
    : p.otherClass ? `This guide is for a ${p.otherClass}, and your character is another class. The map shows the guide's path only.`
    : compared ? undefined : "No character to compare yet. The map shows the guide's path only.";
  return {
    ...(note ? { note } : {}),
    compared,
    incomplete: !!p.incomplete,
    lists: lists.filter((l) => l.count),
    stage: stage.passives,
    taken: p.path?.taken ?? [],
  };
}

const withIcon = <T>(row: T, key: string, url: string | undefined): T => (url ? { ...row, [key]: url } : row);

function withGemIcons(gems: GemResult[], icons: IconLookup | undefined): GemView[] {
  if (!icons) return gems;
  return gems.map((g) => withIcon({ ...g, supports: g.supports.map((s) => withIcon(s, 'icon', icons.gem((s.status === 'have' && s.own?.id) || s.id))) }, 'icon', icons.gem(g.skill)));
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
  opts: { guides?: Guide[]; now?: Date; pobFile?: string; guideLoadedAt?: string; icons?: IconLookup; tree?: PassiveTree; map?: TreeMap } = {},
): ViewModel {
  const now = opts.now ?? new Date();
  const { char, warning, compared, gems, gear, passives, steps } = evaluate(stage, snap, log, { ...(guide ? { guide } : {}), ...(opts.tree ? { tree: opts.tree } : {}), ...(opts.map ? { map: opts.map } : {}) });
  const passiveLists = passivesView(passives, stage);

  const who = char ? [char.name, `${char.className} Lv ${char.level}`] : snap ? [`${snap.className} Lv ${snap.level}`] : [];
  const where = [log?.act !== undefined ? `Act ${log.act}` : undefined, log?.zone].filter((x): x is string => !!x);
  const header = [...who, ...where].join(' · ');

  let warningText: string | undefined;
  if (warning === 'looks-like-guide') warningText = 'This looks like a guide, not your character: paste your own PoB code';
  else if (warning === 'class-mismatch') warningText = `This code is a ${snap!.className}, but ${char!.name} in the game is a ${char!.className}: paste their code, or click Not me if that's another player`;
  else if (warning === 'stale') warningText = `Character changed since last sync: ${opts.pobFile ? 're-import and save in PoB2' : 'paste a new code'}`;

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
    gear: compared ? withGearIcons(gear, stage!, snap!, opts.icons) : gear,
    passivesLine: passivesLine(passives),
    ...(passiveLists ? { passives: passiveLists } : {}),
    nextSteps: steps.map(({ step, kind, gear: row, gem }) => (kind === 'passive' ? { ...step, goto: 'passives' } : row ? { ...step, goto: `gear:${row.slot}` } : gem ? { ...step, goto: `gem:${gem}` } : step)),
    notices: (guide?.skipped ?? []).map((p) => `Skipped ${p.split(/[\\/]/).pop()}: not a valid .build file`),
  };
}
