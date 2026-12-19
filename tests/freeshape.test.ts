import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ELEMENT_TYPES, STYLE_SECTIONS, addPoint, bounds, createElement, hasPoints, isTooSmall } from '../src/core/elements.ts';
import { CLOSE_DISTANCE, finishFreeshape, placeEnclosure, stepFreeshape } from '../src/core/freeshape.ts';
import { parse, serialize } from '../src/core/scene.ts';
import { eraserHits, hitTest, resizeRotated, topElementAt } from '../src/core/hit.ts';
import { bindableAt, edgePoint, isBindable } from '../src/core/bindings.ts';
import { canHoldFills, chooseOwner } from '../src/core/fill.ts';
import { applyStyleTo, pickStyle } from '../src/core/clipboard.ts';
import { outerBounds } from '../src/core/rotate.ts';
import type { FreeshapeElement, Point } from '../src/core/types.ts';

const noRandom = (): number => 0;

/** A freeshape through these absolute points (the first at x, y). */
function shape(points: Point[], o: Partial<FreeshapeElement> = {}): FreeshapeElement {
  const [x, y] = points[0];
  let el = createElement('freeshape', x, y, {}, noRandom);
  for (const [px, py] of points.slice(1)) el = addPoint(el, px, py);
  return { ...el, ...o };
}

/** A square 100..200 both ways, drawn clockwise from its top-left corner. */
const square = (o: Partial<FreeshapeElement> = {}) => shape([[100, 100], [200, 100], [200, 200], [100, 200]], o);
/** A U: a concave shape whose notch (x 140..160, y 100..170) is outside it. */
const cup = (o: Partial<FreeshapeElement> = {}) => shape([[100, 100], [140, 100], [140, 170], [160, 170], [160, 100], [200, 100], [200, 200], [100, 200]], o);

test('the freeshape is an element type with a rectangle\'s style rows but no corners, and its form', () => {
  assert.ok(ELEMENT_TYPES.includes('freeshape'));
  assert.deepEqual(STYLE_SECTIONS.freeshape, ['strokeColor', 'backgroundColor', 'fillStyle', 'fillDensity', 'fillAngle', 'strokeWidth', 'strokeStyle', 'roughness', 'form', 'roundCorners', 'labelSize', 'opacity']);
});

test('a new freeshape starts as one point in the given style, and is a points element', () => {
  const el = createElement('freeshape', 10, 20, { strokeColor: '#e03131', backgroundColor: '#ffc9c9', fillStyle: 'hachure' }, noRandom);
  assert.equal(el.type, 'freeshape');
  assert.deepEqual(el.points, [[0, 0]]);
  assert.deepEqual([el.x, el.y, el.width, el.height, el.angle], [10, 20, 0, 0, 0]);
  assert.equal(el.backgroundColor, '#ffc9c9');
  assert.ok(hasPoints(el));
  assert.ok(isTooSmall(el));
  assert.ok(isTooSmall(shape([[0, 0], [10, 0]])));
  assert.ok(!isTooSmall(shape([[0, 0], [10, 0], [5, 8]])));
});

test('its box is its points\' box', () => {
  assert.deepEqual(bounds(cup()), { x: 100, y: 100, width: 100, height: 100 });
});

test('let go within 20 screen pixels of the start, the stroke closes into a freeshape', () => {
  assert.equal(CLOSE_DISTANCE, 20);
  const drawn = shape([[100, 100], [200, 100], [200, 200], [100, 200], [110, 115]]);
  const end = finishFreeshape(drawn, 1);
  assert.equal(end.kind, 'shape');
  if (end.kind !== 'shape') return;
  assert.equal(end.el.type, 'freeshape');
  // The end is joined to the start: no point is added or taken away.
  assert.deepEqual(end.el.points, drawn.points);
  assert.deepEqual([end.el.x, end.el.y, end.el.width, end.el.height], [100, 100, 100, 100]);
});

