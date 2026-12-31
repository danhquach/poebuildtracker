import { describe, expect, it } from 'vitest';
import type { GearResult, GemResult } from '../../src/core/compare';
import { nextSteps } from '../../src/core/nextSteps';

const gear = (slot: string, want: string, pct: number, o: Partial<GearResult> = {}): GearResult => ({
  slot, want, baseMatch: false, pct, missing: [], matched: [], mods: [], modsTotal: 0, unique: false, next: false, ...o,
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
    expect(nextSteps(gems, rows, { total: 47, taken: 30, missing: Array.from({ length: 17 }, (_, i) => ({ id: `n${i}` })) })).toEqual([
      { text: 'Get Skeletal Sniper', detail: 'cut an Uncut Skill Gem (guide: from character level 3) · then add Fire Attunement (level 5)', brief: 'Uncut Skill Gem · 1 support' },
      { text: 'Add Magnified Area to Contagion' },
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

  it('gear usable now comes before level-gated gear, whatever the %', () => {
    const rows = [
      gear('Flask 1', 'Transcendent Life Flask', 0, { have: 'f', baseMatch: true, upcoming: 50, modsTotal: 2 }),
      gear('Charm 1', 'Thawing Charm', 0, { have: 'c', baseMatch: true, modsTotal: 1 }),
      gear('Ring 2', 'Topaz Ring', 17, { have: 'r', modsTotal: 6 }),
      gear('Belt', 'Linen Belt', 0, { have: 'b', modsTotal: 1 }),
      gear('Boots', 'Lattice Sandals', 100, { upcoming: 45, modsTotal: 1 }),
    ];
    expect(nextSteps([], rows, { total: 5, taken: 3, missing: Array.from({ length: 2 }, (_, i) => ({ id: `n${i}` })) }).map((s) => [s.text, !!s.later])).toEqual([
      ['Belt: Linen Belt (0%)', false],
      ['Charm 1: Thawing Charm (right base, 0/1 mods)', false],
      ['Ring 2: Topaz Ring (17%)', false],
      ['2 guide passive nodes not taken', false],
      ['Upcoming: Lattice Sandals at level 45', true],
      ['Flask 1: Transcendent Life Flask (right base, 0/2 mods)', true],
    ]);
  });

  it('a gear step lists the mods the item already has and the slot it is in', () => {
    const rows = [gear('Ring 2', 'Topaz Ring', 33, { have: 'r', from: 'Ring 1', matched: ['+9 to Strength (guide: +13)'], missing: ['a', 'b'], modsTotal: 3 })];
    expect(nextSteps([], rows, { total: 0 })).toEqual([
      { text: 'Ring 2: Topaz Ring (33%)', detail: 'yours is in Ring 1', have: ['+9 to Strength (guide: +13)'], mods: { label: 'missing', list: ['a', 'b'] } },
    ]);
  });

  it('a low mod is listed apart from the ones at the guide value', () => {
    const mods = [{ guide: '+100 to maximum Life', yours: '+5 to maximum Life', pct: 5 }, { guide: '+6% to Fire Resistance', yours: '+6% to Fire Resistance', pct: 100 }, { guide: 'a', pct: 0 }];
    const low = '+5 to maximum Life (guide: +100)';
    expect(nextSteps([], [gear('Boots', 'Lattice Sandals', 35, { have: 'b', mods, matched: [low, '+6% to Fire Resistance'], missing: ['a'], modsTotal: 3 })], { total: 0 })).toEqual([
      { text: 'Boots: Lattice Sandals (35%)', have: ['+6% to Fire Resistance'], low: [low], mods: { label: 'missing', list: ['a'] } },
    ]);
  });

  it('a wrong item from another slot gets no "yours is in" note', () => {
    expect(nextSteps([], [gear('Charm 2', 'Amethyst Charm', 0, { have: 'Sapphire Charm', from: 'Charm 1' })], { total: 0 })).toEqual([{ text: 'Charm 2: Amethyst Charm (0%)' }]);
  });

  it('a gated slot under 50% lists what the current item lacks, once, with the level', () => {
    const rows = [gear('Boots', 'Lattice Sandals', 25, { have: 'Sample Road', upcoming: 16, missing: ['+11% to Lightning Resistance'], modsTotal: 4 })];
    expect(nextSteps([], rows, { total: 0 })).toEqual([
      { text: 'Boots: Lattice Sandals (25%)', detail: 'guide item at level 16', mods: { label: 'missing', list: ['+11% to Lightning Resistance'] }, later: true },
    ]);
  });

  it('nodes to refund come by name before gear, missing ones after it', () => {
    const [a, b, c] = [{ id: 'a', name: 'Raw Power' }, { id: 'b', name: 'Spell Damage' }, { id: 'c', name: 'Spell Damage' }];
    const steps = nextSteps([], [gear('Helmet', 'Iron Hat', 0)], { total: 9, taken: 1, offGuide: [b, a, c], refund: [a], missing: [c] });
    expect(steps).toEqual([
      { text: 'Refund Spell Damage ×2, Raw Power', detail: '3 passives not in the guide' },
      { text: 'Refund Raw Power', detail: 'the guide drops this passive by this stage' },
      { text: 'Helmet: Iron Hat (empty)' },
      { text: '1 guide passive node not taken', detail: 'Spell Damage' },
    ]);
  });

  it('nothing to do → no steps; unknown passives add no step', () => {
    expect(nextSteps([], [gear('Helmet', 'Twig Circlet', 100, { have: 'x', modsTotal: 1 })], { total: 18 })).toEqual([]);
  });
});
