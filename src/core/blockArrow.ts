// The block arrow: its outline, drawing one by dragging, and its two yellow handles. Pure, no DOM
// (drawing is in render.ts). A block arrow points along +x inside its box; other directions are its angle.
import { newElement } from './elements.ts';
import type { Rng } from './elements.ts';
import { centerOf, normalizeAngle, rotatePoint } from './rotate.ts';
import type { BlockArrowElement, ElementStyle, Point } from './types.ts';

export const DEFAULT_HEAD_RATIO = 0.35;
export const DEFAULT_SHAFT_RATIO = 0.5;
/** The head's length over the whole length. */
export const HEAD_RATIO_RANGE: Readonly<{ min: number; max: number }> = Object.freeze({ min: 0.1, max: 0.9 });
/** The shaft's thickness over the whole thickness. */
export const SHAFT_RATIO_RANGE: Readonly<{ min: number; max: number }> = Object.freeze({ min: 0.1, max: 1 });
/** Two heads together are never longer than the arrow: each is at most half of it. */
const DOUBLE_HEAD_MAX = 0.5;

/** The next block arrow's direction, kept apart from the shapes' next style. */
export type BlockArrowStyle = Pick<BlockArrowElement, 'double'>;
export const DEFAULT_BLOCK_ARROW_STYLE: Readonly<BlockArrowStyle> = Object.freeze({ double: false });

const isFields = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
/** A finite number within the range, else the fallback. */
const ratio = (v: unknown, range: Readonly<{ min: number; max: number }>, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= range.min && v <= range.max ? v : fallback;

/** A block arrow direction from saved or pasted fields: a missing or damaged one is the fallback's. */
export function readBlockArrowStyle(raw: unknown, fallback: Readonly<BlockArrowStyle> = DEFAULT_BLOCK_ARROW_STYLE): BlockArrowStyle {
  const r = isFields(raw) ? raw : {};
  return { double: typeof r.double === 'boolean' ? r.double : fallback.double };
}

/** A block arrow's own fields read from a file: ratios out of range and a missing direction are the defaults. */
export function readBlockArrowShape(raw: Readonly<Record<string, unknown>>): Pick<BlockArrowElement, 'headRatio' | 'shaftRatio' | 'double'> {
  return {
    headRatio: ratio(raw.headRatio, HEAD_RATIO_RANGE, DEFAULT_HEAD_RATIO),
    shaftRatio: ratio(raw.shaftRatio, SHAFT_RATIO_RANGE, DEFAULT_SHAFT_RATIO),
    double: typeof raw.double === 'boolean' ? raw.double : false,
  };
}

/** A block arrow of no size at x, y, with the default head and shaft; sized by the drag that follows. */
export function createBlockArrow(
  x: number, y: number, style: Partial<ElementStyle> = {}, shape: Readonly<BlockArrowStyle> = DEFAULT_BLOCK_ARROW_STYLE, rng: Rng = Math.random,
): BlockArrowElement {
  return { ...newElement('blockArrow', x, y, style, rng), headRatio: DEFAULT_HEAD_RATIO, shaftRatio: DEFAULT_SHAFT_RATIO, ...readBlockArrowStyle(shape) };
}

/** The head's length as drawn: two heads are shrunk to half the length each at most. */
export function headLength(el: Pick<BlockArrowElement, 'width' | 'headRatio' | 'double'>): number {
  return el.width * (el.double ? Math.min(el.headRatio, DOUBLE_HEAD_MAX) : el.headRatio);
}

const samePoint = (a: Point, b: Point): boolean => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;

/** The points with each run of equal neighbours (the last and the first too) kept once. */
function withoutRepeats(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) if (!out.length || !samePoint(out[out.length - 1], p)) out.push(p);
  while (out.length > 1 && samePoint(out[0], out[out.length - 1])) out.pop();
  return out;
}

/** The outline, clockwise from the tail, in the arrow's own (unturned) frame: pointing along +x in its box. */
export function blockArrowPoints(el: BlockArrowElement): Point[] {
  const { x, y, width: w, height: h } = el;
  const hl = headLength(el);
  const cy = y + h / 2;
  const s = (h * el.shaftRatio) / 2;
  const back = x + w - hl;
  if (!el.double) {
    return withoutRepeats([[x, cy - s], [back, cy - s], [back, y], [x + w, cy], [back, y + h], [back, cy + s], [x, cy + s]]);
  }
  // The heads meet in the middle: no shaft is left.
  if (back - (x + hl) < 1e-9) return withoutRepeats([[x, cy], [x + w / 2, y], [x + w, cy], [x + w / 2, y + h]]);
  return withoutRepeats([
    [x, cy], [x + hl, y], [x + hl, cy - s], [back, cy - s], [back, y],
    [x + w, cy], [back, y + h], [back, cy + s], [x + hl, cy + s], [x + hl, y + h],
  ]);
}

/**
 * The arrow drawn by a drag from (x0, y0) to (x1, y1): it points along the drag's longer side, with the
 * tail at the start and the tip at the end; its length is that side, its thickness the other.
 */
/** A drag thinner than this many screen pixels across is a straight stroke: it gets DEFAULT_THICKNESS. */
const THIN_DRAG = 12;
/** Thickness given to a straight stroke, at most THIN_SHARE of its length. */
const DEFAULT_THICKNESS = 40;
const THIN_SHARE = 0.6;

