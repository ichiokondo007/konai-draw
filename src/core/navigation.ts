// Finding one's way on the canvas: the box round the whole drawing, the view that shows all of it, and the
// arithmetic of the small map (where things are on it, and where a click or a drag on it takes the view).
// Only arithmetic: the one camera is the editor's `view` (zoom, scrollX, scrollY; see view.ts), and every
// function here takes one and gives one back. Nothing is drawn and no element is changed.
import { arrowheadCorners } from './arrowheads.ts';
import { isLinear } from './bindings.ts';
import { drawnPoints, hasPoints } from './elements.ts';
import type { MeasureFn } from './elements.ts';
import { unionDrawnBounds } from './fill.ts';
import { labelBoxes } from './labels.ts';
import { centerOf, normalizeAngle, outerBounds, rotatePoint } from './rotate.ts';
import type { Box, DrawElement, Point, Size, View } from './types.ts';
import { MIN_ZOOM } from './view.ts';

export interface Insets { top: number; right: number; bottom: number; left: number }
/** The room kept free round a drawing shown whole: the toolbar above, the zoom buttons below (what lies over the canvas is given beside it: see `Cover`). */
export const FIT_INSETS: Insets = { top: 84, right: 48, bottom: 64, left: 48 };
/** A drawing shown whole is never made bigger than it is. */
const FIT_MAX_ZOOM = 1;
/** The room inside the map's edge. */
export const MAP_PADDING = 10;
/** The most points a stroke is drawn with on the map. */
const MAP_STROKE_POINTS = 32;

const finite = (...values: number[]): boolean => values.every((v) => Number.isFinite(v));
const goodBox = (b: Box): boolean => finite(b.x, b.y, b.width, b.height) && b.width >= 0 && b.height >= 0;
const goodSize = (s: Size): boolean => finite(s.width, s.height) && s.width > 0 && s.height > 0;
const goodView = (v: View): boolean => finite(v.zoom, v.scrollX, v.scrollY) && v.zoom > 0;

function union(boxes: readonly Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  return { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y };
}

/**
 * The box round the elements as drawn: their turned shapes and fills, their labels (a line's beside it, a
 * corner's past its shape) and their arrowheads. Null for none. The PNG export and the view of the whole use it.
 */
export function sceneBounds(elements: readonly DrawElement[], measure: MeasureFn): Box | null {
  const drawn = unionDrawnBounds(elements);
  if (!drawn) return null;
  const labels = elements.flatMap((el) => labelBoxes(el, measure));
  // Arrowheads reach out past a line's points (half the line's width round each corner).
  const heads = elements.flatMap((el) => (isLinear(el) ? arrowheadCorners(el).map((corner): Box => {
    const angle = normalizeAngle(el.angle), [px, py] = angle ? rotatePoint(corner, centerOf(el), angle) : corner;
    const r = el.strokeWidth / 2;
    return { x: px - r, y: py - r, width: 2 * r, height: 2 * r };
  }) : []));
  const all = union([drawn, ...labels, ...heads]);
  return goodBox(all) ? all : null;
}

/** The part of the drawing a view shows on a canvas of this size, in scene coordinates; null for a bad view or size. */
export function viewBox(view: View, size: Size): Box | null {
  if (!goodView(view) || !goodSize(size)) return null;
  return { x: -view.scrollX, y: -view.scrollY, width: size.width / view.zoom, height: size.height / view.zoom };
}

/** Whether all of `box` is in what the view shows. */
export function boxInView(box: Box, view: View, size: Size): boolean {
  const seen = viewBox(view, size);
  if (!seen || !goodBox(box)) return false;
  return box.x >= seen.x && box.y >= seen.y && box.x + box.width <= seen.x + seen.width && box.y + box.height <= seen.y + seen.height;
}

/** What lies over the canvas at each side, in px from that side: the toolbar's height at the top, an open panel's width at the right. */
export type Cover = Insets;
export const NO_COVER: Cover = Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 });
/** The room kept between what lies over the canvas and a drawing put beside it (the toolbar is 70 px high: 84 with this). */
const COVER_GAP: Insets = { top: 14, right: 48, bottom: 14, left: 48 };
/** Where the panels at the sides leave little: this gap across instead, for as long as the drawing has this much room. */
const TIGHT_GAP = 16, TIGHT_ROOM = 160;

const goodInsets = (i: Insets): boolean => finite(i.top, i.right, i.bottom, i.left);

