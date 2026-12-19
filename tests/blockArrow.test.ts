import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ELEMENT_TYPES, STYLE_SECTIONS, createElement } from '../src/core/elements.ts';
import {
  DEFAULT_BLOCK_ARROW_STYLE, DEFAULT_HEAD_RATIO, DEFAULT_SHAFT_RATIO, HEAD_RATIO_RANGE, SHAFT_RATIO_RANGE,
  blockArrowFromDrag, blockArrowHandles, blockArrowIsClick, blockArrowPoints, createBlockArrow, dragBlockArrowHandle, headLength,
  readBlockArrowStyle, pickBlockArrowHandle, blockArrowHandlesAt, HANDLE_INSET,
} from '../src/core/blockArrow.ts';
import { parse, serialize } from '../src/core/scene.ts';
import { hitTest, eraserHits, resizeRotated } from '../src/core/hit.ts';
import { isBindable, bindableAt, edgePoint } from '../src/core/bindings.ts';
import { pickStyle, applyStyleTo } from '../src/core/clipboard.ts';
import { rotatePoint, centerOf } from '../src/core/rotate.ts';
import type { BlockArrowElement, Point } from '../src/core/types.ts';

const noRandom = (): number => 0;
const arrow = (o: Partial<BlockArrowElement> = {}): BlockArrowElement => ({ ...createBlockArrow(100, 100, {}, DEFAULT_BLOCK_ARROW_STYLE, noRandom), width: 200, height: 100, ...o });
const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) <= eps;
const nearPoint = (a: Point, b: Point, eps = 1e-9) => near(a[0], b[0], eps) && near(a[1], b[1], eps);

/** Where the tip (the point of the head) and the middle of the tail are drawn, turned. */
function tipAndTail(el: BlockArrowElement): [Point, Point] {
  const c = centerOf(el);
  return [rotatePoint([el.x + el.width, el.y + el.height / 2], c, el.angle), rotatePoint([el.x, el.y + el.height / 2], c, el.angle)];
}

test('the block arrow is an element type with the rectangle\'s style rows, no corners, and its direction', () => {
  assert.ok(ELEMENT_TYPES.includes('blockArrow'));
  assert.deepEqual(STYLE_SECTIONS.blockArrow, ['strokeColor', 'backgroundColor', 'fillStyle', 'fillDensity', 'fillAngle', 'strokeWidth', 'strokeStyle', 'roughness', 'double', 'labelSize', 'opacity']);
  assert.deepEqual(HEAD_RATIO_RANGE, { min: 0.1, max: 0.9 });
  assert.deepEqual(SHAFT_RATIO_RANGE, { min: 0.1, max: 1 });
});

test('a new block arrow has the default head, shaft and one head, in the given style', () => {
  const el = createBlockArrow(10, 20, { strokeColor: '#e03131', backgroundColor: '#ffc9c9' }, { double: true }, noRandom);
  assert.equal(el.type, 'blockArrow');
  assert.deepEqual([el.x, el.y, el.width, el.height, el.angle], [10, 20, 0, 0, 0]);
  assert.equal(el.headRatio, DEFAULT_HEAD_RATIO);
  assert.equal(el.shaftRatio, DEFAULT_SHAFT_RATIO);
  assert.equal(DEFAULT_HEAD_RATIO, 0.35);
  assert.equal(DEFAULT_SHAFT_RATIO, 0.5);
  assert.equal(el.double, true);
  assert.equal(el.strokeColor, '#e03131');
  assert.equal(createBlockArrow(0, 0).double, false);
});

test('the next block arrow\'s direction is read field by field', () => {
  assert.deepEqual(DEFAULT_BLOCK_ARROW_STYLE, { double: false });
  assert.deepEqual(readBlockArrowStyle({ double: true }), { double: true });
  for (const bad of [null, undefined, 'x', 1, {}, { double: 'true' }, { double: 1 }]) assert.deepEqual(readBlockArrowStyle(bad), { double: false }, JSON.stringify(bad));
  assert.deepEqual(readBlockArrowStyle({ double: 'yes' }, { double: true }), { double: true });
});

test('a one-way arrow points along +x inside its box: shaft, then the head', () => {
  const pts = blockArrowPoints(arrow());
  // Head 0.35 × 200 = 70 long; shaft 0.5 × 100 = 50 thick round the middle (y 150).
  assert.deepEqual(pts, [[100, 125], [230, 125], [230, 100], [300, 150], [230, 200], [230, 175], [100, 175]]);
});

test('a two-way arrow has a head at each end', () => {
  const pts = blockArrowPoints(arrow({ double: true }));
  assert.deepEqual(pts, [[100, 150], [170, 100], [170, 125], [230, 125], [230, 100], [300, 150], [230, 200], [230, 175], [170, 175], [170, 200]]);
});

