// The Mermaid editor: a window with a diagram's text at the left and the diagram at the right, drawn as the canvas
// draws it, a moment after each key. From the … menu for a new diagram; by a double click on one, or its right-click
// menu, to change it. The text is what the element keeps (core/mermaidElement.ts); nothing of it reaches the drawing
// before 置く / 更新, which is one undo step. A text that was changed is never let go of unasked.
// See docs/superpowers/specs/2026-12-31-mermaid-rebuild-design.md §5.
import rough from 'roughjs';
import { MAX_MERMAID_TEXT } from '../core/mermaid.ts';
import { MERMAID_KINDS, createMermaidElement, createUndrawnMermaid, mermaidSet, withMermaidCode } from '../core/mermaidElement.ts';
import type { MermaidKind } from '../core/mermaidElement.ts';
import { loadMermaid, renderMermaid } from '../core/mermaidEngine.ts';
import type { MermaidDrawn, MermaidFailure } from '../core/mermaidEngine.ts';
import { unreadableWords } from '../core/mermaidNotes.ts';
import { newMermaid, newWords } from '../core/mermaidLook.ts';
import { partsOrWhy } from '../core/mermaidParts.ts';
import type { MermaidParts } from '../core/mermaidParts.ts';
import { MERMAID_NAMES, MERMAID_SAMPLES, isMermaidSample, mermaidKindOf } from '../core/mermaidSamples.ts';
import { draftElement } from '../core/mermaidDraft.ts';
import type { MermaidDraft } from '../core/mermaidDraft.ts';
import { fitView } from '../core/navigation.ts';
import { createTextHistory } from '../core/textHistory.ts';
import type { TextHistory, TextState } from '../core/textHistory.ts';
import type { MermaidElement, View } from '../core/types.ts';
import { allThemes, themeNamed } from '../core/theme.ts';
import { MIN_ZOOM, pan, toScene, zoomAt } from '../core/view.ts';
import { inkOn } from '../core/warnings.ts';
import { drawMermaid } from '../render/mermaid.ts';
import { $, context2d } from './editor.ts';
import type { Editor } from './editor.ts';

/** The text is drawn this long after the last key (ms); a long one, that takes longer to draw, waits longer: typing is not held up. */
const WAIT = 150, WAIT_MOST = 1000, WAIT_PER_DRAWING = 4;
/** How faint the last diagram that could be drawn is while the text cannot be. */
const STALE = 0.35;
const ZOOM_BY = 1.25, PAN_BY = 40;
/** The preview shows a diagram whole, however long: smaller than the canvas goes, if it must. */
const LEAST_FIT = 0.001;
const INSETS = { top: 16, right: 16, bottom: 16, left: 16 };

/** An element without its text and its box: what its diagram is drawn with. */
type Look = Partial<MermaidElement> & Pick<MermaidElement, 'seed' | 'opacity'>;
function lookOf(el: MermaidElement): Look {
  const { id: _i, x: _x, y: _y, width: _w, height: _h, code: _c, kind: _k, naturalWidth: _nw, naturalHeight: _nh, ...look } = el;
  return look;
}
/** What the text as it is now comes to: drawn, or why not; null: not looked at yet. */
type Result = MermaidDrawn | MermaidFailure | { ok: false; code: 'empty' } | null;

