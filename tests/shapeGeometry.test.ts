// The added box shapes in use: line ends on their outlines, clicks, and where their text goes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from '../src/core/elements.ts';
import { BIND_GAP, bindableAt, edgePoint, sidePoint, updateBoundArrows, endPoints } from '../src/core/bindings.ts';
import { distToPolyline, hitTest, insidePolygon } from '../src/core/hit.ts';
import { labelArea, labelBoxes, labelsFit } from '../src/core/labels.ts';
import { centerOf, rotatePoint } from '../src/core/rotate.ts';
import { BOX_SHAPES, shapeOutline, shapeTextBox } from '../src/core/shapes.ts';
import type { Box, BoxShape, LinearElement, Point, ShapeElement, Side } from '../src/core/types.ts';

const measure = (t: string, size: number) => t.length * size * 0.6;
const shaped = (shape: BoxShape, o: Partial<ShapeElement> = {}): ShapeElement => ({ ...createElement('rectangle', 100, 100), id: shape, width: 200, height: 120, shape, ...o });
const boxOf = (el: ShapeElement): Box => ({ x: el.x, y: el.y, width: el.width, height: el.height });
const outlineOf = (el: ShapeElement): Point[] => shapeOutline(el.shape ?? 'hexagon', boxOf(el));
/** How far a point is from the shape's outline (unturned), and whether it is inside. */
const toOutline = (el: ShapeElement, p: Point) => ({ dist: distToPolyline(p[0], p[1], outlineOf(el), true), inside: insidePolygon(p[0], p[1], outlineOf(el)) });
const DIRECTIONS: Point[] = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1], [2, 1], [-1, 3]];

test('a line from any direction ends on the outline, the gap outside it', () => {
  for (const shape of BOX_SHAPES) {
    const el = shaped(shape);
    const [cx, cy] = centerOf(el);
    for (const [dx, dy] of DIRECTIONS) {
      const p = edgePoint(el, [cx + dx * 1000, cy + dy * 1000], BIND_GAP);
      assert.ok(p, `${shape} ${dx},${dy}`);
      const { dist, inside } = toOutline(el, p);
      // The gap is along the line, so on a slanted edge the end is a little nearer than the gap, never inside.
      assert.ok(!inside && dist <= BIND_GAP + 0.01 && dist > 0.5, `${shape} from ${dx},${dy}: ${dist.toFixed(2)} px off, inside ${inside}`);
      const on = edgePoint(el, [cx + dx * 1000, cy + dy * 1000], 0);
      assert.ok(on && toOutline(el, on).dist < 0.01, `${shape}: with no gap it is on the outline`);
    }
    assert.equal(edgePoint(el, [cx + 1, cy + 1], 0), null, `${shape}: aimed from inside, no end`);
  }
  // A hexagon's left point is its box's left middle; its top-left corner is not on it.
  const hex = shaped('hexagon');
  assert.deepEqual(edgePoint(hex, [-1000, 160], 0)?.map(Math.round), [100, 160]);
  const corner = edgePoint(hex, [100 - 1000, 100 - 600], 0);
  assert.ok(corner && corner[0] > 105 && corner[1] > 100.5, 'cut off the corner');
});

test('an end on a side sits on the outline at its place along the side', () => {
  const sides: Side[] = ['top', 'right', 'bottom', 'left'];
  for (const shape of BOX_SHAPES) {
    const el = shaped(shape);
    for (const side of sides) {
      for (const at of [0.25, 0.5, 0.75]) {
        const p = sidePoint(el, side, at, BIND_GAP);
        const { dist, inside } = toOutline(el, p);
        assert.ok(!inside && dist <= BIND_GAP + 0.01, `${shape} ${side} ${at}: ${dist.toFixed(2)} px off`);
        // Along the side where it was asked.
        if (side === 'top' || side === 'bottom') assert.ok(Math.abs(p[0] - (el.x + at * el.width)) < 0.01, `${shape} ${side} ${at}: x ${p[0]}`);
        else assert.ok(Math.abs(p[1] - (el.y + at * el.height)) < 0.01, `${shape} ${side} ${at}: y ${p[1]}`);
        if (side === 'top') assert.ok(p[1] < el.y + el.height / 2);
        if (side === 'right') assert.ok(p[0] > el.x + el.width / 2);
      }
    }
  }
  // A trapezoid's top is narrower than its box: an end at the top's left quarter of the box is on the slanted side.
  const trap = shaped('trapezoid');
  assert.ok(sidePoint(trap, 'left', 0.5, 0)[0] > trap.x + 10, 'the left side leans in at its middle');
  assert.equal(Math.round(sidePoint(trap, 'top', 0.5, 0)[1]), trap.y);
});

