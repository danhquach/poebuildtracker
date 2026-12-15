import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pkg = JSON.parse(readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8')) as { description: string };

describe('package.json description', () => {
  // The installer puts it in each shortcut's comment. At 260 characters or more, Windows writes a broken
  // shortcut: its Start in and icon fields come out garbled (no icon, and the app opens to a white page).
  it('is shorter than 260 characters', () => {
    expect(pkg.description.length).toBeLessThan(260);
  });
});
