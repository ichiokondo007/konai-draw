// Hit testing, move and resize. Pure functions, no DOM.
import { shapeOutline } from './shapes.ts';
import { scaledHandles } from './bezier.ts';
import { lineDots } from './arrowheads.ts';
import { bounds, drawnPoints, hasPoints } from './elements.ts';
import { rotatePoint, centerOf, outerBounds, normalizeAngle, framePadding, frameBox } from './rotate.ts';
import { blockArrowPoints } from './blockArrow.ts';
import { braceOutline } from './brace.ts';
import { hitsEffect } from './effects.ts';
import { lineOutline } from './route.ts';
import { penWay } from './pen.ts';
import type { Box, DrawElement, FreeshapeElement, Point } from './types.ts';

/** The eight resize handles, by compass direction. */
export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
/** Where each handle is; `rotation` only when asked for. */
export type HandlePositions = Record<Handle, Point> & { rotation?: Point };

/** Screen pixels between the frame's top edge and the rotation handle. */
export const ROTATION_GAP = 20;

/** The point turned back into the element's own (unrotated) frame. */
function unturn(el: DrawElement, x: number, y: number): Point {
  const angle = normalizeAngle(el.angle);
  return angle ? rotatePoint([x, y], centerOf(el), -angle) : [x, y];
}

export const HANDLES: readonly Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Distance from (px, py) to the polyline through `pts` (closed: back to the first point too). */
export function distToPolyline(px: number, py: number, pts: readonly Point[], closed: boolean): number {
  let d = Infinity;
  const n = pts.length;
  if (n === 1) return Math.hypot(px - pts[0][0], py - pts[0][1]);
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    d = Math.min(d, distToSegment(px, py, a[0], a[1], b[0], b[1]));
  }
  return d;
}

