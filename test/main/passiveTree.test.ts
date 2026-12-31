import { describe, expect, it } from 'vitest';
import schema from '../../src/main/datSchema.json';
import type { GameFiles } from '../../src/main/gameFiles';
import { readPassiveTree } from '../../src/main/passiveTree';
import { makeDat } from './fakeInstall';

const game = (files: Record<string, Uint8Array>): GameFiles => ({ read: async (p) => files[p] ?? null });
const PASSIVES = 'Data/Balance/PassiveSkills.datc64';

describe('readPassiveTree', () => {
  it("reads each passive's id, PoB number and name, and marks the starts", async () => {
    const table = makeDat(schema.tables.PassiveSkills, [
      { Id: 'spells1', PassiveSkillGraphId: 65535, Name: 'Spell Damage' },
      { Id: 'witch1', PassiveSkillGraphId: 7, Name: 'WITCH', Characters: 2 },
      { Id: 'AscendancyWitch3Start', PassiveSkillGraphId: 8, Name: 'Lich', IsAscendancyStartingNode: true },
    ]);
    expect(await readPassiveTree(game({ [PASSIVES]: table }))).toEqual({ nodes: [
      { id: 'spells1', num: 65535, name: 'Spell Damage' },
      { id: 'witch1', num: 7, name: 'WITCH', start: true },
      { id: 'AscendancyWitch3Start', num: 8, name: 'Lich', start: true },
    ] });
  });

  it('rejects when the table is missing or a patch changed it', async () => {
    await expect(readPassiveTree(game({}))).rejects.toThrow(/PassiveSkills not found/);
    const changed = makeDat([...schema.tables.PassiveSkills, { name: 'New', type: 'i32' }], [{ Id: 'x' }]);
    await expect(readPassiveTree(game({ [PASSIVES]: changed }))).rejects.toThrow(/schema says/);
  });
});
