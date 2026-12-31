import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { groupGuides } from '../../src/core/buildGuide';
import { applyLogLines, createLogState } from '../../src/core/clientLog';
import { gemName } from '../../src/core/gems';
import { decodePobCode, parseCharacter } from '../../src/core/pobCode';
import { buildState } from '../../src/core/stateExport';
import type { CharacterSnapshot, Stage } from '../../src/core/types';
import { buildViewModel } from '../../src/renderer/view';

const fx = (f: string) => readFileSync(new URL(`../fixtures/${f}`, import.meta.url), 'utf8');
const load = (dir: string) => groupGuides(readdirSync(new URL(`../fixtures/${dir}`, import.meta.url)).map((f) => ({ path: f, folder: dir, content: fx(`${dir}/${f}`) })))[0]!;
const guide = load('ed-contagion');
const act1 = guide.stages[0]!;
const xml = decodePobCode(fx('pob-sample-character.txt').trim());
const snap = parseCharacter(xml, '2026-12-14T10:00:00.000Z');
const log = applyLogLines(createLogState(), fx('client.txt').split('\n'));
const input = { appVersion: '1.2.3', guide, stage: act1, snap, log };

const stage = (s: Partial<Stage>): Stage => ({ name: 'Act 1', file: 'x.build', skills: [], gear: [], passives: [], ...s });
const char = (s: Partial<CharacterSnapshot>): CharacterSnapshot => ({ className: 'Witch', level: 15, skillGroups: [], items: {}, treeNodeCount: 1, looksLikeGuide: false, takenAt: 't', ...s });
const item = (name: string, base: string, mods: string[] = []) => ({ rarity: 'RARE' as const, name, base, mods });
const SPECTRE = 'SkillGemSummonSpectre';
const VAAL_GUARD = 'Metadata/Monsters/VaalMonsters/Living/VaalGuardMortarLiving';

