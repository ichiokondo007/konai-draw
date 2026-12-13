// The 表の色 window: a table's header background, header text, body background, and body text and lines, each
// picked from the palette (or any colour), shown on the canvas as they are picked; 決定 records one undo step,
// 取り消し puts the table back as it was.
import { PALETTE } from '../core/palette.ts';
import { clearBodyFills, headerRanges, tableColors, withTableColors } from '../core/table.ts';
import type { TableColors } from '../core/table.ts';
import { toScreen } from '../core/view.ts';
import type { TableElement } from '../core/types.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';

type Slot = keyof TableColors;
const SLOTS: readonly Slot[] = ['headerFill', 'headerText', 'bodyFill', 'bodyText'];
const isSlot = (v: unknown): v is Slot => SLOTS.some((s) => s === v);
/** Space kept between the window and the table, and from the window's edges. */
const GAP = 16;

export function installTableColors(editor: Editor): void {
  const { state, canvas } = editor;
  const root = $('table-colors');
  const backdrop = $('table-colors-backdrop');
  const note = $('table-colors-note');
  const clearBox = $<HTMLInputElement>('table-colors-clear');
  const opener = $<HTMLButtonElement>('table-colors-open');

  /** The table as it was when the window opened, the colours picked so far, and whether body colours are cleared. */
  let original: TableElement | null = null;
  let colors: TableColors | null = null;

  // Each row's swatches: なし, then the palette's colours, a column per colour, light to dark.
  for (const row of root.querySelectorAll<HTMLElement>('[data-slot]')) {
    const box = row.querySelector('.tc-swatches');
    if (!box) continue;
    const add = (color: string, name: string) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.color = color;
      b.dataset.tip = name;
      b.setAttribute('aria-label', name);
      if (color === 'transparent') b.className = 'none';
      else b.style.background = color;
      box.append(b);
    };
    // Text has no なし: it would not show.
    if (row.dataset.slot !== 'headerText') add('transparent', 'なし');
    for (let level = 0; level < 5; level++) for (const hue of PALETTE.hues) add(hue.levels[level], `${hue.label} ${level + 1}`);
  }

  const current = (): TableElement | undefined => {
    const id = original?.id;
    return state.elements.find((el): el is TableElement => el.id === id && el.type === 'table');
  };

  /** The table drawn with the picked colours (not recorded yet), and the rows marked. */
  function preview() {
    if (!original || !colors) return;
    const colored = withTableColors(original, colors, editor.measure);
    const next = clearBox.checked ? clearBodyFills(colored) : colored;
    editor.setElements(state.elements.map((el) => (el.id === next.id ? next : el)));
    editor.requestDraw();
    mark();
  }

  function mark() {
    if (!colors) return;
    for (const row of root.querySelectorAll<HTMLElement>('[data-slot]')) {
      const slot = row.dataset.slot;
      if (!isSlot(slot)) continue;
      const value = colors[slot].toLowerCase();
      for (const b of row.querySelectorAll<HTMLElement>('.tc-swatches button')) b.setAttribute('aria-pressed', String((b.dataset.color ?? '').toLowerCase() === value));
      const input = row.querySelector('input[type="color"]');
      if (input instanceof HTMLInputElement && /^#[0-9a-f]{6}$/.test(value)) input.value = value;
    }
  }

  /** Beside the table on screen, on the side with more room; kept in the window. */
  function place(table: TableElement) {
    const [left] = toScreen(state.view, table.x, table.y);
    const [right] = toScreen(state.view, table.x + table.width, table.y + table.height);
    const r = canvas.getBoundingClientRect();
    const w = root.offsetWidth, h = root.offsetHeight;
    const roomRight = window.innerWidth - (r.left + right), roomLeft = r.left + left;
    const x = roomRight >= roomLeft ? r.left + right + GAP : r.left + left - GAP - w;
    root.style.left = `${Math.max(8, Math.min(x, window.innerWidth - w - 8))}px`;
    root.style.top = `${Math.max(8, Math.min(r.top + GAP * 4, window.innerHeight - h - 8))}px`;
  }

  function open(id: string) {
    const table = state.elements.find((el): el is TableElement => el.id === id && el.type === 'table');
    if (!table || editor.action) return;
    if (editor.editing) editor.finishEditing();
    original = table;
    colors = tableColors(table);
    clearBox.checked = false;
    const headed = headerRanges(table).length > 0;
    note.hidden = headed;
    for (const slot of ['headerFill', 'headerText']) {
      const row = root.querySelector(`[data-slot="${slot}"]`);
      if (!(row instanceof HTMLElement)) continue;
      row.classList.toggle('off', !headed);
      for (const c of row.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input')) c.disabled = !headed;
    }
    root.hidden = false;
    backdrop.hidden = false;
    place(table);
    mark();
    window.addEventListener('keydown', onKey, true);
    // The chosen cell's waiting text box steps aside (see syncCellStandby).
    editor.updateUi();
    $('table-colors-ok').focus();
  }

  function close() {
    if (root.hidden) return;
    root.hidden = true;
    backdrop.hidden = true;
    window.removeEventListener('keydown', onKey, true);
    original = null;
    colors = null;
    canvas.focus();
    editor.updateUi();
    editor.requestDraw();
  }

  /** The table put back as it was when the window opened; nothing recorded. */
  function cancel() {
    const was = original;
    if (was && current()) editor.setElements(state.elements.map((el) => (el.id === was.id ? was : el)));
    close();
  }

  /** The picked colours kept: one undo step; nothing recorded (nor the file marked changed) when nothing changed. */
  function decide() {
    const now = current();
    if (now && JSON.stringify(now) !== JSON.stringify(original)) editor.commit();
    close();
  }

  /** While the window is open it takes every key: Escape cancels, Enter decides, the rest reach only the window. */
  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape' || e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') cancel();
      else decide();
      return;
    }
    if (e.target instanceof Node && root.contains(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
  }

  root.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('.tc-swatches button') : null;
    const row = b?.closest('[data-slot]');
    if (!(b instanceof HTMLButtonElement) || !(row instanceof HTMLElement) || !colors) return;
    const slot = row.dataset.slot;
    if (!isSlot(slot) || !b.dataset.color) return;
    colors = { ...colors, [slot]: b.dataset.color };
    preview();
  });
  root.addEventListener('input', (e) => {
    const t = e.target;
    const row = t instanceof HTMLInputElement && t.type === 'color' ? t.closest('[data-slot]') : null;
    if (!(t instanceof HTMLInputElement) || !(row instanceof HTMLElement) || !colors) return;
    const slot = row.dataset.slot;
    if (!isSlot(slot)) return;
    colors = { ...colors, [slot]: t.value };
    preview();
  });
  clearBox.addEventListener('change', preview);
  $('table-colors-ok').addEventListener('click', decide);
  $('table-colors-cancel').addEventListener('click', cancel);
  $('table-colors-close').addEventListener('click', cancel);
  backdrop.addEventListener('pointerdown', cancel);

  /** The lone selected table, or null. */
  const loneTable = (): TableElement | null => {
    const sel = editor.selected();
    return sel.length === 1 && sel[0].type === 'table' ? sel[0] : null;
  };
  opener.addEventListener('click', () => {
    const t = loneTable();
    if (t) open(t.id);
  });
  // The panel's 表の色… button works for one table only.
  const update = editor.updateUi;
  editor.updateUi = () => {
    update();
    opener.disabled = !loneTable();
  };
  editor.openTableColors = open;
  editor.cancelTableColors = cancel;
}
