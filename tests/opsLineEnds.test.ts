// A line's ends said the way a model says them: update with from / to / sides in set is a reconnect, and a line
// made with connect is called from>to, as a diagram's edge is (docs/superpowers/specs/2026-12-25-quick-fixes-design.md §3, §4).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { isLinear } from '../src/core/bindings.ts';
import type { DrawElement, LinearElement } from '../src/core/types.ts';

let n = 0;
const ctx = (): OpsContext => ({ measure: (t, size) => t.length * size / 2, now: Date.UTC(2026, 11, 25), style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280) });
const run = (els: readonly DrawElement[], ops: unknown[]) => { const r = applyOps(els, ops, ctx()); if (!r.ok) throw new Error(`${r.index}: ${r.error}`); return r; };
const refused = (els: readonly DrawElement[], ops: unknown[]): string => { const r = applyOps(els, ops, ctx()); assert.equal(r.ok, false, 'expected a refusal'); return r.ok ? '' : r.error; };
const box = (ref: string, x: number, more: Record<string, unknown> = {}) => ({ op: 'create', ref, element: { type: 'rectangle', x, y: 0, ...more } });
const line = (els: readonly DrawElement[], key: string): LinearElement => { const el = els.find((e) => e.key === key); assert.ok(el && isLinear(el), `no line ${key}`); return el; };
const idOf = (els: readonly DrawElement[], key: string): string => els.find((e) => e.key === key)?.id ?? '';
const three = () => run([], [box('a', 0), box('b', 400), box('c', 800), { op: 'connect', from: 'a', to: 'b', key: 'w' }]).elements;

test('update on a line with from or to in set ties that end to the other shape; the line keeps its id', () => {
  const els = three();
  const r = run(els, [{ op: 'update', id: 'w', set: { from: 'c' } }]);
  assert.equal(line(r.elements, 'w').id, line(els, 'w').id);
  assert.equal(line(r.elements, 'w').startBinding?.elementId, idOf(els, 'c'));
  assert.equal(line(r.elements, 'w').endBinding?.elementId, idOf(els, 'b'));
  const to = run(els, [{ op: 'update', id: 'w', set: { to: 'c' } }]);
  assert.equal(line(to.elements, 'w').endBinding?.elementId, idOf(els, 'c'));
});

test('update with fromSide / toSide gives the same line as reconnect does', () => {
  const els = three();
  const byUpdate = run(els, [{ op: 'update', id: 'w', set: { fromSide: 'bottom', toSide: 'top', toAt: 0.25 } }]);
  const byReconnect = run(els, [{ op: 'reconnect', id: 'w', fromSide: 'bottom', toSide: 'top', toAt: 0.25 }]);
  assert.deepEqual(line(byUpdate.elements, 'w'), line(byReconnect.elements, 'w'));
  assert.equal(line(byUpdate.elements, 'w').startBinding?.side, 'bottom');
});

test('the ends go with the other fields of set, and written beside the operation too', () => {
  const els = three();
  const r = run(els, [{ op: 'update', id: 'w', set: { to: 'c', toSide: 'top', strokeColor: '#ff0000', label: '送る' } }]);
  const w = line(r.elements, 'w');
  assert.deepEqual([w.endBinding?.elementId, w.endBinding?.side, w.strokeColor, w.label], [idOf(els, 'c'), 'top', '#ff0000', '送る']);
  const beside = run(els, [{ op: 'update', key: 'w', fromSide: 'top' }]);
  assert.equal(line(beside.elements, 'w').startBinding?.side, 'top');
});

test('a port and the points the line is led through are taken as reconnect takes them', () => {
  const els = run([], [box('mcu', 0, { ports: { right: ['TX', 'RX'] } }), box('b', 400), { op: 'connect', from: 'mcu', to: 'b', key: 'w' }]).elements;
  const r = run(els, [{ op: 'update', id: 'w', set: { fromPort: 'RX' } }]);
  assert.equal(line(r.elements, 'w').startBinding?.port, 'RX');
  const via = run(els, [{ op: 'update', id: 'w', set: { via: [[300, 200]] } }]);
  assert.equal(line(via.elements, 'w').points.length, 3);
});

