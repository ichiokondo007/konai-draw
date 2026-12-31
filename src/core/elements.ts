// Element model. Pure functions, no DOM.
import { flattenCurve } from './bezier.ts';
import { DEFAULT_FONT } from './fonts.ts';
import { lookFor } from './look.ts';
import type {
  BlurElement, Box, DrawElement, ElementStyle, ElementType, FreedrawElement, FreeshapeElement, ImageElement, LinearElement, LinearType, Point,
  PointsElement, ShapeElement, ShapeType, Size, StyleProp, TextElement,
} from './types.ts';

export const DEFAULT_STYLE: Readonly<ElementStyle> = Object.freeze({
  strokeColor: '#1e1e1e',
  backgroundColor: 'transparent',
  fillStyle: 'solid',
  strokeWidth: 2,
  strokeStyle: 'solid',
  roughness: 1,
  rounded: true,
  opacity: 100,
});

export const SHAPE_TYPES: readonly ShapeType[] = ['rectangle', 'diamond', 'ellipse'];
export const LINEAR_TYPES: readonly LinearType[] = ['line', 'arrow'];
/** Every element type, once. */
export const ELEMENT_TYPES = ['rectangle', 'diamond', 'ellipse', 'blockArrow', 'brace', 'freeshape', 'line', 'arrow', 'freedraw', 'highlight', 'text', 'image', 'note', 'blur', 'effect', 'table', 'mermaid'] as const satisfies readonly ElementType[];
// Does not compile when ElementType gains a type that ELEMENT_TYPES lacks.
const everyTypeListed: [Exclude<ElementType, (typeof ELEMENT_TYPES)[number]>] extends [never] ? true : never = true;
void everyTypeListed;
/** Which style-panel fields make sense for which element types. */
export const STYLE_SECTIONS: Readonly<Record<ElementType, readonly StyleProp[]>> = Object.freeze({
  rectangle: ['strokeColor', 'backgroundColor', 'fillStyle', 'fillDensity', 'fillAngle', 'strokeWidth', 'strokeStyle', 'roughness', 'rounded', 'cornerRadius', 'labelSize', 'opacity'],
  diamond: ['strokeColor', 'backgroundColor', 'fillStyle', 'fillDensity', 'fillAngle', 'strokeWidth', 'strokeStyle', 'roughness', 'labelSize', 'opacity'],
  ellipse: ['strokeColor', 'backgroundColor', 'fillStyle', 'fillDensity', 'fillAngle', 'strokeWidth', 'strokeStyle', 'roughness', 'labelSize', 'opacity'],
  // A rectangle's rows without the corners (always sharp), and its direction.
  blockArrow: ['strokeColor', 'backgroundColor', 'fillStyle', 'fillDensity', 'fillAngle', 'strokeWidth', 'strokeStyle', 'roughness', 'double', 'labelSize', 'opacity'],
  // A line's rows, and where its point faces.
  brace: ['strokeColor', 'strokeWidth', 'strokeStyle', 'roughness', 'direction', 'opacity'],
  // A shape's rows without corners (the background only for kinds with closed marks; see panel.ts).
  effect: ['strokeColor', 'backgroundColor', 'fillStyle', 'fillDensity', 'fillAngle', 'strokeWidth', 'strokeStyle', 'roughness', 'opacity'],
  // A rectangle's rows without its corners; its form (by hand, straight, level and upright, ellipse) and its own
  // corners (shown for straight and level-and-upright only).
  freeshape: ['strokeColor', 'backgroundColor', 'fillStyle', 'fillDensity', 'fillAngle', 'strokeWidth', 'strokeStyle', 'roughness', 'form', 'roundCorners', 'labelSize', 'opacity'],
  // A line's look, its route and turns (round only for an elbow), and its two ends' arrowheads.
  arrow: ['strokeColor', 'strokeWidth', 'strokeStyle', 'roughness', 'route', 'corners', 'startArrowhead', 'endArrowhead', 'arrowheadSize', 'labelSize', 'labelSide', 'opacity'],
  line: ['strokeColor', 'strokeWidth', 'strokeStyle', 'roughness', 'route', 'corners', 'startArrowhead', 'endArrowhead', 'arrowheadSize', 'labelSize', 'labelSide', 'opacity'],
  freedraw: ['strokeColor', 'strokeWidth', 'strokeStyle', 'smooth', 'opacity'],
  // Its own colours and widths (see highlight.ts); always a smooth, solid band.
  highlight: ['strokeColor', 'strokeWidth', 'opacity'],
  text: ['strokeColor', 'fontFamily', 'opacity'],
  image: ['labelSize', 'opacity'],
  note: ['strokeColor', 'backgroundColor', 'fontFamily', 'roughness', 'rounded', 'cornerRadius', 'opacity'],
  // Never see-through: a blur that let the original show would hide nothing.
  blur: ['mode', 'strength'],
  // A rectangle's rows (round = the outer corners), and its text's size and font.
  table: ['strokeColor', 'backgroundColor', 'fillStyle', 'fillDensity', 'fillAngle', 'strokeWidth', 'strokeStyle', 'roughness', 'rounded', 'cornerRadius', 'tableHeader', 'labelSize', 'fontFamily', 'cellAlign', 'cellBold', 'cellItalic', 'opacity'],
  // Drawn from its text: a rectangle's rows without the kind of line and the corners, which the text says, and its words' size and font (see mermaidLook.ts).
  mermaid: ['strokeColor', 'fontFamily', 'labelSize', 'backgroundColor', 'fillStyle', 'fillDensity', 'fillAngle', 'strokeWidth', 'roughness', 'opacity'],
});
export const LINE_HEIGHT = 1.25;
export const DEFAULT_FONT_SIZE = 20;
const MIN_SIZE = 3;

const ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** A random number in [0, 1), like Math.random. */
export type Rng = () => number;
/** Width of one line of text in the given size and font. */
export type MeasureFn = (line: string, fontSize: number, fontFamily: string) => number;

export function randomId(rng: Rng = Math.random): string {
  let id = '';
  for (let i = 0; i < 16; i++) id += ID_CHARS[Math.floor(rng() * ID_CHARS.length)];
  return id;
}

export function randomSeed(rng: Rng = Math.random): number {
  return 1 + Math.floor(rng() * (2 ** 31 - 1));
}

export function hasPoints(el: DrawElement): el is PointsElement {
  return el.type === 'line' || el.type === 'arrow' || el.type === 'freedraw' || el.type === 'freeshape' || el.type === 'highlight';
}

/** The fields every element starts with. */
/** The kinds that may have no line (なし), their background showing them: the shapes. */
const NO_STROKE_TYPES: readonly ElementType[] = ['rectangle', 'diamond', 'ellipse', 'blockArrow', 'freeshape'];
export const canDropStroke = (type: ElementType): boolean => NO_STROKE_TYPES.includes(type);

/**
 * The style an element of `type` is drawn with: the shapes' next line may be なし, and anything else drawn with
 * it would not be seen, so it gets the default line. The same object when nothing changes.
 */
export function styleFor<S extends Partial<ElementStyle>>(type: ElementType, style: S): S {
  return style.strokeColor === 'transparent' && !canDropStroke(type) ? { ...style, strokeColor: DEFAULT_STYLE.strokeColor } : style;
}

export function newElement<T extends ElementType>(type: T, x: number, y: number, style: Partial<ElementStyle>, rng: Rng) {
  const line = styleFor(type, style).strokeColor === style.strokeColor ? {} : { strokeColor: DEFAULT_STYLE.strokeColor };
  // What the kind has no use for (a radius without corners) is not carried.
  const own = lookFor(type, { ...DEFAULT_STYLE, ...style });
  return {
    id: randomId(rng),
    type,
    x,
    y,
    width: 0,
    height: 0,
    angle: 0,
    seed: randomSeed(rng),
    ...own,
    ...line,
  };
}

