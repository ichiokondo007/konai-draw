// A freeshape's form: as drawn by hand, its corners joined by straight sides, or every side level or upright
// (a rectangle, an L, a U, a T, stairs). The hand points are kept so it can go back. Pure, no DOM.
import { pointsExtent } from './elements.ts';
import type { FreeshapeElement, FreeshapeForm, Point } from './types.ts';

export const FREESHAPE_FORMS: readonly FreeshapeForm[] = ['hand', 'straight', 'orthogonal'];

/** Sides within this many degrees of level or upright are made so. */
const ANGLE_TOLERANCE = 20;
/** Of each side's hand points, this share at each end (the rounded corners) is left out of where the side lies. */
const END_TRIM = 0.15;

const dist = (a: Point, b: Point): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return dist(p, [a[0] + t * dx, a[1] + t * dy]);
}

/** Twice the signed area, no: the area (unsigned) of the closed polygon. */
function area(pts: readonly Point[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(s) / 2;
}

/** How far a hand corner may stray from the straight sides: a share of the shape's size, 3 to 15 units. */
function toleranceFor(points: readonly Point[]): number {
  const e = pointsExtent(points);
  return Math.min(15, Math.max(3, Math.hypot(e.maxX - e.minX, e.maxY - e.minY) * 0.035));
}

/**
 * The indices of the points that make the corners of the closed outline (Ramer–Douglas–Peucker): split at the
 * point farthest from the first, simplify each half, then drop any kept point (the first included) that lies
 * within `eps` of the line joining its neighbours. In order; at least the points it started with when under 3.
 */
export function simplifyClosed(points: readonly Point[], eps: number): number[] {
  const n = points.length;
  if (n < 3) return points.map((_, i) => i);
  let far = 0;
  for (let i = 1; i < n; i++) if (dist(points[0], points[i]) > dist(points[0], points[far])) far = i;
  if (far === 0) return [0];
  const keep = new Set<number>([0, far]);
  const at = (i: number): Point => points[i % n];
  // Iterative, so a long stroke cannot overflow the stack.
  const spans: [number, number][] = [[0, far], [far, n]];
  while (spans.length) {
    const span = spans.pop();
    if (!span) break;
    const [lo, hi] = span;
    let best = -1, bestD = eps;
    for (let i = lo + 1; i < hi; i++) {
      const d = distToSegment(at(i), at(lo), at(hi));
      if (d > bestD) { bestD = d; best = i; }
    }
    if (best >= 0) { keep.add(best % n); spans.push([lo, best], [best, hi]); }
  }
  let kept = [...keep].sort((a, b) => a - b);
  for (let changed = true; changed && kept.length > 3;) {
    changed = false;
    for (let k = 0; k < kept.length && kept.length > 3; k++) {
      const prev = points[kept[(k + kept.length - 1) % kept.length]], next = points[kept[(k + 1) % kept.length]];
      if (distToSegment(points[kept[k]], prev, next) <= eps) { kept = kept.filter((_, j) => j !== k); changed = true; break; }
    }
  }
  return kept;
}

/** The area of the new shape is within these times the hand shape's. */
const withinArea = (shape: readonly Point[], hand: readonly Point[], lo: number, hi: number): boolean => {
  const h = area(hand);
  if (!(h > 0)) return false;
  const r = area(shape) / h;
  return r >= lo && r <= hi;
};

/** The hand outline's corners joined by straight sides, or null when it has no three corners or is badly changed. */
export function straighten(points: readonly Point[]): Point[] | null {
  const corners = simplifyClosed(points, toleranceFor(points)).map((i): Point => [points[i][0], points[i][1]]);
  if (corners.length < 3) return null;
  return withinArea(corners, points, 0.6, 1.6) ? corners : null;
}

type Way = 'level' | 'upright';

/** Do the segments ab and cd cross (touching at an end does not count)? */
function crosses(a: Point, b: Point, c: Point, d: Point): boolean {
  const side = (p: Point, q: Point, r: Point) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

function selfCrossing(pts: readonly Point[]): boolean {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (crosses(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return true;
    }
  }
  return false;
}

/**
 * The hand outline with every side level or upright, or null when it cannot be: a long side more than
 * ANGLE_TOLERANCE from level and upright, fewer than four sides, a side of no length, sides crossing, or the area
 * badly changed. Short slanted sides (a rounded corner cut off) are dropped; sides running the same way in a row
 * become one. Each side lies at the mean of its hand points (less its ends); the corners are where they meet.
 */
export function orthogonalize(points: readonly Point[]): Point[] | null {
  const eps = toleranceFor(points);
  // Finer than for straight sides: a rounded hand corner becomes short slanted sides, dropped below, rather than
  // one long slant reaching along the next side.
  const idx = simplifyClosed(points, eps / 2);
  const n = idx.length;
  if (n < 4) return null;
  // Each side: its way and the hand points it spans (from idx[k] to idx[k + 1], going round).
  const runs: { way: Way; from: number; to: number }[] = [];
  for (let k = 0; k < n; k++) {
    const a = points[idx[k]], b = points[idx[(k + 1) % n]];
    const deg = (Math.atan2(Math.abs(b[1] - a[1]), Math.abs(b[0] - a[0])) * 180) / Math.PI;
    const way: Way | null = deg <= ANGLE_TOLERANCE ? 'level' : deg >= 90 - ANGLE_TOLERANCE ? 'upright' : null;
    if (!way) {
      if (dist(a, b) < eps * 2.5) continue;
      return null;
    }
    const last = runs.at(-1);
    if (last && last.way === way) last.to = idx[(k + 1) % n];
    else runs.push({ way, from: idx[k], to: idx[(k + 1) % n] });
  }
  // The last side and the first may run the same way across the start.
  if (runs.length > 1 && runs[0].way === runs[runs.length - 1].way) {
    const last = runs.pop();
    if (last) runs[0].from = last.from;
  }
  if (runs.length < 4) return null;
  const total = points.length;
  const at = runs.map(({ way, from, to }) => {
    const span = ((to - from + total) % total) || total;
    const skip = Math.floor(span * END_TRIM);
    let sum = 0, count = 0;
    for (let s = skip; s <= span - skip; s++) {
      const p = points[(from + s) % total];
      sum += way === 'level' ? p[1] : p[0];
      count++;
    }
    return sum / count;
  });
  const shape = runs.map((run, k): Point => {
    const next = (k + 1) % runs.length;
    return run.way === 'level' ? [at[next], at[k]] : [at[k], at[next]];
  });
  if (shape.some((p, i) => dist(p, shape[(i + 1) % shape.length]) < 1)) return null;
  if (selfCrossing(shape)) return null;
  return withinArea(shape, points, 0.75, 1.33) ? shape : null;
}

/**
 * The freeshape in `form`, made from its hand points (kept in `handPoints` while the form is not 'hand'), and
 * the form it got: one asked to be orthogonal that cannot be is made straight; one that cannot be straight
 * either stays (or goes back to being) as drawn by hand.
 */
export function reform(el: FreeshapeElement, form: FreeshapeForm): { el: FreeshapeElement; form: FreeshapeForm } {
  const hand = el.handPoints ?? el.points;
  let got: FreeshapeForm = 'hand';
  let shape: Point[] | null = null;
  if (form === 'orthogonal') { shape = orthogonalize(hand); got = 'orthogonal'; }
  if (form !== 'hand' && !shape) { shape = straighten(hand); got = 'straight'; }
  const { handPoints: _hand, ...rest } = el;
  if (!shape) {
    const e = pointsExtent(hand);
    return { el: { ...rest, form: 'hand', points: hand, width: e.maxX - e.minX, height: e.maxY - e.minY }, form: 'hand' };
  }
  const e = pointsExtent(shape);
  return { el: { ...rest, form: got, points: shape, handPoints: hand, width: e.maxX - e.minX, height: e.maxY - e.minY }, form: got };
}

/** The next freeshape's form; kept apart from the other next styles and saved in the preferences. */
export type FreeshapeStyle = { form: FreeshapeForm };
export const DEFAULT_FREESHAPE_STYLE: Readonly<FreeshapeStyle> = { form: 'hand' };

export const isFreeshapeForm = (v: unknown): v is FreeshapeForm => FREESHAPE_FORMS.some((f) => f === v);

/** The next freeshape's style from saved preferences (or a patch): a form unknown is `fallback`'s. */
export function readFreeshapeStyle(raw: unknown, fallback: Readonly<FreeshapeStyle> = DEFAULT_FREESHAPE_STYLE): FreeshapeStyle {
  const form: unknown = raw && typeof raw === 'object' && 'form' in raw ? raw.form : undefined;
  return { form: isFreeshapeForm(form) ? form : fallback.form };
}

/** What to tell when a freeshape asked to be `asked` became `got` instead, or null when it got what it asked. */
export function formToast(asked: FreeshapeForm, got: FreeshapeForm): string | null {
  if (asked === got) return null;
  return got === 'straight' ? '直交に整えられないため、直線にしました' : '形を整えられませんでした';
}
