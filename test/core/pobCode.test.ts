import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { PobCodeError, decodePobCode, parseCharacter, parseCharacterInput, parseItemText } from '../../src/core/pobCode';

const fixture = (f: string) => readFileSync(new URL(`../fixtures/${f}`, import.meta.url), 'utf8').trim();
const charCode = fixture('pob-sample-character.txt');
const snap = parseCharacter(decodePobCode(charCode), '2026-12-14T00:00:00Z');

describe('character code', () => {
  it('reads class, level and tree size', () => {
    expect(snap.className).toBe('Witch');
    expect(snap.level).toBe(15);
    expect(snap.treeNodeCount).toBe(19);
    expect(snap.looksLikeGuide).toBe(false);
    expect(snap.takenAt).toBe('2026-12-14T00:00:00Z');
  });

  it('reads items per slot', () => {
    const helm = snap.items['Helmet']!;
    expect(helm).toMatchObject({ rarity: 'RARE', name: 'Sample Visor', base: 'Horned Crown' });
    expect(helm.mods).toContain('+11% to Cold Resistance');
    expect(helm.mods).not.toContain('Armour: 52');
    expect(snap.items['Weapon 2']).toMatchObject({ rarity: 'MAGIC', name: 'Agitative Rattling Sceptre of the Wrestler' });
    expect(snap.items['Amulet']).toMatchObject({ rarity: 'UNIQUE', name: 'The Everlasting Gaze', base: 'Azure Amulet' });
  });

  it('skips implicits and decodes entities', () => {
    const amulet = snap.items['Amulet']!;
    expect(amulet.mods).not.toContain('21% increased Mana Regeneration Rate');
    expect(amulet.mods).not.toContain('Grants Skill: Level 2 Blessing of Lunaris');
    expect(amulet.mods).toContain("Zealot's Oath");
  });

  it('has no key for an empty slot', () => {
    expect(snap.items).not.toHaveProperty('Weapon 1 Swap');
    expect(snap.items).not.toHaveProperty('Ring 3');
  });

  it('strips {fractured} tags', () => {
    expect(snap.items['Weapon 1']!.mods[0]).toBe('25% more Spell Damage');
  });

  it('reads skill groups from the active skill set, in file order', () => {
    expect(snap.skillGroups).toContainEqual(['SkillGemContagion', 'SupportGemMagnifiedEffect', 'SupportGemArcaneTempo']);
    expect(snap.skillGroups[0]).toEqual(['SkillGemChaosbolt', 'SupportGemUnleash', 'SupportGemZenith']);
  });
});

describe('item text', () => {
  it('skips the header and N implicit lines', () => {
    const item = parseItemText(
      ['Rarity: RARE', 'Doom Grip', 'Rope Cuffs', 'Armour: 9', 'Item Level: 5', 'Implicits: 1', 'implicit line', '{fractured}+5 to Strength', '+6% to Cold Resistance'].join('\n'),
    );
    expect(item).toEqual({ rarity: 'RARE', name: 'Doom Grip', base: 'Rope Cuffs', mods: ['+5 to Strength', '+6% to Cold Resistance'] });
  });

  it('NORMAL and MAGIC have one name line that holds the base', () => {
    expect(parseItemText('Rarity: NORMAL\nLinen Belt\nImplicits: 0')).toEqual({ rarity: 'NORMAL', name: 'Linen Belt', base: 'Linen Belt', mods: [] });
    expect(parseItemText('Rarity: MAGIC\nBeryl Lazuli Ring of Excitement\nImplicits: 1\nimp\n+12 to maximum Mana')!.mods).toEqual(['+12 to maximum Mana']);
  });
});

