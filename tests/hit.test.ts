import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, createImageElement, sizeFromDrag, bounds } from '../src/core/elements.ts';
import { createBlockArrow } from '../src/core/blockArrow.ts';
import { createBrace } from '../src/core/brace.ts';
import { createEffect } from '../src/core/effects.ts';
import { createHighlight } from '../src/core/highlight.ts';
import type { DrawElement, Point } from '../src/core/types.ts';
import { hitTest, eraserHits, eraserNear, eraserPath, topElementAt, elementsInBox, handleAt, pickHandle, resize, resizeBox, resizeBoxKeepAspect, move, HANDLES } from '../src/core/hit.ts';

const rect = (o = {}) => ({ ...sizeFromDrag(createElement('rectangle', 0, 0), 100, 100, 200, 160), ...o });
test('transparent rectangle hits on the edge only', () => {
  assert.ok(hitTest(rect(), 100, 130)); assert.ok(!hitTest(rect(), 150, 130));
});
test('filled rectangle hits inside', () => {
  assert.ok(hitTest(rect({ backgroundColor: '#ffc9c9' }), 150, 130));
  assert.ok(!hitTest(rect({ backgroundColor: '#ffc9c9' }), 300, 130));
});
test('ellipse corner of the box is a miss even when filled', () => {
  const el = { ...sizeFromDrag(createElement('ellipse', 0, 0), 0, 0, 100, 60), backgroundColor: '#ffc9c9' };
  assert.ok(!hitTest(el, 3, 3)); assert.ok(hitTest(el, 50, 30));
  const hollow = { ...el, backgroundColor: 'transparent' };
  assert.ok(!hitTest(hollow, 50, 30)); assert.ok(hitTest(hollow, 0, 30));
});
test('diamond centre hit only when filled', () => {
  const el = sizeFromDrag(createElement('diamond', 0, 0), 0, 0, 100, 100);
  assert.ok(!hitTest(el, 50, 50)); assert.ok(hitTest(el, 25, 25));
  assert.ok(hitTest({ ...el, backgroundColor: '#fff' }, 50, 50));
  assert.ok(!hitTest({ ...el, backgroundColor: '#fff' }, 5, 5));
});
test('line hits near the segment', () => {
  const el = sizeFromDrag(createElement('line', 0, 0), 0, 0, 100, 100);
  assert.ok(hitTest(el, 52, 50)); assert.ok(!hitTest(el, 80, 20));
});
test('text hits inside its box', () => {
  const el = { ...createElement('text', 10, 10), text: 'abc', width: 40, height: 25 };
  assert.ok(hitTest(el, 30, 20)); assert.ok(!hitTest(el, 80, 20));
});
test('topElementAt prefers the last element', () => {
  const a = rect({ backgroundColor: '#fff' }), b = rect({ backgroundColor: '#000' });
  assert.equal(topElementAt([a, b], 150, 130), b); assert.equal(topElementAt([a, b], 500, 500), null);
});
test('resize from se grows, from nw moves origin', () => {
  const r = resize(rect(), 'se', 20, 10); assert.deepEqual([r.x, r.y, r.width, r.height], [100, 100, 120, 70]);
  const q = resize(rect(), 'nw', 20, 10); assert.deepEqual([q.x, q.y, q.width, q.height], [120, 110, 80, 50]);
});
test('resize past the opposite edge normalizes', () => {
  const r = resize(rect(), 'e', -150, 0); assert.deepEqual([r.x, r.width], [50, 50]);
});
test('resize scales line points', () => {
  const el = sizeFromDrag(createElement('line', 0, 0), 0, 0, 100, 50);
  assert.deepEqual(resize(el, 'se', 100, 50).points, [[0, 0], [200, 100]]);
});
test('resize of a reverse arrow keeps its bounds consistent', () => {
  const el = sizeFromDrag(createElement('arrow', 0, 0), 100, 100, 40, 70);
  const r = resize(el, 'se', 60, 30);
  assert.deepEqual(bounds(r), { x: 40, y: 70, width: 120, height: 60 });
  assert.deepEqual(r.points[0], [0, 0]);
});
test('resize of a flat line does not produce NaN', () => {
  const el = sizeFromDrag(createElement('line', 0, 0), 0, 0, 100, 0);
  const r = resize(el, 'e', 50, 0);
  assert.deepEqual(r.points, [[0, 0], [150, 0]]);
});
test('resize scales text font size by height', () => {
  const el = { ...createElement('text', 0, 0), text: 'a', width: 40, height: 25 };
  const r = resize(el, 'se', 40, 25); assert.equal(r.fontSize, 40); assert.equal(r.height, 50);
});
test('handleAt finds corners', () => {
  const box = { x: 100, y: 100, width: 100, height: 60 };
  assert.equal(handleAt(box, 200, 160), 'se'); assert.equal(handleAt(box, 150, 100), 'n'); assert.equal(handleAt(box, 150, 130), null);
  assert.equal(HANDLES.length, 8);
});
test('elementsInBox requires full containment', () => {
  assert.equal(elementsInBox([rect()], { x: 90, y: 90, width: 200, height: 200 }).length, 1);
  assert.equal(elementsInBox([rect()], { x: 150, y: 90, width: 200, height: 200 }).length, 0);
});
test('move shifts the origin only', () => {
  const m = move(rect(), 5, -5); assert.deepEqual([m.x, m.y, m.width], [105, 95, 100]);
});
test('pickHandle leaves the inside of a small box for moving', () => {
  const small = { x: 100, y: 100, width: 11, height: 25 };
  assert.equal(pickHandle(small, 105, 112), null);
  assert.equal(pickHandle(small, 114, 128), 'se');
  const big = { x: 100, y: 100, width: 100, height: 60 };
  assert.equal(pickHandle(big, 198, 158), 'se');
  assert.equal(pickHandle(big, 150, 130), null);
});

