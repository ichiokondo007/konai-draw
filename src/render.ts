// Canvas rendering with rough.js. Needs a 2D context; no application state.
import { bounds, LINE_HEIGHT } from './core/elements.ts';
import { handlePositions, ROTATION_GAP } from './core/hit.ts';
import { centerOf, normalizeAngle, rotatePoint } from './core/rotate.ts';
import { cssFont, DEFAULT_FONT } from './core/fonts.ts';
import type { RoughCanvas } from 'roughjs/bin/canvas';
import type { Drawable, Options } from 'roughjs/bin/core';
import type { Box, DrawElement, FreedrawElement, ImageElement, LinearElement, NoteElement, Point, ShapeElement, TextElement, View } from './core/types.ts';
import { NOTE_DATE_LINE, NOTE_DATE_SIZE, NOTE_PADDING, noteDate, noteLines } from './core/wrap.ts';
import type { ImageSource } from './imageStore.ts';

/** The frame drawn round the selection: a box turned by `angle` round its centre. */
export interface SelectionFrame {
  box: Box;
  angle: number;
}

/** One end dot of the lone selected line or arrow, in scene coordinates; `bound` when it is connected. */
export interface EndHandle {
  point: Point;
  bound: boolean;
}

/** What drawScene draws besides the elements. */
export interface SceneOptions {
  background?: string;
  selected?: readonly DrawElement[];
  selectionFrame?: SelectionFrame | null;
  /** A lone selected line or arrow: its two end dots, shown instead of the frame. */
  endHandles?: readonly EndHandle[] | null;
  /** The shape a line end being drawn or dragged would connect to: outlined. */
  bindTarget?: DrawElement | null;
  /** The rubber band, in scene coordinates. */
  selectionBox?: Box | null;
  dpr?: number;
  /** An element hidden while its text is edited. */
  skipId?: string | null;
  /** A note whose text is being typed: drawn without its text, which the text box shows. */
  bareId?: string | null;
  images?: ImageSource;
}

type Segment = [number, number, number, number];

export const ACCENT = '#0f766e';

/** Drawables are cached per element object. Elements are replaced, never mutated. */
const cache = new WeakMap<DrawElement, Drawable[]>();

export function fontFor(fontSize: number, fontId: string = DEFAULT_FONT): string {
  return cssFont(fontSize, fontId);
}

function roughOptions(el: DrawElement): Options {
  const opts: Options = {
    seed: el.seed,
    roughness: el.roughness,
    stroke: el.strokeColor,
    strokeWidth: el.strokeWidth,
    fillStyle: el.fillStyle,
    fillWeight: Math.max(0.5, el.strokeWidth / 2),
    hachureGap: el.strokeWidth * 4,
    // Keep corners where the user put them, even when the line wobbles.
    preserveVertices: true,
  };
  if (el.backgroundColor && el.backgroundColor !== 'transparent') opts.fill = el.backgroundColor;
  if (el.strokeStyle === 'dashed') opts.strokeLineDash = [8, 8];
  if (el.strokeStyle === 'dotted') opts.strokeLineDash = [1.5, 6];
  return opts;
}

function roundedRectPath(x: number, y: number, w: number, h: number, r: number = Math.min(32, Math.min(w, h) * 0.25)): string {
  return `M ${x + r} ${y} L ${x + w - r} ${y} Q ${x + w} ${y} ${x + w} ${y + r} L ${x + w} ${y + h - r} `
    + `Q ${x + w} ${y + h} ${x + w - r} ${y + h} L ${x + r} ${y + h} Q ${x} ${y + h} ${x} ${y + h - r} `
    + `L ${x} ${y + r} Q ${x} ${y} ${x + r} ${y} Z`;
}

function arrowheadLines(el: LinearElement): Segment[] {
  const pts = el.points;
  const [tx, ty] = pts[pts.length - 1];
  const [fx, fy] = pts[pts.length - 2];
  const len = Math.hypot(tx - fx, ty - fy);
  if (len === 0) return [];
  const size = Math.min(30, len / 2);
  const angle = Math.atan2(ty - fy, tx - fx);
  const spread = (20 * Math.PI) / 180;
  return [angle + Math.PI - spread, angle + Math.PI + spread].map((a): Segment => [
    el.x + tx, el.y + ty, el.x + tx + Math.cos(a) * size, el.y + ty + Math.sin(a) * size,
  ]);
}

