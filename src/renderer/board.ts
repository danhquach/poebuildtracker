import type { GearResult, GemResult } from '../core/compare';
import type { Step } from '../core/nextSteps';

/** How many steps show before the rest is folded. */
export const TOP_STEPS = 5;

const elsewhere = (g: Pick<GemResult, 'supports'>) => g.supports.some((s) => s.status === 'elsewhere');
/** Nothing left to do for the row: a full match, or the skill with every support. A support the character uses under
 *  another skill counts, since that is often on purpose; the row then says so. */
export const gemDone = (g: Pick<GemResult, 'status' | 'supports'>) => g.status === 'have' && g.supports.every((s) => s.status === 'have' || s.status === 'elsewhere');
export const elsewhereNote = (g: Pick<GemResult, 'status' | 'supports'>) => (gemDone(g) && elsewhere(g) ? 'a support is under another skill' : undefined);
export const gearDone = (r: Pick<GearResult, 'pct'>) => r.pct === 100;

/** Splits rows into open and complete ones, each in the guide's order. */
export function split<T>(rows: T[], done: (row: T) => boolean): { todo: T[]; complete: T[] } {
  return { todo: rows.filter((r) => !done(r)), complete: rows.filter(done) };
}

/** `top` always shows; `more` and `later` (gated by level) are folded. */
export function splitSteps<T extends Step>(steps: T[]): { top: T[]; more: T[]; later: T[] } {
  const now = steps.filter((s) => !s.later);
  return { top: now.slice(0, TOP_STEPS), more: now.slice(TOP_STEPS), later: steps.filter((s) => s.later) };
}

/** The line under a step: what is open, without listing it, since the row it leads to does. */
export function stepSummary(s: Step): string | undefined {
  const parts = [
    ...(s.brief ? [s.brief] : s.detail ? [s.detail] : []),
    ...(s.mods ? [`${s.mods.list.length} ${s.mods.list.length === 1 ? 'mod' : 'mods'} missing`] : []),
    ...(s.low ? [`${s.low.length} low`] : []),
    ...(s.have ? [`${s.have.length} ok`] : []),
  ];
  return parts.length ? parts.join(' · ') : undefined;
}

/** The notes above an open gear row's mods. */
export function gearNotes(r: GearResult): string[] {
  return [
    ...(r.unique ? ['Unique: matched by name only'] : r.baseMatch ? ['Right base'] : []),
    ...(r.upcoming !== undefined ? [`Guide item at level ${r.upcoming}`] : []),
    ...(!r.unique && !r.mods.length ? ['The guide lists no mods for this slot'] : []),
  ];
}

/** The glyph and hidden label of a mod in an open gear row. */
export function modState(m: GearResult['mods'][number]): { cls: 'have' | 'low' | 'missing'; mark: string; label: string } {
  if (m.yours === undefined) return { cls: 'missing', mark: '✗', label: 'missing' };
  return m.pct < 100 ? { cls: 'low', mark: '↓', label: 'below the guide' } : { cls: 'have', mark: '✓', label: 'ok' };
}

/** Draws the board anew with each panel's scroll position and the keyboard focus left where they were.
 *  A control is known by its `data-key`. */
export function keepPlace(doc: Pick<Document, 'activeElement' | 'querySelectorAll'>, draw: () => void): void {
  const panels = [...doc.querySelectorAll<HTMLElement>('.panel')].map((panel) => ({ panel, top: panel.scrollTop }));
  const key = (doc.activeElement as HTMLElement | null)?.dataset?.key;
  draw();
  if (key !== undefined) [...doc.querySelectorAll<HTMLElement>('[data-key]')].find((e) => e.dataset.key === key)?.focus({ preventScroll: true });
  for (const { panel, top } of panels) panel.scrollTop = top;
}
