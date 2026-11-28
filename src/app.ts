// The page's entry: creates the editor, installs its modules, starts up, and exposes the smoke test's hook.
import { createElement, LINE_HEIGHT, measureText, refitTexts, DEFAULT_STYLE, STYLE_SECTIONS, DEFAULT_FONT_SIZE, sizeFromDrag, addPoint, isTooSmall, placeText, randomId, randomSeed, createImageElement } from './core/elements.ts';
import { isFontId, cssFont, FONTS } from './core/fonts.ts';
import { handlePositions, ROTATION_GAP, eraserHits, topElementAt, elementsInBox, pickHandle, resizeBox, move, resizeRotated, scaleInGroup } from './core/hit.ts';
import { selectionFrame, centerOf, keepTurnedCorner, rotateElements, snapAngle, normalizeAngle, unionOuterBounds } from './core/rotate.ts';
import { serialize, parse, DEFAULT_APP_STATE } from './core/scene.ts';
import { toScreen, zoomAt, pan, ZOOM_STEP, toScene } from './core/view.ts';
import type { ImageStore } from './imageStore.ts';
import type { History } from './core/history.ts';
import type { Box, DrawElement, ElementStyle, Point, TextElement, ElementType, StyleProp, StylePatch } from './core/types.ts';
import { createEditor, $, isTool, context2d } from './editor/editor.ts';
import type { EditorState, Editor, EditTarget, EraseAction, Reorder, SceneData, Tool } from './editor/editor.ts';
import { fontFor, drawElement } from './render.ts';
import { toolCursor, ROTATE } from './core/cursors.ts';
import type { Handle } from './core/hit.ts';
import { pickStyle, applyStyleTo, makeClipboard, readClipboard, placePasted } from './core/clipboard.ts';
import rough from 'roughjs';
import { isImageMime, placementSize, placeImages } from './core/images.ts';
import { decodeImage } from './importImage.ts';
import type { DecodedImage } from './importImage.ts';
import { bringToFront, sendToBack, bringForward, sendBackward, canRaise, canLower } from './core/order.ts';
import { createContextMenu } from './contextMenu.ts';
import type { MenuEntry, MenuItem } from './contextMenu.ts';
import { placeTooltip } from './core/tooltip.ts';
// ===== not cut yet: editor/text.ts =====
// Typing texts: the text box over the canvas, and loading fonts / re-measuring text boxes.

function installText(editor: Editor): void {
  const { state, canvas, textArea, history } = editor;

  // ---------- fonts ----------

  /** Wait until the font pieces these texts need have loaded (fonts arrive per range of characters). */
  async function loadTextFonts(elements: readonly DrawElement[]) {
    const texts = elements.filter((el) => el.type === 'text');
    await Promise.all(texts.map((el) => document.fonts.load(cssFont(el.fontSize, el.fontFamily), el.text).catch(() => {})));
  }

  /**
   * Re-measure every text in its font and fix boxes that are off, e.g. measured before the font
   * arrived. Not an undo step and not an unsaved change: it only corrects what is already there.
   */
  function fixTextSizes() {
    // A drag rebuilds from the elements it started with; fix the boxes when it ends instead.
    if (editor.action) return;
    // The screen and the recorded state are fixed separately, so a change not yet recorded
    // (a slider preview, a nudge) never slips into the undo history.
    const recorded = refitTexts(history.current(), editor.measure, keepTurnedCorner);
    if (recorded) history.amend(recorded);
    const shown = refitTexts(state.elements, editor.measure, keepTurnedCorner);
    if (!shown) return;
    editor.setElements(shown);
    editor.scheduleAutosave();
    editor.requestDraw();
  }

  /** Load the fonts of these texts, then fix the boxes. */
  const refitText = (elements: readonly DrawElement[]) => loadTextFonts(elements).then(fixTextSizes);

  // ---------- text editing ----------

  /** The text with this id, if there is one. */
  const findText = (id: string | null) => (id ? state.elements.find((el): el is TextElement => el.id === id && el.type === 'text') : undefined);

  function startEditing(target: EditTarget) {
    if (editor.editing) finishEditing();
    editor.editing = target;
    const existing = findText(target.id);
    textArea.value = existing ? existing.text : '';
    textArea.hidden = false;
    layoutEditor();
    textArea.focus();
    textArea.select();
    if (!existing) textArea.setSelectionRange(0, 0);
    editor.updateUi();
    editor.requestDraw();
  }

  function layoutEditor() {
    const { editing } = editor;
    if (!editing) return;
    const { fontFamily, angle, center } = editing;
    const r = canvas.getBoundingClientRect();
    const [sx, sy] = toScreen(state.view, editing.x, editing.y);
    const size = editing.fontSize;
    const lines = textArea.value.split('\n');
    const width = Math.max(...lines.map((line) => editor.measure(line, size, fontFamily)), size) + size;
    textArea.style.left = `${r.left + sx}px`;
    textArea.style.top = `${r.top + sy}px`;
    textArea.style.font = fontFor(size, fontFamily);
    textArea.style.lineHeight = String(LINE_HEIGHT);
    textArea.style.color = editing.style.strokeColor;
    textArea.style.width = `${width}px`;
    textArea.style.height = `${lines.length * size * LINE_HEIGHT}px`;
    // A turned text is edited turned: round the middle of the text, in scene units, then zoomed.
    // A turned target always has its centre (see the double-click handler).
    const turn = angle && center ? ` translate(${center[0]}px, ${center[1]}px) rotate(${angle}rad) translate(${-center[0]}px, ${-center[1]}px)` : '';
    textArea.style.transform = `scale(${state.view.zoom})${turn}`;
  }

  function finishEditing() {
    if (!editor.editing) return;
    const target = editor.editing;
    editor.editing = null;
    textArea.hidden = true;
    const text = textArea.value.replace(/\s+$/, '');
    textArea.value = '';
    const existing = findText(target.id);
    if (text.trim() === '') {
      if (existing) {
        editor.setElements(state.elements.filter((el) => el.id !== existing.id));
        editor.commit();
      }
    } else {
      const base: TextElement = existing ?? { ...createElement('text', target.x, target.y, target.style), fontSize: target.fontSize, fontFamily: target.fontFamily };
      const el: TextElement = { ...base, text };
      const sized = keepTurnedCorner(base, { ...el, ...measureText(el, editor.measure) });
      refitText([sized]);
      editor.setElements(existing ? state.elements.map((e) => (e.id === existing.id ? sized : e)) : [...state.elements, sized]);
      if (!existing && state.tool === 'text') {
        state.tool = 'selection';
        canvas.style.cursor = 'default';
      }
      state.selectedIds = new Set([sized.id]);
      editor.commit();
    }
    editor.updateUi();
    editor.requestDraw();
    canvas.focus();
  }

  editor.loadTextFonts = loadTextFonts;
  editor.fixTextSizes = fixTextSizes;
  editor.refitText = refitText;
  editor.startEditing = startEditing;
  editor.finishEditing = finishEditing;

  document.fonts.addEventListener('loadingdone', fixTextSizes);
  textArea.addEventListener('input', layoutEditor);
  textArea.addEventListener('blur', () => finishEditing());
}