export function createElement(type: ShapeType, x: number, y: number, style?: Partial<ElementStyle>, rng?: Rng): ShapeElement;
export function createElement(type: LinearType, x: number, y: number, style?: Partial<ElementStyle>, rng?: Rng): LinearElement;
export function createElement(type: 'freedraw', x: number, y: number, style?: Partial<ElementStyle>, rng?: Rng): FreedrawElement;
/** One point, like a pen stroke; it becomes a closed shape when the drag ends near its start (see freeshape.ts). */
export function createElement(type: 'freeshape', x: number, y: number, style?: Partial<ElementStyle>, rng?: Rng): FreeshapeElement;
export function createElement(type: 'text', x: number, y: number, style?: Partial<ElementStyle>, rng?: Rng): TextElement;
/** A smooth, medium blur; always opaque, whatever `style` says. */
export function createElement(type: 'blur', x: number, y: number, style?: Partial<ElementStyle>, rng?: Rng): BlurElement;
export function createElement(type: Exclude<ElementType, 'image' | 'note' | 'blockArrow' | 'brace' | 'highlight' | 'effect' | 'table' | 'mermaid'>, x: number, y: number, style?: Partial<ElementStyle>, rng?: Rng): DrawElement;
export function createElement(
  type: Exclude<ElementType, 'image' | 'note' | 'blockArrow' | 'brace' | 'highlight' | 'effect' | 'table' | 'mermaid'>, x: number, y: number, style: Partial<ElementStyle> = {}, rng: Rng = Math.random,
): DrawElement {
  const el = newElement(type, x, y, style, rng);
  if (type === 'freedraw') return { ...el, type, points: [[0, 0]] };
  if (type === 'freeshape') return { ...el, type, points: [[0, 0]], form: 'hand', roundCorners: false };
  const route: Pick<LinearElement, 'startArrowhead' | 'route' | 'corners' | 'bend'> = { startArrowhead: null, route: 'straight', corners: 'sharp', bend: 0.5 };
  if (type === 'line') return { ...el, type, points: [[0, 0]], endArrowhead: null, ...route, startBinding: null, endBinding: null };
  if (type === 'arrow') return { ...el, type, points: [[0, 0]], endArrowhead: 'arrow', ...route, startBinding: null, endBinding: null };
  if (type === 'text') {
    return { ...el, type, text: '', fontSize: DEFAULT_FONT_SIZE, textAlign: 'left', fontFamily: DEFAULT_FONT };
  }
  if (type === 'blur') return { ...el, type, opacity: 100, mode: 'blur', strength: 'medium' };
  return { ...el, type };
}

/** An image placed at x, y with the given size; the picture itself lives in the file store under `fileId`. */
export function createImageElement(fileId: string, x: number, y: number, width: number, height: number, rng: Rng = Math.random): ImageElement {
  return { ...newElement('image', x, y, {}, rng), fileId, width, height };
}

export function pointsExtent(points: readonly Point[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [px, py] of points) {
    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (px > maxX) maxX = px;
    if (py > maxY) maxY = py;
  }
  return { minX, minY, maxX, maxY };
}

export function sizeFromDrag<T extends DrawElement>(el: T, x0: number, y0: number, x1: number, y1: number): T {
  if (el.type === 'line' || el.type === 'arrow') {
    return {
      ...el,
      x: x0,
      y: y0,
      points: [[0, 0], [x1 - x0, y1 - y0]],
      width: Math.abs(x1 - x0),
      height: Math.abs(y1 - y0),
    };
  }
  return {
    ...el,
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    width: Math.abs(x1 - x0),
    height: Math.abs(y1 - y0),
  };
}

