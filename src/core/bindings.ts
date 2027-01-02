// Connectors: line and arrow ends bound to shapes — or to another line (a wire on a shared rail). Pure, no DOM.
// Only the line or arrow knows what it is bound to (`startBinding` / `endBinding`); what it is bound to carries
// nothing (but a shape's connection points, see ports.ts).
import { hasTip, smoothHandle, splitStretch, stretch, cubicAt, stretchCount, turnedHandles, withHandleMoved, withoutPoint } from './bezier.ts';
import { arrowheadLength, dotRadius } from './arrowheads.ts';
import { bounds, drawnPoints, hasPoints } from './elements.ts';
import { cornerRadiusOf } from './look.ts';
import { distToPolyline, insidePolygon } from './hit.ts';
import { centerOf, normalizeAngle, outerBounds, rotatePoint } from './rotate.ts';
import { canHoldPorts, portPlace, portPlaces } from './ports.ts';
import { SIDES, STUB, bendHandle, facingSides, isLaidOut, isShaped, labelInMiddle, lineOutline, outward, routePoints, shaped, turnShare, wayOf } from './route.ts';
import { boxShapeOf, directionOf, shapeOutline } from './shapes.ts';
import type { RouteEnd } from './route.ts';
import type { BlockArrowElement, Binding, Box, CurveHandle, DrawElement, FreeshapeElement, ImageElement, LinearElement, MermaidElement, NoteElement, Point, Port, TableElement, ShapeElement, Side } from './types.ts';

/** Scene units between a bound end and its shape's outline. */
export const BIND_GAP = 4;
/** Scene units outside a shape's outline where an end still binds to it (at zoom 1). */
export const BIND_TOLERANCE = 8;
/**
 * Targets whose shorter side is at most this bind wherever an end is dropped inside them (icons, flowchart
 * boxes). Bigger ones (screenshots, zone frames) bind only near their outline, so arrows can point into them.
 */
export const SMALL_TARGET = 160;

/** What an end can be bound to. A block arrow, a freeshape and a Mermaid diagram bind on their boxes, like a rectangle. */
export type BindableElement = ShapeElement | BlockArrowElement | FreeshapeElement | ImageElement | NoteElement | TableElement | MermaidElement;

/** A bound end that moved less than this is left where it is, so the element stays the same object. */
const SAME = 1e-6;
/** Stands in for a zero half-size, as hit.ts does. */
const TINY = 1e-6;

export function isBindable(el: DrawElement): el is BindableElement {
  return el.type === 'rectangle' || el.type === 'diamond' || el.type === 'ellipse' || el.type === 'blockArrow' || el.type === 'brace' || el.type === 'freeshape' || el.type === 'image' || el.type === 'note' || el.type === 'table' || el.type === 'mermaid';
}

export function isLinear(el: DrawElement): el is LinearElement {
  return el.type === 'line' || el.type === 'arrow';
}

/** The point turned back into the element's own (unrotated) frame. */
function unturn(el: DrawElement, p: Point): Point {
  const angle = normalizeAngle(el.angle);
  return angle ? rotatePoint(p, centerOf(el), -angle) : p;
}

/** A rectangle drawn as another shape (see shapes.ts): its outline in its own (unturned) frame; null for anything else. */
function outlineOf(el: BindableElement): Point[] | null {
  const shape = boxShapeOf(el);
  return shape ? shapeOutline(shape, bounds(el), directionOf(el)) : null;
}

/**
 * How many times (dx, dy) it is from `c` to the outline along that way: the nearest crossing of the ray with
 * the polygon. 0 when there is none (no direction).
 */
function rayReach(outline: readonly Point[], c: Point, dx: number, dy: number): number {
  let best = 0;
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i], q = outline[(i + 1) % outline.length];
    const ex = q[0] - p[0], ey = q[1] - p[1];
    const cross = dx * ey - dy * ex;
    if (Math.abs(cross) < 1e-12) continue;
    // c + s (dx, dy) = p + u (q - p)
    const s = ((p[0] - c[0]) * ey - (p[1] - c[1]) * ex) / cross, u = ((p[0] - c[0]) * dy - (p[1] - c[1]) * dx) / cross;
    if (s > 0 && u >= -1e-9 && u <= 1 + 1e-9 && (best === 0 || s < best)) best = s;
  }
  return best;
}

/**
 * How far out (dx, dy) from the centre is, in the shape's own frame: below 1 inside, 1 on the outline.
 * Each outline is a scaled unit shape, so the outline along the ray through (dx, dy) is at (dx, dy) / gauge.
 */
function gauge(el: BindableElement, dx: number, dy: number): number {
  const b = bounds(el);
  const outline = outlineOf(el);
  if (outline) {
    // The share of the way from the centre along (dx, dy) at which the outline is met: 1 over it.
    const reach = rayReach(outline, [b.x + b.width / 2, b.y + b.height / 2], dx, dy);
    return reach > 0 ? 1 / reach : 0;
  }
  const u = Math.abs(dx) / (b.width / 2 || TINY), v = Math.abs(dy) / (b.height / 2 || TINY);
  if (el.type === 'diamond') return u + v;
  if (el.type === 'ellipse') return Math.hypot(u, v);
  return Math.max(u, v); // rectangle, block arrow and freeshape (their boxes), image, note, table, Mermaid diagram
}

/**
 * The point is within `tolerance` of the outline, inside or out. A small target (shorter side up to
 * SMALL_TARGET) also counts anywhere inside, even a transparent one.
 */
function isNear(el: BindableElement, point: Point, tolerance: number): boolean {
  const [x, y] = unturn(el, point);
  const b = bounds(el);
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  const dx = x - cx, dy = y - cy;
  const g = gauge(el, dx, dy);
  if (g <= 1) {
    if (Math.min(b.width, b.height) <= SMALL_TARGET) return true;
    return insideDistance(el, b, x, y, dx, dy, g) <= tolerance;
  }
  const outline = outlineOf(el);
  if (outline) return distToPolyline(x, y, outline, true) <= tolerance;
  if (el.type === 'diamond') {
    const pts: Point[] = [[cx, b.y], [b.x + b.width, cy], [cx, b.y + b.height], [b.x, cy]];
    return distToPolyline(x, y, pts, true) <= tolerance;
  }
  // Along the ray from the centre, like hitTest does.
  if (el.type === 'ellipse') return Math.hypot(dx, dy) * (1 - 1 / g) <= tolerance;
  return Math.hypot(Math.max(Math.abs(dx) - b.width / 2, 0), Math.max(Math.abs(dy) - b.height / 2, 0)) <= tolerance;
}

/** How far a point inside the shape is from its outline. */
function insideDistance(el: BindableElement, b: Box, x: number, y: number, dx: number, dy: number, g: number): number {
  const outline = outlineOf(el);
  if (outline) return distToPolyline(x, y, outline, true);
  if (el.type === 'diamond') {
    const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
    const pts: Point[] = [[cx, b.y], [b.x + b.width, cy], [cx, b.y + b.height], [b.x, cy]];
    return distToPolyline(x, y, pts, true);
  }
  // Along the ray from the centre, as outside.
  if (el.type === 'ellipse') return g === 0 ? Math.min(b.width, b.height) / 2 : Math.hypot(dx, dy) * (1 / g - 1);
  return Math.min(b.width / 2 - Math.abs(dx), b.height / 2 - Math.abs(dy));
}

function area(el: BindableElement): number {
  const { width, height } = bounds(el);
  if (el.type === 'diamond') return (width * height) / 2;
  if (el.type === 'ellipse') return (Math.PI * width * height) / 4;
  return width * height;
}

/**
 * The shape an end dropped at `point` binds to: one it is inside of or within `tolerance` of the outline.
 * Of several, the smallest (a device inside a big frame gets the arrow, not the frame); on a tie, the top one.
 */
export function bindableAt(elements: readonly DrawElement[], point: Point, tolerance: number): BindableElement | null {
  let best: BindableElement | null = null;
  let bestArea = Infinity;
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i];
    if (!isBindable(el) || !isNear(el, point, tolerance)) continue;
    const a = area(el);
    if (a < bestArea) {
      best = el;
      bestArea = a;
    }
  }
  return best;
}

/**
 * Where the line from `toward` to the target's centre crosses the target's outline, moved `gap` further out
 * along that line; the target's angle is taken into account. Null when `toward` is inside the target.
 */
