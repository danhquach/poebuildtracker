// Regenerates src/core/gemNames.json from Path of Building Community's PoE2 gem data.
// Gem data (c) Grinding Gear Games; PoB Community code is MIT. Run after each game patch.
import { writeFileSync } from 'node:fs';

const SRC = 'https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/dev/src/Data/Gems.lua';
const res = await fetch(SRC);
if (!res.ok) throw new Error(`fetch failed: ${res.status}`);
const lua = await res.text();

const names = {};
for (const block of lua.split(/\n\t\["/).slice(1)) {
  const name = block.match(/\n\t\tname = "([^"]+)"/)?.[1];
  const gameId = block.match(/\n\t\tgameId = "([^"]+)"/)?.[1];
  if (!name || !gameId) continue;
  const id = gameId.split('/').pop();
  names[id] ??= name;
}
const sorted = Object.fromEntries(Object.entries(names).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(new URL('../src/core/gemNames.json', import.meta.url), JSON.stringify(sorted, null, 1) + '\n');
console.log(`wrote ${Object.keys(sorted).length} gem names`);
