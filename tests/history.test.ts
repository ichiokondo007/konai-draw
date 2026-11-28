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
