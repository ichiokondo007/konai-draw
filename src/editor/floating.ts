// Floating windows (the colour palette, the 効果線 window) move by their bar: drag it to put the window anywhere in
// the page, double click it to put the window back in its usual place. Where each is is saved, and it is kept
// in sight when the page gets smaller (see core/windows.ts).
import { clampWindow, WINDOW_NAMES } from '../core/windows.ts';
import type { WindowName, WindowPos } from '../core/windows.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';

export function installFloating(editor: Editor): void {
  const { state } = editor;
  const page = () => ({ x: 0, y: 0, width: window.innerWidth, height: window.innerHeight });

  /** Put the window where `pos` says (kept in sight), or in its usual place when there is none. */
  function put(panel: HTMLElement, pos: WindowPos | undefined): WindowPos | null {
    if (!pos) {
      panel.style.left = '';
      panel.style.top = '';
      return null;
    }
    const r = panel.getBoundingClientRect();
    const at = panel.hidden ? pos : clampWindow(pos, { width: r.width, height: r.height }, page());
    panel.style.left = `${at.x}px`;
    panel.style.top = `${at.y}px`;
    return at;
  }

  function placeWindows() {
    for (const name of WINDOW_NAMES) put($(name), state.windowPositions[name]);
  }

  for (const name of WINDOW_NAMES) {
    const panel = $(name);
    const bar = panel.querySelector<HTMLElement>('.float-bar');
    if (!bar) continue;
    let grab: { dx: number; dy: number; id: number } | null = null;
    bar.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || (e.target instanceof Element && e.target.closest('button'))) return;
      const r = panel.getBoundingClientRect();
      grab = { dx: e.clientX - r.left, dy: e.clientY - r.top, id: e.pointerId };
      bar.setPointerCapture(e.pointerId);
      bar.classList.add('dragging');
      e.preventDefault();
    });
    bar.addEventListener('pointermove', (e) => {
      if (!grab || e.pointerId !== grab.id) return;
      put(panel, { x: e.clientX - grab.dx, y: e.clientY - grab.dy });
    });
    const drop = (e: PointerEvent) => {
      if (!grab || e.pointerId !== grab.id) return;
      grab = null;
      bar.classList.remove('dragging');
      const at = put(panel, { x: parseFloat(panel.style.left) || 0, y: parseFloat(panel.style.top) || 0 });
      if (at) setPos(name, at);
    };
    bar.addEventListener('pointerup', drop);
    bar.addEventListener('pointercancel', drop);
    bar.addEventListener('dblclick', (e) => {
      if (e.target instanceof Element && e.target.closest('button')) return;
      setPos(name, undefined);
      put(panel, undefined);
    });
  }

  function setPos(name: WindowName, pos: WindowPos | undefined) {
    const next = { ...state.windowPositions };
    if (pos) next[name] = pos;
    else delete next[name];
    state.windowPositions = next;
    editor.savePrefs();
  }

  window.addEventListener('resize', placeWindows);
  editor.placeWindows = placeWindows;
}
