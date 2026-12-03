// Bucket fills: finding the region under a click in a picture of the canvas, turning it into rings, keeping
// them as ratios of the owner's box, choosing the owner, and reading fills from files. Pure, no DOM.
//
// A fill lives in its owner (`fills` on an image, pen stroke, rectangle, diamond, ellipse, block arrow or freeshape), its
// points as ratios of the owner's unturned box, so it moves, resizes, turns, copies and undoes with the owner.
import { bounds, randomId } from './elements.ts';
import { normalizeHex } from './color.ts';
import { insidePolygon } from './hit.ts';
import { centerOf, normalizeAngle, outerBounds, rotatePoint } from './rotate.ts';
import type { BlockArrowElement, Box, DrawElement, Fill, FreedrawElement, FreeshapeElement, ImageElement, Point, ShapeElement, View } from './types.ts';

/** The style panel's tolerances (small, medium, large), out of 255 per channel. */
export const FILL_TOLERANCES: readonly number[] = Object.freeze([16, 32, 64]);
export const DEFAULT_FILL_TOLERANCE = 32;
/** CSS px the lines are thickened by while searching (closes gaps up to about twice this). */
export const FILL_DILATE = 2;
/** CSS px the found region is grown back by, so no gap is left between the fill and the line. */
export const FILL_GROW = 2;
/** The ratios a file may hold: a region can reach well outside its owner's box. */
export const FILL_RATIO_MIN = -4;
export const FILL_RATIO_MAX = 5;
/** Pixels the picture searched has at most (about): a larger view is searched at a lower scale. */
export const MAX_PROBE_PIXELS = 4e6;
/** Fills one element keeps (more in a file are dropped). */
export const MAX_FILLS = 64;
/** Rings one fill keeps: the outer ring and the largest holes. */
export const MAX_RINGS = 64;
/** Points one ring keeps; a longer outline is simplified harder until it fits. */
export const MAX_RING_POINTS = 1000;
/** Holes smaller than this (in pixels squared) are specks, not holes. */
const MIN_HOLE_AREA = 4;

/** The style panel's fill colours: blue (the first fill's), red, green, yellow and grey. */
export const FILL_COLORS: readonly string[] = Object.freeze(['#4dabf7', '#ff8787', '#69db7c', '#ffd43b', '#adb5bd']);

/** The next fill's colour and tolerance, saved in the preferences as `currentFillStyle`. */
export interface FillToolStyle {
  /** #rrggbb */
  color: string;
  /** One of FILL_TOLERANCES. */
  tolerance: number;
}
export const DEFAULT_FILL_STYLE: Readonly<FillToolStyle> = Object.freeze({ color: FILL_COLORS[0], tolerance: DEFAULT_FILL_TOLERANCE });

/**
 * A fill style from saved or panel fields, checked one by one: a field missing or damaged is the fallback's.
 * The colour is any #rrggbb (a swatch or one from the colour picker); the tolerance is one of FILL_TOLERANCES.
 */
export function readFillToolStyle(raw: unknown, fallback: Readonly<FillToolStyle> = DEFAULT_FILL_STYLE): FillToolStyle {
  const r = isFields(raw) ? raw : {};
  const { color, tolerance } = r;
  return {
    color: (typeof color === 'string' ? normalizeHex(color) : null) ?? fallback.color,
    tolerance: typeof tolerance === 'number' && FILL_TOLERANCES.includes(tolerance) ? tolerance : fallback.tolerance,
  };
}

/** What can hold fills. */
export type FillOwner = ShapeElement | BlockArrowElement | FreeshapeElement | FreedrawElement | ImageElement;

export function canHoldFills(el: DrawElement): el is FillOwner {
  return el.type === 'image' || el.type === 'freedraw' || el.type === 'rectangle' || el.type === 'diamond' || el.type === 'ellipse' || el.type === 'blockArrow' || el.type === 'freeshape';
}

// ---- the region under a click ----

export interface FloodResult {
  /** 1 for each pixel of the region (row by row, width x height). */
  mask: Uint8Array;
  /** Pixels in the region. */
  count: number;
  /**
   * The region touches the picture's edge: it is not closed by lines (or the seed was outside). The search
   * stops there, so `mask`, `count` and `box` then hold only what was found until then.
   */
  open: boolean;
  /** The pixels' box, null when the region is empty. */
  box: Box | null;
}

