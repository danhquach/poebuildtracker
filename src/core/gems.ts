import gemNames from './gemNames.json';
import minionNames from './minionNames.json';

const NAMES: Record<string, string> = gemNames;
const MINIONS: Record<string, string> = minionNames;

/** A spectre's or companion's monster id → its name; undefined for any other minion. */
export function minionName(id: string): string | undefined {
  const key = id.replace(/^Metadata\/Monsters\//, '');
  return Object.hasOwn(MINIONS, key) ? MINIONS[key] : undefined;
}

/** Compare gems on the last path segment: sources mix `Metadata/Items/Gem/` and `.../Gems/`. */
export function normGemId(id: string): string {
  return id.slice(id.lastIndexOf('/') + 1);
}

/** The character level each skill gem level needs, from level 1: the same for every skill gem in PoB's data but four. */
const LEVEL_NEEDS = [0, 3, 6, 10, 14, 18, 22, 26, 31, 36, 41, 46, 52, 58, 64, 66, 72, 78, 84, 90];
const OTHER_NEEDS = new Set(['SkillGemDetonateMinion', 'SkillGemPinnacleOfPower', 'SkillGemCastOnMeleeKill', 'SkillGemCastOnMeleeStun']);

/** The highest level of a skill gem a character can use, by character level alone; undefined for a gem with its own rules. */
export function maxGemLevel(id: string, characterLevel: number): number | undefined {
  if (OTHER_NEEDS.has(normGemId(id))) return undefined;
  return LEVEL_NEEDS.filter((need) => need <= characterLevel).length || undefined;
}

/** `SupportGemZenithTwo` → family `SupportGemZenith`, tier 2. No suffix = tier 1. */
export function gemFamily(id: string): { family: string; tier: 1 | 2 | 3 } {
  const n = normGemId(id);
  const m = /^(.+?)(Two|Three)$/.exec(n);
  if (!m) return { family: n, tier: 1 };
  return { family: m[1]!, tier: m[2] === 'Two' ? 2 : 3 };
}

/** Display name from the bundled PoB table, else the id de-camelled (`SkillGemFrostBomb` → "Frost Bomb").
 *  `minions` fill a name's placeholder ("Spectre: {0}" → "Spectre: Vaal Guard"); with none it is dropped ("Spectre"). */
export function gemName(id: string, minions: string[] = []): string {
  const n = normGemId(id);
  const known = Object.hasOwn(NAMES, n) ? NAMES[n] : undefined;
  if (known) return minions.length ? known.replace('{0}', () => minions.join(', ')) : known.replace(/:?\s*\{0\}/, '');
  return n
    .replace(/^(SkillGem|SupportGem)/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
}
