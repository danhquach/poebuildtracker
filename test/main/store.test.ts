import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { Store } from '../../src/main/store';

it('round-trips JSON with Sets, and falls back when missing or corrupt', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pbt-'));
  try {
    const s = new Store(join(dir, 'data'));
    expect(s.load('log', { none: true })).toEqual({ none: true });
    const v = { chars: { A: { passives: new Set(['a', 'b']), level: 3 } }, offset: 10 };
    s.save('log', v);
    expect(s.load('log', {})).toEqual(v);
    s.save('bad', 1);
    writeFileSync(join(dir, 'data', 'bad.json'), '{oops');
    expect(s.load('bad', 'fb')).toBe('fb');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