describe('rolled mods', () => {
  const item = (...lines: string[]) => parseItemText(['Rarity: RARE', 'Doom Grip', 'Rope Cuffs', 'Implicits: 0', ...lines].join('\n'))!;

  it('a range and its {range:} tag give the real roll', () => {
    expect(item('{range:0.053}+(60-79) to maximum Life').mods).toEqual(['+61 to maximum Life']);
    expect(item('{tags:life}{range:0}+(60-79) to maximum Life', '{range:1}(10-20)% increased Armour').mods).toEqual(['+60 to maximum Life', '20% increased Armour']);
    expect(item('{range:0.5}Adds (1-3) to (6-10) Physical Damage').mods).toEqual(['Adds 2 to 8 Physical Damage']);
    expect(item('{range:0.5}(1.2-1.8)% of Damage Leeched as Life').mods).toEqual(['1.5% of Damage Leeched as Life']);
    expect(item('{range:0.5}-(10-20)% to Fire Resistance', '{range:0}(-20--10)% to Cold Resistance').mods).toEqual(['-15% to Fire Resistance', '-20% to Cold Resistance']);
    expect(item('{range:0.5}+(60-80) to maximum Life')).not.toHaveProperty('estimated');
  });

  it('without the tag: the middle of the range, marked as estimated', () => {
    expect(item('+(60-80) to maximum Life', '+5 to Strength')).toMatchObject({ mods: ['+70 to maximum Life', '+5 to Strength'], estimated: ['+70 to maximum Life'] });
  });

  it('keeps an absurd item small', () => {
    expect(item(...Array(1000).fill('+5 to Strength')).mods).toHaveLength(60);
    expect(item('+' + '5'.repeat(600) + ' to Strength').mods).toEqual([]);
  });
});

describe('item variants and flags', () => {
  it('keeps only the selected variant and drops flag lines', () => {
    const item = parseItemText(
      ['Rarity: UNIQUE', 'Some Unique', 'Linen Belt', 'Variant: Old', 'Variant: New', 'Selected Variant: 2', 'Implicits: 0', '{variant:1}+10 to Strength', '{variant:2}+20 to Strength', '+5% to Fire Resistance', 'Corrupted'].join('\n'),
    );
    expect(item!.mods).toEqual(['+20 to Strength', '+5% to Fire Resistance']);
  });
});

describe('guide code', () => {
  it('is flagged as a guide', () => {
    expect(parseCharacter(decodePobCode(fixture('pob-guide.txt')), 'now').looksLikeGuide).toBe(true);
  });
});

describe('invalid codes (Review Focus 4)', () => {
  it.each([
    ['garbage', 'hello world'],
    ['empty', ''],
    ['half a code', charCode.slice(0, Math.floor(charCode.length / 2))],
    ['valid zlib, not PoB', deflateSync('<html>hello</html>').toString('base64')],
    ['decompression bomb', deflateSync(Buffer.alloc(20 * 1024 * 1024)).toString('base64')],
  ])('%s → not a valid PoB code', (_, code) => {
    expect(() => decodePobCode(code)).toThrow(PobCodeError);
    expect(() => decodePobCode(code)).toThrow('not a valid PoB code');
  });
});

describe('parseCharacterInput (code or saved PoB XML)', () => {
  it('a code and its XML give the same snapshot', () => {
    const t = '2026-12-14T00:00:00Z';
    expect(parseCharacterInput(charCode, t)).toEqual(snap);
    expect(parseCharacterInput('\n  ' + decodePobCode(charCode), t)).toEqual(snap);
  });

  it('a cut-off save (half-written XML) is never accepted', () => {
    const full = decodePobCode(charCode);
    for (let cut = 0; cut < full.length - 1; cut += 37) {
      expect(() => parseCharacterInput(full.slice(0, cut), 't'), String(cut)).toThrow(PobCodeError);
    }
  });

  it('Review Focus 4: no PoB code → PobCodeError', () => {
    for (const bad of ['', '   ', 'https://poe.ninja/x', 'hello', '<html></html>', 'a'.repeat(4 * 1024 * 1024 + 1)]) {
      expect(() => parseCharacterInput(bad, 't'), bad.slice(0, 20)).toThrow(PobCodeError);
    }
  });
});

it('refuses a code with an absurd number of gems', () => {
  const build = (groups: number, gems: number) => `<PathOfBuilding2><Skills>${`<Skill>${'<Gem gemId="SkillGemArc" level="1"/>'.repeat(gems)}</Skill>`.repeat(groups)}</Skills></PathOfBuilding2>`;
  expect(() => parseCharacterInput(build(1, 51), 't')).toThrow(PobCodeError);
  expect(() => parseCharacterInput(build(301, 1), 't')).toThrow(PobCodeError);
  expect(parseCharacterInput(build(300, 50), 't').skillGroups).toHaveLength(300);
});
