// Hit testing, move and resize. Pure functions, no DOM.
import { bounds, hasPoints } from './elements.js';

export const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function distToPolyline(px, py, pts, closed) {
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

function isFilled(el) {
  return el.backgroundColor && el.backgroundColor !== 'transparent';
}

export function hitTest(el, x, y, tolerance = 6) {
  const b = bounds(el);
  if (x < b.x - tolerance || x > b.x + b.width + tolerance || y < b.y - tolerance || y > b.y + b.height + tolerance) {
    return false;
  }
  switch (el.type) {
    case 'text':
    case 'image':
      return true;
    case 'line':
    case 'arrow':
    case 'freedraw': {
      const pts = el.points.map(([px, py]) => [el.x + px, el.y + py]);
      return distToPolyline(x, y, pts, false) <= tolerance + el.strokeWidth / 2;
    }
    case 'rectangle': {
      const inside = x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;
      if (isFilled(el) && inside) return true;
      const pts = [[b.x, b.y], [b.x + b.width, b.y], [b.x + b.width, b.y + b.height], [b.x, b.y + b.height]];
      return distToPolyline(x, y, pts, true) <= tolerance;
    }
    case 'diamond': {
      const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
      const hw = b.width / 2 || 1e-6, hh = b.height / 2 || 1e-6;
      const inside = Math.abs(x - cx) / hw + Math.abs(y - cy) / hh <= 1;
      if (isFilled(el) && inside) return true;
      const pts = [[cx, b.y], [b.x + b.width, cy], [cx, b.y + b.height], [b.x, cy]];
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
 * What the eraser takes. A picture only goes when the stroke crosses its edge: screenshots sit
 * under annotations, and erasing an arrow drawn on one must not take the screenshot with it.
 */
export function eraserHits(el, x, y, tolerance = 6) {
  if (el.type !== 'image') return hitTest(el, x, y, tolerance);
  const b = bounds(el);
  const pts = [[b.x, b.y], [b.x + b.width, b.y], [b.x + b.width, b.y + b.height], [b.x, b.y + b.height]];
  return distToPolyline(x, y, pts, true) <= tolerance;
}

export function topElementAt(elements, x, y, tolerance = 6) {
  for (let i = elements.length - 1; i >= 0; i--) {
    if (hitTest(elements[i], x, y, tolerance)) return elements[i];
  }
  return null;
}

export function elementsInBox(elements, box) {
  return elements.filter((el) => {
    const b = bounds(el);
    return b.x >= box.x && b.y >= box.y && b.x + b.width <= box.x + box.width && b.y + b.height <= box.y + box.height;
  });
}

export function handlePositions(box) {
  const { x, y, width: w, height: h } = box;
  return {
    nw: [x, y], n: [x + w / 2, y], ne: [x + w, y], e: [x + w, y + h / 2],
    se: [x + w, y + h], s: [x + w / 2, y + h], sw: [x, y + h], w: [x, y + h / 2],
  };
}

export function handleAt(box, x, y, size = 8) {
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
export function pickHandle(box, x, y, size = 8) {
  const small = Math.min(box.width, box.height) < size * 4;
  const inside = x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
  if (small && inside) return null;
  return handleAt(box, x, y, size);
}

export function move(el, dx, dy) {
  return { ...el, x: el.x + dx, y: el.y + dy };
}

/** New bounding box after dragging `handle` by dx, dy. Normalized, minimum size 1. */
export function resizeBox(box, handle, dx, dy) {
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
 * scale and the opposite corner stays put. Edge handles resize freely.
 */
export function resizeBoxKeepAspect(box, handle, dx, dy) {
  const free = resizeBox(box, handle, dx, dy);
  if (handle.length !== 2 || box.width <= 0 || box.height <= 0) return free;
  const kw = free.width / box.width, kh = free.height / box.height;
  const k = Math.abs(kw - 1) >= Math.abs(kh - 1) ? kw : kh;
  const width = Math.max(1, box.width * k), height = Math.max(1, box.height * k);
  // The anchor is the corner opposite the handle, where it was before the drag.
  const ax = handle.includes('w') ? box.x + box.width : box.x;
  const ay = handle.includes('n') ? box.y + box.height : box.y;
  return {
    x: handle.includes('w') ? ax - width : ax,
    y: handle.includes('n') ? ay - height : ay,
    width,
    height,
  };
}

/** Fit an element into a new bounding box, scaling points and text. */
export function fitToBox(el, from, to) {
  const sx = from.width > 0 ? to.width / from.width : 1;
  const sy = from.height > 0 ? to.height / from.height : 1;
  if (hasPoints(el)) {
    // Scale absolute points around the old box origin, then re-base on the first point.
    const abs = el.points.map(([px, py]) => [
      to.x + (el.x + px - from.x) * sx,
      to.y + (el.y + py - from.y) * sy,
    ]);
    const [ox, oy] = abs[0];
    return {
      ...el,
      x: ox,
      y: oy,
      points: abs.map(([px, py]) => [px - ox, py - oy]),
      width: from.width > 0 ? to.width : el.width,
      height: from.height > 0 ? to.height : el.height,
    };
  }
  if (el.type === 'text') {
    const fontSize = Math.max(4, el.fontSize * sy);
    const k = fontSize / el.fontSize;
    return { ...el, x: to.x, y: to.y, fontSize, width: el.width * k, height: el.height * k };
  }
  return { ...el, x: to.x, y: to.y, width: to.width, height: to.height };
}

export function resize(el, handle, dx, dy) {
  const from = bounds(el);
  return fitToBox(el, from, resizeBox(from, handle, dx, dy));
}
