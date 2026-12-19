import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_ROWS, cellAt, columnBorderAt, createTable, deleteColumn, deleteRow, insertColumn, insertRow, looksLikeTable, parseDelimited, pasteTexts,
  tableTexts, toTsv, updateCells, withData,
} from '../src/core/table.ts';
import { STYLE_SECTIONS } from '../src/core/elements.ts';
import { hitTest } from '../src/core/hit.ts';
import { isBindable } from '../src/core/bindings.ts';
import { parse, serialize, DEFAULT_APP_STATE } from '../src/core/scene.ts';
import type { TableElement } from '../src/core/types.ts';

const measure = (t: string, size: number) => t.length * size / 2;
let n = 0;
const rng = () => ((n = (n * 9301 + 49297) % 233280) / 233280);
const make = (texts: string[][], header = true): TableElement => createTable(0, 0, texts, header, {}, measure, undefined, rng);

test('a table fits its columns to the longest text and its rows to one line', () => {
  const t = make([['Destination', 'Next Hop'], ['192.168.1.0/24', 'eth0']]);
  assert.deepEqual(t.columnWidths, [132, 84]);
  assert.deepEqual(t.rowHeights, [32, 32]);
  assert.equal(t.width, 216);
  assert.equal(t.height, 64);
  assert.equal(t.header, true);
  assert.deepEqual(tableTexts(t), [['Destination', 'Next Hop'], ['192.168.1.0/24', 'eth0']]);
});

test('a long text stops the column at 280 and wraps, making its row taller', () => {
  const words = Array.from({ length: 30 }, () => 'abcdefgh').join(' ');
  const t = make([['a'], [words]], false);
  assert.deepEqual(t.columnWidths, [280]);
  assert.equal(t.rowHeights[0], 32);
  assert.ok(t.rowHeights[1] > 32 * 3, String(t.rowHeights[1]));
});

test('cells under a point, turned or not; column borders', () => {
  const t = { ...make([['aa', 'bb'], ['cc', 'dd']]), x: 100, y: 100 };
  const [w0] = t.columnWidths;
  assert.deepEqual(cellAt(t, 100 + w0 + 5, 100 + 40), { row: 1, col: 1 });
  assert.equal(cellAt(t, 50, 50), null);
  // Turned a quarter round its middle: what was the top-left cell is now at the top-right.
  const turned = { ...t, angle: Math.PI / 2 };
  const cx = t.x + t.width / 2, cy = t.y + t.height / 2;
  // The unturned point (t.x + 5, t.y + 5) turned clockwise a quarter round the middle.
  const [ux, uy] = [t.x + 5 - cx, t.y + 5 - cy];
  assert.deepEqual(cellAt(turned, cx - uy, cy + ux), { row: 0, col: 0 });
  assert.equal(columnBorderAt(t, 100 + w0 + 3, 120, 6), 0);
  assert.equal(columnBorderAt(t, 100 + w0 / 2, 120, 6), null);
  assert.equal(columnBorderAt(t, 100 + t.width - 2, 120, 6), 1);
});

test('rows and columns in and out; colours stay on their cells; the last one stays', () => {
  const base = make([['a', 'b'], ['c', 'd']]);
  const t = updateCells(base, { r0: 1, c0: 1, r1: 1, c1: 1 }, { fill: '#ff0000' }, measure);
  const down = insertRow(t, 0, measure);
  assert.equal(down.cells.length, 3);
  assert.equal(down.cells[2][1].fill, '#ff0000');
  assert.equal(down.cells[0][0].text, '');
  assert.equal(down.height, down.rowHeights.reduce((a, b) => a + b, 0));
  const right = insertColumn(t, 1, measure);
  assert.equal(right.cells[1][2].fill, '#ff0000');
  assert.equal(right.columnWidths[1], 64);
  assert.equal(right.width, right.columnWidths.reduce((a, b) => a + b, 0));
  const gone = deleteColumn(t, 0, measure);
  assert.deepEqual(gone.cells.map((r) => r.map((c) => c.text)), [['b'], ['d']]);
  assert.equal(gone.cells[1][0].fill, '#ff0000');
  const one = deleteRow(deleteRow(t, 0, measure), 0, measure);
  assert.equal(one.cells.length, 1);
  assert.equal(deleteColumn(deleteColumn(t, 0, measure), 0, measure).columnWidths.length, 1);
});

test('a range of cells changes; a colour taken off leaves no field', () => {
  const t = make([['a', 'b'], ['c', 'd']]);
  const red = updateCells(t, { r0: 0, c0: 0, r1: 1, c1: 0 }, { fill: '#ff0000', bold: true }, measure);
  assert.equal(red.cells[0][0].fill, '#ff0000');
  assert.equal(red.cells[1][0].bold, true);
  assert.equal(red.cells[0][1].fill, undefined);
  const plain = updateCells(red, { r0: 0, c0: 0, r1: 0, c1: 0 }, { fill: undefined }, measure);
  assert.ok(!('fill' in plain.cells[0][0]));
  assert.equal(plain.cells[1][0].fill, '#ff0000');
});

