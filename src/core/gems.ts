import gemNames from './gemNames.json';

const NAMES: Record<string, string> = gemNames;

/** Compare gems on the last path segment: sources mix `Metadata/Items/Gem/` and `.../Gems/`. */
export function normGemId(id: string): string {
  return id.slice(id.lastIndexOf('/') + 1);
}

/** `SupportGemZenithTwo` → family `SupportGemZenith`, tier 2. No suffix = tier 1. */
export function gemFamily(id: string): { family: string; tier: 1 | 2 | 3 } {
  const n = normGemId(id);
  const m = /^(.+?)(Two|Three)$/.exec(n);
  if (!m) return { family: n, tier: 1 };
  return { family: m[1]!, tier: m[2] === 'Two' ? 2 : 3 };
}

/** Display name from the bundled PoB table, else the id de-camelled (`SkillGemFrostBomb` → "Frost Bomb"). */
export function gemName(id: string): string {
  const n = normGemId(id);
  const known = Object.hasOwn(NAMES, n) ? NAMES[n] : undefined;
  if (known) return known;
  return n
    .replace(/^(SkillGem|SupportGem)/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
}
