import type { GearResult, GemResult } from './compare';
import { evaluate } from './evaluate';
import { gemFamily, gemName, maxGemLevel, minionName } from './gems';
import type { PassiveRef, PassiveTree } from './passives';
import type { TreeMap } from './treeMap';
import type { CharacterSnapshot, Guide, LogState, Stage } from './types';

/** Fields may be added freely; renaming or removing one needs a new version. */
export const SCHEMA_VERSION = 1;

const SLOTS = [
  'Weapon 1', 'Weapon 2', 'Helmet', 'Body Armour', 'Gloves', 'Boots', 'Amulet', 'Belt', 'Ring 1', 'Ring 2',
  'Flask 1', 'Flask 2', 'Charm 1', 'Charm 2', 'Charm 3',
];

export interface StateInput {
  appVersion: string;
  guide?: Guide;
  guideName?: string;
  guideLoadedAt?: string;
  stage?: Stage;
  snap?: CharacterSnapshot;
  log?: LogState;
  tree?: PassiveTree;
  map?: TreeMap;
  sourceFile?: string;
  sourceFileModifiedAt?: string;
}

/** Null for a granted skill: no uncut gem raises it. */
const maxLevelNow = (id: string, granted: boolean | undefined, level: number | null) => (granted || level === null ? null : (maxGemLevel(id, level) ?? null));

/** The supports the character has in this skill that the guide doesn't list for it. */
function extraSupports(g: GemResult, snap: CharacterSnapshot) {
  const { family } = gemFamily(g.skill);
  const listed = new Set(g.supports.map((s) => gemFamily(s.id).family));
  const own = snap.skillGroups.filter((group) => group.some((id) => gemFamily(id).family === family)).flat();
  const names = own.filter((id) => id.startsWith('Support') && !listed.has(gemFamily(id).family)).map((id) => gemName(id));
  return [...new Set(names)].map((name) => ({ name, have: true as const }));
}

function guideGem(g: GemResult, level: number | null, snap: CharacterSnapshot) {
  return {
    skill: g.name,
    have: g.status === 'have',
    status: g.status,
    level: g.level ?? null,
    maxLevelNow: maxLevelNow(g.skill, g.granted, level),
    ...(g.granted ? { granted: true } : {}),
    // .build guides give character levels for gems, never gem levels.
    guideLevel: null,
    availableAtLevel: g.status === 'upcoming' ? (g.levelMin ?? null) : null,
    supports: g.supports.map((s) => ({ name: s.name, have: s.status === 'have', status: s.status, ...(s.own ? { yours: s.own.name } : {}) })),
    extraSupports: extraSupports(g, snap),
  };
}

/** Skills the character has that the stage doesn't list; the same skill twice keeps the cut gem over a granted one, then the higher level. */
function extraGems(stage: Stage | undefined, snap: CharacterSnapshot, characterLevel: number | null) {
  const wanted = new Set(stage?.skills.map((s) => gemFamily(s.id).family));
  const out = new Map<string, { skill: string; have: true; level: number | null; maxLevelNow: number | null; granted?: true; guideLevel: null; extra: true; supports: { name: string; have: true }[] }>();
  snap.skillGroups.forEach((group, i) => {
    const supports = group.filter((id) => id.startsWith('Support')).map((id) => ({ name: gemName(id), have: true as const }));
    group.forEach((id, j) => {
      if (id.startsWith('Support') || wanted.has(gemFamily(id).family)) return;
      const info = snap.gemInfo?.[i]?.[j];
      const minion = minionName(info?.minion ?? '');
      const skill = gemName(id, minion ? [minion] : []);
      const level = info?.level ?? null;
      const known = out.get(skill);
      const better = !known || (!!known.granted === !!info?.granted ? (level ?? 0) > (known.level ?? 0) : !!known.granted);
      if (better) out.set(skill, { skill, have: true, level, maxLevelNow: maxLevelNow(id, info?.granted, characterLevel), ...(info?.granted ? { granted: true } : {}), guideLevel: null, extra: true, supports });
    });
  });
  return [...out.values()];
}

/** `from`: the slot the item sits in. */
function gearRow(slot: string, r: GearResult | undefined, from: string, snap: CharacterSnapshot) {
  const item = (!r || r.have !== undefined) && Object.hasOwn(snap.items, from) ? snap.items[from] : undefined;
  return {
    slot,
    guideItem: r?.want || null,
    yourItem: item?.name || null,
    yourBase: item?.base || null,
    ...(item && from !== slot ? { yourItemSlot: from } : {}),
    matchPercent: r && r.upcoming === undefined ? r.pct : null,
    availableAtLevel: r?.upcoming ?? null,
    baseMatch: r ? r.baseMatch : null,
    unique: r ? r.unique : null,
    modsHave: item?.mods ?? [],
    modsMatched: r?.matched ?? [],
    modsLow: (r?.mods ?? []).filter((m) => m.yours !== undefined && m.pct < 100).map((m) => ({ yours: m.yours, guide: m.guide, percent: m.pct, ...(m.estimated ? { estimated: true } : {}) })),
    modsMissing: r?.missing ?? [],
  };
}