test('let go far from the start, nothing is made and it says why', () => {
  const drawn = shape([[100, 100], [200, 100], [200, 200], [100, 200], [100, 130]]);
  assert.deepEqual(finishFreeshape(drawn, 1), { kind: 'open' });
});

test('the closing distance is in screen pixels, whatever the zoom', () => {
  // 30 scene units apart: 15 screen pixels at 50%, 60 at 200%.
  const drawn = shape([[100, 100], [200, 100], [200, 200], [100, 200], [100, 130]]);
  assert.equal(finishFreeshape(drawn, 0.5).kind, 'shape');
  assert.equal(finishFreeshape(drawn, 2).kind, 'open');
  // 15 scene units: 15 screen pixels at 100%, 30 at 200%.
  const nearer = shape([[100, 100], [200, 100], [200, 200], [100, 200], [100, 115]]);
  assert.equal(finishFreeshape(nearer, 1).kind, 'shape');
  assert.equal(finishFreeshape(nearer, 2).kind, 'open');
});

test('a drag under 3 screen pixels makes nothing, and says nothing', () => {
  assert.deepEqual(finishFreeshape(createElement('freeshape', 5, 5, {}, noRandom), 1), { kind: 'click' });
  assert.deepEqual(finishFreeshape(shape([[0, 0], [1, 1], [2, 0], [0, 1]]), 1), { kind: 'click' });
  // 2 scene units is 4 screen pixels at 200%: a shape then.
  assert.equal(finishFreeshape(shape([[0, 0], [2, 0], [2, 2], [0, 1]]), 2).kind, 'shape');
});

test('an end on the start is dropped (the shape is closed by its type), and fewer than 3 points make nothing', () => {
  const end = finishFreeshape(shape([[100, 100], [200, 100], [200, 200], [100, 100]]), 1);
  assert.equal(end.kind, 'shape');
  if (end.kind === 'shape') assert.deepEqual(end.el.points, [[0, 0], [100, 0], [100, 100]]);
  // Out and straight back: two points, no inside.
  assert.deepEqual(finishFreeshape(shape([[100, 100], [200, 100], [100, 100]]), 1), { kind: 'click' });
});

test('with a background, a click inside (even-odd) selects it; in a notch it does not', () => {
  const filled = cup({ backgroundColor: '#ffc9c9' });
  assert.ok(hitTest(filled, 120, 150));
  assert.ok(hitTest(filled, 150, 190));
  assert.ok(!hitTest(filled, 150, 130), 'the notch is outside');
  assert.ok(!hitTest(filled, 250, 150));
  // A figure eight crossing itself: both lobes are inside.
  const eight = shape([[0, 0], [100, 100], [100, 0], [0, 100]], { backgroundColor: '#ffc9c9' });
  assert.ok(hitTest(eight, 10, 50));
  assert.ok(hitTest(eight, 90, 50));
});

test('transparent, only near its outline (the closing side too) selects it', () => {
  const clear = square();
  assert.ok(!hitTest(clear, 150, 150));
  assert.ok(hitTest(clear, 150, 103));
  // The side from the last point back to the first.
  assert.ok(hitTest(clear, 102, 150));
  assert.ok(!hitTest(clear, 90, 150));
});

test('a shape inside a filled freeshape is picked first when it is on top', () => {
  const big = square({ backgroundColor: '#ffc9c9' });
  const small = { ...createElement('rectangle', 130, 130, { backgroundColor: '#a5d8ff' }, noRandom), id: 'small', width: 40, height: 40 };
  assert.equal(topElementAt([big, small], 150, 150), small);
  assert.equal(topElementAt([big, small], 120, 120), big);
});

test('the eraser takes it only near its outline, never from inside', () => {
  const filled = square({ backgroundColor: '#ffc9c9' });
  assert.ok(!eraserHits(filled, 150, 150));
  assert.ok(eraserHits(filled, 150, 101));
  assert.ok(eraserHits(filled, 101, 150));
});

