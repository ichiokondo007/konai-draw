// Rotation geometry. Pure, no DOM. Angles are radians, clockwise on screen (y points down).
import { bounds, hasPoints } from './elements.js';

const TAU = 2 * Math.PI;
export const SNAP_STEP = Math.PI / 12;

export function rotatePoint([x, y], [cx, cy], angle) {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const dx = x - cx, dy = y - cy;
  return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
}

/** The angle in [0, 2π); anything that is not a finite number is 0. */
export function normalizeAngle(angle) {
  if (typeof angle !== 'number' || !Number.isFinite(angle)) return 0;
  const a = angle % TAU;
  const n = a < 0 ? a + TAU : a;
  return n >= TAU - 1e-12 ? 0 : n;
}

export function snapAngle(angle, step = SNAP_STEP) {
  return normalizeAngle(Math.round(angle / step) * step);
}

/** The centre an element turns around: the middle of its unrotated box. */
export function centerOf(el) {
  const b = bounds(el);
  return [b.x + b.width / 2, b.y + b.height / 2];
}

function boxOf(points) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x); minY = Math.min(minY, y);
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** Axis-aligned box around what the element looks like once turned. */
export function outerBounds(el) {
  const b = bounds(el);
  const angle = normalizeAngle(el.angle);
  if (angle === 0) return b;
  const c = [b.x + b.width / 2, b.y + b.height / 2];
  if (el.type === 'ellipse') {
    const a = b.width / 2, r = b.height / 2, cos = Math.cos(angle), sin = Math.sin(angle);
    const hx = Math.hypot(a * cos, r * sin), hy = Math.hypot(a * sin, r * cos);
    return { x: c[0] - hx, y: c[1] - hy, width: hx * 2, height: hy * 2 };
  }
  let pts;
  if (hasPoints(el) && el.points?.length) pts = el.points.map(([px, py]) => [el.x + px, el.y + py]);
  else if (el.type === 'diamond') pts = [[c[0], b.y], [b.x + b.width, c[1]], [c[0], b.y + b.height], [b.x, c[1]]];
  else pts = [[b.x, b.y], [b.x + b.width, b.y], [b.x + b.width, b.y + b.height], [b.x, b.y + b.height]];
  return boxOf(pts.map((p) => rotatePoint(p, c, angle)));
}

export function unionOuterBounds(elements) {
  if (!elements.length) return null;
  const boxes = elements.map(outerBounds);
  return boxOf(boxes.flatMap((b) => [[b.x, b.y], [b.x + b.width, b.y + b.height]]));
}

/** Turn the chosen elements by `delta` around `center`: each centre moves round it and the angle grows. */
export function rotateElements(elements, ids, center, delta) {
  return elements.map((el) => {
    if (!ids.has(el.id)) return el;
    const c = centerOf(el);
    const [nx, ny] = rotatePoint(c, center, delta);
    return { ...el, x: el.x + nx - c[0], y: el.y + ny - c[1], angle: normalizeAngle((el.angle || 0) + delta) };
  });
}

/** The frame drawn round a selection: one element's own turned box, or the box round several. */
export function selectionFrame(selected) {
  if (!selected.length) return null;
  if (selected.length === 1) return { box: bounds(selected[0]), angle: normalizeAngle(selected[0].angle) };
  return { box: unionOuterBounds(selected), angle: 0 };
}

/**
 * `after` (the same element with a new size) moved so its turned top-left corner stays where
 * `before` had it; the same object when the element is not turned.
 */
export function keepTurnedCorner(before, after) {
  const angle = normalizeAngle(after.angle);
  if (!angle) return after;
  const [bx, by] = rotatePoint([before.x, before.y], centerOf(before), angle);
  const [ax, ay] = rotatePoint([after.x, after.y], centerOf(after), angle);
  return { ...after, x: after.x + bx - ax, y: after.y + by - ay };
}
