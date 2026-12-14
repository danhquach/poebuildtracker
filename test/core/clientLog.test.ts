import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyLogLines, createLogState } from '../../src/core/clientLog';

const lines = readFileSync(new URL('../fixtures/client.txt', import.meta.url), 'utf8').split('\n');
const state = applyLogLines(createLogState(), lines);
const P = '2026/12/13 14:00:00 1 abc [INFO Client 1] ';

describe('log fixture', () => {
  it('tracks each character', () => {
    expect(state.chars.CharA).toMatchObject({ className: 'Witch', level: 15 });
    expect(state.chars.CharA!.passives.size).toBe(18);
    expect(state.chars.CharB).toMatchObject({ className: 'Druid', level: 10 });
    expect(state.chars.CharB!.passives.size).toBe(9);
    expect(state.chars.CharC).toMatchObject({ className: 'Witch', level: 5 });
    expect(state.chars.CharC!.passives.size).toBe(4);
    expect(Object.keys(state.chars).sort()).toEqual(['CharA', 'CharB', 'CharC']);
  });

  it('follows the active character, act and zone', () => {
    expect(state.active).toBe('CharA');
    expect(state.act).toBe(1);
    expect(state.zone).toBeTruthy();
    expect(['(null)', '(unknown)', 'Act 1']).not.toContain(state.zone);
  });

  it('records the guide loaded in game and when the log starts', () => {
    expect(state.loadedGuideFile).toBe('Act 4 - [0.5.5] ED Contagion Campaign Le.build');
    expect(state.firstSeen?.startsWith('2026/05/30')).toBe(true);
    expect(state.chars.CharA!.leveledAt).toBe('2026/12/13 13:59:55');
  });
});

describe('log lines', () => {
  const fresh = () => applyLogLines(createLogState(), [`${P}: Hero (Witch) is now level 3`]);

  it('unallocate removes the id', () => {
    const s = applyLogLines(fresh(), [
      `${P}Successfully allocated passive skill id: spells1, name: Spell Damage`,
      `${P}Successfully allocated passive skill id: spells3, name: Spell Damage`,
      `${P}Successfully unallocated passive skill id: spells1, name: Spell Damage`,
    ]);
    expect([...s.chars.Hero!.passives]).toEqual(['spells3']);
  });

  it('reads the act from G<n>_ area codes and keeps it for other areas', () => {
    const s = applyLogLines(fresh(), [`${P}Generating level 40 area "G3_10" with seed 1`]);
    expect(s.act).toBe(3);
    applyLogLines(s, [`${P}Generating level 41 area "Conquerors_Prison" with seed 1`]);
    expect(s.act).toBe(3);
  });

  it('ignores placeholder zones', () => {
    const s = applyLogLines(fresh(), [`${P}[SCENE] Set Source [Clearfell]`, `${P}[SCENE] Set Source [(null)]`, `${P}[SCENE] Set Source [Act 2]`]);
    expect(s.zone).toBe('Clearfell');
  });

  it('a chat line that looks like a level-up changes nothing', () => {
    const s = fresh();
    const before = JSON.stringify({ ...s, chars: Object.keys(s.chars) });
    applyLogLines(s, [
      `${P}#Someone: is now level 99`,
      `${P}#Someone: Hero (Witch) is now level 99`,
      `${P}@From Someone: Villain (Druid) is now level 99`,
      ': Villain (Druid) is now level 99',
    ]);
    expect(JSON.stringify({ ...s, chars: Object.keys(s.chars) })).toBe(before);
    expect(s.chars.Hero!.level).toBe(3);
  });

  it('switches the active character and credits passives to it', () => {
    const s = applyLogLines(fresh(), [
      `${P}: Other (Druid) is now level 7`,
      `${P}Successfully allocated passive skill id: x1, name: X`,
    ]);
    expect(s.active).toBe('Other');
    expect(s.chars.Other!.passives.has('x1')).toBe(true);
    expect(s.chars.Hero!.passives.size).toBe(0);
  });

  it('stores only the file name of a loaded guide (Windows paths)', () => {
    const s = applyLogLines(fresh(), [`${P}[BuildPlanner] Successfully loaded build 'file:C:\\Docs\\BuildPlanner\\Act 1 - g.build'`]);
    expect(s.loadedGuideFile).toBe('Act 1 - g.build');
  });

  it('handles CRLF line endings', () => {
    const s = applyLogLines(createLogState(), [`${P}: Hero (Witch) is now level 4\r`]);
    expect(s.chars.Hero!.level).toBe(4);
  });
});
