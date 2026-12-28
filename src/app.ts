// The page's entry: creates the editor, installs its modules, starts up, and exposes the smoke test's hook.
import { DEFAULT_STYLE, createElement } from './core/elements.ts';
import { applyOps as applyOpsToScene } from './core/ops.ts';
import { parse as parseScene, serialize as serializeScene } from './core/scene.ts';
import { DEFAULT_FONT, FONTS, fontStack, introducesKonaiFont, readCurrentFont } from './core/fonts.ts';
import { estimateMeasure, tableMeasure } from './core/textWidth.ts';
import { readLastShape, readToolLocked } from './core/tools.ts';
import { readNoteStyle } from './core/wrap.ts';
import { readBlurStyle } from './core/blur.ts';
import { readHighlightStyle } from './core/highlight.ts';
import { readLibraryPrefs } from './core/library.ts';
import { readRecentColors } from './core/color.ts';
import { blockArrowHandlesAt, readBlockArrowStyle } from './core/blockArrow.ts';
import { readFreeshapeStyle } from './core/freeshapeForm.ts';
import { readBraceStyle } from './core/brace.ts';
import { readLineStyle } from './core/route.ts';
import { readPalettePrefs } from './core/palette.ts';
import { readEffectPrefs } from './core/effects.ts';
import { readWindowPositions } from './core/windows.ts';
import { readLayoutPrefs } from './core/layout.ts';
import { IMPORT_FAILED, START_FAILED, reopenPlan } from './core/reopen.ts';
import { NOT_TAKEN_IN } from './core/works.ts';
import { describeScene } from './core/ops.ts';
import { handlePositions, ROTATION_GAP } from './core/hit.ts';
import { selectionFrame, centerOf } from './core/rotate.ts';
import { serialize, parse } from './core/scene.ts';
import { toScreen } from './core/view.ts';
import { endPoints } from './core/bindings.ts';
import type { ImageStore } from './imageStore.ts';
import type { History } from './core/history.ts';
import type { KindRecord } from './core/kinds.ts';
import type { Box, DrawElement, ElementStyle, Point } from './core/types.ts';
import { forgetBlurScratch } from './render.ts';
import { createEditor } from './editor/editor.ts';
import type { Editor, EditorState } from './editor/editor.ts';
import { installText } from './editor/text.ts';
import { installTopRow } from './editor/topRow.ts';
import { installPanel, buildSwatches, STYLE_KEYS } from './editor/panel.ts';
import { installPointer } from './editor/pointer.ts';
import { installCommands } from './editor/commands.ts';
import { installFiles } from './editor/files.ts';
import { installImages } from './editor/images.ts';
import { installContextMenu } from './editor/contextMenu.ts';
import { installPorts } from './editor/ports.ts';
import { installKeyboard, installKeyboardBlur } from './editor/keyboard.ts';
import { installMoreMenu } from './editor/moreMenu.ts';
import { installShapeMenu } from './editor/shapeMenu.ts';
import { installTooltips } from './editor/tooltips.ts';
import { installLibrary } from './editor/library.ts';
import { installPalette } from './editor/palette.ts';
import { installEffects } from './editor/effects.ts';
import { installTable } from './editor/table.ts';
import { installTableData } from './editor/tableData.ts';
import { installTableColors } from './editor/tableColors.ts';
import { installMermaidImport } from './editor/mermaidImport.ts';
import { installMermaidPane } from './editor/mermaidPane.ts';
import { installSettingsWindow } from './editor/settingsWindow.ts';
import { installPaper } from './editor/paper.ts';
import { installKindWindow } from './editor/kindWindow.ts';
import { installTemplateWindow } from './editor/templateWindow.ts';
import { installLiveSync } from './editor/liveSync.ts';
import { installChat } from './editor/chat.ts';
import { readChatPrefs } from './core/chat.ts';
import { readLivePrefs } from './core/liveSync.ts';
import { installNavigator } from './editor/navigator.ts';
import { readNavigatorPrefs } from './core/navigation.ts';
import { installFloating } from './editor/floating.ts';
import { installLayoutTools } from './editor/layoutTools.ts';
import { installShapePicker } from './editor/shapePicker.ts';
import { installColorPicker } from './editor/colorPicker.ts';
import { installFill } from './editor/fill.ts';
import { readFillToolStyle } from './core/fill.ts';

