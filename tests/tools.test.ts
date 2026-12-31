import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS, SHAPE_TOOLS, elementTypeOf, isTool, isShapeTool, returnsToSelection, readToolLocked, readLastShape } from '../src/core/tools.ts';

test('the toolbar picks the hand tool as well as the drawing tools', () => {
  assert.deepEqual([...TOOLS], ['selection', 'hand', 'rectangle', 'diamond', 'circle', 'ellipse', 'triangle', 'blockArrow', 'freeshape', 'brace', 'arrow', 'line', 'freedraw', 'highlight', 'text', 'note', 'blur', 'eraser', 'fill', 'effect']);
  for (const tool of TOOLS) assert.ok(isTool(tool), tool);
  for (const v of ['image', 'lock', '', undefined, null, 1]) assert.ok(!isTool(v), String(v));
});

test('without the lock shapes, lines, arrows, texts and notes hand back to the selection tool', () => {
  for (const kind of ['rectangle', 'diamond', 'ellipse', 'blockArrow', 'freeshape', 'arrow', 'line', 'text', 'note']) assert.equal(returnsToSelection(kind, false), true, kind);
});

test('the fill tool stays picked after a fill, locked or not (several places are often filled in a row)', () => {
  assert.equal(returnsToSelection('fill', false), false);
  assert.equal(returnsToSelection('fill', true), false);
});

test('with the lock on nothing hands back', () => {
  for (const kind of ['rectangle', 'diamond', 'ellipse', 'freeshape', 'arrow', 'line', 'text', 'note', 'freedraw']) assert.equal(returnsToSelection(kind, true), false, kind);
});

test('the pen and the highlighter keep drawing, lock or not', () => {
  assert.equal(returnsToSelection('freedraw', false), false);
  assert.equal(returnsToSelection('highlight', false), false);
  assert.equal(returnsToSelection('highlight', true), false);
});

test('the saved lock is on only when the preferences say true', () => {
  assert.equal(readToolLocked({ toolLocked: true }), true);
  for (const bad of [{}, { toolLocked: false }, { toolLocked: 'true' }, { toolLocked: 1 }, { toolLocked: null }, { toolLocked: {} }]) {
    assert.equal(readToolLocked(bad), false, JSON.stringify(bad));
  }
});

test('the shapes button holds the three shapes, the circle, the triangle, the block arrow, the freeshape and the brace', () => {
  assert.deepEqual([...SHAPE_TOOLS], ['rectangle', 'diamond', 'circle', 'ellipse', 'triangle', 'blockArrow', 'freeshape', 'brace']);
  // The triangle is a rectangle drawn as one and the circle an ellipse; every other tool makes its own kind.
  assert.deepEqual(['triangle', 'circle', 'rectangle', 'arrow'].map(elementTypeOf), ['rectangle', 'ellipse', 'rectangle', 'arrow']);
  for (const tool of SHAPE_TOOLS) assert.ok(isShapeTool(tool) && isTool(tool), tool);
  for (const v of ['arrow', 'selection', 'note', '', undefined, null, 1]) assert.ok(!isShapeTool(v), String(v));
});

test('the saved last shape is read back, anything else is the rectangle', () => {
  for (const shape of SHAPE_TOOLS) assert.equal(readLastShape({ lastShape: shape }), shape);
  for (const bad of [{}, { lastShape: 'arrow' }, { lastShape: 'Rectangle' }, { lastShape: 1 }, { lastShape: null }, { lastShape: ['ellipse'] }]) {
    assert.equal(readLastShape(bad), 'rectangle', JSON.stringify(bad));
  }
});
