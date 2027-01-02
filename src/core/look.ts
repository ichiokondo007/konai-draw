// How a shape's corners and its fill are drawn, from what the element says: the corner's radius, and (see
// below) the lines a hatched or pencil fill is made of. Pure: numbers in, numbers out; render.ts draws them.
import type { ElementStyle, ElementType, FillDensity } from './types.ts';

// ---- corners ----

/** The most a radius can be written as, and the most the style panel's slider gives. */
export const MAX_CORNER_RADIUS = 200;
/** The most that an element's fixed px are made bigger (ElementBase.pxScale): a release stops there, a file's more is not read. */
export const MAX_PX_SCALE = 100;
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
export function cornerRadiusOf(el: { type: ElementType; width: number; height: number; rounded: boolean; cornerRadius?: number; pxScale?: number }): number {
  if (!el.rounded || !hasCorners(el.type)) return 0;
  const short = Math.min(el.width, el.height), k = el.pxScale ?? 1;
  if (el.cornerRadius === undefined) return el.type === 'rectangle' ? Math.min(32 * k, short * 0.25) : Math.min((el.type === 'note' ? 10 : 12) * k, short * 0.2);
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
  let out = style;
  if ('cornerRadius' in out && !(out.cornerRadius !== undefined && hasCorners(type) && out.rounded !== false)) {
    const { cornerRadius: _r, ...rest } = out;
    out = rest as S;
  }
  // A fill's density and direction: only on what is filled, and only when written.
  for (const k of ['fillDensity', 'fillAngle'] as const) {
    if (k in out && (out[k] === undefined || !hasFill(type))) {
      const { [k]: _v, ...rest } = out;
      out = rest as S;
    }
  }
  return out;
}

// ---- fills ----

/** The kinds that are filled in a way one can pick (hatched, cross-hatched, pencil, solid). */
export const hasFill = (type: unknown): boolean => type === 'rectangle' || type === 'diamond' || type === 'ellipse' || type === 'blockArrow' || type === 'freeshape' || type === 'effect' || type === 'table';

/** A fill's density as written: a whole number from 1 (light) to 5 (dense); anything else is none. */
export function readFillDensity(v: unknown): FillDensity | undefined {
  return v === 1 || v === 2 || v === 3 || v === 4 || v === 5 ? v : undefined;
}
/**
 * A fill's direction as written: the way its lines run, in whole degrees from −90 to 90 — 0 level, 90 upright,
 * 45 rising to the right (／), −45 falling to the right (＼). Anything else is none.
 */
export function readFillAngle(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v >= -90 && v <= 90 ? Math.round(v) : undefined;
}

/** The direction hatching runs in when none is written (the drawing library's own slant: rising to the right). */
export const USUAL_FILL_ANGLE = 49;
/** A direction as the drawing library takes it: it counts from upright, the other way round. */
const libraryAngle = (angle: number): number => { const a = angle - 90; return a <= -90 ? a + 180 : a; };
/** A hatch's gap as a multiple of the line's width, by density (2: as it always was). */
const HATCH_GAPS = [8, 4, 2.6, 1.8, 1.2] as const;
/** A pencil fill: its lines' width, their gap by density (3 when none is written), the most lines a layer has. */
const PENCIL = { weight: 1.4, gaps: [5, 3.6, 2.6, 1.9, 1.4], density: 3, maxLines: 600, turn: 8, alphas: [0.7, 0.55], roughness: 1.6 } as const;

/** One pass of lines of a fill, as the drawing library takes it (see render/shared.ts). */
export interface FillLayer {
  fillStyle: 'hachure' | 'cross-hatch';
  fillWeight: number;
  hachureGap: number;
  /** Left out: the library's own direction. */
  hachureAngle?: number;
  /** How see-through the lines are drawn (1: not at all). */
  alpha: number;
  /** Added to the element's seed, so that layers do not wobble alike. */
  seedShift: number;
  /** The lines' wobble, where it is not the element's own. */
  roughness?: number;
  /** Each line drawn once (the library draws lines twice by default). */
  single?: true;
}

type Filled = Pick<ElementStyle, 'fillStyle' | 'strokeWidth' | 'roughness' | 'fillDensity' | 'fillAngle'> & { width: number; height: number };

/**
 * The lines a fill is made of; none for a solid fill. Hatched and cross-hatched with nothing more written: as
 * they always were (the line half the outline's width, four widths apart). A density sets the gap; a direction
 * the angle. Pencil: two see-through layers of thin lines close together, the second turned a little, wobbling
 * more than the outline (their ends fall short of it or run over) — and on a big area fewer, thicker lines.
 */
export function fillLayers(el: Filled): FillLayer[] {
  if (el.fillStyle === 'solid') return [];
  const angle = el.fillAngle === undefined ? {} : { hachureAngle: libraryAngle(el.fillAngle) };
  if (el.fillStyle !== 'pencil') {
    const gap = el.strokeWidth * HATCH_GAPS[(el.fillDensity ?? 2) - 1];
    return [{ fillStyle: el.fillStyle, fillWeight: Math.max(0.5, el.strokeWidth / 2), hachureGap: Math.round(gap * 100) / 100, ...angle, alpha: 1, seedShift: 0 }];
  }
  let gap: number = PENCIL.gaps[(el.fillDensity ?? PENCIL.density) - 1], weight: number = PENCIL.weight;
  const lines = Math.hypot(el.width, el.height) / gap;
  if (lines > PENCIL.maxLines) { const k = lines / PENCIL.maxLines; gap *= k; weight *= k; }
  const first = el.fillAngle ?? USUAL_FILL_ANGLE;
  return PENCIL.alphas.map((alpha, i): FillLayer => ({
    fillStyle: 'hachure', fillWeight: weight, hachureGap: gap, hachureAngle: libraryAngle(first + i * PENCIL.turn), alpha, seedShift: i * 7919,
    roughness: Math.max(1, el.roughness) * PENCIL.roughness, single: true,
  }));
}

/** The share of the paper a fill covers (1: all of it): what a text on it is read against is the fill mixed with the paper by this. */
export function fillCoverage(el: Filled): number {
  const layers = fillLayers(el);
  if (!layers.length) return 1;
  let clear = 1;
  for (const l of layers) {
    const share = Math.min(1, l.fillWeight / l.hachureGap) * l.alpha;
    clear *= l.fillStyle === 'cross-hatch' ? (1 - share) ** 2 : 1 - share;
  }
  return Math.round((1 - clear) * 1000) / 1000;
}

// ---- the paper ----

/** The paper colours one can pick by name (any #rrggbb can be written too). */
export const PAPER_COLORS: readonly { id: string; name: string; color: string }[] = Object.freeze([
  { id: 'white', name: '白', color: '#ffffff' },
  { id: 'cream', name: 'クリーム', color: '#fbf6e9' },
  { id: 'gray', name: 'うすい灰', color: '#f3f4f6' },
  { id: 'blue', name: 'うすい青', color: '#eef6fb' },
]);

/** A paper colour as written — one of the names, or #rrggbb — as #rrggbb; null for anything else. */
export function paperColor(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const word = v.trim().toLowerCase();
  return PAPER_COLORS.find((p) => p.id === word)?.color ?? (/^#[0-9a-f]{6}$/.test(word) ? word : null);
}