/** The style fields that may be left out (see core/look.ts). */
const OPTIONAL_STYLE_KEYS: readonly (keyof ElementStyle)[] = ['cornerRadius', 'fillDensity', 'fillAngle'];
/** Copy one field; the key ties the two value types together. */
function copyKey<K extends keyof ElementStyle>(to: ElementStyle, from: ElementStyle, key: K): void {
  to[key] = from[key];
}

const editor = createEditor();
const { state, history, images, canvas, api } = editor;

// The order below keeps every event's handlers in the order they were added when this was one file:
// on window, keydown runs the menu's request counter (capture), then the keys, then the tooltip
// (capture); blur hides the tooltip before the space bar is let go.
// First: the others may name the drawing (updateTitle) or lay the drawers out as they are installed.
installTopRow(editor);
installText(editor);
installPanel(editor);
installPointer(editor);
installCommands(editor);
installFiles(editor);
installImages(editor);
installContextMenu(editor);
installPorts(editor);
installMoreMenu(editor);
installShapeMenu(editor);
installLibrary(editor);
installPalette(editor);
installEffects(editor);
installTable(editor);
installTableData(editor);
installTableColors(editor);
installMermaidImport(editor);
installMermaidPane(editor);
installSettingsWindow(editor);
installPaper(editor);
installKindWindow(editor);
installTemplateWindow(editor);
installNavigator(editor);
installFloating(editor);
installLayoutTools(editor);
installShapePicker(editor);
installColorPicker(editor);
installFill(editor);
installKeyboard(editor);
installTooltips();
window.addEventListener('resize', editor.resizeCanvas);
installKeyboardBlur(editor);
// Last: it goes round undo and redo as the others installed them.
installLiveSync(editor);
installChat(editor);

/** How many menu commands have run to their end: a command may wait for a dialog or a file, and the smoke test waits for the one it sent. */
let menuDone = 0;
/** For the smoke test: the start is over (the drawing of the time before is back, the windows are placed). */
let started = false;
const MENU_ACTIONS: Partial<Record<string, () => unknown>> = {
  new: editor.newFile, open: editor.openFile, save: () => editor.saveFile(false), saveAs: () => editor.saveFile(true),
  exportPng: editor.exportPng, exportSvg: editor.exportSvg, undo: editor.undo, redo: editor.redo, insertImage: editor.insertImage,
};

