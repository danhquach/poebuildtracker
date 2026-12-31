import { guidePath, holdingNodes, impliedNodes, type TreeMap } from './treeMap';
import type { CharLogState, CharacterSnapshot, Guide, Stage } from './types';

/** A passive from the game's own table. `num`: the id PoB uses. `start`: a class or ascendancy start, never a point spent. */
export interface PassiveNode { id: string; num: number; name: string; start?: true }
export interface PassiveTree { nodes: PassiveNode[] }
/** `name` is undefined while neither the game log nor the game files gave one. */
export interface PassiveRef { id: string; name?: string }

/** What this stage says about each node:
 *  `missing`: in the stage, not taken. `offGuide`: taken, in no stage. `ahead`: taken, only in a later stage.
 *  `refund`: taken, in an earlier stage only.
 *  `link`: taken and in no stage from here on, but guide nodes would be cut off without it. */
export interface PassiveLists { missing: PassiveRef[]; offGuide: PassiveRef[]; ahead: PassiveRef[]; refund: PassiveRef[]; link: PassiveRef[] }
/** For the map. `gap`: untaken nodes the guide leaves out but its path needs. `next`: what a point can go to now. */
export interface PassivePath { taken: string[]; gap: PassiveRef[]; next: PassiveRef[] }

/** `allocated`: how many PoB has, when which ones is unknown.
 *  `incomplete`: some taken nodes may be unknown, so no node is called missing. 'sync': a PoB character would fill them in;
 *  'game-files': there is one, but not all its nodes can be looked up in the game files. */
export interface PassiveResult extends Partial<PassiveLists> {
  total: number;
  taken?: number;
  since?: string;
  allocated?: number;
  incomplete?: 'sync' | 'game-files';
  /** The guide's class, when the character is another one: nothing is compared then. */
  otherClass?: string;
  path?: PassivePath;
}

export interface PassiveInput {
  /** The guide's stages in order; without them only this stage is known. */
  guide?: Guide;
  char?: CharLogState;
  /** The character's PoB snapshot; leave it out when it is someone else's. */
  snap?: CharacterSnapshot;
  /** When the log starts, as it writes it ("2026/05/30 19:12:21", local time). */
  since?: string;
  /** Names from the game log, by node id. */
  names?: Record<string, string>;
  tree?: PassiveTree;
  map?: TreeMap;
}

/** Nodes nobody spends a point on: ascendancy starts, and campaign quest rewards shown on the tree. */
const FREE = /^Ascendancy.*Start_*$|^QuestFlagReward/;
const isAscendancy = (id: string) => id.startsWith('Ascendancy');

const CLASSES = new Set(['Warrior', 'Marauder', 'Ranger', 'Huntress', 'Witch', 'Sorceress', 'Mercenary', 'Duelist', 'Monk', 'Shadow', 'Druid', 'Templar']);
const ascendancyClass = (id: string) => /^(?:Ascendancy)?([A-Za-z]+)\d/.exec(id)?.[1];

/** The guide's class ("Witch3" → "Witch") when the character's is known to differ. The log names the ascendancy instead of
 *  the class once ascended; the ascendancy nodes taken then tell the class. */
function otherClass(guide: Guide | undefined, name: string | undefined, ids: Set<string>): string | undefined {
  const want = ascendancyClass(guide?.ascendancy ?? '');
  if (!want || !CLASSES.has(want)) return undefined;
  const own = name && CLASSES.has(name) ? name : ascendancyClass([...ids].find(isAscendancy) ?? '');
  return own && CLASSES.has(own) && own !== want ? want : undefined;
}

interface TreeIndex { byId: Map<string, PassiveNode>; byNum: Map<number, PassiveNode> }
const indexes = new WeakMap<PassiveTree, TreeIndex>();
export function indexTree(tree: PassiveTree): TreeIndex {
  let ix = indexes.get(tree);
  if (!ix) indexes.set(tree, (ix = { byId: new Map(tree.nodes.map((n) => [n.id, n])), byNum: new Map(tree.nodes.map((n) => [n.num, n])) }));
  return ix;
}

