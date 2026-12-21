import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, describeScene } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import type { DrawElement, LinearElement, Point, ShapeElement } from '../src/core/types.ts';

let n = 0;
const ctx = (): OpsContext => ({ measure: (t, size) => t.length * size / 2, now: Date.UTC(2026, 11, 19), style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280) });
const ok = (r: ReturnType<typeof applyOps>) => { if (!r.ok) throw new Error(`${r.index}: ${r.error}`); return r; };
const refused = (els: readonly DrawElement[], ops: unknown[], why: RegExp) => {
  const r = applyOps(els, ops, ctx());
  assert.equal(r.ok, false, 'expected a refusal');
  if (!r.ok) assert.match(r.error, why);
};
const shapeOf = (el: DrawElement | undefined): ShapeElement => { assert.ok(el && el.type === 'rectangle'); return el; };
const lineOf = (el: DrawElement | undefined): LinearElement => { assert.ok(el && (el.type === 'line' || el.type === 'arrow')); return el; };
const ends = (l: LinearElement): [Point, Point] => [[l.x + l.points[0][0], l.y + l.points[0][1]], [l.x + l.points[l.points.length - 1][0], l.y + l.points[l.points.length - 1][1]]];

const PARTS = [
  { op: 'create', ref: 'mcu', element: { type: 'rectangle', key: 'mcu', x: 300, y: 0, labels: { top: 'MCU' }, ports: { left: ['VIN', 'GND'], right: ['3V3', 'GPIO4', 'GND', 'GPIO5', 'GND'] } } },
  { op: 'create', ref: 'sensor', element: { type: 'rectangle', key: 'sensor', x: 700, y: 0, labels: { top: 'Sensor' }, ports: { left: ['VCC', 'DATA', 'GND'] } } },
];

test('create with ports: ids from the names (a name used again is numbered), the shape sized to hold them', () => {
  const r = ok(applyOps([], PARTS, ctx()));
  const mcu = shapeOf(r.elements[0]);
  assert.deepEqual(mcu.ports, [
    { id: 'VIN', side: 'left' }, { id: 'GND', side: 'left' },
    { id: '3V3', side: 'right' }, { id: 'GPIO4', side: 'right' }, { id: 'GND#2', name: 'GND', side: 'right' }, { id: 'GPIO5', side: 'right' }, { id: 'GND#3', name: 'GND', side: 'right' },
  ]);
  // Five ports on a side, 28 px each and as much at both ends.
  assert.ok(mcu.height >= 28 * 6, String(mcu.height));
  // Wide enough for the names of both sides and the room between.
  assert.ok(mcu.width >= 160);
  // A size given is kept.
  const fixed = shapeOf(ok(applyOps([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, width: 50, height: 40, ports: { left: ['a', 'b', 'c'] } } }], ctx())).elements[0]);
  assert.deepEqual([fixed.width, fixed.height], [50, 40]);
});

test('ports written one by one: id, name, side, at', () => {
  const r = ok(applyOps([], [{ op: 'create', element: { type: 'ellipse', x: 0, y: 0, ports: [{ id: 'a', name: 'IN', side: 'left', at: 0.3 }, { name: 'OUT', side: 'right' }, { side: 'top' }] } }], ctx()));
  const el = r.elements[0];
  assert.ok(el.type === 'ellipse');
  assert.deepEqual(el.ports, [{ id: 'a', name: 'IN', side: 'left', at: 0.3 }, { id: 'OUT', side: 'right' }, { id: 'port', name: '', side: 'top' }]);
});

test('ports refused: what cannot hold them, a wrong side, an id twice, too many', () => {
  refused([], [{ op: 'create', element: { type: 'text', x: 0, y: 0, text: 'a', ports: { left: ['a'] } } }], /ports/);
  refused([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, ports: { west: ['a'] } } }], /top, right, bottom or left/);
  refused([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, ports: [{ id: 'a', side: 'left' }, { id: 'a', side: 'right' }] } }], /twice/);
  refused([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, ports: { left: Array.from({ length: 65 }, (_, i) => `p${i}`) } } }], /at most 64/);
  refused([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, ports: 'VIN' } }], /ports must be/);
});

