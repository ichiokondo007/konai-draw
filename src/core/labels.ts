// Text inside a shape (at nine positions: the middle, the sides, the corners) and a line's label: where it goes
// and how it is laid out. Pure, no DOM: measuring is passed in. Drawing is in render.ts, editing in text.ts.
import { DEFAULT_FONT, isFontId } from './fonts.ts';
import { LINE_HEIGHT, bounds, drawnPoints as wayOf } from './elements.ts';
import type { MeasureFn } from './elements.ts';
import { centerOf, normalizeAngle, outerBounds, rotatePoint } from './rotate.ts';
import { boxShapeOf, directionOf, shapeTextBox } from './shapes.ts';
import { wrapText } from './wrap.ts';
import { PORT_NAME_GAP, PORT_NAME_SIZE, canHoldPorts, portName } from './ports.ts';
import type { BlockArrowElement, Box, DrawElement, FreeshapeElement, ImageElement, LabelPos, LinearElement, Point, ShapeElement } from './types.ts';

export const LABEL_POSITIONS: readonly LabelPos[] = ['center', 'top', 'bottom', 'left', 'right', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight'];
const isLabelPos = (v: unknown): v is LabelPos => LABEL_POSITIONS.some((p) => p === v);

/** Space between a shape's edge and its texts. */
export const LABEL_PADDING = 8;
/** That space in this element. */
export const paddingOf = (el: { pxScale?: number }): number => LABEL_PADDING * (el.pxScale ?? 1);
/** The sides' and corners' texts are this much the size of the middle one. */
const EDGE_SCALE = 0.7;
export const DEFAULT_LABEL_SIZE = 20;
export const DEFAULT_LINE_LABEL_SIZE = 14;
/** A line label beside its line is this far off it. */
export const LINE_LABEL_GAP = 6;
/** The text's colour when the line is なし. */
const NO_LINE_TEXT = '#1e1e1e';
/** Longest text kept from a file. */
const MAX_LABEL = 2000;

/** The kinds that carry text inside them. */
export type LabeledElement = ShapeElement | BlockArrowElement | FreeshapeElement | ImageElement;
export function canHoldLabels(el: DrawElement): el is LabeledElement {
  return el.type === 'rectangle' || el.type === 'diamond' || el.type === 'ellipse' || el.type === 'freeshape' || el.type === 'blockArrow' || el.type === 'image';
}

/** The colour a label is written in: the line's; a shape with no line (なし) writes dark. */
export const labelColor = (el: { strokeColor: string }): string => (el.strokeColor === 'transparent' ? NO_LINE_TEXT : el.strokeColor);

/** The position in `box` a point means: the box cut in three both ways. */
export function labelPosAt(box: Box, x: number, y: number): LabelPos {
  const col = box.width > 0 ? Math.min(2, Math.max(0, Math.floor(((x - box.x) / box.width) * 3))) : 1;
  const row = box.height > 0 ? Math.min(2, Math.max(0, Math.floor(((y - box.y) / box.height) * 3))) : 1;
  const grid: readonly (readonly LabelPos[])[] = [['topLeft', 'top', 'topRight'], ['left', 'center', 'right'], ['bottomLeft', 'bottom', 'bottomRight']];
  return grid[row][col];
}

/**
 * Lines of a label as they are drawn: `x` is where each line is anchored (its left, middle or right by
 * `align`), `y` the top of the first; `width` the widest line (for the edit box), `lineHeight` each line's.
 */
export interface LabelLayout {
  lines: string[];
  fontSize: number;
  fontFamily: string;
  align: 'left' | 'center' | 'right';
  x: number;
  y: number;
  width: number;
  lineHeight: number;
}

/**
 * A shape's text at `pos` laid out in its (unturned) `box`. The middle one wraps to the width inside the
 * padding and sits in the middle both ways; the others keep their own lines, are EDGE_SCALE the size, and are
 * tucked into their corner or side inside the padding (`padding`: an element's own, paddingOf).
 */
export function shapeLabelLayout(box: Box, pos: LabelPos, text: string, size: number, font: string, measure: MeasureFn, padding = LABEL_PADDING): LabelLayout {
  const center = pos === 'center';
  const fontSize = center ? size : Math.round(size * EDGE_SCALE * 10) / 10;
  const m = (line: string) => measure(line, fontSize, font);
  const inner = Math.max(1, box.width - padding * 2);
  const lines = center ? wrapText(text, inner, m) : text.split('\n');
  const lineHeight = fontSize * LINE_HEIGHT;
  const total = lines.length * lineHeight;
  const left = pos === 'left' || pos === 'topLeft' || pos === 'bottomLeft';
  const right = pos === 'right' || pos === 'topRight' || pos === 'bottomRight';
  const top = pos === 'top' || pos === 'topLeft' || pos === 'topRight';
  const bottom = pos === 'bottom' || pos === 'bottomLeft' || pos === 'bottomRight';
  const align = left ? 'left' : right ? 'right' : 'center';
  const x = left ? box.x + padding : right ? box.x + box.width - padding : box.x + box.width / 2;
  const y = top ? box.y + padding : bottom ? box.y + box.height - padding - total : box.y + box.height / 2 - total / 2;
  const width = center ? inner : Math.max(fontSize, ...lines.map(m));
  return { lines, fontSize, fontFamily: font, align, x, y, width, lineHeight };
}

/** The line's points where they are drawn (its angle folded in). */
function drawnPoints(el: LinearElement): Point[] {
  const angle = normalizeAngle(el.angle);
  const c = centerOf(el);
  return wayOf(el).map(([px, py]): Point => (angle ? rotatePoint([el.x + px, el.y + py], c, angle) : [el.x + px, el.y + py]));
}

/** Where a line's label is (`labelAt`; else its middle: an elbow's middle section, or half its length), and the way its stretch there runs. */
function lineMiddle(el: LinearElement): { at: Point; level: boolean } | null {
  const pts = drawnPoints(el);
  if (pts.length < 2) return null;
  const level = (a: Point, b: Point) => Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]);
  if (el.labelAt === undefined && el.route === 'elbow' && pts.length === 4) {
    const [a, b] = [pts[1], pts[2]];
    return { at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], level: level(a, b) };
  }
  const lengths = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  let rest = lengths.reduce((t, l) => t + l, 0) * (el.labelAt ?? 0.5);
  for (let i = 0; i < lengths.length; i++) {
    if (rest <= lengths[i] || i === lengths.length - 1) {
      const t = lengths[i] > 0 ? Math.min(1, rest / lengths[i]) : 0;
      const [a, b] = [pts[i], pts[i + 1]];
      return { at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], level: level(a, b) };
    }
    rest -= lengths[i];
  }
  return null;
}

