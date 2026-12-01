import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ELEMENT_TYPES, STYLE_SECTIONS, addPoint, bounds, hasPoints, isTooSmall } from '../src/core/elements.ts';
import {
  DEFAULT_HIGHLIGHT_STYLE, HIGHLIGHT_COLORS, HIGHLIGHT_WIDTHS, createHighlight, highlightIsClick, highlightWidth, readHighlightStyle,
  straightHighlight,
} from '../src/core/highlight.ts';
import { parse, serialize } from '../src/core/scene.ts';
import { eraserHits, hitTest, elementsInBox, handlePositions, move, pickHandle, resizeRotated, scaleInGroup } from '../src/core/hit.ts';
import { bindableAt, isBindable, unbindMissing } from '../src/core/bindings.ts';
import { applyStyleTo, makeClipboard, pickStyle, placePasted, readClipboard, styleForShapes } from '../src/core/clipboard.ts';
import { outerBounds, rotateElements, selectionFrame } from '../src/core/rotate.ts';
import { bringToFront } from '../src/core/order.ts';
import { withBlursOver, createBlur } from '../src/core/blur.ts';
import { createElement } from '../src/core/elements.ts';
import type { HighlightElement, Point } from '../src/core/types.ts';

const noRandom = (): number => 0;
/** A highlight from (100, 100) through the given points (relative to it). */
const stroke = (points: Point[], o: Partial<HighlightElement> = {}): HighlightElement => {
  let el = createHighlight(100, 100, DEFAULT_HIGHLIGHT_STYLE, noRandom);
  for (const [x, y] of points.slice(1)) el = addPoint(el, 100 + x, 100 + y);
  return { ...el, ...o };
};

test('the highlight is an element type with its colour, width and opacity rows', () => {
  assert.ok(ELEMENT_TYPES.includes('highlight'));
  assert.deepEqual(STYLE_SECTIONS.highlight, ['strokeColor', 'strokeWidth', 'opacity']);
  assert.deepEqual(HIGHLIGHT_COLORS, ['#ffd43b', '#8ce99a', '#74c0fc', '#faa2c1', '#ffc078']);
  assert.deepEqual(HIGHLIGHT_WIDTHS, [8, 16, 28]);
  assert.deepEqual(DEFAULT_HIGHLIGHT_STYLE, { strokeColor: '#ffd43b', strokeWidth: 16, opacity: 100 });
});

test('a new highlight starts as one point in the given style, never rough', () => {
  const el = createHighlight(10, 20, { strokeColor: '#74c0fc', strokeWidth: 28, opacity: 60 }, noRandom);
  assert.equal(el.type, 'highlight');
  assert.deepEqual([el.x, el.y, el.width, el.height, el.angle], [10, 20, 0, 0, 0]);
  assert.deepEqual(el.points, [[0, 0]]);
  assert.deepEqual([el.strokeColor, el.strokeWidth, el.opacity, el.roughness, el.strokeStyle], ['#74c0fc', 28, 60, 0, 'solid']);
  assert.ok(hasPoints(el));
  assert.ok(isTooSmall(el));
  // A damaged style is read field by field.
  const bad = createHighlight(0, 0, { strokeColor: '', strokeWidth: 5, opacity: 900 }, noRandom);
  assert.deepEqual([bad.strokeColor, bad.strokeWidth, bad.opacity], ['#ffd43b', 8, 100]);
});

test('a width is the nearest of the three, and anything not a width is the fallback', () => {
  assert.equal(highlightWidth(8), 8);
  assert.equal(highlightWidth(16), 16);
  assert.equal(highlightWidth(28), 28);
  assert.equal(highlightWidth(1), 8);
  assert.equal(highlightWidth(12), 8);
  assert.equal(highlightWidth(13), 16);
  assert.equal(highlightWidth(23), 28);
  assert.equal(highlightWidth(64), 28);
  for (const bad of [0, -4, NaN, Infinity, '16', null, undefined, {}]) assert.equal(highlightWidth(bad), 16, String(bad));
  assert.equal(highlightWidth('x', 28), 28);
});

