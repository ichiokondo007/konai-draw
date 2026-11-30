import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ELEMENT_TYPES, STYLE_SECTIONS, createElement, isTooSmall } from '../src/core/elements.ts';
import {
  BLUR_MODES, BLUR_STRENGTHS, BLUR_RADIUS, MOSAIC_CELL, DEFAULT_BLUR_STYLE, blurAmount, blurIsClick, createBlur, readBlurStyle, withBlursOver,
} from '../src/core/blur.ts';
import { parse, serialize } from '../src/core/scene.ts';
import { hitTest, eraserHits, topElementAt } from '../src/core/hit.ts';
import { isBindable, bindableAt } from '../src/core/bindings.ts';
import { pickStyle, applyStyleTo, placePasted, makeClipboard, readClipboard } from '../src/core/clipboard.ts';
import { TOOLS, returnsToSelection } from '../src/core/tools.ts';
import type { BlurElement } from '../src/core/types.ts';

const noRandom = (): number => 0;
const blur = (o: Partial<BlurElement> = {}): BlurElement => ({ ...createBlur(100, 100, DEFAULT_BLUR_STYLE, noRandom), width: 100, height: 60, ...o });

test('blur is an element type with only its two style rows', () => {
  assert.ok(ELEMENT_TYPES.includes('blur'));
  assert.deepEqual(STYLE_SECTIONS.blur, ['mode', 'strength']);
  assert.deepEqual([...BLUR_MODES], ['blur', 'mosaic']);
  assert.deepEqual([...BLUR_STRENGTHS], ['weak', 'medium', 'strong']);
});

test('strengths in scene units: blur radius 4/8/16, mosaic cell 6/12/24', () => {
  assert.deepEqual(BLUR_RADIUS, { weak: 4, medium: 8, strong: 16 });
  assert.deepEqual(MOSAIC_CELL, { weak: 6, medium: 12, strong: 24 });
  assert.equal(blurAmount(blur()), 8);
  assert.equal(blurAmount(blur({ strength: 'strong' })), 16);
  assert.equal(blurAmount(blur({ mode: 'mosaic', strength: 'weak' })), 6);
  assert.equal(blurAmount(blur({ mode: 'mosaic' })), 12);
});

test('createElement makes a smooth, medium, opaque blur', () => {
  const el = createElement('blur', 10, 20, { opacity: 40 }, noRandom);
  assert.equal(el.type, 'blur');
  assert.equal(el.mode, 'blur');
  assert.equal(el.strength, 'medium');
  assert.equal(el.opacity, 100);
  assert.deepEqual([el.x, el.y, el.width, el.height, el.angle], [10, 20, 0, 0, 0]);
});

test('createBlur takes the next blur style', () => {
  const el = createBlur(5, 6, { mode: 'mosaic', strength: 'strong' }, noRandom);
  assert.equal(el.mode, 'mosaic');
  assert.equal(el.strength, 'strong');
  assert.equal(el.opacity, 100);
  assert.deepEqual(DEFAULT_BLUR_STYLE, { mode: 'blur', strength: 'medium' });
});

test('a click (under 3 screen pixels both ways) makes no blur; zoom counts', () => {
  assert.ok(blurIsClick(blur({ width: 2, height: 2 }), 1));
  assert.ok(!blurIsClick(blur({ width: 2, height: 2 }), 2));
  assert.ok(blurIsClick(blur({ width: 5, height: 5 }), 0.5));
  assert.ok(!blurIsClick(blur({ width: 40, height: 1 }), 1));
  assert.ok(!isTooSmall(blur()));
});

test('readBlurStyle checks every field, falling back field by field', () => {
  assert.deepEqual(readBlurStyle(undefined), DEFAULT_BLUR_STYLE);
  assert.deepEqual(readBlurStyle('x'), DEFAULT_BLUR_STYLE);
  assert.deepEqual(readBlurStyle({ mode: 'mosaic', strength: 'weak' }), { mode: 'mosaic', strength: 'weak' });
  assert.deepEqual(readBlurStyle({ mode: 'pixel', strength: 'weak' }), { mode: 'blur', strength: 'weak' });
  assert.deepEqual(readBlurStyle({ mode: 'mosaic', strength: 3 }), { mode: 'mosaic', strength: 'medium' });
  assert.deepEqual(readBlurStyle({ strength: 'huge' }, { mode: 'mosaic', strength: 'strong' }), { mode: 'mosaic', strength: 'strong' });
  // Only the two fields, whatever else is there.
  assert.deepEqual(Object.keys(readBlurStyle({ mode: 'mosaic', opacity: 50 })).sort(), ['mode', 'strength']);
});

