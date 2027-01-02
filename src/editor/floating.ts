// Floating windows (the colour palette, the 効果線 window) move by their bar: drag it to put the window anywhere in
// the page, double click it to put the window back in its usual place. Where each is is saved, and it is kept
// in sight (left of an open drawer) when the page gets smaller or the drawer opens (see core/windows.ts).
import { clampWindow, WINDOW_NAMES } from '../core/windows.ts';
import type { WindowName, WindowPos } from '../core/windows.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';

/** How far the pointer moves before a press on the bar is a drag (px); a plain click moves nothing. */
const DRAG_START = 3;
/** From a window's top to under its bar, px. */
const BAR_ROOM = 36;

export function installFloating(editor: Editor): void {
  const { state } = editor;
  const drawers = ['library', 'chat'].map((id) => document.getElementById(id)).filter((d) => d !== null);
  /** The free page: the window, less the drawer at its right (the library, the chat) when one is open. */
  const page = () => {
    const right = Math.min(window.innerWidth, ...drawers.filter((d) => !d.hidden).map((d) => d.getBoundingClientRect().left));
    return { x: 0, y: 0, width: right, height: window.innerHeight };
  };

  /**
   * Put the window where `pos` says, or in its usual place when there is none; either way kept in sight while it
   * is shown. A moved window is no longer held to the usual place's width limit. Gives where it went.
   */
  function put(panel: HTMLElement, pos: WindowPos | undefined): WindowPos | null {
    panel.style.left = '';
    panel.style.top = '';
    panel.style.maxWidth = pos ? 'none' : '';
    if (panel.hidden) return null;
    const r = panel.getBoundingClientRect();
    const want = pos ?? { x: r.left, y: r.top };
    const at = clampWindow(want, { width: r.width, height: r.height }, page());
    // The usual place, already in sight: left to the style sheet.
    if (!pos && Math.round(r.left) === at.x && Math.round(r.top) === at.y) return null;
    panel.style.left = `${at.x}px`;
    panel.style.top = `${at.y}px`;
    return at;
  }

  function placeWindows() {
    for (const name of WINDOW_NAMES) put($(name), state.windowPositions[name]);
    // No room for both side by side (a small window, a drawer open): the second a bar's height lower, so the first's bar is free.
    const [first, second] = [$('palette'), $('effects')];
    if (first.hidden || second.hidden || state.windowPositions.palette || state.windowPositions.effects) return;
    const a = first.getBoundingClientRect(), b = second.getBoundingClientRect();
    if (b.left < a.right && a.left < b.right && b.top < a.top + BAR_ROOM && a.top < b.bottom) second.style.top = `${Math.round(a.top + BAR_ROOM)}px`;
  }

  function setPos(name: WindowName, pos: WindowPos | undefined) {
    const next = { ...state.windowPositions };
    if (pos) next[name] = pos;
    else delete next[name];
    state.windowPositions = next;
    editor.requestDraw();
    editor.savePrefs();
  }

  for (const name of WINDOW_NAMES) {
    const panel = $(name);
    const bar = panel.querySelector<HTMLElement>('.float-bar');
    if (!bar) continue;
    let grab: { dx: number; dy: number; x0: number; y0: number; id: number; moved: boolean } | null = null;
    bar.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || (e.target instanceof Element && e.target.closest('button'))) return;
      const r = panel.getBoundingClientRect();
      grab = { dx: e.clientX - r.left, dy: e.clientY - r.top, x0: e.clientX, y0: e.clientY, id: e.pointerId, moved: false };
      bar.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    bar.addEventListener('pointermove', (e) => {
      if (!grab || e.pointerId !== grab.id) return;
      // The button let go without a pointerup reaching us: the drag is over.
      if (e.buttons === 0) {
        drop(e);
        return;
      }
      if (!grab.moved && Math.hypot(e.clientX - grab.x0, e.clientY - grab.y0) < DRAG_START) return;
      grab.moved = true;
      bar.classList.add('dragging');
      put(panel, { x: e.clientX - grab.dx, y: e.clientY - grab.dy });
    });
    /** The drag ends: a window that moved keeps its new place; a click leaves it where it was. */
    function drop(e: PointerEvent) {
      if (!grab || e.pointerId !== grab.id) return;
      const moved = grab.moved;
      grab = null;
      bar?.classList.remove('dragging');
      if (!moved) return;
      const r = panel.getBoundingClientRect();
      const at = put(panel, { x: r.left, y: r.top });
      if (at) setPos(name, at);
    }
    bar.addEventListener('pointerup', drop);
    bar.addEventListener('pointercancel', drop);
    bar.addEventListener('lostpointercapture', drop);
    bar.addEventListener('dblclick', (e) => {
      if (e.target instanceof Element && e.target.closest('button')) return;
      setPos(name, undefined);
      put(panel, undefined);
    });
  }

  window.addEventListener('resize', placeWindows);
  // A drawer opening or closing changes the free page.
  for (const drawer of drawers) new MutationObserver(placeWindows).observe(drawer, { attributes: true, attributeFilter: ['hidden'] });
  editor.placeWindows = placeWindows;
}
