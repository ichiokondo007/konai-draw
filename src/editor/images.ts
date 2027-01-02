// Pictures and the clipboard: taking pictures in (paste, drop, the menu), and copy / cut / paste of shapes.
import { createImageElement } from '../core/elements.ts';
import { isImageMime, placementSize, placeImages } from '../core/images.ts';
import { makeClipboard, readClipboard, placePasted } from '../core/clipboard.ts';
import { copiedKinds, kindsWithin } from '../core/kindCopies.ts';
import { looksLikeTable, parseDelimited } from '../core/table.ts';
import { toScene } from '../core/view.ts';
import { remapBindings } from '../core/bindings.ts';
import { editingChain, remapGroupIds, wholeGroups, withoutGroups } from '../core/groups.ts';
import { randomId } from '../core/elements.ts';
import { decodeImage } from '../importImage.ts';
import type { DecodedImage } from '../importImage.ts';
import type { Point } from '../core/types.ts';
import type { Editor } from './editor.ts';
import { modalWindowOpen, tableWindowOpen } from './editor.ts';

export function installImages(editor: Editor): void {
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
  /** Where pasted things go: the menu's point, else the mouse over the canvas, else the middle of the visible canvas. */
  function takePastePoint(): Point {
    // The mouse is kept in screen pixels, so a pan or zoom since it last moved still lands under it.
    const [sx, sy] = editor.pointerScreen ?? editor.screenCenter();
    const point = pasteTarget ?? toScene(state.view, sx, sy);
    pasteTarget = null;
    return point;
  }

  /**
   * Take in pictures ({ bytes: Uint8Array, mimeType }) and place them centred on `center`
   * (scene coordinates), or on the middle of the visible canvas (left of the library drawer) when it is null. One undo step for all.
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
    const area = editor.visibleSize();
    const visible = { width: area.width / state.view.zoom, height: area.height / state.view.zoom };
    const sizes = decoded.map((d) => placementSize(d, visible));
    const at = center ?? toScene(state.view, ...editor.screenCenter());
    const spots = placeImages(sizes, at);
    const placed = decoded.map((d, i) => {
      images.add(d.fileId, d.entry);
      return createImageElement(d.fileId, spots[i].x, spots[i].y, sizes[i].width, sizes[i].height);
    });
    editor.setElements([...state.elements, ...placed]);
    state.tool = 'selection';
    canvas.style.cursor = 'default';
    editor.select(placed.map((el) => el.id));
    editor.commit();
  }

  const fileItems = async (files: readonly File[]) => Promise.all(files.map(async (f) => ({ bytes: new Uint8Array(await f.arrayBuffer()), mimeType: f.type })));

  /** Text being typed, or a field with focus (the library's edit dialog has a text box too), keeps the ordinary clipboard. */
  // The データから作成 window, while open, keeps the clipboard to itself too.
  // The chosen cell's waiting text box is no typing: the chosen cells are copied and pasted.
  const typingTarget = (e: Event) => (e.target === textArea ? !editor.cellStandby() : e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
    || !!editor.editing || tableWindowOpen() || modalWindowOpen()
    // A question of the app's on the screen, or the focus on the bar of changes that were not saved: the drawing takes nothing.
    || editor.asking() || (e.target instanceof Element && !!e.target.closest('#notice-bar'));

  function onCopy(e: ClipboardEvent) {
    if (typingTarget(e) || editor.action || !state.selectedIds.size) return;
    e.preventDefault();
    const data = e.clipboardData;
    // Chosen cells of a table are copied as their texts (TSV, as Excel takes them).
    if (state.cellSelection) {
      if (!data) throw new TypeError('the copy event has no clipboardData');
      const tsv = editor.copyCells(e.type === 'cut');
      if (tsv !== null) {
        data.setData('text/plain', tsv);
        return;
      }
    }
    // NOTE(types): clipboardData is null for a copy / cut event made in script; the old code threw here too,
    // so such a cut deletes nothing.
    if (!data) throw new TypeError('the copy event has no clipboardData');
    // A group only partly copied (one member taken from inside a group) is left off the copies.
    const sel = editor.selected();
    const whole = wholeGroups(state.elements, new Set(sel.map((el) => el.id)));
    data.setData('text/plain', makeClipboard(sel.map((el) => withoutGroups(el, new Set((el.groupIds ?? []).filter((g) => !whole.has(g))))), images.files(), kindsWithin(sel, state.elements, state.kinds)));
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
      // Pasted copies connect to each other, as duplicates do.
      const fresh = placePasted(shapes.elements, at);
      const bound = remapBindings(fresh, new Map(shapes.elements.map((el, i) => [el.id, fresh[i].id])));
      // Copied groups become groups of their own; pasted inside an entered group, they are put in it.
      const grouped = remapGroupIds(bound, wholeGroups(bound, new Set(bound.map((el) => el.id))), editingChain(state.elements, state.editingGroupId), () => randomId());
      // A diagram copied whole is another diagram here, changed on its own.
      const { copies: placed, kinds } = copiedKinds(shapes.elements, grouped, shapes.kinds ?? [], state.elements, state.kinds);
      state.kinds = kinds;
      editor.setElements([...state.elements, ...placed]);
      editor.setTool('selection');
      editor.select(placed.map((el) => el.id));
      editor.commit();
      editor.refitText(placed);
      return;
    }
    // Into chosen cells of a table: the text spread over them (tabs between columns), the table growing to take it.
    const plain = e.clipboardData?.getData('text/plain') ?? '';
    if (state.cellSelection && plain && editor.pasteCells(parseDelimited(plain, '\t'))) {
      e.preventDefault();
      return;
    }
    // Rows copied from Excel or a spreadsheet (tab-separated, two rows or two columns at least) become a table,
    // even when a picture of them comes along. Commas are left alone here: they are ordinary in a sentence.
    const rows = parseDelimited(e.clipboardData?.getData('text/plain') ?? '', '\t');
    if (looksLikeTable(rows)) {
      e.preventDefault();
      const table = editor.placeTable(rows, at, true);
      editor.toast(`表を作成しました（${table.cells.length}行 × ${table.columnWidths.length}列）。元に戻すは Ctrl+Z`);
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
  editor.importImages = importImages;
}
