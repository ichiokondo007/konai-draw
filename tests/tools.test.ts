import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS, isTool, returnsToSelection, readToolLocked } from '../src/core/tools.ts';

test('the toolbar picks the hand tool as well as the drawing tools', () => {
  assert.deepEqual([...TOOLS], ['selection', 'hand', 'rectangle', 'diamond', 'ellipse', 'arrow', 'line', 'freedraw', 'text', 'eraser']);
  for (const tool of TOOLS) assert.ok(isTool(tool), tool);
  for (const v of ['image', 'lock', '', undefined, null, 1]) assert.ok(!isTool(v), String(v));
});

test('without the lock shapes, lines, arrows and texts hand back to the selection tool', () => {
  for (const kind of ['rectangle', 'diamond', 'ellipse', 'arrow', 'line', 'text']) assert.equal(returnsToSelection(kind, false), true, kind);
});

test('with the lock on nothing hands back', () => {
  for (const kind of ['rectangle', 'diamond', 'ellipse', 'arrow', 'line', 'text', 'freedraw']) assert.equal(returnsToSelection(kind, true), false, kind);
});

test('the pen keeps drawing, lock or not', () => {
  assert.equal(returnsToSelection('freedraw', false), false);
});

test('the saved lock is on only when the preferences say true', () => {
  assert.equal(readToolLocked({ toolLocked: true }), true);
  for (const bad of [{}, { toolLocked: false }, { toolLocked: 'true' }, { toolLocked: 1 }, { toolLocked: null }, { toolLocked: {} }]) {
    assert.equal(readToolLocked(bad), false, JSON.stringify(bad));
  }
});
