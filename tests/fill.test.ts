import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addPoint, createElement, createImageElement, sizeFromDrag } from '../src/core/elements.ts';
import { createBlockArrow } from '../src/core/blockArrow.ts';
import { createNote } from '../src/core/wrap.ts';
import { move, resize } from '../src/core/hit.ts';
import { rotateElements } from '../src/core/rotate.ts';
import { parse, serialize } from '../src/core/scene.ts';
import { makeClipboard, placePasted, readClipboard } from '../src/core/clipboard.ts';
import {
  FILL_DILATE, FILL_GROW, FILL_TOLERANCES, DEFAULT_FILL_TOLERANCE, FILL_RATIO_MIN, FILL_RATIO_MAX, MAX_FILLS, MAX_RINGS, MAX_RING_POINTS,
  canHoldFills, chooseOwner, fillAt, floodRegion, fromRatio, insideFill, readFills, ringArea, toRatio, traceRings, probeScale, MAX_PROBE_PIXELS,
  DEFAULT_FILL_STYLE, FILL_COLORS, drawnBounds, fillRatios, fillsBounds, ownersInView, pixelBoxToScene, pixelToScene, readFillToolStyle,
  recolorFill, unionDrawnBounds, withFill, withoutFill,
} from '../src/core/fill.ts';
import { eraserHits, hitTest } from '../src/core/hit.ts';
import type { DrawElement, Fill, FreedrawElement, Point, ShapeElement } from '../src/core/types.ts';

const noRandom = (): number => 0;

// ---- pixel helpers ----

type Rgb = [number, number, number];
const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

/** An opaque w x h picture of `bg`. */
function picture(w: number, h: number, bg: Rgb = WHITE): Uint8ClampedArray {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) px.set([bg[0], bg[1], bg[2], 255], i * 4);
  return px;
}
function paint(px: Uint8ClampedArray, w: number, x: number, y: number, c: Rgb): void {
  px.set([c[0], c[1], c[2], 255], (y * w + x) * 4);
}
/** The outline of the square [x0, x1] x [y0, y1], one pixel wide, without the pixels `skip` says. */
function squareOutline(px: Uint8ClampedArray, w: number, x0: number, y0: number, x1: number, y1: number, c: Rgb = BLACK, skip: (x: number, y: number) => boolean = () => false): void {
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    if ((x === x0 || x === x1 || y === y0 || y === y1) && !skip(x, y)) paint(px, w, x, y, c);
  }
}
function maskCount(mask: Uint8Array): number {
  let n = 0;
  for (const v of mask) if (v) n++;
  return n;
}
function maskFrom(w: number, h: number, inside: (x: number, y: number) => boolean): Uint8Array {
  const m = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x, y)) m[y * w + x] = 1;
  return m;
}
function ringBox(ring: readonly Point[]) {
  const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}
const close = (a: number, b: number, eps = 1e-9): boolean => Math.abs(a - b) <= eps;
function assertPointsClose(actual: readonly Point[], expected: readonly Point[], eps = 1e-9): void {
  assert.equal(actual.length, expected.length);
  actual.forEach((p, i) => assert.ok(close(p[0], expected[i][0], eps) && close(p[1], expected[i][1], eps), `${p} vs ${expected[i]}`));
}

// ---- constants and owners ----

test('the fill settings: tolerances, the default, the gap closing and the caps', () => {
  assert.deepEqual(FILL_TOLERANCES, [16, 32, 64]);
  assert.equal(DEFAULT_FILL_TOLERANCE, 32);
  assert.equal(FILL_DILATE, 2);
  assert.equal(FILL_GROW, 2);
  assert.deepEqual([FILL_RATIO_MIN, FILL_RATIO_MAX], [-4, 5]);
  assert.ok(MAX_FILLS >= 16 && MAX_RINGS >= 8 && MAX_RING_POINTS >= 200);
});

test('images, pen strokes, rectangles, diamonds, ellipses and block arrows hold fills; nothing else', () => {
  const yes: DrawElement[] = [
    createImageElement('f', 0, 0, 10, 10, noRandom), createElement('freedraw', 0, 0), createElement('rectangle', 0, 0),
    createElement('diamond', 0, 0), createElement('ellipse', 0, 0), createBlockArrow(0, 0, {}, { double: false }, noRandom),
  ];
  const no: DrawElement[] = [createElement('text', 0, 0), createElement('line', 0, 0), createElement('arrow', 0, 0), createElement('blur', 0, 0), createNote(0, 0, {}, 0, noRandom)];
  for (const el of yes) assert.ok(canHoldFills(el), el.type);
  for (const el of no) assert.ok(!canHoldFills(el), el.type);
});

