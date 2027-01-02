// What an export of a drawing to a picture file is told (the MCP server's export tool; see
// docs/superpowers/specs/2026-12-20-mcp-export-design.md): how many pixels to a px, the room round the drawing,
// the ground under it, which part of it, and whether the picture carries its drawing. Read and checked here,
// with the part of a drawing that a list of names stands for. Pure, no DOM.
import { isLinear } from './bindings.ts';
import { paperColor } from './look.ts';
import { outerBounds } from './rotate.ts';
import type { Box, DrawElement } from './types.ts';

export const EXPORT_DEFAULTS = Object.freeze({ scale: 2, padding: 16 });
export const EXPORT_SCALE = { min: 1, max: 4 } as const;
export const EXPORT_PADDING = { min: 0, max: 200 } as const;
/** A picture's long side is at most this many pixels (what a canvas holds). */
export const EXPORT_MAX_SIDE = 8000;
/** At most this many names in `only`. */
const MAX_ONLY = 500;

export interface ExportOptions {
  scale: number;
  padding: number;
  /** The ground: null for the drawing's paper, 'transparent', or a colour (#rrggbb). */
  background: string | null;
  /** The names (keys, ids, a group's id) of what to export; null for the whole drawing. */
  only: string[] | null;
  /** Whether the picture carries its drawing (so that konai-draw can open the picture and change it): only when asked for. */
  embed: boolean;
  /** What is written: a PNG, or an SVG (lines and words as they are, sharp at any size; no scale, carries no drawing). */
  format: 'png' | 'svg';
}

const isFields = (v: unknown): v is Readonly<Record<string, unknown>> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The options as written (what is left out is the usual), or why they cannot be. */
export function readExportOptions(raw: unknown): ExportOptions | string {
  const o = isFields(raw) ? raw : {};
  const num = (v: unknown, name: string, range: { min: number; max: number }, usual: number): number | string =>
    (v === undefined ? usual : typeof v === 'number' && Number.isFinite(v) && v >= range.min && v <= range.max ? v : `${name} must be a number from ${range.min} to ${range.max}`);
  const scale = num(o.scale, 'scale', EXPORT_SCALE, EXPORT_DEFAULTS.scale);
  if (typeof scale === 'string') return scale;
  const padding = num(o.padding, 'padding', EXPORT_PADDING, EXPORT_DEFAULTS.padding);
  if (typeof padding === 'string') return padding;
  let background: string | null = null;
  if (o.background !== undefined && o.background !== null) {
    const word = typeof o.background === 'string' ? o.background.trim().toLowerCase() : '';
    const colour = word === 'transparent' ? word : word === 'black' ? '#000000' : paperColor(word);
    if (!colour) return 'background must be transparent, a paper colour (white, cream, gray, blue) or #rrggbb; left out: the drawing\'s own paper';
    background = colour;
  }
  let only: string[] | null = null;
  if (o.only !== undefined && o.only !== null) {
    if (!Array.isArray(o.only) || !o.only.length || o.only.length > MAX_ONLY || !o.only.every((k) => typeof k === 'string' && k)) return 'only must be a list of keys (of the elements to export; a frame or a group brings what it holds)';
    only = o.only.map(String);
  }
  if (o.embed !== undefined && typeof o.embed !== 'boolean') return 'embed must be true or false';
  if (o.format !== undefined && o.format !== 'png' && o.format !== 'svg') return 'format must be png or svg';
  return { scale, padding, background, only, embed: o.embed === true, format: o.format === 'svg' ? 'svg' : 'png' };
}

/** The scale a picture of `box` with `padding` round it is drawn at: the one asked for, lowered when its long side would pass EXPORT_MAX_SIDE. */
export function exportScale(box: { width: number; height: number }, scale: number, padding: number): number {
  const long = Math.max(box.width, box.height) + padding * 2;
  return long * scale <= EXPORT_MAX_SIDE ? scale : Math.floor((EXPORT_MAX_SIDE / long) * 100) / 100;
}

const inside = (a: Box, b: Box): boolean => a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height;

/**
 * The part of a drawing that `names` stand for, in the drawing's order: each element named (by key, or id), the
 * members of a group named (by its id); what a named shape holds (everything wholly inside it: a frame brings
 * its contents); and every line both of whose ends are tied to things of the part. Or which name is none's.
 */
export function exportPart(elements: readonly DrawElement[], names: readonly string[]): DrawElement[] | string {
  const part = new Set<string>();
  for (const name of names) {
    const el = elements.find((e) => e.key === name) ?? elements.find((e) => e.id === name);
    const members = el ? [el] : elements.filter((e) => e.groupIds?.includes(name));
    if (!members.length) {
      const keys = elements.map((e) => e.key).filter((k) => k !== undefined && !k.includes('>')).slice(0, 12);
      return `only: no element ${name}${keys.length ? `: there are ${keys.join(', ')}` : ''}`;
    }
    for (const m of members) {
      part.add(m.id);
      // A shape named brings what lies wholly inside it.
      if (isLinear(m) || m.type === 'text') continue;
      const box = outerBounds(m);
      for (const other of elements) if (other !== m && inside(outerBounds(other), box)) part.add(other.id);
    }
  }
  for (const el of elements) {
    if (!isLinear(el) || part.has(el.id)) continue;
    if (el.startBinding && el.endBinding && part.has(el.startBinding.elementId) && part.has(el.endBinding.elementId)) part.add(el.id);
  }
  return elements.filter((el) => part.has(el.id));
}
