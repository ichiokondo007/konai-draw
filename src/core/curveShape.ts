// Outlines as curves: a box shape made a freeshape whose outline is a curve (the same picture, its points free to
// move), the cloud drawn round a group of things, and the changes a person makes to a curve freeshape's points
// and handles. The curve itself is in bezier.ts; a line's shaped curve in route.ts and bindings.ts. Pure, no DOM.
import { KAPPA, cubicAt, curveFromPath, hasTip, smoothHandle, splitStretch, stretch, stretchCount, withHandleMoved, withoutPoint } from './bezier.ts';
import { blockArrowPoints } from './blockArrow.ts';
import { bounds } from './elements.ts';
import { settled } from './freeshapeForm.ts';
import { cornerRadiusOf } from './look.ts';
import { centerOf, normalizeAngle, rotatePoint } from './rotate.ts';
import { shapeParts } from './shapes.ts';
import type { Box, CurveHandle, DrawElement, Fill, FreeshapeElement, Point } from './types.ts';

import type { Curve } from './bezier.ts';

/** Points lying on each other (a pill's round ends meeting) made one, each keeping the handle that leaves the pair. */
function merged(curve: Curve): Curve {
  const points: Point[] = [], handles: (CurveHandle | null)[] = [];
  curve.points.forEach((p, i) => {
    const h = curve.handles[i];
    const last = points[points.length - 1];
    if (last && Math.abs(last[0] - p[0]) < 1e-6 && Math.abs(last[1] - p[1]) < 1e-6) {
      const was = handles[handles.length - 1];
      handles[handles.length - 1] = [was?.[0] ?? 0, was?.[1] ?? 0, h?.[2] ?? 0, h?.[3] ?? 0];
    } else { points.push(p); handles.push(h); }
  });
  return { points, handles: handles.map((h) => (h && h.every((v) => v === 0) ? null : h)) };
}

/** A rectangle with round corners of radius `r` (a quarter ellipse each), clockwise from its top side. */
function roundBox({ x, y, width: w, height: h }: Box, r: number): Curve {
  const k = KAPPA * r;
  return merged({
    points: [[x + r, y], [x + w - r, y], [x + w, y + r], [x + w, y + h - r], [x + w - r, y + h], [x + r, y + h], [x, y + h - r], [x, y + r]],
    handles: [[-k, 0, 0, 0], [0, 0, k, 0], [0, -k, 0, 0], [0, 0, 0, k], [k, 0, 0, 0], [0, 0, -k, 0], [0, k, 0, 0], [0, 0, 0, -k]],
  });
}

/** An ellipse filling the box: four points, clockwise from its top. */
function ellipseIn({ x, y, width: w, height: h }: Box): Curve {
  const kx = (KAPPA * w) / 2, ky = (KAPPA * h) / 2;
  return {
    points: [[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]],
    handles: [[-kx, 0, kx, 0], [0, -ky, 0, ky], [kx, 0, -kx, 0], [0, ky, 0, -ky]],
  };
}

const corners = (pts: readonly Point[]): Curve => ({ points: pts.map((p): Point => [p[0], p[1]]), handles: pts.map(() => null) });

