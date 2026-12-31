import { describe, expect, it } from 'vitest';
import schema from '../../src/main/datSchema.json';
import type { GameFiles } from '../../src/main/gameFiles';
import { readGraph, readPassiveTree, readTreeMap } from '../../src/main/passiveTree';
import { makeDat } from './fakeInstall';

const game = (files: Record<string, Uint8Array>): GameFiles => ({ read: async (p) => files[p] ?? null });
const PASSIVES = 'Data/Balance/PassiveSkills.datc64';

describe('readPassiveTree', () => {
  it("reads each passive's id, PoB number and name, and marks the starts", async () => {
    const table = makeDat(schema.tables.PassiveSkills, [
      { Id: 'spells1', PassiveSkillGraphId: 65535, Name: 'Spell Damage' },
      { Id: 'witch1', PassiveSkillGraphId: 7, Name: 'WITCH', Characters: 2 },
      { Id: 'AscendancyWitch3Start', PassiveSkillGraphId: 8, Name: 'Lich', IsAscendancyStartingNode: true },
    ]);
    expect(await readPassiveTree(game({ [PASSIVES]: table }))).toEqual({ nodes: [
      { id: 'spells1', num: 65535, name: 'Spell Damage' },
      { id: 'witch1', num: 7, name: 'WITCH', start: true },
      { id: 'AscendancyWitch3Start', num: 8, name: 'Lich', start: true },
    ] });
  });

  it('rejects when the table is missing or a patch changed it', async () => {
    await expect(readPassiveTree(game({}))).rejects.toThrow(/PassiveSkills not found/);
    const changed = makeDat([...schema.tables.PassiveSkills, { name: 'New', type: 'i32' }], [{ Id: 'x' }]);
    await expect(readPassiveTree(game({ [PASSIVES]: changed }))).rejects.toThrow(/schema says/);
  });
});

type Link = [num: number, orbit: number];
/** A made-up .psg: one class start, then groups of [x, y, nodes of [num, orbit, slot, links]]. */
function makeGraph(groups: [number, number, [number, number, number, Link[]][]][], version = 3): Uint8Array {
  const parts: number[] = [version, 0, 3, 1, 12, 24];
  const i32 = (n: number) => parts.push(...new Uint8Array(new Int32Array([n]).buffer));
  const f32 = (n: number) => parts.push(...new Uint8Array(new Float32Array([n]).buffer));
  i32(1); i32(7); i32(0);
  i32(groups.length);
  for (const [x, y, nodes] of groups) {
    f32(x); f32(y); i32(0); i32(0); parts.push(0);
    i32(nodes.length);
    for (const [num, orbit, slot, links] of nodes) {
      i32(num); i32(orbit); i32(slot); i32(links.length);
      for (const [n, o] of links) { i32(n); i32(o); }
    }
  }
  return Uint8Array.from(parts);
}

describe('readTreeMap', () => {
  const GRAPH = 'Metadata/TestGraph';
  const rows: Record<string, string | number | boolean>[] = [
    { Id: 'witch1', PassiveSkillGraphId: 7, Name: 'WITCH', Characters: 1 },
    { Id: 'spells1', PassiveSkillGraphId: 1, Name: 'Spell Damage' },
    { Id: 'spells2', PassiveSkillGraphId: 2, Name: '[Spell] Mastery', IsNotable: true },
    { Id: 'jewel1', PassiveSkillGraphId: 3, Name: '[Jewel] Socket', IsJewelSocket: true },
    { Id: 'art1', PassiveSkillGraphId: 4, Name: 'Picture', IsJustIcon: true },
    { Id: 'dnt1', PassiveSkillGraphId: 5, Name: '[DNT] Unfinished' },
    { Id: 'AscendancyWitch3Start', PassiveSkillGraphId: 6, Name: 'Lich', IsAscendancyStartingNode: true },
    { Id: 'elsewhere', PassiveSkillGraphId: 99, Name: 'Atlas' },
  ];
  const files = (graph: Uint8Array) => ({
    [PASSIVES]: makeDat(schema.tables.PassiveSkills, rows),
    'Data/Balance/PassiveSkillTrees.datc64': makeDat(schema.tables.PassiveSkillTrees, [{ Id: 'Atlas', PassiveSkillGraph: 'x' }, { Id: 'Default', PassiveSkillGraph: GRAPH }]),
    [`${GRAPH}.psg`]: graph,
  });
  const graph = makeGraph([
    [0, 0, [[7, 0, 0, [[1, 0]]]]],
    [1000, 100, [[1, 1, 0, [[2, 0], [4, 0], [5, 0]]], [2, 1, 3, [[3, 2]]]]],
    [1200, 100, [[3, 0, 0, [[6, 0]]], [4, 0, 0, []], [5, 0, 0, []], [6, 0, 0, []]]],
  ]);

  it('places nodes on their orbits and joins them, straight or curved', async () => {
    const { nodes, edges } = await readTreeMap(game(files(graph)));
    expect(nodes).toEqual([
      { id: 'witch1', name: 'WITCH', x: 0, y: 0, start: true },
      { id: 'spells1', name: 'Spell Damage', x: 1000, y: 18 }, // slot 0 of 12: straight up
      { id: 'spells2', name: 'Spell Mastery', x: 1082, y: 100, kind: 'notable' }, // slot 3 of 12: to the right
      { id: 'jewel1', name: 'Jewel Socket', x: 1200, y: 100, kind: 'jewel' },
      { id: 'AscendancyWitch3Start', name: 'Lich', x: 1200, y: 100, asc: 'Witch3', start: true },
    ]);
    // Same orbit: around the group. Another orbit: its own circle. Never from the class tree into an ascendancy.
    expect(edges.slice(0, 2)).toEqual([[0, 1], [1, 2, 1000, 100]]);
    expect(edges).toHaveLength(3);
    const [a, b, cx, cy] = edges[2]!;
    for (const n of [nodes[a]!, nodes[b]!]) expect(Math.hypot(n.x - cx!, n.y - cy!)).toBeCloseTo(164, 0);
  });

  it('rejects a graph it does not know, and a missing one', async () => {
    expect(() => readGraph(makeGraph([], 4))).toThrow(/version 4/);
    expect(() => readGraph(makeGraph([[0, 0, [[1, 9, 0, []]]]]))).toThrow(/unknown orbit 9/);
    expect(() => readGraph(graph.subarray(0, -3))).toThrow();
    expect(() => readGraph(Uint8Array.from([...graph, 0]))).toThrow(/unexpected length/);
    const { [`${GRAPH}.psg`]: _, ...none } = files(graph);
    await expect(readTreeMap(game(none))).rejects.toThrow(/graph not found/);
  });
});
