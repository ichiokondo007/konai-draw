// Live sync in the page: the drawing open in the app follows its file. When the file is changed from outside —
// an agent drawing through the MCP server, a sync, a checkout — the change is taken into the drawing as it
// stands (core/liveSync.ts merges element by element): what did not change stays the same object, so nothing
// flickers and the selection and the view stay; what the person has changed and not yet saved stays theirs.
// What came in is one step of the history, lit for a moment, and said in a line. Nothing about watching files
// is here (main/liveWatch.ts), nor about merging (core).
import { mergeLive, printOf, printsOf } from '../core/liveSync.ts';
import type { LiveConflict } from '../core/liveSync.ts';
import { parse } from '../core/scene.ts';
import { outerBounds, unionOuterBounds } from '../core/rotate.ts';
import { toScreen } from '../core/view.ts';
import type { Box, DrawElement } from '../core/types.ts';
import type { LiveChange } from '../konai-api.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';

/** What came in stays lit this long (ms), fading; what went leaves its outline this long. */
const LIT_MS = 2500;
const GHOST_MS = 800;
/** More things than this are lit as one frame round them all. */
const LIT_EACH = 50;
/** A change that came while the person was dragging or typing is tried again this often (ms). */
const RETRY_MS = 200;
const LIT_COLOR = '#f59e0b';

/** The state of live sync, for the page's other parts and for the tests. */
export interface LiveState {
  /** The file's elements when the drawing and the file last agreed, as prints by id; null: no file is followed. */
  base: Map<string, string> | null;
  /** The file's paper, theme and direction at that time. */
  baseLook: { paper: string; theme: string | null; direction: string | null };
  /** A change that waits until the person lets go. */
  waiting: LiveChange | null;
  /** What the last change brought: ids lit, the boxes of what went, when. */
  lit: { ids: Set<string>; ghosts: Box[]; at: number } | null;
  /** How many changes were taken in, and the last one's counts. */
  taken: number;
  last: { added: number; changed: number; removed: number; conflicts: number; ms: number } | null;
  /** What both sides changed in the last change (left as the person has it). */
  conflicts: LiveConflict[];
}

/** A short mark of a drawing as far as people meant it: for knowing a step of the history again. */
function markOf(elements: readonly DrawElement[]): string {
  let h = 2166136261;
  for (const el of elements) {
    const p = printOf(el);
    for (let i = 0; i < p.length; i++) h = Math.imul(h ^ p.charCodeAt(i), 16777619);
  }
  return `${elements.length}:${h >>> 0}`;
}