async function start() {
  let startFailed = false, importFailed = false;
  /** The view of a file opened at the start in place of the drawing of the time before (it changed while the app was closed). */
  let openedView: { zoom: number; scrollX: number; scrollY: number } | null = null;
  buildSwatches(editor);
  if (api) {
    // A menu command (save, undo…) first closes the 表の色 window as 取り消し: its colours are not kept yet.
    api.onMenu((name) => {
      editor.cancelTableColors();
      // Counted when it has run to its end, however it ends (what it throws goes on to where it went before).
      const ended = () => { menuDone++; };
      let result: unknown;
      try { result = MENU_ACTIONS[name]?.(); } catch (err) { ended(); throw err; }
      if (result instanceof Promise) void result.finally(ended);
      else ended();
    });
    // The window is closing: finish any text being typed and write the autosave now.
    api.onFlush(async () => {
      editor.endAction();
      editor.endNudge();
      editor.cancelTableColors();
      if (editor.editing) editor.finishEditing();
      await editor.flushAutosave();
      // A save being written is let end (the window waits a little, not for ever): the autosave then says it is saved.
      await editor.savesOver();
    });
    try {
      const prefs = await api.loadPrefs();
      if (prefs.currentStyle && typeof prefs.currentStyle === 'object') {
        // Run the saved style through the file parser so a damaged prefs file cannot break drawing.
        const probe = parse(serialize([{ ...createElement('rectangle', 0, 0), ...prefs.currentStyle, type: 'rectangle', x: 0, y: 0 }], {}));
        if (probe.ok && probe.elements[0]) {
          const from = probe.elements[0];
          for (const key of STYLE_KEYS) copyKey(state.currentStyle, from, key);
          // What a style may leave out (a corner's radius…): kept when the saved style has it.
          for (const key of OPTIONAL_STYLE_KEYS) if (from[key] !== undefined) copyKey(state.currentStyle, from, key);
        }
      }
      // konai-font, new as the default, is the next text's and note's font once; after that, what was picked.
      state.currentFont = readCurrentFont(prefs);
      state.currentNoteStyle = readNoteStyle(prefs.currentNoteStyle);
      if (introducesKonaiFont(prefs)) state.currentNoteStyle = { ...state.currentNoteStyle, fontFamily: DEFAULT_FONT };
      state.currentBlurStyle = readBlurStyle(prefs.currentBlurStyle);
      state.currentBlockArrowStyle = readBlockArrowStyle(prefs.currentBlockArrowStyle);
      state.currentHighlightStyle = readHighlightStyle(prefs.currentHighlightStyle);
      state.currentFreeshapeStyle = readFreeshapeStyle(prefs.currentFreeshapeStyle);
      state.currentBraceStyle = readBraceStyle(prefs.currentBraceStyle);
      state.currentLineStyle = readLineStyle(prefs.currentLineStyle);
      state.currentFillStyle = readFillToolStyle(prefs.currentFillStyle);
      state.livePrefs = readLivePrefs(prefs);
      state.toolLocked = readToolLocked(prefs);
      state.lastShape = readLastShape(prefs);
      ({ libraryOpen: state.libraryOpen, libraryCardSize: state.libraryCardSize } = readLibraryPrefs(prefs));
      ({ paletteOpen: state.paletteOpen, paletteMode: state.paletteMode } = readPalettePrefs(prefs));
      state.recentColors = readRecentColors(prefs);
      ({ effectsOpen: state.effectsOpen, currentEffectKind: state.currentEffectKind } = readEffectPrefs(prefs));
      state.windowPositions = readWindowPositions(prefs);
      ({ layoutGap: state.layoutGap, layoutDirection: state.layoutDirection } = readLayoutPrefs(prefs));
      ({ minimapOpen: state.minimapOpen } = readNavigatorPrefs(prefs));
      // One drawer at a time: the library's when both were left open.
      state.chatOpen = readChatPrefs(prefs).chatOpen && !state.libraryOpen;
      // The drawing of the time before: the work changed last (main/works.ts; the autosave of an older konai-draw is taken in as one first).
      const id = await api.workResume();
      const saved = id ? await api.workRead(id) : null;
      const result = saved ? parse(saved.text) : null;
      if (id && saved && result?.ok) {
        // The drawing comes back with the file it was saved to, when that is safe (core/reopen.ts): the file as
        // the app left it, or changed outside with nothing unsaved here (then the file is what is shown).
        const link = saved.link;
        const inFile = link && link.text !== null ? parse(link.text) : null;
        const plan = reopenPlan(link, !!inFile?.ok);
        const fromFile = plan.show === 'file' && inFile?.ok ? inFile : null;
        editor.loadScene(fromFile ?? result, plan.file);
        // It goes on as the work it was.
        // One that comes back with no file though it had one (the file is gone, unreadable, or changed with
        // unsaved work here) is in the app alone from now on: somebody's drawing, whatever was changed in it —
        // never tidied away as a draft nobody drew in (main/works.ts `tidy`).
        editor.resumeWork(id, saved.touched || (!!link && !plan.file));
        // The file as it is now, not the drawing of the time before: shown as one opened is (below, once the window is laid out).
        if (fromFile) openedView = fromFile.appState;
        // Work that comes back with no file has not been saved to a file of the user's choosing.
        state.dirty = plan.dirty === 'ifAny' ? result.elements.length > 0 : plan.dirty;
        // The file is followed from here on, as when it is opened (liveSync.ts).
        if (plan.file && link) editor.liveArm(link.text);
        if (plan.say) editor.toast(plan.say);
      }
      // What comes back is decided (the drawing of the time before, or nothing): from here the autosave is written.
      // Not before — a window closed, or something drawn, while the start waits would write over that drawing —
      // and not at all when the start fails before this line (the autosave of the time before is then kept).
      editor.startAutosave();
    } catch (err) {
      // The start failed on the way: the autosave is not begun (see above), and the person is told so below.
      console.error('konai-draw: the start failed before the autosave was begun', err);
      startFailed = true;
      importFailed = String(err instanceof Error ? err.message : err).includes(NOT_TAKEN_IN);
    }
  }
  // The settings (themes, defaults, the fonts' order): the user's file; nothing of them is needed to draw.
  await editor.loadSettings().catch(() => undefined);
  editor.showLibrary();
  editor.showChat();
  editor.showPalette();
  editor.showEffects();
  editor.placeWindows();
  editor.resizeCanvas();
  editor.updateTitle();
  editor.updateUi();
  // A file that changed while the app was closed is opened as it is now: with no view of its own (the MCP server's),
  // it is shown whole when part of it cannot be seen, as after 開く. Not a change: nothing is marked unsaved.
  if (openedView) editor.showUnseen(openedView);
  canvas.focus();
  // Last, and staying: what is drawn from here on is kept only by saving it to a file.
  if (startFailed) editor.toast(importFailed ? IMPORT_FAILED : START_FAILED, true);
  started = true;
  // From here the page takes the drawings konai-draw is started with from outside (this start's, and later ones').
  api?.onOpenAsked((file, more) => { void editor.openAsked(file, more).catch(() => undefined); });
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
  /** Name the drawing again from the state (the window's title and the name at the top left). */
  updateTitle: () => void;
  state: EditorState;
  history: History<DrawElement, KindRecord[]>;
  images: ImageStore;
  sceneText: () => string;
  /** The selection frame; null for a lone line or arrow, which shows its end dots instead. */
  frameOnScreen: () => FrameOnScreen | null;
  /** The lone selected line's two end dots in window coordinates, or null. */
  endsOnScreen: () => [Point, Point] | null;
  /** The lone selected block arrow's yellow handles in window coordinates, or null. */
  arrowHandlesOnScreen: () => { head: Point; shaft: Point } | null;
  /** The shape the line end being drawn or dragged would connect to, or null. */
  bindCandidate: () => string | null;
  /** The gesture going on (a drag, a line being drawn), or null: for the smoke test. */
  action: () => unknown;
  /** Change the selection the way the editor does. */
  select: (ids: Iterable<string>) => void;
  /** Drop the blur's scratch canvases, so the next blur makes new ones. */
  forgetBlurScratch: () => void;
  /** The operations entry point and the scene as an agent reads it (for the tests and the coming MCP bridge). */
  applyOps: (ops: unknown, opts?: { expectedRevision?: number }) => unknown;
  /** Operations applied to a drawing's text — not to the open drawing — and the text that results (null when refused): what an agent's server would write to the file. For the tests of live sync. */
  applyOpsTo: (text: string, ops: unknown) => string | null;
  /** The elements as they are drawn just now (see Editor.presentLive): for the tests of how a change is shown. */
  /** The fonts and the CSS families each is drawn with (for scripts/font-widths.cjs, which measures them). */
  fontStacks: () => [string, string][];
  /** A line of text as the canvas measures it, as the table of widths has it, and as the estimate without the table (core/textWidth.ts): the tests hold the first two together. */
  widthsOf: (text: string, size: number, font: string) => [number, number, number];
  presented: () => { id: string; key: string | null; x: number; y: number; width: number; height: number; opacity: number }[];
  /** The selection frame's box as it was last drawn (null: none). */
  frameShown: () => { x: number; y: number; width: number; height: number } | null;
  describeScene: () => unknown;
  /** Open a drawing's text and draw it to a PNG data URL (konai-draw --konai-render). */
  renderDrawing: (text: string, region: Box | null, maxSide: number, showIds?: boolean) => Promise<string | null>;
  /** A drawing's text as a picture to hand on (the MCP server's export). */
  exportDrawing: Editor['exportDrawing'];
  /** The id tags the last renderDrawing with showIds drew, in that picture's pixels. */
  idTags: () => unknown;
  /** The small map: whether it is open, what it last showed, how often it drew. */
  navigator: () => unknown;
  /** The pencil fills kept as bitmaps: how many, how big; with `on`, turned on or off first (off: every line drawn, as an export draws). For the checks that hold the two pictures together. */
  fillBitmaps: (on?: boolean) => unknown;
  /** How many menu commands (new, open, save, export…) have run to their end. */
  menuDone: () => number;
  /** Whether the start is over: the drawing of the time before is back. */
  started: () => boolean;
  /** The work the open drawing is kept as (main/works.ts); null: none yet. */
  workId: () => string | null;
}

