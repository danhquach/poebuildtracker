import { describe, expect, it } from 'vitest';
import type { GearResult, GemStatus } from '../../src/core/compare';
import type { Step } from '../../src/core/nextSteps';
import { gearDone, gearNotes, gemDone, modState, split, splitSteps, stepSummary, elsewhereNote, keepPlace } from '../../src/renderer/board';

const gear = (o: Partial<GearResult> = {}): GearResult => ({ slot: 'Boots', want: 'w', baseMatch: false, pct: 0, missing: [], matched: [], mods: [], modsTotal: 0, unique: false, next: false, ...o });

it('a gem is complete only with every support', () => {
  const sup = (status: GemStatus) => ({ id: 'x', name: 'x', status });
  expect(gemDone({ status: 'have', supports: [] })).toBe(true);
  expect(gemDone({ status: 'have', supports: [sup('have'), sup('missing')] })).toBe(false);
  expect(gemDone({ status: 'have', supports: [sup('upcoming')] })).toBe(false);
  expect(gemDone({ status: 'upgrade', supports: [] })).toBe(false);
  expect(gemDone({ status: 'have', supports: [sup('upgrade')] })).toBe(false);
});

it('a support under another skill does not keep the gem open, and the row says so', () => {
  const g = { status: 'have' as const, supports: [{ id: 'x', name: 'x', status: 'elsewhere' as const }] };
  expect(gemDone(g)).toBe(true);
  expect(elsewhereNote(g)).toBe('a support is under another skill');
  expect(elsewhereNote({ ...g, supports: [...g.supports, { id: 'y', name: 'y', status: 'missing' }] })).toBeUndefined();
  expect(elsewhereNote({ status: 'have', supports: [] })).toBeUndefined();
});

it('a redraw keeps the scroll positions and the focus', () => {
  const button = (key: string) => ({ dataset: { key }, focused: false, focus() { this.focused = true; } });
  const panels = [{ scrollTop: 120 }, { scrollTop: 40 }];
  let buttons = [button('a'), button('b')];
  const doc = { activeElement: buttons[1], querySelectorAll: (q: string) => (q === '.panel' ? panels : buttons) };
  keepPlace(doc as unknown as Document, () => {
    buttons = [button('a'), button('b')];
    panels.forEach((p) => (p.scrollTop = 0));
  });
  expect(buttons.map((b) => b.focused)).toEqual([false, true]);
  expect(panels.map((p) => p.scrollTop)).toEqual([120, 40]);
});

it('rows split into to do and complete, in order', () => {
  const rows = [100, 40, 100, 99].map((pct) => gear({ pct }));
  const { todo, complete } = split(rows, gearDone);
  expect(todo.map((r) => r.pct)).toEqual([40, 99]);
  expect(complete).toHaveLength(2);
});

describe('steps', () => {
  const steps = (n: number, later = 0): Step[] => [...Array.from({ length: n }, (_, i) => ({ text: `s${i}` })), ...Array.from({ length: later }, (_, i) => ({ text: `l${i}`, later: true }))];

  it('five on top, then more, then later; none is lost', () => {
    const r = splitSteps(steps(8, 3));
    expect([r.top.length, r.more.length, r.later.length]).toEqual([5, 3, 3]);
    expect([...r.top, ...r.more, ...r.later]).toEqual(steps(8, 3));
    expect(splitSteps(steps(5)).more).toEqual([]);
    expect(splitSteps(steps(0, 2))).toMatchObject({ top: [], more: [], later: [{ text: 'l0' }, { text: 'l1' }] });
  });

  it('the summary counts the mods', () => {
    expect(stepSummary({ text: 'a', mods: { label: 'missing', list: ['x', 'y'] }, low: ['z'], have: ['w'] })).toBe('2 mods missing · 1 low · 1 ok');
    expect(stepSummary({ text: 'a', mods: { label: 'needs', list: ['x'] } })).toBe('1 mod missing');
    expect(stepSummary({ text: 'a', detail: 'long', brief: 'short' })).toBe('short');
    expect(stepSummary({ text: 'a', detail: 'd' })).toBe('d');
    expect(stepSummary({ text: 'a' })).toBeUndefined();
  });
});

it('gear details: notes and the state of each mod', () => {
  expect(gearNotes(gear({ unique: true }))).toEqual(['Unique: matched by name only']);
  expect(gearNotes(gear({ baseMatch: true, upcoming: 30 }))).toEqual(['Right base', 'Guide item at level 30', 'The guide lists no mods for this slot']);
  expect(gearNotes(gear({ mods: [{ guide: 'a', pct: 0 }] }))).toEqual([]);
  expect([{ guide: 'a', pct: 0 }, { guide: 'a', yours: 'b', pct: 45 }, { guide: 'a', yours: 'b', pct: 100 }].map((m) => modState(m).cls)).toEqual(['missing', 'low', 'have']);
});