test('a turned freeshape is hit where it is drawn', () => {
  const el = shape([[0, 0], [200, 0], [200, 20], [0, 20]], { backgroundColor: '#ffc9c9', angle: Math.PI / 2 });
  // Its centre is (100, 10); turned a quarter, it stands from y -90 to 110 round x 100.
  assert.ok(hitTest(el, 100, 100));
  assert.ok(!hitTest(el, 180, 10));
});

test('it stretches and turns with its points', () => {
  const r = resizeRotated(square(), 'e', 100, 0);
  assert.deepEqual(bounds(r), { x: 100, y: 100, width: 200, height: 100 });
  assert.deepEqual(r.points, [[0, 0], [200, 0], [200, 100], [0, 100]]);
  const turned = outerBounds(square({ angle: Math.PI / 4 }));
  assert.ok(Math.abs(turned.width - 100 * Math.SQRT2) < 1e-9);
});

test('lines and arrows connect to its box, as to a rectangle\'s', () => {
  const el = cup({ id: 'cup' });
  assert.ok(isBindable(el));
  // Small (100 a side): anywhere inside its box binds, the notch too.
  assert.equal(bindableAt([el], [150, 130], 8)?.id, 'cup');
  assert.equal(bindableAt([el], [205, 150], 8)?.id, 'cup');
  assert.equal(bindableAt([el], [230, 150], 8), null);
  assert.deepEqual(edgePoint(el, [400, 150], 4), [204, 150]);
});

test('a large freeshape binds only near its box\'s edge, so arrows can point into it', () => {
  const big = shape([[0, 0], [400, 0], [400, 300], [0, 300]], { id: 'big' });
  assert.equal(bindableAt([big], [200, 150], 8), null);
  assert.equal(bindableAt([big], [395, 150], 8)?.id, 'big');
});

test('it holds fills, and is chosen for a region inside it', () => {
  const el = cup({ id: 'cup' });
  assert.ok(canHoldFills(el));
  assert.equal(chooseOwner([el], { x: 110, y: 110, width: 20, height: 80 })?.id, 'cup');
});

test('its style is copied and pasted like a rectangle\'s, without corners', () => {
  const el = square({ strokeColor: '#e03131', backgroundColor: '#ffc9c9', fillStyle: 'cross-hatch', roughness: 2, opacity: 70 });
  const style = pickStyle(el);
  assert.deepEqual(style, { strokeColor: '#e03131', backgroundColor: '#ffc9c9', fillStyle: 'cross-hatch', strokeWidth: 2, strokeStyle: 'solid', roughness: 2, form: 'hand', roundCorners: false, opacity: 70 });
  const rect = createElement('rectangle', 0, 0, { rounded: false }, noRandom);
  const styled = applyStyleTo(square(), { ...pickStyle(rect), backgroundColor: '#a5d8ff' });
  assert.equal(styled.backgroundColor, '#a5d8ff');
  assert.equal(styled.rounded, true, 'the corners are carried but never taken from a copied style');
});

test('a file keeps a freeshape, its fills too', () => {
  const el: FreeshapeElement = { ...cup({ id: 'cup', backgroundColor: '#ffc9c9', fillStyle: 'hachure' }), fills: [{ id: 'f', color: '#4dabf7', rings: [[[0.1, 0.1], [0.3, 0.1], [0.3, 0.9]]] }] };
  const r = parse(serialize([el], {}));
  assert.ok(r.ok);
  assert.deepEqual(r.elements, [el]);
});

