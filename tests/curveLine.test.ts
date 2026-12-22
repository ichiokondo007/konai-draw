// A line's curve shaped by hand: its points and handles (see route.ts, bindings.ts, bezier.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_STYLE, bounds, createElement, sizeFromDrag } from '../src/core/elements.ts';
import { curveDots, insertWaypoint, moveCurveHandle, moveWaypoint, removeWaypoint, toggleCurvePoint, updateBoundArrows, waypointHandles } from '../src/core/bindings.ts';
import { isShaped, lineOutline, linePath, shaped, unshaped, withRoute } from '../src/core/route.ts';
import { arrowheadPoints } from '../src/core/arrowheads.ts';
import { lineLabelLayout } from '../src/core/labels.ts';
import { fitToBox, hitTest, move } from '../src/core/hit.ts';
import { outerBounds, rotateElements } from '../src/core/rotate.ts';
import { parse, serialize, DEFAULT_APP_STATE } from '../src/core/scene.ts';
import { applyStyleTo } from '../src/core/clipboard.ts';
import { applyOps } from '../src/core/ops.ts';
import type { CurveHandle, DrawElement, LinearElement, Point, ShapeElement } from '../src/core/types.ts';

const near = (a: Point, b: Point, eps = 1e-6) => Math.abs(a[0] - b[0]) < eps && Math.abs(a[1] - b[1]) < eps;
const box = (id: string, x: number, y: number, w = 100, h = 60): ShapeElement => ({ ...sizeFromDrag(createElement('rectangle', 0, 0), x, y, x + w, y + h), id });
const arrow = (id: string, pts: Point[], o: Partial<LinearElement> = {}): LinearElement => {
  const [x0, y0] = pts[0];
  const el = { ...createElement('arrow', x0, y0), id, x: x0, y: y0, points: pts.map(([x, y]): Point => [x - x0, y - y0]), ...o };
  return { ...el, width: bounds(el).width, height: bounds(el).height };
};
const abs = (el: LinearElement): Point[] => el.points.map(([px, py]): Point => [el.x + px, el.y + py]);
const asLine = (el: DrawElement | undefined): LinearElement => { assert.ok(el && (el.type === 'arrow' || el.type === 'line')); return el; };
const measure = (t: string, size: number) => t.length * size * 0.6;

/** A curve between two free ends, laid out (the automatic S). */
const autoCurve = (): LinearElement => asLine(updateBoundArrows([arrow('a', [[0, 0], [200, 100]], { route: 'curve' })])[0]);

test('a curve worked out from its ends has its middle as the one dot; pulling it shapes the curve through that point', () => {
  const auto = autoCurve();
  assert.equal(auto.points.length, 25);
  assert.equal(isShaped(auto), false);
  const dots = waypointHandles(auto, 24);
  assert.deepEqual(dots.map((d) => [d.index, d.virtual]), [[1, true]]);
  assert.ok(near(dots[0].point, [100, 50]), JSON.stringify(dots[0].point));
  const pulled = insertWaypoint(auto, 1, [100, 120]);
  assert.ok(isShaped(pulled));
  assert.equal(pulled.points.length, 3);
  assert.ok(near(abs(pulled)[1], [100, 120]));
  // The curve runs through the point it was pulled to, and still starts and ends where it did.
  const way = lineOutline(pulled);
  assert.ok(near(way[0], [0, 0]) && near(way[way.length - 1], [200, 100]));
  assert.ok(way.some((p) => near(p, [100, 120])));
  // Its dots now: the point, and a middle on each side of it.
  assert.deepEqual(waypointHandles(pulled, 24).map((d) => [d.index, d.virtual]), [[1, true], [1, false], [2, true]]);
});

test('an automatic curve taken as a shaped one looks the same; a point put in at its middle keeps the shape', () => {
  const auto = autoCurve();
  const same = shaped(auto);
  assert.equal(same.points.length, 2);
  const a = lineOutline(auto), b = lineOutline(same);
  // Every point of the automatic curve lies on the shaped one (within a hair).
  for (const p of a) assert.ok(b.some((q, i) => i > 0 && distToSeg(p, b[i - 1], q) < 0.6), JSON.stringify(p));
  const cut = insertWaypoint(auto, 1, null);
  for (const p of a) assert.ok(lineOutline(cut).some((q, i, all) => i > 0 && distToSeg(p, all[i - 1], q) < 0.6), JSON.stringify(p));
});

