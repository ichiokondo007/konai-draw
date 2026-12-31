// The triangle's four directions in use: clicks, line ends, its text, its free curve and what is drawn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from '../src/core/elements.ts';
import { bindableAt, edgePoint } from '../src/core/bindings.ts';
import { toFreeCurve } from '../src/core/curveShape.ts';
import { hitTest } from '../src/core/hit.ts';
import { labelArea, labelBoxes, labelsFit } from '../src/core/labels.ts';
import type { BraceDirection, DrawElement, Point, ShapeElement } from '../src/core/types.ts';

const measure = (t: string, size: number) => t.length * size * 0.6;
/** A triangle in the box 100, 100, 200 × 120 (its centre 200, 160). */
const facing = (direction: BraceDirection, o: Partial<ShapeElement> = {}): ShapeElement => ({ ...createElement('rectangle', 100, 100), id: direction, width: 200, height: 120, shape: 'triangle', ...(direction === 'up' ? {} : { direction }), ...o });
const WAYS: BraceDirection[] = ['up', 'down', 'left', 'right'];
/** Its three corners, from its point round. */
const CORNERS: Record<BraceDirection, Point[]> = {
  up: [[200, 100], [300, 220], [100, 220]], down: [[200, 220], [100, 100], [300, 100]],
  left: [[100, 160], [300, 100], [300, 220]], right: [[300, 160], [100, 220], [100, 100]],
};
/** The box's corners a triangle facing each way holds: the two ends of its base. */
const HELD: Record<BraceDirection, string> = { up: 'bottomLeft,bottomRight', down: 'topLeft,topRight', left: 'topRight,bottomRight', right: 'topLeft,bottomLeft' };
const NEAR: [string, Point][] = [['topLeft', [106, 104]], ['topRight', [294, 104]], ['bottomLeft', [106, 216]], ['bottomRight', [294, 216]]];

test('clicks: a filled triangle is hit inside its three sides, whichever way it faces', () => {
  for (const way of WAYS) {
    const el = facing(way, { backgroundColor: '#ffc9c9' });
    assert.equal(NEAR.filter(([, [x, y]]) => hitTest(el, x, y, 1)).map(([name]) => name).join(), HELD[way], way);
    assert.ok(hitTest(el, 200, 160, 1), `${way}: its middle`);
    // Hollow: on its sides only.
    const hollow = facing(way);
    const [a, b] = CORNERS[way];
    assert.ok(hitTest(hollow, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 2) && !hitTest(hollow, 200, 160, 2), `${way}: hollow`);
  }
});

test('line ends: a line toward a triangle ends on its sides, whichever way it faces', () => {
  // Toward its centre from beyond the box's top-left and top-right corners: on a corner it has, else on the side between.
  const from: [Point, Point, Point][] = [[[-100, -20], [100, 100], [500 / 3, 140]], [[500, -20], [300, 100], [700 / 3, 140]]];
  const corner: Record<BraceDirection, boolean[]> = { up: [false, false], down: [true, true], left: [false, true], right: [true, false] };
  for (const way of WAYS) {
    from.forEach(([toward, onCorner, onSide], i) => {
      const p = edgePoint(facing(way), toward, 0), want = corner[way][i] ? onCorner : onSide;
      assert.ok(p && Math.hypot(p[0] - want[0], p[1] - want[1]) < 0.5, `${way} from ${toward}: ${p} for ${want}`);
    });
    // A big one takes an end near its sides only: the box's corner it does not hold takes none.
    const big = facing(way, { width: 600, height: 400 });
    const taken = ([[104, 104], [696, 104], [104, 496], [696, 496]] as Point[]).map((p) => bindableAt([big], p, 8) === big);
    assert.deepEqual(taken, NEAR.map(([name]) => HELD[way].split(',').includes(name)), way);
  }
});

test('text: the middle label sits in the half toward the base, whichever way it faces', () => {
  const room: Record<BraceDirection, number[]> = { up: [150, 160, 100, 54], down: [150, 106, 100, 54], left: [200, 130, 90, 60], right: [110, 130, 90, 60] };
  for (const way of WAYS) {
    const el = facing(way, { labels: { center: 'API' } });
    const a = labelArea(el, 'center');
    [a.x, a.y, a.width, a.height].forEach((v, i) => assert.ok(Math.abs(v - room[way][i]) < 1e-6, `${way}: ${JSON.stringify(a)}`));
    const [box] = labelBoxes(el, measure);
    assert.ok(box.x >= a.x - 0.01 && box.x + box.width <= a.x + a.width + 0.01 && box.y >= a.y - 0.01 && box.y + box.height <= a.y + a.height + 0.01, `${way}: ${JSON.stringify(box)}`);
    assert.ok(labelsFit(el, measure), way);
  }
  // Three lines of text fit a triangle facing left or right (60 high there), not one facing up or down (54).
  const tall = (way: BraceDirection) => labelsFit(facing(way, { labels: { center: 'a\nb\nc' }, labelSize: 16 }), measure);
  assert.deepEqual(WAYS.map(tall), [false, false, true, true]);
});

test('a free curve made of a triangle goes through its three corners, whichever way it faces', () => {
  for (const way of WAYS) {
    const curve = toFreeCurve(facing(way));
    assert.ok(curve && curve.type === 'freeshape' && curve.form === 'curve');
    const got = curve.points.map(([x, y]): Point => [curve.x + x, curve.y + y]);
    assert.equal(got.length, 3, way);
    for (const c of CORNERS[way]) assert.ok(got.some((p) => Math.hypot(p[0] - c[0], p[1] - c[1]) < 0.01), `${way}: ${JSON.stringify(got)}`);
  }
});

test('what is drawn: a triangle’s lines run between its three corners, whichever way it faces', async () => {
  (globalThis as { Path2D?: unknown }).Path2D ??= class { moveTo() { /* a path nobody draws */ } lineTo() { /* nor this */ } quadraticCurveTo() { /* nor this */ } closePath() { /* nor this */ } };
  // (Named so that the type check of the tests, which knows no page, does not follow them.)
  const [roughName, renderName] = ['roughjs', '../src/render.ts'];
  const rough = (await import(roughName)).default;
  const { drawElement } = await import(renderName);
  const nothing = new Proxy({}, {
    get: (_t, name) => (name === 'measureText' ? (text: string) => ({ width: text.length * 8 }) : name === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : () => undefined),
    set: () => true,
  }) as CanvasRenderingContext2D;
  type Drawn = { sets: { ops: { data: number[] }[] }[] };
  for (const way of WAYS) {
    const drawn: Drawn[] = [];
    drawElement(nothing, { generator: rough.generator(), draw: (d: Drawn) => { drawn.push(d); } }, { ...facing(way), roughness: 0 } as DrawElement);
    const points: Point[] = drawn.flatMap((d) => d.sets.flatMap((s) => s.ops.flatMap((op) => op.data.flatMap((v, i, all): Point[] => (i % 2 ? [] : [[v, all[i + 1]]])))));
    const at = ([x, y]: Point): boolean => points.some((p) => Math.hypot(p[0] - x, p[1] - y) < 4);
    assert.ok(points.length > 3 && CORNERS[way].every(at), `${way}: its corners are drawn`);
    // (The box's corners it does not hold are not.)
    assert.equal(([[100, 100], [300, 100], [100, 220], [300, 220]] as Point[]).filter(at).length, 2, way);
  }
});
