import { describe, expect, it } from 'vitest';
import { applyLogLines, createLogState } from '../../src/core/clientLog';
import { compareGear, normMod } from '../../src/core/compare';
import { gemName } from '../../src/core/gems';
import { parseCharacter, parseItemText } from '../../src/core/pobCode';
import type { Stage } from '../../src/core/types';

const timed = (fn: () => unknown) => {
  const t = performance.now();
  fn();
  return performance.now() - t;
};

describe('untrusted input', () => {
  it('a long run of { with no } is linear (no ReDoS)', () => {
    const evil = '1. ' + '{'.repeat(200_000);
    expect(timed(() => normMod(evil))).toBeLessThan(500);
    expect(timed(() => parseItemText(`Rarity: RARE\nA\nB\nImplicits: 0\n${evil}`))).toBeLessThan(500);
    expect(normMod('{crafted}+5 to Strength')).toBe('+# to Strength');
  });

  it('a __proto__ slot in a PoB code stays a plain key', () => {
    const xml = `<PathOfBuilding2><Build className="Witch" level="1"/><Items><Item id="1">Rarity: RARE
Doom Grip
Rope Cuffs
Implicits: 0
+5 to Strength</Item><Slot name="__proto__" itemId="1"/><Slot name="Gloves" itemId="1"/></Items></PathOfBuilding2>`;
    const snap = parseCharacter(xml, 'now');
    expect(Object.getPrototypeOf(snap.items)).toBeNull();
    expect(Object.hasOwn(snap.items, '__proto__')).toBe(true);
    const stage: Stage = { name: 'x', file: 'x', skills: [], passives: [], gear: [{ slot: 'name', base: 'Rope Cuffs', mods: ['+5 to Strength'] }, { slot: 'Gloves', base: 'Rope Cuffs', mods: ['+5 to Strength'] }] };
    expect(compareGear(stage, snap).map((r) => r.pct)).toEqual([0, 100]);
  });

  it('a log character named __proto__ is its own entry', () => {
    const s = applyLogLines(createLogState(), ['2026/12/13 14:00:00 1 abc [INFO Client 1] : __proto__ (Witch) is now level 3']);
    expect(Object.hasOwn(s.chars, '__proto__')).toBe(true);
    expect(s.chars['__proto__']).toMatchObject({ className: 'Witch', level: 3 });
    expect(({} as Record<string, unknown>).className).toBeUndefined();
  });

  it('inherited object keys are not gem names', () => {
    expect(gemName('constructor')).toBe('constructor');
    expect(gemName('SkillGem__proto__')).toBe('__proto__');
  });
});