test('two heads are shrunk so they never overlap', () => {
  const el = arrow({ double: true, headRatio: 0.9 });
  assert.equal(headLength(el), 100);
  // The heads meet in the middle: no shaft left, and nothing crosses.
  assert.deepEqual(blockArrowPoints(el), [[100, 150], [200, 100], [300, 150], [200, 200]]);
  const shorter = blockArrowPoints(arrow({ double: true, headRatio: 0.45 }));
  const backs = shorter.map(([x]) => x).filter((x) => x !== 100 && x !== 300);
  assert.ok(Math.min(...backs.filter((x) => x >= 200)) >= Math.max(...backs.filter((x) => x <= 200)), JSON.stringify(shorter));
  // One head alone keeps its length.
  assert.equal(headLength(arrow({ headRatio: 0.9 })), 180);
  assert.equal(headLength(arrow({ double: true, headRatio: 0.3 })), 60);
});

test('a full-width shaft and repeated corners give no repeated points', () => {
  const pts = blockArrowPoints(arrow({ shaftRatio: 1 }));
  for (let i = 0; i < pts.length; i++) assert.ok(!nearPoint(pts[i], pts[(i + 1) % pts.length]), JSON.stringify(pts));
  assert.deepEqual(pts, [[100, 100], [230, 100], [300, 150], [230, 200], [100, 200]]);
});

test('dragging right, left, down or up puts the tail at the start and the tip at the end', () => {
  const el = createBlockArrow(0, 0, {}, DEFAULT_BLOCK_ARROW_STYLE, noRandom);
  const cases: [string, Point, Point, number][] = [
    ['right', [100, 100], [300, 160], 0],
    ['left', [300, 100], [100, 160], Math.PI],
    ['down', [100, 100], [160, 300], Math.PI / 2],
    ['up', [100, 300], [160, 100], (3 * Math.PI) / 2],
  ];
  for (const [name, [x0, y0], [x1, y1], angle] of cases) {
    const d = blockArrowFromDrag(el, x0, y0, x1, y1);
    assert.ok(near(d.angle, angle), `${name} angle ${d.angle}`);
    // Length along the drag's longer side, thickness the other.
    assert.equal(d.width, 200, name);
    assert.equal(d.height, 60, name);
    const [tip, tail] = tipAndTail(d);
    const along = Math.abs(x1 - x0) >= Math.abs(y1 - y0);
    // The tip and tail sit at the drag's ends along its main axis, on the middle of the other.
    const mid = along ? (y0 + y1) / 2 : (x0 + x1) / 2;
    if (along) {
      assert.ok(nearPoint(tip, [x1, mid], 1e-6) && nearPoint(tail, [x0, mid], 1e-6), `${name} ${tip} ${tail}`);
    } else {
      assert.ok(nearPoint(tip, [mid, y1], 1e-6) && nearPoint(tail, [mid, y0], 1e-6), `${name} ${tip} ${tail}`);
    }
    // The turned box covers the drag's box.
    const corners = [[d.x, d.y], [d.x + d.width, d.y], [d.x + d.width, d.y + d.height], [d.x, d.y + d.height]].map((p): Point => rotatePoint([p[0], p[1]], centerOf(d), d.angle));
    assert.ok(near(Math.min(...corners.map((p) => p[0])), Math.min(x0, x1), 1e-6) && near(Math.max(...corners.map((p) => p[1])), Math.max(y0, y1), 1e-6), name);
  }
});

test('a square drag points along x; a click is under 3 screen pixels both ways', () => {
  const el = createBlockArrow(0, 0);
  assert.equal(blockArrowFromDrag(el, 0, 0, 50, 50).angle, 0);
  assert.equal(blockArrowIsClick(blockArrowFromDrag(el, 0, 0, 2, 2), 1), true);
  assert.equal(blockArrowIsClick(blockArrowFromDrag(el, 0, 0, 0, 4), 1), false);
  assert.equal(blockArrowIsClick(blockArrowFromDrag(el, 0, 0, 2, 0), 2), false);
});

test('the yellow handles: head length at the head\'s inner corner, shaft width on the shaft\'s top edge', () => {
  const h = blockArrowHandles(arrow());
  assert.deepEqual(h.head, [230, 125]);
  assert.deepEqual(h.shaft, [165, 125]);
  const d = blockArrowHandles(arrow({ double: true }));
  assert.deepEqual(d.head, [230, 125]);
  assert.deepEqual(d.shaft, [200, 125]);
});