test('connect by port: fromPort / toPort, and the short "part.port"', () => {
  const r = ok(applyOps([], [...PARTS,
    { op: 'connect', ref: 'w1', from: 'mcu', fromPort: 'GPIO4', to: 'sensor', toPort: 'DATA', kind: 'line' },
    { op: 'connect', ref: 'w2', from: 'mcu.3V3', to: 'sensor.VCC', kind: 'line' },
    { op: 'connect', ref: 'w3', from: 'sensor:GND', to: 'mcu', kind: 'line' },
  ], ctx()));
  const [mcu, sensor] = [shapeOf(r.elements[0]), shapeOf(r.elements[1])];
  const w1 = lineOf(r.elements[2]), w2 = lineOf(r.elements[3]), w3 = lineOf(r.elements[4]);
  assert.deepEqual([w1.startBinding, w1.endBinding], [{ elementId: mcu.id, port: 'GPIO4' }, { elementId: sensor.id, port: 'DATA' }]);
  assert.deepEqual([w2.startBinding, w2.endBinding], [{ elementId: mcu.id, port: '3V3' }, { elementId: sensor.id, port: 'VCC' }]);
  assert.deepEqual([w3.startBinding, w3.endBinding], [{ elementId: sensor.id, port: 'GND' }, { elementId: mcu.id }]);
  // The wire's ends are on the ports: the right side of the one, the left of the other.
  const [a, b] = ends(w1);
  assert.equal(a[0], mcu.x + mcu.width);
  assert.equal(b[0], sensor.x);
  assert.ok(Math.abs(a[1] - (mcu.y + mcu.height * 2 / 6)) < 1e-6);
  // describe shows the ports and which a line is on.
  const d = describeScene(r.elements, 1).elements;
  assert.deepEqual(d[0].ports, { left: ['VIN', 'GND'], right: ['3V3', 'GPIO4', { id: 'GND#2', name: 'GND' }, 'GPIO5', { id: 'GND#3', name: 'GND' }] });
  assert.equal(d[2].fromPort, 'GPIO4');
  assert.equal(d[2].toPort, 'DATA');
  assert.equal(d[1].ports && 'right' in d[1].ports, false);
});

test('a name several ports have: the one with no line yet that is nearest the other end', () => {
  const r = ok(applyOps([], [...PARTS,
    { op: 'connect', from: 'sensor', fromPort: 'GND', to: 'mcu', toPort: 'GND', kind: 'line' },
    { op: 'connect', from: 'sensor', fromPort: 'VCC', to: 'mcu', toPort: 'GND', kind: 'line' },
  ], ctx()));
  // From the sensor (to the right), the right side's GNDs are nearest: first the nearer, then the next free one.
  const first = lineOf(r.elements[2]).endBinding?.port, second = lineOf(r.elements[3]).endBinding?.port;
  assert.ok(first === 'GND#2' || first === 'GND#3', first);
  assert.ok((second === 'GND#2' || second === 'GND#3') && second !== first, second);
});

test('connect by port refused with what is there', () => {
  const base = ok(applyOps([], [...PARTS, { op: 'create', ref: 'plain', element: { type: 'rectangle', key: 'plain', x: 0, y: 400 } }], ctx())).elements;
  refused(base, [{ op: 'connect', from: 'mcu', fromPort: 'GPIO9', to: 'sensor' }], /no port "GPIO9".*VIN, GND, 3V3, GPIO4/);
  refused(base, [{ op: 'connect', from: 'plain', fromPort: 'a', to: 'sensor' }], /has no ports.*ports:/);
  refused(base, [{ op: 'connect', from: 'mcu', fromPort: 'VIN', fromSide: 'left', to: 'sensor' }], /fromPort.*fromSide/);
  refused(base, [{ op: 'connect', from: 'mcu.GPIO9', to: 'sensor' }], /no element mcu\.GPIO9/);
  refused(base, [{ op: 'connect', from: 'mcu.VIN', fromPort: 'GND', to: 'sensor' }], /fromPort/);
});