test('the next highlight style is read field by field', () => {
  assert.deepEqual(readHighlightStyle({ strokeColor: '#8CE99A', strokeWidth: 8, opacity: 40 }), { strokeColor: '#8ce99a', strokeWidth: 8, opacity: 40 });
  // Any colour the picker gives, as #rrggbb.
  assert.equal(readHighlightStyle({ strokeColor: '#5c940d' }).strokeColor, '#5c940d');
  for (const bad of [null, undefined, 'x', 1, [], {}, { strokeColor: 'transparent', strokeWidth: '16', opacity: -1 }, { strokeColor: 'red', opacity: 101 }]) {
    assert.deepEqual(readHighlightStyle(bad), DEFAULT_HIGHLIGHT_STYLE, JSON.stringify(bad));
  }
  const fallback = { strokeColor: '#faa2c1', strokeWidth: 28, opacity: 50 };
  assert.deepEqual(readHighlightStyle({ strokeWidth: 9 }, fallback), { strokeColor: '#faa2c1', strokeWidth: 8, opacity: 50 });
  assert.deepEqual(readHighlightStyle({}, fallback), fallback);
});

test('Shift makes the stroke one straight segment from its start to the last point', () => {
  const el = stroke([[0, 0], [30, 40], [60, -10], [90, 20]]);
  const s = straightHighlight(el);
  assert.deepEqual(s.points, [[0, 0], [90, 20]]);
  assert.deepEqual([s.x, s.y, s.width, s.height], [100, 100, 90, 20]);
  // The trail is kept: letting go of Shift gives the drawn shape back.
  assert.deepEqual(el.points.length, 4);
  // Going back left and up keeps the start where it was.
  const back = straightHighlight(stroke([[0, 0], [-30, -10]]));
  assert.deepEqual(back.points, [[0, 0], [-30, -10]]);
  assert.deepEqual(bounds(back), { x: 70, y: 90, width: 30, height: 10 });
  // A single point stays as it is.
  assert.deepEqual(straightHighlight(stroke([[0, 0]])).points, [[0, 0]]);
});

test('a drag under 3 screen pixels both ways makes nothing', () => {
  assert.ok(highlightIsClick(stroke([[0, 0]]), 1));
  assert.ok(highlightIsClick(stroke([[0, 0], [2, 1], [1, 2]]), 1));
  assert.ok(!highlightIsClick(stroke([[0, 0], [3, 0]]), 1));
  assert.ok(!highlightIsClick(stroke([[0, 0], [5, 2], [0, 0]]), 1));
  // Screen pixels: 2 scene units at 200% is 4 pixels; 4 units at 50% is 2.
  assert.ok(!highlightIsClick(stroke([[0, 0], [2, 0]]), 2));
  assert.ok(highlightIsClick(stroke([[0, 0], [4, 4]]), 0.5));
});

test('a highlight round-trips through a file', () => {
  const el = stroke([[0, 0], [40, 5], [80, -3]], { strokeColor: '#74c0fc', strokeWidth: 28, opacity: 70, angle: 0.3 });
  const r = parse(serialize([el], {}));
  assert.ok(r.ok);
  assert.deepEqual(r.elements, [el]);
});

test('reading a file drops highlights with fewer than two points and keeps widths to the three', () => {
  const base = { type: 'highlight', x: 0, y: 0, strokeColor: '#ffd43b', opacity: 100 };
  const r = parse(JSON.stringify({
    type: 'konai-draw',
    elements: [
      { ...base, id: 'none' },
      { ...base, id: 'one', points: [[0, 0]] },
      { ...base, id: 'bad', points: [[0, 0], ['x', 1], null] },
      { ...base, id: 'thin', points: [[0, 0], [10, 0]], strokeWidth: 2 },
      { ...base, id: 'wide', points: [[0, 0], [10, 0]], strokeWidth: 64 },
      { ...base, id: 'mid', points: [[0, 0], [10, 0]], strokeWidth: 20 },
      { ...base, id: 'missing', points: [[0, 0], [10, 0]] },
      { ...base, id: 'junk', points: [[0, 0], [10, 0]], strokeWidth: 'thick' },
      { ...base, id: 'neg', points: [[0, 0], [10, 0]], strokeWidth: -8 },
    ],
  }));
  assert.ok(r.ok);
  assert.deepEqual(r.elements.map((el) => [el.id, el.strokeWidth]), [['thin', 8], ['wide', 28], ['mid', 16], ['missing', 16], ['junk', 16], ['neg', 16]]);
  assert.ok(r.elements.every((el) => el.type === 'highlight'));
});

