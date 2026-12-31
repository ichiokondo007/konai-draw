// The Mermaid を取り込む window: a box to paste a flowchart text into and a button. Nothing about reading the
// text is here: core/mermaidShapes.ts turns it into the operation that draws it as ordinary shapes, which goes
// through the operations entry point as one undo step; the window shows what came back.
import { plainReason } from '../core/kindBase.ts';
import { mermaidShapes } from '../core/mermaidShapes.ts';
import { toScene } from '../core/view.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';

/** Where the first diagram of a drawing goes: this far inside the visible part's top left corner. */
const MARGIN = 80;

export function installMermaidImport(editor: Editor): void {
  const { state, canvas } = editor;
  const root = $('mermaid-import');
  const backdrop = $('mermaid-import-backdrop');
  const text = $<HTMLTextAreaElement>('mermaid-import-text');
  const message = $('mermaid-import-message');
  const run = $<HTMLButtonElement>('mermaid-import-run');

  const say = (words: string) => {
    message.textContent = words;
    message.hidden = words === '';
  };
  const sync = () => {
    run.disabled = text.value.trim() === '';
  };

  /** A key with the focus outside the window does nothing to the drawing behind it; Escape still closes it. */
  function outsideKey(e: KeyboardEvent) {
    if (e.target instanceof Node && root.contains(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') close();
  }

  // The text of the last time stays in the box: the usual next step is to change it and take it in again.
  function open() {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    say('');
    sync();
    root.hidden = false;
    backdrop.hidden = false;
    window.addEventListener('keydown', outsideKey, true);
    editor.updateUi();
    text.focus();
    text.select();
  }

  function close() {
    if (root.hidden) return;
    root.hidden = true;
    backdrop.hidden = true;
    window.removeEventListener('keydown', outsideKey, true);
    canvas.focus();
    editor.updateUi();
  }

  function submit() {
    if (run.disabled) return;
    // A drawing's first diagram goes where the person is looking; a later one stays where the diagram is (the
    // diagram operation lays its boxes out again from their own top left corner when no place is written).
    const first = !state.elements.some((el) => el.key !== undefined);
    const [x, y] = toScene(state.view, MARGIN, MARGIN).map(Math.round);
    const empty = !state.elements.length;
    const read = mermaidShapes(text.value);
    if (!read.ok) {
      say(`取り込めませんでした: ${read.error}`);
      return;
    }
    const r = editor.applyOps([{ ...read.op, ...(first ? { x, y } : {}) }]);
    if (!r.ok) {
      say(`取り込めませんでした: ${plainReason(r.error)}`);
      return;
    }
    close();
    // A diagram that is all in sight (under no toolbar) stays as it is. In an empty drawing, one that is not is shown
    // whole; in a drawing that held things, the view goes only as far as shows the diagram (not to the rest).
    if (empty) editor.fitToScene(true);
    else editor.reveal([...r.ids, ...Object.values(r.refs)]);
    const left = read.notes.length;
    editor.toast(left ? `取り込みました（読み飛ばした書き方 ${left} 件）` : '取り込みました');
    editor.updateUi();
    editor.requestDraw();
  }

  text.addEventListener('input', () => {
    say('');
    sync();
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      submit();
    }
  });
  run.addEventListener('click', submit);
  $('mermaid-import-close').addEventListener('click', close);
  backdrop.addEventListener('pointerdown', close);

  editor.openMermaidImport = open;
}
