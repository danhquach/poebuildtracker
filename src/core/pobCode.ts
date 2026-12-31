import { inflateSync } from 'node:zlib';
import { XMLParser } from 'fast-xml-parser';
import { normGemId } from './gems';
import type { CharacterSnapshot, CharItem, GemInfo, Rarity } from './types';

export class PobCodeError extends Error {
  constructor() {
    super('not a valid PoB code');
    this.name = 'PobCodeError';
  }
}

const MAX_CODE = 2 * 1024 * 1024;
const MAX_XML = 16 * 1024 * 1024;
const MAX_GROUPS = 300;
const MAX_GEMS = 50;

/** URL-safe base64 → zlib → XML. Throws `PobCodeError` for anything that isn't a PoB2 export. */
export function decodePobCode(code: string): string {
  const b64 = code.replace(/\s+/g, '');
  if (!b64 || b64.length > MAX_CODE || !/^[A-Za-z0-9+/_=-]+$/.test(b64)) throw new PobCodeError();
  let xml: string;
  try {
    xml = inflateSync(Buffer.from(b64.replace(/-/g, '+').replace(/_/g, '/'), 'base64'), { maxOutputLength: MAX_XML }).toString('utf8');
  } catch {
    throw new PobCodeError();
  }
  if (!POB_XML.test(xml)) throw new PobCodeError();
  return xml;
}

const MAX_INPUT = 4 * 1024 * 1024;
const POB_XML = /^\s*(<\?xml[^>]*\?>\s*)?<PathOfBuilding2[\s>]/;

/** A PoB2 code, or the XML of a saved PoB2 build file. Throws `PobCodeError` for anything else. */
export function parseCharacterInput(text: string, takenAt: string): CharacterSnapshot {
  if (text.length > MAX_INPUT) throw new PobCodeError();
  const t = text.trim();
  const xml = t.startsWith('<') ? t : decodePobCode(t);
  // The parser accepts cut-off XML, so a save read mid-write must be refused here.
  if (!POB_XML.test(xml) || !/<\/PathOfBuilding2>\s*$/.test(xml)) throw new PobCodeError();
  try {
    return parseCharacter(xml, takenAt);
  } catch {
    throw new PobCodeError();
  }
}

const ARRAYS = new Set(['SkillSet', 'Skill', 'Gem', 'Item', 'ItemSet', 'Slot', 'Spec']);
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  parseAttributeValue: false,
  trimValues: false,
  isArray: (name) => ARRAYS.has(name),
});

type Node = Record<string, any>;

function pick(list: Node[] | undefined, id: unknown): Node | undefined {
  if (!list?.length) return undefined;
  return list.find((n) => String(n.id) === String(id)) ?? list[0];
}

const FLAG_LINES = new Set(['Corrupted', 'Mirrored', 'Split', 'Unidentified', 'Sanctified']);

/** Far above any real item: a made-up one could otherwise make the comparison slow. */
export const MAX_MODS = 60;
export const MAX_MOD_LENGTH = 500;

const RANGE = /([+-]?)\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g;

/** PoB writes a rolled mod as its range plus where in it the roll is: "{range:0.5}+(60-80) to maximum Life" → "+70 to maximum Life".
 *  Without a `{range:}` tag PoB takes the middle, and so does this; the mod is then marked as estimated. */
function rolledMod(line: string): { mod: string; estimated: boolean } {
  const tag = /\{range:(-?\d+(?:\.\d+)?)\}/.exec(line)?.[1];
  const at = tag === undefined ? 0.5 : Number(tag);
  let ranged = false;
  const mod = line.replace(/\{[^{}]*\}/g, '').trim().replace(RANGE, (_, sign: string, low: string, high: string) => {
    ranged = true;
    const decimals = Math.max(...[low, high].map((n) => n.split('.')[1]?.length ?? 0));
    const roll = (Number(low) + at * (Number(high) - Number(low))) * (sign === '-' ? -1 : 1);
    const text = String(Number(roll.toFixed(Math.min(decimals, 6))));
    return sign === '+' && roll >= 0 ? `+${text}` : text;
  });
  return { mod, estimated: ranged && tag === undefined };
}