// ===== not cut yet: editor/panel.ts =====
// The style panel: showing what is picked, applying colours, lines and fonts, and building the swatches.

const STYLE_KEYS: readonly (keyof ElementStyle)[] = keysOf(DEFAULT_STYLE);
const isStyleProp = (v: unknown): v is StyleProp => v === 'fontFamily' || STYLE_KEYS.some((k) => k === v);

/** The keys of a style object. Boundary: Object.keys only knows they are strings. */
function keysOf(style: Readonly<ElementStyle>): (keyof ElementStyle)[] {
  return Object.keys(style) as (keyof ElementStyle)[];
}

const STROKE_COLORS = ['#1e1e1e', '#e03131', '#2f9e44', '#1971c2', '#f08c00'];
const BACKGROUND_COLORS = ['transparent', '#ffc9c9', '#b2f2bb', '#a5d8ff', '#ffec99'];
const COLOR_NAMES: Partial<Record<string, string>> = {
  '#1e1e1e': '黒', '#e03131': '赤', '#2f9e44': '緑', '#1971c2': '青', '#f08c00': 'オレンジ',
  transparent: 'なし', '#ffc9c9': 'うすい赤', '#b2f2bb': 'うすい緑', '#a5d8ff': 'うすい青', '#ffec99': 'うすい黄',
};

/** The first element under `root` matching `selector`; it must be there. */
function child(root: ParentNode, selector: string): HTMLElement {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLElement)) throw new Error(`${selector} is missing from the page`);
  return el;
}

/** The HTML elements under `root` matching `selector`. */
const allIn = (root: ParentNode, selector: string): HTMLElement[] => [...root.querySelectorAll(selector)].filter((el) => el instanceof HTMLElement);

function buildSwatches(editor: Editor): void {
  const { panel } = editor;
  const fill = (prop: StyleProp, colors: readonly string[]) => {
    const row = child(panel, `.swatches[data-prop="${prop}"]`);
    for (const color of colors) {
      const btn = document.createElement('button');
      const name = COLOR_NAMES[color] ?? '';
      btn.dataset.value = color;
      btn.dataset.tip = name;
      btn.setAttribute('aria-label', name);
      if (color === 'transparent') btn.className = 'none';
      else btn.style.background = color;
      row.append(btn);
    }
  };
  fill('strokeColor', STROKE_COLORS);
  fill('backgroundColor', BACKGROUND_COLORS);
  const fonts = child(panel, '[data-prop="fontFamily"]');
  for (const font of FONTS) {
    const btn = document.createElement('button');
    const tip = `${font.family}（${font.label}）`;
    btn.dataset.value = font.id;
    btn.textContent = 'あ';
    btn.style.fontFamily = `"${font.family}"`;
    btn.dataset.tip = tip;
    btn.setAttribute('aria-label', tip);
    fonts.append(btn);
  }
}