/**
 * A line's label laid out at its middle: beside it (above a level stretch, right of an upright one) or on it,
 * centred. Null when it has none.
 */
export function lineLabelLayout(el: LinearElement, measure: MeasureFn): LabelLayout | null {
  if (!el.label) return null;
  const mid = lineMiddle(el);
  if (!mid) return null;
  const fontSize = el.labelSize ?? DEFAULT_LINE_LABEL_SIZE;
  const font = el.labelFont ?? DEFAULT_FONT;
  const lines = el.label.split('\n');
  const lineHeight = fontSize * LINE_HEIGHT;
  const total = lines.length * lineHeight;
  const width = Math.max(fontSize, ...lines.map((l) => measure(l, fontSize, font)));
  const [ax, ay] = mid.at;
  const base = { lines, fontSize, fontFamily: font, width, lineHeight }, gap = LINE_LABEL_GAP * (el.pxScale ?? 1);
  if (el.labelSide === 'on') return { ...base, align: 'center', x: ax, y: ay - total / 2 };
  if (mid.level) return { ...base, align: 'center', x: ax, y: ay - gap - total };
  return { ...base, align: 'left', x: ax + gap, y: ay - total / 2 };
}

/** The biggest words a file may give. */
export const MAX_LABEL_SIZE = 400;
/** A size of words as a file may give it. */
export const isSize = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= MAX_LABEL_SIZE;
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= MAX_LABEL;

