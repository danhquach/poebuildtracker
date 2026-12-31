import { describe, expect, it } from 'vitest';
import { comparePassives, groupPassives, passiveNames, type PassiveInput, type PassiveTree } from '../../src/core/passives';
import type { CharLogState, CharacterSnapshot, Guide, Stage } from '../../src/core/types';

const stage = (name: string, passives: string[]): Stage => ({ name, file: `${name}.build`, skills: [], gear: [], passives });
const act1 = stage('Act 1', ['a', 'b']);
const act2 = stage('Act 2', ['a', 'c', 'd']);
const act3 = stage('Act 3', ['a', 'c', 'e']);
const guide = (stages = [act1, act2, act3], ascendancy = 'Witch3'): Guide => ({ key: 'k', title: 't', ascendancy, stages, skipped: [] });
const char = (passives: string[], o: Partial<CharLogState> = {}): CharLogState => ({ name: 'CharA', className: 'Witch', level: 9, passives: new Set(passives), refunded: new Set(), whole: true, leveledAt: '', ...o });
const snap = (treeNodes: number[], o: Partial<CharacterSnapshot> = {}): CharacterSnapshot => ({ className: 'Witch', level: 9, skillGroups: [], items: {}, treeNodeCount: treeNodes.length, treeNodes, looksLikeGuide: false, takenAt: '2026-12-14T10:00:00Z', ...o });
const tree: PassiveTree = { nodes: [
  { id: 'witch1', num: 1, name: 'WITCH', start: true },
  ...['a', 'b', 'c', 'd', 'e', 'x'].map((id, i) => ({ id, num: i + 2, name: `Node ${id}` })),
] };
const ids = (s: Stage, input: PassiveInput) => {
  const { missing, offGuide, ahead, refund, taken, incomplete } = comparePassives(s, input);
  const list = (l: { id: string }[] | undefined) => l?.map((n) => n.id).join('');
  return { missing: list(missing), offGuide: list(offGuide), ahead: list(ahead), refund: list(refund), taken, incomplete };
};

