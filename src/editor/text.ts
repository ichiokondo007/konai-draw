// Typing texts and notes: the text box over the canvas, and loading fonts / re-measuring text boxes and notes.
import { DEFAULT_FONT_SIZE, LINE_HEIGHT, bounds, createElement, measureText, refitTexts } from '../core/elements.ts';
import { DEFAULT_FONT, cssFont } from '../core/fonts.ts';
import { DEFAULT_LABEL_SIZE, canHoldLabels, labelArea, labelColor, labelOf, lineLabelLayout, paddingOf, shapeLabelLayout, withLabel } from '../core/labels.ts';
import type { LabelSlot } from '../core/labels.ts';
import { centerOf, keepTurnedCorner, normalizeAngle } from '../core/rotate.ts';
import { returnsToSelection } from '../core/tools.ts';
import { toScreen } from '../core/view.ts';
import { NOTE_DATE_SIZE, NOTE_PADDING, fitNote, noteDate, noteLines, refitNotes } from '../core/wrap.ts';
import { fontFor } from '../render.ts';
import { cellBox, cellFont, cellLines, forgetCellLines, insertRow, refitTables, tableFont, tableFontSize, tableLineHeight, tablePadX, updateCells } from '../core/table.ts';
import type { CellRef } from '../core/table.ts';
import type { DrawElement, NoteElement, TableElement, TextElement } from '../core/types.ts';
import type { MermaidStore } from '../mermaidStore.ts';
import type { Editor, EditTarget } from './editor.ts';
import { $, tableWindowOpen } from './editor.ts';

/** Whether two plain values (an element and its record) are the same, whatever the order of their fields. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => sameValue(v, b[i]));
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const ka = Object.keys(a).filter((k) => Reflect.get(a, k) !== undefined), kb = Object.keys(b).filter((k) => Reflect.get(b, k) !== undefined);
  return ka.length === kb.length && ka.every((k) => sameValue(Reflect.get(a, k), Reflect.get(b, k)));
}

/** A text as the text box gives it back, its end trimmed as when typing ends: two that are the same so were not changed by typing. */
const asTyped = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/\s+$/, '');