export function edgePoint(target: BindableElement, toward: Point, gap: number): Point | null {
  const c = centerOf(target);
  const [lx, ly] = unturn(target, toward);
  const dx = lx - c[0], dy = ly - c[1];
  const g = gauge(target, dx, dy);
  if (!(g >= 1)) return null;
  const s = 1 / g + gap / Math.hypot(dx, dy);
  const p: Point = [c[0] + dx * s, c[1] + dy * s];
  const angle = normalizeAngle(target.angle);
  return angle ? rotatePoint(p, c, angle) : p;
}

/**
 * Where an end connected to `side` of the target sits: `at` along that side (0..1, left to right or top to
 * bottom in the shape's own frame), on its outline (an ellipse's or diamond's curve, else its box), `gap` out;
 * turned with the shape.
 */
export function sidePoint(target: BindableElement, side: Side, at: number, gap: number): Point {
  const b = bounds(target);
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2, rx = b.width / 2, ry = b.height / 2;
  const upright = side === 'top' || side === 'bottom';
  const sign = side === 'top' || side === 'left' ? -1 : 1;
  // How far out from the middle the outline is, across the side, at this place along it (t from −1 to 1).
  // On a rectangle whose corners' radius is written, a place stays on the straight part of the side.
  const inset = target.type === 'rectangle' && !target.shape && target.cornerRadius !== undefined ? cornerRadiusOf(target) / ((upright ? b.width : b.height) || 1) : 0;
  const t = 2 * Math.min(1 - inset, Math.max(inset, at)) - 1;
  const outline = outlineOf(target);
  if (outline) {
    // A shape with an outline of its own: where the line across the side at this place leaves the outline.
    const along = upright ? cx + t * rx : cy + t * ry;
    const far = outlineAcross(outline, upright, along, sign);
    if (far !== null) {
      const q: Point = upright ? [along, far + sign * gap] : [far + sign * gap, along];
      const turn = normalizeAngle(target.angle);
      return turn ? rotatePoint(q, [cx, cy], turn) : q;
    }
  }
  const reach = target.type === 'ellipse' ? Math.sqrt(Math.max(0, 1 - t * t)) : target.type === 'diamond' ? 1 - Math.abs(t) : 1;
  const p: Point = upright
    ? [cx + t * rx, cy + sign * (ry * reach + gap)]
    : [cx + sign * (rx * reach + gap), cy + t * ry];
  const angle = normalizeAngle(target.angle);
  return angle ? rotatePoint(p, [cx, cy], angle) : p;
}

/**
 * The outermost place (toward `sign`: -1 up or left, 1 down or right) where an upright line at x = `along` (or,
 * not `upright`, a level line at y = `along`) crosses the outline; null when it misses it.
 */
function outlineAcross(outline: readonly Point[], upright: boolean, along: number, sign: number): number | null {
  let best: number | null = null;
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i], q = outline[(i + 1) % outline.length];
    const [a0, a1] = upright ? [p[0], q[0]] : [p[1], q[1]];
    const [b0, b1] = upright ? [p[1], q[1]] : [p[0], q[0]];
    if ((along < Math.min(a0, a1) - 1e-9) || (along > Math.max(a0, a1) + 1e-9)) continue;
    // An edge running along the line: both its ends are crossings.
    const hits = Math.abs(a1 - a0) < 1e-12 ? [b0, b1] : [b0 + ((along - a0) / (a1 - a0)) * (b1 - b0)];
    for (const h of hits) if (best === null || (h - best) * sign > 0) best = h;
  }
  return best;
}

const ENDS: readonly End[] = ['start', 'end'];

/** The side a shape's own `side` faces on screen, its angle taken to the nearest quarter turn (clockwise). */
export function turnedSide(side: Side, angle: number): Side {
  const order: readonly Side[] = ['top', 'right', 'bottom', 'left'];
  const quarters = Math.round(normalizeAngle(angle) / (Math.PI / 2));
  return order[(order.indexOf(side) + quarters) % 4];
}

/**
 * Where a binding puts its end when it names a place on its shape: its port's side and share of it, or its own
 * side with its `at` (else `share`, else the middle). Null when it names none (the end goes where the line meets
 * the outline). An end on a port touches the outline; any other stands `gap` off it.
 */
function placeOf(target: BindableElement, b: Binding, share: number | undefined): { side: Side; at: number; port: boolean } | null {
  if (b.row !== undefined) {
    const at = rowShare(target, b.row);
    if (at !== null) return { side: b.side === 'left' ? 'left' : 'right', at, port: false };
  }
  if (b.port !== undefined && canHoldPorts(target)) {
    const p = portPlace(target.ports, b.port);
    if (p) return { ...p, port: true };
  }
  return b.side ? { side: b.side, at: b.at ?? share ?? 0.5, port: false } : null;
}

/** How far down a table's side the middle of its row `row` is (0..1); null for no table, or a row it has not. */
export function rowShare(target: DrawElement, row: number): number | null {
  if (target.type !== 'table' || !Number.isInteger(row) || row < 0 || row >= target.rowHeights.length || !(target.height > 0)) return null;
  return (target.rowHeights.slice(0, row).reduce((a, b) => a + b, 0) + target.rowHeights[row] / 2) / target.height;
}

/** The row of a table a point is on, by its left or right edge (within `tolerance` of it, at a row's height); null elsewhere. */
export function rowAt(target: DrawElement, point: Point, tolerance: number): { side: 'left' | 'right'; row: number } | null {
  if (target.type !== 'table') return null;
  const [x, y] = unturn(target, point);
  if (y < target.y || y > target.y + target.height) return null;
  const side = Math.abs(x - target.x) <= tolerance ? 'left' : Math.abs(x - (target.x + target.width)) <= tolerance ? 'right' : null;
  if (!side) return null;
  let top = target.y;
  for (let row = 0; row < target.rowHeights.length; row++) {
    if (y <= top + target.rowHeights[row]) return { side, row };
    top += target.rowHeights[row];
  }
  return { side, row: target.rowHeights.length - 1 };
}

/**
 * The ends on rows of the table `tableId` after a row was put in before row `at` (`delta` 1) or row `at` was taken
 * out (`delta` -1): those on later rows follow; one on the row taken out stays on the table as a whole.
 * Unchanged elements are the same objects (the same list when nothing changed).
 */
export function shiftRows(elements: readonly DrawElement[], tableId: string, at: number, delta: 1 | -1): readonly DrawElement[] {
  const moved = (b: Binding | null | undefined): Binding | null | undefined => {
    if (!b || b.elementId !== tableId || b.row === undefined) return b;
    if (delta > 0) return b.row >= at ? { ...b, row: b.row + 1 } : b;
    if (b.row === at) return { elementId: b.elementId, ...(b.side ? { side: b.side } : {}) };
    return b.row > at ? { ...b, row: b.row - 1 } : b;
  };
  let changed = false;
  const out = elements.map((el) => {
    if (!isLinear(el)) return el;
    const start = moved(el.startBinding), end = moved(el.endBinding);
    if (start === el.startBinding && end === el.endBinding) return el;
    changed = true;
    return { ...el, startBinding: start ?? null, endBinding: end ?? null };
  });
  return changed ? out : elements;
}

/** Where an anchor of the shape is drawn: that share of its box, turned with the shape. */
export function anchorPoint(target: BindableElement, anchor: Point): Point {
  const b = bounds(target);
  const p: Point = [b.x + anchor[0] * b.width, b.y + anchor[1] * b.height];
  const angle = normalizeAngle(target.angle);
  return angle ? rotatePoint(p, centerOf(target), angle) : p;
}

/**
 * The anchor a point is on the shape: its shares of the shape's box, when the point is in the box or within
 * `tolerance` of it (then brought onto its edge); null when it is further away.
 */
export function anchorAt(target: BindableElement, point: Point, tolerance: number): Point | null {
  const [x, y] = unturn(target, point);
  const b = bounds(target);
  if (!(b.width > 0) || !(b.height > 0)) return null;
  if (x < b.x - tolerance || x > b.x + b.width + tolerance || y < b.y - tolerance || y > b.y + b.height + tolerance) return null;
  const share = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
  return [share((x - b.x) / b.width), share((y - b.y) / b.height)];
}

/** The shape an anchor put at `point` would be on: the smallest whose box holds the point (see anchorAt); the inside of a big one too. */
export function anchorTargetAt(elements: readonly DrawElement[], point: Point, tolerance: number): BindableElement | null {
  let best: BindableElement | null = null, bestArea = Infinity;
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i];
    if (!isBindable(el) || !anchorAt(el, point, tolerance)) continue;
    const a = area(el);
    if (a < bestArea) { best = el; bestArea = a; }
  }
  return best;
}

