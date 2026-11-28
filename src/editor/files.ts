// Files: new, open, save, export as PNG, and loading a scene.
import rough from 'roughjs';
import { parse, DEFAULT_APP_STATE } from '../core/scene.ts';
import { unionOuterBounds } from '../core/rotate.ts';
import { drawElement } from '../render.ts';
import { context2d } from './editor.ts';
import type { Editor, SceneData } from './editor.ts';

const EXPORT_PADDING = 10;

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
