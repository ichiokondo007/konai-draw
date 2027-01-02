// Texts, notes, and the texts inside shapes and on lines. Drawn by render.ts.
import { bounds, LINE_HEIGHT } from '../core/elements.ts';
import { cssFont, DEFAULT_FONT } from '../core/fonts.ts';
import type { RoughCanvas } from 'roughjs/bin/canvas';
import type { Drawable, Options } from 'roughjs/bin/core';
import type { LinearElement, NoteElement, TextElement } from '../core/types.ts';
import { DEFAULT_LABEL_SIZE, LABEL_POSITIONS, labelArea, labelColor, lineLabelLayout, paddingOf, shapeLabelLayout } from '../core/labels.ts';
import type { LabelLayout, LabeledElement } from '../core/labels.ts';
import { NOTE_DATE_LINE, NOTE_DATE_SIZE, NOTE_PADDING, noteDate, noteLines } from '../core/wrap.ts';
import { cache, roundedRectPath } from './shared.ts';
import { cornerRadiusOf } from '../core/look.ts';
import { portDots } from '../core/bindings.ts';
import type { BindableElement } from '../core/bindings.ts';
import { PORT_DOT, PORT_NAME_GAP, PORT_NAME_SIZE, portName } from '../core/ports.ts';

export function fontFor(fontSize: number, fontId: string = DEFAULT_FONT): string {
  return cssFont(fontSize, fontId);
}


export function drawText(ctx: CanvasRenderingContext2D, el: TextElement) {
  ctx.save();
  ctx.font = fontFor(el.fontSize, el.fontFamily);
  ctx.fillStyle = el.strokeColor;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const lineHeight = el.fontSize * LINE_HEIGHT;
  el.text.split('\n').forEach((line, i) => {
    ctx.fillText(line, el.x, el.y + i * lineHeight + lineHeight / 2);
  });
  ctx.restore();
}

/** The paper's edge, a little darker than any paper, so a note shows on a background of its own colour. */
const NOTE_EDGE = 'rgba(0, 0, 0, 0.2)';
/** The shadow under a note, in scene units: how far down it falls and how soft it is. */
const NOTE_SHADOW = { offsetY: 3, blur: 8, color: 'rgba(0, 0, 0, 0.22)' };

/** The rough paper: filled solid in the paper colour, with the note's roughness and corners. */
function noteDrawables(rc: RoughCanvas, el: NoteElement): Drawable[] {
  const g = rc.generator;
  const o: Options = {
    seed: el.seed, roughness: el.roughness, stroke: NOTE_EDGE, strokeWidth: 1, fill: el.backgroundColor, fillStyle: 'solid', preserveVertices: true,
  };
  const { x, y, width: w, height: h } = el;
  // Round corners: smaller than a rectangle's, like paper, unless a radius is written (see cornerRadiusOf).
  const r = cornerRadiusOf(el);
  return [r > 0 ? g.path(roundedRectPath(x, y, w, h, r), o) : g.rectangle(x, y, w, h, o)];
}

/** A note: a soft shadow, the rough paper, the wrapped text (unless `hideText`) and the day it was made, bottom right. */
export function drawNote(ctx: CanvasRenderingContext2D, rc: RoughCanvas, el: NoteElement, hideText: boolean) {
  const { x, y, width: w, height: h } = el;
  if (w < 1 || h < 1) return;
  ctx.save();
  // The shadow is cast by a plain shape just inside the paper. Canvas shadows are in device pixels,
  // whatever the transform, so they are scaled by it to look the same at any zoom and in the export.
  const m = ctx.getTransform();
  const k = Math.hypot(m.a, m.b);
  ctx.shadowColor = NOTE_SHADOW.color;
  ctx.shadowBlur = NOTE_SHADOW.blur * k;
  ctx.shadowOffsetY = NOTE_SHADOW.offsetY * k;
  ctx.fillStyle = el.backgroundColor;
  ctx.beginPath();
  if (cornerRadiusOf(el) > 0) ctx.roundRect(x + 2, y + 2, w - 4, h - 4, Math.max(0, cornerRadiusOf(el) - 2));
  else ctx.rect(x + 2, y + 2, w - 4, h - 4);
  ctx.fill();
  ctx.restore();

  let drawables = cache.get(el);
  if (!drawables) {
    drawables = noteDrawables(rc, el);
    cache.set(el, drawables);
  }
  for (const d of drawables) rc.draw(d);

  ctx.save();
  ctx.fillStyle = el.strokeColor;
  ctx.textBaseline = 'middle';
  if (!hideText) {
    ctx.textAlign = 'left';
    const lineHeight = el.fontSize * LINE_HEIGHT;
    const measure = (line: string, fontSize: number, fontId: string) => {
      ctx.font = fontFor(fontSize, fontId);
      return ctx.measureText(line).width;
    };
    const lines = noteLines(el, measure);
    ctx.font = fontFor(el.fontSize, el.fontFamily);
    lines.forEach((line, i) => {
      ctx.fillText(line, x + NOTE_PADDING, y + NOTE_PADDING + i * lineHeight + lineHeight / 2);
    });
  }
  const date = noteDate(el.createdAt);
  if (date) {
    ctx.globalAlpha *= 0.55;
    ctx.font = fontFor(NOTE_DATE_SIZE, el.fontFamily);
    ctx.textAlign = 'right';
    ctx.fillText(date, x + w - NOTE_PADDING, y + h - NOTE_PADDING - NOTE_DATE_LINE / 2);
  }
  ctx.restore();
}


