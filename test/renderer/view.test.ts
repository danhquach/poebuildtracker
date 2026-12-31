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
    expect(vm.passivesLine).toBe('PASSIVES 18 / 18 guide nodes');
    expect(vm.passives).toEqual({ compared: true, incomplete: false, lists: [], stage: act1.passives, taken: [] });
    expect(vm.guides).toEqual([{ key: guide!.key, title: guide!.title }]);
  });

  it('no character → nothing compared and a paste prompt', () => {
    const vm = buildViewModel(guide, act1, undefined, log, { now });
    expect(vm.gems).toEqual([]);
    expect(vm.gear).toEqual([]);
    expect(vm.syncLine).toBe('No character yet: paste a PoB code, or Watch your PoB2 save file to sync automatically');
    expect(vm.warning).toBeUndefined();
  });

  it("a guide's code → the looks-like-guide warning", () => {
    const vm = buildViewModel(guide, act1, guideSnap, log, { now });
    expect(vm.warning).toBe('looks-like-guide');
    expect(vm.warningText).toMatch(/looks like a guide/);
  });

  it('Review Focus 3: the active character switches to a Druid → header follows, class-mismatch, no ✓/✗', () => {
    const switched = applyLogLines(applyLogLines(createLogState(), fx('client.txt').split('\n')), [
      '2026/12/14 10:59:00 1 ab [INFO Client 1] [SCENE] Set Source [(unknown)]',
      '2026/12/14 11:00:00 1 ab [INFO Client 1] : CharB (Druid) is now level 11',
    ]);
    const vm = buildViewModel(guide, act1, snap, switched, { now });
    expect(vm.header.startsWith('CharB · Druid Lv 11')).toBe(true);
    expect(vm.warning).toBe('class-mismatch');
    expect(vm.gems).toEqual([]);
    expect(vm.gear).toEqual([]);
    expect(vm.passivesLine).toBe('PASSIVES not compared: the guide is for a Witch');
    expect(vm.nextSteps).toEqual([]);
  });

  it('the character leveled since the paste → stale', () => {
    const vm = buildViewModel(guide, act1, { ...snap, level: 14 }, log, { now });
    expect(vm.warning).toBe('stale');
    expect(vm.warningText).toMatch(/paste a new code/);
    const watched = buildViewModel(guide, act1, { ...snap, level: 14 }, log, { now, pobFile: '/b/CharA.xml' });
    expect(watched.warningText).toBe('Character changed since last sync: re-import and save in PoB2');
  });

  it('the log level opens gates the older snapshot has not reached', () => {
    const gatedStage = { ...act1, gear: [{ slot: 'Belt', base: 'Linen Belt', mods: [], levelMin: 15 }] };
    expect(buildViewModel(guide, gatedStage, { ...snap, level: 14 }, log, { now }).gear[0]).not.toHaveProperty('upcoming');
    expect(buildViewModel(guide, gatedStage, { ...snap, level: 14 }, undefined, { now }).gear[0]!.upcoming).toBe(15);
  });

  it('no log → the header comes from the snapshot, passives from PoB', () => {
    const vm = buildViewModel(guide, act1, snap, undefined, { now });
    expect(vm.header).toBe('Witch Lv 15');
    expect(vm.passivesLine).toBe('PASSIVES 18 allocated (from PoB) · 18 guide nodes');
  });

  it('every gem and gear step leads to a row on the board', () => {
    const weak = { ...snap, skillGroups: [] };
    for (const stage of guide!.stages) {
      const vm = buildViewModel(guide, stage, weak, undefined, { now });
      const rows = new Set([...vm.gems.map((g) => `gem:${g.skill}`), ...vm.gear.map((r) => `gear:${r.slot}`)]);
      const linked = vm.nextSteps.filter((s) => s.goto !== undefined && s.goto !== 'passives');
      expect(linked.length).toBeGreaterThan(0);
      expect(linked.every((s) => rows.has(s.goto!))).toBe(true);
      expect(vm.nextSteps.filter((s) => s.goto === undefined).every((s) => /passive/.test(s.text))).toBe(true);
    }
  });

  it('an off-guide passive shows in the line, the passives window and Next steps, by name', () => {
    const s = applyLogLines(applyLogLines(createLogState(), fx('client.txt').split('\n')), ['2026/12/14 11:00:00 1 ab [INFO Client 1] Successfully allocated passive skill id: wrong1, name: Wrong Turn']);
    const vm = buildViewModel(guide, act1, undefined, s, { now });
    expect(vm.passivesLine).toBe('PASSIVES 18 / 18 guide nodes · 1 off the guide');
    expect(vm.passives!.lists).toMatchObject([{ status: 'offGuide', count: 1, rows: [{ name: 'Wrong Turn', ids: ['wrong1'] }] }]);
    expect(vm.nextSteps).toEqual([{ text: 'Refund Wrong Turn', detail: 'passive not in the guide', goto: 'passives' }]);
  });

  it('an incomplete check says so instead of listing missing nodes', () => {
    const cut = { ...log, chars: { CharA: { ...log.chars.CharA!, whole: false } } };
    const vm = buildViewModel(guide, guide!.stages[1]!, undefined, cut, { now });
    expect(vm.passivesLine).toMatch(/^PASSIVES at least \d+ \/ \d+ guide nodes · check incomplete \(log since 2026\/05\/30/);
    expect(vm.passives!.note).toMatch(/^This check is incomplete/);
    expect(vm.passives!.lists.map((l) => l.status)).not.toContain('missing');
    expect(vm.nextSteps).toEqual([]);
  });

  it('with the tree map: the next nodes come first; without a character the path still shows', () => {
    const [first, second] = act1.passives as [string, string];
    const map = { nodes: [{ id: 'witch1', name: 'WITCH', x: 0, y: 0, start: true as const }, { id: first, name: 'Spell Damage', x: 1, y: 0 }, { id: second, name: 'Spell Damage', x: 2, y: 0 }], edges: [[0, 1], [1, 2]] as [number, number][] };
    const vm = buildViewModel(guide, act1, undefined, undefined, { now, map });
    expect(vm.passives).toMatchObject({ compared: false, note: expect.stringMatching(/^No character/), taken: [], lists: [{ status: 'next', count: 1, rows: [{ ids: [first] }] }] });
    const s = applyLogLines(createLogState(), ['2026/12/14 11:00:00 1 ab [INFO Client 1] : Hero (Witch) is now level 2', `2026/12/14 11:00:00 1 ab [INFO Client 1] Successfully allocated passive skill id: ${first}, name: X`]);
    const live = buildViewModel(guide, act1, undefined, s, { now, map }).passives!;
    expect(live.taken).toEqual([first]);
    expect(live.lists.map((l) => l.status)).toEqual(['next', 'missing']);
    expect(live.lists[0]!.rows).toEqual([{ name: undefined, ids: [second] }].map(({ ids }) => ({ ids })));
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
    expect(buildViewModel(guide, act1, undefined, log, { now, pobFile: '/b/E.xml' }).syncLine).toBe('No character yet: paste a PoB code, or Watch your PoB2 save file to sync automatically · watching E.xml');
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

describe('buildViewModel icons', () => {
  // A lookup that knows some names: gems by id, items by the base or unique asked for.
  const asked: [string | undefined, string | undefined][] = [];
  const icons = {
    gem: (id: string) => (id.endsWith('Contagion') ? 'poe-icon://icons/contagion.png' : undefined),
    item: (base: string | undefined, unique?: string) => {
      asked.push([base, unique]);
      return unique ? `poe-icon://icons/u-${unique.length}.png` : base ? 'poe-icon://icons/base.png' : undefined;
    },
  };

  it('adds icon URLs only where the lookup has one', () => {
    const vm = buildViewModel(guide, act1, snap, log, { now, icons });
    const contagion = vm.gems.find((g) => g.name === 'Contagion')!;
    expect(contagion.icon).toBe('poe-icon://icons/contagion.png');
    expect(vm.gems.filter((g) => g.icon)).toHaveLength(1);
    expect(vm.gems.flatMap((g) => g.supports).some((s) => 'icon' in s)).toBe(false);
    expect(vm.gear.every((r) => r.wantIcon)).toBe(true);
  });

  it("uses the character's unique name for a unique, and the item's base otherwise", () => {
    asked.length = 0;
    const vm = buildViewModel(guide, act1, snap, log, { now, icons });
    for (const r of vm.gear) {
      const item = snap.items[r.slot];
      if (!item) continue;
      const expected: [string, string | undefined] = [item.base, item.rarity === 'UNIQUE' ? item.name : undefined];
      expect(asked).toContainEqual(expected);
    }
    expect(vm.gear.some((r) => r.haveIcon?.startsWith('poe-icon://icons/u-'))).toBe(true);
  });

  it('adds nothing without a lookup, or when the code is for another character', () => {
    expect(buildViewModel(guide, act1, snap, log, { now }).gems.some((g) => 'icon' in g)).toBe(false);
    const other = { ...log, chars: { ...log.chars, [log.active!]: { ...log.chars[log.active!]!, className: 'Warrior' } } };
    const vm = buildViewModel(guide, act1, snap, other, { now, icons });
    expect(vm.gems).toEqual([]);
    expect(vm.gear).toEqual([]);
  });
});
