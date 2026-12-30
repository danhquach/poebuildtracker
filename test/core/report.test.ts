import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { groupGuides } from '../../src/core/buildGuide';
import { applyLogLines, createLogState } from '../../src/core/clientLog';
import { decodePobCode, parseCharacter } from '../../src/core/pobCode';
import { buildReport, reportLink, tooLong, type ReportInput } from '../../src/core/report';
import { buildState } from '../../src/core/stateExport';

const fx = (f: string) => readFileSync(new URL(`../fixtures/${f}`, import.meta.url), 'utf8');
const load = (dir: string) => groupGuides(readdirSync(new URL(`../fixtures/${dir}`, import.meta.url)).map((f) => ({ path: f, folder: dir, content: fx(`${dir}/${f}`) })))[0]!;
const guide = load('ed-contagion');
const snap = parseCharacter(decodePobCode(fx('pob-sample-character.txt').trim()), '2026-12-14T10:00:00.000Z');
const log = applyLogLines(createLogState(), fx('client.txt').split('\n'));
const state = buildState({ appVersion: '1.2.3', guide, stage: guide.stages[0]!, snap, log, sourceFile: 'C:\\Users\\testuser\\My Witch.xml' });
const input = (o: Partial<ReportInput> = {}): ReportInput => ({ description: 'Wrong gem level', state, notices: [], mine: ['CharA', 'My Witch.xml', 'My Witch', 'testuser'], others: ['CharB', 'Frost'], ...o });
const text = (description: string) => JSON.parse(buildReport(input({ description })).data).description;

describe('buildReport', () => {
  it('holds the listed fields and nothing else', () => {
    const r = JSON.parse(buildReport(input()).data);
    expect(Object.keys(r)).toEqual(['reportVersion', 'appVersion', 'description', 'warning', 'notices', 'guide', 'character', 'passives', 'nextSteps', 'gems', 'gear']);
    expect(r).toMatchObject({ reportVersion: 1, appVersion: '1.2.3', description: 'Wrong gem level', guide: { stage: 'Act 1' } });
    expect(r.character).toEqual({ class: 'Witch', ascendancy: null, level: 15 });
    expect(r.gems).toEqual(state.gems);
    expect(r.gear).toEqual(state.gear);
    expect(r.nextSteps).toEqual(state.nextSteps);
  });

  it('the state has a name and a path, the report has neither', () => {
    expect(JSON.stringify(state)).toMatch(/CharA.*My Witch/s);
    expect(buildReport(input()).data).not.toMatch(/CharA|My Witch|testuser|C:/);
  });

  it('takes names and paths out of notices', () => {
    const { notices } = JSON.parse(buildReport(input({ notices: [
      "Can't read the game log at ~\\My Games\\Path of Exile 2\\Client.txt",
      "Can't read the game log at D:\\Some Folder\\Client.txt",
      "Couldn't read My Witch.xml: the file can't be opened",
      'Skipped CharB - x.build: not a valid .build file',
      'Skipped CharA_v2.build: not a valid .build file',
    ] })).data);
    expect(notices).toEqual([
      "Can't read the game log at [path]",
      "Can't read the game log at [path]",
      "Couldn't read [name]: the file can't be opened",
      'Skipped [name] - x.build: not a valid .build file',
      'Skipped [name]_v2.build: not a valid .build file',
    ]);
  });

  it('takes names and paths out of the description and the title', () => {
    expect(text('charA and CharB, my witch too')).toBe('[name] and [name], [name] too');
    for (const p of ['C:\\Users\\x\\a b.xml', 'c:/Users/x', '\\\\nas\\share', '/Users/x/a', '/home/x', '%APPDATA%\\x', 'file:///x', '//nas/share', '\\Users\\x\\a']) expect(text(`see ${p}\nnext line`), p).toBe('see [path]\nnext line');
    expect(text('1C:\\x')).toBe('1[path]');
    expect(text('CharA_old')).toBe('[name]_old');
    expect(buildReport(input({ description: 'CharA is wrong' })).title).toBe('Report: [name] is wrong');
  });

  it('keeps words that only look like a name or a path', () => {
    expect(text('CharAB frost resistance and/or https://example.com/a')).toBe('CharAB frost resistance and/or https://example.com/a');
    expect(buildReport(input({ mine: ['', ' '], others: [] })).data).toContain('Wrong gem level');
    expect(text('a+b')).toBe('a+b');
    expect(JSON.parse(buildReport(input({ mine: ['a.b (c)'], description: 'a.b (c) axb' })).data).description).toBe('[name] axb');
  });

  it("a player named like a gem doesn't change the gems", () => {
    expect(JSON.parse(buildReport(input({ others: ['Contagion'] })).data).gems).toEqual(state.gems);
  });

  it('works with no character and no guide', () => {
    const r = JSON.parse(buildReport(input({ state: buildState({ appVersion: '1' }) })).data);
    expect(r).toMatchObject({ guide: null, character: { class: null, level: null }, gems: [], gear: [] });
  });
});

describe('reportLink', () => {
  const params = (url: string) => new URL(url).searchParams;

  it('a short report goes into the link whole', () => {
    const r = buildReport(input({ state: buildState({ appVersion: '1' }) }));
    const { url, paste } = reportLink(r);
    expect(paste).toBe(false);
    expect(new URL(url).origin + new URL(url).pathname).toBe('https://github.com/danhquach/poebuildtracker/issues/new');
    expect(params(url).get('report')).toBe(r.data);
    expect(params(url).get('title')).toBe(r.title);
  });

  it('a long one is left out whole, never cut, and the link stays short enough for Windows', () => {
    for (const description of ['Wrong', '界'.repeat(1000), '😀'.repeat(500)]) {
      const { url, paste } = reportLink(buildReport(input({ description })));
      expect(paste).toBe(true);
      expect(params(url).has('report')).toBe(false);
      expect(url.length).toBeLessThanOrEqual(2000);
    }
  });

  it('every fixture stage fits in a GitHub issue; a huge guide is refused, not cut', () => {
    for (const g of [guide, load('plants')]) for (const stage of g.stages)
      expect(tooLong(buildReport(input({ description: 'x'.repeat(1000), state: buildState({ appVersion: '1', guide: g, stage, snap, log }) })))).toBe(false);
    const step = state.nextSteps[0]!;
    expect(tooLong(buildReport(input({ state: { ...state, nextSteps: Array(1000).fill(step) } })))).toBe(true);
  });

  it('the issue form it names exists, with the report field and the label', () => {
    const form = readFileSync(new URL('../../.github/ISSUE_TEMPLATE/problem-report.yml', import.meta.url), 'utf8');
    expect(form).toMatch(/^labels: \[app-report\]$/m);
    expect(form).toMatch(/^    id: report$/m);
  });
});
