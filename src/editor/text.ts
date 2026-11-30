// Typing texts: the text box over the canvas, and loading fonts / re-measuring text boxes.
import { LINE_HEIGHT, createElement, measureText, refitTexts } from '../core/elements.ts';
import { cssFont } from '../core/fonts.ts';
import { keepTurnedCorner } from '../core/rotate.ts';
import { returnsToSelection } from '../core/tools.ts';
import { toScreen } from '../core/view.ts';
import { fontFor } from '../render.ts';
import type { DrawElement, TextElement } from '../core/types.ts';
import type { Editor, EditTarget } from './editor.ts';

export function installText(editor: Editor): void {
  const { state, canvas, textArea, history } = editor;

  // ---------- fonts ----------

  /** Wait until the font pieces these texts need have loaded (fonts arrive per range of characters). */
  async function loadTextFonts(elements: readonly DrawElement[]) {
    const texts = elements.filter((el) => el.type === 'text');
    await Promise.all(texts.map((el) => document.fonts.load(cssFont(el.fontSize, el.fontFamily), el.text).catch(() => {})));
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
    const recorded = refitTexts(history.current(), editor.measure, keepTurnedCorner);
    if (recorded) history.amend(recorded);
    const shown = refitTexts(state.elements, editor.measure, keepTurnedCorner);
    if (!shown) return;
    editor.setElements(shown);
    editor.scheduleAutosave();
    editor.requestDraw();
  }

  /** Load the fonts of these texts, then fix the boxes. */
  const refitText = (elements: readonly DrawElement[]) => loadTextFonts(elements).then(fixTextSizes);

  // ---------- text editing ----------

  /** The text with this id, if there is one. */
  const findText = (id: string | null) => (id ? state.elements.find((el): el is TextElement => el.id === id && el.type === 'text') : undefined);

  function startEditing(target: EditTarget) {
    if (editor.editing) finishEditing();
    editor.editing = target;
    const existing = findText(target.id);
    textArea.value = existing ? existing.text : '';
    textArea.hidden = false;
    layoutEditor();
    textArea.focus();
    textArea.select();
    if (!existing) textArea.setSelectionRange(0, 0);
    editor.updateUi();
    editor.requestDraw();
  }

  function layoutEditor() {
    const { editing } = editor;
    if (!editing) return;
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
  }

  function finishEditing() {
    if (!editor.editing) return;
    const target = editor.editing;
    editor.editing = null;
    textArea.hidden = true;
    const text = textArea.value.replace(/\s+$/, '');
    textArea.value = '';
    const existing = findText(target.id);
    if (text.trim() === '') {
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
    canvas.focus();
  }

  editor.loadTextFonts = loadTextFonts;
  editor.fixTextSizes = fixTextSizes;
  editor.refitText = refitText;
  editor.startEditing = startEditing;
  editor.finishEditing = finishEditing;

  document.fonts.addEventListener('loadingdone', fixTextSizes);
  textArea.addEventListener('input', layoutEditor);
  textArea.addEventListener('blur', () => finishEditing());
}
