import { gemFamily, gemName, minionName, normGemId } from './gems';
import type { CharItem, CharLogState, CharacterSnapshot, GemInfo, GemRef, GuideSlot, Stage } from './types';

export type GemStatus = 'have' | 'missing' | 'elsewhere' | 'upgrade' | 'upcoming';
/** `own`: the tier the character has in this skill, when it isn't the guide's. */
export interface SupportResult { id: string; name: string; status: GemStatus; levelMin?: number; own?: { id: string; name: string } }
/** `level`: the character's own gem level, when known. `granted`: they have it only from an item, the tree or the weapon type. */
export interface GemResult { skill: string; name: string; status: GemStatus; level?: number; granted?: boolean; levelMin?: number; supports: SupportResult[] }
/** `missing`: guide mod lines the current item lacks, as the guide writes them (`{…}` tags removed); none for a unique slot.
 *  `matched`: the item's own lines for the guide mods it has, with the guide's numbers when they differ.
 *  `from`: the slot the item sits in, when that isn't `slot` (rings and charms fit any slot of their kind). */
export interface GearResult { slot: string; want: string; have?: string; from?: string; baseMatch: boolean; pct: number; missing: string[]; matched: string[]; modsTotal: number; unique: boolean; upcoming?: number; next: boolean }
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

/** The highest tier of `id`'s family in these groups, when it isn't `id`'s own tier. */
function ownTier(id: string, groups: string[][]): Pick<SupportResult, 'own'> {
  const want = gemFamily(id);
  const [best] = groups.flat().filter((g) => gemFamily(g).family === want.family).sort((a, b) => gemFamily(b).tier - gemFamily(a).tier);
  return best && gemFamily(best).tier !== want.tier ? { own: { id: normGemId(best), name: gemName(best) } } : {};
}

/** What PoB says about the gems of `id`'s family in one group. */
function ownInfo(id: string, group: string[], info: GemInfo[] | undefined): GemInfo[] {
  const { family } = gemFamily(id);
  return group.flatMap((g, i) => (info?.[i] && gemFamily(g).family === family ? [info[i]] : []));
}

const gated = (ref: GemRef | { levelMin?: number }, level: number) => (ref.levelMin ?? 0) > level;

function gemResult(ref: GemRef, status: GemStatus) {
  return { id: normGemId(ref.id), name: gemName(ref.id), status, ...(ref.levelMin !== undefined ? { levelMin: ref.levelMin } : {}) };
}