/** The outline an element is drawn with, as a curve in the scene (unturned); null for what has no single outline. */
function outlineOf(el: DrawElement): Curve | null {
  const b = bounds(el);
  if (el.type === 'ellipse') return ellipseIn(b);
  if (el.type === 'diamond') return corners([[b.x + b.width / 2, b.y], [b.x + b.width, b.y + b.height / 2], [b.x + b.width / 2, b.y + b.height], [b.x, b.y + b.height / 2]]);
  if (el.type === 'blockArrow') { const pts = blockArrowPoints(el); return pts.length >= 3 ? corners(pts) : null; }
  if (el.type !== 'rectangle') return null;
  if (!el.shape) {
    const r = Math.min(cornerRadiusOf(el), b.width / 2, b.height / 2);
    return r > 0 ? roundBox(b, r) : corners([[b.x, b.y], [b.x + b.width, b.y], [b.x + b.width, b.y + b.height], [b.x, b.y + b.height]]);
  }
  if (el.shape === 'person') return null;
  if (el.shape === 'pill') return roundBox(b, Math.min(b.width, b.height) / 2);
  if (el.shape === 'cylinder') {
    // Its lid's far edge, its sides and its round bottom (the lid's near edge closes nothing and is left out).
    const r = Math.min(b.height * 0.12, 24), kx = (KAPPA * b.width) / 2, ky = KAPPA * r;
    const { x, y, width: w, height: h } = b;
    return {
      points: [[x, y + r], [x + w / 2, y], [x + w, y + r], [x + w, y + h - r], [x + w / 2, y + h], [x, y + h - r]],
      handles: [[0, 0, 0, -ky], [-kx, 0, kx, 0], [0, -ky, 0, 0], [0, 0, 0, ky], [kx, 0, -kx, 0], [0, ky, 0, 0]],
    };
  }
  // The rest are written as paths of lines and curves (see shapes.ts).
  return curveFromPath(shapeParts(el.shape, b, el.direction)[0].d);
}

/** Whether an element can be made a free curve in place (see toFreeCurve). */
export const canBeFreeCurve = (el: DrawElement): boolean => outlineOf(el) !== null;

/**
 * A box shape, an ellipse, a diamond or a block arrow as a freeshape whose outline is a curve, drawn where it
 * was and as it was: its id, key, groups, style, texts and fills stay (so do the lines tied to it), its points
 * are free to move. Null for what cannot be one (a person, whose outline is two figures; anything not a shape).
 */
export function toFreeCurve(el: DrawElement): FreeshapeElement | null {
  const curve = outlineOf(el);
  if (!curve || (el.type !== 'rectangle' && el.type !== 'ellipse' && el.type !== 'diamond' && el.type !== 'blockArrow')) return null;
  const { id, x: _x, y: _y, width: _w, height: _h, angle, seed, strokeColor, backgroundColor, fillStyle, strokeWidth, strokeStyle, roughness, rounded, opacity } = el;
  const [ox, oy] = curve.points[0];
  const made: FreeshapeElement = {
    id, type: 'freeshape', x: ox, y: oy, width: 0, height: 0, angle, seed, strokeColor, backgroundColor, fillStyle, strokeWidth, strokeStyle, roughness, rounded,
    ...(el.fillDensity === undefined ? {} : { fillDensity: el.fillDensity }), ...(el.fillAngle === undefined ? {} : { fillAngle: el.fillAngle }),
    opacity,
    points: curve.points.map(([px, py]): Point => [px - ox, py - oy]), form: 'curve', roundCorners: false, handles: curve.handles,
    ...(el.labels ? { labels: el.labels } : {}), ...(el.labelSize === undefined ? {} : { labelSize: el.labelSize }), ...(el.labelFont === undefined ? {} : { labelFont: el.labelFont }),
    ...(el.groupIds ? { groupIds: el.groupIds } : {}), ...(el.key === undefined ? {} : { key: el.key }),
  };
  const sized = { ...made, ...sizeOf(made) };
  // A turned shape turns round its box's centre; the curve's box may be another (a cloud's), so it is moved to be seen where it was.
  const turn = normalizeAngle(angle);
  const [c0, c1] = [centerOf(el), centerOf(sized)];
  const [dx, dy] = turn ? ((): Point => { const d: Point = [c1[0] - c0[0], c1[1] - c0[1]]; const r = rotatePoint(d, [0, 0], turn); return [r[0] - d[0], r[1] - d[1]]; })() : [0, 0];
  const placed = { ...sized, x: sized.x + dx, y: sized.y + dy };
  // Its fills are shares of its box: of the new box now.
  const was = bounds(el), now = bounds(sized);
  const fills = el.fills?.length && now.width > 0 && now.height > 0
    ? el.fills.map((f): Fill => ({ ...f, rings: f.rings.map((ring) => ring.map(([rx, ry]): Point => [(was.x + rx * was.width - now.x) / now.width, (was.y + ry * was.height - now.y) / now.height])) }))
    : undefined;
  return fills ? { ...placed, fills } : placed;
}

