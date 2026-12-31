// A freeshape's form: as drawn by hand, its corners joined by straight sides, or every side level or upright
// (a rectangle, an L, a U, a T, stairs). The hand points are kept so it can go back. Pure, no DOM.
import { curvePath, flattenCurve, smoothHandles } from './bezier.ts';
import { drawnPoints, pointsExtent } from './elements.ts';
import { rotatePoint } from './rotate.ts';
import type { CurveHandle, FreeshapeElement, FreeshapeForm, Point } from './types.ts';

export const FREESHAPE_FORMS: readonly FreeshapeForm[] = ['hand', 'straight', 'orthogonal', 'ellipse', 'curve'];

/** Sides within this many degrees of level or upright are made so. */
const ANGLE_TOLERANCE = 20;
/** Of each side's hand points, this share at each end (the rounded corners) is left out of where the side lies. */
const END_TRIM = 0.15;

const dist = (a: Point, b: Point): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

export function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return dist(p, [a[0] + t * dx, a[1] + t * dy]);
}

/** The area (unsigned) of the closed polygon. */
export function area(pts: readonly Point[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(s) / 2;
}

/** How far a hand corner may stray from the straight sides: a share of the shape's size, 3 to 15 units. */
export function toleranceFor(points: readonly Point[]): number {
  const e = pointsExtent(points);
  return Math.min(15, Math.max(3, Math.hypot(e.maxX - e.minX, e.maxY - e.minY) * 0.035));
}

/**
 * The indices (taken round modulo the length) of the points strictly between `lo` and `hi` (hi may pass the end)
 * that RDP keeps as corners of the run from `lo` to `hi` at `eps`.
 */
export function corners(points: readonly Point[], lo: number, hi: number, eps: number): number[] {
  const n = points.length;
  const at = (i: number): Point => points[i % n];
  const out: number[] = [];
  // Iterative, so a long stroke cannot overflow the stack.
  const spans: [number, number][] = [[lo, hi]];
  while (spans.length) {
    const span = spans.pop();
    if (!span) break;
    const [a, b] = span;
    let best = -1, bestD = eps;
    for (let i = a + 1; i < b; i++) {
      const d = distToSegment(at(i), at(a), at(b));
      if (d > bestD) { bestD = d; best = i; }
    }
    if (best >= 0) { out.push(best % n); spans.push([a, best], [best, b]); }
  }
  return out;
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
  const keep = new Set<number>([0, far, ...corners(points, 0, far, eps), ...corners(points, far, n, eps)]);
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

/**
 * The points less a closing tail that runs on past the start (a hand that overshoots before letting go): cut at
 * the point of the last quarter nearest the start, when that is within `eps` of it.
 */
export function withoutOvershoot(points: readonly Point[], eps: number): readonly Point[] {
  const n = points.length;
  let best = n - 1;
  for (let i = Math.floor(n * 0.75); i < n; i++) if (dist(points[i], points[0]) < dist(points[best], points[0])) best = i;
  return best < n - 1 && best > 2 && dist(points[best], points[0]) <= eps ? points.slice(0, best + 1) : points;
}

/** The area of the new shape is within these times the hand shape's. */
const withinArea = (shape: readonly Point[], hand: readonly Point[], lo: number, hi: number): boolean => {
  const h = area(hand);
  if (!(h > 0)) return false;
  const r = area(shape) / h;
  return r >= lo && r <= hi;
};

/** The hand outline's corners joined by straight sides, or null when it has no three corners or is badly changed. */
export function straighten(hand: readonly Point[]): Point[] | null {
  const eps = toleranceFor(hand);
  const points = withoutOvershoot(hand, eps);
  const corners = simplifyClosed(points, eps).map((i): Point => [points[i][0], points[i][1]]);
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
export function orthogonalize(hand: readonly Point[]): Point[] | null {
  const eps = toleranceFor(hand);
  const points = withoutOvershoot(hand, eps);
  // The corners as for straight sides; then a slanted side (a rounded hand corner, maybe reaching along the next
  // side) is looked at finer, so its parts that run level or upright join their sides.
  const coarse = simplifyClosed(points, eps);
  const total = points.length;
  const idx: number[] = [];
  coarse.forEach((from, k) => {
    idx.push(from);
    const to = coarse[(k + 1) % coarse.length];
    const a = points[from], b = points[to];
    const deg = (Math.atan2(Math.abs(b[1] - a[1]), Math.abs(b[0] - a[0])) * 180) / Math.PI;
    if (deg > ANGLE_TOLERANCE && deg < 90 - ANGLE_TOLERANCE) {
      const hi = to > from ? to : to + total;
      idx.push(...corners(points, from, hi, eps / 2).sort((x, y) => ((x - from + total) % total) - ((y - from + total) % total)));
    }
  });
  const n = idx.length;
  if (n < 4) return null;
  // Each side between corners: its way (null when slanted) and length.
  const sides = idx.map((from, k) => {
    const to = idx[(k + 1) % n];
    const a = points[from], b = points[to];
    const deg = (Math.atan2(Math.abs(b[1] - a[1]), Math.abs(b[0] - a[0])) * 180) / Math.PI;
    const length = dist(a, b);
    // A piece shorter than the tolerance is hand shake at a corner, whichever way it runs: no side of its own.
    const way: Way | null = length < eps * 1.5 ? null : deg <= ANGLE_TOLERANCE ? 'level' : deg >= 90 - ANGLE_TOLERANCE ? 'upright' : null;
    return { way, from, to, length };
  });
  // Start at a side that is level or upright, so no run is split across the start.
  const first = sides.findIndex((side) => side.way);
  if (first < 0) return null;
  const order = [...sides.slice(first), ...sides.slice(0, first)];
  // Sides running the same way in a row become one run; slanted sides between runs (a rounded hand corner) are
  // set aside, each with the runs either side of it, to be checked once the runs are whole.
  const runs: { way: Way; from: number; to: number; length: number }[] = [];
  const slants: { length: number; before: number }[] = [];
  for (const side of order) {
    const last = runs.at(-1);
    if (!side.way) { slants.push({ length: side.length, before: runs.length - 1 }); continue; }
    if (last && last.way === side.way) { last.to = side.to; last.length += side.length; }
    else runs.push({ way: side.way, from: side.from, to: side.to, length: side.length });
  }
  // The last run and the first may run the same way across the start.
  if (runs.length > 1 && runs[0].way === runs[runs.length - 1].way) {
    const last = runs.pop();
    if (last) { runs[0].from = last.from; runs[0].length += last.length; }
    for (const slant of slants) if (slant.before === runs.length) slant.before = 0;
  }
  // A slanted side is a corner cut off only when the runs it joins are each half as long again as it (a circle drawn by hand still becomes a square).
  for (const { length, before } of slants) {
    const a = runs[(before + runs.length) % runs.length], b = runs[(before + 1) % runs.length];
    if (!a || !b || a.length < length * 1.5 || b.length < length * 1.5) return null;
  }
  if (runs.length < 4) return null;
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
/** Points on the fitted ellipse. */
const ELLIPSE_POINTS = 64;
/** A fit whose points stray from the ellipse by more than this on average (or MAX at most) is not an ellipse. */
const ELLIPSE_MEAN_ERROR = 0.06;
const ELLIPSE_MAX_ERROR = 0.2;
/** Axes this close (short ÷ long) make a circle; a tilt this close to level or upright (degrees) is made so. */
const CIRCLE_RATIO = 0.9;
const LEVEL_TILT = 10;

/**
 * The ellipse that fits the hand outline best, as ELLIPSE_POINTS points round it, or null when the outline is
 * not an ellipse (a box, an L) or has nothing to fit. The centre is the mean of the points weighted by the
 * line they stand for (so slow and fast drawing count the same), the axes lie along the points' spread, and
 * their lengths solve p·u² + q·v² = 1 by least squares. Nearly round is a circle; nearly level, level.
 */
export function fitEllipse(hand: readonly Point[]): Point[] | null {
  // A stroke let go past its start would pull the centre toward the start: its tail is cut first.
  const points = withoutOvershoot(hand, toleranceFor(hand) * 2);
  const n = points.length;
  if (n < 5) return null;
  const w = points.map((p, i) => (dist(points[(i + n - 1) % n], p) + dist(p, points[(i + 1) % n])) / 2);
  const W = w.reduce((t, v) => t + v, 0);
  if (!(W > 0)) return null;
  let cx = 0, cy = 0;
  points.forEach(([x, y], i) => { cx += w[i] * x; cy += w[i] * y; });
  cx /= W; cy /= W;
  let sxx = 0, syy = 0, sxy = 0;
  points.forEach(([x, y], i) => { const dx = x - cx, dy = y - cy; sxx += w[i] * dx * dx; syy += w[i] * dy * dy; sxy += w[i] * dx * dy; });
  let tilt = Math.atan2(2 * sxy, sxx - syy) / 2;
  const frame = (t: number) => points.map(([x, y]): Point => {
    const dx = x - cx, dy = y - cy;
    return [dx * Math.cos(t) + dy * Math.sin(t), -dx * Math.sin(t) + dy * Math.cos(t)];
  });
  const uv = frame(tilt);
  let a4 = 0, b4 = 0, ab = 0, a2 = 0, b2 = 0;
  uv.forEach(([u, v], i) => { const uu = u * u, vv = v * v; a4 += w[i] * uu * uu; b4 += w[i] * vv * vv; ab += w[i] * uu * vv; a2 += w[i] * uu; b2 += w[i] * vv; });
  const det = a4 * b4 - ab * ab;
  if (!(det > 1e-12 * a4 * b4) || !(det > 0)) return null;
  const p = (a2 * b4 - b2 * ab) / det, q = (b2 * a4 - a2 * ab) / det;
  if (!(p > 0) || !(q > 0)) return null;
  // How far each point is from the ellipse, as a share of its radius there.
  const errors = uv.map(([u, v]) => Math.abs(Math.sqrt(p * u * u + q * v * v) - 1));
  const mean = errors.reduce((t, e, i) => t + e * w[i], 0) / W;
  if (mean > ELLIPSE_MEAN_ERROR || Math.max(...errors) > ELLIPSE_MAX_ERROR) return null;
  let a = 1 / Math.sqrt(p), b = 1 / Math.sqrt(q);
  if (b > a) { [a, b] = [b, a]; tilt += Math.PI / 2; }
  if (!(b >= 1)) return null;
  if (b / a >= CIRCLE_RATIO) { a = b = (a + b) / 2; tilt = 0; }
  // The long axis's tilt, −90°..90°; near level or upright, made so.
  tilt = Math.atan(Math.tan(tilt));
  const deg = (tilt * 180) / Math.PI;
  if (Math.abs(deg) <= LEVEL_TILT) tilt = 0;
  else if (Math.abs(deg) >= 90 - LEVEL_TILT) tilt = Math.PI / 2;
  const c = Math.cos(tilt), s = Math.sin(tilt);
  return Array.from({ length: ELLIPSE_POINTS }, (_, i): Point => {
    const t = (i / ELLIPSE_POINTS) * 2 * Math.PI;
    const u = a * Math.cos(t), v = b * Math.sin(t);
    return [cx + u * c - v * s, cy + u * s + v * c];
  });
}

/** Of each corner, the rounding: a quarter of the shorter side beside it, 32 at most (as a rectangle's). */
const CORNER_SHARE = 0.25;
const CORNER_MAX = 32;

const num = (v: number): string => String(Math.round(v * 100) / 100);

/**
 * The outline as an SVG path in the scene, for those drawn as a path: an ellipse (a curve through the
 * midpoints of its points), or straight or level and upright with round corners (each corner a curve from
 * one side to the next). Null for those drawn otherwise (by hand, or sharp corners as a polygon).
 */
export function freeshapePath(el: FreeshapeElement): string | null {
  const pts = el.points.map(([px, py]): Point => [el.x + px, el.y + py]);
  const n = pts.length;
  if (n < 3) return null;
  // A curve: a cubic from point to point through their handles (a stretch between two corners is straight).
  if (el.form === 'curve') return curvePath(el.points, el.handles, true, el.x, el.y);
  if (el.form === 'ellipse') {
    const mid = (i: number): Point => { const a = pts[i % n], b = pts[(i + 1) % n]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
    const start = mid(n - 1);
    const parts = [`M ${num(start[0])} ${num(start[1])}`];
    for (let i = 0; i < n; i++) { const m = mid(i); parts.push(`Q ${num(pts[i][0])} ${num(pts[i][1])} ${num(m[0])} ${num(m[1])}`); }
    return `${parts.join(' ')} Z`;
  }
  if (!el.roundCorners || el.form === 'hand') return null;
  const cut = pts.map((c, i) => {
    const prev = pts[(i + n - 1) % n], next = pts[(i + 1) % n];
    const r = Math.min(CORNER_MAX, CORNER_SHARE * Math.min(dist(prev, c), dist(c, next)));
    const toward = (to: Point): Point => { const d = dist(c, to); return d > 0 ? [c[0] + ((to[0] - c[0]) * r) / d, c[1] + ((to[1] - c[1]) * r) / d] : c; };
    return { from: toward(prev), corner: c, to: toward(next) };
  });
  const parts = [`M ${num(cut[0].to[0])} ${num(cut[0].to[1])}`];
  for (let k = 1; k <= n; k++) {
    const { from, corner, to } = cut[k % n];
    parts.push(`L ${num(from[0])} ${num(from[1])}`, `Q ${num(corner[0])} ${num(corner[1])} ${num(to[0])} ${num(to[1])}`);
  }
  return `${parts.join(' ')} Z`;
}

/** How finely a curve is cut when it is taken as a hand line again. */
const HAND_STEPS = 8;

/**
 * The outline as a curve's points and handles, looking as it does now: a hand line's or an ellipse's corners
 * (found as for straight sides, with a finer measure) joined smoothly; straight or level and upright sides as
 * corners.
 */
function curveOf(el: FreeshapeElement): { points: Point[]; handles: (CurveHandle | null)[] } {
  if (el.form === 'straight' || el.form === 'orthogonal') return { points: el.points.map((p): Point => [p[0], p[1]]), handles: el.points.map(() => null) };
  const e = pointsExtent(el.points);
  const eps = Math.min(8, Math.max(1.5, Math.hypot(e.maxX - e.minX, e.maxY - e.minY) * 0.012));
  const kept = simplifyClosed(el.points, eps);
  const points = (kept.length >= 3 ? kept.map((i) => el.points[i]) : el.points).map((p): Point => [p[0], p[1]]);
  return { points, handles: smoothHandles(points, true) };
}

export function reform(el: FreeshapeElement, form: FreeshapeForm): { el: FreeshapeElement; form: FreeshapeForm } {
  if (form === el.form) return { el, form };
  if (form === 'curve') {
    const { handPoints: _hand, ...rest } = el;
    const curve = curveOf(el);
    const [ox, oy] = curve.points[0];
    const based: FreeshapeElement = { ...rest, form: 'curve', x: el.x + ox, y: el.y + oy, points: curve.points.map(([px, py]): Point => [px - ox, py - oy]), handles: curve.handles };
    return { el: settled(el, based), form: 'curve' };
  }
  // A curve taken as a hand line: the line it draws, cut finely.
  const { handles: _handles, ...plain } = el;
  const from: FreeshapeElement = el.form === 'curve' ? { ...plain, form: 'hand', points: flattenCurve(el.points, el.handles, true, HAND_STEPS) } : el;
  return reformed(from, form);
}

/**
 * `next` (the same freeshape with other points) with its size, moved so that, turned, its points are seen where
 * they should be: a turned shape turns round its box's centre, which moves with the new box.
 */
export function settled(before: FreeshapeElement, next: FreeshapeElement): FreeshapeElement {
  const b = pointsExtent(drawnPoints(next));
  const sized = { ...next, width: b.maxX - b.minX, height: b.maxY - b.minY };
  if (!before.angle) return sized;
  const old = pointsExtent(drawnPoints(before));
  // (R − I)(c1 − c0): the centre's move, turned, less itself.
  const cx = next.x + (b.minX + b.maxX) / 2 - (before.x + (old.minX + old.maxX) / 2), cy = next.y + (b.minY + b.maxY) / 2 - (before.y + (old.minY + old.maxY) / 2);
  const [rx, ry] = rotatePoint([cx, cy], [0, 0], before.angle);
  return { ...sized, x: sized.x + rx - cx, y: sized.y + ry - cy };
}

function reformed(el: FreeshapeElement, form: FreeshapeForm): { el: FreeshapeElement; form: FreeshapeForm } {
  const hand = el.handPoints ?? el.points;
  let got: FreeshapeForm = 'hand';
  let shape: Point[] | null = null;
  if (form === 'ellipse') {
    // An ellipse or nothing: one that does not fit stays as it was.
    shape = fitEllipse(hand);
    if (!shape) return { el, form: el.form };
    got = 'ellipse';
  }
  if (form === 'orthogonal') { shape = orthogonalize(hand); got = 'orthogonal'; }
  if (form !== 'hand' && !shape) { shape = straighten(hand); got = 'straight'; }
  const { handPoints: _hand, ...rest } = el;
  const points = shape ?? hand;
  const e = pointsExtent(points);
  // A turned shape turns round its box's centre, which moves with the new box: moved back by what that would
  // shift it, the hand line is seen where it was.
  const [dx, dy] = turnShift(el, e);
  const placed = { ...rest, x: el.x + dx, y: el.y + dy, points, width: e.maxX - e.minX, height: e.maxY - e.minY };
  if (!shape) return { el: { ...placed, form: 'hand' }, form: 'hand' };
  return { el: { ...placed, form: got, handPoints: hand }, form: got };
}

/** How far to move a turned freeshape whose points' extent becomes `e`, so its points are seen where they were. */
function turnShift(el: FreeshapeElement, e: ReturnType<typeof pointsExtent>): [number, number] {
  if (!el.angle) return [0, 0];
  const old = pointsExtent(el.points);
  // (R − I)(c1 − c0): the centre's move, turned, less itself.
  const cx = (e.minX + e.maxX - old.minX - old.maxX) / 2, cy = (e.minY + e.maxY - old.minY - old.maxY) / 2;
  const [rx, ry] = rotatePoint([cx, cy], [0, 0], el.angle);
  return [rx - cx, ry - cy];
}

/** The next freeshape's form; kept apart from the other next styles and saved in the preferences. */
export type FreeshapeStyle = { form: FreeshapeForm; roundCorners: boolean };
export const DEFAULT_FREESHAPE_STYLE: Readonly<FreeshapeStyle> = { form: 'hand', roundCorners: false };

export const isFreeshapeForm = (v: unknown): v is FreeshapeForm => FREESHAPE_FORMS.some((f) => f === v);

/** The next freeshape's style from saved preferences (or a patch): a form unknown is `fallback`'s. */
export function readFreeshapeStyle(raw: unknown, fallback: Readonly<FreeshapeStyle> = DEFAULT_FREESHAPE_STYLE): FreeshapeStyle {
  const form: unknown = raw && typeof raw === 'object' && 'form' in raw ? raw.form : undefined;
  const round: unknown = raw && typeof raw === 'object' && 'roundCorners' in raw ? raw.roundCorners : undefined;
  return { form: isFreeshapeForm(form) ? form : fallback.form, roundCorners: typeof round === 'boolean' ? round : fallback.roundCorners };
}

/** What to tell when a freeshape asked to be `asked` became `got` instead, or null when it got what it asked. */
export function formToast(asked: FreeshapeForm, got: FreeshapeForm): string | null {
  if (asked === got) return null;
  if (asked === 'ellipse') return '楕円に整えられませんでした';
  return got === 'straight' ? '直交に整えられないため、直線にしました' : '形を整えられませんでした';
}