/** As sizeFromDrag, but as wide as high: the longer way of the drag is the size, from where it began towards the pointer. */
export function squareFromDrag<T extends DrawElement>(el: T, x0: number, y0: number, x1: number, y1: number): T {
  const size = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  return { ...el, x: x1 < x0 ? x0 - size : x0, y: y1 < y0 ? y0 - size : y0, width: size, height: size };
}

export function addPoint<T extends PointsElement>(el: T, x: number, y: number): T {
  const points: Point[] = [...el.points, [x - el.x, y - el.y]];
  const e = pointsExtent(points);
  return { ...el, points, width: e.maxX - e.minX, height: e.maxY - e.minY };
}

export function isTooSmall(el: DrawElement): boolean {
  if (el.type === 'text') return el.text.trim() === '';
  if (el.type === 'freedraw' || el.type === 'highlight') return el.points.length < 2;
  if (el.type === 'freeshape') return el.points.length < 3;
  if (el.type === 'line' || el.type === 'arrow') {
    const [ax, ay] = el.points[0];
    const [bx, by] = el.points[el.points.length - 1];
    return Math.hypot(bx - ax, by - ay) < MIN_SIZE;
  }
  return el.width < MIN_SIZE && el.height < MIN_SIZE;
}

/** The flattened ways of elements shaped by handles, kept per element (elements are never changed in place). */
const drawnWays = new WeakMap<DrawElement, Point[]>();

/**
 * An element's points as it is drawn, relative to its x, y: a curve shaped by handles (a line's, or a freeshape's
 * outline; see bezier.ts) cut into small steps, anything else its own points.
 */
export function drawnPoints(el: PointsElement): readonly Point[] {
  if ((el.type !== 'line' && el.type !== 'arrow' && el.type !== 'freeshape') || !el.handles) return el.points;
  let way = drawnWays.get(el);
  if (!way) drawnWays.set(el, way = flattenCurve(el.points, el.handles, el.type === 'freeshape'));
  return way;
}

export function bounds(el: DrawElement): Box {
  if (hasPoints(el) && el.points && el.points.length) {
    // A shaped curve bulges past its points: its box is that of the curve.
    const e = pointsExtent(drawnPoints(el));
    return { x: el.x + e.minX, y: el.y + e.minY, width: e.maxX - e.minX, height: e.maxY - e.minY };
  }
  return { x: el.x, y: el.y, width: el.width, height: el.height };
}

export function unionBounds(elements: readonly DrawElement[]): Box | null {
  if (!elements.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const el of elements) {
    const b = bounds(el);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function measureText(el: Pick<TextElement, 'text' | 'fontSize' | 'fontFamily'>, measure: MeasureFn): Size {
  const lines = el.text.split('\n');
  let width = 0;
  for (const line of lines) width = Math.max(width, measure(line, el.fontSize, el.fontFamily));
  return { width, height: lines.length * el.fontSize * LINE_HEIGHT };
}

/**
 * Re-measure every text; boxes off by half a pixel or more get the measured size. `adjust(before, after)`
 * may move the resized text (a turned text keeps its turned corner).
 * Returns the new list, or null when nothing changed.
 */
export function refitTexts(
  elements: readonly DrawElement[],
  measure: MeasureFn,
  adjust: (before: TextElement, after: TextElement) => TextElement = (before, after) => after,
): DrawElement[] | null {
  let changed = false;
  const next = elements.map((el) => {
    if (el.type !== 'text') return el;
    const size = measureText(el, measure);
    if (Math.abs(size.width - el.width) < 0.5 && Math.abs(size.height - el.height) < 0.5) return el;
    changed = true;
    return adjust(el, { ...el, ...size });
  });
  return changed ? next : null;
}

export function placeText(clickX: number, clickY: number, fontSize: number): { x: number; y: number } {
  return { x: clickX, y: clickY - (fontSize * LINE_HEIGHT) / 2 };
}