const sizeOf = (el: FreeshapeElement): { width: number; height: number } => { const b = bounds(el); return { width: b.width, height: b.height }; };

/** Room between the things a cloud is drawn round and the cloud's inner edge. */
export const CLOUD_PADDING = 28;
/** The room a cloud takes round the box it is drawn round, its bumps included (they reach a little under this far). */
export const CLOUD_ROOM = 80;
/** About how long one bump of a cloud is along its edge. */
const CLOUD_BUMP = 96;

/**
 * A cloud round a box: bumps all the way round, each a curve bulging out between two points that lie on a round-
 * cornered box `pad` out from the given one, so everything in the box is inside the cloud. The bumps are a
 * little uneven, the same for the same box (no chance in it).
 */
export function cloudAround(box: Box, pad: number = CLOUD_PADDING): Curve {
  const x = box.x - pad, y = box.y - pad, w = box.width + 2 * pad, h = box.height + 2 * pad;
  const r = Math.min(48, w / 3, h / 3);
  // The round-cornered box as a way to walk: four sides and four quarter turns, clockwise from the top side's start.
  const sides: { len: number; at: (s: number) => Point }[] = [];
  const side = (ax: number, ay: number, bx: number, by: number) => { const len = Math.hypot(bx - ax, by - ay); sides.push({ len, at: (s) => [ax + ((bx - ax) * s) / (len || 1), ay + ((by - ay) * s) / (len || 1)] }); };
  const turn = (cx: number, cy: number, from: number) => sides.push({ len: (Math.PI / 2) * r, at: (s) => { const a = from + s / r; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; } });
  side(x + r, y, x + w - r, y); turn(x + w - r, y + r, -Math.PI / 2);
  side(x + w, y + r, x + w, y + h - r); turn(x + w - r, y + h - r, 0);
  side(x + w - r, y + h, x + r, y + h); turn(x + r, y + h - r, Math.PI / 2);
  side(x, y + h - r, x, y + r); turn(x + r, y + r, Math.PI);
  const whole = sides.reduce((t, s) => t + s.len, 0);
  const count = Math.max(6, Math.round(whole / CLOUD_BUMP));
  // Bumps of four sizes in turn, scaled to go round exactly once.
  const sizes = [1, 1.3, 0.85, 1.15];
  const weights = Array.from({ length: count }, (_, i) => sizes[i % sizes.length]);
  const total = weights.reduce((t, v) => t + v, 0);
  const walk = (dist: number): Point => {
    let rest = ((dist % whole) + whole) % whole;
    for (const s of sides) { if (rest <= s.len) return s.at(rest); rest -= s.len; }
    return sides[0].at(0);
  };
  const points: Point[] = [];
  let run = 0;
  for (const v of weights) { points.push(walk(run)); run += (v / total) * whole; }
  const cx = x + w / 2, cy = y + h / 2;
  // Each stretch bulges away from the middle: both its handles lean out, a little along the stretch.
  const handles: [number, number, number, number][] = points.map(() => [0, 0, 0, 0]);
  points.forEach((a, i) => {
    const j = (i + 1) % count, b = points[j];
    const vx = b[0] - a[0], vy = b[1] - a[1], len = Math.hypot(vx, vy) || 1;
    let nx = vy / len, ny = -vx / len;
    const mx = (a[0] + b[0]) / 2 - cx, my = (a[1] + b[1]) / 2 - cy;
    if (nx * mx + ny * my < 0) { nx = -nx; ny = -ny; }
    const out = len * 0.55;
    handles[i][2] = vx * 0.1 + nx * out; handles[i][3] = vy * 0.1 + ny * out;
    handles[j][0] = -vx * 0.1 + nx * out; handles[j][1] = -vy * 0.1 + ny * out;
  });
  return { points, handles };
}