/** A shape's label fields read from a file: known positions with text only, a positive size, a known font. */
export function readLabelFields(raw: Readonly<Record<string, unknown>>): Pick<LabeledElement, 'labels' | 'labelSize' | 'labelFont'> {
  const out: Pick<LabeledElement, 'labels' | 'labelSize' | 'labelFont'> = {};
  const given: unknown = raw.labels;
  if (given && typeof given === 'object') {
    const labels: Partial<Record<LabelPos, string>> = {};
    for (const [k, v] of Object.entries(given)) if (isLabelPos(k) && isText(v)) labels[k] = v;
    if (Object.keys(labels).length) out.labels = labels;
  }
  if (isSize(raw.labelSize)) out.labelSize = raw.labelSize;
  if (isFontId(raw.labelFont)) out.labelFont = raw.labelFont;
  return out;
}

/** A line's label fields read from a file. */
export function readLineLabelFields(raw: Readonly<Record<string, unknown>>): Pick<LinearElement, 'label' | 'labelSide' | 'labelAt' | 'labelSize' | 'labelFont'> {
  const out: Pick<LinearElement, 'label' | 'labelSide' | 'labelAt' | 'labelSize' | 'labelFont'> = {};
  if (isText(raw.label)) out.label = raw.label;
  if (raw.labelSide === 'beside' || raw.labelSide === 'on') out.labelSide = raw.labelSide;
  if (typeof raw.labelAt === 'number' && raw.labelAt >= 0 && raw.labelAt <= 1) out.labelAt = raw.labelAt;
  if (isSize(raw.labelSize)) out.labelSize = raw.labelSize;
  if (isFontId(raw.labelFont)) out.labelFont = raw.labelFont;
  return out;
}

/** Where a label being edited sits: one of a shape's positions, or a line's label. */
export type LabelSlot = LabelPos | 'line';

/** The text of one label of an element ('' when it has none there, or cannot carry it). */
export function labelOf(el: DrawElement, slot: LabelSlot): string {
  if (slot === 'line') return el.type === 'line' || el.type === 'arrow' ? el.label ?? '' : '';
  return canHoldLabels(el) ? el.labels?.[slot] ?? '' : '';
}

/**
 * The element with one label set; a text that is only spaces takes that label away (and with the last one,
 * the whole field). An element that cannot carry it is returned as it is.
 */
export function withLabel<T extends DrawElement>(el: T, slot: LabelSlot, text: string): T {
  const empty = text.trim() === '';
  if (slot === 'line') {
    if (el.type !== 'line' && el.type !== 'arrow') return el;
    if (!empty) return { ...el, label: text };
    const { label: _drop, labelAt: _at, ...rest } = el;
    return sameKind(el, rest) ? rest : el;
  }
  if (!canHoldLabels(el)) return el;
  const labels: Partial<Record<LabelPos, string>> = { ...el.labels };
  if (empty) delete labels[slot];
  else labels[slot] = text;
  if (Object.keys(labels).length) return { ...el, labels };
  const { labels: _none, ...rest } = el;
  return sameKind(el, rest) ? rest : el;
}

/** `next` is `el` with a field taken away: the same kind of element. */
const sameKind = <T extends DrawElement>(el: T, next: object): next is T => 'type' in next && next.type === el.type;

/** The box a laid-out label takes, in the frame it was laid out in. */
function layoutBox(l: LabelLayout): Box {
  const left = l.align === 'left' ? l.x : l.align === 'right' ? l.x - l.width : l.x - l.width / 2;
  return { x: left, y: l.y, width: l.width, height: l.lines.length * l.lineHeight };
}

/**
 * The boxes (in the scene, turned with their shape) that an element's labels take up: a line's beside its
 * line, a side's or corner's that runs past its shape. For an export to keep them whole.
 */
