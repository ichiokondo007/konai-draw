// The 型から作る window (… menu): a diagram kind — a sequence diagram, an ER diagram, swimlanes, a mind map —
// written line by line and made in one step. Nothing about laying a kind out is here: the window reads the text
// (core/kindText.ts) into the kind's operation and hands it to the operations entry point, as one undo step.
// A drawing remembers the diagrams it holds: with one of them chosen the window opens with its text, as it is now
// (what was changed by hand with it), and makes that one again. Else it makes a new one, beside what is there.
import { plainReason } from '../core/kindBase.ts';
import { KIND_NAMES } from '../core/kinds.ts';
import type { KindName, KindRecord } from '../core/kinds.ts';
import { kindOf, livingKinds } from '../core/kindHeld.ts';
import { heldText, makeKindOps, remakeKindOps, remakeNotes } from '../core/kindRemake.ts';
import { KIND_TEXTS, spaceMarks } from '../core/kindText.ts';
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
  /** The diagram made again; null: a new one is made. */
  let record: KindRecord | null = null;
  /** What was typed for each kind while the window was open, so that switching kinds loses nothing. */
  const typed = new Map<KindName, string>();
  /** What was said will not be as it was: said once, then the diagram is made again all the same. */
  const told = new Set<string>();

  const few = (notes: readonly string[]): string => `${notes.slice(0, 4).join('。')}${notes.length > 4 ? `。ほか ${notes.length - 4} 件` : ''}`;
  const say = (words: string) => {
    message.textContent = words;
    message.hidden = words === '';
  };

  function show() {
    tabs.replaceChildren(...KIND_NAMES.map((k) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.kind = k;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(k === kind));
      const mine = record?.kind === k;
      b.textContent = `${KIND_TEXTS[k].label}${mine ? ' ●' : ''}`;
      if (mine) b.dataset.tip = '選んだ図です（今の中身が出ます）';
      b.addEventListener('click', () => { typed.set(kind, text.value); kind = k; say(''); show(); text.focus(); });
      return b;
    }));
    // What was typed; else the chosen diagram, written out; else nothing (the sample shows as a hint).
    const again = record?.kind === kind;
    text.value = typed.get(kind) ?? (record && again ? heldText(record, state.elements) : '');
    text.placeholder = KIND_TEXTS[kind].sample;
    // (Of a kind the drawing holds already: how that one is changed.)
    const there = !again && livingKinds(state.elements, state.kinds).some((k) => k.kind === kind);
    const marks = spaceMarks(text.value);
    how.textContent = `${KIND_TEXTS[kind].how}${there ? '。今ある図を直すときは、図を右クリック →「中身の文で直す…」' : ''}${marks && `\n${marks}`}`;
    run.textContent = again ? '作り直す' : '作る';
  }

  /** A key with the focus outside the window does nothing to the drawing behind it; Escape still closes it. */
  function outsideKey(e: KeyboardEvent) {
    if (e.target instanceof Node && root.contains(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') close();
  }

  function open(chosen?: KindRecord) {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    typed.clear();
    // Opened on the diagram named, or the one that is chosen in the drawing; else for a new one.
    record = chosen ?? kindOf(editor.selected(), state.elements, state.kinds);
    kind = record?.kind ?? kind;
    told.clear();
    const notes = record ? remakeNotes(record, state.elements, editor.opsContext()) : [];
    for (const n of notes) told.add(n);
    say(few(notes));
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
    // (As the drawing has it now: an agent may have changed it meanwhile.)
    const chosen = record?.kind === kind ? record.key : null, again = chosen === null ? null : livingKinds(state.elements, state.kinds).find((k) => k.key === chosen && k.kind === kind) ?? null;
    if (chosen !== null && !again) return say('この図は、もうありません');
    // An empty box takes the sample: a first try shows what the kind looks like.
    const written = text.value.trim() === '' && !again ? KIND_TEXTS[kind].sample : text.value;
    // A drawing's first goes where the person is looking; another, beside what is there.
    const first = !state.elements.length, [x, y] = toScene(state.view, MARGIN, MARGIN).map(Math.round);
    const read = again ? remakeKindOps(again, written, state.elements, editor.opsContext()) : makeKindOps(kind, written, state.elements, editor.opsContext(), { x, y });
    if (!read.ok) return say(read.refused ? `作れませんでした: ${plainReason(read.error)}` : read.error);
    const more = (read.lost ?? []).filter((n) => !told.has(n));
    if (more.length) {
      for (const n of more) told.add(n);
      return say(`${few(more)}。このままでよければ、もう一度「作り直す」を押してください`);
    }
    const r = editor.applyOps(read.ops, read.keep ? { keep: read.keep } : {});
    if (!r.ok) return say(`作れませんでした: ${plainReason(r.error)}`);
    close();
    if (first) editor.fitToScene(true);
    else editor.reveal([...r.ids, ...Object.values(r.refs)]);
    editor.toast(again ? `${KIND_TEXTS[kind].label}を作り直しました` : `${KIND_TEXTS[kind].label}を作りました`);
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
