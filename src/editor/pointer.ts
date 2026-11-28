// The pointer on the canvas: draw, select, move, resize, turn, erase and pan; the wheel; double-click.
import { DEFAULT_FONT_SIZE, createElement, sizeFromDrag, addPoint, isTooSmall, placeText } from '../core/elements.ts';
import { eraserHits, topElementAt, elementsInBox, pickHandle, resizeBox, move, ROTATION_GAP, resizeRotated, scaleInGroup } from '../core/hit.ts';
import { rotateElements, selectionFrame, snapAngle, normalizeAngle, centerOf } from '../core/rotate.ts';
import { toolCursor, ROTATE } from '../core/cursors.ts';
import { zoomAt, pan } from '../core/view.ts';
import type { Handle } from '../core/hit.ts';
import type { Point } from '../core/types.ts';
import { $ } from './editor.ts';
import type { Editor, EraseAction } from './editor.ts';

export function installPointer(editor: Editor): void {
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