export function labelBoxes(el: DrawElement, measure: MeasureFn): Box[] {
  if (el.type === 'line' || el.type === 'arrow') {
    const l = lineLabelLayout(el, measure);
    return l ? [layoutBox(l)] : [];
  }
  if (!canHoldLabels(el) || !el.labels) return [];
  const box = el.type === 'freeshape' ? freeshapeBox(el) : { x: el.x, y: el.y, width: el.width, height: el.height };
  const angle = normalizeAngle(el.angle);
  const c = centerOf(el);
  const out: Box[] = [];
  for (const pos of LABEL_POSITIONS) {
    const text = el.labels[pos];
    if (!text) continue;
    // The middle text goes where the shape has room for it (its own form, its ports' names).
    const b = layoutBox(shapeLabelLayout(pos === 'center' ? labelArea(el, pos, measure) : box, pos, text, el.labelSize ?? DEFAULT_LABEL_SIZE, el.labelFont ?? DEFAULT_FONT, measure, paddingOf(el)));
    if (!angle) { out.push(b); continue; }
    const corners: Point[] = [[b.x, b.y], [b.x + b.width, b.y], [b.x + b.width, b.y + b.height], [b.x, b.y + b.height]].map((p): Point => rotatePoint([p[0], p[1]], c, angle));
    const xs = corners.map((p) => p[0]), ys = corners.map((p) => p[1]);
    out.push({ x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) });
  }
  return out;
}

/**
 * The box a label of `el` at `pos` is laid out in: its own box, but for the middle text — of a rectangle drawn as
 * another shape, which goes where that shape has room for it (see shapeTextBox); and of a shape with connection
 * points, which keeps clear of the names written inside its left and right sides (when `measure` is given).
 */
export function labelArea(el: DrawElement, pos: LabelPos, measure?: MeasureFn): Box {
  const shape = boxShapeOf(el);
  const box = shape && pos === 'center' ? shapeTextBox(shape, bounds(el), directionOf(el)) : el.type === 'freeshape' ? freeshapeBox(el) : bounds(el);
  if (pos !== 'center' || !measure || !canHoldPorts(el) || !el.ports?.length) return box;
  const font = el.labelFont ?? DEFAULT_FONT;
  const room = (side: 'left' | 'right'): number => {
    const names = (el.ports ?? []).filter((p) => p.side === side).map(portName).filter((n) => n !== '');
    return names.length ? Math.max(...names.map((n) => measure(n, PORT_NAME_SIZE, font))) + PORT_NAME_GAP : 0;
  };
  const left = room('left'), right = room('right');
  // Never squeezed to nothing: a shape too narrow for both keeps a third of its width for its text.
  const width = Math.max(box.width / 3, box.width - left - right);
  const x = Math.min(Math.max(box.x + left, box.x), box.x + box.width - width);
  return { ...box, x, width };
}

/**
 * Whether the element's labels are held by it (2 px of slack): each by its box as drawn, and the middle text of
 * a rectangle drawn as another shape also by that shape's room for text.
 */
export function labelsFit(el: DrawElement, measure: MeasureFn): boolean {
  if (!canHoldLabels(el) || !el.labels) return true;
  const grown = (b: Box): Box => ({ x: b.x - 2, y: b.y - 2, width: b.width + 4, height: b.height + 4 });
  const holds = (a: Box, b: Box): boolean => a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height;
  const outer = grown(outerBounds(el));
  if (labelBoxes(el, measure).some((l) => !holds(outer, l))) return false;
  const shape = boxShapeOf(el), text = el.labels.center;
  if (!shape || !text) return true;
  const area = shapeTextBox(shape, bounds(el), directionOf(el));
  return holds(grown(area), layoutBox(shapeLabelLayout(area, 'center', text, el.labelSize ?? DEFAULT_LABEL_SIZE, el.labelFont ?? DEFAULT_FONT, measure, paddingOf(el))));
}

/**
 * The box a freeshape's texts are laid out in, unturned: its extent — a curve's: the extent of its points, which
 * the outline runs through (a cloud's bumps bulge out past them, so a text at the top stays inside the cloud).
 */
function freeshapeBox(el: FreeshapeElement): Box {
  if (el.form !== 'curve' || !el.handles) return bounds(el);
  const xs = el.points.map((p) => p[0]), ys = el.points.map((p) => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x: el.x + x, y: el.y + y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}
