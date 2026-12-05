// Commands: undo / redo, delete, duplicate, select all, stacking order, copying and pasting a style,
// arrow-key nudges and zoom; and the toolbar, zoom and undo / redo buttons.
import { measureText, randomId, randomSeed } from '../core/elements.ts';
import { move } from '../core/hit.ts';
import { keepTurnedCorner } from '../core/rotate.ts';
import { remapBindings, unbindUnmoved } from '../core/bindings.ts';
import { pickStyle, applyStyleTo, styleForShapes } from '../core/clipboard.ts';
import { zoomAt, ZOOM_STEP } from '../core/view.ts';
import { datedNow, fitNote, readNoteStyle } from '../core/wrap.ts';
import { readBlurStyle } from '../core/blur.ts';
import { readHighlightStyle } from '../core/highlight.ts';
import { readBlockArrowStyle } from '../core/blockArrow.ts';
import { formToast, readFreeshapeStyle } from '../core/freeshapeForm.ts';
import { readBraceStyle } from '../core/brace.ts';
import { readLineStyle } from '../core/route.ts';
import type { DrawElement } from '../core/types.ts';
import { $, isTool } from './editor.ts';
import type { Editor, Reorder } from './editor.ts';

export function installCommands(editor: Editor): void {
  const { state, canvas, history } = editor;

  function undo() {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    if (!history.canUndo()) return;
    editor.setElements(history.undo());
    state.dirty = true;
    editor.afterChange();
    editor.refitText(state.elements);
  }

  function redo() {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    if (!history.canRedo()) return;
    editor.setElements(history.redo());
    state.dirty = true;
    editor.afterChange();
    editor.refitText(state.elements);
  }

  function deleteSelected() {
    if (editor.action || !state.selectedIds.size) return;
    editor.setElements(state.elements.filter((el) => !state.selectedIds.has(el.id)));
    editor.commit();
  }

  function duplicateSelected() {
    if (editor.action) return;
    const originals = editor.selected();
    if (!originals.length) return;
    const idMap = new Map(originals.map((el) => [el.id, randomId()]));
    // Copies connect to each other; an end connected to a shape that was not copied comes loose.
    // A copied note is a new note, dated now.
    const now = Date.now();
    const copies = remapBindings(originals.map((el) => datedNow({ ...move(el, 10, 10), id: idMap.get(el.id) ?? randomId(), seed: randomSeed() }, now)), idMap);
    editor.setElements([...state.elements, ...copies]);
    editor.select(copies.map((el) => el.id));
    editor.commit();
  }

  function selectAll() {
    state.tool = 'selection';
    canvas.style.cursor = 'default';
    editor.select(state.elements.map((el) => el.id));
    editor.updateUi();
    editor.requestDraw();
  }

  /** Restack the selection with one of the order functions; one undo step when the order changed. */
  function reorder(fn: Reorder) {
    if (editor.action || !state.selectedIds.size) return;
    const next = fn(state.elements, state.selectedIds);
    if (next.every((el, i) => el === state.elements[i])) return;
    editor.setElements(next);
    editor.commit();
  }

  /** Remember the style of `el`, or of the topmost selected element. */
  function copyStyle(el: DrawElement | null) {
    const from = el ?? editor.selected().at(-1);
    if (!from) return;
    state.copiedStyle = pickStyle(from);
    state.copiedStyleFrom = from.type;
  }

  /**
   * Give the selection the copied style, as far as each type shows it; it also becomes the next style:
   * the next note's when only notes are selected, the next blur's or highlight's when only blurs or highlights are, else the shapes'
   * (see the style panel).
   */
  function pasteStyle() {
    const copied = state.copiedStyle;
    if (editor.action || !copied) return;
    const sel = editor.selected();
    if (sel.length && sel.every((el) => el.type === 'note')) {
      state.currentNoteStyle = readNoteStyle({ ...state.currentNoteStyle, ...copied }, state.currentNoteStyle);
    } else if (sel.length && sel.every((el) => el.type === 'blur')) {
      state.currentBlurStyle = readBlurStyle({ ...state.currentBlurStyle, ...copied }, state.currentBlurStyle);
    } else if (sel.length && sel.every((el) => el.type === 'highlight')) {
      state.currentHighlightStyle = readHighlightStyle({ ...state.currentHighlightStyle, ...copied }, state.currentHighlightStyle);
    } else {
      // A blur's way and strength are no shape's style; a block arrow's direction is the next block arrow's.
      // A highlight's width becomes a shape's (see styleForShapes).
      const { fontFamily, mode: _mode, strength: _strength, double, form, roundCorners, direction, route, roundElbows, startArrowhead: _start, endArrowhead: _end, ...style } = styleForShapes(copied, state.copiedStyleFrom);
      state.currentStyle = { ...state.currentStyle, ...style };
      if (fontFamily) state.currentFont = fontFamily;
      if (double !== undefined) state.currentBlockArrowStyle = readBlockArrowStyle({ double }, state.currentBlockArrowStyle);
      if (route !== undefined || roundElbows !== undefined) state.currentLineStyle = readLineStyle({ ...state.currentLineStyle, route, roundElbows }, state.currentLineStyle);
      if (direction !== undefined) state.currentBraceStyle = readBraceStyle({ direction }, state.currentBraceStyle);
      if (form !== undefined || roundCorners !== undefined) state.currentFreeshapeStyle = readFreeshapeStyle({ ...state.currentFreeshapeStyle, form, roundCorners }, state.currentFreeshapeStyle);
    }
    editor.savePrefs();
    const changed: DrawElement[] = [];
    const next = state.elements.map((el) => {
      if (!state.selectedIds.has(el.id)) return el;
      let styled = applyStyleTo(el, copied, state.copiedStyleFrom);
      if (styled === el) return el;
      // The copy has the type of the original, so both are texts here.
      if (styled.type === 'text' && el.type === 'text' && styled.fontFamily !== el.fontFamily) styled = keepTurnedCorner(el, { ...styled, ...measureText(styled, editor.measure) });
      if (styled.type === 'note') styled = fitNote(styled, editor.measure);
      changed.push(styled);
      return styled;
    });
    if (changed.length) {
      editor.setElements(next);
      editor.commit();
      editor.refitText(changed.filter((el) => el.type === 'text' || el.type === 'note'));
      // A freeshape that could not take the pasted form says so, as the panel does.
      const asked = copied.form;
      const missed = asked ? changed.find((el) => el.type === 'freeshape' && el.form !== asked) : undefined;
      const told = asked && missed?.type === 'freeshape' ? formToast(asked, missed.form) : null;
      if (told) editor.toast(told);
    }
    editor.updateUi();
  }

  /** Arrow keys move the selection; the undo step is recorded when the key is released. */
  function nudge(dx: number, dy: number) {
    if (editor.action || !state.selectedIds.size) return;
    const moved = state.elements.map((el) => (state.selectedIds.has(el.id) ? move(el, dx, dy) : el));
    editor.setElements(unbindUnmoved(moved, state.selectedIds));
    editor.nudging = true;
    editor.requestDraw();
  }
  function endNudge() {
    if (!editor.nudging) return;
    editor.nudging = false;
    editor.commit();
  }

  function zoomBy(delta: number) {
    const next = Math.round((state.view.zoom + delta) * 10) / 10;
    // Round the middle of the visible canvas (left of the library drawer when it is open).
    state.view = zoomAt(state.view, next, ...editor.screenCenter());
    editor.updateUi();
    editor.scheduleAutosave();
    editor.requestDraw();
  }

  editor.undo = undo;
  editor.redo = redo;
  editor.deleteSelected = deleteSelected;
  editor.duplicateSelected = duplicateSelected;
  editor.selectAll = selectAll;
  editor.reorder = reorder;
  editor.copyStyle = copyStyle;
  editor.pasteStyle = pasteStyle;
  editor.nudge = nudge;
  editor.endNudge = endNudge;

  $('toolbar').addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('button') : null;
    // The … button and the shapes button's ▾ open their menus, which take the focus (see moreMenu.ts, shapeMenu.ts).
    if (btn?.id === 'more-button' || btn?.id === 'shape-menu-button') return;
    // The shapes button picks the shape it shows.
    if (btn?.id === 'shape-button') editor.setTool(state.lastShape);
    if (btn?.id === 'tool-lock') editor.toggleToolLock();
    const tool = btn instanceof HTMLElement ? btn.dataset.tool : undefined;
    if (isTool(tool)) editor.setTool(tool);
    canvas.focus();
  });
  $('zoom-in').addEventListener('click', () => zoomBy(ZOOM_STEP));
  $('zoom-out').addEventListener('click', () => zoomBy(-ZOOM_STEP));
  $('zoom-reset').addEventListener('click', () => zoomBy(1 - state.view.zoom));
  $('undo').addEventListener('click', undo);
  $('redo').addEventListener('click', redo);
}
