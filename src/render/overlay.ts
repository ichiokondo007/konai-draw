// What is drawn over the drawing: the selection's frame and handles, and the shape a line end would connect to.
import { shapeOutline } from '../core/shapes.ts';
import { bounds } from '../core/elements.ts';
import { handlePositions, ROTATION_GAP } from '../core/hit.ts';
import { centerOf, frameBox, normalizeAngle, rotatePoint } from '../core/rotate.ts';
import type { Box, DrawElement, Point, View } from '../core/types.ts';
import { ACCENT } from './shared.ts';
import { isBindable, isLinear, portDots } from '../core/bindings.ts';
import { lineOutline } from '../core/route.ts';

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


/** Outline of `box` grown by `pad` screen pixels, turned by `angle` round its centre, in screen pixels. */
export function framePath(ctx: CanvasRenderingContext2D, box: Box, angle: number, pad: number, scale: number, toPx: (x: number, y: number) => Point) {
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
export function drawBindTarget(ctx: CanvasRenderingContext2D, view: View, el: DrawElement, dpr: number, port: string | null = null, anchor: Point | null = null) {
  const scale = view.zoom * dpr;
  if (isLinear(el)) {
    // A line an end would be tied to: a soft band along it.
    const pts = lineOutline(el);
    const [lx, ly] = centerOf(el);
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, view.scrollX * scale, view.scrollY * scale);
    const turn = normalizeAngle(el.angle);
    if (turn) {
      ctx.translate(lx, ly);
      ctx.rotate(turn);
      ctx.translate(-lx, -ly);
    }
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.strokeStyle = 'rgba(15, 118, 110, 0.35)';
    ctx.lineWidth = el.strokeWidth + 8 / view.zoom;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
    return;
  }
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
  } else if (el.type === 'rectangle' && el.shape) {
    // A rectangle drawn as another shape: its own outline.
    shapeOutline(el.shape, { x, y, width: w, height: h }, el.direction).forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.closePath();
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
  // Its connection points: a ring at each, the one the end would take filled.
  if (isBindable(el)) {
    for (const dot of portDots(el)) {
      ctx.beginPath();
      ctx.arc(dot.point[0], dot.point[1], 6 / view.zoom, 0, 2 * Math.PI);
      ctx.fillStyle = dot.port.id === port ? ACCENT : '#ffffff';
      ctx.fill();
      ctx.stroke();
    }
  }
  // The anchor the end would be fixed on: a diamond round that point of the shape (in its own frame, turned with
  // it), wide enough to show round the end's own dot.
  if (anchor) {
    const ax = b.x + anchor[0] * b.width, ay = b.y + anchor[1] * b.height, r = 12 / view.zoom;
    ctx.beginPath();
    ctx.moveTo(ax, ay - r);
    ctx.lineTo(ax + r, ay);
    ctx.lineTo(ax, ay + r);
    ctx.lineTo(ax - r, ay);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5 / view.zoom;
    ctx.stroke();
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 2.5 / view.zoom;
    ctx.stroke();
  }
  ctx.restore();
}

/** The yellow of a block arrow's shape handles. */
const SHAPE_HANDLE_FILL = '#fcc419';

export function drawSelection(
  ctx: CanvasRenderingContext2D, view: View, selected: readonly DrawElement[], frame: SelectionFrame | null | undefined,
  endHandles: readonly EndHandle[] | null | undefined, shapeHandles: readonly Point[] | null | undefined, dpr: number,
  waypoints: readonly { point: Point; virtual: boolean }[] | null | undefined = null,
  curveHandles: readonly { tip: Point; from: Point }[] | null | undefined = null,
  activePoint: Point | null | undefined = null,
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
  // The chosen point of a curve: lit, and its handles — a thin arm from the point to a small square at its tip.
  if (activePoint) {
    const [px, py] = toPx(...activePoint);
    ctx.fillStyle = ACCENT;
    ctx.beginPath();
    ctx.arc(px, py, 4 * dpr, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
  }
  for (const { tip, from } of curveHandles ?? []) {
    const [fx, fy] = toPx(...from), [tx, ty] = toPx(...tip);
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    const half = 3.5 * dpr;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(tx - half, ty - half, half * 2, half * 2);
    ctx.strokeRect(tx - half, ty - half, half * 2, half * 2);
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

/** Room between an entered group and its dashed frame, in screen pixels. */
export const GROUP_FRAME_PAD = 8;

/** The entered group's frame: a thin dashed box round it, in the accent colour, faint. */
export function drawGroupFrame(ctx: CanvasRenderingContext2D, view: View, box: Box, dpr: number) {
  const scale = view.zoom * dpr;
  const p = GROUP_FRAME_PAD / view.zoom;
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, view.scrollX * scale, view.scrollY * scale);
  ctx.globalAlpha = 0.6;
  ctx.strokeStyle = ACCENT;
  ctx.lineWidth = 1 / view.zoom;
  ctx.setLineDash([4 / view.zoom, 4 / view.zoom]);
  ctx.strokeRect(box.x - p, box.y - p, box.width + 2 * p, box.height + 2 * p);
  ctx.restore();
}