/** The side of the shape an anchor lies on (within BIND_TOLERANCE of that edge of its box) and its share of it; null for one inside. */
function anchorEdge(target: BindableElement, anchor: Point): { side: Side; at: number } | null {
  const b = bounds(target);
  const gaps: [Side, number, number][] = [
    ['top', anchor[1] * b.height, anchor[0]], ['bottom', (1 - anchor[1]) * b.height, anchor[0]],
    ['left', anchor[0] * b.width, anchor[1]], ['right', (1 - anchor[0]) * b.width, anchor[1]],
  ];
  const [side, gap, at] = gaps.reduce((p, q) => (q[1] < p[1] ? q : p));
  return gap <= BIND_TOLERANCE ? { side, at } : null;
}

/**
 * Where a binding that names a place puts its end, and (for a route, and for the sharing of a side) the side it
 * is on: its anchor's point (the side when the anchor lies on an edge), its port's, or its side's. Null when it
 * names none.
 */
function spotOf(target: BindableElement, b: Binding, share: number | undefined, gap: number): { point: Point; side?: Side; at?: number } | null {
  if (b.anchor) return { point: anchorPoint(target, b.anchor), ...anchorEdge(target, b.anchor) };
  const at = placeOf(target, b, share);
  return at ? { point: sidePoint(target, at.side, at.at, at.port ? 0 : gap), side: at.side, at: at.at } : null;
}

/** Where the port `id` of the shape is drawn: on its outline (`gap` out), turned with the shape; null when it has no such port. */
export function portPoint(target: BindableElement, id: string, gap: number): Point | null {
  const p = canHoldPorts(target) ? portPlace(target.ports, id) : null;
  return p ? sidePoint(target, p.side, p.at, gap) : null;
}

/** Each port of the shape with where it is on the outline in the shape's own (unturned) frame: for drawing it, turned with the shape. */
export function portDots(el: BindableElement): { port: Port; side: Side; point: Point }[] {
  if (!canHoldPorts(el) || !el.ports?.length) return [];
  const flat = normalizeAngle(el.angle) ? { ...el, angle: 0 } : el;
  return portPlaces(el.ports).map((p) => ({ port: p.port, side: p.side, point: sidePoint(flat, p.side, p.at, 0) }));
}

/**
 * The port of the shape drawn within `tolerance` of `point` (the nearest of them), or null: the one an end let
 * go there is tied to.
 */
export function portAt(el: BindableElement, point: Point, tolerance: number): Port | null {
  const [x, y] = unturn(el, point);
  let best: Port | null = null, bestDist = tolerance;
  for (const d of portDots(el)) {
    const dist = Math.hypot(d.point[0] - x, d.point[1] - y);
    if (dist <= bestDist) { best = d.port; bestDist = dist; }
  }
  return best;
}

/**
 * The side of the shape and the share of the way along it that is nearest `point`, when the point is within
 * `tolerance` of the outline there; null when it is further (deep inside, or away). A place within `tolerance`
 * of a side's middle is the middle. For an end let go near an outline, which then keeps that place.
 */
export function placeOnOutline(target: BindableElement, point: Point, tolerance: number): { side: Side; at: number } | null {
  const [x, y] = unturn(target, point);
  const b = bounds(target);
  let best: { side: Side; at: number } | null = null, bestDist = Infinity;
  for (const side of SIDES) {
    const upright = side === 'top' || side === 'bottom';
    const length = upright ? b.width : b.height;
    if (!(length > 0)) continue;
    let at = Math.min(1, Math.max(0, upright ? (x - b.x) / length : (y - b.y) / length));
    if (Math.abs(at - 0.5) * length <= tolerance) at = 0.5;
    at = Math.round(at * 1000) / 1000;
    const p = sidePoint(target, side, at, 0);
    const d = Math.hypot(p[0] - point[0], p[1] - point[1]);
    if (d < bestDist) { best = { side, at }; bestDist = d; }
  }
  return best && bestDist <= tolerance + 1e-9 ? best : null;
}

/**
 * Where a line leaves the shape: the point of its outline on the way from `from` (inside it) to `toward`
 * (outside it), `gap` further on. Null when `from` is not inside or `toward` is not outside.
 */
function exitPoint(target: BindableElement, from: Point, toward: Point, gap: number): Point | null {
  const c = centerOf(target);
  const f = unturn(target, from), t = unturn(target, toward);
  const inside = (p: Point): boolean => gauge(target, p[0] - c[0], p[1] - c[1]) <= 1;
  const length = Math.hypot(t[0] - f[0], t[1] - f[1]);
  if (!(length > 0) || !inside(f) || inside(t)) return null;
  let lo = 0, hi = 1;
  for (let i = 0; i < 48; i++) {
    const mid = (lo + hi) / 2;
    if (inside([f[0] + (t[0] - f[0]) * mid, f[1] + (t[1] - f[1]) * mid])) lo = mid; else hi = mid;
  }
  const s = lo + gap / length;
  const p: Point = [f[0] + (t[0] - f[0]) * s, f[1] + (t[1] - f[1]) * s];
  const angle = normalizeAngle(target.angle);
  return angle ? rotatePoint(p, c, angle) : p;
}

/** The drawn way of a line that others are tied to, where it is drawn (its angle folded in). */
function drawnPath(el: LinearElement): Point[] {
  const pts = lineOutline(el);
  const angle = normalizeAngle(el.angle);
  if (!angle) return pts;
  const c = centerOf(el);
  return pts.map((p) => rotatePoint(p, c, angle));
}

/** The point of the way `pts` nearest `p`, the share of the way's length it is at, and the stretch it is on. */
function nearestOnPath(pts: readonly Point[], p: Point): { point: Point; at: number; from: Point; to: Point } {
  let best = { point: pts[0], at: 0, from: pts[0], to: pts[Math.min(1, pts.length - 1)] }, bestDist = Infinity, run = 0;
  const lengths = pts.slice(1).map((q, i) => Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]));
  const total = lengths.reduce((t, l) => t + l, 0);
  for (let i = 0; i < lengths.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const t = lengths[i] > 0 ? Math.min(1, Math.max(0, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (lengths[i] * lengths[i]))) : 0;
    const q: Point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (d < bestDist - 1e-9) {
      bestDist = d;
      best = { point: q, at: total > 0 ? (run + lengths[i] * t) / total : 0, from: a, to: b };
    }
    run += lengths[i];
  }
  return best;
}

/** The point at share `at` (0..1) of the way `pts`, and the stretch it is on. */
function pointOnPath(pts: readonly Point[], at: number): { point: Point; from: Point; to: Point } {
  const lengths = pts.slice(1).map((q, i) => Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]));
  let rest = lengths.reduce((t, l) => t + l, 0) * Math.min(1, Math.max(0, at));
  for (let i = 0; i < lengths.length; i++) {
    if (rest <= lengths[i] || i === lengths.length - 1) {
      const t = lengths[i] > 0 ? Math.min(1, rest / lengths[i]) : 0;
      const a = pts[i], b = pts[i + 1];
      return { point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], from: a, to: b };
    }
    rest -= lengths[i];
  }
  return { point: pts[0], from: pts[0], to: pts[0] };
}

/** The share of the way along `line` (0..1) of its point nearest `p`: where an end let go at `p` is tied. */
export function shareOnLine(line: LinearElement, p: Point): number {
  return Math.round(nearestOnPath(drawnPath(line), p).at * 1000) / 1000;
}

/**
 * Where an end tied to `line` sits: at the binding's share of the way along it, or (none given) at the point of
 * it nearest `anchor` — and the side of the line that faces the anchor there, when the line runs level or
 * upright at that point (an elbow then comes straight onto it).
 */
function onLine(line: LinearElement, b: Binding, anchor: Point): { point: Point; side?: Side } {
  const path = drawnPath(line);
  const hit = b.at === undefined ? nearestOnPath(path, anchor) : pointOnPath(path, b.at);
  const dx = Math.abs(hit.to[0] - hit.from[0]), dy = Math.abs(hit.to[1] - hit.from[1]);
  const [x, y] = hit.point;
  if (dx > 0 && dy <= dx * 0.05) return { point: hit.point, side: anchor[1] < y ? 'top' : 'bottom' };
  if (dy > 0 && dx <= dy * 0.05) return { point: hit.point, side: anchor[0] < x ? 'left' : 'right' };
  return { point: hit.point };
}

