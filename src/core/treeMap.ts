import type { Stage } from './types';

/** A node on the drawn tree, in the game's own coordinates. `asc`: the ascendancy it belongs to ("Witch3"). */
export interface MapNode { id: string; name: string; x: number; y: number; kind?: 'notable' | 'keystone' | 'jewel'; asc?: string; start?: true }
/** Two indexes into `nodes`; a curved line also has the centre of its circle. */
export type MapEdge = [a: number, b: number, cx?: number, cy?: number];
export interface TreeMap { nodes: MapNode[]; edges: MapEdge[] }

/** The game's pictures for the tree, each as a number the window can ask for. */
export interface TreeArt {
  /** A frame's picture for a node that isn't taken, can be taken next, and is taken. */
  frames: [normal: number, next: number, taken: number][];
  /** By node id: an index into `frames`, and the node's icon. */
  nodes: Record<string, [frame: number, icon?: number]>;
  /** The faint symbol in the middle of a group of nodes. */
  emblems: [x: number, y: number, picture: number][];
}

interface MapIndex { at: Map<string, MapNode>; near: Map<string, string[]> }
const indexes = new WeakMap<TreeMap, MapIndex>();
export function indexMap(map: TreeMap): MapIndex {
  let ix = indexes.get(map);
  if (ix) return ix;
  const near = new Map<string, string[]>(map.nodes.map((n) => [n.id, []]));
  for (const [a, b] of map.edges) {
    const [p, q] = [map.nodes[a]!.id, map.nodes[b]!.id];
    near.get(p)!.push(q);
    near.get(q)!.push(p);
  }
  indexes.set(map, (ix = { at: new Map(map.nodes.map((n) => [n.id, n])), near }));
  return ix;
}

/** Every member joined to `from` through other members. */
function reach(map: MapIndex, from: Iterable<string>, members: Set<string>): Set<string> {
  const seen = new Set(from);
  for (const id of seen) for (const n of map.near.get(id) ?? []) if (members.has(n)) seen.add(n);
  return seen;
}

export interface GuidePath {
  /** Nodes no stage lists, but the stage's own can't be reached without them (the tree changed since the guide was made). */
  gap: string[];
  /** Untaken nodes of the stage or a gap that a point can go to now. */
  next: string[];
}

/** Where the class and the ascendancies in play begin. The guide doesn't name the class start: it is the one its nodes, or the
 *  taken ones, begin at. */
function startNodes(stage: Pick<Stage, 'passives'>, taken: Set<string>, { at, near }: MapIndex): { main: string[]; ascendancy: string[] } {
  const starts = (id: string) => (near.get(id) ?? []).filter((n) => at.get(n)?.start);
  const all = [...taken, ...stage.passives];
  const first = all.find((id) => !at.get(id)?.asc && starts(id).length);
  return { main: first ? starts(first).slice(0, 1) : [], ascendancy: [...new Set(all.filter((id) => at.get(id)?.asc).flatMap(starts))] };
}

export function guidePath(stage: Stage, taken: Set<string>, map: TreeMap, ascended: boolean): GuidePath {
  const ix = indexMap(map);
  const { at, near } = ix;
  const { main, ascendancy } = startNodes(stage, taken, ix);
  const starts = [...main, ...ascendancy];
  const members = new Set([...stage.passives, ...taken]);
  const gap: string[] = [];
  for (;;) {
    const joined = reach(ix, starts, members);
    const apart = new Set(stage.passives.filter((id) => at.has(id) && !joined.has(id)));
    // The shortest way from what is joined to any part that isn't.
    const via = new Map<string, string | undefined>([...joined].map((id) => [id, undefined]));
    let hit: string | undefined;
    if (apart.size) for (const id of via.keys()) {
      if (apart.has(id)) { hit = id; break; }
      for (const n of near.get(id) ?? []) if (!via.has(n) && !at.get(n)?.start) via.set(n, id);
    }
    if (hit === undefined) break;
    for (let id = via.get(hit); id !== undefined && !joined.has(id); id = via.get(id)) {
      gap.push(id);
      members.add(id);
    }
    // Two parts can only be apart with a node between them; without one the graph is inconsistent.
    if (!gap.length) break;
  }
  const inAscendancy = ascended || [...taken].some((id) => at.get(id)?.asc);
  const from = new Set([...taken, ...main, ...(inAscendancy ? ascendancy : [])]);
  return { gap, next: [...stage.passives, ...gap].filter((id) => !taken.has(id) && (near.get(id) ?? []).some((n) => from.has(n))) };
}

/** Nodes that must be taken although neither the log nor PoB has them: a taken part the start doesn't reach is joined by the
 *  shortest way through the guide's nodes, else by one node when only one fits. Anything less certain is left out. */
export function impliedNodes(taken: Set<string>, guide: string[], map: TreeMap): string[] {
  const ix = indexMap(map);
  const { at, near } = ix;
  const { main, ascendancy } = startNodes({ passives: guide }, taken, ix);
  const wanted = new Set(guide);
  const members = new Set(taken);
  const free = (id: string) => !members.has(id) && !at.get(id)?.start;

  const wayBack = (part: Set<string>, joined: Set<string>): string[] => {
    const via = new Map<string, string | undefined>([...part].map((id) => [id, undefined]));
    for (const id of via.keys()) {
      if (!part.has(id) && near.get(id)!.some((n) => joined.has(n))) {
        const way: string[] = [];
        for (let n: string | undefined = id; n !== undefined && !part.has(n); n = via.get(n)) way.push(n);
        return way;
      }
      for (const n of near.get(id) ?? []) if (!via.has(n) && wanted.has(n) && free(n)) via.set(n, id);
    }
    const single = new Set([...part].flatMap((id) => near.get(id) ?? []).filter((n) => free(n) && near.get(n)!.some((m) => joined.has(m))));
    return single.size === 1 ? [...single] : [];
  };

  const implied: string[] = [];
  for (let found = true; found; ) {
    found = false;
    const joined = reach(ix, [...main, ...ascendancy], members);
    const seen = new Set(joined);
    for (const id of taken) {
      if (seen.has(id) || !at.has(id)) continue;
      const part = reach(ix, [id], members);
      for (const n of part) seen.add(n);
      const way = wayBack(part, joined);
      for (const n of way) members.add(n);
      implied.push(...way);
      if (way.length) { found = true; break; }
    }
  }
  return implied;
}

/** Which of `extra` can't be refunded without cutting `wanted` nodes off from the start. */
export function holdingNodes(stage: Stage, taken: Set<string>, extra: string[], wanted: Set<string>, map: TreeMap): string[] {
  const ix = indexMap(map);
  const { main, ascendancy } = startNodes(stage, taken, ix);
  const starts = [...main, ...ascendancy];
  const kept = [...reach(ix, starts, taken)].filter((id) => wanted.has(id));
  return extra.filter((id) => {
    const without = new Set(taken);
    without.delete(id);
    const left = reach(ix, starts, without);
    return kept.some((k) => !left.has(k));
  });
}
