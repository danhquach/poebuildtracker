import { describe, expect, it } from 'vitest';
import type { GearResult, GemResult } from '../../src/core/compare';
import { nextSteps } from '../../src/core/nextSteps';

const gear = (slot: string, want: string, pct: number, o: Partial<GearResult> = {}): GearResult => ({
  slot, want, baseMatch: false, pct, missing: [], modsTotal: 0, unique: false, next: false, ...o,
});

describe('nextSteps', () => {
  it('orders the steps and adds what to chase', () => {
    const gems: GemResult[] = [
      { skill: 'SkillGemContagion', name: 'Contagion', status: 'have', supports: [{ id: 'SupportGemX', name: 'Magnified Area', status: 'missing' }] },
      { skill: 'SkillGemSniper', name: 'Skeletal Sniper', status: 'missing', levelMin: 3, supports: [{ id: 'SupportGemFire', name: 'Fire Attunement', status: 'missing', levelMin: 5 }] },
      { skill: 'SkillGemBone', name: 'Bonestorm', status: 'upcoming', levelMin: 14, supports: [{ id: 'SupportGemY', name: 'Pierce', status: 'upcoming', levelMin: 20 }] },
      { skill: 'SkillGemZ', name: 'Zenith Skill', status: 'have', supports: [{ id: 'SupportGemE', name: 'Elsewhere Gem', status: 'elsewhere' }, { id: 'SupportGemU', name: 'Up Gem', status: 'upgrade' }] },
    ];
    const rows = [
      gear('Helmet', 'Twig Circlet', 33, { have: 'Hat', missing: ['+30 to maximum Life', '+6% to Cold Resistance'], modsTotal: 3 }),
      gear('Weapon 1', 'Withered Wand', 0, { have: 'Sample Edge', baseMatch: true, missing: ['a', 'b', 'c'], modsTotal: 3 }),
      gear('Body Armour', 'Feathered Robe', 50, { modsTotal: 2, missing: ['x'] }),
      gear('Boots', 'Lattice Sandals', 100, { upcoming: 16, modsTotal: 1 }),
    ];
    expect(nextSteps(gems, rows, { total: 47, taken: 30, notTaken: 17 })).toEqual([
      { text: 'Get Skeletal Sniper', detail: 'cut an Uncut Skill Gem (guide: from character level 3)' },
      { text: 'Add Magnified Area to Contagion' },
      { text: 'Add Fire Attunement to Skeletal Sniper', detail: 'guide: from character level 5' },
      { text: 'Weapon 1: Withered Wand (right base, 0/3 mods)', mods: { label: 'missing', list: ['a', 'b', 'c'] } },
      { text: 'Helmet: Twig Circlet (33%)', mods: { label: 'missing', list: ['+30 to maximum Life', '+6% to Cold Resistance'] } },
      { text: '17 guide passive nodes not taken' },
      { text: 'Upcoming: Bonestorm at level 14', later: true },
      { text: 'Upcoming: Lattice Sandals at level 16', later: true },
      { text: 'Upcoming: Pierce at level 20', later: true },
    ]);
  });

  it('a skill with no level gate still says how to get it', () => {
    const gems: GemResult[] = [{ skill: 'SkillGemSpark', name: 'Spark', status: 'missing', supports: [] }];
    expect(nextSteps(gems, [], { total: 0 })).toEqual([{ text: 'Get Spark', detail: 'cut an Uncut Skill Gem' }]);
  });

  it('empty slot, unique, and the +K more cut', () => {
    const rows = [
      gear('Helmet', 'Iron Hat', 0, { missing: ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'], modsTotal: 6 }),
      gear('Amulet', 'The Everlasting Gaze', 0, { have: 'Some Amulet', unique: true }),
      gear('Belt', '', 0, { missing: [], modsTotal: 0 }),
    ];
    expect(nextSteps([], rows, { total: 0 })).toEqual([
      { text: 'Helmet: Iron Hat (empty)', mods: { label: 'needs', list: ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'] } },
      { text: 'Amulet: The Everlasting Gaze (0%)', detail: 'unique' },
      { text: 'Belt: any (empty)' },
    ]);
  });

  it('a gated slot under 50% lists what the current item lacks, once, with the level', () => {
    const rows = [gear('Boots', 'Lattice Sandals', 25, { have: 'Sample Road', upcoming: 16, missing: ['+11% to Lightning Resistance'], modsTotal: 4 })];
    expect(nextSteps([], rows, { total: 0 })).toEqual([
      { text: 'Boots: Lattice Sandals (25%)', detail: 'guide item at level 16', mods: { label: 'missing', list: ['+11% to Lightning Resistance'] } },
    ]);
  });

  it('nothing to do → no steps; unknown passives add no step', () => {
    expect(nextSteps([], [gear('Helmet', 'Twig Circlet', 100, { have: 'x', modsTotal: 1 })], { total: 18 })).toEqual([]);
  });
});