export function installText(editor: Editor): void {
  const { state, canvas, textArea, history } = editor;

  // ---------- fonts ----------

  /** Wait until the font pieces these texts and notes need have loaded (fonts arrive per range of characters). */
  async function loadTextFonts(elements: readonly DrawElement[], mermaids: MermaidStore = editor.mermaids) {
    const loads: Promise<unknown>[] = [];
    for (const el of elements) {
      if (el.type === 'text' || el.type === 'note') loads.push(document.fonts.load(cssFont(el.fontSize, el.fontFamily), el.text || ' '));
      if (el.type === 'note' && el.createdAt) loads.push(document.fonts.load(cssFont(NOTE_DATE_SIZE, el.fontFamily), noteDate(el.createdAt)));
      if (el.type === 'table') {
        const all = el.cells.flatMap((r) => r.map((c) => c.text)).join('');
        if (all) loads.push(document.fonts.load(cssFont(tableFontSize(el), tableFont(el)), all));
      }
      // A Mermaid diagram's words, known once it is made (of a bold word, too, the one weight there is).
      if (el.type === 'mermaid') {
        loads.push(mermaids.whenLoaded([el]).then(() => {
          const drawn = mermaids.get(el);
          const words = drawn !== 'loading' && drawn.ok ? drawn.parts.map((p) => (p.type === 'text' ? p.text : '')).join('') : '';
          return words ? document.fonts.load(cssFont(DEFAULT_FONT_SIZE, el.labelFont ?? DEFAULT_FONT), words) : undefined;
        }));
      }
      // A shape's texts and a line's label: the canvas does not ask for a font's characters itself.
      const labelText = canHoldLabels(el) ? Object.values(el.labels ?? {}).join('') : el.type === 'line' || el.type === 'arrow' ? el.label ?? '' : '';
      if (labelText && (canHoldLabels(el) || el.type === 'line' || el.type === 'arrow')) {
        loads.push(document.fonts.load(cssFont(el.labelSize ?? DEFAULT_LABEL_SIZE, el.labelFont ?? DEFAULT_FONT), labelText));
      }
    }
    await Promise.all(loads.map((p) => p.catch(() => {})));
  }

  /** Texts and notes measured again: text boxes fitted (a turned one keeps its corner), notes as tall as their text needs; null when all fit. */
  function refitAll(elements: readonly DrawElement[]): DrawElement[] | null {
    const texts = refitTexts(elements, editor.measure, keepTurnedCorner);
    const notes = refitNotes(texts ?? elements, editor.measure) ?? texts;
    // A table's rows follow its text in its font.
    return refitTables(notes ?? elements, editor.measure) ?? notes;
  }

  /**
   * Re-measure every text in its font and fix boxes that are off, e.g. measured before the font
   * arrived. Not an undo step and not an unsaved change: it only corrects what is already there.
   */
  function fixTextSizes() {
    // A drag rebuilds from the elements it started with; fix the boxes when it ends instead.
    if (editor.action) return;
    // The screen and the recorded state are fixed separately, so a change not yet recorded
    // (a slider preview, a nudge) never slips into the undo history.
    const recorded = refitAll(history.current());
    if (recorded) history.amend(recorded);
    const shown = refitAll(state.elements);
    // A font that arrived without changing any box (a Japanese text measures the same in its fallback) is
    // still drawn now, not at the next redraw.
    editor.requestDraw();
    // The text being typed: its box measured again in the font that came.
    layoutEditor();
    if (!shown) return;
    editor.setElements(shown);
    editor.scheduleAutosave();
  }

  /** Load the fonts of these texts and notes, then fix the boxes and the notes' heights. */
  const refitText = (elements: readonly DrawElement[]) => loadTextFonts(elements).then(fixTextSizes);

  // ---------- text editing ----------

  /** The text with this id, if there is one. */
  const findText = (id: string | null) => (id ? state.elements.find((el): el is TextElement => el.id === id && el.type === 'text') : undefined);
  /** The note with this id, if there is one. */
  const findNote = (id: string | null) => (id ? state.elements.find((el): el is NoteElement => el.id === id && el.type === 'note') : undefined);

  function startEditing(target: EditTarget) {
    if (editor.editing) finishEditing();
    leaveStandby(false);
    editor.editing = target;
    if (target.cell) {
      const table = findTable(target.id);
      textArea.value = target.initial ?? table?.cells[target.cell.row]?.[target.cell.col]?.text ?? '';
    } else if (target.label) {
      const el = state.elements.find((e) => e.id === target.id);
      textArea.value = el ? labelOf(el, target.label) : '';
    } else {
      const existing = target.note ? findNote(target.id) : findText(target.id);
      textArea.value = existing ? existing.text : '';
    }
    // A note's text and a shape's middle text wrap in the box as they are drawn.
    textArea.classList.toggle('note', !!target.note || target.label === 'center' || !!target.cell);
    textArea.classList.toggle('label', !!target.label || !!target.cell);
    const existing = target.label || target.cell ? textArea.value : target.note ? findNote(target.id) : findText(target.id);
    textArea.hidden = false;
    layoutEditor();
    textArea.focus();
    textArea.select();
    if (!existing) textArea.setSelectionRange(0, 0);
    // A key typed over a cell starts it: the caret after that key, the cell drawn with it at once.
    if (target.initial !== undefined) {
      textArea.setSelectionRange(textArea.value.length, textArea.value.length);
      previewCell();
    }
    editor.updateUi();
    editor.requestDraw();
  }

  /** The keys for typing in a cell, under the cell being typed in. */
  const cellHint = $('cell-hint');
  function placeCellHint() {
    const show = !!editor.editing?.cell;
    cellHint.hidden = !show;
    if (!show) return;
    const r = textArea.getBoundingClientRect();
    cellHint.style.left = `${Math.round(r.left)}px`;
    cellHint.style.top = `${Math.round(r.bottom + 10)}px`;
  }

  function layoutEditor() {
    const { editing } = editor;
    if (!editing) {
      placeCellHint();
      return;
    }
    if (editing.cell) {
      layoutCellEditor(editing, editing.cell);
      placeCellHint();
      return;
    }
    if (editing.label) {
      layoutLabelEditor(editing, editing.label);
      return;
    }
    if (editing.note) {
      layoutNoteEditor(editing);
      return;
    }
    const { fontFamily, angle, center } = editing;
    const r = canvas.getBoundingClientRect();
    const [sx, sy] = toScreen(state.view, editing.x, editing.y);
    const size = editing.fontSize;
    const lines = textArea.value.split('\n');
    const width = Math.max(...lines.map((line) => editor.measure(line, size, fontFamily)), size) + size;
    textArea.style.left = `${r.left + sx}px`;
    textArea.style.top = `${r.top + sy}px`;
    textArea.style.font = fontFor(size, fontFamily);
    textArea.style.lineHeight = String(LINE_HEIGHT);
    textArea.style.color = editing.style.strokeColor;
    textArea.style.width = `${width}px`;
    textArea.style.height = `${lines.length * size * LINE_HEIGHT}px`;
    // A turned text is edited turned: round the middle of the text, in scene units, then zoomed.
    // A turned target always has its centre (see the double-click handler).
    const turn = angle && center ? ` translate(${center[0]}px, ${center[1]}px) rotate(${angle}rad) translate(${-center[0]}px, ${-center[1]}px)` : '';
    textArea.style.transform = `scale(${state.view.zoom})${turn}`;
    liftOverDrawer(state.background);
  }

  /**
   * A text that reaches an open drawer is typed over it, on the paper's colour there: the view does not move under
   * the typing. (Once done, the text is chosen, and brought beside the drawer: navigator.ts.)
   */
  function liftOverDrawer(paper: string) {
    textArea.classList.remove('over');
    textArea.style.background = '';
    const r = textArea.getBoundingClientRect(), from = editor.visibleSize().width;
    if (from >= window.innerWidth || r.right <= from) return;
    textArea.classList.add('over');
    // (A turned one: all of it on the paper's colour.)
    const at = editor.editing?.angle ? 0 : Math.max(0, from - r.left) / state.view.zoom;
    textArea.style.background = `linear-gradient(to right, transparent ${at}px, ${paper} ${at}px)`;
  }

  /**
   * A note's text box: on the note's inner box (inside the padding), as wide as the text there, in the
   * note's font, turned with the note round its middle. Its CSS wraps like wrapText (see style.css),
   * and it is as tall as the lines the note draws.
   */
  function layoutNoteEditor(editing: EditTarget) {
    const note = findNote(editing.id);
    if (!note) return;
    const r = canvas.getBoundingClientRect();
    const [sx, sy] = toScreen(state.view, note.x + NOTE_PADDING, note.y + NOTE_PADDING);
    const lines = noteLines({ ...note, text: textArea.value }, editor.measure).length;
    textArea.style.left = `${r.left + sx}px`;
    textArea.style.top = `${r.top + sy}px`;
    textArea.style.font = fontFor(note.fontSize, note.fontFamily);
    textArea.style.lineHeight = String(LINE_HEIGHT);
    textArea.style.color = note.strokeColor;
    textArea.style.width = `${note.width - NOTE_PADDING * 2}px`;
    textArea.style.height = `${lines * note.fontSize * LINE_HEIGHT}px`;
    // The middle of the note, relative to the text box's corner, in scene units.
    const cx = note.width / 2 - NOTE_PADDING, cy = note.height / 2 - NOTE_PADDING;
    const angle = normalizeAngle(note.angle);
    const turn = angle ? ` translate(${cx}px, ${cy}px) rotate(${angle}rad) translate(${-cx}px, ${-cy}px)` : '';
    textArea.style.transform = `scale(${state.view.zoom})${turn}`;
    liftOverDrawer(note.backgroundColor === 'transparent' ? state.background : note.backgroundColor);
  }

  /**
   * A label's text box: on the label as it is drawn (the canvas draws the text as it is typed, so the box's own
   * letters are see-through and only its caret and selection show), turned with its shape.
   */
  function layoutLabelEditor(editing: EditTarget, slot: LabelSlot) {
    const el = state.elements.find((e) => e.id === editing.id);
    if (!el) return;
    const text = textArea.value || ' ';
    const layout = slot === 'line'
      ? (el.type === 'line' || el.type === 'arrow' ? lineLabelLayout({ ...el, label: text }, editor.measure) : null)
      : canHoldLabels(el) ? shapeLabelLayout(labelArea(el, slot, editor.measure), slot, text, el.labelSize ?? DEFAULT_LABEL_SIZE, el.labelFont ?? DEFAULT_FONT, editor.measure, paddingOf(el)) : null;
    if (!layout) return;
    const left = layout.align === 'left' ? layout.x : layout.align === 'right' ? layout.x - layout.width : layout.x - layout.width / 2;
    const r = canvas.getBoundingClientRect();
    const [sx, sy] = toScreen(state.view, left, layout.y);
    textArea.style.left = `${r.left + sx}px`;
    textArea.style.top = `${r.top + sy}px`;
    textArea.style.font = fontFor(layout.fontSize, layout.fontFamily);
    textArea.style.lineHeight = String(LINE_HEIGHT);
    textArea.style.textAlign = layout.align;
    textArea.style.color = 'transparent';
    textArea.style.caretColor = labelColor(el);
    textArea.style.width = `${layout.width + 2}px`;
    textArea.style.height = `${layout.lines.length * layout.lineHeight}px`;
    // A shape's text turns round the shape's middle, relative to the box's corner, in scene units.
    const angle = slot === 'line' ? 0 : normalizeAngle(el.angle);
    const [cx, cy] = centerOf(el);
    const turn = angle ? ` translate(${cx - left}px, ${cy - layout.y}px) rotate(${angle}rad) translate(${left - cx}px, ${layout.y - cy}px)` : '';
    textArea.style.transform = `scale(${state.view.zoom})${turn}`;
  }

  /** The table with this id, if there is one. */
  const findTable = (id: string | null) => (id ? state.elements.find((el): el is TableElement => el.id === id && el.type === 'table') : undefined);

  /**
   * A cell's text box: on the cell's text as it is drawn (the canvas draws it as it is typed, so the box's letters
   * are see-through and only its caret shows), as wide as the column inside its padding, turned with the table.
   */
  function layoutCellEditor(editing: Pick<EditTarget, 'id'>, cell: CellRef) {
    const table = findTable(editing.id);
    if (!table) return;
    const f = cellFont(table, cell.row, cell.col);
    const b = cellBox(table, cell.row, cell.col);
    const lines = Math.max(1, cellLines(table, cell.row, cell.col, editor.measure).length);
    const lineHeight = tableLineHeight(table);
    const left = b.x + tablePadX(table), top = b.y + b.height / 2 - (lines * lineHeight) / 2;
    const r = canvas.getBoundingClientRect();
    const [sx, sy] = toScreen(state.view, left, top);
    textArea.style.left = `${r.left + sx}px`;
    textArea.style.top = `${r.top + sy}px`;
    textArea.style.font = `${f.italic ? 'italic ' : ''}${f.bold ? 'bold ' : ''}${fontFor(f.size, f.family)}`;
    textArea.style.lineHeight = String(LINE_HEIGHT);
    textArea.style.textAlign = f.align;
    textArea.style.color = 'transparent';
    textArea.style.caretColor = labelColor(table);
    textArea.style.width = `${Math.max(4, b.width - tablePadX(table) * 2)}px`;
    textArea.style.height = `${lines * lineHeight}px`;
    const angle = normalizeAngle(table.angle);
    const [cx, cy] = centerOf(table);
    const turn = angle ? ` translate(${cx - left}px, ${cy - top}px) rotate(${angle}rad) translate(${left - cx}px, ${top - cy}px)` : '';
    textArea.style.transform = `scale(${state.view.zoom})${turn}`;
  }

  /** The cell being typed is drawn as it is typed, its row growing with it; not an undo step yet. */
  function previewCell() {
    const { editing } = editor;
    const cell = editing?.cell;
    const table = findTable(editing?.id ?? null);
    if (!cell || !table) return;
    const typed = updateCells(table, { r0: cell.row, c0: cell.col, r1: cell.row, c1: cell.col }, { text: textArea.value }, editor.measure);
    editor.setElements(state.elements.map((el) => (el.id === table.id ? typed : el)));
    editor.requestDraw();
  }

  /** Put the typed text into the cell; recorded when it changed. */
  function finishCell(target: EditTarget, cell: CellRef, text: string) {
    const table = findTable(target.id);
    if (!table) return;
    const done = updateCells(table, { r0: cell.row, c0: cell.col, r1: cell.row, c1: cell.col }, { text }, editor.measure);
    const recorded = history.current().find((e) => e.id === table.id);
    const before = recorded?.type === 'table' ? recorded.cells[cell.row]?.[cell.col]?.text ?? '' : null;
    if (before === null || asTyped(before) !== text) {
      editor.setElements(state.elements.map((e) => (e.id === table.id ? done : e)));
      editor.commit();
    } else if (recorded?.type === 'table' && recorded.cells.length === table.cells.length && recorded.columnWidths.length === table.columnWidths.length) {
      // Unchanged: exactly as recorded, so the screen and the history agree.
      editor.setElements(state.elements.map((e) => (e.id === table.id ? updateCells(table, { r0: cell.row, c0: cell.col, r1: cell.row, c1: cell.col }, { text: before }, editor.measure) : e)));
    }
    state.cellSelection = { id: table.id, anchor: cell, focus: cell };
  }

  /** The label being typed is drawn as it is typed; not an undo step yet. */
  function previewLabel() {
    const { editing } = editor;
    if (!editing?.label) return;
    const slot = editing.label;
    editor.setElements(state.elements.map((el) => (el.id === editing.id ? withLabel(el, slot, textArea.value) : el)));
    editor.requestDraw();
  }

  /** Put the typed text into the label; recorded when it changed. */
  function finishLabel(target: EditTarget, slot: LabelSlot, text: string) {
    const el = state.elements.find((e) => e.id === target.id);
    if (!el) return;
    const done = withLabel(el, slot, text);
    editor.setElements(state.elements.map((e) => (e.id === el.id ? done : e)));
    // Unchanged when only its trailing spaces differ (they are dropped when typing ends).
    const recorded = history.current().find((e) => e.id === el.id);
    if (!recorded || asTyped(labelOf(recorded, slot)) !== asTyped(labelOf(done, slot))) editor.commit();
    else {
      // The text unchanged: exactly as recorded, so the screen and the history agree; recorded still when its
      // size or font was changed while it was typed.
      const kept = withLabel(done, slot, labelOf(recorded, slot));
      editor.setElements(state.elements.map((e) => (e.id === el.id ? kept : e)));
      if (!sameValue(kept, recorded)) editor.commit();
      else editor.requestDraw();
    }
    refitText([done]);
  }

  /** The note being typed grows (or shrinks) with its text as it is typed; not an undo step yet. */
  function growNote() {
    const { editing } = editor;
    const note = editing?.note ? findNote(editing.id) : undefined;
    if (!note || note.text === textArea.value) return;
    const grown = fitNote({ ...note, text: textArea.value }, editor.measure);
    editor.setElements(state.elements.map((el) => (el.id === note.id ? grown : el)));
    editor.requestDraw();
  }

  /** Put the typed text into the note; recorded when it is new or its text changed. Empty notes stay. */
  function finishNote(target: EditTarget, text: string) {
    const note = findNote(target.id);
    if (!note) return;
    const recorded = history.current().find((el) => el.id === note.id);
    // Unchanged: its text exactly as recorded, so the screen and the history agree.
    const same = !target.note?.fresh && recorded?.type === 'note' && asTyped(recorded.text) === text;
    const done = fitNote({ ...note, text: same ? recorded.text : text }, editor.measure);
    editor.setElements(state.elements.map((el) => (el.id === note.id ? done : el)));
    if (!same) editor.commit();
    else editor.requestDraw();
    refitText([done]);
  }

  function finishEditing() {
    if (!editor.editing) return;
    const target = editor.editing;
    editor.editing = null;
    textArea.hidden = true;
    placeCellHint();
    const text = textArea.value.replace(/\s+$/, '');
    textArea.value = '';
    textArea.classList.remove('note', 'label', 'over');
    textArea.style.background = '';
    textArea.style.textAlign = '';
    textArea.style.caretColor = '';
    const existing = findText(target.id);
    if (target.cell) {
      finishCell(target, target.cell, text);
    } else if (target.label) {
      finishLabel(target, target.label, text);
    } else if (target.note) {
      finishNote(target, text);
    } else if (existing && asTyped(existing.text) === text) {
      // Opened and left as it was: no change, no step to undo.
      editor.select([existing.id]);
    } else if (text.trim() === '') {
      if (existing) {
        editor.setElements(state.elements.filter((el) => el.id !== existing.id));
        editor.commit();
      }
    } else {
      const base: TextElement = existing ?? { ...createElement('text', target.x, target.y, target.style), fontSize: target.fontSize, fontFamily: target.fontFamily };
      const el: TextElement = { ...base, text };
      const sized = keepTurnedCorner(base, { ...el, ...measureText(el, editor.measure) });
      refitText([sized]);
      editor.setElements(existing ? state.elements.map((e) => (e.id === existing.id ? sized : e)) : [...state.elements, sized]);
      // A new text hands back to the selection tool and is selected; with the lock on the text tool stays.
      const stay = !existing && state.tool === 'text' && !returnsToSelection('text', state.toolLocked);
      if (!existing && state.tool === 'text' && !stay) {
        state.tool = 'selection';
        canvas.style.cursor = 'default';
      }
      if (!stay) editor.select([sized.id]);
      editor.commit();
    }
    editor.updateUi();
    editor.requestDraw();
    // With cells chosen, their text box keeps the focus (see syncCellStandby).
    if (!standby) canvas.focus();
  }

  // ---------- the chosen cell's waiting text box ----------

  /**
   * While cells of a table are chosen (and nothing is typed), the text box waits over the focus cell, empty,
   * see-through and with the focus, as a spreadsheet's does: the first key typed goes into it, through the IME
   * too (the canvas would get a raw letter, the IME being off over something that is no text field), and starts
   * typing in that cell in place of its text. Arrows, Delete, Enter, Escape and shortcuts still reach the
   * keyboard handler (see keyboard.ts). It lets the pointer through to the canvas.
   */
  let standby = false;

  function syncCellStandby() {
    const cells = state.cellSelection;
    const table = cells ? findTable(cells.id) : undefined;
    const windowOpen = tableWindowOpen();
    if (!cells || !table || editor.editing || editor.action || windowOpen) {
      leaveStandby(true);
      return;
    }
    if (!standby) {
      standby = true;
      textArea.value = '';
      textArea.classList.add('note', 'label', 'standby');
      textArea.hidden = false;
    }
    layoutCellEditor(table, cells.focus);
    textArea.style.caretColor = 'transparent';
    // A field being typed in elsewhere (the panel's gap, the library's search) keeps its focus.
    const active = document.activeElement;
    const busy = active !== textArea && (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || active instanceof HTMLSelectElement);
    if (!busy && active !== textArea) textArea.focus({ preventScroll: true });
  }

  /** The waiting text box put away; the canvas gets the focus back when it had it (`refocus`). */
  function leaveStandby(refocus: boolean) {
    if (!standby) return;
    standby = false;
    textArea.classList.remove('note', 'label', 'standby');
    textArea.style.caretColor = '';
    if (!editor.editing) {
      textArea.hidden = true;
      textArea.value = '';
      if (refocus && document.activeElement === textArea) canvas.focus();
    }
  }

  /** The first key (or the IME's first letters) in the waiting box: typing in the cell starts, with what was typed. */
  function promoteStandby() {
    const cells = state.cellSelection;
    const table = cells ? findTable(cells.id) : undefined;
    if (!standby || !cells || !table || editor.editing) return;
    standby = false;
    textArea.classList.remove('standby');
    editor.editing = { id: table.id, cell: cells.focus, x: table.x, y: table.y, fontSize: tableFontSize(table), fontFamily: tableFont(table), style: table, initial: '' };
    layoutEditor();
    editor.updateUi();
    editor.requestDraw();
  }

  editor.syncCellStandby = syncCellStandby;
  editor.cellStandby = () => standby;
  textArea.addEventListener('compositionstart', promoteStandby);

  editor.loadTextFonts = loadTextFonts;
  editor.fixTextSizes = fixTextSizes;
  editor.refitText = refitText;
  editor.startEditing = startEditing;
  editor.finishEditing = finishEditing;

  // A font that came measures its texts differently: the tables' wrapped lines are worked out again, first.
  document.fonts.addEventListener('loadingdone', () => {
    forgetCellLines();
    fixTextSizes();
  });
  textArea.addEventListener('input', () => {
    if (standby) promoteStandby();
    growNote();
    previewLabel();
    previewCell();
    layoutEditor();
  });
  // A shape's or line's text being typed keeps going while its font or size is set in the style panel: the
  // typing ends only when the caret goes anywhere else.
  const TYPING_CONTROLS = '#style-panel [data-section="fontFamily"], #style-panel [data-section="labelSize"], #font-menu';
  const keepsTyping = (to: EventTarget | null) =>
    !!editor.editing?.label && (to === textArea || (to instanceof Element && to.closest(TYPING_CONTROLS) !== null));
  textArea.addEventListener('blur', (e) => {
    if (!keepsTyping(e.relatedTarget)) finishEditing();
  });
  document.addEventListener('focusout', (e) => {
    const from = e.target;
    if (!editor.editing?.label || !(from instanceof Element) || !from.closest(TYPING_CONTROLS)) return;
    // Decided once the focus has settled: the font list takes its chosen item away as it closes (the focus going
    // nowhere for a moment) and gives the caret back to the text straight after.
    queueMicrotask(() => {
      if (editor.editing?.label && !keepsTyping(document.activeElement)) finishEditing();
    });
  });
  editor.resumeTyping = (focus) => {
    if (!editor.editing?.label) return false;
    layoutEditor();
    if (focus) textArea.focus();
    return true;
  };

  /**
   * Keys that move between cells while one is typed in: Tab right (on to the next row; past the last cell a new
   * row), Shift+Tab left, Enter down (Shift+Enter is a line break in the cell). The next cell is typed in at once.
   */
  textArea.addEventListener('keydown', (e) => {
    const editing = editor.editing;
    const cell = editing?.cell;
    if (!editing || !cell || e.isComposing) return;
    // Alt+Enter is a line break in the cell too (Excel's); Shift+Enter is one already.
    if (e.key === 'Enter' && e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      textArea.setRangeText('\n', textArea.selectionStart, textArea.selectionEnd, 'end');
      textArea.dispatchEvent(new Event('input'));
      return;
    }
    const tab = e.key === 'Tab', enter = e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
    if (!tab && !enter) return;
    e.preventDefault();
    e.stopPropagation();
    const id = editing.id;
    finishEditing();
    let table = findTable(id);
    if (!table) return;
    const rows = table.cells.length, cols = table.columnWidths.length;
    let { row, col } = cell;
    if (enter) row = Math.min(rows - 1, row + 1);
    else if (e.shiftKey) {
      if (col > 0) col--;
      else if (row > 0) { row--; col = cols - 1; }
    } else if (col < cols - 1) col++;
    else if (row < rows - 1) { row++; col = 0; }
    else {
      // Past the last cell: a new row, its first cell next.
      const grown = insertRow(table, rows, editor.measure);
      if (grown !== table) {
        editor.setElements(state.elements.map((el) => (el.id === grown.id ? grown : el)));
        editor.commit();
        table = grown;
        row++;
        col = 0;
      }
    }
    state.cellSelection = { id: table.id, anchor: { row, col }, focus: { row, col } };
    startEditing({ id: table.id, cell: { row, col }, x: table.x, y: table.y, fontSize: tableFontSize(table), fontFamily: tableFont(table), style: table });
  });
}
