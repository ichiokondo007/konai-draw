// The colour picker opened from the style panel's current-colour buttons, and its eyedropper, which picks a
// colour off the canvas as it is drawn (without the selection frame, handles and other marks of the editor).
import rough from 'roughjs';
import { addRecent, normalizeHex, paletteFor, shades } from '../core/color.ts';
import { blurAmount } from '../core/blur.ts';
import { CROSSHAIR, toolCursor } from '../core/cursors.ts';
import { drawScene } from '../render.ts';
import { $ } from './editor.ts';
import type { ColorProp, Editor } from './editor.ts';

const isColorProp = (v: unknown): v is ColorProp => v === 'strokeColor' || v === 'backgroundColor';

/** Space kept between the picker and the panel, and from the window's edges. */
const GAP = 8;

/** A swatch button for `color`; `name` is its tooltip (the hex code when it has none). */
function swatch(color: string, name: string, pressed: boolean): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.dataset.color = color;
  btn.dataset.tip = name;
  btn.setAttribute('aria-label', name);
  btn.setAttribute('aria-pressed', String(pressed));
  if (color === 'transparent') btn.className = 'none';
  else btn.style.background = color;
  return btn;
}

/** #rrggbb for an opaque pixel. */
const pixelHex = (d: Uint8ClampedArray): string => `#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;

export function installColorPicker(editor: Editor): void {
  const { state, canvas, panel } = editor;
  const root = $('color-picker');
  const grid = child(root, '.cp-grid');
  const shadeRow = child(root, '.cp-shades');
  const recentRow = child(root, '.cp-recent');
  const hex = $<HTMLInputElement>('color-hex');
  const dropperButton = $('color-eyedropper');
  const label = $('eyedropper-label');

  /** The field the open picker (or the running eyedropper) is for; null when neither is. */
  let target: ColorProp | null = null;
  /** The current-colour button the picker was opened from. */
  let opener: HTMLElement | null = null;
  /** The code box has been typed in since the picker last showed a colour. */
  let hexDirty = false;
  let dropping = false;

  // ---------- applying ----------

  /** Apply `color` to the field the picker is for, as a press on a swatch does; any colour outside the palette becomes a recent one. */
  function pick(prop: ColorProp, color: string) {
    const recent = addRecent(state.recentColors, color);
    // Saved with the style by applyStyle (savePrefs writes both).
    if (recent.join() !== state.recentColors.join()) state.recentColors = recent;
    editor.applyStyle(prop, color);
  }

  // ---------- the picker ----------

  /** Show the colours for `target` with the panel's current colour pressed. */
  function render() {
    if (!target) return;
    const shown = editor.panelColor(target);
    const current = shown?.color ?? '';
    // A line colour is never see-through, nor is a note's paper.
    const noTransparent = target === 'strokeColor' || !!shown?.notes;
    grid.replaceChildren(...paletteFor(noTransparent).map((c) => swatch(c.color, c.name, c.color === current)));
    shadeRow.replaceChildren(...shades(current).map((c, i) => swatch(c, i === 2 ? `${c}（今の色）` : c, c === current)));
    const recent = state.recentColors.map((c) => swatch(c, c, c === current));
    if (recent.length) recentRow.replaceChildren(...recent);
    else {
      const none = document.createElement('span');
      none.className = 'cp-empty';
      none.textContent = 'まだありません';
      recentRow.replaceChildren(none);
    }
    hex.value = current === 'transparent' ? '' : current;
    hex.removeAttribute('aria-invalid');
    hexDirty = false;
  }

  /** Beside the style panel, level with the button, never off the window nor over the drawer. */
  function place() {
    const p = panel.getBoundingClientRect();
    const b = (opener ?? panel).getBoundingClientRect();
    const { width, height } = root.getBoundingClientRect();
    const right = editor.visibleSize().width;
    const left = Math.max(GAP, Math.min(p.right + GAP, right - width - GAP));
    const top = Math.max(GAP, Math.min(b.top - 10, window.innerHeight - height - GAP));
    root.style.left = `${left}px`;
    root.style.top = `${top}px`;
  }

  function open(prop: ColorProp, from: HTMLElement) {
    close(false);
    target = prop;
    opener = from;
    render();
    root.hidden = false;
    place();
    from.setAttribute('aria-expanded', 'true');
    root.focus();
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', closeNow);
    window.addEventListener('blur', closeNow);
  }

  /** Close the picker; with `commit`, a code typed and not yet taken is taken first (a press outside). */
  function close(commit: boolean) {
    if (root.hidden) return;
    if (commit && hexDirty) commitHex();
    hexDirty = false;
    root.hidden = true;
    opener?.setAttribute('aria-expanded', 'false');
    opener = null;
    if (!dropping) target = null;
    window.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', closeNow);
    window.removeEventListener('blur', closeNow);
  }
  const closeNow = () => close(false);

  /** Take the code typed: a good one is applied, a wrong one only turns the box red. */
  function commitHex() {
    if (!target) return;
    const color = normalizeHex(hex.value);
    if (!color) {
      hex.setAttribute('aria-invalid', 'true');
      return;
    }
    hexDirty = false;
    const current = editor.panelColor(target)?.color;
    if (color !== current) pick(target, color);
    render();
  }

  function onPointerDown(e: PointerEvent) {
    if (e.target instanceof Node && root.contains(e.target)) return;
    close(true);
    canvas.focus();
    // The press that closes the picker does nothing else (as with the menus).
    e.stopPropagation();
    e.preventDefault();
    swallowNextClick();
  }

  function onKey(e: KeyboardEvent) {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      close(false);
      canvas.focus();
    } else if (e.key === 'Enter' && e.target === hex) {
      e.preventDefault();
      // Enter that ends a Japanese IME's composition only confirms the characters.
      if (e.isComposing || e.keyCode === 229) return;
      commitHex();
    } else if (e.target !== hex && (e.ctrlKey || e.metaKey || e.key === 'Tab')) {
      // Shortcuts wait until the picker is closed.
      e.preventDefault();
    }
  }

  hex.addEventListener('input', () => {
    hexDirty = true;
    hex.removeAttribute('aria-invalid');
  });
  // Leaving the box (Tab) takes the code too.
  hex.addEventListener('blur', () => {
    if (!root.hidden && hexDirty) commitHex();
  });

  root.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('button[data-color]') : null;
    if (!(btn instanceof HTMLElement) || !target) return;
    const color = btn.dataset.color ?? '';
    pick(target, color);
    render();
  });

  for (const btn of panel.querySelectorAll('button[data-picker]')) {
    if (!(btn instanceof HTMLElement)) continue;
    btn.addEventListener('click', () => {
      const prop = btn.dataset.picker;
      if (!isColorProp(prop) || editor.action || dropping) return;
      if (editor.editing) editor.finishEditing();
      editor.endNudge();
      open(prop, btn);
    });
  }

  // ---------- the eyedropper ----------

  /** A canvas of our own the scene is drawn on to read a colour, with its own rough.js canvas. */
  const probe = document.createElement('canvas');
  // Read back on every move: kept in memory rather than on the graphics card.
  const probeCtx = readableContext(probe);
  const probeRc = rough.canvas(probe);
  let follow: { x: number; y: number } | null = null;
  let followFrame = 0;

  /**
   * Device pixels around the point that are drawn to know its colour: a blur there reads its neighbours (three
   * radii, or a whole mosaic cell), and blurs over blurs add up. Capped at the canvas, which is then drawn whole.
   */
  function reach(scale: number): number {
    let px = 2;
    for (const el of state.elements) if (el.type === 'blur') px += Math.ceil(blurAmount(el) * scale * 3) + 2;
    return Math.min(px, Math.max(canvas.width, canvas.height));
  }

  /**
   * The colour shown at window point clientX, clientY, as the scene is drawn without the editor's marks (the
   * selection, handles, end dots, connection outline, blur outlines, rubber band): the part of the canvas round
   * the point is drawn again, at the same zoom, scroll and device pixel ratio, on a canvas of its own. Null off the canvas.
   */
  function colorAt(clientX: number, clientY: number): string | null {
    const r = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const px = Math.floor((clientX - r.left) * dpr), py = Math.floor((clientY - r.top) * dpr);
    if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height) return null;
    const { view } = state;
    const scale = view.zoom * dpr;
    const margin = reach(scale);
    // The same pixels as on the canvas, whole ones, so pictures and edges come out the same; where the canvas
    // ends, this one ends too, so blurs near the edge spread the same way.
    const x0 = Math.max(0, px - margin), y0 = Math.max(0, py - margin);
    const x1 = Math.min(canvas.width, px + margin + 1), y1 = Math.min(canvas.height, py + margin + 1);
    probe.width = x1 - x0;
    probe.height = y1 - y0;
    drawScene(probeCtx, probeRc, state.elements, { zoom: view.zoom, scrollX: view.scrollX - x0 / scale, scrollY: view.scrollY - y0 / scale }, {
      background: state.background,
      dpr,
      images: editor.images,
      mermaids: editor.mermaids,
    });
    return pixelHex(probeCtx.getImageData(px - x0, py - y0, 1, 1).data);
  }

  function showLabel(clientX: number, clientY: number) {
    const color = colorAt(clientX, clientY);
    if (!color) {
      label.hidden = true;
      return;
    }
    child(label, '.cp-chip').style.background = color;
    child(label, '.cp-hex').textContent = color;
    label.hidden = false;
    // Below right of the pointer, turned back inside the window near its edges.
    const { width, height } = label.getBoundingClientRect();
    const x = clientX + 16 + width > window.innerWidth ? clientX - 16 - width : clientX + 16;
    const y = clientY + 16 + height > window.innerHeight ? clientY - 16 - height : clientY + 16;
    label.style.left = `${Math.max(0, x)}px`;
    label.style.top = `${Math.max(0, y)}px`;
  }

  function startDropper() {
    if (!target) return;
    const prop = target;
    dropping = true;
    close(false);
    target = prop;
    canvas.classList.add('eyedropper');
    canvas.style.cursor = CROSSHAIR;
    canvas.focus();
    window.addEventListener('pointerdown', dropperDown, true);
    window.addEventListener('pointermove', dropperMove, true);
    window.addEventListener('pointerup', stopOnCanvas, true);
    window.addEventListener('click', stopOnCanvas, true);
    window.addEventListener('dblclick', stopOnCanvas, true);
    window.addEventListener('contextmenu', stopAll, true);
    window.addEventListener('wheel', stopAll, { capture: true, passive: false });
    window.addEventListener('keydown', dropperKey, true);
    window.addEventListener('blur', endDropper);
  }

  function endDropper() {
    if (!dropping) return;
    dropping = false;
    target = null;
    follow = null;
    cancelAnimationFrame(followFrame);
    // A frame cancelled never runs to clear this itself: left set, the next eyedropper would never show its label.
    followFrame = 0;
    label.hidden = true;
    canvas.classList.remove('eyedropper');
    canvas.style.cursor = toolCursor(state.tool);
    window.removeEventListener('pointerdown', dropperDown, true);
    window.removeEventListener('pointermove', dropperMove, true);
    window.removeEventListener('pointerup', stopOnCanvas, true);
    window.removeEventListener('click', stopOnCanvas, true);
    window.removeEventListener('dblclick', stopOnCanvas, true);
    window.removeEventListener('keydown', dropperKey, true);
    window.removeEventListener('blur', endDropper);
    window.removeEventListener('wheel', stopAll, true);
    // The menu a right press would open comes after the press, maybe well after: it stays shut until it has come
    // or the next press begins.
    window.addEventListener('contextmenu', menuShut, true);
    window.removeEventListener('contextmenu', stopAll, true);
    window.addEventListener('pointerdown', menuOpenAgain, true);
  }

  function menuShut(e: Event) {
    stopAll(e);
    menuOpenAgain();
  }

  function menuOpenAgain() {
    window.removeEventListener('contextmenu', menuShut, true);
    window.removeEventListener('pointerdown', menuOpenAgain, true);
  }

  function stopAll(e: Event) {
    e.stopPropagation();
    e.preventDefault();
  }

  function stopOnCanvas(e: Event) {
    if (e.target === canvas) stopAll(e);
  }

  /** A left press on the canvas takes the colour there; any other press, anywhere, stops the eyedropper. */
  function dropperDown(e: PointerEvent) {
    stopAll(e);
    const prop = target;
    const color = e.button === 0 && e.target === canvas ? colorAt(e.clientX, e.clientY) : null;
    endDropper();
    if (e.target !== canvas) swallowNextClick();
    if (prop && color) {
      pick(prop, color);
      canvas.focus();
    }
  }

  function dropperMove(e: PointerEvent) {
    if (e.target !== canvas) {
      label.hidden = true;
      return;
    }
    e.stopPropagation();
    follow = { x: e.clientX, y: e.clientY };
    if (followFrame) return;
    followFrame = requestAnimationFrame(() => {
      followFrame = 0;
      if (dropping && follow) showLabel(follow.x, follow.y);
    });
  }

  function dropperKey(e: KeyboardEvent) {
    // Nothing else happens while the eyedropper is out; Esc puts it away.
    stopAll(e);
    if (e.key === 'Escape') endDropper();
  }

  dropperButton.addEventListener('click', startDropper);
}

/** A canvas's 2D context, read back often: kept in memory rather than on the graphics card. */
function readableContext(target: HTMLCanvasElement): CanvasRenderingContext2D {
  const c = target.getContext('2d', { willReadFrequently: true });
  if (!c) throw new TypeError('2D canvas is not available');
  return c;
}

/** The first element under `root` matching `selector`; it must be there. */
function child(root: ParentNode, selector: string): HTMLElement {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLElement)) throw new Error(`${selector} is missing from the page`);
  return el;
}

/** The click that ends a press which closed the picker or stopped the eyedropper must not press what is under it. */
function swallowNextClick() {
  const stop = (ev: Event) => {
    ev.stopPropagation();
    ev.preventDefault();
  };
  window.addEventListener('click', stop, true);
  window.addEventListener('pointerup', () => setTimeout(() => window.removeEventListener('click', stop, true)), { capture: true, once: true });
}
