// The right-click menu's items and wiring (the menu itself is src/contextMenu.ts).
import { canBeFreeCurve, toFreeCurve } from '../core/curveShape.ts';
import { isImageMime } from '../core/images.ts';
import { pickAt } from '../core/pick.ts';
import { canRaise, canLower } from '../core/order.ts';
import { readClipboard } from '../core/clipboard.ts';
import { selectionFrame, insideFrame } from '../core/rotate.ts';
import { createContextMenu } from '../contextMenu.ts';
import type { MenuEntry, MenuItem } from '../contextMenu.ts';
import type { DrawElement, Point } from '../core/types.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';
import { selectedUnits } from '../core/groups.ts';
import { kindOf } from '../core/kindHeld.ts';
import { MAX_COLUMNS, MAX_ROWS, cellAt, rangeOf } from '../core/table.ts';
import type { CellRange, TableCommand } from '../core/table.ts';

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

export function installContextMenu(editor: Editor): void {
  const { state, canvas, api } = editor;
  /** Bumped by every key, press and wheel: a right-click menu still checking the clipboard is then dropped. */
  let menuRequest = 0;

  const contextMenu = createContextMenu($('context-menu'), { onClose: () => canvas.focus() });

  // Copy, cut and paste always go through the page's clipboard events (see images.ts).
  const copySelected = () => api?.editCommand('copy');
  const cutSelected = () => api?.editCommand('cut');

  /** True when scene point `at` is inside the frame drawn round the selection (a lone line shows no frame). */
  function inSelectionFrame(at: Point) {
    if (editor.selectedLine()) return false;
    const frame = selectionFrame(editor.selected());
    return !!frame && insideFrame(frame, at);
  }

  /** The selected shapes that can be (see toFreeCurve) made free curves in place: one undo step. */
  function toFreeCurves() {
    editor.setElements(state.elements.map((el) => (state.selectedIds.has(el.id) ? toFreeCurve(el) ?? el : el)));
    editor.commit();
    editor.updateUi();
    editor.requestDraw();
  }

  /**
   * Items for the menu opened at scene point `at`: on `hit` or inside the selection frame (`onSelection`)
   * the selection's menu, else the empty canvas's.
   */
  function menuItems(hit: DrawElement | null, onSelection: boolean, at: Point, pastable: boolean): MenuEntry[] {
    const item = (id: string, label: string, keys: string, enabled: boolean, run: () => void): MenuItem => ({ id, label, keys, enabled, run });
    const paste = item('paste', '貼り付け', 'Ctrl+V', pastable, () => editor.pasteAt(at));
    if (!hit && !onSelection) return [paste, item('selectAll', 'すべて選択', 'Ctrl+A', state.elements.length > 0, editor.selectAll)];
    const up = canRaise(state.elements, state.selectedIds), down = canLower(state.elements, state.selectedIds);
    const units = selectedUnits(state.elements, state.selectedIds, state.editingGroupId);
    const lone = editor.selected().length === 1 ? editor.selected()[0] : null;
    // A diagram made from a text (型から作る): changed by its text.
    const made = kindOf(editor.selected(), state.elements, state.kinds);
    return [
      ...(made ? [item('kindText', '中身の文で直す…', '', true, () => editor.openKinds(made)), 'separator' as const] : []),
      ...tableItems(hit, at),
      ...(lone?.type === 'mermaid' ? [item('mermaidEdit', 'Mermaid を編集…', '', true, () => editor.openMermaidEditor(lone.id)), item('mermaidRelease', '解除して図形にする…', '', true, () => { void editor.releaseMermaid(lone.id); }), 'separator' as const] : []),
      item('cut', '切り取り', 'Ctrl+X', true, cutSelected),
      item('copy', 'コピー', 'Ctrl+C', true, copySelected),
      paste,
      item('duplicate', '複製', 'Ctrl+D', true, editor.duplicateSelected),
      item('delete', '削除', 'Delete', true, editor.deleteSelected),
      'separator',
      item('group', 'グループ化', 'Ctrl+G', units.length >= 2, editor.groupSelected),
      item('ungroup', 'グループ化を解除', 'Ctrl+Shift+G', units.some((u) => u.kind === 'group'), editor.ungroupSelected),
      'separator',
      item('front', '最前面へ', 'Ctrl+Shift+↑', up, () => editor.reorder('front')),
      item('forward', 'ひとつ前へ', 'Ctrl+↑', up, () => editor.reorder('forward')),
      item('backward', 'ひとつ後ろへ', 'Ctrl+↓', down, () => editor.reorder('backward')),
      item('back', '最背面へ', 'Ctrl+Shift+↓', down, () => editor.reorder('back')),
      'separator',
      item('copyStyle', 'スタイルをコピー', 'Ctrl+Alt+C', true, () => editor.copyStyle(hit)),
      item('pasteStyle', 'スタイルを貼り付け', 'Ctrl+Alt+V', !!state.copiedStyle, editor.pasteStyle),
      'separator',
      // Box shapes made freeshapes whose outlines are curves: the same pictures, their points free to move.
      ...(editor.selected().some(canBeFreeCurve) ? [item('freeCurve', '自由な曲線に変える', '', true, toFreeCurves), 'separator' as const] : []),
      // A shape's connection points, where its outline or one of them was clicked (see ports.ts).
      ...editor.portItems(hit, at),
      item('copyPng', 'PNG としてコピー', '', true, () => { editor.copySelectionPng(); }),
      item('savePng', 'PNG として保存…', '', true, () => { editor.saveSelectionPng(); }),
      // The names an agent knows the selected elements by, to paste into a request ("make this one red").
      item('copyNames', 'AI に渡す名前をコピー', '', true, () => { editor.copyNames(); }),
    ];
  }

  /**
   * A lone table's own items, for the cells chosen there, or the cell right-clicked (which is then chosen):
   * rows and columns in and out, a whole row or column chosen, the data window.
   */
  function tableItems(hit: DrawElement | null, at: Point): MenuEntry[] {
    const sel = editor.selected();
    const table = hit?.type === 'table' && sel.length === 1 && sel[0].id === hit.id ? hit : null;
    if (!table) return [];
    const cells = state.cellSelection;
    const inChosen = cells?.id === table.id ? rangeOf(cells.anchor, cells.focus) : null;
    const clicked = cellAt(table, at[0], at[1]);
    const inside = (r: CellRange, c: { row: number; col: number }) => c.row >= r.r0 && c.row <= r.r1 && c.col >= r.c0 && c.col <= r.c1;
    let range: CellRange | null = inChosen && (!clicked || inside(inChosen, clicked)) ? inChosen : null;
    if (!range && clicked) {
      state.cellSelection = { id: table.id, anchor: clicked, focus: clicked };
      range = rangeOf(clicked, clicked);
      editor.requestDraw();
    }
    if (!range) return [];
    const r = range;
    const run = (command: TableCommand) => () => editor.tableCommand(command, table, r);
    const allRows = r.r1 - r.r0 + 1 >= table.cells.length, allCols = r.c1 - r.c0 + 1 >= table.columnWidths.length;
    const item = (id: string, label: string, enabled: boolean, go: () => void): MenuItem => ({ id, label, keys: '', enabled, run: go });
    return [
      item('columnLeft', '列を左に挿入', table.columnWidths.length < MAX_COLUMNS, run('columnLeft')),
      item('columnRight', '列を右に挿入', table.columnWidths.length < MAX_COLUMNS, run('columnRight')),
      item('deleteColumn', '列を削除', !allCols, run('deleteColumn')),
      'separator',
      item('rowAbove', '行を上に挿入', table.cells.length < MAX_ROWS, run('rowAbove')),
      item('rowBelow', '行を下に挿入', table.cells.length < MAX_ROWS, run('rowBelow')),
      item('deleteRow', '行を削除', !allRows, run('deleteRow')),
      'separator',
      item('selectRow', '行を選択', true, run('selectRow')),
      item('selectColumn', '列を選択', true, run('selectColumn')),
      item('tableData', 'データで編集…', true, () => editor.openTableData(table.id)),
      item('tableColors', '表の色…', true, () => editor.openTableColors(table.id)),
      'separator',
    ];
  }

  canvas.addEventListener('contextmenu', async (e) => {
    e.preventDefault();
    if (editor.editing || editor.action) return;
    editor.endNudge();
    const request = ++menuRequest;
    const at = editor.scenePoint(e);
    // The hand tool never picks an element: its menu is the empty canvas's.
    const hit = state.tool === 'hand' ? null : pickAt(state.elements, at[0], at[1], 6 / state.view.zoom, editor.measure);
    // Anywhere inside the selection's frame the whole selection stays, even over an element that is not
    // selected (a screenshot under the annotations picked): the menu then acts on what was selected.
    // Outside it, a shape becomes the selection and empty space clears it.
    const inFrame = state.tool !== 'hand' && inSelectionFrame(at);
    // The element the menu speaks for: never one outside the kept selection.
    const target = inFrame && hit && !state.selectedIds.has(hit.id) ? null : hit;
    const onSelection = inFrame && !target;
    if (inFrame) {
      // keep the selection as it is
    } else if (hit) {
      if (!state.selectedIds.has(hit.id)) editor.select([hit.id]);
    } else editor.select([]);
    editor.updateUi();
    editor.requestDraw();
    const pastable = await canPaste();
    // Something happened while the clipboard was being checked: the user has moved on.
    if (request !== menuRequest || editor.editing || editor.action) return;
    contextMenu.open(menuItems(target, onSelection, at, pastable), e.clientX, e.clientY);
  });

  for (const type of ['keydown', 'pointerdown', 'wheel']) window.addEventListener(type, () => { menuRequest++; }, true);
}