/**
 * The room a drawing is put in on a canvas of `size`, in screen px: inside the insets — a narrow window gives up
 * its insets before the drawing (each at most a quarter of the size) — and clear, by a gap, of what lies over the
 * canvas. Where what lies over it leaves less than a quarter of the size, it is not counted (there is no room
 * beside it) — across, only when a smaller gap (`TIGHT_GAP`) does not leave `TIGHT_ROOM` either.
 */
function roomOf(size: Size, insets: Insets, cover: Cover = NO_COVER): { left: number; top: number; width: number; height: number } {
  const inset = (v: number, of: number): number => Math.min(Math.max(0, v), of / 4);
  /** From where, and how much, clear of the cover by `gap`; null when that leaves less than `least`. */
  const beside = (a: number, b: number, of: number, coverFrom: number, coverTo: number, gapFrom: number, gapTo: number, least: number): [number, number] | null => {
    const from = Math.max(a, coverFrom > 0 ? coverFrom + gapFrom : 0), to = Math.max(b, coverTo > 0 ? coverTo + gapTo : 0);
    return of - from - to >= least ? [from, of - from - to] : null;
  };
  const a = inset(insets.left, size.width), b = inset(insets.right, size.width), c = inset(insets.top, size.height), d = inset(insets.bottom, size.height);
  const covered = cover.left > 0 || cover.right > 0;
  const [left, width] = beside(a, b, size.width, cover.left, cover.right, COVER_GAP.left, COVER_GAP.right, size.width / 4)
    ?? (covered ? beside(Math.min(a, TIGHT_GAP), Math.min(b, TIGHT_GAP), size.width, cover.left, cover.right, TIGHT_GAP, TIGHT_GAP, TIGHT_ROOM) : null)
    ?? [a, size.width - a - b];
  const [top, height] = beside(c, d, size.height, cover.top, cover.bottom, COVER_GAP.top, COVER_GAP.bottom, size.height / 4) ?? [c, size.height - c - d];
  return { left, top, width, height };
}

/**
 * Whether all of `box` is inside the room a drawing shown whole is put in (the insets, what lies over the canvas).
 * `boxInSight` asks only whether it can be seen.
 */
export function boxInRoom(box: Box, view: View, size: Size, insets: Insets = FIT_INSETS, cover: Cover = NO_COVER): boolean {
  if (!goodBox(box) || !goodView(view) || !goodSize(size) || !goodInsets(insets) || !goodInsets(cover)) return false;
  const room = roomOf(size, insets, cover), eps = 1e-6;
  const x = (box.x + view.scrollX) * view.zoom, y = (box.y + view.scrollY) * view.zoom;
  return x >= room.left - eps && y >= room.top - eps && x + box.width * view.zoom <= room.left + room.width + eps && y + box.height * view.zoom <= room.top + room.height + eps;
}

/**
 * Whether all of `box` can be seen: on the canvas, and under nothing that lies over it (`cover`: the toolbar, an
 * open panel). Near an edge is in sight: a view is moved for what is hidden, not for a margin.
 */
export function boxInSight(box: Box, view: View, size: Size, cover: Cover = NO_COVER): boolean {
  if (!goodBox(box) || !goodView(view) || !goodSize(size) || !goodInsets(cover)) return false;
  const eps = 1e-6;
  const x = (box.x + view.scrollX) * view.zoom, y = (box.y + view.scrollY) * view.zoom;
  return x >= Math.max(0, cover.left) - eps && y >= Math.max(0, cover.top) - eps
    && x + box.width * view.zoom <= size.width - Math.max(0, cover.right) + eps && y + box.height * view.zoom <= size.height - Math.max(0, cover.bottom) + eps;
}

/**
 * The view that shows all of `box` on a canvas of `size`, its middle in the middle of the room the insets and
 * what lies over the canvas leave: as big as fits, never over 100 %, never under the least zoom (`least`) — `fits` says
 * whether all of it is then inside. Null when there is nothing to show or the numbers are no good (the caller
 * keeps its view).
 */
export function fitView(box: Box | null, size: Size, insets: Insets = FIT_INSETS, cover: Cover = NO_COVER, least = MIN_ZOOM): { view: View; fits: boolean } | null {
  if (!box || !goodBox(box) || !goodSize(size) || !goodInsets(insets) || !goodInsets(cover)) return null;
  const { left, top, width: roomW, height: roomH } = roomOf(size, insets, cover);
  // A point or a flat line counts as 1 px, so nothing is divided by 0.
  const raw = Math.min(roomW / Math.max(box.width, 1), roomH / Math.max(box.height, 1));
  const zoom = Math.max(least, Math.min(raw, FIT_MAX_ZOOM));
  const view: View = {
    zoom,
    scrollX: (left + roomW / 2) / zoom - (box.x + box.width / 2),
    scrollY: (top + roomH / 2) / zoom - (box.y + box.height / 2),
  };
  if (!goodView(view)) return null;
  const eps = 1e-6;
  return { view, fits: box.width * zoom <= roomW + eps && box.height * zoom <= roomH + eps };
}