/** Whether tying line `lineId` to line `targetId` would close a ring: the target is the line itself, or hangs (through any lines) on it. */
export function wouldLoop(elements: readonly DrawElement[], lineId: string, targetId: string): boolean {
  const lines = new Map<string, LinearElement>();
  for (const el of elements) if (isLinear(el)) lines.set(el.id, el);
  const seen = new Set<string>();
  const hangsOn = (id: string): boolean => {
    if (id === lineId) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    const l = lines.get(id);
    return !!l && [l.startBinding, l.endBinding].some((b) => !!b && lines.has(b.elementId) && hangsOn(b.elementId));
  };
  return hangsOn(targetId);
}

/**
 * The line or arrow an end let go at `point` would be tied to: the nearest one within `tolerance` of the point
 * (and its own half width); never the line `self` whose end it is, nor a line that hangs on it.
 */
export function lineTargetAt(elements: readonly DrawElement[], point: Point, tolerance: number, self: string | null): LinearElement | null {
  let best: LinearElement | null = null, bestDist = Infinity;
  for (const el of elements) {
    if (!isLinear(el) || el.id === self || el.points.length < 2) continue;
    const d = distToPolyline(point[0], point[1], drawnPath(el), false) - el.strokeWidth / 2;
    if (d > tolerance || d >= bestDist) continue;
    if (self !== null && wouldLoop(elements, self, el.id)) continue;
    best = el;
    bestDist = d;
  }
  return best;
}

/** The dot drawn where a line's end is tied to another line: where, how big, and the line it belongs to. */
export interface JointDot { point: Point; radius: number; line: LinearElement }

/**
 * The joints of lines on lines, to be drawn as dots: each end tied to a line, but an end with an arrowhead (it
 * points at the line) and an end at the very end of the line it is tied to (a corner, not a branch).
 */
export function jointDots(elements: readonly DrawElement[]): JointDot[] {
  const lines = new Map<string, LinearElement>();
  for (const el of elements) if (isLinear(el)) lines.set(el.id, el);
  const out: JointDot[] = [];
  for (const el of lines.values()) {
    const pts = endPoints(el);
    ENDS.forEach((end, i) => {
      const b = end === 'start' ? el.startBinding : el.endBinding;
      const target = b ? lines.get(b.elementId) : undefined;
      if (!target || (end === 'start' ? el.startArrowhead : el.endArrowhead)) return;
      const [first, last] = endPoints(target);
      if ([first, last].some((p) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]) < 1)) return;
      out.push({ point: pts[i], radius: Math.max(3, el.strokeWidth * 1.6), line: el });
    });
  }
  return out;
}

/**
 * What the lines' ends share out among them, per line: the share of its side each end without a place of its
 * own takes (`start`, `end`), the side an elbow or curve that names none is given when it shares one
 * (`startSide`, `endSide`), and how far a straight line stands aside from the middle when several join the same
 * two shapes (`shift`).
 */
type Shared = { start?: number; end?: number; startSide?: Side; endSide?: Side; shift?: Point };
type Places = Map<string, Shared>;

/** Lines side by side between the same two shapes stand this far apart. */
const PAIR_GAP = 12;

/**
 * The shares of a side for `count` ends that have no place of their own, in their order, clear of the `fixed`
 * places on it (ports with a line, ends with an `at`): evenly ((i + 1) / (n + 1)) when nothing is fixed; else
 * each stretch between fixed places (and the side's ends) shares out evenly the ends whose even share falls in it.
 */
function spread(count: number, fixed: readonly number[]): number[] {
  const even = Array.from({ length: count }, (_, i) => (i + 1) / (count + 1));
  if (!fixed.length) return even;
  const cuts = [...new Set([0, ...fixed, 1])].sort((p, q) => p - q);
  const stretch = even.map((s) => {
    let k = 0;
    while (k < cuts.length - 2 && cuts[k + 1] <= s) k++;
    return k;
  });
  const size = new Map<number, number>(), nth = new Map<number, number>();
  for (const k of stretch) size.set(k, (size.get(k) ?? 0) + 1);
  return stretch.map((k) => {
    const j = nth.get(k) ?? 0;
    nth.set(k, j + 1);
    return cuts[k] + ((j + 1) / ((size.get(k) ?? 1) + 1)) * (cuts[k + 1] - cuts[k]);
  });
}

/**
 * Ends connected to the same side of the same shape with no place given share the side out, in the order of
 * where their lines go (left to right along a top or bottom side, top to bottom along a left or right one),
 * keeping clear of the places that are given (see spread). Several lines joining the same two shapes with no
 * side named would lie on each other: elbows and curves (between unturned shapes) then take part on the sides
 * they leave and enter by, and straight two-point lines stand side by side. (Elbows fanning out of one side to
 * different shapes still share their first stretch: a tree.)
 */
function sharedPlaces(elements: readonly DrawElement[], targets: ReadonlyMap<string, BindableElement>): Places {
  const groups = new Map<string, { free: { id: string; end: End; key: number; auto?: Side }[]; fixed: number[] }>();
  const group = (k: string) => {
    let g = groups.get(k);
    if (!g) groups.set(k, g = { free: [], fixed: [] });
    return g;
  };
  const pairs = new Map<string, LinearElement[]>();
  const named = (b: Binding | null | undefined): boolean => !!b && (b.side !== undefined || b.port !== undefined || b.anchor !== undefined);
  /** The two shapes a line joins when neither end names a side or port, and the pair's name (the same either way round). */
  const bareEnds = (el: LinearElement): { from: BindableElement; to: BindableElement; pair: string } | null => {
    const from = el.startBinding ? targets.get(el.startBinding.elementId) : undefined, to = el.endBinding ? targets.get(el.endBinding.elementId) : undefined;
    if (!from || !to || from === to || named(el.startBinding) || named(el.endBinding)) return null;
    return { from, to, pair: from.id < to.id ? `${from.id}\n${to.id}` : `${to.id}\n${from.id}` };
  };
  // How many elbows and curves join each two shapes with no side named: two or more share the sides they take.
  const bent = new Map<string, number>();
  for (const el of elements) {
    const bare = isLinear(el) && isLaidOut(el) ? bareEnds(el) : null;
    if (bare) bent.set(bare.pair, (bent.get(bare.pair) ?? 0) + 1);
  }
  for (const el of elements) {
    if (!isLinear(el)) continue;
    const pts = screenPoints(el);
    const from = el.startBinding ? targets.get(el.startBinding.elementId) : undefined, to = el.endBinding ? targets.get(el.endBinding.elementId) : undefined;
    const bare = bareEnds(el);
    // The sides such a route leaves and enters by (unturned shapes only: a turned one's sides are its own).
    const auto = bare && isLaidOut(el) && (bent.get(bare.pair) ?? 0) >= 2 && !normalizeAngle(bare.from.angle) && !normalizeAngle(bare.to.angle) ? facingSides(outerBounds(bare.from), outerBounds(bare.to)) : null;
    if (bare && el.route === 'straight' && el.points.length === 2) pairs.set(bare.pair, [...(pairs.get(bare.pair) ?? []), el]);
    for (const end of ENDS) {
      const b = end === 'start' ? el.startBinding : el.endBinding;
      const target = b ? targets.get(b.elementId) : undefined;
      if (!b || !target) continue;
      // An anchor is a place of its own: on an edge it is one the side's other ends keep clear of.
      if (b.anchor) {
        const edge = anchorEdge(target, b.anchor);
        if (edge) group(`${b.elementId}\n${edge.side}`).fixed.push(edge.at);
        continue;
      }
      const place = b.port !== undefined || b.at !== undefined || b.row !== undefined ? placeOf(target, b, undefined) : null;
      if (place) { group(`${b.elementId}\n${place.side}`).fixed.push(place.at); continue; }
      const side = b.side ?? (auto ? auto[end === 'start' ? 0 : 1] : undefined);
      if (!side) continue;
      const other = end === 'start' ? to : from;
      const toward = other ? centerOf(other) : end === 'start' ? pts[pts.length - 1] : pts[0];
      const key = side === 'top' || side === 'bottom' ? toward[0] : toward[1];
      group(`${b.elementId}\n${side}`).free.push({ id: el.id, end, key, ...(b.side ? {} : { auto: side }) });
    }
  }
  const places: Places = new Map();
  for (const { free, fixed } of groups.values()) {
    const list = free;
    if (!list.length) continue;
    list.sort((p, q) => p.key - q.key || (p.id < q.id ? -1 : p.id > q.id ? 1 : 0));
    const shares = spread(list.length, fixed);
    list.forEach((p, i) => places.set(p.id, { ...places.get(p.id), [p.end]: shares[i], ...(p.auto ? { [p.end === 'start' ? 'startSide' : 'endSide']: p.auto } : {}) }));
  }
  for (const [k, lines] of pairs) {
    if (lines.length < 2) continue;
    const [lo, hi] = k.split('\n').map((id) => targets.get(id));
    if (!lo || !hi) continue;
    const [a, b] = [centerOf(lo), centerOf(hi)];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!(length > 0)) continue;
    const across: Point = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
    const room = Math.min(lo.width, lo.height, hi.width, hi.height);
    const gap = Math.min(PAIR_GAP * (lines[0].pxScale ?? 1), (0.7 * room) / (lines.length - 1));
    lines.forEach((l, i) => {
      const d = (i - (lines.length - 1) / 2) * gap;
      places.set(l.id, { ...places.get(l.id), shift: [across[0] * d, across[1] * d] });
    });
  }
  return places;
}