test('reconnect: onto a port, off it with a side or auto, and a port kept when only the other end changes', () => {
  const base = ok(applyOps([], [...PARTS, { op: 'connect', ref: 'w', key: 'w', from: 'mcu', to: 'sensor', kind: 'line' }], ctx())).elements;
  const on = ok(applyOps(base, [{ op: 'reconnect', id: 'w', fromPort: 'VIN', toPort: 'VCC' }], ctx())).elements;
  assert.deepEqual([lineOf(on[2]).startBinding?.port, lineOf(on[2]).endBinding?.port], ['VIN', 'VCC']);
  const kept = ok(applyOps(on, [{ op: 'reconnect', id: 'w', toPort: 'DATA' }], ctx())).elements;
  assert.deepEqual([lineOf(kept[2]).startBinding?.port, lineOf(kept[2]).endBinding?.port], ['VIN', 'DATA']);
  const side = ok(applyOps(on, [{ op: 'reconnect', id: 'w', fromSide: 'top', toSide: 'auto' }], ctx())).elements;
  assert.deepEqual([lineOf(side[2]).startBinding, lineOf(side[2]).endBinding], [{ elementId: on[0].id, side: 'top' }, { elementId: on[1].id }]);
  // Another shape for an end that was on a port: the port is not the new shape's.
  const moved = ok(applyOps(on, [{ op: 'create', ref: 'x', element: { type: 'rectangle', x: 0, y: 500 } }, { op: 'reconnect', id: 'w', from: 'x' }], ctx())).elements;
  assert.equal(lineOf(moved[2]).startBinding?.port, undefined);
});

test('update set.ports: the ports anew; a line on a port that is gone keeps its place as a side and a share', () => {
  const base = ok(applyOps([], [...PARTS, { op: 'connect', key: 'w', from: 'mcu.VIN', to: 'sensor.VCC', kind: 'line' }, { op: 'connect', key: 'v', from: 'mcu.GPIO5', to: 'sensor.GND', kind: 'line' }], ctx())).elements;
  const before = ends(lineOf(base[3]));
  const r = ok(applyOps(base, [{ op: 'update', id: 'mcu', set: { ports: { left: ['VIN'], right: ['TX'] } } }], ctx())).elements;
  assert.deepEqual(shapeOf(r[0]).ports, [{ id: 'VIN', side: 'left' }, { id: 'TX', side: 'right' }]);
  assert.deepEqual(lineOf(r[2]).startBinding, { elementId: r[0].id, port: 'VIN' });
  // GPIO5 (right, fourth of five: four sixths down) is gone: the line stays where it was.
  assert.deepEqual(lineOf(r[3]).startBinding, { elementId: r[0].id, side: 'right', at: 4 / 6 });
  assert.equal(ends(lineOf(r[3]))[0][1], before[0][1]);
  const none = ok(applyOps(base, [{ op: 'update', id: 'mcu', set: { ports: null } }], ctx())).elements;
  assert.equal('ports' in none[0], false);
  refused(base, [{ op: 'update', id: 'w', set: { ports: { left: ['a'] } } }], /ports/);
});

test('layout leaves an end on its port, whatever the flow', () => {
  const base = ok(applyOps([], [...PARTS, { op: 'connect', key: 'w', from: 'mcu.VIN', to: 'sensor.VCC', kind: 'line' }, { op: 'layout', ids: ['mcu', 'sensor'], direction: 'LR' }], ctx())).elements;
  assert.deepEqual(lineOf(base[2]).startBinding, { elementId: base[0].id, port: 'VIN' });
});

test('a copy keeps its ports, and copied lines stay on the copies\' ports', () => {
  const base = ok(applyOps([], [...PARTS, { op: 'connect', key: 'w', from: 'mcu.GPIO4', to: 'sensor.DATA', kind: 'line' }], ctx())).elements;
  const r = ok(applyOps(base, [{ op: 'duplicate', ids: ['mcu', 'sensor', 'w'], dx: 0, dy: 500 }], ctx())).elements;
  assert.deepEqual(shapeOf(r[3]).ports, shapeOf(r[0]).ports);
  assert.deepEqual(lineOf(r[5]).startBinding, { elementId: r[3].id, port: 'GPIO4' });
});

