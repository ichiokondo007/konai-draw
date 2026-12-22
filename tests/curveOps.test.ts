// Curves as an operation writes them: a line led smoothly through points, a free outline, a cloud round things
// (see ops.ts, docs/superpowers/specs/2026-12-22-bezier-design.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_STYLE, bounds } from '../src/core/elements.ts';
import { applyOps, describeScene, type OpsContext } from '../src/core/ops.ts';
import { approxMeasure } from '../src/mcp/measure.ts';
import { isShaped } from '../src/core/route.ts';
import { outerBounds } from '../src/core/rotate.ts';
import { sceneWarnings } from '../src/core/warnings.ts';
import { labelBoxes } from '../src/core/labels.ts';
import type { DrawElement, FreeshapeElement, LinearElement } from '../src/core/types.ts';

const ctx = (more: Partial<OpsContext> = {}): OpsContext => ({ measure: approxMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', ...more });
const run = (els: readonly DrawElement[], ops: unknown[]) => { const r = applyOps(els, ops, ctx()); if (!r.ok) throw new Error(`${r.index}: ${r.error}`); return r; };
const refused = (els: readonly DrawElement[], ops: unknown[]): string => { const r = applyOps(els, ops, ctx()); assert.equal(r.ok, false); return r.ok ? '' : r.error; };
const key = (els: readonly DrawElement[], k: string): DrawElement => { const el = els.find((e) => e.key === k); assert.ok(el, `no ${k}`); return el; };
const line = (els: readonly DrawElement[], k: string): LinearElement => { const el = key(els, k); assert.ok(el.type === 'line' || el.type === 'arrow', k); return el as LinearElement; };
const free = (els: readonly DrawElement[], k: string): FreeshapeElement => { const el = key(els, k); assert.ok(el.type === 'freeshape', k); return el as FreeshapeElement; };
const mids = (w: LinearElement) => w.points.slice(1, -1).map(([x, y]) => [Math.round(w.x + x), Math.round(w.y + y)]);
const holds = (a: DrawElement, b: DrawElement): boolean => { const p = outerBounds(a), q = outerBounds(b); return p.x <= q.x && p.y <= q.y && p.x + p.width >= q.x + q.width && p.y + p.height >= q.y + q.height; };
const boxes = [
  { op: 'create', element: { type: 'rectangle', key: 'a', x: 0, y: 0, width: 120, height: 60 } },
  { op: 'create', element: { type: 'rectangle', key: 'b', x: 400, y: 0, width: 120, height: 60 } },
  { op: 'create', element: { type: 'rectangle', key: 'mid', x: 200, y: 0, width: 120, height: 60 } },
];

test('connect with via and route curve: a smooth curve through the points, tied at both ends', () => {
  const r = run([], [...boxes, { op: 'connect', key: 'w', from: 'a', to: 'b', route: 'curve', via: [[260, -80]] }]);
  const w = line(r.elements, 'w');
  assert.ok(isShaped(w));
  assert.deepEqual([w.route, w.points.length, w.handles?.length], ['curve', 3, 3]);
  assert.deepEqual(mids(w), [[260, -80]]);
  assert.deepEqual([w.startBinding?.elementId, w.endBinding?.elementId], [key(r.elements, 'a').id, key(r.elements, 'b').id]);
  // Its middle point is smooth: two handles in line; it runs clear above the box between.
  const h = w.handles?.[1];
  assert.ok(h && Math.abs(h[0] * h[3] - h[1] * h[2]) < 1e-6 && h[2] > 0);
  assert.ok(bounds(w).y < -60);
  // Without route it is straight from point to point, as before.
  const s = line(run([], [...boxes, { op: 'connect', key: 'w', from: 'a', to: 'b', via: [[260, -80]] }]).elements, 'w');
  assert.deepEqual([s.route, s.handles, s.points.length], ['straight', undefined, 3]);
});

test('describe shows a line\'s via points and its route; a freeshape\'s form and points', () => {
  const r = run([], [...boxes, { op: 'connect', key: 'w', from: 'a', to: 'b', route: 'curve', via: [[260, -80]] }, { op: 'create', element: { type: 'freeshape', key: 'blob', points: [[0, 200], [200, 180], [220, 320], [20, 340]] } }]);
  const said = describeScene(r.elements, 1).elements;
  const w = said.find((e) => e.key === 'w'), blob = said.find((e) => e.key === 'blob');
  assert.deepEqual([w?.route, w?.via], ['curve', [[260, -80]]]);
  assert.deepEqual([blob?.type, blob?.form, blob?.points], ['freeshape', 'curve', [[0, 200], [200, 180], [220, 320], [20, 340]]]);
});

test('reconnect via on a curve keeps it a curve through the new points; via: [] makes it the automatic curve', () => {
  const first = run([], [...boxes, { op: 'connect', key: 'w', from: 'a', to: 'b', route: 'curve', via: [[260, -80]] }]);
  const led = run(first.elements, [{ op: 'reconnect', id: 'w', via: [[200, 140], [320, 140]] }]);
  const w = line(led.elements, 'w');
  assert.deepEqual([w.route, w.points.length, w.handles?.length, w.id], ['curve', 4, 4, line(first.elements, 'w').id]);
  assert.deepEqual(mids(w), [[200, 140], [320, 140]]);
  const auto = line(run(led.elements, [{ op: 'reconnect', id: 'w', via: [] }]).elements, 'w');
  assert.deepEqual([auto.route, auto.handles, auto.points.length], ['curve', undefined, 25]);
  // A straight line made a curve by update keeps its points and runs smoothly through them.
  const s = run([], [...boxes, { op: 'connect', key: 'w', from: 'a', to: 'b', via: [[260, -80]] }, { op: 'update', id: 'w', set: { route: 'curve' } }]);
  assert.ok(isShaped(line(s.elements, 'w')));
  assert.deepEqual(mids(line(s.elements, 'w')), [[260, -80]]);
});

test('create a line with points and route curve: a free smooth curve', () => {
  const r = run([], [{ op: 'create', element: { type: 'arrow', key: 'c', points: [[0, 0], [100, 80], [200, 0]], route: 'curve' } }]);
  const c = line(r.elements, 'c');
  assert.ok(isShaped(c));
  assert.deepEqual(c.points, [[0, 0], [100, 80], [200, 0]]);
});

test('create a freeshape from points: a closed smooth outline through them, with its style and text', () => {
  const r = run([], [{ op: 'create', element: { type: 'freeshape', key: 'blob', points: [[100, 100], [300, 80], [320, 220], [120, 240]], labels: { center: 'Zone' }, style: { backgroundColor: '#a5d8ff', fillStyle: 'solid' } } }]);
  const b = free(r.elements, 'blob');
  assert.deepEqual([b.form, b.points.length, b.handles?.length, b.labels?.center, b.backgroundColor], ['curve', 4, 4, 'Zone', '#a5d8ff']);
  assert.deepEqual(b.points.map(([x, y]) => [b.x + x, b.y + y]), [[100, 100], [300, 80], [320, 220], [120, 240]]);
  assert.ok(b.handles?.every((h) => h !== null));
  const box = bounds(b);
  assert.ok(box.width >= 220 && box.height >= 160 && Math.abs(b.width - box.width) < 1e-6);
  // Its points set again: the outline runs through the new ones.
  const moved = free(run(r.elements, [{ op: 'update', id: 'blob', set: { points: [[100, 100], [300, 80], [360, 300], [120, 240], [60, 170]] } }]).elements, 'blob');
  assert.deepEqual([moved.id, moved.points.length, moved.handles?.length, moved.labels?.center], [b.id, 5, 5, 'Zone']);
  assert.match(refused([], [{ op: 'create', element: { type: 'freeshape', points: [[0, 0], [10, 10]] } }]), /points/);
  assert.match(refused([], [{ op: 'create', element: { type: 'freeshape' } }]), /points.*contains|contains.*points/);
  assert.match(refused(r.elements, [{ op: 'create', element: { type: 'freeshape', points: [[0, 0], [10, 10], [0, 10]], contains: ['blob'] } }]), /points.*contains|contains.*points/);
});

test('create a freeshape with contains: a cloud round the things, behind them, no warnings; it follows a layout in the same list', () => {
  const r = run([], [...boxes, { op: 'connect', from: 'a', to: 'mid' }, { op: 'create', element: { type: 'freeshape', key: 'sky', contains: ['a', 'mid', 'b'], labels: { top: 'Cloud' } } }]);
  const sky = free(r.elements, 'sky');
  assert.equal(sky.form, 'curve');
  assert.ok((sky.handles?.length ?? 0) >= 6);
  for (const k of ['a', 'mid', 'b']) assert.ok(holds(sky, key(r.elements, k)), k);
  assert.equal(r.elements[0].id, sky.id);
  assert.notEqual(sky.backgroundColor, 'transparent');
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(sceneWarnings(r.elements, approxMeasure).filter((w) => !w.startsWith('hint')), []);
  // Its title is written inside the cloud, under its bumps, and above what it holds.
  const [title] = labelBoxes(sky, approxMeasure);
  const top = Math.min(...sky.points.map((p) => sky.y + p[1]));
  assert.ok(title.y >= top && title.y > bounds(sky).y + 10 && title.y + title.height <= key(r.elements, 'a').y, JSON.stringify([title, top, bounds(sky).y]));
  // Made before a layout in the same list, it is put round the things where they come to stand.
  const laid = run([], [...boxes, { op: 'create', element: { type: 'freeshape', key: 'sky', contains: ['a', 'mid', 'b'] } }, { op: 'layout', ids: ['a', 'mid', 'b'], direction: 'TB', edges: [['a', 'mid'], ['mid', 'b']] }]);
  for (const k of ['a', 'mid', 'b']) assert.ok(holds(free(laid.elements, 'sky'), key(laid.elements, k)), k);
  assert.ok(bounds(free(laid.elements, 'sky')).height > 250);
  // The same call twice gives the same cloud (no chance in its outline).
  const again = run([], [...boxes, { op: 'connect', from: 'a', to: 'mid' }, { op: 'create', element: { type: 'freeshape', key: 'sky', contains: ['a', 'mid', 'b'], labels: { top: 'Cloud' } } }]);
  assert.deepEqual(free(again.elements, 'sky').points, sky.points);
});
