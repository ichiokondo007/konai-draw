import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, sizeFromDrag, squareFromDrag, isTooSmall, bounds, placeText, addPoint, measureText, refitTexts, DEFAULT_STYLE } from '../src/core/elements.ts';
import type { StylePatch } from '../src/core/types.ts';

test('createElement applies default style', () => {
  const el = createElement('rectangle', 10, 20);
  assert.equal(el.strokeColor, '#1e1e1e'); assert.equal(el.backgroundColor, 'transparent');
  assert.equal(el.fillStyle, 'solid'); assert.equal(el.strokeWidth, 2);
  assert.equal(el.roughness, 1); assert.equal(el.opacity, 100); assert.ok(el.seed > 0);
  assert.equal(el.rounded, true); assert.equal(el.strokeStyle, 'solid');
  assert.ok(Object.isFrozen(DEFAULT_STYLE));
});
test('sizeFromDrag normalizes reverse drag', () => {
  const el = sizeFromDrag(createElement('ellipse', 0, 0), 100, 100, 40, 70);
  assert.deepEqual([el.x, el.y, el.width, el.height], [40, 70, 60, 30]);
});
test('squareFromDrag is as wide as high whichever way it is dragged, from where the drag began', () => {
  const box = (x1: number, y1: number) => { const { type, x, y, width, height } = squareFromDrag(createElement('ellipse', 100, 100), 100, 100, x1, y1); return [type, x, y, width, height]; };
  assert.deepEqual(box(160, 130), ['ellipse', 100, 100, 60, 60]);
  assert.deepEqual(box(70, 160), ['ellipse', 40, 100, 60, 60]);
  assert.deepEqual(box(40, 70), ['ellipse', 40, 40, 60, 60]);
  assert.deepEqual(box(130, 40), ['ellipse', 100, 40, 60, 60]);
  assert.deepEqual(box(160, 100), ['ellipse', 100, 100, 60, 60]);
  assert.ok(isTooSmall(squareFromDrag(createElement('ellipse', 100, 100), 100, 100, 100, 100)));
});

test('sizeFromDrag keeps direction for arrows', () => {
  const el = sizeFromDrag(createElement('arrow', 0, 0), 100, 100, 40, 70);
  assert.deepEqual(el.points, [[0, 0], [-60, -30]]); assert.deepEqual([el.x, el.y], [100, 100]);
  assert.equal(el.endArrowhead, 'arrow');
});
test('isTooSmall rejects 2px shapes and empty text', () => {
  assert.ok(isTooSmall(sizeFromDrag(createElement('rectangle', 0, 0), 0, 0, 2, 2)));
  assert.ok(!isTooSmall(sizeFromDrag(createElement('rectangle', 0, 0), 0, 0, 50, 2)));
  assert.ok(isTooSmall(createElement('text', 0, 0)));
  assert.ok(isTooSmall(sizeFromDrag(createElement('line', 0, 0), 0, 0, 1, 1)));
  assert.ok(isTooSmall(createElement('freedraw', 0, 0)));
});
test('bounds of a reverse arrow', () => {
  const el = sizeFromDrag(createElement('arrow', 0, 0), 100, 100, 40, 70);
  assert.deepEqual(bounds(el), { x: 40, y: 70, width: 60, height: 30 });
});
test('placeText centres the line on the click', () => {
  assert.deepEqual(placeText(700, 650, 20), { x: 700, y: 637.5 });
});
test('style argument overrides defaults and seeds differ', () => {
  const a = createElement('rectangle', 0, 0, { fillStyle: 'hachure' }); const b = createElement('rectangle', 0, 0);
  assert.equal(a.fillStyle, 'hachure'); assert.notEqual(a.id, b.id);
});
test('addPoint extends a freedraw stroke', () => {
  let el = createElement('freedraw', 10, 10);
  el = addPoint(el, 30, 5); el = addPoint(el, 20, 40);
  assert.deepEqual(el.points, [[0, 0], [20, -5], [10, 30]]);
  assert.deepEqual(bounds(el), { x: 10, y: 5, width: 20, height: 35 });
  assert.ok(!isTooSmall(el));
});
test('measureText uses the widest line and 1.25 line height', () => {
  const el = { ...createElement('text', 0, 0), text: 'ab\nabcd' };
  assert.deepEqual(measureText(el, (t, fs) => t.length * fs / 2), { width: 40, height: 50 });
});
test('text elements start in the default font, shapes have none', () => {
  assert.equal(createElement('text', 0, 0).fontFamily, 'konai-font');
  assert.equal((createElement('rectangle', 0, 0) as StylePatch).fontFamily, undefined);
});
test('measureText passes the font to the measure function', () => {
  const seen: unknown[] = [];
  measureText({ ...createElement('text', 0, 0), text: 'あ\nb', fontFamily: 'yomogi' }, (line, size, font) => { seen.push([line, size, font]); return 10; });
  assert.deepEqual(seen, [['あ', 20, 'yomogi'], ['b', 20, 'yomogi']]);
});
test('refitTexts re-measures texts and reports no change as null', () => {
  const t = { ...createElement('text', 0, 0), text: 'ab', width: 5, height: 25 };
  const r = { ...createElement('rectangle', 0, 0), width: 9, height: 9 };
  const measure = (line: string) => line.length * 10;
  const out = refitTexts([r, t], measure)!;
  assert.equal(out[0], r);
  assert.deepEqual([out[1].width, out[1].height], [20, 25]);
  assert.equal(refitTexts(out, measure), null);
  assert.equal(refitTexts([{ ...t, width: 20.3 }], measure), null);
});