const moved = (a: Point, b: Point): boolean => Math.abs(a[0] - b[0]) > SAME || Math.abs(a[1] - b[1]) > SAME;

/** The line's points where they are drawn: its angle folded in. */
function screenPoints(el: LinearElement): Point[] {
  const angle = normalizeAngle(el.angle);
  const c = centerOf(el);
  return el.points.map(([px, py]): Point => (angle ? rotatePoint([el.x + px, el.y + py], c, angle) : [el.x + px, el.y + py]));
}

/** The line drawn through these points (where they are drawn), unturned. */
export function throughPoints(el: LinearElement, pts: readonly Point[]): LinearElement {
  const [ox, oy] = pts[0];
  const { handles, ...bare } = el;
  // A shaped curve's handles turn with its points when its angle is folded in; with other points than it had
  // (its ends alone, say) it is a curve worked out from its ends again.
  const angle = normalizeAngle(el.angle);
  const kept = handles && handles.length === pts.length ? { handles: angle ? turnedHandles(handles, angle) : handles } : {};
  const next: LinearElement = { ...bare, ...kept, x: ox, y: oy, angle: 0, points: pts.map(([x, y]): Point => [x - ox, y - oy]) };
  const b = bounds(next);
  return { ...next, width: b.width, height: b.height };
}

/** An outline no further in from its box than this is at it: an end there stays as it always was. */
const AT_BOX = 0.5;

/**
 * How far in from the middle of each side of the shape's (turned) box its outline is: a triangle's slanted sides, a
 * box turned aslant. Found as a straight line's end is (see edgePoint). Undefined when it is at the box all round.
 */
function insetOf(target: BindableElement, box: Box, gap: number): Record<Side, number> | undefined {
  // (A turned freeshape's box is that of its points, not of the box its lines end on: as it always was.)
  if (hasPoints(target)) return undefined;
  const [cx, cy] = centerOf(target), far = box.width + box.height;
  const inset = { top: 0, right: 0, bottom: 0, left: 0 };
  let any = false;
  for (const side of SIDES) {
    const [ox, oy] = outward(side);
    const p = edgePoint(target, [cx + ox * far, cy + oy * far], gap);
    if (!p) continue;
    const by = (ox ? box.width : box.height) / 2 + gap - ((p[0] - cx) * ox + (p[1] - cy) * oy);
    if (by > AT_BOX) { inset[side] = by; any = true; }
  }
  return any ? inset : undefined;
}

/**
 * An elbow or a curve worked out again from its ends: a bound end from its shape's (turned) box, a free end
 * from where it is drawn. The same object when the route has not changed.
 */
function relayout(el: LinearElement, route: 'elbow' | 'curve', start: BindableElement | undefined, end: BindableElement | undefined, gap: number, place: Shared = {}, startLine?: LinearElement, endLine?: LinearElement): LinearElement {
  const before = screenPoints(el), stub = STUB * (el.pxScale ?? 1);
  const ends = (target: BindableElement | undefined, point: Point, b: Binding | null | undefined, share: number | undefined, auto: Side | undefined): RouteEnd => {
    const box = target ? outerBounds(target) : null;
    if (!target || !b) return { point, box };
    const spot = spotOf(target, b, share, gap);
    // The route leaves the side where it is drawn: a turned shape's side, turned in quarter turns. An anchor
    // inside its shape has no side: the route runs from the point itself.
    if (spot?.side) return { point, box, side: turnedSide(spot.side, target.angle), port: spot.point };
    if (spot) return { point: spot.point, box: null };
    // It names no side but shares the one it leaves by with other lines (see sharedPlaces).
    if (auto && share !== undefined) return { point, box, side: auto, port: sidePoint(target, auto, share, gap) };
    const inset = box ? insetOf(target, box, gap) : undefined;
    return inset ? { point, box, inset } : { point, box };
  };
  let a = ends(start, before[0], el.startBinding, place.start, place.startSide), b = ends(end, before[before.length - 1], el.endBinding, place.end, place.endSide);
  // An end tied to a line: at its place on it, or where the other end, a short way out of its side, drops onto it.
  const from = (other: RouteEnd): Point => {
    if (other.side && other.port) { const [ox, oy] = outward(other.side); return [other.port[0] + ox * stub, other.port[1] + oy * stub]; }
    return other.box ? [other.box.x + other.box.width / 2, other.box.y + other.box.height / 2] : other.point;
  };
  const tied = (line: LinearElement, binding: Binding, other: RouteEnd): RouteEnd => {
    const hit = onLine(line, binding, from(other));
    return hit.side ? { point: hit.point, box: null, side: hit.side, port: hit.point } : { point: hit.point, box: null };
  };
  if (startLine && el.startBinding) a = tied(startLine, el.startBinding, b);
  if (endLine && el.endBinding) b = tied(endLine, el.endBinding, a);
  // Bound at both ends, it runs the way the shapes stand; with a free end it keeps the way it ran.
  const way = start && end ? null : wayOf(before);
  const pts = routePoints(route, a, b, el.bend, gap, way, stub);
  if (pts.length < 2) return el;
  const same = !normalizeAngle(el.angle) && pts.length === before.length && pts.every((p, i) => !moved(p, before[i]));
  return same ? el : throughPoints(el, pts);
}

/**
 * Where a shaped curve's ends head for (where they are drawn): the tip of the end's own handle, else of the next
 * point's handle towards it; null when the stretch is straight (the end then heads for the next point).
 */
function curveAims(el: LinearElement): [Point | null, Point | null] {
  const hs = el.handles;
  if (!hs) return [null, null];
  const n = el.points.length;
  const at = (i: number, dx: number, dy: number): Point => [el.x + el.points[i][0] + dx, el.y + el.points[i][1] + dy];
  const h0 = hs[0], h1 = hs[1], hn = hs[n - 1], hm = hs[n - 2];
  const start = h0 && hasTip(h0, 'out') ? at(0, h0[2], h0[3]) : h1 && hasTip(h1, 'in') ? at(1, h1[0], h1[1]) : null;
  const end = hn && hasTip(hn, 'in') ? at(n - 1, hn[0], hn[1]) : hm && hasTip(hm, 'out') ? at(n - 2, hm[2], hm[3]) : null;
  return [start, end];
}

/**
 * A shaped curve drawn through `pts` (its ends moved onto their shapes): the tips of its ends' handles stay
 * where they were, so the curve keeps heading the way it did and its ends are found at the same place again.
 */
function throughCurve(el: LinearElement, pts: readonly Point[]): LinearElement {
  const hs = el.handles;
  const n = pts.length;
  if (!hs || hs.length !== n) return throughPoints(el, pts);
  const next = [...hs];
  const moved = (i: number): Point => [pts[i][0] - (el.x + el.points[i][0]), pts[i][1] - (el.y + el.points[i][1])];
  const h0 = hs[0], hn = hs[n - 1];
  if (h0 && hasTip(h0, 'out')) { const [dx, dy] = moved(0); next[0] = [h0[0], h0[1], h0[2] - dx, h0[3] - dy]; }
  if (hn && hasTip(hn, 'in')) { const [dx, dy] = moved(n - 1); next[n - 1] = [hn[0] - dx, hn[1] - dy, hn[2], hn[3]]; }
  return throughPoints({ ...el, handles: next }, pts);
}