// ---- floodRegion ----

test('flood fill takes the inside of a closed outline and is closed', () => {
  const w = 20, h = 20, px = picture(w, h);
  squareOutline(px, w, 5, 5, 14, 14);
  const r = floodRegion(px, w, h, [10, 10], 32, 0);
  assert.equal(r.open, false);
  assert.equal(r.count, 64); // 6..13 square
  assert.equal(maskCount(r.mask), 64);
  assert.deepEqual(r.box, { x: 6, y: 6, width: 8, height: 8 });
  assert.equal(r.mask[10 * w + 10], 1);
  assert.equal(r.mask[5 * w + 10], 0);
});

test('lines are thickened by the dilation while searching', () => {
  const w = 20, h = 20, px = picture(w, h);
  squareOutline(px, w, 5, 5, 14, 14);
  const r = floodRegion(px, w, h, [10, 10], 32, 2);
  assert.equal(r.open, false);
  assert.deepEqual(r.box, { x: 8, y: 8, width: 4, height: 4 });
  assert.equal(r.count, 16);
});

test('the outside of everything reaches the border and is open', () => {
  const w = 20, h = 20, px = picture(w, h);
  squareOutline(px, w, 5, 5, 14, 14);
  const r = floodRegion(px, w, h, [1, 1], 32, 2);
  assert.equal(r.open, true);
  assert.equal(r.mask[10 * w + 10], 0);
});

test('a small gap is closed by the dilation; a wide gap leaks', () => {
  const w = 30, h = 30;
  const small = picture(w, h);
  squareOutline(small, w, 5, 5, 24, 24, BLACK, (x, y) => x === 24 && y >= 14 && y <= 16); // 3 px gap
  assert.equal(floodRegion(small, w, h, [15, 15], 32, 0).open, true);
  assert.equal(floodRegion(small, w, h, [15, 15], 32, 2).open, false);
  const wide = picture(w, h);
  squareOutline(wide, w, 5, 5, 24, 24, BLACK, (x, y) => x === 24 && y >= 10 && y <= 19); // 10 px gap
  assert.equal(floodRegion(wide, w, h, [15, 15], 32, 2).open, true);
});

test('the tolerance decides which colours are lines', () => {
  const w = 20, h = 20, px = picture(w, h);
  squareOutline(px, w, 5, 5, 14, 14, [200, 200, 200]); // 55 from white
  assert.equal(floodRegion(px, w, h, [10, 10], 32, 0).open, false);
  assert.equal(floodRegion(px, w, h, [10, 10], 64, 0).open, true);
});

test('transparency counts as a colour difference', () => {
  const w = 20, h = 20, px = picture(w, h);
  for (let x = 5; x <= 14; x++) for (let y = 5; y <= 14; y++) {
    if (x === 5 || x === 14 || y === 5 || y === 14) px[(y * w + x) * 4 + 3] = 0; // white but transparent
  }
  assert.equal(floodRegion(px, w, h, [10, 10], 32, 0).open, false);
});

test('a seed covered by the thickened lines still fills (with less thickening)', () => {
  const w = 20, h = 20, px = picture(w, h);
  squareOutline(px, w, 5, 5, 14, 14);
  const r = floodRegion(px, w, h, [6, 10], 32, 2);
  assert.ok(r.count > 0);
  assert.equal(r.mask[10 * w + 6], 1);
  assert.equal(r.open, false);
});

test('a seed outside the picture fills nothing', () => {
  const px = picture(10, 10);
  for (const seed of [[-1, 2], [10, 2], [2, 10], [Number.NaN, 2]] satisfies Point[]) {
    const r = floodRegion(px, 10, 10, seed, 32, 2);
    assert.equal(r.count, 0);
    assert.equal(r.box, null);
    assert.equal(maskCount(r.mask), 0);
  }
});

test('a whole large picture fills without recursion', () => {
  const w = 1600, h = 1000, px = picture(w, h);
  squareOutline(px, w, 1, 1, w - 2, h - 2);
  const r = floodRegion(px, w, h, [800, 500], 32, 0);
  assert.equal(r.count, (w - 4) * (h - 4));
  assert.equal(r.open, false);
});

test('a region reaching the border stops at once: open, having visited only a little of the picture', () => {
  const w = 3000, h = 2000, px = picture(w, h);
  const r = floodRegion(px, w, h, [1500, 1000], 32, 2);
  assert.equal(r.open, true);
  assert.ok(r.count < (w * h) / 20, `visited ${r.count} of ${w * h}`);
});

// ---- the picture searched ----