describe('buildState', () => {
  it('character, guide and passives', () => {
    const s = buildState({ ...input, sourceFile: 'C:\\Builds\\My Witch.xml', sourceFileModifiedAt: '2026-12-14T09:59:00.000Z', guideLoadedAt: '2026-12-01T00:00:00.000Z' });
    expect(s).toMatchObject({ schemaVersion: 1, appVersion: '1.2.3', warning: null });
    expect(s.character).toEqual({
      name: 'CharA', class: 'Witch', ascendancy: null, level: 15, league: null,
      location: { act: 1, zone: log.zone },
      sourceFile: 'C:\\Builds\\My Witch.xml', sourceFileModifiedAt: '2026-12-14T09:59:00.000Z', syncedAt: '2026-12-14T10:00:00.000Z',
    });
    expect(s.guide).toEqual({ name: guide.title, stage: 'Act 1', stages: ['Act 1', 'Act 2', 'Act 3', 'Act 4'], loadedAt: '2026-12-01T00:00:00.000Z' });
    expect(s.passives.guideTotal).toBe(18);
    expect(s.passives).toEqual({ matched: 18, guideTotal: 18, complete: true, missing: [], offGuide: [], ahead: [], toRefund: [], linking: [] });
  });

  it('nothing known → nulls and empty lists, never 0', () => {
    expect(buildState({ appVersion: '1' })).toEqual({
      schemaVersion: 1, appVersion: '1', warning: null,
      character: { name: null, class: null, ascendancy: null, level: null, league: null, location: null, sourceFile: null, sourceFileModifiedAt: null, syncedAt: null },
      guide: null, passives: { matched: null, guideTotal: null, complete: null, missing: null, offGuide: null, ahead: null, toRefund: null, linking: null }, nextSteps: [], gems: [], gear: [],
    });
    // No log: how many guide passives are taken is unknown.
    expect(buildState({ ...input, log: undefined }).passives).toEqual({ matched: null, guideTotal: 18, complete: null, missing: null, offGuide: null, ahead: null, toRefund: null, linking: null });
  });

  it('lists passives by id and name; an incomplete check has no missing list', () => {
    const s = stage({ passives: ['spells18', 'nope1'] });
    const p = buildState({ appVersion: '1', stage: s, log }).passives;
    expect(p).toMatchObject({ matched: 1, complete: true, missing: [{ id: 'nope1', name: null }], ahead: [], toRefund: [] });
    expect(p.offGuide).toHaveLength(17);
    expect(p.offGuide![0]).toEqual({ id: 'spells15', name: 'Spell Damage' });
    const cut = { ...log, chars: { CharA: { ...log.chars.CharA!, whole: false } } };
    expect(buildState({ appVersion: '1', stage: s, log: cut }).passives).toMatchObject({ matched: 1, complete: false, missing: null });
  });

  it('gem levels come from PoB; a snapshot from an older version has none', () => {
    const gems = buildState(input).gems;
    expect(gems.find((g) => g.skill === 'Contagion')).toMatchObject({ have: true, level: 3, guideLevel: null });
    expect(gems.find((g) => g.skill === 'Geyser')).toMatchObject({ extra: true, have: true, level: 3, guideLevel: null });
    const { gemInfo: _, ...old } = snap;
    expect(buildState({ ...input, snap: old }).gems.every((g) => g.level === null)).toBe(true);
  });

  it('a skill the guide lists is never extra, and an extra one is listed once', () => {
    const names = buildState(input).gems.map((g) => g.skill);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain('Geyser');
  });

  it("a guide skill's supports that the guide doesn't list are in extraSupports, once", () => {
    const s = stage({ skills: [{ id: 'SkillGemContagion', supports: [{ id: 'SupportGemZenith' }, { id: 'SupportGemUnleash' }] }] });
    const c = char({ skillGroups: [['SkillGemContagion', 'SupportGemZenithTwo', 'SupportGemMagnifiedEffect'], ['SkillGemContagion', 'SupportGemMagnifiedEffect'], ['SkillGemChaosbolt', 'SupportGemUnleash', 'SupportGemArcaneTempo']] });
    const [g] = buildState({ appVersion: '1', guide, stage: s, snap: c }).gems;
    expect(g).toMatchObject({ skill: 'Contagion', extraSupports: [{ name: gemName('SupportGemMagnifiedEffect'), have: true }] });
    expect((g as { supports: { status: string }[] }).supports.map((x) => x.status)).toEqual(['have', 'elsewhere']);
    expect(buildState({ appVersion: '1', guide, stage: s, snap: char({}) }).gems[0]).toMatchObject({ have: false, extraSupports: [] });
  });

  it('spectres are named after the monster; unknown → no placeholder', () => {
    const c = char({ skillGroups: [[SPECTRE, 'SupportGemUnleash']], gemInfo: [[{ level: 11, minion: VAAL_GUARD }, { level: 1 }]] });
    const s = stage({ skills: [{ id: SPECTRE, supports: [{ id: 'SupportGemZenith' }] }] });
    const r = buildState({ appVersion: '1', guide, stage: s, snap: c });
    expect(r.gems).toMatchObject([{ skill: 'Spectre: Vaal Guard', level: 11, supports: [{ have: false }] }]);
    expect(r.nextSteps[0]!.text).toMatch(/ to Spectre: Vaal Guard$/);
    expect(buildState({ appVersion: '1', guide, stage: stage({}), snap: c }).gems).toMatchObject([{ skill: 'Spectre: Vaal Guard', extra: true, supports: [{ name: 'Unleash', have: true }] }]);
    expect(gemName(SPECTRE)).toBe('Spectre');
  });

  it('gear: every slot once, item mods, and null % for a level-gated or unlisted slot', () => {
    const s = stage({ gear: [
      { slot: 'Boots', unique: 'Bones of Ullr', mods: [] },
      { slot: 'Belt', base: 'Linen Belt', mods: ['+5 to Strength', '+6% to Fire Resistance'] },
      { slot: 'Weapon 2', base: 'Rattling Sceptre', mods: [], levelMin: 54 },
    ] });
    const c = char({ items: { Boots: item('Boots A', 'Hunting Shoes', ['+23 to maximum Life']), Belt: item('Belt A', 'Linen Belt', ['+5 to Strength']), Helmet: item('Hat A', 'Horned Crown') } });
    const { gear, nextSteps } = buildState({ appVersion: '1', guide, stage: s, snap: c });
    const row = (slot: string) => gear.find((g) => g.slot === slot);
    expect(gear).toHaveLength(15);
    expect(row('Boots')).toMatchObject({ guideItem: 'Bones of Ullr', yourItem: 'Boots A', yourBase: 'Hunting Shoes', matchPercent: 0, unique: true, modsHave: ['+23 to maximum Life'] });
    expect(row('Belt')).toMatchObject({ matchPercent: 50, modsMissing: ['+6% to Fire Resistance'] });
    expect(row('Weapon 2')).toMatchObject({ yourItem: null, matchPercent: null, availableAtLevel: 54 });
    expect(row('Helmet')).toMatchObject({ guideItem: null, yourItem: 'Hat A', matchPercent: null });
    expect(nextSteps[0]).toEqual({ rank: 1, kind: 'gear', text: 'Boots: Bones of Ullr', detail: 'unique', matchPercent: 0, availableAtLevel: null, baseMatch: false, unique: true });
    expect(nextSteps.at(-1)).toMatchObject({ kind: 'gear', matchPercent: null, availableAtLevel: 54, later: true });
  });

  it('low mods: in modsLow with both values, still in modsMatched, and the same score everywhere', () => {
    const st = stage({ gear: [{ slot: 'Boots', base: 'Lattice Sandals', mods: ['+100 to maximum Life', '+5 to Strength'] }] });
    const c = char({ items: { Boots: item('Boots A', 'Lattice Sandals', ['+5 to maximum Life', '+7 to Strength']) } });
    const s = buildState({ appVersion: '1', guide, stage: st, snap: c });
    const boots = s.gear.find((g) => g.slot === 'Boots')!;
    expect(boots).toMatchObject({
      matchPercent: 53,
      modsMatched: ['+5 to maximum Life (guide: +100)', '+7 to Strength (guide: +5)'],
      modsLow: [{ yours: '+5 to maximum Life', guide: '+100 to maximum Life', percent: 5 }],
      modsMissing: [],
    });
    expect(buildViewModel(guide, st, c, undefined).gear[0]!.pct).toBe(53);
    const weak = stage({ gear: [{ slot: 'Boots', base: 'Lattice Sandals', mods: ['+100 to maximum Life'] }] });
    expect(buildState({ appVersion: '1', guide, stage: weak, snap: c }).nextSteps[0]).toMatchObject({ kind: 'gear', matchPercent: 5 });
    expect(buildViewModel(guide, weak, c, undefined).nextSteps[0]).toMatchObject({ text: 'Boots: Lattice Sandals (5%)', low: ['+5 to maximum Life (guide: +100)'] });
  });

  it('a ring matched from the other slot says so, and no item is lost or listed twice', () => {
    const s = stage({ gear: [{ slot: 'Ring 1', base: 'Topaz Ring', mods: [] }] });
    const c = char({ items: { 'Ring 1': item('Ring A', 'Iron Ring'), 'Ring 2': item('Ring B', 'Topaz Ring') } });
    const rings = buildState({ appVersion: '1', guide, stage: s, snap: c }).gear.filter((g) => g.slot.startsWith('Ring'));
    expect(rings).toMatchObject([
      { slot: 'Ring 1', yourItem: 'Ring B', yourItemSlot: 'Ring 2', matchPercent: 100 },
      { slot: 'Ring 2', yourItem: 'Ring A', yourItemSlot: 'Ring 1', guideItem: null },
    ]);
    const one = buildState({ appVersion: '1', guide, stage: s, snap: char({ items: { 'Ring 2': item('Ring B', 'Topaz Ring') } }) }).gear;
    expect(one.filter((g) => g.yourItem).map((g) => g.slot)).toEqual(['Ring 1']);
  });

  it('class mismatch: only what the log says, nothing from the other character', () => {
    const switched = applyLogLines(applyLogLines(createLogState(), fx('client.txt').split('\n')), ['2026/12/14 10:59:00 1 ab [INFO Client 1] [SCENE] Set Source [(unknown)]', '2026/12/14 11:00:00 1 ab [INFO Client 1] : CharB (Druid) is now level 11']);
    const s = buildState({ ...input, log: switched });
    expect(s.warning).toBe('class-mismatch');
    expect(s.character).toMatchObject({ name: 'CharB', class: 'Druid', level: 11, syncedAt: null });
    expect([s.gems, s.gear, s.nextSteps]).toEqual([[], [], []]);
  });

  it("steps are the window's, in its order; the file stays small and holds no raw XML", () => {
    for (const g of [guide, load('plants')]) for (const st of g.stages) {
      const s = buildState({ ...input, guide: g, stage: st });
      const shown = buildViewModel(g, st, snap, log).nextSteps;
      expect(s.nextSteps.map((x) => x.rank)).toEqual(shown.map((_, i) => i + 1));
      s.nextSteps.forEach((x, i) => expect(shown[i]!.text.startsWith(x.text)).toBe(true));
      const json = JSON.stringify(s, null, 2);
      expect(json.length).toBeLessThan(200_000);
      expect(json).not.toMatch(/PathOfBuilding2|\{0\}/);
    }
  });

  it('reads the league, and drops the account and character hashes next to it', () => {
    const c = parseCharacter(xml.replace('</PathOfBuilding2>', '<Import lastLeague="Standard" lastAccountHash="abc123" lastCharacterHash="def456"/></PathOfBuilding2>'), 't');
    const s = buildState({ ...input, snap: c });
    expect(s.character.league).toBe('Standard');
    expect(JSON.stringify(s)).not.toMatch(/abc123|def456/);
  });

  describe('maxLevelNow', () => {
    const gem = (id: string, level: number, source = '') => `<Skill${source ? ` source="${source}"` : ''}><Gem gemId="Metadata/Items/Gems/${id}" level="${level}"/></Skill>`;
    const at = (level: number, gems: string, s: Partial<Stage> = {}, l?: typeof log) =>
      buildState({ appVersion: '1', guide, stage: stage(s), log: l, snap: parseCharacter(`<PathOfBuilding2><Build className="Witch" level="${level}"/><Skills>${gems}</Skills></PathOfBuilding2>`, 't') }).gems;

    it('follows the character level, at each side of a step', () => {
      const max = (level: number) => at(level, gem('SkillGemFlameWall', 1))[0]!.maxLevelNow;
      expect([1, 2, 3, 45, 46, 48, 89, 90, 100].map(max)).toEqual([1, 1, 2, 11, 12, 12, 19, 20, 20]);
    });

    it('is set for guide skills, owned or not, and uses the game log level when it is ahead', () => {
      const s = { skills: [{ id: 'SkillGemFlameWall', supports: [] }, { id: 'SkillGemUnearth', supports: [] }] };
      expect(at(15, gem('SkillGemFlameWall', 4), s)).toMatchObject([{ have: true, level: 4, maxLevelNow: 5 }, { have: false, level: null, maxLevelNow: 5 }]);
      const ahead = applyLogLines(createLogState(), ['2026/12/14 11:00:00 1 ab [INFO Client 1] : CharA (Witch) is now level 18']);
      expect(at(15, gem('SkillGemFlameWall', 4), s, ahead)[0]!.maxLevelNow).toBe(6);
    });

    it('is null for a granted skill, a gem with its own rules, or an unknown character level', () => {
      expect(at(48, gem('SkillGemSkeletalWarriorWeaponSkill', 10, 'Item:4:X'))).toMatchObject([{ level: 10, granted: true, maxLevelNow: null }]);
      expect(at(48, gem('SkillGemDetonateMinion', 1))[0]!.maxLevelNow).toBeNull();
      expect(at(0, gem('SkillGemFlameWall', 1))[0]!.maxLevelNow).toBeNull();
    });

    it('a cut gem wins over a granted copy, in and outside the guide', () => {
      const both = gem('SkillGemGeyser', 9, 'Item:3:X') + gem('SkillGemGeyser', 3);
      for (const s of [{}, { skills: [{ id: 'SkillGemGeyser', supports: [] }] }]) {
        const [g] = at(15, both, s);
        expect(g).toMatchObject({ level: 3, maxLevelNow: 5 });
        expect(g).not.toHaveProperty('granted');
      }
    });
  });
});
