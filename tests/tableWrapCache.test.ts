// A table's cells are wrapped (their text measured) once: again only when the text, the column's width, the
// size or the font is another, or when a font has come (src/core/table.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cellLines, createTable, fitTable, forgetCellLines, updateCells } from '../src/core/table.ts';
import type { TableElement } from '../src/core/types.ts';

/** A measure that counts how often it is asked. */
function counting(perChar = 0.6) {
  const m = { calls: 0, measure: (text: string, size: number) => { m.calls++; return text.length * size * perChar; } };
  return m;
}
const texts = [['品名', '数量'], ['えんぴつで塗った長い長い長い長い行は折り返す', '12'], ['abc def ghi jkl mno pqr stu vwx', '3']];
/** A table whose first column is too narrow for its long texts: they wrap. */
const table = (m: ReturnType<typeof counting>): TableElement => {
  const made = createTable(0, 0, texts, true, {}, m.measure, undefined, () => 0.5);
  return fitTable({ ...made, columnWidths: [120, made.columnWidths[1]] }, m.measure);
};
const all = (t: TableElement, m: ReturnType<typeof counting>) => t.cells.map((row, r) => row.map((_, c) => cellLines(t, r, c, m.measure)));

test('a cell that did not change is not measured again, at a redraw or a fit', () => {
  const m = counting();
  const t = table(m);
  const first = all(t, m);
  assert.ok(first[1][0].length > 1, 'the long text wraps');
  const after = m.calls;
  assert.ok(after > 0);
  for (let i = 0; i < 50; i++) assert.deepEqual(all(t, m), first);
  assert.equal(fitTable(t, m.measure), t);
  // Moved (a drag makes a new element at every step): the same cells.
  assert.deepEqual(all({ ...t, x: 300, y: -20 }, m), first);
  assert.equal(m.calls, after);
});

test('only the cell typed in is measured again; the lines are those a fresh wrap gives', () => {
  const m = counting();
  const t = table(m);
  all(t, m);
  const typed = updateCells(t, { r0: 2, c0: 1, r1: 2, c1: 1 }, { text: '34' }, m.measure);
  const before = m.calls;
  const lines = all(typed, m);
  assert.equal(m.calls, before, 'the fit measured the new text; drawing it measures nothing');
  const fresh = counting();
  assert.deepEqual(lines, all(typed, fresh));
  assert.ok(fresh.calls > 20, 'a fresh wrap of every cell measures many times');
  // One more letter: that cell's text only.
  const more = updateCells(typed, { r0: 2, c0: 1, r1: 2, c1: 1 }, { text: '345' }, m.measure);
  assert.ok(m.calls - before <= 4, `${m.calls - before} measures for one short cell`);
  assert.deepEqual(cellLines(more, 2, 1, m.measure), ['345']);
});

test('another column width, size or font is measured again; so is everything after a font came', () => {
  const m = counting();
  const t = table(m);
  const first = all(t, m);
  let before = m.calls;
  const narrow: TableElement = { ...t, columnWidths: [80, t.columnWidths[1]] };
  assert.ok(cellLines(narrow, 1, 0, m.measure).length > first[1][0].length);
  assert.ok(m.calls > before);
  before = m.calls;
  cellLines({ ...t, labelSize: 24 }, 1, 0, m.measure);
  assert.ok(m.calls > before);
  before = m.calls;
  cellLines({ ...t, labelFont: 'klee' }, 1, 0, m.measure);
  assert.ok(m.calls > before);
  before = m.calls;
  all(t, m);
  assert.equal(m.calls, before);
  forgetCellLines();
  assert.deepEqual(all(t, m), first);
  assert.ok(m.calls > before);
});

test('what one measure wrapped is not taken for another\'s, and the lines kept cannot be changed', () => {
  const wide = counting(1.2), thin = counting(0.3);
  const t = table(counting());
  const a = cellLines(t, 1, 0, wide.measure), b = cellLines(t, 1, 0, thin.measure);
  assert.ok(a.length > b.length);
  assert.throws(() => { (a as string[]).push('x'); });
  assert.deepEqual(cellLines(t, 0, 0, wide.measure), ['品名']);
  // An empty cell is one empty line, never measured.
  const before = wide.calls;
  assert.deepEqual(cellLines({ ...t, cells: t.cells.map((row) => row.map((cell) => ({ ...cell, text: '' }))) }, 1, 0, wide.measure), ['']);
  assert.equal(wide.calls, before);
});
