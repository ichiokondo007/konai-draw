// Arrowheads: their kinds (open ＜, filled ▲) and sizes, and how long one is drawn on a line. Pure, no DOM.
import { drawnPoints } from './elements.ts';
import type { Arrowhead, ArrowheadSize, LinearElement, Point } from './types.ts';

/** How long an arrowhead is for each size (px), before a short line makes it smaller. */
export const ARROWHEAD_SIZES: Readonly<Record<ArrowheadSize, number>> = Object.freeze({ small: 15, medium: 30, large: 45 });
const KINDS: readonly Arrowhead[] = ['arrow', 'triangle'];
const SIZES: readonly ArrowheadSize[] = ['small', 'medium', 'large'];

export const isArrowhead = (v: unknown): v is Arrowhead => KINDS.some((k) => k === v);
export const isArrowheadSize = (v: unknown): v is ArrowheadSize => SIZES.some((s) => s === v);

/** The arrowheads' length on this line: its size, at most half the line's whole length. */
export function arrowheadLength(el: LinearElement): number {
  let whole = 0;
  const pts = drawnPoints(el);
  for (let i = 1; i < pts.length; i++) whole += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return Math.min(ARROWHEAD_SIZES[el.arrowheadSize ?? 'medium'], whole / 2);
}

/**
 * An arrowhead at one end as its tip and two back corners: along that end's last section (a curve's last step is
 * its direction there), as long as the line's arrowhead length (see arrowheadLength). Null when there is no way.
 */
export function arrowheadPoints(el: LinearElement, end: 'start' | 'end'): [Point, Point, Point] | null {
  // (A shaped curve's last small step is its direction at the end.)
  const way = drawnPoints(el);
  const pts = end === 'end' ? way : [...way].reverse();
  if (pts.length < 2) return null;
  const [tx, ty] = pts[pts.length - 1];
  let k = pts.length - 2;
  while (k > 0 && pts[k][0] === tx && pts[k][1] === ty) k--;
  const [fx, fy] = pts[k];
  if (Math.hypot(tx - fx, ty - fy) === 0) return null;
  const size = arrowheadLength(el);
  const angle = Math.atan2(ty - fy, tx - fx);
  const spread = (20 * Math.PI) / 180;
  const back = (a: number): Point => [el.x + tx + Math.cos(a) * size, el.y + ty + Math.sin(a) * size];
  return [[el.x + tx, el.y + ty], back(angle + Math.PI - spread), back(angle + Math.PI + spread)];
}

/** The corners of the line's arrowheads (scene coordinates), for the box round what is drawn. */
export function arrowheadCorners(el: LinearElement): Point[] {
  const ends: readonly ('start' | 'end')[] = ['start', 'end'];
  return ends.flatMap((end) => ((end === 'start' ? el.startArrowhead : el.endArrowhead) ? arrowheadPoints(el, end) ?? [] : []));
}
