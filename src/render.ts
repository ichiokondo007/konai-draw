// Canvas rendering with rough.js. Needs a 2D context; no application state.
import { freeshapePath } from './core/freeshapeForm.ts';
import { bounds, LINE_HEIGHT } from './core/elements.ts';
import { handlePositions, ROTATION_GAP } from './core/hit.ts';
import { centerOf, frameBox, normalizeAngle, rotatePoint } from './core/rotate.ts';
import { cssFont, DEFAULT_FONT } from './core/fonts.ts';
import type { RoughCanvas } from 'roughjs/bin/canvas';
import type { Drawable, Options } from 'roughjs/bin/core';
import type { BlockArrowElement, BlurElement, Box, BraceElement, DrawElement, FreedrawElement, FreeshapeElement, HighlightElement, ImageElement, LinearElement, NoteElement, Point, ShapeElement, TextElement, View } from './core/types.ts';
import { blurAmount } from './core/blur.ts';
import { canHoldFills, fromRatio } from './core/fill.ts';
import type { FillOwner } from './core/fill.ts';
import { blockArrowPoints } from './core/blockArrow.ts';
import { bracePath } from './core/brace.ts';
import { linePath } from './core/route.ts';
import { DEFAULT_LABEL_SIZE, LABEL_POSITIONS, canHoldLabels, labelColor, lineLabelLayout, shapeLabelLayout } from './core/labels.ts';
import type { LabelLayout, LabeledElement } from './core/labels.ts';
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
  /** A lone selected block arrow: its yellow handles (head length, shaft width), in scene coordinates. */
  shapeHandles?: readonly Point[] | null;
  /** A lone selected straight line: its turns and, faint, its sections' middles, in scene coordinates. */
  waypoints?: readonly { point: Point; virtual: boolean }[] | null;
  /** The shape a line end being drawn or dragged would connect to: outlined. */
  bindTarget?: DrawElement | null;
  /** The rubber band, in scene coordinates. */
  selectionBox?: Box | null;
  dpr?: number;
  /** An element hidden while its text is edited. */
  skipId?: string | null;
  /** A note whose text is being typed: drawn without its text, which the text box shows. */
  bareId?: string | null;
  /** Show every blur's outline (the blur tool is picked); a selected blur's outline is shown anyway. */
  blurOutlines?: boolean;
  images?: ImageSource;
  /**
   * The picture the fill tool searches: no fills, the rectangles, diamonds, ellipses, block arrows and freeshapes
   * without their backgrounds (outlines only), so a hatched shape fills whole, and every outline and pen stroke
   * solid (no dashes or dots), so their gaps do not leak. Everything else as usual.
   */
  plain?: boolean;
}

type Segment = [number, number, number, number];

export const ACCENT = '#0f766e';

/** Drawables are cached per element object. Elements are replaced, never mutated. */
const cache = new WeakMap<DrawElement, Drawable[]>();
/** The same for the outline-only shapes of the fill tool's picture. */
const plainCache = new WeakMap<DrawElement, Drawable[]>();
/** A freeshape's smooth outline in scene coordinates, cached like the drawables. */
const outlineCache = new WeakMap<DrawElement, Path2D>();
/** Each fill of an owner as a path in the owner's unturned scene coordinates, cached like the drawables. */
const fillCache = new WeakMap<DrawElement, { color: string; path: Path2D }[]>();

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

/**
 * The fill tool's picture of an outline: no background, solid, and dark even with no line (なし), so the fill
 * stops at a shape's edge however it is drawn.
 */
function probeOptions(el: DrawElement): Options {
  const o = roughOptions(el);
  return { ...o, fill: undefined, strokeLineDash: undefined, stroke: el.strokeColor === 'transparent' ? PROBE_EDGE : o.stroke };
}
const PROBE_EDGE = '#1e1e1e';

function roundedRectPath(x: number, y: number, w: number, h: number, r: number = Math.min(32, Math.min(w, h) * 0.25)): string {
  return `M ${x + r} ${y} L ${x + w - r} ${y} Q ${x + w} ${y} ${x + w} ${y + r} L ${x + w} ${y + h - r} `
    + `Q ${x + w} ${y + h} ${x + w - r} ${y + h} L ${x + r} ${y + h} Q ${x} ${y + h} ${x} ${y + h - r} `
    + `L ${x} ${y + r} Q ${x} ${y} ${x + r} ${y} Z`;
}