test('image hits anywhere inside its box', () => {
  const img = createImageElement('f', 100, 100, 80, 40);
  assert.ok(hitTest(img, 140, 120)); assert.ok(!hitTest(img, 300, 120));
});
test('resizeBoxKeepAspect keeps the ratio on corners and anchors the opposite corner', () => {
  const box = { x: 0, y: 0, width: 100, height: 50 };
  assert.deepEqual(resizeBoxKeepAspect(box, 'se', 50, 0), { x: 0, y: 0, width: 150, height: 75 });
  assert.deepEqual(resizeBoxKeepAspect(box, 'nw', -50, 0), { x: -50, y: -25, width: 150, height: 75 });
  assert.deepEqual(resizeBoxKeepAspect(box, 'sw', 0, 50), { x: -100, y: 0, width: 200, height: 100 });
  assert.deepEqual(resizeBoxKeepAspect(box, 'e', 30, 99), resizeBox(box, 'e', 30, 99));
  // Asked for, the edges keep it too: the middle of the opposite edge stays.
  assert.deepEqual(resizeBoxKeepAspect(box, 'e', 100, 99, true), { x: 0, y: -25, width: 200, height: 100 });
  assert.deepEqual(resizeBoxKeepAspect(box, 'n', 99, -50, true), { x: -50, y: -50, width: 200, height: 100 });
  assert.deepEqual(resizeBoxKeepAspect(box, 'se', -99.9, -50), { x: 0, y: 0, width: 2, height: 1 });
});
test('eraser takes an image only by its edge, other elements as usual', () => {
  const img = createImageElement('f', 100, 100, 200, 100);
  assert.ok(!eraserHits(img, 200, 150, 8)); assert.ok(eraserHits(img, 103, 150, 8)); assert.ok(eraserHits(img, 200, 205, 8));
  assert.ok(!eraserHits(img, 400, 150, 8));
  const line = sizeFromDrag(createElement('line', 0, 0), 0, 0, 100, 100);
  assert.equal(eraserHits(line, 52, 50, 8), hitTest(line, 52, 50, 8));
});

// ---------- rotated elements ----------
import { ROTATION_GAP, handlePositions, resizeRotated, scaleInGroup, fitToBox } from '../src/core/hit.ts';
import { rotatePoint, centerOf, outerBounds } from '../src/core/rotate.ts';

const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const R = (o = {}) => ({ ...sizeFromDrag(createElement('rectangle', 0, 0), 0, 0, 100, 40), angle: Math.PI / 2, ...o });
const B = { x: 0, y: 0, width: 100, height: 40 };

