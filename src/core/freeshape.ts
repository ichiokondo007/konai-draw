// The freeshape: a closed outline drawn by hand. Drawn like a pen stroke; when the drag ends near where it
// began, the end is joined to the start and it becomes a shape. Pure, no DOM (drawing is in render.ts).
import type { FreedrawElement, FreeshapeElement, Point } from './types.ts';

/** Screen pixels from the start within which letting go closes the stroke into a freeshape. */
export const CLOSE_DISTANCE = 20;
/** A drag shorter than this many screen pixels both ways is a click: nothing is made. */
const MIN_DRAG = 3;

/** What letting go of a freeshape stroke gives: the shape, nothing (it was a click), or nothing with a reason. */
export type FreeshapeEnd = { kind: 'shape'; el: FreeshapeElement } | { kind: 'click' } | { kind: 'open' };

const samePoint = (a: Point, b: Point): boolean => a[0] === b[0] && a[1] === b[1];

/** The points with ends repeating the first point taken off (the shape is closed by its type). */
export function withoutClosingRepeats(points: readonly Point[]): Point[] {
  const out = [...points];
  while (out.length > 1 && samePoint(out[0], out[out.length - 1])) out.pop();
  return out;
}

/**
 * The stroke `el` (drawn with the freeshape tool, at `zoom`) let go: under MIN_DRAG screen pixels both ways, a
 * click; with its end more than CLOSE_DISTANCE screen pixels from its start, open; with fewer than three points
 * (an end on the start itself dropped), a click; else the closed shape.
 */
export function finishFreeshape(el: FreeshapeElement, zoom: number): FreeshapeEnd {
  const z = zoom > 0 ? zoom : 1;
  if (Math.max(el.width, el.height) * z < MIN_DRAG) return { kind: 'click' };
  // Measured where the pointer was let go, before an end on the start is dropped.
  const [sx, sy] = el.points[0], [ex, ey] = el.points[el.points.length - 1];
  if (Math.hypot(ex - sx, ey - sy) * z > CLOSE_DISTANCE) return { kind: 'open' };
  const points = withoutClosingRepeats(el.points);
  if (points.length < 3) return { kind: 'click' };
  return { kind: 'shape', el: points.length === el.points.length ? el : { ...el, points } };
}

/** A freeshape stroke shown while it is drawn: an open pen line, as the pen shows its own (no background yet). */
export function freeshapeStroke(el: FreeshapeElement): FreedrawElement {
  return { ...el, type: 'freedraw' };
}
