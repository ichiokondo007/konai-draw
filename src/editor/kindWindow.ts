// The 型から作る window (… menu): a diagram kind — a sequence diagram, an ER diagram, swimlanes, a mind map —
// written line by line and made in one step. Nothing about laying a kind out is here: the window reads the text
// (core/kindText.ts) into the kind's operation and hands it to the operations entry point, as one undo step.
// A drawing remembers the kinds it holds, so the window opens again with what was written, and making it again
// changes only what differs.
import { plainReason } from '../core/kindBase.ts';
import { KIND_NAMES } from '../core/kinds.ts';
import type { KindName } from '../core/kinds.ts';
import { KIND_TEXTS, kindText, parseKindText } from '../core/kindText.ts';
import { toScene } from '../core/view.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';

/** Where a drawing's first kind goes: this far inside the visible part's top left corner. */
const MARGIN = 80;

export function installKindWindow(editor: Editor): void {
  const { state, canvas } = editor;
  const root = $('kind-window');
  const backdrop = $('kind-backdrop');
  const tabs = $('kind-tabs');
  const text = $<HTMLTextAreaElement>('kind-text');
  const how = $('kind-how');
  const message = $('kind-message');
  const run = $<HTMLButtonElement>('kind-run');
  let kind: KindName = 'sequence';
  /** What was typed for each kind while the window was open, so that switching kinds loses nothing. */
  const typed = new Map<KindName, string>();

  const say = (words: string) => {
    message.textContent = words;
    message.hidden = words === '';
  };
  /** What the drawing holds of a kind (the first of that kind). */
  const held = (k: KindName) => state.kinds.find((r) => r.kind === k);

  function show() {
    tabs.replaceChildren(...KIND_NAMES.map((k) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.kind = k;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(k === kind));
      b.textContent = `${KIND_TEXTS[k].label}${held(k) ? ' ●' : ''}`;
      if (held(k)) b.dataset.tip = 'この図にあります（開くと、書いた中身が出ます）';
      b.addEventListener('click', () => { typed.set(kind, text.value); kind = k; say(''); show(); text.focus(); });
      return b;
    }));
    // What is in the drawing, written out; else what was typed; else nothing (the sample shows as a hint).
    const record = held(kind);
    text.value = typed.get(kind) ?? (record ? kindText(kind, record.spec) : '');
    text.placeholder = KIND_TEXTS[kind].sample;
    how.textContent = KIND_TEXTS[kind].how;
    run.textContent = record ? '作り直す' : '作る';
  }

  /** A key with the focus outside the window does nothing to the drawing behind it; Escape still closes it. */
  function outsideKey(e: KeyboardEvent) {
    if (e.target instanceof Node && root.contains(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') close();
  }

  function open() {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    typed.clear();
    // Opened on a kind the drawing holds, when it holds one.
    kind = state.kinds[0]?.kind ?? kind;
    say('');
    show();
    root.hidden = false;
    backdrop.hidden = false;
    window.addEventListener('keydown', outsideKey, true);
    editor.updateUi();
    text.focus();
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
    const record = held(kind);
    // An empty box takes the sample: a first try shows what the kind looks like.
    const written = text.value.trim() === '' && !record ? KIND_TEXTS[kind].sample : text.value;
    const read = parseKindText(kind, written, record?.spec);
    if (!read.ok) return say(read.error);
    // A drawing's first kind goes where the person is looking; one made again stays where it is.
    const [x, y] = toScene(state.view, MARGIN, MARGIN).map(Math.round);
    const first = !record && !state.elements.length;
    const r = editor.applyOps([{ ...read.op, ...(record ? { key: record.key } : {}), ...(first ? { x, y } : {}) }]);
    if (!r.ok) return say(`作れませんでした: ${plainReason(r.error)}`);
    close();
    // (As a flowchart taken in: see mermaidImport.ts.)
    if (first) editor.fitToScene(true);
    else editor.reveal([...r.ids, ...Object.values(r.refs)]);
    editor.toast(record ? `${KIND_TEXTS[kind].label}を作り直しました` : `${KIND_TEXTS[kind].label}を作りました`);
    editor.updateUi();
    editor.requestDraw();
  }

  text.addEventListener('input', () => say(''));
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
  $('kind-close').addEventListener('click', close);
  backdrop.addEventListener('pointerdown', close);

  editor.openKinds = open;
}
