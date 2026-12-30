import { describe, expect, it } from 'vitest';
import { compareGems } from '../../src/core/compare';
import { gemName } from '../../src/core/gems';
import { buildState } from '../../src/core/stateExport';
import type { CharacterSnapshot, GemInfo, Stage } from '../../src/core/types';
import { skillNotes, supportText } from '../../src/renderer/format';
import { buildViewModel } from '../../src/renderer/view';

const stage: Stage = { name: 'Act 1', file: 'x.build', gear: [], passives: [], skills: [{ id: 'SkillGemContagion', supports: [{ id: 'SupportGemZenith' }] }] };
const char = (support: string, gemInfo?: GemInfo[][]): CharacterSnapshot => ({
  className: 'Witch', level: 15, skillGroups: [['SkillGemContagion', support]], ...(gemInfo ? { gemInfo } : {}), items: {}, treeNodeCount: 1, looksLikeGuide: false, takenAt: 't',
});
const row = (snap: CharacterSnapshot, s = stage) => compareGems(s, snap)[0]!;

describe('skillNotes', () => {
  it('a known level is shown, the same one as in state.json, and follows a new snapshot', () => {
    for (const level of [3, 12]) {
      const snap = char('SupportGemZenith', [[{ level }, { level: 1 }]]);
      expect(skillNotes(buildViewModel(undefined, stage, snap, undefined).gems[0]!)).toEqual([`Lv ${level}`]);
      expect(buildState({ appVersion: '1', stage, snap }).gems[0]!.level).toBe(level);
    }
  });

  it('an unknown level shows nothing', () => {
    expect(skillNotes(row(char('SupportGemZenith')))).toEqual([]);
    expect(skillNotes(row(char('SupportGemZenith', [[{}, {}]])))).toEqual([]);
  });

  it('a granted skill is marked', () => {
    expect(skillNotes(row(char('SupportGemZenith', [[{ level: 10, granted: true }, {}]])))).toEqual(['Lv 10', 'granted']);
  });

  it('keeps the notes on what to do', () => {
    expect(skillNotes({ status: 'upcoming', levelMin: 20 })).toEqual(['at level 20']);
    expect(skillNotes({ status: 'upgrade', level: 4 })).toEqual(['Lv 4', 'upgrade the tier']);
  });
});

describe('supportText', () => {
  const [one, two] = [gemName('SupportGemZenith'), gemName('SupportGemZenithTwo')];

  it("a higher tier than the guide's is matched under its own name, with its own icon", () => {
    const snap = char('SupportGemZenithTwo');
    const s = row(snap).supports[0]!;
    expect(one).not.toBe(two);
    expect(s.status).toBe('have');
    expect(supportText(s)).toEqual({ name: two, title: `have (guide: ${one})` });
    const icons = { gem: (id: string) => id, item: () => undefined };
    expect(buildViewModel(undefined, stage, snap, undefined, { icons }).gems[0]!.supports[0]!.icon).toBe('SupportGemZenithTwo');
    expect(buildState({ appVersion: '1', stage, snap }).gems[0]!.supports[0]).toEqual({ name: one, have: true, status: 'have', yours: two });
  });

  it("a lower tier keeps the guide's name and says which one is owned", () => {
    const s = row(char('SupportGemZenith'), { ...stage, skills: [{ id: 'SkillGemContagion', supports: [{ id: 'SupportGemZenithTwo' }] }] }).supports[0]!;
    expect(supportText(s)).toEqual({ name: two, title: `upgrade the tier (yours: ${one})` });
  });

  it('the same tier, and a gated support', () => {
    expect(supportText(row(char('SupportGemZenith')).supports[0]!)).toEqual({ name: one, title: 'have' });
    expect(supportText({ id: 'x', name: 'X', status: 'upcoming', levelMin: 9 })).toEqual({ name: 'X', title: 'at level 9' });
  });
});