/** One line or arrow with its bound ends put back on their shapes' outlines; an elbow or curve laid out again. */
function follow(line: LinearElement, targets: ReadonlyMap<string, BindableElement>, gap: number, place: Shared = {}, lineOf: (id: string) => LinearElement | undefined = () => undefined): LinearElement {
  const start = line.startBinding ? targets.get(line.startBinding.elementId) : undefined;
  const end = line.endBinding ? targets.get(line.endBinding.elementId) : undefined;
  // A turned shaped curve whose ends are to be placed: its angle folded in first (its handles turn with it).
  const el = line.handles && normalizeAngle(line.angle) && (line.startBinding || line.endBinding) ? throughPoints(line, screenPoints(line)) : line;
  // A shaped curve's ends head for their handles' tips, which stay where they are.
  const [startAim, endAim] = curveAims(el);
  const through = (pts: readonly Point[]): LinearElement => (el.handles ? throughCurve(el, pts) : throughPoints(el, pts));
  // An end tied to another line (never to a shape of the same id: ids are one of a kind).
  const startLine = el.startBinding && !start ? lineOf(el.startBinding.elementId) : undefined;
  const endLine = el.endBinding && !end ? lineOf(el.endBinding.elementId) : undefined;
  const n = el.points.length;
  if (el.route !== 'straight' && !el.handles && n >= 2) return relayout(el, el.route, start, end, gap, place, startLine, endLine);
  // An end connected to a side or a port sits at its place on it.
  const onSide = (target: BindableElement | undefined, b: Binding | null | undefined, share: number | undefined): Point | null => (target && b ? spotOf(target, b, share, gap)?.point ?? null : null);
  const startSide = onSide(start, el.startBinding, place.start), endSide = onSide(end, el.endBinding, place.end);
  if ((!start && !end && !startLine && !endLine) || n < 2) return el;
  // Bound ends are placed on screen, so a turned line has its angle folded into its points.
  const angle = normalizeAngle(el.angle);
  const before = screenPoints(el);
  const pts = [...before];
  // One of several lines between the same two shapes: beside the line from middle to middle, not on it.
  const aside = place.shift && start && end && n === 2 && !startSide && !endSide && !el.handles ? place.shift : null;
  if (aside && start && end) {
    const a = centerOf(start), b = centerOf(end);
    const from: Point = [a[0] + aside[0], a[1] + aside[1]], to: Point = [b[0] + aside[0], b[1] + aside[1]];
    const p = exitPoint(start, from, to, gap), q = exitPoint(end, to, from, gap);
    if (p && q) {
      if (moved(p, before[0])) pts[0] = p;
      if (moved(q, before[1])) pts[1] = q;
      if (!angle && pts[0] === before[0] && pts[1] === before[1]) return el;
      return through(pts);
    }
  }
  // Where an end tied to a line sits: at its place, or nearest what the line comes from (its next point; for a
  // two-point line the other end: its place on its shape, its shape's middle, or where it is).
  const startOn = startLine && el.startBinding ? onLine(startLine, el.startBinding, startAim ?? (n > 2 ? before[1] : endSide ?? (end ? centerOf(end) : before[1]))).point : null;
  const endOn = endLine && el.endBinding ? onLine(endLine, el.endBinding, endAim ?? (n > 2 ? before[n - 2] : startSide ?? startOn ?? (start ? centerOf(start) : before[0]))).point : null;
  if (startOn && moved(startOn, before[0])) pts[0] = startOn;
  if (endOn && moved(endOn, before[n - 1])) pts[n - 1] = endOn;
  // A straight two-point line bound at both ends runs centre to centre; otherwise each end aims at its neighbour.
  if (start) {
    const p = startSide ?? edgePoint(start, startAim ?? (n === 2 ? endSide ?? endOn ?? (end ? centerOf(end) : before[1]) : before[1]), gap);
    if (p && moved(p, before[0])) pts[0] = p;
  }
  if (end) {
    const p = endSide ?? edgePoint(end, endAim ?? (n === 2 ? startSide ?? startOn ?? (start ? centerOf(start) : before[n - 2]) : before[n - 2]), gap);
    if (p && moved(p, before[n - 1])) pts[n - 1] = p;
  }
  if (!angle && pts[0] === before[0] && pts[n - 1] === before[n - 1]) return el;
  return through(pts);
}

/** How far the point is outside the shape's outline (inside: below 0), the shape's angle taken into account. */
function outside(target: BindableElement, p: Point): number {
  const [x, y] = unturn(target, p);
  const b = bounds(target), cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  const outline = outlineOf(target)
    ?? (target.type === 'diamond' ? [[cx, b.y], [b.x + b.width, cy], [cx, b.y + b.height], [b.x, cy]] satisfies Point[]
      : target.type === 'ellipse' ? Array.from({ length: 72 }, (_, i): Point => [cx + Math.cos((i * Math.PI) / 36) * b.width / 2, cy + Math.sin((i * Math.PI) / 36) * b.height / 2])
        : [[b.x, b.y], [b.x + b.width, b.y], [b.x + b.width, b.y + b.height], [b.x, b.y + b.height]] satisfies Point[]);
  const d = distToPolyline(x, y, outline, true);
  return insidePolygon(x, y, outline) ? -d : d;
}

/**
 * The line with each dotted end (●) slid along its last section until the dot touches its shape's outline: a dot
 * is wide, so at the usual gap it would stand off a side met square on and lie under one met aslant. An end
 * inside its shape (an anchor), or whose line runs on into the shape, stays.
 */
function dotsSeated(el: LinearElement, targets: ReadonlyMap<string, BindableElement>, gap: number): LinearElement {
  const slides = ENDS.map((end): Point | null => {
    const b = end === 'start' ? el.startBinding : el.endBinding, target = b ? targets.get(b.elementId) : undefined;
    if (!target || (end === 'start' ? el.startArrowhead : el.endArrowhead) !== 'dot') return null;
    const angle = normalizeAngle(el.angle), c = centerOf(el);
    const way = drawnPoints(el).map(([x, y]): Point => (angle ? rotatePoint([el.x + x, el.y + y], c, angle) : [el.x + x, el.y + y]));
    if (end === 'end') way.reverse();
    const tip = way[0], next = way.find((p) => Math.hypot(p[0] - tip[0], p[1] - tip[1]) > TINY);
    if (!next || outside(target, tip) < -1) return null;
    const long = Math.hypot(next[0] - tip[0], next[1] - tip[1]), ux = (next[0] - tip[0]) / long, uy = (next[1] - tip[1]) / long;
    const r = dotRadius(el);
    // (Clear of the outline's own line, half of which lies outside.)
    const edge = target.strokeColor === 'transparent' ? 0 : target.strokeWidth / 2;
    const clear = (s: number): number => outside(target, [tip[0] + ux * (s + r), tip[1] + uy * (s + r)]) - r - edge;
    // From past the outline to as far back as the last section has room for (a shaped curve's steps are short: its whole length counts).
    let lo = -3 * gap, hi = Math.min(3 * r, (el.handles ? arrowheadLength(el) : long) / 2);
    if (clear(lo) >= 0 || clear(hi) + r + edge <= 0) return null;
    if (clear(hi) > 0) for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (clear(mid) >= 0) hi = mid; else lo = mid; }
    return [ux * hi, uy * hi];
  });
  if (!slides.some((s) => s && Math.hypot(...s) > SAME)) return el;
  const pts = screenPoints(el);
  ENDS.forEach((end, i) => {
    const s = slides[i], k = end === 'start' ? 0 : pts.length - 1;
    if (s) pts[k] = [pts[k][0] + s[0], pts[k][1] + s[1]];
  });
  return el.handles ? throughCurve(el, pts) : throughPoints(el, pts);
}

/** Whether the two are the same line drawn through the same points. */
const drawnAlike = (a: LinearElement, b: LinearElement): boolean => normalizeAngle(a.angle) === normalizeAngle(b.angle) && a.points.length === b.points.length
  && a.points.every((p, i) => !moved([a.x + p[0], a.y + p[1]], [b.x + b.points[i][0], b.y + b.points[i][1]]));

/**
 * Every bound end put back on its shape's outline (`gap` outside it; a dot touching it, see dotsSeated). Ends bound to a missing shape, and
 * ends whose aim is inside their own shape, stay where they are; middle points never move. Elbows and curves
 * are worked out again from their ends, bound or not (see route.ts). An end on a port sits on the port.
 * Elements that do not change are returned as the same objects.
 */