test('the yellow handles turn with the arrow', () => {
  const el = arrow({ angle: Math.PI / 2 });
  const h = blockArrowHandles(el);
  const c = centerOf(el);
  assert.ok(nearPoint(h.head, rotatePoint([230, 125], c, Math.PI / 2)), String(h.head));
  assert.ok(nearPoint(h.shaft, rotatePoint([165, 125], c, Math.PI / 2)), String(h.shaft));
});

test('the yellow handles keep clear of the frame edges by the inset given', () => {
  // Full shaft: the handles would sit on the top edge, where the resize handles are.
  const el = arrow({ shaftRatio: 1, headRatio: 0.5, double: true });
  const h = blockArrowHandles(el, 16);
  for (const p of [h.head, h.shaft]) assert.ok(p[0] >= 116 && p[0] <= 284 && p[1] >= 116 && p[1] <= 184, String(p));
  // A box too small for the inset puts them on its middle line.
  const thin = blockArrowHandles(arrow({ height: 20 }), 16);
  assert.equal(thin.head[1], 110);
});

test('dragging the head handle changes the head length, clamped', () => {
  const el = arrow();
  // Left 20 → head 70 + 20 = 90 → 0.45.
  assert.ok(near(dragBlockArrowHandle(el, 'head', -20, 37).headRatio, 0.45));
  assert.equal(dragBlockArrowHandle(el, 'head', -20, 37).shaftRatio, el.shaftRatio);
  assert.equal(dragBlockArrowHandle(el, 'head', -500, 0).headRatio, 0.9);
  assert.equal(dragBlockArrowHandle(el, 'head', 500, 0).headRatio, 0.1);
  // Two heads never pass the middle.
  assert.equal(dragBlockArrowHandle(arrow({ double: true }), 'head', -500, 0).headRatio, 0.5);
  // A two-way arrow saved with a long head starts from the head as drawn.
  assert.ok(near(dragBlockArrowHandle(arrow({ double: true, headRatio: 0.9 }), 'head', 20, 0).headRatio, 0.4));
});

test('dragging the shaft handle changes the shaft width, clamped', () => {
  const el = arrow();
  // Up 10 → half thickness 25 + 10 = 35 → 70 / 100.
  assert.ok(near(dragBlockArrowHandle(el, 'shaft', 13, -10).shaftRatio, 0.7));
  assert.equal(dragBlockArrowHandle(el, 'shaft', 0, -10).headRatio, el.headRatio);
  assert.equal(dragBlockArrowHandle(el, 'shaft', 0, -500).shaftRatio, 1);
  assert.equal(dragBlockArrowHandle(el, 'shaft', 0, 500).shaftRatio, 0.1);
});

test('handle drags follow the arrow\'s own axes when it is turned', () => {
  // Pointing down: the head handle moves up the screen to lengthen the head.
  const el = arrow({ angle: Math.PI / 2 });
  assert.ok(near(dragBlockArrowHandle(el, 'head', 0, -20).headRatio, 0.45));
  assert.ok(near(dragBlockArrowHandle(el, 'head', -20, 0).headRatio, 0.35));
  // The shaft's top edge is on the right of a downward arrow.
  assert.ok(near(dragBlockArrowHandle(el, 'shaft', 10, 0).shaftRatio, 0.7));
  // The box and angle are left alone.
  const d = dragBlockArrowHandle(el, 'shaft', 10, 0);
  assert.deepEqual([d.x, d.y, d.width, d.height, d.angle], [el.x, el.y, el.width, el.height, el.angle]);
});

test('a filled arrow is hit inside, an unfilled one only near its outline', () => {
  const filled = arrow({ backgroundColor: '#ffc9c9' });
  const empty = arrow();
  // Middle of the shaft.
  assert.equal(hitTest(filled, 150, 150), true);
  assert.equal(hitTest(empty, 150, 150), false);
  // On the shaft's top edge.
  assert.equal(hitTest(empty, 150, 126), true);
  // Inside the box but beside the shaft, away from every edge: not the arrow.
  assert.equal(hitTest(filled, 150, 108), false);
  assert.equal(hitTest(empty, 150, 108), false);
  // Inside the head.
  assert.equal(hitTest(filled, 260, 150), true);
  assert.equal(eraserHits(filled, 260, 150), true);
});

test('a turned arrow is hit where it is drawn', () => {
  const el = arrow({ backgroundColor: '#ffc9c9', angle: Math.PI / 2 });
  const c = centerOf(el);
  const at = (p: Point) => rotatePoint(p, c, Math.PI / 2);
  assert.equal(hitTest(el, ...at([150, 150])), true);
  assert.equal(hitTest(el, ...at([150, 108])), false);
  assert.equal(hitTest(el, 150, 150), hitTest(el, ...rotatePoint([150, 150], c, 0)));
});