/**
 * Marks the pixels within `r` (a square: up to r across and r down) of a marked pixel. Two running passes
 * (rows, then columns), so O(w * h) whatever `r` is.
 */
function dilateMask(src: Uint8Array, w: number, h: number, r: number): Uint8Array {
  if (r <= 0) return src;
  const rows = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let last = -Infinity;
    for (let x = 0; x < w; x++) {
      if (src[o + x]) last = x;
      if (x - last <= r) rows[o + x] = 1;
    }
    let next = Infinity;
    for (let x = w - 1; x >= 0; x--) {
      if (src[o + x]) next = x;
      if (next - x <= r) rows[o + x] = 1;
    }
  }
  const out = new Uint8Array(w * h);
  for (let x = 0; x < w; x++) {
    let last = -Infinity;
    for (let y = 0; y < h; y++) {
      if (rows[y * w + x]) last = y;
      if (y - last <= r) out[y * w + x] = 1;
    }
    let next = Infinity;
    for (let y = h - 1; y >= 0; y--) {
      if (rows[y * w + x]) next = y;
      if (next - y <= r) out[y * w + x] = 1;
    }
  }
  return out;
}

/**
 * The region of the click: the pixels joined to `seed` (4 neighbours) that are not "line". A line pixel
 * differs from the seed's colour by more than `tolerance` in some channel (red, green, blue or alpha, 0–255);
 * lines are thickened by `dilate` pixels first so small gaps do not leak. When the seed itself is within the
 * thickening (a click right next to a line), the thickening is lessened until it is not. Stops as soon as the
 * region reaches the picture's edge (open). Iterative, O(w * h) time and memory.
 */
export function floodRegion(pixels: Uint8ClampedArray, width: number, height: number, seed: Point, tolerance: number, dilate: number): FloodResult {
  const n = width * height;
  const mask = new Uint8Array(n);
  const sx = Math.floor(seed[0]), sy = Math.floor(seed[1]);
  if (!(sx >= 0 && sy >= 0 && sx < width && sy < height)) return { mask, count: 0, open: true, box: null };
  const s = sy * width + sx;
  const r0 = pixels[s * 4], g0 = pixels[s * 4 + 1], b0 = pixels[s * 4 + 2], a0 = pixels[s * 4 + 3];
  const lines = new Uint8Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const d = Math.max(Math.abs(pixels[p] - r0), Math.abs(pixels[p + 1] - g0), Math.abs(pixels[p + 2] - b0), Math.abs(pixels[p + 3] - a0));
    if (d > tolerance) lines[i] = 1;
  }
  let blocked: Uint8Array = lines;
  for (let r = Math.max(0, Math.round(dilate)); r > 0; r--) {
    const thick = dilateMask(lines, width, height, r);
    if (!thick[s]) {
      blocked = thick;
      break;
    }
  }
  const stack = new Int32Array(n);
  let sp = 0, count = 0, open = false;
  let minX = sx, minY = sy, maxX = sx, maxY = sy;
  mask[s] = 1;
  stack[sp++] = s;
  while (sp > 0) {
    const i = stack[--sp];
    const x = i % width, y = (i - x) / width;
    count++;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
      open = true;
      break;
    }
    if (x > 0 && !mask[i - 1] && !blocked[i - 1]) { mask[i - 1] = 1; stack[sp++] = i - 1; }
    if (x < width - 1 && !mask[i + 1] && !blocked[i + 1]) { mask[i + 1] = 1; stack[sp++] = i + 1; }
    if (y > 0 && !mask[i - width] && !blocked[i - width]) { mask[i - width] = 1; stack[sp++] = i - width; }
    if (y < height - 1 && !mask[i + width] && !blocked[i + width]) { mask[i + width] = 1; stack[sp++] = i + width; }
  }
  return { mask, count, open, box: { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 } };
}

// ---- rings from the region ----

/** The area of the ring, positive when it runs clockwise on screen (y down), negative the other way. */
export function ringArea(ring: readonly Point[]): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return a / 2;
}

function distToSegment2(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const ex = p[0] - (a[0] + t * dx), ey = p[1] - (a[1] + t * dy);
  return ex * ex + ey * ey;
}

