import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseBuildFile } from '../../src/core/buildGuide';
import { applyLogLines, createLogState } from '../../src/core/clientLog';
import { checkBinding, compareGear, compareGems, comparePassives, normMod } from '../../src/core/compare';
import { gemName } from '../../src/core/gems';
import { decodePobCode, parseCharacter } from '../../src/core/pobCode';
import type { CharLogState, CharacterSnapshot, Stage } from '../../src/core/types';

const read = (f: string) => readFileSync(new URL(`../fixtures/${f}`, import.meta.url), 'utf8');
const ACT1 = 'Act 1 - [0.5.5] ED Contagion Campaign Le.build';
const act1 = parseBuildFile(read(`ed-contagion/${ACT1}`), ACT1);
const snap = parseCharacter(decodePobCode(read('pob-sample-character.txt').trim()), '2026-12-14T00:00:00Z');
const log = applyLogLines(createLogState(), read('client.txt').split('\n'));

const stage = (s: Partial<Stage>): Stage => ({ name: 'Act 1', file: 'x.build', skills: [], gear: [], passives: [], ...s });
const char = (s: Partial<CharacterSnapshot>): CharacterSnapshot => ({
  className: 'Witch', level: 15, skillGroups: [], items: {}, treeNodeCount: 1, looksLikeGuide: false, takenAt: 'now', ...s,
});
const logChar = (s: Partial<CharLogState>): CharLogState => ({ name: 'CharA', className: 'Witch', level: 15, passives: new Set(), leveledAt: '', ...s });

describe('gems: ED Act 1 vs the Lv 15 Witch', () => {
  const gems = compareGems(act1, snap);

  it('has all 7 skills and every linked gem (matches Mobalytics)', () => {
    expect(gems).toHaveLength(7);
    for (const g of gems) {
      expect(g.status, g.name).toBe('have');
      for (const s of g.supports) expect(s.status, `${s.name} under ${g.name}`).toBe('have');
    }
  });

  it('Essence Drain gated at 6 is not upcoming at 15', () => {
    expect(gems[0]).toMatchObject({ skill: 'SkillGemEssenceDrain', name: 'Essence Drain', levelMin: 6, status: 'have' });
  });
});

describe('gem rules', () => {
  const guide = stage({ skills: [{ id: 'Metadata/Items/Gem/SkillGemContagion', supports: [{ id: 'SupportGemZenithTwo' }] }] });

  it('a lower tier in the same group → upgrade; a higher tier → have', () => {
    const low = char({ skillGroups: [['SkillGemContagion', 'SupportGemZenith']] });
    expect(compareGems(guide, low)[0]!.supports[0]!.status).toBe('upgrade');
    const rev = stage({ skills: [{ id: 'SkillGemContagion', supports: [{ id: 'SupportGemZenith' }] }] });
    const high = char({ skillGroups: [['SkillGemContagion', 'SupportGemZenithTwo']] });
    expect(compareGems(rev, high)[0]!.supports[0]!.status).toBe('have');
  });

  it("says which tier the character has when it isn't the guide's", () => {
    const own = (want: string, ...have: string[]) => compareGems(stage({ skills: [{ id: 'SkillGemContagion', supports: [{ id: want }] }] }), char({ skillGroups: [['SkillGemContagion', ...have]] }))[0]!.supports[0]!.own;
    expect(own('SupportGemZenith', 'SupportGemZenithTwo')).toEqual({ id: 'SupportGemZenithTwo', name: gemName('SupportGemZenithTwo') });
    expect(own('SupportGemZenithTwo', 'SupportGemZenith')).toEqual({ id: 'SupportGemZenith', name: gemName('SupportGemZenith') });
    expect(own('SupportGemZenith', 'SupportGemZenith')).toBeUndefined();
    expect(own('SupportGemZenith')).toBeUndefined();
  });

  it('a lower-tier skill → upgrade', () => {
    const g = stage({ skills: [{ id: 'SkillGemFooTwo', supports: [] }] });
    expect(compareGems(g, char({ skillGroups: [['SkillGemFoo']] }))[0]!.status).toBe('upgrade');
  });

  it('a support in another group → elsewhere', () => {
    const c = char({ skillGroups: [['SkillGemContagion'], ['SkillGemChaosbolt', 'SupportGemZenithTwo']] });
    expect(compareGems(guide, c)[0]!.supports[0]!.status).toBe('elsewhere');
  });

  it('a gated skill or support → upcoming, ungated → missing', () => {
    const g = stage({ skills: [
      { id: 'SkillGemFoo', levelMin: 20, supports: [] },
      { id: 'SkillGemContagion', supports: [{ id: 'SupportGemBar', levelMin: 16 }, { id: 'SupportGemBaz' }] },
    ] });
    const [r, s] = compareGems(g, char({ skillGroups: [['SkillGemContagion']] }));
    expect(r).toMatchObject({ status: 'upcoming', levelMin: 20 });
    expect(s!.supports.map((x) => x.status)).toEqual(['upcoming', 'missing']);
  });

  it('supports of a gated skill wait for the later gate', () => {
    const g = stage({ skills: [{ id: 'SkillGemFoo', levelMin: 20, supports: [{ id: 'SupportGemBar' }, { id: 'SupportGemBaz', levelMin: 24 }] }] });
    expect(compareGems(g, char({}))[0]!.supports).toMatchObject([
      { status: 'upcoming', levelMin: 20 },
      { status: 'upcoming', levelMin: 24 },
    ]);
  });

  it('supports of a missing skill are missing, even if owned elsewhere', () => {
    const c = char({ skillGroups: [['SkillGemChaosbolt', 'SupportGemZenithTwo']] });
    const [r] = compareGems(guide, c);
    expect(r!.status).toBe('missing');
    expect(r!.supports[0]!.status).toBe('missing');
  });
});