test('what reconnect refuses is refused, and nothing is changed; on a shape the ends are no fields', () => {
  const els = three();
  assert.match(refused(els, [{ op: 'update', id: 'w', set: { strokeColor: '#ff0000', from: 'nobody' } }]), /from: no element nobody/);
  assert.match(refused(els, [{ op: 'update', id: 'w', set: { from: 'b' } }]), /two different shapes/);
  assert.match(refused(els, [{ op: 'update', id: 'a', set: { from: 'c' } }]), /from: not a field of rectangle/);
});

test('a line made with connect is called from>to when its ends have keys and the name is free', () => {
  const r = run([], [box('led', 0), box('mcu', 400), { op: 'connect', from: 'led', to: 'mcu' }]);
  assert.deepEqual(r.elements.map((el) => el.key), ['led', 'mcu', 'led>mcu']);
  // The next call names it so.
  const next = run(r.elements, [{ op: 'update', id: 'led>mcu', set: { strokeColor: '#ff0000' } }, { op: 'reconnect', id: 'led>mcu', toSide: 'top' }]);
  assert.equal(line(next.elements, 'led>mcu').strokeColor, '#ff0000');
  // A line written as a create with from and to is a connect: the same.
  const made = run([], [box('a', 0), box('b', 400), { op: 'create', element: { type: 'arrow', from: 'a', to: 'b' } }]);
  assert.equal(made.elements[2].key, 'a>b');
});

test('a key or a ref given is the name; a second line between the same two has none', () => {
  const r = run([], [box('a', 0), box('b', 400), { op: 'connect', from: 'a', to: 'b', key: 'first' }, { op: 'connect', from: 'a', to: 'b', ref: 'wire' }, { op: 'connect', from: 'a', to: 'b' }, { op: 'connect', from: 'a', to: 'b' }]);
  assert.deepEqual(r.elements.map((el) => el.key), ['a', 'b', 'first', 'wire', 'a>b', undefined]);
  // The other way round is another name.
  const back = run(r.elements, [{ op: 'connect', from: 'b', to: 'a' }]);
  assert.equal(back.elements.at(-1)?.key, 'b>a');
});

test('an end on a port or a row named by words is key.port; an end without a key gives no name', () => {
  const r = run([], [box('mcu', 0, { ports: { right: ['v3', 'TX'] } }), box('bus3v3', 400), { op: 'connect', from: 'mcu.v3', to: 'bus3v3' }, { op: 'connect', from: 'mcu', fromPort: 'TX', to: 'bus3v3' }]);
  assert.deepEqual(r.elements.slice(2).map((el) => el.key), ['mcu.v3>bus3v3', 'mcu.TX>bus3v3']);
  const loose = run([], [box('a', 0), box('my box', 400), { op: 'connect', from: 'a', to: 'my box' }]);
  assert.equal(loose.elements[2].key, undefined);
  // A name too long to be a key is none.
  const long = 'k'.repeat(40);
  const far = run([], [box(long, 0), box(`${long}2`, 400), { op: 'connect', from: long, to: `${long}2` }]);
  assert.equal(far.elements[2].key, undefined);
});

test('a diagram edge between two boxes joined by connect names that line: no second one is made', () => {
  const r = run([], [{ op: 'diagram', nodes: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }], edges: [] }, { op: 'connect', from: 'a', to: 'b' }]);
  const next = run(r.elements, [{ op: 'diagram', layout: 'keep', nodes: [], edges: [{ from: 'a', to: 'b', label: '送る' }] }]);
  assert.equal(next.elements.filter(isLinear).length, 1);
  assert.equal(line(next.elements, 'a>b').label, '送る');
});
