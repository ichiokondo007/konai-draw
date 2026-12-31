// Mermaid's SVG (mermaidEngine.ts) → the shapes and texts to draw by hand: each shape as rough.js is to draw it
// (its form, konai's line width, the element's ink, a seed of its own), each text where Mermaid set it. Mermaid's colours are
// not kept, but for a light ground (a note, a tint); shadows are dropped. What the SVG holds that is not known
// here is left out and said in `warnings`. Pure, no DOM, no rough.js; the same SVG and seed give the same parts.
// See docs/superpowers/specs/2026-12-31-mermaid-rebuild-design.md §3.
import { cssColor } from './cssColor.ts';
import type { Point } from './types.ts';

/** konai's look, which Mermaid's colours and widths are turned into. */
export interface MermaidLook { ink: string; strokeWidth: number; roughness: number }
/** The colour of the lines and words (the element's strokeColor), and a fill that is the paper the diagram is drawn on: known only when it is drawn. */
export const INK = 'ink', PAPER = 'paper';
export const MERMAID_LOOK: MermaidLook = { ink: INK, strokeWidth: 2, roughness: 1 };

/** A shape's form, in its own coordinates (the part's dx, dy move it into the diagram's). */
export type MermaidForm =
  | { form: 'rect'; x: number; y: number; width: number; height: number; radius: number }
  | { form: 'ellipse'; cx: number; cy: number; width: number; height: number }
  | { form: 'line'; x1: number; y1: number; x2: number; y2: number }
  | { form: 'polygon' | 'polyline'; points: Point[] }
  | { form: 'path'; d: string };
export type MermaidShapePart = MermaidForm & {
  type: 'shape';
  dx: number;
  dy: number;
  /** INK. Null: no outline. */
  stroke: string | null;
  strokeWidth: number;
  /** #rrggbb, INK or PAPER, solid. Null: not filled. */
  fill: string | null;
  dash: number[] | null;
  roughness: number;
  seed: number;
  /** What it stands for in the text (Mermaid's data-ast: n:id, e:from>to…), its own or the group's it is in. */
  mark: string | null;
} & MermaidPlace;
/** The thing of the diagram a part belongs to (a node, a line, a line's label…): the outermost element of the SVG that has a name. */
export interface MermaidThing {
  /** Mermaid's data-id: a line and its label have the same. */
  id: string;
  /** Its data-ast (n:id, e:from>to…); a tie of a note has none. */
  mark: string | null;
  /** Its own classes, and those of the group it stands in (nodes, edgePaths, clusters…). */
  kind: string;
  section: string;
}
/** Where a part stands in the SVG, for taking a diagram apart (mermaidTakeApart.ts). */
export interface MermaidPlace {
  thing: MermaidThing | null;
  /** The classes of the part and of what it is in, inside its thing. */
  role: string;
}
export type MermaidTextPart = MermaidPlace & {
  type: 'text';
  text: string;
  /** Where the line is written: x by `anchor`, y its baseline, in the diagram's coordinates. */
  x: number;
  y: number;
  size: number;
  anchor: 'start' | 'middle' | 'end';
  bold: boolean;
  italic: boolean;
  underline: boolean;
  color: string;
  mark: string | null;
};
export type MermaidPart = MermaidShapePart | MermaidTextPart;
export interface MermaidParts { width: number; height: number; parts: MermaidPart[]; warnings: string[] }

/** What a colour of Mermaid's was for: an outline, a line or its head; a text; a ground. */
export type ColourUse = 'lines' | 'words' | 'fills';

/** An element of the SVG (`#text`: words). */
export interface SvgNode { tag: string; attrs: Record<string, string>; children: SvgNode[]; text?: string }
type Node = SvgNode;

const unescape = (s: string): string => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');

