// Finding one's way on the canvas: the 全体を表示 button (and Shift+1), and the small map at the bottom right.
// Both only change the view, the way zooming does; no element, selection or undo step. All the arithmetic is
// in core/navigation.ts; this file is the buttons, the map's canvas and its pointer, so the screen can be
// rebuilt without touching it.
import { unionDrawnBounds } from '../core/fill.ts';
import {
  FIT_INSETS, besideView, boxInSight, centredView, draggedView, fitView, frameOnMap, freeAcross, fromMap, mapBox, mapShapes, mapTransform, revealView, sceneBounds, toMap, viewBox,
} from '../core/navigation.ts';
import type { Across, Cover, MapTransform } from '../core/navigation.ts';
import type { Box, DrawElement, Size, View } from '../core/types.ts';
import { MIN_ZOOM } from '../core/view.ts';
import { $, context2d } from './editor.ts';
import type { Editor } from './editor.ts';

/** The map's size on the screen. */
const MAP_SIZE: Size = { width: 240, height: 160 };
/** The view's frame is drawn at least this big, and can be taken hold of a little outside it. */
const FRAME_MIN = 6, FRAME_GRIP = 3;
/** The room kept between a thing put on the canvas and the panels beside it. */
const PLACE_GAP = 12;
/** The least the panels have to leave, across: for the whole drawing, and for a thing chosen. With less, a panel lies over it. */
const FIT_LEAST = 192, CHOSEN_LEAST = 80;
/**
 * How long after the last press a chosen thing under a panel is brought beside it, ms: longer than a double click
 * takes, so its second press is still on the thing the first was on.
 */
const REVEAL_WAIT = 500;

