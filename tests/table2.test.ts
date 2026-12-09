import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cellFont, createTable, deleteRow, insertRow, rowBorderAt, scaleTable, setRowHeight, tabAt, tableScheme, cellsScheme } from '../src/core/table.ts';
import { parse, serialize, DEFAULT_APP_STATE } from '../src/core/scene.ts';
import { applyOps, describeScene } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import type { TableElement } from '../src/core/types.ts';

const measure = (t: string, size: number) => t.length * size / 2;
let n = 0;
const rng = () => ((n = (n * 9301 + 49297) % 233280) / 233280);
const make = (texts: string[][], header = true): TableElement => ({ ...createTable(0, 0, texts, header, {}, measure, undefined, rng), x: 100, y: 100 });

test('a header column: the first column bold and centred, the others not', () => {
  const t = { ...make([['a', 'b'], ['c', 'd']], false), headerColumn: true as const };
  assert.deepEqual([cellFont(t, 1, 0).bold, cellFont(t, 1, 0).align], [true, 'center']);
  assert.deepEqual([cellFont(t, 1, 1).bold, cellFont(t, 1, 1).align], [false, 'left']);
});

test('row heights: a set height, never under the text; kept with its row in and out; scaled', () => {
  const t = make([['a', 'b'], ['c', 'd'], ['e', 'f']]);
  const tall = setRowHeight(t, 1, 80, measure);
  assert.equal(tall.rowHeights[1], 80);
  assert.deepEqual(tall.rowMinHeights, [0, 80, 0]);
  assert.equal(tall.height, 32 + 80 + 32);
  assert.equal(setRowHeight(t, 1, 5, measure).rowHeights[1], 32);
  const gone = deleteRow(tall, 0, measure);
  assert.deepEqual(gone.rowMinHeights, [80, 0]);
  assert.equal(gone.rowHeights[0], 80);
  const more = insertRow(tall, 0, measure);
  assert.deepEqual(more.rowMinHeights, [0, 0, 80, 0]);
  const big = scaleTable(tall, tall.width * 2, tall.height * 2, measure);
  assert.deepEqual(big.columnWidths, tall.columnWidths.map((w) => w * 2));
  assert.deepEqual(big.rowHeights, [64, 160, 64]);
  assert.equal(big.x, tall.x);
  assert.equal(big.y, tall.y);
  // Back to its text's height: no min heights left in the element.
  const plain = setRowHeight(tall, 1, 0, measure);
  assert.ok(!('rowMinHeights' in plain));
});

test('a palette click on a table: header cells (once at the corner) and the lines; the body untouched; no header: the background', () => {
  const t = { ...make([['a', 'b'], ['c', 'd']]), headerColumn: true as const };
  const card = tableScheme(t, 'card', 'skyBlue', 2, measure);
  assert.ok(card);
  if (!card) return;
  assert.equal(card.cells[0][0].fill, '#b3e3fc');
  assert.equal(card.cells[0][1].fill, '#b3e3fc');
  assert.equal(card.cells[1][0].fill, '#b3e3fc');
  assert.equal(card.cells[1][1].fill, undefined);
  assert.equal(card.strokeColor, '#1153bf');
  const line = tableScheme(t, 'single', 'red', 4, measure);
  assert.ok(line && line.strokeColor === '#cb103d' && line.cells[0][0].fill === undefined);
  const light = tableScheme(t, 'single', 'orange', 2, measure);
  assert.ok(light && light.cells[0][1].fill === '#fbd8a4' && light.strokeColor === t.strokeColor);
  const none = tableScheme(make([['a', 'b'], ['c', 'd']], false), 'single', 'green', 1, measure);
  assert.ok(none && none.backgroundColor === '#cbfad4' && none.cells.every((r) => r.every((c) => !c.fill)));
  const cells = cellsScheme(t, { r0: 0, c0: 1, r1: 1, c1: 1 }, 'card', 'green', 2, measure);
  assert.ok(cells && cells.cells[1][1].fill === '#adf2b4' && cells.cells[1][0].fill === undefined && cells.strokeColor === t.strokeColor);
  const ink = cellsScheme(t, { r0: 1, c0: 1, r1: 1, c1: 1 }, 'single', 'green', 5, measure);
  assert.ok(ink && ink.strokeColor === '#176331' && ink.cells[1][1].fill === undefined);
});

test('tabs: above a column, left of a row, their borders; none near a corner; turned too', () => {
  const t = make([['aaaa', 'bbbb'], ['c', 'd']]);
  const [w0] = t.columnWidths;
  // Tabs are 16 screen px deep, 4 px off the edge; at zoom 1 the column tabs are at y 80..96.
  assert.deepEqual(tabAt(t, 100 + w0 + 20, 88, 1), { kind: 'col', index: 1, border: false });
  assert.deepEqual(tabAt(t, 88, 100 + 48, 1), { kind: 'row', index: 1, border: false });
  assert.deepEqual(tabAt(t, 100 + w0 + 1, 88, 1), { kind: 'col', index: 0, border: true });
  assert.equal(tabAt(t, 102, 88, 1), null);
  assert.equal(tabAt(t, 100 + w0 + 20, 50, 1), null);
  const turned = { ...t, angle: Math.PI / 2 };
  const cx = t.x + t.width / 2, cy = t.y + t.height / 2;
  const [ux, uy] = [100 + w0 + 20 - cx, 88 - cy];
  assert.deepEqual(tabAt(turned, cx - uy, cy + ux, 1), { kind: 'col', index: 1, border: false });
  assert.equal(rowBorderAt(t, 100 + 10, 100 + 32 + 2, 5), 0);
  assert.equal(rowBorderAt(t, 100 + 10, 100 + 16, 5), null);
});

test('the file keeps a header column and row heights; bad ones are left out; ops and describe', () => {
  const t = { ...setRowHeight(make([['a', 'b'], ['c', 'd']]), 1, 60, measure), headerColumn: true as const };
  const r = parse(serialize([t], DEFAULT_APP_STATE));
  assert.ok(r.ok && r.elements[0].type === 'table');
  if (!r.ok || r.elements[0].type !== 'table') return;
  assert.equal(r.elements[0].headerColumn, true);
  assert.deepEqual(r.elements[0].rowMinHeights, [0, 60]);
  const raw = JSON.parse(serialize([t], DEFAULT_APP_STATE));
  raw.elements[0].headerColumn = 'yes';
  raw.elements[0].rowMinHeights = [Number.NaN, -3];
  const bad = parse(JSON.stringify(raw));
  assert.ok(bad.ok && bad.elements[0].type === 'table' && !('headerColumn' in bad.elements[0]) && !('rowMinHeights' in bad.elements[0]));
  const ctx = { measure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', rng };
  const made = applyOps([], [
    { op: 'create', ref: 't', element: { type: 'table', x: 0, y: 0, rows: [['k', 'v'], ['1', '2']], headerColumn: true } },
    { op: 'update', id: 't', set: { rowMinHeights: [0, 50] } },
  ], ctx);
  assert.ok(made.ok, made.ok ? '' : made.error);
  if (!made.ok) return;
  const el = made.elements[0];
  assert.ok(el.type === 'table' && el.headerColumn === true && el.rowHeights[1] === 50);
  assert.equal(describeScene(made.elements, 0).elements[0].headerColumn, true);
  assert.equal(applyOps(made.elements, [{ op: 'update', id: el.id, set: { rowMinHeights: [1] } }], ctx).ok, false);
});
