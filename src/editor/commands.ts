// Commands: undo / redo, delete, duplicate, select all, stacking order, copying and pasting a style,
// arrow-key nudges and zoom; and the toolbar, zoom and undo / redo buttons.
import { measureText } from '../core/elements.ts';
import { move } from '../core/hit.ts';
import { keepTurnedCorner } from '../core/rotate.ts';
import { fitTable } from '../core/table.ts';
import { unbindUnmoved } from '../core/bindings.ts';
import { pickStyle, applyStyleTo, styleForShapes } from '../core/clipboard.ts';
import { zoomAt, ZOOM_STEP } from '../core/view.ts';
import { fitNote, readNoteStyle } from '../core/wrap.ts';
import { readBlurStyle } from '../core/blur.ts';
import { readHighlightStyle } from '../core/highlight.ts';
import { readBlockArrowStyle } from '../core/blockArrow.ts';
import { formToast, readFreeshapeStyle } from '../core/freeshapeForm.ts';
import { readPenStyle } from '../core/pen.ts';
import { readBraceStyle } from '../core/brace.ts';
import { readLineStyle } from '../core/route.ts';
import { selectedUnits } from '../core/groups.ts';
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
    state.kinds = history.meta() ?? state.kinds;
    state.revision++;
    editor.markChanged();
    editor.afterChange();
    editor.refitText(state.elements);
  }

  function redo() {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    if (!history.canRedo()) return;
    editor.setElements(history.redo());
    state.kinds = history.meta() ?? state.kinds;
    state.revision++;
    editor.markChanged();
    editor.afterChange();
    editor.refitText(state.elements);
  }

  /**
   * The commands below go through the operations entry point. A text being typed is finished first, so the
   * selection they read is the one left after it (finishing can drop an empty text). They cannot fail in
   * normal use; if one ever does, it says so in the console (the smoke test counts console warnings).
   */
  function viaOps(ops: unknown[]) {
    const r = editor.applyOps(ops);
    if (!r.ok) console.warn(`konai-draw: ${r.error}`);
    return r;
  }

  function deleteSelected() {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    if (!state.selectedIds.size) return;
    viaOps([{ op: 'delete', ids: [...state.selectedIds] }]);
  }

  function duplicateSelected() {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    // In the drawing's order, so the copies stack as the originals do. Copies connect to each other; an end
    // connected to a shape that was not copied comes loose; a copied note is dated now (see core/ops.ts).
    const ids = editor.selected().map((el) => el.id);
    if (!ids.length) return;
    const r = viaOps([{ op: 'duplicate', ids, dx: 10, dy: 10, ...(state.editingGroupId !== null ? { within: state.editingGroupId } : {}) }]);
    if (r.ok) {
      editor.select(r.ids);
      editor.updateUi();
      editor.requestDraw();
    }
  }

  /** Make the chosen units (two or more) one group, inside the entered group when there is one. */
  function groupSelected() {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    if (selectedUnits(state.elements, state.selectedIds, state.editingGroupId).length < 2) return;
    viaOps([{ op: 'group', ids: [...state.selectedIds], ...(state.editingGroupId !== null ? { within: state.editingGroupId } : {}) }]);
  }

  /** Take the chosen groups apart; their members stay chosen. */
  function ungroupSelected() {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    const groups = selectedUnits(state.elements, state.selectedIds, state.editingGroupId).filter((u) => u.kind === 'group').map((u) => u.id);
    if (!groups.length) return;
    const kept = [...state.selectedIds];
    const r = viaOps([{ op: 'ungroup', ids: groups }]);
    if (r.ok) editor.select(kept);
  }

  function selectAll() {
    editor.leaveGroup();
    state.tool = 'selection';
    canvas.style.cursor = 'default';
    editor.select(state.elements.map((el) => el.id));
    editor.updateUi();
    editor.requestDraw();
  }

  /** Restack the selection; one undo step when the order changed (applyOps records nothing otherwise). */
  function reorder(to: Reorder) {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    if (!state.selectedIds.size) return;
    viaOps([{ op: 'reorder', ids: [...state.selectedIds], to }]);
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
      const { fontFamily, mode: _mode, strength: _strength, double, form, roundCorners, smooth, direction, route, corners, arrowheadSize, startArrowhead: _start, endArrowhead: _end, mermaid: _mermaid, ...style } = styleForShapes(copied, state.copiedStyleFrom);
      state.currentStyle = { ...state.currentStyle, ...style };
      if (fontFamily) state.currentFont = fontFamily;
      if (double !== undefined) state.currentBlockArrowStyle = readBlockArrowStyle({ double }, state.currentBlockArrowStyle);
      if (route !== undefined || corners !== undefined || arrowheadSize !== undefined) {
        state.currentLineStyle = readLineStyle({ ...state.currentLineStyle, route, corners, arrowheadSize }, state.currentLineStyle);
      }
      if (direction !== undefined) state.currentBraceStyle = readBraceStyle({ direction }, state.currentBraceStyle);
      if (smooth !== undefined) state.currentPenStyle = readPenStyle({ smooth }, state.currentPenStyle);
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
      // A table's rows follow a new text size or font.
      if (styled.type === 'table') styled = fitTable(styled, editor.measure);
      changed.push(styled);
      return styled;
    });
    if (changed.length) {
      editor.setElements(next);
      editor.commit();
      editor.refitText(changed.filter((el) => el.type === 'text' || el.type === 'note' || el.type === 'table'));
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
  editor.groupSelected = groupSelected;
  editor.ungroupSelected = ungroupSelected;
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