export function installMermaidEditor(editor: Editor): void {
  const { state, canvas, api } = editor;
  const root = $('mermaid-editor'), backdrop = $('mermaid-editor-backdrop');
  const title = $('mermaid-editor-title'), status = $('mermaid-editor-status'), gutter = $('mermaid-editor-lines'), does = $('mermaid-editor-does');
  const text = $<HTMLTextAreaElement>('mermaid-editor-text');
  const kindBox = $<HTMLSelectElement>('mermaid-editor-kind');
  const run = $<HTMLButtonElement>('mermaid-editor-run'), resetButton = $('mermaid-editor-reset');
  const undoButton = $<HTMLButtonElement>('mermaid-editor-undo'), redoButton = $<HTMLButtonElement>('mermaid-editor-redo');
  const preview = $<HTMLCanvasElement>('mermaid-editor-preview');
  const ctx = context2d(preview), rc = rough.canvas(preview);

  /** The diagram that is changed; null: a new one. */
  let id: string | null = null;
  /** The text as the window was opened with it (as the text box has it). */
  let opened = '';
  /** The look of the diagram shown: the element's, or the one a new element will have. */
  let look: Look = { seed: 1, strokeColor: '#1e1e1e', opacity: 100 };
  let steps: TextHistory = createTextHistory({ text: '', start: 0, end: 0 });
  /** The window was put away for the app's window to close, and is there again should that stay. */
  let away = false;

  let result: Result = null;
  /** The last diagram that could be drawn. */
  let shown: { drawn: MermaidDrawn; parts: MermaidParts & { ok: true } } | null = null;
  /** Counts the changes of the text: what was begun for an older one is not shown. */
  let turn = 0;
  let timer: number | undefined;
  /** The text was changed and not looked at yet; how long the last look took (ms). */
  let pending = false, took = 0;
  let submitting = false;

  /** The preview's view; `fitted`: it shows the whole diagram, whatever that becomes. */
  let view: View = { zoom: 1, scrollX: 0, scrollY: 0 }, fitted = true;

  const isOpen = () => !root.hidden;
  const element = (): MermaidElement | null => state.elements.find((el): el is MermaidElement => el.id === id && el.type === 'mermaid') ?? null;
  /** Somebody wrote something that would be lost (a sample as it came, or nothing at all, is nobody's). */
  const written = (): boolean => text.value !== opened && text.value.trim() !== '' && !isMermaidSample(text.value);

  // ---- What is shown ----

  function say(words: string, bad = false) {
    status.textContent = words;
    status.classList.toggle('bad', bad);
  }
  /** The line numbers, `bad` marked. */
  function showLines(bad = 0) {
    const count = text.value.split('\n').length;
    const numbers = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i).join('\n');
    if (bad < 1 || bad > count) gutter.textContent = numbers(1, count);
    else {
      const mark = document.createElement('span');
      mark.className = 'bad';
      mark.textContent = String(bad);
      gutter.replaceChildren(bad > 1 ? `${numbers(1, bad - 1)}\n` : '', mark, bad < count ? `\n${numbers(bad + 1, count)}` : '');
    }
    gutter.scrollTop = text.scrollTop;
  }
  /** The kind the text says it is (none of those that are drawn: the list's own word for that). */
  function showKind(kind: MermaidKind | null) {
    kindBox.value = kind ?? '';
  }
  /** Why the text cannot be drawn: Mermaid's reason in its own words. */
  function reasonOf(r: MermaidFailure): string {
    if (r.code !== 'unsupported' && text.value.length > MAX_MERMAID_TEXT) return `文が長すぎます（${text.value.length.toLocaleString()} 字。${MAX_MERMAID_TEXT.toLocaleString()} 字まで）`;
    return unreadableWords(r);
  }
  function showResult() {
    const line = result && !result.ok && result.code !== 'empty' ? result.line ?? 0 : 0;
    showLines(line);
    showKind(result?.ok ? result.kind : mermaidKindOf(text.value));
    if (!result || result.ok) say('');
    else if (result.code === 'empty') say('Mermaid の文を書いてください');
    else say(reasonOf(result), true);
    run.disabled = !result?.ok;
  }

  /** The view that shows all of the diagram. */
  const wholeView = (): View | undefined => (shown ? fitView({ x: 0, y: 0, width: shown.drawn.width, height: shown.drawn.height }, { width: preview.clientWidth, height: preview.clientHeight }, INSETS, undefined, LEAST_FIT)?.view : undefined);
  /** The preview, drawn as the canvas draws the element: on the drawing's paper, in its colour. */
  function draw() {
    if (!isOpen()) return;
    const width = preview.clientWidth, height = preview.clientHeight, dpr = window.devicePixelRatio || 1;
    if (!width || !height) return;
    if (preview.width !== Math.round(width * dpr) || preview.height !== Math.round(height * dpr)) {
      preview.width = Math.round(width * dpr);
      preview.height = Math.round(height * dpr);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = state.background;
    ctx.fillRect(0, 0, preview.width, preview.height);
    if (!shown) return;
    if (fitted) view = wholeView() ?? view;
    resetButton.textContent = `${Math.round(view.zoom * 100)}%`;
    const scale = view.zoom * dpr;
    ctx.setTransform(scale, 0, 0, scale, view.scrollX * scale, view.scrollY * scale);
    ctx.globalAlpha = (look.opacity / 100) * (result?.ok ? 1 : STALE);
    const { parts } = shown;
    drawMermaid(ctx, rc, elementShown(shown.drawn), { get: () => parts }, state.background);
    ctx.globalAlpha = 1;
  }
  const elementShown = (drawn: MermaidDrawn): MermaidElement => ({ ...createMermaidElement(text.value, drawn, 0, 0), ...look });

  /**
   * The text looked at as it is now: drawn, or why it cannot be. False when it cannot — or when it was changed
   * meanwhile (what it was is then not shown: the look at what it is now comes).
   */
  async function check(): Promise<boolean> {
    clearTimeout(timer);
    const mine = ++turn, code = text.value;
    let failed: MermaidFailure | null = null;
    try {
      await loadMermaid([code]);
    } catch (e) {
      failed = { ok: false, code: 'not-loaded', reason: `Mermaid could not be loaded: ${e instanceof Error ? e.message : String(e)}` };
    }
    if (mine !== turn || !isOpen()) return false;
    const from = performance.now();
    const read = code.trim() === '' ? { ok: false as const, code: 'empty' as const } : failed ?? renderMermaid(code, mermaidSet(look));
    const parts = read.ok ? partsOrWhy(read, { seed: look.seed }) : null, next = parts && !parts.ok ? parts : read;
    if (next.ok && parts?.ok) {
      shown = { drawn: next, parts };
      // Its words' letters may still be on their way: drawn once more when they are here.
      void editor.loadTextFonts([elementShown(next)], { get: () => parts, whenLoaded: () => Promise.resolve(), clear: () => undefined }).then(() => { if (shown?.parts === parts) draw(); });
    } else if (!next.ok && next.code === 'empty') shown = null;
    result = next;
    pending = false;
    showResult();
    draw();
    took = performance.now() - from;
    return next.ok;
  }

  /** The buttons of the text's own history: only where there is a step to go to. (One that goes grey under the focus gives it to the text.) */
  function showSteps() {
    const at = document.activeElement;
    undoButton.disabled = !steps.canUndo();
    redoButton.disabled = !steps.canRedo();
    if ((at === undoButton && undoButton.disabled) || (at === redoButton && redoButton.disabled)) text.focus();
  }
  /** What is written is kept with the drawing's work, for an app that dies (editor.ts). */
  function keep() {
    editor.setMermaidDraft(written() ? { ...(id === null ? {} : { element: id }), text: text.value, from: opened } : null);
  }
  /** The text was changed (`kind`: how): kept as a step, and looked at a moment later. */
  function changed(kind: string) {
    steps.record({ text: text.value, start: text.selectionStart, end: text.selectionEnd }, kind, performance.now());
    showSteps();
    later();
  }
  function later() {
    keep();
    turn++;
    pending = true;
    // (The numbers at once; the marked line stays marked until the text is looked at.)
    showLines(result && !result.ok && result.code !== 'empty' ? result.line ?? 0 : 0);
    clearTimeout(timer);
    timer = window.setTimeout(() => { void check(); }, Math.min(WAIT_MOST, Math.max(WAIT, took * WAIT_PER_DRAWING)));
  }
  /** A step of the text's own history, back or on. */
  function step(to: TextState | null) {
    if (!to) return;
    text.value = to.text;
    text.setSelectionRange(to.start, to.end);
    showSteps();
    later();
  }

  // ---- Opened and closed ----

  function open(which: string | null) {
    if (editor.action || isOpen() || editor.asking()) return;
    if (editor.editing) editor.finishEditing();
    editor.endNudge();
    begin(which);
  }
  /** `draft`: with the text that was being written there. */
  function begin(which: string | null, draft: MermaidDraft | null = null) {
    id = which;
    const el = element();
    if (which !== null && !el) return;
    away = false;
    const theme = themeNamed(allThemes(state.ownThemes), state.theme);
    look = el ? lookOf(el) : lookOf(newMermaid(createUndrawnMermaid('', 0, 0, Math.random, newWords(theme)), theme, (c) => inkOn(state.background, c), state.currentStyle.strokeColor));
    text.value = el ? el.code : MERMAID_SAMPLES.flowchart;
    if (draft) text.value = draft.from;
    opened = text.value;
    if (draft) text.value = draft.text;
    text.setSelectionRange(0, 0);
    text.scrollTop = text.scrollLeft = 0;
    steps = createTextHistory({ text: text.value, start: 0, end: 0 });
    result = null;
    shown = null;
    fitted = true;
    took = 0;
    pending = true;
    submitting = false;
    show();
    keep();
    showSteps();
    showResult();
    draw();
    void check();
    text.focus();
  }
  function show() {
    title.textContent = id === null ? 'Mermaid 図' : 'Mermaid を編集';
    run.textContent = id === null ? 'キャンバスに置く' : '更新';
    does.textContent = id === null ? '置く' : '更新';
    root.hidden = false;
    backdrop.hidden = false;
    window.addEventListener('keydown', outsideKey, true);
    editor.updateUi();
  }
  /** (What was written is no longer kept beside the drawing: it goes into it in the same go, or is given up — `giveUp`.) */
  function close() {
    if (!isOpen()) return;
    editor.setMermaidDraft(null);
    clearTimeout(timer);
    turn++;
    root.hidden = true;
    backdrop.hidden = true;
    window.removeEventListener('keydown', outsideKey, true);
    canvas.focus();
    editor.updateUi();
  }

  /** The person is asked whether what they wrote may go. While the question is there the window takes nothing. */
  async function mayGo(what: 'close' | 'kind'): Promise<boolean> {
    if (!api || !written()) return true;
    const focused = document.activeElement;
    root.inert = true;
    try {
      return await editor.ask(() => api.confirmMermaid(what));
    } finally {
      root.inert = false;
      if (focused instanceof HTMLElement && root.contains(focused)) focused.focus();
    }
  }
  function giveUp() {
    close();
    editor.dropMermaidDraft();
  }
  async function leave() {
    if (!isOpen() || editor.asking()) return;
    if (await mayGo('close')) giveUp();
  }

  // ---- Into the drawing ----

  /** The text put into the drawing, as one undo step: `drawn` null, as it is though it cannot be drawn. */
  function put(drawn: MermaidDrawn | null) {
    const el = element(), code = text.value;
    let next: MermaidElement;
    if (el) {
      next = withMermaidCode(el, code, drawn);
      editor.setElements(state.elements.map((e) => (e.id === next.id ? next : e)));
    } else {
      const made = { ...(drawn ? createMermaidElement(code, drawn, 0, 0) : createUndrawnMermaid(code, 0, 0)), ...look };
      const [cx, cy] = toScene(state.view, ...editor.screenCenter());
      next = { ...made, x: Math.round(cx - made.width / 2), y: Math.round(cy - made.height / 2) };
      editor.setElements([...state.elements, next]);
      editor.setTool('selection');
    }
    editor.select([next.id]);
    editor.commit();
    void editor.refitText([next]);
    return next.id;
  }
  async function submit() {
    if (submitting || !isOpen()) return;
    submitting = true;
    try {
      if (pending && !(await check())) return;
      if (!result?.ok) return;
      const made = id === null, drawn = result, same = !made && text.value === opened && element() !== null;
      close();
      if (same) return;
      const placed = put(drawn);
      // (One changed may have grown, but stays where the person is looking.)
      if (made) editor.reveal([placed]);
    } finally {
      submitting = false;
    }
  }

  // ---- Keys and buttons ----

  /** A key of the IME (the word being made is changed, taken or dropped by it): not the window's. */
  const ofIme = (e: KeyboardEvent): boolean => e.isComposing || e.keyCode === 229;

  /** A key with the focus outside the window does nothing to the drawing behind it: Escape closes, Tab comes back in. */
  function outsideKey(e: KeyboardEvent) {
    if (e.target instanceof Node && root.contains(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    if (editor.asking() || ofIme(e)) return;
    if (e.key === 'Escape') void leave();
    else if (e.key === 'Tab') text.focus();
  }
  root.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (ofIme(e)) return;
    const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (e.key === 'Escape') {
      e.preventDefault();
      void leave();
    } else if (e.key === 'Enter' && mod) {
      e.preventDefault();
      if (!e.repeat) void submit();
    } else if (e.key === 'Tab') {
      // Round and round in the window.
      const stops = [...root.querySelectorAll<HTMLElement>('button:not(:disabled), select, textarea, canvas')];
      const at = document.activeElement, end = e.shiftKey ? stops[0] : stops.at(-1);
      if (at !== end) return;
      e.preventDefault();
      (e.shiftKey ? stops.at(-1) : stops[0])?.focus();
    } else if (mod && !e.altKey && (key === 'z' || key === 'y')) {
      // (The text's, wherever the focus is: left to the browser, it would take the focus to the text.)
      e.preventDefault();
      step(key === 'y' || e.shiftKey ? steps.redo() : steps.undo());
    } else if (e.target !== text && mod && key === 'a') {
      // (The browser would select the whole page, and Tab would go on from there.)
      e.preventDefault();
    } else if (e.target === preview && !mod && !e.altKey) previewKey(e);
  });
  // (Undo and redo asked for in another way than by the keys above.)
  text.addEventListener('beforeinput', (e) => {
    if (e.inputType !== 'historyUndo' && e.inputType !== 'historyRedo') return;
    e.preventDefault();
    step(e.inputType === 'historyUndo' ? steps.undo() : steps.redo());
  });
  // A word the IME is still making is not looked at, nor a step: it is once it is taken.
  text.addEventListener('input', (e) => { if (!(e instanceof InputEvent && e.isComposing)) changed(e instanceof InputEvent ? e.inputType : ''); });
  text.addEventListener('compositionend', () => changed('composition'));
  text.addEventListener('scroll', () => { gutter.scrollTop = text.scrollTop; });

  kindBox.replaceChildren(...MERMAID_KINDS.map((k) => new Option(MERMAID_NAMES[k], k)), new Option('（ほか）', ''));
  // (Said of a text of another kind; not one to choose.)
  Object.assign(kindBox.options[MERMAID_KINDS.length], { hidden: true, disabled: true });
  kindBox.addEventListener('change', async () => {
    const kind = MERMAID_KINDS.find((k) => k === kindBox.value);
    if (!kind || editor.asking()) return;
    if (!(await mayGo('kind'))) {
      showKind(result?.ok ? result.kind : mermaidKindOf(text.value));
      return;
    }
    text.value = MERMAID_SAMPLES[kind];
    text.setSelectionRange(0, 0);
    text.scrollTop = text.scrollLeft = 0;
    fitted = true;
    changed('sample');
    void check();
  });
  undoButton.addEventListener('click', () => { step(steps.undo()); text.focus(); });
  redoButton.addEventListener('click', () => { step(steps.redo()); text.focus(); });
  run.addEventListener('click', () => { void submit(); });
  for (const button of ['mermaid-editor-close', 'mermaid-editor-cancel']) $(button).addEventListener('click', () => { void leave(); });
  backdrop.addEventListener('pointerdown', (e) => { e.preventDefault(); void leave(); });

  // ---- The preview's view ----

  function zoomBy(by: number, at: readonly [number, number] = [preview.clientWidth / 2, preview.clientHeight / 2]) {
    if (!shown) return;
    fitted = false;
    // (Not under the canvas's least zoom, but for a diagram that is only seen whole there.)
    view = zoomAt(view, view.zoom * by, at[0], at[1], Math.min(MIN_ZOOM, wholeView()?.zoom ?? MIN_ZOOM));
    draw();
  }
  function panBy(dx: number, dy: number) {
    if (!shown) return;
    fitted = false;
    view = pan(view, dx, dy);
    draw();
  }
  function fit() {
    fitted = true;
    draw();
  }
  function previewKey(e: KeyboardEvent) {
    const by: Partial<Record<string, () => void>> = {
      ArrowLeft: () => panBy(PAN_BY, 0), ArrowRight: () => panBy(-PAN_BY, 0), ArrowUp: () => panBy(0, PAN_BY), ArrowDown: () => panBy(0, -PAN_BY),
      '+': () => zoomBy(ZOOM_BY), '-': () => zoomBy(1 / ZOOM_BY), 0: fit,
    };
    const act = by[e.key];
    if (!act) return;
    e.preventDefault();
    act();
  }
  $('mermaid-editor-in').addEventListener('click', () => zoomBy(ZOOM_BY));
  $('mermaid-editor-out').addEventListener('click', () => zoomBy(1 / ZOOM_BY));
  resetButton.addEventListener('click', fit);
  preview.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = preview.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) zoomBy(Math.exp(-e.deltaY * 0.0015), [e.clientX - r.left, e.clientY - r.top]);
    else panBy(-(e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX), e.shiftKey && e.deltaX === 0 ? 0 : -e.deltaY);
  }, { passive: false });
  let grabbed = { x: 0, y: 0 };
  preview.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    preview.setPointerCapture(e.pointerId);
    grabbed = { x: e.clientX, y: e.clientY };
  });
  preview.addEventListener('pointermove', (e) => {
    if (!preview.hasPointerCapture(e.pointerId)) return;
    panBy(e.clientX - grabbed.x, e.clientY - grabbed.y);
    grabbed = { x: e.clientX, y: e.clientY };
  });
  new ResizeObserver(draw).observe(preview);

  editor.openMermaidEditor = open;
  editor.mermaidEditorHolds = () => {
    if (!isOpen()) return false;
    say('メニューは、このエディタを閉じてから使えます');
    return true;
  };
  editor.leaveMermaidEditor = async () => {
    if (!isOpen()) return true;
    if (!(await mayGo('close'))) return false;
    giveUp();
    away = true;
    return true;
  };
  editor.resumeMermaidEditor = () => {
    if (!away) return;
    away = false;
    if (isOpen()) return;
    show();
    keep();
    void check();
    text.focus();
  };
  editor.reopenMermaidEditor = (draft) => begin(draftElement(draft, state.elements), draft);
  editor.forgetMermaidEditor = () => {
    close();
    away = false;
  };
  editor.keepMermaidText = () => {
    if (!isOpen() || !written()) return;
    const r = renderMermaid(text.value, mermaidSet(look));
    id = put(r.ok ? r : null);
    opened = text.value;
    keep();
    // (Should the window stay — the end of the session was called off — the writing goes on, on that diagram.)
    show();
  };
}