export function updateBoundArrows(elements: readonly DrawElement[], gap: number = BIND_GAP): DrawElement[] {
  const targets = new Map<string, BindableElement>();
  const lines = new Map<string, LinearElement>();
  for (const el of elements) {
    if (isBindable(el)) targets.set(el.id, el);
    else if (isLinear(el)) lines.set(el.id, el);
  }
  const places = sharedPlaces(elements, targets);
  // A line tied to a line is laid out after it: each line once, what it hangs on first (a ring, which files and
  // operations never keep, is cut where it is met again).
  const done = new Map<string, LinearElement>();
  const under = new Set<string>();
  const laid = (el: LinearElement): LinearElement => {
    const had = done.get(el.id);
    if (had) return had;
    if (under.has(el.id)) return el;
    under.add(el.id);
    const lineOf = (id: string): LinearElement | undefined => {
      const l = id === el.id ? undefined : lines.get(id);
      return l ? laid(l) : undefined;
    };
    const own = gap * (el.pxScale ?? 1), led = follow(el, targets, own, places.get(el.id), lineOf), seated = dotsSeated(led, targets, own);
    const out = seated !== led && drawnAlike(seated, el) ? el : seated;
    under.delete(el.id);
    done.set(el.id, out);
    return out;
  };
  return elements.map((el) => (isLinear(el) ? laid(el) : el));
}

/**
 * Where the middle section of each elbow in `ids` is (across: its x when it is upright, its y when level) at a bend
 * of 0 and of 1: what its handle's drag is measured on. Not always the line's own ends: on a slanted side those are
 * further in (see insetOf). Lines with no middle section are left out.
 */
function bendWays(elements: readonly DrawElement[], ids: ReadonlySet<string>): Map<string, [number, number]> {
  const at = (bend: number): Map<string, Point | null> => new Map(updateBoundArrows(elements.map((e) => (ids.has(e.id) && isLinear(e) ? { ...e, bend } : e)))
    .flatMap((e) => (ids.has(e.id) && isLinear(e) ? [[e.id, bendHandle(e)] as const] : [])));
  const low = at(0.25), high = at(0.75), out = new Map<string, [number, number]>();
  for (const [id, a] of low) {
    const b = high.get(id);
    if (!a || !b) continue;
    const k = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) ? 0 : 1, half = (b[k] - a[k]) / 2;
    if (half) out.set(id, [a[k] - half, b[k] + half]);
  }
  return out;
}

/** bendWays for one line; null when it has no middle section. */
export const bendWay = (elements: readonly DrawElement[], id: string): [number, number] | null => bendWays(elements, new Set([id])).get(id) ?? null;

/**
 * `after` with each elbow that came loose at an end since `before` turning where it turned: a loose end is where it
 * was drawn, which on a slanted side is not where the turn was measured from (see bendWays). The same list when none did.
 */
export function keepTurns(before: readonly DrawElement[], after: DrawElement[]): DrawElement[] {
  const turns = new Map<string, Point>();
  before.forEach((was, i) => {
    const now = after[i];
    if (was === now || !isLinear(was) || !isLinear(now) || normalizeAngle(was.angle)) return;
    const at = (was.startBinding && !now.startBinding) || (was.endBinding && !now.endBinding) ? bendHandle(was) : null;
    if (at) turns.set(now.id, at);
  });
  if (!turns.size) return after;
  const ways = bendWays(after, new Set(turns.keys()));
  return after.map((el) => {
    const at = turns.get(el.id), way = ways.get(el.id);
    if (!at || !way || !isLinear(el)) return el;
    const bend = turnShare(el, at, way);
    return Math.abs(bend - el.bend) * Math.abs(way[1] - way[0]) > SAME ? { ...el, bend } : el;
  });
}

/**
 * Ends bound to a shape that is not in `elements`, or to something that cannot be bound, come loose;
 * so does an end bound to the same shape as the start. Unchanged elements are the same objects.
 */
export function unbindMissing(elements: readonly DrawElement[]): DrawElement[] {
  const shapes = new Map<string, BindableElement>();
  const lines = new Set<string>();
  for (const el of elements) {
    if (isBindable(el)) shapes.set(el.id, el);
    else if (isLinear(el)) lines.add(el.id);
  }
  /** The binding as it can stand: null when what it names is not there; without a port its shape does not have; on a line, with no side. */
  const kept = (b: Binding | null | undefined, self: string): Binding | null => {
    if (!b) return null;
    const target = shapes.get(b.elementId);
    if (!target) {
      if (!lines.has(b.elementId) || b.elementId === self) return null;
      return b.side === undefined && b.port === undefined && b.anchor === undefined && b.row === undefined ? b : b.at === undefined ? { elementId: b.elementId } : { elementId: b.elementId, at: b.at };
    }
    if (b.anchor !== undefined) return b;
    // On a row: of a table that has it, by its left or right side; else on the shape as it is without the row.
    if (b.row !== undefined) {
      if (rowShare(target, b.row) !== null && (b.side === 'left' || b.side === 'right')) return b.at === undefined && b.port === undefined ? b : { elementId: b.elementId, side: b.side, row: b.row };
      return b.side ? { elementId: b.elementId, side: b.side } : { elementId: b.elementId };
    }
    // On a shape, a place along it needs a side.
    if (b.port === undefined) return b.at !== undefined && b.side === undefined ? { elementId: b.elementId } : b;
    if (canHoldPorts(target) && portPlace(target.ports, b.port)) return b;
    return { elementId: b.elementId };
  };
  let ringed = false;
  const out = elements.map((el) => {
    if (!isLinear(el)) return el;
    const start = kept(el.startBinding, el.id);
    const end = el.endBinding && el.endBinding.elementId !== start?.elementId ? kept(el.endBinding, el.id) : null;
    if ((start && lines.has(start.elementId)) || (end && lines.has(end.elementId))) ringed = true;
    if (start === (el.startBinding ?? null) && end === (el.endBinding ?? null)) return el;
    return { ...el, startBinding: start, endBinding: end };
  });
  if (!ringed) return keepTurns(elements, out);
  // Lines tied to lines in a ring: the end that closes it is let go.
  for (let i = 0; i < out.length; i++) {
    const el = out[i];
    if (!isLinear(el)) continue;
    const loops = (b: Binding | null | undefined): boolean => !!b && lines.has(b.elementId) && wouldLoop(out, el.id, b.elementId);
    const start = loops(el.startBinding), end = loops(el.endBinding);
    if (start || end) out[i] = { ...el, startBinding: start ? null : el.startBinding ?? null, endBinding: end ? null : el.endBinding ?? null };
  }
  return keepTurns(elements, out);
}

/**
 * Copies (duplicated or pasted) with their ends re-bound: an end bound to a shape copied with it binds to
 * that copy (`idMap` maps old id to new), any other end comes loose. Unchanged elements are the same objects.
 */
export function remapBindings(copies: readonly DrawElement[], idMap: ReadonlyMap<string, string>): DrawElement[] {
  const remap = (b: Binding | null | undefined): Binding | null => {
    const id = b ? idMap.get(b.elementId) : undefined;
    return b && id !== undefined ? { ...b, elementId: id } : null;
  };
  return keepTurns(copies, copies.map((el) => {
    if (!isLinear(el) || (!el.startBinding && !el.endBinding)) return el;
    return { ...el, startBinding: remap(el.startBinding), endBinding: remap(el.endBinding) };
  }));
}

/** One end of a line or arrow. */
export type End = 'start' | 'end';

/** Where the line's two ends are drawn (its angle taken into account). */
export function endPoints(el: LinearElement): [Point, Point] {
  const pts = screenPoints(el);
  return [pts[0], pts[pts.length - 1]];
}

/** The binding of one end. */
export function bindingOf(el: LinearElement, end: End): Binding | null {
  return (end === 'start' ? el.startBinding : el.endBinding) ?? null;
}

/**
 * The line with one end moved to `p` (where it is drawn) and that end let go of its shape; the line's
 * angle is folded into its points so the other points stay where they are drawn.
 */
export function moveEnd(el: LinearElement, end: End, p: Point): LinearElement {
  const pts = screenPoints(el);
  pts[end === 'start' ? 0 : pts.length - 1] = p;
  return bindEnd(throughPoints(el, pts), end, null);
}

