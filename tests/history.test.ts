import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHistory } from '../src/core/history.ts';

test('undo and redo walk the stack', () => {
  const h = createHistory<{ id: string }>([]); h.commit([{ id: 'a' }]); h.commit([{ id: 'a' }, { id: 'b' }]);
  assert.equal(h.undo().length, 1); assert.equal(h.undo().length, 0); assert.equal(h.redo().length, 1);
  assert.equal(h.current().length, 1);
});
test('undo with no history is a no-op', () => {
  const h = createHistory([{ id: 'a' }]); assert.equal(h.canUndo(), false); assert.equal(h.undo().length, 1); assert.equal(h.redo().length, 1);
});
test('commit clears redo and ignores identical states', () => {
  const h = createHistory<{ id: string }>([]); h.commit([{ id: 'a' }]); h.undo(); h.commit([{ id: 'b' }]);
  assert.equal(h.canRedo(), false); h.commit([{ id: 'b' }]); h.undo(); assert.equal(h.canUndo(), false);
});
test('limit drops the oldest entries', () => {
  const h = createHistory<{ id: number }>([], 3); for (let i = 1; i <= 5; i++) h.commit([{ id: i }]);
  let n = 0; while (h.canUndo()) { h.undo(); n++; } assert.equal(n, 3);
});
test('reset forgets everything', () => {
  const h = createHistory<{ id: string }>([]); h.commit([{ id: 'a' }]); h.reset([{ id: 'z' }]);
  assert.equal(h.canUndo(), false); assert.equal(h.canRedo(), false); assert.equal(h.current()[0].id, 'z');
});
test('later mutation of a committed array does not change history', () => {
  const h = createHistory<{ id: string; x: number }>([]); const arr = [{ id: 'a', x: 1 }]; h.commit(arr); arr[0].x = 99;
  assert.equal(h.current()[0].x, 1);
});
test('amend replaces the present without adding an undo step', () => {
  const h = createHistory([{ id: 'a', w: 1 }]);
  h.commit([{ id: 'a', w: 2 }]);
  h.amend([{ id: 'a', w: 3 }]);
  assert.deepEqual(h.current(), [{ id: 'a', w: 3 }]);
  assert.deepEqual(h.undo(), [{ id: 'a', w: 1 }]);
  assert.equal(h.canUndo(), false);
  assert.deepEqual(h.redo(), [{ id: 'a', w: 3 }]);
});

// ---- leftovers (2026-12-22): what goes with a step (a drawing's kinds) comes back with it ----
test('a step may carry something beside the elements: undo and redo bring it back with them', () => {
  const h = createHistory<{ id: string }, string[]>([], 200, []);
  assert.deepEqual(h.meta(), []);
  h.commit([{ id: 'a' }], ['er']);
  h.commit([{ id: 'a' }, { id: 'b' }], ['er', 'wireframe']);
  assert.deepEqual(h.meta(), ['er', 'wireframe']);
  h.undo();
  assert.deepEqual(h.meta(), ['er']);
  h.undo();
  assert.deepEqual(h.meta(), []);
  h.redo(); h.redo();
  assert.deepEqual(h.meta(), ['er', 'wireframe']);
  // The same elements with something else beside them: no new step, the present one is told anew.
  h.commit([{ id: 'a' }, { id: 'b' }], ['er']);
  assert.deepEqual(h.meta(), ['er']);
  h.undo();
  assert.deepEqual(h.meta(), ['er']);
  // amend keeps what goes with the step unless told; reset starts anew.
  h.amend([{ id: 'a2' }]);
  assert.deepEqual(h.meta(), ['er']);
  h.reset([{ id: 'z' }], ['json']);
  assert.deepEqual([h.meta(), h.canUndo()], [['json'], false]);
  // A history that carries nothing works as before.
  const plain = createHistory<{ id: string }>([]);
  plain.commit([{ id: 'a' }]);
  assert.equal(plain.meta(), undefined);
});
