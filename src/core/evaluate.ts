import { checkBinding, compareGear, compareGems, comparePassives, type GearResult, type GemResult, type PassiveResult } from './compare';
import { stepInfos, type StepInfo } from './nextSteps';
import type { CharLogState, CharacterSnapshot, LogState, Stage } from './types';

export type Warning = 'looks-like-guide' | 'class-mismatch' | 'stale';

/** The comparison behind both the window and state.json, so the two never disagree. */
export interface Evaluation {
  /** The game's active character, from the log. */
  char?: CharLogState;
  warning?: Warning;
  /** False: nothing was compared (no character or stage, or the code is for another character). */
  compared: boolean;
  gems: GemResult[];
  gear: GearResult[];
  passives?: PassiveResult;
  steps: StepInfo[];
}

export function evaluate(stage: Stage | undefined, snap: CharacterSnapshot | undefined, log: LogState | undefined): Evaluation {
  const char = log?.active ? log.chars[log.active] : undefined;
  const warning: Warning | undefined = snap?.looksLikeGuide ? 'looks-like-guide' : snap ? checkBinding(snap, char).reason : undefined;
  // Review Focus 3: a code for another character would give wrong ✓/✗, so nothing is compared.
  const compare = snap && stage && warning !== 'class-mismatch';
  // The log follows level-ups live; a snapshot can be hours old.
  const level = snap ? Math.max(snap.level, char?.level ?? 0) : 0;
  const gems = compare ? compareGems(stage, snap, level) : [];
  const gear = compare ? compareGear(stage, snap, level) : [];
  const passives = stage
    ? comparePassives(stage, char, { since: log?.firstSeen, treeNodeCount: compare ? snap.treeNodeCount : undefined })
    : undefined;
  return {
    ...(char ? { char } : {}),
    ...(warning ? { warning } : {}),
    compared: !!compare,
    gems,
    gear,
    ...(passives ? { passives } : {}),
    steps: passives ? stepInfos(gems, gear, compare ? passives : { total: passives.total }) : [],
  };
}
