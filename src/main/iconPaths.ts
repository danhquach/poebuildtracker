import { normGemId } from '../core/gems';
import { readDat, type TableName } from './datTable';
import type { GameFiles } from './gameFiles';

/** In-game .dds paths by gem id (last segment), base type name and unique name. Plain JSON, so it can be cached. */
export interface IconIndex {
  gems: Record<string, string>;
  bases: Record<string, string>;
  uniques: Record<string, string>;
}

async function table(game: GameFiles, name: TableName) {
  const bytes = await game.read(`Data/Balance/${name}.datc64`);
  if (!bytes) throw new Error(`${name} not found in the game files`);
  return readDat(name, bytes);
}

/** Builds the index from BaseItemTypes → ItemVisualIdentity, and UniqueStashLayout → Words for uniques. */
export async function readIconIndex(game: GameFiles): Promise<IconIndex> {
  const bases = await table(game, 'BaseItemTypes');
  const visuals = await table(game, 'ItemVisualIdentity');
  const stash = await table(game, 'UniqueStashLayout');
  const words = await table(game, 'Words');

  const dds = visuals.strings('DDSFile');
  const art = (row: number | null): string | undefined => (row === null ? undefined : dds[row] || undefined);
  const index: IconIndex = { gems: {}, bases: {}, uniques: {} };

  const ids = bases.strings('Id');
  const names = bases.strings('Name');
  const baseArt = bases.keys('ItemVisualIdentity');
  ids.forEach((id, row) => {
    const path = art(baseArt[row]!);
    if (!path) return;
    if (/\/Gems?\//.test(id)) {
      index.gems[normGemId(id)] ??= path;
      return;
    }
    const name = names[row];
    if (!name) return;
    // A few names are shared by a unique-art copy; the plain base type's art is under Basetypes/.
    const had = index.bases[name];
    if (!had || (!had.includes('/Basetypes/') && path.includes('/Basetypes/'))) index.bases[name] = path;
  });

  const text = words.strings('Text');
  const stashWords = stash.keys('WordsKey');
  const stashArt = stash.keys('ItemVisualIdentityKey');
  const alternate = stash.bools('IsAlternateArt');
  stashWords.forEach((word, row) => {
    const name = word === null ? undefined : text[word];
    const path = art(stashArt[row]!);
    if (!name || !path || alternate[row]) return;
    index.uniques[name] ??= path;
  });
  return index;
}

const own = (map: Record<string, string>, key: string | undefined) => (key && Object.hasOwn(map, key) ? map[key] : undefined);

export function gemIconPath(index: IconIndex, gemId: string): string | undefined {
  return own(index.gems, normGemId(gemId));
}

const byLength = new WeakMap<IconIndex, string[]>();

/** The longest base type name inside a magic item's name ("Beryl Lazuli Ring of Excitement" → "Lazuli Ring"). */
function baseInName(index: IconIndex, name: string): string | undefined {
  let names = byLength.get(index);
  if (!names) byLength.set(index, (names = Object.keys(index.bases).sort((a, b) => b.length - a.length)));
  return names.find((b) => name.includes(b));
}

/** A unique's own art when it is known, else its base type's; a magic item's base is found in its name. */
export function itemIconPath(index: IconIndex, base: string | undefined, unique?: string): string | undefined {
  return own(index.uniques, unique) ?? own(index.bases, base) ?? (base ? own(index.bases, baseInName(index, base)) : undefined);
}
