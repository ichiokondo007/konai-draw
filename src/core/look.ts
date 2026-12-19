// How a shape's corners and its fill are drawn, from what the element says: the corner's radius, and (see
// below) the lines a hatched or pencil fill is made of. Pure: numbers in, numbers out; render.ts draws them.
import type { ElementStyle, ElementType } from './types.ts';

// ---- corners ----

/** The most a radius can be written as, and the most the style panel's slider gives. */
export const MAX_CORNER_RADIUS = 200;
export const CORNER_SLIDER_MAX = 64;
/** A note's and a table's corners are never rounder than this (their text reaches into the corners). */
export const CORNER_LIMITS = { note: 24, table: 24 } as const;

/** The kinds whose corners can be rounded: a plain rectangle (a frame too), a note, a table. */
export const hasCorners = (type: unknown): type is 'rectangle' | 'note' | 'table' => type === 'rectangle' || type === 'note' || type === 'table';

/** A radius as a file or an operation writes it: over 0, 200 at most, by halves; anything else is none. */
export function readCornerRadius(v: unknown): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > MAX_CORNER_RADIUS) return undefined;
  return Math.max(0.5, Math.round(v * 2) / 2);
}

/**
 * What a radius asked for sets: 0 is a sharp corner; a number is a round one with that radius; none is round
 * as it always was (the radius worked out from the size).
 */
export function cornerPatch(radius: number | undefined): { rounded: boolean; cornerRadius: number | undefined } {
  const r = radius === undefined ? undefined : readCornerRadius(radius);
  return radius !== undefined && r === undefined ? { rounded: false, cornerRadius: undefined } : { rounded: true, cornerRadius: r };
}

/**
 * The radius an element's corners are drawn with (0: sharp). Written: that radius, up to half the shorter side.
 * Not written: what it always was — a quarter of a rectangle's shorter side (32 at most), a fifth of a note's
 * (10 at most) or a table's (12 at most).
 */
export function cornerRadiusOf(el: { type: ElementType; width: number; height: number; rounded: boolean; cornerRadius?: number }): number {
  if (!el.rounded || !hasCorners(el.type)) return 0;
  const short = Math.min(el.width, el.height);
  if (el.cornerRadius === undefined) return el.type === 'rectangle' ? Math.min(32, short * 0.25) : Math.min(el.type === 'note' ? 10 : 12, short * 0.2);
  const most = el.type === 'rectangle' ? MAX_CORNER_RADIUS : CORNER_LIMITS[el.type];
  return Math.max(0, Math.min(el.cornerRadius, most, short / 2));
}

/** An element (or a style) with its corners set: round with a radius, round as it always was (no radius kept), or sharp. */
export function withCorner<T extends { rounded: boolean; cornerRadius?: number }>(el: T, corner: { rounded: boolean; cornerRadius: number | undefined }): T {
  const { cornerRadius: _r, ...rest } = el;
  return { ...rest, rounded: corner.rounded, ...(corner.cornerRadius === undefined ? {} : { cornerRadius: corner.cornerRadius }) } as T;
}

/** A style without what an element of `type` has no use for: a radius without corners to round, or on a sharp corner. */
export function lookFor<S extends Partial<ElementStyle>>(type: ElementType, style: S): S {
  if (!('cornerRadius' in style) || (style.cornerRadius !== undefined && hasCorners(type) && style.rounded !== false)) return style;
  const { cornerRadius: _r, ...rest } = style;
  return rest as S;
}
