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

/** Points of a stroke taken together when its shake is taken out: what lies before the last such piece never changes while the stroke is drawn. */
const PIECE = 64;
/** The pieces of the stroke last worked on (the one being drawn: each move adds a point), by where they start. */
let pieces = new Map<number, { first: Point; last: Point; hi: number; eps: number; kept: number[] }>();
let piecesOf: Point | null = null;

/** As `kept`, remembered for the stroke last worked on: a piece whose points and measure are the same is not worked out again. */
function keptPiece(points: readonly Point[], lo: number, hi: number, eps: number): number[] {
  const was = pieces.get(lo);
  if (was && was.hi === hi && was.eps === eps && was.first === points[lo] && was.last === points[hi]) return was.kept;
  const now = kept(points, lo, hi, eps);
  pieces.set(lo, { first: points[lo], last: points[hi], hi, eps, kept: now });
  return now;
}

/**
 * The points a なめらか stroke is drawn through (the curve runs through the midpoints between them, each point
 * the pull of its curve): the hand's shake taken out, the shape kept.
 * - The shake: points within `eps` of the way through the others go (`eps` follows the stroke's size, 1.5 to 4).
 * - The shape: where the curve would pass a turn further off than 1.5 × `eps` (4.5 at most: a corner drawn on purpose, a
 *   stroke that comes back on itself), a point is put on each side of the turn, so near that the curve passes it
 *   at that distance. A round bend has its points close enough already and stays as it is.
 * - A corner (a point written twice) stays one, so a section drawn straight with Shift stays straight.
 */
export function smoothedPen(points: readonly Point[]): Point[] {
  if (piecesOf !== points[0]) { pieces = new Map(); piecesOf = points[0]; }
  const e = pointsExtent(points);
  const eps = Math.min(4, Math.max(1.5, Math.hypot(e.maxX - e.minX, e.maxY - e.minY) * 0.012));
  const out: Point[] = [];
  for (let lo = 0; lo < points.length;) {
    // One run: up to the next corner (or the end).
    let hi = lo;
    while (hi + 1 < points.length && !same(points[hi], points[hi + 1])) hi++;
    const run: Point[] = [];
    // In pieces that end at every PIECE-th point of the stroke (a piece's ends are kept).
    for (let a = lo; ;) {
      const b = Math.min(hi, (Math.floor(a / PIECE) + 1) * PIECE);
      for (const i of keptPiece(points, a, b, eps)) if (i > a || a === lo) run.push(points[i]);
      if (b >= hi) break;
      a = b;
    }
    for (const p of shaped(run, Math.min(4.5, eps * 1.5))) out.push(p);
    lo = hi + 1;
  }
  return out;
}

/**
 * The run with a point put on each side of every turn the curve would pass further off than `far`. The curve
 * passes a turn P between the middles of its two sides (at a run's end: from the end itself): with sides of
 * la and lb along the unit vectors a and b it is nearest P at m·|a + b|, m = la·lb / (√la + √lb)².
 */
function shaped(run: readonly Point[], far: number): Point[] {
  const n = run.length;
  if (n < 3) return [...run];
  const out: Point[] = [run[0]];
  for (let i = 1; i < n - 1; i++) {
    const p = run[i], prev = run[i - 1], next = run[i + 1];
    const da = Math.hypot(prev[0] - p[0], prev[1] - p[1]), db = Math.hypot(next[0] - p[0], next[1] - p[1]);
    if (da === 0 || db === 0) { out.push(p); continue; }
    const a: Point = [(prev[0] - p[0]) / da, (prev[1] - p[1]) / da], b: Point = [(next[0] - p[0]) / db, (next[1] - p[1]) / db];
    const turn = Math.hypot(a[0] + b[0], a[1] + b[1]);
    // The curve's sides: half the way to the next point, or all of it at the run's ends.
    const la = i === 1 ? da : da / 2, lb = i === n - 2 ? db : db / 2;
    const off = ((la * lb) / (Math.sqrt(la) + Math.sqrt(lb)) ** 2) * turn;
    if (off <= far) { out.push(p); continue; }
    // Points at `reach` on both sides bring the curve to `far` from the turn; never past the middle of a side.
    const reach = (8 * far) / turn, ra = Math.min(reach, da / 2), rb = Math.min(reach, db / 2);
    out.push([p[0] + a[0] * ra, p[1] + a[1] * ra], p, [p[0] + b[0] * rb, p[1] + b[1] * rb]);
  }
  out.push(run[n - 1]);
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
