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