/**
 * The two strokes of an arrowhead at one end: along that end's last section (a curve's last step is its
 * direction there), as long as 30 or half the whole line, whichever is shorter.
 */
function arrowheadLines(el: LinearElement, end: 'start' | 'end'): Segment[] {
  const pts = end === 'end' ? el.points : [...el.points].reverse();
  if (pts.length < 2) return [];
  const [tx, ty] = pts[pts.length - 1];
  let k = pts.length - 2;
  while (k > 0 && pts[k][0] === tx && pts[k][1] === ty) k--;
  const [fx, fy] = pts[k];
  if (Math.hypot(tx - fx, ty - fy) === 0) return [];
  let whole = 0;
  for (let i = 1; i < pts.length; i++) whole += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  const size = Math.min(30, whole / 2);
  const angle = Math.atan2(ty - fy, tx - fx);
  const spread = (20 * Math.PI) / 180;
  return [angle + Math.PI - spread, angle + Math.PI + spread].map((a): Segment => [
    el.x + tx, el.y + ty, el.x + tx + Math.cos(a) * size, el.y + ty + Math.sin(a) * size,
  ]);
}

function buildDrawables(rc: RoughCanvas, el: ShapeElement | BlockArrowElement | BraceElement | LinearElement, outlineOnly = false): Drawable[] {
  const g = rc.generator;
  // The fill tool's picture: outlines only, and solid, so a dashed or dotted outline still closes its inside.
  const o = outlineOnly ? probeOptions(el) : roughOptions(el);
  const { x, y, width: w, height: h } = el;
  switch (el.type) {
    case 'rectangle':
      return [el.rounded ? g.path(roundedRectPath(x, y, w, h), o) : g.rectangle(x, y, w, h, o)];
    case 'diamond':
      return [g.polygon([[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]], o)];
    case 'ellipse':
      return [g.ellipse(x + w / 2, y + h / 2, w, h, o)];
    case 'blockArrow': {
      // Always sharp corners. A damaged one with no size has fewer than three points and draws nothing.
      const pts = blockArrowPoints(el);
      return pts.length >= 3 ? [g.polygon(pts, o)] : [];
    }
    case 'brace':
      // A line only: never a background.
      return [g.path(bracePath(el), { ...o, fill: undefined })];
    case 'line':
    case 'arrow': {
      const lineOpts = { ...o, fill: undefined };
      // Round elbows and curves are paths; anything else a line through its points.
      const d = linePath(el);
      const list = [d ? g.path(d, lineOpts) : g.linearPath(el.points.map(([px, py]): Point => [x + px, y + py]), lineOpts)];
      const headOpts = { ...lineOpts, strokeLineDash: undefined };
      const ends: readonly ('start' | 'end')[] = ['start', 'end'];
      for (const end of ends) {
        if ((end === 'start' ? el.startArrowhead : el.endArrowhead) !== 'arrow') continue;
        for (const [x1, y1, x2, y2] of arrowheadLines(el, end)) list.push(g.line(x1, y1, x2, y2, headOpts));
      }
      return list;
    }
    default:
      return [];
  }
}

/**
 * The smoothed path through the points (scene coordinates), added to `path`: a curve through the midpoints
 * between them, the points themselves its control points. Open, it runs from the first point to the last;
 * closed, it goes round through the midpoint between the last and the first too. The pen, the highlighter
 * and the freeshape all draw with it, so a freeshape's outline is a pen line joined up.
 */