function installPanel(editor: Editor): void {
  const { state, panel, history, canvas } = editor;

  /** The element types the style panel is for, and the style it shows. */
  function styleContext(): { types: ElementType[]; style: StylePatch } | null {
    const sel = editor.selected();
    if (sel.length) return { types: [...new Set(sel.map((el) => el.type))], style: sel[0] };
    const tool = state.tool;
    if (tool !== 'selection' && tool !== 'eraser' && STYLE_SECTIONS[tool]) return { types: [tool], style: { ...state.currentStyle, fontFamily: state.currentFont } };
    return null;
  }

  function updateUi() {
    for (const btn of allIn(document, '#toolbar button')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.tool === state.tool));
    }
    $<HTMLButtonElement>('undo').disabled = !history.canUndo();
    $<HTMLButtonElement>('redo').disabled = !history.canRedo();
    $('zoom-reset').textContent = `${Math.round(state.view.zoom * 100)}%`;

    const context = styleContext();
    panel.hidden = !context;
    if (!context) return;
    const visible = new Set<string | undefined>(context.types.flatMap((t) => STYLE_SECTIONS[t] ?? []));
    // The fill pattern only matters when there is a background colour.
    if (context.style.backgroundColor === 'transparent') visible.delete('fillStyle');
    for (const section of panel.querySelectorAll('section')) {
      section.hidden = !visible.has(section.dataset.section);
    }
    for (const row of allIn(panel, '[data-prop]')) {
      const prop = row.dataset.prop;
      const value = String(isStyleProp(prop) ? context.style[prop] : undefined);
      for (const btn of row.querySelectorAll('button')) {
        btn.setAttribute('aria-pressed', String(btn.dataset.value === value));
      }
    }
    $<HTMLInputElement>('opacity').value = String(context.style.opacity);
  }

  /** Change the font of the selected texts (other elements have none) and of the next text. */
  function applyFont(fontId: string) {
    state.currentFont = fontId;
    editor.savePrefs();
    const changed: TextElement[] = [];
    const next = state.elements.map((el) => {
      if (!state.selectedIds.has(el.id) || el.type !== 'text') return el;
      const withFont = { ...el, fontFamily: fontId };
      const sized = keepTurnedCorner(el, { ...withFont, ...measureText(withFont, editor.measure) });
      changed.push(sized);
      return sized;
    });
    if (changed.length) {
      editor.setElements(next);
      editor.commit();
      editor.refitText(changed);
    }
    updateUi();
  }

  function applyStyle(prop: StyleProp, value: string | number | boolean, { record = true } = {}) {
    if (prop === 'fontFamily') {
      // The font row's values are font ids, never numbers or true / false.
      if (typeof value === 'string') applyFont(value);
      return;
    }
    state.currentStyle = { ...state.currentStyle, [prop]: value };
    editor.savePrefs();
    if (state.selectedIds.size) {
      editor.setElements(state.elements.map((el) => (state.selectedIds.has(el.id) ? { ...el, [prop]: value } : el)));
      if (record) editor.commit();
      else editor.requestDraw();
    }
    updateUi();
  }

  editor.updateUi = updateUi;

  panel.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('button[data-value]') : null;
    if (!(btn instanceof HTMLElement)) return;
    const row = btn.closest('[data-prop]');
    // Every value button sits in a row of the page's panel, and every row names a style field.
    if (!(row instanceof HTMLElement)) return;
    const raw = btn.dataset.value ?? '';
    const value = row.dataset.type === 'number' ? Number(raw) : row.dataset.type === 'boolean' ? raw === 'true' : raw;
    const prop = row.dataset.prop;
    if (isStyleProp(prop)) applyStyle(prop, value);
    canvas.focus();
  });
  // Dragging the slider previews; releasing it records one undo step.
  const opacity = $<HTMLInputElement>('opacity');
  opacity.addEventListener('input', () => applyStyle('opacity', Number(opacity.value), { record: false }));
  opacity.addEventListener('change', () => {
    applyStyle('opacity', Number(opacity.value));
    canvas.focus();
  });
}

// ===== not cut yet: editor/pointer.ts =====
// The pointer on the canvas: draw, select, move, resize, turn, erase and pan; the wheel; double-click.

