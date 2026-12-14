import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { groupGuides, parseBuildFile } from '../../src/core/buildGuide';

function load(dir: string, folder = 'BuildPlanner') {
  const base = new URL(`../fixtures/${dir}/`, import.meta.url);
  return readdirSync(base)
    .filter((f) => f.endsWith('.build'))
    .map((f) => ({ path: `${folder}/${f}`, folder, content: readFileSync(new URL(f, base), 'utf8') }));
}
const ed = load('ed-contagion');
const edAct1 = ed.find((f) => f.path.includes('Act 1 - '))!;

describe('grouping', () => {
  it("titles come from the files' own names, not the link (Mobalytics links point at another build)", () => {
    expect(groupGuides(ed)[0]!.title).toBe('[0.5.5] ED Contagion Campaign Le');
    const [plants] = groupGuides(load('plants'));
    expect(plants!.title).toBe('[0.5.5] Plants Oracle League Sta');
    expect(plants!.stages).toHaveLength(7);
  });

  it('two guides with the same link but different names stay separate', () => {
    const other = ed.map((f) => ({ ...f, path: f.path.replace('ED Contagion Campaign Le', 'Other Guide'), content: f.content.replace(/ED Contagion Campaign Le/g, 'Other Guide') }));
    const guides = groupGuides([...ed, ...other]);
    expect(guides.map((g) => g.title).sort()).toEqual(['[0.5.5] ED Contagion Campaign Le', '[0.5.5] Other Guide']);
    expect(new Set(guides.map((g) => g.key)).size).toBe(2);
    expect(guides.every((g) => g.stages.length === 4)).toBe(true);
  });

  it('the same guide in the Build Planner and imported → one guide, each stage once', () => {
    const guides = groupGuides([...ed, ...load('ed-contagion', 'guides/ed')]);
    expect(guides).toHaveLength(1);
    expect(guides[0]!.stages.map((s) => s.name)).toEqual(['Act 1', 'Act 2', 'Act 3', 'Act 4']);
  });

  it('groups Plants by link despite different file-name suffixes', () => {
    const guides = groupGuides(load('plants', 'BuildPlanner/[1.0] Plants Oracle League Starter'));
    expect(guides).toHaveLength(1);
    expect(guides[0]!.stages.map((s) => s.name)).toEqual(['ACT 1', 'ACT 2', 'ACT 3', 'ACT 4', 'Interludes', 'Endgame', 'Expensive Uber Endgame']);
    expect(guides[0]!.title).toBe('[0.5.5] Plants Oracle League Sta');
  });

  it('groups ED Contagion loose files into one guide', () => {
    const guides = groupGuides([...ed].reverse());
    expect(guides).toHaveLength(1);
    expect(guides[0]!.ascendancy).toBe('Witch3');
    expect(guides[0]!.stages.map((s) => s.name)).toEqual(['Act 1', 'Act 2', 'Act 3', 'Act 4']);
    expect(guides[0]!.skipped).toEqual([]);
  });

  it('keeps two guides in one folder apart', () => {
    const plants = load('plants');
    expect(groupGuides([...ed, ...plants])).toHaveLength(2);
  });

  it('falls back to the folder when link is missing', () => {
    const guides = groupGuides([
      { path: 'F/Act 1 - x.build', folder: 'F', content: '{"skills":[]}' },
      { path: 'F/Act 2 - x.build', folder: 'F', content: '{"skills":[]}' },
    ]);
    expect(guides).toHaveLength(1);
    expect(guides[0]).toMatchObject({ key: 'F#x', title: 'x' });
  });

  it('skips a bad and an empty file with a notice (Review Focus 5)', () => {
    const bad = { path: 'BuildPlanner/Bad - y.build', folder: 'BuildPlanner', content: '{not json' };
    const empty = { path: 'BuildPlanner/Empty - z.build', folder: 'BuildPlanner', content: '' };
    const guides = groupGuides([bad, ...ed, empty]);
    expect(guides).toHaveLength(1);
    expect(guides[0]!.stages).toHaveLength(4);
    expect(guides[0]!.skipped).toEqual([bad.path, empty.path]);
  });
});

describe('stage file', () => {
  const act1 = parseBuildFile(edAct1.content, edAct1.path);

  it('names the stage from the file name', () => {
    expect(act1.name).toBe('Act 1');
    expect(act1.file).toBe('Act 1 - [0.5.5] ED Contagion Campaign Le.build');
  });

  it('reads skills with linked gems and level gates', () => {
    expect(act1.skills).toHaveLength(7);
    expect(act1.skills[0]).toEqual({
      id: 'SkillGemEssenceDrain',
      levelMin: 6,
      supports: [{ id: 'SupportGemChain' }, { id: 'SupportGemZenith' }],
    });
  });

  it('maps Offhand1 to Weapon 2 and reads base + mods', () => {
    expect(act1.gear).toContainEqual({ slot: 'Weapon 2', base: 'Rattling Sceptre', mods: ['20% increased Spirit'], levelMin: 1 });
    expect(act1.gear.find((g) => g.slot === 'Helmet')!.mods).toEqual(['+10 to maximum Life', '+6% to Cold Resistance', '+10 to maximum Energy Shield']);
  });

  it('maps flasks and charms by position', () => {
    expect(act1.gear.find((g) => g.slot === 'Flask 1')!.base).toBe('Medium Life Flask');
    expect(act1.gear.find((g) => g.slot === 'Flask 2')!.base).toBe('Medium Mana Flask');
    expect(act1.gear.find((g) => g.slot === 'Charm 1')!.base).toBe('Sapphire Charm');
  });

  it('counts distinct passives', () => {
    expect(act1.passives).toHaveLength(18);
  });

  it('drops Ascendancy*Start and keeps other ascendancy nodes', () => {
    const plants = load('plants');
    const act2 = plants.find((f) => f.path.includes('ACT 2 - '))!;
    const p = parseBuildFile(act2.content, act2.path).passives;
    expect(p).not.toContain('AscendancyDruid1Start');
    expect(p).toContain('AscendancyDruid1Notable2');
    expect(new Set(p).size).toBe(p.length);
  });

  it('a unique sets unique and leaves base undefined', () => {
    const plants = load('plants');
    const end = plants.find((f) => f.path.includes('Endgame - [0.5.5] Plants Oracle League S'))!;
    const uniques = parseBuildFile(end.content, end.path).gear.filter((g) => g.unique);
    expect(uniques.map((g) => g.unique)).toContain('Nightscale');
    for (const g of uniques) expect(g.base).toBeUndefined();
  });

  it('keeps a skill gem listed as a support as a linked gem', () => {
    const s = parseBuildFile(
      JSON.stringify({ skills: [{ id: 'Metadata/Items/Gems/SkillGemBlasphemy', support_skills: [{ id: 'Metadata/Items/Gems/SkillGemTemporalChains' }] }] }),
      'Act 1 - x.build',
    );
    expect(s.skills[0]!.supports).toEqual([{ id: 'SkillGemTemporalChains' }]);
  });

  it('throws on invalid JSON', () => {
    expect(() => parseBuildFile('{not json', 'x.build')).toThrow();
    expect(() => parseBuildFile('', 'x.build')).toThrow();
  });
});
