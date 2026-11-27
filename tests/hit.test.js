import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, createImageElement, sizeFromDrag, bounds } from '../src/core/elements.js';
import { hitTest, eraserHits, topElementAt, elementsInBox, handleAt, pickHandle, resize, resizeBox, resizeBoxKeepAspect, move, HANDLES } from '../src/core/hit.js';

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
});
test('eraser takes an image only by its edge, other elements as usual', () => {
  const img = createImageElement('f', 100, 100, 200, 100);
  assert.ok(!eraserHits(img, 200, 150, 8)); assert.ok(eraserHits(img, 103, 150, 8)); assert.ok(eraserHits(img, 200, 205, 8));
  assert.ok(!eraserHits(img, 400, 150, 8));
  const line = sizeFromDrag(createElement('line', 0, 0), 0, 0, 100, 100);
  assert.equal(eraserHits(line, 52, 50, 8), hitTest(line, 52, 50, 8));
});