test('rotated rectangle hits where it is drawn', () => {
  assert.ok(hitTest(R(), 50, -30));
  assert.ok(!hitTest(R(), 5, 20));
  const filled = R({ backgroundColor: '#ffc9c9' });
  assert.ok(hitTest(filled, 50, 40));
  assert.ok(!hitTest(filled, 90, 20));
});
test('eraser follows the rotated picture edge', () => {
  const img = { ...createImageElement('f', 0, 0, 100, 40), angle: Math.PI / 2 };
  assert.ok(eraserHits(img, 50, -30));
  assert.ok(!eraserHits(img, 50, 20));
});
test('box select uses the rotated outline', () => {
  assert.equal(elementsInBox([R()], { x: 25, y: -35, width: 50, height: 110 }).length, 1);
  assert.equal(elementsInBox([R()], { x: -5, y: -5, width: 110, height: 50 }).length, 0);
});
test('rotation handle follows the angle', () => {
  assert.equal(ROTATION_GAP, 20);
  const [hx, hy] = handlePositions(B, Math.PI / 2, 20).rotation!;
  assert.ok(near(hx, 90) && near(hy, 20), `${hx},${hy}`);
  assert.equal(pickHandle(B, 90, 20, 8, Math.PI / 2, 20), 'rotation');
  assert.equal(pickHandle(B, 50, -20, 8, 0, 20), 'rotation');
  assert.equal(handlePositions(B).rotation, undefined);
  assert.notEqual(pickHandle(B, 50, -20, 8), 'rotation');
});
test('handles of a rotated box are found where they are drawn', () => {
  assert.equal(pickHandle(B, 50, 70, 8, Math.PI / 2), 'e');
  assert.equal(pickHandle(B, 100, 20, 8, Math.PI / 2), null);
});
test('resizing a rotated rectangle stretches along its own axis', () => {
  const a = Math.PI / 6;
  const r6 = R({ angle: a });
  const out = resizeRotated(r6, 'e', 50 * Math.cos(a), 50 * Math.sin(a));
  assert.ok(near(out.width, 150) && near(out.height, 40) && out.angle === a, JSON.stringify(out));
  const before = rotatePoint([0, 20], centerOf(r6), a);
  const after = rotatePoint([out.x, out.y + 20], centerOf(out), a);
  assert.ok(near(before[0], after[0]) && near(before[1], after[1]), `${before} vs ${after}`);
});
test('unrotated resize is unchanged', () => {
  const el = R({ angle: 0 });
  assert.deepEqual(resizeRotated(el, 'se', 30, 10), resize(el, 'se', 30, 10));
  const img = createImageElement('f', 0, 0, 100, 40);
  const b = bounds(img);
  assert.deepEqual(resizeRotated(img, 'se', 30, 10, true), fitToBox(img, b, resizeBoxKeepAspect(b, 'se', 30, 10)));
});
test('group scaling keeps a rotated element square-cornered', () => {
  const el = R();
  const from = outerBounds(el);
  const to = { ...from, width: from.width * 2 };
  const out = scaleInGroup(el, from, to);
  assert.ok(near(out.width, 100) && near(out.height, 80) && out.angle === el.angle, JSON.stringify(out));
  const [cx, cy] = centerOf(out);
  assert.ok(near(cx, 70) && near(cy, 20), `${cx},${cy}`);
  const plain = R({ angle: 0, x: 10 });
  const f2 = { x: 0, y: 0, width: 200, height: 100 }, t2 = { x: 0, y: 0, width: 400, height: 50 };
  const b = bounds(plain), sx = 2, sy = 0.5;
  assert.deepEqual(scaleInGroup(plain, f2, t2), fitToBox(plain, b, {
    x: t2.x + (b.x - f2.x) * sx, y: t2.y + (b.y - f2.y) * sy, width: Math.max(1, b.width * sx), height: Math.max(1, b.height * sy),
  }));
});

test('an eraser stroke is tried all the way between two points, in steps of the tolerance at most', () => {
  const path = eraserPath([0, 0], [100, 0], 8);
  assert.deepEqual(path.at(-1), [100, 0]);
  assert.ok(path.every((p, i) => Math.hypot(p[0] - (path[i - 1]?.[0] ?? 0), p[1] - (path[i - 1]?.[1] ?? 0)) <= 8 + 1e-9));
  assert.ok(!path.some((p) => p[0] === 0), 'the point it came from was tried before');
  // A line 16 px either side of the two points: neither point is on it, the way between them is.
  const line = { ...createElement('line', 540, 400), points: [[0, 0], [160, 70]] as [number, number][], width: 160, height: 70 };
  const [from, to]: [number, number][] = [[600, 410], [640, 460]];
  assert.ok(!eraserHits(line, ...from, 8) && !eraserHits(line, ...to, 8));
  assert.ok(eraserPath(from, to, 8).some(([x, y]) => eraserHits(line, x, y, 8)));
  // A stroke that stays clear of the line takes nothing.
  assert.ok(!eraserPath([600, 380], [640, 400], 8).some(([x, y]) => eraserHits(line, x, y, 8)));
});
test('an eraser that has not moved, or a tolerance that is no length, is tried where it is', () => {
  assert.deepEqual(eraserPath([5, 5], [5, 5], 8), [[5, 5]]);
  assert.deepEqual(eraserPath([0, 0], [100, 0], 0), [[100, 0]]);
  assert.deepEqual(eraserPath([0, 0], [100, 0], NaN), [[100, 0]]);
  assert.equal(eraserPath([0, 0], [1e9, 0], 1).length, 4096);
});

