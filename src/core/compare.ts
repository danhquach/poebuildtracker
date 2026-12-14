import { gemFamily, gemName, normGemId } from './gems';
import type { CharLogState, CharacterSnapshot, GemRef, Stage } from './types';

export type GemStatus = 'have' | 'missing' | 'elsewhere' | 'upgrade' | 'upcoming';
export interface SupportResult { id: string; name: string; status: GemStatus; levelMin?: number }
export interface GemResult { skill: string; name: string; status: GemStatus; levelMin?: number; supports: SupportResult[] }
/** `missing`: guide mod lines the current item lacks, as the guide writes them (`{…}` tags removed); none for a unique slot. */
export interface GearResult { slot: string; want: string; have?: string; baseMatch: boolean; pct: number; missing: string[]; modsTotal: number; unique: boolean; upcoming?: number; next: boolean }
/** `allocated`: with no log data, the PoB tree count − 1 (the class start node), shown as "allocated (from PoB)". */
export interface PassiveResult { taken?: number; total: number; notTaken?: number; since?: string; allocated?: number }

/** 'have' if the group holds the family at the same or a higher tier, 'upgrade' if only lower, else undefined. */
function inGroup(id: string, group: string[]): 'have' | 'upgrade' | undefined {
  const want = gemFamily(id);
  let best: 'have' | 'upgrade' | undefined;
  for (const g of group) {
    const got = gemFamily(g);
    if (got.family !== want.family) continue;
    if (got.tier >= want.tier) return 'have';
    best = 'upgrade';
  }
  return best;
}

const gated = (ref: GemRef | { levelMin?: number }, level: number) => (ref.levelMin ?? 0) > level;

function gemResult(ref: GemRef, status: GemStatus) {
  return { id: normGemId(ref.id), name: gemName(ref.id), status, ...(ref.levelMin !== undefined ? { levelMin: ref.levelMin } : {}) };
}

export function compareGems(stage: Stage, snap: CharacterSnapshot): GemResult[] {
  return stage.skills.map((skill) => {
    const found = snap.skillGroups.map((g) => ({ g, s: inGroup(skill.id, g) })).filter((x) => x.s);
    const own = found.find((x) => x.s === 'have') ?? found[0];
    const status: GemStatus = own?.s ?? (gated(skill, snap.level) ? 'upcoming' : 'missing');
    const ownGroups = found.map((x) => x.g);
    const supports = skill.supports.map((sup): SupportResult => {
      if (ownGroups.length) {
        const here = ownGroups.map((g) => inGroup(sup.id, g));
        if (here.includes('have')) return gemResult(sup, 'have');
        if (here.includes('upgrade')) return gemResult(sup, 'upgrade');
        if (snap.skillGroups.some((g) => inGroup(sup.id, g))) return gemResult(sup, 'elsewhere');
      }
      // A support can't go in before its skill: it waits for the later of the two gates.
      if (status === 'upcoming') return gemResult({ ...sup, levelMin: Math.max(sup.levelMin ?? 0, skill.levelMin!) }, 'upcoming');
      return gemResult(sup, gated(sup, snap.level) ? 'upcoming' : 'missing');
    });
    const { id, name, levelMin } = gemResult(skill, status);
    return { skill: id, name, status, ...(levelMin !== undefined ? { levelMin } : {}), supports };
  });
}

/** Numbers become `#`, the sign stays: "+6% to Cold Resistance" → "+#% to Cold Resistance". */
export function normMod(s: string): string {
  // `[^{}]`, not `[^}]`: a long run of `{` with no `}` would otherwise take quadratic time.
  return s.replace(/\{[^{}]*\}/g, '').replace(/\d+(\.\d+)?/g, '#').trim();
}

/** A flask slot wants a kind, not a tier: any Life Flask fills a Life Flask slot. Charms need the exact charm. */
function sameFlask(want: string, item: { name: string; base: string }): boolean {
  const kind = /\b(Life|Mana) Flask\b/.exec(want)?.[0];
  return !!kind && (item.base.includes(kind) || item.name.includes(kind));
}

const stripTags = (s: string) => s.replace(/\{[^{}]*\}/g, '').trim();

export function compareGear(stage: Stage, snap: CharacterSnapshot): GearResult[] {
  const rows = stage.gear.map((want) => {
    const item = Object.hasOwn(snap.items, want.slot) ? snap.items[want.slot] : undefined;
    const upcoming = gated(want, snap.level) ? want.levelMin : undefined;
    let baseMatch = false;
    let pct = 0;
    let missing = want.unique ? [] : want.mods.map(stripTags);
    if (item && want.unique) {
      pct = item.name === want.unique ? 100 : 0;
    } else if (item) {
      baseMatch = !!want.base && (item.base === want.base || item.name.includes(want.base) || sameFlask(want.base, item));
      const have = new Set(item.mods.map(normMod));
      missing = want.mods.filter((m) => !have.has(normMod(m))).map(stripTags);
      pct = want.mods.length
        ? Math.round((100 * want.mods.filter((m) => have.has(normMod(m))).length) / want.mods.length)
        : baseMatch ? 100 : 0;
    }
    return {
      slot: want.slot,
      want: want.unique ?? want.base ?? '',
      ...(item ? { have: item.name } : {}),
      baseMatch,
      pct,
      missing,
      modsTotal: want.mods.length,
      unique: !!want.unique,
      ...(upcoming !== undefined ? { upcoming } : {}),
      next: false,
    };
  });
  let next: GearResult | undefined;
  for (const r of rows) if (r.upcoming === undefined && r.pct < 100 && (!next || r.pct < next.pct)) next = r;
  if (next) next.next = true;
  return rows;
}

/** `since`: when the log starts; allocations before that aren't in the log. `treeNodeCount`: the snapshot's, used when there's no log data. */
export function comparePassives(stage: Stage, log?: CharLogState, opts: { since?: string; treeNodeCount?: number } = {}): PassiveResult {
  const { since, treeNodeCount } = opts;
  const total = stage.passives.length;
  if (!log) return { total, ...(treeNodeCount ? { allocated: treeNodeCount - 1 } : {}) };
  const taken = stage.passives.filter((p) => log.passives.has(p)).length;
  return { taken, total, notTaken: total - taken, ...(since ? { since } : {}) };
}

/** Review Focus 3: a snapshot of another class, or a character that leveled since the paste.
 *  A class mismatch means the log is on another character, so its level says nothing about staleness. */
export function checkBinding(snap: CharacterSnapshot, log?: CharLogState): { ok: boolean; reason?: 'class-mismatch' | 'stale' } {
  if (!log) return { ok: true };
  if (log.className !== snap.className && log.className !== snap.ascendClassName) return { ok: false, reason: 'class-mismatch' };
  if (log.level > snap.level) return { ok: false, reason: 'stale' };
  return { ok: true };
}
