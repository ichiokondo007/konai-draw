// A line's or arrow's route: straight, elbow (level and upright sections, turning twice at right angles) or
// curve (an S). An elbow or a curve is worked out from its two ends — the box of the shape an end is bound to,
// or the end's point — and, for an elbow, where along the way it turns (`bend`). Its points are always the
// route as drawn, so clicks, boxes and exports use them as for any line. Pure, no DOM.
import { isArrowheadSize } from './arrowheads.ts';
import { cubicFromSamples, curvePath, smoothHandles } from './bezier.ts';
import { bounds, drawnPoints } from './elements.ts';
import type { ArrowheadSize, Box, LineCorners, LineRoute, LinearElement, Point, Side } from './types.ts';

export const SIDES: readonly Side[] = ['top', 'right', 'bottom', 'left'];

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

/** The next line's and arrow's route, corners and arrowhead size; kept apart from the other next styles and saved. */
export type LineStyle = Pick<LinearElement, 'route' | 'corners'> & { arrowheadSize: ArrowheadSize };
export const DEFAULT_LINE_STYLE: Readonly<LineStyle> = Object.freeze({ route: 'straight', corners: 'sharp', arrowheadSize: 'medium' });

/** The next line style from saved or pasted fields: missing or unknown ones are the fallback's. */
export function readLineStyle(raw: unknown, fallback: Readonly<LineStyle> = DEFAULT_LINE_STYLE): LineStyle {
  const r: Readonly<Record<string, unknown>> = raw && typeof raw === 'object' ? { ...raw } : {};
  return {
    route: isLineRoute(r.route) ? r.route : fallback.route, corners: cornersIn(r) ?? fallback.corners,
    arrowheadSize: isArrowheadSize(r.arrowheadSize) ? r.arrowheadSize : fallback.arrowheadSize,
  };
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

/**
 * One end of a route: the box of the shape it is bound to, or (box null) just its point. An end connected to a
 * side of its shape has that `side` and its `port`: where on the side it sits, already `gap` out. `inset`: how far
 * in from the middle of each side of the box the shape's outline is (a triangle's, a turned box's), for an end
 * that names no side; left out when the outline is at the box.
 */
export type RouteEnd = { point: Point; box: Box | null; side?: Side; port?: Point; inset?: Readonly<Record<Side, number>> };

/** How far a route runs straight out of a side before it may turn back past it. */
export const STUB = 20;

const isUpright = (side: Side): boolean => side === 'top' || side === 'bottom';
/** The way out of a side, as a unit step. */
export const outward = (side: Side): Point => (side === 'top' ? [0, -1] : side === 'bottom' ? [0, 1] : side === 'left' ? [-1, 0] : [1, 0]);

/**
 * The side an end with none faces the other end from, running the same way (upright or level) as the other's
 * side; and where it leaves: that side's middle `gap` out, or a free end's point.
 */
function facing(end: RouteEnd, other: Point, upright: boolean, gap: number): { side: Side; port: Point } {
  const b = boxOf(end), c = centre(b);
  const side: Side = upright ? (other[1] < c[1] ? 'top' : 'bottom') : (other[0] < c[0] ? 'left' : 'right');
  if (!end.box) return { side, port: end.point };
  const [ox, oy] = outward(side);
  return { side, port: [c[0] + ox * (b.width / 2 + gap), c[1] + oy * (b.height / 2 + gap)] };
}

/** Where an end leaving by the middle of its box's `side` (at `port`) really starts: brought in onto the shape's outline. */
function onOutline(end: RouteEnd, side: Side, port: Point): Point {
  const by = end.box && !end.side ? end.inset?.[side] ?? 0 : 0;
  const [ox, oy] = outward(side);
  return by ? [port[0] - ox * by, port[1] - oy * by] : port;
}

/** An elbow with its first and last sections drawn on to where its ends really are (see onOutline): the way between stays. */
const reaching = (from: Point, pts: Point[], to: Point): Point[] => (from === pts[0] && to === pts[pts.length - 1] ? tidy(pts) : tidy([from, ...pts, to], 1e-9));

/** Swap x and y: an upright route is worked out as a level one. */
const swap = ([x, y]: Point): Point => [y, x];
const swapSide = (side: Side): Side => (side === 'top' ? 'left' : side === 'bottom' ? 'right' : side === 'left' ? 'top' : 'bottom');
const swapBox = (b: Box): Box => ({ x: b.y, y: b.x, width: b.height, height: b.width });

/**
 * An elbow between two ends that each leave a given side, both level (left or right). Facing each other: out,
 * turn at `bend` of the way, across, in. Leaving the same way: round the far one. Facing away: a short stub out
 * of each, then across between the boxes (or past both).
 */
function levelElbow(s: Point, sSide: Side, sBox: Box, e: Point, eSide: Side, eBox: Box, bend: number, stub: number): Point[] {
  const sd = outward(sSide)[0], ed = outward(eSide)[0];
  if (sd === -ed && (e[0] - s[0]) * sd > 0) {
    const x = s[0] + bend * (e[0] - s[0]);
    return tidy([s, [x, s[1]], [x, e[1]], e]);
  }
  if (sd === ed) {
    const x = sd > 0 ? Math.max(s[0], e[0]) + stub : Math.min(s[0], e[0]) - stub;
    return tidy([s, [x, s[1]], [x, e[1]], e]);
  }
  const s1: Point = [s[0] + sd * stub, s[1]], e1: Point = [e[0] + ed * stub, e[1]];
  // Between the boxes up and down when they stand apart that way, else past both.
  const gapTop = Math.min(sBox.y + sBox.height, eBox.y + eBox.height), gapBottom = Math.max(sBox.y, eBox.y);
  const y = gapBottom > gapTop ? (gapTop + gapBottom) / 2 : Math.max(sBox.y + sBox.height, eBox.y + eBox.height) + stub;
  return tidy([s, s1, [s1[0], y], [e1[0], y], e1, e]);
}

/** An elbow that leaves one way (level or upright) and comes in the other: one turn, or stubs when it would turn back. */
function crossElbow(s: Point, sSide: Side, e: Point, eSide: Side, stub: number): Point[] {
  const [sx, sy] = outward(sSide), [ex, ey] = outward(eSide);
  const corner: Point = isUpright(sSide) ? [s[0], e[1]] : [e[0], s[1]];
  const ahead = (corner[0] - s[0]) * sx + (corner[1] - s[1]) * sy >= 0 && (corner[0] - e[0]) * ex + (corner[1] - e[1]) * ey >= 0;
  if (ahead) return tidy([s, corner, e]);
  const s1: Point = [s[0] + sx * stub, s[1] + sy * stub], e1: Point = [e[0] + ex * stub, e[1] + ey * stub];
  const mid: Point = isUpright(sSide) ? [e1[0], s1[1]] : [s1[0], e1[1]];
  return tidy([s, s1, mid, e1, e]);
}

/** The route between two ends of which at least one leaves a given side (see routePoints). */
function sidedRoute(route: 'elbow' | 'curve', start: RouteEnd, end: RouteEnd, bend: number, gap: number, stub: number): Point[] {
  const known = start.side ?? end.side;
  const upright = known ? isUpright(known) : false;
  const a = start.side && start.port ? { side: start.side, port: start.port } : facing(start, end.port ?? centre(boxOf(end)), upright, gap);
  const b = end.side && end.port ? { side: end.side, port: end.port } : facing(end, a.port, upright, gap);
  const from = onOutline(start, a.side, a.port), to = onOutline(end, b.side, b.port);
  if (route === 'curve') {
    const reach = Math.max(stub, Math.hypot(to[0] - from[0], to[1] - from[1]) / 2);
    const [ax, ay] = outward(a.side), [bx, by] = outward(b.side);
    return bezier(from, [from[0] + ax * reach, from[1] + ay * reach], [to[0] + bx * reach, to[1] + by * reach], to);
  }
  if (isUpright(a.side) !== isUpright(b.side)) return reaching(from, crossElbow(a.port, a.side, b.port, b.side, stub), to);
  if (!isUpright(a.side)) return reaching(from, levelElbow(a.port, a.side, boxOf(start), b.port, b.side, boxOf(end), bend, stub), to);
  return reaching(from, levelElbow(swap(a.port), swapSide(a.side), swapBox(boxOf(start)), swap(b.port), swapSide(b.side), swapBox(boxOf(end)), bend, stub).map(swap), to);
}

/** A cubic Bézier from s to e with handles c1, c2, as CURVE_STEPS + 1 points. */
function bezier(s: Point, c1: Point, c2: Point, e: Point): Point[] {
  return Array.from({ length: CURVE_STEPS + 1 }, (_, i): Point => {
    const t = i / CURVE_STEPS, u = 1 - t;
    return [
      u * u * u * s[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * e[0],
      u * u * u * s[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * e[1],
    ];
  });
}

/** The points of a curve: its two ends and this many steps between. */
const CURVE_STEPS = 24;

const boxOf = (end: RouteEnd): Box => end.box ?? { x: end.point[0], y: end.point[1], width: 0, height: 0 };
const centre = (b: Box): Point => [b.x + b.width / 2, b.y + b.height / 2];

/**
 * The points with each repeat of its neighbour and each point in line with both neighbours left out. `slack`: how far
 * out of line still counts as in line (a turned shape's middle is off by a rounding).
 */
function tidy(points: readonly Point[], slack = 0): Point[] {
  const level = (p: number, q: number): boolean => Math.abs(p - q) <= slack;
  const same = (a: Point, b: Point) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
  const out: Point[] = [];
  for (const p of points) if (!out.length || !same(out[out.length - 1], p)) out.push(p);
  for (let i = out.length - 2; i >= 1; i--) {
    const [a, b, c] = [out[i - 1], out[i], out[i + 1]];
    if ((level(a[0], b[0]) && level(b[0], c[0])) || (level(a[1], b[1]) && level(b[1], c[1]))) out.splice(i, 1);
  }
  return out;
}

/** Whether a route between two boxes runs level (see routePoints). */
function runsLevel(a: Box, b: Box): boolean {
  const ca = centre(a), cb = centre(b);
  const dx = cb[0] - ca[0], dy = cb[1] - ca[1];
  const gx = Math.abs(dx) - (a.width + b.width) / 2, gy = Math.abs(dy) - (a.height + b.height) / 2;
  return gx > 0 || gy > 0 ? gx >= gy : Math.abs(dx) >= Math.abs(dy);
}

/** The sides a route between two boxes leaves the first by and enters the second by, when neither end names one. */
export function facingSides(a: Box, b: Box): [Side, Side] {
  const ca = centre(a), cb = centre(b);
  if (runsLevel(a, b)) return cb[0] - ca[0] >= 0 ? ['right', 'left'] : ['left', 'right'];
  return cb[1] - ca[1] >= 0 ? ['bottom', 'top'] : ['top', 'bottom'];
}

/**
 * The route between two ends. Level when the boxes stand further apart side to side than up and down (by the
 * gap between them; when they overlap both ways, by their centres), else upright. A bound end leaves from the
 * middle of its box's side that faces the other end, `gap` out; a free end leaves from its point. Where the shape's
 * outline lies further in than its box (`inset`) the way is the same, and its end runs on in to the outline.
 * Elbow: out level (or upright), turn at `bend` of the way, across, turn, in. Curve: an S with the same ends,
 * leaving and entering along the same directions, as CURVE_STEPS + 1 points. `way`, when given, says which
 * way it runs instead (a line that came loose keeps the way it ran). `stub`: how far it goes straight out first.
 */
export function routePoints(route: 'elbow' | 'curve', start: RouteEnd, end: RouteEnd, bend: number, gap: number, way: Way | null = null, stub = STUB): Point[] {
  // An end connected to a given side leaves from it (see sidedRoute).
  if (start.side || end.side) return sidedRoute(route, start, end, bend, gap, stub);
  const a = boxOf(start), b = boxOf(end);
  const ca = centre(a), cb = centre(b);
  const dx = cb[0] - ca[0], dy = cb[1] - ca[1];
  const level = way ? way === 'level' : runsLevel(a, b);
  const sx = dx >= 0 ? 1 : -1, sy = dy >= 0 ? 1 : -1;
  // Where each end leaves: the facing side's middle, `gap` out; a free end, its point.
  const port = (end: RouteEnd, bx: Box, out: number): Point => {
    if (!end.box) return end.point;
    const c = centre(bx);
    return level ? [c[0] + out * (bx.width / 2 + gap), c[1]] : [c[0], c[1] + out * (bx.height / 2 + gap)];
  };
  const s = port(start, a, level ? sx : sy), e = port(end, b, level ? -sx : -sy);
  const from = onOutline(start, level ? (sx > 0 ? 'right' : 'left') : sy > 0 ? 'bottom' : 'top', s);
  const to = onOutline(end, level ? (sx > 0 ? 'left' : 'right') : sy > 0 ? 'top' : 'bottom', e);
  if (route === 'elbow') {
    if (level) {
      const x = s[0] + bend * (e[0] - s[0]);
      return reaching(from, [s, [x, s[1]], [x, e[1]], e], to);
    }
    const y = s[1] + bend * (e[1] - s[1]);
    return reaching(from, [s, [s[0], y], [e[0], y], e], to);
  }
  // The curve's two handles reach half the way along the direction it leaves and enters.
  const reach = level ? Math.abs(to[0] - from[0]) / 2 : Math.abs(to[1] - from[1]) / 2;
  const c1: Point = level ? [from[0] + sx * reach, from[1]] : [from[0], from[1] + sy * reach];
  const c2: Point = level ? [to[0] - sx * reach, to[1]] : [to[0], to[1] - sy * reach];
  return bezier(from, c1, c2, to);
}

/**
 * A curve shaped by hand: its points are the points it runs through, each with its handles (see bezier.ts). It
 * keeps that shape — only its tied ends follow their shapes, as a straight line's do — where a curve without
 * handles is worked out again from its ends.
 */
export const isShaped = (el: LinearElement): boolean => el.route === 'curve' && !!el.handles;

/** A route worked out from the line's ends (an elbow, or a curve not shaped by hand): its points are not the user's. */
export const isLaidOut = (el: LinearElement): boolean => el.route === 'elbow' || (el.route === 'curve' && !el.handles);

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

/**
 * The share of the way (BEND_MIN..BEND_MAX) for an elbow's turn put where the pointer is (`p` in the scene). `way`:
 * where the middle section is at a share of 0 and of 1 (see bendWay in bindings.ts); the line's ends when left out.
 */
export function bendAt(el: LinearElement, p: Point, way: readonly [number, number] | null = null): number {
  // Never right at an end: the first and last sections then always leave and enter their sides.
  return Math.min(BEND_MAX, Math.max(BEND_MIN, turnShare(el, p, way)));
}

/** The share of the way (0..1) at which the elbow's middle section goes through `p` (see bendAt). */
export function turnShare(el: LinearElement, p: Point, way: readonly [number, number] | null): number {
  const mid = middleSection(el);
  if (!mid) return el.bend;
  const pts = scenePoints(el);
  const s = pts[0], e = pts[pts.length - 1];
  // An upright middle section moves side to side; a level one up and down.
  const upright = Math.abs(mid[0][0] - mid[1][0]) < Math.abs(mid[0][1] - mid[1][1]);
  const [from, to] = way ?? (upright ? [s[0], e[0]] : [s[1], e[1]]);
  if (to === from) return el.bend;
  const share = ((upright ? p[0] : p[1]) - from) / (to - from);
  return Math.min(1, Math.max(0, share));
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
  // A curve shaped by hand: a cubic from point to point through their handles.
  if (isShaped(el)) return curvePath(el.points, el.handles, false, el.x, el.y);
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
    const r = Math.min(ELBOW_ROUND * (el.pxScale ?? 1), dist(prev, c) / 2, dist(c, next) / 2);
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
  if (isShaped(el)) return drawnPoints(el).map(([px, py]): Point => [el.x + px, el.y + py]);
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
 * The line with its label at its middle again: where it was put (`labelAt`: of a released Mermaid diagram) was right
 * for the way the line ran then. For whatever gives a line another way or other ends; a box that moves with it does not.
 */
export function labelInMiddle(el: LinearElement): LinearElement {
  if (el.labelAt === undefined) return el;
  const { labelAt: _at, ...rest } = el;
  return rest;
}

/**
 * The line given another route: made straight, only its two ends are kept (an elbow's turns would otherwise
 * stay as a bent straight line); an elbow or a curve is laid out from its ends when the elements next change.
 * Between a straight line with waypoints and a curve the points stay: the curve runs smoothly through the
 * waypoints (shaped), and a shaped curve made straight keeps its points as waypoints.
 */
export function withRoute(line: LinearElement, route: LineRoute): LinearElement {
  if (route === line.route) return line;
  const el = labelInMiddle(line);
  const { handles: _handles, ...bare } = el;
  const sized = (line: LinearElement): LinearElement => { const b = bounds(line); return { ...line, width: b.width, height: b.height }; };
  if (isShaped(el)) {
    if (route === 'straight') return sized({ ...bare, route });
    return { ...bare, route };
  }
  if (route === 'curve' && el.route === 'straight' && el.points.length > 2) return sized({ ...el, route, handles: smoothHandles(el.points, false) });
  if (route !== 'straight' || el.points.length <= 2) return { ...el, route };
  const first = el.points[0], last = el.points[el.points.length - 1];
  return { ...el, route, points: [first, last], width: Math.abs(last[0] - first[0]), height: Math.abs(last[1] - first[1]) };
}

/** A shaped curve made automatic again: its two ends alone, laid out from them when the elements next change. Any line's label at its middle. */
export function unshaped(line: LinearElement): LinearElement {
  const el = labelInMiddle(line);
  if (!isShaped(el)) return el;
  const { handles: _handles, ...bare } = el;
  const first = el.points[0], last = el.points[el.points.length - 1];
  return { ...bare, points: [first, last], width: Math.abs(last[0] - first[0]), height: Math.abs(last[1] - first[1]) };
}

/**
 * A curve worked out from its ends as one shaped by hand, looking the same: its two ends, with the handles the
 * automatic curve was drawn with (found again from its points). Any other line as it is.
 */
export function shaped(el: LinearElement): LinearElement {
  if (el.route !== 'curve' || el.handles) return el;
  const n = el.points.length;
  const a = el.points[0], b = el.points[n - 1];
  const tips = cubicFromSamples(el.points);
  // (A curve not yet laid out — two points — leaves and enters a third of the way along.)
  const c1: Point = tips ? tips[0] : [a[0] + (b[0] - a[0]) / 3, a[1] + (b[1] - a[1]) / 3];
  const c2: Point = tips ? tips[1] : [b[0] + (a[0] - b[0]) / 3, b[1] + (a[1] - b[1]) / 3];
  return { ...el, points: [a, b], handles: [[0, 0, c1[0] - a[0], c1[1] - a[1]], [c2[0] - b[0], c2[1] - b[1], 0, 0]] };
}