test('the probe is drawn at the device scale while small, capped near MAX_PROBE_PIXELS when large', () => {
  assert.equal(MAX_PROBE_PIXELS, 4e6);
  assert.equal(probeScale(1280, 800, 1), 1);
  assert.equal(probeScale(1280, 800, 1.5), 1.5);
  for (const [w, h, dpr] of [[2560, 1440, 2], [1280, 800, 3], [3840, 2160, 1], [1920, 1080, 1.25], [5000, 3000, 2]] satisfies [number, number, number][]) {
    const s = probeScale(w, h, dpr);
    assert.ok(s > 0 && s <= dpr, `${w}x${h}@${dpr}: ${s}`);
    assert.ok(Math.round(w * s) * Math.round(h * s) <= MAX_PROBE_PIXELS * 1.001, `${w}x${h}@${dpr}: ${s}`);
    assert.ok(w * h * s * s > MAX_PROBE_PIXELS * 0.99 || s === dpr, `${w}x${h}@${dpr}: ${s} uses the room`);
  }
  assert.equal(probeScale(0, 0, 2), 2);
});

// ---- traceRings ----

test('a square region becomes one outer ring around it', () => {
  const w = 12, h = 12;
  const rings = traceRings(maskFrom(w, h, (x, y) => x >= 3 && x <= 6 && y >= 4 && y <= 8), w, h, 0);
  assert.equal(rings.length, 1);
  const b = ringBox(rings[0]);
  assert.ok(b.minX >= 3 && b.minX <= 3.5 && b.maxX >= 6.5 && b.maxX <= 7, JSON.stringify(b));
  assert.ok(b.minY >= 4 && b.minY <= 4.5 && b.maxY >= 8.5 && b.maxY <= 9, JSON.stringify(b));
  assert.ok(ringArea(rings[0]) > 0);
  // 20 px; simplifying (1 px) may cut the corners of so small a region.
  assert.ok(ringArea(rings[0]) >= 15 && ringArea(rings[0]) <= 20, String(ringArea(rings[0])));
  assert.ok(rings[0].length <= 8);
});

test('a hole becomes a second ring, the other way round', () => {
  const w = 30, h = 30;
  const rings = traceRings(maskFrom(w, h, (x, y) => x >= 5 && x <= 24 && y >= 5 && y <= 24 && !(x >= 12 && x <= 17 && y >= 12 && y <= 17)), w, h, 0);
  assert.equal(rings.length, 2);
  assert.ok(ringArea(rings[0]) > 0);
  assert.ok(ringArea(rings[1]) < 0);
  const hole = ringBox(rings[1]);
  assert.ok(hole.minX >= 11.5 && hole.maxX <= 18.5 && hole.minY >= 11.5 && hole.maxY <= 18.5, JSON.stringify(hole));
});

test('growing puts the outline back out by that many pixels and fills tiny holes', () => {
  const w = 30, h = 30;
  const mask = maskFrom(w, h, (x, y) => x >= 10 && x <= 19 && y >= 10 && y <= 19 && !(x === 15 && y === 15));
  const rings = traceRings(mask, w, h, 2);
  assert.equal(rings.length, 1);
  const b = ringBox(rings[0]);
  assert.ok(b.minX >= 8 && b.minX <= 8.5 && b.maxX >= 21.5 && b.maxX <= 22, JSON.stringify(b));
});

test('a region touching the picture edge still closes its ring along the edge', () => {
  const w = 10, h = 10;
  const rings = traceRings(maskFrom(w, h, () => true), w, h, 2);
  assert.equal(rings.length, 1);
  const b = ringBox(rings[0]);
  assert.ok(b.minX >= 0 && b.maxX <= 10 && b.minY >= 0 && b.maxY <= 10);
});

test('diagonal-only neighbours are separate pieces; only the largest piece is kept', () => {
  const w = 10, h = 10;
  const rings = traceRings(maskFrom(w, h, (x, y) => (x >= 1 && x <= 4 && y >= 1 && y <= 4) || (x === 5 && y === 5)), w, h, 0);
  assert.equal(rings.length, 1);
  assert.ok(ringBox(rings[0]).maxX <= 5);
});

test('an empty mask has no rings', () => {
  assert.deepEqual(traceRings(new Uint8Array(25), 5, 5, 2), []);
});

test('a large circle is simplified, close to the circle, and within the point cap', () => {
  const w = 900, h = 900, r = 400, c = 450;
  const rings = traceRings(maskFrom(w, h, (x, y) => Math.hypot(x + 0.5 - c, y + 0.5 - c) <= r), w, h, 0);
  assert.equal(rings.length, 1);
  assert.ok(rings[0].length <= MAX_RING_POINTS);
  assert.ok(rings[0].length >= 32);
  for (const [x, y] of rings[0]) assert.ok(Math.abs(Math.hypot(x - c, y - c) - r) < 1.6, `${x},${y}`);
});

