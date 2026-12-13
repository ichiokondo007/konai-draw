import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bodyBox, cellTextColor, clearBodyFills, createTable, tableColors, withTableColors } from '../src/core/table.ts';
import { parse, serialize, DEFAULT_APP_STATE } from '../src/core/scene.ts';
import { applyOps, describeScene } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import type { TableElement } from '../src/core/types.ts';

const measure = (t: string, size: number) => t.length * size / 2;
let n = 0;
const rng = () => ((n = (n * 9301 + 49297) % 233280) / 233280);
const make = (texts: string[][], header = true): TableElement => ({ ...createTable(0, 0, texts, header, {}, measure, undefined, rng), x: 100, y: 100 });
const both = (): TableElement => ({ ...make([['a', 'b', 'c'], ['d', 'e', 'f'], ['g', 'h', 'i']]), headerColumn: true });

test('the four colours: header cells (corner once), header text, body background, lines; read back', () => {
  const t = both();
  const c = withTableColors(t, { headerFill: '#b3e3fc', headerText: '#19396c', bodyFill: '#fff2ce', bodyText: '#1153bf' }, measure);
  for (let i = 0; i < 3; i++) {
    assert.equal(c.cells[0][i].fill, '#b3e3fc');
    assert.equal(c.cells[i][0].fill, '#b3e3fc');
  }
  assert.equal(c.cells[1][1].fill, undefined);
  assert.equal(c.cells[2][2].fill, undefined);
  assert.deepEqual(tableColors(c), { headerFill: '#b3e3fc', headerText: '#19396c', bodyFill: '#fff2ce', bodyText: '#1153bf' });
  // Header text the same as the lines: no field of its own; transparent header fill: no fills.
  const plain = withTableColors(c, { headerFill: 'transparent', headerText: '#1153bf', bodyFill: '#fff2ce', bodyText: '#1153bf' }, measure);
  assert.ok(!('headerTextColor' in plain));
  assert.equal(plain.cells[0][1].fill, undefined);
  assert.equal(tableColors(plain).headerFill, 'transparent');
  assert.equal(tableColors(plain).headerText, '#1153bf');
});

test('the background is painted under the body only', () => {
  const t = make([['a', 'b'], ['c', 'd']]);
  assert.deepEqual(bodyBox(t), { x: 100, y: 100 + t.rowHeights[0], width: t.width, height: t.height - t.rowHeights[0] });
  const b = { ...t, headerColumn: true as const };
  assert.deepEqual(bodyBox(b), { x: 100 + t.columnWidths[0], y: 100 + t.rowHeights[0], width: t.width - t.columnWidths[0], height: t.height - t.rowHeights[0] });
  const none = make([['a', 'b'], ['c', 'd']], false);
  assert.deepEqual(bodyBox(none), { x: 100, y: 100, width: none.width, height: none.height });
  assert.equal(bodyBox(make([['a', 'b']])), null);
});

test('a cell text colour: header text in its own colour, the rest in the lines colour', () => {
  const t = { ...both(), strokeColor: '#1153bf', headerTextColor: '#ffffff' };
  assert.equal(cellTextColor(t, 0, 2), '#ffffff');
  assert.equal(cellTextColor(t, 2, 0), '#ffffff');
  assert.equal(cellTextColor(t, 1, 1), '#1153bf');
  assert.equal(cellTextColor({ ...t, header: false, headerColumn: undefined }, 0, 1), '#1153bf');
});

test('clearing the body cells colours keeps the header cells', () => {
  const t = withTableColors(both(), { headerFill: '#b3e3fc', headerText: '#1e1e1e', bodyFill: 'transparent', bodyText: '#1e1e1e' }, measure);
  const painted = { ...t, cells: t.cells.map((r, i) => r.map((c, j) => (i === 1 && j === 1 ? { ...c, fill: '#fbd8a4' } : c))) };
  const clear = clearBodyFills(painted);
  assert.equal(clear.cells[1][1].fill, undefined);
  assert.equal(clear.cells[0][1].fill, '#b3e3fc');
  assert.equal(clearBodyFills(t), t);
});

test('the file keeps a header text colour; a bad one is left out; ops and describe', () => {
  const t = { ...make([['a', 'b'], ['c', 'd']]), headerTextColor: '#ffffff' };
  const r = parse(serialize([t], DEFAULT_APP_STATE));
  assert.ok(r.ok && r.elements[0].type === 'table' && r.elements[0].headerTextColor === '#ffffff');
  const raw = JSON.parse(serialize([t], DEFAULT_APP_STATE));
  raw.elements[0].headerTextColor = 42;
  const bad = parse(JSON.stringify(raw));
  assert.ok(bad.ok && bad.elements[0].type === 'table' && !('headerTextColor' in bad.elements[0]));
  const ctx = { measure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', rng };
  const made = applyOps([], [
    { op: 'create', ref: 't', element: { type: 'table', x: 0, y: 0, rows: [['k', 'v'], ['1', '2']], headerTextColor: '#ffffff' } },
  ], ctx);
  assert.ok(made.ok, made.ok ? '' : made.error);
  if (!made.ok) return;
  const el = made.elements[0];
  assert.ok(el.type === 'table' && el.headerTextColor === '#ffffff');
  assert.equal(describeScene(made.elements, 0).elements[0].headerTextColor, '#ffffff');
  const off = applyOps(made.elements, [{ op: 'update', id: el.id, set: { headerTextColor: null } }], ctx);
  assert.ok(off.ok && off.elements[0].type === 'table' && !('headerTextColor' in off.elements[0]));
  const on = applyOps(made.elements, [{ op: 'update', id: el.id, set: { headerTextColor: '#123456' } }], ctx);
  assert.ok(on.ok && on.elements[0].type === 'table' && on.elements[0].headerTextColor === '#123456');
});

test('a change to other colours leaves header cells coloured one by one as they are', () => {
  const t = both();
  const own = { ...t, cells: t.cells.map((r, i) => r.map((c, j) => (i === 0 && j === 1 ? { ...c, fill: '#fbd8a4' } : i === 0 && j === 2 ? { ...c, fill: '#adf2b4' } : c))) };
  const next = withTableColors(own, { ...tableColors(own), bodyFill: '#fff2ce' }, measure);
  assert.equal(next.cells[0][1].fill, '#fbd8a4');
  assert.equal(next.cells[0][2].fill, '#adf2b4');
  assert.equal(next.cells[0][0].fill, undefined);
  assert.equal(next.backgroundColor, '#fff2ce');
});

test('header text: shown as drawn on a table without lines; set only when picked', () => {
  const t = { ...both(), strokeColor: 'transparent' };
  assert.equal(tableColors(t).headerText, '#1e1e1e');
  const blue = withTableColors(t, { ...tableColors(t), bodyText: '#1153bf' }, measure);
  assert.ok(!('headerTextColor' in blue), JSON.stringify(blue.headerTextColor));
  // A table without a header keeps no header text colour of its own when its lines change.
  const plain = make([['a', 'b'], ['c', 'd']], false);
  assert.ok(!('headerTextColor' in withTableColors(plain, { ...tableColors(plain), bodyText: '#1153bf' }, measure)));
  // Picked: kept, also when the lines change after.
  const white = withTableColors(t, { ...tableColors(t), headerText: '#ffffff' }, measure);
  assert.equal(white.headerTextColor, '#ffffff');
  assert.equal(withTableColors(white, { ...tableColors(white), bodyText: '#1153bf' }, measure).headerTextColor, '#ffffff');
});
