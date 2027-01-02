// Elbows and curves tied to shapes whose outline is not their box (a triangle, a box turned aslant, …): their ends reach it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineDots } from '../src/core/arrowheads.ts';
import { bendWay, endPoints, isLinear, pullEnd, remapBindings, unbindMissing, unbindUnmoved, updateBoundArrows } from '../src/core/bindings.ts';
import { createElement } from '../src/core/elements.ts';
import { distToPolyline, insidePolygon } from '../src/core/hit.ts';
import { applyOps } from '../src/core/ops.ts';
import { rotateElements, rotatePoint } from '../src/core/rotate.ts';
import { bendAt, bendHandle } from '../src/core/route.ts';
import { SHAPE_NAMES, boxShapeOf, directionOf, isBoxShape, shapeOutline } from '../src/core/shapes.ts';
import type { ShapeName } from '../src/core/shapes.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import type { DrawElement, LinearElement, Point, ShapeElement } from '../src/core/types.ts';

const shape = (id: string, name: ShapeName, x: number, y: number, extra: Partial<ShapeElement> = {}): ShapeElement => ({
  ...createElement(isBoxShape(name) ? 'rectangle' : name, x, y), id, width: 140, height: 110, ...(isBoxShape(name) ? { shape: name } : {}), ...extra }) as ShapeElement;
