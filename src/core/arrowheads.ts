// Arrowheads: their kinds (open ＜, filled ▲) and sizes, and how long one is drawn on a line. Pure, no DOM.
import type { Arrowhead, ArrowheadSize, LinearElement } from './types.ts';

/** How long an arrowhead is for each size (px), before a short line makes it smaller. */
export const ARROWHEAD_SIZES: Readonly<Record<ArrowheadSize, number>> = Object.freeze({ small: 15, medium: 30, large: 45 });
const KINDS: readonly Arrowhead[] = ['arrow', 'triangle'];
const SIZES: readonly ArrowheadSize[] = ['small', 'medium', 'large'];

export const isArrowhead = (v: unknown): v is Arrowhead => KINDS.some((k) => k === v);
export const isArrowheadSize = (v: unknown): v is ArrowheadSize => SIZES.some((s) => s === v);

/** The arrowheads' length on this line: its size, at most half the line's whole length. */
export function arrowheadLength(el: Pick<LinearElement, 'points' | 'arrowheadSize'>): number {
  let whole = 0;
  for (let i = 1; i < el.points.length; i++) whole += Math.hypot(el.points[i][0] - el.points[i - 1][0], el.points[i][1] - el.points[i - 1][1]);
  return Math.min(ARROWHEAD_SIZES[el.arrowheadSize ?? 'medium'], whole / 2);
}
