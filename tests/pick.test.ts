import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, createImageElement, sizeFromDrag } from '../src/core/elements.ts';
import { topElementAt } from '../src/core/hit.ts';
import { pickAt } from '../src/core/pick.ts';
import { updateBoundArrows } from '../src/core/bindings.ts';
import type { DrawElement } from '../src/core/types.ts';

/** Ten px a character, whatever the font: a label's box can be worked out by hand. */
const measure = (text: string, size: number) => text.length * size / 2;
const box = (id: string, x: number, y: number, o = {}): DrawElement => ({ ...sizeFromDrag(createElement('rectangle', 0, 0), x, y, x + 160, y + 80), id, ...o });
/** a (300,250) → b (600,250), the arrow joined to both and drawn after them, its ends where the app puts them. */
const joined = (aStyle = {}, bStyle = {}) => {
  const a = box('a', 300, 250, aStyle), b = box('b', 600, 250, bStyle);
  const arrow = { ...sizeFromDrag(createElement('arrow', 0, 0), 464, 290, 596, 290), id: 'ab', startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' } };
  return updateBoundArrows([a, b, arrow]);
};
const idAt = (els: readonly DrawElement[], x: number, y: number) => pickAt(els, x, y, 6, measure)?.id ?? null;

test('the side of a box where a joined arrow meets it picks the box, not the arrow', () => {
  const els = joined();
  const arrow = els[2];
  assert.ok(arrow.type === 'arrow' && Math.abs(arrow.x - 464) < 0.01, 'the end stops 4 px short of the side');
  // What the press used to take: the arrow, drawn above the box and within reach of its end.
  assert.equal(topElementAt(els, 460, 290)?.id, 'ab');
  assert.equal(idAt(els, 460, 290), 'a');
  assert.equal(idAt(els, 600, 290), 'b');
  // A little inside and outside the side, still on it.
  assert.equal(idAt(els, 456, 292), 'a');
  assert.equal(idAt(els, 465, 288), 'a');
});

test('the arrow is still picked along its line, away from the sides it is joined to', () => {
  const els = joined();
  assert.equal(idAt(els, 530, 290), 'ab');
  assert.equal(idAt(els, 470, 290), 'ab');
  assert.equal(idAt(els, 590, 293), 'ab');
});

test('a filled box too is picked on the side where the arrow meets it; inside it as before', () => {
  const els = joined({ backgroundColor: '#ffc9c9' });
  assert.equal(idAt(els, 460, 290), 'a');
  assert.equal(idAt(els, 380, 290), 'a');
});

test('an end fixed on a point inside a filled box is the line\'s, not the box\'s side', () => {
  const a = box('a', 300, 250, { backgroundColor: '#ffc9c9' });
  // The end is in the middle of the box (an anchor): 80 px from every side.
  const arrow = { ...sizeFromDrag(createElement('arrow', 0, 0), 380, 290, 700, 290), id: 'ab', startBinding: { elementId: 'a', anchor: [0.5, 0.5] } };
  assert.equal(idAt([a, arrow as DrawElement], 382, 290), 'ab');
});

test('an arrow that is not joined keeps the press at its end, even on a box\'s side', () => {
  const a = box('a', 300, 250);
  const arrow = { ...sizeFromDrag(createElement('arrow', 0, 0), 464, 290, 596, 290), id: 'free' };
  assert.equal(idAt([a, arrow], 460, 290), 'free');
});

test('a picture is picked on its edge where a joined line meets it', () => {
  const img: DrawElement = { ...createImageElement('f', 300, 250, 160, 80), id: 'img' };
  const arrow = { ...sizeFromDrag(createElement('arrow', 0, 0), 464, 290, 596, 290), id: 'ab', startBinding: { elementId: 'img' } };
  const els = [img, arrow as DrawElement];
  assert.equal(idAt(els, 460, 290), 'img');
  assert.equal(idAt(els, 470, 290), 'ab');
});

test('a box without a background is picked on its words, and only there inside it', () => {
  // 'DB' at size 20: 20 px wide, 25 px high (the line height), in the middle of 600..760 × 250..330.
  const b = box('b', 600, 250, { labels: { center: 'DB' } });
  assert.equal(topElementAt([b], 680, 290), null);
  assert.equal(idAt([b], 680, 290), 'b');
  assert.equal(idAt([b], 672, 282), 'b');
  // Beside the words on their own line, above and below them: the empty inside.
  assert.equal(idAt([b], 660, 290), null);
  assert.equal(idAt([b], 700, 290), null);
  assert.equal(idAt([b], 630, 270), null);
  assert.equal(idAt([b], 680, 315), null);
  // Without a way to measure text (no editor), as before.
  assert.equal(pickAt([b], 680, 290, 6), null);
});

test('the empty inside of a box without a background picks what lies behind it; its words come first', () => {
  const behind = box('behind', 610, 255, { backgroundColor: '#ffc9c9', width: 140, height: 70 });
  const b = box('b', 600, 250, { labels: { center: 'DB' } });
  assert.equal(idAt([behind, b], 630, 270), 'behind');
  assert.equal(idAt([behind, b], 680, 290), 'b');
  // Words written on a side are picked where they are drawn, the other places stay empty.
  const top = box('t', 600, 250, { labels: { top: 'Frame' } });
  assert.equal(idAt([behind, top], 680, 266), 't');
  assert.equal(idAt([behind, top], 680, 300), 'behind');
});

test('the words of a turned box are picked where they are drawn', () => {
  // A quarter turn round (680, 290): the words stay in the middle.
  const b = box('b', 600, 250, { labels: { center: 'DB' }, angle: Math.PI / 2 });
  assert.equal(idAt([b], 680, 290), 'b');
  // The words now run down the page: 25 px wide, 20 px high.
  assert.equal(idAt([b], 690, 297), 'b');
  assert.equal(idAt([b], 680, 305), null);
  assert.equal(idAt([b], 696, 290), null);
});

test('words on two lines are each picked on their own width', () => {
  const b = box('b', 600, 250, { labels: { center: 'DB\nprimary' } });
  // 'DB' is 20 px wide on 265..290, 'primary' 70 px on 290..315.
  assert.equal(idAt([b], 655, 300), 'b');
  assert.equal(idAt([b], 655, 280), null);
  assert.equal(idAt([b], 685, 280), 'b');
});

test('nothing under the pointer is nothing', () => {
  assert.equal(idAt(joined(), 900, 900), null);
  assert.equal(idAt([], 0, 0), null);
});