function distToSeg(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

test('a shaped curve is drawn as cubics; its box holds its bulge; it is clicked on the curve and not beside it', () => {
  const curve: LinearElement = arrow('c', [[0, 0], [200, 0]], { route: 'curve', handles: [[0, 0, 0, 80], [0, 80, 0, 0]] });
  assert.equal(linePath(curve), 'M 0 0 C 0 80 200 80 200 0');
  const b = bounds(curve);
  assert.ok(b.height > 59 && b.height < 61, String(b.height));
  assert.equal(curve.height, b.height);
  // The curve's lowest point is (100, 60).
  assert.ok(hitTest(curve, 100, 60, 4));
  assert.ok(!hitTest(curve, 100, 0, 4));
});

test('an arrowhead points along the curve\'s end, and the label sits on the curve\'s middle', () => {
  const curve: LinearElement = arrow('c', [[0, 0], [200, 0]], { route: 'curve', handles: [[0, 0, 0, 80], [0, 80, 0, 0]], label: 'x', labelSide: 'on' });
  const head = arrowheadPoints(curve, 'end');
  assert.ok(head);
  // The curve comes up into the end from below: the head's back corners are below the tip.
  assert.ok(head[1][1] > 10 && head[2][1] > 10, JSON.stringify(head));
  const label = lineLabelLayout(curve, measure);
  assert.ok(label && Math.abs(label.x - 100) < 1 && label.y > 40 && label.y < 60, JSON.stringify(label));
});

test('a straight line with waypoints made a curve runs smoothly through them; made straight again it keeps them', () => {
  const bent = arrow('b', [[0, 0], [100, 80], [200, 0]]);
  const curve = withRoute(bent, 'curve');
  assert.ok(isShaped(curve));
  assert.deepEqual(curve.points, bent.points);
  assert.ok(lineOutline(curve).some((p) => near(p, [100, 80])));
  const back = withRoute(curve, 'straight');
  assert.deepEqual(back.points, bent.points);
  assert.equal(back.handles, undefined);
  // Through the style panel's rule too; an elbow drops the handles and is laid out from its ends.
  const styled = applyStyleTo(bent, { route: 'curve' });
  assert.ok(isShaped(styled));
  const elbow = asLine(updateBoundArrows([applyStyleTo(styled, { route: 'elbow' })])[0]);
  assert.equal(elbow.handles, undefined);
  // A two-point straight line made a curve is the automatic one; a shaped curve made automatic keeps its ends.
  assert.equal(withRoute(arrow('s', [[0, 0], [100, 0]]), 'curve').handles, undefined);
  const auto = unshaped(curve);
  assert.deepEqual([auto.points, auto.handles, auto.route], [[[0, 0], [200, 0]], undefined, 'curve']);
});

test('a point moves with its handles; a handle moved keeps the point smooth, or with mirror off makes a corner', () => {
  const curve = withRoute(arrow('b', [[0, 0], [100, 80], [200, 0]]), 'curve');
  const moved = moveWaypoint(curve, 1, [100, 120]);
  assert.deepEqual(moved.handles, curve.handles);
  assert.ok(near(abs(moved)[1], [100, 120]));
  const dots = curveDots(curve, 1);
  assert.deepEqual(dots.map((d) => d.which), ['in', 'out']);
  const out = dots[1];
  const bentMore = moveCurveHandle(curve, 1, 'out', [out.from[0], out.from[1] + 50], true);
  const h = bentMore.handles?.[1];
  assert.ok(h && near([h[2], h[3]], [0, 50]) && Math.abs(h[0]) < 1e-6 && h[1] < 0, JSON.stringify(h));
  const corner = moveCurveHandle(curve, 1, 'out', [out.from[0], out.from[1] + 50], false);
  assert.deepEqual([corner.handles?.[1]?.[0], corner.handles?.[1]?.[1]], [curve.handles?.[1]?.[0], curve.handles?.[1]?.[1]]);
  // An end has no dots until it has a handle; a point toggled is a corner, toggled again smooth.
  assert.deepEqual(curveDots(curve, 0), []);
  const sharp = toggleCurvePoint(curve, 1);
  assert.equal(sharp.handles?.[1], null);
  assert.equal(linePath(sharp), 'M 0 0 L 100 80 L 200 0');
  assert.deepEqual(toggleCurvePoint(sharp, 1).handles, curve.handles);
  const endHandle = toggleCurvePoint(curve, 0).handles?.[0];
  assert.ok(endHandle && near([endHandle[2], endHandle[3]], [100 / 3, 80 / 3]) && endHandle[0] === 0 && endHandle[1] === 0);
});

test('a point taken away leaves a shaped curve through the rest', () => {
  const curve = withRoute(arrow('b', [[0, 0], [100, 80], [200, 0], [300, 80]]), 'curve');
  const less = removeWaypoint(curve, 1);
  assert.ok(isShaped(less));
  assert.deepEqual(abs(less), [[0, 0], [200, 0], [300, 80]]);
  assert.equal(less.handles?.length, 3);
});

test('tied ends follow their shapes, the points between and the handles\' tips stay; laid out twice it does not move', () => {
  const a = box('A', 0, 0), b = box('B', 400, 0);
  const line = withRoute(arrow('l', [[100, 30], [250, 150], [400, 30]], { startBinding: { elementId: 'A' }, endBinding: { elementId: 'B' } }), 'curve');
  const first = updateBoundArrows([a, b, line]);
  const once = asLine(first[2]);
  assert.ok(near(abs(once)[1], [250, 150]));
  // Again: the very same element (nothing trembles).
  const again = updateBoundArrows(first);
  assert.equal(again[2], once);
  // The start's handle pulled out, then its shape moved: the end is on the shape, the handle's tip where it was.
  const pulled = asLine(updateBoundArrows([a, b, moveCurveHandle(toggleCurvePoint(once, 0), 0, 'out', [150, 200], true)])[2]);
  const tipBefore: Point = [pulled.x + (pulled.handles?.[0]?.[2] ?? 0), pulled.y + (pulled.handles?.[0]?.[3] ?? 0)];
  assert.ok(near(tipBefore, [150, 200], 1e-6), JSON.stringify(tipBefore));
  const movedShapes = updateBoundArrows([move(a, -80, 40), b, pulled]);
  const after = asLine(movedShapes[2]);
  const tipAfter: Point = [after.x + (after.handles?.[0]?.[2] ?? 0), after.y + (after.handles?.[0]?.[3] ?? 0)];
  assert.ok(near(tipAfter, [150, 200], 1e-6), JSON.stringify(tipAfter));
  assert.ok(!near(abs(after)[0], abs(pulled)[0]));
  assert.ok(near(abs(after)[1], [250, 150]));
  assert.equal(updateBoundArrows(movedShapes)[2], after);
});

test('a shaped curve is resized and turned with its handles', () => {
  const curve: LinearElement = arrow('c', [[0, 0], [200, 0]], { route: 'curve', handles: [[0, 0, 0, 80], [0, 80, 0, 0]] });
  const from = bounds(curve);
  const big = fitToBox(curve, from, { x: from.x, y: from.y, width: from.width * 2, height: from.height * 3 });
  assert.deepEqual(big.handles, [[0, 0, 0, 240], [0, 240, 0, 0]]);
  assert.ok(Math.abs(bounds(big).height - 180) < 1e-6);
  // Turned a quarter and tied to nothing, it keeps its angle; its outer box is that of the turned curve.
  const [turned] = rotateElements([curve], new Set(['c']), [100, 30], Math.PI / 2);
  const o = outerBounds(turned);
  assert.ok(Math.abs(o.width - 60) < 1e-6 && Math.abs(o.height - 200) < 1e-6, JSON.stringify(o));
  // A waypoint moved folds the angle in, turning the handles with the points.
  const three = insertWaypoint(turned, 1, null);
  assert.equal(three.angle, 0);
  const way = lineOutline(three);
  const xs = way.map((p) => p[0]), ys = way.map((p) => p[1]);
  assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - 60) < 1e-6 && Math.abs(Math.max(...ys) - Math.min(...ys) - 200) < 1e-6);
});

