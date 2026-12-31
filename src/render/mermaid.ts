// A Mermaid diagram: its shapes drawn by rough.js, its words in konai-font. Drawn by render.ts.
import type { RoughCanvas } from 'roughjs/bin/canvas';
import type { Drawable, Options } from 'roughjs/bin/core';
import { cssFont, DEFAULT_FONT } from '../core/fonts.ts';
import { PAPER } from '../core/mermaidParts.ts';
import type { MermaidParts, MermaidShapePart, MermaidTextPart } from '../core/mermaidParts.ts';
import type { MermaidElement } from '../core/types.ts';
import { wrapText } from '../core/wrap.ts';
import type { MermaidSource } from '../mermaidStore.ts';
import { roundedRectPath } from './shared.ts';

/** The colour of what stands in for a diagram that is not drawn: its frame, and why. */
const STAND_IN = '#868e96';
const REASON_FONT = '12px system-ui, "Noto Sans CJK JP", sans-serif';
const REASON_LINE = 16;

/** A shape's drawable and where it goes, or a line of words. */
type Piece = { drawable: Drawable; dx: number; dy: number } | MermaidTextPart;
/** The pieces of a diagram on one paper, kept while the diagram stays the same (see mermaidStore.ts). */
const pieces = new WeakMap<MermaidParts, { paper: string; list: Piece[] }>();

function drawableOf(rc: RoughCanvas, p: MermaidShapePart, paper: string): Drawable {
  const g = rc.generator;
  const o: Options = {
    seed: p.seed, roughness: p.roughness, preserveVertices: true, stroke: p.stroke ?? 'none', strokeWidth: p.strokeWidth || 1,
    ...(p.fill === null ? {} : { fill: p.fill === PAPER ? paper : p.fill, fillStyle: 'solid' }),
    ...(p.dash ? { strokeLineDash: p.dash } : {}),
  };
  switch (p.form) {
    case 'rect': return p.radius > 0 ? g.path(roundedRectPath(p.x, p.y, p.width, p.height, p.radius), o) : g.rectangle(p.x, p.y, p.width, p.height, o);
    case 'ellipse': return g.ellipse(p.cx, p.cy, p.width, p.height, o);
    case 'line': return g.line(p.x1, p.y1, p.x2, p.y2, o);
    case 'polygon': return g.polygon(p.points, o);
    case 'polyline': return g.linearPath(p.points, o);
    case 'path': return g.path(p.d, o);
  }
}

function drawWords(ctx: CanvasRenderingContext2D, p: MermaidTextPart) {
  ctx.font = `${p.italic ? 'italic ' : ''}${p.bold ? 'bold ' : ''}${cssFont(p.size, DEFAULT_FONT)}`;
  ctx.fillStyle = p.color;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = p.anchor === 'middle' ? 'center' : p.anchor === 'end' ? 'right' : 'left';
  ctx.fillText(p.text, p.x, p.y);
  if (!p.underline) return;
  const width = ctx.measureText(p.text).width;
  const x = p.anchor === 'middle' ? p.x - width / 2 : p.anchor === 'end' ? p.x - width : p.x, y = p.y + p.size * 0.18;
  ctx.strokeStyle = p.color;
  ctx.lineWidth = Math.max(1, p.size / 14);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + width, y);
  ctx.stroke();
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
 * middle. `background` fills the boxes that have no colour of their own (white where the picture has no ground).
 */
export function drawMermaid(ctx: CanvasRenderingContext2D, rc: RoughCanvas, el: MermaidElement, source: MermaidSource | undefined, background: string) {
  ctx.save();
  const drawn = source?.get(el) ?? 'loading';
  if (drawn === 'loading') drawStandIn(ctx, el, []);
  else if (!drawn.ok) drawStandIn(ctx, el, ['Mermaid 図を描けません', `${drawn.line === undefined ? '' : `${drawn.line} 行目: `}${drawn.reason}`]);
  else if (drawn.width > 0 && drawn.height > 0) {
    const paper = background === 'transparent' ? '#ffffff' : background;
    let kept = pieces.get(drawn);
    if (kept?.paper !== paper) {
      kept = { paper, list: drawn.parts.map((p): Piece => (p.type === 'text' ? p : { drawable: drawableOf(rc, p, paper), dx: p.dx, dy: p.dy })) };
      pieces.set(drawn, kept);
    }
    const scale = Math.min(el.width / drawn.width, el.height / drawn.height);
    ctx.translate(el.x + (el.width - drawn.width * scale) / 2, el.y + (el.height - drawn.height * scale) / 2);
    ctx.scale(scale, scale);
    for (const p of kept.list) {
      if ('type' in p) { drawWords(ctx, p); continue; }
      ctx.save();
      ctx.translate(p.dx, p.dy);
      rc.draw(p.drawable);
      ctx.restore();
    }
  }
  ctx.restore();
}
