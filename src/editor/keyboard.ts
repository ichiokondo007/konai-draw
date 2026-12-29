// The keyboard: shortcuts, tool keys, the space bar for panning and arrow-key nudges.
import { toolCursor } from '../core/cursors.ts';
import type { Editor, Tool } from './editor.ts';
import { MODAL_WINDOWS, TABLE_WINDOWS, labelTarget, modalWindowOpen } from './editor.ts';
import { canHoldLabels } from '../core/labels.ts';
import { isLinear } from '../core/bindings.ts';

const TOOL_KEYS: Partial<Record<string, Tool>> = {
  v: 'selection', 1: 'selection', r: 'rectangle', 2: 'rectangle', d: 'diamond', 3: 'diamond',
  o: 'ellipse', 4: 'ellipse', a: 'arrow', 5: 'arrow', l: 'line', 6: 'line',
  p: 'freedraw', 7: 'freedraw', m: 'highlight', t: 'text', 8: 'text', n: 'note', b: 'blur', e: 'eraser', 0: 'eraser', h: 'hand', g: 'fill',
};

export function installKeyboard(editor: Editor): void {
  const { state, canvas, textArea } = editor;

  /** Shift pressed or let go while a highlight is drawn: show it straight or as drawn at once (the next move would too). */
  function straighten(straight: boolean) {
    const action = editor.action;
    if (action?.mode !== 'draw' || action.el.type !== 'highlight' || action.straight === straight) return;
    action.straight = straight;
    editor.requestDraw();
  }

  window.addEventListener('keydown', (e) => {
    // The chosen cell's waiting text box: letters are typed into it; the rest acts as on the canvas.
    const waiting = e.target === textArea && editor.cellStandby();
    if (e.target === textArea && !waiting) {
      if (e.key === 'Escape') {
        e.preventDefault();
        editor.finishEditing();
      }
      return;
    }
    // A question of the app's is on the screen (unsaved changes, going back to what is saved): no key is the drawing's.
    if (editor.asking()) return;
    // The bar of changes that were not saved: with the focus on one of its buttons, the keys are the bar's.
    if (e.target instanceof Element && e.target.closest('#notice-bar')) return;
    // The table windows keep their keys (their buttons too).
    if (e.target instanceof Element && e.target.closest(TABLE_WINDOWS)) return;
    // A window over the whole drawing (the list of drafts…): its keys are its own — on a card, on a button — and
    // while it is open no key is the drawing's, wherever the focus is.
    if (modalWindowOpen() || (e.target instanceof Element && e.target.closest(MODAL_WINDOWS))) return;
    // Fields (the library's search box and edit dialog) keep their keys.
    if (!waiting && (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) return;
    // Chosen cells of a table take the arrows, Delete, Enter, Escape and letters (see editor/table.ts).
    if (!editor.action && editor.cellKey(e, waiting)) {
      editor.endNudge();
      return;
    }
    // Anything else typed in the waiting box is text for the cell; shortcuts with Ctrl go on below.
    if (waiting && !e.ctrlKey && !e.metaKey) return;
    if (e.key === 'Shift') straighten(true);
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    // Any other key ends a run of arrow-key nudges, so it gets its own undo step.
    if (!e.key.startsWith('Arrow')) editor.endNudge();
    if (mod && key === 'z') {
      e.preventDefault();
      if (e.shiftKey) editor.redo();
      else editor.undo();
    } else if (mod && key === 'y') {
      e.preventDefault();
      editor.redo();
    } else if (mod && key === 'd') {
      e.preventDefault();
      editor.duplicateSelected();
    } else if (mod && key === 'g') {
      e.preventDefault();
      if (e.shiftKey) editor.ungroupSelected();
      else editor.groupSelected();
    } else if (mod && key === 'a') {
      e.preventDefault();
      editor.selectAll();
    } else if (mod && e.altKey && (key === 'c' || key === 'v')) {
      e.preventDefault();
      if (key === 'c') editor.copyStyle(null);
      else editor.pasteStyle();
    } else if (mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      editor.endNudge();
      if (e.key === 'ArrowUp') editor.reorder(e.shiftKey ? 'front' : 'forward');
      else editor.reorder(e.shiftKey ? 'back' : 'backward');
    } else if (mod || e.altKey) {
      // Leave other shortcuts to the menu.
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      editor.deleteSelected();
    } else if (e.key === 'Enter' && editor.selected().length === 1 && (canHoldLabels(editor.selected()[0]) || isLinear(editor.selected()[0]))) {
      // Enter writes the lone selected shape's middle text, or a line's label.
      e.preventDefault();
      const [el] = editor.selected();
      editor.startEditing(labelTarget(el, isLinear(el) ? 'line' : 'center'));
    } else if (e.key === 'Escape' && state.editingGroupId !== null) {
      // Inside a group, Escape comes out of it (the choice widens to the whole group).
      editor.leaveGroup();
      editor.updateUi();
      editor.requestDraw();
    } else if (e.key === 'Escape') {
      editor.select([]);
      if (state.tool !== 'selection') editor.setTool('selection');
      editor.updateUi();
      editor.requestDraw();
    } else if (e.key === ' ') {
      e.preventDefault();
      editor.spaceDown = true;
      if (!editor.action) canvas.style.cursor = 'grab';
    } else if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      editor.nudge(e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0);
    } else if (e.code === 'Digit1' && e.shiftKey && !mod && !e.altKey) {
      // Shift+1 (whatever the keyboard writes there): the whole drawing.
      e.preventDefault();
      if (!e.repeat) editor.fitToScene();
    } else if (key === 'q' && !e.repeat) {
      editor.toggleToolLock();
    } else if (key === 'k' && !e.repeat) {
      editor.toggleEffects();
    } else if (TOOL_KEYS[key] && !e.repeat) {
      editor.setTool(TOOL_KEYS[key]);
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.key === 'Shift') straighten(false);
    if (e.key.startsWith('Arrow')) editor.endNudge();
    if (e.key === ' ') {
      editor.spaceDown = false;
      if (!editor.action) canvas.style.cursor = toolCursor(state.tool);
    }
  });
}

/**
 * Leaving the window lets go of the space bar and ends a nudge. Installed apart from the keys so it
 * runs after the tooltips' own blur handler, as it always has.
 */
export function installKeyboardBlur(editor: Editor): void {
  window.addEventListener('blur', () => { editor.spaceDown = false; editor.endNudge(); });
}
