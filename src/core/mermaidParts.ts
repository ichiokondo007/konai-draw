// Mermaid's SVG (mermaidEngine.ts) → the shapes and texts it is made of: each shape's form, colours, width and a seed
// of its own, each text where Mermaid set it — and which of the colours and widths the diagram's text writes. What they
// are drawn with is mermaidPaint.ts's. Shadows are dropped. What the SVG holds that is not known here is left out and
// said in `warnings`. Pure, no DOM; the same drawing and seed give the same parts.
// See docs/superpowers/specs/2026-12-31-mermaid-rebuild-design.md §3, 2026-12-31-mermaid-stage2-design.md §3.
import { cssColor } from './cssColor.ts';
import type { MermaidDrawn, MermaidFailure } from './mermaidEngine.ts';
import type { Point } from './types.ts';

/** A shape's form, in its own coordinates (the part's dx, dy move it into the diagram's). */
export type MermaidForm =
  | { form: 'rect'; x: number; y: number; width: number; height: number; radius: number }
  | { form: 'ellipse'; cx: number; cy: number; width: number; height: number }
  | { form: 'line'; x1: number; y1: number; x2: number; y2: number }
  | { form: 'polygon' | 'polyline'; points: Point[] }
  | { form: 'path'; d: string };
/** A colour (#rrggbb) or a width as the SVG has it — null: not one that can be read, a computed one — and whether the diagram's text says so. */
export interface Said<T> { value: T | null; said: boolean; /** It is of the theme the text names, not written itself. */ theme?: boolean }
export type MermaidShapePart = MermaidForm & {
  type: 'shape';
  dx: number;
  dy: number;
  /** Null: no outline. */
  stroke: Said<string> | null;
  /** Null: not filled. */
  fill: Said<string> | null;
  /** `px`: written with its unit. */
  strokeWidth: Said<number> & { px: boolean };
  dash: number[] | null;
  /** Its own classes (`role` has those it is in, too). */
  klass: string;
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
/** Words of a line that look the same. */
export interface MermaidRun { text: string; bold: boolean; italic: boolean; underline: boolean }
export type MermaidTextPart = MermaidPlace & {
  type: 'text';
  text: string;
  /** Where the line is written: x by `anchor`, y its baseline, in the diagram's coordinates. */
  x: number;
  y: number;
  size: number;
  /** Whether the diagram's text says how big it is. */
  sizeSaid: boolean;
  anchor: 'start' | 'middle' | 'end';
  /** All of the line is. */
  bold: boolean;
  italic: boolean;
  underline: boolean;
  /** The line in its order: `text`, in parts where a part of it only is bold, slanted or underlined. */
  runs: MermaidRun[];
  /** The colour the diagram's text writes for it; `theme`: it is only of the theme the text names. */
  said: string | null;
  theme?: true;
  mark: string | null;
};
export type MermaidPart = MermaidShapePart | MermaidTextPart;
export interface MermaidParts { width: number; height: number; parts: MermaidPart[]; warnings: string[] }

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

/** The widths Mermaid writes as plain numbers itself, whatever the theme: heads, all of a sequence diagram's lines, the ends of a state diagram, a mind map's lines, thick links (and the boxes of the labels of lines). */
const OWN_WIDTH = /\b(marker|arrowhead|state-end|end-state-inner|actor-line|actor-man|loopLine|messageLine[01]|sequenceNumber\S*|edge-depth-\d+)\b/, THICK = /\bedge-thickness-thick\b/, THICK_WIDTH = 3.5;

/**
 * A drawing of Mermaid's (what renderMermaid says of a text; its SVG alone: no colour is taken for the text's) as its
 * shapes and texts. `seed` is the element's: each shape's own seed comes from it and from where the shape is in the SVG.
 */
export function mermaidParts(drawn: string | Pick<MermaidDrawn, 'svg' | 'others'>, options: { seed?: number } = {}): MermaidParts {
  const read = readParts(typeof drawn === 'string' ? drawn : drawn.svg, options.seed ?? 1);
  const others = typeof drawn === 'string' ? null : drawn.others();
  if (others) tellSaid(read.parts, others.svgs.map((svg) => readParts(svg, 1).parts), others.theme);
  else for (const p of read.parts) if (p.type === 'text') p.said = null;
  return read;
}

/** `mermaidParts`, or why it cannot be: one diagram that is at fault does not keep the others from being drawn. */
export function partsOrWhy(drawn: Pick<MermaidDrawn, 'svg' | 'others'>, options: { seed?: number } = {}): (MermaidParts & { ok: true }) | MermaidFailure {
  try {
    return { ok: true, ...mermaidParts(drawn, options) };
  } catch (e) {
    return faultOf(e);
  }
}
/** Something thrown where nothing should be, as the reason a diagram is not drawn. */
export const faultOf = (e: unknown): MermaidFailure => ({ ok: false, code: 'other', reason: String(e instanceof Error ? e.message : e).split(/\r?\n/)[0] });

/**
 * Tells the colours and widths the text writes: those that are the same in every theme. `theme`: the text names one, so
 * its other colours are the text's too, but marked. A part is known again by the
 * thing it is of and its place among that thing's shapes (or texts), not by its form: a theme may add parts of its own
 * (a mind map's) or draw a box otherwise.
 */
function tellSaid(parts: readonly MermaidPart[], others: readonly (readonly MermaidPart[])[], theme: boolean): void {
  const named = (list: readonly MermaidPart[]): [string, MermaidPart][] => {
    const count = new Map<string, number>();
    return list.map((p) => {
      const of = JSON.stringify([p.type, p.thing?.section, p.thing?.id, p.thing?.kind]), n = count.get(of) ?? 0;
      count.set(of, n + 1);
      return [`${of}${n}`, p];
    });
  };
  const maps = others.map((list) => new Map(named(list)));
  for (const [name, p] of named(parts)) {
    const same = maps.map((m) => m.get(name));
    const everywhere = (value: unknown, of: (q: MermaidPart) => unknown): boolean => value !== null && value !== undefined && same.every((q) => q !== undefined && of(q) === value);
    if (p.type === 'text') {
      p.sizeSaid = everywhere(p.size, (q) => q.type === 'text' && q.size);
      if (p.said !== null && !everywhere(p.said, (q) => q.type === 'text' && q.said)) { if (theme) p.theme = true; else p.said = null; }
      continue;
    }
    for (const k of ['fill', 'stroke'] as const) {
      const mine = p[k];
      if (!mine) continue;
      // (The boxes of a mind map have no lines in some themes: of one whose fill the text writes, those that have a line tell.)
      const lines = k === 'stroke' && p.thing?.section === 'mindmap-nodes' && p.fill?.said && !p.fill.theme ? same.flatMap((q) => (q?.type === 'shape' && q.stroke ? [q.stroke.value] : [])) : [];
      const itself = lines.length && mine.value !== null ? lines.every((v) => v === mine.value) : everywhere(mine.value, (q) => q.type === 'shape' && q[k]?.value);
      mine.said = itself || (theme && mine.value !== null);
      mine.theme = mine.said && !itself;
    }
    p.strokeWidth.said = everywhere(p.strokeWidth.value, (q) => q.type === 'shape' && q.strokeWidth.value);
    // (Mermaid writes a thick link's width with no unit; one the text gives has the text's.)
    if (OWN_WIDTH.test(p.role) || p.thing?.section === 'edgeLabels' || (THICK.test(p.thing?.kind ?? '') && p.strokeWidth.value === THICK_WIDTH && !p.strokeWidth.px)) p.strokeWidth.said = false;
  }
}

/** A line's words in as few runs as show it; its white space as the SVG has it (`keep`), or closed up. */
function lineOf(given: readonly MermaidRun[], keep: boolean): MermaidRun[] {
  const blank = (r: MermaidRun): boolean => r.text.trim() === '', alike = (a: MermaidRun, b: MermaidRun): boolean => a.bold === b.bold && a.italic === b.italic && a.underline === b.underline;
  const out: MermaidRun[] = [];
  given.forEach((r, i) => {
    // (A space between two bold words may stand outside them.)
    const before = given.slice(0, i).findLast((q) => !blank(q)), after = given.slice(i + 1).find((q) => !blank(q)), by = before && after && !alike(before, after) ? r : before ?? after ?? r;
    let text = keep ? r.text : r.text.replace(/\s+/g, ' ');
    if (!keep && /^$|\s$/.test(out.at(-1)?.text ?? '')) text = text.trimStart();
    if (!keep && !after) text = text.trimEnd();
    const run = { ...(blank(r) ? by : r), text }, last = out.at(-1);
    if (text === '') return;
    if (last && alike(last, run)) out[out.length - 1] = { ...last, text: last.text + text };
    else out.push(run);
  });
  return out;
}

/** One SVG read. (A text's `said`: the colour it has there.) */
function readParts(svg: string, seed: number): MermaidParts {
  const parts: MermaidPart[] = [], warnings = new Set<string>();
  const root = readSvg(svg);
  if (!root) return { width: 0, height: 0, parts, warnings: ['the SVG could not be read'] };
  const value = readVars(root.attrs.style ?? '');
  const box = (root.attrs.viewBox ?? '').trim().split(/[\s,]+/).map(Number);
  const [left, top, width, height] = box.length === 4 && box.every(Number.isFinite) ? box : [0, 0, num(root.attrs.width), num(root.attrs.height)];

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
    const colour = (raw: string): Said<string> | null => {
      if (raw === 'none') return null;
      const c = cssColor(value(raw));
      return c === 'transparent' ? null : { value: c, said: false };
    };
    const stroke = colour(own.stroke ?? 'none'), fill = colour(own.fill ?? (el.tag === 'line' || el.tag === 'polyline' ? 'none' : '#000000'));
    if (!stroke && !fill) return;
    const width = value(own['stroke-width']), dashRaw = own['stroke-dasharray'];
    const dash = stroke && dashRaw && dashRaw !== 'none' ? dashRaw.trim().split(/[\s,]+/).map(Number).filter(Number.isFinite) : [];
    parts.push({
      type: 'shape', ...form, dx: dx - left, dy: dy - top, stroke, fill, strokeWidth: { value: width === null ? null : num(width, 1), said: false, px: /px$/.test(width ?? '') }, dash: dash.length ? dash : null,
      klass, seed: ((hash(id) + seed) % MAX_SEED) || 1, mark, thing: place.thing, role: place.role,
    });
  };

  /**
   * A text element's lines: its own text, and its tspans — one that says where it is starts a line, the others go
   * on in it. A line is one part, its words told in runs of one look.
   */
  const text = (el: Node, own: Record<string, string>, dx: number, dy: number, mark: string | null, { thing, role }: MermaidPlace): void => {
    const keep = el.attrs['xml:space'] === 'preserve';
    const anchorRaw = own['text-anchor'];
    const anchor = anchorRaw === 'middle' || anchorRaw === 'end' ? anchorRaw : 'start';
    let x = num(el.attrs.x), y = num(el.attrs.y), runs: MermaidRun[] = [], size = 0, colour: string | null = null;
    const end = (): void => {
      const line = lineOf(runs, keep), text = line.map((r) => r.text).join('');
      if (text.trim() !== '') parts.push({ type: 'text', text, x: x + dx - left, y: y + dy - top, size, sizeSaid: false, anchor, bold: line.every((r) => r.bold), italic: line.every((r) => r.italic), underline: line.every((r) => r.underline), runs: line, said: colour, mark, thing, role });
      runs = [];
      colour = null;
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
      size = num(value(over['font-size']), 16);
      const w = value(over['font-weight']) ?? 'normal';
      runs.push({
        text: c.text, bold: w === 'bold' || w === 'bolder' || num(w) >= 600, italic: /italic|oblique/.test(value(over['font-style']) ?? ''),
        underline: /underline/.test(value(over['text-decoration']) ?? ''),
      });
      if (c.text.trim() === '') return;
      const inked = cssColor(value(over.fill));
      colour ??= inked === 'transparent' ? null : inked;
    };
    el.children.forEach((c) => run(c, own));
    end();
  };

  root.children.forEach((c, i) => walk(c, { 'font-size': root.attrs['font-size'] ?? '16px' }, `${i}`, 0, 0, null, { thing: null, role: '', section: '' }));
  return { width, height, parts, warnings: [...warnings] };
}
