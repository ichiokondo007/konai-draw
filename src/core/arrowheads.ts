// Arrowheads: their kinds (open ＜, filled ▲, dot ●) and sizes, and how long one is drawn on a line. Pure, no DOM.
import { drawnPoints } from './elements.ts';
import type { Arrowhead, ArrowheadSize, LinearElement, Point } from './types.ts';

/** How long an arrowhead is for each size (px), before a short line makes it smaller. */
export const ARROWHEAD_SIZES: Readonly<Record<ArrowheadSize, number>> = Object.freeze({ small: 15, medium: 30, large: 45 });
const KINDS: readonly Arrowhead[] = ['arrow', 'triangle', 'dot'];
const SIZES: readonly ArrowheadSize[] = ['small', 'medium', 'large'];

export const isArrowhead = (v: unknown): v is Arrowhead => KINDS.some((k) => k === v);
export const isArrowheadSize = (v: unknown): v is ArrowheadSize => SIZES.some((s) => s === v);

/** The arrowheads' length on this line: its size, at most half the line's whole length. */
export function arrowheadLength(el: LinearElement): number {
  let whole = 0;
  const pts = drawnPoints(el);
  for (let i = 1; i < pts.length; i++) whole += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return Math.min(ARROWHEAD_SIZES[el.arrowheadSize ?? 'medium'] * (el.pxScale ?? 1), whole / 2);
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

/** A dot's radius for each px of its line's arrowhead length: it looks as big as the ▲ of that size. */
const DOT_SHARE = 0.3;
/** A dot is never thinner than its line: its radius is at least this many times the line's width. */
const DOT_LEAST = 1.5;

/** How big a dot is on this line, its own outline included. */
export function dotRadius(el: LinearElement): number {
  const length = arrowheadLength(el);
  return Math.min(Math.max(length * DOT_SHARE, el.strokeWidth * DOT_LEAST), length / 2);
}

/** The dots at the line's ends (scene coordinates, unturned): each reaches back along its line from the end, touching it. */
export function lineDots(el: LinearElement): { end: 'start' | 'end'; center: Point; radius: number }[] {
  const ends: readonly ('start' | 'end')[] = ['start', 'end'];
  return ends.flatMap((end) => {
    const head = (end === 'start' ? el.startArrowhead : el.endArrowhead) === 'dot' ? arrowheadPoints(el, end) : null;
    if (!head) return [];
    const [tip, a, b] = head, radius = dotRadius(el);
    const dx = (a[0] + b[0]) / 2 - tip[0], dy = (a[1] + b[1]) / 2 - tip[1], long = Math.hypot(dx, dy) || 1;
    return [{ end, center: [tip[0] + (dx / long) * radius, tip[1] + (dy / long) * radius] satisfies Point, radius }];
  });
}

/** The corners of the line's arrowheads, a dot's four outermost points (scene coordinates), for the box round what is drawn. */
export function arrowheadCorners(el: LinearElement): Point[] {
  const ends: readonly ('start' | 'end')[] = ['start', 'end'];
  const dots = lineDots(el).flatMap(({ center: [x, y], radius: r }): Point[] => [[x - r, y], [x + r, y], [x, y - r], [x, y + r]]);
  return [...ends.flatMap((end) => {
    const kind = end === 'start' ? el.startArrowhead : el.endArrowhead;
    return kind && kind !== 'dot' ? arrowheadPoints(el, end) ?? [] : [];
  }), ...dots];
}