test('a line made by coordinates is tied where its ends lie: an outline (the place kept), a port, a line, inside a small shape', () => {
  const r = ok(applyOps([], [
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 0, width: 100, height: 60, ports: { bottom: ['P'] } } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', x: 300, y: 0, width: 100, height: 60 } },
    { op: 'create', ref: 'l', element: { type: 'line', points: [[102, 20], [298, 20]] } },
    { op: 'create', ref: 'rail', element: { type: 'line', points: [[0, 200], [400, 200]] } },
    { op: 'create', ref: 'drop', element: { type: 'line', points: [[50, 61], [50, 199]] } },
    { op: 'create', ref: 'inside', element: { type: 'arrow', points: [[50, 30], [350, 30]] } },
    { op: 'create', ref: 'far', element: { type: 'line', points: [[102, 300], [298, 300]] } },
    // Across one shape from side to side: a divider, left as it is.
    { op: 'create', ref: 'bar', element: { type: 'line', points: [[300, 40], [400, 40]] } },
  ], ctx()));
  const el = (ref: string) => lineOf(r.elements.find((e) => e.id === r.refs[ref]));
  assert.deepEqual([el('l').startBinding, el('l').endBinding], [{ elementId: r.refs.a, side: 'right', at: 0.333 }, { elementId: r.refs.b, side: 'left', at: 0.333 }]);
  assert.deepEqual([el('drop').startBinding, el('drop').endBinding], [{ elementId: r.refs.a, port: 'P' }, { elementId: r.refs.rail, at: 0.125 }]);
  assert.deepEqual([el('inside').startBinding, el('inside').endBinding], [{ elementId: r.refs.a }, { elementId: r.refs.b }]);
  assert.deepEqual([el('far').startBinding, el('far').endBinding, el('bar').startBinding, el('bar').endBinding], [null, null, null, null]);
  // The ends stay where they were put (the outline's gap apart), and nothing is said.
  assert.ok(Math.abs(ends(el('l'))[0][1] - 20) < 0.1 && Math.abs(ends(el('drop'))[1][1] - 200) < 1e-6);
  assert.deepEqual(r.warnings.filter((w) => w.startsWith('loose end:')), []);
  // Tied, it follows its shapes.
  const moved = ok(applyOps(r.elements, [{ op: 'move', ids: [r.refs.b], dx: 0, dy: 100 }], ctx()));
  assert.ok(Math.abs(ends(lineOf(moved.elements.find((e) => e.id === r.refs.l)))[1][1] - 120) < 0.1);
});

test('warning: a line moved so that a loose end lies on a shape', () => {
  const base = ok(applyOps([], [
    { op: 'create', ref: 'a', element: { type: 'rectangle', key: 'a', x: 0, y: 0, width: 100, height: 60 } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', key: 'b', x: 300, y: 0, width: 100, height: 60 } },
    { op: 'create', ref: 'l', element: { type: 'line', key: 'l', points: [[102, 330], [298, 330]] } },
  ], ctx()));
  const r = ok(applyOps(base.elements, [{ op: 'move', ids: ['l'], dx: 0, dy: -300 }], ctx()));
  const loose = r.warnings.filter((w) => w.startsWith('loose end:'));
  assert.equal(loose.length, 2, r.warnings.join('\n'));
  assert.match(loose[0], /"id":"l","from":"a".*ties it/);
  // Tied, nothing is said.
  const tied = ok(applyOps(r.elements, [{ op: 'reconnect', id: 'l', from: 'a', to: 'b' }], ctx()));
  assert.deepEqual(tied.warnings.filter((w) => w.startsWith('loose end:')), []);
});

test('warning: pins drawn as little boxes on a part\'s edge are said once, with the way to write ports', () => {
  const r = ok(applyOps([], [
    { op: 'create', ref: 'part', element: { type: 'rectangle', x: 100, y: 0, width: 200, height: 300 } },
    ...[40, 110, 180, 250].map((y) => ({ op: 'create', element: { type: 'rectangle', x: 260, y, width: 80, height: 30, labels: { center: 'P' } } })),
  ], ctx()));
  assert.deepEqual(r.warnings.filter((w) => w.startsWith('overlap:')), []);
  const said = r.warnings.filter((w) => w.startsWith('pins drawn as boxes:'));
  assert.equal(said.length, 1, r.warnings.join('\n'));
  assert.match(said[0], /4 small boxes.*ports/);
  // Two boxes on an edge are an overlap like any other.
  const two = ok(applyOps([], [
    { op: 'create', element: { type: 'rectangle', x: 100, y: 0, width: 200, height: 300 } },
    ...[40, 110].map((y) => ({ op: 'create', element: { type: 'rectangle', x: 260, y, width: 80, height: 30 } })),
  ], ctx()));
  assert.equal(two.warnings.filter((w) => w.startsWith('overlap:')).length, 2);
});

test('a dotted or dashed line as an LLM writes it: dashed / dotted / dash, in a style and in set', () => {
  const r = ok(applyOps([], [
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 0, style: { dashed: true } } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', x: 300, y: 0, style: { dash: 'dotted' } } },
    { op: 'create', ref: 'c', element: { type: 'rectangle', x: 600, y: 0, style: { dotted: true } } },
    { op: 'connect', from: 'a', to: 'b', style: { dash: true } },
  ], ctx()));
  assert.deepEqual(r.elements.map((el) => el.strokeStyle), ['dashed', 'dotted', 'dotted', 'dashed']);
  const u = ok(applyOps(r.elements, [{ op: 'update', id: r.refs.a, set: { dashed: false } }, { op: 'update', id: r.refs.b, set: { dashed: true } }, { op: 'update', id: r.refs.c, set: { style: { dash: 'dashed' } } }], ctx()));
  assert.deepEqual(u.elements.slice(0, 3).map((el) => el.strokeStyle), ['solid', 'dashed', 'dashed']);
  refused([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, style: { dash: 'wavy' } } }], /dash/);
  // A field that is no style field: the refusal names the fields and how a dotted line is written.
  refused([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, style: { lineDash: [4, 4] } } }], /strokeStyle.*dotted/);
});