test('a highlight is hit along its band, its width counted', () => {
  const el = stroke([[0, 0], [100, 0]], { strokeWidth: 28 });
  assert.ok(hitTest(el, 150, 100, 0));
  assert.ok(hitTest(el, 150, 113, 0));
  assert.ok(!hitTest(el, 150, 116, 0));
  assert.ok(hitTest(el, 150, 118, 6));
  assert.ok(!hitTest(el, 150, 125, 6));
  const thin = { ...el, strokeWidth: 8 };
  assert.ok(!hitTest(thin, 150, 113, 0));
  assert.ok(eraserHits(el, 150, 110));
  // A rubber band takes it when it holds the whole band.
  assert.deepEqual(elementsInBox([el], { x: 85, y: 85, width: 130, height: 30 }).map((e) => e.id), [el.id]);
  assert.deepEqual(elementsInBox([el], { x: 85, y: 90, width: 130, height: 20 }), []);
});

test('a line end never connects to a highlight', () => {
  const el = stroke([[0, 0], [100, 0]], { strokeWidth: 28 });
  assert.ok(!isBindable(el));
  assert.equal(bindableAt([el], [150, 100], 10), null);
  const arrow = { ...createElement('arrow', 0, 0, {}, noRandom), points: [[0, 0], [150, 100]] satisfies Point[], endBinding: { elementId: el.id } };
  const [, loose] = unbindMissing([el, arrow]);
  assert.ok(loose.type === 'arrow' && loose.endBinding === null);
});

test('moving, resizing and turning keep the width; the shape follows', () => {
  const el = stroke([[0, 0], [50, 20], [100, 0]], { strokeWidth: 28 });
  const moved = move(el, 10, -5);
  assert.deepEqual([moved.x, moved.y, moved.points, moved.strokeWidth], [110, 95, el.points, 28]);
  const wider = resizeRotated(el, 'e', 100, 0);
  assert.equal(wider.strokeWidth, 28);
  assert.deepEqual(wider.points, [[0, 0], [100, 20], [200, 0]]);
  const group = scaleInGroup(el, bounds(el), { x: 100, y: 100, width: 50, height: 10 });
  assert.equal(group.strokeWidth, 28);
  assert.deepEqual(group.points, [[0, 0], [25, 10], [50, 0]]);
  const [turned] = rotateElements([el], new Set([el.id]), [150, 110], Math.PI / 2);
  assert.equal(turned.type, 'highlight');
  assert.ok(Math.abs(turned.angle - Math.PI / 2) < 1e-9);
  assert.equal(turned.strokeWidth, 28);
});

test('copied and pasted highlights keep their shape and style', () => {
  const el = stroke([[0, 0], [40, 10]], { strokeColor: '#faa2c1', strokeWidth: 8, opacity: 50 });
  const read = readClipboard(makeClipboard([el], {}));
  assert.ok(read);
  assert.deepEqual(read.elements, [el]);
  let n = 0;
  const [copy] = placePasted(read.elements, [0, 0], () => (n++ % 7) / 7);
  assert.ok(copy.type === 'highlight');
  assert.notEqual(copy.id, el.id);
  assert.deepEqual([copy.points, copy.strokeColor, copy.strokeWidth, copy.opacity], [el.points, '#faa2c1', 8, 50]);
});