function installPointer(editor: Editor): void {
  const { state, canvas } = editor;

  /** Which handle of the selection frame is under the scene point, or null. */
  function handleUnder(x: number, y: number): Handle | 'rotation' | null {
    const frame = selectionFrame(editor.selected());
    if (!frame) return null;
    return pickHandle(frame.box, x, y, 8 / state.view.zoom, frame.angle, ROTATION_GAP / state.view.zoom);
  }

  const angleLabel = $('angle-label');
  function showAngle(angle: number, e: MouseEvent) {
    const deg = Math.round(normalizeAngle(angle) * 180 / Math.PI) % 360;
    angleLabel.textContent = `${deg}°`;
    angleLabel.style.left = `${e.clientX + 16}px`;
    angleLabel.style.top = `${e.clientY + 16}px`;
    angleLabel.hidden = false;
  }

  function eraseAt(erasing: EraseAction, x: number, y: number) {
    const tolerance = 8 / state.view.zoom;
    const next = state.elements.filter((el) => !eraserHits(el, x, y, tolerance));
    if (next.length !== state.elements.length) {
      editor.setElements(next);
      erasing.erased = true;
      editor.requestDraw();
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (editor.editing) {
      editor.finishEditing();
      return;
    }
    canvas.focus();
    const [x, y] = editor.scenePoint(e);
    if (e.button === 1 || (e.button === 0 && editor.spaceDown)) {
      editor.action = { mode: 'pan', lastX: e.clientX, lastY: e.clientY };
      canvas.style.cursor = 'grabbing';
    } else if (e.button !== 0) {
      return;
    } else if (state.tool === 'selection') {
      const tolerance = 6 / state.view.zoom;
      const frame = selectionFrame(editor.selected());
      const handle = handleUnder(x, y);
      // A handle is only ever found on a frame, so `frame` is there whenever `handle` is.
      if (frame && handle === 'rotation') {
        const sel = editor.selected();
        const center: Point = sel.length === 1 ? centerOf(sel[0]) : [frame.box.x + frame.box.width / 2, frame.box.y + frame.box.height / 2];
        editor.action = {
          mode: 'rotate', center, frame, originals: state.elements, delta: 0,
          startPointerAngle: Math.atan2(y - center[1], x - center[0]),
          baseAngle: sel.length === 1 ? normalizeAngle(sel[0].angle) : 0,
        };
      } else if (frame && handle && handle !== 'rotation') {
        editor.action = { mode: 'resize', handle, startX: x, startY: y, box: frame.box, originals: state.elements };
      } else {
        const hit = topElementAt(state.elements, x, y, tolerance);
        if (hit) {
          if (e.shiftKey) {
            if (state.selectedIds.has(hit.id)) state.selectedIds.delete(hit.id);
            else state.selectedIds.add(hit.id);
          } else if (!state.selectedIds.has(hit.id)) {
            state.selectedIds = new Set([hit.id]);
          }
          editor.action = { mode: 'move', startX: x, startY: y, originals: state.elements, moved: false };
        } else {
          if (!e.shiftKey) state.selectedIds.clear();
          editor.action = { mode: 'box', startX: x, startY: y, box: { x, y, width: 0, height: 0 }, keep: new Set(state.selectedIds) };
        }
      }
      editor.updateUi();
    } else if (state.tool === 'text') {
      const pos = placeText(x, y, DEFAULT_FONT_SIZE);
      // Start editing after this click has finished, so the click does not steal focus back.
      setTimeout(() => editor.startEditing({ id: null, ...pos, fontSize: DEFAULT_FONT_SIZE, fontFamily: state.currentFont, style: state.currentStyle }));
      return;
    } else if (state.tool === 'eraser') {
      const erasing: EraseAction = { mode: 'erase', erased: false };
      editor.action = erasing;
      eraseAt(erasing, x, y);
    } else {
      editor.action = { mode: 'draw', startX: x, startY: y, el: createElement(state.tool, x, y, state.currentStyle) };
    }
    canvas.setPointerCapture(e.pointerId);
    editor.requestDraw();
  });

  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    editor.pointerScreen = [e.clientX - r.left, e.clientY - r.top];
    // The same object as editor.action: the cases below update the gesture in place.
    const action = editor.action;
    if (!action) {
      if (state.tool === 'selection' && !editor.spaceDown) {
        canvas.style.cursor = handleUnder(...editor.scenePoint(e)) === 'rotation' ? ROTATE : 'default';
      }
      return;
    }
    // The button was released somewhere we did not see: finish instead of following the cursor.
    if (e.buttons === 0) {
      endAction(e);
      return;
    }
    const [x, y] = editor.scenePoint(e);
    switch (action.mode) {
      case 'pan':
        state.view = pan(state.view, e.clientX - action.lastX, e.clientY - action.lastY);
        action.lastX = e.clientX;
        action.lastY = e.clientY;
        break;
      case 'draw':
        action.el = action.el.type === 'freedraw'
          ? addPoint(action.el, x, y)
          : sizeFromDrag(action.el, action.startX, action.startY, x, y);
        break;
      case 'move': {
        const dx = x - action.startX, dy = y - action.startY;
        if (!action.moved && Math.hypot(dx, dy) * state.view.zoom < 3) break;
        action.moved = true;
        state.elements = action.originals.map((el) => (state.selectedIds.has(el.id) ? move(el, dx, dy) : el));
        break;
      }
      case 'resize': {
        // A lone picture keeps its proportions from the corners unless Shift is held.
        const sel = editor.selected();
        const { handle, box } = action;
        const keep = sel.length === 1 && sel[0].type === 'image' && handle.length === 2 && !e.shiftKey;
        const dx = x - action.startX, dy = y - action.startY;
        if (sel.length === 1) {
          // One element stretches along its own axes, turned or not.
          state.elements = action.originals.map((el) => (state.selectedIds.has(el.id) ? resizeRotated(el, handle, dx, dy, keep) : el));
          break;
        }
        const to = resizeBox(box, handle, dx, dy);
        state.elements = action.originals.map((el) => (state.selectedIds.has(el.id) ? scaleInGroup(el, box, to) : el));
        break;
      }
      case 'box': {
        action.box = {
          x: Math.min(action.startX, x), y: Math.min(action.startY, y),
          width: Math.abs(x - action.startX), height: Math.abs(y - action.startY),
        };
        state.selectedIds = new Set([...action.keep, ...elementsInBox(state.elements, action.box).map((el) => el.id)]);
        editor.updateUi();
        break;
      }
      case 'erase':
        eraseAt(action, x, y);
        break;
      case 'rotate': {
        let delta = Math.atan2(y - action.center[1], x - action.center[0]) - action.startPointerAngle;
        const single = state.selectedIds.size === 1;
        if (e.shiftKey) delta = single ? snapAngle(action.baseAngle + delta) - action.baseAngle : snapAngle(delta);
        action.delta = delta;
        state.elements = rotateElements(action.originals, state.selectedIds, action.center, delta);
        showAngle(single ? action.baseAngle + delta : delta, e);
        break;
      }
    }
    editor.requestDraw();
  });

  function endAction(e?: PointerEvent) {
    const done = editor.action;
    if (!done) return;
    editor.action = null;
    if (e && canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    switch (done.mode) {
      case 'pan':
        canvas.style.cursor = toolCursor(state.tool);
        editor.scheduleAutosave();
        break;
      case 'draw':
        if (!isTooSmall(done.el)) {
          editor.setElements([...state.elements, done.el]);
          // The pen keeps drawing; shapes hand back to the selection tool.
          if (done.el.type !== 'freedraw') {
            state.tool = 'selection';
            canvas.style.cursor = 'default';
            state.selectedIds = new Set([done.el.id]);
          }
          editor.commit();
        }
        break;
      case 'move':
        if (done.moved) editor.commit();
        break;
      case 'resize':
        editor.commit();
        break;
      case 'erase':
        if (done.erased) editor.commit();
        break;
      case 'rotate':
        angleLabel.hidden = true;
        if (state.elements.some((el, i) => el !== done.originals[i] && el.angle !== done.originals[i].angle)) editor.commit();
        else state.elements = done.originals;
        break;
    }
    // Boxes left off during the drag; after the step above is recorded.
    editor.fixTextSizes();
    editor.updateUi();
    editor.requestDraw();
  }
  editor.endAction = endAction;

  canvas.addEventListener('pointerup', endAction);
  canvas.addEventListener('pointerleave', () => { editor.pointerScreen = null; });
  canvas.addEventListener('pointercancel', endAction);
  canvas.addEventListener('lostpointercapture', endAction);

  canvas.addEventListener('dblclick', (e) => {
    if (state.tool !== 'selection') return;
    const [x, y] = editor.scenePoint(e);
    const hit = topElementAt(state.elements, x, y, 6 / state.view.zoom);
    if (hit?.type === 'text') {
      editor.startEditing({ id: hit.id, x: hit.x, y: hit.y, fontSize: hit.fontSize, fontFamily: hit.fontFamily, style: hit, angle: normalizeAngle(hit.angle), center: [hit.width / 2, hit.height / 2] });
    }
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (editor.editing) editor.finishEditing();
    if (e.ctrlKey || e.metaKey) {
      const r = canvas.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * 0.0015);
      state.view = zoomAt(state.view, state.view.zoom * factor, e.clientX - r.left, e.clientY - r.top);
    } else if (e.shiftKey && e.deltaX === 0) {
      state.view = pan(state.view, -e.deltaY, 0);
    } else {
      state.view = pan(state.view, -e.deltaX, -e.deltaY);
    }
    editor.updateUi();
    editor.scheduleAutosave();
    editor.requestDraw();
  }, { passive: false });
}