test('ports as an LLM first writes them: key, label, offset mean id, name, at', () => {
  const r = ok(applyOps([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, ports: [{ key: 'plus', label: '＋', side: 'right', offset: 0.3 }, { id: 'minus', name: '−', side: 'right', position: 0.7 }] } }], ctx()));
  assert.deepEqual(shapeOf(r.elements[0]).ports, [{ id: 'plus', name: '＋', side: 'right', at: 0.3 }, { id: 'minus', name: '−', side: 'right', at: 0.7 }]);
  refused([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, ports: [{ id: 'a', key: 'b', side: 'left' }] } }], /id is written twice/);
  refused([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, ports: [{ id: 'a', side: 'left', colour: 'red' }] } }], /colour: not a field of a port \(id, name, side, at\)/);
});

test('a route by another word (orthogonal, curved) is taken; any other is refused with the three', () => {
  const r = ok(applyOps([], [...PARTS, { op: 'connect', from: 'mcu.VIN', to: 'sensor.VCC', route: 'orthogonal' }, { op: 'connect', from: 'mcu.GPIO4', to: 'sensor.DATA', route: 'curved' }], ctx()));
  assert.deepEqual([lineOf(r.elements[2]).route, lineOf(r.elements[3]).route], ['elbow', 'curve']);
  refused(r.elements, [{ op: 'connect', from: 'mcu.GPIO5', to: 'sensor.GND', route: 'zigzag' }], /route must be straight, elbow .* or curve/);
  refused(r.elements, [{ op: 'update', id: r.elements[2].id, set: { route: 'wavy' } }], /route must be/);
});

test('connect with via: the wire is led through the points said, tied to its ports at both ends', () => {
  const r = ok(applyOps([], [...PARTS, { op: 'connect', from: 'mcu.GPIO4', to: 'sensor.DATA', kind: 'line', via: [[600, 20], [650, 20]] }], ctx()));
  const w = lineOf(r.elements[2]);
  const pts = w.points.map(([x, y]): Point => [w.x + x, w.y + y]);
  assert.equal(w.route, 'straight');
  assert.deepEqual(pts.slice(1, 3), [[600, 20], [650, 20]]);
  assert.deepEqual([w.startBinding?.port, w.endBinding?.port], ['GPIO4', 'DATA']);
  assert.equal(pts[0][0], r.elements[0].x + r.elements[0].width);
  assert.equal(pts[3][0], r.elements[1].x);
  // The part moved: the ends follow, the points between stay.
  const moved = lineOf(ok(applyOps(r.elements, [{ op: 'move', ids: ['mcu'], dx: -100, dy: 0 }], ctx())).elements[2]);
  assert.equal(moved.x, w.x - 100);
  assert.deepEqual(moved.points.slice(1, 3).map(([x, y]) => [moved.x + x, moved.y + y]), [[600, 20], [650, 20]]);
  refused(r.elements, [{ op: 'connect', from: 'mcu', to: 'sensor', via: 'around' }], /via must be/);
});

