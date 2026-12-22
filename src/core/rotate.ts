// Rotation geometry. Pure, no DOM. Angles are radians, clockwise on screen (y points down).
import { bounds, drawnPoints, hasPoints } from './elements.ts';
import type { Box, DrawElement, Point } from './types.ts';

const TAU = 2 * Math.PI;
export const SNAP_STEP = Math.PI / 12;

export function rotatePoint([x, y]: readonly [number, number], [cx, cy]: readonly [number, number], angle: number): Point {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const dx = x - cx, dy = y - cy;
  return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
}

/** The angle in [0, 2π); anything that is not a finite number is 0. */
export function normalizeAngle(angle: unknown): number {
  if (typeof angle !== 'number' || !Number.isFinite(angle)) return 0;
  const a = angle % TAU;
  const n = a < 0 ? a + TAU : a;
  return n >= TAU - 1e-12 ? 0 : n;
}

export function snapAngle(angle: number, step: number = SNAP_STEP): number {
  return normalizeAngle(Math.round(angle / step) * step);
}

/** The centre an element turns around: the middle of its unrotated box. */
export function centerOf(el: DrawElement): Point {
  const b = bounds(el);
  return [b.x + b.width / 2, b.y + b.height / 2];
}

function boxOf(points: readonly Point[]): Box {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x); minY = Math.min(minY, y);
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/**
 * Axis-aligned box around what the element looks like once turned. A highlight's band is wide, so its box
 * reaches half the width beyond its points (an export or a rubber band then takes the whole band).
 */
export function outerBounds(el: DrawElement): Box {
  const b = turnedBounds(el);
  if (el.type !== 'highlight') return b;
  const r = el.strokeWidth / 2;
  return { x: b.x - r, y: b.y - r, width: b.width + 2 * r, height: b.height + 2 * r };
}

/** Axis-aligned box around the element's outline (its points, for a line) once turned. */
function turnedBounds(el: DrawElement): Box {
  const b = bounds(el);
  const angle = normalizeAngle(el.angle);
  if (angle === 0) return b;
  const c: Point = [b.x + b.width / 2, b.y + b.height / 2];
  if (el.type === 'ellipse') {
    const a = b.width / 2, r = b.height / 2, cos = Math.cos(angle), sin = Math.sin(angle);
    const hx = Math.hypot(a * cos, r * sin), hy = Math.hypot(a * sin, r * cos);
    return { x: c[0] - hx, y: c[1] - hy, width: hx * 2, height: hy * 2 };
  }
  let pts: Point[];
  if (hasPoints(el) && el.points?.length) pts = drawnPoints(el).map(([px, py]): Point => [el.x + px, el.y + py]);
  else if (el.type === 'diamond') pts = [[c[0], b.y], [b.x + b.width, c[1]], [c[0], b.y + b.height], [b.x, c[1]]];
  else pts = [[b.x, b.y], [b.x + b.width, b.y], [b.x + b.width, b.y + b.height], [b.x, b.y + b.height]];
  return boxOf(pts.map((p) => rotatePoint(p, c, angle)));
}

export function unionOuterBounds(elements: readonly DrawElement[]): Box | null {
  if (!elements.length) return null;
  const boxes = elements.map(outerBounds);
  return boxOf(boxes.flatMap((b): Point[] => [[b.x, b.y], [b.x + b.width, b.y + b.height]]));
}

/** Turn the chosen elements by `delta` around `center`: each centre moves round it and the angle grows. */
export function rotateElements<T extends DrawElement>(elements: readonly T[], ids: ReadonlySet<string>, center: Point, delta: number): T[] {
  return elements.map((el) => {
    if (!ids.has(el.id)) return el;
    const c = centerOf(el);
    const [nx, ny] = rotatePoint(c, center, delta);
    return { ...el, x: el.x + nx - c[0], y: el.y + ny - c[1], angle: normalizeAngle((el.angle || 0) + delta) };
  });
}

/** How far an element's frame reaches beyond its box: half a highlight's band, nothing for the rest. */
export function framePadding(el: DrawElement): number {
  return el.type === 'highlight' ? el.strokeWidth / 2 : 0;
}

/**
 * The element's own box as its frame shows it, before turning: a highlight's points' box reaching half its
 * width out on every side (its whole band), any other element's box.
 */
export function frameBox(el: DrawElement): Box {
  const b = bounds(el);
  const r = framePadding(el);
  return r ? { x: b.x - r, y: b.y - r, width: b.width + 2 * r, height: b.height + 2 * r } : b;
}

/** The frame drawn round a selection: one element's own turned box (a highlight's band), or the box round several. */
export function selectionFrame(selected: readonly DrawElement[]): { box: Box; angle: number } | null {
  if (!selected.length) return null;
  if (selected.length === 1) return { box: frameBox(selected[0]), angle: normalizeAngle(selected[0].angle) };
  const box = unionOuterBounds(selected);
  if (!box) return null; // not reached: two or more elements always have a box
  return { box, angle: 0 };
}

/** True when scene point `point` is on or inside `frame` (a selection frame, turned by its angle). */
export function insideFrame(frame: { box: Box; angle: number }, point: readonly [number, number]): boolean {
  const { box } = frame;
  const [x, y] = rotatePoint(point, [box.x + box.width / 2, box.y + box.height / 2], -frame.angle);
  return x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
}

/**
 * `after` (the same element with a new size) moved so its turned top-left corner stays where
 * `before` had it; the same object when the element is not turned.
 */
export function keepTurnedCorner<T extends DrawElement>(before: DrawElement, after: T): T {
  const angle = normalizeAngle(after.angle);
  if (!angle) return after;
  const [bx, by] = rotatePoint([before.x, before.y], centerOf(before), angle);
  const [ax, ay] = rotatePoint([after.x, after.y], centerOf(after), angle);
  return { ...after, x: after.x + bx - ax, y: after.y + by - ay };
}
