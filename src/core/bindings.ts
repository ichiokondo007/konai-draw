// Connectors: line and arrow ends bound to shapes. Pure, no DOM.
// Only the line or arrow knows what it is bound to (`startBinding` / `endBinding`); shapes carry nothing.
import { bounds } from './elements.ts';
import { distToPolyline } from './hit.ts';
import { centerOf, normalizeAngle, outerBounds, rotatePoint } from './rotate.ts';
import { canHoldPorts, portPlace } from './ports.ts';
import { SIDES, facingSides, routePoints, wayOf } from './route.ts';
import { boxShapeOf, shapeOutline } from './shapes.ts';
import type { RouteEnd } from './route.ts';
import type { BlockArrowElement, Binding, Box, DrawElement, FreeshapeElement, ImageElement, LinearElement, NoteElement, Point, TableElement, ShapeElement, Side } from './types.ts';

/** Scene units between a bound end and its shape's outline. */
export const BIND_GAP = 4;
/** Scene units outside a shape's outline where an end still binds to it (at zoom 1). */
export const BIND_TOLERANCE = 8;
/**
 * Targets whose shorter side is at most this bind wherever an end is dropped inside them (icons, flowchart
 * boxes). Bigger ones (screenshots, zone frames) bind only near their outline, so arrows can point into them.
 */
export const SMALL_TARGET = 160;

/** What an end can be bound to. A block arrow and a freeshape bind on their boxes, like a rectangle. */
export type BindableElement = ShapeElement | BlockArrowElement | FreeshapeElement | ImageElement | NoteElement | TableElement;

/** A bound end that moved less than this is left where it is, so the element stays the same object. */
const SAME = 1e-6;
/** Stands in for a zero half-size, as hit.ts does. */
const TINY = 1e-6;

export function isBindable(el: DrawElement): el is BindableElement {
  return el.type === 'rectangle' || el.type === 'diamond' || el.type === 'ellipse' || el.type === 'blockArrow' || el.type === 'brace' || el.type === 'freeshape' || el.type === 'image' || el.type === 'note' || el.type === 'table';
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
  return shape ? shapeOutline(shape, bounds(el)) : null;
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
  return Math.max(u, v); // rectangle, block arrow and freeshape (their boxes), image, note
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
  const t = 2 * at - 1;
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
  if (b.port !== undefined && canHoldPorts(target)) {
    const p = portPlace(target.ports, b.port);
    if (p) return { ...p, port: true };
  }
  return b.side ? { side: b.side, at: b.at ?? share ?? 0.5, port: false } : null;
}

