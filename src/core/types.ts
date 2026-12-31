export interface GemRef { id: string; levelMin?: number }
export interface GuideSkill extends GemRef { supports: GemRef[] }
/** `slot` is the PoB slot name after the slot map (e.g. "Weapon 2", "Flask 1"). */
export interface GuideSlot { slot: string; base?: string; mods: string[]; unique?: string; levelMin?: number }
/** `passives` holds distinct ids, with `Ascendancy*Start` excluded. */
export interface Stage { name: string; file: string; skills: GuideSkill[]; gear: GuideSlot[]; passives: string[] }
export interface Guide { key: string; title: string; ascendancy: string; stages: Stage[]; skipped: string[] }

export type Rarity = 'NORMAL' | 'MAGIC' | 'RARE' | 'UNIQUE';
/** `estimated`: the `mods` whose roll PoB didn't save, taken at the middle of their range. */
export interface CharItem { rarity: Rarity; name: string; base: string; mods: string[]; estimated?: string[] }
/** From PoB: the gem's own level, the monster id of a spectre or companion, and whether an item, the tree or the
 *  weapon type grants the skill (its level then follows the item or character, not an uncut gem). */
export interface GemInfo { level?: number; minion?: string; granted?: boolean }
export interface CharacterSnapshot {
  className: string;
  /** Once ascended, the game log names the ascendancy instead of the class. */
  ascendClassName?: string;
  level: number;
  skillGroups: string[][];
  /** Same shape as `skillGroups`. Snapshots saved by older app versions have none. */
  gemInfo?: GemInfo[][];
  /** The league last picked in PoB's import tab. */
  league?: string;
  items: Record<string, CharItem>;
  treeNodeCount: number;
  /** The allocated nodes, by PoB's numeric ids. Snapshots saved by older app versions have none. */
  treeNodes?: number[];
  looksLikeGuide: boolean;
  takenAt: string;
}

/** `refunded`: passives last seen unallocated. `whole`: every level-up since level 2 is in the log, so `passives` is everything they have. */
export interface CharLogState { name: string; className: string; level: number; passives: Set<string>; refunded: Set<string>; whole: boolean; leveledAt: string }
export interface LogState {
  chars: Record<string, CharLogState>;
  /** Known other players: seen joining or leaving the area, or marked "Not me". Their level-ups are ignored. */
  others: Set<string>;
  active?: string;
  /** The game was at the login or character screen since the last level-up, so another character may be playing. */
  atSelect?: boolean;
  /** Passive events since then: they go to whoever levels up next. `changed`: the event changed the active character's passives. */
  sinceSelect?: { id: string; on: boolean; changed: boolean }[];
  /** The names the log gives passives, by id. */
  passiveNames: Record<string, string>;
  act?: number;
  zone?: string;
  loadedGuideFile?: string;
  firstSeen?: string;
}
