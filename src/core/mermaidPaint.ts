// What each part of a Mermaid diagram is drawn with: the colour and width its text writes, else its role's (`look`: a
// theme's), else the element's own, else konai's. None of Mermaid's own colours are used. The canvas, the editor's
// preview, the exports, the release and the warnings all go by this. Pure, no DOM.
// See docs/superpowers/specs/2026-12-31-mermaid-stage2-design.md §3.
import { DEFAULT_STYLE } from './elements.ts';
import { labelColor } from './labels.ts';
import { fillCoverage } from './look.ts';
import type { MermaidPart, MermaidShapePart, MermaidTextPart } from './mermaidParts.ts';
import { pathStrokes } from './svgPath.ts';
import type { Box, FillStyle, MermaidElement, MermaidRole, Point, StrokeStyle } from './types.ts';
import { contrast, mixed } from './warnings.ts';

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
  /** A path's strokes that are drawn, when not all of them. */
  d?: string;
}
export interface PaintedText {
  type: 'text';
  part: MermaidTextPart;
  color: string;
  /** The colour the text writes for it, when it could not be seen there and is not the one drawn. */
  was: string | null;
}
export type Painted = PaintedShape | PaintedText;
/** What of an element its parts are painted by. */
export type PaintLook = Pick<MermaidElement, 'strokeColor' | 'backgroundColor' | 'fillStyle' | 'fillDensity' | 'fillAngle' | 'strokeWidth' | 'roughness' | 'look' | 'labelSize'>;

/** A note's paper where nothing says another. */
const NOTE_PAPER = '#fff5ad';
/** A line, and words in the colour the text writes, are seen on a fill from this contrast on; other words from the second. */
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
const LINE_WORDS = 14 / 20;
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

/** Points a shape goes through, in the diagram's coordinates: its corners, or its line's. */
function pointsOf(p: MermaidShapePart): Point[] {
  const [x, y, w, h] = p.form === 'rect' ? [p.x, p.y, p.width, p.height] : p.form === 'ellipse' ? [p.cx - p.width / 2, p.cy - p.height / 2, p.width, p.height] : [0, 0, 0, 0];
  const points: Point[] = p.form === 'line' ? [[p.x1, p.y1], [p.x2, p.y2]] : p.form === 'path' ? pathStrokes(p.d).flatMap((s) => s.points) : 'points' in p ? p.points : [[x, y], [x + w, y + h]];
  return points.map(([px, py]) => [px + p.dx, py + p.dy]);
}
function boxOf(points: readonly Point[]): Box {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const [x, y] of points) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
  return { x: left, y: top, width: right - left, height: bottom - top };
}
/** Whether `b` is in `a` (as good as). */
const holds = (a: Box, b: Box): boolean => b.x >= a.x - 1 && b.y >= a.y - 1 && b.x + b.width <= a.x + a.width + 1 && b.y + b.height <= a.y + a.height + 1;
/** Where a line is looked at to know what it runs over: its points, and between them. */
const alongOf = (points: readonly Point[]): Point[] => points.slice(1).flatMap((q, i): Point[] => [0.25, 0.5, 0.75].map((t) => [points[i][0] + (q[0] - points[i][0]) * t, points[i][1] + (q[1] - points[i][1]) * t]));