/** Ramer–Douglas–Peucker on a closed ring, with an explicit stack (no recursion). */
function simplifyRing(ring: readonly Point[], epsilon: number): Point[] {
  const n = ring.length;
  if (n <= 3) return ring.slice();
  const keep = new Uint8Array(n);
  let far = 0, farD = -1;
  for (let i = 1; i < n; i++) {
    const dx = ring[i][0] - ring[0][0], dy = ring[i][1] - ring[0][1];
    const d = dx * dx + dy * dy;
    if (d > farD) { farD = d; far = i; }
  }
  keep[0] = 1;
  keep[far] = 1;
  const eps2 = epsilon * epsilon;
  // Spans [a, b] of indices; b === n stands for index 0 again (the ring closes).
  const stack: number[] = [0, far, far, n];
  while (stack.length) {
    const b = stack.pop() ?? 0, a = stack.pop() ?? 0;
    if (b - a < 2) continue;
    const pa = ring[a], pb = ring[b % n];
    let best = -1, bestD = eps2;
    for (let i = a + 1; i < b; i++) {
      const d = distToSegment2(ring[i], pa, pb);
      if (d > bestD) { bestD = d; best = i; }
    }
    if (best < 0) continue;
    keep[best] = 1;
    stack.push(a, best, best, b);
  }
  const out: Point[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(ring[i]);
  return out;
}

/** The ring without the points lying straight between their neighbours (pixel outlines have long straight runs). O(n). */
function dropStraight(ring: readonly Point[]): Point[] {
  const n = ring.length;
  if (n <= 3) return ring.slice();
  const out: Point[] = [];
  for (let i = 0; i < n; i++) {
    const a = ring[(i + n - 1) % n], p = ring[i], b = ring[(i + 1) % n];
    if ((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]) !== 0) out.push(p);
  }
  return out.length >= 3 ? out : ring.slice();
}

/** Simplified with `epsilon`, then harder (twice the epsilon each time) until it has at most MAX_RING_POINTS. */
function simplifyCapped(ring: readonly Point[], epsilon: number): Point[] {
  let e = epsilon > 0 ? epsilon : 1;
  let out = simplifyRing(dropStraight(ring), e);
  while (out.length > MAX_RING_POINTS) {
    e *= 2;
    out = simplifyRing(out, e);
  }
  return out;
}

// Directions along pixel edges: east, south, west, north (each the next one clockwise on screen).
const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];

/**
 * The region's outline: grown back by `grow` pixels (a square, like the thickening), its pixel edges traced
 * into loops (the inside always on the right, so outer loops run clockwise on screen and holes the other way;
 * pixels touching only at a corner are apart), each loop as the middles of its edges (corners cut at 45°),
 * then simplified (Ramer–Douglas–Peucker, `epsilon` pixels; harder for very long outlines).
 *
 * Returns the outer ring of the largest piece first, then its holes, largest first (specks under 4 px² left
 * out, at most MAX_RINGS rings in all, each at most MAX_RING_POINTS points), in pixel coordinates (pixel
 * (x, y) covers x..x+1, y..y+1). Empty when the mask is. O(w * h) to find the loops; the simplifying is
 * about O(p log p) for p outline edges.
 */
