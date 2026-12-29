import type { CharacterSnapshot } from '../core/types';

/** Forgets the snapshot the app is showing: the active character's, else the last one bound. */
export function forgetShownSnapshot(s: { byChar: Record<string, CharacterSnapshot>; last?: string }, active: string | undefined): boolean {
  const key = Object.hasOwn(s.byChar, active ?? '') ? (active ?? '') : s.last !== undefined && Object.hasOwn(s.byChar, s.last) ? s.last : undefined;
  if (key === undefined) return false;
  delete s.byChar[key];
  if (s.last === key) s.last = undefined;
  return true;
}

/** After "Not me": the snapshot synced while `from` was shown is the player's own, so it goes to `to` unless that has a newer one. */
export function moveSnapshot(s: { byChar: Record<string, CharacterSnapshot>; last?: string }, from: string, to: string): void {
  if (from === to || !Object.hasOwn(s.byChar, from)) return;
  const snap = s.byChar[from]!;
  delete s.byChar[from];
  if (!Object.hasOwn(s.byChar, to) || snap.takenAt > s.byChar[to]!.takenAt) s.byChar[to] = snap;
  if (s.last === from) s.last = to;
}
