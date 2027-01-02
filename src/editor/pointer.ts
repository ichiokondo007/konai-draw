// The pointer on the canvas: draw, select, move, resize, turn, erase and pan; the wheel; double-click.
import { DEFAULT_FONT_SIZE, bounds, createElement, sizeFromDrag, squareFromDrag, addPoint, isTooSmall, placeText, styleFor } from '../core/elements.ts';
import { canHoldLabels, labelBoxes, labelPosAt } from '../core/labels.ts';
import { eraserHits, eraserNear, eraserPath, elementsInBox, pickHandle, resizeBox, move, ROTATION_GAP, resizeRotated, scaleInGroup } from '../core/hit.ts';
import { pickAt } from '../core/pick.ts';
import { rotateElements, selectionFrame, snapAngle, normalizeAngle, centerOf, rotatePoint } from '../core/rotate.ts';
import { toolCursor, ROTATE } from '../core/cursors.ts';
import { elementTypeOf, returnsToSelection } from '../core/tools.ts';
import { zoomAt, pan } from '../core/view.ts';
import { BIND_TOLERANCE, anchorAt, anchorTargetAt, bendWay, bindableAt, unbindUnmoved, moveEnd, bindEndTo, bindingOf, curveDots, endPoints, isLinear, insertWaypoint, lineTargetAt, moveCurveHandle, moveWaypoint, placeOnOutline, portAt, pullEnd, rowAt, removeWaypoint, shareOnLine, toggleCurvePoint, waypointHandles } from '../core/bindings.ts';
import { insertOutlinePoint, moveOutlineHandle, moveOutlinePoint, outlineDots, outlineHandleDots, removeOutlinePoint, toggleOutlinePoint } from '../core/curveShape.ts';
import type { OutlineDot } from '../core/curveShape.ts';
import { PORT_DOT } from '../core/ports.ts';
import type { WaypointHandle } from '../core/bindings.ts';
import type { End } from '../core/bindings.ts';
import type { Handle } from '../core/hit.ts';
import { createNote, placeNote, resizeNote } from '../core/wrap.ts';
import { blurIsClick, createBlur } from '../core/blur.ts';
import { createHighlight, highlightIsClick } from '../core/highlight.ts';
import { blockArrowFromDrag, blockArrowIsClick, createBlockArrow, dragBlockArrowHandle, pickBlockArrowHandle } from '../core/blockArrow.ts';
import type { BlockArrowHandle } from '../core/blockArrow.ts';
import { createBrace } from '../core/brace.ts';
import { createEffect, effectFromDrag, effectIsClick, placedEffect } from '../core/effects.ts';
import { bendAt, bendHandle, isShaped, labelInMiddle } from '../core/route.ts';
import { finishFreeshape, placeEnclosure, stepFreeshape } from '../core/freeshape.ts';
import { headedLine, sketchedLine, triangleFrom, withHead } from '../core/sketch.ts';
import { stepPen } from '../core/pen.ts';
import { formToast, reform } from '../core/freeshapeForm.ts';
import type { Binding, DrawElement, NoteElement, Point, TableElement } from '../core/types.ts';
import { cellAt, columnBorderAt, keepCorner, nearTableEdge, resizedTable, rowBorderAt, scaleTable, setColumnWidth, setRowHeight, tabAt, tableFont, tableFontSize } from '../core/table.ts';
import { $, WAYPOINT_GAP, drawnElement, labelTarget } from './editor.ts';
import type { EditTarget, Editor, EraseAction } from './editor.ts';
/** Screen pixels from an elbow's yellow handle that still take it. */
const BEND_REACH = 9;
import { expandToUnits, unitOf, unitsFullyIn } from '../core/groups.ts';
import { GROUP_FRAME_PAD } from '../render/overlay.ts';

/** Screen pixels from a line's end within which a ＜ drawn with the freeshape tool is its head. */
const HEAD_REACH = 16;
/** Said when a freeshape is let go away from where it began. */
const NOT_CLOSED = '描き始めの近くで離すと図形になります';