export function traceRings(mask: Uint8Array, width: number, height: number, grow: number, epsilon: number = 1): Point[][] {
  const m = dilateMask(mask, width, height, Math.max(0, Math.round(grow)));
  const vw = width + 1;
  // Outgoing edges at each pixel corner (vertex), one bit per direction.
  const out = new Uint8Array(vw * (height + 1));
  let any = false;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!m[y * width + x]) continue;
      any = true;
      if (y === 0 || !m[(y - 1) * width + x]) out[y * vw + x] |= 1; // top, going east
      if (x === width - 1 || !m[y * width + x + 1]) out[y * vw + x + 1] |= 2; // right, going south
      if (y === height - 1 || !m[(y + 1) * width + x]) out[(y + 1) * vw + x + 1] |= 4; // bottom, going west
      if (x === 0 || !m[y * width + x - 1]) out[(y + 1) * vw + x] |= 8; // left, going north
    }
  }
  if (!any) return [];
  const loops: Point[][] = [];
  for (let v0 = 0; v0 < out.length; v0++) {
    while (out[v0]) {
      const bits = out[v0];
      const dir0 = bits & 1 ? 0 : bits & 2 ? 1 : bits & 4 ? 2 : 3;
      out[v0] &= ~(1 << dir0);
      const loop: Point[] = [];
      let v = v0, d = dir0;
      for (;;) {
        const vx = v % vw, vy = (v - vx) / vw;
        loop.push([vx + DX[d] / 2, vy + DY[d] / 2]);
        v = (vy + DY[d]) * vw + vx + DX[d];
        // Turn right first: where two pieces meet only at a corner, this stays round the same piece.
        let next = -1;
        let closed = false;
        for (const c of [(d + 1) % 4, d, (d + 3) % 4]) {
          if (v === v0 && c === dir0) { closed = true; break; }
          if (out[v] & (1 << c)) { next = c; break; }
        }
        if (closed || next < 0) break;
        out[v] &= ~(1 << next);
        d = next;
      }
      loops.push(loop);
    }
  }
  let outer: Point[] | null = null, outerArea = 0;
  const holes: { ring: Point[]; area: number }[] = [];
  for (const loop of loops) {
    const a = ringArea(loop);
    if (a > outerArea) { outer = loop; outerArea = a; }
    else if (a <= -MIN_HOLE_AREA) holes.push({ ring: loop, area: -a });
  }
  if (!outer) return [];
  const first = simplifyCapped(outer, epsilon);
  if (first.length < 3) return [];
  const rings = [first];
  // Largest first; a hole of another piece (only when the mask has several) is skipped. Checked against the
  // simplified outer ring and only until the cap is reached, so many holes stay cheap.
  holes.sort((a, b) => b.area - a.area);
  for (const h of holes) {
    if (rings.length >= MAX_RINGS) break;
    if (!insidePolygon(h.ring[0][0], h.ring[0][1], first)) continue;
    const ring = simplifyCapped(h.ring, epsilon);
    if (ring.length >= 3) rings.push(ring);
  }
  return rings;
}

// ---- ratios of the owner's box ----

/** The owner's unturned box, a flat side counted as 1 long (as resizing leaves a flat side flat). */
function ownerFrame(owner: DrawElement) {
  const b = bounds(owner);
  return { b, w: b.width || 1, h: b.height || 1, c: centerOf(owner), angle: normalizeAngle(owner.angle) };
}

/** Scene points as ratios of the owner's unturned box (any number: a region can reach outside the box). */
export function toRatio(owner: DrawElement, rings: readonly (readonly Point[])[]): Point[][] {
  const { b, w, h, c, angle } = ownerFrame(owner);
  return rings.map((ring) => ring.map((p): Point => {
    const [x, y] = angle ? rotatePoint(p, c, -angle) : p;
    return [(x - b.x) / w, (y - b.y) / h];
  }));
}

/** Ratios of the owner's unturned box back to scene points, turned with the owner (unless `turned` is false). */
export function fromRatio(owner: DrawElement, rings: readonly (readonly Point[])[], turned: boolean = true): Point[][] {
  const { b, w, h, c, angle } = ownerFrame(owner);
  return rings.map((ring) => ring.map(([rx, ry]): Point => {
    const p: Point = [b.x + rx * w, b.y + ry * h];
    return angle && turned ? rotatePoint(p, c, angle) : p;
  }));
}

/** Ratios kept in a file: enough for a tenth of a pixel on a 10 000 px box. */
const RATIO_DIGITS = 1e5;

/**
 * Scene rings as a fill's ratios of the owner's box, rounded; null when a point falls outside what a file
 * keeps (FILL_RATIO_MIN..MAX: the region reaches far beyond a small owner), so it would be lost on reopening.
 */
export function fillRatios(owner: DrawElement, rings: readonly (readonly Point[])[]): Point[][] | null {
  const out = toRatio(owner, rings).map((ring) => ring.map(([x, y]): Point => [Math.round(x * RATIO_DIGITS) / RATIO_DIGITS, Math.round(y * RATIO_DIGITS) / RATIO_DIGITS]));
  const ok = out.length > 0 && out.every((ring) => ring.length >= 3 && ring.every(([x, y]) => x >= FILL_RATIO_MIN && x <= FILL_RATIO_MAX && y >= FILL_RATIO_MIN && y <= FILL_RATIO_MAX));
  return ok ? out : null;
}

// ---- pixels of the view to the scene ----

/**
 * The scale (device pixels per CSS px) to draw the picture searched at, for a view `width` x `height` CSS px
 * on a screen of `dpr`: the screen's own while that stays within MAX_PROBE_PIXELS, else lower so it does
 * (a sharp, large view is searched a little coarser, and quickly).
 */
