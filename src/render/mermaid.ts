// A Mermaid diagram: its shapes drawn by rough.js, its words in konai-font. Drawn by render.ts.
import type { RoughCanvas } from 'roughjs/bin/canvas';
import type { Drawable, Options } from 'roughjs/bin/core';
import { cssFont, DEFAULT_FONT } from '../core/fonts.ts';
import { paintMermaid } from '../core/mermaidPaint.ts';
import type { Painted, PaintedShape, PaintedText } from '../core/mermaidPaint.ts';
import { faultOf } from '../core/mermaidParts.ts';
import type { MermaidParts, MermaidRun } from '../core/mermaidParts.ts';
import type { Box, MermaidElement, StrokeStyle } from '../core/types.ts';
import { wrapText } from '../core/wrap.ts';
import type { MermaidSource } from '../mermaidStore.ts';
import { drawablesBounds } from './fillBitmaps.ts';
import { fillOptions, roundedRectPath } from './shared.ts';
import type { PencilBitmaps } from './shared.ts';

/** The colour of what stands in for a diagram that is not drawn: its frame, and why. */
const STAND_IN = '#868e96';
const REASON_FONT = '12px system-ui, "Noto Sans CJK JP", sans-serif';
const REASON_LINE = 16;
const NOT_DRAWN = 'Mermaid 図を描けません';

/** A shape's drawables — its fill's (`layered`: a box round them, when they are layers of pencil), its line — and where it goes; or a line of words. */
type Piece = { id: string; fills: Drawable[]; layered: Box | null; line: Drawable | null; dx: number; dy: number } | PaintedText;
/** The pieces of a diagram in one look on one paper, kept while the diagram stays the same (see mermaidStore.ts). */
const pieces = new WeakMap<MermaidParts, { look: string; scale: number; list: Piece[]; fault: string | null }>();
/** The dashes of a shape's line (as roughOptions in render.ts has them), in the drawing's px. */
const DASHES: Readonly<Record<StrokeStyle, readonly number[] | null>> = { solid: null, dashed: [8, 8], dotted: [1.5, 6] };

/** What of the element its pieces are made of, but how big it is (its place, turn and opacity are the canvas's). */
const lookKey = (el: MermaidElement, paper: string): string => [
  el.strokeColor, el.backgroundColor, el.fillStyle, el.fillDensity, el.fillAngle, el.strokeWidth, el.roughness, el.labelSize, el.labelFont, el.look ? JSON.stringify(el.look) : '', paper,
].join(' ');

function outline(rc: RoughCanvas, { part: p, d }: PaintedShape, o: Options): Drawable {
  const g = rc.generator;
  switch (p.form) {
    case 'rect': return p.radius > 0 ? g.path(roundedRectPath(p.x, p.y, p.width, p.height, p.radius), o) : g.rectangle(p.x, p.y, p.width, p.height, o);
    case 'ellipse': return g.ellipse(p.cx, p.cy, p.width, p.height, o);
    case 'line': return g.line(p.x1, p.y1, p.x2, p.y2, o);
    case 'polygon': return g.polygon(p.points, o);
    case 'polyline': return g.linearPath(p.points, o);
    case 'path': return g.path(d ?? p.d, o);
  }
}
/** A fill's lines as wide and as far apart in the drawing as any shape's: made for the shape as big as it is there, then as much smaller as the diagram is drawn bigger. */
function fillsOf(rc: RoughCanvas, q: PaintedShape, el: MermaidElement, scale: number): Drawable[] {
  if (q.fill === null) return [];
  const { fillDensity: _d, fillAngle: _a, ...rest } = el;
  const lined = q.fillStyle === 'pencil' ? drawablesBounds([outline(rc, q, { roughness: 0, stroke: 'none', fill: q.fill, fillStyle: 'solid' })]) : { width: 0, height: 0 };
  const like = { ...rest, fillStyle: q.fillStyle, ...(q.fillDensity === undefined ? {} : { fillDensity: q.fillDensity }), ...(q.fillAngle === undefined ? {} : { fillAngle: q.fillAngle }),
    strokeWidth: q.width || el.strokeWidth * Math.min(1, scale), width: lined.width * scale, height: lined.height * scale };
  return fillOptions(like, q.fill, q.part.seed).map((o) => outline(rc, q, { ...o, ...(o.fillWeight === undefined ? { roughness: q.roughness } : { fillWeight: o.fillWeight / scale }), ...(o.hachureGap === undefined ? {} : { hachureGap: o.hachureGap / scale }) }));
}

/** Counts the pieces made: a bitmap of an older one's fill is not a newer one's. */
let making = 0;
function piecesOf(rc: RoughCanvas, painted: readonly Painted[], el: MermaidElement, scale: number): Piece[] {
  making++;
  return painted.map((q, i): Piece => {
    if (q.type === 'text') return q;
    const dash = DASHES[q.dash], line = q.stroke === null ? null : outline(rc, q, {
      seed: q.part.seed, roughness: q.roughness, preserveVertices: true, stroke: q.stroke, strokeWidth: q.width / scale, ...(dash ? { strokeLineDash: dash.map((v) => v / scale) } : {}),
    });
    const fills = fillsOf(rc, q, el, scale);
    return { id: `${making}#${i}`, fills, layered: q.fillStyle === 'pencil' && fills.length ? drawablesBounds(fills) : null, line, dx: q.part.dx, dy: q.part.dy };
  });
}

