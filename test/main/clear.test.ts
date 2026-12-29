import { describe, expect, it } from 'vitest';
import { forgetShownSnapshot, moveSnapshot } from '../../src/main/clear';
import type { CharacterSnapshot } from '../../src/core/types';

const snap = (level: number) => ({ className: 'Witch', level, skillGroups: [], items: {}, treeNodeCount: 0, looksLikeGuide: false, takenAt: 't' }) as CharacterSnapshot;

describe('forgetShownSnapshot', () => {
  it('drops the active character’s snapshot; other characters keep theirs', () => {
    const s = { byChar: Object.assign(Object.create(null), { CharA: snap(15), CharB: snap(30) }), last: 'CharA' };
    expect(forgetShownSnapshot(s, 'CharA')).toBe(true);
    expect(Object.keys(s.byChar)).toEqual(['CharB']);
    expect(s.last).toBeUndefined();
  });

  it('with no snapshot for the active character, drops the "last" one that was being shown', () => {
    const s = { byChar: Object.assign(Object.create(null), { '': snap(15) }), last: '' };
    expect(forgetShownSnapshot(s, 'CharC')).toBe(true);
    expect(Object.keys(s.byChar)).toEqual([]);
  });

  it('nothing shown → nothing changes', () => {
    const s = { byChar: Object.create(null) as Record<string, CharacterSnapshot>, last: undefined };
    expect(forgetShownSnapshot(s, 'CharA')).toBe(false);
  });
});

describe('moveSnapshot', () => {
  const at = (takenAt: string) => ({ ...snap(15), takenAt });
  it('gives the snapshot to the own character unless it has a newer one', () => {
    const s = { byChar: { Friend: at('2') } as Record<string, CharacterSnapshot>, last: 'Friend' };
    moveSnapshot(s, 'Friend', 'CharA');
    expect(s).toEqual({ byChar: { CharA: at('2') }, last: 'CharA' });
    const newer = { byChar: { Friend: at('2'), CharA: at('3') } as Record<string, CharacterSnapshot>, last: 'CharA' };
    moveSnapshot(newer, 'Friend', 'CharA');
    expect(newer).toEqual({ byChar: { CharA: at('3') }, last: 'CharA' });
  });
});