function buildDrawables(rc: RoughCanvas, el: ShapeElement | LinearElement): Drawable[] {
  const g = rc.generator;
  const o = roughOptions(el);
  const { x, y, width: w, height: h } = el;
  switch (el.type) {
    case 'rectangle':
      return [el.rounded ? g.path(roundedRectPath(x, y, w, h), o) : g.rectangle(x, y, w, h, o)];
    case 'diamond':
      return [g.polygon([[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]], o)];
    case 'ellipse':
      return [g.ellipse(x + w / 2, y + h / 2, w, h, o)];
    case 'line':
    case 'arrow': {
      const lineOpts = { ...o, fill: undefined };
      const list = [g.linearPath(el.points.map(([px, py]): Point => [x + px, y + py]), lineOpts)];
      if (el.type === 'arrow' && el.endArrowhead === 'arrow') {
        const headOpts = { ...lineOpts, strokeLineDash: undefined };
        for (const [x1, y1, x2, y2] of arrowheadLines(el)) list.push(g.line(x1, y1, x2, y2, headOpts));
      }
      return list;
    }
    default:
      return [];
  }
}

function drawFreedraw(ctx: CanvasRenderingContext2D, el: FreedrawElement) {
  const pts = el.points.map(([px, py]): Point => [el.x + px, el.y + py]);
  ctx.save();
  ctx.strokeStyle = el.strokeColor;
  ctx.lineWidth = el.strokeWidth * 1.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (el.strokeStyle === 'dashed') ctx.setLineDash([8, 8]);
  if (el.strokeStyle === 'dotted') ctx.setLineDash([1.5, 6]);
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  if (pts.length === 2) {
    ctx.lineTo(pts[1][0], pts[1][1]);
  } else {
    // Smooth the stroke: curve through the midpoints, using the samples as control points.
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2;
      const my = (pts[i][1] + pts[i + 1][1]) / 2;
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last[0], last[1]);
  }
  ctx.stroke();
  ctx.restore();
}

function drawText(ctx: CanvasRenderingContext2D, el: TextElement) {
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

/** A note's corner radius when its corners are round: smaller than a rectangle's, like paper. */
const noteRadius = (w: number, h: number) => Math.min(10, Math.min(w, h) * 0.2);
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
  return [el.rounded ? g.path(roundedRectPath(x, y, w, h, noteRadius(w, h)), o) : g.rectangle(x, y, w, h, o)];
}

/** A note: a soft shadow, the rough paper, the wrapped text (unless `hideText`) and the day it was made, bottom right. */
function drawNote(ctx: CanvasRenderingContext2D, rc: RoughCanvas, el: NoteElement, hideText: boolean) {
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
  if (el.rounded) ctx.roundRect(x + 2, y + 2, w - 4, h - 4, noteRadius(w, h));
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

function drawImage(ctx: CanvasRenderingContext2D, el: ImageElement, images: ImageSource | undefined) {
  const img = images ? images.get(el.fileId) : 'missing';
  if (img === 'loading') return;
  if (img !== 'missing') {
    ctx.drawImage(img, el.x, el.y, el.width, el.height);
    return;
  }
  // The picture's data is gone: show where it was so it can still be selected and deleted.
  ctx.strokeStyle = '#868e96';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.strokeRect(el.x, el.y, el.width, el.height);
  ctx.setLineDash([]);
  ctx.fillStyle = '#868e96';
  ctx.font = '12px system-ui, "Noto Sans CJK JP", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('画像が見つかりません', el.x + el.width / 2, el.y + el.height / 2, el.width);
}

/**
 * `images` resolves an image element's fileId: { get(fileId) → HTMLImageElement | 'loading' | 'missing' }.
 * `hideText`: a note is drawn without its text (it is being typed).
 */
export function drawElement(ctx: CanvasRenderingContext2D, rc: RoughCanvas, el: DrawElement, images?: ImageSource, hideText = false) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, el.opacity / 100));
  const angle = normalizeAngle(el.angle);
  if (angle) {
    const [cx, cy] = centerOf(el);
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.translate(-cx, -cy);
  }
  if (el.type === 'image') {
    drawImage(ctx, el, images);
  } else if (el.type === 'freedraw') {
    drawFreedraw(ctx, el);
  } else if (el.type === 'text') {
    drawText(ctx, el);
  } else if (el.type === 'note') {
    drawNote(ctx, rc, el, hideText);
  } else if (el.type === 'blur') {
    // Drawn in the next step.
  } else {
    let drawables = cache.get(el);
    if (!drawables) {
      drawables = buildDrawables(rc, el);
      cache.set(el, drawables);
    }
    for (const d of drawables) rc.draw(d);
  }
  ctx.restore();
}

/** Outline of `box` grown by `pad` screen pixels, turned by `angle` round its centre, in screen pixels. */
function framePath(ctx: CanvasRenderingContext2D, box: Box, angle: number, pad: number, scale: number, toPx: (x: number, y: number) => Point) {
  const p = pad / scale;
  const c: Point = [box.x + box.width / 2, box.y + box.height / 2];
  const corners: Point[] = [[box.x - p, box.y - p], [box.x + box.width + p, box.y - p], [box.x + box.width + p, box.y + box.height + p], [box.x - p, box.y + box.height + p]];
  ctx.beginPath();
  corners.forEach((pt, i) => {
    const [x, y] = toPx(...rotatePoint(pt, c, angle));
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  });
  ctx.closePath();
}

