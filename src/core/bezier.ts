// Curves shaped by their points: each point may carry two handles (where the curve comes in from and goes out
// to, as offsets from the point), and the stretch between two points is a cubic Bézier through their handles'
// tips — or straight when neither has one. A line's shaped curve is open; a freeshape's curve is closed (its last
// point joins its first). Everything here takes points in any one frame and handles as offsets, and knows no
// element. Pure, no DOM. See docs/superpowers/specs/2026-12-22-bezier-design.md.
import type { CurveHandle, Point } from './types.ts';

export type Handles = readonly (CurveHandle | null)[];

/** Steps each curved stretch is cut into where a curve is needed as points (clicks, boxes, labels, arrowheads). */
export const CURVE_FLAT_STEPS = 16;
/** A smooth point's handles reach this share of the way to the neighbouring point. */
const REACH = 1 / 3;

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Handles as a file may hold them: as many as the points, each null or four finite numbers; else none. */
export function readHandles(raw: unknown, count: number): (CurveHandle | null)[] | undefined {
  if (!Array.isArray(raw) || raw.length !== count) return undefined;
  const list: readonly unknown[] = raw;
  const out: (CurveHandle | null)[] = [];
  for (const h of list) {
    if (h === null) { out.push(null); continue; }
    if (!Array.isArray(h) || h.length !== 4) return undefined;
    const [a, b, c, d]: readonly unknown[] = h;
    if (!finite(a) || !finite(b) || !finite(c) || !finite(d)) return undefined;
    out.push([a, b, c, d]);
  }
  return out;
}

const inTip = (p: Point, h: CurveHandle | null | undefined): Point => (h ? [p[0] + h[0], p[1] + h[1]] : p);
const outTip = (p: Point, h: CurveHandle | null | undefined): Point => (h ? [p[0] + h[2], p[1] + h[3]] : p);
const same = (a: Point, b: Point): boolean => a[0] === b[0] && a[1] === b[1];

/** How many stretches the curve has: one fewer than its points when open, as many when closed. */
export const stretchCount = (points: readonly Point[], closed: boolean): number => (closed ? points.length : points.length - 1);

/** The stretch from point `i` to the next (round to the first when closed): its two ends and the two handle tips between. */
export function stretch(points: readonly Point[], handles: Handles | undefined, i: number): [Point, Point, Point, Point] {
  const n = points.length, j = (i + 1) % n;
  const a = points[i], b = points[j];
  return [a, outTip(a, handles?.[i]), inTip(b, handles?.[j]), b];
}

/** A stretch whose handle tips lie on its ends: straight. */
const isStraight = ([a, c1, c2, b]: readonly [Point, Point, Point, Point]): boolean => same(a, c1) && same(b, c2);