test('copying a highlight style takes its colour, width and opacity; pasting keeps widths to the three', () => {
  const el = stroke([[0, 0], [40, 10]], { strokeColor: '#8ce99a', strokeWidth: 16, opacity: 80 });
  assert.deepEqual(pickStyle(el), { strokeColor: '#8ce99a', strokeWidth: 16, opacity: 80 });
  // A shape's width becomes the nearest highlighter width.
  assert.equal(applyStyleTo(el, { strokeWidth: 4 }).strokeWidth, 8);
  assert.equal(applyStyleTo(el, { strokeWidth: 26 }).strokeWidth, 28);
  // Nothing changes: the same object.
  assert.equal(applyStyleTo(el, { strokeWidth: 15, strokeStyle: 'dashed', backgroundColor: '#ffc9c9' }), el);
  const styled = applyStyleTo(el, { strokeColor: '#e03131', opacity: 30, roughness: 2 });
  assert.deepEqual([styled.strokeColor, styled.opacity, styled.roughness], ['#e03131', 30, 0]);
});

test('the box round a highlight (export, rubber band) holds its whole band, turned or not', () => {
  const el = stroke([[0, 0], [100, 0]], { strokeWidth: 28 });
  assert.deepEqual(outerBounds(el), { x: 86, y: 86, width: 128, height: 28 });
  const turned = { ...el, angle: Math.PI / 2 };
  const b = outerBounds(turned);
  assert.ok(Math.abs(b.x - 136) < 1e-9 && Math.abs(b.y - 36) < 1e-9 && Math.abs(b.width - 28) < 1e-9 && Math.abs(b.height - 128) < 1e-9, JSON.stringify(b));
  // Other elements keep their box.
  const pen = { ...createElement('freedraw', 100, 100, { strokeWidth: 4 }, noRandom), points: [[0, 0], [100, 0]] satisfies Point[], width: 100 };
  assert.deepEqual(outerBounds(pen), { x: 100, y: 100, width: 100, height: 0 });
});

test('a highlight is stacked and exported like any element', () => {
  const el = stroke([[0, 0], [40, 10]]);
  const rect = { ...createElement('rectangle', 0, 0, {}, noRandom), id: 'r', width: 50, height: 50 };
  assert.deepEqual(bringToFront([el, rect], new Set([el.id])).map((e) => e.id), ['r', el.id]);
  const blur = { ...createBlur(90, 90, undefined, noRandom), id: 'b', width: 60, height: 30 };
  assert.deepEqual(withBlursOver([el, blur], new Set([el.id]), bounds(el)).map((e) => e.id), [el.id, 'b']);
});

test('a lone highlight\'s frame is its band: the points\' box reaching half the width out, in its own turned frame', () => {
  const flat = stroke([[0, 0], [100, 0]], { strokeWidth: 28 });
  assert.deepEqual(selectionFrame([flat]), { box: { x: 86, y: 86, width: 128, height: 28 }, angle: 0 });
  const turned = { ...flat, angle: 0.5 };
  assert.deepEqual(selectionFrame([turned]), { box: { x: 86, y: 86, width: 128, height: 28 }, angle: 0.5 });
  // Pressing in the band off its centre line moves it; the handles are on the band's edges, reached from outside.
  const f = selectionFrame([flat]);
  assert.ok(f);
  assert.equal(pickHandle(f.box, 150, 104, 8, f.angle, 20), null);
  assert.equal(pickHandle(f.box, 150, 80, 8, f.angle, 20), 'n');
  assert.equal(pickHandle(f.box, 150, 120, 8, f.angle, 20), 's');
  // A slanted one: pressing just under the points' top edge is inside the band, not on a handle.
  const slant = stroke([[0, 0], [100, 60]], { strokeWidth: 28 });
  const g = selectionFrame([slant]);
  assert.ok(g);
  assert.deepEqual(g.box, { x: 86, y: 86, width: 128, height: 88 });
  assert.equal(pickHandle(g.box, 150, 105, 8, g.angle, 20), null);
  // Other elements keep their own box.
  const rect = { ...createElement('rectangle', 10, 20, {}, noRandom), width: 30, height: 40 };
  assert.deepEqual(selectionFrame([rect])?.box, { x: 10, y: 20, width: 30, height: 40 });
});