test('a damaged freeshape in a file is dropped or mended, never kept broken', () => {
  const base = { type: 'freeshape', x: 0, y: 0 };
  const read = (raw: Record<string, unknown>) => {
    const r = parse(JSON.stringify({ type: 'konai-draw', elements: [raw] }));
    assert.ok(r.ok);
    return r.elements;
  };
  for (const points of [undefined, null, 'x', [], [[0, 0]], [[0, 0], [10, 0]], [[0, 0], ['a', 1], [10, 10], [null]], [[0, 0], [10, 0], [0, 0]]]) {
    assert.deepEqual(read({ ...base, points }), [], JSON.stringify(points));
  }
  // Bad points are left out; an end repeating the start is dropped.
  const [kept] = read({ ...base, points: [[0, 0], [10, 0], 'x', [10, 10], [0, 10], [0, 0]], roughness: 'wild', fillStyle: 'zigzag' });
  assert.equal(kept.type, 'freeshape');
  if (kept.type !== 'freeshape') return;
  assert.deepEqual(kept.points, [[0, 0], [10, 0], [10, 10], [0, 10]]);
  assert.equal(kept.roughness, 1);
  assert.equal(kept.fillStyle, 'solid');
  assert.deepEqual(read({ ...base, x: 'a', points: [[0, 0], [10, 0], [10, 10]] }), []);
});

test('a new freeshape goes below the elements it encloses, else on top', () => {
  const inside = { ...createElement('rectangle', 0, 0), id: 'in', x: 40, y: 40, width: 20, height: 20 };
  const outside = { ...createElement('rectangle', 0, 0), id: 'out', x: 500, y: 500, width: 20, height: 20 };
  const above = { ...createElement('rectangle', 0, 0), id: 'in2', x: 60, y: 30, width: 10, height: 10 };
  const loop = { ...createElement('freeshape', 0, 0), id: 'loop', x: 0, y: 0, points: [[0, 0], [100, 0], [100, 100], [0, 100]] as [number, number][], width: 100, height: 100 };
  // Below the lowest enclosed element, above what it does not enclose.
  assert.deepEqual(placeEnclosure([outside, inside, above], loop).map((e) => e.id), ['out', 'loop', 'in', 'in2']);
  // Nothing inside: on top, as any new element.
  assert.deepEqual(placeEnclosure([outside], loop).map((e) => e.id), ['out', 'loop']);
  // An element whose box only overlaps the loop is not enclosed.
  const across = { ...createElement('rectangle', 0, 0), id: 'x', x: 80, y: 80, width: 60, height: 60 };
  assert.deepEqual(placeEnclosure([across], loop).map((e) => e.id), ['x', 'loop']);
});

test('straight edges while Shift is held, from where it was pressed', () => {
  const start = { ...createElement('freeshape', 0, 0), points: [[0, 0], [5, 1], [10, 0]] as [number, number][], width: 10, height: 1 };
  let s = stepFreeshape(start, 20, 5, true, null);
  s = stepFreeshape(s.el, 30, 30, true, s.anchor);
  s = stepFreeshape(s.el, 40, 10, true, s.anchor);
  // Only the anchor (the last point when Shift went down) and the pointer: a straight edge.
  assert.deepEqual(s.el.points, [[0, 0], [5, 1], [10, 0], [40, 10]]);
  assert.equal(s.anchor, 2);
  assert.equal(s.el.width, 40);
  assert.equal(s.el.height, 10);
  // Let go of Shift: the edge stays, drawing goes on by hand.
  s = stepFreeshape(s.el, 41, 11, false, s.anchor);
  assert.deepEqual(s.el.points.slice(3), [[40, 10], [41, 11]]);
  assert.equal(s.anchor, null);
  // Pressed again: a new edge from the point it is pressed at.
  s = stepFreeshape(s.el, 50, 50, true, s.anchor);
  s = stepFreeshape(s.el, 60, 0, true, s.anchor);
  assert.deepEqual(s.el.points.slice(3), [[40, 10], [41, 11], [60, 0]]);
  // Held from the start: the first edge starts at the start point.
  const fresh = { ...createElement('freeshape', 0, 0), points: [[0, 0]] as [number, number][], width: 0, height: 0 };
  let f = stepFreeshape(fresh, 10, 10, true, null);
  f = stepFreeshape(f.el, 30, 0, true, f.anchor);
  assert.deepEqual(f.el.points, [[0, 0], [30, 0]]);
  assert.equal(f.anchor, 0);
});

