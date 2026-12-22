// Outlines as curves: a freeshape's curve form, a box shape made one, the cloud round things (see curveShape.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bounds, createElement, drawnPoints, sizeFromDrag } from '../src/core/elements.ts';
import { canBeFreeCurve, cloudAround, insertOutlinePoint, moveOutlineHandle, moveOutlinePoint, outlineDots, outlineHandleDots, removeOutlinePoint, toFreeCurve, toggleOutlinePoint } from '../src/core/curveShape.ts';
import { freeshapePath, reform } from '../src/core/freeshapeForm.ts';
import { flattenCurve } from '../src/core/bezier.ts';
import { eraserHits, fitToBox, hitTest, insidePolygon } from '../src/core/hit.ts';
import { createBlockArrow } from '../src/core/blockArrow.ts';
import { centerOf, rotatePoint } from '../src/core/rotate.ts';
import { parse, serialize, DEFAULT_APP_STATE } from '../src/core/scene.ts';
import { shapeOutline } from '../src/core/shapes.ts';
import { applyStyleTo } from '../src/core/clipboard.ts';
import type { BoxShape, DrawElement, FreeshapeElement, Point, ShapeElement, ShapeType } from '../src/core/types.ts';

const near = (a: Point, b: Point, eps = 1e-6) => Math.abs(a[0] - b[0]) < eps && Math.abs(a[1] - b[1]) < eps;
const shape = (type: ShapeType, x: number, y: number, w: number, h: number, o: Partial<ShapeElement> = {}): ShapeElement => ({ ...sizeFromDrag(createElement(type, 0, 0), x, y, x + w, y + h), id: 's', rounded: false, ...o });
const way = (el: FreeshapeElement): Point[] => drawnPoints(el).map(([px, py]): Point => [el.x + px, el.y + py]);
const free = (el: DrawElement | null): FreeshapeElement => { assert.ok(el && el.type === 'freeshape'); return el; };

/** A circle drawn by hand: points round it, a little shaky. */
const handCircle = (): FreeshapeElement => {
  const pts = Array.from({ length: 60 }, (_, i): Point => { const a = (i / 60) * 2 * Math.PI; return [100 + 80 * Math.cos(a) + ((i * 7) % 3) - 1, 100 + 60 * Math.sin(a) + ((i * 5) % 3) - 1]; });
  const [ox, oy] = pts[0];
  const el = { ...createElement('freeshape', ox, oy), id: 'f', points: pts.map(([x, y]): Point => [x - ox, y - oy]) };
  return { ...el, width: bounds(el).width, height: bounds(el).height };
};

test('a rectangle made a free curve: four corners where they were, its id, key, text, style and groups kept', () => {
  const rect = shape('rectangle', 10, 20, 200, 100, { key: 'bg', labels: { center: 'Area' }, labelSize: 18, backgroundColor: '#ffec99', fillStyle: 'solid', groupIds: ['g'], ports: [{ id: 'p', side: 'left' }] });
  assert.ok(canBeFreeCurve(rect));
  const curve = free(toFreeCurve(rect));
  assert.deepEqual(way(curve), [[10, 20], [210, 20], [210, 120], [10, 120]]);
  assert.deepEqual([curve.id, curve.key, curve.labels, curve.labelSize, curve.backgroundColor, curve.groupIds, curve.form, curve.seed], ['s', 'bg', { center: 'Area' }, 18, '#ffec99', ['g'], 'curve', rect.seed]);
  assert.deepEqual(bounds(curve), bounds(rect));
  assert.ok(!('ports' in curve) && !('shape' in curve));
  assert.equal(freeshapePath(curve), 'M 10 20 L 210 20 L 210 120 L 10 120 L 10 20 Z');
});

test('an ellipse, a round-cornered box and a pill made free curves keep their boxes and lie on their outlines', () => {
  const ell = free(toFreeCurve(shape('ellipse', 0, 0, 200, 100)));
  assert.equal(ell.points.length, 4);
  for (const [x, y] of way(ell)) assert.ok(Math.abs(((x - 100) / 100) ** 2 + ((y - 50) / 50) ** 2 - 1) < 0.002, `${x}, ${y}`);
  const b = bounds(ell);
  assert.ok(Math.abs(b.width - 200) < 1e-6 && Math.abs(b.height - 100) < 1e-6);
  const round = free(toFreeCurve(shape('rectangle', 0, 0, 200, 100, { rounded: true, cornerRadius: 20 })));
  assert.equal(round.points.length, 8);
  assert.deepEqual(bounds(round), { x: 0, y: 0, width: 200, height: 100 });
  const pill = free(toFreeCurve(shape('rectangle', 0, 0, 200, 60, { shape: 'pill' })));
  // Its round ends meet on the left and right: six points, not eight.
  assert.equal(pill.points.length, 6);
  assert.deepEqual(bounds(pill), { x: 0, y: 0, width: 200, height: 60 });
});