// ===== not cut yet: editor/commands.ts =====
// Commands: undo / redo, delete, duplicate, select all, stacking order, copying and pasting a style,
// arrow-key nudges and zoom; and the toolbar, zoom and undo / redo buttons.

function installCommands(editor: Editor): void {
  const { state, canvas, history } = editor;

  function undo() {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    if (!history.canUndo()) return;
    editor.setElements(history.undo());
    state.dirty = true;
    editor.afterChange();
    editor.refitText(state.elements);
  }

  function redo() {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    if (!history.canRedo()) return;
    editor.setElements(history.redo());
    state.dirty = true;
    editor.afterChange();
    editor.refitText(state.elements);
  }

  function deleteSelected() {
    if (editor.action || !state.selectedIds.size) return;
    editor.setElements(state.elements.filter((el) => !state.selectedIds.has(el.id)));
    editor.commit();
  }

  function duplicateSelected() {
    if (editor.action) return;
    const copies = editor.selected().map((el) => ({ ...move(el, 10, 10), id: randomId(), seed: randomSeed() }));
    if (!copies.length) return;
    editor.setElements([...state.elements, ...copies]);
    state.selectedIds = new Set(copies.map((el) => el.id));
    editor.commit();
  }

  function selectAll() {
    state.tool = 'selection';
    canvas.style.cursor = 'default';
    state.selectedIds = new Set(state.elements.map((el) => el.id));
    editor.updateUi();
    editor.requestDraw();
  }

  /** Restack the selection with one of the order functions; one undo step when the order changed. */
  function reorder(fn: Reorder) {
    if (editor.action || !state.selectedIds.size) return;
    const next = fn(state.elements, state.selectedIds);
    if (next.every((el, i) => el === state.elements[i])) return;
    editor.setElements(next);
    editor.commit();
  }

  /** Remember the style of `el`, or of the topmost selected element. */
  function copyStyle(el: DrawElement | null) {
    const from = el ?? editor.selected().at(-1);
    if (from) state.copiedStyle = pickStyle(from);
  }

  /** Give the selection the copied style, as far as each type shows it; it also becomes the next style. */
  function pasteStyle() {
    const copied = state.copiedStyle;
    if (editor.action || !copied) return;
    const { fontFamily, ...style } = copied;
    state.currentStyle = { ...state.currentStyle, ...style };
    if (fontFamily) state.currentFont = fontFamily;
    editor.savePrefs();
    const changed: DrawElement[] = [];
    const next = state.elements.map((el) => {
      if (!state.selectedIds.has(el.id)) return el;
      let styled = applyStyleTo(el, copied);
      if (styled === el) return el;
      // The copy has the type of the original, so both are texts here.
      if (styled.type === 'text' && el.type === 'text' && styled.fontFamily !== el.fontFamily) styled = keepTurnedCorner(el, { ...styled, ...measureText(styled, editor.measure) });
      changed.push(styled);
      return styled;
    });
    if (changed.length) {
      editor.setElements(next);
      editor.commit();
      editor.refitText(changed.filter((el) => el.type === 'text'));
    }
    editor.updateUi();
  }

  /** Arrow keys move the selection; the undo step is recorded when the key is released. */
  function nudge(dx: number, dy: number) {
    if (editor.action || !state.selectedIds.size) return;
    editor.setElements(state.elements.map((el) => (state.selectedIds.has(el.id) ? move(el, dx, dy) : el)));
    editor.nudging = true;
    editor.requestDraw();
  }
  function endNudge() {
    if (!editor.nudging) return;
    editor.nudging = false;
    editor.commit();
  }

  function zoomBy(delta: number) {
    const next = Math.round((state.view.zoom + delta) * 10) / 10;
    state.view = zoomAt(state.view, next, window.innerWidth / 2, window.innerHeight / 2);
    editor.updateUi();
    editor.scheduleAutosave();
    editor.requestDraw();
  }

  editor.undo = undo;
  editor.redo = redo;
  editor.deleteSelected = deleteSelected;
  editor.duplicateSelected = duplicateSelected;
  editor.selectAll = selectAll;
  editor.reorder = reorder;
  editor.copyStyle = copyStyle;
  editor.pasteStyle = pasteStyle;
  editor.nudge = nudge;
  editor.endNudge = endNudge;

  $('toolbar').addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('button[data-tool]') : null;
    const tool = btn instanceof HTMLElement ? btn.dataset.tool : undefined;
    if (isTool(tool)) editor.setTool(tool);
    canvas.focus();
  });
  $('zoom-in').addEventListener('click', () => zoomBy(ZOOM_STEP));
  $('zoom-out').addEventListener('click', () => zoomBy(-ZOOM_STEP));
  $('zoom-reset').addEventListener('click', () => zoomBy(1 - state.view.zoom));
  $('undo').addEventListener('click', undo);
  $('redo').addEventListener('click', redo);
}

