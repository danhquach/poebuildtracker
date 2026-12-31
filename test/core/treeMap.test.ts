import { describe, expect, it } from 'vitest';
import { comparePassives } from '../../src/core/passives';
import { guidePath, holdingNodes, impliedNodes, type MapEdge, type TreeMap } from '../../src/core/treeMap';
import type { CharLogState, Stage } from '../../src/core/types';

/** "S-a a-b": nodes and lines; capitals S and T are class starts, "W3…" ids are ascendancy nodes. */
function makeMap(lines: string): TreeMap {
  const pairs = lines.split(' ').map((l) => l.split('-') as [string, string]);
  const ids = [...new Set(pairs.flat())];
  return {
    nodes: ids.map((id, i) => ({ id, name: id, x: i, y: 0, ...(/^[ST]$|Start$/.test(id) ? { start: true as const } : {}), ...(id.startsWith('Ascendancy') ? { asc: 'Witch3' } : {}) })),
    edges: pairs.map(([a, b]): MapEdge => [ids.indexOf(a), ids.indexOf(b)]),
  };
}
const stage = (passives: string[], name = 'Act 1'): Stage => ({ name, file: `${name}.build`, skills: [], gear: [], passives });
const set = (s: string) => new Set(s ? s.split('') : []);

describe('guidePath', () => {
  const map = makeMap('S-a a-b b-c a-d T-z');

  it('next: untaken nodes beside the start or a taken node', () => {
    expect(guidePath(stage(['a', 'b', 'c', 'd']), set(''), map, false)).toEqual({ gap: [], next: ['a'] });
    expect(guidePath(stage(['a', 'b', 'c', 'd']), set('a'), map, false).next).toEqual(['b', 'd']);
    expect(guidePath(stage(['a', 'b']), set('ab'), map, false).next).toEqual([]);
  });

  it("a part of the guide that nothing joins gets the shortest way there, never through a start", () => {
    const m = makeMap('S-a a-x x-c a-p p-q q-c S-T T-c');
    expect(guidePath(stage(['a', 'c']), set(''), m, false)).toEqual({ gap: ['x'], next: ['a'] });
    expect(guidePath(stage(['a', 'c']), set('a'), m, false).next).toEqual(['x']);
    // The way the character went is used, not a second one.
    expect(guidePath(stage(['a', 'c']), new Set(['a', 'p', 'q']), m, false)).toEqual({ gap: [], next: ['c'] });
  });

  it('a node that no way leads to is left out, and does not hang', () => {
    expect(guidePath(stage(['a', 'z', 'gone']), set(''), map, false)).toEqual({ gap: [], next: ['a'] });
  });

  it('ascendancy nodes open once ascended', () => {
    const [start, one, two] = ['AscendancyWitch3Start', 'AscendancyWitch3Small1', 'AscendancyWitch3Notable1'];
    const m = makeMap(`S-a ${start}-${one} ${one}-${two}`);
    const s = stage(['a', one, two]);
    expect(guidePath(s, set(''), m, false)).toEqual({ gap: [], next: ['a'] });
    expect(guidePath(s, set(''), m, true).next).toEqual(['a', one]);
    expect(guidePath(s, new Set([one]), m, false).next).toEqual(['a', two]);
  });
});

describe('nodes that hold the tree together', () => {
  const map = makeMap('S-a a-x x-c a-y');
  it('finds the extra nodes guide nodes hang on', () => {
    expect(holdingNodes(stage(['a', 'c']), set('axcy'), ['x', 'y'], set('ac'), map)).toEqual(['x']);
    // Nothing behind it is taken yet, so it can still go.
    expect(holdingNodes(stage(['a', 'c']), set('ax'), ['x'], set('ac'), map)).toEqual([]);
  });

  it('they are listed as connecting, not as a mistake, also when the check is incomplete', () => {
    const char = (passives: Set<string>, whole = true): CharLogState => ({ name: 'CharA', className: 'Witch', level: 9, passives, refunded: new Set(), whole, leveledAt: '' });
    const s = stage(['a', 'c']);
    expect(comparePassives(s, { char: char(set('axcy')), map })).toMatchObject({ link: [{ id: 'x' }], offGuide: [{ id: 'y' }], path: { gap: [], next: [] } });
    expect(comparePassives(s, { char: char(set('xy'), false), map })).toMatchObject({ link: [{ id: 'x' }], offGuide: [{ id: 'y' }], path: { next: [] } });
    // Without the map nobody can tell.
    expect(comparePassives(s, { char: char(set('axcy')) }).link).toEqual([]);
  });
});

describe('nodes the log and PoB miss', () => {
  // Like the tree's attribute nodes (p, q): both lead to the branch b-c.
  const map = makeMap('S-a a-p p-q p-m m-c q-b b-c a-y T-z');

  it('a branch can only be taken through the node before it', () => {
    expect(impliedNodes(set('amc'), ['a', 'p', 'm', 'c'], map)).toEqual(['p']);
    // Several in a row, along the guide.
    expect(impliedNodes(set('ac'), ['a', 'p', 'm', 'c'], map).sort()).toEqual(['m', 'p']);
    // Off the guide, when only one node fits.
    expect(impliedNodes(set('am'), ['a'], map)).toEqual(['p']);
  });

  it('leaves alone what is joined, what is unclear and what is not on the map', () => {
    expect(impliedNodes(set('apmc'), ['a', 'p', 'q', 'm', 'c'], map)).toEqual([]);
    expect(impliedNodes(set('ac'), ['a'], map)).toEqual([]);
    expect(impliedNodes(new Set(['a', 'gone']), ['a'], map)).toEqual([]);
    const two = makeMap('S-a a-p a-q p-b q-b');
    expect(impliedNodes(set('ab'), ['a'], two)).toEqual([]);
    expect(impliedNodes(set('ab'), ['a', 'q'], two)).toEqual(['q']);
  });

  it('are not called missing, next or a gap, also after a refund line in the log', () => {
    const c: CharLogState = { name: 'CharA', className: 'Witch', level: 9, passives: set('amc'), refunded: set('p'), whole: true, leveledAt: '' };
    const r = comparePassives(stage(['a', 'p', 'm', 'c']), { char: c, map });
    expect(r).toMatchObject({ taken: 4, missing: [], offGuide: [], path: { gap: [], next: [] } });
    expect(r.path!.taken).toContain('p');
  });
});
