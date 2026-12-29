import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WINDOW_STEP, besideWindow } from '../src/main/windowPlace.ts';

const AREA = { x: 0, y: 0, width: 1920, height: 1200 };

test('a new window: a step right of and below the one before, the same size', () => {
  assert.deepEqual(besideWindow({ x: 100, y: 80, width: 1280, height: 800 }, AREA), { x: 100 + WINDOW_STEP, y: 80 + WINDOW_STEP, width: 1280, height: 800 });
});

test('a new window that would reach over an edge starts again at the left, or the top', () => {
  assert.deepEqual(besideWindow({ x: 630, y: 80, width: 1280, height: 800 }, AREA), { x: 0, y: 80 + WINDOW_STEP, width: 1280, height: 800 });
  assert.deepEqual(besideWindow({ x: 100, y: 390, width: 1280, height: 800 }, AREA), { x: 100 + WINDOW_STEP, y: 0, width: 1280, height: 800 });
  // (A second screen, to the right of the first: its own edges.)
  assert.deepEqual(besideWindow({ x: 2600, y: 500, width: 1280, height: 800 }, { x: 1920, y: 0, width: 1920, height: 1080 }), { x: 1920, y: 0, width: 1280, height: 800 });
});

test('a new window is never put right on top of a window that is open', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1080 };
  const a = { x: 100, y: 100, width: 800, height: 600 }, b = { x: 132, y: 132, width: 800, height: 600 };
  // (Beside a, where b is: a step further.)
  assert.deepEqual(besideWindow(a, area, [a, b]), { x: 164, y: 164, width: 800, height: 600 });
  const c = besideWindow(a, area, [a, b, { x: 164, y: 164, width: 800, height: 600 }]);
  assert.deepEqual([c.x, c.y], [196, 196]);
  // (Nothing in the way: as ever.)
  assert.deepEqual(besideWindow(b, area, [a, b]), { x: 164, y: 164, width: 800, height: 600 });
  // (Windows of another size at the same corner hide it too.)
  assert.deepEqual(besideWindow(a, area, [{ x: 132, y: 132, width: 400, height: 300 }]), { x: 164, y: 164, width: 800, height: 600 });
});
