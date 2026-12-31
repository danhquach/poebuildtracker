import type { PassiveNode, PassiveTree } from '../core/passives';
import { readDat } from './datTable';
import type { GameFiles } from './gameFiles';

/** The game's passives: the id guides and the log use, the number PoB uses, and the name. Throws when the table can't be read. */
export async function readPassiveTree(game: GameFiles): Promise<PassiveTree> {
  const bytes = await game.read('Data/Balance/PassiveSkills.datc64');
  if (!bytes) throw new Error('PassiveSkills not found in the game files');
  const table = readDat('PassiveSkills', bytes);
  const ids = table.strings('Id');
  const nums = table.ints('PassiveSkillGraphId');
  const names = table.strings('Name');
  const classes = table.counts('Characters');
  const ascendancyStart = table.bools('IsAscendancyStartingNode');
  const nodes = ids.map((id, row): PassiveNode => ({ id, num: nums[row]!, name: names[row]!, ...(classes[row] || ascendancyStart[row] ? { start: true } : {}) }));
  return { nodes: nodes.filter((n) => n.id && n.num) };
}
