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
import { cloudRoomOf } from '../src/core/curveShape.ts';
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

// ---- live sync: a curve tied to shapes ----
import { changesBetween, mergeLive, movedOnly, printOf, printsOf } from '../src/core/liveSync.ts';
import { parse, serialize } from '../src/core/scene.ts';

const fromFile = (els: readonly DrawElement[]): DrawElement[] => { const r = parse(serialize(els, {})); assert.ok(r.ok); return r.ok ? r.elements : []; };

test('live sync: a shaped curve tied to a box that moved is not counted as changed; its points or handles changed is', () => {
  const before = fromFile(run([], [...boxes, { op: 'connect', key: 'w', from: 'a', to: 'b', route: 'curve', via: [[260, -80]] }]).elements);
  // The file moved a box: the curve's end follows (its numbers differ), but nobody reshaped it.
  const moved = fromFile(run(before, [{ op: 'move', ids: ['b'], dx: 40, dy: 120 }]).elements);
  const [w0, w1] = [line(before, 'w'), line(moved, 'w')];
  assert.notDeepEqual(w1.points.at(-1), w0.points.at(-1));
  assert.deepEqual(mids(w1), [[260, -80]]);
  assert.equal(printOf(w1), printOf(w0));
  assert.deepEqual(changesBetween(before, moved).changed, ['b']);
  const merged = mergeLive(printsOf(before), before, moved);
  assert.equal(merged.conflicts.length, 0);
  // An end with a handle of its own: the handle's tip stays where the person put it, so the curve is still not changed.
  const tipped = before.map((el) => (el.id === w0.id ? { ...w0, handles: (w0.handles ?? []).map((h, i) => (i === 2 ? ([-60, -40, 0, 0] as [number, number, number, number]) : h)) } : el));
  const tippedMoved = fromFile(run(tipped, [{ op: 'move', ids: ['b'], dx: 40, dy: 120 }]).elements);
  assert.notDeepEqual(line(tippedMoved, 'w').handles?.[2], [-60, -40, 0, 0]);
  assert.equal(printOf(line(tippedMoved, 'w')), printOf(line(tipped, 'w')));
  // Led through another point, or a point made a corner: a change.
  const led = fromFile(run(before, [{ op: 'reconnect', id: 'w', via: [[260, 160]] }]).elements);
  assert.notEqual(printOf(line(led, 'w')), printOf(w0));
  const corner: LinearElement = { ...w0, handles: (w0.handles ?? []).map((h, i) => (i === 1 ? null : h)) };
  assert.notEqual(printOf(corner), printOf(w0));
  // A free curve (tied to nothing) that merely stands elsewhere has moved, no more.
  const free0 = fromFile(run([], [{ op: 'create', element: { type: 'arrow', key: 'c', points: [[0, 0], [100, 80], [200, 0]], route: 'curve' } }]).elements);
  const free1 = fromFile(run(free0, [{ op: 'move', ids: ['c'], dx: 50, dy: 30 }]).elements);
  assert.deepEqual(movedOnly(free0, free1, [free0[0].id]).moved.map((m) => m.id), [free0[0].id]);
});

// ---- What a model writes by itself (seen in the evaluation): taken as it is meant ----
test('a line or arrow created with from and to is a connect: tied at both ends, its sides, route, label and via taken', () => {
  const r = run([], [...boxes, { op: 'create', element: { type: 'arrow', key: 'back', from: 'b', to: 'a', fromSide: 'top', toSide: 'top', route: 'curve', label: '差し戻し' } }]);
  const back = line(r.elements, 'back');
  assert.deepEqual([back.type, back.route, back.label, back.startBinding?.elementId, back.endBinding?.elementId, back.startBinding?.side], ['arrow', 'curve', '差し戻し', key(r.elements, 'b').id, key(r.elements, 'a').id, 'top']);
  assert.deepEqual(r.warnings, []);
  // With via, or with points between the ends (from x, y when the first is [0, 0]): led through them.
  const led = line(run([], [...boxes, { op: 'create', element: { type: 'arrow', key: 'back', from: 'b', to: 'a', route: 'curve', via: [[260, -90]], labels: { center: '戻り' } } }]).elements, 'back');
  assert.deepEqual([isShaped(led), mids(led), led.label], [true, [[260, -90]], '戻り']);
  const rel = line(run([], [...boxes, { op: 'create', element: { type: 'arrow', key: 'back', x: 460, y: 0, points: [[0, 0], [-200, -90], [-400, 0]], from: 'b', to: 'a', route: 'curve' } }]).elements, 'back');
  assert.deepEqual([isShaped(rel), mids(rel), !!rel.startBinding, !!rel.endBinding], [true, [[260, -90]], true, true]);
  // A free line with x, y and points from [0, 0]: the points are from there.
  const freeLine = line(run([], [{ op: 'create', element: { type: 'line', key: 'l', x: 100, y: 50, points: [[0, 0], [80, 0]] } }]).elements, 'l');
  assert.deepEqual([freeLine.x, freeLine.y, freeLine.points], [100, 50, [[0, 0], [80, 0]]]);
  assert.match(refused([], [{ op: 'create', element: { type: 'arrow', key: 'x' } }]), /points.*from and to/);
});

