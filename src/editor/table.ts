// Tables in the editor: placing a new one (from the size grid, pasted data or the data window) and the
// rows × columns grid opened from the shapes button's 表.
import { shiftRows } from '../core/bindings.ts';
import { styleFor } from '../core/elements.ts';
import { createTable, withData, deleteColumn, deleteRow, insertColumn, insertRow, pasteTexts, rangeOf, tableFont, tableFontSize, toTsv, updateCells } from '../core/table.ts';
import type { CellRange, CellRef, TableCommand } from '../core/table.ts';
import { toScene } from '../core/view.ts';
import type { Point, TableCell, TableElement } from '../core/types.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';

/** The size grid's columns and rows. */
const GRID_COLUMNS = 10;
const GRID_ROWS = 8;

export function installTable(editor: Editor): void {
  const { state, canvas } = editor;

  function placeTable(
    texts: readonly (readonly string[])[], at: Point | null, header = true, formats?: readonly (readonly Pick<TableCell, 'align' | 'bold' | 'italic'>[])[],
  ): TableElement {
    if (editor.editing) editor.finishEditing();
    // No background from the current style: a table starts clear (its colours are set in 表の色).
    const plain = createTable(0, 0, texts, header, { ...styleFor('table', state.currentStyle), backgroundColor: 'transparent' }, editor.measure);
    // The data window's alignment, bold and italic, cell by cell.
    const made = formats ? withData(plain, texts, formats, header, editor.measure) : plain;
    const [cx, cy] = at ?? toScene(state.view, ...editor.screenCenter());
    const el = { ...made, x: Math.round(cx - made.width / 2), y: Math.round(cy - made.height / 2) };
    editor.setElements([...state.elements, el]);
    editor.setTool('selection');
    editor.select([el.id]);
    editor.commit();
    void editor.refitText([el]);
    return el;
  }

  // ---------- the size grid ----------

  const root = $('table-grid');
  const cells = $('table-grid-cells');
  const label = $('table-grid-size');
  const buttons: HTMLButtonElement[] = [];
  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLUMNS; c++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.rows = String(r + 1);
      b.dataset.cols = String(c + 1);
      b.setAttribute('aria-label', `${r + 1}行 × ${c + 1}列`);
      cells.append(b);
      buttons.push(b);
    }
  }

  /** Light up the cells of a rows × cols table and say its size. */
  function mark(rows: number, cols: number) {
    for (const b of buttons) b.classList.toggle('on', Number(b.dataset.rows) <= rows && Number(b.dataset.cols) <= cols);
    label.textContent = rows && cols ? `${rows}行 × ${cols}列` : '大きさを選ぶ';
  }

  function close() {
    if (root.hidden) return;
    root.hidden = true;
    window.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('keydown', onKey, true);
    canvas.focus();
  }
  function outside(e: PointerEvent) {
    if (e.target instanceof Node && root.contains(e.target)) return;
    close();
  }
  function onKey(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    close();
  }

  function openTableGrid() {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    mark(0, 0);
    root.hidden = false;
    // Under the shapes button, kept in the window.
    const r = $('shape-button').getBoundingClientRect();
    root.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - root.offsetWidth - 8))}px`;
    root.style.top = `${r.bottom + 8}px`;
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', onKey, true);
  }

  cells.addEventListener('pointerover', (e) => {
    const b = e.target;
    if (b instanceof HTMLButtonElement) mark(Number(b.dataset.rows), Number(b.dataset.cols));
  });
  cells.addEventListener('focusin', (e) => {
    const b = e.target;
    if (b instanceof HTMLButtonElement) mark(Number(b.dataset.rows), Number(b.dataset.cols));
  });
  cells.addEventListener('click', (e) => {
    const b = e.target;
    if (!(b instanceof HTMLButtonElement)) return;
    const rows = Number(b.dataset.rows), cols = Number(b.dataset.cols);
    close();
    placeTable(Array.from({ length: rows }, () => Array.from({ length: cols }, () => '')), null, true);
  });
  $('table-grid-data').addEventListener('click', () => {
    close();
    editor.openTableData(null);
  });

  // ---------- chosen cells ----------

  /** The lone selected table and its chosen cells, or null. */
  function chosen(): { table: TableElement; range: CellRange } | null {
    const cells = state.cellSelection;
    const table = cells ? state.elements.find((el) => el.id === cells.id) : undefined;
    return cells && table?.type === 'table' ? { table, range: rangeOf(cells.anchor, cells.focus) } : null;
  }

  /** The table changed, recorded as one undo step. */
  function replaceTable(next: TableElement) {
    editor.setElements(state.elements.map((el) => (el.id === next.id ? next : el)));
    editor.commit();
    editor.updateUi();
    editor.requestDraw();
  }

  /** Type in a cell of the table: with its own text, or starting with `initial` in place of it. */
  function editCell(table: TableElement, cell: CellRef, initial?: string) {
    state.cellSelection = { id: table.id, anchor: cell, focus: cell };
    editor.startEditing({ id: table.id, cell, x: table.x, y: table.y, fontSize: tableFontSize(table), fontFamily: tableFont(table), style: table, ...(initial === undefined ? {} : { initial }) });
  }

  /**
   * A key while cells are chosen: arrows move (Shift: widen the choice), Delete / Backspace clear their texts,
   * Enter or F2 type in the cell, a letter types over it, Escape stops choosing cells. True when it was taken.
   */
  function cellKey(e: KeyboardEvent, typing = false): boolean {
    const got = chosen();
    const cells = state.cellSelection;
    if (!got || !cells || e.ctrlKey || e.metaKey || e.altKey) return false;
    const { table, range } = got;
    const rows = table.cells.length, cols = table.columnWidths.length;
    const step: Partial<Record<string, [number, number]>> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], Tab: [0, e.shiftKey ? -1 : 1] };
    const move = step[e.key];
    if (move) {
      e.preventDefault();
      const to = { row: Math.max(0, Math.min(rows - 1, cells.focus.row + move[0])), col: Math.max(0, Math.min(cols - 1, cells.focus.col + move[1])) };
      state.cellSelection = e.shiftKey && e.key !== 'Tab' ? { ...cells, focus: to } : { id: cells.id, anchor: to, focus: to };
      editor.updateUi();
      editor.requestDraw();
      return true;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      const cleared = updateCells(table, range, { text: '' }, editor.measure);
      if (cleared !== table && cleared.cells.some((r, i) => r.some((c, j) => c !== table.cells[i][j]))) replaceTable(cleared);
      return true;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      state.cellSelection = null;
      editor.updateUi();
      editor.requestDraw();
      return true;
    }
    if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      editCell(table, cells.focus);
      return true;
    }
    // A character (an IME starting one too) types over the cell; the space bar still pans.
    if (!typing && ((e.key.length === 1 && e.key !== ' ') || e.key === 'Process')) {
      // An IME's key is left to it: its text then goes to the cell's text box, which has the focus by now.
      if (e.key !== 'Process') e.preventDefault();
      editCell(table, cells.focus, e.key === 'Process' ? '' : e.key);
      return true;
    }
    return false;
  }

  /** The chosen cells' texts as TSV (for the clipboard), or null when no cells are chosen. */
  function copyCells(cut: boolean): string | null {
    const got = chosen();
    if (!got) return null;
    const { table, range } = got;
    const rows = table.cells.slice(range.r0, range.r1 + 1).map((r) => r.slice(range.c0, range.c1 + 1).map((c) => c.text));
    if (cut) {
      const cleared = updateCells(table, range, { text: '' }, editor.measure);
      replaceTable(cleared);
    }
    return toTsv(rows);
  }

  /** Rows pasted into the chosen cells, from their top-left one, the table growing to take them; false when no cells are chosen. */
  function pasteCells(rows: readonly (readonly string[])[]): boolean {
    const got = chosen();
    const cells = state.cellSelection;
    if (!got || !cells || !rows.length) return false;
    const at = { row: got.range.r0, col: got.range.c0 };
    const next = pasteTexts(got.table, at, rows, editor.measure);
    const end = { row: Math.min(next.cells.length - 1, at.row + rows.length - 1), col: Math.min(next.columnWidths.length - 1, at.col + Math.max(1, ...rows.map((r) => r.length)) - 1) };
    state.cellSelection = { id: next.id, anchor: at, focus: end };
    replaceTable(next);
    void editor.refitText([next]);
    return true;
  }

  /** A row or column put in or taken out, or a whole row or column chosen, at the chosen cells (or `at`). */
  function tableCommand(command: TableCommand, table: TableElement, range: CellRange) {
    const m = editor.measure;
    if (command === 'selectRow') state.cellSelection = { id: table.id, anchor: { row: range.r0, col: 0 }, focus: { row: range.r1, col: table.columnWidths.length - 1 } };
    else if (command === 'selectColumn') state.cellSelection = { id: table.id, anchor: { row: 0, col: range.c0 }, focus: { row: table.cells.length - 1, col: range.c1 } };
    if (command === 'selectRow' || command === 'selectColumn') {
      editor.updateUi();
      editor.requestDraw();
      return;
    }
    let next = table;
    if (command === 'columnLeft') next = insertColumn(table, range.c0, m);
    else if (command === 'columnRight') next = insertColumn(table, range.c1 + 1, m);
    else if (command === 'rowAbove') next = insertRow(table, range.r0, m);
    else if (command === 'rowBelow') next = insertRow(table, range.r1 + 1, m);
    else if (command === 'deleteColumn') for (let c = range.c1; c >= range.c0 && next.columnWidths.length > 1; c--) next = deleteColumn(next, c, m);
    else if (command === 'deleteRow') for (let r = range.r1; r >= range.r0 && next.cells.length > 1; r--) next = deleteRow(next, r, m);
    if (next === table) return;
    // The choice follows: a new row or column is chosen; after a delete, the cell where the first one was.
    const pick = (cell: CellRef) => { state.cellSelection = { id: table.id, anchor: cell, focus: cell }; };
    if (command === 'columnLeft') pick({ row: range.r0, col: range.c0 });
    else if (command === 'columnRight') pick({ row: range.r0, col: range.c1 + 1 });
    else if (command === 'rowAbove') pick({ row: range.r0, col: range.c0 });
    else if (command === 'rowBelow') pick({ row: range.r1 + 1, col: range.c0 });
    else pick({ row: Math.min(range.r0, next.cells.length - 1), col: Math.min(range.c0, next.columnWidths.length - 1) });
    // The line ends on its rows follow their rows (bindings.ts shiftRows) — in the same undo step.
    let els = state.elements.map((el) => (el.id === next.id ? next : el));
    if (command === 'rowAbove') els = [...shiftRows(els, table.id, range.r0, 1)];
    else if (command === 'rowBelow') els = [...shiftRows(els, table.id, range.r1 + 1, 1)];
    else if (command === 'deleteRow') for (let r = range.r1, left = table.cells.length; r >= range.r0 && left > 1; r--, left--) els = [...shiftRows(els, table.id, r, -1)];
    editor.setElements(els);
    editor.commit();
    editor.updateUi();
    editor.requestDraw();
  }

  // After every panel update, the chosen cell's waiting text box follows (placed, focused, or put away).
  const update = editor.updateUi;
  editor.updateUi = () => {
    update();
    editor.syncCellStandby();
  };
  editor.cellKey = cellKey;
  editor.copyCells = copyCells;
  editor.pasteCells = pasteCells;
  editor.tableCommand = tableCommand;
  editor.placeTable = placeTable;
  editor.openTableGrid = openTableGrid;
}
