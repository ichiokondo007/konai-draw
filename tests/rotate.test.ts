import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, sizeFromDrag, addPoint, bounds } from '../src/core/elements.ts';
import {
  SNAP_STEP, rotatePoint, normalizeAngle, snapAngle, centerOf, outerBounds, unionOuterBounds, rotateElements, selectionFrame, insideFrame,
} from '../src/core/rotate.ts';
import type { DrawElement } from '../src/core/types.ts';

const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) < eps;
const nearBox = (a: Record<string, number>, b: Record<string, number>) => ['x', 'y', 'width', 'height'].every((k) => near(a[k], b[k]));
const rect = (o = {}) => ({ ...sizeFromDrag(createElement('rectangle', 0, 0), 0, 0, 100, 40), ...o });
const line = () => sizeFromDrag(createElement('line', 0, 0), 0, 0, 100, 0);

test('rotatePoint quarter turn', () => {
  const [x, y] = rotatePoint([10, 0], [0, 0], Math.PI / 2);
  assert.ok(near(x, 0) && near(y, 10));
});
test('normalize wraps', () => {
  assert.ok(near(normalizeAngle(-Math.PI / 2), 3 * Math.PI / 2));
  assert.ok(near(normalizeAngle(5 * Math.PI), Math.PI));
  assert.equal(normalizeAngle(NaN), 0);
  assert.equal(normalizeAngle(undefined), 0);
});
test('snap to 15 degrees', () => {
  assert.equal(SNAP_STEP, Math.PI / 12);
  assert.ok(near(snapAngle(0.27), Math.PI / 12));
  assert.equal(snapAngle(2 * Math.PI - 0.01), 0);
});
test('outer bounds of a quarter-turned rectangle', () => {
  assert.ok(nearBox(outerBounds(rect({ angle: Math.PI / 2 })), { x: 30, y: -30, width: 40, height: 100 }));
});
test('outer bounds of a 45° ellipse', () => {
  const el = { ...sizeFromDrag(createElement('ellipse', 0, 0), 0, 0, 100, 40), angle: Math.PI / 4 };
  const b = outerBounds(el);
  const expected = 2 * Math.sqrt((50 ** 2 + 20 ** 2) / 2);
  assert.ok(near(b.width, expected) && near(b.height, expected));
});
test('unrotated outer bounds equal bounds', () => {
  let pen = createElement('freedraw', 5, 5);
  pen = addPoint(addPoint(pen, 20, 30), 40, 10);
  for (const el of [rect(), pen, line()]) assert.deepEqual(outerBounds(el), bounds(el));
});
test('single rotation keeps the centre', () => {
  let els = [rect()];
  const ids = new Set([els[0].id]);
  const c = centerOf(els[0]);
  for (let i = 0; i < 10; i++) els = rotateElements(els, ids, centerOf(els[0]), 0.7);
  const c2 = centerOf(els[0]);
  assert.ok(near(c[0], c2[0]) && near(c[1], c2[1]));
  assert.ok(near(els[0].angle, normalizeAngle(7)));
});
test('group rotation moves centres around the group centre', () => {
  const a = rect(), b = rect({ x: 200 });
  const out = rotateElements([a, b], new Set([a.id, b.id]), [150, 20], Math.PI / 2);
  const [ca, cb] = out.map(centerOf);
  assert.ok(near(ca[0], 150) && near(ca[1], -80), String(ca));
  assert.ok(near(cb[0], 150) && near(cb[1], 120), String(cb));
  assert.ok(out.every((el) => near(el.angle, Math.PI / 2)));
});
test('unselected elements stay the same object', () => {
  const a = rect(), b = rect({ x: 200 });
  const out = rotateElements([a, b], new Set([a.id]), [50, 20], 1);
  assert.equal(out[1], b);
});
test('lines turn by their angle', () => {
  const l = line();
  const [r] = rotateElements([l], new Set([l.id]), [50, 0], Math.PI / 2);
  assert.deepEqual(r.points, l.points);
  assert.ok(near(r.x, l.x) && near(r.y, l.y));
  assert.ok(near(r.angle, Math.PI / 2));
  assert.ok(nearBox(outerBounds(r), { x: 50, y: -50, width: 0, height: 100 }), JSON.stringify(outerBounds(r)));
});
test('odd angles behave', () => {
  assert.ok(nearBox(outerBounds(rect({ angle: 7 * Math.PI })), outerBounds(rect({ angle: Math.PI }))));
  assert.equal(selectionFrame([rect({ angle: undefined })])!.angle, 0);
});
test('selection frame', () => {
  const r = rect({ angle: 1 }), s = rect({ x: 300, angle: 0.5 });
  assert.deepEqual(selectionFrame([r]), { box: bounds(r), angle: 1 });
  const two = selectionFrame([r, s]);
  assert.deepEqual(two, { box: unionOuterBounds([r, s]), angle: 0 });
  assert.equal(selectionFrame([]), null);
  assert.equal(unionOuterBounds([]), null);
});
test('a turned text that grows keeps its turned top-left corner', async () => {
  const { keepTurnedCorner } = await import('../src/core/rotate.ts');
  const before = { ...createElement('text', 10, 20), text: 'ab', width: 100, height: 25, angle: Math.PI / 6 };
  const after = keepTurnedCorner(before, { ...before, width: 150 });
  const corner = (e: DrawElement) => rotatePoint([e.x, e.y], centerOf(e), e.angle);
  const [a, b] = [corner(before), corner(after)];
  assert.ok(near(a[0], b[0]) && near(a[1], b[1]), `${a} ${b}`);
  assert.equal(after.width, 150);
  const flat = { ...before, angle: 0 };
  const grown = { ...flat, width: 150 };
  assert.equal(keepTurnedCorner(flat, grown), grown);
});
test('refitTexts can keep turned corners', async () => {
  const { refitTexts } = await import('../src/core/elements.ts');
  const { keepTurnedCorner } = await import('../src/core/rotate.ts');
  const t = { ...createElement('text', 10, 20), text: 'ab', width: 100, height: 25, angle: Math.PI / 6 };
  const [r] = refitTexts([t], () => 150, keepTurnedCorner)!;
  const corner = (e: DrawElement) => rotatePoint([e.x, e.y], centerOf(e), e.angle);
  assert.ok(near(corner(r)[0], corner(t)[0]) && near(corner(r)[1], corner(t)[1]));
});