test('a shape moved into the way of a line that stays as it was is said too', () => {
  const base = ok(applyOps([], [
    { op: 'create', ref: 'a', element: { type: 'rectangle', key: 'a', x: 0, y: 0, width: 100, height: 60 } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', key: 'b', x: 500, y: 0, width: 100, height: 60 } },
    { op: 'create', ref: 'c', element: { type: 'rectangle', key: 'c', x: 250, y: 300, width: 100, height: 60 } },
    { op: 'connect', from: 'a', to: 'b' },
  ], ctx()));
  assert.deepEqual(base.warnings, []);
  const r = ok(applyOps(base.elements, [{ op: 'update', id: 'c', set: { y: 0 } }], ctx()));
  assert.equal(r.warnings.filter((w) => w.startsWith('line across a shape:')).length, 1, r.warnings.join('\n'));
});

test('the caller\'s next style gives a new element its style fields only (the editor\'s carries a next label size too)', () => {
  const style = { ...DEFAULT_STYLE, labelSize: 40, fontFamily: 'yomogi', strokeColor: '#e03131' };
  const r = ok(applyOps([], [
    { op: 'create', ref: 't', element: { type: 'text', x: 0, y: 0, text: 'title' } },
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 100 } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', x: 400, y: 100 } },
    { op: 'connect', from: 'a', to: 'b', label: 'calls' },
  ], { ...ctx(), style }));
  assert.ok(r.elements.every((el) => el.strokeColor === '#e03131' && !('labelSize' in el)));
});

// A rail drawn as a thin bar (2026-12-21, wiring-bus): a wire tied to it with no place said drops straight onto it.
const BAR_PARTS = [
  { op: 'create', element: { type: 'rectangle', key: 'sensor', x: 100, y: 0, labels: { top: 'Sensor' }, ports: { bottom: ['VCC', 'GND'] } } },
  { op: 'create', element: { type: 'rectangle', key: 'p', x: 500, y: 0, width: 120, height: 60 } },
  { op: 'create', element: { type: 'rectangle', key: 'q', x: 300, y: 500, width: 120, height: 60 } },
  { op: 'create', element: { type: 'rectangle', key: 'rail', x: 0, y: 300, width: 800, height: 10 } },
  { op: 'create', element: { type: 'rectangle', key: 'post', x: 900, y: -100, width: 10, height: 600 } },
];
const keyed = (els: readonly DrawElement[], key: string) => els.find((el) => el.key === key);
const wireOf = (els: readonly DrawElement[], key: string) => lineOf(keyed(els, key));

test('a wire tied to a bar with no place said drops straight onto it, on the side it comes from', () => {
  const r = ok(applyOps([], [
    ...BAR_PARTS,
    { op: 'connect', key: 'w1', from: 'sensor.VCC', to: 'rail', kind: 'line' },
    { op: 'connect', key: 'w2', from: 'p', to: 'rail', kind: 'line' },
    { op: 'connect', key: 'w3', from: 'q', to: 'rail', kind: 'line' },
    { op: 'connect', key: 'w4', from: 'rail', to: 'sensor.GND', kind: 'line' },
    { op: 'connect', key: 'w5', from: 'p', to: 'post', kind: 'line' },
  ], ctx()));
  const rail = keyed(r.elements, 'rail'), post = keyed(r.elements, 'post');
  for (const key of ['w1', 'w2', 'w3', 'w4']) {
    const [a, b] = ends(wireOf(r.elements, key));
    assert.ok(Math.abs(a[0] - b[0]) < 0.1, `${key} is upright: ${a} ${b}`);
  }
  assert.equal(wireOf(r.elements, 'w1').endBinding?.side, 'top');
  assert.equal(wireOf(r.elements, 'w2').endBinding?.side, 'top');
  assert.ok(Math.abs(ends(wireOf(r.elements, 'w2'))[1][0] - 560) < 0.1);
  assert.equal(wireOf(r.elements, 'w3').endBinding?.side, 'bottom');
  assert.deepEqual([wireOf(r.elements, 'w4').startBinding?.elementId, wireOf(r.elements, 'w4').startBinding?.side], [rail?.id, 'top']);
  // An upright bar: level, onto its left.
  const [a, b] = ends(wireOf(r.elements, 'w5'));
  assert.ok(Math.abs(a[1] - b[1]) < 0.1 && Math.abs(a[1] - 30) < 0.1, `${a} ${b}`);
  assert.deepEqual([wireOf(r.elements, 'w5').endBinding?.elementId, wireOf(r.elements, 'w5').endBinding?.side], [post?.id, 'left']);
  // No warning, and the bars are rails.
  assert.deepEqual(r.warnings, []);
});

