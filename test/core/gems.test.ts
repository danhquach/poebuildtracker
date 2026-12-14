import { describe, expect, it } from 'vitest';
import { gemFamily, gemName, normGemId } from '../../src/core/gems';

describe('gem ids', () => {
  it('compares on the last path segment', () => {
    expect(normGemId('Metadata/Items/Gem/SkillGemEntangle')).toBe('SkillGemEntangle');
    expect(normGemId('Metadata/Items/Gems/SkillGemEntangle')).toBe('SkillGemEntangle');
    expect(normGemId('SkillGemEntangle')).toBe('SkillGemEntangle');
  });

  it('reads support tiers', () => {
    expect(gemFamily('Metadata/Items/Gem/SupportGemZenithTwo')).toEqual({ family: 'SupportGemZenith', tier: 2 });
    expect(gemFamily('SupportGemZenithThree')).toEqual({ family: 'SupportGemZenith', tier: 3 });
    expect(gemFamily('SupportGemZenith')).toEqual({ family: 'SupportGemZenith', tier: 1 });
  });

  it('names gems from the PoB table', () => {
    expect(gemName('Metadata/Items/Gems/SupportGemArcaneTempo')).toBe('Rapid Casting I');
    expect(gemName('Metadata/Items/Gems/SupportGemFireInfusion')).toBe('Fire Attunement');
    expect(gemName('Metadata/Items/Gem/SupportGemZenithTwo')).toBe('Zenith II');
  });

  it('de-camels unknown ids', () => {
    expect(gemName('SkillGemNotARealGemXyz')).toBe('Not A Real Gem Xyz');
    expect(gemName('Metadata/Items/Gems/SupportGemMadeUpThing')).toBe('Made Up Thing');
  });
});