test('pasting a block grows the table; the data window keeps colours and widths by place', () => {
  const t = make([['a', 'b'], ['c', 'd']]);
  const big = pasteTexts(t, { row: 1, col: 1 }, [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9']], measure);
  assert.equal(big.cells.length, 4);
  assert.equal(big.columnWidths.length, 4);
  assert.equal(big.cells[3][3].text, '9');
  assert.equal(big.cells[1][0].text, 'c');
  const red = { ...updateCells(t, { r0: 1, c0: 1, r1: 1, c1: 1 }, { fill: '#00ff00' }, measure), columnWidths: [150, 90] };
  const again = withData(red, [['x', 'y', 'z'], ['c', 'd', 'e']], [[{}, {}, {}], [{ bold: true }, {}, {}]], false, measure);
  assert.equal(again.cells[1][1].fill, '#00ff00');
  assert.equal(again.cells[1][0].bold, true);
  assert.equal(again.columnWidths[0], 150);
  assert.equal(again.columnWidths[1], 90);
  assert.equal(again.columnWidths.length, 3);
  assert.equal(again.header, false);
});

test('pasted text: tabs or commas, quoted line breaks and quotes, CRLF, no empty last row', () => {
  const rows = parseDelimited('a\t"b\nc"\r\nd\t"e""f"\n');
  assert.deepEqual(rows, [['a', 'b\nc'], ['d', 'e"f']]);
  assert.deepEqual(parseDelimited(toTsv(rows)), rows);
  assert.deepEqual(parseDelimited('x,y\n1'), [['x', 'y'], ['1', '']]);
  assert.equal(looksLikeTable([['x']]), false);
  assert.equal(looksLikeTable([['x', 'y']]), true);
  assert.equal(looksLikeTable([['x'], ['y']]), true);
});

test('the file keeps a table; damaged ones are mended or left out', () => {
  const t = updateCells(make([['a', 'b'], ['c', 'd']]), { r0: 0, c0: 0, r1: 0, c1: 0 }, { fill: '#ff0000', align: 'right', italic: true }, measure);
  const r = parse(serialize([t], DEFAULT_APP_STATE));
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.elements[0], t);
  const raw = JSON.parse(serialize([t, { ...t, id: 'b' }, { ...t, id: 'c' }, { ...t, id: 'd' }], DEFAULT_APP_STATE));
  raw.elements[0].cells[1] = [{ text: 'only' }];
  raw.elements[0].columnWidths = [Number.NaN, 'x', 5];
  delete raw.elements[1].cells;
  raw.elements[2].cells = Array.from({ length: 500 }, () => [{ text: 'r' }]);
  raw.elements[3].cells[0][0] = { text: 7, fill: 3, align: 'up', bold: 'yes' };
  const back = parse(JSON.stringify(raw));
  assert.ok(back.ok);
  if (!back.ok) return;
  assert.deepEqual(back.elements.map((e) => e.id), [t.id, 'c', 'd']);
  const [mended, long, odd] = back.elements;
  assert.ok(mended.type === 'table' && mended.cells[1].length === 2 && mended.cells[1][1].text === '');
  assert.ok(mended.type === 'table' && mended.columnWidths.length === 2 && mended.columnWidths.every((w) => Number.isFinite(w) && w >= 24));
  assert.ok(long.type === 'table' && long.cells.length === MAX_ROWS && long.rowHeights.length === MAX_ROWS);
  assert.ok(odd.type === 'table' && odd.cells[0][0].text === '' && !('fill' in odd.cells[0][0]) && !('align' in odd.cells[0][0]) && !('bold' in odd.cells[0][0]));
  assert.ok(mended.width === mended.columnWidths.reduce((a, b) => a + b, 0));
});

test('a table is hit anywhere inside, takes line ends, and has the shape rows with text size and font', () => {
  const t = make([['a', 'b'], ['c', 'd']]);
  assert.ok(hitTest(t, t.width / 2, t.height / 2));
  assert.ok(!hitTest(t, t.width + 40, t.height + 40));
  assert.ok(isBindable(t));
  assert.deepEqual(STYLE_SECTIONS.table, ['strokeColor', 'backgroundColor', 'fillStyle', 'fillDensity', 'fillAngle', 'strokeWidth', 'strokeStyle', 'roughness', 'rounded', 'cornerRadius', 'tableHeader', 'labelSize', 'fontFamily', 'cellAlign', 'cellBold', 'cellItalic', 'opacity']);
});

test('ops: a table from rows; a preset fills it; cells, header and widths set; rows and columns in and out; describe', async () => {
  const { applyOps, describeScene } = await import('../src/core/ops.ts');
  const { DEFAULT_STYLE } = await import('../src/core/elements.ts');
  const ctx = () => ({ measure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', rng });
  const r = applyOps([], [
    { op: 'create', ref: 't', element: { type: 'table', x: 10, y: 20, rows: [['Key', 'Payload'], ['1234', '{...}']], header: true, style: { preset: 'card', color: 'skyBlue' } } },
    { op: 'update', id: 't', set: { cells: [{ row: 1, col: 0, text: '4567', fill: '#b2f2bb', bold: true }], columnWidths: [100, 120] } },
    { op: 'tableInsert', id: 't', row: 1 },
    { op: 'tableDelete', id: 't', col: 0 },
  ], ctx());
  assert.ok(r.ok, r.ok ? '' : r.error);
  if (!r.ok) return;
  const t = r.elements[0];
  assert.ok(t.type === 'table');
  if (t.type !== 'table') return;
  assert.notEqual(t.backgroundColor, 'transparent');
  assert.deepEqual(t.columnWidths, [120]);
  assert.equal(t.cells.length, 3);
  assert.deepEqual(tableTexts(t), [['Payload'], [''], ['{...}']]);
  assert.equal(t.width, 120);
  const d = describeScene(r.elements, 0).elements[0];
  assert.equal(d.rows, 3);
  assert.equal(d.columns, 1);
  assert.equal(d.header, true);
  assert.deepEqual(d.texts, [['Payload'], [''], ['{...}']]);
  const filled = applyOps([], [{ op: 'create', ref: 't', element: { type: 'table', x: 0, y: 0, rows: [['a', 'b'], ['c', 'd']] } }, { op: 'update', id: 't', set: { cells: [{ row: 1, col: 0, fill: '#b2f2bb', bold: true }] } }], ctx());
  assert.ok(filled.ok && filled.elements[0].type === 'table' && filled.elements[0].cells[1][0].fill === '#b2f2bb' && filled.elements[0].cells[1][0].bold === true);
  for (const bad of [
    [{ op: 'create', element: { type: 'table', x: 0, y: 0, rows: [] } }],
    [{ op: 'create', element: { type: 'table', x: 0, y: 0, rows: [['a', 3]] } }],
    [{ op: 'create', ref: 't', element: { type: 'table', x: 0, y: 0, rows: [['a']] } }, { op: 'update', id: 't', set: { cells: [{ row: 5, col: 0, text: 'x' }] } }],
    [{ op: 'create', ref: 't', element: { type: 'table', x: 0, y: 0, rows: [['a']] } }, { op: 'tableInsert', id: 't', row: 1, col: 1 }],
    [{ op: 'create', ref: 't', element: { type: 'rectangle', x: 0, y: 0 } }, { op: 'tableInsert', id: 't', row: 0 }],
  ]) assert.equal(applyOps([], bad, ctx()).ok, false, JSON.stringify(bad));
});

test('a resized table scales its columns; the corner away from the handle stays, turned too', async () => {
  const { resizedTable } = await import('../src/core/table.ts');
  const { rotatePoint, centerOf } = await import('../src/core/rotate.ts');
  const t = { ...make([['aaaa', 'bb'], ['c', 'd']]), x: 50, y: 60 };
  const wide = resizedTable(t, t.width * 2, false, measure);
  assert.deepEqual(wide.columnWidths, t.columnWidths.map((w) => w * 2));
  assert.equal(wide.x, 50);
  assert.equal(wide.y, 60);
  const left = resizedTable(t, t.width * 2, true, measure);
  assert.equal(left.x + left.width, t.x + t.width);
  const turned = { ...t, angle: 0.5 };
  const after = resizedTable(turned, t.width * 2, false, measure);
  const a = rotatePoint([turned.x, turned.y], centerOf(turned), 0.5), b = rotatePoint([after.x, after.y], centerOf(after), 0.5);
  assert.ok(Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6);
});

test('pasted on the canvas, only tabs split columns: a sentence with commas is one column', () => {
  assert.deepEqual(parseDelimited('Hello, world\nnext line', '\t'), [['Hello, world'], ['next line']]);
  assert.equal(looksLikeTable(parseDelimited('just one line, with a comma', '\t')), false);
});

test('a style pasted on a table: the font becomes its text font, cell looks never become fields', async () => {
  const { applyStyleTo } = await import('../src/core/clipboard.ts');
  const t = make([['a', 'b'], ['c', 'd']]);
  const styled = applyStyleTo(t, { fontFamily: 'yomogi', cellAlign: 'center', cellBold: true, labelSize: 28, strokeColor: '#e03131' });
  assert.equal(styled.labelFont, 'yomogi');
  assert.equal(styled.labelSize, 28);
  assert.equal(styled.strokeColor, '#e03131');
  assert.ok(!('fontFamily' in styled) && !('cellAlign' in styled) && !('cellBold' in styled), JSON.stringify(Object.keys(styled)));
});