/** A context's measure, made once: what was measured with it is kept by it (see cellLines in core/table.ts). */
const measures = new WeakMap<CanvasRenderingContext2D, (text: string, size: number, font: string) => number>();

/** Measuring text in a font on this context (its font is changed and not put back). One function per context. */
export const measureOn = (ctx: CanvasRenderingContext2D) => {
  let measure = measures.get(ctx);
  if (!measure) {
    measure = (text: string, size: number, font: string): number => {
      ctx.font = fontFor(size, font);
      return ctx.measureText(text).width;
    };
    measures.set(ctx, measure);
  }
  return measure;
};

/** A laid-out label's lines, in the colour given, from the top of the first. */
function fillLabel(ctx: CanvasRenderingContext2D, l: LabelLayout, color: string) {
  ctx.font = fontFor(l.fontSize, l.fontFamily);
  ctx.fillStyle = color;
  ctx.textAlign = l.align;
  ctx.textBaseline = 'middle';
  l.lines.forEach((line, i) => ctx.fillText(line, l.x, l.y + i * l.lineHeight + l.lineHeight / 2));
}

/** Each text of a shape at its position, in the shape's line colour (see labels.ts). */
export function drawShapeLabels(ctx: CanvasRenderingContext2D, el: LabeledElement) {
  const labels = el.labels;
  if (!labels) return;
  const box = bounds(el);
  const color = labelColor(el);
  const measure = measureOn(ctx);
  ctx.save();
  for (const pos of LABEL_POSITIONS) {
    const text = labels[pos];
    if (!text) continue;
    // The middle text of a rectangle drawn as another shape goes where that shape has room (labelArea).
    fillLabel(ctx, shapeLabelLayout(pos === 'center' || el.type === 'freeshape' ? labelArea(el, pos, measure) : box, pos, text, el.labelSize ?? DEFAULT_LABEL_SIZE, el.labelFont ?? DEFAULT_FONT, measure, paddingOf(el)), color);
  }
  ctx.restore();
}

/** A line's label at its middle; on the line, the line is cut behind it with the background. */
export function drawLineLabel(ctx: CanvasRenderingContext2D, el: LinearElement, background: string) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, el.opacity / 100));
  const l = lineLabelLayout(el, measureOn(ctx));
  if (l) {
    if (el.labelSide === 'on') {
      const w = l.width + l.fontSize * 0.5, h = l.lines.length * l.lineHeight;
      if (background === 'transparent') {
        // No ground to paint with (a picture exported without one): the line is taken away behind the words.
        ctx.save();
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = '#000000';
        ctx.fillRect(l.x - w / 2, l.y, w, h);
        ctx.restore();
      } else {
        ctx.fillStyle = background;
        ctx.fillRect(l.x - w / 2, l.y, w, h);
      }
    }
    fillLabel(ctx, l, labelColor(el));
  }
  ctx.restore();
}

/**
 * A shape's connection points (see core/ports.ts): a dot on the outline at each and its name just inside it, in
 * the shape's line colour and its labels' font. Drawn in the shape's own frame (render.ts turns it).
 */
export function drawPorts(ctx: CanvasRenderingContext2D, el: BindableElement) {
  const dots = portDots(el);
  if (!dots.length) return;
  const color = labelColor(el);
  const font = 'labelFont' in el && el.labelFont ? el.labelFont : DEFAULT_FONT;
  ctx.save();
  ctx.fillStyle = color;
  ctx.font = fontFor(PORT_NAME_SIZE, font);
  for (const { port, side, point: [x, y] } of dots) {
    ctx.beginPath();
    ctx.arc(x, y, PORT_DOT, 0, Math.PI * 2);
    ctx.fill();
    const name = portName(port);
    if (!name) continue;
    if (side === 'left' || side === 'right') {
      ctx.textAlign = side === 'left' ? 'left' : 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(name, x + (side === 'left' ? PORT_NAME_GAP : -PORT_NAME_GAP), y);
    } else {
      ctx.textAlign = 'center';
      ctx.textBaseline = side === 'top' ? 'top' : 'bottom';
      ctx.fillText(name, x, y + (side === 'top' ? PORT_NAME_GAP : -PORT_NAME_GAP));
    }
  }
  ctx.restore();
}