test('every box shape but a person becomes a free curve inside its box and round its old outline', () => {
  const names: BoxShape[] = ['cylinder', 'cloud', 'document', 'hexagon', 'parallelogram', 'trapezoid', 'pill'];
  for (const name of names) {
    const el = shape('rectangle', 50, 40, 180, 110, { shape: name });
    const curve = free(toFreeCurve(el));
    const b = bounds(curve);
    assert.ok(b.x >= 50 - 1e-6 && b.y >= 40 - 1e-6 && b.x + b.width <= 230 + 1e-6 && b.y + b.height <= 150 + 1e-6, `${name}: ${JSON.stringify(b)}`);
    // The polygon lines connect to (just inside the picture) is inside the curve, or on it.
    const flat = way(curve);
    // (A cylinder's is its box, whose corners its round ends leave out; a cloud's cuts across the dips between its bumps.)
    for (const [x, y] of name === 'cylinder' || name === 'cloud' ? [] : shapeOutline(name, { x: 50, y: 40, width: 180, height: 110 })) {
      const c: Point = [140, 95];
      const inner: Point = [c[0] + (x - c[0]) * 0.8, c[1] + (y - c[1]) * 0.8];
      assert.ok(insidePolygon(inner[0], inner[1], flat), `${name}: ${x}, ${y}`);
    }
  }
  assert.equal(canBeFreeCurve(shape('rectangle', 0, 0, 100, 130, { shape: 'person' })), false);
  assert.equal(toFreeCurve(shape('rectangle', 0, 0, 100, 130, { shape: 'person' })), null);
  assert.equal(toFreeCurve(createElement('text', 0, 0)), null);
  const block = { ...createBlockArrow(0, 0, {}), width: 200, height: 80 };
  assert.equal(free(toFreeCurve(block)).points.length, 7);
});

test('a turned cloud made a free curve is seen where it was', () => {
  const el = shape('rectangle', 0, 0, 180, 110, { shape: 'cloud', angle: 0.7 });
  const curve = free(toFreeCurve(el));
  // The cloud's flat bottom starts at (0.25, 0.86) of its box: seen at the same place before and after.
  const before = rotatePoint([45, 94.6], centerOf(el), 0.7);
  const after = rotatePoint([curve.x, curve.y], centerOf(curve), 0.7);
  assert.ok(near(before, after, 1e-6), `${before} ${after}`);
});

test('a hand line made a curve keeps its look with far fewer points; back by hand it is a line again', () => {
  const hand = handCircle();
  const { el: curve, form } = reform(hand, 'curve');
  assert.equal(form, 'curve');
  assert.ok(curve.points.length >= 4 && curve.points.length <= 24, String(curve.points.length));
  assert.equal(curve.handles?.length, curve.points.length);
  assert.equal(curve.handPoints, undefined);
  const a = bounds(hand), b = bounds(curve);
  assert.ok(Math.abs(a.width - b.width) < 12 && Math.abs(a.height - b.height) < 12, JSON.stringify([a, b]));
  // Through the style panel's rule, and back.
  assert.equal(applyStyleTo(hand, { form: 'curve' }).form, 'curve');
  const back = reform(curve, 'hand').el;
  assert.equal(back.form, 'hand');
  assert.equal(back.handles, undefined);
  assert.ok(back.points.length > 30);
  // Straight sides made a curve: the corners, no handles.
  const straight = reform(hand, 'straight').el;
  const cornered = reform(straight, 'curve').el;
  assert.deepEqual(cornered.points, straight.points);
  assert.ok(cornered.handles?.every((h) => h === null));
});

test('a curve freeshape is clicked inside when filled, on its outline when not, and erased on its outline only', () => {
  const curve = free(toFreeCurve(shape('ellipse', 0, 0, 200, 100)));
  assert.ok(!hitTest(curve, 100, 50, 4));
  assert.ok(hitTest(curve, 100, 1, 4));
  // A corner of its box is outside the curve.
  assert.ok(!hitTest({ ...curve, backgroundColor: '#ffec99' }, 6, 6, 2));
  assert.ok(hitTest({ ...curve, backgroundColor: '#ffec99' }, 100, 50, 4));
  assert.ok(!eraserHits({ ...curve, backgroundColor: '#ffec99' }, 100, 50, 4));
});

