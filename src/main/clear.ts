import type { CharacterSnapshot } from '../core/types';

/** Forgets the snapshot the app is showing: the active character's, else the last one bound. */
export function forgetShownSnapshot(s: { byChar: Record<string, CharacterSnapshot>; last?: string }, active: string | undefined): boolean {
  const key = Object.hasOwn(s.byChar, active ?? '') ? (active ?? '') : s.last !== undefined && Object.hasOwn(s.byChar, s.last) ? s.last : undefined;
  if (key === undefined) return false;
  delete s.byChar[key];
  if (s.last === key) s.last = undefined;
  return true;
}
