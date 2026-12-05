// Typing texts and notes: the text box over the canvas, and loading fonts / re-measuring text boxes and notes.
import { LINE_HEIGHT, createElement, measureText, refitTexts } from '../core/elements.ts';
import { cssFont } from '../core/fonts.ts';
import { keepTurnedCorner, normalizeAngle } from '../core/rotate.ts';
import { returnsToSelection } from '../core/tools.ts';
import { toScreen } from '../core/view.ts';
import { NOTE_DATE_SIZE, NOTE_PADDING, fitNote, noteDate, noteLines, refitNotes } from '../core/wrap.ts';
import { fontFor } from '../render.ts';
import type { DrawElement, NoteElement, TextElement } from '../core/types.ts';
import type { Editor, EditTarget } from './editor.ts';

export function installText(editor: Editor): void {
  const { state, canvas, textArea, history } = editor;

  // ---------- fonts ----------

  /** Wait until the font pieces these texts and notes need have loaded (fonts arrive per range of characters). */
  async function loadTextFonts(elements: readonly DrawElement[]) {
    const loads: Promise<unknown>[] = [];
    for (const el of elements) {
      if (el.type === 'text' || el.type === 'note') loads.push(document.fonts.load(cssFont(el.fontSize, el.fontFamily), el.text || ' '));
      if (el.type === 'note' && el.createdAt) loads.push(document.fonts.load(cssFont(NOTE_DATE_SIZE, el.fontFamily), noteDate(el.createdAt)));
    }
    await Promise.all(loads.map((p) => p.catch(() => {})));
  }

  /** Texts and notes measured again: text boxes fitted (a turned one keeps its corner), notes as tall as their text needs; null when all fit. */
  function refitAll(elements: readonly DrawElement[]): DrawElement[] | null {
    const texts = refitTexts(elements, editor.measure, keepTurnedCorner);
    return refitNotes(texts ?? elements, editor.measure) ?? texts;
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
    editor.editing = target;
    const existing = target.note ? findNote(target.id) : findText(target.id);
    textArea.value = existing ? existing.text : '';
    textArea.classList.toggle('note', !!target.note);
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
    const done = fitNote({ ...note, text }, editor.measure);
    editor.setElements(state.elements.map((el) => (el.id === note.id ? done : el)));
    const recorded = history.current().find((el) => el.id === note.id);
    if (target.note?.fresh || recorded?.type !== 'note' || recorded.text !== text) editor.commit();
    else editor.requestDraw();
    refitText([done]);
  }

  function finishEditing() {
    if (!editor.editing) return;
    const target = editor.editing;
    editor.editing = null;
    textArea.hidden = true;
    const text = textArea.value.replace(/\s+$/, '');
    textArea.value = '';
    textArea.classList.remove('note');
    const existing = findText(target.id);
    if (target.note) {
      finishNote(target, text);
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
    canvas.focus();
  }

  editor.loadTextFonts = loadTextFonts;
  editor.fixTextSizes = fixTextSizes;
  editor.refitText = refitText;
  editor.startEditing = startEditing;
  editor.finishEditing = finishEditing;

  document.fonts.addEventListener('loadingdone', fixTextSizes);
  textArea.addEventListener('input', () => {
    growNote();
    layoutEditor();
  });
  textArea.addEventListener('blur', () => finishEditing());
}