test('handles are kept by a file, dropped where they do not belong, and an old curve reads as it always did', () => {
  const curve: LinearElement = arrow('c', [[0, 0], [100, 50], [200, 0]], { route: 'curve', handles: [null, [-30, 0, 30, 0], null] });
  const read = (els: unknown[]): DrawElement[] => {
    const got = parse(JSON.stringify({ type: 'konai-draw', version: 2, elements: els, appState: DEFAULT_APP_STATE, files: {} }));
    assert.ok(got.ok);
    return got.elements;
  };
  const again = parse(serialize([curve], DEFAULT_APP_STATE));
  assert.ok(again.ok);
  assert.deepEqual(asLine(again.elements[0]).handles, curve.handles);
  // On a straight line, of the wrong length, or damaged: none.
  const hs: (CurveHandle | null)[] = [null, [-30, 0, 30, 0], null];
  assert.equal(asLine(read([{ ...curve, route: 'straight', handles: hs }])[0]).handles, undefined);
  assert.equal(asLine(read([{ ...curve, handles: [null, null] }])[0]).handles, undefined);
  assert.equal(asLine(read([{ ...curve, handles: [null, [1, 2, 'x', 4], null] }])[0]).handles, undefined);
  // An old file's curve: no handles, its points as they were.
  const old = asLine(read([{ ...autoCurve() }])[0]);
  assert.equal(old.handles, undefined);
  assert.equal(old.points.length, 25);
});

test('a layout works a shaped curve out from its ends again', () => {
  const a = { ...box('A', 0, 0), key: 'a' }, b = { ...box('B', 0, 300), key: 'b' };
  const line = withRoute(arrow('l', [[50, 60], [200, 180], [50, 300]], { startBinding: { elementId: 'A' }, endBinding: { elementId: 'B' } }), 'curve');
  const r = applyOps([a, b, line], [{ op: 'layout', ids: ['a', 'b'] }], { measure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => 0.5 });
  assert.ok(r.ok, r.ok ? '' : r.error);
  const out = asLine(r.elements.find((el) => el.id === 'l'));
  assert.equal(out.handles, undefined);
  assert.equal(out.route, 'curve');
  assert.equal(out.points.length, 25);
});
