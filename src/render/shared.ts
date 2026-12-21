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

/**
 * A path made apart from a context that also keeps what it is as SVG path text (`svgPath`), so the export to
 * SVG can write it down (a Path2D does not say what is in it; see core/svgContext.ts). Only what the drawing
 * code calls is recorded: a path text given at the start, moveTo, lineTo, quadraticCurveTo, closePath.
 */
export class TracedPath extends Path2D {
  private readonly parts: string[] = [];
  constructor(d?: string) {
    super(d);
    if (d) this.parts.push(d);
  }
  get svgPath(): string { return this.parts.join(' '); }
  override moveTo(x: number, y: number): void { super.moveTo(x, y); this.parts.push(`M${r2(x)} ${r2(y)}`); }
  override lineTo(x: number, y: number): void { super.lineTo(x, y); this.parts.push(`L${r2(x)} ${r2(y)}`); }
  override quadraticCurveTo(cx: number, cy: number, x: number, y: number): void { super.quadraticCurveTo(cx, cy, x, y); this.parts.push(`Q${r2(cx)} ${r2(cy)} ${r2(x)} ${r2(y)}`); }
  override closePath(): void { super.closePath(); this.parts.push('Z'); }
}
const r2 = (v: number): number => Math.round(v * 100) / 100;