test('a cloud is a frame: made as a diagram group (shape cloud) it is laid out round its members, clear of the rest; given again it follows them', () => {
  const said = { op: 'diagram', layout: 'LR', nodes: [{ key: 'user', label: '利用者', shape: 'person' }, { key: 'web', label: 'Web' }, { key: 'app', label: 'App' }, { key: 'db', label: 'DB', shape: 'cylinder' }],
    edges: [{ from: 'user', to: 'web' }, { from: 'web', to: 'app' }, { from: 'app', to: 'db' }], groups: [{ key: 'inside', label: '社内クラウド', members: ['web', 'app', 'db'], shape: 'cloud' }] };
  const r = run([], [said]);
  const cloud = free(r.elements, 'inside');
  assert.deepEqual([cloud.form, cloud.labels?.top], ['curve', '社内クラウド']);
  for (const k of ['web', 'app', 'db']) assert.ok(holds(cloud, key(r.elements, k)), k);
  const user = outerBounds(key(r.elements, 'user')), sky = outerBounds(cloud);
  assert.ok(user.x + user.width < sky.x, 'the one outside stands clear of the cloud');
  assert.ok(r.elements.indexOf(cloud) < r.elements.indexOf(key(r.elements, 'web')));
  assert.deepEqual(r.warnings, []);
  // The same diagram again changes nothing; with one more member the cloud goes round it too, the same element.
  const again = run(r.elements, [said]);
  assert.deepEqual(free(again.elements, 'inside').points, cloud.points);
  const more = run(r.elements, [{ ...said, nodes: [...said.nodes, { key: 'cache', label: 'Cache' }], edges: [...said.edges, { from: 'app', to: 'cache' }], groups: [{ key: 'inside', members: ['web', 'app', 'db', 'cache'] }] }]);
  assert.equal(free(more.elements, 'inside').id, cloud.id);
  for (const k of ['web', 'app', 'db', 'cache']) assert.ok(holds(free(more.elements, 'inside'), key(more.elements, k)), k);
  assert.deepEqual(more.warnings, []);
  assert.match(refused([], [{ ...said, groups: [{ key: 'inside', members: ['web'], shape: 'star' }] }]), /shape.*cloud/);
});

test('type cloud with contains is the cloud drawn round things; update contains puts it round them again after they moved', () => {
  const r = run([], [...boxes, { op: 'create', element: { type: 'cloud', key: 'sky', contains: ['a', 'mid', 'b'], labels: { top: 'Cloud' } } }]);
  const sky = free(r.elements, 'sky');
  assert.equal(sky.form, 'curve');
  assert.ok(cloudRoomOf(sky), 'known again as the cloud it was made');
  const moved = run(r.elements, [{ op: 'move', ids: ['b'], dx: 0, dy: 400 }]);
  assert.equal(holds(free(moved.elements, 'sky'), key(moved.elements, 'b')), false);
  const fitted = run(moved.elements, [{ op: 'update', id: 'sky', set: { contains: ['a', 'mid', 'b'] } }]);
  assert.equal(free(fitted.elements, 'sky').id, sky.id);
  for (const k of ['a', 'mid', 'b']) assert.ok(holds(free(fitted.elements, 'sky'), key(fitted.elements, k)), k);
  assert.match(refused(r.elements, [{ op: 'update', id: 'a', set: { contains: ['b'] } }]), /contains/);
  // An outline a person shaped (not the cloud as it was made) keeps its shape when a layout fits it: it is not made a cloud.
  const shapedByHand = run([], [...boxes, { op: 'create', element: { type: 'freeshape', key: 'area', points: [[-60, -60], [260, -100], [580, -60], [600, 120], [260, 160], [-80, 120]] } }]);
  const fittedArea = run(shapedByHand.elements, [{ op: 'layout', ids: ['area', 'a', 'mid', 'b'], direction: 'TB', frames: 'auto', edges: [['a', 'mid'], ['mid', 'b']] }]);
  const area = free(fittedArea.elements, 'area');
  assert.equal(area.points.length, 6);
  for (const k of ['a', 'mid', 'b']) assert.ok(holds(area, key(fittedArea.elements, k)), k);
  // A layout that names the cloud with what it holds lays its insides out and puts it round them.
  const laid = run(r.elements, [{ op: 'layout', ids: ['sky', 'a', 'mid', 'b'], direction: 'TB', frames: 'auto', edges: [['a', 'mid'], ['mid', 'b']] }]);
  for (const k of ['a', 'mid', 'b']) assert.ok(holds(free(laid.elements, 'sky'), key(laid.elements, k)), k);
  assert.ok(key(laid.elements, 'b').y > key(laid.elements, 'a').y + 100);
});

test('a diagram edge takes via where the boxes stay (layout keep); laid out again it is refused with the way out', () => {
  const first = run([], [{ op: 'diagram', layout: 'LR', nodes: [{ key: 'a', label: 'A' }, { key: 'm', label: 'M' }, { key: 'b', label: 'B' }], edges: [{ from: 'a', to: 'm' }, { from: 'm', to: 'b' }] }]);
  const top = Math.min(...first.elements.map((e) => outerBounds(e).y));
  const mx = outerBounds(key(first.elements, 'm')).x + 80;
  const r = run(first.elements, [{ op: 'diagram', layout: 'keep', edges: [{ from: 'b', to: 'a', key: 'back', route: 'curve', via: [[mx, top - 90]], label: '戻り' }] }]);
  const back = line(r.elements, 'back');
  assert.deepEqual([isShaped(back), mids(back)], [true, [[Math.round(mx), Math.round(top - 90)]]]);
  assert.deepEqual(r.warnings, []);
  assert.match(refused(first.elements, [{ op: 'diagram', edges: [{ from: 'b', to: 'a', key: 'back', route: 'curve', via: [[mx, top - 90]] }] }]), /via.*layout:"keep"/);
});
