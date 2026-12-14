import type { GearResult, GemResult, PassiveResult } from './compare';

/** Order: missing skills, missing supports, gear below 50% (lowest first), passives not taken, upcoming by level. */
export function nextSteps(gems: GemResult[], gear: GearResult[], passives: PassiveResult): string[] {
  const out: string[] = [];
  const upcoming: { label: string; level: number }[] = [];

  for (const g of gems) if (g.status === 'missing') out.push(`Get ${g.name}`);
  for (const g of gems)
    for (const s of g.supports) if (s.status === 'missing') out.push(`Add ${s.name} to ${g.name}`);

  const low = gear.filter((r) => r.upcoming === undefined && r.pct < 50).sort((a, b) => a.pct - b.pct);
  for (const r of low) out.push(`${r.slot}: ${r.want || 'any'} (${r.pct}%)`);

  if (passives.notTaken) out.push(`${passives.notTaken} guide passive nodes not taken`);

  for (const g of gems) {
    if (g.status === 'upcoming') upcoming.push({ label: g.name, level: g.levelMin! });
    for (const s of g.supports) if (s.status === 'upcoming') upcoming.push({ label: s.name, level: s.levelMin! });
  }
  for (const r of gear) if (r.upcoming !== undefined) upcoming.push({ label: r.want || r.slot, level: r.upcoming });
  upcoming.sort((a, b) => a.level - b.level);
  for (const u of upcoming) out.push(`Upcoming: ${u.label} at level ${u.level}`);

  return out;
}
