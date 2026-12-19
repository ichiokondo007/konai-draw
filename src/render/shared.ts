// What the drawing modules share: the accent colour, and the drawables cached per element object.
import type { Drawable, Options } from 'roughjs/bin/core';
import { fillLayers } from '../core/look.ts';
import type { DrawElement } from '../core/types.ts';

export const ACCENT = '#0f766e';

/** Drawables are cached per element object. Elements are replaced, never mutated. */
export const cache = new WeakMap<DrawElement, Drawable[]>();

/** `color` (#rrggbb) drawn see-through by `alpha`; any other colour as it is. */
function seeThrough(color: string, alpha: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  return m && alpha < 1 ? `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${alpha})` : color;
}

/**
 * The options that fill an element's shape in `color`, with no outline: one set for a solid, hatched or
 * cross-hatched fill, one per layer for a pencil fill (see fillLayers in core/look.ts). Each is drawn with the
 * shape's own maker (rectangle, path, polygon…), one after the other.
 */
export function fillOptions(el: DrawElement, color: string, seed: number = el.seed): Options[] {
  const base: Options = { seed, roughness: el.roughness, stroke: 'none', fill: color, fillStyle: 'solid', preserveVertices: true };
  const layers = fillLayers(el);
  if (!layers.length) return [base];
  return layers.map((l): Options => ({
    ...base, seed: seed + l.seedShift, fill: seeThrough(color, l.alpha), fillStyle: l.fillStyle, fillWeight: l.fillWeight, hachureGap: l.hachureGap,
    ...(l.hachureAngle === undefined ? {} : { hachureAngle: l.hachureAngle }),
    ...(l.roughness === undefined ? {} : { roughness: l.roughness }),
    ...(l.single ? { disableMultiStrokeFill: true } : {}),
  }));
}

/** A rounded rectangle as an SVG path, its corners of radius `r` (see cornerRadiusOf in core/look.ts). */
export function roundedRectPath(x: number, y: number, w: number, h: number, r: number): string {
  return `M ${x + r} ${y} L ${x + w - r} ${y} Q ${x + w} ${y} ${x + w} ${y + r} L ${x + w} ${y + h - r} `
    + `Q ${x + w} ${y + h} ${x + w - r} ${y + h} L ${x + r} ${y + h} Q ${x} ${y + h} ${x} ${y + h - r} `
    + `L ${x} ${y + r} Q ${x} ${y} ${x + r} ${y} Z`;
}
