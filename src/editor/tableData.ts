// The データから作成 window: a grid of cells (A, B, C… across, 1, 2, 3… down) to paste Excel or spreadsheet
// rows into, set alignment, bold and italic, and make a table of, or change a table already drawn.
import { MAX_COLUMNS, MAX_ROWS, parseDelimited, tableTexts, withData } from '../core/table.ts';
import type { TableCell, TableElement } from '../core/types.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';

/** A cell's look in the window. */
type Format = Pick<TableCell, 'align' | 'bold' | 'italic'>;

/** Column names as a spreadsheet's: A … Z, then AA, AB … */
function columnName(i: number): string {
  let n = i + 1, name = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    name = String.fromCharCode(65 + r) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

export function installTableData(editor: Editor): void {
  const { state, canvas } = editor;
  const root = $('table-data');
  const backdrop = $('table-data-backdrop');
  const grid = $('table-data-grid');
  const header = $<HTMLInputElement>('table-data-header');
  const create = $<HTMLButtonElement>('table-data-create');
  const title = $('table-data-title');

  let texts: string[][] = [];
  let formats: Format[][] = [];
  /** The table being changed, or null for a new one. */
  let editingId: string | null = null;
  /** The cells the format buttons act on: from `anchor` to `focus`. */
  let anchor = { row: 0, col: 0 };
  let focus = { row: 0, col: 0 };

  /** A cell's box as tall as its lines (a cell with line breaks shows them all). */
  const fitHeight = (t: HTMLTextAreaElement) => {
    t.style.height = `${Math.max(1, t.value.split('\n').length) * 18 + 8}px`;
  };

  const rows = () => texts.length;
  const cols = () => texts[0]?.length ?? 0;
  const blankGrid = (r: number, c: number) => Array.from({ length: r }, () => Array.from({ length: c }, () => ''));

  /** The grid grown (within the limits) to at least r × c. */
  function grow(r: number, c: number) {
    const R = Math.min(MAX_ROWS, Math.max(rows(), r)), C = Math.min(MAX_COLUMNS, Math.max(cols(), c));
    texts = Array.from({ length: R }, (_, i) => Array.from({ length: C }, (_, j) => texts[i]?.[j] ?? ''));
    formats = Array.from({ length: R }, (_, i) => Array.from({ length: C }, (_, j) => formats[i]?.[j] ?? {}));
  }

  const cellInput = (r: number, c: number) => grid.querySelector(`textarea[data-row="${r}"][data-col="${c}"]`);
  const inRange = (r: number, c: number) => r >= Math.min(anchor.row, focus.row) && r <= Math.max(anchor.row, focus.row) && c >= Math.min(anchor.col, focus.col) && c <= Math.max(anchor.col, focus.col);

  /** The grid drawn again from the texts and looks; the focus is put back on `focus`. */
  function render(keepFocus = true) {
    grid.replaceChildren();
    const head = document.createElement('tr');
    head.append(document.createElement('th'));
    for (let c = 0; c < cols(); c++) {
      const th = document.createElement('th');
      th.textContent = columnName(c);
      head.append(th);
    }
    grid.append(head);
    for (let r = 0; r < rows(); r++) {
      const tr = document.createElement('tr');
      const th = document.createElement('th');
      th.textContent = String(r + 1);
      tr.append(th);
      for (let c = 0; c < cols(); c++) {
        const td = document.createElement('td');
        const input = document.createElement('textarea');
        input.rows = 1;
        input.spellcheck = false;
        input.dataset.row = String(r);
        input.dataset.col = String(c);
        input.value = texts[r][c];
        fitHeight(input);
        const f = formats[r][c];
        const isHead = header.checked && r === 0;
        input.style.textAlign = f.align ?? (isHead ? 'center' : 'left');
        input.style.fontWeight = f.bold || isHead ? 'bold' : '';
        input.style.fontStyle = f.italic ? 'italic' : '';
        td.classList.toggle('chosen', inRange(r, c));
        td.append(input);
        tr.append(td);
      }
      grid.append(tr);
    }
    create.disabled = texts.every((r) => r.every((t) => t.trim() === ''));
    const el = cellInput(focus.row, focus.col);
    if (keepFocus && el instanceof HTMLTextAreaElement) {
      // Put back by the window, not chosen by the person: the chosen cells stay as they are.
      placing = true;
      el.focus();
      placing = false;
    }
  }

  /** Show which cells are chosen, without drawing the grid again. */
  function markChosen() {
    for (const input of grid.querySelectorAll('textarea')) {
      if (!(input instanceof HTMLTextAreaElement)) continue;
      input.parentElement?.classList.toggle('chosen', inRange(Number(input.dataset.row), Number(input.dataset.col)));
    }
  }

  function open(id: string | null) {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    const table = id ? state.elements.find((el): el is TableElement => el.id === id && el.type === 'table') : undefined;
    editingId = table ? table.id : null;
    texts = table ? tableTexts(table) : blankGrid(3, 3);
    formats = table ? table.cells.map((r) => r.map((c) => ({ ...(c.align ? { align: c.align } : {}), ...(c.bold ? { bold: true } : {}), ...(c.italic ? { italic: true } : {}) }))) : texts.map((r) => r.map(() => ({})));
    header.checked = table ? table.header : true;
    title.textContent = table ? '表のデータを編集' : 'データから作成';
    create.textContent = table ? '更新' : '作成';
    anchor = { row: 0, col: 0 };
    focus = { row: 0, col: 0 };
    root.hidden = false;
    backdrop.hidden = false;
    window.addEventListener('keydown', outsideKey, true);
    // The chosen cell's waiting text box steps aside while the window is open (see syncCellStandby).
    editor.updateUi();
    render();
  }

  /**
   * While the window is open it is the only thing keys reach: a key with the focus outside it (on the page, after
   * a click on its empty part) does nothing to the drawing behind it; Escape still closes it.
   */
  function outsideKey(e: KeyboardEvent) {
    if (e.target instanceof Node && root.contains(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') close();
  }

  function close() {
    if (root.hidden) return;
    root.hidden = true;
    backdrop.hidden = true;
    window.removeEventListener('keydown', outsideKey, true);
    grid.replaceChildren();
    canvas.focus();
    editor.updateUi();
  }

  function submit() {
    if (create.disabled) return;
    const table = editingId ? state.elements.find((el): el is TableElement => el.id === editingId && el.type === 'table') : undefined;
    close();
    if (table) {
      const next = withData(table, texts, formats, header.checked, editor.measure);
      editor.setElements(state.elements.map((el) => (el.id === next.id ? next : el)));
      editor.select([next.id]);
      editor.commit();
      void editor.refitText([next]);
      editor.updateUi();
      editor.requestDraw();
    } else {
      // A new table leaves out the empty rows and columns at the end of the grid (a 2 × 2 block pasted into 3 × 3).
      const lastRow = texts.reduce((last, r, i) => (r.some((t) => t.trim() !== '') ? i : last), 0);
      const lastCol = texts.reduce((last, r) => Math.max(last, r.reduce((l, t, j) => (t.trim() !== '' ? j : l), 0)), 0);
      const cut = <T,>(grid: T[][]) => grid.slice(0, lastRow + 1).map((r) => r.slice(0, lastCol + 1));
      editor.placeTable(cut(texts), null, header.checked, cut(formats));
    }
  }

  grid.addEventListener('input', (e) => {
    const t = e.target;
    if (!(t instanceof HTMLTextAreaElement)) return;
    fitHeight(t);
    texts[Number(t.dataset.row)][Number(t.dataset.col)] = t.value;
    create.disabled = texts.every((r) => r.every((x) => x.trim() === ''));
  });
  grid.addEventListener('focusin', (e) => {
    const t = e.target;
    if (!(t instanceof HTMLTextAreaElement)) return;
    focus = { row: Number(t.dataset.row), col: Number(t.dataset.col) };
    if (!shiftHeld && !placing) anchor = { ...focus };
    markChosen();
  });
  // Shift+click widens the chosen cells (for the format buttons).
  let shiftHeld = false;
  /** The window is putting the focus back itself (see render). */
  let placing = false;
  grid.addEventListener('pointerdown', (e) => { shiftHeld = e.shiftKey; });
  grid.addEventListener('pointerup', () => { shiftHeld = false; });

  // Rows pasted into a cell spread from it, the grid growing to take them; one line without tabs is a plain paste.
  grid.addEventListener('paste', (e) => {
    const t = e.target;
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (!(t instanceof HTMLTextAreaElement) || (!text.includes('\t') && !/\r?\n./.test(text))) return;
    e.preventDefault();
    const block = parseDelimited(text, '\t');
    const r0 = Number(t.dataset.row), c0 = Number(t.dataset.col);
    grow(r0 + block.length, c0 + Math.max(1, ...block.map((r) => r.length)));
    block.forEach((row, i) => row.forEach((v, j) => {
      if (r0 + i < rows() && c0 + j < cols()) texts[r0 + i][c0 + j] = v;
    }));
    anchor = { row: r0, col: c0 };
    focus = { row: Math.min(rows() - 1, r0 + block.length - 1), col: Math.min(cols() - 1, c0 + Math.max(1, ...block.map((r) => r.length)) - 1) };
    render(false);
    const el = cellInput(r0, c0);
    if (el instanceof HTMLTextAreaElement) el.focus();
  });

  // Enter goes down a row (Alt+Enter: a line break in the cell); ↑ ↓ move between rows; Escape closes;
  // Ctrl+Enter makes the table.
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      submit();
      return;
    }
    const t = e.target;
    if (!(t instanceof HTMLTextAreaElement) || !t.dataset.row || e.isComposing) return;
    const r = Number(t.dataset.row), c = Number(t.dataset.col);
    // Shift+Enter or Alt+Enter: a line break in the cell (as on the canvas).
    if (e.key === 'Enter' && (e.altKey || e.shiftKey)) {
      e.preventDefault();
      const at = t.selectionStart;
      t.setRangeText('\n', at, t.selectionEnd, 'end');
      t.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    const down = e.key === 'Enter' || e.key === 'ArrowDown', up = e.key === 'ArrowUp';
    if (!down && !up) return;
    e.preventDefault();
    const next = cellInput(Math.max(0, Math.min(rows() - 1, r + (down ? 1 : -1))), c);
    if (next instanceof HTMLTextAreaElement) next.focus();
  });

  /** A look set on the chosen cells: alignment, or bold / italic switched on (off when all of them have it). */
  function format(change: (f: Format, all: boolean) => Format, has: (f: Format) => boolean) {
    const chosen: [number, number][] = [];
    for (let r = 0; r < rows(); r++) for (let c = 0; c < cols(); c++) if (inRange(r, c)) chosen.push([r, c]);
    const all = chosen.every(([r, c]) => has(formats[r][c]));
    for (const [r, c] of chosen) formats[r][c] = change(formats[r][c], all);
    render();
  }
  const without = (f: Format, key: keyof Format): Format => Object.fromEntries(Object.entries(f).filter(([k]) => k !== key));
  for (const btn of root.querySelectorAll('[data-td-align]')) {
    btn.addEventListener('click', () => {
      const align = btn.getAttribute('data-td-align');
      if (align === 'left' || align === 'center' || align === 'right') format((f) => ({ ...f, align }), (f) => f.align === align);
    });
  }
  $('table-data-bold').addEventListener('click', () => format((f, all) => (all ? without(f, 'bold') : { ...f, bold: true }), (f) => !!f.bold));
  $('table-data-italic').addEventListener('click', () => format((f, all) => (all ? without(f, 'italic') : { ...f, italic: true }), (f) => !!f.italic));
  header.addEventListener('change', () => render());
  $('table-data-add-row').addEventListener('click', () => { grow(rows() + 1, cols()); focus = { row: rows() - 1, col: 0 }; anchor = { ...focus }; render(); });
  $('table-data-add-col').addEventListener('click', () => { grow(rows(), cols() + 1); focus = { row: 0, col: cols() - 1 }; anchor = { ...focus }; render(); });
  $('table-data-clear').addEventListener('click', () => {
    texts = texts.map((r) => r.map(() => ''));
    formats = formats.map((r) => r.map(() => ({})));
    focus = { row: 0, col: 0 };
    anchor = { ...focus };
    render();
  });
  create.addEventListener('click', submit);
  $('table-data-close').addEventListener('click', close);
  backdrop.addEventListener('pointerdown', close);

  editor.openTableData = open;
}