declare global {
  interface Window {
    __konaiDebug: KonaiDebug;
  }
}

/** A scene point in window coordinates. */
function onScreen([x, y]: Point): Point {
  const r = canvas.getBoundingClientRect();
  const [sx, sy] = toScreen(state.view, x, y);
  return [r.left + sx, r.top + sy];
}

function frameOnScreen(): FrameOnScreen | null {
  const frame = editor.selectedLine() ? null : selectionFrame(editor.selected());
  if (!frame) return null;
  const scr = onScreen;
  const handles = handlePositions(frame.box, frame.angle, ROTATION_GAP / state.view.zoom);
  const sel = editor.selected();
  const centerScene: Point = sel.length === 1 ? centerOf(sel[0]) : [frame.box.x + frame.box.width / 2, frame.box.y + frame.box.height / 2];
  return { angle: frame.angle, box: frame.box, centerScene, center: scr(centerScene), rotation: handles.rotation ? scr(handles.rotation) : null, handles: Object.fromEntries(Object.entries(handles).map(([k, p]) => [k, scr(p)])) };
}
function endsOnScreen(): [Point, Point] | null {
  const line = editor.selectedLine();
  if (!line) return null;
  const [start, end] = endPoints(line);
  return [onScreen(start), onScreen(end)];
}
function arrowHandlesOnScreen(): { head: Point; shaft: Point } | null {
  const arrow = editor.selectedBlockArrow();
  if (!arrow) return null;
  const { head, shaft } = blockArrowHandlesAt(arrow, state.view.zoom);
  return { head: onScreen(head), shaft: onScreen(shaft) };
}
window.__konaiDebug = {
  updateTitle: () => editor.updateTitle(),
  state, history, images, sceneText: editor.sceneText, frameOnScreen, endsOnScreen, arrowHandlesOnScreen,
  bindCandidate: editor.bindCandidate,
  action: () => editor.action,
  select: (ids) => { editor.select(ids); editor.updateUi(); editor.requestDraw(); },
  forgetBlurScratch,
  applyOps: (ops, opts) => editor.applyOps(ops, opts),
  fontStacks: () => FONTS.map((f) => [f.id, fontStack(f.id)]),
  widthsOf: (text, size, font) => [editor.measure(text, size, font), tableMeasure(text, size, font), estimateMeasure(text, size, font)],
  frameShown: () => editor.frameShown?.box ?? null,
  presented: () => editor.presentLive(state.elements).map((el) => ({ id: el.id, key: el.key ?? null, x: el.x, y: el.y, width: el.width, height: el.height, opacity: el.opacity })),
  applyOpsTo: (text, ops) => {
    const d = parseScene(text);
    if (!d.ok) return null;
    const r = applyOpsToScene(d.elements, ops, { measure: editor.measure, now: Date.now(), style: { ...DEFAULT_STYLE }, font: DEFAULT_FONT, kinds: d.appState.kinds ?? [], theme: d.appState.theme ?? null, direction: d.appState.diagramDirection ?? null });
    return r.ok ? serializeScene(r.elements, { ...d.appState, ...(r.kinds ? { kinds: r.kinds } : {}), ...(r.theme ? { theme: r.theme } : {}), ...(r.direction ? { diagramDirection: r.direction } : {}) }, { ...d.files, ...r.files }) : null;
  },
  describeScene: () => describeScene(state.elements, state.revision),
  renderDrawing: (text, region, maxSide, showIds) => editor.renderDrawing(text, region, maxSide, showIds),
  exportDrawing: (text, options) => editor.exportDrawing(text, options),
  idTags: () => editor.idTags(),
  navigator: () => editor.navigatorInfo(),
  menuDone: () => menuDone,
  started: () => started,
  workId: () => editor.workId(),
  fillBitmaps: (on) => {
    if (on !== undefined) { editor.fillBitmaps.enabled = on; editor.fillBitmaps.clear(); editor.requestDraw(); }
    return editor.fillBitmaps.stats();
  },
};