/**
 * The view that brings `box` (something added to a drawing a person is looking at) into sight by the least move.
 * All of it in sight (`boxInSight`), the view stays as it is. Else, at the same zoom, only the direction it is
 * hidden in moves, and only as far as its near edge needs to come into the room a drawing shown whole is put in.
 * Only when it is too big for that room at this zoom, the view that shows all of it (as `fitView`: never over
 * 100 %, never under the least zoom). Null for bad numbers.
 */
export function revealView(box: Box | null, view: View, size: Size, cover: Cover = NO_COVER, insets: Insets = FIT_INSETS): { view: View; fits: boolean } | null {
  if (!box || !goodBox(box) || !goodView(view) || !goodSize(size) || !goodInsets(cover) || !goodInsets(insets)) return null;
  if (boxInSight(box, view, size, cover)) return { view, fits: true };
  const room = roomOf(size, insets, cover), eps = 1e-6;
  const w = box.width * view.zoom, h = box.height * view.zoom;
  if (w > room.width + eps || h > room.height + eps) return fitView(box, size, insets, cover);
  // Along one axis: nothing when it is in sight, else its near edge onto the room's.
  const shift = (at: number, length: number, from: number, to: number, roomFrom: number, roomTo: number): number =>
    (at < from - eps ? roomFrom - at : at + length > to + eps ? roomTo - at - length : 0);
  const x = (box.x + view.scrollX) * view.zoom, y = (box.y + view.scrollY) * view.zoom;
  const moved: View = {
    ...view,
    scrollX: view.scrollX + shift(x, w, Math.max(0, cover.left), size.width - Math.max(0, cover.right), room.left, room.left + room.width) / view.zoom,
    scrollY: view.scrollY + shift(y, h, Math.max(0, cover.top), size.height - Math.max(0, cover.bottom), room.top, room.top + room.height) / view.zoom,
  };
  return goodView(moved) ? { view: moved, fits: true } : null;
}

/** A part of the window from left to right, px: what a panel takes, or what is free. */
export type Across = readonly [from: number, to: number];

/**
 * The widest part of a window `width` wide that no panel takes. `panels`: what each takes, the one to give up
 * first at the end — while less than `least` is free, the last is left out (it then lies over what is shown there).
 */
export function freeAcross(width: number, panels: readonly Across[], least: number): Across {
  for (let n = panels.length; n > 0; n--) {
    let at = 0, best: Across = [0, 0];
    for (const [from, to] of [...panels.slice(0, n)].sort((a, b) => a[0] - b[0]).concat([[width, width]])) {
      if (Math.min(from, width) - at > best[1] - best[0]) best = [at, Math.min(from, width)];
      at = Math.max(at, to);
    }
    if (best[1] - best[0] >= least) return best;
  }
  return [0, width];
}

/** The room kept between a thing brought beside a panel and the panel, where there is that much. */
const BESIDE_GAP = 12;

/**
 * The view that brings `box` (what is chosen) out from under the `panels` (screen px) into the `free` part of the
 * window: the same view when none of them lies over it; else moved only across, only as far as it has to be, at the
 * same zoom. A box wider than that part fills it — up to its right end, when the box is whole there without the
 * panel at the left. Null for bad numbers.
 */
export function besideView(box: Box | null, view: View, panels: readonly Box[], free: Across): View | null {
  if (!box || !goodBox(box) || !goodView(view) || !finite(...free) || free[1] <= free[0]) return null;
  const x = (box.x + view.scrollX) * view.zoom, y = (box.y + view.scrollY) * view.zoom, w = box.width * view.zoom, h = box.height * view.zoom;
  const eps = 0.5;
  const hidden = panels.some((p) => x < p.x + p.width - eps && p.x < x + w - eps && y < p.y + p.height - eps && p.y < y + h - eps);
  if (!hidden) return view;
  const gap = Math.max(0, Math.min(BESIDE_GAP, (free[1] - free[0] - w) / 2));
  // (Its two ends' places; the other way round for a box wider than the room.)
  const ends = [free[0] + gap, free[1] - gap - w];
  const to = ends[1] < ends[0] && ends[1] >= 0 ? ends[1] : Math.min(Math.max(x, Math.min(...ends)), Math.max(...ends));
  return Math.abs(to - x) < eps ? view : { ...view, scrollX: view.scrollX + (to - x) / view.zoom };
}