/** The point at `t` (0..1) of a cubic. */
export function cubicAt([a, c1, c2, b]: readonly [Point, Point, Point, Point], t: number): Point {
  const u = 1 - t;
  return [
    u * u * u * a[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * b[0],
    u * u * u * a[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * b[1],
  ];
}

/**
 * The curve as points: each curved stretch cut into `steps`, a straight one its end only. Open: from the first
 * point to the last. Closed: round to just before the first again (a polygon).
 */
export function flattenCurve(points: readonly Point[], handles: Handles | undefined, closed: boolean, steps: number = CURVE_FLAT_STEPS): Point[] {
  const n = points.length;
  if (!n) return [];
  const out: Point[] = [points[0]];
  for (let i = 0; i < stretchCount(points, closed); i++) {
    const s = stretch(points, handles, i);
    if (isStraight(s)) out.push(s[3]);
    else for (let k = 1; k <= steps; k++) out.push(cubicAt(s, k / steps));
  }
  if (closed && out.length > 1) out.pop();
  return out;
}

const num = (v: number): string => String(Math.round(v * 100) / 100);

/** The curve as an SVG path (absolute), the points moved by (dx, dy); closed with Z. */
export function curvePath(points: readonly Point[], handles: Handles | undefined, closed: boolean, dx = 0, dy = 0): string {
  const at = (p: Point): string => `${num(p[0] + dx)} ${num(p[1] + dy)}`;
  const parts = [`M ${at(points[0])}`];
  for (let i = 0; i < stretchCount(points, closed); i++) {
    const s = stretch(points, handles, i);
    parts.push(isStraight(s) ? `L ${at(s[3])}` : `C ${at(s[1])} ${at(s[2])} ${at(s[3])}`);
  }
  return closed ? `${parts.join(' ')} Z` : parts.join(' ');
}

/** A smooth point's handles between its neighbours: along the way from one to the other, a third of the way to each. */
export function smoothHandle(prev: Point | null, p: Point, next: Point | null): CurveHandle | null {
  if (!prev && !next) return null;
  // An open curve's end: one handle, a third of the way to its only neighbour.
  if (!prev && next) return [0, 0, (next[0] - p[0]) * REACH, (next[1] - p[1]) * REACH];
  if (prev && !next) return [(prev[0] - p[0]) * REACH, (prev[1] - p[1]) * REACH, 0, 0];
  if (!prev || !next) return null;
  const dx = next[0] - prev[0], dy = next[1] - prev[1];
  const len = Math.hypot(dx, dy);
  if (!(len > 0)) return null;
  const a = Math.hypot(p[0] - prev[0], p[1] - prev[1]) * REACH, b = Math.hypot(next[0] - p[0], next[1] - p[1]) * REACH;
  return [(-dx / len) * a, (-dy / len) * a, (dx / len) * b, (dy / len) * b];
}

/**
 * Smooth handles for every point, so the curve runs through them all without a corner. An open curve's ends have
 * none: it leaves its first point towards the next one's handle, as a line drawn by hand starts.
 */
export function smoothHandles(points: readonly Point[], closed: boolean): (CurveHandle | null)[] {
  const n = points.length;
  return points.map((p, i) => {
    if (!closed && (i === 0 || i === n - 1)) return null;
    return smoothHandle(points[(i + n - 1) % n], p, points[(i + 1) % n]);
  });
}

export type Curve = { points: Point[]; handles: (CurveHandle | null)[] };
const filled = (points: readonly Point[], handles: Handles | undefined): (CurveHandle | null)[] => points.map((_, i) => handles?.[i] ?? null);

/**
 * The curve with a point put in on stretch `i` at `t`, its shape kept: the stretch is cut in two there (de
 * Casteljau) and the new point takes the handles that keep both halves as they were. On a straight stretch the
 * new point is smooth along it, so pulling it bends the line rather than breaking it.
 */
export function splitStretch(points: readonly Point[], handles: Handles | undefined, i: number, t: number): Curve {
  const n = points.length, j = (i + 1) % n;
  const s = stretch(points, handles, i);
  const hs = filled(points, handles);
  const pts = [...points];
  let p: Point, h: CurveHandle;
  if (isStraight(s)) {
    const [a, , , b] = s;
    p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    h = [(a[0] - p[0]) * REACH, (a[1] - p[1]) * REACH, (b[0] - p[0]) * REACH, (b[1] - p[1]) * REACH];
  } else {
    const mix = (a: Point, b: Point): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const [a, c1, c2, b] = s;
    const ab = mix(a, c1), bc = mix(c1, c2), cd = mix(c2, b), abc = mix(ab, bc), bcd = mix(bc, cd);
    p = mix(abc, bcd);
    h = [abc[0] - p[0], abc[1] - p[1], bcd[0] - p[0], bcd[1] - p[1]];
    const hi = hs[i] ?? [0, 0, 0, 0], hj = hs[j] ?? [0, 0, 0, 0];
    hs[i] = [hi[0], hi[1], ab[0] - a[0], ab[1] - a[1]];
    hs[j] = [cd[0] - b[0], cd[1] - b[1], hj[2], hj[3]];
  }
  pts.splice(i + 1, 0, p);
  hs.splice(i + 1, 0, h);
  return { points: pts, handles: hs };
}

/** The curve without point `i`. */
export function withoutPoint(points: readonly Point[], handles: Handles | undefined, i: number): Curve {
  return { points: points.filter((_, k) => k !== i), handles: filled(points, handles).filter((_, k) => k !== i) };
}

/**
 * The handles with one tip of point `i` put at `offset` from it. `mirror`: the other handle turns to stay in
 * line with it, keeping its own length (the point stays smooth); else it stays (the point gets a corner).
 */
export function withHandleMoved(handles: Handles, i: number, which: 'in' | 'out', offset: Point, mirror: boolean): (CurveHandle | null)[] {
  const out = [...handles];
  const h = out[i] ?? [0, 0, 0, 0];
  const [ox, oy] = offset;
  const len = Math.hypot(ox, oy);
  let other: Point = which === 'in' ? [h[2], h[3]] : [h[0], h[1]];
  const otherLen = Math.hypot(other[0], other[1]);
  if (mirror && len > 0 && otherLen > 0) other = [(-ox / len) * otherLen, (-oy / len) * otherLen];
  out[i] = which === 'in' ? [ox, oy, other[0], other[1]] : [other[0], other[1], ox, oy];
  return out;
}

/** The handles scaled with their points (a resize). */
export function scaledHandles(handles: Handles, sx: number, sy: number): (CurveHandle | null)[] {
  return handles.map((h) => (h ? [h[0] * sx, h[1] * sy, h[2] * sx, h[3] * sy] : null));
}

/** The handles turned by `angle` (a turn folded into the points). */
export function turnedHandles(handles: Handles, angle: number): (CurveHandle | null)[] {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  return handles.map((h) => (h ? [h[0] * cos - h[1] * sin, h[0] * sin + h[1] * cos, h[2] * cos - h[3] * sin, h[2] * sin + h[3] * cos] : null));
}

/** Whether a handle has a tip away from its point on that side. */
export const hasTip = (h: CurveHandle | null | undefined, which: 'in' | 'out'): boolean => !!h && (which === 'in' ? h[0] !== 0 || h[1] !== 0 : h[2] !== 0 || h[3] !== 0);

/**
 * The cubic's two handle tips, from points cut evenly along it (the first and the last its ends): the automatic
 * curve keeps only such points, and this gives its handles back so it can be shaped.
 */
export function cubicFromSamples(samples: readonly Point[]): [Point, Point] | null {
  const n = samples.length - 1;
  if (n < 3) return null;
  const i = Math.round(n / 3), j = Math.round((2 * n) / 3);
  const t1 = i / n, t2 = j / n;
  const a = samples[0], b = samples[n];
  // B(t) − (1−t)³a − t³b = 3(1−t)²t·c1 + 3(1−t)t²·c2, at two places: two unknowns per axis.
  const k = (t: number): [number, number] => [3 * (1 - t) * (1 - t) * t, 3 * (1 - t) * t * t];
  const [p1, q1] = k(t1), [p2, q2] = k(t2);
  const det = p1 * q2 - p2 * q1;
  if (Math.abs(det) < 1e-12) return null;
  const rest = (s: Point, t: number, axis: 0 | 1): number => s[axis] - (1 - t) ** 3 * a[axis] - t ** 3 * b[axis];
  const solve = (axis: 0 | 1): [number, number] => {
    const r1 = rest(samples[i], t1, axis), r2 = rest(samples[j], t2, axis);
    return [(r1 * q2 - r2 * q1) / det, (p1 * r2 - p2 * r1) / det];
  };
  const [c1x, c2x] = solve(0), [c1y, c2y] = solve(1);
  return [[c1x, c1y], [c2x, c2y]];
}

/**
 * A closed outline given as an SVG path of M, L, C, Q and Z (absolute, one figure — as shapes.ts writes them) as
 * points and handles. Null when the path has anything else.
 */
export function curveFromPath(d: string): Curve | null {
  const tokens = d.match(/[MLCQZ]|-?\d*\.?\d+(?:e-?\d+)?/gi);
  if (!tokens) return null;
  const pts: Point[] = [], hs: [number, number, number, number][] = [];
  let k = 0;
  const read = (): Point | null => {
    const x = Number(tokens[k]), y = Number(tokens[k + 1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    k += 2;
    return [x, y];
  };
  const add = (p: Point) => { pts.push(p); hs.push([0, 0, 0, 0]); };
  while (k < tokens.length) {
    const cmd = tokens[k++];
    if (cmd === 'Z' || cmd === 'z') break;
    const last = pts[pts.length - 1];
    if (cmd === 'M') {
      if (pts.length) return null;
      const p = read();
      if (!p) return null;
      add(p);
    } else if (cmd === 'L') {
      const p = read();
      if (!p || !last) return null;
      add(p);
    } else if (cmd === 'C' || cmd === 'Q') {
      const c1 = read(), c2 = cmd === 'C' ? read() : c1, p = read();
      if (!c1 || !c2 || !p || !last) return null;
      // A quadratic as a cubic: its handle tips two thirds of the way to its one control point.
      const t1: Point = cmd === 'C' ? c1 : [last[0] + (2 / 3) * (c1[0] - last[0]), last[1] + (2 / 3) * (c1[1] - last[1])];
      const t2: Point = cmd === 'C' ? c2 : [p[0] + (2 / 3) * (c1[0] - p[0]), p[1] + (2 / 3) * (c1[1] - p[1])];
      const h = hs[hs.length - 1];
      h[2] = t1[0] - last[0]; h[3] = t1[1] - last[1];
      add(p);
      const hp = hs[hs.length - 1];
      hp[0] = t2[0] - p[0]; hp[1] = t2[1] - p[1];
    } else return null;
  }
  // An end on the start again is the start: its incoming handle goes to it.
  if (pts.length > 1 && Math.abs(pts[0][0] - pts[pts.length - 1][0]) < 1e-6 && Math.abs(pts[0][1] - pts[pts.length - 1][1]) < 1e-6) {
    const end = hs.pop();
    pts.pop();
    if (end) { hs[0][0] = end[0]; hs[0][1] = end[1]; }
  }
  if (pts.length < 3) return null;
  return { points: pts, handles: hs.map((h) => (h.every((v) => v === 0) ? null : h)) };
}

/** A quarter of an ellipse as a cubic: its handles reach this share of the radius. */
export const KAPPA = 0.5522847498;
