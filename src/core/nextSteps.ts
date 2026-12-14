import type { GearResult, GemResult, PassiveResult } from './compare';

/** `detail`: what to chase, shown under the step. `later`: an upcoming step. */
export interface Step { text: string; detail?: string; later?: boolean }

const MAX_MODS = 4;

function modList(mods: string[]): string {
  const shown = mods.slice(0, MAX_MODS).join(', ');
  return mods.length > MAX_MODS ? `${shown}, +${mods.length - MAX_MODS} more` : shown;
}

function gearStep(r: GearResult): Step {
  const want = r.want || 'any';
  let text: string;
  let detail: string | undefined;
  if (r.have === undefined) {
    text = `${r.slot}: ${want} (empty)`;
    if (r.missing.length) detail = `needs: ${modList(r.missing)}`;
  } else if (r.unique) {
    text = `${r.slot}: ${want} (${r.pct}%)`;
    detail = 'unique';
  } else {
    const rightBase = r.baseMatch && r.pct === 0 && r.modsTotal > 0;
    text = rightBase ? `${r.slot}: ${want} (right base, 0/${r.modsTotal} mods)` : `${r.slot}: ${want} (${r.pct}%)`;
    if (r.missing.length) detail = `missing: ${modList(r.missing)}`;
  }
  if (r.upcoming !== undefined) detail = `${detail ?? ''} (guide item at level ${r.upcoming})`.trim();
  return detail ? { text, detail } : { text };
}

/** Order: missing skills, missing supports, gear below 50% (lowest first), passives not taken, upcoming by level. */
export function nextSteps(gems: GemResult[], gear: GearResult[], passives: PassiveResult): Step[] {
  const out: Step[] = [];
  const upcoming: { label: string; level: number }[] = [];

  for (const g of gems)
    if (g.status === 'missing')
      out.push({ text: `Get ${g.name}`, detail: g.levelMin !== undefined ? `cut an Uncut Skill Gem (guide: from character level ${g.levelMin})` : 'cut an Uncut Skill Gem' });
  for (const g of gems)
    for (const s of g.supports)
      if (s.status === 'missing') out.push({ text: `Add ${s.name} to ${g.name}`, ...(s.levelMin !== undefined ? { detail: `guide: from character level ${s.levelMin}` } : {}) });

  // A gated slot whose current item is under 50% is a gear step (with its level), not an Upcoming line.
  const low = gear.filter((r) => r.pct < 50).sort((a, b) => a.pct - b.pct);
  for (const r of low) out.push(gearStep(r));

  if (passives.notTaken) out.push({ text: `${passives.notTaken} guide passive nodes not taken` });

  for (const g of gems) {
    if (g.status === 'upcoming') upcoming.push({ label: g.name, level: g.levelMin! });
    for (const s of g.supports) if (s.status === 'upcoming') upcoming.push({ label: s.name, level: s.levelMin! });
  }
  for (const r of gear) if (r.upcoming !== undefined && r.pct >= 50) upcoming.push({ label: r.want || r.slot, level: r.upcoming });
  upcoming.sort((a, b) => a.level - b.level);
  for (const u of upcoming) out.push({ text: `Upcoming: ${u.label} at level ${u.level}`, later: true });

  return out;
}