test('block arrows bind on their box', () => {
  const el = { ...arrow(), id: 'ba' };
  assert.equal(isBindable(el), true);
  assert.equal(bindableAt([el], [150, 108], 8), el);
  // The edge point is on the box, not the outline of the arrow.
  const p = edgePoint(el, [100, 50], 0);
  assert.ok(p && near(p[1], 100, 1e-9), String(p));
});

test('resizing keeps the ratios', () => {
  const el = arrow({ headRatio: 0.6, shaftRatio: 0.3, double: true });
  const r = resizeRotated(el, 'e', 100, 0);
  assert.equal(r.width, 300);
  assert.deepEqual([r.headRatio, r.shaftRatio, r.double], [0.6, 0.3, true]);
});

test('style copy carries the direction to other block arrows only', () => {
  const from = arrow({ double: true, strokeColor: '#e03131' });
  const style = pickStyle(from);
  assert.equal(style.double, true);
  assert.equal(style.rounded, undefined);
  assert.equal(applyStyleTo(arrow(), style).double, true);
  const rect = createElement('rectangle', 0, 0);
  assert.equal('double' in applyStyleTo(rect, style), false);
});

test('a block arrow survives a file round trip', () => {
  const el = arrow({ id: 'ba-1', headRatio: 0.6, shaftRatio: 0.8, double: true, angle: 1 });
  const r = parse(serialize([el], {}));
  assert.ok(r.ok);
  assert.deepEqual(r.elements[0], el);
});

test('ratios out of range or broken, and a missing direction, read as the defaults', () => {
  const bad: unknown[] = [-1, 0, 0.05, 1.5, 'x', null, NaN, Infinity];
  for (const v of bad) {
    const r = parse(JSON.stringify({ type: 'konai-draw', version: 2, elements: [{ ...arrow(), headRatio: v, shaftRatio: v, double: 'yes' }] }));
    assert.ok(r.ok);
    const el = r.elements[0];
    assert.ok(el.type === 'blockArrow');
    assert.equal(el.headRatio, DEFAULT_HEAD_RATIO, String(v));
    assert.equal(el.shaftRatio, DEFAULT_SHAFT_RATIO, String(v));
    assert.equal(el.double, false);
  }
  // The edges of the ranges are kept.
  const edge = parse(JSON.stringify({ type: 'konai-draw', elements: [{ ...arrow(), headRatio: 0.9, shaftRatio: 0.1 }] }));
  assert.ok(edge.ok && edge.elements[0].type === 'blockArrow' && edge.elements[0].headRatio === 0.9 && edge.elements[0].shaftRatio === 0.1);
  // Nothing breaks when a damaged one is drawn as points.
  const broken = parse(JSON.stringify({ type: 'konai-draw', elements: [{ type: 'blockArrow', x: 0, y: 0 }] }));
  assert.ok(broken.ok && broken.elements[0].type === 'blockArrow');
  assert.ok(blockArrowPoints(broken.elements[0]).every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)));
});

test('a press near a yellow handle takes it, by screen pixels at any zoom', () => {
  const el = arrow();
  for (const zoom of [0.5, 1, 2]) {
    const h = blockArrowHandlesAt(el, zoom);
    assert.deepEqual(h, blockArrowHandles(el, HANDLE_INSET / zoom));
    assert.equal(pickBlockArrowHandle(el, h.head[0] + 5 / zoom, h.head[1], zoom), 'head');
    assert.equal(pickBlockArrowHandle(el, h.shaft[0], h.shaft[1] - 5 / zoom, zoom), 'shaft');
    assert.equal(pickBlockArrowHandle(el, h.shaft[0], h.shaft[1] - 9 / zoom, zoom), null);
  }
});

test('a straight drag gets a default thickness so the arrow is visible', () => {
  const base = createBlockArrow(0, 0);
  // 200 long, 2 across at 100%: thicker than nothing, centred on the drag line.
  const flat = blockArrowFromDrag(base, 0, 100, 200, 102, 1);
  assert.equal(flat.width, 200); assert.equal(flat.height, 40); assert.equal(flat.y + flat.height / 2, 101);
  // A short drag: at most 60% of its length.
  assert.equal(blockArrowFromDrag(base, 0, 0, 50, 0, 1).height, 30);
  // The threshold is in screen pixels: 10 across at 200% is 20 px, kept as drawn.
  assert.equal(blockArrowFromDrag(base, 0, 0, 200, 10, 2).height, 10);
  // A drag with a real thickness keeps it.
  assert.equal(blockArrowFromDrag(base, 0, 0, 200, 60, 1).height, 60);
  // Vertical too.
  assert.equal(blockArrowFromDrag(base, 100, 0, 101, 200, 1).height, 40);
});
