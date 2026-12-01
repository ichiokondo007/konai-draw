// The highlighter: its colours and widths, the next highlight's style, and making a stroke. Pure, no DOM
// (drawing, with multiply, is in render.ts).
import { bounds, newElement } from './elements.ts';
import { normalizeHex } from './color.ts';
import type { Rng } from './elements.ts';
import type { ElementStyle, HighlightElement, Point } from './types.ts';

/** The style panel's highlighter colours: yellow (the default), green, blue, pink and orange. */
export const HIGHLIGHT_COLORS: readonly string[] = Object.freeze(['#ffd43b', '#8ce99a', '#74c0fc', '#faa2c1', '#ffc078']);
/** The three widths, in scene units: thin (to underline), medium (the default) and thick (a band behind a heading). */
export const HIGHLIGHT_WIDTHS: readonly number[] = Object.freeze([8, 16, 28]);

/** The next highlight's style, kept apart from the shapes', notes' and blurs' next styles. */
export type HighlightStyle = Pick<ElementStyle, 'strokeColor' | 'strokeWidth' | 'opacity'>;
export const DEFAULT_HIGHLIGHT_STYLE: Readonly<HighlightStyle> = Object.freeze({ strokeColor: '#ffd43b', strokeWidth: 16, opacity: 100 });

const isFields = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';

/** The nearest of the three widths (the thinner on a tie); anything not a positive number is the fallback. */
export function highlightWidth(v: unknown, fallback: number = DEFAULT_HIGHLIGHT_STYLE.strokeWidth): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return fallback;
  let best = HIGHLIGHT_WIDTHS[0];
  for (const w of HIGHLIGHT_WIDTHS) if (Math.abs(w - v) < Math.abs(best - v)) best = w;
  return best;
}

/** The shapes' widths a highlight's width becomes on a shape: 8, 16, 28 → 1, 2, 4. */
const SHAPE_WIDTHS: readonly number[] = Object.freeze([1, 2, 4]);

/**
 * The shape width for a highlight's width (its style pasted on a shape, or as the shapes' next style):
 * thin, medium, thick → 1, 2, 4; any other width the nearest of 1, 2, 4 (the thinner on a tie).
 */
export function shapeWidthOf(highlight: number): number {
  const i = HIGHLIGHT_WIDTHS.indexOf(highlight);
  if (i >= 0) return SHAPE_WIDTHS[i];
  let best = SHAPE_WIDTHS[0];
  for (const w of SHAPE_WIDTHS) if (Math.abs(w - highlight) < Math.abs(best - highlight)) best = w;
  return best;
}

/**
 * A highlight style from saved, pasted or file fields, checked one by one: a field missing or damaged is the
 * fallback's. The colour is any colour (one of HIGHLIGHT_COLORS or one from the colour picker), as #rrggbb.
 */
export function readHighlightStyle(raw: unknown, fallback: Readonly<HighlightStyle> = DEFAULT_HIGHLIGHT_STYLE): HighlightStyle {
  const r = isFields(raw) ? raw : {};
  const { strokeColor, strokeWidth, opacity } = r;
  return {
    strokeColor: (typeof strokeColor === 'string' ? normalizeHex(strokeColor) : null) ?? fallback.strokeColor,
    strokeWidth: highlightWidth(strokeWidth, fallback.strokeWidth),
    opacity: typeof opacity === 'number' && Number.isFinite(opacity) && opacity >= 0 && opacity <= 100 ? opacity : fallback.opacity,
  };
}

/** A highlight of one point at x, y in the given style; the drag that follows adds the rest. Never rough. */
export function createHighlight(x: number, y: number, style: Readonly<HighlightStyle> = DEFAULT_HIGHLIGHT_STYLE, rng: Rng = Math.random): HighlightElement {
  return { ...newElement('highlight', x, y, { ...readHighlightStyle(style), roughness: 0, strokeStyle: 'solid' }, rng), points: [[0, 0]] };
}

/** The stroke as one straight segment from its first point to its last (Shift held); one point stays as it is. */
export function straightHighlight(el: HighlightElement): HighlightElement {
  if (el.points.length < 2) return el;
  const [x0, y0] = el.points[0];
  const [x1, y1] = el.points[el.points.length - 1];
  const points: Point[] = [[x0, y0], [x1, y1]];
  return { ...el, points, width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) };
}

/** A drag smaller than this many screen pixels both ways is a click. */
const CLICK_SIZE = 3;

/** True when the stroke drawn at `zoom` was only a click (under CLICK_SIZE screen pixels both ways): nothing is made. */
export function highlightIsClick(el: HighlightElement, zoom: number): boolean {
  if (el.points.length < 2) return true;
  const b = bounds(el);
  return b.width * zoom < CLICK_SIZE && b.height * zoom < CLICK_SIZE;
}
