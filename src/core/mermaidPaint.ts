// What each part of a Mermaid diagram is drawn with: the colour and width its text writes, else its role's (`look`: a
// theme's), else the element's own, else konai's. None of Mermaid's own colours are used. The canvas, the editor's
// preview, the exports, the release and the warnings all go by this. Pure, no DOM.
// See docs/superpowers/specs/2026-12-31-mermaid-stage2-design.md §3.
import { flattenCurve } from './bezier.ts';
import { DEFAULT_STYLE } from './elements.ts';
import { DEFAULT_FONT } from './fonts.ts';
import { labelColor } from './labels.ts';
import { fillCoverage } from './look.ts';
import type { MermaidPart, MermaidShapePart, MermaidTextPart, Said } from './mermaidParts.ts';
import { pathStrokes } from './svgPath.ts';
import { tableMeasure } from './textWidth.ts';
import type { Box, FillStyle, MermaidElement, MermaidRole, Point, StrokeStyle } from './types.ts';
import { contrast, inkOn, mixed } from './warnings.ts';

export interface PaintedShape {
  type: 'shape';
  part: MermaidShapePart;
  role: MermaidRole;
  /** Null: no outline. */
  stroke: string | null;
  /** In the drawing's px (not the diagram's), as an element's strokeWidth. */
  width: number;
  dash: StrokeStyle;
  /** Null: not filled. */
  fill: string | null;
  /** Its fill is only the paper: it has none of its own. */
  paper: boolean;
  fillStyle: FillStyle;
  fillDensity?: MermaidElement['fillDensity'];
  fillAngle?: number;
  roughness: number;
  /** Its fill as it is seen (a fill of lines lets the paper through); null: none, or a head's or a dot's. */
  ground: string | null;
  /** The colours right under it. */
  on: readonly string[];
  /** A path's strokes that are drawn, when not all of them. */
  d?: string;
}
export interface PaintedText {
  type: 'text';
  part: MermaidTextPart;
  color: string;
  /** The colour the text writes for it, when it could not be seen there and is not the one drawn. */
  was: string | null;
  /** The colours right under it. */
  on: readonly string[];
}
export type Painted = PaintedShape | PaintedText;
/** What of an element its parts are painted by. */
export type PaintLook = Pick<MermaidElement, 'strokeColor' | 'backgroundColor' | 'fillStyle' | 'fillDensity' | 'fillAngle' | 'strokeWidth' | 'roughness' | 'look' | 'labelSize' | 'labelFont'>;

/** A note's paper where nothing says another. */
const NOTE_PAPER = '#fff5ad';
/**
 * A line, and words in the colour the text writes or in the one of their shape's line, are seen on a fill from this contrast
 * on (as a shape's words are left); a number in its dot, and words on a fill that the text writes, from the second.
 */
const LINE_SEEN = 1.8, WORDS_SEEN = 3;
/** A divider's line to its box's (as a table's), and the least it is. */
const THIN = 0.6, THINNEST = 1;
/** How wide Mermaid draws a usual line: one it draws thicker is as much thicker here, up to THICKEST times. */
const USUAL_WIDTH = 2, THICKEST = 2;
const MAX_WIDTH = 64;
/** Rings narrower than this, and heads, are drawn calmly, however rough the rest is. */
const SMALL_RING = 18, CALM = 0.4;
const HEAD_WIDTH = 2;
/** The words of a line to those of a box, as konai's own two sizes are. */
export const LINE_WORDS = 14 / 20;
/** Where a line of words has its middle above its baseline, as a share of its size (as Mermaid sets it: mermaidEngine.ts). */
export const WORDS_MIDDLE = 0.256;

const HEAD = /\b(marker|arrowhead)\b/, OPEN = /\b(extension|aggregation|lollipop|state-end)\b/, BAR = /\b(state-start|fork-join|end-state-inner)\b/, NUMBER = /\bsequenceNumber/, DIVIDER = /\bdivider\b/;

/** The role a part plays (a line's words and the paper under them: the line's). */
export function partRole(p: MermaidPart): MermaidRole {
  const section = p.thing?.section ?? '', kind = p.thing?.kind ?? '';
  if (/\b(edgeLabels|edgePaths|mindmap-edges|messages)\b/.test(section) || /\bactor-line\b/.test(p.role)) return 'line';
  if (/\bnotes\b/.test(section) || /^node note\b|\bstatediagram-note\b/.test(kind)) return 'note';
  if (/\b(clusters|boxes|fragments|rects)\b/.test(section)) return 'frame';
  if (!p.thing) return p.type === 'text' ? 'text' : 'box';
  return p.type === 'shape' && (BAR.test(p.role) || /\bstate-end\b/.test(p.role)) ? 'line' : 'box';
}
/** The paper under a line's words. */
const isPill = (p: MermaidPart): boolean => p.type === 'shape' && /\bedgeLabels\b/.test(p.thing?.section ?? '');

