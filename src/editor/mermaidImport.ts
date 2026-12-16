// The Mermaid を取り込む window: a box to paste a flowchart text into and a button. Nothing about reading the
// text is here: the window hands it to the `mermaid` operation (core/mermaid.ts reads it, core/diagram.ts draws
// it) through the operations entry point, as one undo step, and shows what came back. So this window can be
// moved or rebuilt without touching the import.
import { outerBounds } from '../core/rotate.ts';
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
    // A drawing's first diagram goes where the person is looking; a later one stays where the diagram is (its
    // named boxes are laid out again from their own top left corner, not from where a new box is made).
    const boxes = state.elements.filter((el) => el.key !== undefined && el.type !== 'arrow' && el.type !== 'line').map((el) => outerBounds(el));
    const [x, y] = boxes.length ? [Math.min(...boxes.map((b) => b.x)), Math.min(...boxes.map((b) => b.y))] : toScene(state.view, MARGIN, MARGIN).map(Math.round);
    const r = editor.applyOps([{ op: 'mermaid', text: text.value, x, y }]);
    if (!r.ok) {
      say(`取り込めませんでした: ${r.error.replace(/^mermaid: /, '')}`);
      return;
    }
    close();
    const left = r.warnings.filter((w) => w.startsWith('mermaid: ')).length;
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