test('its dots: each point, and a faint one on each stretch; a point moved, put in, taken away', () => {
  const curve = free(toFreeCurve(shape('rectangle', 0, 0, 200, 100)));
  const dots = outlineDots(curve, 24);
  assert.deepEqual(dots.map((d) => [d.index, d.virtual]), [[0, false], [1, true], [1, false], [2, true], [2, false], [3, true], [3, false], [4, true]]);
  assert.ok(near(dots[1].point, [100, 0]) && near(dots[7].point, [0, 50]));
  // The first point moved: the shape is based on it again, the others stay.
  const moved = moveOutlinePoint(curve, 0, [-40, -20]);
  assert.deepEqual(way(moved), [[-40, -20], [200, 0], [200, 100], [0, 100]]);
  assert.deepEqual(moved.points[0], [0, 0]);
  assert.deepEqual([moved.width, moved.height], [240, 120]);
  // A point put in on the last stretch (index 4: after the last point), pulled out: smooth, so the side bends.
  const more = insertOutlinePoint(curve, 4, [-30, 50]);
  assert.equal(more.points.length, 5);
  assert.ok(near([more.x + more.points[4][0], more.y + more.points[4][1]], [-30, 50]));
  assert.ok(more.handles?.[4]);
  assert.ok(way(more).length > 10);
  const less = removeOutlinePoint(more, 4);
  assert.deepEqual(way(less), way(curve));
  // Three points are the fewest.
  const three = removeOutlinePoint(curve, 0);
  assert.equal(three.points.length, 3);
  assert.equal(removeOutlinePoint(three, 0), three);
});

test('a point made smooth has handles; a handle moved bends the outline; turned shapes are changed where they are seen', () => {
  const curve = free(toFreeCurve(shape('rectangle', 0, 0, 200, 100)));
  assert.deepEqual(outlineHandleDots(curve, 1), []);
  const smooth = toggleOutlinePoint(curve, 1);
  const dots = outlineHandleDots(smooth, 1);
  assert.deepEqual(dots.map((d) => d.which), ['in', 'out']);
  assert.ok(near(dots[0].from, [200, 0]));
  const bent = moveOutlineHandle(smooth, 1, 'out', [260, 40], true);
  assert.ok(bounds(bent).width > 200);
  assert.equal(toggleOutlinePoint(smooth, 1).handles?.[1], null);
  // Turned: a point put where the pointer is seen stays there, and the other points are seen where they were.
  const turned = { ...curve, angle: 0.5 };
  const seen = (el: FreeshapeElement, i: number): Point => rotatePoint([el.x + el.points[i][0], el.y + el.points[i][1]], centerOf(el), el.angle);
  const was = seen(turned, 1);
  const pulled = moveOutlinePoint(turned, 2, [300, 200]);
  assert.ok(near(seen(pulled, 2), [300, 200], 1e-6), JSON.stringify(seen(pulled, 2)));
  assert.ok(near(seen(pulled, 1), was, 1e-6));
});

test('a curve freeshape is resized with its handles, and kept by a file; an old freeshape reads as it did', () => {
  const curve = free(toFreeCurve(shape('ellipse', 0, 0, 200, 100)));
  const big = fitToBox(curve, bounds(curve), { x: 0, y: 0, width: 400, height: 100 });
  assert.ok(Math.abs(bounds(big).width - 400) < 1e-6);
  const again = parse(serialize([curve], DEFAULT_APP_STATE));
  assert.ok(again.ok);
  assert.deepEqual(again.elements[0], curve);
  // Damaged handles: all corners. A hand freeshape with handles written on it: they are dropped.
  const read = (el: unknown): DrawElement => { const got = parse(JSON.stringify({ type: 'konai-draw', version: 2, elements: [el], appState: DEFAULT_APP_STATE, files: {} })); assert.ok(got.ok); return got.elements[0]; };
  assert.equal(free(read({ ...curve, handles: [null] })).handles, undefined);
  assert.equal(free(read({ ...curve, form: 'hand' })).handles, undefined);
});

test('a cloud round a box holds the box, bulges out past it all the way round, and is the same each time', () => {
  const box = { x: 100, y: 100, width: 400, height: 200 };
  const cloud = cloudAround(box);
  assert.ok(cloud.points.length >= 6);
  assert.deepEqual(cloudAround(box), cloud);
  const flat = flattenCurve(cloud.points, cloud.handles, true);
  for (const [x, y] of [[100, 100], [500, 100], [500, 300], [100, 300], [300, 200]]) assert.ok(insidePolygon(x, y, flat), `${x}, ${y}`);
  const xs = flat.map((p) => p[0]), ys = flat.map((p) => p[1]);
  assert.ok(Math.min(...xs) < 72 && Math.max(...xs) > 528 && Math.min(...ys) < 72 && Math.max(...ys) > 328);
  // Not far out either: within 90 of the box.
  assert.ok(Math.min(...xs) > 10 && Math.max(...xs) < 590 && Math.min(...ys) > 10 && Math.max(...ys) < 390);
  // A small box still gets a cloud with an inside.
  const small = cloudAround({ x: 0, y: 0, width: 20, height: 10 });
  assert.ok(insidePolygon(10, 5, flattenCurve(small.points, small.handles, true)));
});
