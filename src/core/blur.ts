// The blur: its strengths, the next blur's style, and placing one. Pure, no DOM (drawing is in render.ts).
import { createElement } from './elements.ts';
import { outerBounds } from './rotate.ts';
import type { Rng } from './elements.ts';
import type { BlurElement, BlurMode, BlurStrength, Box, DrawElement } from './types.ts';

export const BLUR_MODES: readonly BlurMode[] = ['blur', 'mosaic'];
export const BLUR_STRENGTHS: readonly BlurStrength[] = ['weak', 'medium', 'strong'];
/** A smooth blur's radius, in scene units (it grows with the zoom like everything else). */
export const BLUR_RADIUS: Readonly<Record<BlurStrength, number>> = Object.freeze({ weak: 4, medium: 8, strong: 16 });
/** A mosaic's cell size, in scene units. */
export const MOSAIC_CELL: Readonly<Record<BlurStrength, number>> = Object.freeze({ weak: 6, medium: 12, strong: 24 });

/** The blur's size in scene units: the radius of a smooth blur, the cell of a mosaic. */
export const blurAmount = (el: Pick<BlurElement, 'mode' | 'strength'>): number =>
  (el.mode === 'mosaic' ? MOSAIC_CELL : BLUR_RADIUS)[el.strength];

/** The next blur's style, kept apart from the shapes' and the notes' next styles. */
export type BlurStyle = Pick<BlurElement, 'mode' | 'strength'>;
export const DEFAULT_BLUR_STYLE: Readonly<BlurStyle> = Object.freeze({ mode: 'blur', strength: 'medium' });

const isFields = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
const isMode = (v: unknown): v is BlurMode => BLUR_MODES.some((m) => m === v);
const isStrength = (v: unknown): v is BlurStrength => BLUR_STRENGTHS.some((s) => s === v);

/** A blur style from saved, pasted or file fields, checked one by one: a field missing or unknown is the fallback's. */
export function readBlurStyle(raw: unknown, fallback: Readonly<BlurStyle> = DEFAULT_BLUR_STYLE): BlurStyle {
  const r = isFields(raw) ? raw : {};
  return {
    mode: isMode(r.mode) ? r.mode : fallback.mode,
    strength: isStrength(r.strength) ? r.strength : fallback.strength,
  };
}

/** A blur of no size at x, y in the given style; sized by the drag that follows. */
export function createBlur(x: number, y: number, style: Readonly<BlurStyle> = DEFAULT_BLUR_STYLE, rng: Rng = Math.random): BlurElement {
  return { ...createElement('blur', x, y, {}, rng), ...readBlurStyle(style) };
}

/** A drag smaller than this many screen pixels both ways is a click. */
const CLICK_SIZE = 3;

/** True when the blur drawn at `zoom` was only a click (under CLICK_SIZE screen pixels both ways): nothing is made. */
export const blurIsClick = (el: Pick<BlurElement, 'width' | 'height'>, zoom: number): boolean =>
  el.width * zoom < CLICK_SIZE && el.height * zoom < CLICK_SIZE;

/** True when the two boxes share some area (touching edges do not). */
const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * What a PNG of the selection draws, in the drawing's order: the selected elements, and every blur not
 * selected that comes after at least one of them and whose (turned) box meets `box`. Such a blur hides
 * part of the selection on screen, so leaving it out would show what it hides. A blur under the
 * selection hides none of it and is left out, like everything else not selected.
 */
export function withBlursOver(elements: readonly DrawElement[], selectedIds: ReadonlySet<string>, box: Box): DrawElement[] {
  const out: DrawElement[] = [];
  let afterSelected = false;
  for (const el of elements) {
    if (selectedIds.has(el.id)) {
      out.push(el);
      afterSelected = true;
    } else if (afterSelected && el.type === 'blur' && overlaps(outerBounds(el), box)) {
      out.push(el);
    }
  }
  return out;
}
