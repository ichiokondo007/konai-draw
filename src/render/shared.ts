// What the drawing modules share: the accent colour, and the drawables cached per element object.
import type { Drawable } from 'roughjs/bin/core';
import type { DrawElement } from '../core/types.ts';

export const ACCENT = '#0f766e';

/** Drawables are cached per element object. Elements are replaced, never mutated. */
export const cache = new WeakMap<DrawElement, Drawable[]>();

/** A rounded rectangle as an SVG path (corners a quarter of the shorter side, 32 at most). */
export function roundedRectPath(x: number, y: number, w: number, h: number, r: number = Math.min(32, Math.min(w, h) * 0.25)): string {
  return `M ${x + r} ${y} L ${x + w - r} ${y} Q ${x + w} ${y} ${x + w} ${y + r} L ${x + w} ${y + h - r} `
    + `Q ${x + w} ${y + h} ${x + w - r} ${y + h} L ${x + r} ${y + h} Q ${x} ${y + h} ${x} ${y + h - r} `
    + `L ${x} ${y + r} Q ${x} ${y} ${x + r} ${y} Z`;
}