/** Whether (px, py) is inside the closed polygon through `pts` (even-odd rule). */
export function insidePolygon(px: number, py: number, pts: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** A freeshape's points in the scene (unturned). */
const freeshapePoints = (el: FreeshapeElement): Point[] => drawnPoints(el).map(([px, py]): Point => [el.x + px, el.y + py]);

/** The unturned point (x, y) is near a freeshape's outline, the side from its last point back to its first too. */
const nearFreeshapeOutline = (el: FreeshapeElement, x: number, y: number, tolerance: number): boolean =>
  distToPolyline(x, y, freeshapePoints(el), true) <= tolerance + el.strokeWidth / 2;

function isFilled(el: DrawElement) {
  return el.backgroundColor && el.backgroundColor !== 'transparent';
}

/**
 * The unturned point (x, y) is inside one of the pen stroke's fills (as fill.ts keeps them: ratios of the
 * stroke's unturned box, inside an odd number of a fill's rings). Here rather than from fill.ts, which uses
 * this module.
 */
function insideOwnFills(el: DrawElement, x: number, y: number): boolean {
  if (el.type !== 'freedraw' || !el.fills?.length) return false;
  const b = bounds(el);
  const rx = (x - b.x) / (b.width || 1), ry = (y - b.y) / (b.height || 1);
  return el.fills.some((f) => f.rings.reduce((inside, ring) => (insidePolygon(rx, ry, ring) ? !inside : inside), false));
}

/** Hit-test options: `insideFills` (default true) counts a pen stroke's fills as part of it. */
export interface HitOptions {
  insideFills?: boolean;
}

export function hitTest(el: DrawElement, px: number, py: number, tolerance = 6, opts: HitOptions = {}): boolean {
  const [x, y] = unturn(el, px, py);
  const b = bounds(el);
  // A pen stroke is hit inside its fills too (they may reach outside its box), so a filled loop is picked where it is coloured.
  if ((opts.insideFills ?? true) && insideOwnFills(el, x, y)) return true;
  // A dot at a line's end reaches beyond the line's box.
  if ((el.type === 'line' || el.type === 'arrow') && lineDots(el).some((d) => Math.hypot(x - d.center[0], y - d.center[1]) <= d.radius + tolerance)) return true;
  // A highlight's band reaches half its width beyond its points.
  const reach = tolerance + (el.type === 'highlight' ? el.strokeWidth / 2 : 0);
  if (x < b.x - reach || x > b.x + b.width + reach || y < b.y - reach || y > b.y + b.height + reach) {
    return false;
  }
  switch (el.type) {
    case 'text':
    case 'image':
    case 'note':
    case 'blur':
    case 'table':
    case 'mermaid':
      return true;
    case 'line':
    case 'arrow':
      // A smooth line is hit along its curves, not its points.
      return distToPolyline(x, y, lineOutline(el), false) <= tolerance + el.strokeWidth / 2;
    case 'freedraw':
    case 'highlight': {
      // A なめらか pen stroke is hit along its curve, not its points.
      const pts = (el.type === 'freedraw' ? penWay(el) : el.points).map(([px, py]): Point => [el.x + px, el.y + py]);
      return distToPolyline(x, y, pts, false) <= tolerance + el.strokeWidth / 2;
    }
    case 'rectangle': {
      // Drawn as another shape (see shapes.ts): inside its outline when filled, else near it.
      if (el.shape) {
        const outline = shapeOutline(el.shape, b, el.direction);
        return (isFilled(el) && insidePolygon(x, y, outline)) || distToPolyline(x, y, outline, true) <= tolerance;
      }
      const inside = x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;
      if (isFilled(el) && inside) return true;
      const pts: Point[] = [[b.x, b.y], [b.x + b.width, b.y], [b.x + b.width, b.y + b.height], [b.x, b.y + b.height]];
      return distToPolyline(x, y, pts, true) <= tolerance;
    }
    case 'diamond': {
      const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
      const hw = b.width / 2 || 1e-6, hh = b.height / 2 || 1e-6;
      const inside = Math.abs(x - cx) / hw + Math.abs(y - cy) / hh <= 1;
      if (isFilled(el) && inside) return true;
      const pts: Point[] = [[cx, b.y], [b.x + b.width, cy], [cx, b.y + b.height], [b.x, cy]];
      return distToPolyline(x, y, pts, true) <= tolerance;
    }
    case 'freeshape':
      // Inside by the even-odd rule, as its background is drawn; a see-through one only near its outline.
      if (isFilled(el) && insidePolygon(x, y, freeshapePoints(el))) return true;
      return nearFreeshapeOutline(el, x, y, tolerance);
    case 'effect':
      return hitsEffect(el, x, y, tolerance);
    case 'brace':
      // Its line only: inside its box is not it.
      return distToPolyline(x, y, braceOutline(el), false) <= tolerance + el.strokeWidth / 2;
    case 'blockArrow': {
      const pts = blockArrowPoints(el);
      if (isFilled(el) && insidePolygon(x, y, pts)) return true;
      return distToPolyline(x, y, pts, true) <= tolerance;
    }
    case 'ellipse': {
      const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
      const rx = b.width / 2 || 1e-6, ry = b.height / 2 || 1e-6;
      const nx = (x - cx) / rx, ny = (y - cy) / ry;
      const r = Math.hypot(nx, ny);
      if (isFilled(el) && r <= 1) return true;
      // Approximate distance to the outline along the ray from the centre.
      if (r === 0) return Math.min(rx, ry) <= tolerance;
      const edgeDist = Math.abs(r - 1) * Math.hypot(x - cx, y - cy) / r;
      return edgeDist <= tolerance;
    }
    default:
      return false;
  }
}

/**
 * What the eraser takes. A picture (or a Mermaid diagram) only goes when the stroke crosses its edge: screenshots
 * sit under annotations, and erasing an arrow drawn on one must not take the screenshot with it. Likewise a
 * filled pen loop only goes when the stroke crosses its line, not its fill, and a freeshape (often drawn round
 * other things to group them) only when it crosses its outline, not its background.
 */
export function eraserHits(el: DrawElement, px: number, py: number, tolerance = 6): boolean {
  if (el.type === 'freeshape') {
    const [x, y] = unturn(el, px, py);
    return nearFreeshapeOutline(el, x, y, tolerance);
  }
  if (el.type !== 'image' && el.type !== 'mermaid') return hitTest(el, px, py, tolerance, { insideFills: false });
  const [x, y] = unturn(el, px, py);
  const b = bounds(el);
  const pts: Point[] = [[b.x, b.y], [b.x + b.width, b.y], [b.x + b.width, b.y + b.height], [b.x, b.y + b.height]];
  return distToPolyline(x, y, pts, true) <= tolerance;
}

/**
 * Where an eraser dragged from `from` to `to` is taken to have been: the way between the two in steps of at
 * most `tolerance`, `to` included and `from` not (it was tried when the pointer was there). The page is told
 * where the pointer is once a frame at most, so a fast stroke comes as points far apart: tried at those points
 * only, a thin line lying between two of them was passed over and stayed. A step of `tolerance` leaves nothing
 * the stroke crosses further than half of it from a point tried.
 */
export function eraserPath(from: Point, to: Point, tolerance: number): Point[] {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  if (!(tolerance > 0) || !Number.isFinite(length)) return [to];
  // No stroke on a screen is this long: a bound on the work whatever is asked.
  const steps = Math.min(4096, Math.max(1, Math.ceil(length / tolerance)));
  const path: Point[] = [];
  for (let i = 1; i < steps; i++) path.push([from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps]);
  path.push(to);
  return path;
}

/**
 * Whether an eraser dragged from `from` to `to` can take `el` at all: whether the box round the stroke reaches
 * the element's box. Asked first, of every element, so that only the few near the stroke are tried at each step
 * of `eraserPath` (tried all, a move across a large drawing of pen strokes took a second). Never false for an
 * element `eraserHits` would take at a point of the way: what it takes lies within the element's own box (that
 * of its curve, for a shaped line) widened by the tolerance and half its line's width, or its dots' size — hitTest
 * looks no further, whatever else is drawn beyond (another arrowhead, a label) — and the stroke is turned into the element's own
 * frame, as each point is, so a turned element is as near as it looks.
 */
export function eraserNear(el: DrawElement, from: Point, to: Point, tolerance: number): boolean {
  const [ax, ay] = unturn(el, from[0], from[1]), [bx, by] = unturn(el, to[0], to[1]);
  const b = bounds(el);
  const dots = el.type === 'line' || el.type === 'arrow' ? lineDots(el).map((d) => 2 * d.radius) : [];
  const reach = tolerance + Math.max((el.strokeWidth || 0) / 2, ...dots);
  // (Written as what is clear of the box: a number that is no number leaves the element to be tried.)
  return !(Math.max(ax, bx) < b.x - reach || Math.min(ax, bx) > b.x + b.width + reach || Math.max(ay, by) < b.y - reach || Math.min(ay, by) > b.y + b.height + reach);
}

export function topElementAt<T extends DrawElement>(elements: readonly T[], x: number, y: number, tolerance = 6): T | null {
  for (let i = elements.length - 1; i >= 0; i--) {
    if (hitTest(elements[i], x, y, tolerance)) return elements[i];
  }
  return null;
}

export function elementsInBox<T extends DrawElement>(elements: readonly T[], box: Box): T[] {
  return elements.filter((el) => {
    const b = outerBounds(el);
    return b.x >= box.x && b.y >= box.y && b.x + b.width <= box.x + box.width && b.y + b.height <= box.y + box.height;
  });
}

/**
 * The eight handles of `box` turned by `angle` round its centre, plus `rotation` (`gap` beyond
 * the middle of the top edge) when `gap` is given.
 */
export function handlePositions(box: Box, angle = 0, gap = 0): HandlePositions {
  const { x, y, width: w, height: h } = box;
  const pos: HandlePositions = {
    nw: [x, y], n: [x + w / 2, y], ne: [x + w, y], e: [x + w, y + h / 2],
    se: [x + w, y + h], s: [x + w / 2, y + h], sw: [x, y + h], w: [x, y + h / 2],
  };
  if (gap > 0) pos.rotation = [x + w / 2, y - gap];
  if (!angle) return pos;
  const c: Point = [x + w / 2, y + h / 2];
  const turn = (p: Point) => rotatePoint(p, c, angle);
  const turned: HandlePositions = {
    nw: turn(pos.nw), n: turn(pos.n), ne: turn(pos.ne), e: turn(pos.e),
    se: turn(pos.se), s: turn(pos.s), sw: turn(pos.sw), w: turn(pos.w),
  };
  if (pos.rotation) turned.rotation = turn(pos.rotation);
  return turned;
}

export function handleAt(box: Box, x: number, y: number, size = 8): Handle | null {
  const pos = handlePositions(box);
  for (const name of HANDLES) {
    const [hx, hy] = pos[name];
    if (Math.abs(x - hx) <= size && Math.abs(y - hy) <= size) return name;
  }
  return null;
}

/**
 * Handle under the pointer, or null. On a box too small to hold its handles, a press inside
 * the box means "move", so small things stay movable; the handles still work from outside.
 */
export function pickHandle(box: Box, px: number, py: number, size = 8, angle = 0, gap = 0): Handle | 'rotation' | null {
  const rotation = gap > 0 ? handlePositions(box, angle, gap).rotation : undefined;
  if (rotation) {
    const [rx, ry] = rotation;
    if (Math.hypot(px - rx, py - ry) <= size) return 'rotation';
  }
  const [x, y] = angle ? rotatePoint([px, py], [box.x + box.width / 2, box.y + box.height / 2], -angle) : [px, py];
  const small = Math.min(box.width, box.height) < size * 4;
  const inside = x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
  if (small && inside) return null;
  return handleAt(box, x, y, size);
}

export function move<T extends { x: number; y: number }>(el: T, dx: number, dy: number): T {
  return { ...el, x: el.x + dx, y: el.y + dy };
}

/** New bounding box after dragging `handle` by dx, dy. Normalized, minimum size 1. */
export function resizeBox(box: Box, handle: Handle, dx: number, dy: number): Box {
  let left = box.x, top = box.y, right = box.x + box.width, bottom = box.y + box.height;
  if (handle.includes('w')) left += dx;
  if (handle.includes('e')) right += dx;
  if (handle.includes('n')) top += dy;
  if (handle.includes('s')) bottom += dy;
  const x = Math.min(left, right), y = Math.min(top, bottom);
  return { x, y, width: Math.max(1, Math.abs(right - left)), height: Math.max(1, Math.abs(bottom - top)) };
}

/**
 * Like resizeBox, but corner handles keep the aspect ratio: the side that changed more sets the
 * scale and the opposite corner stays put. Edge handles resize freely — or, with `edges`, keep the ratio too:
 * the middle of the opposite edge stays put.
 */
export function resizeBoxKeepAspect(box: Box, handle: Handle, dx: number, dy: number, edges = false): Box {
  const free = resizeBox(box, handle, dx, dy);
  if ((handle.length !== 2 && !edges) || box.width <= 0 || box.height <= 0) return free;
  const kw = free.width / box.width, kh = free.height / box.height;
  // (An edge changes one side only: that one is the one that changed more.)
  const k = Math.max(Math.abs(kw - 1) >= Math.abs(kh - 1) ? kw : kh, 1 / box.width, 1 / box.height);
  const width = box.width * k, height = box.height * k;
  // The anchor is opposite the handle, where it was before the drag.
  return {
    x: handle.includes('w') ? box.x + box.width - width : handle.includes('e') ? box.x : box.x + (box.width - width) / 2,
    y: handle.includes('n') ? box.y + box.height - height : handle.includes('s') ? box.y : box.y + (box.height - height) / 2,
    width,
    height,
  };
}

/** The biggest box of `from`'s proportions that `to` holds, in its middle. */
function inProportion(from: Box, to: Box): Box {
  if (from.width <= 0 || from.height <= 0) return to;
  const k = Math.min(to.width / from.width, to.height / from.height);
  const width = from.width * k, height = from.height * k;
  return { x: to.x + (to.width - width) / 2, y: to.y + (to.height - height) / 2, width, height };
}

/** Fit an element into a new bounding box, scaling points and text. A Mermaid diagram keeps its proportions, in the middle of it. */
export function fitToBox<T extends DrawElement>(el: T, from: Box, to: Box): T {
  const sx = from.width > 0 ? to.width / from.width : 1;
  const sy = from.height > 0 ? to.height / from.height : 1;
  if (hasPoints(el)) {
    // Scale absolute points around the old box origin, then re-base on the first point.
    const abs = el.points.map(([px, py]): Point => [
      to.x + (el.x + px - from.x) * sx,
      to.y + (el.y + py - from.y) * sy,
    ]);
    const [ox, oy] = abs[0];
    // A freeshape's hand points are stretched the same way, so going back to them fits the new box.
    const hand = el.type === 'freeshape' && el.handPoints
      ? { handPoints: el.handPoints.map(([px, py]): Point => [to.x + (el.x + px - from.x) * sx - ox, to.y + (el.y + py - from.y) * sy - oy]) }
      : {};
    // A curve's handles are stretched with its points.
    const handles = (el.type === 'line' || el.type === 'arrow' || el.type === 'freeshape') && el.handles ? { handles: scaledHandles(el.handles, sx, sy) } : {};
    return {
      ...el,
      ...hand,
      ...handles,
      x: ox,
      y: oy,
      points: abs.map(([px, py]): Point => [px - ox, py - oy]),
      width: from.width > 0 ? to.width : el.width,
      height: from.height > 0 ? to.height : el.height,
    };
  }
  if (el.type === 'text') {
    const fontSize = Math.max(4, el.fontSize * sy);
    const k = fontSize / el.fontSize;
    return { ...el, x: to.x, y: to.y, fontSize, width: el.width * k, height: el.height * k };
  }
  const { x, y, width, height } = el.type === 'mermaid' ? inProportion(from, to) : to;
  return { ...el, x, y, width, height };
}

export function resize<T extends DrawElement>(el: T, handle: Handle, dx: number, dy: number): T {
  const from = bounds(el);
  return fitToBox(el, from, resizeBox(from, handle, dx, dy));
}

/**
 * The box inside `frame` that is `r` in from each side; a side shorter than 1 stays 1, kept against the edge
 * opposite the dragged handle.
 */
function unpad(frame: Box, r: number, handle: Handle): Box {
  const side = (lo: number, len: number, movesLow: boolean): [number, number] => {
    if (len - 2 * r >= 1) return [lo + r, len - 2 * r];
    return movesLow ? [lo + len - r - 1, 1] : [lo + r, 1];
  };
  const [x, width] = side(frame.x, frame.width, handle.includes('w'));
  const [y, height] = side(frame.y, frame.height, handle.includes('n'));
  return { x, y, width, height };
}

const OPPOSITE: Readonly<Record<Handle, Handle>> = { nw: 'se', n: 's', ne: 'sw', e: 'w', se: 'nw', s: 'n', sw: 'ne', w: 'e' };

/**
 * Resize one element along its own axes: the pointer's move is turned into the element's frame,
 * and the handle opposite the dragged one stays where it is on screen. A Mermaid diagram keeps its proportions
 * from every handle, whatever `keepAspect` says.
 */
export function resizeRotated<T extends DrawElement>(el: T, handle: Handle, dx: number, dy: number, keepAspect = false): T {
  const angle = normalizeAngle(el.angle);
  const b0 = bounds(el);
  const [ldx, ldy] = angle ? rotatePoint([dx, dy], [0, 0], -angle) : [dx, dy];
  // A highlight's frame is its band (see frameBox): the frame is resized, then its padding taken off again, so
  // the band's edge follows the pointer and its width stays.
  const r = framePadding(el);
  const frame = frameBox(el);
  const always = el.type === 'mermaid';
  const resized = keepAspect || always ? resizeBoxKeepAspect(frame, handle, ldx, ldy, always) : resizeBox(frame, handle, ldx, ldy);
  const fitted = fitToBox(el, b0, r ? unpad(resized, r, handle) : resized);
  if (!angle) return fitted;
  const c0 = centerOf(el);
  const anchor = handlePositions(b0)[OPPOSITE[handle]];
  const fixed = rotatePoint(anchor, c0, angle);
  // Where the anchor sits on the new box, measured from the new centre, in the element's frame.
  const nb = bounds(fitted);
  const k = (v: number, lo: number, len: number, olo: number, olen: number) => (olen > 0 ? lo + ((v - olo) / olen) * len : lo + len / 2);
  const newAnchor: Point = [k(anchor[0], nb.x, nb.width, b0.x, b0.width), k(anchor[1], nb.y, nb.height, b0.y, b0.height)];
  const c1 = centerOf(fitted);
  const [ox, oy] = rotatePoint([c1[0] - newAnchor[0], c1[1] - newAnchor[1]], [0, 0], angle);
  return move(fitted, fixed[0] + ox - c1[0], fixed[1] + oy - c1[1]);
}

/**
 * One element of a selection whose outer box `from` is stretched to `to`. Unturned elements
 * stretch as before; a turned one keeps its angle, its centre moves with the stretch and its sides
 * grow by how much the stretch lengthens its own axes.
 */
export function scaleInGroup<T extends DrawElement>(el: T, from: Box, to: Box): T {
  const sx = from.width > 0 ? to.width / from.width : 1;
  const sy = from.height > 0 ? to.height / from.height : 1;
  const b = bounds(el);
  const angle = normalizeAngle(el.angle);
  if (!angle) {
    return fitToBox(el, b, {
      x: to.x + (b.x - from.x) * sx,
      y: to.y + (b.y - from.y) * sy,
      width: Math.max(1, b.width * sx),
      height: Math.max(1, b.height * sy),
    });
  }
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const w = Math.max(1, b.width * Math.hypot(sx * cos, sy * sin));
  const h = Math.max(1, b.height * Math.hypot(sx * sin, sy * cos));
  const [cx, cy] = centerOf(el);
  const tx = to.x + (cx - from.x) * sx, ty = to.y + (cy - from.y) * sy;
  const fitted = fitToBox(el, b, { x: tx - w / 2, y: ty - h / 2, width: b.width > 0 ? w : b.width, height: b.height > 0 ? h : b.height });
  const [fx, fy] = centerOf(fitted);
  return move(fitted, tx - fx, ty - fy);
}