export function installPointer(editor: Editor): void {
  const { state, canvas } = editor;

  /** Which handle of the selection frame is under the scene point, or null. A lone line has no frame. */
  function handleUnder(x: number, y: number): Handle | 'rotation' | null {
    if (editor.selectedLine()) return null;
    const frame = selectionFrame(editor.selected());
    if (!frame) return null;
    return pickHandle(frame.box, x, y, 8 / state.view.zoom, frame.angle, ROTATION_GAP / state.view.zoom);
  }

  /** Which yellow handle of the lone selected block arrow is under the scene point, or null. */
  function shapeHandleUnder(x: number, y: number): BlockArrowHandle | null {
    const arrow = editor.selectedBlockArrow();
    return arrow ? pickBlockArrowHandle(arrow, x, y, state.view.zoom) : null;
  }

  /** The selection when it is one table, else null. */
  function selectedTable(): TableElement | null {
    const sel = state.selectedIds.size === 1 ? editor.selected() : [];
    return sel.length === 1 && sel[0].type === 'table' ? sel[0] : null;
  }

  /** The column border of the lone selected table under the scene point: the table and the column left of it, or null. */
  function columnBorderUnder(x: number, y: number): { table: TableElement; col: number } | null {
    const table = selectedTable();
    if (!table) return null;
    const col = columnBorderAt(table, x, y, 5 / state.view.zoom);
    return col === null ? null : { table, col };
  }

  /** The row border of the lone selected table under the scene point (its lower line), or null. */
  function rowBorderUnder(x: number, y: number): { table: TableElement; row: number } | null {
    const table = selectedTable();
    if (!table) return null;
    const row = rowBorderAt(table, x, y, 5 / state.view.zoom);
    return row === null ? null : { table, row };
  }

  /** The tab of the lone selected table under the scene point (shown only while nothing is typed), or null. */
  function tabUnder(x: number, y: number) {
    const table = selectedTable();
    if (!table || editor.editing) return null;
    const tab = tabAt(table, x, y, state.view.zoom);
    return tab ? { table, ...tab } : null;
  }

  /** Whole columns (or rows) `a` to `b` of the table chosen. */
  function chooseLines(table: TableElement, kind: 'col' | 'row', a: number, b: number) {
    const last = { row: table.cells.length - 1, col: table.columnWidths.length - 1 };
    state.cellSelection = kind === 'col'
      ? { id: table.id, anchor: { row: 0, col: a }, focus: { row: last.row, col: b } }
      : { id: table.id, anchor: { row: a, col: 0 }, focus: { row: b, col: last.col } };
  }

  const selectedBefore: (string | null)[] = [];

  /**
   * The waypoint dot of the lone selected straight line under the scene point, a turn before a section's
   * middle where they overlap; or null.
   */
  function waypointUnder(x: number, y: number): WaypointHandle | null {
    const line = editor.selectedLine();
    if (!line) return null;
    const reach = 7 / state.view.zoom;
    const near = waypointHandles(line, WAYPOINT_GAP / state.view.zoom).filter((h) => Math.hypot(x - h.point[0], y - h.point[1]) <= reach);
    return near.find((h) => !h.virtual) ?? near[0] ?? null;
  }

  /** The dot of the lone selected curve freeshape under the scene point, a point before a stretch's middle; or null. */
  function outlineDotUnder(x: number, y: number): OutlineDot | null {
    const shape = editor.selectedCurveShape();
    if (!shape) return null;
    const reach = 7 / state.view.zoom;
    const near = outlineDots(shape, WAYPOINT_GAP / state.view.zoom).filter((d) => Math.hypot(x - d.point[0], y - d.point[1]) <= reach);
    return near.find((d) => !d.virtual) ?? near[0] ?? null;
  }

  /** The handle (of the chosen point of the lone selected curve) whose tip is under the scene point; or null. */
  function curveHandleUnder(x: number, y: number): { index: number; which: 'in' | 'out' } | null {
    const active = state.activePoint;
    if (!active) return null;
    const line = editor.selectedLine(), shape = editor.selectedCurveShape();
    const dots = line && line.id === active.id ? curveDots(line, active.index) : shape && shape.id === active.id ? outlineHandleDots(shape, active.index) : [];
    const reach = 7 / state.view.zoom;
    const hit = dots.find((d) => Math.hypot(x - d.tip[0], y - d.tip[1]) <= reach);
    return hit ? { index: hit.index, which: hit.which } : null;
  }

  /** One element changed in place: one undo step (nothing when it is the same). */
  function changeOne(id: string, change: (el: DrawElement) => DrawElement) {
    const next = state.elements.map((el) => (el.id === id ? change(el) : el));
    if (next.every((el, i) => el === state.elements[i])) return;
    editor.setElements(next);
    editor.commit();
  }

  /** The smallest shape that carries texts whose (turned) box holds the scene point (a block inside a frame), or null. */
  function labelHolderAt(x: number, y: number): DrawElement | null {
    let best: DrawElement | null = null, bestArea = Infinity;
    for (let i = state.elements.length - 1; i >= 0; i--) {
      const el = state.elements[i];
      if (!canHoldLabels(el)) continue;
      const angle = normalizeAngle(el.angle);
      const [ux, uy] = angle ? rotatePoint([x, y], centerOf(el), -angle) : [x, y];
      const b = bounds(el);
      if (ux >= b.x && ux <= b.x + b.width && uy >= b.y && uy <= b.y + b.height && b.width * b.height < bestArea) {
        best = el;
        bestArea = b.width * b.height;
      }
    }
    return best;
  }

  /** The top line or arrow whose label's text is under the scene point, or null. */
  function lineLabelAt(x: number, y: number): DrawElement | null {
    for (let i = state.elements.length - 1; i >= 0; i--) {
      const el = state.elements[i];
      if (!isLinear(el) || !el.label) continue;
      if (labelBoxes(el, editor.measure).some((b) => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height)) return el;
    }
    return null;
  }

  /** Which end dot of the lone selected line is under the scene point, or null. */
  function endUnder(x: number, y: number): End | null {
    const line = editor.selectedLine();
    if (!line) return null;
    const size = 8 / state.view.zoom;
    const [start, end] = endPoints(line);
    // The end drawn on top wins where the two dots overlap.
    if (Math.hypot(x - end[0], y - end[1]) <= size) return 'end';
    if (Math.hypot(x - start[0], y - start[1]) <= size) return 'start';
    return null;
  }

  /** The keys held that say how a line's end is tied: Alt puts an anchor, Ctrl (⌘) ties it to nothing. */
  type TieKeys = { alt: boolean; free: boolean };
  const tieKeys = (e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean }): TieKeys => ({ alt: e.altKey, free: e.ctrlKey || e.metaKey });

  /**
   * How a line end let go of here would be tied; never to `except` (what the other end is tied to), nor to the
   * line `self` whose end it is. The same for a line being drawn and for an end dragged:
   * - Ctrl (⌘) held: to nothing — the way out when a shape would catch an end meant to stay free.
   * - Alt held: an anchor — that very point of the shape under it (its outline or its inside, a big shape's
   *   too), before any snapping; on a line, that place along it.
   * - else: a connection point of the shape under it; a line under it, at that place along it; the shape as a
   *   whole (the end then goes where its line meets the outline).
   */
  function tieAt(x: number, y: number, except: string | null, keys: TieKeys, self: string | null): Binding | null {
    if (keys.free) return null;
    const reach = BIND_TOLERANCE / state.view.zoom;
    const onLine = (): Binding | null => {
      const line = lineTargetAt(state.elements, [x, y], reach, self);
      return line && line.id !== except ? { elementId: line.id, at: shareOnLine(line, [x, y]) } : null;
    };
    if (keys.alt) {
      const held = anchorTargetAt(state.elements, [x, y], reach);
      const anchor = held && held.id !== except ? anchorAt(held, [x, y], reach) : null;
      return held && anchor ? { elementId: held.id, anchor } : onLine();
    }
    const found = bindableAt(state.elements, [x, y], reach);
    const shape = found && found.id !== except ? found : null;
    const port = shape ? portAt(shape, [x, y], reach + PORT_DOT) : null;
    if (shape && port) return { elementId: shape.id, port: port.id };
    // By a table's left or right edge: the row at that height.
    const row = shape ? rowAt(shape, [x, y], reach) : null;
    if (shape && row) return { elementId: shape.id, ...row };
    // Deep inside a shape the shape has it; on its outline or off it, a line there does.
    if (shape && !placeOnOutline(shape, [x, y], reach)) return { elementId: shape.id };
    return onLine() ?? (shape ? { elementId: shape.id } : null);
  }

  /** Where the pointer last was (scene), for tying again when Alt or Ctrl is pressed or let go without a move. */
  let lastPoint: Point | null = null;
  /** The end being drawn or dragged tied anew for the keys held now (see tieAt). */
  function retie(keys: TieKeys) {
    const action = editor.action;
    if (!lastPoint || !action) return;
    const [x, y] = lastPoint;
    if (action.mode === 'draw' && isLinear(action.el)) {
      action.tie = tieAt(x, y, action.start, keys, null);
      action.candidate = action.tie?.elementId ?? null;
    } else if (action.mode === 'endpoint' && action.moved) {
      const { id, end } = action;
      const line = action.originals.find((el) => el.id === id);
      if (!line || !isLinear(line)) return;
      const other = bindingOf(line, end === 'start' ? 'end' : 'start');
      action.tie = tieAt(x, y, other?.elementId ?? null, keys, id);
      action.candidate = action.tie?.elementId ?? null;
      const dragged = action.tie ? bindEndTo(moveEnd(line, end, [x, y]), end, action.tie) : pullEnd(action.originals, id, end, [x, y]) ?? line;
      editor.setElements(action.originals.map((el) => (el.id === id ? dragged : el)));
    }
  }
  // Alt or Ctrl pressed or let go while an end is held changes how it would be tied, at once (the mark comes and goes).
  for (const type of ['keydown', 'keyup'] as const) {
    window.addEventListener(type, (e) => {
      if (e.key !== 'Alt' && e.key !== 'Control' && e.key !== 'Meta') return;
      const action = editor.action;
      if (!action || (action.mode !== 'draw' && action.mode !== 'endpoint')) return;
      // Alt let go must not hand the keys to the menu bar in the middle of a drag.
      if (e.key === 'Alt') e.preventDefault();
      retie(tieKeys(e));
      editor.requestDraw();
    });
  }

  /** What to edit to type a note's text; `fresh` for a note placed just now. */
  const noteTarget = (note: NoteElement, fresh: boolean): EditTarget => ({
    id: note.id, note: { fresh }, x: note.x, y: note.y, fontSize: note.fontSize, fontFamily: note.fontFamily, style: note,
  });

  /** A resized note's text wraps again and its height follows (see resizeNote); other elements as they are. */
  const rewrapIfNote = (el: DrawElement, handle: Handle): DrawElement => (el.type === 'note' ? resizeNote(el, editor.measure, handle) : el);
  /** A table stretched in a group keeps its place and scales its columns to its new width; its height follows its text. */
  const refitIfTable = (el: DrawElement): DrawElement => (el.type === 'table' ? scaleTable(el, el.width, el.height, editor.measure) : el);

  /** The elements changed together with `changed` applied to the selection; lines let go of shapes left behind. */
  function changeSelected(from: readonly DrawElement[], changed: (el: DrawElement) => DrawElement) {
    editor.setElements(unbindUnmoved(from.map((el) => (state.selectedIds.has(el.id) ? changed(el) : el)), state.selectedIds));
  }

  const angleLabel = $('angle-label');
  function showAngle(angle: number, e: MouseEvent) {
    const deg = Math.round(normalizeAngle(angle) * 180 / Math.PI) % 360;
    angleLabel.textContent = `${deg}°`;
    angleLabel.style.left = `${e.clientX + 16}px`;
    angleLabel.style.top = `${e.clientY + 16}px`;
    angleLabel.hidden = false;
  }

  /** Erases what the eraser passed over on its way from where it was last to (x, y), not only what lies at (x, y). */
  function eraseAt(erasing: EraseAction, x: number, y: number) {
    const tolerance = 8 / state.view.zoom;
    const from = erasing.last, to: Point = [x, y];
    const path = eraserPath(from, to, tolerance);
    erasing.last = to;
    // Only what the stroke comes near is tried along the way (see eraserNear).
    const next = state.elements.filter((el) => !(eraserNear(el, from, to, tolerance) && path.some(([px, py]) => eraserHits(el, px, py, tolerance))));
    if (next.length !== state.elements.length) {
      editor.setElements(next);
      erasing.erased = true;
      editor.requestDraw();
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    // The lone selected line before each of the last two presses: a double click takes a turn away only from a
    // line that was already selected before it began (its first press may be what selected it).
    selectedBefore.push(editor.selectedLine()?.id ?? editor.selectedCurveShape()?.id ?? null);
    if (selectedBefore.length > 2) selectedBefore.shift();
    if (editor.editing) {
      const typed = editor.editing.cell ? state.elements.find((el) => el.id === editor.editing?.id) : undefined;
      editor.finishEditing();
      // Typing in a cell, a click on another cell of that table chooses it.
      if (typed?.type === 'table' && e.button === 0) {
        const [px, py] = editor.scenePoint(e);
        const now = state.elements.find((el) => el.id === typed.id);
        const cell = now?.type === 'table' ? cellAt(now, px, py) : null;
        if (now?.type === 'table' && cell) {
          state.cellSelection = { id: now.id, anchor: cell, focus: cell };
          editor.updateUi();
          editor.requestDraw();
        }
      }
      // With the text or note tool locked, the same click also starts the next one; otherwise it only finishes.
      if (!((state.tool === 'text' || state.tool === 'note') && state.toolLocked && e.button === 0)) return;
    }
    canvas.focus();
    const [x, y] = editor.scenePoint(e);
    const startPan = () => {
      editor.action = { mode: 'pan', lastX: e.clientX, lastY: e.clientY };
      canvas.style.cursor = 'grabbing';
    };
    if (e.button === 1 || (e.button === 0 && editor.spaceDown)) {
      startPan();
    } else if (e.button !== 0) {
      return;
    } else if (state.tool === 'hand') {
      // The hand only ever moves the view, like Space+drag.
      startPan();
    } else if (state.tool === 'fill') {
      // A click, not a drag: done at once (see fill.ts).
      editor.fillClick(e);
      return;
    } else if (state.tool === 'selection') {
      const tolerance = 6 / state.view.zoom;
      const frame = selectionFrame(editor.selected());
      const handle = handleUnder(x, y);
      const line = editor.selectedLine();
      const end = endUnder(x, y);
      const blockArrow = editor.selectedBlockArrow();
      // The yellow handles sit inside the frame, clear of its handles; where they meet the body, they win.
      const shapeHandle = shapeHandleUnder(x, y);
      const bendPoint = line ? bendHandle(line) : null;
      // An end dot first, then a turn or a section's middle.
      // (Shift+click still adds to or takes from the selection.)
      const way = line && !end && !e.shiftKey ? waypointUnder(x, y) : null;
      // A curve's chosen point's handles come first of all; then a curve freeshape's points (before its frame's handles).
      const curveHandle = e.shiftKey ? null : curveHandleUnder(x, y);
      const curveShape = editor.selectedCurveShape();
      const outlineDot = curveShape && !e.shiftKey ? outlineDotUnder(x, y) : null;
      const curved = line ?? curveShape;
      if (curved && curveHandle) {
        editor.action = { mode: 'curveHandle', id: curved.id, ...curveHandle, startX: x, startY: y, original: curved, originals: state.elements, moved: false };
      } else if (curveShape && outlineDot) {
        // A point pressed is the chosen one: its handles show. (A stretch's middle becomes a point once dragged.)
        if (!outlineDot.virtual) state.activePoint = { id: curveShape.id, index: outlineDot.index };
        editor.action = { mode: 'outlinePoint', id: curveShape.id, index: outlineDot.index, insert: outlineDot.virtual, startX: x, startY: y, original: curveShape, originals: state.elements, moved: false };
      // An end dot comes first where they meet (a short elbow).
      } else if (line && way) {
        if (!way.virtual && isShaped(line)) state.activePoint = { id: line.id, index: way.index };
        editor.action = { mode: 'waypoint', id: line.id, index: way.index, insert: way.virtual, startX: x, startY: y, original: line, originals: state.elements, moved: false };
      } else if (line && !end && bendPoint && Math.hypot(x - bendPoint[0], y - bendPoint[1]) <= BEND_REACH / state.view.zoom) {
        editor.action = { mode: 'bend', id: line.id, original: line, way: bendWay(state.elements, line.id), originals: state.elements, moved: false };
      } else if (blockArrow && shapeHandle) {
        editor.action = { mode: 'adjust', id: blockArrow.id, handle: shapeHandle, startX: x, startY: y, original: blockArrow, originals: state.elements, moved: false };
      // An end dot is only ever found on the lone selected line, so `line` is there whenever `end` is.
      } else if (line && end) {
        // A shaped curve's end pressed is its chosen point (its handle shows).
        if (isShaped(line)) state.activePoint = { id: line.id, index: end === 'start' ? 0 : line.points.length - 1 };
        editor.action = { mode: 'endpoint', id: line.id, end, startX: x, startY: y, originals: state.elements, candidate: null, moved: false };
      // A column border of the lone selected table (its right edge too, before the frame's side handle there).
      // The lone selected table's tabs: a tab chooses its column or row (Shift: on to it; a drag: on along them);
      // a tab's border is dragged as the line it ends at.
      } else if (!handle && tabUnder(x, y)) {
        const tab = tabUnder(x, y);
        if (tab?.border) {
          editor.action = tab.kind === 'col'
            ? { mode: 'column', id: tab.table.id, col: tab.index, startX: x, startY: y, original: tab.table, originals: state.elements, moved: false }
            : { mode: 'row', id: tab.table.id, row: tab.index, startX: x, startY: y, original: tab.table, originals: state.elements, moved: false };
        } else if (tab) {
          const cells = state.cellSelection;
          const from = e.shiftKey && cells?.id === tab.table.id ? (tab.kind === 'col' ? cells.anchor.col : cells.anchor.row) : tab.index;
          chooseLines(tab.table, tab.kind, from, tab.index);
          editor.action = { mode: 'tabs', id: tab.table.id, kind: tab.kind, start: from };
        }
      // (The frame's handles win over a column border, but for the right side's: there the last column widens.)
      } else if (!e.shiftKey && (!handle || handle === 'e') && columnBorderUnder(x, y)) {
        const border = columnBorderUnder(x, y);
        if (border) editor.action = { mode: 'column', id: border.table.id, col: border.col, startX: x, startY: y, original: border.table, originals: state.elements, moved: false };
      // (The frame's top and bottom handles win over a row border: they scale every row.)
      } else if (!e.shiftKey && !handle && rowBorderUnder(x, y)) {
        const border = rowBorderUnder(x, y);
        if (border) editor.action = { mode: 'row', id: border.table.id, row: border.row, startX: x, startY: y, original: border.table, originals: state.elements, moved: false };
      // A handle is only ever found on a frame, so `frame` is there whenever `handle` is.
      } else if (frame && handle === 'rotation') {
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
        const hit = pickAt(state.elements, x, y, tolerance, editor.measure);
        // A click on something outside the entered group, or on empty space outside its frame, comes out of it
        // (empty space inside the frame does not, so a double click inside an unfilled shape there still works).
        if (state.editingGroupId !== null) {
          const box = editor.enteredGroupBox();
          // The frame is drawn GROUP_FRAME_PAD screen pixels out; its band counts as inside.
          const pad = GROUP_FRAME_PAD / state.view.zoom;
          const inFrame = !!box && x >= box.x - pad && x <= box.x + box.width + pad && y >= box.y - pad && y <= box.y + box.height + pad;
          if (hit ? !(hit.groupIds ?? []).includes(state.editingGroupId) : !inFrame) editor.leaveGroup();
        }
        // The lone selected table: a press on a cell while cells are chosen chooses again (Shift: up to it) and a
        // drag runs over cells; near its outline it moves as any shape. Without chosen cells, a click (not a drag)
        // chooses the cell.
        const table = selectedTable();
        const onTable = table && hit && hit.id === table.id ? table : null;
        const cell = onTable ? cellAt(onTable, x, y) : null;
        const cells = state.cellSelection;
        if (onTable && cell && cells?.id === onTable.id && !nearTableEdge(onTable, x, y, 6 / state.view.zoom)) {
          state.cellSelection = e.shiftKey ? { ...cells, focus: cell } : { id: onTable.id, anchor: cell, focus: cell };
          editor.action = { mode: 'cells', id: onTable.id };
        } else if (hit) {
          if (e.shiftKey) {
            // Shift adds or takes away the whole unit (a group's members together).
            const unit = expandToUnits(state.elements, [hit.id], state.editingGroupId);
            const ids = [...state.selectedIds];
            editor.select(state.selectedIds.has(hit.id) ? ids.filter((id) => !unit.has(id)) : [...ids, ...unit]);
          } else if (!state.selectedIds.has(hit.id)) {
            editor.select([hit.id]);
          }
          editor.action = { mode: 'move', startX: x, startY: y, originals: state.elements, moved: false, ...(onTable && cell && !e.shiftKey ? { cellClick: { id: onTable.id, cell } } : {}) };
        } else {
          if (!e.shiftKey) editor.select([]);
          editor.action = { mode: 'box', startX: x, startY: y, box: { x, y, width: 0, height: 0 }, keep: new Set(state.selectedIds) };
        }
      }
      editor.updateUi();
    } else if (state.tool === 'text') {
      const pos = placeText(x, y, DEFAULT_FONT_SIZE);
      // Start editing after this click has finished, so the click does not steal focus back.
      setTimeout(() => editor.startEditing({ id: null, ...pos, fontSize: DEFAULT_FONT_SIZE, fontFamily: state.currentFont, style: styleFor('text', state.currentStyle) }));
      return;
    } else if (state.tool === 'note') {
      // Sized by the drag; a click gets the usual size when it ends (see placeNote).
      const el = { ...createNote(x, y, state.currentNoteStyle, Date.now()), width: 0, height: 0 };
      editor.action = { mode: 'draw', startX: x, startY: y, el, start: null, candidate: null };
    } else if (state.tool === 'blur') {
      const el = createBlur(x, y, state.currentBlurStyle);
      editor.action = { mode: 'draw', startX: x, startY: y, el, start: null, candidate: null };
    } else if (state.tool === 'highlight') {
      const el = createHighlight(x, y, state.currentHighlightStyle);
      editor.action = { mode: 'draw', startX: x, startY: y, el, start: null, candidate: null, straight: e.shiftKey };
    } else if (state.tool === 'blockArrow') {
      const el = createBlockArrow(x, y, state.currentStyle, state.currentBlockArrowStyle);
      editor.action = { mode: 'draw', startX: x, startY: y, el, start: null, candidate: null };
    } else if (state.tool === 'brace') {
      // Sized by the drag as a rectangle is; it faces the next brace's way.
      const el = createBrace(x, y, state.currentStyle, state.currentBraceStyle);
      editor.action = { mode: 'draw', startX: x, startY: y, el, start: null, candidate: null };
    } else if (state.tool === 'effect') {
      // Sized by the drag as a rectangle is (Shift: in its kind's proportions); a click places its usual size.
      const el = createEffect(x, y, state.currentEffectKind, state.currentStyle);
      editor.action = { mode: 'draw', startX: x, startY: y, el, start: null, candidate: null };
    } else if (state.tool === 'eraser') {
      const erasing: EraseAction = { mode: 'erase', erased: false, last: [x, y] };
      editor.action = erasing;
      eraseAt(erasing, x, y);
    } else {
      // The triangle is a rectangle drawn as one (see shapes.ts); the circle, an ellipse kept as wide as high (`round`).
      const plain = createElement(elementTypeOf(state.tool), x, y, state.currentStyle);
      const made: DrawElement = state.tool === 'triangle' && plain.type === 'rectangle' ? { ...plain, shape: 'triangle' } : plain;
      // A line or arrow takes the next route and corners, and the arrowhead size when it is not the usual one.
      const { arrowheadSize, ...lineStyle } = state.currentLineStyle;
      // A pen stroke takes the next なめらか (written only when picked).
      const el = isLinear(made) ? { ...made, ...lineStyle, ...(arrowheadSize === 'medium' ? {} : { arrowheadSize }) }
        : made.type === 'freedraw' && state.currentPenStyle.smooth ? { ...made, smooth: true } : made;
      const startTie = isLinear(el) ? tieAt(x, y, null, tieKeys(e), null) : null;
      lastPoint = [x, y];
      editor.action = { mode: 'draw', startX: x, startY: y, el, start: startTie?.elementId ?? null, candidate: null, startTie, round: state.tool === 'circle' };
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
        const [hx, hy] = editor.scenePoint(e);
        const over = handleUnder(hx, hy);
        const tab = over ? null : tabUnder(hx, hy);
        canvas.style.cursor = over === 'rotation' ? ROTATE
          : tab ? (tab.border ? (tab.kind === 'col' ? 'col-resize' : 'row-resize') : 'pointer')
          : !(over && over.length === 2) && columnBorderUnder(hx, hy) ? 'col-resize'
          : !(over && over.length === 2) && rowBorderUnder(hx, hy) ? 'row-resize' : 'default';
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
        // A block arrow points the way it is dragged (see blockArrowFromDrag).
        if (action.el.type === 'freedraw') {
          // Shift held: straight from where it went down (see stepPen).
          const step = stepPen(action.el, x, y, e.shiftKey, action.anchor ?? null);
          action.el = step.el;
          action.anchor = step.anchor;
        }
        else if (action.el.type === 'freeshape') {
          // Shift held: a straight edge from where it went down (see stepFreeshape).
          const step = stepFreeshape(action.el, x, y, e.shiftKey, action.anchor ?? null);
          action.el = step.el;
          action.anchor = step.anchor;
        }
        else if (action.el.type === 'highlight') {
          // The whole trail is kept; Shift (as it is now) only says how it is shown and, when let go, made.
          action.el = addPoint(action.el, x, y);
          action.straight = e.shiftKey;
        }
        else if (action.el.type === 'blockArrow') action.el = blockArrowFromDrag(action.el, action.startX, action.startY, x, y, state.view.zoom);
        else if (action.el.type === 'effect') action.el = effectFromDrag(action.el, action.startX, action.startY, x, y, e.shiftKey);
        else if (action.round) action.el = squareFromDrag(action.el, action.startX, action.startY, x, y);
        else action.el = sizeFromDrag(action.el, action.startX, action.startY, x, y);
        // Both ends never connect to the same shape.
        lastPoint = [x, y];
        if (isLinear(action.el)) retie(tieKeys(e));
        break;
      case 'move': {
        const dx = x - action.startX, dy = y - action.startY;
        if (!action.moved && Math.hypot(dx, dy) * state.view.zoom < 3) break;
        action.moved = true;
        changeSelected(action.originals, (el) => move(el, dx, dy));
        // Over the scratchpad, it is shown as taking what is dragged.
        editor.scratchpadAim(e);
        break;
      }
      case 'endpoint': {
        if (!action.moved && Math.hypot(x - action.startX, y - action.startY) * state.view.zoom < 3) break;
        action.moved = true;
        const { id, end } = action;
        const line = action.originals.find((el) => el.id === id);
        if (!line || !isLinear(line)) break;
        lastPoint = [x, y];
        retie(tieKeys(e));
        break;
      }
      case 'waypoint': {
        // A turn follows the pointer; a section's middle becomes a turn once dragged (a click adds nothing).
        if (!action.moved && Math.hypot(x - action.startX, y - action.startY) * state.view.zoom < 3) break;
        action.moved = true;
        const p: Point = [x, y];
        const turned = action.insert ? insertWaypoint(action.original, action.index, p) : moveWaypoint(action.original, action.index, p);
        editor.setElements(action.originals.map((el) => (el.id === action.id ? turned : el)));
        // A point put into a curve is its chosen point from then on.
        if (action.insert && action.original.route === 'curve') state.activePoint = { id: action.id, index: action.index };
        break;
      }
      case 'outlinePoint': {
        if (!action.moved && Math.hypot(x - action.startX, y - action.startY) * state.view.zoom < 3) break;
        action.moved = true;
        const p: Point = [x, y];
        const shaped = action.insert ? insertOutlinePoint(action.original, action.index, p) : moveOutlinePoint(action.original, action.index, p);
        editor.setElements(action.originals.map((el) => (el.id === action.id ? shaped : el)));
        if (action.insert) state.activePoint = { id: action.id, index: action.index };
        break;
      }
      case 'curveHandle': {
        // The handle's tip follows the pointer; the other side turns with it unless Alt is held (a corner).
        if (!action.moved && Math.hypot(x - action.startX, y - action.startY) * state.view.zoom < 2) break;
        action.moved = true;
        const o = action.original;
        const bent = isLinear(o) ? moveCurveHandle(o, action.index, action.which, [x, y], !e.altKey) : moveOutlineHandle(o, action.index, action.which, [x, y], !e.altKey);
        editor.setElements(action.originals.map((el) => (el.id === action.id ? bent : el)));
        break;
      }
      case 'bend': {
        // The elbow's middle section follows the pointer across; its ends stay.
        action.moved = true;
        const bent = { ...labelInMiddle(action.original), bend: bendAt(action.original, [x, y], action.way) };
        editor.setElements(action.originals.map((el) => (el.id === action.id ? bent : el)));
        break;
      }
      case 'adjust': {
        if (!action.moved && Math.hypot(x - action.startX, y - action.startY) * state.view.zoom < 1) break;
        action.moved = true;
        const adjusted = dragBlockArrowHandle(action.original, action.handle, x - action.startX, y - action.startY);
        editor.setElements(action.originals.map((el) => (el.id === action.id ? adjusted : el)));
        break;
      }
      case 'cells': {
        const table = state.elements.find((el) => el.id === action.id);
        const cell = table?.type === 'table' ? cellAt(table, x, y) : null;
        if (cell && state.cellSelection?.id === action.id) state.cellSelection = { ...state.cellSelection, focus: cell };
        break;
      }
      case 'column': {
        // The pointer's move along the table's own width (turned tables too).
        const angle = normalizeAngle(action.original.angle);
        const [ldx] = angle ? rotatePoint([x - action.startX, y - action.startY], [0, 0], -angle) : [x - action.startX];
        action.moved = action.moved || ldx !== 0;
        // A turned table keeps its top-left corner where it is on screen.
        const widened = keepCorner(action.original, setColumnWidth(action.original, action.col, action.original.columnWidths[action.col] + ldx, editor.measure));
        editor.setElements(action.originals.map((el) => (el.id === action.id ? widened : el)));
        break;
      }
      case 'row': {
        const angle = normalizeAngle(action.original.angle);
        const [, ldy] = angle ? rotatePoint([x - action.startX, y - action.startY], [0, 0], -angle) : [0, y - action.startY];
        action.moved = action.moved || ldy !== 0;
        const taller = keepCorner(action.original, setRowHeight(action.original, action.row, action.original.rowHeights[action.row] + ldy, editor.measure));
        editor.setElements(action.originals.map((el) => (el.id === action.id ? taller : el)));
        break;
      }
      case 'tabs': {
        const table = selectedTable();
        const tab = table ? tabAt(table, x, y, state.view.zoom) : null;
        // Along the tabs (or past their ends): the column or row under the pointer, kept inside the table.
        const cell = table ? cellAt(table, x, y) : null;
        const index = tab && tab.kind === action.kind ? tab.index : cell ? (action.kind === 'col' ? cell.col : cell.row) : null;
        if (table && index !== null) chooseLines(table, action.kind, action.start, index);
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
          // A table scales its columns to the new width; the corner away from the handle stays.
          changeSelected(action.originals, (el) => (el.type === 'table'
            ? resizedTable(el, handle === 'n' || handle === 's' ? el.width : resizeRotated(el, handle, dx, dy).width, handle.includes('w'), editor.measure,
              handle === 'e' || handle === 'w' ? 0 : resizeRotated(el, handle, dx, dy).height, handle.includes('n'))
            : rewrapIfNote(resizeRotated(el, handle, dx, dy, keep), handle)));
          break;
        }
        const to = resizeBox(box, handle, dx, dy);
        // In a group a note grows down from its top, as the text does.
        const vertical = handle.includes('n') || handle.includes('s');
        changeSelected(action.originals, (el) => refitIfTable(rewrapIfNote(scaleInGroup(el, box, to), vertical ? 's' : 'e')));
        break;
      }
      case 'box': {
        action.box = {
          x: Math.min(action.startX, x), y: Math.min(action.startY, y),
          width: Math.abs(x - action.startX), height: Math.abs(y - action.startY),
        };
        // A group is taken only when all of it is inside the box.
        editor.select([...action.keep, ...unitsFullyIn(state.elements, new Set(elementsInBox(state.elements, action.box).map((el) => el.id)), state.editingGroupId)]);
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
        editor.setElements(unbindUnmoved(rotateElements(action.originals, state.selectedIds, action.center, delta), state.selectedIds));
        showAngle(single ? action.baseAngle + delta : delta, e);
        break;
      }
    }
    editor.requestDraw();
  });

  /** A blur, block arrow or highlight under 3 screen pixels both ways, or any other element too small to keep: nothing is made. */
  function drawnIsClick(el: DrawElement): boolean {
    if (el.type === 'blur') return blurIsClick(el, state.view.zoom);
    if (el.type === 'highlight') return highlightIsClick(el, state.view.zoom);
    if (el.type === 'blockArrow') return blockArrowIsClick(el, state.view.zoom);
    return isTooSmall(el);
  }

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
        if (done.el.type === 'note') {
          // A note is placed even by a click, and its text is typed at once.
          const note = placeNote(done.el, editor.measure, state.view.zoom);
          editor.setElements([...state.elements, note]);
          if (returnsToSelection('note', state.toolLocked)) {
            state.tool = 'selection';
            canvas.style.cursor = 'default';
            editor.select([note.id]);
          }
          // Recorded when its text is put in (see text.ts), so placing and typing is one undo step.
          // Started after this click has finished, so the click does not take the focus back.
          setTimeout(() => editor.startEditing(noteTarget(note, true)));
        } else if (done.el.type === 'freeshape') {
          // Closed when let go near its start; let go elsewhere, nothing is made and the toast says how.
          const end = finishFreeshape(done.el, state.view.zoom);
          if (end.kind === 'click') break;
          const handBack = (id: string) => {
            if (!returnsToSelection('freeshape', state.toolLocked)) return;
            state.tool = 'selection';
            canvas.style.cursor = 'default';
            editor.select([id]);
          };
          const stroke = done.el.points.map(([px, py]): Point => [done.el.x + px, done.el.y + py]);
          // A ＜ on the end of a line: that line is an arrow (see sketch.ts).
          const headed = headedLine(state.elements, stroke, HEAD_REACH / state.view.zoom);
          // (On an end that has its head, or a curve's or an elbow's: nothing, and nothing said.)
          if (headed?.there) break;
          if (headed) {
            changeOne(headed.id, (el) => (isLinear(el) ? withHead(el, headed.end) : el));
            handBack(headed.id);
            break;
          }
          if (end.kind === 'open') {
            // Straight: a line, or an arrow when its head was drawn with it. Anything else: nothing, and the toast says how.
            const line = sketchedLine(stroke, 1 / state.view.zoom);
            if (!line) { editor.toast(NOT_CLOSED); break; }
            const made = sizeFromDrag(createElement(line.arrow ? 'arrow' : 'line', line.from[0], line.from[1], state.currentStyle), line.from[0], line.from[1], line.to[0], line.to[1]);
            if (!line.arrow || !isLinear(made)) {
              // A line keeps the tool, so its head can be drawn next.
              editor.setElements([...state.elements, made]);
              editor.commit();
              break;
            }
            // As a triangle: the pen line as drawn first, then the arrow, a step of its own (undo gives the line as drawn).
            const { x, y, width, height, points } = done.el;
            const hand: DrawElement = { ...createElement('freedraw', x, y, state.currentStyle), id: made.id, width, height, points };
            const { arrowheadSize } = state.currentLineStyle;
            const arrow: DrawElement = { ...made, endArrowhead: 'triangle', ...(arrowheadSize === 'medium' ? {} : { arrowheadSize }) };
            editor.setElements([...state.elements, hand]);
            handBack(arrow.id);
            editor.commit();
            editor.setElements(state.elements.map((el) => (el.id === arrow.id ? arrow : el)));
            editor.commit();
            break;
          }
          // Made in the next freeshape's form (said so when it could not be).
          const { form: asked, roundCorners } = state.currentFreeshapeStyle;
          const drawn = { ...end.el, roundCorners };
          // Three straight sides: a triangle. (Not when an ellipse or a curve was asked for.)
          const triangle = asked === 'ellipse' || asked === 'curve' ? null : triangleFrom(drawn);
          const made = triangle || asked === 'hand' ? { el: drawn, form: asked } : reform(drawn, asked);
          const told = formToast(asked, made.form);
          if (told) editor.toast(told);
          editor.setElements(placeEnclosure(state.elements, made.el));
          handBack(end.el.id);
          editor.commit();
          if (triangle) {
            // A step of its own: undo gives the shape as it was drawn.
            editor.setElements(state.elements.map((el) => (el.id === triangle.id ? triangle : el)));
            editor.commit();
          }
        } else if (done.el.type === 'effect') {
          // A click places the usual size centred on it; a drag, the box dragged.
          const made = effectIsClick(done.el, state.view.zoom) ? placedEffect(done.el, done.startX, done.startY) : done.el;
          editor.setElements([...state.elements, made]);
          if (returnsToSelection('effect', state.toolLocked)) {
            state.tool = 'selection';
            canvas.style.cursor = 'default';
            editor.select([made.id]);
          }
          editor.commit();
        } else {
          // The keys held when letting go say how the end is tied (Alt: an anchor; Ctrl: the line is tied to
          // nothing at either end). Shift held then (or last seen, with no event): a highlight is straight.
          if (e && isLinear(done.el)) retie(tieKeys(e));
          const made = drawnElement({ ...done, ...(e && (e.ctrlKey || e.metaKey) ? { start: null, candidate: null, startTie: null, tie: null } : {}), straight: e ? e.shiftKey : done.straight });
          // A line is measured as drawn, before its ends go onto shapes; a highlight as it is made.
          if (drawnIsClick(done.el.type === 'highlight' ? made : done.el)) break;
          editor.setElements([...state.elements, made]);
          // The pen and the highlighter keep drawing; shapes hand back to the selection tool unless the tool is locked.
          if (returnsToSelection(done.el.type, state.toolLocked)) {
            state.tool = 'selection';
            canvas.style.cursor = 'default';
            editor.select([done.el.id]);
          }
          editor.commit();
        }
        break;
      case 'waypoint':
      case 'outlinePoint':
        // Alt held on a point pressed and let go where it was: a corner becomes smooth, a smooth point a corner.
        if (!done.moved && !done.insert && e?.altKey) {
          editor.setElements(done.originals);
          const { index } = done;
          changeOne(done.id, (el) => (isLinear(el) ? toggleCurvePoint(el, index) : el.type === 'freeshape' ? toggleOutlinePoint(el, index) : el));
          break;
        }
        if (done.moved && state.elements.some((el, i) => el !== done.originals[i])) editor.commit();
        else editor.setElements(done.originals);
        break;
      case 'curveHandle':
      case 'bend':
      case 'adjust':
      case 'column':
      case 'row':
        // One undo step per drag, and none when the shares came back to where they were.
        if (done.moved && state.elements.some((el, i) => el !== done.originals[i])) editor.commit();
        else editor.setElements(done.originals);
        break;
      case 'move':
        // Let go over the scratchpad: what was dragged is kept there, and stays in the drawing where it was.
        if (done.moved && e?.type === 'pointerup' && editor.scratchpadAim(e)) {
          editor.setElements(done.originals);
          void editor.keepInScratchpad();
        } else if (done.moved) editor.commit();
        else if (done.cellClick && state.selectedIds.size === 1 && state.selectedIds.has(done.cellClick.id)) {
          state.cellSelection = { id: done.cellClick.id, anchor: done.cellClick.cell, focus: done.cellClick.cell };
        }
        break;
      case 'cells':
      case 'tabs':
        break;
      case 'endpoint':
        if (done.moved && e) retie(tieKeys(e));
        if (done.moved) editor.commit();
        // Alt held on a shaped curve's end pressed and let go where it was: its handle comes and goes.
        else if (e?.altKey) changeOne(done.id, (el) => (isLinear(el) && isShaped(el) ? toggleCurvePoint(el, done.end === 'start' ? 0 : el.points.length - 1) : el));
        break;
      case 'resize':
        editor.commit();
        break;
      case 'erase':
        if (done.erased) editor.commit();
        break;
      case 'rotate':
        angleLabel.hidden = true;
        // Turned at all (an elbow or curve takes its turn into its points, its angle staying 0).
        if (done.delta !== 0 && state.elements.some((el, i) => el !== done.originals[i])) editor.commit();
        else editor.setElements(done.originals);
        break;
    }
    editor.scratchpadAim(null);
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
    // A double click on a turn of the lone selected line takes it away.
    const way = waypointUnder(x, y);
    const line = editor.selectedLine();
    if (way && !way.virtual && line && selectedBefore[0] === line.id) {
      state.activePoint = null;
      changeOne(line.id, () => removeWaypoint(line, way.index));
      editor.updateUi();
      editor.requestDraw();
      return;
    }
    // The same on a point of the lone selected curve freeshape (three points are the fewest).
    const dot = outlineDotUnder(x, y);
    const curveShape = editor.selectedCurveShape();
    if (dot && !dot.virtual && curveShape && selectedBefore[0] === curveShape.id) {
      state.activePoint = null;
      if (curveShape.points.length <= 3) editor.toast('点は 3 つより減らせません');
      changeOne(curveShape.id, () => removeOutlinePoint(curveShape, dot.index));
      editor.updateUi();
      editor.requestDraw();
      return;
    }
    const hit = pickAt(state.elements, x, y, 6 / state.view.zoom, editor.measure);
    // A double click on a group goes into it and chooses the one clicked (or the inner group it is in); the
    // texts are edited by the next double click, once the clicked one is alone.
    const grouped = lineLabelAt(x, y) ?? hit ?? labelHolderAt(x, y);
    if (grouped) {
      const unit = unitOf(grouped, state.editingGroupId);
      // A group left with one member is no more than that member: its text is edited at once.
      if (unit.kind === 'group' && state.elements.filter((el) => el.groupIds?.includes(unit.id)).length > 1) {
        editor.enterGroup(unit.id);
        editor.select([grouped.id]);
        editor.updateUi();
        editor.requestDraw();
        return;
      }
    }
    // A table: the cell double-clicked is typed in (and chosen).
    if (hit?.type === 'table') {
      const cell = cellAt(hit, x, y);
      if (cell) {
        editor.select([hit.id]);
        state.cellSelection = { id: hit.id, anchor: cell, focus: cell };
        editor.startEditing({ id: hit.id, cell, x: hit.x, y: hit.y, fontSize: tableFontSize(hit), fontFamily: tableFont(hit), style: hit });
        return;
      }
    }
    // A Mermaid diagram: its text, in the editor.
    if (hit?.type === 'mermaid') {
      editor.select([hit.id]);
      editor.openMermaidEditor(hit.id);
      return;
    }
    // A shape: the text at the position double-clicked (its unturned box cut in nine), inside it even where it
    // has no background; a line: its label.
    // A line's label is hit on its text too; inside nothing, the innermost shape that can carry text.
    const holder = lineLabelAt(x, y) ?? (hit && (canHoldLabels(hit) || isLinear(hit)) ? hit : hit ? null : labelHolderAt(x, y));
    if (holder && hit?.type !== 'text' && hit?.type !== 'note') {
      editor.select([holder.id]);
      const angle = normalizeAngle(holder.angle);
      const [ux, uy] = angle ? rotatePoint([x, y], centerOf(holder), -angle) : [x, y];
      editor.startEditing(labelTarget(holder, isLinear(holder) ? 'line' : labelPosAt(bounds(holder), ux, uy)));
      return;
    }
    if (hit?.type === 'text') {
      editor.startEditing({ id: hit.id, x: hit.x, y: hit.y, fontSize: hit.fontSize, fontFamily: hit.fontFamily, style: hit, angle: normalizeAngle(hit.angle), center: [hit.width / 2, hit.height / 2] });
    } else if (hit?.type === 'note') {
      editor.select([hit.id]);
      editor.startEditing(noteTarget(hit, false));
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
