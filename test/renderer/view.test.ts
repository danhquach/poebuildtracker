import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { groupGuides } from '../../src/core/buildGuide';
import { applyLogLines, createLogState } from '../../src/core/clientLog';
import { decodePobCode, parseCharacter } from '../../src/core/pobCode';
import { age, buildViewModel, guideTitle } from '../../src/renderer/view';

const fx = (f: string) => readFileSync(new URL(`../fixtures/${f}`, import.meta.url), 'utf8');
const ED = 'ed-contagion';
const [guide] = groupGuides(readdirSync(new URL(`../fixtures/${ED}`, import.meta.url)).map((f) => ({ path: f, folder: ED, content: fx(`${ED}/${f}`) })));
const act1 = guide!.stages[0]!;
const snap = parseCharacter(decodePobCode(fx('pob-sample-character.txt').trim()), '2026-12-14T10:00:00Z');
const guideSnap = parseCharacter(decodePobCode(fx('pob-guide.txt').trim()), '2026-12-14T10:00:00Z');
const log = applyLogLines(createLogState(), fx('client.txt').split('\n'));
const now = new Date('2026-12-14T12:00:00Z');

describe('buildViewModel', () => {
  it('fixtures + the character code: header, tabs, no warning, all Act 1 gems ✓', () => {
    const vm = buildViewModel(guide, act1, snap, log, { now });
    expect(log.zone).toBeTruthy();
    expect(vm.header).toBe(`CharA · Witch Lv 15 · Act 1 · ${log.zone}`);
    expect(vm.warning).toBeUndefined();
    expect(vm.stageTabs).toEqual(['Act 1', 'Act 2', 'Act 3', 'Act 4']);
    expect(vm.stage).toBe('Act 1');
    expect(vm.syncLine).toBe('Character synced 2h ago (Lv 15)');
    expect(vm.gems).toHaveLength(7);
    expect(vm.gems.every((g) => g.status === 'have' && g.supports.every((s) => s.status === 'have'))).toBe(true);
    expect(vm.gear.length).toBeGreaterThan(0);
    expect(vm.passivesLine).toMatch(/^PASSIVES \d+ \/ 18 guide nodes \(follow in-game planner\) · counted from the log since 2026\/05\/30/);
    expect(vm.guides).toEqual([{ key: guide!.key, title: guide!.title }]);
  });

  it('no character → nothing compared and a paste prompt', () => {
    const vm = buildViewModel(guide, act1, undefined, log, { now });
    expect(vm.gems).toEqual([]);
    expect(vm.gear).toEqual([]);
    expect(vm.syncLine).toBe('No character yet: paste a PoB code');
    expect(vm.warning).toBeUndefined();
  });

  it("a guide's code → the looks-like-guide warning", () => {
    const vm = buildViewModel(guide, act1, guideSnap, log, { now });
    expect(vm.warning).toBe('looks-like-guide');
    expect(vm.warningText).toMatch(/looks like a guide/);
  });

  it('Review Focus 3: the active character switches to a Druid → header follows, class-mismatch, no ✓/✗', () => {
    const switched = applyLogLines(applyLogLines(createLogState(), fx('client.txt').split('\n')), [
      '2026/12/14 11:00:00 1 ab [INFO Client 1] : CharB (Druid) is now level 11',
    ]);
    const vm = buildViewModel(guide, act1, snap, switched, { now });
    expect(vm.header.startsWith('CharB · Druid Lv 11')).toBe(true);
    expect(vm.warning).toBe('class-mismatch');
    expect(vm.gems).toEqual([]);
    expect(vm.gear).toEqual([]);
  });

  it('the character leveled since the paste → stale', () => {
    const vm = buildViewModel(guide, act1, { ...snap, level: 14 }, log, { now });
    expect(vm.warning).toBe('stale');
    expect(vm.warningText).toMatch(/paste a new code/);
  });

  it('no log → the header comes from the snapshot, passives from PoB', () => {
    const vm = buildViewModel(guide, act1, snap, undefined, { now });
    expect(vm.header).toBe('Witch Lv 15');
    expect(vm.passivesLine).toBe('PASSIVES 18 allocated (from PoB) · 18 guide nodes');
  });

  it('lists skipped guide files by name', () => {
    const vm = buildViewModel({ ...guide!, skipped: ['sub\\Bad - x.build'] }, act1, snap, log, { now });
    expect(vm.notices).toEqual(['Skipped Bad - x.build: not a valid .build file']);
  });
});

it('age', () => {
  expect(age('2026-12-14T11:59:30Z', now)).toBe('just now');
  expect(age('2026-12-14T11:15:00Z', now)).toBe('45 min ago');
  expect(age('2026-12-10T12:00:00Z', now)).toBe('4d ago');
  expect(age('garbage', now)).toBe('just now');
});

describe('input lines', () => {
  it('syncLine names the watched PoB file', () => {
    const vm = buildViewModel(guide, act1, snap, log, { now, pobFile: 'C:\\Builds\\CharA.xml' });
    expect(vm.syncLine).toBe('Character synced 2h ago (Lv 15) · watching CharA.xml');
    expect(buildViewModel(guide, act1, undefined, log, { now, pobFile: '/b/E.xml' }).syncLine).toBe('No character yet: paste a PoB code · watching E.xml');
  });

  it('guideLine: one stage is singular', () => {
    const one = { ...guide!, stages: [act1] };
    expect(buildViewModel(one, act1, snap, log, { now }).guideLine).toMatch(/ · 1 stage · /);
  });

  it('guideLine: imported, from the Build Planner, or none', () => {
    expect(guideTitle('deadrabbit-crossbow-lich')).toBe('Deadrabbit Crossbow Lich');
    expect(guideTitle('[0.5.5] ED Contagion Campaign Le')).toBe('[0.5.5] ED Contagion Campaign Le');
    expect(guideTitle('[0.5.5] Some-thing')).toBe('[0.5.5] Some-thing');
    const t = guideTitle(guide!.title);
    expect(buildViewModel(guide, act1, snap, log, { now, guideLoadedAt: '2026-12-14T10:00:00Z' }).guideLine).toBe(`Guide: ${t} · 4 stages · loaded 2h ago`);
    expect(buildViewModel(guide, act1, snap, log, { now }).guideLine).toBe(`Guide: ${t} · 4 stages · from the game's Build Planner`);
    expect(buildViewModel(undefined, undefined, snap, log, { now }).guideLine).toBe('No guide yet: load a Mobalytics .build zip');
  });
});
