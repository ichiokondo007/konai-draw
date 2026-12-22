import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cubicAt, cubicFromSamples, curveFromPath, curvePath, flattenCurve, readHandles, scaledHandles, smoothHandles, splitStretch, stretch, turnedHandles, withHandleMoved, withoutPoint } from '../src/core/bezier.ts';
import type { CurveHandle, Point } from '../src/core/types.ts';

const near = (a: Point, b: Point, eps = 1e-6) => Math.abs(a[0] - b[0]) < eps && Math.abs(a[1] - b[1]) < eps;

test('handles from a file: as many as the points, null or four finite numbers; anything else is none', () => {
  assert.deepEqual(readHandles([null, [1, 2, 3, 4]], 2), [null, [1, 2, 3, 4]]);
  assert.equal(readHandles([null], 2), undefined);
  assert.equal(readHandles([null, [1, 2, 3]], 2), undefined);
  assert.equal(readHandles([null, [1, 2, 3, Infinity]], 2), undefined);
  assert.equal(readHandles([null, 'x'], 2), undefined);
  assert.equal(readHandles(undefined, 2), undefined);
});

test('a stretch without handles is straight: its path a line, its flattened way its ends', () => {
  const pts: Point[] = [[0, 0], [100, 0], [100, 50]];
  assert.equal(curvePath(pts, undefined, false), 'M 0 0 L 100 0 L 100 50');
  assert.deepEqual(flattenCurve(pts, undefined, false), pts);
  assert.equal(curvePath(pts, undefined, true), 'M 0 0 L 100 0 L 100 50 L 0 0 Z');
  assert.deepEqual(flattenCurve(pts, undefined, true), pts);
});

test('a stretch with handles is a cubic through their tips; flattened it starts and ends on the points', () => {
  const pts: Point[] = [[0, 0], [100, 0]];
  const hs: (CurveHandle | null)[] = [[0, 0, 0, 40], [0, 40, 0, 0]];
  assert.equal(curvePath(pts, hs, false, 10, 5), 'M 10 5 C 10 45 110 45 110 5');
  const flat = flattenCurve(pts, hs, false, 8);
  assert.equal(flat.length, 9);
  assert.ok(near(flat[0], [0, 0]) && near(flat[8], [100, 0]) && near(flat[4], [50, 30]), JSON.stringify(flat));
});

test('smooth handles: in line through each middle point, a third of the way to each neighbour; an open curve\'s ends have none', () => {
  const hs = smoothHandles([[0, 0], [90, 0], [90, 120]], false);
  assert.equal(hs[0], null);
  assert.equal(hs[2], null);
  const h = hs[1];
  assert.ok(h);
  // The way from the first to the last is (90, 120) / 150 = (0.6, 0.8); 30 back, 40 on.
  assert.ok(near([h[0], h[1]], [-18, -24]) && near([h[2], h[3]], [24, 32]), JSON.stringify(h));
  const ring = smoothHandles([[0, 0], [100, 0], [100, 100], [0, 100]], true);
  assert.ok(ring.every((x) => x !== null));
});

test('a point put in on a curved stretch keeps the shape: the same points lie on the curve before and after', () => {
  const pts: Point[] = [[0, 0], [100, 0]];
  const hs: (CurveHandle | null)[] = [[0, 0, 20, 60], [-30, 50, 0, 0]];
  const before = stretch(pts, hs, 0);
  const cut = splitStretch(pts, hs, 0, 0.4);
  assert.equal(cut.points.length, 3);
  assert.ok(near(cut.points[1], cubicAt(before, 0.4)));
  // A point of each half is where the whole curve had it.
  assert.ok(near(cubicAt(stretch(cut.points, cut.handles, 0), 0.5), cubicAt(before, 0.2)));
  assert.ok(near(cubicAt(stretch(cut.points, cut.handles, 1), 0.5), cubicAt(before, 0.7)));
});

test('a point put in on a straight stretch is smooth along it; taking a point away leaves the others', () => {
  const cut = splitStretch([[0, 0], [90, 0]], undefined, 0, 0.5);
  assert.deepEqual(cut.points, [[0, 0], [45, 0], [90, 0]]);
  assert.deepEqual(cut.handles, [null, [-15, 0, 15, 0], null]);
  // Still drawn as a straight line.
  assert.ok(flattenCurve(cut.points, cut.handles, false).every((p) => Math.abs(p[1]) < 1e-9));
  const less = withoutPoint(cut.points, cut.handles, 1);
  assert.deepEqual(less, { points: [[0, 0], [90, 0]], handles: [null, null] });
});

test('a handle moved: the other side turns to stay in line and keeps its length; held apart (a corner) it stays', () => {
  const hs: (CurveHandle | null)[] = [null, [-30, 0, 60, 0], null];
  const smooth = withHandleMoved(hs, 1, 'out', [0, 50], true)[1];
  assert.ok(smooth && near([smooth[0], smooth[1]], [0, -30]) && near([smooth[2], smooth[3]], [0, 50]), JSON.stringify(smooth));
  const corner = withHandleMoved(hs, 1, 'in', [0, -20], false)[1];
  assert.deepEqual(corner, [0, -20, 60, 0]);
  // A point with no handles gets the one pulled out.
  assert.deepEqual(withHandleMoved(hs, 0, 'out', [10, 10], true)[0], [0, 0, 10, 10]);
});

test('handles are scaled and turned with their points', () => {
  assert.deepEqual(scaledHandles([null, [1, 2, 3, 4]], 2, 3), [null, [2, 6, 6, 12]]);
  const t = turnedHandles([[10, 0, 0, 10]], Math.PI / 2)[0];
  assert.ok(t && near([t[0], t[1]], [0, 10]) && near([t[2], t[3]], [-10, 0]));
});

test('a cubic\'s handle tips are found again from points cut evenly along it', () => {
  const c: [Point, Point, Point, Point] = [[0, 0], [80, 0], [20, 100], [100, 100]];
  const samples = Array.from({ length: 25 }, (_, i) => cubicAt(c, i / 24));
  const got = cubicFromSamples(samples);
  assert.ok(got && near(got[0], [80, 0], 1e-6) && near(got[1], [20, 100], 1e-6), JSON.stringify(got));
});

test('a closed path of M, L, C, Q and Z read as points and handles; another command is refused', () => {
  const got = curveFromPath('M 0 0 L 100 0 C 150 0 150 100 100 100 Q 50 130 0 100 Z');
  assert.ok(got);
  assert.deepEqual(got.points, [[0, 0], [100, 0], [100, 100], [0, 100]]);
  assert.deepEqual(got.handles[0], null);
  assert.deepEqual(got.handles[1], [0, 0, 50, 0]);
  const last = got.handles[3];
  assert.ok(last && near([last[0], last[1]], [100 / 3, 20]));
  // An end on the start again is the start, with the handle the curve came in by.
  const ring = curveFromPath('M 0 0 C 10 -20 90 -20 100 0 L 100 50 C 60 70 30 70 0 0 Z');
  assert.ok(ring && ring.points.length === 3 && ring.handles[0]?.[0] === 30 && ring.handles[0]?.[1] === 70 && ring.handles[0]?.[2] === 10);
  assert.equal(curveFromPath('M 0 0 A 5 5 0 1 0 10 0 Z'), null);
});