test('a jagged outline longer than the cap is simplified harder until it fits', () => {
  const w = 3000, h = 60;
  // A saw-tooth top edge: 1500 teeth, each 2 px wide and 20 px tall.
  const rings = traceRings(maskFrom(w, h, (x, y) => y >= 40 || (y >= 20 && x % 2 === 0)), w, h, 0);
  assert.equal(rings.length, 1);
  assert.ok(rings[0].length <= MAX_RING_POINTS, String(rings[0].length));
});

test('many holes are capped, keeping the largest', () => {
  const w = 400, h = 400;
  // 22 x 22 = 484 holes of 3x3, plus one big 20x20 hole.
  const mask = maskFrom(w, h, (x, y) => {
    if (x < 2 || y < 2 || x > 397 || y > 397) return false;
    if (x >= 300 && x < 320 && y >= 300 && y < 320) return false;
    if (x < 280 && y < 280 && x % 12 >= 5 && x % 12 < 8 && y % 12 >= 5 && y % 12 < 8) return false;
    return true;
  });
  const rings = traceRings(mask, w, h, 0);
  assert.equal(rings.length, MAX_RINGS);
  assert.ok(ringArea(rings[0]) > 0);
  assert.ok(rings.slice(1).every((ring) => ringArea(ring) < 0));
  assert.ok(rings.slice(1).some((ring) => ringArea(ring) < -300), 'the big hole is kept');
});

// ---- ratios ----

function rect(x: number, y: number, width: number, height: number, angle = 0): ShapeElement {
  return { ...sizeFromDrag(createElement('rectangle', 0, 0, {}, noRandom), x, y, x + width, y + height), angle };
}
function loop(x: number, y: number, size: number): FreedrawElement {
  let el = createElement('freedraw', x, y, {}, noRandom);
  for (const [px, py] of [[size, 0], [size, size], [0, size], [0, 0]] satisfies Point[]) el = addPoint(el, x + px, y + py);
  return el;
}

test('ratios are the place in the unturned box', () => {
  const el = rect(100, 50, 200, 100);
  assertPointsClose(toRatio(el, [[[100, 50], [300, 150], [200, 100], [500, 50]]])[0], [[0, 0], [1, 1], [0.5, 0.5], [2, 0]]);
});

test('ratios honour the turn: the turned corner is still (0, 0)', () => {
  const el = rect(100, 50, 200, 100, Math.PI / 2);
  // Turned a quarter clockwise around (200, 100): the top-left corner goes to (250, 0).
  assertPointsClose(toRatio(el, [[[250, 0], [200, 100], [150, 200]]])[0], [[0, 0], [0.5, 0.5], [1, 1]]);
  assertPointsClose(fromRatio(el, [[[0, 0], [1, 0]]])[0], [[250, 0], [250, 200]]);
});

test('ratios round-trip for turned, non-square boxes, outside the box too', () => {
  const rings: Point[][] = [[[120, 60], [310, 70], [180, 400], [-50, -20]], [[150, 80], [160, 85], [155, 95]]];
  for (const angle of [0, 0.3, 1.2, Math.PI, 4.5]) {
    const el = rect(100, 50, 230, 70, angle);
    const back = fromRatio(el, toRatio(el, rings));
    assert.equal(back.length, 2);
    back.forEach((ring, i) => assertPointsClose(ring, rings[i], 1e-7));
  }
});

test('a fill follows its owner when moved, resized and turned', () => {
  const el = loop(100, 100, 80);
  const ratios = toRatio(el, [[[120, 120], [160, 120], [160, 160]]]);
  assertPointsClose(fromRatio(move(el, 30, -10), ratios)[0], [[150, 110], [190, 110], [190, 150]], 1e-9);
  const bigger = resize(el, 'se', 80, 40); // 160 x 120 from (100, 100)
  assertPointsClose(fromRatio(bigger, ratios)[0], [[140, 130], [220, 130], [220, 190]], 1e-9);
  const [turned] = rotateElements([el], new Set([el.id]), [140, 140], Math.PI);
  assertPointsClose(fromRatio(turned, ratios)[0], [[160, 160], [120, 160], [120, 120]], 1e-9);
});

test('a flat owner (no width) still maps both ways', () => {
  let el = createElement('freedraw', 10, 10, {}, noRandom);
  el = addPoint(el, 10, 60);
  const rings: Point[][] = [[[8, 20], [12, 20], [12, 30]]];
  assertPointsClose(fromRatio(el, toRatio(el, rings))[0], rings[0]);
});

