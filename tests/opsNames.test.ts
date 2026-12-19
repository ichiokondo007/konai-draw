// Names that last from one call to the next: a ref given without a key is the element's key.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import type { DrawElement } from '../src/core/types.ts';

let n = 0;
const ctx = (): OpsContext => ({ measure: (t, size) => t.length * size / 2, now: Date.UTC(2026, 11, 19), style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280) });
const run = (els: readonly DrawElement[], ops: unknown[]) => { const r = applyOps(els, ops, ctx()); if (!r.ok) throw new Error(`${r.index}: ${r.error}`); return r; };
const refused = (els: readonly DrawElement[], ops: unknown[]): string => { const r = applyOps(els, ops, ctx()); assert.equal(r.ok, false, 'expected a refusal'); return r.ok ? '' : r.error; };
const box = (ref: string, x: number, more: Record<string, unknown> = {}) => ({ op: 'create', ref, element: { type: 'rectangle', x, y: 0, ...more } });

test('a ref given without a key is the element\'s key: the next call names it so', () => {
  const first = run([], [box('mcu', 0, { ports: { right: ['OUT'] } }), box('memo', 400), { op: 'connect', ref: 'wire', from: 'mcu', to: 'memo' }]);
  assert.deepEqual(first.elements.map((el) => el.key), ['mcu', 'memo', 'wire']);
  assert.deepEqual(first.refs, { mcu: first.elements[0].id, memo: first.elements[1].id, wire: first.elements[2].id });
  const next = run(first.elements, [{ op: 'update', id: 'memo', set: { x: 500 } }, { op: 'connect', from: 'mcu.OUT', to: 'memo', key: 'second' }, { op: 'delete', ids: ['wire'] }]);
  assert.equal(next.elements[1].x, 500);
  assert.deepEqual(next.elements.map((el) => el.key), ['mcu', 'memo', 'second']);
});

test('a key written beside the ref stays the lasting name; the ref is the list\'s own', () => {
  const r = run([], [box('tbl', 0, { key: 'routes' }), { op: 'update', id: 'tbl', set: { x: 10 } }]);
  assert.deepEqual([r.elements[0].key, r.elements[0].x], ['routes', 10]);
  assert.match(refused(r.elements, [{ op: 'update', id: 'tbl', set: { x: 0 } }]), /no element tbl.*ref.*only.*key/);
});

test('a ref that cannot be a key stays the list\'s own; a ref another element is already called is refused, saying whose it is', () => {
  const r = run([], [box('my box', 0), { op: 'update', id: 'my box', set: { x: 5 } }, box('a>b', 300)]);
  assert.deepEqual(r.elements.map((el) => el.key), [undefined, undefined]);
  const named = run([], [box('mcu', 0)]);
  assert.match(refused(named.elements, [box('mcu', 300)]), /ref mcu.*already.*name.*another/);
  // Deleted first in the same list, the name is free again.
  const again = run(named.elements, [{ op: 'delete', ids: ['mcu'] }, box('mcu', 300)]);
  assert.deepEqual(again.elements.map((el) => [el.key, el.x]), [['mcu', 300]]);
  // A group's ref names no element and stays the list's own.
  const g = run([], [box('a', 0), box('b', 300), { op: 'group', ref: 'pair', ids: ['a', 'b'] }, { op: 'move', ids: ['pair'], dx: 0, dy: 50 }]);
  assert.deepEqual(g.elements.map((el) => [el.key, el.y]), [['a', 50], ['b', 50]]);
});

test('a copy has no key, whatever the original was called', () => {
  const r = run([], [box('a', 0), { op: 'duplicate', ids: ['a'], dx: 300, dy: 0 }]);
  assert.deepEqual(r.elements.map((el) => el.key), ['a', undefined]);
});

test('connect: an end written as {id, port}; a field connect does not know is refused with those it has', () => {
  const base = run([], [box('mcu', 0, { ports: { right: ['OUT'] } }), box('led', 400, { ports: { left: ['IN'] } })]);
  const r = run(base.elements, [{ op: 'connect', from: { id: 'mcu', port: 'OUT' }, to: { key: 'led', port: 'IN' } }]);
  const wire = r.elements[2];
  assert.ok(wire.type === 'arrow');
  assert.deepEqual([wire.startBinding, wire.endBinding], [{ elementId: base.elements[0].id, port: 'OUT' }, { elementId: base.elements[1].id, port: 'IN' }]);
  assert.match(refused(base.elements, [{ op: 'connect', from: 'mcu', to: 'led', waypointz: [[1, 2]] }]), /waypointz: not a field of connect.*via/);
  assert.match(refused(base.elements, [{ op: 'connect', from: { port: 'OUT' }, to: 'led' }]), /from/);
});
