// Live sync in the page: the drawing open in the app follows its file. When the file is changed from outside —
// an agent drawing through the MCP server, a sync, a checkout — the change is taken into the drawing as it
// stands (core/liveSync.ts merges element by element): what did not change stays the same object, so nothing
// flickers and the selection and the view stay; what the person has changed and not yet saved stays theirs.
// What came in is one step of the history, lit for a moment, and said in a line. Nothing about watching files
// is here (main/liveWatch.ts), nor about merging (core).
import { SLIDE, carriedMoves, easeOut, mergeLive, movedOnly, placeOf, printOf, printsOf, revealPlan, slideFrame } from '../core/liveSync.ts';
import type { Move, Place } from '../core/liveSync.ts';
import { parse } from '../core/scene.ts';
import { livingKinds } from '../core/kindHeld.ts';
import { outerBounds, unionOuterBounds } from '../core/rotate.ts';
import { toScreen } from '../core/view.ts';
import { wordsOf } from '../core/templates.ts';
import type { Box, DrawElement, View } from '../core/types.ts';
import type { LiveChange } from '../konai-api.ts';
import { $, heldBy } from './editor.ts';
import type { Editor, LiveState } from './editor.ts';

/** What came in stays lit this long (ms), fading; what went leaves its outline this long. */
const LIT_MS = 2500;
const GHOST_MS = 800;
/** More things than this are lit as one frame round them all. */
const LIT_EACH = 50;
/** A change that came while the person was dragging or typing is tried again this often (ms). */
const RETRY_MS = 200;
/** A change that has waited this long (ms) is said to wait; this long, and it can be taken in at a press. */
const WAIT_SAID_MS = 1500;
const WAIT_NOW_MS = 10000;
const LIT_COLOR = '#f59e0b';
/** The view slides to what changed this long (ms); it does not go after a change this soon (ms) after the person touched the app. */
const VIEW_MS = 300;
const FOLLOW_QUIET_MS = 3000;
/** A changed area more than this many screens wide or high: the whole drawing is shown instead. */
const FOLLOW_WIDE = 3;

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
  const live: LiveState = { base: null, baseLook: { paper: '#ffffff', theme: null, direction: null, template: 'null' }, waiting: null, seen: null, lit: null, taken: 0, last: null, conflicts: [], linked: false, autosave: true, saves: 0, saving: false, clock: null, touched: -1e9, waitSaid: false, osReduced: null, motion: null, follow: 'off', viewTo: null };
  const nowButton = $<HTMLButtonElement>('live-now');
  const indicator = $<HTMLButtonElement>('live-indicator'), menu = $('live-menu'), theirsButton = $<HTMLButtonElement>('live-theirs'), autosaveButton = $<HTMLButtonElement>('live-autosave');
  const followButton = $<HTMLButtonElement>('live-follow'), eye = $('live-eye');
  state.live = live;
  /** The steps of the history that came from the file: the drawing's mark before and after each. */
  const fileSteps: { before: string; after: string; agent: boolean }[] = [];
  /** What the file holds, when a save was written while a change from outside waited: the file no longer holds that change, which is still to be merged as it was made (from `live.base`). */
  let writtenOver: { base: Map<string, string>; baseLook: LiveState['baseLook'] } | null = null;
  /** Whether the linking was said already (once a session). */
  let saidLinked = false;
  let noticeTimer: number | undefined;
  let retry: number | undefined;
  /** The view as live sync last set it to show the whole drawing (as JSON); null once the person moved it. */
  let shownWhole: string | null = null;
  /** Where 見る goes: the box of what the last change brought. */
  let lastBox: Box | null = null;

  const busy = (): boolean => !!editor.action || !!editor.editing || heldBy() !== null;

  /**
   * Follow the file of the drawing just opened or saved (`text`: what the file holds), or none. `saved`: the
   * same drawing, just written by the app — what the last change brought stays lit and said.
   */
  function arm(text: string | null, saved = false) {
    // Saved to the file followed already: the watch goes on (the main process knows what it wrote).
    const followed = saved && live.base !== null && !live.waiting?.gone;
    writtenOver = null;
    if (followed && live.waiting && text !== null) {
      const r = parse(text);
      if (r.ok) {
        writtenOver = { base: printsOf(r.elements), baseLook: { paper: r.appState.viewBackgroundColor, theme: r.appState.theme ?? null, direction: r.appState.diagramDirection ?? null, template: JSON.stringify(r.appState.template ?? null) } };
        live.seen = null;
        return;
      }
    }
    live.waiting = null;
    // The file as just opened or saved is what the drawing is in step with (the main process knows its revision).
    live.seen = null;
    if (!saved) {
      live.lit = null;
      live.conflicts = [];
      shownWhole = null;
      hideNotice();
      pointer.hidden = true;
      link(false);
    }
    if (!api) return;
    const r = text !== null && state.filePath ? parse(text) : null;
    if (!r || !r.ok || !state.filePath) {
      live.base = null;
      link(false);
      void api.liveWatch(null, null);
      return;
    }
    live.base = printsOf(r.elements);
    live.baseLook = { paper: r.appState.viewBackgroundColor, theme: r.appState.theme ?? null, direction: r.appState.diagramDirection ?? null, template: JSON.stringify(r.appState.template ?? null) };
    if (!followed) void api.liveWatch(state.filePath, text);
  }

  /** Linked: the file changed outside at least once since the drawing was opened — from then on the person's changes are saved by themselves (unless they turn that off), so that the other side sees them. */
  function link(on: boolean) {
    live.linked = on;
    indicator.hidden = !on;
    menu.hidden = true;
    indicator.setAttribute('aria-expanded', 'false');
    autosaveButton.textContent = live.autosave ? '自動保存を止める' : '自動で保存する';
    indicator.textContent = live.autosave ? '● つながっています' : '● つながっています（自動保存なし）';
    indicator.classList.remove('following');
    followUi();
  }
  /** 追いかける: the menu's switch, and the eye in the mark (in the dot's place — no wider, nothing more is covered) while it is on. */
  function followUi() {
    const may = state.livePrefs.follow, on = may && state.livePrefs.pinned;
    if (followButton.hidden !== !may) followButton.hidden = !may;
    const words = on ? '追いかけるのを止める' : '変更を追いかける';
    if (followButton.textContent !== words) followButton.textContent = words;
    const shown = on && live.linked;
    if (eye.hidden === shown) eye.hidden = !shown;
    if (indicator.classList.contains('following') !== shown) {
      indicator.classList.toggle('following', shown);
      const text = indicator.textContent ?? '';
      indicator.textContent = shown ? text.replace(/^● /, '') : text.startsWith('● ') ? text : `● ${text}`;
    }
    if (shown) { const right = `calc(${16 + indicator.offsetWidth - 30}px + var(--drawer-width))`; if (eye.style.right !== right) eye.style.right = right; }
  }

  function hideNotice() {
    notice.hidden = true;
    clearTimeout(noticeTimer);
  }
  function say(text: string, box: Box | null, stay = false) {
    theirsButton.hidden = !live.conflicts.length;
    words.textContent = text;
    lastBox = box;
    show.hidden = !box;
    notice.hidden = false;
    clearTimeout(noticeTimer);
    if (!stay) noticeTimer = window.setTimeout(hideNotice, 4000);
  }

  // (In sight: on the canvas beside an open drawer, not behind it — visibleSize.)
  /** Whether any of `box` is in sight. */
  function inSight(box: Box, view: View = state.view): boolean {
    const [x0, y0] = toScreen(view, box.x, box.y), [x1, y1] = toScreen(view, box.x + box.width, box.y + box.height);
    return x1 > 0 && y1 > 0 && x0 < editor.visibleSize().width && y0 < editor.visibleSize().height;
  }
  /** Whether all of `box` is in sight. */
  function allInSight(box: Box, view: View = state.view): boolean {
    const [x0, y0] = toScreen(view, box.x, box.y), [x1, y1] = toScreen(view, box.x + box.width, box.y + box.height);
    return x0 >= 0 && y0 >= 0 && x1 <= editor.visibleSize().width && y1 <= editor.visibleSize().height;
  }
  /** The view with `box` in its middle, at the zoom there is (zoomed out only when it would not fit). */
  function viewOn(box: Box): View {
    const { width: w, height: h } = editor.visibleSize();
    const zoom = Math.min(state.view.zoom, Math.max(0.1, Math.min((w - 160) / Math.max(1, box.width), (h - 200) / Math.max(1, box.height))));
    return { zoom, scrollX: w / 2 / zoom - (box.x + box.width / 2), scrollY: h / 2 / zoom - (box.y + box.height / 2) };
  }
  /** A pointer at the edge of the view toward `box` (what changed out of sight). */
  function pointTo(box: Box) {
    const { width: w, height: h } = editor.visibleSize();
    const [cx, cy] = toScreen(state.view, box.x + box.width / 2, box.y + box.height / 2);
    const x = Math.min(w - 150, Math.max(12, cx - 70)), y = Math.min(h - 48, Math.max(64, cy - 16));
    pointer.style.left = `${x}px`;
    pointer.style.top = `${y}px`;
    pointer.textContent = `${cy < 0 ? '↑' : cy > h ? '↓' : cx < 0 ? '←' : '→'} ここが変わりました`;
    pointer.hidden = false;
  }
  /** 見る, and the pointer: the view goes to `box` — sliding there as it does after a change (at once with less motion). */
  function goTo(box: Box | null) {
    if (!box) return;
    pointer.hidden = true;
    stopView();
    const from = state.view, to = viewOn(box);
    if (lessMotion() || (to.zoom === from.zoom && to.scrollX === from.scrollX && to.scrollY === from.scrollY)) {
      state.view = to;
      editor.updateUi();
    } else {
      viewMove = { from, to, at: now() };
      live.viewTo = to;
    }
    editor.requestDraw();
  }

  // ---- the view after a change: on the whole drawing, on what changed (追いかける), or left alone ----
  /** The view on its way to where a change is (it slides there before the change is shown). */
  let viewMove: { from: View; to: View; at: number } | null = null;
  /** The view as far as it has slid by now; called at the start of every draw. */
  function stepView() {
    const v = viewMove;
    if (!v) return;
    const p = (now() - v.at) / VIEW_MS;
    if (p >= 1) {
      viewMove = null;
      live.viewTo = null;
      state.view = v.to;
      editor.updateUi();
      return;
    }
    const e = easeOut(p), w = editor.canvas.clientWidth, h = editor.canvas.clientHeight;
    // The middle of the view and the zoom go across; the scroll follows from them.
    const mid = (view: View): [number, number] => [w / 2 / view.zoom - view.scrollX, h / 2 / view.zoom - view.scrollY];
    const [ax, ay] = mid(v.from), [bx, by] = mid(v.to);
    const zoom = v.from.zoom + (v.to.zoom - v.from.zoom) * e;
    state.view = { zoom, scrollX: w / 2 / zoom - (ax + (bx - ax) * e), scrollY: h / 2 / zoom - (ay + (by - ay) * e) };
    requestAnimationFrame(() => editor.requestDraw());
  }
  /** The person took the view (or the app) in hand: it stays where it has come to. */
  function stopView() {
    if (!viewMove) return;
    stepView();
    viewMove = null;
    live.viewTo = null;
    editor.updateUi();
  }
  /**
   * Where the view goes with a change (`box`: what changed): kept on the whole drawing while the person only
   * watches, to what changed while 追いかける is on, else nowhere — then a pointer shows the way to what is out
   * of sight. Returns how long the view takes to get there (ms): the change is shown after that.
   */
  function follow(box: Box | null, wasEmpty: boolean): number {
    stepView();
    const from = state.view;
    const watching = shownWhole !== null && (viewMove !== null || JSON.stringify(editor.ownView()) === shownWhole);
    viewMove = null;
    live.viewTo = null;
    const may = state.livePrefs.follow;
    live.follow = !may ? 'off' : state.livePrefs.pinned ? 'pinned' : wasEmpty || watching ? 'watching' : 'off';
    let to: View | null = null;
    if (live.follow === 'watching') {
      if (editor.fitToScene(!wasEmpty)) to = state.view;
      // (A view lent to show a chosen thing beside a panel is not the person's move: navigator.ts.)
      shownWhole = JSON.stringify(editor.ownView());
    } else {
      shownWhole = null;
      if (live.follow === 'pinned' && box) {
        const { width: w, height: h } = editor.visibleSize();
        // Not right after the person touched the app (they are looking at something); not when it is all in sight.
        const quiet = performance.now() - live.touched < FOLLOW_QUIET_MS;
        if (wasEmpty) { if (editor.fitToScene(false)) to = state.view; }
        else if (!quiet && !allInSight(box)) {
          // Changes all over a big drawing: the whole of it rather than a view from far away on a part.
          if (box.width * from.zoom > FOLLOW_WIDE * w || box.height * from.zoom > FOLLOW_WIDE * h) { if (editor.fitToScene(false)) to = state.view; }
          else to = viewOn(box);
        }
      }
    }
    state.view = from;
    if (!to || (to.zoom === from.zoom && to.scrollX === from.scrollX && to.scrollY === from.scrollY)) {
      if (box && !inSight(box)) pointTo(box);
      return 0;
    }
    if (lessMotion()) {
      state.view = to;
      editor.updateUi();
      return 0;
    }
    viewMove = { from, to, at: now() };
    live.viewTo = to;
    return VIEW_MS;
  }

  // ---- how a change is shown: a show over the drawing, never in it ----
  // The drawing holds the change whole from the moment it is taken in; for a moment it is only *drawn* as far as
  // the show has come. Any touch of the person ends the show at once; so does the next change.
  /** When each added element begins to appear (ms from the show's start). */
  let appearAt = new Map<string, number>();
  let appearEach = 0;
  /** What merely moved and is sliding to its place, and how long the slide takes (ms; 0: none). The slide comes first, then what was added appears. */
  let moves: Move[] = [];
  let slideMs = 0;
  /** Frames of the show that took too long, one after another (real time): after three the show is given up. */
  let slowFrames = 0, lastFrame = 0;
  const lessMotion = (): boolean => (state.livePrefs.motion === 'off' ? true : state.livePrefs.motion === 'on' ? false : live.osReduced ?? window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  function endShow() {
    if (!live.motion) return;
    live.motion = null;
    appearAt = new Map();
    moves = [];
    slideMs = 0;
    editor.requestDraw();
  }
  /** Where each sliding element is shown just now (nothing when no slide is under way). */
  function midSlide(): Map<string, Place> {
    const out = new Map<string, Place>();
    const m = live.motion;
    if (!m || !moves.length) return out;
    const t = Math.max(0, now() - m.at);
    if (t >= slideMs) return out;
    const e = easeOut(t / slideMs), mix = (a: number, b: number) => a + (b - a) * e;
    for (const v of moves) out.set(v.id, { x: mix(v.from.x, v.to.x), y: mix(v.from.y, v.to.y), width: mix(v.from.width, v.to.width), height: mix(v.from.height, v.to.height) });
    return out;
  }
  /**
   * The show of a change just taken in: what merely moved slides to its place, then what was added appears in
   * turn. `brisk`: the person was at work a moment ago — half as long. What was still sliding from the change
   * before goes on from where it is shown.
   */
  function startShow(added: readonly DrawElement[], moved: readonly Move[], brisk: boolean, after = 0) {
    const under = midSlide();
    endShow();
    if (lessMotion() || !state.livePrefs.reveal) return;
    const pace = brisk ? 0.5 : 1;
    let going: Move[] = [];
    // More than a slide can carry (a big drawing laid out again): they stand in their places at once.
    if (moved.length <= SLIDE.most) {
      going = moved.map((v) => { const from = under.get(v.id); return from ? { ...v, from } : v; });
      const named = new Set(going.map((v) => v.id));
      for (const el of state.elements) { const from = under.get(el.id); if (from && !named.has(el.id)) going.push({ id: el.id, from, to: placeOf(el) }); }
      // What is out of sight at both ends has nothing to show; nor has what is as good as there.
      const view = viewMove?.to ?? state.view;
      going = going.filter((v) => (inSight(v.from, view) || inSight(v.to, view)) && (Math.hypot(v.to.x - v.from.x, v.to.y - v.from.y) >= 1 || Math.abs(v.to.width - v.from.width) + Math.abs(v.to.height - v.from.height) >= 1));
    }
    if (!going.length && !added.length) return;
    const plan = revealPlan(added, state.elements, state.diagramDirection);
    moves = going;
    slideMs = going.length ? SLIDE.ms * pace : 0;
    appearAt = new Map([...plan.at].map(([id, t]) => [id, slideMs + t * pace]));
    appearEach = plan.each * pace;
    live.motion = { at: now() + after, total: slideMs + plan.total * pace, appearing: added.length, moving: going.length };
    slowFrames = 0;
    lastFrame = 0;
  }
  /** How far an added element has appeared: 0 not yet, 1 there. */
  const appeared = (id: string, t: number): number => {
    const from = appearAt.get(id);
    return from === undefined ? 1 : Math.max(0, Math.min(1, (t - from) / appearEach));
  };
  function presentLive(elements: readonly DrawElement[]): readonly DrawElement[] {
    stepView();
    followUi();
    const m = live.motion;
    if (!m) return elements;
    // (Before its time — the view is still on its way — the show stands at its beginning.)
    const t = Math.max(0, now() - m.at);
    if (t >= m.total) { endShow(); return elements; }
    // A machine that cannot keep up gives the show up rather than stutter (not looked at under the tests' clock).
    if (live.clock === null) {
      const real = performance.now();
      slowFrames = lastFrame && real - lastFrame > 30 ? slowFrames + 1 : 0;
      lastFrame = real;
      if (slowFrames >= 3) { endShow(); return elements; }
    }
    const placed = moves.length && t < slideMs ? slideFrame(elements, moves, t / slideMs) : elements;
    requestAnimationFrame(() => editor.requestDraw());
    if (!appearAt.size) return placed;
    const out: DrawElement[] = [];
    for (const el of placed) {
      const a = appeared(el.id, t);
      if (a <= 0) continue;
      out.push(a < 1 ? { ...el, opacity: el.opacity * a } : el);
    }
    return out;
  }
  for (const type of ['pointerdown', 'keydown', 'wheel'] as const) window.addEventListener(type, () => { live.touched = performance.now(); endShow(); stopView(); }, true);

  /** The time live sync goes by: the tests' clock when they set one (`live.clock`), else the real one. */
  const now = (): number => live.clock ?? performance.now();
  /** Since when a change waits (by `now`); null: none waits. */
  let waitingSince: number | null = null;
  function endWait() {
    waitingSince = null;
    live.waitSaid = false;
    nowButton.hidden = true;
    if (retry !== undefined) { clearInterval(retry); retry = undefined; }
    if (live.linked) link(true);
  }
  /** Looked at while a change waits: taken in as soon as the person lets go; said when it has waited a while. */
  function waitOn() {
    const c = live.waiting;
    if (!c) { endWait(); return; }
    if (!busy()) {
      live.waiting = null;
      void take(c);
      return;
    }
    const waitedFor = now() - (waitingSince ?? now());
    if (waitedFor >= WAIT_SAID_MS && !live.waitSaid) {
      live.waitSaid = true;
      // Said below, nowhere near what the person is typing; nothing takes the focus.
      say(`${c.by === 'agent' ? 'AI の' : 'ファイルの'}変更が待っています（操作を終えると取り込みます）`, null, true);
      if (live.linked) indicator.textContent = `${indicator.textContent ?? ''}（待ち）`;
    }
    // A long wait (a long text being typed): it can be taken in at a press — the text typed so far is kept.
    if (waitedFor >= WAIT_NOW_MS && live.waitSaid && !editor.action) nowButton.hidden = false;
  }
  function takeNow() {
    if (!live.waiting || editor.action) return;
    if (editor.editing) editor.finishEditing();
    editor.cancelTableColors();
    waitOn();
  }

  /** The file changed outside: take the change into the drawing — now, or when the person lets go. */
  async function take(change: LiveChange): Promise<void> {
    if (!state.filePath || !live.base) return;
    // A newer change than the one that waits: it was made to the file as it is now, not to the one before the save.
    if (live.waiting && writtenOver) {
      live.base = writtenOver.base;
      live.baseLook = writtenOver.baseLook;
      writtenOver = null;
    }
    if (change.gone) {
      live.waiting = null;
      live.base = null;
      link(false);
      say('ファイルが見つかりません。ファイルとのつながりを切りました（図はこのまま残ります）', null, true);
      return;
    }
    if (busy()) {
      // The person is dragging or typing: the newest change waits (an older one waiting is overtaken by it).
      if (!live.waiting) waitingSince = now();
      live.waiting = change;
      if (retry === undefined) retry = window.setInterval(waitOn, RETRY_MS);
      return;
    }
    // A change that had to wait comes in at once, without show: the person goes on with what they were doing.
    const waited = waitingSince !== null;
    // (One still waiting is older than this one: overtaken.)
    live.waiting = null;
    endWait();
    const started = performance.now();
    const r = parse(change.text);
    if (!r.ok) return;
    const before = state.elements;
    const m = mergeLive(live.base, before, r.elements);
    const look = { paper: r.appState.viewBackgroundColor, theme: r.appState.theme ?? null, direction: r.appState.diagramDirection ?? null, template: JSON.stringify(r.appState.template ?? null) };
    // The paper, the theme and the direction: the file's, where the person left them as they were.
    const paperTo = state.background === live.baseLook.paper ? look.paper : state.background;
    const themeTo = state.theme === live.baseLook.theme ? look.theme : state.theme;
    const directionTo = state.diagramDirection === live.baseLook.direction ? r.appState.diagramDirection ?? null : state.diagramDirection;
    // What it says of itself as a template: the file's, when that is what changed there. (Gone from it — an older
    // konai-draw wrote the file, and knows nothing of it —: what is here stays.)
    if (r.appState.template && look.template !== live.baseLook.template) state.template = r.appState.template;
    const lookChanged = paperTo !== state.background || themeTo !== state.theme;
    const over = writtenOver;
    writtenOver = null;
    const their = printsOf(r.elements);
    live.base = over ? over.base : their;
    live.baseLook = over ? over.baseLook : look;
    // From here the drawing is in step with this revision of the file (kept with the autosave: main/reopen.ts).
    live.seen = over ? null : change.revision;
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
    // (A diagram of one's own that the file does not know stays one while something of it stands.)
    const theirs = r.appState.kinds ?? [];
    state.kinds = [...theirs, ...livingKinds(m.elements, state.kinds).filter((k) => !theirs.some((o) => o.key === k.key))];
    editor.setElements(m.elements);
    editor.commit();
    const agent = change.by === 'agent';
    fileSteps.push({ before: mark, after: markOf(state.elements), agent });
    if (fileSteps.length > 200) fileSteps.shift();
    state.revision++;
    // Saved when the drawing is the file's again; not when the person's own changes are still in it. (A save being
    // written meanwhile holds none of this: it counts as a change.)
    state.edits++;
    state.dirty = over !== null || m.conflicts.length > 0 || state.elements.length !== r.elements.length || state.elements.some((el) => their.get(el.id) !== printOf(el));
    // What merely stands elsewhere (a diagram laid out again moves every box) is not a change to point at: it is
    // neither lit nor counted — unless moving is all that happened.
    const places = movedOnly(before, state.elements, m.changed);
    const quiet = new Set([...places.moved.map((v) => v.id), ...places.still]);
    const reworked = m.changed.filter((id) => !quiet.has(id));
    const came = new Set([...m.added, ...reworked]);
    const movedIds = new Set(places.moved.map((v) => v.id));
    // What was reworked and stands elsewhere too is carried there as its new self (lit and counted as reworked all the same).
    const carried = carriedMoves(before, state.elements, reworked);
    const box = unionOuterBounds(state.elements.filter((el) => (came.size ? came.has(el.id) : movedIds.has(el.id))));
    pointer.hidden = true;
    // The view first (to what changed, or kept on the whole drawing), then the change: an eye cannot follow both.
    const viewMs = follow(box, wasEmpty);
    live.lit = { ids: came, ghosts, at: now() + viewMs };
    // What merely moved slides to its place and what was added appears in turn — unless the change had to wait for the person (it then comes in at once).
    const addedIds = new Set(m.added);
    if (waited) endShow();
    else startShow(state.elements.filter((el) => addedIds.has(el.id)), [...places.moved, ...carried], performance.now() - live.touched < 2000, viewMs);
    live.conflicts = m.conflicts;
    live.taken++;
    // Texts written elsewhere were measured by guess: measured again in their fonts, as on opening.
    void editor.refitText(state.elements.filter((el) => came.has(el.id)));
    const counted = [m.added.length ? `${m.added.length} 個を足し` : '', reworked.length ? `${reworked.length} 個を直し` : '', m.removed.length ? `${m.removed.length} 個を消し` : ''].filter(Boolean);
    const parts = counted.length || !places.moved.length ? counted : [`${places.moved.length} 個を動かし`];
    // Who changed it: an agent through the MCP server (it notes what it writes), or something else.
    const took = parts.length ? `${parts.join('、')}ました` : lookChanged ? '見た目を変えました' : '';
    const who = agent ? 'AI が ' : 'ファイルが更新されました：';
    theirsButton.textContent = agent ? 'AI の変更にする' : 'ファイルの変更にする';
    const kept = m.conflicts.length ? `${agent ? 'AI の' : 'ファイルの'}変更${took ? 'のうち' : ''} ${m.conflicts.length} 個は、あなたが直した要素だったので取り込んでいません` : '';
    if (kept) say(took ? `${who}${took}。${kept}` : kept, unionOuterBounds(m.conflicts.map((c) => c.mine ?? c.theirs).filter((el): el is DrawElement => !!el)), true);
    else if (took) say(`${who}${took}`, box);
    // (A change too small to see — a box a pixel aside — is taken in and not spoken of.)
    else hideNotice();
    if (!live.linked) {
      link(true);
      if (!saidLinked && live.autosave) editor.toast('この図はファイルとつながりました：ファイルの変更を取り込み、あなたの変更も自動で保存します（右上の印から止められます）');
      saidLinked = true;
    }
    live.last = { added: m.added.length, changed: reworked.length, moved: places.moved.length, removed: m.removed.length, conflicts: m.conflicts.length, waited, ms: Math.round((performance.now() - started) * 10) / 10 };
    editor.afterChange();
    editor.requestDraw();
  }

  /** What the last change brought, lit over the drawing; called at the end of every draw. */
  function drawLive(ctx: CanvasRenderingContext2D) {
    const lit = live.lit;
    if (!lit) return;
    const age = Math.max(0, now() - lit.at);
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
    // What has not appeared yet is not lit yet; each is lit from the moment it appears.
    const t = live.motion ? Math.max(0, now() - live.motion.at) : Infinity;
    const shown = state.elements.filter((el) => lit.ids.has(el.id) && appeared(el.id, t) > 0);
    if (shown.length > LIT_EACH) {
      const all = unionOuterBounds(shown);
      if (all) frame(all, fade, false);
    } else {
      // What is still sliding is lit where it is shown just now.
      const sliding = midSlide();
      for (const el of shown) { const at = sliding.get(el.id); frame(outerBounds(at ? { ...el, ...at } as DrawElement : el), fade * appeared(el.id, t), false); }
    }
    if (age < GHOST_MS) for (const g of lit.ghosts) frame(g, 1 - age / GHOST_MS, true);
    ctx.restore();
    // Fading: drawn again until it is gone.
    requestAnimationFrame(() => editor.requestDraw());
  }

  /** Before the drawing is written to its file: what the file holds that the app has not seen is taken in first. */
  async function settle(): Promise<void> {
    if (!api || !state.filePath || !live.base) return;
    const change = live.waiting ?? await api.liveCheck();
    // (Another drawing opened meanwhile: the change is not its file's.)
    if (change && change.file !== state.filePath) return;
    live.waiting = null;
    if (change) await take(change);
  }

  // A step of the history that came from the file says so when it is undone or done again.
  const undo = editor.undo, redo = editor.redo;
  const stepSaid = (was: string, now: string): void => {
    const undone = fileSteps.find((s) => s.before === now && s.after === was), redone = fileSteps.find((s) => s.before === was && s.after === now);
    if (undone) editor.toast(undone.agent ? 'AI の変更を取り消しました' : 'ファイルからの変更を取り消しました');
    else if (redone) editor.toast(redone.agent ? 'AI の変更をやり直しました' : 'ファイルからの変更をやり直しました');
  };
  editor.undo = () => { const was = markOf(state.elements), could = history.canUndo(); undo(); if (could) stepSaid(was, markOf(state.elements)); };
  editor.redo = () => { const was = markOf(state.elements), could = history.canRedo(); redo(); if (could) stepSaid(was, markOf(state.elements)); };

  /** What both sides changed in the last change, given to the file's side after all (one step; it can be undone). */
  function takeTheirs() {
    if (!live.conflicts.length || busy()) return;
    const gone = new Set(live.conflicts.filter((c) => !c.theirs).map((c) => c.id));
    const theirs = new Map(live.conflicts.filter((c) => c.theirs).map((c) => [c.id, c.theirs]));
    const next = state.elements.filter((el) => !gone.has(el.id)).map((el) => theirs.get(el.id) ?? el);
    // What the person had taken away and the file changed comes back as the file has it.
    for (const c of live.conflicts) if (!c.mine && c.theirs) next.push(c.theirs);
    live.conflicts = [];
    editor.setElements(next);
    editor.commit();
    hideNotice();
    editor.afterChange();
  }

  /** The selected elements' names as an agent writes them — key (else id), with their words — on the clipboard: to paste into a request. */
  function copyNames() {
    const names = editor.selected().map((el) => { const w = wordsOf(el).split('\n')[0].slice(0, 30); return `${el.key ?? el.id}${w ? `（${w}）` : ''}`; });
    if (!names.length) return;
    void navigator.clipboard.writeText(names.join(', ')).then(() => editor.toast(`AI に渡す名前をコピーしました：${names.join(', ').slice(0, 80)}`), () => editor.toast('コピーできませんでした'));
  }

  // While linked: the person's changes are written to the file a moment after they stop (so the other side sees
  // them), and the app's line of the state file says what is selected. Looked at a few times a second.
  let quiet = 0, told = '';
  window.setInterval(() => {
    if (api && state.filePath && live.base) {
      const selected = editor.selected().slice(0, 20).map((el) => el.key ?? el.id);
      const now = JSON.stringify([state.filePath, selected, state.dirty]);
      if (now !== told) { told = now; void api.liveState({ selected, dirty: state.dirty }); }
    } else told = '';
    if (!live.linked || !live.autosave || !state.filePath || !state.dirty || busy() || live.saving) { quiet = 0; return; }
    if (++quiet < 3) return;
    quiet = 0;
    live.saving = true;
    void editor.saveFile(false, true).then((saved) => { if (saved) live.saves++; }).finally(() => { live.saving = false; });
  }, 350);

  indicator.addEventListener('click', () => { menu.hidden = !menu.hidden; indicator.setAttribute('aria-expanded', String(!menu.hidden)); });
  autosaveButton.addEventListener('click', () => { live.autosave = !live.autosave; link(true); });
  followButton.addEventListener('click', () => {
    // 追いかける: on until the person turns it off — moving the view does not end it. Kept for the next time.
    state.livePrefs = { ...state.livePrefs, pinned: !state.livePrefs.pinned };
    shownWhole = null;
    editor.savePrefs();
    link(true);
    editor.toast(state.livePrefs.pinned ? '変更を追いかけます（視点を動かしても、次の変更でまた追いかけます）' : '追いかけるのを止めました');
  });
  $('live-cut').addEventListener('click', () => { live.base = null; link(false); void api?.liveWatch(null, null); editor.toast('ファイルとのつながりを切りました（保存し直すと、またつながります）'); });
  theirsButton.addEventListener('click', takeTheirs);
  nowButton.addEventListener('click', takeNow);
  show.addEventListener('click', () => { goTo(lastBox); hideNotice(); });
  pointer.addEventListener('click', () => goTo(lastBox));
  $('live-close').addEventListener('click', hideNotice);
  api?.onLiveChange((change) => { if (change.file === state.filePath) void take(change); });

  editor.copyNames = copyNames;
  editor.liveArm = arm;
  editor.liveTake = take;
  editor.liveSettle = settle;
  editor.drawLive = drawLive;
  editor.presentLive = presentLive;
}