// ---- chooseOwner ----

test('the owner is the smallest box that holds the region', () => {
  const shot = { ...createImageElement('f', 0, 0, 1000, 800, noRandom), id: 'shot' };
  const big = { ...rect(50, 50, 600, 600), id: 'big' };
  const ring = { ...loop(100, 100, 200), id: 'ring' };
  const text = { ...createElement('text', 140, 140, {}, noRandom), width: 50, height: 50, id: 'text' };
  const elements: DrawElement[] = [shot, big, ring, text];
  assert.equal(chooseOwner(elements, { x: 150, y: 150, width: 50, height: 50 })?.id, 'ring');
  assert.equal(chooseOwner(elements, { x: 400, y: 400, width: 50, height: 50 })?.id, 'big');
  assert.equal(chooseOwner(elements, { x: 700, y: 700, width: 50, height: 50 })?.id, 'shot');
  // Order does not matter, only size.
  assert.equal(chooseOwner([ring, big, shot], { x: 150, y: 150, width: 50, height: 50 })?.id, 'ring');
});

test('the containing box is the turned (outer) box', () => {
  const tilted = { ...rect(100, 100, 100, 100, Math.PI / 4), id: 'tilted' };
  // The turned square reaches about 79..221; the region 85..95 is outside the unturned box.
  assert.equal(chooseOwner([tilted], { x: 85, y: 140, width: 10, height: 20 })?.id, 'tilted');
});

test('with no box holding the region, the largest overlap wins, strokes and shapes before pictures', () => {
  const a = { ...loop(100, 100, 50), id: 'a' };
  const b = { ...loop(120, 100, 200), id: 'b' };
  const region = { x: 140, y: 90, width: 100, height: 100 }; // sticks out of both strokes (90 < 100)
  assert.equal(chooseOwner([a, b], region)?.id, 'b');
  // A picture overlapping more still loses to a stroke that overlaps at all.
  const partly = { ...createImageElement('f', 0, 0, 200, 200, noRandom), id: 'partly' };
  assert.equal(chooseOwner([partly, a], { x: 120, y: 120, width: 200, height: 200 })?.id, 'a');
  // A picture is taken only when no stroke or shape overlaps.
  assert.equal(chooseOwner([partly, a], { x: 160, y: 160, width: 200, height: 200 })?.id, 'partly');
});

test('a rough shape whose wobble pokes the region a little outside its box still holds it, before a big picture', () => {
  const shot = { ...createImageElement('f', 0, 0, 1000, 800, noRandom), id: 'shot' };
  const box: ShapeElement = { ...rect(100, 100, 200, 100), id: 'box', roughness: 1, strokeWidth: 2 };
  // 2 units past the box's left and top edges.
  const region = { x: 98, y: 98, width: 150, height: 60 };
  assert.equal(chooseOwner([shot, box], region)?.id, 'box');
  assert.equal(chooseOwner([box, shot], region, 1)?.id, 'box');
  // Far outside (more than the stroke, the wobble and the gap closing): the picture.
  assert.equal(chooseOwner([shot, box], { x: 80, y: 120, width: 150, height: 60 })?.id, 'shot');
  // Zoomed out the gap closing is more scene units: 4 px at zoom 0.25 is 16 units.
  assert.equal(chooseOwner([shot, box], { x: 90, y: 120, width: 150, height: 60 }, 0.25)?.id, 'box');
  assert.equal(chooseOwner([shot, box], { x: 90, y: 120, width: 150, height: 60 }, 1)?.id, 'shot');
  // A rough ellipse's radii vary with its size: 400 wide at roughness 2 may spill 20 units.
  const oval: ShapeElement = { ...sizeFromDrag(createElement('ellipse', 0, 0, {}, noRandom), 100, 100, 500, 300), id: 'oval', roughness: 2, strokeWidth: 1 };
  const smooth: ShapeElement = { ...oval, roughness: 0 };
  assert.equal(chooseOwner([shot, oval], { x: 85, y: 150, width: 200, height: 60 })?.id, 'oval');
  assert.equal(chooseOwner([shot, smooth], { x: 85, y: 150, width: 200, height: 60 })?.id, 'shot');
});

test('no owner when nothing that holds fills is near', () => {
  const text = { ...createElement('text', 0, 0, {}, noRandom), width: 500, height: 500 };
  assert.equal(chooseOwner([text], { x: 10, y: 10, width: 5, height: 5 }), null);
  assert.equal(chooseOwner([rect(0, 0, 10, 10)], { x: 100, y: 100, width: 5, height: 5 }), null);
  assert.equal(chooseOwner([], { x: 0, y: 0, width: 5, height: 5 }), null);
});