describe('comparePassives', () => {
  it('missing, off the guide, ahead and to refund', () => {
    expect(ids(act2, { guide: guide(), char: char(['a', 'b', 'e', 'x']) })).toEqual({ missing: 'cd', offGuide: 'x', ahead: 'e', refund: 'b', taken: 1, incomplete: undefined });
    expect(ids(act1, { guide: guide(), char: char(['a', 'b', 'c']) })).toMatchObject({ missing: '', offGuide: '', ahead: 'c', refund: '' });
  });

  it('a node refunded in game leaves its list, even when PoB still has it', () => {
    const c = char(['a'], { refunded: new Set(['x']) });
    expect(ids(act1, { guide: guide(), char: c, snap: snap([1, 2, 7]), tree })).toMatchObject({ missing: 'b', offGuide: '' });
  });

  it('an incomplete log says so, and calls nothing missing', () => {
    const c = char(['a', 'x'], { whole: false });
    expect(ids(act1, { guide: guide(), char: c })).toEqual({ missing: '', offGuide: 'x', ahead: '', refund: '', taken: 1, incomplete: 'sync' });
  });

  it('PoB fills in what was taken before the log starts', () => {
    const c = char(['x'], { whole: false });
    const since = '2026/12/10 10:00:00';
    expect(ids(act1, { guide: guide(), char: c, snap: snap([1, 2]), since, tree })).toEqual({ missing: 'b', offGuide: 'x', ahead: '', refund: '', taken: 1, incomplete: undefined });
    // Synced before the log starts: what happened in between is unknown.
    expect(ids(act1, { guide: guide(), char: c, snap: snap([1, 2]), since: '2026/12/20 10:00:00', tree })).toMatchObject({ missing: '', taken: 1, incomplete: 'sync' });
    // A snapshot from an older app version has only a count.
    const { treeNodes: _, ...old } = snap([1, 2]);
    expect(ids(act1, { guide: guide(), char: c, snap: old, since, tree }).incomplete).toBe('sync');
    expect(ids(act1, { guide: guide(), char: c, snap: snap([1, 2]), since }).incomplete).toBe('game-files');
    // A PoB node the game files don't know.
    expect(ids(act1, { guide: guide(), char: c, snap: snap([1, 2, 99]), since, tree })).toMatchObject({ missing: '', taken: 1, incomplete: 'game-files' });
  });

  it('no log: PoB alone is enough with the game files, else only its count is known', () => {
    expect(ids(act1, { guide: guide(), snap: snap([1, 2]), tree })).toMatchObject({ missing: 'b', offGuide: '', taken: 1, incomplete: undefined });
    expect(comparePassives(act1, { guide: guide(), snap: snap([1, 2]) })).toEqual({ total: 2, allocated: 1 });
    expect(comparePassives(act1)).toEqual({ total: 2 });
  });

  it('start nodes and quest rewards are never reported', () => {
    const c = char(['witch1', 'AscendancyWitch3Start', 'QuestFlagRewardPassiveMedallion', 'a']);
    expect(ids(act1, { guide: guide(), char: c, tree })).toMatchObject({ missing: 'b', offGuide: '' });
  });

  it('ascendancy points count only when the guide lists some', () => {
    const c = char(['a', 'b', 'AscendancyWitch3Small1']);
    expect(ids(act1, { guide: guide(), char: c }).offGuide).toBe('');
    const g = guide([act1, stage('Act 2', ['AscendancyWitch3Small2'])]);
    expect(ids(act1, { guide: g, char: c }).offGuide).toBe('AscendancyWitch3Small1');
  });

  it("another class's guide is not compared", () => {
    expect(comparePassives(act1, { guide: guide(), char: char(['x'], { className: 'Druid' }) })).toEqual({ total: 2, otherClass: 'Witch' });
    // Once ascended, the log names the ascendancy: its nodes tell the class.
    expect(comparePassives(act1, { guide: guide(), char: char(['AscendancyDruid1Small1'], { className: 'Oracle' }) }).otherClass).toBe('Witch');
    expect(comparePassives(act1, { guide: guide(), char: char(['x'], { className: 'Lich' }) }).otherClass).toBeUndefined();
  });

  it("shows names without the game's markup", () => {
    const names = { x: '[Jewel] Socket', y: '[ArmourKey|Armour] and [Evasion]' };
    expect(comparePassives(act1, { guide: guide(), char: char(['x', 'y']), names }).offGuide!.map((n) => n.name)).toEqual(['Jewel Socket', 'Armour and Evasion']);
  });

  it('names come from the game files, else from the log, else are unknown', () => {
    const c = char(['x']);
    const names = { x: 'Log Name' };
    expect(comparePassives(act1, { guide: guide(), char: c, names }).offGuide).toEqual([{ id: 'x', name: 'Log Name' }]);
    expect(comparePassives(act1, { guide: guide(), char: c, names }).missing).toEqual([{ id: 'a' }, { id: 'b' }]);
    expect(comparePassives(act1, { guide: guide(), char: c, names, tree }).offGuide).toEqual([{ id: 'x', name: 'Node x' }]);
    expect(comparePassives(act1, { guide: guide(), char: char(['constructor']), names }).offGuide).toEqual([{ id: 'constructor' }]);
  });
});

describe('names in a list', () => {
  const n = (id: string, name?: string) => ({ id, ...(name ? { name } : {}) });
  it('groups nodes that share a name, unnamed ones last', () => {
    expect(groupPassives([n('1'), n('2', 'Spell Damage'), n('3', 'Raw Power'), n('4', 'Spell Damage')])).toEqual([
      { name: 'Spell Damage', ids: ['2', '4'] }, { name: 'Raw Power', ids: ['3'] }, { ids: ['1'] },
    ]);
  });
  it('names three, then counts', () => {
    expect(passiveNames([n('1', 'A'), n('2', 'B'), n('3', 'A'), n('4', 'C'), n('5', 'D'), n('6')])).toBe('A ×2, B, C, +2 more');
    expect(passiveNames([n('1'), n('2')])).toBe('2 unnamed');
  });
});