/** A shaky 200 × 100 box drawn by hand round from (0, 0), points 5 apart. */
function shakyBox(): FreeshapeElement {
  const pts: [number, number][] = [];
  const corners: [number, number][] = [[0, 0], [200, 0], [200, 100], [0, 100]];
  let k = 0;
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4];
    const m = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5);
    for (let j = 0; j < m; j++, k++) pts.push([a[0] + ((b[0] - a[0]) * j) / m + ((k * 3) % 3) - 1, a[1] + ((b[1] - a[1]) * j) / m + ((k * 5) % 3) - 1]);
  }
  return { ...createElement('freeshape', 50, 60, {}, noRandom), id: 'box', points: pts, width: 202, height: 102 };
}

test('a form picked or pasted makes the points again; a file keeps the form and the hand points', () => {
  const el = shakyBox();
  const o = applyStyleTo(el, { form: 'orthogonal' });
  assert.equal(o.form, 'orthogonal');
  assert.equal(o.points.length, 4);
  assert.deepEqual(o.handPoints, el.points);
  const back = applyStyleTo(o, { form: 'hand' });
  assert.deepEqual(back.points, el.points);
  assert.equal(back.handPoints, undefined);
  // Saved and opened.
  const r = parse(serialize([o], {}));
  assert.ok(r.ok);
  assert.deepEqual(r.elements, [o]);
  // A form unknown is by hand; hand points missing or bad are its own points.
  const raw = JSON.parse(serialize([o], {}));
  raw.elements[0].handPoints = [[0, 0], 'x'];
  const bad = parse(JSON.stringify(raw));
  assert.ok(bad.ok);
  assert.deepEqual(bad.elements[0].type === 'freeshape' && bad.elements[0].handPoints, o.points);
  raw.elements[0].form = 'round';
  const odd = parse(JSON.stringify(raw));
  assert.ok(odd.ok);
  assert.ok(odd.elements[0].type === 'freeshape' && odd.elements[0].form === 'hand' && !('handPoints' in odd.elements[0]));
});

test('resized, a reshaped freeshape stretches its hand points too', () => {
  const o = applyStyleTo(shakyBox(), { form: 'orthogonal' });
  const big = resizeRotated(o, 'se', 200, 100);
  assert.ok(Math.abs(big.width - 2 * o.width) < 1e-6);
  const back = applyStyleTo(big, { form: 'hand' });
  // The hand line fills the new box, not the old one.
  assert.ok(Math.abs(back.width - 2 * shakyBox().width) < 6, String(back.width));
  assert.ok(Math.abs(back.x - big.x) < 6 && Math.abs(back.y - big.y) < 6);
});

test('a freeshape keeps its own corners; old files and a rectangle\'s style leave them sharp', () => {
  const o = { ...applyStyleTo(shakyBox(), { form: 'orthogonal' }), roundCorners: true };
  const r = parse(serialize([o], {}));
  assert.ok(r.ok);
  assert.deepEqual(r.elements, [o]);
  const raw = JSON.parse(serialize([o], {}));
  delete raw.elements[0].roundCorners;
  raw.elements[0].rounded = true;
  const old = parse(JSON.stringify(raw));
  assert.ok(old.ok && old.elements[0].type === 'freeshape' && old.elements[0].roundCorners === false);
  // A rectangle's round corners pasted on a freeshape do not round it; its own are pasted on a rectangle not at all.
  const rect = createElement('rectangle', 0, 0, { rounded: true }, noRandom);
  assert.equal(applyStyleTo(shakyBox(), pickStyle(rect)).roundCorners, false);
  assert.equal('roundCorners' in applyStyleTo(rect, pickStyle(o)), false);
});

test('a box asked to be an ellipse by the panel stays a box (the form does not change on its own)', () => {
  const box = applyStyleTo(shakyBox(), { form: 'orthogonal' });
  const asked = applyStyleTo(box, { form: 'ellipse' });
  assert.equal(asked.form, 'orthogonal');
  assert.deepEqual(asked.points, box.points);
});