/** Where the port `id` of the shape is drawn: on its outline (`gap` out), turned with the shape; null when it has no such port. */
export function portPoint(target: BindableElement, id: string, gap: number): Point | null {
  const p = canHoldPorts(target) ? portPlace(target.ports, id) : null;
  return p ? sidePoint(target, p.side, p.at, gap) : null;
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
 * keeping clear of the places that are given (see spread). An elbow or curve between two unturned shapes that
 * names no side takes part on the side it would leave by, when it is not alone there. Straight two-point lines
 * that name no side and join the same two shapes stand side by side.
 */
function sharedPlaces(elements: readonly DrawElement[], targets: ReadonlyMap<string, BindableElement>): Places {
  const groups = new Map<string, { free: { id: string; end: End; key: number; auto?: Side }[]; fixed: number[] }>();
  const group = (k: string) => {
    let g = groups.get(k);
    if (!g) groups.set(k, g = { free: [], fixed: [] });
    return g;
  };
  const pairs = new Map<string, LinearElement[]>();
  for (const el of elements) {
    if (!isLinear(el)) continue;
    const pts = screenPoints(el);
    const from = el.startBinding ? targets.get(el.startBinding.elementId) : undefined, to = el.endBinding ? targets.get(el.endBinding.elementId) : undefined;
    const named = (b: Binding | null | undefined): boolean => !!b && (b.side !== undefined || b.port !== undefined);
    const bare = !!from && !!to && from !== to && !named(el.startBinding) && !named(el.endBinding);
    // The sides a route that names none leaves and enters by (unturned shapes only: a turned one's sides are its own).
    const auto = bare && el.route !== 'straight' && !normalizeAngle(from.angle) && !normalizeAngle(to.angle) ? facingSides(outerBounds(from), outerBounds(to)) : null;
    if (bare && el.route === 'straight' && el.points.length === 2) {
      const k = from.id < to.id ? `${from.id}\n${to.id}` : `${to.id}\n${from.id}`;
      pairs.set(k, [...(pairs.get(k) ?? []), el]);
    }
    for (const end of ENDS) {
      const b = end === 'start' ? el.startBinding : el.endBinding;
      const target = b ? targets.get(b.elementId) : undefined;
      if (!b || !target) continue;
      const place = b.port !== undefined || b.at !== undefined ? placeOf(target, b, undefined) : null;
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
    // A line that names no side and is alone on the one it would take stays as it was: out of the middle.
    const list = free.length + fixed.length < 2 ? free.filter((p) => !p.auto) : free;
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
    const gap = Math.min(PAIR_GAP, (0.7 * room) / (lines.length - 1));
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
  const next: LinearElement = { ...el, x: ox, y: oy, angle: 0, points: pts.map(([x, y]): Point => [x - ox, y - oy]) };
  const b = bounds(next);
  return { ...next, width: b.width, height: b.height };
}

/**
 * An elbow or a curve worked out again from its ends: a bound end from its shape's (turned) box, a free end
 * from where it is drawn. The same object when the route has not changed.
 */
function relayout(el: LinearElement, route: 'elbow' | 'curve', start: BindableElement | undefined, end: BindableElement | undefined, gap: number, place: Shared = {}): LinearElement {
  const before = screenPoints(el);
  const ends = (target: BindableElement | undefined, point: Point, b: Binding | null | undefined, share: number | undefined, auto: Side | undefined): RouteEnd => {
    const box = target ? outerBounds(target) : null;
    if (!target || !b) return { point, box };
    const at = placeOf(target, b, share);
    // The route leaves the side where it is drawn: a turned shape's side, turned in quarter turns.
    if (at) return { point, box, side: turnedSide(at.side, target.angle), port: sidePoint(target, at.side, at.at, at.port ? 0 : gap) };
    // It names no side but shares the one it leaves by with other lines (see sharedPlaces).
    if (auto && share !== undefined) return { point, box, side: auto, port: sidePoint(target, auto, share, gap) };
    return { point, box };
  };
  // Bound at both ends, it runs the way the shapes stand; with a free end it keeps the way it ran.
  const way = start && end ? null : wayOf(before);
  const pts = routePoints(route, ends(start, before[0], el.startBinding, place.start, place.startSide), ends(end, before[before.length - 1], el.endBinding, place.end, place.endSide), el.bend, gap, way);
  if (pts.length < 2) return el;
  const same = !normalizeAngle(el.angle) && pts.length === before.length && pts.every((p, i) => !moved(p, before[i]));
  return same ? el : throughPoints(el, pts);
}

/** One line or arrow with its bound ends put back on their shapes' outlines; an elbow or curve laid out again. */
function follow(el: LinearElement, targets: ReadonlyMap<string, BindableElement>, gap: number, place: Shared = {}): LinearElement {
  const start = el.startBinding ? targets.get(el.startBinding.elementId) : undefined;
  const end = el.endBinding ? targets.get(el.endBinding.elementId) : undefined;
  const n = el.points.length;
  if (el.route !== 'straight' && n >= 2) return relayout(el, el.route, start, end, gap, place);
  // An end connected to a side or a port sits at its place on it.
  const onSide = (target: BindableElement | undefined, b: Binding | null | undefined, share: number | undefined): Point | null => {
    const at = target && b ? placeOf(target, b, share) : null;
    return target && at ? sidePoint(target, at.side, at.at, at.port ? 0 : gap) : null;
  };
  const startSide = onSide(start, el.startBinding, place.start), endSide = onSide(end, el.endBinding, place.end);
  if ((!start && !end) || n < 2) return el;
  // Bound ends are placed on screen, so a turned line has its angle folded into its points.
  const angle = normalizeAngle(el.angle);
  const before = screenPoints(el);
  const pts = [...before];
  // One of several lines between the same two shapes: beside the line from middle to middle, not on it.
  const aside = place.shift && start && end && n === 2 && !startSide && !endSide ? place.shift : null;
  if (aside && start && end) {
    const a = centerOf(start), b = centerOf(end);
    const from: Point = [a[0] + aside[0], a[1] + aside[1]], to: Point = [b[0] + aside[0], b[1] + aside[1]];
    const p = exitPoint(start, from, to, gap), q = exitPoint(end, to, from, gap);
    if (p && q) {
      if (moved(p, before[0])) pts[0] = p;
      if (moved(q, before[1])) pts[1] = q;
      if (!angle && pts[0] === before[0] && pts[1] === before[1]) return el;
      return throughPoints(el, pts);
    }
  }
  // A straight two-point line bound at both ends runs centre to centre; otherwise each end aims at its neighbour.
  if (start) {
    const p = startSide ?? edgePoint(start, n === 2 && end ? endSide ?? centerOf(end) : before[1], gap);
    if (p && moved(p, before[0])) pts[0] = p;
  }
  if (end) {
    const p = endSide ?? edgePoint(end, n === 2 && start ? startSide ?? centerOf(start) : before[n - 2], gap);
    if (p && moved(p, before[n - 1])) pts[n - 1] = p;
  }
  if (!angle && pts[0] === before[0] && pts[n - 1] === before[n - 1]) return el;
  return throughPoints(el, pts);
}

/**
 * Every bound end put back on its shape's outline (`gap` outside it). Ends bound to a missing shape, and
 * ends whose aim is inside their own shape, stay where they are; middle points never move. Elbows and curves
 * are worked out again from their ends, bound or not (see route.ts). An end on a port sits on the port.
 * Elements that do not change are returned as the same objects.
 */
export function updateBoundArrows(elements: readonly DrawElement[], gap: number = BIND_GAP): DrawElement[] {
  const targets = new Map<string, BindableElement>();
  for (const el of elements) if (isBindable(el)) targets.set(el.id, el);
  const places = sharedPlaces(elements, targets);
  return elements.map((el) => (isLinear(el) ? follow(el, targets, gap, places.get(el.id)) : el));
}

/**
 * Ends bound to a shape that is not in `elements`, or to something that cannot be bound, come loose;
 * so does an end bound to the same shape as the start. Unchanged elements are the same objects.
 */
export function unbindMissing(elements: readonly DrawElement[]): DrawElement[] {
  const shapes = new Map<string, BindableElement>();
  for (const el of elements) if (isBindable(el)) shapes.set(el.id, el);
  /** The binding as it can stand: null when its shape is not there; without a port its shape does not have. */
  const kept = (b: Binding | null | undefined): Binding | null => {
    const target = b ? shapes.get(b.elementId) : undefined;
    if (!b || !target) return null;
    if (b.port === undefined || (canHoldPorts(target) && portPlace(target.ports, b.port))) return b;
    return { elementId: b.elementId };
  };
  return elements.map((el) => {
    if (!isLinear(el)) return el;
    const start = kept(el.startBinding);
    const end = el.endBinding && el.endBinding.elementId !== start?.elementId ? kept(el.endBinding) : null;
    if (start === (el.startBinding ?? null) && end === (el.endBinding ?? null)) return el;
    return { ...el, startBinding: start, endBinding: end };
  });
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
  return copies.map((el) => {
    if (!isLinear(el) || (!el.startBinding && !el.endBinding)) return el;
    return { ...el, startBinding: remap(el.startBinding), endBinding: remap(el.endBinding) };
  });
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

/** The line with one end bound to the shape `targetId`, or loose when it is null. */
export function bindEnd(el: LinearElement, end: End, targetId: string | null): LinearElement {
  const binding = targetId === null ? null : { elementId: targetId };
  return end === 'start' ? { ...el, startBinding: binding } : { ...el, endBinding: binding };
}

/**
 * After the elements in `ids` were changed together (moved, resized, turned): the lines and arrows
 * among them let go of every shape that was not changed with them. Unchanged elements are the same objects.
 */
export function unbindUnmoved(elements: readonly DrawElement[], ids: ReadonlySet<string>): DrawElement[] {
  const keep = (b: Binding | null | undefined): Binding | null => (b && ids.has(b.elementId) ? b : null);
  return elements.map((el) => {
    if (!isLinear(el) || !ids.has(el.id)) return el;
    const start = keep(el.startBinding), end = keep(el.endBinding);
    if (start === (el.startBinding ?? null) && end === (el.endBinding ?? null)) return el;
    return { ...el, startBinding: start, endBinding: end };
  });
}

/** One waypoint dot of a straight line: a turn, or (virtual) a section's middle where a turn can be added. */
export type WaypointHandle = { point: Point; index: number; virtual: boolean };

/**
 * A straight line's waypoint dots (where they are drawn): each turn (`virtual` false) and, faint, the middle
 * of each section at least `minGap` long (`virtual`: dragging it adds a turn at `index`). None for an elbow or
 * a curve, whose shape is worked out from their ends.
 */
export function waypointHandles(el: LinearElement, minGap: number): WaypointHandle[] {
  if (el.route !== 'straight') return [];
  const pts = screenPoints(el);
  const out: WaypointHandle[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= minGap) out.push({ point: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], index: i + 1, virtual: true });
    if (i + 1 < pts.length - 1) out.push({ point: b, index: i + 1, virtual: false });
  }
  return out;
}

/** The line with a turn added at `index` (1 .. points − 1), at `p` where it is drawn; its angle folded in. */
export function insertWaypoint(el: LinearElement, index: number, p: Point): LinearElement {
  const pts = screenPoints(el);
  if (index < 1 || index > pts.length - 1) return el;
  pts.splice(index, 0, p);
  return throughPoints(el, pts);
}

/** The line with its turn `index` (not an end) moved to `p` where it is drawn; its angle folded in. */
export function moveWaypoint(el: LinearElement, index: number, p: Point): LinearElement {
  const pts = screenPoints(el);
  if (index < 1 || index > pts.length - 2) return el;
  pts[index] = p;
  return throughPoints(el, pts);
}

/** The line without its turn `index` (an end stays); its angle folded in. */
export function removeWaypoint(el: LinearElement, index: number): LinearElement {
  const pts = screenPoints(el);
  if (index < 1 || index > pts.length - 2) return el;
  pts.splice(index, 1);
  return throughPoints(el, pts);
}