/** Explicit mods only: skip the name/base lines, the header and the N implicit lines. */
export function parseItemText(text: string): CharItem | undefined {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const rarity = /^Rarity: (NORMAL|MAGIC|RARE|UNIQUE)$/.exec(lines[0] ?? '')?.[1] as Rarity | undefined;
  if (!rarity) return undefined;
  const twoLines = rarity === 'RARE' || rarity === 'UNIQUE';
  const name = lines[1] ?? '';
  const base = twoLines ? (lines[2] ?? '') : name;
  const impIdx = lines.findIndex((l) => /^Implicits: \d+$/.test(l));
  if (impIdx < 0) return { rarity, name, base, mods: [] };
  const selected = lines.slice(0, impIdx).find((l) => l.startsWith('Selected Variant: '))?.slice('Selected Variant: '.length);
  const mods = lines
    .slice(impIdx + 1 + Number(lines[impIdx]!.slice('Implicits: '.length)))
    .filter((l) => {
      const v = /\{variant:([\d,]+)\}/.exec(l)?.[1];
      return !v || selected === undefined || v.split(',').includes(selected);
    })
    .map(rolledMod)
    .filter(({ mod }) => mod && mod.length <= MAX_MOD_LENGTH && !FLAG_LINES.has(mod))
    .slice(0, MAX_MODS);
  const estimated = mods.filter((m) => m.estimated).map((m) => m.mod);
  return { rarity, name, base, mods: mods.map((m) => m.mod), ...(estimated.length ? { estimated } : {}) };
}

function gemInfo(g: Node, granted: boolean): GemInfo {
  const level = Number(g.level);
  const minion = String(g.skillMinion ?? '');
  return { ...(level > 0 ? { level } : {}), ...(minion && minion !== 'nil' ? { minion } : {}), ...(granted ? { granted } : {}) };
}

export function parseCharacter(xml: string, takenAt: string): CharacterSnapshot {
  const pob: Node = parser.parse(xml).PathOfBuilding2 ?? {};
  const build: Node = pob.Build ?? {};

  const skills: Node = pob.Skills ?? {};
  const sets: Node[] = skills.SkillSet ?? [];
  const activeSet = pick(sets, skills.activeSkillSet);
  const skillNodes: Node[] = activeSet?.Skill ?? skills.Skill ?? [];
  const groups = skillNodes
    .map((s) => ((s.Gem ?? []) as Node[]).map((g) => ({ id: normGemId(String(g.gemId ?? '')), info: gemInfo(g, !!s.source && s.source !== 'nil') })).filter((g) => g.id))
    .filter((g) => g.length > 0);

  // Far above any real build; a made-up code could otherwise list a million gems.
  if (groups.length > MAX_GROUPS || groups.some((g) => g.length > MAX_GEMS)) throw new PobCodeError();

  const itemsNode: Node = pob.Items ?? {};
  const byId = new Map<string, CharItem>();
  for (const it of (itemsNode.Item ?? []) as Node[]) {
    const parsed = parseItemText(String(it['#text'] ?? ''));
    if (parsed) byId.set(String(it.id), parsed);
  }
  const slotNodes: Node[] = pick(itemsNode.ItemSet, itemsNode.activeItemSet)?.Slot ?? itemsNode.Slot ?? [];
  // Slot names come from the pasted code: a null-prototype map stops `__proto__` from swapping the prototype.
  const items: Record<string, CharItem> = Object.create(null);
  for (const s of slotNodes) {
    const item = byId.get(String(s.itemId));
    if (String(s.itemId) !== '0' && item) items[String(s.name)] = item;
  }

  const tree: Node = pob.Tree ?? {};
  const spec = ((tree.Spec ?? []) as Node[])[Number(tree.activeSpec ?? 1) - 1] ?? (tree.Spec ?? [])[0];
  const nodes = String(spec?.nodes ?? '').split(',').filter(Boolean);

  const titledSets = sets.filter((s) => String(s.title ?? '').trim()).length;
  const looksLikeGuide = [...byId.values()].some((i) => i.name.startsWith('Example ')) || titledSets > 1;

  const league = String(pob.Import?.lastLeague ?? '');
  const ascend = String(build.ascendClassName ?? '');
  return {
    className: String(build.className ?? ''),
    ...(ascend && ascend !== 'None' ? { ascendClassName: ascend } : {}),
    level: Number(build.level ?? 0),
    skillGroups: groups.map((g) => g.map((x) => x.id)),
    gemInfo: groups.map((g) => g.map((x) => x.info)),
    ...(league ? { league } : {}),
    items,
    treeNodeCount: nodes.length,
    treeNodes: nodes.map(Number).filter(Number.isSafeInteger),
    looksLikeGuide,
    takenAt,
  };
}
