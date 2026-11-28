// The page's entry: creates the editor, installs its modules, starts up, and exposes the smoke test's hook.
import { createElement } from './core/elements.ts';
import { isFontId } from './core/fonts.ts';
import { handlePositions, ROTATION_GAP } from './core/hit.ts';
import { selectionFrame, centerOf } from './core/rotate.ts';
import { serialize, parse } from './core/scene.ts';
import { toScreen } from './core/view.ts';
import type { ImageStore } from './imageStore.ts';
import type { History } from './core/history.ts';
import type { Box, DrawElement, ElementStyle, Point } from './core/types.ts';
import { createEditor, $ } from './editor/editor.ts';
import type { EditorState } from './editor/editor.ts';
import { installText } from './editor/text.ts';
import { installPanel, buildSwatches, STYLE_KEYS } from './editor/panel.ts';
import { installPointer } from './editor/pointer.ts';
import { installCommands } from './editor/commands.ts';
import { installFiles } from './editor/files.ts';
import { installImages } from './editor/images.ts';
import { installContextMenu } from './editor/contextMenu.ts';
import { installKeyboard, installKeyboardBlur } from './editor/keyboard.ts';
import { placeTooltip } from './core/tooltip.ts';
// ===== not cut yet: editor/tooltips.ts =====
// Tooltips. The page draws its own: native ones (the title attribute) open a popup window, and on
// GNOME Wayland the mouse cursor could vanish when the pointer went from one back to the canvas.

const TOOLTIP_DELAY = 500;

function installTooltips(): void {
  const tooltip = $('tooltip');
  /** The button whose tooltip is shown or about to be. */
  let tipTarget: HTMLElement | null = null;
  let tipTimer: number | undefined;

  function hideTooltip() {
    clearTimeout(tipTimer);
    tipTarget = null;
    tooltip.hidden = true;
  }

  function showTooltip(el: HTMLElement) {
    if (!el.isConnected || !el.getClientRects().length) return;
    tooltip.textContent = el.dataset.tip ?? null;
    tooltip.hidden = false;
    const { left, top } = placeTooltip(
      el.getBoundingClientRect(),
      { width: tooltip.offsetWidth, height: tooltip.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
    );
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  }

  document.addEventListener('pointerover', (e) => {
    // Only HTML elements carry a tip (the toolbar's icons sit inside their buttons).
    const found = e.target instanceof Element ? e.target.closest('[data-tip]') : null;
    const el = found instanceof HTMLElement ? found : null;
    if (el === tipTarget) return;
    hideTooltip();
    if (!el || e.pointerType === 'touch') return;
    tipTarget = el;
    tipTimer = setTimeout(() => showTooltip(el), TOOLTIP_DELAY);
  });
  document.documentElement.addEventListener('pointerleave', hideTooltip);
  // Clicking, typing or scrolling the panel puts the tooltip away until the pointer moves on.
  document.addEventListener('pointerdown', hideTooltip, true);
  document.addEventListener('scroll', hideTooltip, true);
  window.addEventListener('keydown', hideTooltip, true);
  window.addEventListener('blur', hideTooltip);
}


/** Copy one field; the key ties the two value types together. */
function copyKey<K extends keyof ElementStyle>(to: ElementStyle, from: ElementStyle, key: K): void {
  to[key] = from[key];
}

const editor = createEditor();
const { state, history, images, canvas, api } = editor;

// The order below keeps every event's handlers in the order they were added when this was one file:
// on window, keydown runs the menu's request counter (capture), then the keys, then the tooltip
// (capture); blur hides the tooltip before the space bar is let go.
installText(editor);
installPanel(editor);
installPointer(editor);
installCommands(editor);
installFiles(editor);
installImages(editor);
installContextMenu(editor);
installKeyboard(editor);
installTooltips();
window.addEventListener('resize', editor.resizeCanvas);
installKeyboardBlur(editor);

const MENU_ACTIONS: Partial<Record<string, () => unknown>> = {
  new: editor.newFile, open: editor.openFile, save: () => editor.saveFile(false), saveAs: () => editor.saveFile(true),
  exportPng: editor.exportPng, undo: editor.undo, redo: editor.redo, insertImage: editor.insertImage,
};

async function start() {
  buildSwatches(editor);
  if (api) {
    api.onMenu((name) => MENU_ACTIONS[name]?.());
    // The window is closing: finish any text being typed and write the autosave now.
    api.onFlush(async () => {
      editor.endAction();
      editor.endNudge();
      if (editor.editing) editor.finishEditing();
      await editor.flushAutosave();
    });
    const prefs = await api.loadPrefs();
    if (prefs.currentStyle && typeof prefs.currentStyle === 'object') {
      // Run the saved style through the file parser so a damaged prefs file cannot break drawing.
      const probe = parse(serialize([{ ...createElement('rectangle', 0, 0), ...prefs.currentStyle, type: 'rectangle', x: 0, y: 0 }], {}));
      if (probe.ok && probe.elements[0]) {
        const from = probe.elements[0];
        for (const key of STYLE_KEYS) copyKey(state.currentStyle, from, key);
      }
    }
    if (isFontId(prefs.currentFont)) state.currentFont = prefs.currentFont;
    const saved = await api.loadAutosave();
    const result = saved ? parse(saved) : null;
    if (result?.ok) {
      editor.loadScene(result, null);
      // Restored work has not been saved to a file of the user's choosing.
      state.dirty = result.elements.length > 0;
    }
  }
  editor.resizeCanvas();
  editor.updateTitle();
  editor.updateUi();
  canvas.focus();
}

start();

// Test hook: lets the smoke test read state without reaching into module internals.
/** For the smoke test: the selection frame and its handles in window coordinates. */
interface FrameOnScreen {
  angle: number;
  box: Box;
  centerScene: Point;
  center: Point;
  rotation: Point | null;
  handles: Record<string, Point>;
}

/** What the smoke test reads from the page. */
interface KonaiDebug {
  state: EditorState;
  history: History<DrawElement>;
  images: ImageStore;
  sceneText: () => string;
  frameOnScreen: () => FrameOnScreen | null;
}

declare global {
  interface Window {
    __konaiDebug: KonaiDebug;
  }
}

function frameOnScreen(): FrameOnScreen | null {
  const frame = selectionFrame(editor.selected());
  if (!frame) return null;
  const r = canvas.getBoundingClientRect();
  const scr = ([x, y]: Point): Point => { const [sx, sy] = toScreen(state.view, x, y); return [r.left + sx, r.top + sy]; };
  const handles = handlePositions(frame.box, frame.angle, ROTATION_GAP / state.view.zoom);
  const sel = editor.selected();
  const centerScene: Point = sel.length === 1 ? centerOf(sel[0]) : [frame.box.x + frame.box.width / 2, frame.box.y + frame.box.height / 2];
  return { angle: frame.angle, box: frame.box, centerScene, center: scr(centerScene), rotation: handles.rotation ? scr(handles.rotation) : null, handles: Object.fromEntries(Object.entries(handles).map(([k, p]) => [k, scr(p)])) };
}
window.__konaiDebug = { state, history, images, sceneText: editor.sceneText, frameOnScreen };