const wire = (route: 'elbow' | 'curve', extra: Partial<LinearElement> = {}): LinearElement => ({ ...createElement('arrow', 0, 0), id: 'l', route, points: [[0, 0], [1, 1]],
  startArrowhead: null, startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' }, ...extra }) as LinearElement;
const lineOf = (els: readonly DrawElement[], id = 'l'): LinearElement => { const el = els.find((e) => e.id === id); assert.ok(el && isLinear(el)); return el; };
const seen = (l: LinearElement): Point[] => l.points.map(([x, y]): Point => [l.x + x, l.y + y]);

/** How far `p` is outside the shape's outline, worked out from the outline alone. */
function off(el: ShapeElement, p: Point): number {
  const c: Point = [el.x + el.width / 2, el.y + el.height / 2], [x, y] = rotatePoint(p, c, -el.angle);
  const own = boxShapeOf(el), n = el.type === 'ellipse' ? 180 : 4;
  const outline = own ? shapeOutline(own, el, directionOf(el))
    : el.type === 'rectangle' ? [[el.x, el.y], [el.x + el.width, el.y], [el.x + el.width, el.y + el.height], [el.x, el.y + el.height]] satisfies Point[]
      : Array.from({ length: n }, (_, i): Point => [c[0] + Math.cos((i * 2 * Math.PI) / n) * el.width / 2, c[1] + Math.sin((i * 2 * Math.PI) / n) * el.height / 2]);
  const d = distToPolyline(x, y, outline, true);
  return insidePolygon(x, y, outline) ? -d : d;
}
const WAYS: Point[] = [[300, 0], [-300, 20], [20, 260], [30, -260], [260, 200]];

test('the ends of elbows and curves reach the outline of every shape, turned or not, with each head', () => {
  for (const name of SHAPE_NAMES) for (const angle of [0, 0.3, Math.PI / 4, 2]) for (const [x, y] of WAYS) for (const route of ['elbow', 'curve'] as const) for (const head of [null, 'arrow', 'dot'] as const) for (const side of [undefined, 'top'] as const) {
    const a = shape('a', name, 0, 0, { angle }), b = shape('b', 'triangle', x, y);
    const all = updateBoundArrows([a, b, wire(route, { startArrowhead: head, endArrowhead: head, endBinding: { elementId: 'b', ...(side ? { side } : {}) } })]);
    const l = lineOf(all), what = `${name} ${angle} ${x},${y} ${route} ${head} ${side}`;
    if (head === 'dot') {
      const [s, e] = lineDots(l);
      assert.ok(Math.abs(off(a, s.center) - a.strokeWidth / 2 - s.radius) < 0.5 && Math.abs(off(b, e.center) - b.strokeWidth / 2 - e.radius) < 0.5, `${what}: ${off(a, s.center)} ${off(b, e.center)}`);
    } else {
      const [s, e] = endPoints(l);
      for (const d of [off(a, s), off(b, e)]) assert.ok(d > 0.5 && d < 4.5, `${what}: ${d}`);
    }
    assert.equal(lineOf(updateBoundArrows(all)), l, `${what}: laid again, the same object`);
  }
});

test('moved, resized and turned (alone, or as a group with its line) the shapes keep their ends on them', () => {
  for (const route of ['elbow', 'curve'] as const) {
    let all: DrawElement[] = updateBoundArrows([shape('a', 'triangle', 0, 0), shape('b', 'diamond', 300, 60), wire(route)]);
    const held = (what: string): void => {
      const [s, e] = endPoints(lineOf(all));
      for (const [id, p] of [['a', s], ['b', e]] as const) { const d = off(all.find((el) => el.id === id) as ShapeElement, p); assert.ok(d > 0.5 && d < 4.5, `${route} ${what} ${id}: ${d}`); }
    };
    const change = (what: string, next: DrawElement[]): void => { all = updateBoundArrows(next); held(what); };
    held('made');
    change('moved', all.map((el) => (el.id === 'a' ? { ...el, x: -90, y: 210 } : el)));
    change('resized', all.map((el) => (el.id === 'a' ? { ...el, width: 260, height: 70 } as DrawElement : el)));
    change('turned', rotateElements(all, new Set(['b']), [370, 115], 0.6));
    change('group turned', rotateElements(all, new Set(['a', 'b', 'l']), [200, 150], 0.9));
  }
});

test('a line that already met its shape is laid as before; only the end is drawn on to a slanted side', () => {
  // A box and an ellipse: from side middle to side middle, 4 px out, to the last digit.
  const plain = lineOf(updateBoundArrows([shape('a', 'rectangle', 0, 0), shape('b', 'ellipse', 300, 200), wire('elbow')]));
  assert.deepEqual(seen(plain), [[144, 55], [220, 55], [220, 255], [296, 255]]);
  // To a triangle: the same turn, and its end runs on in (a quarter of its width).
  const slanted = lineOf(updateBoundArrows([shape('a', 'rectangle', 0, 0), shape('b', 'triangle', 300, 200), wire('elbow')]));
  assert.deepEqual(seen(slanted), [[144, 55], [220, 55], [220, 255], [331, 255]]);
  // An end on a port or on a side it names was on the outline already, and stays there.
  const ported = lineOf(updateBoundArrows([shape('a', 'triangle', 0, 0, { ports: [{ id: 'p', side: 'right' }] }), shape('b', 'rectangle', 300, 0), wire('elbow', { startBinding: { elementId: 'a', port: 'p' } })]));
  assert.deepEqual(seen(ported)[0], [105, 55]);
});

test('an elbow\'s turn is dragged to where the pointer is, with its ends further in than the boxes', () => {
  const all = updateBoundArrows([shape('a', 'triangle', 0, 0), shape('b', 'rectangle', 300, 200, { angle: 0.5 }), wire('elbow')]);
  const l = lineOf(all), at = bendHandle(l), way = bendWay(all, 'l');
  assert.ok(at && way);
  assert.ok(Math.abs(bendAt(l, at, way) - l.bend) < 1e-9, 'pressed without moving, it stays');
  const bent = bendHandle(lineOf(updateBoundArrows(all.map((el) => (el.id === 'l' ? { ...l, bend: bendAt(l, [at[0] + 20, 0], way) } : el)))));
  assert.ok(bent && Math.abs(bent[0] - at[0] - 20) < 1e-6);
  assert.equal(bendWay(updateBoundArrows([shape('a', 'rectangle', 0, 0), shape('b', 'rectangle', 300, 0), wire('elbow')]), 'l'), null);
});

test('a drawing at another scale (a released Mermaid diagram) and one made by operations reach too', () => {
  const small = updateBoundArrows([shape('a', 'triangle', 0, 0), shape('b', 'diamond', 300, 20, { angle: 0.4 }), wire('elbow', { pxScale: 0.5 })]);
  const [s, e] = endPoints(lineOf(small));
  for (const d of [off(small[0] as ShapeElement, s), off(small[1] as ShapeElement, e)]) assert.ok(d > 0.5 && d < 2.3, String(d));
  let n = 0;
  const made = applyOps([], [
    { op: 'create', element: { type: 'triangle', key: 'a', x: 0, y: 0 } }, { op: 'create', element: { type: 'parallelogram', key: 'b', x: 400, y: 30 } },
    { op: 'connect', key: 'c', from: 'a', to: 'b', route: 'elbow' },
  ], { measure: (t, size) => t.length * size / 2, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280) });
  assert.ok(made.ok, made.ok ? '' : made.error);
  const by = (key: string) => made.elements.find((el) => el.key === key);
  const c = by('c');
  assert.ok(c && isLinear(c));
  const ends = endPoints(c);
  for (const d of [off(by('a') as ShapeElement, ends[0]), off(by('b') as ShapeElement, ends[1])]) assert.ok(d > 0.5 && d < 4.5, String(d));
});

test('let go of its shape (deleted, left behind, copied alone, its end pulled off), a line stays as it was seen', () => {
  for (const route of ['elbow', 'curve'] as const) for (const bend of [0.5, 0.2]) for (const upright of [false, true]) for (const gone of ['a', 'b'] as const) {
    const all = updateBoundArrows([shape('a', 'triangle', 0, 0, { direction: 'left' }), shape('b', 'trapezoid', upright ? 60 : 320, upright ? 320 : 90, { angle: 0.5 }), wire(route, { bend })]);
    const was = seen(lineOf(all)), what = `${route} ${bend} ${upright} ${gone}`;
    const stays = (els: readonly DrawElement[], how: string): void => {
      const now = seen(lineOf(updateBoundArrows(els)));
      assert.equal(now.length, was.length, `${what} ${how}`);
      now.forEach((p, i) => assert.ok(Math.hypot(p[0] - was[i][0], p[1] - was[i][1]) < 1e-6, `${what} ${how}: ${JSON.stringify([was, now])}`));
    };
    stays(unbindMissing(all.filter((el) => el.id !== gone)), 'deleted');
    stays(unbindMissing(all.filter((el) => el.id === 'l')), 'both deleted');
    stays(unbindUnmoved(all, new Set(['l'])), 'left behind');
    stays(remapBindings([lineOf(all)], new Map()), 'copied alone');
    const end = gone === 'a' ? 'start' : 'end', pulled = pullEnd(all, 'l', end, endPoints(lineOf(all))[gone === 'a' ? 0 : 1]);
    assert.ok(pulled);
    stays(all.map((el) => (el.id === 'l' ? pulled : el)), 'pulled off');
  }
});

test('a thin shape turned aslant over a small one in line with it: the elbow does not run past its end and back', () => {
  for (const angle of [0.3, 0.5, 0.7, 2.2]) for (const dx of [40, 60, 80]) {
    const a = shape('a', 'rectangle', 0, 0, { width: 200, height: 10, angle }), b = shape('b', 'rectangle', 100 + dx - 15, 5 - 15, { width: 30, height: 30 });
    const pts = seen(lineOf(updateBoundArrows([a, b, wire('elbow')])));
    for (let i = 2; i < pts.length; i++) {
      const [p, q, r] = [pts[i - 2], pts[i - 1], pts[i]];
      const back = (q[0] - p[0]) * (r[0] - q[0]) + (q[1] - p[1]) * (r[1] - q[1]);
      assert.ok(back > -1e-6, `${angle} ${dx}: ${JSON.stringify(pts)}`);
    }
  }
});
