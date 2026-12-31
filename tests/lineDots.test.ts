// The dot (●) at a line's end (issue #73): its size, where it sits on a shape, clicks, the export box, files and operations.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrowheadCorners, dotRadius, lineDots } from '../src/core/arrowheads.ts';
import { BIND_GAP, updateBoundArrows } from '../src/core/bindings.ts';
import { applyStyleTo, pickStyle } from '../src/core/clipboard.ts';
import { createElement, DEFAULT_STYLE } from '../src/core/elements.ts';
import { eraserHits, eraserNear, hitTest } from '../src/core/hit.ts';
import { sceneBounds } from '../src/core/navigation.ts';
import { applyOps, describeScene } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { DEFAULT_APP_STATE, parse, serialize } from '../src/core/scene.ts';
import type { DrawElement, LinearElement, Point, ShapeElement } from '../src/core/types.ts';

const near = (a: number, b: number, by = 0.01): void => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const line = (points: Point[], extra: Partial<LinearElement> = {}): LinearElement => ({ ...createElement('line', 0, 0), id: 'l', points, endArrowhead: 'dot', ...extra });
const box = (id: string, type: ShapeElement['type'], x: number, y: number, width = 120, height = 80): ShapeElement => ({ ...createElement(type, x, y), id, width, height }) as ShapeElement;
const isLine = (el: DrawElement | undefined): LinearElement => { assert.ok(el?.type === 'line' || el?.type === 'arrow'); return el; };

test('a dot follows the arrowhead size, is never thinner than its line, and reaches back from the end', () => {
  const at = (extra: Partial<LinearElement>): number => dotRadius(line([[0, 0], [200, 0]], extra));
  near(at({ arrowheadSize: 'small', strokeWidth: 2 }), 4.5); near(at({ strokeWidth: 2 }), 9); near(at({ arrowheadSize: 'large', strokeWidth: 2 }), 13.5);
  near(at({ arrowheadSize: 'small', strokeWidth: 4 }), 6);
  assert.ok(dotRadius(line([[0, 0], [10, 0]], { strokeWidth: 8 })) <= 2.5);
  const both = lineDots(line([[0, 0], [100, 0], [100, 80]], { startArrowhead: 'dot', strokeWidth: 2 }));
  assert.deepEqual(both.map((d) => [d.end, ...d.center.map((v) => Math.round(v * 100) / 100 || 0)]), [['start', 9, 0], ['end', 100, 71]]);
  assert.deepEqual(lineDots(line([[0, 0], [100, 0]], { endArrowhead: 'triangle' })), []);
});

test('tied to a shape a dot touches its outline, met square on or aslant, on every route', () => {
  const tied = { startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' }, startArrowhead: 'dot' as const, strokeWidth: 2 };
  // From the outline to a point outside a box, a circle's nearest point being the one towards it.
  const off = (b: ShapeElement, [x, y]: Point): number => -b.strokeWidth / 2 + (b.type === 'ellipse' ? Math.hypot(x - b.x - b.width / 2, y - b.y - b.height / 2) - b.width / 2
    : Math.hypot(Math.max(b.x - x, 0, x - b.x - b.width), Math.max(b.y - y, 0, y - b.y - b.height)));
  for (const size of ['small', 'medium', 'large'] as const) for (const route of ['straight', 'elbow', 'curve'] as const) for (const [x, y] of [[400, 0], [300, 200], [150, 260], [330, 120]]) {
    const a = box('a', 'rectangle', 0, 0), b = box('b', 'ellipse', x, y, 100, 100);
    const all = updateBoundArrows([a, b, line([[0, 0], [1, 1]], { ...tied, route, arrowheadSize: size })]);
    const l = isLine(all[2]), [s, e] = lineDots(l);
    near(off(a, s.center), s.radius, 0.3); near(off(b, e.center), e.radius, 0.3);
    // Laid again, nothing changes: the same object.
    assert.equal(updateBoundArrows(all)[2], l, `${size} ${route} ${x},${y}`);
  }
  // An arrowhead keeps the usual gap; so does the end again when the dot is taken off.
  const a = box('a', 'rectangle', 0, 0), b = box('b', 'rectangle', 400, 0);
  const dotted = isLine(updateBoundArrows([a, b, line([[0, 0], [1, 1]], tied)])[2]);
  near(dotted.x, 120 + a.strokeWidth / 2);
  near(isLine(updateBoundArrows([a, b, { ...dotted, startArrowhead: 'arrow' }])[2]).x, 120 + BIND_GAP);
});

test('a dot is part of its line for a click and the eraser, turned with it', () => {
  const l = line([[0, 0], [200, 0]], { arrowheadSize: 'large', strokeWidth: 2 });
  assert.ok(hitTest(l, 186, 17) && !hitTest({ ...l, endArrowhead: 'triangle' }, 186, 17) && !hitTest(l, 100, 17) && !hitTest(l, 186, 21));
  assert.ok(eraserHits(l, 186, 17) && eraserNear(l, [186, 17], [186, 18], 6));
  assert.ok(hitTest({ ...l, angle: Math.PI / 2 }, 100 + 17, 86));
});

test('the export box holds the whole dot, of a turned line too', () => {
  const l = line([[0, 0], [200, 0]], { arrowheadSize: 'large', strokeWidth: 2 });
  assert.equal(arrowheadCorners(l).length, 4);
  const b = sceneBounds([l], () => 0), t = sceneBounds([{ ...l, angle: Math.PI / 2 }], () => 0);
  assert.ok(b && b.y <= -13.5 && b.y + b.height >= 13.5);
  assert.ok(t && t.x <= 100 - 13.5 && t.x + t.width >= 100 + 13.5);
});

test('a file keeps a dot; it is copied with the style', () => {
  const l = line([[0, 0], [100, 0]], { startArrowhead: 'dot' });
  const r = parse(serialize([l], DEFAULT_APP_STATE));
  assert.ok(r.ok);
  assert.deepEqual(r.elements, [l]);
  const other = applyStyleTo({ ...createElement('arrow', 0, 0), points: [[0, 0], [9, 0]] }, pickStyle(l));
  assert.ok(other.type === 'arrow' && other.startArrowhead === 'dot' && other.endArrowhead === 'dot');
});

test('operations make and change a dot, and describe names it', () => {
  let n = 0;
  const ctx: OpsContext = { measure: (t, size) => t.length * size / 2, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280) };
  const made = applyOps([], [
    { op: 'diagram', nodes: [{ key: 'a' }, { key: 'b' }], edges: [{ from: 'a', to: 'b', startArrowhead: 'dot' }] },
    { op: 'connect', key: 'c', from: 'a', to: 'b', endArrowhead: 'dot', label: 'x' },
    { op: 'create', element: { type: 'line', key: 'l', points: [[0, 500], [90, 500]] } },
    { op: 'update', id: 'l', set: { startArrowhead: 'dot' } },
  ], ctx);
  assert.ok(made.ok, made.ok ? '' : made.error);
  const said = describeScene(made.elements, 0).elements;
  assert.ok(said.some((e) => e.type === 'arrow' && e.startArrowhead === 'dot' && e.key !== 'l'));
  assert.equal(said.find((e) => e.key === 'c')?.endArrowhead, 'dot');
  assert.equal(said.find((e) => e.key === 'l')?.startArrowhead, 'dot');
});
