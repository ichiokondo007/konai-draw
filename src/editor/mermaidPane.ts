// The Mermaid で編集 pane (… menu): a flowchart's text beside the drawing, each following the other. Written in
// the text, a change goes to the drawing a moment later (only what differs, as one undo step); made in the
// drawing — by hand, by undo, by a file an agent wrote — it goes into the text (only the lines that change).
// What the text no longer names is not deleted: it is listed under the text, to delete or to write back.
// A sequence diagram, an ER diagram and a mind map go one way: the text to the drawing (the kind is given again).
// Nothing about reading, comparing or writing a text is here (core/mermaidSync.ts and its neighbours): the pane
// reads the page, calls them, and hands operations to the operations entry point.
// See docs/superpowers/specs/2026-12-22-mermaid-editor-design.md.
import { flowOfDrawing } from '../core/mermaidFlow.ts';
import type { DrawingFlow } from '../core/mermaidFlow.ts';
import { MERMAID_SAMPLES, kindMermaid, mermaidKindOf } from '../core/mermaidKindText.ts';
import { parseMermaidKind } from '../core/mermaidKinds.ts';
import { startFlow, syncFlow, writeBack } from '../core/mermaidSync.ts';
import type { Leftover, SyncBase } from '../core/mermaidSync.ts';
import { toScene } from '../core/view.ts';
import type { DrawElement } from '../core/types.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';

type Mode = 'flow' | 'sequence' | 'er' | 'mindmap';
const MODES: readonly Mode[] = ['flow', 'sequence', 'er', 'mindmap'];
const isMode = (v: string): v is Mode => MODES.some((m) => m === v);
const NAMES: Readonly<Record<Mode, string>> = { flow: 'フローチャート', sequence: 'シーケンス図', er: 'ER 図', mindmap: 'マインドマップ' };
/** How long after the last key the text is taken into the drawing (ms). */
const WAIT = 500;
/** Where a drawing's first diagram goes: this far inside the visible part's top left corner. */
const MARGIN = 80;

