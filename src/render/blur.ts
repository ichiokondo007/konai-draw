// The blur: what is under it blurred or made a mosaic, and its dashed outline. Drawn by render.ts.
import { bounds } from '../core/elements.ts';
import { normalizeAngle } from '../core/rotate.ts';
import type { BlurElement, Box, DrawElement, Point, View } from '../core/types.ts';
import { blurAmount } from '../core/blur.ts';
import { ACCENT } from './shared.ts';
import { framePath } from './overlay.ts';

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
export function drawBlur(ctx: CanvasRenderingContext2D, el: BlurElement) {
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
export function drawBlurOutlines(ctx: CanvasRenderingContext2D, view: View, elements: readonly DrawElement[], all: boolean, selected: ReadonlySet<string>, dpr: number) {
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