/** From scene coordinates to the map's px: `scale` map px for a scene px, (x, y) drawn at (offsetX, offsetY). */
export interface MapTransform { x: number; y: number; scale: number; offsetX: number; offsetY: number }

/** The transform that shows all of `box` on a map of `size`, in the middle, inside the padding; null for bad numbers. */
export function mapTransform(box: Box, size: Size, padding: number = MAP_PADDING): MapTransform | null {
  if (!goodBox(box) || !goodSize(size) || !finite(padding) || padding < 0) return null;
  const pad = Math.min(padding, size.width / 4, size.height / 4);
  const scale = Math.min((size.width - 2 * pad) / Math.max(box.width, 1), (size.height - 2 * pad) / Math.max(box.height, 1));
  if (!finite(scale) || scale <= 0) return null;
  return { x: box.x, y: box.y, scale, offsetX: (size.width - box.width * scale) / 2, offsetY: (size.height - box.height * scale) / 2 };
}

export function toMap(t: MapTransform, x: number, y: number): Point {
  return [(x - t.x) * t.scale + t.offsetX, (y - t.y) * t.scale + t.offsetY];
}

export function fromMap(t: MapTransform, mx: number, my: number): Point {
  return [(mx - t.offsetX) / t.scale + t.x, (my - t.offsetY) / t.scale + t.y];
}

/** What the map shows: the drawing and what the view shows, together — so the view is on the map wherever it is. */
export function mapBox(scene: Box | null, seen: Box): Box {
  return scene ? union([scene, seen]) : seen;
}

/** The view with the scene point (x, y) in the middle of the canvas, at the same zoom. */
export function centredView(view: View, size: Size, x: number, y: number): View {
  return { ...view, scrollX: size.width / (2 * view.zoom) - x, scrollY: size.height / (2 * view.zoom) - y };
}

/** The view after its frame on the map was dragged (dx, dy) map px from where the view was `start`. */
export function draggedView(start: View, t: MapTransform, dx: number, dy: number): View {
  if (dx === 0 && dy === 0) return start;
  return { ...start, scrollX: start.scrollX - dx / t.scale, scrollY: start.scrollY - dy / t.scale };
}

/** The view's frame on the map, in map px: at least `min` wide and high (round the same middle), so it can be seen. */
export function frameOnMap(t: MapTransform, seen: Box, min = 0): Box {
  const [x, y] = toMap(t, seen.x, seen.y);
  const width = seen.width * t.scale, height = seen.height * t.scale;
  const w = Math.max(width, min), h = Math.max(height, min);
  return { x: x - (w - width) / 2, y: y - (h - height) / 2, width: w, height: h };
}

/** An element as the map draws it, in scene coordinates: its box, an ellipse or a diamond in it, or a line. */
export type MapShape = { kind: 'box' | 'ellipse' | 'diamond'; box: Box } | { kind: 'line'; points: Point[] };

/** The elements as the map draws them: no text, no fill, no wobble. A turned shape is the box round it. */
export function mapShapes(elements: readonly DrawElement[]): MapShape[] {
  return elements.map((el): MapShape => {
    const angle = normalizeAngle(el.angle);
    if (hasPoints(el) && el.points?.length) {
      const b = outerBounds(el);
      // (A shaped curve as it is drawn.)
      const way = drawnPoints(el);
      const step = Math.max(1, Math.ceil(way.length / MAP_STROKE_POINTS));
      const kept = way.filter((_, i) => i % step === 0 || i === way.length - 1);
      let points = kept.map(([px, py]): Point => [el.x + px, el.y + py]);
      if (angle !== 0) {
        // Round the middle of its unturned box, as it is drawn.
        const xs = way.map((p) => p[0]), ys = way.map((p) => p[1]);
        const c: Point = [el.x + (Math.min(...xs) + Math.max(...xs)) / 2, el.y + (Math.min(...ys) + Math.max(...ys)) / 2];
        points = points.map((p) => rotatePoint(p, c, angle));
      }
      return points.length >= 2 ? { kind: 'line', points } : { kind: 'box', box: b };
    }
    const box = outerBounds(el);
    if (angle === 0 && el.type === 'ellipse') return { kind: 'ellipse', box };
    if (angle === 0 && el.type === 'diamond') return { kind: 'diamond', box };
    return { kind: 'box', box };
  });
}

/** Whether the map was left open (it starts closed). */
export function readNavigatorPrefs(prefs: Readonly<Record<string, unknown>>): { minimapOpen: boolean } {
  return { minimapOpen: prefs.minimapOpen === true };
}
