// Files: new, open, save, export as PNG (all, or the selection to a file or the clipboard), and loading a scene.
import rough from 'roughjs';
import { parse, DEFAULT_APP_STATE } from '../core/scene.ts';
import { unionDrawnBounds } from '../core/fill.ts';
import { arrowheadCorners } from '../core/arrowheads.ts';
import { isLinear } from '../core/bindings.ts';
import { labelBoxes } from '../core/labels.ts';
import { withBlursOver } from '../core/blur.ts';
import { drawElement } from '../render.ts';
import { context2d } from './editor.ts';
import type { Editor, SceneData } from './editor.ts';
import type { Box, DrawElement } from '../core/types.ts';

const EXPORT_PADDING = 10;
const SELECTION_FILE_NAME = '選択範囲.png';

export function installFiles(editor: Editor): void {
  const { state, history, images, api } = editor;

  function loadScene(result: SceneData, filePath: string | null) {
    editor.action = null;
    editor.nudging = false;
    images.replaceAll(result.files ?? {});
    // setElements puts connected ends back on their shapes; that result is the first undo step, not a change.
    editor.setElements(result.elements);
    editor.select([]);
    state.background = result.appState.viewBackgroundColor;
    state.diagramDirection = result.appState.diagramDirection ?? null;
    state.view = { zoom: result.appState.zoom, scrollX: result.appState.scrollX, scrollY: result.appState.scrollY };
    state.filePath = filePath;
    state.dirty = false;
    history.reset(state.elements);
    // Another drawing: an agent's look at the one before is out of date.
    state.revision++;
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

  /** The box round the elements as drawn, their labels too (a line's beside it, a corner's past its shape). */
  function exportBounds(elements: readonly DrawElement[]): Box | null {
    const drawn = unionDrawnBounds(elements);
    const labels = elements.flatMap((el) => labelBoxes(el, editor.measure));
    if (!drawn) return null;
    // Arrowheads reach out past a line's points (half the line's width round each corner).
    const heads = elements.flatMap((el) => (isLinear(el) ? arrowheadCorners(el).map(([px, py]): Box => {
      const r = el.strokeWidth / 2;
      return { x: px - r, y: py - r, width: 2 * r, height: 2 * r };
    }) : []));
    const all = [drawn, ...labels, ...heads];
    const x = Math.min(...all.map((b) => b.x)), y = Math.min(...all.map((b) => b.y));
    return { x, y, width: Math.max(...all.map((b) => b.x + b.width)) - x, height: Math.max(...all.map((b) => b.y + b.height)) - y };
  }

  /**
   * A PNG data URL of `elements` (drawn in the order given): `box` (by default the box round them) with
   * 10px padding, at twice the size (less when that would pass 8000px), on the canvas background.
   * Null when there is nothing.
   */
  async function renderPng(elements: readonly DrawElement[], box: Box | null = exportBounds(elements), maxSide = 8000): Promise<string | null> {
    if (!box || !elements.length) return null;
    const width = box.width + EXPORT_PADDING * 2, height = box.height + EXPORT_PADDING * 2;
    // Keep the bitmap within what a canvas can hold (or the size asked for).
    const scale = Math.min(2, Math.min(8000, maxSide) / Math.max(width, height));
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.ceil(width * scale));
    out.height = Math.max(1, Math.ceil(height * scale));
    const octx = context2d(out);
    const orc = rough.canvas(out);
    octx.fillStyle = state.background;
    octx.fillRect(0, 0, out.width, out.height);
    octx.setTransform(scale, 0, 0, scale, (EXPORT_PADDING - box.x) * scale, (EXPORT_PADDING - box.y) * scale);
    // Pictures of a file that was just opened may still be loading.
    await editor.loadTextFonts(elements);
    await images.whenLoaded(elements.filter((el) => el.type === 'image').map((el) => el.fileId));
    for (const el of elements) drawElement(octx, orc, el, images, false, false, state.background);
    return out.toDataURL('image/png');
  }

  async function exportPng() {
    if (!api) return;
    if (editor.editing) editor.finishEditing();
    const png = await renderPng(state.elements);
    if (!png) {
      editor.toast('書き出す絵がありません');
      return;
    }
    await api.exportPng(png);
  }

  /**
   * The selected elements, in the drawing's order, with the blurs over them (so nothing hidden on screen
   * shows in the PNG); the picture is the selection's box only. Null when nothing is selected.
   */
  async function selectionPng(): Promise<string | null> {
    if (editor.editing) editor.finishEditing();
    const box = exportBounds(editor.selected());
    if (!box) return null;
    // Everything in the picture, padding included, so a blur there is never left out.
    const drawn: Box = { x: box.x - EXPORT_PADDING, y: box.y - EXPORT_PADDING, width: box.width + EXPORT_PADDING * 2, height: box.height + EXPORT_PADDING * 2 };
    return renderPng(withBlursOver(state.elements, state.selectedIds, drawn), box);
  }

  async function copySelectionPng() {
    if (!api) return;
    let copied = false;
    try {
      const png = await selectionPng();
      if (!png) return;
      copied = await api.copyPng(png);
    } catch {
      // Reported below, like a refusal.
    }
    editor.toast(copied ? 'PNG をコピーしました' : 'PNG をコピーできませんでした');
  }

  async function saveSelectionPng() {
    if (!api) return;
    const png = await selectionPng();
    if (png) await api.exportPng(png, SELECTION_FILE_NAME);
  }

  editor.loadScene = loadScene;
  editor.newFile = newFile;
  editor.openFile = openFile;
  editor.saveFile = saveFile;
  editor.exportPng = exportPng;
  editor.renderDrawing = async (text, region, maxSide) => {
    const r = parse(text);
    if (!r.ok) return null;
    loadScene(r, null);
    // Boxes of texts written elsewhere (estimated widths) are measured again in their fonts first, as on opening.
    await editor.refitText(state.elements);
    return renderPng(state.elements, region ?? exportBounds(state.elements), maxSide);
  };
  editor.copySelectionPng = copySelectionPng;
  editor.saveSelectionPng = saveSelectionPng;
}
