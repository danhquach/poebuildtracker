import { describe, expect, it } from 'vitest';
import { pickGuide, pickStage } from '../../src/core/stage';
import type { Guide, Stage } from '../../src/core/types';

const st = (name: string): Stage => ({ name, file: `${name}.build`, skills: [], gear: [], passives: [] });
const guide = (...names: string[]): Guide => ({ key: 'k', title: 't', ascendancy: '', stages: names.map(st), skipped: [] });
const ed = guide('Act 1', 'Act 2', 'Act 3');
const plants = guide('ACT 1', 'ACT 2', 'Interludes');

describe('pickGuide', () => {
  const a: Guide = { ...guide('Act 1'), key: 'a', stages: [{ ...st('Act 1'), file: 'Act 1 - A.build' }] };
  const b: Guide = { ...guide('Act 1'), key: 'b', stages: [{ ...st('Act 1'), file: 'Act 1 - B.build' }] };

  it('pre-selects the guide loaded in game, else the first', () => {
    expect(pickGuide([a, b], 'Act 1 - B.build')?.key).toBe('b');
    expect(pickGuide([a, b], 'act 1 - b.BUILD')?.key).toBe('b');
    expect(pickGuide([a, b], 'Other.build')?.key).toBe('a');
    expect(pickGuide([a, b], undefined)?.key).toBe('a');
    expect(pickGuide([], 'x')).toBeUndefined();
  });

  it('a manual pick wins until another guide is loaded in game', () => {
    expect(pickGuide([a, b], 'Act 1 - B.build', { key: 'a', loadedFile: 'Act 1 - B.build' })?.key).toBe('a');
    expect(pickGuide([a, b], 'Act 1 - B.build', { key: 'a', loadedFile: 'Act 1 - A.build' })?.key).toBe('b');
    expect(pickGuide([a, b], undefined, { key: 'gone', loadedFile: undefined })?.key).toBe('a');
  });
});

describe('pickStage', () => {
  it('matches the act, in either case', () => {
    expect(pickStage(ed, 2).name).toBe('Act 2');
    expect(pickStage(plants, 2).name).toBe('ACT 2');
  });

  it('a manual pick wins until the act changes', () => {
    expect(pickStage(plants, 2, { stage: 'Interludes', act: 2 }).name).toBe('Interludes');
    expect(pickStage(plants, 1, { stage: 'Interludes', act: 2 }).name).toBe('ACT 1');
  });

  it('no match → the first stage', () => {
    expect(pickStage(ed, 9).name).toBe('Act 1');
    expect(pickStage(ed, undefined).name).toBe('Act 1');
    expect(pickStage(ed, 1, { stage: 'Gone', act: 1 }).name).toBe('Act 1');
  });

  it('Act 1 does not match Act 10', () => {
    expect(pickStage(guide('Act 10', 'Act 1'), 1).name).toBe('Act 1');
  });
});
