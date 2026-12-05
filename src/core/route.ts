// A line's or arrow's route: straight, elbow (level and upright sections, turning twice at right angles) or
// curve (an S). An elbow or a curve is worked out from its two ends — the box of the shape an end is bound to,
// or the end's point — and, for an elbow, where along the way it turns (`bend`). Its points are always the
// route as drawn, so clicks, boxes and exports use them as for any line. Pure, no DOM.
import type { Box, LineCorners, LineRoute, LinearElement, Point } from './types.ts';

export const LINE_ROUTES: readonly LineRoute[] = ['straight', 'elbow', 'curve'];
export const isLineRoute = (v: unknown): v is LineRoute => LINE_ROUTES.some((r) => r === v);
/** Where an elbow turns, as a share of the way from start to end, when nothing else is known. */
export const DEFAULT_BEND = 0.5;

export const LINE_CORNERS: readonly LineCorners[] = ['sharp', 'round', 'smooth'];
const isLineCorners = (v: unknown): v is LineCorners => LINE_CORNERS.some((c) => c === v);

/** A line's corners from file or saved fields; 0.6.0's `roundElbows: true` is round. Null when neither says. */
function cornersIn(r: Readonly<Record<string, unknown>>): LineCorners | null {
  if (isLineCorners(r.corners)) return r.corners;
  return r.roundElbows === true ? 'round' : null;
}

/** A line's corners read from a file: unknown or missing ones are sharp. */
export const readCorners = (raw: Readonly<Record<string, unknown>>): LineCorners => cornersIn(raw) ?? 'sharp';

/** The next line's and arrow's route and corners; kept apart from the other next styles and saved. */
export type LineStyle = Pick<LinearElement, 'route' | 'corners'>;
export const DEFAULT_LINE_STYLE: Readonly<LineStyle> = Object.freeze({ route: 'straight', corners: 'sharp' });

/** The next line style from saved or pasted fields: missing or unknown ones are the fallback's. */
export function readLineStyle(raw: unknown, fallback: Readonly<LineStyle> = DEFAULT_LINE_STYLE): LineStyle {
  const r: Readonly<Record<string, unknown>> = raw && typeof raw === 'object' ? { ...raw } : {};
  return { route: isLineRoute(r.route) ? r.route : fallback.route, corners: cornersIn(r) ?? fallback.corners };
}

/** A share of the way for an elbow's turn: within 0..1, else the default. */
export const readBend = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1 ? v : DEFAULT_BEND);

/** Which way a route leaves and enters: out of left or right sides (level), or top or bottom (upright). */
export type Way = 'level' | 'upright';

/** The way an elbow or curve runs now, from its first step; null for one not yet laid out (two points). */
export function wayOf(points: readonly Point[]): Way | null {
  if (points.length < 3) return null;
  const [a, b] = points;
  return Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) ? 'level' : 'upright';
}

/** One end of a route: the box of the shape it is bound to, or (box null) just its point. */
export type RouteEnd = { point: Point; box: Box | null };

/** The points of a curve: its two ends and this many steps between. */
const CURVE_STEPS = 24;

const boxOf = (end: RouteEnd): Box => end.box ?? { x: end.point[0], y: end.point[1], width: 0, height: 0 };
const centre = (b: Box): Point => [b.x + b.width / 2, b.y + b.height / 2];

/** The points with each repeat of its neighbour and each point in line with both neighbours left out. */
function tidy(points: readonly Point[]): Point[] {
  const same = (a: Point, b: Point) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
  const out: Point[] = [];
  for (const p of points) if (!out.length || !same(out[out.length - 1], p)) out.push(p);
  for (let i = out.length - 2; i >= 1; i--) {
    const [a, b, c] = [out[i - 1], out[i], out[i + 1]];
    if ((a[0] === b[0] && b[0] === c[0]) || (a[1] === b[1] && b[1] === c[1])) out.splice(i, 1);
  }
  return out;
}

/**
 * The route between two ends. Level when the boxes stand further apart side to side than up and down (by the
 * gap between them; when they overlap both ways, by their centres), else upright. A bound end leaves from the
 * middle of its box's side that faces the other end, `gap` out; a free end leaves from its point.
 * Elbow: out level (or upright), turn at `bend` of the way, across, turn, in. Curve: an S with the same ends,
 * leaving and entering along the same directions, as CURVE_STEPS + 1 points. `way`, when given, says which
 * way it runs instead (a line that came loose keeps the way it ran).
 */