test('insideFrame: an upright frame holds its inside and edges, not what is beyond', () => {
  const frame = { box: { x: 10, y: 20, width: 100, height: 40 }, angle: 0 };
  assert.ok(insideFrame(frame, [60, 40]));
  assert.ok(insideFrame(frame, [10, 20]) && insideFrame(frame, [110, 60]));
  assert.ok(!insideFrame(frame, [9, 40]) && !insideFrame(frame, [60, 61]));
});
test('insideFrame follows a turned frame', () => {
  // 100x20 around (50, 10), turned a quarter: it now runs from y = -40 to 60 and x = 40 to 60.
  const frame = { box: { x: 0, y: 0, width: 100, height: 20 }, angle: Math.PI / 2 };
  assert.ok(insideFrame(frame, [50, -35]) && insideFrame(frame, [55, 55]));
  assert.ok(!insideFrame(frame, [5, 10]) && !insideFrame(frame, [95, 10]));
});
test('insideFrame on the frame of a turned selection', () => {
  const r = rect({ angle: Math.PI / 4 });
  const frame = selectionFrame([r]);
  assert.ok(frame);
  assert.ok(insideFrame(frame, centerOf(r)));
  // The unturned corner (0, 0) is outside the turned rectangle.
  assert.ok(!insideFrame(frame, [1, 1]));
});