/**
 * The box a cloud was drawn round, when the freeshape is such a cloud still as it was made (not reshaped, resized
 * or turned since): the same cloud comes out for that box again. Null for any other outline.
 */
export function cloudRoomOf(el: FreeshapeElement): Box | null {
  if (el.form !== 'curve' || !el.handles || normalizeAngle(el.angle)) return null;
  const xs = el.points.map((p) => el.x + p[0]), ys = el.points.map((p) => el.y + p[1]);
  const room = { x: Math.min(...xs) + CLOUD_PADDING, y: Math.min(...ys) + CLOUD_PADDING, width: Math.max(...xs) - Math.min(...xs) - 2 * CLOUD_PADDING, height: Math.max(...ys) - Math.min(...ys) - 2 * CLOUD_PADDING };
  if (room.width <= 0 || room.height <= 0) return null;
  const made = cloudAround(room);
  if (made.points.length !== el.points.length) return null;
  const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
  const same = made.points.every(([x, y], i) => near(x, xs[i]) && near(y, ys[i]) && (el.handles?.[i] ?? []).length === 4 && made.handles[i]?.every((v, k) => near(v, el.handles?.[i]?.[k] ?? NaN)));
  return same ? room : null;
}

/** The freeshape with this curve (in the scene) as its outline: its form 'curve', its box the curve's. */
export function withOutline(el: FreeshapeElement, curve: Curve): FreeshapeElement {
  const [ox, oy] = curve.points[0];
  const { handPoints: _hand, ...bare } = el;
  const made: FreeshapeElement = { ...bare, x: ox, y: oy, form: 'curve', points: curve.points.map(([x, y]): Point => [x - ox, y - oy]), handles: [...curve.handles] };
  return { ...made, ...sizeOf(made) };
}

// ---- A curve freeshape's points, changed by hand ----

/** A scene point where the freeshape is drawn (turned with it), and back. */
const drawn = (el: FreeshapeElement, p: Point): Point => { const a = normalizeAngle(el.angle); return a ? rotatePoint(p, centerOf(el), a) : p; };
const undrawn = (el: FreeshapeElement, p: Point): Point => { const a = normalizeAngle(el.angle); return a ? rotatePoint(p, centerOf(el), -a) : p; };

/** The freeshape with these points (relative to its x, y) and handles: based on its first point, sized, seen where it was. */
function withCurve(el: FreeshapeElement, points: readonly Point[], handles: (CurveHandle | null)[]): FreeshapeElement {
  const [ox, oy] = points[0];
  return settled(el, { ...el, x: el.x + ox, y: el.y + oy, points: points.map(([px, py]): Point => [px - ox, py - oy]), handles });
}

const isCurve = (el: FreeshapeElement): boolean => el.form === 'curve';
const handlesOf = (el: FreeshapeElement): (CurveHandle | null)[] => el.points.map((_, i) => el.handles?.[i] ?? null);

/** One dot of a curve freeshape: a point of its outline, or (virtual) a stretch's middle where one can be added. */
export type OutlineDot = { point: Point; index: number; virtual: boolean };

/**
 * A curve freeshape's dots where they are drawn: each point, and faint the middle of each stretch at least
 * `minGap` long (`virtual`: dragging it adds a point at `index`). None for the other forms.
 */
