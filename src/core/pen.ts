// The pen (a freedraw stroke): its straight sections drawn with Shift, and its なめらか way. Pure, no DOM
// (drawing is in render.ts, which runs a curve through the midpoints between the points given here).
import { addPoint, pointsExtent } from './elements.ts';
import type { FreedrawElement, Point } from './types.ts';

/** The next pen stroke's なめらか; kept apart from the other next styles and saved. */
export type PenStyle = { smooth: boolean };
export const DEFAULT_PEN_STYLE: Readonly<PenStyle> = Object.freeze({ smooth: false });

/** The next pen stroke's style from saved preferences: anything missing or damaged falls back. */
export function readPenStyle(raw: unknown, fallback: Readonly<PenStyle> = DEFAULT_PEN_STYLE): PenStyle {
  const smooth = typeof raw === 'object' && raw !== null && 'smooth' in raw ? raw.smooth : undefined;
  return { smooth: typeof smooth === 'boolean' ? smooth : fallback.smooth };
}

const same = (a: Point, b: Point): boolean => a[0] === b[0] && a[1] === b[1];

/**
 * One pointer move while drawing with the pen. By hand (`straight` false), the point is added. With Shift held,
 * the stroke runs straight from the anchor (the last point when Shift went down; the stroke's start when it was
 * held from the start) to the pointer: the points after the anchor are dropped and the pointer's put in their
 * place. Each end of a straight section with more stroke beyond it is written twice: the curve drawn through
 * the points turns a corner there and the section stays straight. Gives the anchor to pass to the next move.
 */
export function stepPen(el: FreedrawElement, x: number, y: number, straight: boolean, anchor: number | null): { el: FreedrawElement; anchor: number | null } {
  if (straight) {
    const at = anchor ?? el.points.length - 1;
    const head = el.points.slice(0, at + 1);
    return { el: addPoint({ ...el, points: at > 0 ? [...head, head[at]] : head }, x, y), anchor: at };
  }
  // Shift let go: the straight section ends where the pointer was, and the hand goes on from there.
  if (anchor !== null) return { el: addPoint({ ...el, points: [...el.points, el.points[el.points.length - 1]] }, x, y), anchor: null };
  return { el: addPoint(el, x, y), anchor: null };
}

/** The indexes of the points of `points[lo..hi]` kept when those within `eps` of the line through the kept ones go. */
function kept(points: readonly Point[], lo: number, hi: number, eps: number): number[] {
  const keep = new Set([lo, hi]);
  const todo: [number, number][] = [[lo, hi]];
  for (let span = todo.pop(); span; span = todo.pop()) {
    const [a, b] = span;
    const [ax, ay] = points[a], [bx, by] = points[b];
    const len2 = (bx - ax) ** 2 + (by - ay) ** 2;
    let far = -1, most = eps;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = points[i];
      // To the section itself, not the line through it: a stroke that goes on and comes back keeps its turn.
      const t = len2 > 0 ? Math.min(1, Math.max(0, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / len2)) : 0;
      const d = Math.hypot(px - (ax + t * (bx - ax)), py - (ay + t * (by - ay)));
      if (d > most) { most = d; far = i; }
    }
    if (far < 0) continue;
    keep.add(far);
    todo.push([a, far], [far, b]);
  }
  return [...keep].sort((i, j) => i - j);
}

/**
 * The points a なめらか stroke is drawn through: the hand's shake taken out, so the curve through what is left
 * runs smoothly. How much goes follows the stroke's size, as a freeshape made a curve (see freeshapeForm.ts).
 * A corner (a point written twice) stays one, so a section drawn straight with Shift stays straight.
 */
export function smoothedPen(points: readonly Point[]): Point[] {
  const e = pointsExtent(points);
  const eps = Math.min(8, Math.max(1.5, Math.hypot(e.maxX - e.minX, e.maxY - e.minY) * 0.012));
  const out: Point[] = [];
  for (let lo = 0; lo < points.length;) {
    // One run: up to the next corner (or the end).
    let hi = lo;
    while (hi + 1 < points.length && !same(points[hi], points[hi + 1])) hi++;
    for (const i of kept(points, lo, hi, eps)) out.push(points[i]);
    lo = hi + 1;
  }
  return out;
}

const smoothed = new WeakMap<FreedrawElement, Point[]>();

/** The points the stroke's curve is drawn through, relative to its x, y: its own, or fewer when なめらか. */
export function penPoints(el: FreedrawElement): readonly Point[] {
  if (!el.smooth) return el.points;
  let pts = smoothed.get(el);
  if (!pts) smoothed.set(el, pts = smoothedPen(el.points));
  return pts;
}

/** Steps each curve of a なめらか stroke is cut into for clicks. */
const STEPS = 6;
const ways = new WeakMap<FreedrawElement, Point[]>();

/**
 * The stroke as points for clicks, relative to its x, y: its own points, or for なめらか the curve it is drawn
 * with (through the midpoints between its points, each point the pull of its curve) cut into small steps.
 */
export function penWay(el: FreedrawElement): readonly Point[] {
  if (!el.smooth) return el.points;
  let way = ways.get(el);
  if (way) return way;
  const pts = penPoints(el), n = pts.length;
  way = [pts[0]];
  let from = pts[0];
  for (let i = 1; i < n - 1; i++) {
    // The last curve runs on to the last point, as a line's smooth corners do.
    const c = pts[i], to: Point = i === n - 2 ? pts[n - 1] : [(c[0] + pts[i + 1][0]) / 2, (c[1] + pts[i + 1][1]) / 2];
    for (let s = 1; s <= STEPS; s++) {
      const t = s / STEPS, u = 1 - t;
      way.push([u * u * from[0] + 2 * u * t * c[0] + t * t * to[0], u * u * from[1] + 2 * u * t * c[1] + t * t * to[1]]);
    }
    from = to;
  }
  if (n === 2) way.push(pts[1]);
  ways.set(el, way);
  return way;
}
