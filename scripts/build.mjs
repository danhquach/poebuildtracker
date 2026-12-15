// Bundles the Electron main process, the preload bridge and the window page into dist/.
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// fileURLToPath, not URL.pathname: on Windows the pathname is "/D:/…".
const root = fileURLToPath(new URL('..', import.meta.url));
rmSync(`${root}dist`, { recursive: true, force: true });

const common = { bundle: true, logLevel: 'warning', sourcemap: false, legalComments: 'none' };
await Promise.all([
  build({ ...common, entryPoints: [`${root}src/main/main.ts`], outfile: `${root}dist/main/main.cjs`, platform: 'node', format: 'cjs', target: 'node22', external: ['electron'] }),
  // Sandboxed preloads must be CommonJS.
  build({ ...common, entryPoints: [`${root}src/main/preload.ts`], outfile: `${root}dist/main/preload.cjs`, platform: 'node', format: 'cjs', target: 'node22', external: ['electron'] }),
  build({ ...common, entryPoints: [`${root}src/renderer/app.ts`], outfile: `${root}dist/renderer/app.js`, platform: 'browser', format: 'iife', target: 'chrome130' }),
]);
mkdirSync(`${root}dist/renderer`, { recursive: true });
for (const f of ['index.html', 'styles.css']) cpSync(`${root}src/renderer/${f}`, `${root}dist/renderer/${f}`);
// The window and page icon (the .exe and installer get build/icon.ico from electron-builder).
cpSync(`${root}build/icons/256.png`, `${root}dist/renderer/icon.png`);
