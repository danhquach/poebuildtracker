// Builds build/icon.ico (and build/icon.png) from the PNGs in build/icons/.
// The PNGs are the SVGs rendered at each size in Chromium: build/icon-small.svg for 16 and 24 px (no badge,
// so it stays readable), build/icon.svg for the rest. The icon is original art; no game assets.
// ICO entries hold PNG data (supported since Windows Vista).
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const sizes = [16, 24, 32, 48, 64, 128, 256];
const pngs = sizes.map((s) => readFileSync(`${root}build/icons/${s}.png`));

const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2); // 1 = icon
header.writeUInt16LE(sizes.length, 4);
let offset = 6 + 16 * sizes.length;
const entries = sizes.map((s, i) => {
  const e = Buffer.alloc(16);
  e.writeUInt8(s >= 256 ? 0 : s, 0); // 0 means 256
  e.writeUInt8(s >= 256 ? 0 : s, 1);
  e.writeUInt16LE(1, 4); // planes
  e.writeUInt16LE(32, 6); // bits per pixel
  e.writeUInt32LE(pngs[i].length, 8);
  e.writeUInt32LE(offset, 12);
  offset += pngs[i].length;
  return e;
});
writeFileSync(`${root}build/icon.ico`, Buffer.concat([header, ...entries, ...pngs]));
copyFileSync(`${root}build/icons/512.png`, `${root}build/icon.png`);
console.log(`build/icon.ico: ${sizes.join(', ')} px`);