// ===== not cut yet: editor/files.ts =====
// Files: new, open, save, export as PNG, and loading a scene.

const EXPORT_PADDING = 10;

function installFiles(editor: Editor): void {
  const { state, history, images, api } = editor;

  function loadScene(result: SceneData, filePath: string | null) {
    editor.action = null;
    editor.nudging = false;
    images.replaceAll(result.files ?? {});
    editor.setElements(result.elements);
    state.selectedIds.clear();
    state.background = result.appState.viewBackgroundColor;
    state.view = { zoom: result.appState.zoom, scrollX: result.appState.scrollX, scrollY: result.appState.scrollY };
    state.filePath = filePath;
    state.dirty = false;
    history.reset(state.elements);
    // Boxes in older files were measured in another font.
    editor.refitText(state.elements);
    editor.afterChange();
  }

  /** True when it is fine to replace the drawing: nothing unsaved, or the user saved or chose to discard. */
  async function okToReplace() {
    if (!state.dirty || !api) return true;
    const choice = await api.confirmDiscard();
    if (choice === 'discard') return true;
    if (choice === 'save') {
      await saveFile(false);
      return !state.dirty;
    }
    return false;
  }

  async function newFile() {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    if (!(await okToReplace())) return;
    loadScene({ elements: [], appState: { ...DEFAULT_APP_STATE } }, null);
  }

  async function openFile() {
    if (!api || editor.action) return;
    if (editor.editing) editor.finishEditing();
    if (!(await okToReplace())) return;
    const file = await api.openFile();
    if (!file) return;
    const result = parse(file.text);
    if (!result.ok) {
      editor.toast(`このファイルは開けませんでした（${result.error}）`);
      return;
    }
    loadScene(result, file.path);
  }

  async function saveFile(saveAs: boolean) {
    if (!api) return;
    if (editor.editing) editor.finishEditing();
    const path = await api.saveFile(editor.sceneText(), saveAs ? null : state.filePath);
    if (!path) return;
    state.filePath = path;
    state.dirty = false;
    editor.updateTitle();
  }

  async function exportPng() {
    if (!api) return;
    if (editor.editing) editor.finishEditing();
    const box = unionOuterBounds(state.elements);
    if (!box) {
      editor.toast('書き出す絵がありません');
      return;
    }
    const width = box.width + EXPORT_PADDING * 2, height = box.height + EXPORT_PADDING * 2;
    // Keep the bitmap within what a canvas can hold.
    const scale = Math.min(2, 8000 / Math.max(width, height));
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.ceil(width * scale));
    out.height = Math.max(1, Math.ceil(height * scale));
    const octx = context2d(out);
    const orc = rough.canvas(out);
    octx.fillStyle = state.background;
    octx.fillRect(0, 0, out.width, out.height);
    octx.setTransform(scale, 0, 0, scale, (EXPORT_PADDING - box.x) * scale, (EXPORT_PADDING - box.y) * scale);
    // Pictures of a file that was just opened may still be loading.
    await editor.loadTextFonts(state.elements);
    await images.whenLoaded(state.elements.filter((el) => el.type === 'image').map((el) => el.fileId));
    for (const el of state.elements) drawElement(octx, orc, el, images);
    await api.exportPng(out.toDataURL('image/png'));
  }

  editor.loadScene = loadScene;
  editor.newFile = newFile;
  editor.openFile = openFile;
  editor.saveFile = saveFile;
  editor.exportPng = exportPng;
}

// ===== not cut yet: editor/images.ts =====
// Pictures and the clipboard: taking pictures in (paste, drop, the menu), and copy / cut / paste of shapes.

