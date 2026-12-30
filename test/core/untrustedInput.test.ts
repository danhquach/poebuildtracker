import { describe, expect, it } from 'vitest';
import { applyLogLines, createLogState } from '../../src/core/clientLog';
import { compareGear, normMod } from '../../src/core/compare';
import { gemName } from '../../src/core/gems';
import { parseCharacter, parseItemText } from '../../src/core/pobCode';
import { parseBuildFile } from '../../src/core/buildGuide';
import { evaluate } from '../../src/core/evaluate';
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

  it('a hostile guide with a matching item stays fast', () => {
    const run = (guideMods: string[], ownMods: string[]) => {
      const slots = [0, 1, 2].map((slot_x) => ({ inventory_id: 'Charm1', slot_x, additional_text: ['Ruby Charm', ...guideMods.map((m, i) => `${i + 1}. ${m}`)].join('\n') }));
      const items = [1, 2, 3].map((id) => `<Item id="${id}">Rarity: RARE\nA\nRuby Charm\nImplicits: 0\n${ownMods.join('\n')}</Item>`).join('');
      const xml = `<PathOfBuilding2><Build className="Witch" level="1"/><Items>${items}${[1, 2, 3].map((id) => `<Slot name="Charm ${id}" itemId="${id}"/>`).join('')}</Items></PathOfBuilding2>`;
      const snap = parseCharacter(xml, 'now');
      const stage = parseBuildFile(JSON.stringify({ inventory_slots: slots }), 'x.build');
      return timed(() => evaluate(stage, snap, undefined));
    };
    // Many low copies of one mod, long lines, and many separate groups of four.
    expect(run(Array(30_000).fill('+9 to Strength'), Array(30_000).fill('+5 to Strength'))).toBeLessThan(1000);
    const long = (n: number) => `+${n} ${'1 '.repeat(20_000)}x`;
    expect(run([1, 2, 3, 4].map(long), [1, 2, 3, 4].map(long))).toBeLessThan(1000);
    const groups = (n: number) => Array.from({ length: 40_000 }, (_, i) => `+${n + (i % 4)} to Stat ${'abcdefghij'[Math.floor(i / 4) % 10]}${'k'.repeat(Math.floor(i / 40) % 50)}`);
    expect(run(groups(5), groups(1))).toBeLessThan(1000);
  });

  it('a number too large to hold never shows as NaN', () => {
    const big = `+${'9'.repeat(400)} to Strength`;
    const stage: Stage = { name: 'x', file: 'x', skills: [], passives: [], gear: [{ slot: 'Gloves', base: 'Rope Cuffs', mods: [big] }] };
    const snap = parseCharacter('<PathOfBuilding2/>', 'now');
    snap.items.Gloves = { rarity: 'RARE', name: 'A', base: 'Rope Cuffs', mods: [big] };
    expect(compareGear(stage, snap)[0]!.pct).toBe(100);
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