export function blockArrowFromDrag(el: BlockArrowElement, x0: number, y0: number, x1: number, y1: number, zoom = 1): BlockArrowElement {
  const dx = x1 - x0, dy = y1 - y0;
  const along = Math.abs(dx) >= Math.abs(dy);
  const length = along ? Math.abs(dx) : Math.abs(dy);
  const across = along ? Math.abs(dy) : Math.abs(dx);
  // Drawing an arrow as one straight stroke is natural; it must not come out flat and invisible.
  const thickness = across * zoom < THIN_DRAG ? Math.min(DEFAULT_THICKNESS, length * THIN_SHARE) : across;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const angle = along ? (dx >= 0 ? 0 : Math.PI) : dy > 0 ? Math.PI / 2 : (3 * Math.PI) / 2;
  return { ...el, x: cx - length / 2, y: cy - thickness / 2, width: length, height: thickness, angle };
}

/** A drag smaller than this many screen pixels both ways is a click. */
const CLICK_SIZE = 3;

/** True when the arrow drawn at `zoom` was only a click (under CLICK_SIZE screen pixels both ways): nothing is made. */
export const blockArrowIsClick = (el: Pick<BlockArrowElement, 'width' | 'height'>, zoom: number): boolean =>
  el.width * zoom < CLICK_SIZE && el.height * zoom < CLICK_SIZE;

/** The two yellow handles: the head's length and the shaft's thickness. */
export type BlockArrowHandle = 'head' | 'shaft';

/** `v` kept `inset` inside [lo, lo + len]; the middle when the span is too short for that. */
const inside = (v: number, lo: number, len: number, inset: number): number =>
  len >= 2 * inset ? clamp(v, lo + inset, lo + len - inset) : lo + len / 2;

/**
 * Where the yellow handles are drawn (turned with the arrow): the head's at the corner where the shaft
 * meets the (front) head, the shaft's in the middle of the shaft's top edge. Each is kept `inset` (scene
 * units) inside the box, clear of the frame's own handles on its edges.
 */
export function blockArrowHandles(el: BlockArrowElement, inset = 0): Record<BlockArrowHandle, Point> {
  const { x, y, width: w, height: h } = el;
  const hl = headLength(el);
  const top = y + h / 2 - (h * el.shaftRatio) / 2;
  const back = x + w - hl;
  const start = el.double ? x + hl : x;
  const place = (px: number, py: number): Point => [inside(px, x, w, inset), inside(py, y, h, inset)];
  const head = place(back, top);
  const shaft = place((start + back) / 2, top);
  const angle = normalizeAngle(el.angle);
  if (!angle) return { head, shaft };
  const c = centerOf(el);
  return { head: rotatePoint(head, c, angle), shaft: rotatePoint(shaft, c, angle) };
}

/**
 * The arrow after its yellow handle was dragged by (dx, dy) on screen axes, in scene units. The move is
 * taken along the arrow's own axes: the head handle along its length (towards the tail lengthens the
 * head), the shaft handle across it (away from the middle thickens the shaft). The ratios are clamped;
 * two heads never pass the middle.
 */
export function dragBlockArrowHandle(el: BlockArrowElement, handle: BlockArrowHandle, dx: number, dy: number): BlockArrowElement {
  const angle = normalizeAngle(el.angle);
  const [ldx, ldy] = angle ? rotatePoint([dx, dy], [0, 0], -angle) : [dx, dy];
  if (handle === 'head') {
    if (!(el.width > 0)) return el;
    const max = el.double ? DOUBLE_HEAD_MAX : HEAD_RATIO_RANGE.max;
    // Started from the head as drawn, so a two-way arrow saved with a long head answers at once.
    return { ...el, headRatio: clamp(headLength(el) / el.width - ldx / el.width, HEAD_RATIO_RANGE.min, max) };
  }
  if (!(el.height > 0)) return el;
  return { ...el, shaftRatio: clamp(el.shaftRatio - (2 * ldy) / el.height, SHAFT_RATIO_RANGE.min, SHAFT_RATIO_RANGE.max) };
}

/** Screen pixels the yellow handles keep inside the frame, clear of the frame's own handles on its edges. */
export const HANDLE_INSET = 16;
/** Screen pixels from a yellow handle's centre within which a press takes it. */
export const HANDLE_REACH = 7;

/** The yellow handles as drawn at `zoom`. */
export const blockArrowHandlesAt = (el: BlockArrowElement, zoom: number): Record<BlockArrowHandle, Point> => blockArrowHandles(el, HANDLE_INSET / zoom);

/** The order the yellow handles are looked for in. */
const HANDLE_ORDER: readonly BlockArrowHandle[] = ['head', 'shaft'];

/** The yellow handle under the scene point at `zoom`, or null; the head's wins where the two meet. */
export function pickBlockArrowHandle(el: BlockArrowElement, px: number, py: number, zoom: number): BlockArrowHandle | null {
  const pos = blockArrowHandlesAt(el, zoom);
  const reach = HANDLE_REACH / zoom;
  for (const name of HANDLE_ORDER) {
    if (Math.hypot(px - pos[name][0], py - pos[name][1]) <= reach) return name;
  }
  return null;
}