function installImages(editor: Editor): void {
  const { state, canvas, images, api, textArea } = editor;
  /** Scene point the next paste goes to, set by the right-click menu. */
  let pasteTarget: Point | null = null;

  // Copy, cut and paste always go through the page's clipboard events: keys raise them natively,
  // the menu asks the main process to raise them.
  /** Paste with the next paste event centred on `point` (scene coordinates), or where the mouse is. */
  function pasteAt(point: Point) {
    pasteTarget = point;
    api?.editCommand('paste');
  }
  /** Where pasted things go: the menu's point, else the mouse over the canvas, else the middle of the screen. */
  function takePastePoint(): Point {
    // The mouse is kept in screen pixels, so a pan or zoom since it last moved still lands under it.
    const [sx, sy] = editor.pointerScreen ?? [window.innerWidth / 2, window.innerHeight / 2];
    const point = pasteTarget ?? toScene(state.view, sx, sy);
    pasteTarget = null;
    return point;
  }

  /**
   * Take in pictures ({ bytes: Uint8Array, mimeType }) and place them centred on `center`
   * (scene coordinates), or on the middle of the window when it is null. One undo step for all.
   */
  async function importImages(items: readonly { bytes: Uint8Array<ArrayBuffer>; mimeType: string }[], center: Point | null) {
    if (!items.length) return;
    if (editor.editing) editor.finishEditing();
    const decoded: DecodedImage[] = [];
    for (const item of items) {
      try {
        decoded.push(await decodeImage(item.bytes, item.mimeType));
      } catch (err) {
        // decodeImage throws Errors (and the browser DOMExceptions, which are Errors too).
        editor.toast(err instanceof Error ? err.message : String(err));
      }
    }
    if (!decoded.length) return;
    const visible = { width: window.innerWidth / state.view.zoom, height: window.innerHeight / state.view.zoom };
    const sizes = decoded.map((d) => placementSize(d, visible));
    const at = center ?? toScene(state.view, window.innerWidth / 2, window.innerHeight / 2);
    const spots = placeImages(sizes, at);
    const placed = decoded.map((d, i) => {
      images.add(d.fileId, d.entry);
      return createImageElement(d.fileId, spots[i].x, spots[i].y, sizes[i].width, sizes[i].height);
    });
    editor.setElements([...state.elements, ...placed]);
    state.tool = 'selection';
    canvas.style.cursor = 'default';
    state.selectedIds = new Set(placed.map((el) => el.id));
    editor.commit();
  }

  const fileItems = async (files: readonly File[]) => Promise.all(files.map(async (f) => ({ bytes: new Uint8Array(await f.arrayBuffer()), mimeType: f.type })));

  /** Text being typed, or a field with focus, keeps the ordinary clipboard. */
  const typingTarget = (e: Event) => e.target === textArea || e.target instanceof HTMLInputElement || !!editor.editing;

  function onCopy(e: ClipboardEvent) {
    if (typingTarget(e) || editor.action || !state.selectedIds.size) return;
    e.preventDefault();
    const data = e.clipboardData;
    // NOTE(types): clipboardData is null for a copy / cut event made in script; the old code threw here too,
    // so such a cut deletes nothing.
    if (!data) throw new TypeError('the copy event has no clipboardData');
    data.setData('text/plain', makeClipboard(editor.selected(), images.files()));
    if (e.type === 'cut') editor.deleteSelected();
  }
  document.addEventListener('copy', onCopy);
  document.addEventListener('cut', onCopy);

  document.addEventListener('paste', async (e) => {
    if (typingTarget(e)) return;
    const at = takePastePoint();
    if (editor.action) return;
    const shapes = readClipboard(e.clipboardData?.getData('text/plain') ?? '');
    if (shapes) {
      e.preventDefault();
      for (const [id, entry] of Object.entries(shapes.files)) images.add(id, entry);
      const placed = placePasted(shapes.elements, at);
      editor.setElements([...state.elements, ...placed]);
      editor.setTool('selection');
      state.selectedIds = new Set(placed.map((el) => el.id));
      editor.commit();
      editor.refitText(placed);
      return;
    }
    const files = [...(e.clipboardData?.files ?? [])].filter((f) => isImageMime(f.type));
    if (!files.length) return;
    e.preventDefault();
    await importImages(await fileItems(files), at);
  });

  // Files dropped anywhere must never replace the page.
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());
  canvas.addEventListener('drop', async (e) => {
    if (editor.action) return;
    const all = [...(e.dataTransfer?.files ?? [])];
    const files = all.filter((f) => isImageMime(f.type));
    if (!files.length) {
      if (all.length) editor.toast('画像ファイルだけを取り込めます');
      return;
    }
    await importImages(await fileItems(files), editor.scenePoint(e));
  });

  async function insertImage() {
    if (!api || editor.action) return;
    if (editor.editing) editor.finishEditing();
    const picked = await api.openImages();
    if (!picked) return;
    await importImages(picked.items, null);
    if (picked.tooLarge.length) editor.toast(`20MB を超える画像は取り込めません（${picked.tooLarge.join('、')}）`);
  }

  editor.pasteAt = pasteAt;
  editor.insertImage = insertImage;
}

// ===== not cut yet: editor/contextMenu.ts =====
// The right-click menu's items and wiring (the menu itself is src/contextMenu.ts).

/** True when the clipboard holds shapes of ours or a picture; true as well when it cannot be read. */
async function canPaste() {
  try {
    for (const item of await navigator.clipboard.read()) {
      if (item.types.some((t) => isImageMime(t))) return true;
      if (item.types.includes('text/plain') && readClipboard(await (await item.getType('text/plain')).text())) return true;
    }
    return false;
  } catch {
    return true;
  }
}

