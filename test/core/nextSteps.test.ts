import { describe, expect, it } from 'vitest';
import type { GearResult, GemResult } from '../../src/core/compare';
import { nextSteps } from '../../src/core/nextSteps';

const gear = (slot: string, want: string, pct: number, upcoming?: number): GearResult => ({
  slot, want, baseMatch: false, pct, missing: [], modsTotal: 0, next: false, ...(upcoming !== undefined ? { upcoming } : {}),
});

describe('nextSteps', () => {
  it('orders and words the steps', () => {
    const gems: GemResult[] = [
      { skill: 'SkillGemContagion', name: 'Contagion', status: 'have', supports: [{ id: 'SupportGemX', name: 'Magnified Area', status: 'missing' }] },
      { skill: 'SkillGemSniper', name: 'Skeletal Sniper', status: 'missing', supports: [{ id: 'SupportGemFire', name: 'Fire Attunement', status: 'missing' }] },
      { skill: 'SkillGemBone', name: 'Bonestorm', status: 'upcoming', levelMin: 14, supports: [{ id: 'SupportGemY', name: 'Pierce', status: 'upcoming', levelMin: 20 }] },
      { skill: 'SkillGemZ', name: 'Zenith Skill', status: 'have', supports: [{ id: 'SupportGemE', name: 'Elsewhere Gem', status: 'elsewhere' }, { id: 'SupportGemU', name: 'Up Gem', status: 'upgrade' }] },
    ];
    const rows = [gear('Helmet', 'Twig Circlet', 33), gear('Weapon 1', 'Withered Wand', 0), gear('Body Armour', 'Feathered Robe', 50), gear('Boots', 'Lattice Sandals', 0, 16)];
    expect(nextSteps(gems, rows, { total: 47, taken: 30, notTaken: 17 })).toEqual([
      'Get Skeletal Sniper',
      'Add Magnified Area to Contagion',
      'Add Fire Attunement to Skeletal Sniper',
      'Weapon 1: Withered Wand (0%)',
      'Helmet: Twig Circlet (33%)',
      '17 guide passive nodes not taken',
      'Upcoming: Bonestorm at level 14',
      'Upcoming: Lattice Sandals at level 16',
      'Upcoming: Pierce at level 20',
    ]);
  });

  it('nothing to do → no steps; unknown passives add no step', () => {
    expect(nextSteps([], [gear('Helmet', 'Twig Circlet', 100)], { total: 18 })).toEqual([]);
  });
});