test('parse keeps a blur, puts unknown mode and strength back to the defaults and opacity to 100', () => {
  const el = blur({ mode: 'mosaic', strength: 'strong', angle: 0.3 });
  const r = parse(serialize([el], {}));
  assert.ok(r.ok);
  assert.deepEqual(r.elements[0], el);
  const bad = parse(JSON.stringify({ type: 'konai-draw', version: 2, elements: [{ ...el, mode: 'swirl', strength: 9, opacity: 30 }] }));
  assert.ok(bad.ok);
  const got = bad.elements[0];
  assert.equal(got.type, 'blur');
  if (got.type !== 'blur') return;
  assert.equal(got.mode, 'blur');
  assert.equal(got.strength, 'medium');
  assert.equal(got.opacity, 100);
  const missing = parse(JSON.stringify({ type: 'konai-draw', version: 2, elements: [{ id: 'b', type: 'blur', x: 1, y: 2, width: 30, height: 20 }] }));
  assert.ok(missing.ok);
  assert.deepEqual(missing.elements.map((e) => e.type === 'blur' && [e.mode, e.strength, e.opacity]), [['blur', 'medium', 100]]);
});

test('a blur is hit anywhere inside, by the pointer and the eraser', () => {
  const el = blur();
  assert.ok(hitTest(el, 150, 130));
  assert.ok(eraserHits(el, 150, 130));
  assert.ok(!hitTest(el, 300, 300));
  const turned = blur({ angle: Math.PI / 2 }); // 60 wide, 100 tall on screen, round (150, 130)
  assert.ok(hitTest(turned, 150, 170));
  assert.ok(!hitTest(turned, 105, 130));
  assert.equal(topElementAt([createElement('rectangle', 0, 0), el], 150, 130), el);
});

test('a blur is never something a line connects to', () => {
  const el = blur();
  assert.equal(isBindable(el), false);
  assert.equal(bindableAt([el], [150, 130], 10), null);
});

test('style copy carries the blur fields between blurs only', () => {
  const a = blur({ mode: 'mosaic', strength: 'weak' });
  assert.deepEqual(pickStyle(a), { mode: 'mosaic', strength: 'weak' });
  const b = applyStyleTo(blur(), pickStyle(a));
  assert.deepEqual([b.mode, b.strength, b.opacity], ['mosaic', 'weak', 100]);
  // A shape's style never makes a blur see-through, and a blur's style never gives a shape blur fields.
  const rect = createElement('rectangle', 0, 0, { opacity: 30 }, noRandom);
  assert.equal(applyStyleTo(blur(), pickStyle(rect)).opacity, 100);
  assert.equal('mode' in applyStyleTo(rect, pickStyle(a)), false);
});

test('a blur copies and pastes like any element', () => {
  const el = blur({ mode: 'mosaic', id: 'blur-1' });
  const back = readClipboard(makeClipboard([el], {}));
  assert.ok(back);
  assert.deepEqual(back.elements, [el]);
  const [p] = placePasted(back.elements, [0, 0], noRandom, 0);
  assert.equal(p.type, 'blur');
  assert.notEqual(p.id, el.id);
});

test('the blur tool sits between the note and the eraser and hands back to the selection', () => {
  assert.ok(TOOLS.indexOf('blur') === TOOLS.indexOf('note') + 1 && TOOLS.indexOf('eraser') === TOOLS.indexOf('blur') + 1);
  assert.equal(returnsToSelection('blur', false), true);
  assert.equal(returnsToSelection('blur', true), false);
});

test('a selection PNG draws the selection plus the blurs over it, in the drawing order', () => {
  const pic = { ...createElement('rectangle', 0, 0, {}, noRandom), id: 'pic', width: 200, height: 100 };
  const other = { ...createElement('rectangle', 0, 0, {}, noRandom), id: 'other', width: 50, height: 50 };
  const under = blur({ id: 'under', x: 10, y: 10 });
  const over = blur({ id: 'over', x: 150, y: 50 });
  const away = blur({ id: 'away', x: 400, y: 400 });
  const chosen = blur({ id: 'chosen', x: 20, y: 20 });
  const box = { x: 0, y: 0, width: 200, height: 100 };
  const ids = (els: readonly { id: string }[]) => els.map((e) => e.id);
  // Under the selection, nowhere near it, or not a blur: left out. Over it, even sticking out: kept, in order.
  assert.deepEqual(ids(withBlursOver([under, pic, other, over, away], new Set(['pic']), box)), ['pic', 'over']);
  // A selected blur stays whatever it lies on; an unselected blur after it alone does not count as over the selection.
  assert.deepEqual(ids(withBlursOver([pic, chosen, over], new Set(['chosen']), box)), ['chosen', 'over']);
  // Over only one of several selected elements is enough.
  assert.deepEqual(ids(withBlursOver([other, under, pic], new Set(['other', 'pic']), box)), ['other', 'under', 'pic']);
  // A turned blur counts by its turned box; touching the edge is not overlapping.
  const edge = blur({ id: 'edge', x: 200, y: 0, width: 40, height: 40 });
  assert.deepEqual(ids(withBlursOver([pic, edge], new Set(['pic']), box)), ['pic']);
  assert.deepEqual(ids(withBlursOver([pic, { ...edge, angle: Math.PI / 4 }], new Set(['pic']), box)), ['pic', 'edge']);
  assert.deepEqual(withBlursOver([pic], new Set(), box), []);
});
