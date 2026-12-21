// A line's end on a row of a table (Binding.row): at the row's middle on the table's left or right side; it
// follows rows put in, taken out and resized. See docs/superpowers/specs/2026-12-22-examples-design.md §3.2.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { rowAt, shiftRows, unbindMissing, updateBoundArrows } from '../src/core/bindings.ts';
import { parse, serialize } from '../src/core/scene.ts';
import { applyOps, describeScene } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import type { DrawElement, LinearElement, Point, TableElement } from '../src/core/types.ts';

const ctx: OpsContext = { measure: (t, size) => t.length * size * 0.6, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font' };
const run = (els: readonly DrawElement[], ops: unknown[]): DrawElement[] => {
  const r = applyOps(els, ops, ctx);
  assert.ok(r.ok, r.ok ? '' : r.error);
  return r.elements;
};
const refused = (els: readonly DrawElement[], ops: unknown[]): string => {
  const r = applyOps(els, ops, ctx);
  assert.ok(!r.ok);
  return r.error;
};
const keyed = (els: readonly DrawElement[], key: string): DrawElement => {
  const el = els.find((e) => e.key === key);
  assert.ok(el, `no ${key}`);
  return el;
};
const table = (els: readonly DrawElement[], key: string): TableElement => {
  const el = keyed(els, key);
  assert.ok(el.type === 'table');
  return el;
};
const lineOf = (els: readonly DrawElement[], key: string): LinearElement => {
  const el = keyed(els, key);
  assert.ok(el.type === 'line' || el.type === 'arrow');
  return el;
};
const ends = (l: LinearElement): [Point, Point] => {
  const pts = l.points.map(([x, y]): Point => [l.x + x, l.y + y]);
  return [pts[0], pts[pts.length - 1]];
};
/** The middle height of a table's row. */
const rowMiddle = (t: TableElement, row: number): number => t.y + t.rowHeights.slice(0, row).reduce((a, b) => a + b, 0) + t.rowHeights[row] / 2;

const TWO = [
  { op: 'create', element: { type: 'table', key: 'order', x: 0, y: 0, rows: [['注文'], ['注文ID'], ['顧客ID'], ['注文日']] } },
  { op: 'create', element: { type: 'table', key: 'customer', x: 500, y: 40, rows: [['顧客'], ['顧客ID'], ['名前']] } },
];

test('connect with fromRow / toRow ties each end at its row\'s middle, on the side that faces the other table', () => {
  const els = run([], [...TWO, { op: 'connect', key: 'rel', from: 'order', fromRow: 2, to: 'customer', toRow: '顧客ID', kind: 'line', route: 'elbow' }]);
  const l = lineOf(els, 'rel'), a = table(els, 'order'), b = table(els, 'customer');
  assert.deepEqual(l.startBinding, { elementId: a.id, side: 'right', row: 2 });
  assert.deepEqual(l.endBinding, { elementId: b.id, side: 'left', row: 1 });
  const [p, q] = ends(l);
  assert.ok(Math.abs(p[1] - rowMiddle(a, 2)) < 0.01 && p[0] >= a.x + a.width);
  assert.ok(Math.abs(q[1] - rowMiddle(b, 1)) < 0.01 && q[0] <= b.x);
});

test('"table.words" names a row as it names a port; a side may be written; describe says the rows', () => {
  const els = run([], [...TWO, { op: 'connect', key: 'rel', from: 'order.顧客ID', to: 'customer.顧客ID', toSide: 'right', kind: 'line' }]);
  const l = lineOf(els, 'rel');
  assert.equal(l.startBinding?.row, 2);
  assert.deepEqual(l.endBinding, { elementId: table(els, 'customer').id, side: 'right', row: 1 });
  const said = describeScene(els, 1).elements.find((e) => e.key === 'rel');
  assert.equal(said?.fromRow, 2);
  assert.equal(said?.toRow, 1);
  assert.equal(said?.toSide, 'right');
});

test('a row that is not there, a row on something that is no table, and a side that is not left or right are refused', () => {
  assert.match(refused([], [...TWO, { op: 'connect', from: 'order', fromRow: 9, to: 'customer' }]), /fromRow/);
  assert.match(refused([], [...TWO, { op: 'connect', from: 'order', fromRow: '無い列', to: 'customer' }]), /注文ID/);
  assert.match(refused([], [...TWO, { op: 'connect', from: 'order', fromRow: 1, fromSide: 'top', to: 'customer' }]), /left or right/);
  assert.match(refused([], [...TWO, { op: 'create', element: { type: 'rectangle', key: 'box', x: 0, y: 400 } }, { op: 'connect', from: 'box', fromRow: 1, to: 'customer' }]), /table/);
});

test('the end follows its row: a row put in above moves it down, its own row taken out lets it go to the table as a whole', () => {
  const made = run([], [...TWO, { op: 'connect', key: 'rel', from: 'order', fromRow: 2, to: 'customer', toRow: 1, kind: 'line' }]);
  const more = run(made, [{ op: 'tableInsert', id: 'order', row: 1 }]);
  assert.equal(lineOf(more, 'rel').startBinding?.row, 3);
  assert.ok(Math.abs(ends(lineOf(more, 'rel'))[0][1] - rowMiddle(table(more, 'order'), 3)) < 0.01);
  // A row put in below leaves it.
  assert.equal(lineOf(run(made, [{ op: 'tableInsert', id: 'order', row: 3 }]), 'rel').startBinding?.row, 2);
  // One above taken out: up; its own taken out: no row any more.
  assert.equal(lineOf(run(made, [{ op: 'tableDelete', id: 'order', row: 1 }]), 'rel').startBinding?.row, 1);
  const gone = lineOf(run(made, [{ op: 'tableDelete', id: 'order', row: 2 }]), 'rel');
  assert.equal(gone.startBinding?.row, undefined);
  assert.equal(gone.startBinding?.elementId, table(made, 'order').id);
});

test('shiftRows moves the rows of the ends on one table only', () => {
  const made = run([], [...TWO, { op: 'connect', key: 'rel', from: 'order', fromRow: 2, to: 'customer', toRow: 1, kind: 'line' }]);
  const out = shiftRows(made, table(made, 'order').id, 0, 1);
  assert.equal(lineOf(out, 'rel').startBinding?.row, 3);
  assert.equal(lineOf(out, 'rel').endBinding?.row, 1);
  assert.equal(shiftRows(made, 'nothing', 0, 1), made);
});

test('a row keeps its end when the table\'s words grow; a row past the table\'s last is dropped when read', () => {
  const made = run([], [...TWO, { op: 'connect', key: 'rel', from: 'order', fromRow: 3, to: 'customer', toRow: 1, kind: 'line' }]);
  const grown = run(made, [{ op: 'update', id: 'order', set: { cells: [{ row: 1, col: 0, text: '注文ID\n（主キー）\n連番' }] } }]);
  assert.ok(Math.abs(ends(lineOf(grown, 'rel'))[0][1] - rowMiddle(table(grown, 'order'), 3)) < 0.01);
  // Saved and read again: the same.
  const back = parse(serialize(made, {}));
  assert.ok(back.ok);
  assert.deepEqual(back.ok && lineOf(back.elements, 'rel').startBinding, lineOf(made, 'rel').startBinding);
  // A table that lost rows some other way: the end stays on the table.
  const short = made.map((el) => (el.key === 'rel' && (el.type === 'line' || el.type === 'arrow') ? { ...el, startBinding: { elementId: table(made, 'order').id, side: 'right' as const, row: 7 } } : el));
  const kept = lineOf(unbindMissing(short), 'rel').startBinding;
  assert.deepEqual(kept, { elementId: table(made, 'order').id, side: 'right' });
  assert.equal(updateBoundArrows(unbindMissing(short)).length, short.length);
});

test('reconnect moves an end to another row, or to the other side of the same row', () => {
  const made = run([], [...TWO, { op: 'connect', key: 'rel', from: 'order', fromRow: 2, to: 'customer', toRow: 1, kind: 'line' }]);
  assert.equal(lineOf(run(made, [{ op: 'reconnect', id: 'rel', fromRow: '注文日' }]), 'rel').startBinding?.row, 3);
  assert.deepEqual(lineOf(run(made, [{ op: 'reconnect', id: 'rel', fromSide: 'left' }]), 'rel').startBinding, { elementId: table(made, 'order').id, side: 'left', row: 2 });
  // Named anew with no row: the table as a whole.
  assert.equal(lineOf(run(made, [{ op: 'reconnect', id: 'rel', from: 'order' }]), 'rel').startBinding?.row, undefined);
});

test('rowAt: a point near a table\'s left or right edge is on the row at that height; elsewhere on none', () => {
  const els = run([], TWO);
  const t = table(els, 'order');
  assert.deepEqual(rowAt(t, [t.x + t.width + 3, rowMiddle(t, 2)], 8), { side: 'right', row: 2 });
  assert.deepEqual(rowAt(t, [t.x - 2, rowMiddle(t, 0)], 8), { side: 'left', row: 0 });
  assert.equal(rowAt(t, [t.x + t.width / 2, rowMiddle(t, 1)], 8), null);
  assert.equal(rowAt(t, [t.x + t.width + 30, rowMiddle(t, 1)], 8), null);
});
