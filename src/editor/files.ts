// Files: new, open, save, export as PNG (all, or the selection to a file or the clipboard), and loading a scene.
import rough from 'roughjs';
import { parse, serialize, DEFAULT_APP_STATE } from '../core/scene.ts';
import { EXPORT_MAX_SIDE, exportPart, exportScale, readExportOptions } from '../core/exportOptions.ts';
import { withBlursOver } from '../core/blur.ts';
import { createSvgContext } from '../core/svgContext.ts';
import { labelBoxes } from '../core/labels.ts';
import { sceneBounds } from '../core/navigation.ts';
import { TAG_MARGIN, placeTags, tagSize, tagTexts, taggedElements } from '../core/idTags.ts';
import type { IdTag } from '../core/idTags.ts';
import { drawElement, drawIdTags, drawJoints, measureIdTag } from '../render.ts';
import { context2d } from './editor.ts';
import type { Editor, SceneData } from './editor.ts';
import type { Box, DrawElement } from '../core/types.ts';
import type { OpenedFile } from '../konai-api.ts';

const EXPORT_PADDING = 10;
const SELECTION_FILE_NAME = '選択範囲.png';

export function installFiles(editor: Editor): void {
  const { state, history, images, api } = editor;

  /** The id tags of the last render that asked for them (see renderDrawing): for the tests. */
  let lastIdTags: IdTag[] = [];

  // ---------- the saves of the drawing that is open ----------
  // A file is written by the main process, and on a slow disk that takes a while. Meanwhile the drawing can be
  // changed, saved again, saved elsewhere or replaced: what the answer says is about the drawing as it was written.
  /** Counts the drawings opened: the answer to a save of one before says nothing about the one that is open. */
  let drawing = 0;
  /** The saves of this drawing in the order they were begun, and the latest whose answer was taken: an older one's is not. */
  let begun = 0, answered = 0;
  /** The save being written to the drawing's file; and the one that asks for a file (the latest of those). */
  let writing: Promise<boolean> | null = null, naming: Promise<boolean> | null = null;
  /** The next save, waiting for those to end: one however often it is asked for — it writes the drawing as it is then. */
  let waiting: { byItself: boolean; done: Promise<boolean>; settle: (saved: boolean | Promise<boolean>) => void } | null = null;
  /**
   * The last save to the drawing's file, when it could not be written: `state.edits` then, when, and whether the
   * person was told. A save by itself that fails says nothing at first and is tried again after a while (a file
   * held for a moment by another program, a network folder away for a moment): twice, and the next failure is
   * told. What the person was told of is not tried again by itself until the drawing changes (each try would
   * tell them again).
   */
  let failed: { edits: number; at: number; told: boolean } | null = null;
  /** The saves by themselves that failed without a word, one after another; and how long each is waited after (ms). */
  let quietFailures = 0;
  const TRY_AGAIN_AFTER = [1500, 4000];

  function forgetSaves() {
    drawing++;
    waiting?.settle(false);
    writing = naming = waiting = failed = null;
    quietFailures = 0;
  }

  function loadScene(result: SceneData, filePath: string | null) {
    forgetSaves();
    // Another drawing: it is kept as a work of its own (editor.ts).
    editor.leaveWork();
    editor.action = null;
    editor.nudging = false;
    images.replaceAll(result.files ?? {});
    // setElements puts connected ends back on their shapes; that result is the first undo step, not a change.
    editor.setElements(result.elements);
    editor.select([]);
    state.background = result.appState.viewBackgroundColor;
    state.diagramDirection = result.appState.diagramDirection ?? null;
    state.theme = result.appState.theme ?? null;
    state.kinds = result.appState.kinds ?? [];
    state.view = { zoom: result.appState.zoom, scrollX: result.appState.scrollX, scrollY: result.appState.scrollY };
    state.filePath = filePath;
    state.dirty = false;
    // The file of the drawing before is followed no more (the one that opens a file follows it: see openFile).
    editor.liveArm(null);
    history.reset(state.elements, state.kinds);
    // Another drawing: an agent's look at the one before is out of date.
    state.revision++;
    // Boxes in older files were measured in another font.
    editor.refitText(state.elements);
    editor.sceneLoaded();
    editor.afterChange();
  }

  /**
   * A file that holds no view of its own (one written outside the app — the MCP server's — or never moved in:
   * 100 % from the origin) is shown whole when part of it cannot be seen: under the toolbar, behind a panel, off
   * the window. One that is all in sight stays as it is; a view a person left in the file is theirs, and is kept.
   */
  function showUnseen(view: { zoom: number; scrollX: number; scrollY: number }) {
    if (view.zoom === DEFAULT_APP_STATE.zoom && view.scrollX === DEFAULT_APP_STATE.scrollX && view.scrollY === DEFAULT_APP_STATE.scrollY) editor.fitToScene(true);
  }

  /** Whether the drawing may be replaced: 'yes' — nothing unsaved, or the user chose to discard; 'saved' — they saved it; 'no'. */
  async function mayReplace(): Promise<'yes' | 'saved' | 'no'> {
    if (!state.dirty || !api) return 'yes';
    const choice = await api.confirmDiscard();
    if (choice === 'discard') return 'yes';
    if (choice === 'save') {
      await saveFile(false);
      return state.dirty ? 'no' : 'saved';
    }
    return 'no';
  }
  /** True when it is fine to replace the drawing: nothing unsaved, or the user saved or chose to discard. */
  const okToReplace = async (): Promise<boolean> => (await mayReplace()) !== 'no';

  async function newFile() {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    if (!(await okToReplace())) return;
    loadScene({ elements: [], appState: { ...DEFAULT_APP_STATE } }, null);
    const opened = drawing, edits = state.edits;
    // A new drawing lies in no folder (no folder's settings), and starts in the settings' default theme.
    await editor.loadSettings().catch(() => undefined);
    if (drawing !== opened) return;
    const usual = state.settingsLayer.defaults.theme;
    if (usual) editor.useTheme(usual, true);
    // The settings' default template: the new drawing is a copy of it (not a change to be saved, nor a step to undo).
    const start = state.settingsLayer.defaults.template;
    if (start) {
      await editor.loadTemplates().catch(() => undefined);
      // Another drawing was opened meanwhile, or something was drawn in this one: that is not made away with.
      if (drawing !== opened || state.edits !== edits) return;
      if (editor.applyOps([{ op: 'template', id: start }]).ok) {
        history.reset(state.elements, state.kinds);
        state.dirty = false;
        editor.fitToScene(true);
        editor.afterChange();
      }
    }
  }

  async function openFile() {
    if (!api || editor.action) return;
    const pick = api.openFile;
    await openPicked(() => pick());
  }

  /** The drawing `pick` gives (null: none) is opened in place of the one open — asked about first, when that has unsaved changes. */
  async function openPicked(pick: () => Promise<OpenedFile | null>) {
    if (editor.editing) editor.finishEditing();
    if (!(await okToReplace())) return;
    const opened = drawing, edits = state.edits;
    const file = await pick();
    if (!file) return;
    // The file may have been waited for (it was being written just then: main.ts), and nothing held the drawing
    // meanwhile. What was drawn since the question above is asked about, as anything unsaved is.
    if (editor.action) {
      editor.toast('操作の途中だったので、ファイルを開くのをやめました（もう一度開いてください）');
      return;
    }
    if (editor.editing) editor.finishEditing();
    if (drawing !== opened || state.edits !== edits) {
      const may = await mayReplace();
      if (may === 'no') return;
      // Saved just now into the very file that was read before: the drawing open is that file, as it now is.
      if (may === 'saved' && state.filePath === file.path) return;
    }
    const result = parse(file.text);
    if (!result.ok) {
      editor.toast(`このファイルは開けませんでした（${result.error}）`);
      return;
    }
    loadScene(result, file.path);
    showUnseen(result.appState);
    // The file is followed from here on: what changes in it outside comes into the drawing (liveSync.ts).
    if (file.path) editor.liveArm(file.text);
    if (file.from) editor.toast(`${file.from} に入っていた図を開きました（保存すると、新しい .konai になります）`);
    // The folder it lies in may have settings of its own.
    await editor.loadSettings().catch(() => undefined);
  }

  /** The drawings asked for from outside, one after another (each may wait for the person's answer). */
  let asked: Promise<void> = Promise.resolve();
  /**
   * A drawing konai-draw was started with from outside (`konai-draw <file>`: another app's — konai-note's —
   * way to show a drawing; docs/architecture.md §5.31). The drawing that is open already stays as it is, with
   * what is unsaved in it: nothing is read. Another is opened as 開く opens one — unsaved work is asked about first.
   * `more`: that many other drawings were named with it. They are not opened — one window shows one drawing —
   * and the person is told so, once this one is dealt with (opened, or kept out by their answer).
   */
  function openAsked(file: string, more = 0): Promise<void> {
    const run = asked.then(async () => {
      if (!api) return;
      const { askedIsOpen, openAsked: read, tellUnopened } = api;
      try {
        // What the person is in the middle of is ended as it is when the window is closed (not thrown away).
        editor.endAction();
        editor.endNudge();
        editor.cancelTableColors();
        if (editor.editing) editor.finishEditing();
        if (state.filePath && await askedIsOpen(file, state.filePath)) return;
        await openPicked(() => read(file));
      } finally {
        if (more > 0) await tellUnopened(more).catch(() => undefined);
      }
    });
    asked = run.catch(() => undefined);
    return run;
  }

  /** The person is at work on something: a save by itself is left for later (liveSync.ts comes back to it). */
  const atWork = (): boolean => !!editor.action || !!editor.editing || !!state.live?.waiting || document.getElementById('table-colors')?.hidden === false;

  function saveFile(saveAs: boolean, byItself = false): Promise<boolean> {
    if (!api) return Promise.resolve(false);
    // 名前を付けて保存 waits for nothing: a file that cannot be written just now (a network gone away) must not
    // keep the drawing from being saved elsewhere.
    if (saveAs || !(writing || naming)) return beginSave(saveAs, byItself);
    if (waiting) {
      waiting.byItself &&= byItself;
      return waiting.done;
    }
    let settle: (saved: boolean | Promise<boolean>) => void = () => undefined;
    const done = new Promise<boolean>((resolve) => { settle = resolve; });
    waiting = { byItself, done, settle };
    return done;
  }

  function beginSave(saveAs: boolean, byItself: boolean): Promise<boolean> {
    const asks = saveAs || !state.filePath;
    const run: Promise<boolean> = writeDrawing(saveAs, byItself, asks).finally(() => {
      if (writing === run) writing = null;
      if (naming === run) naming = null;
      nextSave();
    });
    if (asks) naming = run;
    else writing = run;
    return run;
  }

  /** The save that waited begins, when nothing is in its way any more — and there is something left to write. */
  function nextSave() {
    if (!waiting || writing || naming) return;
    const next = waiting;
    waiting = null;
    // (No file: the dialog it waited for was cancelled. It is not asked a second time.)
    next.settle(!state.filePath ? false : !state.dirty ? true : beginSave(false, next.byItself));
  }

  async function writeDrawing(saveAs: boolean, byItself: boolean, asks: boolean): Promise<boolean> {
    if (!api) return false;
    const of = drawing, nth = ++begun;
    if (byItself && atWork()) return false;
    // What failed before, the drawing still as it was: not again once it was told, and not before a while has passed.
    if (byItself && failed && failed.edits === state.edits && (failed.told || performance.now() - failed.at < TRY_AGAIN_AFTER[quietFailures - 1])) return false;
    if (editor.editing) editor.finishEditing();
    // What the file holds that was not seen yet is taken in first: saving never writes over a change made outside.
    if (!saveAs) await editor.liveSettle();
    if (of !== drawing || (byItself && atWork())) return false;
    const text = editor.sceneText(), edits = state.edits;
    // (A save by itself is tried again when it fails: its first failures are not told.)
    const quiet = byItself && !asks && quietFailures < TRY_AGAIN_AFTER.length;
    const path = await api.saveFile(text, saveAs ? null : state.filePath, quiet, state.filePath);
    // The drawing was replaced meanwhile, or saved elsewhere by a save begun after this one: what is open is another's.
    if (of !== drawing || nth < answered) return false;
    if (!path) {
      if (!asks) {
        if (quiet) quietFailures++;
        failed = { edits, at: performance.now(), told: !quiet };
      }
      return false;
    }
    answered = nth;
    failed = null;
    quietFailures = 0;
    const moved = path !== state.filePath;
    // (A save to the file before is not waited for any more.)
    if (moved) writing = null;
    state.filePath = path;
    // What was changed while the file was written is not in it.
    state.dirty = state.edits !== edits;
    editor.liveArm(text, !moved);
    editor.updateTitle();
    // The autosave says which file the drawing is saved to: said anew at once (an app that is gone a moment
    // after saving must find its drawing saved, in the file just named), not when the timer runs out.
    await editor.flushAutosave();
    if (moved) await editor.loadSettings().catch(() => undefined);
    return true;
  }

  async function savesOver() {
    while (writing) await writing.catch(() => false);
  }

  /** The box round the elements as drawn, their labels and arrowheads too (see core/navigation.ts). */
  const exportBounds = (elements: readonly DrawElement[]): Box | null => sceneBounds(elements, editor.measure);

  /**
   * A PNG data URL of `elements` (drawn in the order given): `box` (by default the box round them) with
   * 10px padding, at twice the size (less when that would pass 8000px), on the canvas background.
   * Null when there is nothing.
   */
  async function renderPng(elements: readonly DrawElement[], box: Box | null = exportBounds(elements), maxSide = 8000, ids: { margin: number; region: Box | null } | null = null, paper: string = state.background, look: { padding: number; scale: number } | null = null): Promise<string | null> {
    if (!box || !elements.length) return null;
    // The room round the drawing and the pixels to a px: the usual ones, or those an export names.
    const pad = look?.padding ?? EXPORT_PADDING;
    const width = box.width + pad * 2, height = box.height + pad * 2;
    // Keep the bitmap within what a canvas can hold (or the size asked for).
    const scale = look ? look.scale : Math.min(2, Math.min(8000, maxSide) / Math.max(width, height));
    const out = document.createElement('canvas');
    // Id tags (for an agent's render) get room round the picture, in its own pixels, so none is cut at an edge.
    const margin = ids?.margin ?? 0;
    out.width = Math.max(1, Math.ceil(width * scale)) + 2 * margin;
    out.height = Math.max(1, Math.ceil(height * scale)) + 2 * margin;
    const octx = context2d(out);
    const orc = rough.canvas(out);
    // A picture with no ground keeps its pixels clear.
    if (paper !== 'transparent') {
      octx.fillStyle = paper;
      octx.fillRect(0, 0, out.width, out.height);
    }
    octx.setTransform(scale, 0, 0, scale, (pad - box.x) * scale + margin, (pad - box.y) * scale + margin);
    // Pictures of a file that was just opened may still be loading.
    await editor.loadTextFonts(elements);
    await images.whenLoaded(elements.filter((el) => el.type === 'image').map((el) => el.fileId));
    for (const el of elements) drawElement(octx, orc, el, images, false, false, paper);
    drawJoints(octx, elements);
    if (ids) {
      // Over the finished picture, in its pixels: a tag at every element (of the region, when there is one).
      const tagged = taggedElements(elements, ids.region);
      lastIdTags = placeTags(tagged, tagTexts(elements), { origin: [box.x - pad - margin / scale, box.y - pad - margin / scale], scale, width: out.width, height: out.height },
        (t) => measureIdTag(octx, t, tagSize(scale)), elements.flatMap((el) => labelBoxes(el, editor.measure)), tagSize(scale));
      drawIdTags(octx, lastIdTags);
    }
    return out.toDataURL('image/png');
  }

  /**
   * `elements` as an SVG: drawn as the PNG is, on a context that writes down what is drawn (core/svgContext.ts),
   * at one unit a px with `pad` round `box`, on `paper`. Words stay words (in the fonts' names, their widths
   * held), pictures go in whole. Null when there is nothing; never asked for a drawing with a blur in it (a blur
   * reads the pixels under it: there are none).
   */
  async function renderSvg(elements: readonly DrawElement[], box: Box | null = exportBounds(elements), paper: string = state.background, pad: number = EXPORT_PADDING): Promise<{ svg: string; width: number; height: number } | null> {
    if (!box || !elements.length) return null;
    const width = Math.ceil(box.width + pad * 2), height = Math.ceil(box.height + pad * 2);
    await editor.loadTextFonts(elements);
    await images.whenLoaded(elements.filter((el) => el.type === 'image').map((el) => el.fileId));
    // Words are measured on a real canvas: their width, and where their writing line lies for the baseline asked.
    const ruler = context2d(document.createElement('canvas'));
    const sctx = createSvgContext((text, font, baseline) => {
      ruler.font = font;
      ruler.textBaseline = 'alphabetic';
      const plain = ruler.measureText(text);
      ruler.textBaseline = baseline as CanvasTextBaseline;
      return { width: plain.width, drop: plain.actualBoundingBoxAscent - ruler.measureText(text).actualBoundingBoxAscent };
    });
    // The drawing code is handed the recorder where it expects a canvas's context (it has what that code calls).
    const octx = sctx as unknown as CanvasRenderingContext2D;
    const orc = rough.canvas({ getContext: () => octx } as unknown as HTMLCanvasElement);
    if (paper !== 'transparent') {
      octx.fillStyle = paper;
      octx.fillRect(0, 0, width, height);
    }
    octx.setTransform(1, 0, 0, 1, pad - box.x, pad - box.y);
    for (const el of elements) drawElement(octx, orc, el, images, false, false, paper);
    drawJoints(octx, elements);
    return { svg: sctx.svg(width, height), width, height };
  }
  const NO_SVG_BLUR = 'ぼかしのある図は SVG にできません（PNG で書き出してください）';

  async function exportSvg() {
    if (!api) return;
    if (editor.editing) editor.finishEditing();
    if (state.elements.some((el) => el.type === 'blur')) {
      editor.toast(NO_SVG_BLUR);
      return;
    }
    const made = await renderSvg(state.elements);
    if (!made) {
      editor.toast('書き出す絵がありません');
      return;
    }
    if (await api.exportSvg(made.svg, state.filePath)) editor.toast('SVG を書き出しました（文字は、開く側にあるフォントで出ます）');
  }

  /**
   * The text of a drawing for its picture to carry (so that konai-draw can open the picture and change it): what
   * is drawn, on the drawing's paper and in its theme, with its kinds when it is the whole drawing. Null for a
   * drawing with a blur in it: what the blur hides would go with the picture.
   */
  function carried(drawn: readonly DrawElement[], whole: boolean): string | null {
    if (state.elements.some((el) => el.type === 'blur')) return null;
    return serialize(drawn.filter((el) => el.type !== 'blur'), { viewBackgroundColor: state.background, ...(state.theme ? { theme: state.theme } : {}), ...(whole && state.kinds.length ? { kinds: state.kinds } : {}) }, images.files());
  }
  const NOT_CARRIED = 'ぼかしがあるので、この PNG には図を入れていません（画像としては使えます）';

  async function exportPng() {
    if (!api) return;
    if (editor.editing) editor.finishEditing();
    // (Before the picture is drawn, which waits for fonts and pictures: what it carries is what it shows.)
    const text = carried(state.elements, true);
    const png = await renderPng(state.elements);
    if (!png) {
      editor.toast('書き出す絵がありません');
      return;
    }
    if (await api.exportPng(png, undefined, text, state.filePath) && text === null) editor.toast(NOT_CARRIED);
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
    if (editor.editing) editor.finishEditing();
    // The picture carries what was selected (not the blurs drawn over it), as it is when the picture is begun.
    const text = carried(editor.selected(), false);
    const png = await selectionPng();
    if (!png) return;
    if (await api.exportPng(png, SELECTION_FILE_NAME, text, state.filePath) && text === null) editor.toast(NOT_CARRIED);
  }

  editor.loadScene = loadScene;
  editor.showUnseen = showUnseen;
  editor.newFile = newFile;
  editor.openFile = openFile;
  editor.openAsked = openAsked;
  editor.saveFile = saveFile;
  editor.savesOver = savesOver;
  editor.exportPng = exportPng;
  editor.exportSvg = exportSvg;
  editor.renderDrawing = async (text, region, maxSide, showIds = false) => {
    const r = parse(text);
    if (!r.ok) return null;
    loadScene(r, null);
    // Boxes of texts written elsewhere (estimated widths) are measured again in their fonts first, as on opening.
    await editor.refitText(state.elements);
    lastIdTags = [];
    // With ids, a whole drawing's picture gets a margin for the tags; a region keeps exactly its size.
    return renderPng(state.elements, region ?? exportBounds(state.elements), maxSide, showIds ? { margin: region ? 0 : TAG_MARGIN, region } : null);
  };
  editor.idTags = () => lastIdTags;
  // A drawing's text as a picture to hand on (the MCP server's export): the whole of it or the part named, at the
  // scale, with the room and on the ground the options say. No tags. With the text of what was drawn, for the
  // picture to carry.
  editor.exportDrawing = async (text, raw) => {
    const r = parse(text);
    if (!r.ok) return { error: 'the file is not a drawing' };
    const opts = readExportOptions(raw);
    if (typeof opts === 'string') return { error: opts };
    loadScene(r, null);
    await editor.refitText(state.elements);
    let drawn: readonly DrawElement[] = state.elements;
    if (opts.only) {
      const part = exportPart(state.elements, opts.only);
      if (typeof part === 'string') return { error: part };
      const box = exportBounds(part);
      // The blurs over the part go with it, so that nothing hidden on screen shows in the picture.
      drawn = box ? withBlursOver(state.elements, new Set(part.map((el) => el.id)), { x: box.x - opts.padding, y: box.y - opts.padding, width: box.width + opts.padding * 2, height: box.height + opts.padding * 2 }) : part;
    }
    const box = exportBounds(drawn);
    if (!box || !drawn.length) return { error: 'the drawing is empty: draw it first' };
    if (opts.format === 'svg') {
      // (The whole drawing's blurs: one outside the part hides nothing of it, and is not drawn.)
      if (drawn.some((el) => el.type === 'blur')) return { error: 'a drawing with a blur cannot be an SVG (a blur is made of pixels): export a .png' };
      const made = await renderSvg(drawn, box, opts.background ?? state.background, opts.padding);
      return made ? { ...made, elements: drawn.length } : { error: 'the picture could not be drawn' };
    }
    const scale = exportScale(box, opts.scale, opts.padding);
    const png = await renderPng(drawn, box, EXPORT_MAX_SIDE, null, opts.background ?? state.background, { padding: opts.padding, scale });
    if (!png) return { error: 'the picture could not be drawn' };
    const blurred = state.elements.some((el) => el.type === 'blur');
    return {
      png, scale, lowered: scale < opts.scale, elements: drawn.length,
      drawing: opts.embed ? carried(drawn, !opts.only) : null,
      ...(opts.embed && blurred ? { notCarried: 'blur' } : {}),
    };
  };
  // A small picture of elements that are not the drawing's (a template's), on their own paper.
  editor.pictureOf = (elements, paper, maxSide) => renderPng(elements, exportBounds(elements), maxSide, null, paper);
  // A drawing's text opened as a new drawing with no file (a template opened to be changed).
  editor.openText = async (text) => {
    if (editor.action) return false;
    if (editor.editing) editor.finishEditing();
    const result = parse(text);
    if (!result.ok || !(await okToReplace())) return false;
    loadScene(result, null);
    await editor.loadSettings().catch(() => undefined);
    return true;
  };
  editor.copySelectionPng = copySelectionPng;
  editor.saveSelectionPng = saveSelectionPng;
}