/** The SVG Mermaid writes, read: elements, attributes in double quotes, text (it has no CDATA and no comments). */
export function readSvg(svg: string): Node | undefined {
  const root: Node = { tag: '#root', attrs: {}, children: [] };
  const stack = [root];
  for (const m of svg.matchAll(/<\/([\w:-]+)>|<([\w:-]+)((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>|([^<]+)/g)) {
    const top = stack[stack.length - 1];
    if (m[1]) { if (stack.length > 1) stack.pop(); }
    else if (m[2]) {
      const attrs: Record<string, string> = {};
      for (const a of m[3].matchAll(/([\w:-]+)="([^"]*)"/g)) attrs[a[1]] = unescape(a[2]);
      const el: Node = { tag: m[2], attrs, children: [] };
      top.children.push(el);
      if (!m[4]) stack.push(el);
    } else if (top.tag === 'text' || top.tag === 'tspan') top.children.push({ tag: '#text', attrs: {}, children: [], text: unescape(m[5]) });
  }
  return root.children.find((c) => c.tag === 'svg');
}

/** The custom properties the root's style defines: a value they stand for resolved to a plain one, or null (a computed colour). */
function readVars(style: string): (v: string | undefined) => string | null {
  const raw: Record<string, string> = {};
  let depth = 0, cur = '';
  const parts: string[] = [];
  for (const ch of style) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ';' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  for (const p of parts) {
    const i = p.indexOf(':');
    if (i > 0 && p.trim().startsWith('--')) raw[p.slice(0, i).trim()] = p.slice(i + 1).trim();
  }
  const resolve = (v: string | undefined, seen = 0): string | null => {
    if (v === undefined || seen > 8) return null;
    const m = /^var\((--[\w-]+)\s*(?:,(.*))?\)$/s.exec(v.trim());
    if (!m) return /^(color|calc|drop-shadow)\(/.test(v.trim()) ? null : v.trim();
    return raw[m[1]] !== undefined ? resolve(raw[m[1]], seen + 1) : resolve(m[2], seen + 1);
  };
  return (v) => resolve(v);
}

/** A light colour (#rrggbb): one ink stays readable on. */
function light(hex: string | null): hex is string {
  if (!hex?.startsWith('#')) return false;
  const n = parseInt(hex.slice(1), 16);
  return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255 > 0.82;
}

const num = (v: string | null | undefined, otherwise = 0): number => {
  const n = parseFloat(v ?? '');
  return Number.isFinite(n) ? n : otherwise;
};
const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
const MAX_SEED = 2147483647;

/** What an element hands down to what is inside it. */
const INHERITED = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'font-size', 'font-weight', 'font-style', 'text-decoration', 'text-anchor'] as const;
/** Elements that hold others, and those that draw nothing. */
const GROUPS = new Set(['g', 'a', 'svg']), SILENT = new Set(['title', 'desc', 'defs', 'style', 'metadata']);

/** Mermaid's SVG as the shapes and texts to draw. `seed` is the element's: each shape's own seed comes from it and from where the shape is in the SVG. `lost` is told each colour of the SVG (#rrggbb) that is not kept, the theme's too. */
export function mermaidParts(svg: string, options: { seed?: number; look?: Partial<MermaidLook>; lost?: (use: ColourUse, colour: string) => void } = {}): MermaidParts {
  const look = { ...MERMAID_LOOK, ...options.look }, seed = options.seed ?? 1;
  const parts: MermaidPart[] = [], warnings = new Set<string>();
  const root = readSvg(svg);
  if (!root) return { width: 0, height: 0, parts, warnings: ['the SVG could not be read'] };
  const value = readVars(root.attrs.style ?? '');
  const box = (root.attrs.viewBox ?? '').trim().split(/[\s,]+/).map(Number);
  const [left, top, width, height] = box.length === 4 && box.every(Number.isFinite) ? box : [0, 0, num(root.attrs.width), num(root.attrs.height)];

  const lose = (use: ColourUse, colour: string | null): void => { if (colour?.startsWith('#')) options.lost?.(use, colour); };

  const walk = (el: Node, inherited: Record<string, string>, path: string, dx: number, dy: number, mark: string | null, place: MermaidPlace & { section: string }): void => {
    if (SILENT.has(el.tag)) return;
    const own = { ...inherited };
    for (const k of INHERITED) if (el.attrs[k] !== undefined) own[k] = el.attrs[k];
    const id = el.attrs['data-id'] ? `${path}/${el.attrs['data-id']}` : path;
    mark = el.attrs['data-ast'] ?? mark;
    const klass = el.attrs.class ?? '', name = el.attrs['data-id'] ?? el.attrs['data-ast'];
    if (place.thing) place = { ...place, role: `${place.role} ${klass}`.trim() };
    else if (name !== undefined) place = { ...place, thing: { id: name, mark: el.attrs['data-ast'] ?? null, kind: klass, section: place.section }, role: GROUPS.has(el.tag) ? '' : klass };
    else place = { ...place, section: klass || place.section, role: klass };
    if (el.attrs.transform) {
      const t = /^translate\(\s*(-?[\d.e+-]+)(?:[\s,]+(-?[\d.e+-]+))?\s*\)$/i.exec(el.attrs.transform.trim());
      if (t) { dx += Number(t[1]); dy += Number(t[2] ?? 0); } else warnings.add(`a transform is not applied: ${el.attrs.transform}`);
    }
    if (GROUPS.has(el.tag)) return el.children.forEach((c, i) => walk(c, own, `${id}.${i}`, dx, dy, mark, place));
    if (el.tag === 'text') return text(el, own, dx, dy, mark, place);

    const a = el.attrs;
    let form: MermaidForm;
    switch (el.tag) {
      case 'rect': form = { form: 'rect', x: num(a.x), y: num(a.y), width: num(a.width), height: num(a.height), radius: Math.min(num(a.rx ?? a.ry), num(a.width) / 2, num(a.height) / 2) }; break;
      case 'circle': form = { form: 'ellipse', cx: num(a.cx), cy: num(a.cy), width: num(a.r) * 2, height: num(a.r) * 2 }; break;
      case 'ellipse': form = { form: 'ellipse', cx: num(a.cx), cy: num(a.cy), width: num(a.rx) * 2, height: num(a.ry) * 2 }; break;
      case 'line': form = { form: 'line', x1: num(a.x1), y1: num(a.y1), x2: num(a.x2), y2: num(a.y2) }; break;
      case 'polygon': case 'polyline': {
        const n = (a.points ?? '').trim().split(/[\s,]+/).map(Number);
        const points: Point[] = [];
        for (let i = 0; i + 1 < n.length; i += 2) points.push([n[i], n[i + 1]]);
        form = { form: el.tag, points };
        break;
      }
      case 'path': form = { form: 'path', d: a.d ?? '' }; break;
      default: warnings.add(`<${el.tag}> is not drawn`); return;
    }
    // Its paint in konai's terms: every line is ink; a ground keeps Mermaid's colour when that is a light one
    // (a note, a section's tint), else it is paper; an arrowhead, a small dot (a start, a crossing) and a fork's bar are ink.
    const marker = /\b(marker|arrowhead)\b/.test(klass), bar = /\bfork-join\b/.test(klass);
    const strokeRaw = own.stroke ?? 'none', fillRaw = own.fill ?? (el.tag === 'line' || el.tag === 'polyline' ? 'none' : '#000000');
    const strokeValue = strokeRaw === 'none' ? null : cssColor(value(strokeRaw));
    const stroke = strokeRaw === 'none' || strokeValue === 'transparent' ? null : look.ink;
    const fillValue = cssColor(value(fillRaw));
    // White from the theme is its paper; white written in the text is white.
    const paper = fillValue === '#ffffff' && fillRaw.startsWith('var(');
    const kept = light(fillValue) && !paper ? fillValue : null;
    const fill = fillRaw === 'none' || fillValue === 'transparent' ? null : marker || bar || (el.tag === 'circle' && num(a.r) < 9 && !light(fillValue)) ? look.ink : kept ?? PAPER;
    if (!stroke && !fill) return;
    lose('lines', strokeValue);
    if (fill && fill !== fillValue && !paper && own.fill !== undefined) lose(fill === look.ink ? 'lines' : 'fills', fillValue);
    // Mermaid's width counts only when it is a thick line's; a thin inner line (a divider, a row, a frame) is drawn thinner.
    const widthValue = num(value(own['stroke-width'] ?? '1'), look.strokeWidth);
    const strokeWidth = !stroke ? 0 : (widthValue >= 3 ? widthValue : look.strokeWidth) * (widthValue < 1.2 && /cluster|divider|row/.test(klass) ? 0.75 : 1);
    const dashRaw = own['stroke-dasharray'];
    const dash = stroke && dashRaw && dashRaw !== 'none' ? dashRaw.trim().split(/[\s,]+/).map((n) => Number(n) * 2).filter(Number.isFinite) : [];
    parts.push({
      type: 'shape', ...form, dx: dx - left, dy: dy - top, stroke, strokeWidth, fill, dash: dash.length ? dash : null,
      roughness: marker ? 0.4 : look.roughness, seed: ((hash(id) + seed) % MAX_SEED) || 1, mark, thing: place.thing, role: place.role,
    });
  };

  /**
   * A text element's lines: its own text, and its tspans — one that says where it is starts a line, the others go
   * on in it. A line is one part: bold, italic or underlined when all of it is.
   */
  const text = (el: Node, own: Record<string, string>, dx: number, dy: number, mark: string | null, { thing, role }: MermaidPlace): void => {
    const keep = el.attrs['xml:space'] === 'preserve';
    const anchorRaw = own['text-anchor'];
    const anchor = anchorRaw === 'middle' || anchorRaw === 'end' ? anchorRaw : 'start';
    let x = num(el.attrs.x), y = num(el.attrs.y), said = '', bold = true, italic = true, underline = true, size = 0;
    const end = (): void => {
      const line = keep ? said : said.replace(/\s+/g, ' ').trim();
      if (line.trim() !== '') parts.push({ type: 'text', text: line, x: x + dx - left, y: y + dy - top, size, anchor, bold, italic, underline, color: look.ink, mark, thing, role });
      said = '';
      bold = italic = underline = true;
    };
    const run = (c: Node, over: Record<string, string>): void => {
      if (c.tag === 'tspan') {
        const placed = ['x', 'y', 'dx', 'dy'].some((k) => c.attrs[k] !== undefined);
        if (placed) {
          end();
          x = num(c.attrs.x, x) + num(c.attrs.dx);
          y = num(c.attrs.y, y) + num(c.attrs.dy);
        }
        return c.children.forEach((cc) => run(cc, { ...over, ...c.attrs }));
      }
      if (c.tag !== '#text' || !c.text) return;
      said += c.text;
      size = num(value(over['font-size']), 16);
      // (A space between two bold words may stand outside them.)
      if (c.text.trim() === '') return;
      lose('words', cssColor(value(over.fill)));
      const w = value(over['font-weight']) ?? 'normal';
      bold &&= w === 'bold' || w === 'bolder' || num(w) >= 600;
      italic &&= /italic|oblique/.test(value(over['font-style']) ?? '');
      underline &&= /underline/.test(value(over['text-decoration']) ?? '');
    };
    el.children.forEach((c) => run(c, own));
    end();
  };

  root.children.forEach((c, i) => walk(c, { 'font-size': root.attrs['font-size'] ?? '16px' }, `${i}`, 0, 0, null, { thing: null, role: '', section: '' }));
  return { width, height, parts, warnings: [...warnings] };
}