/** Screen pixels between a connection candidate's outline and the highlight round it. */
const BIND_TARGET_PAD = 4;

/** The highlight round the shape a line end would connect to, following its outline and its angle. */
function drawBindTarget(ctx: CanvasRenderingContext2D, view: View, el: DrawElement, dpr: number) {
  const scale = view.zoom * dpr;
  const b = bounds(el);
  const p = BIND_TARGET_PAD / view.zoom;
  const x = b.x - p, y = b.y - p, w = b.width + 2 * p, h = b.height + 2 * p;
  const [cx, cy] = centerOf(el);
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, view.scrollX * scale, view.scrollY * scale);
  const angle = normalizeAngle(el.angle);
  if (angle) {
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.translate(-cx, -cy);
  }
  ctx.beginPath();
  if (el.type === 'ellipse') {
    ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, 2 * Math.PI);
  } else if (el.type === 'diamond') {
    ctx.moveTo(cx, y);
    ctx.lineTo(x + w, cy);
    ctx.lineTo(cx, y + h);
    ctx.lineTo(x, cy);
    ctx.closePath();
  } else {
    ctx.rect(x, y, w, h);
  }
  ctx.fillStyle = 'rgba(15, 118, 110, 0.10)';
  ctx.fill();
  ctx.strokeStyle = ACCENT;
  ctx.lineWidth = 2 / view.zoom;
  ctx.stroke();
  ctx.restore();
}

function drawSelection(ctx: CanvasRenderingContext2D, view: View, selected: readonly DrawElement[], frame: SelectionFrame | null | undefined, endHandles: readonly EndHandle[] | null | undefined, dpr: number) {
  const scale = view.zoom * dpr;
  const toPx = (x: number, y: number): Point => [(x + view.scrollX) * scale, (y + view.scrollY) * scale];
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.strokeStyle = ACCENT;
  ctx.lineWidth = dpr;
  if (selected.length > 1) {
    ctx.setLineDash([4 * dpr, 4 * dpr]);
    for (const el of selected) {
      framePath(ctx, bounds(el), normalizeAngle(el.angle), 2 * dpr, scale, toPx);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  if (frame) {
    const { box, angle } = frame;
    framePath(ctx, box, angle, 4 * dpr, scale, toPx);
    ctx.stroke();
    const half = 4 * dpr;
    const handles = handlePositions(box, angle, ROTATION_GAP / view.zoom);
    // The rotation handle: a white dot joined to the middle of the top edge.
    // Always there: the gap given above is never 0.
    if (handles.rotation) {
      const [tx, ty] = toPx(...handles.n);
      const [rx, ry] = toPx(...handles.rotation);
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(rx, ry);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(rx, ry, 5 * dpr, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
    }
    for (const [name, [hx, hy]] of Object.entries(handles)) {
      if (name === 'rotation') continue;
      const [px, py] = toPx(hx, hy);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(angle);
      ctx.fillRect(-half, -half, half * 2, half * 2);
      ctx.strokeRect(-half, -half, half * 2, half * 2);
      ctx.restore();
    }
  }
  // A lone line or arrow: a dot on each end, filled when that end is connected.
  for (const { point, bound } of endHandles ?? []) {
    const [px, py] = toPx(...point);
    ctx.fillStyle = bound ? ACCENT : '#ffffff';
    ctx.beginPath();
    ctx.arc(px, py, 5 * dpr, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draw everything. `opts`: background, selected (elements), selectionFrame ({ box, angle }), endHandles (a lone
 * line's end dots), bindTarget (the shape a line end would connect to), selectionBox
 * (rubber band, scene coordinates), dpr, skipId (element hidden while its text is edited), bareId (a note drawn
 * without its text while it is typed), images.
 */
export function drawScene(ctx: CanvasRenderingContext2D, rc: RoughCanvas, elements: readonly DrawElement[], view: View, opts: SceneOptions = {}) {
  const dpr = opts.dpr ?? 1;
  const canvas = ctx.canvas;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = opts.background ?? '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const scale = view.zoom * dpr;
  ctx.setTransform(scale, 0, 0, scale, view.scrollX * scale, view.scrollY * scale);
  for (const el of elements) {
    if (el.id !== opts.skipId) drawElement(ctx, rc, el, opts.images, el.id === opts.bareId);
  }

  if (opts.bindTarget) drawBindTarget(ctx, view, opts.bindTarget, dpr);
  if (opts.selected?.length) drawSelection(ctx, view, opts.selected, opts.selectionFrame, opts.endHandles, dpr);

  if (opts.selectionBox) {
    const b = opts.selectionBox;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const x = (b.x + view.scrollX) * scale, y = (b.y + view.scrollY) * scale;
    ctx.fillStyle = 'rgba(15, 118, 110, 0.08)';
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = dpr;
    ctx.fillRect(x, y, b.width * scale, b.height * scale);
    ctx.strokeRect(x, y, b.width * scale, b.height * scale);
    ctx.restore();
  }
}
