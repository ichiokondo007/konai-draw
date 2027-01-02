// What a press of the selection tool picks: the top element under the pointer (hit.ts), with two more rules
// that need its neighbours and its texts. Pure functions, no DOM.
import { BIND_GAP, endPoints, isBindable, isLinear } from './bindings.ts';
import type { BindableElement } from './bindings.ts';
import { LINE_HEIGHT, bounds } from './elements.ts';
import type { MeasureFn } from './elements.ts';
import { distToPolyline, hitTest } from './hit.ts';
import { DEFAULT_FONT } from './fonts.ts';
import { DEFAULT_LABEL_SIZE, LABEL_POSITIONS, canHoldLabels, labelArea, paddingOf, shapeLabelLayout } from './labels.ts';
import { centerOf, normalizeAngle, rotatePoint } from './rotate.ts';
import { lineOutline } from './route.ts';
import type { DrawElement, LinearElement, Point } from './types.ts';

/** The point turned back into the element's own (unturned) frame. */
function unturned(el: DrawElement, px: number, py: number): Point {
  const angle = normalizeAngle(el.angle);
  return angle ? rotatePoint([px, py], centerOf(el), -angle) : [px, py];
}

/** The point is on the outline of something a line can be joined to (never its inside, filled or not). */
function onOutline(el: BindableElement, px: number, py: number, tolerance: number): boolean {
  if (el.type === 'image' || el.type === 'note' || el.type === 'table' || el.type === 'mermaid') {
    const [x, y] = unturned(el, px, py);
    const b = bounds(el);
    const pts: Point[] = [[b.x, b.y], [b.x + b.width, b.y], [b.x + b.width, b.y + b.height], [b.x, b.y + b.height]];
    return distToPolyline(x, y, pts, true) <= tolerance;
  }
  return hitTest({ ...el, backgroundColor: 'transparent' }, px, py, tolerance, { insideFills: false });
}

/**
 * How far a line's end is from the outline of the shape it is joined to: a little under it (so the end itself is
 * nearer to the line than to the outline), or null when the end is not at the outline at all (fixed on a point
 * inside the shape). It is BIND_GAP where the line meets the outline squarely, less where it meets it at a slant.
 */
function gapToOutline(target: BindableElement, end: Point, gap: number): number | null {
  let lo = 0, hi = gap + 1;
  if (!onOutline(target, end[0], end[1], hi)) return null;
  for (let i = 0; i < 8; i++) {
    const mid = (lo + hi) / 2;
    if (onOutline(target, end[0], end[1], mid)) hi = mid; else lo = mid;
  }
  return lo;
}

/**
 * The shape a line's end is joined to, when the point is in the gap between that end and the shape's outline, or
 * on the outline beside it. The end stops BIND_GAP short of the outline, inside the pick tolerance, and a line
 * is usually drawn after (above) its shapes: without this, a press on the side of a box where an arrow arrives
 * took the arrow.
 *
 * The shape wins only where its outline is no farther than the line's own stroke plus that gap — measured in the
 * scene, so the same at every zoom. (Measured with the pick tolerance, which is 6 screen px and so 60 scene px
 * at 10%, the shape took a short arrow whole.) On the line itself the line is picked, right up to its end,
 * at whatever slant it meets the outline.
 *
 * Not where something else lies over the shape there (between it and the line in the stacking order): what is
 * out of sight is not picked.
 */
function shapeAtJoinedEnd<T extends DrawElement>(elements: readonly T[], at: number, line: LinearElement, x: number, y: number, tolerance: number): T | null {
  const ends = endPoints(line);
  const gap = BIND_GAP * (line.pxScale ?? 1), reach = tolerance + line.strokeWidth / 2 + gap;
  let toLine: number | null = null;
  for (const [i, binding] of [line.startBinding, line.endBinding].entries()) {
    if (!binding || Math.hypot(x - ends[i][0], y - ends[i][1]) > reach) continue;
    const below = elements.findIndex((el) => el.id === binding.elementId);
    const target = below >= 0 && below < at ? elements[below] : null;
    if (!target || !isBindable(target)) continue;
    if (toLine === null) {
      const [ux, uy] = unturned(line, x, y);
      toLine = Math.max(0, distToPolyline(ux, uy, lineOutline(line), false) - line.strokeWidth / 2);
    }
    const off = gapToOutline(target, ends[i], gap);
    if (off === null || !onOutline(target, x, y, Math.min(tolerance, toLine + off))) continue;
    let covered = false;
    for (let k = below + 1; k < at && !covered; k++) covered = !isLinear(elements[k]) && hitTest(elements[k], x, y, 0);
    if (!covered) return target;
  }
  return null;
}

/**
 * How many em one UTF-16 unit of text is taken to be wide at most, to tell without measuring how far a line of
 * words may reach. Kana and kanji are 1, Latin letters less, an emoji (two units) about 1.2.
 */
const WIDEST_EM = 4;

/**
 * Whether the text at `pos` could be under the (unturned) point at all, told from the number of its characters
 * and lines alone: nothing is measured and nothing laid out. Words may run far out of their shape (a long name
 * above a small box, a middle text of more lines than its box is high), so the reach grows with the text.
 */
function textMayReach(box: { x: number; y: number; width: number; height: number }, center: boolean, text: string, size: number, x: number, y: number): boolean {
  const lineHeight = size * LINE_HEIGHT;
  if (center) {
    // Wrapped to its box (a line is wider only when it is one character), in the middle of it both ways; never
    // more lines than characters.
    const high = (text.length + 1) * lineHeight / 2;
    if (Math.abs(y - (box.y + box.height / 2)) > high) return false;
    return x >= box.x - size * WIDEST_EM && x <= box.x + box.width + size * WIDEST_EM;
  }
  // A side's or corner's: its own lines, begun inside the box and running any way out of it.
  let lines = 1, longest = 0, run = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) { lines++; run = 0; } else if (++run > longest) longest = run;
  }
  const high = lines * lineHeight, wide = longest * size * WIDEST_EM;
  return x >= box.x - wide && x <= box.x + box.width + wide && y >= box.y - high && y <= box.y + box.height + high;
}

/**
 * The point is on one of the texts written in a shape (its labels): on a line of words as it is drawn, not
 * anywhere in the room the text may take (the middle text's room is the whole width of its shape).
 * A text the point is nowhere near is not laid out (see textMayReach): a press goes through every shape of the
 * drawing, and laying out the words of each took a quarter of a second in a drawing of 4,000 boxes.
 */
function onOwnText(el: DrawElement, px: number, py: number, measure: MeasureFn): boolean {
  if (!canHoldLabels(el) || !el.labels) return false;
  const [x, y] = unturned(el, px, py);
  const size = el.labelSize ?? DEFAULT_LABEL_SIZE;
  for (const pos of LABEL_POSITIONS) {
    const text = el.labels[pos];
    if (!text || !textMayReach(labelArea(el, pos), pos === 'center', text, size, x, y)) continue;
    const l = shapeLabelLayout(labelArea(el, pos, measure), pos, text, size, el.labelFont ?? DEFAULT_FONT, measure, paddingOf(el));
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
 *   still dragged by its dot once the line is selected, and the line is picked anywhere along it).
 */
export function pickAt<T extends DrawElement>(elements: readonly T[], x: number, y: number, tolerance = 6, measure?: MeasureFn): T | null {
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i];
    if (!hitTest(el, x, y, tolerance) && !(measure && onOwnText(el, x, y, measure))) continue;
    return isLinear(el) ? shapeAtJoinedEnd(elements, i, el, x, y, tolerance) ?? el : el;
  }
  return null;
}
