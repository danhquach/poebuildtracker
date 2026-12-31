import { plainName, type PassiveNode, type PassiveTree } from '../core/passives';
import type { MapEdge, MapNode, TreeArt, TreeMap } from '../core/treeMap';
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

/** The character's own tree: its row in PassiveSkillTrees, and its nodes by number. */
async function characterGraph(game: GameFiles) {
  const trees = await table(game, 'PassiveSkillTrees');
  const row = trees.strings('Id').indexOf('Default');
  const path = trees.strings('PassiveSkillGraph')[row];
  const bytes = path ? await game.read(`${path}.psg`) : null;
  if (!bytes) throw new Error('passive graph not found in the game files');
  return { trees, row, graph: new Map(readGraph(bytes).map((n) => [n.num, n])) };
}

/** Unfinished nodes, by name. */
const UNFINISHED = /\[(?:DNT|UNUSED)/i;

/** The character's passive tree as the game lays it out: every node a point can go to, and the lines between them. */
export async function readTreeMap(game: GameFiles): Promise<TreeMap> {
  const { graph } = await characterGraph(game);

  const passives = await table(game, 'PassiveSkills');
  const [ids, names, nums] = [passives.strings('Id'), passives.strings('Name'), passives.ints('PassiveSkillGraphId')];
  const [icon, notable, keystone, jewel] = [passives.bools('IsJustIcon'), passives.bools('IsNotable'), passives.bools('IsKeystone'), passives.bools('IsJewelSocket')];
  const [classes, ascendancyStart] = [passives.counts('Characters'), passives.bools('IsAscendancyStartingNode')];

  const nodes: MapNode[] = [];
  const index = new Map<number, number>();
  ids.forEach((id, row) => {
    const g = graph.get(nums[row]!);
    // Decorations, unfinished nodes and quest rewards aren't points to spend.
    if (!g || !names[row] || icon[row] || UNFINISHED.test(names[row]) || id.startsWith('QuestFlagReward')) return;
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

/** Where a UI image is: its file, and its place in it (first and last pixel). */
export interface ArtFile { dds: string; box?: [x1: number, y1: number, x2: number, y2: number] }
/** The tree's art, and which files it is in. The window gets the numbers only. */
export interface TreeArtFiles extends TreeArt { files: ArtFile[] }

/** The game's list of UI images: `"name" "file" x1 y1 x2 y2` per line, by lower-case name. */
function readUiImages(bytes: Uint8Array): Map<string, ArtFile> {
  const out = new Map<string, ArtFile>();
  for (const m of new TextDecoder('utf-16le').decode(bytes).matchAll(/^"([^"]+)" "([^"]+)" (\d+) (\d+) (\d+) (\d+)/gm))
    out.set(m[1]!.toLowerCase(), { dds: m[2]!, box: [Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])] });
  return out;
}

/** The pictures the game draws the tree with. Throws when a table it needs can't be read: the map then stays plain. */
export async function readTreeArt(game: GameFiles): Promise<TreeArtFiles> {
  const { trees, row: tree, graph } = await characterGraph(game);
  const list = await game.read('Art/UIImages1.txt');
  if (!list) throw new Error('UI image list not found in the game files');
  const images = readUiImages(list);

  const files: ArtFile[] = [];
  const numbers = new Map<string, number>();
  const add = (file: ArtFile | undefined): number | undefined => {
    if (!file?.dds) return undefined;
    const key = file.dds.toLowerCase();
    if (!numbers.has(key)) numbers.set(key, files.push(file) - 1);
    return numbers.get(key);
  };

  const frameTable = await table(game, 'PassiveSkillTreeNodeFrameArt');
  const states = (['Normal', 'CanAllocate', 'Active'] as const).map((c) => frameTable.strings(c));
  const frames: TreeArt['frames'] = [];
  const frameNumbers = new Map<number, number>();
  const frame = (row: number | null | undefined): number | undefined => {
    if (row === null || row === undefined) return undefined;
    if (!frameNumbers.has(row)) {
      const [normal, next, taken] = states.map((s) => add(images.get((s[row] ?? '').toLowerCase())));
      if (normal === undefined || next === undefined || taken === undefined) return undefined;
      frameNumbers.set(row, frames.push([normal, next, taken]) - 1);
    }
    return frameNumbers.get(row);
  };

  const ui = await table(game, 'PassiveSkillTreeUIArt');
  const [small, notableFrame, keystoneFrame, jewelFrame, startFrame] = [ui.keys('PassiveFrame'), ui.keys('NotableFrame'), ui.keys('KeystoneFrame'), ui.keys('JewelFrame'), ui.keys('AscendancyStart')];
  const own = trees.keys('UIArt')[tree] ?? 0;
  const ascendancyUi = (await table(game, 'Ascendancy')).keys('UIArt');

  const passives = await table(game, 'PassiveSkills');
  const [ids, names, nums, icons] = [passives.strings('Id'), passives.strings('Name'), passives.ints('PassiveSkillGraphId'), passives.strings('Icon_DDSFile')];
  const [justIcon, notable, keystone, jewel] = [passives.bools('IsJustIcon'), passives.bools('IsNotable'), passives.bools('IsKeystone'), passives.bools('IsJewelSocket')];
  const [ascendancy, ascendancyStart, special] = [passives.keys('Ascendancy'), passives.bools('IsAscendancyStartingNode'), passives.keys('NodeFrameArt')];

  const art: TreeArtFiles = { files, frames, nodes: {}, emblems: [] };
  ids.forEach((id, row) => {
    const g = graph.get(nums[row]!);
    if (!g || !names[row] || UNFINISHED.test(names[row])) return;
    const icon = add({ dds: icons[row]! });
    if (justIcon[row]) {
      if (icon !== undefined) art.emblems.push([round(g.x), round(g.y), icon]);
      return;
    }
    const asc = ascendancy[row];
    const look = asc === null || asc === undefined ? own : (ascendancyUi[asc] ?? own);
    const kind = ascendancyStart[row] ? startFrame : keystone[row] ? keystoneFrame : notable[row] ? notableFrame : jewel[row] ? jewelFrame : small;
    const f = frame(special[row]) ?? frame(kind[look]);
    if (f !== undefined) art.nodes[id] = icon === undefined ? [f] : [f, icon];
  });
  return art;
}