/** `level`: the character's current level; the game log can be ahead of the snapshot. */
export function compareGems(stage: Stage, snap: CharacterSnapshot, level = snap.level): GemResult[] {
  return stage.skills.map((skill) => {
    const found = snap.skillGroups.map((g, i) => ({ g, s: inGroup(skill.id, g), info: ownInfo(skill.id, g, snap.gemInfo?.[i]) })).filter((x) => x.s);
    const own = found.find((x) => x.s === 'have') ?? found[0];
    const status: GemStatus = own?.s ?? (gated(skill, level) ? 'upcoming' : 'missing');
    const ownGroups = found.map((x) => x.g);
    const supports = skill.supports.map((sup): SupportResult => {
      if (ownGroups.length) {
        const here = ownGroups.map((g) => inGroup(sup.id, g));
        if (here.includes('have')) return { ...gemResult(sup, 'have'), ...ownTier(sup.id, ownGroups) };
        if (here.includes('upgrade')) return { ...gemResult(sup, 'upgrade'), ...ownTier(sup.id, ownGroups) };
        if (snap.skillGroups.some((g) => inGroup(sup.id, g))) return gemResult(sup, 'elsewhere');
      }
      // A support can't go in before its skill: it waits for the later of the two gates.
      if (status === 'upcoming') return gemResult({ ...sup, levelMin: Math.max(sup.levelMin ?? 0, skill.levelMin!) }, 'upcoming');
      return gemResult(sup, gated(sup, level) ? 'upcoming' : 'missing');
    });
    const { id, levelMin } = gemResult(skill, status);
    const infos = found.flatMap((x) => x.info);
    // A cut gem's level is the one the player can raise, so it wins over a granted copy.
    const cut = infos.filter((x) => !x.granted);
    const granted = infos.length > 0 && !cut.length;
    const gemLevel = (granted ? infos : cut).reduce((max, x) => Math.max(max, x.level ?? 0), 0);
    const minions = [...new Set(infos.map((x) => minionName(x.minion ?? '')).filter((x) => x !== undefined))];
    return { skill: id, name: gemName(id, minions), status, ...(gemLevel ? { level: gemLevel } : {}), ...(granted ? { granted } : {}), ...(levelMin !== undefined ? { levelMin } : {}), supports };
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

const numbers = (s: string) => s.match(/[+-]?\d+(\.\d+)?%?/g) ?? [];

/** How well one item fills one guide slot. */
function rate(want: GuideSlot, item: CharItem | undefined) {
  if (want.unique) return { baseMatch: false, pct: item?.name === want.unique ? 100 : 0, missing: [], matched: [] };
  if (!item) return { baseMatch: false, pct: 0, missing: want.mods.map(stripTags), matched: [] };
  const baseMatch = !!want.base && (item.base === want.base || item.name.includes(want.base) || sameFlask(want.base, item));
  const have = new Map(item.mods.map((m) => [normMod(m), m]));
  const missing: string[] = [];
  const matched: string[] = [];
  for (const m of want.mods) {
    const own = have.get(normMod(m));
    const guide = stripTags(m);
    if (own === undefined) missing.push(guide);
    else matched.push(own === guide ? own : `${own} (guide: ${numbers(guide).join(', ')})`);
  }
  const pct = want.mods.length ? Math.round((100 * matched.length) / want.mods.length) : baseMatch ? 100 : 0;
  return { baseMatch, pct, missing, matched };
}

/** A charm is its base (Thawing, Amethyst…), so the base outweighs any mods; on a ring it's worth half the mods. */
const POOLS = [
  { slots: ['Ring 1', 'Ring 2'], base: 50 },
  { slots: ['Charm 1', 'Charm 2', 'Charm 3'], base: 1000 },
];

/** Which character slot fills each guide slot: rings and charms go wherever the set as a whole fits best, the rest by name. */
function assignSlots(gear: GuideSlot[], items: CharacterSnapshot['items']): Map<string, string> {
  const out = new Map<string, string>();
  for (const pool of POOLS) {
    const wants = gear.filter((g) => pool.slots.includes(g.slot));
    // A slot listed twice has no single best fit (and a hostile guide could list thousands): keep it slot by slot.
    if (new Set(wants.map((w) => w.slot)).size !== wants.length) continue;
    const owned = pool.slots.filter((s) => Object.hasOwn(items, s));
    let best = { score: -1, picks: [] as (string | undefined)[] };
    const walk = (i: number, score: number, picks: (string | undefined)[]) => {
      const want = wants[i];
      if (!want) {
        if (score > best.score) best = { score, picks };
        return;
      }
      for (const s of owned) {
        if (picks.includes(s)) continue;
        const r = rate(want, items[s]);
        const exact = r.baseMatch || (want.unique && r.pct === 100);
        // Ties: an item stays in its own slot, and a shown item beats an empty row.
        walk(i + 1, score + r.pct + (exact ? pool.base : 0) + (s === want.slot ? 0.1 : 0) + 0.01, [...picks, s]);
      }
      walk(i + 1, score, [...picks, undefined]);
    };
    walk(0, 0, []);
    wants.forEach((w, i) => out.set(w.slot, best.picks[i] ?? ''));
  }
  return out;
}

/** Lowest % first; at the same %, a wrong base before a right one. */
export const byNeed = (a: GearResult, b: GearResult) => a.pct - b.pct || Number(a.baseMatch) - Number(b.baseMatch);

export function compareGear(stage: Stage, snap: CharacterSnapshot, level = snap.level): GearResult[] {
  const slots = assignSlots(stage.gear, snap.items);
  const rows = stage.gear.map((want): GearResult => {
    const from = slots.get(want.slot) ?? want.slot;
    const item = Object.hasOwn(snap.items, from) ? snap.items[from] : undefined;
    return {
      slot: want.slot,
      want: want.unique ?? want.base ?? '',
      ...(item ? { have: item.name } : {}),
      ...(item && from !== want.slot ? { from } : {}),
      ...rate(want, item),
      modsTotal: want.mods.length,
      unique: !!want.unique,
      ...(gated(want, level) ? { upcoming: want.levelMin } : {}),
      next: false,
    };
  });
  const [next] = rows.filter((r) => r.upcoming === undefined && r.pct < 100).sort(byNeed);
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
