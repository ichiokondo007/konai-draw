// When the autosave is due (core/autosaveTimer.ts).
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createAutosaveTimer } from '../src/core/autosaveTimer.ts';

function timed(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let runs = 0;
  return { timer: createAutosaveTimer(() => { runs++; }, 1000, 3000), runs: () => runs, pass: (ms: number) => t.mock.timers.tick(ms) };
}

test('a pause: once, a second after the last change', (t) => {
  const { timer, runs, pass } = timed(t);
  timer.changed();
  pass(500);
  timer.changed();
  pass(999);
  assert.equal(runs(), 0);
  pass(1);
  assert.equal(runs(), 1);
  pass(10000);
  assert.equal(runs(), 1);
});

test('changes without a pause: every three seconds all the same', (t) => {
  const { timer, runs, pass } = timed(t);
  const at: number[] = [];
  for (let ms = 0; ms < 14500; ms += 100) {
    timer.changed();
    const before = runs();
    pass(100);
    if (runs() > before) at.push(ms + 100);
  }
  assert.deepEqual(at, [3000, 6000, 9000, 12000]);
});

test('stopped: not due, neither after a pause nor at the latest; a change after that is', (t) => {
  const { timer, runs, pass } = timed(t);
  timer.changed();
  timer.stop();
  pass(10000);
  assert.equal(runs(), 0);
  timer.changed();
  pass(1000);
  assert.equal(runs(), 1);
});

test('once more: three seconds later, with no change', (t) => {
  const { timer, runs, pass } = timed(t);
  timer.again();
  pass(2999);
  assert.equal(runs(), 0);
  pass(1);
  assert.equal(runs(), 1);
});