/** `c`, or the usual ink or white — whichever is seen better on all of `grounds` — where it is seen worse than `least` on one of them. On the paper alone a colour stays as picked. */
function seenOn(c: string, grounds: readonly string[], paper: string, least: number): string {
  if (grounds.every((g) => g === paper)) return c;
  const worst = (of: string): number => Math.min(...grounds.map((g) => contrast(of, g) ?? 21));
  const now = worst(c);
  if (now >= least) return c;
  const dark = worst(DEFAULT_STYLE.strokeColor), white = worst('#ffffff');
  return Math.max(dark, white) <= now ? c : dark >= white ? DEFAULT_STYLE.strokeColor : '#ffffff';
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
  const strokeOf = (r: MermaidRole): string => look[r]?.strokeColor ?? el.strokeColor;
  const widthOf = (r: MermaidRole): number => look[r]?.strokeWidth ?? el.strokeWidth;
  const inked = (c: string): string | null => (c === 'transparent' ? null : c);
  /** The fill of a part whose text writes none; null: the paper. */
  const backOf = (r: MermaidRole): string | null => inked(r === 'box' ? look.box?.backgroundColor ?? el.backgroundColor : r === 'frame' ? look.frame?.backgroundColor ?? 'transparent' : r === 'note' ? look.note?.backgroundColor ?? NOTE_PAPER : 'transparent');
  const saidOf = (v: { value: string | null; said: boolean } | null): string | null => (v?.said ? v.value : null);

  /** The colours the text gives its lines, by their ids: their heads and words are in them too. */
  const lines = new Map<string, string>();
  for (const p of parts) {
    const said = p.type === 'shape' && p.thing && partRole(p) === 'line' && !isPill(p) && !HEAD.test(p.role) ? saidOf(p.stroke) : null;
    if (said && p.thing && !lines.has(p.thing.id)) lines.set(p.thing.id, said);
  }
  const inkOf = (p: MermaidPart, role: MermaidRole): string => (role === 'line' && lines.get(p.thing?.id ?? '')) || strokeOf(role);

  /** What has been filled so far, the topmost last. */
  const grounds: { box: Box; color: string }[] = [];
  let coloured = false;
  const under = ([x, y]: Point): string => grounds.findLast(({ box: b }) => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height)?.color ?? paper;
  /** The fills of each thing (color null: the paper), the first first. */
  const filled = new Map<unknown, { box: Box; color: string | null }[]>();

  const out: Painted[] = [];
  for (const p of parts) {
    const role = partRole(p);
    if (p.type === 'text') {
      const x = p.x + (p.anchor === 'start' ? p.size / 4 : p.anchor === 'end' ? -p.size / 4 : 0), on = under([x, p.y - p.size * WORDS_MIDDLE]);
      const color = p.said ?? labelColor({ strokeColor: inkOf(p, role) });
      // (A colour of the text's own is mended on the paper too.)
      const seen = seenOn(color, [on], p.said ? '' : paper, p.said ? LINE_SEEN : WORDS_SEEN);
      out.push({ type: 'text', part: p, color: seen, was: p.said && seen !== p.said ? p.said : null });
      continue;
    }
    const points = pointsOf(p);
    if (!points.length) continue;
    const box = boxOf(points);
    if (isPill(p)) {
      grounds.push({ box, color: paper });
      out.push({ type: 'shape', part: p, role, stroke: null, width: 0, dash: 'solid', fill: paper, paper: true, fillStyle: 'solid', roughness: 0 });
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
      if (inky) fill = saidFill ?? inked(inkOf(p, role));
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
    let stroke = p.stroke && width > 0 ? saidOf(p.stroke) ?? inked(inkOf(p, role)) : null;

    // What stands on a fill, not on the paper, is made to be seen there (but for a line's colour that the text writes).
    const inner = divider || inky || head || (role !== 'line' && !p.fill && !!within), sees = (coloured || inky) && (inner || role === 'line');
    if (sees) {
      const at = p.form === 'ellipse' || (head && p.fill) || BAR.test(p.role) ? [[box.x + box.width / 2, box.y + box.height / 2] as Point] : alongOf(points), on = [...new Set((at.length ? at : points).map(under))];
      if (stroke && !saidOf(p.stroke)) stroke = seenOn(stroke, on, paper, LINE_SEEN);
      if (inky && fill && !saidFill) fill = seenOn(fill, on, paper, LINE_SEEN);
    }
    const density = look[role]?.fillDensity ?? el.fillDensity, angle = look[role]?.fillAngle ?? el.fillAngle;
    const lined = fillStyle === 'solid' ? {} : { ...(density === undefined ? {} : { fillDensity: density }), ...(angle === undefined ? {} : { fillAngle: angle }) };
    if (fill && !head) {
      const color = onlyPaper ? paper : mixed(fill, paper, fillCoverage({ ...lined, fillStyle, strokeWidth: width || usual * thinner, roughness: el.roughness, width: box.width * scale, height: box.height * scale }));
      grounds.push({ box, color });
      coloured ||= color !== paper;
    }
    // (A table's lines come with its outline once more.)
    const d = divider && p.form === 'path' ? p.d.split(/(?=M)/).filter((s) => !/z\s*$/i.test(s)).join('') : undefined;
    if ((!stroke && !fill) || d === '') continue;
    out.push({
      type: 'shape', part: p, role, stroke, width: stroke ? width : 0, fill, paper: onlyPaper, fillStyle, ...lined,
      dash: head ? 'solid' : p.dash ? (p.dash[0] <= 2 ? 'dotted' : 'dashed') : role === 'line' ? 'solid' : look[role]?.strokeStyle ?? 'solid',
      roughness: head || ring ? Math.min(CALM, el.roughness) : el.roughness, ...(d === undefined || (p.form === 'path' && d === p.d) ? {} : { d }),
    });
  }
  return out;
}