/** A line of words, its runs one after another: each is measured as it is drawn, so none is over another, on the screen and in an SVG. */
function drawWords(ctx: CanvasRenderingContext2D, { part: p, color }: PaintedText, font: string) {
  const fontOf = (r: MermaidRun): string => `${r.italic ? 'italic ' : ''}${r.bold ? 'bold ' : ''}${cssFont(p.size, font)}`;
  const widths = p.runs.map((r) => { ctx.font = fontOf(r); return ctx.measureText(r.text).width; }), all = widths.reduce((sum, w) => sum + w, 0);
  ctx.fillStyle = ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, p.size / 14);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  let x = p.anchor === 'middle' ? p.x - all / 2 : p.anchor === 'end' ? p.x - all : p.x;
  p.runs.forEach((r, i) => {
    ctx.font = fontOf(r);
    ctx.fillText(r.text, x, p.y);
    if (r.underline) {
      const y = p.y + p.size * 0.18;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + widths[i], y);
      ctx.stroke();
    }
    x += widths[i];
  });
}

/** The box where the diagram is, dashed, with `said` in it (as much as it has room for). */
function drawStandIn(ctx: CanvasRenderingContext2D, el: MermaidElement, said: readonly string[]) {
  ctx.strokeStyle = STAND_IN;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.strokeRect(el.x, el.y, el.width, el.height);
  ctx.setLineDash([]);
  if (!said.length) return;
  ctx.font = REASON_FONT;
  ctx.fillStyle = STAND_IN;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lines = said.flatMap((s) => wrapText(s, Math.max(1, el.width - 16), (t) => ctx.measureText(t).width)).slice(0, Math.floor(el.height / REASON_LINE));
  const top = el.y + (el.height - lines.length * REASON_LINE) / 2;
  lines.forEach((line, i) => ctx.fillText(line, el.x + el.width / 2, top + (i + 0.5) * REASON_LINE));
}

/**
 * The diagram in the element's box: its frame only while Mermaid is being read, the frame and the reason when its
 * text cannot be drawn. Its proportions are kept: a box of others (another version of Mermaid) holds it in the
 * middle. What it is drawn with: core/mermaidPaint.ts. `background`: the paper under it (white where the picture has
 * no ground). `bitmaps`: where pencil fills are kept (see SceneOptions.fillBitmaps). `held`: something is being dragged:
 * a diagram that is only of another size is not made anew until it is let go (its fill's lines are as they were, bigger or
 * smaller; its outlines are as wide as they will be).
 */
export function drawMermaid(ctx: CanvasRenderingContext2D, rc: RoughCanvas, el: MermaidElement, source: MermaidSource | undefined, background: string, bitmaps?: PencilBitmaps, held = false) {
  ctx.save();
  const drawn = source?.get(el) ?? 'loading';
  if (drawn === 'loading') drawStandIn(ctx, el, []);
  else if (!drawn.ok) drawStandIn(ctx, el, [NOT_DRAWN, `${drawn.line === undefined ? '' : `${drawn.line} 行目: `}${drawn.reason}`]);
  else if (drawn.width > 0 && drawn.height > 0) {
    const paper = background === 'transparent' ? '#ffffff' : background;
    const scale = Math.min(el.width / drawn.width, el.height / drawn.height), look = lookKey(el, paper);
    if (!(scale > 0)) { ctx.restore(); return; }
    let kept = pieces.get(drawn);
    if (!kept || kept.look !== look || (!held && Math.abs(kept.scale - scale) > 1e-6)) {
      kept = { look, scale, list: [], fault: null };
      try {
        kept.list = piecesOf(rc, paintMermaid(drawn.parts, el, paper, scale), el, scale);
      } catch (e) {
        // (What comes after this diagram is still to be drawn.)
        kept.fault = faultOf(e).reason;
      }
      pieces.set(drawn, kept);
    }
    if (kept.fault !== null) { drawStandIn(ctx, el, [NOT_DRAWN, kept.fault]); ctx.restore(); return; }
    // A line's width in the diagram's px, at this size to the one it was made at (mermaidPaint.ts: thinner when smaller, not thicker when bigger).
    const wide = (Math.min(1, scale) / scale) / (Math.min(1, kept.scale) / kept.scale), longer = kept.scale / scale;
    ctx.translate(el.x + (el.width - drawn.width * scale) / 2, el.y + (el.height - drawn.height * scale) / 2);
    ctx.scale(scale, scale);
    const font = el.labelFont ?? DEFAULT_FONT;
    for (const p of kept.list) {
      if ('type' in p) { drawWords(ctx, p, font); continue; }
      ctx.save();
      ctx.translate(p.dx, p.dy);
      // (A pencil fill is several layers of lines: kept as a bitmap, like a shape's; what it moves with is the diagram's corner.)
      const { fills, layered } = p;
      const put = layered && bitmaps?.enabled && bitmaps.draw(ctx, {
        id: `${el.id}#${p.id.split('#')[1]}`, key: p.id, anchor: [-p.dx, -p.dy], place: [el.x, el.y], bounds: layered,
        paint: (_c, tile) => { for (const d of fills) tile.draw(d); },
      });
      if (!put) for (const d of fills) rc.draw(d);
      if (p.line) rc.draw(kept.scale === scale ? p.line : { ...p.line, options: { ...p.line.options, strokeWidth: p.line.options.strokeWidth * wide, ...(p.line.options.strokeLineDash ? { strokeLineDash: p.line.options.strokeLineDash.map((v) => v * longer) } : {}) } });
      ctx.restore();
    }
  }
  ctx.restore();
}