test('a place said on a bar is kept; a box that is no bar is as before; past the bar\'s end the wire stops at the end', () => {
  const r = ok(applyOps([], [
    ...BAR_PARTS,
    { op: 'create', element: { type: 'rectangle', key: 'far', x: 1200, y: 0, width: 120, height: 60 } },
    { op: 'create', element: { type: 'rectangle', key: 'ported', x: 0, y: 700, width: 800, height: 10, ports: [{ id: 'n1', name: '', side: 'top', at: 0.25 }] } },
    { op: 'connect', key: 's', from: 'p', to: 'rail', toSide: 'top' },
    { op: 'connect', key: 'sa', from: 'p', to: 'rail', toSide: 'top', toAt: 0.1 },
    { op: 'connect', key: 'an', from: 'p', to: 'rail', toAnchor: [0.5, 0.5] },
    { op: 'connect', key: 'po', from: 'q', to: 'ported', toPort: 'n1' },
    { op: 'connect', key: 'box', from: 'p', to: 'q' },
    { op: 'connect', key: 'end', from: 'far', to: 'rail' },
  ], ctx()));
  const id = (key: string) => keyed(r.elements, key)?.id;
  assert.deepEqual(wireOf(r.elements, 's').endBinding, { elementId: id('rail'), side: 'top' });
  assert.deepEqual(wireOf(r.elements, 'sa').endBinding, { elementId: id('rail'), side: 'top', at: 0.1 });
  assert.deepEqual(wireOf(r.elements, 'an').endBinding, { elementId: id('rail'), anchor: [0.5, 0.5] });
  assert.deepEqual(wireOf(r.elements, 'po').endBinding, { elementId: id('ported'), port: 'n1' });
  assert.deepEqual(wireOf(r.elements, 'box').endBinding, { elementId: id('q') });
  assert.deepEqual(wireOf(r.elements, 'end').endBinding, { elementId: id('rail'), side: 'top', at: 1 });
});

test('reconnect onto a bar drops straight too; an end left as it is stays', () => {
  const made = ok(applyOps([], [...BAR_PARTS, { op: 'connect', key: 'w', from: 'p', to: 'q', kind: 'line' }], ctx()));
  const r = ok(applyOps(made.elements, [{ op: 'reconnect', id: 'w', to: 'rail' }], ctx()));
  const w = wireOf(r.elements, 'w');
  assert.deepEqual(w.endBinding, { elementId: keyed(r.elements, 'rail')?.id, side: 'top', at: 0.7 });
  const [a, b] = ends(w);
  assert.ok(Math.abs(a[0] - b[0]) < 0.1, `${a} ${b}`);
  // A side said: as before.
  const sided = ok(applyOps(made.elements, [{ op: 'reconnect', id: 'w', to: 'rail', toSide: 'bottom' }], ctx()));
  assert.deepEqual(wireOf(sided.elements, 'w').endBinding, { elementId: keyed(sided.elements, 'rail')?.id, side: 'bottom' });
  // Nothing said of the end on the bar: it stays where it is.
  const again = ok(applyOps(r.elements, [{ op: 'reconnect', id: 'w', from: 'sensor' }], ctx()));
  assert.deepEqual(wireOf(again.elements, 'w').endBinding, w.endBinding);
});