export function installNavigator(editor: Editor): void {
  const { state, canvas } = editor;
  const fitButton = $<HTMLButtonElement>('fit-view');
  const topbar = document.getElementById('topbar'), stylePanel = document.getElementById('style-panel');
  const rightPanels = ['chat', 'library'].map((id) => document.getElementById(id));
  const panel = $('minimap');
  const openButton = $<HTMLButtonElement>('minimap-open');
  const map = $<HTMLCanvasElement>('minimap-canvas');
  const emptyNote = $('minimap-empty');
  const mapCtx = context2d(map);
  /** The elements as drawn on the map, kept between draws: only the frame changes while the view moves. */
  const ground = document.createElement('canvas');
  const groundCtx = context2d(ground);

  /** The view changed, the way every zoom and pan says it. */
  function setView(view: View) {
    state.view = view;
    editor.updateUi();
    editor.scheduleAutosave();
    editor.requestDraw();
  }

  // ---------- the whole drawing ----------

  /** The box round what is drawn (its shapes and fills), worked out once per drawing: the map's. */
  let drawnOf: readonly DrawElement[] | null = null, drawn: Box | null = null;
  function drawnBox(): Box | null {
    if (drawnOf !== state.elements) {
      drawnOf = state.elements;
      drawn = unionDrawnBounds(state.elements);
    }
    return drawn;
  }

  /** The whole window: the canvas lies under the toolbar and the panels. */
  const windowSize = (): Size => ({ width: window.innerWidth, height: window.innerHeight });

  /**
   * What lies over the canvas now, measured where it is: the toolbar at the top (as high as it is in this
   * window), and at the right the panel that reaches furthest in — the AI chat, the library. (A
   * drawer that is open but not laid out yet, at the start, is counted by its usual width: `visibleSize`.)
   */
  function covered(): Cover {
    const { width } = windowSize();
    const bar = topbar?.getBoundingClientRect().bottom ?? 0;
    let free = Math.min(width, editor.visibleSize().width);
    for (const panel of rightPanels) {
      if (!panel || panel.hidden) continue;
      const r = panel.getBoundingClientRect();
      if (r.width > 0 && Number.isFinite(r.left)) free = Math.min(free, Math.max(0, r.left));
    }
    return { top: Number.isFinite(bar) && bar > 0 ? Math.ceil(bar) : 0, right: Math.max(0, width - Math.floor(free)), bottom: 0, left: 0 };
  }

  /**
   * The panels over the canvas as they stand, the one to give up first at the end: an open drawer, the style
   * panel, the palette and the 効果線 window in their usual places (one that was moved is where the person wants it).
   */
  function panelsOver(): Box[] {
    const { width, height } = windowSize(), { right } = covered();
    const boxes: Box[] = right > 0 ? [{ x: width - right, y: 0, width: right, height }] : [];
    for (const [id, moved] of [['style-panel', false], ['palette', !!state.windowPositions.palette], ['effects', !!state.windowPositions.effects]] as const) {
      const el = document.getElementById(id);
      if (!el || el.hidden || moved) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0) boxes.push({ x: r.left, y: r.top, width: r.width, height: r.height });
    }
    return boxes;
  }
  const freePart = (panels: readonly Box[], least: number): Across => freeAcross(windowSize().width, panels.map((p): Across => [p.x, p.x + p.width]), least);

  // ---------- a chosen thing under a panel ----------

  /** What is chosen and the panels as they were last seen; a change of these, and nothing else, may move the view. */
  let sightOf = '';
  let due = false, pressed = false, adding = false;
  /** The view as it was when the move became due (at the press that chose, when there was one): another by then, the person moved it, and it stays. */
  let dueView: View | null = null, pressView: View | null = null;
  let waiting: ReturnType<typeof setTimeout> | undefined;
  const wait = () => {
    clearTimeout(waiting);
    waiting = setTimeout(bringBeside, REVEAL_WAIT);
  };

  /** Called at every draw: when something was chosen, or a panel came or went, the chosen is looked at once things are still. */
  function watchChosen() {
    const before = pressView ?? state.view;
    pressView = null;
    const some = state.selectedIds.size > 0;
    const now = some ? `${[...state.selectedIds].join()}|${panelsOver().map((p) => [p.x, p.width].map(Math.round).join()).join(';')}|${window.innerWidth}` : '';
    if (now === sightOf) return;
    const first = !sightOf || !some;
    sightOf = now;
    // (More chosen with Shift: the choosing goes on, and the view stays.)
    due = some && (first || !adding);
    dueView = before;
    if (due) wait();
  }

  /** What is chosen, out from under the panels — not while the pointer or an arrow key is down or something is typed: after that; not at all once the person moved the view. */
  function bringBeside() {
    if (!due) return;
    if (state.view !== dueView) {
      due = false;
      return;
    }
    if (pressed || editor.action || editor.editing || editor.nudging) {
      wait();
      return;
    }
    due = false;
    const panels = panelsOver();
    const to = besideView(sceneBounds(editor.selected(), editor.measure), state.view, panels, freePart(panels, CHOSEN_LEAST));
    if (!to || to === state.view) return;
    editor.lendView(to);
    editor.updateUi();
    editor.requestDraw();
  }
  window.addEventListener('pointerdown', (e) => {
    pressed = true;
    pressView = state.view;
    adding = e.shiftKey;
    if (due) wait();
  }, true);
  const letGo = () => {
    pressed = false;
    if (due) wait();
  };
  for (const type of ['pointerup', 'pointercancel'] as const) window.addEventListener(type, letGo, true);
  // (The window's own only: a part of the page losing the focus is no letting go.)
  window.addEventListener('blur', letGo);
  window.addEventListener('keydown', (e) => {
    // (Shift held for choosing more repeats its keydown: no key of its own.)
    if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) adding = false;
  }, true);
  window.addEventListener('keyup', () => { if (due) wait(); }, true);

  /**
   * Show the whole drawing (labels and arrowheads too): as big as fits, never over 100 %, beside what lies over
   * the canvas (the toolbar, an open drawer, the style panel and the windows beside it). With `onlyIfOutside`,
   * only when some of it cannot be seen — off the canvas, under the toolbar, behind an open panel; a drawing that is merely near an edge stays where it is. False when nothing was changed.
   */
  function fitToScene(onlyIfOutside = false): boolean {
    if (editor.action) return false;
    if (editor.editing) editor.finishEditing();
    const box = sceneBounds(state.elements, editor.measure);
    const size = windowSize(), free = freePart(panelsOver(), FIT_LEAST);
    const cover = { ...covered(), left: free[0], right: size.width - free[1] };
    if (!box || (onlyIfOutside && boxInSight(box, state.view, size, cover))) return false;
    const fit = fitView(box, size, FIT_INSETS, cover);
    if (!fit) return false;
    setView(fit.view);
    if (!fit.fits) editor.toast(`図が大きいため、全体は表示できません（${Math.round(MIN_ZOOM * 100)}% が下限です）`);
    return true;
  }

  /**
   * Show what was added to a drawing that held things already (`ids`: its elements), by the least move: nothing
   * when all of it can be seen; else the view goes, at its zoom, only as far as shows it; zoomed out only when it
   * is too big for that. The rest of the drawing is not gone to. False when nothing was changed.
   */
  function reveal(ids: readonly string[]): boolean {
    if (editor.action) return false;
    const which = new Set(ids);
    const to = revealView(sceneBounds(state.elements.filter((el) => which.has(el.id)), editor.measure), state.view, windowSize(), covered());
    if (!to || to.view === state.view) return false;
    setView(to.view);
    if (!to.fits) editor.toast(`図が大きいため、全体は表示できません（${Math.round(MIN_ZOOM * 100)}% が下限です）`);
    return true;
  }

  /**
   * Where a thing `width` wide (screen px) put on the canvas has its middle, left to right: the middle of what
   * nothing lies over — right of the style panel (which opens at the left once the thing is selected) when it
   * fits there, else the middle of all that is left of an open panel.
   */
  function freeMiddle(width: number): number {
    const right = windowSize().width - covered().right;
    const css = stylePanel ? getComputedStyle(stylePanel) : null;
    const left = css ? (parseFloat(css.left) || 0) + (parseFloat(css.width) || 0) : 0;
    const beside = left > 0 && left < right && width <= right - left - 2 * PLACE_GAP;
    return beside ? (left + right) / 2 : right / 2;
  }

  fitButton.addEventListener('click', () => {
    fitToScene();
  });

  // ---------- the map ----------

  /** A drag of the view's frame: the view and the map's transform as they were at the press, which the map keeps until release. */
  let drag: { pointer: number; x: number; y: number; view: View; transform: MapTransform } | null = null;
  /** What the last draw showed: for the pointer, and for the tests. */
  let shown: { transform: MapTransform; frame: Box; area: Box } | null = null;
  let groundOf: { elements: readonly DrawElement[]; key: string } | null = null;
  let draws = 0, groundDraws = 0;

  const color = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const isShown = (): boolean => state.minimapOpen && getComputedStyle(panel).display !== 'none';

  /** The elements, simply, on the ground canvas. */
  function drawGround(t: MapTransform, dpr: number) {
    groundDraws += 1;
    groundCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    groundCtx.fillStyle = state.background;
    groundCtx.fillRect(0, 0, MAP_SIZE.width, MAP_SIZE.height);
    groundCtx.strokeStyle = color('--muted');
    groundCtx.lineWidth = 1;
    groundCtx.lineJoin = 'round';
    groundCtx.beginPath();
    for (const shape of mapShapes(state.elements)) {
      if (shape.kind === 'line') {
        shape.points.forEach(([x, y], i) => {
          const [mx, my] = toMap(t, x, y);
          if (i === 0) groundCtx.moveTo(mx, my);
          else groundCtx.lineTo(mx, my);
        });
        continue;
      }
      const [x, y] = toMap(t, shape.box.x, shape.box.y);
      // Never thinner than a px, so a small thing far away is still a dot.
      const w = Math.max(1, shape.box.width * t.scale), h = Math.max(1, shape.box.height * t.scale);
      if (shape.kind === 'ellipse') {
        groundCtx.moveTo(x + w, y + h / 2);
        groundCtx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      } else if (shape.kind === 'diamond') {
        groundCtx.moveTo(x + w / 2, y);
        groundCtx.lineTo(x + w, y + h / 2);
        groundCtx.lineTo(x + w / 2, y + h);
        groundCtx.lineTo(x, y + h / 2);
        groundCtx.closePath();
      } else groundCtx.rect(x, y, w, h);
    }
    groundCtx.stroke();
  }

  /** The map as it is now: called at the end of every draw of the canvas. Nothing is drawn while it is closed. */
  function drawNavigator() {
    watchChosen();
    fitButton.disabled = state.elements.length === 0;
    if (panel.hidden === state.minimapOpen) panel.hidden = !state.minimapOpen;
    if (openButton.hidden !== state.minimapOpen) {
      openButton.hidden = state.minimapOpen;
      openButton.setAttribute('aria-expanded', String(state.minimapOpen));
    }
    if (!isShown()) {
      shown = null;
      return;
    }
    const seen = viewBox(state.view, editor.visibleSize());
    const box = seen ? mapBox(drawnBox(), seen) : null;
    const transform = drag?.transform ?? (box ? mapTransform(box, MAP_SIZE) : null);
    const empty = state.elements.length === 0;
    if (emptyNote.hidden === empty) emptyNote.hidden = !empty;
    if (!seen || !box || !transform) {
      shown = null;
      return;
    }
    draws += 1;
    const dpr = window.devicePixelRatio || 1;
    const width = Math.round(MAP_SIZE.width * dpr), height = Math.round(MAP_SIZE.height * dpr);
    if (map.width !== width || map.height !== height) {
      map.width = width;
      map.height = height;
    }
    // The ground is as big as the map (a canvas starts at a size of its own).
    if (ground.width !== width || ground.height !== height) {
      ground.width = width;
      ground.height = height;
      groundOf = null;
    }
    const key = `${transform.x},${transform.y},${transform.scale},${transform.offsetX},${transform.offsetY},${state.background},${dpr}`;
    if (!groundOf || groundOf.elements !== state.elements || groundOf.key !== key) {
      drawGround(transform, dpr);
      groundOf = { elements: state.elements, key };
    }
    mapCtx.setTransform(1, 0, 0, 1, 0, 0);
    mapCtx.drawImage(ground, 0, 0);
    mapCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // The view's frame over it (cut at the map's edge while it is dragged outside).
    const frame = frameOnMap(transform, seen, FRAME_MIN);
    mapCtx.fillStyle = color('--accent');
    mapCtx.globalAlpha = 0.12;
    mapCtx.fillRect(frame.x, frame.y, frame.width, frame.height);
    mapCtx.globalAlpha = 1;
    mapCtx.strokeStyle = color('--accent');
    mapCtx.lineWidth = 1.5;
    mapCtx.strokeRect(frame.x, frame.y, frame.width, frame.height);
    const [ax, ay] = toMap(transform, box.x, box.y);
    shown = { transform, frame, area: { x: ax, y: ay, width: box.width * transform.scale, height: box.height * transform.scale } };
  }

  function setOpen(open: boolean) {
    if (state.minimapOpen === open) return;
    endDrag();
    state.minimapOpen = open;
    groundOf = null;
    editor.savePrefs();
    drawNavigator();
    (open ? $('minimap-close') : openButton).focus();
  }
  openButton.addEventListener('click', () => setOpen(true));
  $('minimap-close').addEventListener('click', () => setOpen(false));

  const inside = (b: Box, x: number, y: number, grow = 0): boolean => x >= b.x - grow && y >= b.y - grow && x <= b.x + b.width + grow && y <= b.y + b.height + grow;
  const local = (e: PointerEvent): [number, number] => {
    const r = map.getBoundingClientRect();
    // The canvas is drawn at its own size; a scaled page (should there be one) is undone here.
    return [(e.clientX - r.left) * (MAP_SIZE.width / r.width), (e.clientY - r.top) * (MAP_SIZE.height / r.height)];
  };

  function endDrag() {
    if (!drag) return;
    const pointer = drag.pointer;
    drag = null;
    if (map.hasPointerCapture(pointer)) map.releasePointerCapture(pointer);
    // The map takes in the drawing and the view where it now is.
    editor.requestDraw();
  }

  map.addEventListener('pointerdown', (e) => {
    // Nothing of this reaches the drawing under the map.
    e.preventDefault();
    e.stopPropagation();
    if (e.button !== 0 || drag || !shown || state.elements.length === 0 || editor.action) return;
    if (editor.editing) editor.finishEditing();
    const [x, y] = local(e);
    if (inside(shown.frame, x, y, FRAME_GRIP)) {
      drag = { pointer: e.pointerId, x, y, view: state.view, transform: shown.transform };
      map.setPointerCapture(e.pointerId);
    } else if (inside(shown.area, x, y)) {
      // A click outside the frame: that place comes to the middle of the screen. The room round the map is nothing.
      setView(centredView(state.view, editor.visibleSize(), ...fromMap(shown.transform, x, y)));
    }
  });
  map.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    const [x, y] = local(e);
    setView(draggedView(drag.view, drag.transform, x - drag.x, y - drag.y));
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    map.addEventListener(type, (e) => {
      if (drag && e.pointerId === drag.pointer) endDrag();
    });
  }
  // A window made bigger or smaller under a drag ends it: the map is worked out again from what is there.
  window.addEventListener('resize', endDrag);
  // The wheel over the map does nothing (it would otherwise scroll the page's own parts).
  panel.addEventListener('wheel', (e) => {
    e.preventDefault();
    e.stopPropagation();
  }, { passive: false });
  // A press on the map's island (its edge, its button) is not a press on the drawing; the focus stays where keys work.
  panel.addEventListener('pointerdown', (e) => e.stopPropagation());
  map.addEventListener('pointerup', () => canvas.focus());

  editor.fitToScene = fitToScene;
  editor.reveal = reveal;
  editor.freeMiddle = freeMiddle;
  editor.drawNavigator = drawNavigator;
  editor.navigatorInfo = () => ({ open: state.minimapOpen, shown, dragging: drag !== null, draws, groundDraws });
}