function installContextMenu(editor: Editor): void {
  const { state, canvas, api } = editor;
  /** Bumped by every key, press and wheel: a right-click menu still checking the clipboard is then dropped. */
  let menuRequest = 0;

  const contextMenu = createContextMenu($('context-menu'), { onClose: () => canvas.focus() });

  // Copy, cut and paste always go through the page's clipboard events (see images.ts).
  const copySelected = () => api?.editCommand('copy');
  const cutSelected = () => api?.editCommand('cut');

  /** Items for the menu opened on `hit` (or on empty canvas) at scene point `at`. */
  function menuItems(hit: DrawElement | null, at: Point, pastable: boolean): MenuEntry[] {
    const item = (id: string, label: string, keys: string, enabled: boolean, run: () => void): MenuItem => ({ id, label, keys, enabled, run });
    const paste = item('paste', '貼り付け', 'Ctrl+V', pastable, () => editor.pasteAt(at));
    if (!hit) return [paste, item('selectAll', 'すべて選択', 'Ctrl+A', state.elements.length > 0, editor.selectAll)];
    const up = canRaise(state.elements, state.selectedIds), down = canLower(state.elements, state.selectedIds);
    return [
      item('cut', '切り取り', 'Ctrl+X', true, cutSelected),
      item('copy', 'コピー', 'Ctrl+C', true, copySelected),
      paste,
      item('duplicate', '複製', 'Ctrl+D', true, editor.duplicateSelected),
      item('delete', '削除', 'Delete', true, editor.deleteSelected),
      'separator',
      item('front', '最前面へ', 'Ctrl+Shift+↑', up, () => editor.reorder(bringToFront)),
      item('forward', 'ひとつ前へ', 'Ctrl+↑', up, () => editor.reorder(bringForward)),
      item('backward', 'ひとつ後ろへ', 'Ctrl+↓', down, () => editor.reorder(sendBackward)),
      item('back', '最背面へ', 'Ctrl+Shift+↓', down, () => editor.reorder(sendToBack)),
      'separator',
      item('copyStyle', 'スタイルをコピー', 'Ctrl+Alt+C', true, () => editor.copyStyle(hit)),
      item('pasteStyle', 'スタイルを貼り付け', 'Ctrl+Alt+V', !!state.copiedStyle, editor.pasteStyle),
    ];
  }

  canvas.addEventListener('contextmenu', async (e) => {
    e.preventDefault();
    if (editor.editing || editor.action) return;
    editor.endNudge();
    const request = ++menuRequest;
    const at = editor.scenePoint(e);
    const hit = topElementAt(state.elements, at[0], at[1], 6 / state.view.zoom);
    // A shape outside the selection becomes the selection; inside it, the whole selection stays.
    if (!hit) state.selectedIds.clear();
    else if (!state.selectedIds.has(hit.id)) state.selectedIds = new Set([hit.id]);
    editor.updateUi();
    editor.requestDraw();
    const pastable = await canPaste();
    // Something happened while the clipboard was being checked: the user has moved on.
    if (request !== menuRequest || editor.editing || editor.action) return;
    contextMenu.open(menuItems(hit, at, pastable), e.clientX, e.clientY);
  });

  for (const type of ['keydown', 'pointerdown', 'wheel']) window.addEventListener(type, () => { menuRequest++; }, true);
}

// ===== not cut yet: editor/keyboard.ts =====
// The keyboard: shortcuts, tool keys, the space bar for panning and arrow-key nudges.

const TOOL_KEYS: Partial<Record<string, Tool>> = {
  v: 'selection', 1: 'selection', r: 'rectangle', 2: 'rectangle', d: 'diamond', 3: 'diamond',
  o: 'ellipse', 4: 'ellipse', a: 'arrow', 5: 'arrow', l: 'line', 6: 'line',
  p: 'freedraw', 7: 'freedraw', t: 'text', 8: 'text', e: 'eraser', 0: 'eraser',
};

function installKeyboard(editor: Editor): void {
  const { state, canvas, textArea } = editor;

  window.addEventListener('keydown', (e) => {
    if (e.target === textArea) {
      if (e.key === 'Escape') {
        e.preventDefault();
        editor.finishEditing();
      }
      return;
    }
    if (e.target instanceof HTMLInputElement) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    // Any other key ends a run of arrow-key nudges, so it gets its own undo step.
    if (!e.key.startsWith('Arrow')) editor.endNudge();
    if (mod && key === 'z') {
      e.preventDefault();
      if (e.shiftKey) editor.redo();
      else editor.undo();
    } else if (mod && key === 'y') {
      e.preventDefault();
      editor.redo();
    } else if (mod && key === 'd') {
      e.preventDefault();
      editor.duplicateSelected();
    } else if (mod && key === 'a') {
      e.preventDefault();
      editor.selectAll();
    } else if (mod && e.altKey && (key === 'c' || key === 'v')) {
      e.preventDefault();
      if (key === 'c') editor.copyStyle(null);
      else editor.pasteStyle();
    } else if (mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      editor.endNudge();
      if (e.key === 'ArrowUp') editor.reorder(e.shiftKey ? bringToFront : bringForward);
      else editor.reorder(e.shiftKey ? sendToBack : sendBackward);
    } else if (mod || e.altKey) {
      // Leave other shortcuts to the menu.
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      editor.deleteSelected();
    } else if (e.key === 'Escape') {
      state.selectedIds.clear();
      if (state.tool !== 'selection') editor.setTool('selection');
      editor.updateUi();
      editor.requestDraw();
    } else if (e.key === ' ') {
      e.preventDefault();
      editor.spaceDown = true;
      if (!editor.action) canvas.style.cursor = 'grab';
    } else if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      editor.nudge(e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0);
    } else if (TOOL_KEYS[key] && !e.repeat) {
      editor.setTool(TOOL_KEYS[key]);
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.key.startsWith('Arrow')) editor.endNudge();
    if (e.key === ' ') {
      editor.spaceDown = false;
      if (!editor.action) canvas.style.cursor = toolCursor(state.tool);
    }
  });
}

/**
 * Leaving the window lets go of the space bar and ends a nudge. Installed apart from the keys so it
 * runs after the tooltips' own blur handler, as it always has.
 */
function installKeyboardBlur(editor: Editor): void {
  window.addEventListener('blur', () => { editor.spaceDown = false; editor.endNudge(); });
}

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
