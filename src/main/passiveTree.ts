import { plainName, type PassiveNode, type PassiveTree } from '../core/passives';
import type { MapEdge, MapNode, TreeMap } from '../core/treeMap';
import { readDat, type TableName } from './datTable';
import type { GameFiles } from './gameFiles';

async function table(game: GameFiles, name: TableName) {
  const bytes = await game.read(`Data/Balance/${name}.datc64`);
  if (!bytes) throw new Error(`${name} not found in the game files`);
  return readDat(name, bytes);
}

/** The game's passives: the id guides and the log use, the number PoB uses, and the name. Throws when the table can't be read. */
export async function readPassiveTree(game: GameFiles): Promise<PassiveTree> {
  const passives = await table(game, 'PassiveSkills');
  const ids = passives.strings('Id');
  const nums = passives.ints('PassiveSkillGraphId');
  const names = passives.strings('Name');
  const classes = passives.counts('Characters');
  const ascendancyStart = passives.bools('IsAscendancyStartingNode');
  const nodes = ids.map((id, row): PassiveNode => ({ id, num: nums[row]!, name: names[row]!, ...(classes[row] || ascendancyStart[row] ? { start: true } : {}) }));
  return { nodes: nodes.filter((n) => n.id && n.num) };
}

/** Distance from a group's centre by orbit. The game keeps these in its code, not in a file; the values are Path of Building's. */
const ORBIT_RADIUS = [0, 82, 164, 334, 488, 657, 839, 250, 1076, 1320];

interface GraphNode { num: number; x: number; y: number; gx: number; gy: number; orbit: number; links: { num: number; orbit: number }[] }

/** Reads a passive skill graph (.psg, version 3). Layout after Path of Building's exporter. Throws on anything else. */
export function readGraph(bytes: Uint8Array): GraphNode[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  const u8 = () => view.getUint8(at++);
  const i32 = () => { at += 4; return view.getInt32(at - 4, true); };
  const f32 = () => { at += 4; return view.getFloat32(at - 4, true); };
  const version = u8();
  if (version !== 3) throw new Error(`passive graph version ${version}, expected 3`);
  u8(); // which kind of tree
  const slots = Array.from({ length: u8() }, u8);
  const starts = i32();
  at += starts * 8; // the class starts
  const nodes: GraphNode[] = [];
  for (let groups = i32(); groups > 0; groups--) {
    const [gx, gy] = [f32(), f32()];
    at += 9; // flags
    for (let n = i32(); n > 0; n--) {
      const [num, orbit, slot] = [i32(), i32(), i32()];
      const radius = ORBIT_RADIUS[orbit];
      const count = slots[orbit];
      if (radius === undefined || !count) throw new Error(`passive graph: unknown orbit ${orbit}`);
      const angle = (2 * Math.PI * slot) / count;
      const links: GraphNode['links'] = [];
      for (let l = i32(); l > 0; l--) links.push({ num: i32(), orbit: i32() });
      nodes.push({ num, x: gx + radius * Math.sin(angle), y: gy - radius * Math.cos(angle), gx, gy, orbit, links });
    }
  }
  if (at !== bytes.length) throw new Error('passive graph: unexpected length');
  return nodes;
}

/** The centre of the circle a line follows; undefined for a straight one. */
function lineCentre(a: GraphNode, b: GraphNode, orbit: number): [number, number] | undefined {
  if (orbit === 0) return a.orbit > 0 && a.orbit === b.orbit && a.gx === b.gx && a.gy === b.gy ? [a.gx, a.gy] : undefined;
  const radius = ORBIT_RADIUS[Math.abs(orbit)];
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const length = Math.hypot(dx, dy);
  if (!radius || !length || length >= radius * 2) return undefined;
  const off = Math.sqrt(radius ** 2 - length ** 2 / 4) * Math.sign(orbit);
  return [a.x + dx / 2 + (off * dy) / length, a.y + dy / 2 - (off * dx) / length];
}

const round = (n: number) => Math.round(n * 10) / 10;

/** The character's passive tree as the game lays it out: every node a point can go to, and the lines between them. */
export async function readTreeMap(game: GameFiles): Promise<TreeMap> {
  const trees = await table(game, 'PassiveSkillTrees');
  const path = trees.strings('PassiveSkillGraph')[trees.strings('Id').indexOf('Default')];
  const bytes = path ? await game.read(`${path}.psg`) : null;
  if (!bytes) throw new Error('passive graph not found in the game files');
  const graph = new Map(readGraph(bytes).map((n) => [n.num, n]));

  const passives = await table(game, 'PassiveSkills');
  const [ids, names, nums] = [passives.strings('Id'), passives.strings('Name'), passives.ints('PassiveSkillGraphId')];
  const [icon, notable, keystone, jewel] = [passives.bools('IsJustIcon'), passives.bools('IsNotable'), passives.bools('IsKeystone'), passives.bools('IsJewelSocket')];
  const [classes, ascendancyStart] = [passives.counts('Characters'), passives.bools('IsAscendancyStartingNode')];

  const nodes: MapNode[] = [];
  const index = new Map<number, number>();
  ids.forEach((id, row) => {
    const g = graph.get(nums[row]!);
    // Decorations, unfinished nodes and quest rewards aren't points to spend.
    if (!g || !names[row] || icon[row] || /\[(?:DNT|UNUSED)/i.test(names[row]) || id.startsWith('QuestFlagReward')) return;
    const asc = /^Ascendancy([A-Za-z]+\d+)/.exec(id)?.[1];
    index.set(g.num, nodes.length);
    nodes.push({
      id, name: plainName(names[row]), x: round(g.x), y: round(g.y),
      ...(keystone[row] ? { kind: 'keystone' } : notable[row] ? { kind: 'notable' } : jewel[row] ? { kind: 'jewel' } : {}),
      ...(asc ? { asc } : {}),
      ...(classes[row] || ascendancyStart[row] ? { start: true } : {}),
    });
  });

  const edges: MapEdge[] = [];
  for (const [num, a] of index) {
    const from = graph.get(num)!;
    for (const link of from.links) {
      const b = index.get(link.num);
      if (b === undefined || nodes[a]!.asc !== nodes[b]!.asc) continue;
      const centre = lineCentre(from, graph.get(link.num)!, link.orbit);
      edges.push(centre ? [a, b, round(centre[0]), round(centre[1])] : [a, b]);
    }
  }
  return { nodes, edges };
}