export function installMermaidPane(editor: Editor): void {
  const { state, canvas } = editor;
  const root = $('mermaid-pane');
  const kindBox = $<HTMLSelectElement>('mermaid-pane-kind');
  const way = $('mermaid-pane-way');
  const text = $<HTMLTextAreaElement>('mermaid-pane-text');
  const gutter = $('mermaid-pane-lines');
  const status = $('mermaid-pane-status');
  const leftBox = $('mermaid-pane-left');
  const foot = $('mermaid-pane-foot');
  const arrangeButton = $<HTMLButtonElement>('mermaid-pane-arrange');
  const auto = $<HTMLInputElement>('mermaid-pane-auto');

  let mode: Mode = 'flow';
  /** The flowchart's side of this drawing: what the two said when last alike, and the text as it was then. */
  let flow: { base: SyncBase; text: string } | null = null;
  /** The names given to elements with no key (by element id), for as long as this drawing is open. */
  let names = new Map<string, string>();
  /** What was typed for each kind, and the text each kind was last given to the drawing as. */
  const typed = new Map<Mode, string>(), given = new Map<Mode, string>();
  /** The elements as they were when the pane last looked; the text still to be taken; a look put off (a drag, a text being typed). */
  let seen: readonly DrawElement[] | null = null;
  let waiting: number | undefined;
  let pending = false, queued = false;
  /** The drawing the pane gave up on until the text changes (a text that cannot be read, a refusal). */
  let stuck: readonly DrawElement[] | null = null;
  /** Where the flowchart's boxes stood after the last look: a box moved since was moved by hand. */
  let places = new Map<string, string>();
  let badLine = 0, lineCount = -1;

  const drawing = (): DrawingFlow => flowOfDrawing(state.elements, { made: new Set(state.kinds.flatMap((k) => k.made)), names, direction: state.diagramDirection });
  const record = (m: Mode) => (m === 'flow' ? undefined : state.kinds.find((k) => k.kind === m));
  const placesNow = (d: DrawingFlow): Map<string, string> => {
    const ids = new Set(d.ids.values());
    return new Map(state.elements.filter((el) => ids.has(el.id)).map((el) => [el.id, `${Math.round(el.x)},${Math.round(el.y)}`]));
  };

  // ---- What is shown ----

  function say(words: string, bad = false, tip = '') {
    status.textContent = words;
    status.classList.toggle('bad', bad);
    if (tip) status.dataset.tip = tip; else delete status.dataset.tip;
  }
  function showLines() {
    const count = text.value.split('\n').length;
    if (count !== lineCount) {
      gutter.replaceChildren(...Array.from({ length: count }, (_, i) => { const s = document.createElement('span'); s.textContent = String(i + 1); return s; }));
      lineCount = count;
    }
    gutter.querySelectorAll('span.bad').forEach((s) => s.classList.remove('bad'));
    if (badLine > 0) gutter.children[badLine - 1]?.classList.add('bad');
    gutter.scrollTop = text.scrollTop;
  }
  /** The text set from here, the caret kept where it was when what stands before it did not change. */
  function setText(next: string) {
    if (text.value === next) return;
    const at = text.selectionStart, focused = document.activeElement === text, top = text.scrollTop;
    const keep = next.slice(0, at) === text.value.slice(0, at);
    text.value = next;
    if (focused) text.setSelectionRange(keep ? at : next.length, keep ? at : next.length);
    text.scrollTop = top;
    showLines();
  }
  function showMode() {
    kindBox.value = mode;
    for (const o of kindBox.options) if (isMode(o.value)) o.textContent = `${NAMES[o.value]}${o.value === 'flow' ? '（文 ⇄ 図）' : '（文 → 図）'}${record(o.value) ? ' ●' : ''}`;
    way.textContent = mode === 'flow'
      ? 'フローチャート：文 ⇄ 図。どちらを直しても、もう一方が変わります（位置や色は図のまま）。'
      : `${NAMES[mode]}：文 → 図。図を直しても文は変わりません（文を書き直すと、文のとおりに戻ります）。文から消したものは図からも消えます。`;
    text.placeholder = MERMAID_SAMPLES[mode];
    if (mode === 'flow') delete foot.dataset.oneway; else foot.dataset.oneway = '';
    if (mode !== 'flow') showLeft([]);
  }
  function showLeft(left: readonly Leftover[]) {
    leftBox.hidden = !left.length;
    if (!left.length) { leftBox.replaceChildren(); return; }
    const button = (words: string, tip: string, run: () => void): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = words;
      b.dataset.tip = tip;
      b.addEventListener('click', run);
      return b;
    };
    const head = document.createElement('h4');
    const title = document.createElement('span');
    title.textContent = `文にない要素（${left.length}）`;
    title.dataset.tip = '図にあって、文に書かれていない箱・線です。図には残っています';
    head.append(title, button('すべて図から消す', '一覧の要素を、図からすべて消します（元に戻せます）', () => erase(left)));
    const ul = document.createElement('ul');
    for (const l of left) {
      const li = document.createElement('li');
      li.dataset.name = l.name;
      const name = document.createElement('span');
      name.textContent = l.kind === 'edge' ? `線 ${l.label}` : l.label === l.name ? l.name : `${l.name}（${l.label.replace(/\n/g, ' ')}）`;
      li.append(name, button('文に戻す', 'この要素を文に書き足します', () => restore(l)), button('図から消す', 'この要素を図から消します（元に戻せます）', () => erase([l])));
      ul.append(li);
    }
    leftBox.replaceChildren(head, ul);
  }

  // ---- Keeping the two alike ----

  /** The pane's flowchart side begun from the drawing as it is. */
  function begin() {
    const d = drawing();
    const start = startFlow(d);
    flow = start;
    places = placesNow(d);
    // An empty drawing is laid out as it is written; one that has boxes keeps them where they are.
    auto.checked = !d.flow.nodes.length && !d.flow.groups.length;
    const kind = MODES.find((m) => m !== 'flow' && record(m));
    mode = d.flow.nodes.length || d.flow.groups.length || !kind ? 'flow' : kind;
  }
  /** The text of the mode shown, as the drawing has it. */
  function textOf(m: Mode): string {
    if (m === 'flow') return flow?.text ?? '';
    const r = record(m);
    return typed.get(m) ?? (r ? kindMermaid(r.kind, r.spec)?.text ?? '' : '');
  }
  function show() {
    showMode();
    badLine = 0;
    setText(textOf(mode));
    showLines();
    if (mode === 'flow') look(false);
    else {
      const r = record(mode), lost = r ? kindMermaid(r.kind, r.spec)?.lost ?? [] : [];
      if (r && !typed.has(mode)) given.set(mode, text.value);
      say(lost.length ? `文にできない所があります：${lost.join('、')}` : r ? '図にある中身です' : '');
    }
  }

  const busy = (): boolean => !!editor.action || !!editor.editing || editor.nudging;

  /** One look at both sides (a flowchart): what each changed goes to the other. `arrange`: lay the boxes out again. */
  function look(arrange: boolean) {
    if (!flow) return;
    if (busy()) { pending = true; return; }
    pending = false;
    const before = drawing();
    // A box moved by hand since the last look: its place is the person's from now on.
    if (auto.checked && [...placesNow(before)].some(([id, at]) => { const was = places.get(id); return was !== undefined && was !== at; })) {
      auto.checked = false;
      editor.toast('箱を動かしたので、「書くたびに並べ直す」を切りました');
    }
    const first = !before.flow.nodes.length && !before.flow.groups.length;
    const [x, y] = toScene(state.view, MARGIN, MARGIN).map(Math.round);
    const empty = !state.elements.length;
    const made: string[] = [];
    const r = syncFlow(flow.base, text.value, drawing, (ops) => {
      const done = editor.applyOps(ops);
      if (done.ok) made.push(...done.ids, ...Object.values(done.refs));
      return done.ok ? null : done.error;
    }, { relayout: arrange, arrange: auto.checked, origin: first ? { x, y } : null });
    seen = state.elements;
    if (!r.ok) {
      if (r.why === 'refused' && r.error.startsWith('busy')) { pending = true; return; }
      stuck = state.elements;
      badLine = r.why === 'unreadable' ? r.line : 0;
      showLines();
      say(r.why === 'unreadable' ? `${r.line ? `${r.line} 行目: ` : '読めません: '}${r.error} — 図はそのままです` : `図に反映できません: ${r.error.replace(/^\d+: /, '')}`, true);
      return;
    }
    stuck = null;
    badLine = 0;
    flow = { base: r.base, text: r.text };
    setText(r.text);
    showLines();
    places = placesNow(drawing());
    showLeft(r.leftovers);
    // The first flowchart is shown: whole in an empty drawing; in one that held things, by the least move (the rest is not gone to).
    if (r.applied && first) { if (empty) editor.fitToScene(true); else editor.reveal(made); }
    const told = [
      r.applied && (r.added || r.changed) ? `図に反映しました（追加 ${r.added}・変更 ${r.changed}）` : r.applied && r.arranged ? '並べ直しました' : '',
      r.rewritten ? '図に合わせて文を書き直しました' : r.wrote ? '図の変更を文に書きました' : '',
      r.misplaced.length ? `枠の中身が文と違います：${r.misplaced.join(', ')}（並べ直すとそろいます）` : '',
      r.notes.length ? `読み飛ばした書き方 ${r.notes.length} 件` : '',
    ].filter(Boolean);
    const unwritable = drawing().unwritable;
    if (unwritable) told.push(`文に書けない名前の要素 ${unwritable} 個（図には残ります）`);
    say(told.length ? told.join(' ／ ') : text.value.trim() === '' ? '' : '図と同じです', false, r.notes.map((n) => n.replace(/^mermaid: line (\d+): /, '$1 行目: ')).join('\n'));
    if (r.applied) { editor.updateUi(); editor.requestDraw(); }
  }

  /** A kind's text taken into the drawing: the kind is given again, and changes only what differs. */
  function give() {
    if (mode === 'flow') return;
    if (busy()) { pending = true; return; }
    pending = false;
    typed.set(mode, text.value);
    if (text.value.trim() === '' || given.get(mode) === text.value) { badLine = 0; showLines(); return; }
    const read = parseMermaidKind(text.value);
    if (!read || !read.ok) {
      const error = read ? read.error : `${NAMES[mode]}の文ではありません`;
      badLine = Number(/^line (\d+): /.exec(error)?.[1] ?? 0);
      showLines();
      say(`${badLine ? `${badLine} 行目: ` : '読めません: '}${error.replace(/^line \d+: /, '')} — 図はそのままです`, true);
      return;
    }
    const r = record(mode);
    const [x, y] = toScene(state.view, MARGIN, MARGIN).map(Math.round);
    const empty = !state.elements.length;
    const done = editor.applyOps([{ ...read.op, ...(typeof r?.spec.key === 'string' ? { key: r.spec.key } : {}), ...(!r && empty ? { x, y } : {}) }]);
    seen = state.elements;
    badLine = 0;
    showLines();
    if (!done.ok) {
      if (done.error.startsWith('busy')) { pending = true; return; }
      say(`図に反映できません: ${done.error}`, true);
      return;
    }
    given.set(mode, text.value);
    if (!r) { if (empty) editor.fitToScene(true); else editor.reveal([...done.ids, ...Object.values(done.refs)]); }
    say(`図に反映しました${read.notes.length ? `（読み飛ばした書き方：${read.notes.map((n) => n.replace(/^mermaid: (left out: )?/, '')).join('、')}）` : ''}`);
    showMode();
    editor.updateUi();
    editor.requestDraw();
  }

  /** The text was changed by the person: taken a moment later. A first line that names another kind changes the pane to that kind. */
  function wrote(now = false) {
    clearTimeout(waiting);
    stuck = null;
    const kind = mermaidKindOf(text.value);
    if (kind !== mode && text.value.trim() !== '') {
      mode = kind;
      showMode();
    }
    showLines();
    const run = () => { if (mode === 'flow') look(false); else give(); };
    if (now) run(); else waiting = window.setTimeout(run, WAIT);
  }

  function restore(l: Leftover) {
    if (mode !== 'flow') return;
    setText(writeBack(text.value, drawing(), l));
    wrote(true);
  }
  function erase(left: readonly Leftover[]) {
    const r = editor.applyOps([{ op: 'delete', ids: left.map((l) => l.id) }]);
    if (!r.ok) { say(`消せませんでした: ${r.error}`, true); return; }
    look(false);
  }

  // ---- Opened, closed, another drawing ----

  function open() {
    if (!flow) begin();
    root.hidden = false;
    editor.placeWindows();
    show();
    editor.updateUi();
    text.focus();
  }
  function close() {
    if (root.hidden) return;
    clearTimeout(waiting);
    // What was typed and not yet taken is taken before the pane goes.
    if (mode === 'flow') look(false); else give();
    root.hidden = true;
    canvas.focus();
    editor.updateUi();
  }

  /** After every draw: when the drawing is another than the one last looked at (and nothing is being dragged or typed), the text follows. */
  function tick() {
    if (root.hidden || queued || busy()) return;
    if (!pending && (state.elements === seen || state.elements === stuck)) return;
    queued = true;
    window.setTimeout(() => {
      queued = false;
      if (root.hidden) return;
      if (mode === 'flow') look(false);
      else if (pending) give();
      else { seen = state.elements; showMode(); }
    }, 0);
  }

  /** Another drawing was loaded: what the pane knew is of the old one. */
  function loaded() {
    clearTimeout(waiting);
    flow = null;
    names = new Map();
    typed.clear();
    given.clear();
    seen = null;
    stuck = null;
    pending = false;
    if (root.hidden) return;
    begin();
    show();
  }

  text.addEventListener('input', () => wrote());
  text.addEventListener('scroll', () => { gutter.scrollTop = text.scrollTop; });
  text.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      wrote(true);
    } else if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      // Two spaces in: the text is written with indents.
      e.preventDefault();
      text.setRangeText('  ', text.selectionStart, text.selectionEnd, 'end');
      wrote();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      canvas.focus();
    }
    e.stopPropagation();
  });
  kindBox.addEventListener('change', () => {
    if (!isMode(kindBox.value) || kindBox.value === mode) return;
    clearTimeout(waiting);
    if (mode === 'flow') look(false); else give();
    mode = kindBox.value;
    show();
  });
  // The kind is picked, not dragged by: a press on it does not move the window.
  kindBox.addEventListener('pointerdown', (e) => e.stopPropagation());
  arrangeButton.addEventListener('click', () => { clearTimeout(waiting); look(true); });
  auto.addEventListener('change', () => { if (auto.checked) look(true); });
  root.querySelector('.float-close')?.addEventListener('click', close);

  editor.toggleMermaidPane = () => { if (root.hidden) open(); else close(); };
  editor.mermaidPaneOpen = () => !root.hidden;
  editor.paneTick = tick;
  editor.sceneLoaded = loaded;
}
