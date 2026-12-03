import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canDropStroke, createElement, DEFAULT_STYLE } from '../src/core/elements.ts';
import { applyStyleTo } from '../src/core/clipboard.ts';

const noRandom = () => 0.5;

test('only shapes with a background may have no line', () => {
  for (const t of ['rectangle', 'diamond', 'ellipse', 'blockArrow', 'freeshape'] as const) assert.equal(canDropStroke(t), true, t);
  for (const t of ['line', 'arrow', 'freedraw', 'highlight', 'text', 'note', 'image', 'blur'] as const) assert.equal(canDropStroke(t), false, t);
});

test('a shape takes なし for its line; an arrow, a line, a pen and a text drawn with it get the default line', () => {
  const none = { strokeColor: 'transparent' };
  assert.equal(createElement('rectangle', 0, 0, none, noRandom).strokeColor, 'transparent');
  assert.equal(createElement('freeshape', 0, 0, none, noRandom).strokeColor, 'transparent');
  for (const t of ['arrow', 'line', 'freedraw', 'text'] as const) assert.equal(createElement(t, 0, 0, none, noRandom).strokeColor, DEFAULT_STYLE.strokeColor, t);
});

test('なし pasted or picked reaches shapes only', () => {
  const arrow = createElement('arrow', 0, 0, { strokeColor: '#e03131' }, noRandom);
  assert.equal(applyStyleTo(arrow, { strokeColor: 'transparent' }), arrow);
  assert.equal(applyStyleTo(arrow, { strokeColor: 'transparent', strokeWidth: 4 }).strokeColor, '#e03131');
  const rect = createElement('rectangle', 0, 0, {}, noRandom);
  assert.equal(applyStyleTo(rect, { strokeColor: 'transparent' }).strokeColor, 'transparent');
});

test('the style a kind is drawn with: なし becomes the default line for anything but a shape', async () => {
  const { styleFor } = await import('../src/core/elements.ts');
  const next = { ...DEFAULT_STYLE, strokeColor: 'transparent' };
  assert.equal(styleFor('text', next).strokeColor, DEFAULT_STYLE.strokeColor);
  assert.equal(styleFor('arrow', next).strokeColor, DEFAULT_STYLE.strokeColor);
  assert.equal(styleFor('rectangle', next), next);
  const red = { ...DEFAULT_STYLE, strokeColor: '#e03131' };
  assert.equal(styleFor('text', red), red);
});