/** Points a shape goes through, in the diagram's coordinates: its corners, or its line's (a curve's: along it). */
function pointsOf(p: MermaidShapePart): Point[] {
  const [x, y, w, h] = p.form === 'rect' ? [p.x, p.y, p.width, p.height] : p.form === 'ellipse' ? [p.cx - p.width / 2, p.cy - p.height / 2, p.width, p.height] : [0, 0, 0, 0];
  const points: Point[] = p.form === 'line' ? [[p.x1, p.y1], [p.x2, p.y2]] : p.form === 'path' ? pathStrokes(p.d).flatMap((s) => flattenCurve(s.points, s.handles, s.closed)) : 'points' in p ? p.points : [[x, y], [x + w, y + h]];
  return points.map(([px, py]) => [px + p.dx, py + p.dy]);
}
function boxOf(points: readonly Point[]): Box {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const [x, y] of points) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
  return { x: left, y: top, width: right - left, height: bottom - top };
}
/** Whether `b` is in `a` (as good as). */
const holds = (a: Box, b: Box): boolean => b.x >= a.x - 1 && b.y >= a.y - 1 && b.x + b.width <= a.x + a.width + 1 && b.y + b.height <= a.y + a.height + 1;
/** Where a line is looked at to know what it runs over: between its points, at most LOOK_EVERY apart. */
const LOOK_EVERY = 8;
const alongOf = (points: readonly Point[]): Point[] => points.slice(1).flatMap((q, i): Point[] => {
  const [x, y] = points[i], n = Math.max(4, Math.ceil(Math.hypot(q[0] - x, q[1] - y) / LOOK_EVERY));
  return Array.from({ length: n - 1 }, (_, k) => [x + ((q[0] - x) * (k + 1)) / n, y + ((q[1] - y) * (k + 1)) / n]);
});

/** Seen on light and on dark: for a line that runs over both. */
const BETWEEN = '#868e96';
const GREYS = Array.from({ length: 15 }, (_, i) => `#${((i + 1) * 16).toString(16).padStart(2, '0').repeat(3)}`);
/** How well `c` is seen where it is seen worst. */
const worstOn = (c: string, grounds: readonly string[]): number => Math.min(...grounds.map((g) => contrast(c, g) ?? 21));
/**
 * `c`, where it is seen worse than `least` on one of `grounds`: the usual ink or white — whichever is seen better on all
 * of them —, else grey; when that is not seen either, what is seen best. On the paper alone a colour stays as picked.
 */
function seenOn(c: string, grounds: readonly string[], paper: string, least: number): string {
  if (grounds.every((g) => g === paper) || worstOn(c, grounds) >= least) return c;
  const ink = DEFAULT_STYLE.strokeColor, better = worstOn(ink, grounds) >= worstOn('#ffffff', grounds) ? ink : '#ffffff';
  const good = [better, BETWEEN].find((o) => worstOn(o, grounds) >= least);
  if (good) return good;
  // None is seen well on all of them: the one, any grey too, that is seen best where it is seen worst.
  return [better, BETWEEN, ...GREYS].reduce((best, o) => (worstOn(o, grounds) > worstOn(best, grounds) ? o : best), c);
}

/** With a size of the element's own the words of the lines, and the paper under them, are smaller than Mermaid set them: about their middle. */
function smaller(parts: readonly MermaidPart[], size: number | undefined): readonly MermaidPart[] {
  if (size === undefined) return parts;
  const middles = new Map<unknown, number>();
  for (const p of parts) if (p.type === 'shape' && p.form === 'rect' && isPill(p) && !middles.has(p.thing)) middles.set(p.thing, p.y + p.dy + p.height / 2);
  // (Not where the text says how big they are, nor what Mermaid sets in a size of its own.)
  const given = new Set(parts.flatMap((p) => (p.type === 'text' && p.size === size && !p.sizeSaid ? [p.thing] : [])));
  return parts.map((p): MermaidPart => {
    if (partRole(p) !== 'line' || !given.has(p.thing) || (p.type === 'text' && NUMBER.test(p.role))) return p;
    if (p.type === 'text') {
      const mid = p.y - p.size * WORDS_MIDDLE, about = middles.get(p.thing) ?? mid, now = p.size * LINE_WORDS;
      return { ...p, size: now, y: about + (mid - about) * LINE_WORDS + now * WORDS_MIDDLE };
    }
    if (!isPill(p) || p.form !== 'rect') return p;
    const width = p.width * LINE_WORDS, height = p.height * LINE_WORDS;
    return { ...p, x: p.x + (p.width - width) / 2, y: p.y + (p.height - height) / 2, width, height, radius: p.radius * LINE_WORDS };
  });
}