export function probeScale(width: number, height: number, dpr: number): number {
  const area = width * height;
  if (!(area > 0) || area * dpr * dpr <= MAX_PROBE_PIXELS) return dpr;
  // A hair under the exact root, so rounding the sides does not take it over.
  return Math.min(dpr, Math.sqrt(MAX_PROBE_PIXELS / area) * 0.999);
}

/** A point in the device pixels of a picture of `view` (drawn at `dpr`) in scene coordinates. */
export function pixelToScene(view: View, dpr: number, [px, py]: Point): Point {
  const scale = view.zoom * dpr;
  return [px / scale - view.scrollX, py / scale - view.scrollY];
}

/** A box of device pixels in a picture of `view` (drawn at `dpr`) in scene coordinates. */
export function pixelBoxToScene(view: View, dpr: number, box: Box): Box {
  const scale = view.zoom * dpr;
  const [x, y] = pixelToScene(view, dpr, [box.x, box.y]);
  return { x, y, width: box.width / scale, height: box.height / scale };
}

// ---- changing an owner's fills ----

/** The owner with `fill` added on top of its fills. */
export function withFill<T extends FillOwner>(owner: T, fill: Fill): T {
  return { ...owner, fills: [...(owner.fills ?? []), fill] };
}

/** The owner with the fill `id` in `color`. */
export function recolorFill<T extends FillOwner>(owner: T, id: string, color: string): T {
  return { ...owner, fills: (owner.fills ?? []).map((f) => (f.id === id ? { ...f, color } : f)) };
}

/** The owner without the fill `id`. */
export function withoutFill<T extends FillOwner>(owner: T, id: string): T {
  return { ...owner, fills: (owner.fills ?? []).filter((f) => f.id !== id) };
}

// ---- where fills are ----

function boxAround(points: Iterable<Point>): Box | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of points) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return x0 <= x1 && y0 <= y1 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
}

/** The scene box round the element's fills, turned with it; null when it has none. */
export function fillsBounds(el: DrawElement): Box | null {
  if (!canHoldFills(el) || !el.fills?.length) return null;
  return boxAround(el.fills.flatMap((f) => fromRatio(el, [f.rings[0] ?? []])[0]));
}

/** The box round what the element draws: its turned box and its fills (which may reach outside it). */
export function drawnBounds(el: DrawElement): Box {
  const b = outerBounds(el);
  const f = fillsBounds(el);
  return f ? boxAround([[b.x, b.y], [b.x + b.width, b.y + b.height], [f.x, f.y], [f.x + f.width, f.y + f.height]]) ?? b : b;
}

/** The box round what the elements draw, fills included; null for none. */
export function unionDrawnBounds(elements: readonly DrawElement[]): Box | null {
  const boxes = elements.map(drawnBounds);
  return boxAround(boxes.flatMap((b): Point[] => [[b.x, b.y], [b.x + b.width, b.y + b.height]]));
}

/** The elements that can hold fills and are seen in `view` (a scene box): drawn there and not fully see-through. In order. */
export function ownersInView(elements: readonly DrawElement[], view: Box): FillOwner[] {
  const meets = (a: Box) => a.x <= view.x + view.width && a.y <= view.y + view.height && a.x + a.width >= view.x && a.y + a.height >= view.y;
  return elements.filter((el): el is FillOwner => canHoldFills(el) && el.opacity > 0 && meets(drawnBounds(el)));
}

// ---- choosing the owner ----

function overlap(a: Box, b: Box): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** `outer` grown by `margin` on every side holds `inner`. */
function contains(outer: Box, inner: Box, margin: number): boolean {
  return outer.x - margin <= inner.x && outer.y - margin <= inner.y
    && outer.x + outer.width + margin >= inner.x + inner.width && outer.y + outer.height + margin >= inner.y + inner.height;
}

/**
 * How far (scene units) a region inside an owner may reach past its box: a shape's line is drawn across its
 * edge and wobbles (roughness) further out, a rough ellipse's radii vary by up to 5% per roughness step (as
 * roughjs draws it), and the search thickens lines and grows the region back by screen pixels (`zoom` turns
 * those into scene units).
 */
function ownerMargin(el: FillOwner, zoom: number): number {
  const line = el.type === 'image' ? 0 : el.strokeWidth + el.roughness * 3;
  const radii = el.type === 'ellipse' ? (el.roughness * 0.05 * Math.max(el.width, el.height)) / 2 : 0;
  return line + radii + (FILL_DILATE + FILL_GROW) / (zoom > 0 ? zoom : 1);
}