/** The line `id` of `elements` with one end let go and put at `p`: an elbow turns where it did when it was tied. */
export function pullEnd(elements: readonly DrawElement[], id: string, end: End, p: Point): DrawElement | undefined {
  const loose = keepTurns(elements, elements.map((el) => (el.id === id && isLinear(el) && bindingOf(el, end) ? bindEnd(el, end, null) : el))).find((el) => el.id === id);
  return loose && isLinear(loose) ? moveEnd(loose, end, p) : loose;
}

/** The line with one end bound to the shape `targetId`, or loose when it is null. */
export function bindEnd(el: LinearElement, end: End, targetId: string | null): LinearElement {
  return bindEndTo(el, end, targetId === null ? null : { elementId: targetId });
}

/** The line with one end tied as `binding` says (a shape, with its side or port; or another line), or loose when it is null. */
export function bindEndTo(el: LinearElement, end: End, binding: Binding | null): LinearElement {
  return { ...labelInMiddle(el), ...(end === 'start' ? { startBinding: binding } : { endBinding: binding }) };
}

/**
 * After the elements in `ids` were changed together (moved, resized, turned): the lines and arrows
 * among them let go of every shape that was not changed with them. Unchanged elements are the same objects.
 */
export function unbindUnmoved(elements: readonly DrawElement[], ids: ReadonlySet<string>): DrawElement[] {
  const keep = (b: Binding | null | undefined): Binding | null => (b && ids.has(b.elementId) ? b : null);
  return keepTurns(elements, elements.map((el) => {
    if (!isLinear(el) || !ids.has(el.id)) return el;
    const start = keep(el.startBinding), end = keep(el.endBinding);
    if (start === (el.startBinding ?? null) && end === (el.endBinding ?? null)) return el;
    return { ...el, startBinding: start, endBinding: end };
  }));
}

/** One waypoint dot of a line: a turn (or a curve's point), or (virtual) a section's middle where one can be added. */
export type WaypointHandle = { point: Point; index: number; virtual: boolean };

/** A point of the line as it is drawn: the scene point turned with the line. */
function drawnAt(el: LinearElement, p: Point): Point {
  const angle = normalizeAngle(el.angle);
  return angle ? rotatePoint(p, centerOf(el), angle) : p;
}

/**
 * A line's waypoint dots (where they are drawn): each turn (`virtual` false) and, faint, the middle of each
 * section at least `minGap` long (`virtual`: dragging it adds a turn at `index`). A straight line's turns; a
 * shaped curve's points and the middles of its stretches; a curve worked out from its ends has its middle alone
 * (pulling it shapes the curve). None for an elbow, whose shape is worked out from its ends.
 */
export function waypointHandles(el: LinearElement, minGap: number): WaypointHandle[] {
  if (el.route === 'elbow') return [];
  const out: WaypointHandle[] = [];
  if (el.route === 'curve') {
    const curve = shaped(el);
    const pts = curve.points.map(([px, py]): Point => [curve.x + px, curve.y + py]);
    for (let i = 0; i < stretchCount(pts, false); i++) {
      const s = stretch(pts, curve.handles, i);
      if (Math.hypot(s[3][0] - s[0][0], s[3][1] - s[0][1]) >= minGap) out.push({ point: drawnAt(el, cubicAt(s, 0.5)), index: i + 1, virtual: true });
      if (i + 1 < pts.length - 1) out.push({ point: drawnAt(el, s[3]), index: i + 1, virtual: false });
    }
    return out;
  }
  const pts = screenPoints(el);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= minGap) out.push({ point: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], index: i + 1, virtual: true });
    if (i + 1 < pts.length - 1) out.push({ point: b, index: i + 1, virtual: false });
  }
  return out;
}

/** A curve as one shaped by hand with its angle folded in: what its points and handles are changed on. */
function shapedFlat(el: LinearElement): LinearElement {
  const curve = shaped(el);
  return normalizeAngle(curve.angle) ? throughPoints(curve, screenPoints(curve)) : curve;
}

/** A shaped curve with these points (relative to its x, y) and handles, based on its first point again. */
function curveWith(el: LinearElement, points: readonly Point[], handles: (CurveHandle | null)[]): LinearElement {
  return throughPoints({ ...labelInMiddle(el), handles }, points.map(([px, py]): Point => [el.x + px, el.y + py]));
}

/**
 * The line with a turn added at `index` (1 .. points − 1), at `p` where it is drawn; its angle folded in. A
 * curve is cut in two there, its shape kept (see splitStretch), and the new point then put at `p`; a curve
 * worked out from its ends becomes a shaped one.
 */
export function insertWaypoint(el: LinearElement, index: number, p: Point | null): LinearElement {
  if (el.route === 'curve') {
    const curve = shapedFlat(el);
    if (index < 1 || index > curve.points.length - 1) return el;
    const cut = splitStretch(curve.points, curve.handles, index - 1, 0.5);
    if (p) cut.points[index] = [p[0] - curve.x, p[1] - curve.y];
    return curveWith(curve, cut.points, cut.handles);
  }
  const pts = screenPoints(el);
  if (index < 1 || index > pts.length - 1) return el;
  pts.splice(index, 0, p ?? [(pts[index - 1][0] + pts[index][0]) / 2, (pts[index - 1][1] + pts[index][1]) / 2]);
  return throughPoints(labelInMiddle(el), pts);
}

/** The line with its turn `index` (not an end) moved to `p` where it is drawn; its angle folded in. */
export function moveWaypoint(el: LinearElement, index: number, p: Point): LinearElement {
  const pts = screenPoints(el);
  if (index < 1 || index > pts.length - 2) return el;
  pts[index] = p;
  return throughPoints(labelInMiddle(el), pts);
}

/** The line without its turn `index` (an end stays); its angle folded in. */
export function removeWaypoint(el: LinearElement, index: number): LinearElement {
  if (isShaped(el)) {
    const curve = shapedFlat(el);
    if (index < 1 || index > curve.points.length - 2) return el;
    const less = withoutPoint(curve.points, curve.handles, index);
    return curveWith(curve, less.points, less.handles);
  }
  const pts = screenPoints(el);
  if (index < 1 || index > pts.length - 2) return el;
  pts.splice(index, 1);
  return throughPoints(labelInMiddle(el), pts);
}

/** One handle dot of a curve's point: its tip, the point it belongs to (both where they are drawn), and which side. */
export type CurveDot = { tip: Point; from: Point; index: number; which: 'in' | 'out' };

/** The handle dots of a shaped curve's point `index` (an end has the one that faces the curve); none for other lines. */
export function curveDots(el: LinearElement, index: number): CurveDot[] {
  const h = isShaped(el) ? el.handles?.[index] : null;
  const p = el.points[index];
  if (!h || !p) return [];
  const from: Point = [el.x + p[0], el.y + p[1]];
  const dot = (which: 'in' | 'out', dx: number, dy: number): CurveDot => ({ tip: drawnAt(el, [from[0] + dx, from[1] + dy]), from: drawnAt(el, from), index, which });
  const last = el.points.length - 1;
  return [...(index > 0 && hasTip(h, 'in') ? [dot('in', h[0], h[1])] : []), ...(index < last && hasTip(h, 'out') ? [dot('out', h[2], h[3])] : [])];
}

/**
 * The shaped curve with one handle's tip of point `index` put at `p` (where it is drawn); its angle folded in.
 * `mirror`: the handle on the other side turns with it, so the point stays smooth.
 */
export function moveCurveHandle(el: LinearElement, index: number, which: 'in' | 'out', p: Point, mirror: boolean): LinearElement {
  if (!isShaped(el)) return el;
  const curve = shapedFlat(el);
  const at = curve.points[index];
  if (!at || !curve.handles) return el;
  const handles = withHandleMoved(curve.handles, index, which, [p[0] - curve.x - at[0], p[1] - curve.y - at[1]], mirror);
  return curveWith(curve, curve.points, handles);
}

/** The shaped curve with point `index` made a corner (no handles) when it is smooth, or smooth when it is a corner. */
export function toggleCurvePoint(el: LinearElement, index: number): LinearElement {
  if (!isShaped(el) || !el.handles || !el.points[index]) return el;
  const handles = [...el.handles];
  const n = el.points.length;
  handles[index] = handles[index] ? null : smoothHandle(index > 0 ? el.points[index - 1] : null, el.points[index], index < n - 1 ? el.points[index + 1] : null);
  const next = { ...el, handles };
  const b = bounds(next);
  return { ...next, width: b.width, height: b.height };
}