/**
 * The parts of a diagram (mermaidParts.ts) with what each is drawn with, in their order; those that would show
 * nothing are left out. `paper`: the colour under the diagram. `scale`: how much bigger than 1:1 it is drawn.
 */
export function paintMermaid(given: readonly MermaidPart[], el: PaintLook, paper: string, scale = 1): Painted[] {
  const parts = smaller(given, el.labelSize), look = el.look ?? {}, thinner = Math.min(1, scale);
  /** (With no line colour — なし — nothing of a diagram would be seen: the ink that is, instead.) */
  const strokeOf = (r: MermaidRole): string => {
    const c = look[r]?.strokeColor ?? el.strokeColor;
    return c === 'transparent' ? inkOn(paper, c) : c;
  };
  const widthOf = (r: MermaidRole): number => look[r]?.strokeWidth ?? el.strokeWidth;
  const inked = (c: string): string | null => (c === 'transparent' ? null : c);
  /** The fill of a part whose text writes none; null: the paper. */
  const backOf = (r: MermaidRole): string | null => inked(r === 'box' ? look.box?.backgroundColor ?? el.backgroundColor : r === 'frame' ? look.frame?.backgroundColor ?? 'transparent' : r === 'note' ? look.note?.backgroundColor ?? NOTE_PAPER : 'transparent');
  const saidOf = (v: Said<string> | null): string | null => (v?.said ? v.value : null);

  /** The colours the text gives its lines, by their ids: their heads and words are in them too. */
  const lines = new Map<string, Said<string>>();
  for (const p of parts) {
    const said = p.type === 'shape' && p.thing && partRole(p) === 'line' && !isPill(p) && !HEAD.test(p.role) && saidOf(p.stroke) ? p.stroke : null;
    if (said && p.thing && !lines.has(p.thing.id)) lines.set(p.thing.id, said);
  }
  const lineOf = (p: MermaidPart, role: MermaidRole): Said<string> | null => (role === 'line' && lines.get(p.thing?.id ?? '')) || null;
  const inkOf = (p: MermaidPart, role: MermaidRole): string => lineOf(p, role)?.value ?? strokeOf(role);
  /** Whether the ink of a role is a theme's of konai's, made for its own fills and paper: nobody picked it for this one. */
  const inkOfTheme = (role: MermaidRole): boolean => look[role]?.strokeColor !== undefined;

  /** What has been filled so far, the topmost last. */
  const grounds: { box: Box; color: string }[] = [];
  let coloured = false;
  /** The fills that the text writes, as they are seen. */
  const writtenFills = new Set<string>();
  /** What is right under some points, each colour once; `along`: under the line through them. (A line that ends at a box's edge may be a hair outside it.) */
  const under = (points: readonly Point[], along = false): string[] => {
    const all = boxOf(points), near = grounds.filter(({ box: b }) => all.x <= b.x + b.width + 1 && all.x + all.width >= b.x - 1 && all.y <= b.y + b.height + 1 && all.y + all.height >= b.y - 1);
    if (!near.length) return [paper];
    return [...new Set((along ? alongOf(points) : points).map(([x, y]) => near.findLast(({ box: b }) => x >= b.x - 1 && x <= b.x + b.width + 1 && y >= b.y - 1 && y <= b.y + b.height + 1)?.color ?? paper))];
  };
  /** The fills of each thing (color null: the paper), the first first. */
  const filled = new Map<unknown, { box: Box; color: string | null }[]>();

  /** What the lines of a frame made of lines (a loop's, an alt's) run over, all of them, before its own heading is there: they are in one colour. */
  const frames = new Map<unknown, string[]>();
  const frameOn = (p: MermaidShapePart): string[] => {
    const known = frames.get(p.thing);
    if (known) return known;
    const on = [...new Set(parts.flatMap((q) => (q.type === 'shape' && q.form === 'line' && q.thing === p.thing ? under(pointsOf(q), true) : [])))];
    frames.set(p.thing, on);
    return on;
  };

  const out: Painted[] = [];
  for (const p of parts) {
    const role = partRole(p);
    if (p.type === 'text') {
      // Looked at from the first letter to the last: words may be half on a bar, half on the paper.
      const wide = tableMeasure(p.text, p.size, el.labelFont ?? DEFAULT_FONT), left = p.x - (p.anchor === 'start' ? 0 : p.anchor === 'end' ? wide : wide / 2);
      const y = p.y - p.size * WORDS_MIDDLE, edge = Math.min(wide / 2, p.size / 4), on = under([[left + edge, y], [left + wide / 2, y], [left + wide - edge, y]], true);
      // (The number in a line's dot is not in the line's colour, but on it.)
      const written = p.said ?? (NUMBER.test(p.role) ? null : lineOf(p, role)?.value ?? null), color = written ?? labelColor({ strokeColor: inkOf(p, role) });
      // (A colour of the text's own is mended on the paper too, and a number, whose dot may be of the paper's colour.)
      const least = !written && (NUMBER.test(p.role) || on.some((g) => writtenFills.has(g))) ? WORDS_SEEN : LINE_SEEN;
      const seen = seenOn(color, on, written || NUMBER.test(p.role) || inkOfTheme(role) ? '' : paper, least);
      out.push({ type: 'text', part: p, color: seen, was: written && seen !== written ? written : null, on });
      continue;
    }
    const points = pointsOf(p);
    if (!points.length) continue;
    const box = boxOf(points);
    if (isPill(p)) {
      grounds.push({ box, color: paper });
      out.push({ type: 'shape', part: p, role, stroke: null, width: 0, dash: 'solid', fill: paper, paper: true, fillStyle: 'solid', roughness: 0, ground: paper, on: [] });
      continue;
    }
    const head = HEAD.test(p.role), ring = p.form === 'ellipse' && p.width < SMALL_RING, open = OPEN.test(p.role) || (head && p.form === 'ellipse' && ring && /\b(zeroOrOne|zeroOrMore)\b/.test(p.role));
    const inky = !open && (head || BAR.test(p.role) || NUMBER.test(p.role)), divider = DIVIDER.test(p.role), of = p.thing ?? p;
    /** The fill of the same thing that this part is in. */
    const within = filled.get(of)?.find((f) => holds(f.box, box));

    // ---- Its fill ----
    let fill: string | null = null, onlyPaper = false, fillStyle: FillStyle = 'solid';
    const saidFill = saidOf(p.fill);
    if (p.form !== 'line' && (p.fill || (open && head))) {
      if (inky) fill = saidFill ?? inkOf(p, role);
      else if (open) { fill = saidFill ?? paper; onlyPaper = !saidFill; }
      else {
        const back = saidFill ?? backOf(role);
        // What is of the colour that is there already (a table's rows, a frame's second box) is not filled again.
        if (!within || (saidFill && saidFill !== within.color)) {
          fill = back ?? paper;
          onlyPaper = back === null;
          if (back !== null && role !== 'note' && p.thing?.section !== 'activations') fillStyle = look[role]?.fillStyle ?? el.fillStyle;
          if (!within) filled.set(of, [...(filled.get(of) ?? []), { box, color: back }]);
        }
      }
    }

    // ---- Its line ----
    const usual = widthOf(role), raw = p.strokeWidth.value ?? USUAL_WIDTH;
    const wide = Math.min(MAX_WIDTH, p.strokeWidth.said ? raw : head ? Math.min(usual, HEAD_WIDTH) : divider ? Math.max(THINNEST, usual * THIN)
      : role === 'line' && raw > USUAL_WIDTH ? usual * Math.min(THICKEST, raw / USUAL_WIDTH) : usual);
    const width = Math.round(wide * thinner * 1000) / 1000;
    let stroke = p.stroke && width > 0 ? saidOf(p.stroke) ?? inkOf(p, role) : null;

    const density = look[role]?.fillDensity ?? el.fillDensity, angle = look[role]?.fillAngle ?? el.fillAngle;
    const lined = fillStyle === 'solid' ? {} : { ...(density === undefined ? {} : { fillDensity: density }), ...(angle === undefined ? {} : { fillAngle: angle }) };
    /** Its fill as it is seen. */
    const own = !fill || head || inky ? null : onlyPaper ? paper : mixed(fill, paper, fillCoverage({ ...lined, fillStyle, strokeWidth: width || usual * thinner, roughness: el.roughness, width: box.width * scale, height: box.height * scale }));

    // ---- What is not seen on what is under it is made to be (but for a line's colour that the text writes itself) ----
    const themed = (v: Said<string> | null): boolean => { const by = v?.said ? v : lineOf(p, role); return by ? by.theme ?? false : inkOfTheme(role); };
    const mendStroke = stroke !== null && (!saidOf(p.stroke) || themed(p.stroke)), mendFill = inky && fill !== null && (!saidFill || themed(p.fill));
    const framed = role === 'frame' && p.form === 'line' && p.thing ? frameOn(p) : null;
    let on: readonly string[] = [paper];
    if (coloured || themed(p.stroke) || themed(p.fill)) {
      const inner = DIVIDER.test(p.role) || inky || head || (!p.fill && !!within), edge = role !== 'line' && !inner && p.form !== 'line';
      const middle: Point[] = [[box.x + box.width / 2, box.y + box.height / 2]];
      on = framed ?? (edge || points.length < 2 ? under(points) : p.form === 'ellipse' || (head && p.fill) || BAR.test(p.role) ? under(middle) : under(points, true));
      // (On the paper alone what was picked stays; what a theme of the text brings was made for another paper.)
      const mend = (c: string, v: Said<string> | null, grounds: readonly string[]): string => (themed(v) || on.some((g) => g !== paper) ? seenOn(c, grounds, '', LINE_SEEN) : c);
      // An outline is seen by its fill, when that is; else it is to be seen on what is round it, and on the fill.
      if (stroke && mendStroke && !(edge && own && worstOn(own, on) >= LINE_SEEN) && worstOn(stroke, on) < LINE_SEEN) stroke = mend(stroke, p.stroke, edge && own ? [...on, own] : on);
      if (fill && mendFill) fill = mend(fill, p.fill, on);
    }
    // (A dot's or a bar's colour is known only now.)
    const ground = inky && !head ? fill : own;
    if (ground) {
      grounds.push({ box, color: ground });
      if (saidFill) writtenFills.add(ground);
      coloured ||= ground !== paper;
    }
    // (A table's lines come with its outline once more.)
    const d = divider && p.form === 'path' ? p.d.split(/(?=M)/).filter((s) => !/z\s*$/i.test(s)).join('') : undefined;
    if ((!stroke && !fill) || d === '') continue;
    out.push({
      type: 'shape', part: p, role, stroke, width: stroke ? width : 0, fill, paper: onlyPaper, fillStyle, ...lined,
      dash: head ? 'solid' : p.dash ? (p.dash[0] <= 2 ? 'dotted' : 'dashed') : role === 'line' ? 'solid' : look[role]?.strokeStyle ?? 'solid',
      roughness: head || ring ? Math.min(CALM, el.roughness) : el.roughness, ground: own, on, ...(d === undefined || (p.form === 'path' && d === p.d) ? {} : { d }),
    });
  }
  return out;
}

