import { normGemId } from './gems';
import { MAX_MODS, MAX_MOD_LENGTH } from './pobCode';
import type { GemRef, Guide, GuideSkill, GuideSlot, Stage } from './types';

const SLOT_MAP: Record<string, string> = {
  Weapon1: 'Weapon 1',
  Offhand1: 'Weapon 2',
  Helm1: 'Helmet',
  BodyArmour1: 'Body Armour',
  Gloves1: 'Gloves',
  Boots1: 'Boots',
  Amulet1: 'Amulet',
  Ring1: 'Ring 1',
  Ring2: 'Ring 2',
  Belt1: 'Belt',
};

interface RawGem { id: string; level_interval?: number[]; support_skills?: RawGem[] }
interface RawSlot { inventory_id: string; slot_x?: number; level_interval?: number[]; additional_text?: string; unique_name?: string }
interface RawBuild { name?: string; link?: string; ascendancy?: string; skills?: RawGem[]; inventory_slots?: RawSlot[]; passives?: { id: string }[] }

const baseName = (p: string) => p.slice(Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) + 1);

function gemRef(g: RawGem): GemRef {
  const ref: GemRef = { id: normGemId(g.id) };
  if (g.level_interval?.[0] !== undefined) ref.levelMin = g.level_interval[0];
  return ref;
}

function slotName(s: RawSlot): string {
  if (s.inventory_id === 'Flask1') return `Flask ${(s.slot_x ?? 0) + 1}`;
  if (s.inventory_id === 'Charm1') return `Charm ${(s.slot_x ?? 0) + 1}`;
  return Object.hasOwn(SLOT_MAP, s.inventory_id) ? SLOT_MAP[s.inventory_id]! : s.inventory_id;
}

function gearSlot(s: RawSlot): GuideSlot {
  const lines = (s.additional_text ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const mods = lines.slice(1).filter((l) => /^\d+\.\s/.test(l)).map((l) => l.replace(/^\d+\.\s+/, '')).filter((l) => l.length <= MAX_MOD_LENGTH).slice(0, MAX_MODS);
  const slot: GuideSlot = { slot: slotName(s), mods };
  if (s.unique_name) slot.unique = s.unique_name;
  else if (lines[0]) slot.base = lines[0];
  if (s.level_interval?.[0] !== undefined) slot.levelMin = s.level_interval[0];
  return slot;
}

function parseRaw(json: string): RawBuild {
  const raw: unknown = JSON.parse(json);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('not a .build object');
  return raw as RawBuild;
}

/** One `.build` file = one stage. Throws on invalid JSON. */
export function parseBuildFile(json: string, fileName: string): Stage {
  return toStage(parseRaw(json), fileName);
}

function toStage(raw: RawBuild, fileName: string): Stage {
  const file = baseName(fileName);
  const dash = file.indexOf(' - ');
  const name = dash >= 0 ? file.slice(0, dash) : file.replace(/\.build$/i, '');
  const skills: GuideSkill[] = (raw.skills ?? []).map((s) => ({ ...gemRef(s), supports: (s.support_skills ?? []).map(gemRef) }));
  const passives = [...new Set((raw.passives ?? []).map((p) => p.id))].filter((id) => !/^Ascendancy.*Start$/.test(id));
  return { name, file, skills, gear: (raw.inventory_slots ?? []).map(gearSlot), passives };
}

function stageRank(name: string): [number, string] {
  const act = /^act (\d+)$/i.exec(name.trim());
  if (act) return [Number(act[1]), name];
  if (/interlude/i.test(name)) return [50, name];
  return [100, name];
}

/** The guide part of a stage name: "Act 1 - [0.5.5] ED Contagion Campaign Le" → "[0.5.5] ED Contagion Campaign Le".
 *  The game cuts names at 40 characters, so the same guide's parts differ in length. */
function guidePart(raw: RawBuild, path: string): string {
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name : baseName(path).replace(/\.build$/i, '');
  const dash = name.indexOf(' - ');
  return dash >= 0 ? name.slice(dash + 3).trim() : '';
}

/** Groups stage files into guides: by the JSON `link` (else the folder), then by the guide part of the name,
 *  where a cut-short part joins the longer one it starts. Mobalytics links can point at the author's other build,
 *  so the title comes from the name; the key is `<link>#<title>`. */
export function groupGuides(files: { path: string; folder: string; content: string }[]): Guide[] {
  const parsed: { raw: RawBuild; stage: Stage; folder: string; base: string; part: string }[] = [];
  const skipped: { path: string; folder: string }[] = [];
  for (const f of files) {
    try {
      const raw = parseRaw(f.content);
      parsed.push({ raw, stage: toStage(raw, f.path), folder: f.folder, base: raw.link || f.folder, part: guidePart(raw, f.path) });
    } catch {
      skipped.push(f);
    }
  }

  // Longest parts first, so each cut-short part finds the full one it starts.
  parsed.sort((a, b) => b.part.length - a.part.length);
  const guides = new Map<string, Guide & { folders: Set<string> }>();
  const reps = new Map<string, string[]>();
  for (const p of parsed) {
    const known = reps.get(p.base) ?? [];
    reps.set(p.base, known);
    let rep = known.find((r) => r.startsWith(p.part));
    if (rep === undefined) {
      rep = p.part;
      known.push(rep);
    }
    const key = p.raw.link ? (rep ? `${p.raw.link}#${rep}` : p.raw.link) : rep ? `${p.folder}#${rep}` : p.folder;
    let g = guides.get(key);
    if (!g) {
      const title = rep || (p.raw.link ? (p.raw.link.replace(/\/+$/, '').split('/').pop() ?? key) : baseName(p.folder));
      g = { key, title, ascendancy: p.raw.ascendancy ?? '', stages: [], skipped: [], folders: new Set() };
      guides.set(key, g);
    }
    g.folders.add(p.folder);
    // The same guide can sit in the Build Planner and in the imported guides: keep the first copy of each file.
    if (!g.stages.some((s) => s.file.toLowerCase() === p.stage.file.toLowerCase())) g.stages.push(p.stage);
  }
  return [...guides.values()].map(({ folders, ...g }) => {
    g.stages.sort((a, b) => {
      const [ra, na] = stageRank(a.name);
      const [rb, nb] = stageRank(b.name);
      return ra - rb || na.localeCompare(nb);
    });
    g.skipped = skipped.filter((s) => folders.has(s.folder)).map((s) => s.path);
    return g;
  });
}