test('the eraser\'s first look (near the stroke or not) never passes over what the stroke would take', () => {
  let seed = 11;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const wave = (n: number, w: number, h: number): Point[] => Array.from({ length: n }, (_, j): Point => [j * w / n, Math.sin(j / 5) * h]);
  // Every kind, at every turn, thin and thick: what reaches past a plain box is here — a wide line, a wide
  // highlight's band, a turned shape, a shaped curve that bulges past its points, an arrow with its head.
  const make: ((x: number, y: number) => DrawElement)[] = [
    (x, y) => sizeFromDrag(createElement('rectangle', 0, 0), x, y, x + 160, y + 80),
    (x, y) => ({ ...sizeFromDrag(createElement('rectangle', 0, 0), x, y, x + 160, y + 80), backgroundColor: '#ffc9c9' }),
    (x, y) => ({ ...sizeFromDrag(createElement('rectangle', 0, 0), x, y, x + 120, y + 120), shape: 'cloud' as const }),
    (x, y) => sizeFromDrag(createElement('ellipse', 0, 0), x, y, x + 120, y + 60),
    (x, y) => sizeFromDrag(createElement('diamond', 0, 0), x, y, x + 100, y + 100),
    (x, y) => ({ ...createElement('line', x, y), points: [[0, 0], [160, 70]] as Point[], width: 160, height: 70 }),
    (x, y) => ({ ...createElement('arrow', x, y), points: [[0, 0], [90, -60], [180, 20]] as Point[], width: 180, height: 80, route: 'curve' as const }),
    (x, y) => ({ ...createElement('arrow', x, y), points: [[0, 0], [200, 0]] as Point[], width: 200, height: 0, handles: [[0, 0, 60, -120], [-60, 120, 0, 0]] as [number, number, number, number][] }),
    (x, y) => ({ ...createElement('freedraw', x, y), points: wave(60, 200, 40), width: 200, height: 80 }),
    (x, y) => ({ ...createElement('freeshape', x, y), points: [[0, 0], [120, 10], [140, 90], [20, 110]] as Point[], width: 140, height: 110 }),
    (x, y) => ({ ...createHighlight(x, y), points: wave(20, 180, 6), width: 180, height: 12 }),
    (x, y) => ({ ...createElement('text', x, y), text: 'abc', width: 60, height: 25 }),
    (x, y) => createImageElement('f', x, y, 150, 100),
    (x, y) => ({ ...createBlockArrow(x, y), width: 160, height: 60 }),
    (x, y) => ({ ...createBrace(x, y), width: 30, height: 140 }),
    (x, y) => ({ ...createEffect(x, y, 'burst'), width: 90, height: 90 }),
  ];
  let taken = 0, cleared = 0;
  for (let round = 0; round < 4000; round++) {
    const base = make[round % make.length](300 + rnd() * 400, 300 + rnd() * 400);
    const el = { ...base, angle: round % 3 ? rnd() * Math.PI * 2 : 0, strokeWidth: round % 5 ? base.strokeWidth : 2 + rnd() * 40 } as DrawElement;
    const tolerance = [8, 2.7, 80][round % 3];
    const from: Point = [150 + rnd() * 700, 150 + rnd() * 700];
    // Long strokes and short ones (a short one beside the element is where a too-narrow box would show).
    const to: Point = round % 2 ? [150 + rnd() * 700, 150 + rnd() * 700] : [from[0] + (rnd() - 0.5) * 60, from[1] + (rnd() - 0.5) * 60];
    const takes = eraserPath(from, to, tolerance).some(([x, y]) => eraserHits(el, x, y, tolerance));
    const near = eraserNear(el, from, to, tolerance);
    if (takes) { taken++; assert.ok(near, `${el.type} turned ${el.angle}, line ${el.strokeWidth} wide, from ${from} to ${to}, tolerance ${tolerance}`); }
    if (!near) cleared++;
  }
  // Both happen often: strokes that take the element (the look must let them through) and ones it clears.
  assert.ok(taken > 400 && cleared > 400, `${taken} taken, ${cleared} cleared`);
  // A number that is no number clears nothing: the element is left to be tried.
  assert.ok(eraserNear(make[0](0, 0), [NaN, 0], [5000, 5000], 8));
});