export function outlineDots(el: FreeshapeElement, minGap: number): OutlineDot[] {
  if (!isCurve(el)) return [];
  const pts = el.points.map(([px, py]): Point => [el.x + px, el.y + py]);
  const out: OutlineDot[] = [];
  for (let i = 0; i < stretchCount(pts, true); i++) {
    const s = stretch(pts, el.handles, i);
    out.push({ point: drawn(el, s[0]), index: i, virtual: false });
    if (Math.hypot(s[3][0] - s[0][0], s[3][1] - s[0][1]) >= minGap) out.push({ point: drawn(el, cubicAt(s, 0.5)), index: i + 1, virtual: true });
  }
  return out;
}

/** The curve freeshape with a point put in before `index` (on the stretch that ends there), then put at `p` (where it is drawn) when given. */
export function insertOutlinePoint(el: FreeshapeElement, index: number, p: Point | null): FreeshapeElement {
  if (!isCurve(el) || index < 1 || index > el.points.length) return el;
  const cut = splitStretch(el.points, handlesOf(el), index - 1, 0.5);
  if (p) { const [lx, ly] = undrawn(el, p); cut.points[index] = [lx - el.x, ly - el.y]; }
  return withCurve(el, cut.points, cut.handles);
}

/** The curve freeshape with its point `index` put at `p` (where it is drawn). */
export function moveOutlinePoint(el: FreeshapeElement, index: number, p: Point): FreeshapeElement {
  if (!isCurve(el) || !el.points[index]) return el;
  const [lx, ly] = undrawn(el, p);
  const points = el.points.map((q, i): Point => (i === index ? [lx - el.x, ly - el.y] : q));
  return withCurve(el, points, handlesOf(el));
}

/** The curve freeshape without its point `index`; one with three points keeps them (it needs an inside). */
export function removeOutlinePoint(el: FreeshapeElement, index: number): FreeshapeElement {
  if (!isCurve(el) || !el.points[index] || el.points.length <= 3) return el;
  const less = withoutPoint(el.points, handlesOf(el), index);
  return withCurve(el, less.points, less.handles);
}

/** One handle dot of a curve freeshape's point: its tip and its point (where they are drawn), and which side. */
export type OutlineHandleDot = { tip: Point; from: Point; index: number; which: 'in' | 'out' };

/** The handle dots of a curve freeshape's point `index`. */
export function outlineHandleDots(el: FreeshapeElement, index: number): OutlineHandleDot[] {
  const h = isCurve(el) ? el.handles?.[index] : null;
  const p = el.points[index];
  if (!h || !p) return [];
  const from: Point = [el.x + p[0], el.y + p[1]];
  const dot = (which: 'in' | 'out', dx: number, dy: number): OutlineHandleDot => ({ tip: drawn(el, [from[0] + dx, from[1] + dy]), from: drawn(el, from), index, which });
  return [...(hasTip(h, 'in') ? [dot('in', h[0], h[1])] : []), ...(hasTip(h, 'out') ? [dot('out', h[2], h[3])] : [])];
}

/** The curve freeshape with one handle's tip of point `index` put at `p` (where it is drawn); `mirror`: the other side turns with it. */
export function moveOutlineHandle(el: FreeshapeElement, index: number, which: 'in' | 'out', p: Point, mirror: boolean): FreeshapeElement {
  const at = el.points[index];
  if (!isCurve(el) || !at) return el;
  const [lx, ly] = undrawn(el, p);
  return withCurve(el, el.points, withHandleMoved(handlesOf(el), index, which, [lx - el.x - at[0], ly - el.y - at[1]], mirror));
}

/** The curve freeshape with point `index` made a corner when it is smooth, or smooth when it is a corner. */
export function toggleOutlinePoint(el: FreeshapeElement, index: number): FreeshapeElement {
  if (!isCurve(el) || !el.points[index]) return el;
  const n = el.points.length;
  const handles = handlesOf(el);
  handles[index] = handles[index] ? null : smoothHandle(el.points[(index + n - 1) % n], el.points[index], el.points[(index + 1) % n]);
  return withCurve(el, el.points, handles);
}