/** Whether the text writes the colour itself (not the theme it names). */
export const writtenItself = (v: Said<string> | null): boolean => !!v?.said && !v.theme;
/**
 * The one colour for a shape or a line and the words on it, as konai's own have (labels.ts) — released, it is to be one
 * thing to go on with, even if a colour changes a little: the line's, when the words are seen in it; else the words' own.
 * Null: the text writes the words another colour, or there is none that both are seen in. `on`: what is under the words
 * there (not given: what was under them); 'transparent': no line, the words in the usual ink.
 */
export function inkForBoth(line: PaintedShape, words: readonly Pick<PaintedText, 'color' | 'on' | 'part'>[], on: readonly string[] = [...new Set(words.flatMap((w) => w.on))]): string | null {
  const shown = labelColor({ strokeColor: line.stroke ?? 'transparent' });
  if (words.some((w) => w.color !== shown && w.part.said !== null && !w.part.theme)) return null;
  if (words.every((w) => w.color === shown) || worstOn(shown, on) >= LINE_SEEN) return line.stroke ?? 'transparent';
  if (line.stroke === null) return null;
  // (A box is seen by its line on its fill, or by its fill; a line only where it runs.)
  return words.map((w) => w.color).find((c) => worstOn(c, line.ground ? on : [...on, ...line.on]) >= LINE_SEEN) ?? null;
}
/** How wide a line is drawn once it is released: a mind map's branch as a usual line — thick, konai's short curves have rough edges. */
export const releasedWidth = (q: PaintedShape): number => (/\bmindmap-edges\b/.test(q.part.thing?.section ?? '') && !q.part.strokeWidth.said ? q.width / Math.min(THICKEST, Math.max(1, (q.part.strokeWidth.value ?? USUAL_WIDTH) / USUAL_WIDTH)) : q.width);
/** The fill of a box once it is released: of the paper only (`fill`: what it is filled with) it has none, but where it lies on another colour, which would show through. */
export const releasedFill = (box: PaintedShape, fill: string | null = box.fill, paper = box.paper): string => (fill === null || (paper && box.on.every((c) => c === fill)) ? 'transparent' : fill);