export function installLiveSync(editor: Editor): void {
  const { state, api, images, history } = editor;
  const notice = $('live-notice'), words = $('live-words'), show = $<HTMLButtonElement>('live-show'), pointer = $<HTMLButtonElement>('live-pointer');
  const live: LiveState = { base: null, baseLook: { paper: '#ffffff', theme: null, direction: null }, waiting: null, lit: null, taken: 0, last: null, conflicts: [] };
  state.live = live;
  /** The steps of the history that came from the file: the drawing's mark before and after each. */
  const fileSteps: { before: string; after: string }[] = [];
  let noticeTimer: number | undefined;
  let retry: number | undefined;
  /** The view as live sync last set it to show the whole drawing (as JSON); null once the person moved it. */
  let shownWhole: string | null = null;
  /** Where 見る goes: the box of what the last change brought. */
  let lastBox: Box | null = null;

  const busy = (): boolean => !!editor.action || !!editor.editing || document.getElementById('table-colors')?.hidden === false;

  /** Follow the file of the drawing just opened or saved (`text`: what the file holds), or none. */
  function arm(text: string | null) {
    live.waiting = null;
    live.lit = null;
    live.conflicts = [];
    shownWhole = null;
    hideNotice();
    pointer.hidden = true;
    if (!api) return;
    const r = text !== null && state.filePath ? parse(text) : null;
    if (!r || !r.ok || !state.filePath) {
      live.base = null;
      void api.liveWatch(null, null);
      return;
    }
    live.base = printsOf(r.elements);
    live.baseLook = { paper: r.appState.viewBackgroundColor, theme: r.appState.theme ?? null, direction: r.appState.diagramDirection ?? null };
    void api.liveWatch(state.filePath, text);
  }

  function hideNotice() {
    notice.hidden = true;
    clearTimeout(noticeTimer);
  }
  function say(text: string, box: Box | null, stay = false) {
    words.textContent = text;
    lastBox = box;
    show.hidden = !box;
    notice.hidden = false;
    clearTimeout(noticeTimer);
    if (!stay) noticeTimer = window.setTimeout(hideNotice, 4000);
  }

  /** Whether any of `box` is in sight. */
  function inSight(box: Box): boolean {
    const [x0, y0] = toScreen(state.view, box.x, box.y), [x1, y1] = toScreen(state.view, box.x + box.width, box.y + box.height);
    return x1 > 0 && y1 > 0 && x0 < editor.canvas.clientWidth && y0 < editor.canvas.clientHeight;
  }
  /** A pointer at the edge of the view toward `box` (what changed out of sight). */
  function pointTo(box: Box) {
    const w = editor.canvas.clientWidth, h = editor.canvas.clientHeight;
    const [cx, cy] = toScreen(state.view, box.x + box.width / 2, box.y + box.height / 2);
    const x = Math.min(w - 150, Math.max(12, cx - 70)), y = Math.min(h - 48, Math.max(64, cy - 16));
    pointer.style.left = `${x}px`;
    pointer.style.top = `${y}px`;
    pointer.textContent = `${cy < 0 ? '↑' : cy > h ? '↓' : cx < 0 ? '←' : '→'} ここが変わりました`;
    pointer.hidden = false;
  }
  function goTo(box: Box | null) {
    if (!box) return;
    pointer.hidden = true;
    const w = editor.canvas.clientWidth, h = editor.canvas.clientHeight;
    // Into the middle of the view, at the zoom there is (zoomed out only when it would not fit).
    const zoom = Math.min(state.view.zoom, Math.max(0.1, Math.min((w - 160) / Math.max(1, box.width), (h - 200) / Math.max(1, box.height))));
    state.view = { zoom, scrollX: w / 2 / zoom - (box.x + box.width / 2), scrollY: h / 2 / zoom - (box.y + box.height / 2) };
    editor.updateUi();
    editor.requestDraw();
  }

  /** The file changed outside: take the change into the drawing — now, or when the person lets go. */
  async function take(change: LiveChange): Promise<void> {
    if (!state.filePath || !live.base) return;
    if (change.gone) {
      live.base = null;
      say('ファイルが見つかりません。ファイルとのつながりを切りました（図はこのまま残ります）', null, true);
      return;
    }
    if (busy()) {
      // The person is dragging or typing: the newest change waits (an older one waiting is overtaken by it).
      live.waiting = change;
      if (retry === undefined) retry = window.setInterval(() => { if (!busy() && live.waiting) { const c = live.waiting; live.waiting = null; void take(c); } if (!live.waiting) { clearInterval(retry); retry = undefined; } }, RETRY_MS);
      return;
    }
    const started = performance.now();
    const r = parse(change.text);
    if (!r.ok) return;
    const before = state.elements;
    const m = mergeLive(live.base, before, r.elements);
    const look = { paper: r.appState.viewBackgroundColor, theme: r.appState.theme ?? null, direction: r.appState.diagramDirection ?? null };
    // The paper, the theme and the direction: the file's, where the person left them as they were.
    const paperTo = state.background === live.baseLook.paper ? look.paper : state.background;
    const themeTo = state.theme === live.baseLook.theme ? look.theme : state.theme;
    const directionTo = state.diagramDirection === live.baseLook.direction ? r.appState.diagramDirection ?? null : state.diagramDirection;
    const lookChanged = paperTo !== state.background || themeTo !== state.theme;
    live.base = printsOf(r.elements);
    live.baseLook = look;
    const nothing = !m.added.length && !m.changed.length && !m.removed.length;
    if (nothing && !lookChanged && !m.conflicts.length) {
      // Nothing to show (the file was written again as it was, or with what the person already has).
      if (r.appState.kinds) state.kinds = r.appState.kinds;
      return;
    }
    const wasEmpty = before.length === 0;
    const ghosts = before.filter((el) => m.removed.includes(el.id)).map((el) => outerBounds(el));
    const mark = markOf(before);
    for (const [id, entry] of Object.entries(r.files)) images.add(id, entry);
    state.background = paperTo;
    state.theme = themeTo;
    state.diagramDirection = directionTo;
    state.kinds = r.appState.kinds ?? [];
    editor.setElements(m.elements);
    editor.commit();
    fileSteps.push({ before: mark, after: markOf(state.elements) });
    if (fileSteps.length > 200) fileSteps.shift();
    state.revision++;
    // Saved when the drawing is the file's again; not when the person's own changes are still in it.
    const their = live.base;
    state.dirty = m.conflicts.length > 0 || state.elements.length !== r.elements.length || state.elements.some((el) => their.get(el.id) !== printOf(el));
    const came = new Set([...m.added, ...m.changed]);
    live.lit = { ids: came, ghosts, at: performance.now() };
    live.conflicts = m.conflicts;
    live.taken++;
    // Texts written elsewhere were measured by guess: measured again in their fonts, as on opening.
    void editor.refitText(state.elements.filter((el) => came.has(el.id)));
    const box = unionOuterBounds(state.elements.filter((el) => came.has(el.id)));
    pointer.hidden = true;
    // An empty drawing's first elements are brought into view. While the person has not moved the view since — they
    // are watching it being drawn — it goes on showing the whole drawing; once they have, it is left alone.
    const watching = shownWhole !== null && JSON.stringify(state.view) === shownWhole;
    if (wasEmpty || watching) {
      editor.fitToScene(!wasEmpty);
      shownWhole = JSON.stringify(state.view);
    } else {
      shownWhole = null;
      if (box && !inSight(box)) pointTo(box);
    }
    const parts = [m.added.length ? `${m.added.length} 個を足し` : '', m.changed.length ? `${m.changed.length} 個を直し` : '', m.removed.length ? `${m.removed.length} 個を消し` : ''].filter(Boolean);
    const what = parts.length ? `${parts.join('、')}ました` : '見た目が変わりました';
    if (m.conflicts.length) say(`ファイルが更新されました：${what}。うち ${m.conflicts.length} 個は、あなたが直した要素だったので取り込んでいません`, unionOuterBounds(m.conflicts.map((c) => c.mine ?? c.theirs).filter((el): el is DrawElement => !!el)), true);
    else say(`ファイルが更新されました：${what}`, box);
    live.last = { added: m.added.length, changed: m.changed.length, removed: m.removed.length, conflicts: m.conflicts.length, ms: Math.round((performance.now() - started) * 10) / 10 };
    editor.afterChange();
    editor.requestDraw();
  }

  /** What the last change brought, lit over the drawing; called at the end of every draw. */
  function drawLive(ctx: CanvasRenderingContext2D) {
    const lit = live.lit;
    if (!lit) return;
    const age = performance.now() - lit.at;
    if (age > LIT_MS) { live.lit = null; return; }
    const dpr = window.devicePixelRatio || 1, scale = state.view.zoom * dpr;
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, state.view.scrollX * scale, state.view.scrollY * scale);
    const frame = (b: Box, alpha: number, dashed: boolean) => {
      const pad = 6 / state.view.zoom;
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = LIT_COLOR;
      ctx.lineWidth = 3 / state.view.zoom;
      ctx.setLineDash(dashed ? [6 / state.view.zoom, 5 / state.view.zoom] : []);
      ctx.beginPath();
      ctx.roundRect(b.x - pad, b.y - pad, b.width + pad * 2, b.height + pad * 2, 8 / state.view.zoom);
      ctx.stroke();
      if (!dashed) {
        ctx.globalAlpha = alpha * 0.12;
        ctx.fillStyle = LIT_COLOR;
        ctx.fill();
      }
    };
    const fade = Math.max(0, 1 - age / LIT_MS);
    const shown = state.elements.filter((el) => lit.ids.has(el.id));
    if (shown.length > LIT_EACH) {
      const all = unionOuterBounds(shown);
      if (all) frame(all, fade, false);
    } else for (const el of shown) frame(outerBounds(el), fade, false);
    if (age < GHOST_MS) for (const g of lit.ghosts) frame(g, 1 - age / GHOST_MS, true);
    ctx.restore();
    // Fading: drawn again until it is gone.
    requestAnimationFrame(() => editor.requestDraw());
  }

  /** Before the drawing is written to its file: what the file holds that the app has not seen is taken in first. */
  async function settle(): Promise<void> {
    if (!api || !state.filePath || !live.base) return;
    const change = live.waiting ?? await api.liveCheck();
    live.waiting = null;
    if (change) await take(change);
  }

  // A step of the history that came from the file says so when it is undone or done again.
  const undo = editor.undo, redo = editor.redo;
  const stepSaid = (was: string, now: string): void => {
    if (fileSteps.some((s) => s.before === now && s.after === was)) editor.toast('ファイルからの変更を取り消しました');
    else if (fileSteps.some((s) => s.before === was && s.after === now)) editor.toast('ファイルからの変更をやり直しました');
  };
  editor.undo = () => { const was = markOf(state.elements), could = history.canUndo(); undo(); if (could) stepSaid(was, markOf(state.elements)); };
  editor.redo = () => { const was = markOf(state.elements), could = history.canRedo(); redo(); if (could) stepSaid(was, markOf(state.elements)); };

  show.addEventListener('click', () => { goTo(lastBox); hideNotice(); });
  pointer.addEventListener('click', () => goTo(lastBox));
  $('live-close').addEventListener('click', hideNotice);
  api?.onLiveChange((change) => { if (change.file === state.filePath) void take(change); });

  editor.liveArm = arm;
  editor.liveTake = take;
  editor.liveSettle = settle;
  editor.drawLive = drawLive;
}