/**
 * Who gets a fill of the region boxed by `region` (scene units, the view at `zoom`): of the elements that can
 * hold fills, the one whose turned (outer) box holds the region (allowing for its line and wobble, see
 * ownerMargin) and is the smallest; when none holds it, the one overlapping it most, a pen stroke or shape
 * before any picture. Null when none overlaps. On a tie the later (upper) one.
 */
export function chooseOwner(elements: readonly DrawElement[], region: Box, zoom: number = 1): FillOwner | null {
  let holder: FillOwner | null = null, holderArea = Infinity;
  let drawn: FillOwner | null = null, drawnOverlap = 0;
  let picture: FillOwner | null = null, pictureOverlap = 0;
  for (const el of elements) {
    if (!canHoldFills(el)) continue;
    const box = outerBounds(el);
    if (contains(box, region, ownerMargin(el, zoom))) {
      const area = box.width * box.height;
      if (area <= holderArea) { holder = el; holderArea = area; }
    }
    const o = overlap(box, region);
    if (o <= 0) continue;
    if (el.type === 'image') {
      if (o >= pictureOverlap) { picture = el; pictureOverlap = o; }
    } else if (o >= drawnOverlap) { drawn = el; drawnOverlap = o; }
  }
  return holder ?? drawn ?? picture;
}

// ---- which fill is under a point ----

/** The ratio point is inside the fill: inside an odd number of its rings (so not in a hole). */
export function insideFill(fill: Fill, [x, y]: Point): boolean {
  let inside = false;
  for (const ring of fill.rings) if (insidePolygon(x, y, ring)) inside = !inside;
  return inside;
}

/** The topmost of the owner's fills under scene point `point`, or null. */
export function fillAt(owner: FillOwner, point: Point): Fill | null {
  const fills = owner.fills;
  if (!fills?.length) return null;
  const [[r]] = toRatio(owner, [[point]]);
  for (let i = fills.length - 1; i >= 0; i--) if (insideFill(fills[i], r)) return fills[i];
  return null;
}

// ---- files ----

const isFields = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';

function readRing(raw: unknown): Point[] | null {
  if (!Array.isArray(raw)) return null;
  const list: readonly unknown[] = raw;
  if (list.length < 3 || list.length > MAX_RING_POINTS) return null;
  const ring: Point[] = [];
  for (const p of list) {
    if (!Array.isArray(p)) return null;
    const xy: readonly unknown[] = p;
    const [x, y] = xy;
    if (typeof x !== 'number' || typeof y !== 'number') return null;
    if (!(x >= FILL_RATIO_MIN && x <= FILL_RATIO_MAX && y >= FILL_RATIO_MIN && y <= FILL_RATIO_MAX)) return null;
    ring.push([x, y]);
  }
  return ring;
}

function readFill(raw: unknown): Fill | null {
  if (!isFields(raw) || Array.isArray(raw)) return null;
  const color = typeof raw.color === 'string' ? normalizeHex(raw.color) : null;
  if (!color || !Array.isArray(raw.rings)) return null;
  const list: readonly unknown[] = raw.rings;
  if (list.length < 1 || list.length > MAX_RINGS) return null;
  const rings: Point[][] = [];
  for (const r of list) {
    const ring = readRing(r);
    if (!ring) return null;
    rings.push(ring);
  }
  return { id: typeof raw.id === 'string' && raw.id ? raw.id : randomId(), color, rings };
}

/**
 * A file's `fills` checked: null when it is not a list; otherwise the good fills (a #rrggbb colour, 1 to
 * MAX_RINGS rings of 3 to MAX_RING_POINTS finite points within FILL_RATIO_MIN..MAX), at most MAX_FILLS. A broken
 * fill is dropped whole; extra entries of a point are dropped.
 */
export function readFills(raw: unknown): Fill[] | null {
  if (!Array.isArray(raw)) return null;
  const list: readonly unknown[] = raw;
  const fills: Fill[] = [];
  for (const f of list) {
    const fill = readFill(f);
    if (fill) fills.push(fill);
    if (fills.length >= MAX_FILLS) break;
  }
  return fills;
}

/** The `fills` field for a cleaned element: present only when the file had a list there. */
export function fillsField(raw: Record<string, unknown>): { fills?: Fill[] } {
  const fills = readFills(raw.fills);
  return fills ? { fills } : {};
}