test('resizing a lone highlight through its band frame moves the band edge by the drag; the width is kept', () => {
  const flat = stroke([[0, 0], [100, 0]], { strokeWidth: 28 });
  const wider = resizeRotated(flat, 'e', 20, 0);
  assert.deepEqual(outerBounds(wider), { x: 86, y: 86, width: 148, height: 28 });
  assert.equal(wider.strokeWidth, 28);
  const fromLeft = resizeRotated(flat, 'w', 20, 0);
  assert.deepEqual(outerBounds(fromLeft), { x: 106, y: 86, width: 108, height: 28 });
  // Shrunk past its padding, the points' box stops at 1 and the band's far edge stays put.
  const squeezed = resizeRotated(flat, 'e', -120, 0);
  assert.equal(outerBounds(squeezed).x, 86);
  assert.equal(bounds(squeezed).width, 1);
  // Slanted: the bottom handle dragged 20 down makes the band 20 taller, its top where it was.
  const slant = stroke([[0, 0], [100, 60]], { strokeWidth: 28 });
  const taller = resizeRotated(slant, 's', 0, 20);
  assert.deepEqual(outerBounds(taller), { x: 86, y: 86, width: 128, height: 108 });
  assert.deepEqual(taller.points, [[0, 0], [100, 80]]);
  // Turned a quarter: the frame's own bottom handle follows the pointer, the top handle stays on screen.
  const turned = { ...slant, angle: Math.PI / 2 };
  const before = selectionFrame([turned]);
  assert.ok(before);
  const h0 = handlePositions(before.box, before.angle);
  const grown = resizeRotated(turned, 's', -20, 0);
  const after = selectionFrame([grown]);
  assert.ok(after);
  const h1 = handlePositions(after.box, after.angle);
  const near = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9;
  assert.ok(near(h1.n, h0.n), JSON.stringify([h0.n, h1.n]));
  assert.ok(near(h1.s, [h0.s[0] - 20, h0.s[1]]), JSON.stringify([h0.s, h1.s]));
  assert.equal(grown.strokeWidth, 28);
});

test('a highlight\'s style on a shape, or as the shapes\' next style, takes a shape width: 8, 16, 28 → 1, 2, 4', () => {
  const rect = { ...createElement('rectangle', 0, 0, { strokeWidth: 1 }, noRandom), width: 50, height: 50 };
  const from = (strokeWidth: number) => applyStyleTo(rect, { strokeColor: '#ffd43b', strokeWidth, opacity: 100 }, 'highlight').strokeWidth;
  assert.deepEqual([from(8), from(16), from(28)], [1, 2, 4]);
  // Any other width: the nearest of 1, 2 and 4.
  assert.deepEqual([from(1), from(2), from(3), from(5), from(12)], [1, 2, 2, 4, 4]);
  // A highlight keeps the highlighter's widths; a shape's style is pasted as it is.
  const hl = stroke([[0, 0], [40, 10]], { strokeWidth: 8 });
  assert.equal(applyStyleTo(hl, { strokeWidth: 28 }, 'highlight').strokeWidth, 28);
  assert.equal(applyStyleTo(rect, { strokeWidth: 4 }, 'rectangle').strokeWidth, 4);
  assert.equal(applyStyleTo(rect, { strokeWidth: 2 }).strokeWidth, 2);
  // The shapes' next style.
  assert.deepEqual(styleForShapes({ strokeColor: '#8ce99a', strokeWidth: 16, opacity: 80 }, 'highlight'), { strokeColor: '#8ce99a', strokeWidth: 2, opacity: 80 });
  assert.deepEqual(styleForShapes({ strokeColor: '#8ce99a', opacity: 80 }, 'highlight'), { strokeColor: '#8ce99a', opacity: 80 });
  assert.deepEqual(styleForShapes({ strokeWidth: 4 }, 'ellipse'), { strokeWidth: 4 });
  assert.deepEqual(styleForShapes({ strokeWidth: 4 }, null), { strokeWidth: 4 });
});