const passiveRows = (nodes: PassiveRef[] | undefined) => nodes?.map(({ id, name }) => ({ id, name: name ?? null })) ?? null;

const kindOf = (slot: string) => slot.replace(/ \d$/, '');

/** The guide's rows, plus the slots it says nothing about. Each item is listed once: when a guide row took the item
 *  of such a slot (rings, charms), the slot lists the item that row left over, if any. */
function gearRows(gear: GearResult[], snap: CharacterSnapshot) {
  const listed = new Set(gear.map((r) => r.slot));
  const used = new Set(gear.filter((r) => r.have !== undefined).map((r) => r.from ?? r.slot));
  const rows = gear.map((r) => gearRow(r.slot, r, r.from ?? r.slot, snap));
  for (const slot of SLOTS) {
    if (listed.has(slot)) continue;
    const left = SLOTS.find((s) => listed.has(s) && !used.has(s) && kindOf(s) === kindOf(slot) && Object.hasOwn(snap.items, s));
    const from = used.has(slot) && left ? left : slot;
    // Taken by a guide row with nothing left over: the slot has no item of its own to list.
    const taken = used.has(from);
    used.add(from);
    rows.push(gearRow(slot, undefined, from, taken ? { ...snap, items: {} } : snap));
  }
  const rank = (s: string) => (SLOTS.includes(s) ? SLOTS.indexOf(s) : SLOTS.length);
  return rows.sort((a, b) => rank(a.slot) - rank(b.slot));
}

/** What `state.json` holds, without `exportedAt`. Unknown values are null, never 0 or a guess. */
export function buildState(o: StateInput) {
  const { guide, stage, snap, log } = o;
  const e = evaluate(stage, snap, log, { ...(guide ? { guide } : {}), ...(o.tree ? { tree: o.tree } : {}), ...(o.map ? { map: o.map } : {}) });
  // On a class mismatch the snapshot is another character's: only what the log says is about this one.
  const own = e.warning === 'class-mismatch' ? undefined : snap;
  const level = Math.max(own?.level || 0, e.char?.level ?? 0) || null;
  return {
    schemaVersion: SCHEMA_VERSION,
    appVersion: o.appVersion,
    warning: e.warning ?? null,
    character: {
      name: e.char?.name ?? null,
      class: own?.className || e.char?.className || null,
      ascendancy: own?.ascendClassName ?? null,
      level,
      league: own?.league ?? null,
      location: log?.act === undefined && log?.zone === undefined ? null : { act: log.act ?? null, zone: log.zone ?? null },
      sourceFile: o.sourceFile ?? null,
      sourceFileModifiedAt: o.sourceFileModifiedAt ?? null,
      syncedAt: own?.takenAt ?? null,
    },
    guide: guide
      ? { name: o.guideName ?? guide.title, stage: stage?.name ?? null, stages: guide.stages.map((s) => s.name), loadedAt: o.guideLoadedAt ?? null }
      : null,
    passives: {
      matched: e.passives?.taken ?? null,
      guideTotal: e.passives?.total ?? null,
      complete: e.passives?.taken === undefined ? null : !e.passives.incomplete,
      // Not an empty list: which nodes are missing is unknown then.
      missing: e.passives?.incomplete ? null : passiveRows(e.passives?.missing),
      offGuide: passiveRows(e.passives?.offGuide),
      ahead: passiveRows(e.passives?.ahead),
      toRefund: passiveRows(e.passives?.refund),
      linking: passiveRows(e.passives?.link),
    },
    nextSteps: e.steps.map(({ step, kind, gear }, i) => ({
      rank: i + 1,
      kind,
      // The % has its own field, so a gear step's text is only the slot and the item.
      text: gear && !step.text.startsWith('Upcoming: ') ? `${gear.slot}: ${gear.want || 'any'}` : step.text,
      ...(step.detail ? { detail: step.detail } : {}),
      ...(gear ? { matchPercent: gear.upcoming === undefined ? gear.pct : null, availableAtLevel: gear.upcoming ?? null, baseMatch: gear.baseMatch, unique: gear.unique } : {}),
      ...(step.later ? { later: true } : {}),
    })),
    gems: own ? [...e.gems.map((g) => guideGem(g, level, own)), ...extraGems(stage, own, level)] : [],
    gear: own ? gearRows(e.gear, own) : [],
  };
}