function smoothPoints(path: CanvasPath, pts: readonly Point[], closed: boolean) {
  const n = pts.length;
  const mid = (i: number): Point => {
    const a = pts[i], b = pts[(i + 1) % n];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  if (closed && n >= 3) {
    const start = mid(n - 1);
    path.moveTo(start[0], start[1]);
    for (let i = 0; i < n; i++) {
      const m = mid(i);
      path.quadraticCurveTo(pts[i][0], pts[i][1], m[0], m[1]);
    }
    path.closePath();
    return;
  }
  path.moveTo(pts[0][0], pts[0][1]);
  if (n === 2) {
    path.lineTo(pts[1][0], pts[1][1]);
  } else {
    for (let i = 1; i < n - 1; i++) {
      const m = mid(i);
      path.quadraticCurveTo(pts[i][0], pts[i][1], m[0], m[1]);
    }
    const last = pts[n - 1];
    path.lineTo(last[0], last[1]);
  }
}

/** The points of a pen, highlighter or freeshape stroke in the scene. */
const scenePoints = (el: FreedrawElement | HighlightElement | FreeshapeElement): Point[] => el.points.map(([px, py]): Point => [el.x + px, el.y + py]);

/** The path through the points of a pen or highlighter stroke, smoothed: one path, so one stroke() draws it whole. */
function smoothPath(ctx: CanvasRenderingContext2D, el: FreedrawElement | HighlightElement) {
  ctx.beginPath();
  smoothPoints(ctx, scenePoints(el), false);
}

/** A pen's line: its colour, width, round ends and (unless `solid`) its dashes or dots. `solid` (the fill tool's
 * picture) draws a freeshape with no line (なし) dark, so the fill stops at its edge. */
function penLine(ctx: CanvasRenderingContext2D, el: FreedrawElement | FreeshapeElement, solid: boolean) {
  ctx.strokeStyle = solid && el.strokeColor === 'transparent' ? PROBE_EDGE : el.strokeColor;
  ctx.lineWidth = el.strokeWidth * 1.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (!solid && el.strokeStyle === 'dashed') ctx.setLineDash([8, 8]);
  if (!solid && el.strokeStyle === 'dotted') ctx.setLineDash([1.5, 6]);
}

/** A pen stroke; `solid` (the fill tool's picture) draws a dashed or dotted one without its gaps. */
function drawFreedraw(ctx: CanvasRenderingContext2D, el: FreedrawElement, solid = false) {
  ctx.save();
  penLine(ctx, el, solid);
  smoothPath(ctx, el);
  ctx.stroke();
  ctx.restore();
}

/**
 * A freeshape: its background inside the closed outline (even-odd, so a figure eight's two lobes are both
 * inside), then the outline as a pen draws its line. A solid background fills the outline; hatching is drawn
 * by rough.js (with the shape's roughness) over the points and clipped to the outline, so it never strays
 * outside, a dent or a crossing included. `plain` (the fill tool's picture): the outline alone, solid.
 */
function drawFreeshape(ctx: CanvasRenderingContext2D, rc: RoughCanvas, el: FreeshapeElement, plain: boolean) {
  // A damaged one with fewer than three points has no inside and draws nothing (files never keep one).
  if (el.points.length < 3) return;
  if (el.form !== 'hand') {
    // Not by hand: drawn as a block arrow is, by rough.js, its line wobbling.
    const store = plain ? plainCache : cache;
    let drawables = store.get(el);
    if (!drawables) {
      const o = plain ? probeOptions(el) : roughOptions(el);
      // An ellipse, or round corners: a path; sharp corners: a polygon.
      const d = freeshapePath(el);
      drawables = [d ? rc.generator.path(d, o) : rc.generator.polygon(scenePoints(el), o)];
      store.set(el, drawables);
    }
    for (const d of drawables) rc.draw(d);
    return;
  }
  let outline = outlineCache.get(el);
  if (!outline) {
    outline = new Path2D();
    smoothPoints(outline, scenePoints(el), true);
    outlineCache.set(el, outline);
  }
  ctx.save();
  if (!plain && el.backgroundColor && el.backgroundColor !== 'transparent') {
    if (el.fillStyle === 'solid') {
      ctx.fillStyle = el.backgroundColor;
      ctx.fill(outline, 'evenodd');
    } else {
      let drawables = cache.get(el);
      if (!drawables) {
        drawables = [rc.generator.polygon(scenePoints(el), { ...roughOptions(el), stroke: 'none', strokeLineDash: undefined })];
        cache.set(el, drawables);
      }
      ctx.save();
      ctx.clip(outline, 'evenodd');
      for (const d of drawables) rc.draw(d);
      ctx.restore();
    }
  }
  penLine(ctx, el, plain);
  ctx.stroke(outline);
  ctx.restore();
}

/**
 * A highlighter stroke: one smooth path stroked once, multiplied with what is under it, so dark text under it
 * stays dark, paper takes its colour, and the stroke is no darker where it crosses itself (two strokes that
 * overlap do darken, as real ink does). Square ends, round corners, no wobble; the opacity is the globalAlpha
 * drawElement set. Everything set here is put back by restore, so nothing after it is multiplied.
 */
function drawHighlight(ctx: CanvasRenderingContext2D, el: HighlightElement) {
  if (el.points.length < 2) return;
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.strokeStyle = el.strokeColor;
  ctx.lineWidth = el.strokeWidth;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);
  smoothPath(ctx, el);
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

/** How far (scene units) a fill's outline is rounded at a corner between two long sides. */
const FILL_ROUNDING = 2;

/**
 * A ring as a smooth closed path: each corner cut by a curve that starts and ends on its two sides, at most
 * half a side or FILL_ROUNDING from the corner, so the pixel steps of a traced outline smooth out while the
 * corners of a large straight-sided region stay where they are.
 */
function addSmoothRing(path: Path2D, ring: readonly Point[]) {
  const n = ring.length;
  if (n < 3) return;
  const toward = (p: Point, q: Point): Point => {
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const t = d > 0 ? Math.min(0.5, FILL_ROUNDING / d) : 0;
    return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  };
  for (let i = 0; i < n; i++) {
    const prev = ring[(i + n - 1) % n], p = ring[i], next = ring[(i + 1) % n];
    const a = toward(p, prev), b = toward(p, next);
    if (i === 0) path.moveTo(a[0], a[1]);
    else path.lineTo(a[0], a[1]);
    path.quadraticCurveTo(p[0], p[1], b[0], b[1]);
  }
  path.closePath();
}

/**
 * The owner's fills, right after the owner, in the transform drawElement set (so turned with it) and at its
 * opacity: each one path (outer ring and holes, even-odd) multiplied with what is under it, so the owner's dark
 * lines stay dark and its white takes the colour. Never wobbly.
 */
function drawFills(ctx: CanvasRenderingContext2D, el: FillOwner) {
  const fills = el.fills;
  if (!fills?.length) return;
  let paths = fillCache.get(el);
  if (!paths) {
    paths = fills.map((f) => {
      const path = new Path2D();
      for (const ring of fromRatio(el, f.rings, false)) addSmoothRing(path, ring);
      return { color: f.color, path };
    });
    fillCache.set(el, paths);
  }
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  for (const { color, path } of paths) {
    ctx.fillStyle = color;
    ctx.fill(path, 'evenodd');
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

/** An integer box of device pixels, [left, top) to [right, bottom). */
type PixelBox = { x0: number; y0: number; x1: number; y1: number };

/** Scratch canvases for blurs, made once and reused (resizing one clears it). */
const scratch: Partial<Record<'source' | 'result' | 'cells', OffscreenCanvasRenderingContext2D>> = {};

/** Drop the scratch canvases, so the next blur makes new ones (the smoke test uses it to make that fail). */
export function forgetBlurScratch(): void {
  delete scratch.source;
  delete scratch.result;
  delete scratch.cells;
}

/** A cleared scratch canvas of the given size, or null when the page cannot make one. */
function scratchContext(name: 'source' | 'result' | 'cells', width: number, height: number): OffscreenCanvasRenderingContext2D | null {
  let c = scratch[name];
  if (!c) {
    const made = new OffscreenCanvas(width, height).getContext('2d');
    if (!made) return null;
    scratch[name] = c = made;
  }
  if (c.canvas.width !== width || c.canvas.height !== height) {
    c.canvas.width = width;
    c.canvas.height = height;
  } else {
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, width, height);
  }
  c.filter = 'none';
  c.imageSmoothingEnabled = true;
  c.imageSmoothingQuality = 'high';
  return c;
}

/**
 * The pixels of `area` on `canvas`, on a scratch canvas of the area's size. Where the area runs off the
 * canvas, the nearest edge pixels are repeated, so what is blurred there is never transparent.
 * Null when the area and the canvas do not meet.
 */
function copyPixels(canvas: HTMLCanvasElement, area: PixelBox): OffscreenCanvasRenderingContext2D | null {
  const w = area.x1 - area.x0, h = area.y1 - area.y0;
  const x0 = Math.max(area.x0, 0), y0 = Math.max(area.y0, 0), x1 = Math.min(area.x1, canvas.width), y1 = Math.min(area.y1, canvas.height);
  if (x1 <= x0 || y1 <= y0) return null;
  const c = scratchContext('source', w, h);
  if (!c) return null;
  c.imageSmoothingEnabled = false;
  const left = x0 - area.x0, top = y0 - area.y0, right = area.x1 - x1, bottom = area.y1 - y1, cw = x1 - x0, ch = y1 - y0;
  c.drawImage(canvas, x0, y0, cw, ch, left, top, cw, ch);
  // Edge pixels stretched outwards: the sides first, then the top and bottom rows across the whole width.
  if (left) c.drawImage(c.canvas, left, top, 1, ch, 0, top, left, ch);
  if (right) c.drawImage(c.canvas, left + cw - 1, top, 1, ch, left + cw, top, right, ch);
  if (top) c.drawImage(c.canvas, 0, top, w, 1, 0, 0, w, top);
  if (bottom) c.drawImage(c.canvas, 0, top + ch - 1, w, 1, 0, top + ch, w, bottom);
  return c;
}

/** What a blur that cannot be made shows instead: flat, opaque mid grey, never the original. */
const BLUR_FAILED_FILL = '#808080';

/**
 * The blurred (or mosaic) pixels for a blur whose box covers `seen` (device pixels; its corner at minX, minY),
 * and where to put them on the canvas. Null when they cannot be made (no scratch canvas, no filter).
 */
function blurredPixels(canvas: HTMLCanvasElement, el: BlurElement, minX: number, minY: number, seen: PixelBox, amount: number): { result: CanvasImageSource; at: Box } | null {
  if (el.mode === 'mosaic') {
    // Whole cells, counted from the box's own corner so they stay put while the view scrolls.
    const cell = Math.max(1, amount);
    const i0 = Math.floor((seen.x0 - minX) / cell), i1 = Math.ceil((seen.x1 - minX) / cell);
    const j0 = Math.floor((seen.y0 - minY) / cell), j1 = Math.ceil((seen.y1 - minY) / cell);
    const at = { x: minX + i0 * cell, y: minY + j0 * cell, width: (i1 - i0) * cell, height: (j1 - j0) * cell };
    const area: PixelBox = { x0: Math.floor(at.x), y0: Math.floor(at.y), x1: Math.ceil(at.x + at.width), y1: Math.ceil(at.y + at.height) };
    const source = copyPixels(canvas, area);
    const cells = source && scratchContext('cells', i1 - i0, j1 - j0);
    if (!source || !cells) return null;
    // One pixel per cell: the cell's colours mixed.
    cells.drawImage(source.canvas, at.x - area.x0, at.y - area.y0, at.width, at.height, 0, 0, i1 - i0, j1 - j0);
    return { result: cells.canvas, at };
  }
  // A blur reaches about twice its radius; capped so a huge zoom cannot ask for a huge canvas.
  const reach = Math.min(Math.ceil(amount * 2), Math.max(canvas.width, canvas.height));
  const area: PixelBox = { x0: seen.x0 - reach, y0: seen.y0 - reach, x1: seen.x1 + reach, y1: seen.y1 + reach };
  const source = copyPixels(canvas, area);
  const out = source && scratchContext('result', area.x1 - area.x0, area.y1 - area.y0);
  if (!source || !out) return null;
  out.filter = `blur(${amount}px)`;
  // A page that cannot apply the filter leaves it at none: the copy would come back sharp.
  if (out.filter === 'none') return null;
  // The sharp copy first, so the blurred one, fainter at its very edge, never lets anything through.
  out.filter = 'none';
  out.drawImage(source.canvas, 0, 0);
  out.filter = `blur(${amount}px)`;
  out.drawImage(source.canvas, 0, 0);
  out.filter = 'none';
  return { result: out.canvas, at: { x: area.x0, y: area.y0, width: area.x1 - area.x0, height: area.y1 - area.y0 } };
}

/**
 * A blur: what has been drawn so far (everything under it) inside its box, blurred or turned to a mosaic.
 * The current transform (view, export scale, device pixels and the blur's own turn) says where the box
 * is in the canvas's pixels and how many pixels a scene unit is, so the screen and an export look alike
 * at any zoom. Pixels are read from a little beyond the box, so its edges blur from what is really there,
 * and the result is put back only inside the (turned) box. Nothing is done off the canvas.
 * It fails closed: when the blurred pixels cannot be made or put back, the box is filled with flat grey.
 */
function drawBlur(ctx: CanvasRenderingContext2D, el: BlurElement) {
  const { x, y, width: w, height: h } = el;
  if (!(w > 0) || !(h > 0)) return;
  const canvas = ctx.canvas;
  const m = ctx.getTransform();
  const scale = Math.hypot(m.a, m.b);
  if (!(scale > 0)) return;
  // The turned box in device pixels.
  const corners = [m.transformPoint({ x, y }), m.transformPoint({ x: x + w, y }), m.transformPoint({ x: x + w, y: y + h }), m.transformPoint({ x, y: y + h })];
  const minX = Math.min(...corners.map((p) => p.x)), maxX = Math.max(...corners.map((p) => p.x));
  const minY = Math.min(...corners.map((p) => p.y)), maxY = Math.max(...corners.map((p) => p.y));
  // The part of it on the canvas.
  const seen: PixelBox = {
    x0: Math.max(0, Math.floor(minX)), y0: Math.max(0, Math.floor(minY)),
    x1: Math.min(canvas.width, Math.ceil(maxX)), y1: Math.min(canvas.height, Math.ceil(maxY)),
  };
  if (seen.x1 <= seen.x0 || seen.y1 <= seen.y0) return;
  let made: { result: CanvasImageSource; at: Box } | null = null;
  try {
    made = blurredPixels(canvas, el, minX, minY, seen, blurAmount(el) * scale);
  } catch {
    // Filled below, like any other failure.
  }
  ctx.save();
  // The box is laid out in the current (turned) transform; the clip stays once the transform is reset.
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  let shown = false;
  if (made) {
    // A mosaic is blown up without smoothing, so each cell is one flat colour.
    ctx.imageSmoothingEnabled = el.mode !== 'mosaic';
    try {
      ctx.drawImage(made.result, made.at.x, made.at.y, made.at.width, made.at.height);
      shown = true;
    } catch {
      // Filled below.
    }
  }
  if (!shown) {
    ctx.fillStyle = BLUR_FAILED_FILL;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.restore();
}

/** Screen pixels of the dashes round a blur. */
const BLUR_DASH = [6, 4];

/** The dashed outlines of the blurs: all of them, or only the selected ones. Never in an export. */
function drawBlurOutlines(ctx: CanvasRenderingContext2D, view: View, elements: readonly DrawElement[], all: boolean, selected: ReadonlySet<string>, dpr: number) {
  const scale = view.zoom * dpr;
  const toPx = (x: number, y: number): Point => [(x + view.scrollX) * scale, (y + view.scrollY) * scale];
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.strokeStyle = ACCENT;
  ctx.lineWidth = dpr;
  ctx.setLineDash(BLUR_DASH.map((d) => d * dpr));
  for (const el of elements) {
    if (el.type !== 'blur' || !(all || selected.has(el.id))) continue;
    framePath(ctx, bounds(el), normalizeAngle(el.angle), 0, scale, toPx);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * `images` resolves an image element's fileId: { get(fileId) → HTMLImageElement | 'loading' | 'missing' }.
 * `hideText`: a note is drawn without its text (it is being typed). `plain`: as for the fill tool's picture
 * (no fills, shapes without their backgrounds, outlines solid; see SceneOptions.plain).
 */
export function drawElement(
  ctx: CanvasRenderingContext2D, rc: RoughCanvas, el: DrawElement, images?: ImageSource, hideText = false, plain = false, background = '#ffffff',
) {
  ctx.save();
  // A blur is never see-through: the original would show through it.
  ctx.globalAlpha = el.type === 'blur' ? 1 : Math.max(0, Math.min(1, el.opacity / 100));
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
    drawFreedraw(ctx, el, plain);
  } else if (el.type === 'freeshape') {
    drawFreeshape(ctx, rc, el, plain);
  } else if (el.type === 'highlight') {
    drawHighlight(ctx, el);
  } else if (el.type === 'text') {
    drawText(ctx, el);
  } else if (el.type === 'note') {
    drawNote(ctx, rc, el, hideText);
  } else if (el.type === 'blur') {
    drawBlur(ctx, el);
  } else {
    const store = plain ? plainCache : cache;
    let drawables = store.get(el);
    if (!drawables) {
      drawables = buildDrawables(rc, el, plain);
      store.set(el, drawables);
    }
    for (const d of drawables) rc.draw(d);
  }
  // A picture still loading shows nothing yet, nor do its fills.
  if (!plain && canHoldFills(el) && !(el.type === 'image' && images?.get(el.fileId) === 'loading')) drawFills(ctx, el);
  // A shape's texts, turned with it; never in the fill tool's picture (they are no edges).
  if (!plain && canHoldLabels(el)) drawShapeLabels(ctx, el);
  ctx.restore();
  // A line's label stays level, at the line's middle as drawn (its angle is in where that is).
  if (!plain && (el.type === 'line' || el.type === 'arrow') && el.label) drawLineLabel(ctx, el, background);
}

/** Measuring text in a font on this context (its font is changed and not put back). */
const measureOn = (ctx: CanvasRenderingContext2D) => (text: string, size: number, font: string): number => {
  ctx.font = fontFor(size, font);
  return ctx.measureText(text).width;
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
function drawShapeLabels(ctx: CanvasRenderingContext2D, el: LabeledElement) {
  const labels = el.labels;
  if (!labels) return;
  const box = bounds(el);
  const color = labelColor(el);
  const measure = measureOn(ctx);
  ctx.save();
  for (const pos of LABEL_POSITIONS) {
    const text = labels[pos];
    if (!text) continue;
    fillLabel(ctx, shapeLabelLayout(box, pos, text, el.labelSize ?? DEFAULT_LABEL_SIZE, el.labelFont ?? DEFAULT_FONT, measure), color);
  }
  ctx.restore();
}

/** A line's label at its middle; on the line, the line is cut behind it with the background. */
function drawLineLabel(ctx: CanvasRenderingContext2D, el: LinearElement, background: string) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, el.opacity / 100));
  const l = lineLabelLayout(el, measureOn(ctx));
  if (l) {
    if (el.labelSide === 'on') {
      const w = l.width + l.fontSize * 0.5, h = l.lines.length * l.lineHeight;
      ctx.fillStyle = background;
      ctx.fillRect(l.x - w / 2, l.y, w, h);
    }
    fillLabel(ctx, l, labelColor(el));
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

/** The yellow of a block arrow's shape handles. */
const SHAPE_HANDLE_FILL = '#fcc419';

function drawSelection(
  ctx: CanvasRenderingContext2D, view: View, selected: readonly DrawElement[], frame: SelectionFrame | null | undefined,
  endHandles: readonly EndHandle[] | null | undefined, shapeHandles: readonly Point[] | null | undefined, dpr: number,
  waypoints: readonly { point: Point; virtual: boolean }[] | null | undefined = null,
) {
  const scale = view.zoom * dpr;
  const toPx = (x: number, y: number): Point => [(x + view.scrollX) * scale, (y + view.scrollY) * scale];
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.strokeStyle = ACCENT;
  ctx.lineWidth = dpr;
  if (selected.length > 1) {
    ctx.setLineDash([4 * dpr, 4 * dpr]);
    for (const el of selected) {
      framePath(ctx, frameBox(el), normalizeAngle(el.angle), 2 * dpr, scale, toPx);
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
  // A lone straight line: a small dot on each turn, a faint one on each section's middle (under the end dots).
  for (const { point, virtual } of waypoints ?? []) {
    const [px, py] = toPx(...point);
    ctx.save();
    if (virtual) ctx.globalAlpha = 0.45;
    ctx.fillStyle = virtual ? ACCENT : '#ffffff';
    ctx.beginPath();
    ctx.arc(px, py, (virtual ? 3.5 : 4) * dpr, 0, 2 * Math.PI);
    ctx.fill();
    if (!virtual) ctx.stroke();
    ctx.restore();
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
  // A lone block arrow: its yellow handles, over the frame.
  for (const point of shapeHandles ?? []) {
    const [px, py] = toPx(...point);
    ctx.fillStyle = SHAPE_HANDLE_FILL;
    ctx.beginPath();
    ctx.arc(px, py, 5 * dpr, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draw everything. `opts`: background, selected (elements), selectionFrame ({ box, angle }), endHandles (a lone
 * line's end dots), shapeHandles (a lone block arrow's yellow handles), bindTarget (the shape a line end would connect to), selectionBox
 * (rubber band, scene coordinates), dpr, skipId (element hidden while its text is edited), bareId (a note drawn
 * without its text while it is typed), blurOutlines (every blur's outline, else only the selected ones'), images.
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
    if (el.id !== opts.skipId) drawElement(ctx, rc, el, opts.images, el.id === opts.bareId, opts.plain ?? false, opts.background ?? '#ffffff');
  }

  const selectedIds = new Set((opts.selected ?? []).map((el) => el.id));
  drawBlurOutlines(ctx, view, elements, opts.blurOutlines ?? false, selectedIds, dpr);
  if (opts.bindTarget) drawBindTarget(ctx, view, opts.bindTarget, dpr);
  if (opts.selected?.length) drawSelection(ctx, view, opts.selected, opts.selectionFrame, opts.endHandles, opts.shapeHandles, dpr, opts.waypoints);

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
