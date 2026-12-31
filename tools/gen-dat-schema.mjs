// Regenerates src/main/datSchema.json: the PoE2 column layouts of the game tables the icon lookup reads.
// Source: poe-tool-dev/dat-schema (MIT). Run after a game patch changes a table (the app then shows text, not icons).
import { writeFileSync } from 'node:fs';

const SRC = 'https://github.com/poe-tool-dev/dat-schema/releases/download/latest/schema.min.json';
const TABLES = ['BaseItemTypes', 'ItemVisualIdentity', 'UniqueStashLayout', 'Words', 'PassiveSkills', 'PassiveSkillTrees', 'PassiveSkillTreeUIArt', 'PassiveSkillTreeNodeFrameArt', 'Ascendancy'];
const POE2 = 2;

const res = await fetch(SRC);
if (!res.ok) throw new Error(`fetch failed: ${res.status}`);
const schema = await res.json();
if (schema.version !== 7) throw new Error(`schema format ${schema.version}, expected 7`);

const tables = {};
for (const name of TABLES) {
  const found = schema.tables.filter((t) => t.name === name && t.validFor & POE2);
  const table = found.find((t) => t.validFor === POE2) ?? found[0];
  if (!table) throw new Error(`no PoE2 schema for ${name}`);
  tables[name] = table.columns.map((c) => ({
    name: c.name,
    type: c.type,
    ...(c.array ? { array: true } : {}),
    ...(c.interval ? { interval: true } : {}),
  }));
}
const out = { createdAt: new Date(schema.createdAt * 1000).toISOString(), tables };
writeFileSync(new URL('../src/main/datSchema.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
console.log(`wrote ${TABLES.length} tables (schema of ${out.createdAt})`);