test('a turned shape: ends turn with it', () => {
  for (const shape of BOX_SHAPES) {
    const el = shaped(shape, { angle: Math.PI / 6 });
    const c = centerOf(el);
    for (const [dx, dy] of DIRECTIONS.slice(0, 8)) {
      const p = edgePoint(el, [c[0] + dx * 1000, c[1] + dy * 1000], BIND_GAP);
      assert.ok(p);
      const back = rotatePoint(p, c, -Math.PI / 6);
      const { dist, inside } = toOutline(el, back);
      assert.ok(!inside && dist <= BIND_GAP + 0.01, `${shape}: ${dist.toFixed(2)}`);
    }
  }
});

test('connected arrows follow a shape to its outline', () => {
  const cloud = shaped('cloud');
  const other: ShapeElement = { ...createElement('rectangle', 600, 100), id: 'r', width: 100, height: 120 };
  const arrow: LinearElement = { ...createElement('arrow', 0, 0), id: 'a', points: [[0, 0], [10, 0]], startBinding: { elementId: 'cloud' }, endBinding: { elementId: 'r' } };
  const [, , moved] = updateBoundArrows([cloud, other, arrow]);
  assert.ok(moved.type === 'arrow');
  const [start] = endPoints(moved);
  const { dist, inside } = toOutline(cloud, start);
  assert.ok(!inside && dist <= BIND_GAP + 0.01);
  assert.ok(start[0] < cloud.x + cloud.width, 'short of the box’s right edge: the cloud is narrower there');
  // An end dropped in the cut-off corner of a big hexagon binds only near its outline.
  const big = shaped('hexagon', { width: 600, height: 400 });
  assert.equal(bindableAt([big], [102, 102], 8), null);
  assert.equal(bindableAt([big], [100 + 600 * 0.15, 100], 8), big);
});

test('clicks: inside the outline when filled, near it when not', () => {
  for (const shape of ['hexagon', 'pill', 'parallelogram', 'trapezoid', 'cloud'] as const) {
    const filled = shaped(shape, { backgroundColor: '#ffc9c9' });
    assert.ok(hitTest(filled, 200, 160), `${shape}: its middle`);
    assert.ok(!hitTest(filled, 102, 102, 1), `${shape}: its box's corner is not it`);
    const hollow = shaped(shape);
    assert.ok(!hitTest(hollow, 200, 160), `${shape}: hollow, the middle is empty`);
    const [x, y] = outlineOf(hollow)[0];
    assert.ok(hitTest(hollow, x, y), `${shape}: on its outline`);
  }
  // A cylinder, a person and a document are hit as their boxes are.
  assert.ok(hitTest(shaped('cylinder', { backgroundColor: '#ffc9c9' }), 105, 160) && hitTest(shaped('person'), 100, 160));
});

test('text: the middle label goes where the shape has room; the others stay at the box’s edges', () => {
  for (const shape of BOX_SHAPES) {
    const el = shaped(shape, { labels: { center: 'API', topLeft: 'v2' } });
    assert.deepEqual(labelArea(el, 'center'), shapeTextBox(shape, boxOf(el)), shape);
    assert.deepEqual(labelArea(el, 'topLeft'), boxOf(el), shape);
    const [center] = labelBoxes(el, measure);
    const t = shapeTextBox(shape, boxOf(el));
    assert.ok(center.x >= t.x - 0.01 && center.x + center.width <= t.x + t.width + 0.01 && center.y >= t.y - 0.01 && center.y + center.height <= t.y + t.height + 0.01, `${shape}: ${JSON.stringify(center)} in ${JSON.stringify(t)}`);
    assert.ok(labelsFit(el, measure), shape);
  }
  const person = shaped('person', { labels: { center: 'User' } });
  assert.ok(labelBoxes(person, measure)[0].y > person.y + person.height * 0.6, "a person's text is under the figure");
  // A plain rectangle is as before.
  const plain: ShapeElement = { ...createElement('rectangle', 100, 100), id: 'p', width: 200, height: 120, labels: { center: 'API' } };
  assert.deepEqual(labelArea(plain, 'center'), boxOf(plain));
  assert.ok(labelsFit(plain, measure));
  // Too much text for the shape's room: it does not fit (the box itself would hold it).
  const long = 'a long label that needs several lines to be written out in full';
  assert.ok(!labelsFit(shaped('cloud', { width: 140, height: 90, labels: { center: long } }), measure));
  assert.ok(!labelsFit({ ...plain, width: 60, height: 30, labels: { center: long } }, measure));
});
