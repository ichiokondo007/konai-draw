import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toScene, toScreen, zoomAt, pan, MIN_ZOOM, MAX_ZOOM, ZOOM_STEP } from '../src/core/view.js';

test('screen and scene conversions round-trip', () => {
  const v = { zoom: 2.5, scrollX: -40, scrollY: 13 }; const [sx, sy] = toScreen(v, 123, 456);
  const [x, y] = toScene(v, sx, sy); assert.ok(Math.abs(x - 123) < 1e-9 && Math.abs(y - 456) < 1e-9);
  assert.deepEqual(toScreen(v, 0, 0), [-100, 32.5]);
});
test('zoomAt keeps the point under the cursor and clamps', () => {
  const v = zoomAt({ zoom: 1, scrollX: 0, scrollY: 0 }, 2, 300, 200);
  assert.deepEqual(toScene(v, 300, 200), [300, 200]);
  assert.equal(zoomAt(v, 99, 0, 0).zoom, 30); assert.equal(zoomAt(v, 0.001, 0, 0).zoom, 0.1);
  assert.deepEqual([MIN_ZOOM, MAX_ZOOM, ZOOM_STEP], [0.1, 30, 0.1]);
});
test('pan moves by screen pixels', () => {
  const v = pan({ zoom: 2, scrollX: 0, scrollY: 0 }, 100, -50);
  assert.deepEqual(toScreen(v, 0, 0), [100, -50]);
});