describe('gear', () => {
  const gear = compareGear(act1, snap);
  const row = (slot: string) => gear.find((r) => r.slot === slot)!;

  it('Weapon 2: the magic item name holds the base', () => {
    expect(row('Weapon 2')).toMatchObject({ want: 'Rattling Sceptre', have: 'Agitative Rattling Sceptre of the Wrestler', baseMatch: true });
  });

  const belt = (want: string[], own: string[]) =>
    compareGear(stage({ gear: [{ slot: 'Belt', base: 'Linen Belt', mods: want }] }), char({ items: { Belt: { rarity: 'RARE', name: 'Belt A', base: 'Linen Belt', mods: own } } }))[0]!;
  const life = (n: number) => `+${n} to maximum Life`;

  it('% follows how high each guide mod rolled', () => {
    expect(belt([life(100)], [life(45)])).toMatchObject({ pct: 45, mods: [{ guide: life(100), yours: life(45), pct: 45 }] });
    expect(belt([life(100)], [life(100)]).pct).toBe(100);
    expect(belt([life(100)], [life(300)])).toMatchObject({ pct: 100, mods: [{ pct: 100 }] });
    expect(belt([life(100)], [])).toMatchObject({ pct: 0, mods: [{ guide: life(100), pct: 0 }] });
    // A high roll doesn't make up for a missing mod.
    expect(belt([life(100), '+5 to Strength'], [life(300)]).pct).toBe(50);
    expect(belt([life(100), '+5 to Strength'], [life(45), '+5 to Strength']).pct).toBe(73);
  });

  it('100% only when no mod is low, 0% only when none counts', () => {
    expect(belt([life(1000)], [life(999)])).toMatchObject({ pct: 99, mods: [{ pct: 99 }] });
    expect(belt([life(1000)], [life(1)]).pct).toBe(1);
  });

  it('two numbers compare their averages; a mod without numbers counts in full', () => {
    expect(belt(['Adds 6 to 12 Physical Damage'], ['Adds 1 to 5 Physical Damage']).pct).toBe(33);
    expect(belt(['Adds 6 to 12 Physical Damage'], ['Adds 4 to 14 Physical Damage']).pct).toBe(100);
    expect(belt(['Cannot be Frozen'], ['Cannot be Frozen']).pct).toBe(100);
  });

  it('a repeated mod: each item line counts once, paired for the best total', () => {
    expect(belt([life(100), life(100)], [life(100)])).toMatchObject({ pct: 50, missing: [life(100)] });
    expect(belt([life(100), life(10)], [life(20)])).toMatchObject({ pct: 50, mods: [{ guide: life(100), pct: 0 }, { yours: life(20), pct: 100 }] });
    expect(belt([life(50), life(100)], [life(100), life(49)]).mods.map((m) => m.yours)).toEqual([life(49), life(100)]);
    expect(belt([life(10), life(100)], [life(100), life(10)]).pct).toBe(100);
  });

  it('a higher roll never lowers the match, and many copies stay fast', () => {
    for (const other of [5, 40, 60, 95]) {
      let last = 0;
      for (let n = 1; n <= 130; n++) {
        const { pct } = belt([life(50), life(100), life(90)], [life(other), life(n)]);
        expect(pct).toBeGreaterThanOrEqual(last);
        last = pct;
      }
    }
    const many = Array.from({ length: 3000 }, (_, i) => life(i + 1));
    const t = performance.now();
    expect(belt(many, [...many].reverse()).pct).toBe(100);
    expect(performance.now() - t).toBeLessThan(500);
  });

  it('a penalty counts the other way round; reduced and "taken" mods do not', () => {
    const fire = (n: number) => `-${n}% to Fire Resistance`;
    expect(belt([fire(10)], [fire(5)]).pct).toBe(100);
    expect(belt([fire(10)], [fire(10)]).pct).toBe(100);
    expect(belt([fire(10)], [fire(20)]).pct).toBe(50);
    expect(belt([fire(10)], ['+20% to Fire Resistance'])).toMatchObject({ pct: 0, missing: [fire(10)] });
    const req = (n: number) => `${n}% reduced Attribute Requirements`;
    expect([10, 20, 30].map((n) => belt([req(20)], [req(n)]).pct)).toEqual([50, 100, 100]);
    const taken = (n: number) => `-${n} Physical Damage taken from Attack Hits`;
    expect([5, 10, 15].map((n) => belt([taken(10)], [taken(n)]).pct)).toEqual([50, 100, 100]);
  });

  it('an estimated roll is marked', () => {
    const g = stage({ gear: [{ slot: 'Belt', base: 'Linen Belt', mods: [life(100)] }] });
    const c = char({ items: { Belt: { rarity: 'RARE', name: 'Belt A', base: 'Linen Belt', mods: [life(70)], estimated: [life(70)] } } });
    expect(compareGear(g, c)[0]!.mods).toEqual([{ guide: life(100), yours: life(70), pct: 70, estimated: true }]);
  });

  it('a ring goes where its rolls fit best', () => {
    const ringOf = (n: number) => ({ rarity: 'RARE' as const, name: `Ring ${n}`, base: 'Iron Ring', mods: [life(n)] });
    const g = stage({ gear: [{ slot: 'Ring 1', base: 'Iron Ring', mods: [life(100)] }, { slot: 'Ring 2', base: 'Iron Ring', mods: [life(10)] }] });
    expect(compareGear(g, char({ items: { 'Ring 1': ringOf(10), 'Ring 2': ringOf(100) } })).map((r) => [r.have, r.pct])).toEqual([['Ring 100', 100], ['Ring 10', 100]]);
  });

  it('has exactly one next item: the lowest % that is not gated', () => {
    const next = gear.filter((r) => r.next);
    expect(next).toHaveLength(1);
    const open = gear.filter((r) => r.upcoming === undefined);
    expect(next[0]!.pct).toBe(Math.min(...open.map((r) => r.pct)));
  });

  it('normMod keeps the sign', () => {
    expect(normMod('+6% to Cold Resistance')).toBe(normMod('+10% to Cold Resistance'));
    expect(normMod('+6% to Cold Resistance')).toBe('+#% to Cold Resistance');
  });

  it('unique by name, empty slot 0, gated slot upcoming and never next', () => {
    const g = stage({
      gear: [
        { slot: 'Amulet', unique: 'The Everlasting Gaze', mods: [] },
        { slot: 'Ring 1', unique: 'Other Ring', mods: [] },
        { slot: 'Belt', base: 'Linen Belt', mods: ['+5 to Strength'] },
        { slot: 'Boots', base: 'Lattice Sandals', mods: ['+5 to Strength'], levelMin: 30 },
      ],
    });
    const c = char({
      items: {
        Amulet: { rarity: 'UNIQUE', name: 'The Everlasting Gaze', base: 'Azure Amulet', mods: [] },
        'Ring 1': { rarity: 'UNIQUE', name: 'Some Ring', base: 'Iron Ring', mods: [] },
      },
    });
    const r = compareGear(g, c);
    expect(r.map((x) => x.pct)).toEqual([100, 0, 0, 0]);
    expect(r[2]).not.toHaveProperty('have');
    expect(r[3]!.upcoming).toBe(30);
    expect(r.filter((x) => x.next).map((x) => x.slot)).toEqual(['Ring 1']);
  });

  it('any Life/Mana Flask matches its flask slot; charms need the exact charm', () => {
    const g = stage({
      gear: [
        { slot: 'Flask 1', base: 'Medium Life Flask', mods: [] },
        { slot: 'Flask 2', base: 'Medium Mana Flask', mods: [] },
        { slot: 'Charm 1', base: 'Sapphire Charm', mods: [] },
      ],
    });
    const c = char({
      items: {
        'Flask 1': { rarity: 'MAGIC', name: 'Compact Greater Life Flask of the Wide', base: 'Compact Greater Life Flask of the Wide', mods: [] },
        'Flask 2': { rarity: 'MAGIC', name: 'Greater Life Flask', base: 'Greater Life Flask', mods: [] },
        'Charm 1': { rarity: 'NORMAL', name: 'Ruby Charm', base: 'Ruby Charm', mods: [] },
      },
    });
    expect(compareGear(g, c).map((r) => [r.slot, r.baseMatch, r.pct])).toEqual([
      ['Flask 1', true, 100],
      ['Flask 2', false, 0],
      ['Charm 1', false, 0],
    ]);
  });

  const magic = (name: string, mods: string[] = []) => ({ rarity: 'MAGIC' as const, name, base: name, mods });
  const ring = (name: string, base: string, mods: string[] = []) => ({ rarity: 'RARE' as const, name, base, mods });

  it('charms match in any charm slot, and by the exact charm before mods', () => {
    const g = stage({
      gear: [
        { slot: 'Charm 1', base: 'Thawing Charm', mods: ['31% increased Charges gained'] },
        { slot: 'Charm 2', base: 'Amethyst Charm', mods: ['20% increased Duration'], levelMin: 40 },
        { slot: 'Charm 3', unique: "Arakaali's Gift", mods: [] },
      ],
    });
    const c = char({ items: { 'Charm 1': magic('Soaked Sapphire Charm of the Wide', ['25% increased Charges gained']), 'Charm 2': magic('Thawing Charm of the Foliage', ['15% increased Duration']) } });
    const r = compareGear(g, c);
    expect(r[0]).toMatchObject({ have: 'Thawing Charm of the Foliage', from: 'Charm 2', baseMatch: true, pct: 0 });
    expect(r[1]).toMatchObject({ have: 'Soaked Sapphire Charm of the Wide', from: 'Charm 1', baseMatch: false });
    expect(r[2]).not.toHaveProperty('have');
  });

  it('rings match in either ring slot; an item is never used twice; no better fit → it stays put', () => {
    const g = stage({
      gear: [
        { slot: 'Ring 1', base: 'Prismatic Ring', mods: ['+10 to Strength', '+60 to maximum Life'] },
        { slot: 'Ring 2', base: 'Topaz Ring', mods: ['+13 to Strength', '+6% to Lightning Resistance'] },
      ],
    });
    const topaz = ring('Ring A', 'Topaz Ring', ['+9 to Strength']);
    const prismatic = ring('Ring B', 'Prismatic Ring', ['+9 to Strength']);
    expect(compareGear(g, char({ items: { 'Ring 1': topaz, 'Ring 2': prismatic } })).map((r) => [r.have, r.from, r.baseMatch])).toEqual([
      ['Ring B', 'Ring 2', true],
      ['Ring A', 'Ring 1', true],
    ]);
    const iron = compareGear(g, char({ items: { 'Ring 1': ring('Ring C', 'Iron Ring'), 'Ring 2': ring('Ring D', 'Iron Ring') } }));
    expect(iron.map((r) => r.have)).toEqual(['Ring C', 'Ring D']);
    expect(iron.every((r) => !('from' in r))).toBe(true);
    const one = compareGear(g, char({ items: { 'Ring 1': topaz } }));
    expect(one.map((r) => r.have)).toEqual([undefined, 'Ring A']);
  });

  it('a guide that lists one ring slot twice is compared slot by slot', () => {
    const want = { slot: 'Ring 1', base: 'Topaz Ring', mods: [] };
    const r = compareGear(stage({ gear: [want, want] }), char({ items: { 'Ring 1': ring('Ring A', 'Topaz Ring') } }));
    expect(r.map((x) => x.pct)).toEqual([100, 100]);
  });

  it('matched: the mods the item already has, with the guide value when it differs', () => {
    const g = stage({ gear: [{ slot: 'Belt', base: 'Linen Belt', mods: ['+60 to maximum Life', '+6% to Fire Resistance', 'Adds 6 to 12 Physical Damage', '+5 to Strength'] }] });
    const c = char({ items: { Belt: ring('Belt A', 'Linen Belt', ['+22 to maximum Life', '+6% to Fire Resistance', 'Adds 1 to 3 Physical Damage']) } });
    expect(compareGear(g, c)[0]).toMatchObject({
      matched: ['+22 to maximum Life (guide: +60)', '+6% to Fire Resistance', 'Adds 1 to 3 Physical Damage (guide: 6, 12)'],
      missing: ['+5 to Strength'],
      // (22/60 + 1 + 2/9 + 0) / 4
      pct: 40,
    });
  });

  it('gates use the level passed in (the game log) over an older snapshot', () => {
    const g = stage({ gear: [{ slot: 'Belt', base: 'Linen Belt', mods: [], levelMin: 40 }] });
    expect(compareGear(g, char({ level: 38 }))[0]!.upcoming).toBe(40);
    expect(compareGear(g, char({ level: 38 }), 41)[0]).not.toHaveProperty('upcoming');
    const s = stage({ skills: [{ id: 'SkillGemFoo', levelMin: 40, supports: [] }] });
    expect(compareGems(s, char({ level: 38 }), 41)[0]!.status).toBe('missing');
  });

  it('lists the guide mods the item lacks, as the guide writes them', () => {
    const h = row('Helmet');
    expect(h.modsTotal).toBe(act1.gear.find((g) => g.slot === 'Helmet')!.mods.length);
    expect(h.modsTotal).toBe(h.missing.length + h.matched.length);
    expect(h.missing.every((m) => !m.includes('{'))).toBe(true);
  });

  it('missing: empty slot → every guide mod, unique slot → none, gated slot → still the current item', () => {
    const g = stage({
      gear: [
        { slot: 'Amulet', unique: 'Other Amulet', mods: ['+5 to Strength'] },
        { slot: 'Belt', base: 'Linen Belt', mods: ['{tags:life}+30 to maximum Life', '+6% to Fire Resistance'] },
        { slot: 'Boots', base: 'Lattice Sandals', mods: ['+20 to maximum Life', '+11% to Lightning Resistance'], levelMin: 30 },
      ],
    });
    const c = char({
      items: {
        Amulet: { rarity: 'UNIQUE', name: 'The Everlasting Gaze', base: 'Azure Amulet', mods: [] },
        Boots: { rarity: 'RARE', name: 'Sample Road', base: 'Mail Sabatons', mods: ['+15 to maximum Life'] },
      },
    });
    const [amulet, belt, boots] = compareGear(g, c);
    expect(amulet!.missing).toEqual([]);
    expect(amulet!.unique).toBe(true);
    expect(belt!.unique).toBe(false);
    expect(belt!.missing).toEqual(['+30 to maximum Life', '+6% to Fire Resistance']);
    expect(belt!.modsTotal).toBe(2);
    expect(boots!.upcoming).toBe(30);
    expect(boots!.pct).toBe(38);
    expect(boots!.missing).toEqual(['+11% to Lightning Resistance']);
  });
});

