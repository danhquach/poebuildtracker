import { byNeed, lowMods, type GearResult, type GemResult } from './compare';
import { passiveNames, type PassiveResult } from './passives';

/** `detail`: a note under the step. `have`: the guide mods the item already has. `low`: those below the guide's value. `mods`: the guide mods to chase, one per line. `brief`: `detail` in a few words, for the window. `later`: an upcoming step. */
export interface Step { text: string; detail?: string; brief?: string; have?: string[]; low?: string[]; mods?: { label: 'missing' | 'needs'; list: string[] }; later?: boolean }

/** A step with what it is about. `gear`: the row behind a gear step. `gem`: the id of the skill behind a gem step. */
export interface StepInfo { step: Step; kind: 'gem' | 'gear' | 'passive'; gear?: GearResult; gem?: string }

function gearStep(r: GearResult): Step {
  const want = r.want || 'any';
  let text: string;
  let detail: string | undefined;
  let mods: Step['mods'];
  if (r.have === undefined) {
    text = `${r.slot}: ${want} (empty)`;
    if (r.missing.length) mods = { label: 'needs', list: r.missing };
  } else if (r.unique) {
    text = `${r.slot}: ${want} (${r.pct}%)`;
    detail = 'unique';
  } else {
    const rightBase = r.baseMatch && r.pct === 0 && r.modsTotal > 0;
    text = rightBase ? `${r.slot}: ${want} (right base, 0/${r.modsTotal} mods)` : `${r.slot}: ${want} (${r.pct}%)`;
    if (r.missing.length) mods = { label: 'missing', list: r.missing };
  }
  if (r.upcoming !== undefined) detail = detail ? `${detail} (guide item at level ${r.upcoming})` : `guide item at level ${r.upcoming}`;
  // Only for an item that fits: "yours is in Charm 1" on a wrong charm would read as owning the right one.
  if (r.from && (r.baseMatch || r.pct > 0)) detail = detail ? `${detail} · yours is in ${r.from}` : `yours is in ${r.from}`;
  const low = lowMods(r);
  const isLow = new Set(low);
  const have = r.matched.filter((m) => !isLow.has(m));
  return { text, ...(detail ? { detail } : {}), ...(have.length ? { have } : {}), ...(low.length ? { low } : {}), ...(mods ? { mods } : {}) };
}

/** Order: missing skills (with their supports), missing supports of owned skills, passives to refund, gear below 50% usable now (lowest first), passives not taken, then
 *  everything the character's level still gates, by level. */
export function stepInfos(gems: GemResult[], gear: GearResult[], passives: PassiveResult): StepInfo[] {
  const out: StepInfo[] = [];
  const upcoming: (StepInfo & { level: number })[] = [];
  const later = (label: string, level: number, about: { gear: GearResult } | { gem: string }) =>
    upcoming.push({ step: { text: `Upcoming: ${label} at level ${level}`, later: true }, kind: 'gear' in about ? 'gear' : 'gem', ...about, level });

  for (const g of gems)
    if (g.status === 'missing') {
      const cut = g.levelMin !== undefined ? `cut an Uncut Skill Gem (guide: from character level ${g.levelMin})` : 'cut an Uncut Skill Gem';
      const sup = g.supports.filter((s) => s.status === 'missing').map((s) => (s.levelMin !== undefined ? `${s.name} (level ${s.levelMin})` : s.name));
      out.push({ kind: 'gem', gem: g.skill, step: { text: `Get ${g.name}`, ...(sup.length ? { detail: `${cut} · then add ${sup.join(', ')}`, brief: `Uncut Skill Gem · ${sup.length} support${sup.length === 1 ? '' : 's'}` } : { detail: cut }) } });
    }
  // A missing skill's supports are part of its own step above.
  for (const g of gems)
    if (g.status !== 'missing') for (const s of g.supports)
      if (s.status === 'missing') out.push({ kind: 'gem', gem: g.skill, step: { text: `Add ${s.name} to ${g.name}`, ...(s.levelMin !== undefined ? { detail: `guide: from character level ${s.levelMin}` } : {}) } });

  const passive = (step: Step) => out.push({ kind: 'passive', step });
  const { offGuide = [], refund = [], missing = [] } = passives;
  if (offGuide.length) passive({ text: `Refund ${passiveNames(offGuide)}`, detail: offGuide.length === 1 ? 'passive not in the guide' : `${offGuide.length} passives not in the guide` });
  if (refund.length) passive({ text: `Refund ${passiveNames(refund)}`, detail: `the guide drops ${refund.length === 1 ? 'this passive' : `these ${refund.length} passives`} by this stage` });

  const low = gear.filter((r) => r.pct < 50).sort(byNeed);
  for (const r of low) if (r.upcoming === undefined) out.push({ kind: 'gear', gear: r, step: gearStep(r) });

  if (missing.length) passive({ text: `${missing.length} guide passive ${missing.length === 1 ? 'node' : 'nodes'} not taken`, ...(missing.some((n) => n.name) ? { detail: passiveNames(missing) } : {}) });

  for (const g of gems) {
    if (g.status === 'upcoming') later(g.name, g.levelMin!, { gem: g.skill });
    for (const s of g.supports) if (s.status === 'upcoming') later(s.name, s.levelMin!, { gem: g.skill });
  }
  for (const r of gear) if (r.upcoming !== undefined && r.pct >= 50) later(r.want || r.slot, r.upcoming, { gear: r });
  // A gated slot whose current item is under 50% keeps its mod list, so it can still guide an interim item.
  for (const r of low) if (r.upcoming !== undefined) upcoming.push({ kind: 'gear', gear: r, step: { ...gearStep(r), later: true }, level: r.upcoming });
  upcoming.sort((a, b) => a.level - b.level);
  for (const { level: _level, ...info } of upcoming) out.push(info);

  return out;
}

export const nextSteps = (gems: GemResult[], gear: GearResult[], passives: PassiveResult): Step[] => stepInfos(gems, gear, passives).map((s) => s.step);
