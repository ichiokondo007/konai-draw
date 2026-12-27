// What a press of the selection tool picks: the top element under the pointer (hit.ts), with two more rules
// that need its neighbours and its texts. Pure functions, no DOM.
import { BIND_GAP, endPoints, isBindable, isLinear } from './bindings.ts';
import type { BindableElement } from './bindings.ts';
import { bounds } from './elements.ts';
import type { MeasureFn } from './elements.ts';
import { distToPolyline, hitTest } from './hit.ts';
import { DEFAULT_FONT } from './fonts.ts';
import { DEFAULT_LABEL_SIZE, LABEL_POSITIONS, canHoldLabels, labelArea, shapeLabelLayout } from './labels.ts';
import { centerOf, normalizeAngle, rotatePoint } from './rotate.ts';
import type { DrawElement, LinearElement, Point } from './types.ts';

/** The point is on the outline of something a line can be joined to (never its inside, filled or not). */
function onOutline(el: BindableElement, px: number, py: number, tolerance: number): boolean {
  if (el.type === 'image' || el.type === 'note' || el.type === 'table') {
    const angle = normalizeAngle(el.angle);
    const [x, y] = angle ? rotatePoint([px, py], centerOf(el), -angle) : [px, py];
    const b = bounds(el);
    const pts: Point[] = [[b.x, b.y], [b.x + b.width, b.y], [b.x + b.width, b.y + b.height], [b.x, b.y + b.height]];
    return distToPolyline(x, y, pts, true) <= tolerance;
  }
  return hitTest({ ...el, backgroundColor: 'transparent' }, px, py, tolerance, { insideFills: false });
}

/**
 * The shape a line's end is joined to, when the point is on that shape's outline right where the end meets it.
 * The end stops BIND_GAP short of the outline, inside the pick tolerance, and a line is usually drawn after
 * (above) its shapes: without this, a press on the side of a box where an arrow arrives took the arrow.
 */
function shapeAtJoinedEnd<T extends DrawElement>(elements: readonly T[], line: LinearElement, x: number, y: number, tolerance: number): T | null {
  const ends = endPoints(line);
  const reach = tolerance + line.strokeWidth / 2 + BIND_GAP;
  for (const [i, binding] of [line.startBinding, line.endBinding].entries()) {
    if (!binding || Math.hypot(x - ends[i][0], y - ends[i][1]) > reach) continue;
    const target = elements.find((el) => el.id === binding.elementId);
    if (target && isBindable(target) && onOutline(target, x, y, tolerance)) return target;
  }
  return null;
}

/**
 * The point is on one of the texts written in a shape (its labels): on a line of words as it is drawn, not
 * anywhere in the room the text may take (the middle text's room is the whole width of its shape).
 */
function onOwnText(el: DrawElement, px: number, py: number, measure: MeasureFn): boolean {
  if (!canHoldLabels(el) || !el.labels) return false;
  const angle = normalizeAngle(el.angle);
  const [x, y] = angle ? rotatePoint([px, py], centerOf(el), -angle) : [px, py];
  for (const pos of LABEL_POSITIONS) {
    const text = el.labels[pos];
    if (!text) continue;
    const l = shapeLabelLayout(labelArea(el, pos, measure), pos, text, el.labelSize ?? DEFAULT_LABEL_SIZE, el.labelFont ?? DEFAULT_FONT, measure);
    const row = Math.floor((y - l.y) / l.lineHeight);
    if (row < 0 || row >= l.lines.length) continue;
    const width = measure(l.lines[row], l.fontSize, l.fontFamily);
    const left = l.align === 'left' ? l.x : l.align === 'right' ? l.x - width : l.x - width / 2;
    if (width > 0 && x >= left && x <= left + width) return true;
  }
  return false;
}

/**
 * The element a press at (x, y) picks, or null. As topElementAt, and:
 * - a shape is picked on its texts too (with `measure`), so a box without a background is picked on its words;
 *   its empty inside still picks what lies behind it;
 * - where a line's joined end meets its shape's outline, the shape is picked, not the line (the line's end is
 *   still dragged by its dot once the line is selected, and the line is picked anywhere else along it).
 */
export function pickAt<T extends DrawElement>(elements: readonly T[], x: number, y: number, tolerance = 6, measure?: MeasureFn): T | null {
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i];
    if (!hitTest(el, x, y, tolerance) && !(measure && onOwnText(el, x, y, measure))) continue;
    return isLinear(el) ? shapeAtJoinedEnd(elements, el, x, y, tolerance) ?? el : el;
  }
  return null;
}