describe('passives', () => {
  it('ED Act 1 vs CharA: total 18, taken = the intersection', () => {
    const p = comparePassives(act1, log.chars.CharA, { since: log.firstSeen, treeNodeCount: snap.treeNodeCount });
    const taken = act1.passives.filter((id) => log.chars.CharA!.passives.has(id)).length;
    expect(p).toEqual({ total: 18, taken, notTaken: 18 - taken, since: log.firstSeen });
  });

  it('no log data → the PoB tree count − 1 as allocated', () => {
    expect(comparePassives(act1, undefined, { treeNodeCount: snap.treeNodeCount })).toEqual({ total: 18, allocated: 18 });
    expect(comparePassives(act1)).toEqual({ total: 18 });
  });
});

describe('binding (Review Focus 3)', () => {
  it('Witch snapshot with a Druid active in the log → class-mismatch', () => {
    expect(checkBinding(snap, log.chars.CharB)).toEqual({ ok: false, reason: 'class-mismatch' });
  });

  it('another class at a higher level → class-mismatch only (it is another character)', () => {
    expect(checkBinding(snap, logChar({ className: 'Druid', level: 16 }))).toEqual({ ok: false, reason: 'class-mismatch' });
  });

  it('log level above the snapshot → stale', () => {
    expect(checkBinding(snap, logChar({ level: 16 }))).toEqual({ ok: false, reason: 'stale' });
  });

  it('same class and level, or no log → ok', () => {
    expect(checkBinding(snap, log.chars.CharA)).toEqual({ ok: true });
    expect(checkBinding(snap)).toEqual({ ok: true });
  });

  it('the log naming the ascendancy is not a mismatch', () => {
    expect(checkBinding(char({ ascendClassName: 'Lich' }), logChar({ className: 'Lich' }))).toEqual({ ok: true });
  });
});
