// The brace: one curly bracket drawn to fill its box, its point facing left, right, up or down (｛ ｝ ︷ ︸), to
// show that what it spans goes together. A line only (no background). Pure, no DOM (drawing is in render.ts).
import { newElement } from './elements.ts';
import type { Rng } from './elements.ts';
import type { BraceDirection, BraceElement, ElementStyle, Point } from './types.ts';

export const BRACE_DIRECTIONS: readonly BraceDirection[] = ['left', 'right', 'up', 'down'];
const isBraceDirection = (v: unknown): v is BraceDirection => BRACE_DIRECTIONS.some((d) => d === v);

/** The next brace's direction; kept apart from the other next styles and saved in the preferences. */
export type BraceStyle = Pick<BraceElement, 'direction'>;
export const DEFAULT_BRACE_STYLE: Readonly<BraceStyle> = Object.freeze({ direction: 'left' });

/** A brace direction from saved, pasted or file fields: a missing or unknown one is the fallback's. */
export function readBraceStyle(raw: unknown, fallback: Readonly<BraceStyle> = DEFAULT_BRACE_STYLE): BraceStyle {
  const direction: unknown = raw && typeof raw === 'object' && 'direction' in raw ? raw.direction : undefined;
  return { direction: isBraceDirection(direction) ? direction : fallback.direction };
}

/** A brace of no size at x, y; sized by the drag that follows, as a rectangle is. */
export function createBrace(
  x: number, y: number, style: Partial<ElementStyle> = {}, shape: Readonly<BraceStyle> = DEFAULT_BRACE_STYLE, rng: Rng = Math.random,
): BraceElement {
  return { ...newElement('brace', x, y, style, rng), ...readBraceStyle(shape) };
}

type Segment = { kind: 'line'; to: Point } | { kind: 'curve'; via: Point; to: Point };

/**
 * The brace as a start and segments in the scene (unturned). Worked out for one facing left — `a` across (0 at
 * the point, `deep` at the ends), `b` along (0 to `long`) — then laid in the box the way it faces. The spine
 * runs half way across; each end and the point bend into it over `r`, a quarter of its length at most.
 */
function braceSegments(el: BraceElement): { start: Point; segments: Segment[] } {
  const { x, y, width: w, height: h, direction } = el;
  const across = direction === 'left' || direction === 'right';
  const deep = across ? w : h, long = across ? h : w;
  const place = ([a, b]: Point): Point => {
    if (direction === 'left') return [x + a, y + b];
    if (direction === 'right') return [x + w - a, y + b];
    if (direction === 'up') return [x + b, y + a];
    return [x + b, y + h - a];
  };
  const mid = deep / 2, centre = long / 2;
  const r = Math.min(mid, long / 4);
  const segments: Segment[] = [
    { kind: 'curve', via: [mid, 0], to: [mid, r] },
    { kind: 'line', to: [mid, centre - r] },
    { kind: 'curve', via: [mid, centre], to: [0, centre] },
    { kind: 'curve', via: [mid, centre], to: [mid, centre + r] },
    { kind: 'line', to: [mid, long - r] },
    { kind: 'curve', via: [mid, long], to: [deep, long] },
  ];
  return {
    start: place([deep, 0]),
    segments: segments.map((s): Segment => (s.kind === 'line' ? { kind: 'line', to: place(s.to) } : { kind: 'curve', via: place(s.via), to: place(s.to) })),
  };
}

const num = (v: number): string => String(Math.round(v * 100) / 100);

/** The brace as an SVG path in the scene (unturned), for rough.js. */
export function bracePath(el: BraceElement): string {
  const { start, segments } = braceSegments(el);
  const parts = [`M ${num(start[0])} ${num(start[1])}`];
  for (const s of segments) {
    if (s.kind === 'line') parts.push(`L ${num(s.to[0])} ${num(s.to[1])}`);
    else parts.push(`Q ${num(s.via[0])} ${num(s.via[1])} ${num(s.to[0])} ${num(s.to[1])}`);
  }
  return parts.join(' ');
}

/** The brace as a line of points in the scene (unturned), each curve in eight steps: for clicks and the eraser. */
export function braceOutline(el: BraceElement): Point[] {
  const { start, segments } = braceSegments(el);
  const out: Point[] = [start];
  let from = start;
  for (const s of segments) {
    if (s.kind === 'line') out.push(s.to);
    else {
      for (let k = 1; k <= 8; k++) {
        const t = k / 8;
        out.push([(1 - t) ** 2 * from[0] + 2 * (1 - t) * t * s.via[0] + t * t * s.to[0], (1 - t) ** 2 * from[1] + 2 * (1 - t) * t * s.via[1] + t * t * s.to[1]]);
      }
    }
    from = s.to;
  }
  return out;
}