export function routePoints(route: 'elbow' | 'curve', start: RouteEnd, end: RouteEnd, bend: number, gap: number, way: Way | null = null): Point[] {
  const a = boxOf(start), b = boxOf(end);
  const ca = centre(a), cb = centre(b);
  const dx = cb[0] - ca[0], dy = cb[1] - ca[1];
  const gx = Math.abs(dx) - (a.width + b.width) / 2, gy = Math.abs(dy) - (a.height + b.height) / 2;
  const level = way ? way === 'level' : gx > 0 || gy > 0 ? gx >= gy : Math.abs(dx) >= Math.abs(dy);
  const sx = dx >= 0 ? 1 : -1, sy = dy >= 0 ? 1 : -1;
  // Where each end leaves: the facing side's middle, `gap` out; a free end, its point.
  const port = (end: RouteEnd, bx: Box, out: number): Point => {
    if (!end.box) return end.point;
    const c = centre(bx);
    return level ? [c[0] + out * (bx.width / 2 + gap), c[1]] : [c[0], c[1] + out * (bx.height / 2 + gap)];
  };
  const s = port(start, a, level ? sx : sy), e = port(end, b, level ? -sx : -sy);
  if (route === 'elbow') {
    if (level) {
      const x = s[0] + bend * (e[0] - s[0]);
      return tidy([s, [x, s[1]], [x, e[1]], e]);
    }
    const y = s[1] + bend * (e[1] - s[1]);
    return tidy([s, [s[0], y], [e[0], y], e]);
  }
  // The curve's two handles reach half the way along the direction it leaves and enters.
  const reach = level ? Math.abs(e[0] - s[0]) / 2 : Math.abs(e[1] - s[1]) / 2;
  const c1: Point = level ? [s[0] + sx * reach, s[1]] : [s[0], s[1] + sy * reach];
  const c2: Point = level ? [e[0] - sx * reach, e[1]] : [e[0], e[1] - sy * reach];
  return Array.from({ length: CURVE_STEPS + 1 }, (_, i): Point => {
    const t = i / CURVE_STEPS, u = 1 - t;
    return [
      u * u * u * s[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * e[0],
      u * u * u * s[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * e[1],
    ];
  });
}

/** The line's points in the scene (unturned: elbows and curves are kept at angle 0). */
const scenePoints = (el: LinearElement): Point[] => el.points.map(([px, py]): Point => [el.x + px, el.y + py]);

/** An elbow's middle section (the one its bend moves), as its two ends in the scene, or null. */
function middleSection(el: LinearElement): [Point, Point] | null {
  if (el.route !== 'elbow' || el.points.length !== 4) return null;
  const pts = scenePoints(el);
  return [pts[1], pts[2]];
}

/** Where the yellow handle that moves an elbow's turn sits: the middle of its middle section; null for others. */
export function bendHandle(el: LinearElement): Point | null {
  const mid = middleSection(el);
  return mid ? [(mid[0][0] + mid[1][0]) / 2, (mid[0][1] + mid[1][1]) / 2] : null;
}

const BEND_MIN = 0.05, BEND_MAX = 0.95;

/** The share of the way (BEND_MIN..BEND_MAX) for an elbow's turn put where the pointer is (`p` in the scene). */
export function bendAt(el: LinearElement, p: Point): number {
  const mid = middleSection(el);
  if (!mid) return el.bend;
  const pts = scenePoints(el);
  const s = pts[0], e = pts[pts.length - 1];
  // An upright middle section moves side to side; a level one up and down.
  const upright = Math.abs(mid[0][0] - mid[1][0]) < Math.abs(mid[0][1] - mid[1][1]);
  const span = upright ? e[0] - s[0] : e[1] - s[1];
  if (span === 0) return el.bend;
  const share = ((upright ? p[0] : p[1]) - (upright ? s[0] : s[1])) / span;
  // Never right at an end: the first and last sections then always leave and enter their sides.
  return Math.min(BEND_MAX, Math.max(BEND_MIN, share));
}

/** Elbows turn round by at most this. */
const ELBOW_ROUND = 16;
const num = (v: number): string => String(Math.round(v * 100) / 100);
const dist = (a: Point, b: Point): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

/**
 * The line as an SVG path in the scene for those drawn as a path, or null for a plain line of points:
 * - a curve: through the midpoints of its points;
 * - round corners (an elbow, or a straight line with waypoints): each turn a curve of up to ELBOW_ROUND, at
 *   most half of each section beside it;
 * - smooth corners: from the start, each turn the pull of a curve on to the middle of the next section (the
 *   last on to the end) — one turn makes one curve from start to end, inside the corner.
 */
export function linePath(el: LinearElement): string | null {
  const pts = scenePoints(el);
  const n = pts.length;
  if (n < 3 || (el.route !== 'curve' && el.corners === 'sharp')) return null;
  const mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const parts = [`M ${num(pts[0][0])} ${num(pts[0][1])}`];
  if (el.route === 'curve') {
    for (let i = 1; i < n - 1; i++) {
      const m = mid(pts[i], pts[i + 1]);
      parts.push(`Q ${num(pts[i][0])} ${num(pts[i][1])} ${num(m[0])} ${num(m[1])}`);
    }
    parts.push(`L ${num(pts[n - 1][0])} ${num(pts[n - 1][1])}`);
    return parts.join(' ');
  }
  if (el.corners === 'smooth') {
    for (let i = 1; i < n - 1; i++) {
      const to = i === n - 2 ? pts[n - 1] : mid(pts[i], pts[i + 1]);
      parts.push(`Q ${num(pts[i][0])} ${num(pts[i][1])} ${num(to[0])} ${num(to[1])}`);
    }
    return parts.join(' ');
  }
  for (let i = 1; i < n - 1; i++) {
    const c = pts[i], prev = pts[i - 1], next = pts[i + 1];
    const r = Math.min(ELBOW_ROUND, dist(prev, c) / 2, dist(c, next) / 2);
    const toward = (to: Point): Point => { const d = dist(c, to); return d > 0 ? [c[0] + ((to[0] - c[0]) * r) / d, c[1] + ((to[1] - c[1]) * r) / d] : c; };
    const [f, t] = [toward(prev), toward(next)];
    parts.push(`L ${num(f[0])} ${num(f[1])}`, `Q ${num(c[0])} ${num(c[1])} ${num(t[0])} ${num(t[1])}`);
  }
  parts.push(`L ${num(pts[n - 1][0])} ${num(pts[n - 1][1])}`);
  return parts.join(' ');
}

/** Steps each smooth curve is cut into for clicks. */
const OUTLINE_STEPS = 12;

/**
 * The line as points in the scene (unturned) for clicks: a smooth line's curves cut into small steps, so a
 * click follows what is drawn; any other line its own points (round turns stay within a few units of them).
 */
export function lineOutline(el: LinearElement): Point[] {
  const pts = scenePoints(el);
  const n = pts.length;
  if (n < 3 || el.route === 'curve' || el.corners !== 'smooth') return pts;
  const mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const out: Point[] = [pts[0]];
  let from = pts[0];
  for (let i = 1; i < n - 1; i++) {
    const c = pts[i], to = i === n - 2 ? pts[n - 1] : mid(pts[i], pts[i + 1]);
    for (let k = 1; k <= OUTLINE_STEPS; k++) {
      const t = k / OUTLINE_STEPS, u = 1 - t;
      out.push([u * u * from[0] + 2 * u * t * c[0] + t * t * to[0], u * u * from[1] + 2 * u * t * c[1] + t * t * to[1]]);
    }
    from = to;
  }
  return out;
}

/**
 * The line given another route: made straight, only its two ends are kept (an elbow's turns would otherwise
 * stay as a bent straight line); an elbow or a curve is laid out from its ends when the elements next change.
 */
export function withRoute(el: LinearElement, route: LineRoute): LinearElement {
  if (route === el.route) return el;
  if (route !== 'straight' || el.points.length <= 2) return { ...el, route };
  const first = el.points[0], last = el.points[el.points.length - 1];
  return { ...el, route, points: [first, last], width: Math.abs(last[0] - first[0]), height: Math.abs(last[1] - first[1]) };
}
