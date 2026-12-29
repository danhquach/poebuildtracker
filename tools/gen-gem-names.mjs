// Regenerates src/core/gemNames.json and minionNames.json (spectres and companions) from Path of Building Community's PoE2 data.
// Gem data (c) Grinding Gear Games; PoB Community code is MIT. Run after each game patch.
import { readFileSync, writeFileSync } from 'node:fs';

const SRC = 'https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/dev/src/Data/';
async function get(file) {
  const res = await fetch(SRC + file);
  if (!res.ok) throw new Error(`${file}: fetch failed: ${res.status}`);
  return res.text();
}
const lua = await get('Gems.lua');

const names = {};
for (const block of lua.split(/\n\t\["/).slice(1)) {
  const name = block.match(/\n\t\tname = "([^"]+)"/)?.[1];
  const gameId = block.match(/\n\t\tgameId = "([^"]+)"/)?.[1];
  if (!name || !gameId) continue;
  const id = gameId.split('/').pop();
  names[id] ??= name;
}

// Monsters a newer PoB dropped are kept: a build saved in an older one still names them.
const minions = JSON.parse(readFileSync(new URL('../src/core/minionNames.json', import.meta.url), 'utf8'));
for (const m of (await get('Spectres.lua')).matchAll(/^minions\["Metadata\/Monsters\/([^"]+)"\] = \{\r?\n\tname = "([^"]+)"/gm)) minions[m[1]] = m[2];

for (const [file, table] of [['gemNames.json', names], ['minionNames.json', minions]]) {
  const sorted = Object.fromEntries(Object.entries(table).sort(([a], [b]) => a.localeCompare(b)));
  if (!Object.keys(sorted).length) throw new Error(`${file}: nothing found`);
  writeFileSync(new URL(`../src/core/${file}`, import.meta.url), JSON.stringify(sorted, null, 1) + '\n');
  console.log(`${file}: ${Object.keys(sorted).length} names`);
}