/** The nodes the character has, from the log and the PoB snapshot. The log is live, so its refunds beat PoB. */
export function takenPassives({ char, snap, since, tree }: PassiveInput): { ids: Set<string>; known: boolean; incomplete?: 'sync' | 'game-files' } {
  const ix = tree && indexTree(tree);
  const ids = new Set(char?.passives);
  const fromPob = snap?.treeNodes && ix ? snap.treeNodes.flatMap((n) => ix.byNum.get(n)?.id ?? []) : undefined;
  for (const id of fromPob ?? []) if (!char?.refunded.has(id)) ids.add(id);
  for (const id of ids) if (FREE.test(id) || ix?.byId.get(id)?.start) ids.delete(id);
  // PoB covers everything up to its sync, the log everything after its own start: with a gap between them, nodes can be unknown.
  const allRead = fromPob?.length === snap?.treeNodes?.length;
  const joined = !char || !since || !(Date.parse(snap?.takenAt ?? '') < Date.parse(since.replace(/\//g, '-').replace(' ', 'T')));
  if (char?.whole || (fromPob && allRead && joined)) return { ids, known: true };
  return { ids, known: !!char || !!fromPob, incomplete: (snap?.treeNodeCount && !tree) || !allRead ? 'game-files' : 'sync' };
}

/** The game's markup in names: "[Jewel] Socket" and "[Jewel|Jewel] Socket" → "Jewel Socket". */
export const plainName = (name: string) => name.replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, '$1');

export function comparePassives(stage: Stage, input: PassiveInput = {}): PassiveResult {
  const { guide, char, snap, since, names, tree, map } = input;
  const total = stage.passives.length;
  const { ids, known, incomplete } = takenPassives(input);
  const ref = (id: string): PassiveRef => {
    const name = (tree && indexTree(tree).byId.get(id)?.name) || (names && Object.hasOwn(names, id) ? names[id] : undefined);
    return name ? { id, name: plainName(name) } : { id };
  };
  const path = (taken: Set<string>): { path?: PassivePath } => {
    if (!map) return {};
    const { gap, next } = guidePath(stage, taken, map, !!snap?.ascendClassName);
    // With an incomplete check, a "next" node may be taken already.
    return { path: { taken: [...taken], gap: gap.map(ref), next: incomplete && known ? [] : next.map(ref) } };
  };
  // PoB's count includes the class start.
  if (!known) return { total, ...(snap?.treeNodeCount ? { allocated: snap.treeNodeCount - 1 } : {}), ...path(ids) };
  const other = otherClass(guide, char?.className ?? snap?.className, ids);
  if (other) return { total, otherClass: other, ...path(new Set()) };

  const stages = guide?.stages ?? [stage];
  if (map) for (const id of impliedNodes(ids, [...new Set([...stage.passives, ...stages.flatMap((s) => s.passives)])], map)) ids.add(id);
  const at = stages.findIndex((s) => s.file === stage.file);
  const inStages = (list: Stage[]) => new Set(list.flatMap((s) => s.passives));
  const now = new Set(stage.passives);
  const later = inStages(at < 0 ? [] : stages.slice(at + 1));
  const earlier = inStages(at < 0 ? [] : stages.slice(0, at));
  // A guide that never mentions the ascendancy says nothing about the points spent there.
  const guideAscends = stages.some((s) => s.passives.some(isAscendancy));

  const lists: PassiveLists = { missing: [], offGuide: [], ahead: [], refund: [], link: [] };
  if (!incomplete) lists.missing = stage.passives.filter((id) => !ids.has(id)).map(ref);
  const extra: string[] = [];
  for (const id of ids) {
    if (now.has(id) || (isAscendancy(id) && !guideAscends)) continue;
    if (later.has(id)) lists.ahead.push(ref(id));
    else extra.push(id);
  }
  // Unknown nodes would make the tree look cut already: count the stage's as taken then.
  const held = new Set(map ? holdingNodes(stage, incomplete ? new Set([...ids, ...now]) : ids, extra, new Set([...now, ...later]), map) : []);
  for (const id of extra) (held.has(id) ? lists.link : earlier.has(id) ? lists.refund : lists.offGuide).push(ref(id));
  return {
    total,
    taken: stage.passives.filter((id) => ids.has(id)).length,
    ...lists,
    ...(char && since ? { since } : {}),
    ...(incomplete ? { incomplete } : {}),
    ...path(ids),
  };
}

export interface PassiveGroup { name?: string; ids: string[] }
/** Nodes that share a name as one row, in the order given; those without a name share the last row. */
export function groupPassives(nodes: PassiveRef[]): PassiveGroup[] {
  const groups = new Map<string | undefined, string[]>();
  for (const { id, name } of nodes) groups.set(name, [...(groups.get(name) ?? []), id]);
  const unnamed = groups.get(undefined);
  groups.delete(undefined);
  return [...[...groups].map(([name, ids]) => ({ name: name!, ids })), ...(unnamed ? [{ ids: unnamed }] : [])];
}

export const groupText = ({ name, ids }: PassiveGroup) => (name === undefined ? `${ids.length} unnamed` : ids.length > 1 ? `${name} ×${ids.length}` : name);

const SHOWN = 3;
/** "Raw Power, Spell Damage ×2, +3 more" */
export function passiveNames(nodes: PassiveRef[]): string {
  const groups = groupPassives(nodes);
  const rest = groups.slice(SHOWN).reduce((n, g) => n + g.ids.length, 0);
  return [...groups.slice(0, SHOWN).map(groupText), ...(rest ? [`+${rest} more`] : [])].join(', ');
}