// ---- fillAt ----

const square = (x0: number, y0: number, x1: number, y1: number): Point[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

test('fillAt finds the topmost fill under the point, minding holes', () => {
  const lower: Fill = { id: 'lower', color: '#ff0000', rings: [square(0, 0, 1, 1), square(0.4, 0.4, 0.6, 0.6)] };
  const upper: Fill = { id: 'upper', color: '#00ff00', rings: [square(0.7, 0.7, 1, 1)] };
  const el = { ...rect(100, 100, 200, 100), fills: [lower, upper] };
  assert.equal(fillAt(el, [120, 120])?.id, 'lower');
  assert.equal(fillAt(el, [280, 190])?.id, 'upper');
  assert.equal(fillAt(el, [200, 150]), null); // in the hole
  assert.equal(fillAt(el, [50, 50]), null);
  assert.equal(fillAt(rect(0, 0, 10, 10), [5, 5]), null);
});

test('fillAt honours the owner turn and fills outside the box', () => {
  const f: Fill = { id: 'f', color: '#0000ff', rings: [square(0, 0, 0.2, 0.2), square(1.5, 0, 2, 1)] };
  const el = { ...rect(100, 50, 200, 100, Math.PI / 2), fills: [f] };
  // The turned top-left corner is (250, 0); just inside the small square of the fill there.
  assert.equal(fillAt(el, [245, 10])?.id, 'f');
  assert.equal(fillAt(el, [255, 10]), null);
  assert.ok(insideFill(f, [1.7, 0.5]));
});

// ---- data ----

const goodFill = (id = 'f1'): Fill => ({ id, color: '#ff8800', rings: [square(0.1, 0.1, 0.9, 0.9), [[0.4, 0.4], [0.6, 0.4], [0.5, 0.6]]] });

test('fills survive save and open on every owner type', () => {
  const owners: DrawElement[] = [
    { ...rect(0, 0, 50, 40), fills: [goodFill()] },
    { ...loop(0, 0, 40), fills: [goodFill(), { id: 'out', color: '#123456', rings: [square(-3.5, -1, 4.5, 2)] }] },
    { ...createImageElement('i', 0, 0, 20, 20, noRandom), fills: [goodFill()] },
    { ...createBlockArrow(0, 0, {}, { double: false }, noRandom), width: 40, height: 20, fills: [goodFill()] },
    { ...createElement('ellipse', 0, 0, {}, noRandom), width: 40, height: 20, fills: [] },
  ];
  const r = parse(serialize(owners, {}));
  assert.ok(r.ok);
  assert.deepEqual(r.elements, owners);
});

test('fills on types that cannot hold them are dropped, the element kept', () => {
  const text = { ...createElement('text', 0, 0, {}, noRandom), text: 'a', fills: [goodFill()] };
  const r = parse(serialize([text], {}));
  assert.ok(r.ok);
  assert.equal(r.elements.length, 1);
  assert.ok(!('fills' in r.elements[0]));
});

test('broken fills are dropped one by one, the element and the good fills kept', () => {
  const bad: unknown[] = [
    null, 'x', { id: 'c1', color: 'red', rings: [square(0, 0, 1, 1)] }, { id: 'c2', color: '#ff00', rings: [square(0, 0, 1, 1)] },
    { id: 'r0', color: '#ff0000', rings: [] }, { id: 'r1', color: '#ff0000', rings: 'x' }, { id: 'r2', color: '#ff0000', rings: [[[0, 0], [1, 1]]] },
    { id: 'r3', color: '#ff0000', rings: [[[0, 0], [1, 0], [6, 1]]] }, { id: 'r4', color: '#ff0000', rings: [[[0, 0], [1, 0], ['1', 1]]] },
    { id: 'r5', color: '#ff0000', rings: [[[0, 0], [1, 0], [1, -4.5]]] }, { id: 'r6', color: '#ff0000', rings: [square(0, 0, 1, 1), 'x'] },
    { id: 'r7', color: '#ff0000', rings: [Array.from({ length: MAX_RING_POINTS + 1 }, (_, i): Point => [i / MAX_RING_POINTS, (i % 2) / 2])] },
    { id: 'r8', color: '#ff0000', rings: Array.from({ length: MAX_RINGS + 1 }, () => square(0, 0, 1, 1)) },
  ];
  const raw = { ...rect(0, 0, 50, 40), fills: [...bad, goodFill('keep')] };
  const r2 = parse(JSON.stringify({ type: 'konai-draw', version: 2, elements: [raw] }));
  assert.ok(r2.ok);
  assert.equal(r2.elements.length, 1);
  const el = r2.elements[0];
  assert.ok(canHoldFills(el));
  assert.deepEqual(el.fills?.map((f) => f.id), ['keep']);
});

test('readFills: colours are normalised, missing ids made, extra points dropped, the count capped', () => {
  const fills = readFills([
    { color: '#FF8800', rings: [[[0, 0, 7], [1, 0], [1, 1]]] },
    ...Array.from({ length: MAX_FILLS + 5 }, (_, i) => ({ id: `f${i}`, color: '#000000', rings: [square(0, 0, 1, 1)] })),
  ]);
  assert.ok(fills);
  assert.equal(fills.length, MAX_FILLS);
  assert.equal(fills[0].color, '#ff8800');
  assert.equal(typeof fills[0].id, 'string');
  assert.ok(fills[0].id.length > 0);
  assert.deepEqual(fills[0].rings, [[[0, 0], [1, 0], [1, 1]]]);
  assert.equal(readFills('x'), null);
  assert.equal(readFills(undefined), null);
  assert.deepEqual(readFills([]), []);
});

test('copies and pastes keep their fills', () => {
  const el = { ...rect(0, 0, 50, 40), fills: [goodFill()] };
  const back = readClipboard(makeClipboard([el], {}));
  assert.ok(back);
  const [pasted] = placePasted(back.elements, [200, 200], noRandom);
  assert.ok(canHoldFills(pasted));
  assert.deepEqual(pasted.fills, el.fills);
});

// ---- the fill tool's style, the view, changing fills, where fills are ----

test('the fill tool offers five colours; the first fill is blue at the middle tolerance', () => {
  assert.equal(FILL_COLORS.length, 5);
  assert.deepEqual({ ...DEFAULT_FILL_STYLE }, { color: FILL_COLORS[0], tolerance: DEFAULT_FILL_TOLERANCE });
});

test('a saved fill style is checked field by field', () => {
  assert.deepEqual(readFillToolStyle({ color: '#FF8787', tolerance: 64 }), { color: '#ff8787', tolerance: 64 });
  assert.deepEqual(readFillToolStyle({ color: 'red', tolerance: 33 }), { ...DEFAULT_FILL_STYLE });
  assert.deepEqual(readFillToolStyle({ tolerance: 16 }, { color: '#123456', tolerance: 64 }), { color: '#123456', tolerance: 16 });
  for (const bad of [null, undefined, 'x', 3, [], { tolerance: '16' }, { tolerance: Infinity }]) {
    assert.deepEqual(readFillToolStyle(bad), { ...DEFAULT_FILL_STYLE }, JSON.stringify(bad));
  }
});

test('device pixels of a picture of the view map to the scene', () => {
  const view = { zoom: 2, scrollX: -100, scrollY: 50 };
  // Scale 2 (zoom) x 1.5 (dpr) = 3 pixels a unit.
  assert.deepEqual(pixelToScene(view, 1.5, [30, 60]), [110, -30]);
  assert.deepEqual(pixelBoxToScene(view, 1.5, { x: 30, y: 60, width: 9, height: 3 }), { x: 110, y: -30, width: 3, height: 1 });
});

test('fill ratios are rounded and refused when a file could not keep them', () => {
  const rect: ShapeElement = { ...createElement('rectangle', 0, 0, {}, noRandom), width: 100, height: 50 };
  const r = fillRatios(rect, [[[10, 10], [50.000001, 10], [50, 40]]]);
  assert.deepEqual(r, [[[0.1, 0.2], [0.5, 0.2], [0.5, 0.8]]]);
  assert.equal(fillRatios(rect, [[[10, 10], [10 + 100 * 6, 10], [50, 40]]]), null);
  assert.equal(fillRatios(rect, []), null);
});

test('fills are added, recoloured and taken away by id, leaving the owner otherwise as it was', () => {
  const rect: ShapeElement = { ...createElement('rectangle', 0, 0, {}, noRandom), width: 100, height: 50 };
  const a: Fill = { id: 'a', color: '#4dabf7', rings: [[[0, 0], [1, 0], [1, 1]]] };
  const b: Fill = { id: 'b', color: '#ff8787', rings: [[[0, 0], [0, 1], [1, 1]]] };
  const two = withFill(withFill(rect, a), b);
  assert.deepEqual(two.fills?.map((f) => f.id), ['a', 'b']);
  assert.equal(rect.fills, undefined);
  const red = recolorFill(two, 'a', '#ff0000');
  assert.deepEqual(red.fills?.map((f) => f.color), ['#ff0000', '#ff8787']);
  assert.equal(two.fills?.[0].color, '#4dabf7');
  assert.deepEqual(withoutFill(red, 'a').fills?.map((f) => f.id), ['b']);
  assert.equal({ ...withoutFill(red, 'a'), fills: undefined }.width, 100);
});

test('the box of what an element draws reaches its fills, turned with it', () => {
  const rect: ShapeElement = { ...createElement('rectangle', 0, 0, {}, noRandom), width: 100, height: 50 };
  assert.equal(fillsBounds(rect), null);
  assert.deepEqual(drawnBounds(rect), { x: 0, y: 0, width: 100, height: 50 });
  const out = withFill(rect, { id: 'f', color: '#4dabf7', rings: [[[1, 0], [2, 0], [2, 1], [1, 1]]] });
  assert.deepEqual(fillsBounds(out), { x: 100, y: 0, width: 100, height: 50 });
  assert.deepEqual(drawnBounds(out), { x: 0, y: 0, width: 200, height: 50 });
  const turned = { ...out, angle: Math.PI };
  const b = fillsBounds(turned);
  assert.ok(b && close(b.x, -100, 1e-9) && close(b.width, 100, 1e-9), JSON.stringify(b));
  assert.deepEqual(unionDrawnBounds([]), null);
  const u = unionDrawnBounds([out, { ...rect, x: -10 }]);
  assert.deepEqual(u, { x: -10, y: 0, width: 210, height: 50 });
});

test('the owners in view: elements that hold fills, seen there and not see-through, in order', () => {
  const rect: ShapeElement = { ...createElement('rectangle', 0, 0, {}, noRandom), width: 100, height: 50 };
  const far: ShapeElement = { ...rect, id: 'far', x: 1000 };
  const clear: ShapeElement = { ...rect, id: 'clear', opacity: 0 };
  const arrow = { ...createElement('arrow', 0, 0, {}, noRandom), id: 'arrow' };
  // A flat stroke (no height) is still seen.
  const flat: FreedrawElement = { ...createElement('freedraw', 10, 10, {}, noRandom), id: 'flat', points: [[0, 0], [50, 0]], width: 50, height: 0 };
  const reaching = withFill({ ...rect, id: 'reach', x: 600 }, { id: 'f', color: '#4dabf7', rings: [[[-3, 0], [-2, 0], [-2, 1]]] });
  const view = { x: 0, y: 0, width: 500, height: 400 };
  assert.deepEqual(ownersInView([rect, far, clear, arrow, flat, reaching], view).map((e) => e.id), [rect.id, 'flat', 'reach']);
});

test('a pen stroke is hit inside its fills, turned with it, but not in a hole', () => {
  const loop: FreedrawElement = { ...createElement('freedraw', 0, 0, {}, noRandom), points: [[0, 0], [100, 0], [100, 50], [0, 50], [0, 1]], width: 100, height: 50 };
  assert.equal(hitTest(loop, 50, 25, 2), false);
  const filled = withFill(loop, { id: 'f', color: '#4dabf7', rings: [[[0, 0], [1, 0], [1, 1], [0, 1]], [[0.4, 0.4], [0.6, 0.4], [0.6, 0.6], [0.4, 0.6]]] });
  assert.equal(hitTest(filled, 20, 25, 2), true);
  assert.equal(hitTest(filled, 50, 25, 2), false);
  // Turned a quarter round its middle (50, 25): the point (50 + 10, 25 - 30) was (20, 25).
  const turned = { ...filled, angle: Math.PI / 2 };
  assert.equal(hitTest(turned, 50, -5, 2), true);
  // A fill reaching outside the stroke's box is hit there too.
  const out = withFill(loop, { id: 'g', color: '#4dabf7', rings: [[[1.2, 0], [2, 0], [2, 1], [1.2, 1]]] });
  assert.equal(hitTest(out, 150, 25, 2), true);
});

test('the eraser does not take a filled pen loop through its fill, only on its line', () => {
  const loop: FreedrawElement = { ...createElement('freedraw', 0, 0, {}, noRandom), points: [[0, 0], [100, 0], [100, 50], [0, 50], [0, 1]], width: 100, height: 50 };
  const filled = withFill(loop, { id: 'f', color: '#4dabf7', rings: [[[0, 0], [1, 0], [1, 1], [0, 1]]] });
  assert.equal(eraserHits(filled, 50, 25, 6), false);
  assert.equal(eraserHits(filled, 50, 1, 6), true);
  assert.equal(eraserHits(filled, 99, 25, 6), true);
  // A click still selects it inside the fill.
  assert.equal(hitTest(filled, 50, 25, 6), true);
});
