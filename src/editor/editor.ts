// The editor object every editor module shares: the page's parts, the state, and the common operations.
// Modules never import each other; what one needs from another it calls through this object, where the
// owning module registered it when it was installed.
import rough from 'roughjs';
import type { RoughCanvas } from 'roughjs/bin/canvas';
import { DEFAULT_STYLE } from '../core/elements.ts';
import { DEFAULT_FONT } from '../core/fonts.ts';
import { DEFAULT_NOTE_STYLE } from '../core/wrap.ts';
import type { NoteStyle } from '../core/wrap.ts';
import { DEFAULT_BLUR_STYLE } from '../core/blur.ts';
import type { BlurStyle } from '../core/blur.ts';
import { DEFAULT_HIGHLIGHT_STYLE, straightHighlight } from '../core/highlight.ts';
import type { HighlightStyle } from '../core/highlight.ts';
import { DEFAULT_FILL_STYLE } from '../core/fill.ts';
import type { FillToolStyle } from '../core/fill.ts';
import { DEFAULT_BLOCK_ARROW_STYLE, blockArrowHandlesAt } from '../core/blockArrow.ts';
import type { BlockArrowHandle, BlockArrowStyle } from '../core/blockArrow.ts';
import { freeshapeStroke } from '../core/freeshape.ts';
import { DEFAULT_FREESHAPE_STYLE } from '../core/freeshapeForm.ts';
import type { FreeshapeStyle } from '../core/freeshapeForm.ts';
import { DEFAULT_PEN_STYLE } from '../core/pen.ts';
import type { PenStyle } from '../core/pen.ts';
import { DEFAULT_BRACE_STYLE } from '../core/brace.ts';
import type { BraceStyle } from '../core/brace.ts';
import { DEFAULT_LINE_STYLE, bendHandle, isShaped } from '../core/route.ts';
import type { LineStyle } from '../core/route.ts';
import type { PaletteMode } from '../core/palette.ts';
import type { WindowPositions } from '../core/windows.ts';
import { DEFAULT_EFFECT } from '../core/effects.ts';
import { rangeOf } from '../core/table.ts';
import type { CellRange, CellRef, TableCommand } from '../core/table.ts';
import { DEFAULT_LABEL_SIZE, canHoldLabels } from '../core/labels.ts';
import type { LabelSlot } from '../core/labels.ts';
import { applyOps } from '../core/ops.ts';
import type { OpsContext, OpsResult } from '../core/ops.ts';
import { allThemes } from '../core/theme.ts';
import type { Theme } from '../core/theme.ts';
import type { KindRecord } from '../core/kinds.ts';
import type { DecodedImage } from '../importImage.ts';
import { templateNamed } from '../core/templates.ts';
import type { KeptTemplate, Template } from '../core/templates.ts';
import { DEFAULT_LIVE_PREFS } from '../core/liveSync.ts';
import type { LiveConflict, LivePrefs } from '../core/liveSync.ts';
import type { LiveChange } from '../konai-api.ts';
import { emptySettings } from '../core/settings.ts';
import { docName } from '../core/topRow.ts';
import { WORK_THUMB_SIDE } from '../core/works.ts';
import type { DocName } from '../core/topRow.ts';
import type { Settings } from '../core/settings.ts';
import { centerOf, selectionFrame, normalizeAngle, outerBounds, rotatePoint } from '../core/rotate.ts';
import { expandToUnits, groupExists, unitMembers } from '../core/groups.ts';
import { DEFAULT_LAYOUT_GAP } from '../core/layout.ts';
import type { Direction } from '../core/layout.ts';
import { createHistory } from '../core/history.ts';
import { updateBoundArrows, unbindMissing, isLinear, endPoints, bindingOf, bindEndTo, curveDots, rowShare, waypointHandles } from '../core/bindings.ts';
import { outlineDots, outlineHandleDots } from '../core/curveShape.ts';
import type { End } from '../core/bindings.ts';
import type { History } from '../core/history.ts';
import { toolCursor } from '../core/cursors.ts';
import { DEFAULT_SHAPE, isShapeTool } from '../core/tools.ts';
import type { ShapeTool, Tool } from '../core/tools.ts';
import { serialize, DEFAULT_APP_STATE } from '../core/scene.ts';
import { toScene } from '../core/view.ts';
import { canvasArea, DEFAULT_CARD_SIZE, drawerWidth } from '../core/library.ts';
import { drawScene, fontFor } from '../render.ts';
import { createFillBitmaps } from '../render/fillBitmaps.ts';
import type { PencilBitmaps } from '../render/shared.ts';
import type { EndHandle, SelectionFrame } from '../render.ts';
import { createImageStore } from '../imageStore.ts';
import { createMermaidStore } from '../mermaidStore.ts';
import type { MermaidStore } from '../mermaidStore.ts';
import { createAutosaveTimer } from '../core/autosaveTimer.ts';
import type { MermaidDraft } from '../core/mermaidDraft.ts';
import type { ImageStore } from '../imageStore.ts';
import type { KonaiApi, SavedPrefs } from '../konai-api.ts';
import type { Handle } from '../core/hit.ts';
import type { IdTag } from '../core/idTags.ts';
import type { MenuEntry } from '../contextMenu.ts';
import type { ShapeName } from '../core/shapes.ts';
import type {
  AppState, Binding, BlockArrowElement, Box, DrawElement, TableCell, TableElement, EffectKind, ElementStyle, ElementType, Files, LinearElement, Point, Size, StylePatch, StyleProp, View, FlowDirection,
  FreeshapeElement,
} from '../core/types.ts';

/** Screen pixels a straight line's section must be for a faint dot (add a turn) on its middle. */
export const WAYPOINT_GAP = 24;

export type { Tool } from '../core/tools.ts';
export { isTool } from '../core/tools.ts';

const APP_NAME = 'konai-draw';
/** The drawing is written this long after the last change (ms) — and, changed on and on without such a pause, at the latest this long after the first. */
const AUTOSAVE_DELAY = 1000, AUTOSAVE_MOST = 3000;
/** How long a work's small picture is waited for when its drawing is left or its window closes (ms): one that takes longer is left out. */
const THUMB_WAIT_MS = 800;
/** How long a closing window waits for that picture, drawn and written, once the drawing itself is kept (ms): it is given up then. */
const THUMB_WAIT_AT_CLOSE_MS = 300;

/** The element with this id in index.html. Boundary: the page is ours, so the id says what element it is. */
export function $<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} is missing from the page`);
  return el as T;
}

/** The table windows (データから作成, 表の色) and the Mermaid editor: while one is open, the drawing behind it takes no keys or clipboard. */
export const TABLE_WINDOWS = '#table-data, #table-colors, #mermaid-editor';
export const tableWindowOpen = (): boolean => [...document.querySelectorAll<HTMLElement>(TABLE_WINDOWS)].some((w) => !w.hidden);

/**
 * The window that holds a change of the drawing not yet made (the colours of 表の色, a text of the Mermaid editor),
 * by the name an operation refused for it is told; null: none is open. Changes from outside wait until it is closed.
 */
export function heldBy(): string | null {
  const open = (id: string) => document.getElementById(id)?.hidden === false;
  return open('table-colors') ? 'the table colours window' : open('mermaid-editor') ? 'the Mermaid editor' : null;
}

/**
 * The windows that lie over the whole drawing and wait for an answer (下書きの一覧, 型, 設定, テンプレート, PNG に入れるもの): while one
 * is open, the drawing behind it takes no keys and no clipboard — a key pressed on a card of the list (Delete, to
 * be rid of the draft) is not one for the drawing behind. (The menu's commands: app.ts, for the list of drafts.)
 */
export const MODAL_WINDOWS = '#works-window, #kind-window, #settings, #template-window, #png-window';
export const modalWindowOpen = (): boolean => [...document.querySelectorAll<HTMLElement>(MODAL_WINDOWS)].some((w) => !w.hidden);

/** A canvas's 2D context. */
export function context2d(target: HTMLCanvasElement): CanvasRenderingContext2D {
  const c = target.getContext('2d');
  // NOTE(types): getContext can return null; the old code went on and failed at the first drawing call instead.
  if (!c) throw new TypeError('2D canvas is not available');
  return c;
}

/** What an exported PNG holds: the picture alone, or the drawing too (to be opened and changed). */
export type PngHolds = 'picture' | 'drawing';
/** The blurs of a drawing that is exported: none; there are some; there are some, and none of them was selected (a selection's PNG). */
export type PngBlur = 'none' | 'there' | 'unchosen';

/**
 * Text being edited: an existing text (id) or a new one at x, y; or, with `note`, the text of the note
 * `id`, typed in the note's inner box (x, y and the rest are then read from the note itself).
 */
export interface EditTarget {
  id: string | null;
  /** A note's text: the note is already in the elements; `fresh` when it was placed just now and not yet recorded. */
  note?: { fresh: boolean };
  /** A shape's text at one of its positions, or a line's label: the element `id` is already in the elements. */
  label?: LabelSlot;
  x: number;
  y: number;
  fontSize: number;
  fontFamily: string;
  style: ElementStyle;
  /** A turned text: its angle and the middle of the text, relative to x, y. */
  angle?: number;
  center?: Point;
  /** A cell of the table `id`; `initial` is the text it starts with (a key typed over it), else the cell's own. */
  cell?: CellRef;
  initial?: string;
}

/** Cells chosen in the lone selected table `id`: from `anchor` to `focus` (both included). */
export interface CellSelection {
  id: string;
  anchor: CellRef;
  focus: CellRef;
}

/** The gesture in progress. */
export type Action =
  | { mode: 'pan'; lastX: number; lastY: number }
  /**
   * `start`: the shape a line's first point binds to; `candidate`: the one its other end would bind to now.
   * `straight`: Shift is held, so a highlight is one straight segment from its start to the pointer; `el` keeps
   * the whole trail, so letting go of Shift gives the drawn shape back.
   */
  | { mode: 'draw'; startX: number; startY: number; el: DrawElement; start: string | null; candidate: string | null; straight?: boolean; anchor?: number | null;
      /** The circle's tool: the ellipse is kept as wide as high. */
      round?: boolean;
      /** How the two ends are tied when it is more than "to that shape": on a port, or on a line at a place (`start` and `candidate` name the same elements). */
      startTie?: Binding | null; tie?: Binding | null }
  /** Dragging one end of the lone selected line or arrow; `candidate` is the shape it binds to if let go now. */
  | { mode: 'endpoint'; id: string; end: End; startX: number; startY: number; originals: DrawElement[]; candidate: string | null; moved: boolean;
      /** How the end would be tied to `candidate`: on a port, at a place on its outline, at a place on a line. */
      tie?: Binding | null }
  /** `cellClick`: a press on a cell of the table that was already alone selected; let go unmoved, that cell is chosen. */
  | { mode: 'move'; startX: number; startY: number; originals: DrawElement[]; moved: boolean; cellClick?: { id: string; cell: CellRef } }
  /** Dragging over the cells of the lone selected table: the chosen cells run from where it began to the pointer. */
  | { mode: 'cells'; id: string }
  | { mode: 'resize'; handle: Handle; startX: number; startY: number; box: Box; originals: DrawElement[] }
  | { mode: 'box'; startX: number; startY: number; box: Box; keep: Set<string> }
  /** Dragging a turn, or a section's middle (`insert`), of the lone selected straight line. */
  | { mode: 'waypoint'; id: string; index: number; insert: boolean; startX: number; startY: number; original: LinearElement; originals: DrawElement[]; moved: boolean }
  /** Dragging the yellow handle that moves the lone selected elbow's turn. */
  /** A handle of a curve's point being dragged (a line's, or a curve freeshape's). */
  | { mode: 'curveHandle'; id: string; index: number; which: 'in' | 'out'; startX: number; startY: number; original: LinearElement | FreeshapeElement; originals: DrawElement[]; moved: boolean }
  /** A point of a curve freeshape's outline being dragged; `insert`: a stretch's middle, where a point is put in. */
  | { mode: 'outlinePoint'; id: string; index: number; insert: boolean; startX: number; startY: number; original: FreeshapeElement; originals: DrawElement[]; moved: boolean }
  | { mode: 'bend'; id: string; original: LinearElement; way: [number, number] | null; originals: DrawElement[]; moved: boolean }
  /** Dragging a yellow handle of the lone selected block arrow (`original` is it as the drag began). */
  | { mode: 'adjust'; id: string; handle: BlockArrowHandle; startX: number; startY: number; original: BlockArrowElement; originals: DrawElement[]; moved: boolean }
  | { mode: 'erase'; erased: boolean; /** Where the eraser was last (scene). */ last: Point }
  /** Dragging a column border of the lone selected table (`original` is it as the drag began). */
  | { mode: 'column'; id: string; col: number; startX: number; startY: number; original: TableElement; originals: DrawElement[]; moved: boolean }
  /** Dragging a row border of the lone selected table (its lower line, or its tab's lower edge). */
  | { mode: 'row'; id: string; row: number; startX: number; startY: number; original: TableElement; originals: DrawElement[]; moved: boolean }
  /** Dragging along the lone selected table's column or row tabs: whole columns or rows chosen from where it began. */
  | { mode: 'tabs'; id: string; kind: 'col' | 'row'; start: number }
  | {
    mode: 'rotate'; center: Point; frame: SelectionFrame; originals: DrawElement[]; delta: number;
    startPointerAngle: number; baseAngle: number;
  };
export type EraseAction = Extract<Action, { mode: 'erase' }>;

/** The state of live sync (liveSync.ts), for the page's other parts and for the tests. */
export interface LiveState {
  /** The file's elements when the drawing and the file last agreed, as prints by id; null: no file is followed. */
  base: Map<string, string> | null;
  /** The file's paper, theme and direction at that time. */
  baseLook: { paper: string; theme: string | null; direction: string | null; template: string };
  /** A change that waits until the person lets go. */
  waiting: LiveChange | null;
  /** The revision of the file last taken in from outside; null: none since the file was opened or saved. Kept with the autosave (main/reopen.ts). */
  seen: string | null;
  /** What the last change brought: ids lit, the boxes of what went, when. */
  lit: { ids: Set<string>; ghosts: Box[]; at: number } | null;
  /** How many changes were taken in, and the last one's counts. */
  taken: number;
  last: { added: number; changed: number; moved: number; removed: number; conflicts: number; waited: boolean; ms: number } | null;
  /** What both sides changed in the last change (left as the person has it). */
  conflicts: LiveConflict[];
  /** Linked: the file changed outside since the drawing was opened; while linked (and `autosave`), the person's changes are saved by themselves. `saves`: how often that was done. */
  linked: boolean;
  autosave: boolean;
  saves: number;
  /** Such a save is on its way (begun, not yet counted in `saves`): no other is begun meanwhile. */
  saving: boolean;
  /** A clock the tests set (ms) for live sync to go by, so that what is shown at a time can be looked at; null: the real one. */
  clock: number | null;
  /** When the person last touched the app (real time, ms): a change soon after is shown shorter and the view does not go after it. The tests set it to just over the limit ago (2.2 s, 3.1 s) in place of waiting. */
  touched: number;
  /** A change waits for the person to let go, and that has been said. */
  waitSaid: boolean;
  /** The system's wish for less motion, when the tests say it (null: asked of the system). */
  osReduced: boolean | null;
  /** The change being shown: when it began (by the clock), how long it takes, how many elements appear and move in it; null when nothing is in motion. */
  motion: { at: number; total: number; appearing: number; moving: number } | null;
  /** How the view went with the last change: 'watching' — it shows the whole drawing until the person moves it —, 'pinned' — it follows what changes (追いかける) —, 'off'. */
  follow: 'watching' | 'off' | 'pinned';
  /** Where the view is sliding to after a change; null when it stands. */
  viewTo: View | null;
}

/** A picture made for handing on: its PNG (a data URL), the scale it was drawn at (lowered when it would be too long), how many elements it shows, and the drawing for it to carry (null: not carried). */
export interface ExportedDrawing { png: string; scale: number; lowered: boolean; elements: number; drawing: string | null; notCarried?: 'blur' }
/** A drawing as an SVG (see core/svgContext.ts), its size in px. */
export interface ExportedSvg { svg: string; width: number; height: number; elements: number }

export interface EditorState {
  elements: DrawElement[];
  selectedIds: Set<string>;
  /** The point of the lone selected curve (a line's, or a freeshape's outline) whose handles are shown; null: none. */
  activePoint: { id: string; index: number } | null;
  /** The fixed spacing's gap (px) and direction in the 配置 section; saved in the preferences. */
  layoutGap: number;
  layoutDirection: Direction;
  /** The direction the drawing's diagram was last laid out in by the diagram operation (kept in the file); null: none. */
  diagramDirection: FlowDirection | null;
  /** The drawing's theme (its id, kept in the file; see core/theme.ts): what the operations make takes its look. Null: none. */
  theme: string | null;
  /** The diagram kinds the drawing holds (kept in the file; see core/kinds.ts). */
  kinds: KindRecord[];
  /** What the drawing's file says of itself as a template, when it is one (kept in it; see core/templates.ts). */
  template: KeptTemplate | null;
  /** The template the drawing was opened from or saved as (kept in the file, which is no template for that): the 保存 window is filled with it. */
  templateMemo: KeptTemplate | null;
  /** How the person wants changes of the file shown (kept in the preferences; see core/liveSync.ts). */
  livePrefs: LivePrefs;
  /** Live sync (liveSync.ts): how the open drawing follows its file; null until it is installed. */
  live: LiveState | null;
  /** The templates there are (the open drawing's folder's, the user's, konai-draw's own), as last read (see templateWindow.ts). */
  templates: Template[];
  /** The themes of the settings (the user's and the folder's; the built-in ones are not in this list). */
  ownThemes: Theme[];
  /** The user's settings (what the 設定 window changes), and those in force: the folder's of the open drawing laid over them. */
  settings: Settings;
  settingsLayer: Settings;
  /** The group entered by a double click (its members can be chosen one by one), or null (see core/groups.ts). */
  editingGroupId: string | null;
  tool: Tool;
  /** The tool lock: drawing tools stay picked after each shape, line, arrow, text or note. Saved in the preferences. */
  toolLocked: boolean;
  view: View;
  background: string;
  currentStyle: ElementStyle;
  currentFont: string;
  /** The next note's style; kept apart from currentStyle and saved in the preferences. */
  currentNoteStyle: NoteStyle;
  /** The next blur's way and strength; kept apart from the other next styles and saved in the preferences. */
  currentBlurStyle: BlurStyle;
  /** The next block arrow's direction; kept apart from the other next styles and saved in the preferences. */
  currentBlockArrowStyle: BlockArrowStyle;
  /** The next highlight's colour, width and opacity; kept apart from the other next styles and saved in the preferences. */
  currentHighlightStyle: HighlightStyle;
  /** The next freeshape's form; kept apart from the other next styles and saved in the preferences. */
  currentFreeshapeStyle: FreeshapeStyle;
  /** The next pen stroke's なめらか; kept apart from the other next styles and saved in the preferences. */
  currentPenStyle: PenStyle;
  /** The next brace's direction; kept apart from the other next styles and saved in the preferences. */
  currentBraceStyle: BraceStyle;
  /** The next line's and arrow's route and corners; kept apart from the other next styles and saved in the preferences. */
  currentLineStyle: LineStyle;
  /** The next fill's colour and tolerance (the fill tool); kept apart from the other next styles and saved in the preferences. */
  currentFillStyle: FillToolStyle;
  /** The shape the toolbar's shapes button shows and picks: the last shape picked. Saved in the preferences. */
  lastShape: ShapeTool;
  /** The asset library drawer is open (it covers the right edge of the canvas). Saved in the preferences. */
  libraryOpen: boolean;
  /** The chat drawer is open (in the library drawer's place: one of the two at a time). Saved in the preferences. */
  chatOpen: boolean;
  /** The scratchpad's list is shown in the library drawer (not folded away). Saved in the preferences. */
  scratchpadOpen: boolean;
  /** The size of the drawer's cards, 70–200px. Saved in the preferences. */
  libraryCardSize: number;
  /** The colour palette is open (beside the style panel). Saved in the preferences. */
  paletteOpen: boolean;
  /** How a click on the palette colours (one colour, or a set). Saved in the preferences. */
  paletteMode: PaletteMode;
  /** The colour picker's recent colours, newest first (see core/color.ts). Saved in the preferences. */
  recentColors: string[];
  /** The 効果線 window is open; the kind the effect tool places. Saved in the preferences. */
  effectsOpen: boolean;
  currentEffectKind: EffectKind;
  /** Where the floating windows were moved to (none: their usual place). Saved in the preferences. */
  windowPositions: WindowPositions;
  /** The small map at the bottom right is open (see navigator.ts). Saved in the preferences. */
  minimapOpen: boolean;
  filePath: string | null;
  dirty: boolean;
  /** How many changes were made to the drawing so far, whoever made them (see markChanged): a save tells by it whether the drawing is still what it wrote. */
  edits: number;
  /** Counts the recorded changes, undo, redo and opened drawings: an agent says which it worked from (see applyOps). */
  revision: number;
  copiedStyle: StylePatch | null;
  /** The type of the element the copied style came from (a highlight's widths become a shape's when pasted). */
  copiedStyleFrom: ElementType | null;
  /** Cells chosen in the lone selected table, or null; it goes when the selection is anything else. */
  cellSelection: CellSelection | null;
}

/** A scene to show: a parsed file, or a new empty one. */
export type SceneData = { elements: DrawElement[]; appState: AppState; files?: Files };
/** What the bar of changes that were not saved says (noticeBar.ts). */
export interface Notice {
  /** Which it is: 'restored' — a file came with its changes; 'aside' — a file came as it is now, its changes are a draft; 'draft' — changes came as a draft, their file not with them. */
  kind: 'restored' | 'aside' | 'draft';
  text: string;
  actions?: { id: string; label: string; run: () => unknown }[];
  untilChanged?: boolean;
}

/** What is chosen in the list of drafts (worksWindow.ts): a work to open, a new drawing, a file to be asked for, one of the files used last. */
export type WorkChoice = { kind: 'work'; id: string } | { kind: 'recent'; file: string } | { kind: 'new' } | { kind: 'open' };

/** One of the order functions (bring to front, ...). */
/** Where the selection goes in the stacking order. */
export type Reorder = 'front' | 'back' | 'forward' | 'backward';

/** The two colour fields the colour picker sets. */
export type ColorProp = 'strokeColor' | 'backgroundColor';

/**
 * The shared editor. Fields that change (`action`, `editing`, ...) are read and written on this object,
 * never copied out; `state` is one object for the whole run, so its fields are always read through it.
 */
export interface Editor {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly rc: RoughCanvas;
  /** The box over the canvas where a text is typed. */
  readonly textArea: HTMLTextAreaElement;
  readonly panel: HTMLElement;
  readonly api: KonaiApi | null;
  readonly state: EditorState;
  readonly history: History<DrawElement, KindRecord[]>;
  /** Picture data for image elements. Kept outside the undo history: entries are only ever added. */
  readonly images: ImageStore;
  /** The Mermaid diagrams as they are drawn. */
  readonly mermaids: MermaidStore;
  /** The gesture in progress, or null. */
  action: Action | null;
  /** Text being edited, or null. */
  editing: EditTarget | null;
  spaceDown: boolean;
  /** Arrow keys have moved the selection and its undo step is not recorded yet. */
  nudging: boolean;
  /** Where the mouse last was over the canvas, in canvas pixels, or null when it left. */
  pointerScreen: Point | null;

  selected(): DrawElement[];
  /** The selection when it is one line or arrow (shown with its two end dots, not a frame), else null. */
  selectedLine(): LinearElement | null;
  /** The selection when it is one freeshape whose outline is a curve (shown with its points too), else null. */
  selectedCurveShape(): FreeshapeElement | null;
  /** The selection when it is one block arrow (shown with its two yellow handles too), else null. */
  selectedBlockArrow(): BlockArrowElement | null;
  /** The shape the line end being drawn or dragged would bind to if let go now, or null. */
  bindCandidate(): string | null;
  measure(text: string, fontSize: number, fontId: string): number;
  scenePoint(e: MouseEvent): Point;
  /** The size of the part of the window the canvas shows: left of the asset library drawer when it is open. */
  visibleSize(): Size;
  /** The middle of that part, in canvas pixels: where clicked-in, pasted and inserted pictures go. */
  screenCenter(): Point;
  requestDraw(): void;
  resizeCanvas(): void;
  toast(message: string, stay?: boolean): void;
  updateTitle(): void;
  scheduleAutosave(): void;
  /** Show `to` for now (a chosen thing brought out from under a panel): what is saved keeps the view the person left, until they move the view themselves. */
  lendView(to: View): void;
  /** The view the person left (or what moved it for them: a fit, a change followed): the one on the screen, but for a lent one. */
  ownView(): View;
  /** From here on the autosave is written: called once what the start brings back is decided (app.ts). Before that nothing is written, so that the autosave of the start before is never written over by a drawing that is not back yet. */
  startAutosave(): void;
  /** Write the autosave now instead of when the timer runs out. */
  flushAutosave(): Promise<void>;
  /**
   * The window closes: the autosave is written now, and — after it, when the work is one a list would show — the
   * small picture of the drawing is put beside it (its card shows that). The picture holds nothing up for long:
   * one that is not made in time, or cannot be written, is left out, and the card is drawn from the drawing.
   */
  flushAtClose(): Promise<void>;
  /** The draft `id` was given the name `name` in a list of drafts: when it is the open drawing, the top left and the title say so. */
  workRenamed(id: string, name: string): void;
  /**
   * Another drawing comes into the window (called before anything of the one there is changed): the work of the
   * one before is left — written a last time and kept when it is a draft somebody drew in, else taken away — and
   * the pictures handed over are forgotten. `next`: the drawing that comes — its file (null: none); the work it
   * is, when it is one that was kept (`work`); the name a new draft is to bear, when it has one (`name`).
   */
  leaveWork(next?: { file?: string | null; work?: { id: string; touched: boolean; name: string; mermaid: MermaidDraft | null }; name?: string; touched?: boolean }): void;
  /** The drawing as it is now is what a new drawing starts as (the settings' theme and template are in): nobody has drawn in it yet. */
  workFresh(): void;
  /**
   * The open drawing — a draft — is written to its work. 'kept': it is there as it was when this was called (what
   * was drawn since is the caller's to look for); 'lost': it could not be written (nothing is kept by itself in
   * this run, the disk is full) — it is then not safe to let it go unasked; 'replaced': another drawing came into
   * the window meanwhile (the one before was kept as that one came).
   */
  keepWork(): Promise<'kept' | 'lost' | 'replaced'>;
  /** The open drawing is a draft somebody drew in, with something in it: one that is kept when another takes its place. */
  workKept(): boolean;
  /** The work of the drawing that is open; null: none yet (it gets one with its first write). */
  workId(): string | null;
  /** The name the open drawing bears as a draft (無題 2); '': none (yet), or it has a file. */
  workName(): string;
  /** Resolves once the new drawing has its name (`workName`), or it is known that none comes, or after `ms`. */
  workNamed(ms: number): Promise<void>;
  /** The open drawing is kept in its work as it is now (its last write was done). */
  workUpToDate(): boolean;
  /**
   * The text being written in the Mermaid editor as it is now (null: none, or it is in the drawing now): kept with
   * the drawing's next write — never in a file of the person's, and no change of the drawing (core/mermaidDraft.ts).
   */
  setMermaidDraft(draft: MermaidDraft | null): void;
  /** … given up by the person: taken away from what is kept at once, a write under way or not. */
  dropMermaidDraft(): void;
  /** Resolves once the last one given up is taken away (or could not be just now). */
  mermaidDraftGone(): Promise<unknown>;
  mermaidDraft(): MermaidDraft | null;
  /** The count of the changes, of the drawing and of that text (it only grows): what a save says it was begun at. */
  changeCount(): number;
  sceneText(): string;
  /** The drawing changed: it is not what its file holds. Every change goes through here (or counts itself in `state.edits`), so that a save being written does not call it saved. */
  markChanged(): void;
  /** Record the current elements as an undo step and mark the file as changed. */
  commit(): void;
  /** Apply a list of operations as one undo step, all or nothing (see core/ops.ts and applyOpsNow). */
  /** `icons`: pictures already read, by the names the operations call them (a template's picture slot filled in the pick window). */
  applyOps(ops: unknown, opts?: { expectedRevision?: number; icons?: Readonly<Record<string, DecodedImage>>; keep?: OpsContext['keep'] }): OpsResult & { revision: number };
  afterChange(): void;
  /** The one way to change the elements; unbinds gone shapes, puts bound ends back on their shapes, drops gone ids from the selection. No undo step. */
  setElements(elements: DrawElement[]): void;
  /** The one way to change the selection; always whole units (a group's members together, see core/groups.ts). */
  select(ids: Iterable<string>): void;
  /** Go into a group: its members (or inner groups) are then chosen one by one. */
  enterGroup(id: string): void;
  /** Come out of the entered group; the choice widens to whole units again. */
  leaveGroup(): void;
  /** The box round the entered group's members (its dashed frame), or null. */
  enteredGroupBox(): Box | null;
  /** Make the chosen units one group / take the chosen groups apart (each one undo step). */
  groupSelected(): void;
  ungroupSelected(): void;
  /** How many things the 配置 section would lay out (the chosen units, lines that follow shapes left out). */
  layoutCount(): number;
  /** The box shape of what is chosen, for the 形 row: a name, 'mixed' when they differ, null when it does not apply (see shapePicker.ts). */
  shapeChoice(): ShapeName | 'mixed' | null;
  setTool(tool: Tool): void;
  /** Turn the tool lock on or off and save it. */
  toggleToolLock(): void;
  savePrefs(): Promise<boolean> | undefined;
  /** The preferences are in the state as the file has them. */
  prefsRead(): void;

  // Registered by the modules that own them.
  /** panel.ts */
  updateUi(): void;
  /**
   * Set a style field as a press on the style panel does: on the selection (one undo step) and as the next
   * style (shapes, notes, blurs and highlights each keep their own).
   */
  applyStyle(prop: StyleProp, value: string | number | boolean): void;
  /** Several style fields at once, each as applyStyle sets it, as one undo step (the colour palette's sets). */
  applyStyles(patch: StylePatch): void;
  /** The colour the style panel shows for `prop`, and whether the panel is for notes alone; null while it is hidden. */
  panelColor(prop: ColorProp): { color: string; notes: boolean } | null;
  /** text.ts */
  startEditing(target: EditTarget): void;
  finishEditing(): void;
  /**
   * While a shape's or line's text is typed: its box laid out again (after its size or font changed), and, when
   * `focus`, the caret given back to it. False when no such text is being typed.
   */
  resumeTyping(focus: boolean): boolean;
  loadTextFonts(elements: readonly DrawElement[], mermaids?: MermaidStore): Promise<void>;
  fixTextSizes(): void;
  refitText(elements: readonly DrawElement[]): Promise<void>;
  /** pointer.ts */
  endAction(e?: PointerEvent): void;
  /** commands.ts */
  undo(): void;
  redo(): void;
  deleteSelected(): void;
  duplicateSelected(): void;
  selectAll(): void;
  reorder(to: Reorder): void;
  copyStyle(el: DrawElement | null): void;
  pasteStyle(): void;
  nudge(dx: number, dy: number): void;
  endNudge(): void;
  /** files.ts */
  /** `as`: the work the drawing is, when it is one that was kept (`work`); the name a new draft is to bear (`name`). */
  loadScene(result: SceneData, filePath: string | null, as?: { work?: { id: string; touched: boolean; name: string; mermaid: MermaidDraft | null }; name?: string }): void;
  newFile(): Promise<void>;
  /** A new drawing in the window, as 新規 makes it — nothing is asked (the start's first drawing; files.ts). */
  freshDrawing(): Promise<void>;
  /** Work `id` (a draft, a file's work with unsaved changes) opened in place of the drawing that is open; false: it was not. */
  openWork(id: string): Promise<boolean>;
  /** The list of drafts shown, and what is chosen there done (`atStart`: there is no drawing yet — closed without a choice, a new one is begun). */
  chooseWork(atStart?: boolean): Promise<void>;
  /**
   * The list of drafts as a window that gives a choice back (worksWindow.ts): a work's id, a new drawing, a file
   * to be asked for — or null: closed without one. What is done with the choice is the caller's. `words`: what the
   * window says as it comes (why the choice before came to nothing).
   */
  pickWork(atStart?: boolean, words?: string): Promise<WorkChoice | null>;
  /** The list of drafts is closed without a choice (another drawing came into the window meanwhile). */
  closeWorks(): void;
  /** Whether the list of drafts is shown. */
  worksShown(): boolean;
  /**
   * A question of the app's (a window of the system's: unsaved changes, going back to what is saved) is put, and
   * its answer waited for. While it is on the screen the drawing takes no key, no cut or paste and no command of
   * the menu (`asking`): what the person does then is answering it.
   */
  ask<T>(question: () => Promise<T>): Promise<T>;
  /** Whether a question of the app's is on the screen. */
  asking(): boolean;
  /**
   * The work of the open drawing — a file's, whose unsaved changes the person chose to give up as the window
   * closes — is taken away, and not written again while the drawing stays as it is.
   */
  dropWork(): Promise<void>;
  /** The work given up as the window was to close is kept again: the window stays after all. */
  keepDropped(): void;
  /** The person chose not to save (dropWork), and the drawing has not changed since. */
  droppedStill(): boolean;
  /** Nothing would be lost if the window went now: there is nothing unsaved, or the app has it — pictures too —, or the person gave it up. */
  workSafe(): boolean;
  /**
   * The bar that tells of changes that were not saved (noticeBar.ts) — it stays until it is closed, or what it
   * speaks of is over. `untilChanged`: it goes once something is drawn or the drawing is saved. `actions`: its
   * buttons, before 閉じる.
   */
  showNotice(notice: Notice): void;
  hideNotice(): void;
  /** The bar looks whether what it speaks of is over (called with every change of the drawing's name or state). */
  watchNotice(): void;
  /** Whether the window may be closed: a file's drawing with unsaved changes, and any drawing the app could not keep, is asked about (save, do not save, stay). `atEnd`: the system ends the session — only what could not be kept is. */
  mayClose(waiting?: () => void, atEnd?: boolean): Promise<boolean>;
  /** The window said it may close, and stays after all (another window's person cancelled 終了). */
  closeKept(): void;
  /** 保存済みの中身に戻す: the drawing of a file goes back to what the file holds, after the person said so. */
  revertToSaved(): Promise<void>;
  openFile(): Promise<void>;
  /** One of 最近使ったファイル opened, as 開く opens one. 'gone': it is not there any more; 'no': not opened here. */
  openRecent(file: string): Promise<'opened' | 'gone' | 'no'>;
  /**
   * Saves the drawing to its file, or asks for one (`saveAs`, or a drawing that has none). Whether it was saved: it
   * may be unsaved again by then (`state.dirty`), when it was changed while the file was written. `byItself`: not
   * asked for by the person — left for later while they are at work on something.
   */
  saveFile(saveAs: boolean, byItself?: boolean): Promise<boolean>;
  /** Open a drawing konai-draw was started with from outside (a whole path, as the main process gives it): see files.ts. */
  openAsked(file: string): Promise<void>;
  /** Resolves when no save to the drawing's file is being written (one waiting for a dialog is not waited for). */
  savesOver(): Promise<void>;
  exportPng(): Promise<void>;
  /**
   * pngWindow.ts: asks what a PNG is to hold; null: the person gave it up. `part`: it is the selection's. `blur`:
   * whether the drawing may go in at all (a drawing with a blur may not), and what is said when not.
   */
  pickPngHolds(part: boolean, blur: PngBlur): Promise<PngHolds | null>;
  /** That window is closed as given up (another drawing came into the window meanwhile). */
  closePngWindow(): void;
  pngWindowShown(): boolean;
  /** The drawing as an SVG file, where the user says. */
  exportSvg(): Promise<void>;
  /**
   * A drawing given as file text, opened and drawn to a PNG data URL as the PNG export does (its texts measured in
   * their fonts first): all of it, or `region`; the long side at most `maxSide`. Null when it cannot be read or is
   * empty. For konai-draw --konai-render (the MCP server's render).
   */
  renderDrawing(text: string, region: Box | null, maxSide: number, showIds?: boolean): Promise<string | null>;
  /** files.ts: a drawing's text as a picture to hand on (see core/exportOptions.ts for `options`), with the text of what was drawn; or why not. */
  exportDrawing(text: string, options: unknown): Promise<ExportedDrawing | ExportedSvg | { error: string }>;
  /** The id tags the last renderDrawing with showIds drew (none otherwise). */
  idTags(): readonly IdTag[];
  /** Put the selected elements on the clipboard as a PNG and say so. */
  copySelectionPng(): Promise<void>;
  /** Save the selected elements as a PNG, asking where. */
  saveSelectionPng(): Promise<void>;
  /** images.ts */
  pasteAt(point: Point): void;
  insertImage(): Promise<void>;
  /**
   * Take in pictures and place them centred on `center` (scene coordinates), or on screenCenter() when it is null.
   * One undo step for all.
   */
  importImages(items: readonly { bytes: Uint8Array<ArrayBuffer>; mimeType: string }[], center: Point | null): Promise<void>;
  /** library.ts: show the drawer open or closed as state.libraryOpen says (at start-up; not saved). */
  showLibrary(): void;
  /** library.ts: close the drawer when it is open (the chat opens in its place). */
  closeLibrary(): void;
  /** scratchpad.ts: read the scratchpad's items again and show them (the library drawer was opened). */
  showScratchpad(): void;
  /** scratchpad.ts: whether a drag of the selection let go at `e` is over the scratchpad (it is shown as taking it, or not, as asked). */
  scratchpadAim(e: PointerEvent | null): boolean;
  /** scratchpad.ts: keep the selection as an item of the scratchpad. */
  keepInScratchpad(): Promise<void>;
  /** chat.ts: show the chat drawer open or closed as state.chatOpen says (at start-up). */
  showChat(): void;
  /** chat.ts: close the chat drawer when it is open (the library opens in its place). */
  closeChat(): void;
  /** palette.ts: show the colour palette open or closed as state.paletteOpen says (at start-up). */
  showPalette(): void;
  /** effects.ts: show the 効果線 window open or closed, its kind pressed, as the state says. */
  showEffects(): void;
  /** effects.ts: open the 効果線 window, or close it (… menu, K). */
  toggleEffects(): void;
  /** floating.ts: put the floating windows where state.windowPositions says, kept in sight. */
  placeWindows(): void;
  /** topRow.ts: show the drawing's name (and the mark of unsaved changes) at the top left of the page. */
  showDocName(doc: DocName): void;
  /** topRow.ts: the paper's colour, for the plate under the name and the name's ink (light on a dark paper). */
  showPaper(color: string): void;
  /** topRow.ts: put the name and the zoom's buttons where the window's width, the bars and an open drawer leave room. */
  layoutTopRow(): void;
  /**
   * fill.ts: a click with the fill tool at the pointer of `e`: recolours the fill under it (Shift: takes it away),
   * or fills the region round it, or says why it cannot. One undo step.
   */
  fillClick(e: MouseEvent): void;
  /**
   * table.ts: a new table of these texts (the first row a header unless `header` is false), centred on `at`
   * (scene coordinates) or on screenCenter() when it is null; selected, one undo step.
   */
  placeTable(texts: readonly (readonly string[])[], at: Point | null, header?: boolean, formats?: readonly (readonly Pick<TableCell, 'align' | 'bold' | 'italic'>[])[]): TableElement;
  /** table.ts: the rows × columns grid under the shapes button. */
  openTableGrid(): void;
  /** table.ts: a key while cells are chosen (see cellKey); true when it was taken. `typing`: letters are left to the waiting text box. */
  cellKey(e: KeyboardEvent, typing?: boolean): boolean;
  /** text.ts: the chosen cell's waiting text box placed, focused, or put away, as the state says (see updateUi). */
  syncCellStandby(): void;
  /** text.ts: the text box is waiting over a chosen cell (nothing typed yet). */
  cellStandby(): boolean;
  /** table.ts: the chosen cells as TSV (cut: their texts cleared, one undo step), or null when none are chosen. */
  copyCells(cut: boolean): string | null;
  /** table.ts: rows pasted into the chosen cells; false when none are chosen. */
  pasteCells(rows: readonly (readonly string[])[]): boolean;
  /** table.ts: a row or column in or out, or chosen, at `range` of `table` (the right-click menu). */
  tableCommand(command: TableCommand, table: TableElement, range: CellRange): void;
  /** tableData.ts: the データから作成 window, for a new table (null) or to edit table `id`. */
  openTableData(id: string | null): void;
  /** ports.ts: the right-click menu's items for the connection points of the lone selected shape `hit`, right-clicked at scene point `at`. */
  portItems(hit: DrawElement | null, at: Point): MenuEntry[];
  /** mermaidRelease.ts: diagram `id` turned into boxes and lines of its own, once the person says so. */
  releaseMermaid(id: string): Promise<void>;
  /**
   * mermaidEditor.ts: the Mermaid editor, for a new diagram (null) or diagram `id`; whether it is open (and then
   * says that the menu waits for it to be closed: `mermaidEditorHolds`).
   */
  openMermaidEditor(id: string | null): void;
  /** The editor opened with a text that was being written as the app was gone (core/mermaidDraft.ts), over the drawing it is kept with. */
  reopenMermaidEditor(draft: MermaidDraft): void;
  /** Another drawing came into the window: an editor that was put away (`leaveMermaidEditor`) does not come back over it. */
  forgetMermaidEditor(): void;
  mermaidEditorHolds(): boolean;
  /**
   * The window is to be closed: the editor is put away — a text that was changed is asked about first; false: the
   * person goes on writing. Should the window stay after all, the editor is there again as it was (`resume…`).
   */
  leaveMermaidEditor(): Promise<boolean>;
  resumeMermaidEditor(): void;
  /** The window closes unasked (the system ends): a changed text goes into the drawing as it is, which is kept. */
  keepMermaidText(): void;
  /** settingsWindow.ts: the 設定 window; the settings read again (the user's, and the folder's of the open drawing); a theme's look for what is drawn next. */
  openSettings(): void;
  closeSettings(): void;
  loadSettings(): Promise<void>;
  /**
   * The window is to be closed: what is written in 設定 and not saved is asked about first; false: the window stays.
   * Given up, it is kept in the form all the same until the window is gone (`settingsKept`: it stays after all).
   */
  leaveSettings(): Promise<boolean>;
  settingsKept(): void;
  useTheme(id: string, quiet?: boolean): void;
  /** kindWindow.ts: the 型から作る window. */
  /** The 型から作る window: with a diagram's record, to make that one again from its text; else for a new one (or the chosen one). */
  openKinds(record?: KindRecord): void;
  /** What operations applied now are applied with (see core/ops.ts). */
  opsContext(): OpsContext;
  /**
   * liveSync.ts: follow the file of the drawing just opened or saved (`text`: what the file holds; null: none);
   * take a change of the file into the drawing; before saving, take in what the file holds that was not seen yet;
   * draw what the last change brought, lit.
   */
  liveArm(text: string | null, saved?: boolean): void;
  /** liveSync.ts: the selected elements' names (as an agent writes them) onto the clipboard. */
  copyNames(): void;
  liveTake(change: LiveChange): Promise<void>;
  liveSettle(): Promise<void>;
  drawLive(ctx: CanvasRenderingContext2D): void;
  /** The selection frame as it was last drawn (while a change slides: where the element is shown): for the tests. */
  frameShown: SelectionFrame | null;
  /** liveSync.ts: the elements as they are shown just now — while a change of the file is still appearing, what has not come yet is left out, what is coming is faint, what moves is on its way. The list itself when nothing is in motion. */
  presentLive(elements: readonly DrawElement[]): readonly DrawElement[];
  /**
   * templateWindow.ts: the テンプレートから作る window (opened on `id` when given) and the テンプレートに保存 one; the
   * templates read again; the settings window's テンプレート pane (it says what happened through `say`, and asks to be drawn again through `again`).
   */
  openTemplates(id?: string): void;
  openSaveTemplate(): void;
  /** Another drawing comes into the window: the テンプレートに保存 window was about the one before, and is closed. */
  closeSaveTemplate(): void;
  loadTemplates(): Promise<void>;
  templatesPane(say: (words: string, bad?: boolean) => void, again: () => void): Node[];
  /** files.ts: a PNG data URL of elements that are not the drawing's, on `paper` (null when there is nothing); a drawing's text opened as a new drawing. */
  /** `files`: the pictures of those elements, when they are not the open drawing's (another drawing's: they are not taken into this one). */
  pictureOf(elements: readonly DrawElement[], paper: string, maxSide: number, files?: Files): Promise<string | null>;
  /** `memo`: the template it is the text of, which the drawing remembers. */
  openText(text: string, memo: KeptTemplate): Promise<boolean>;
  /** paper.ts: the 紙の色 window. */
  openPaper(): void;
  /** library.ts: the drawer reads its libraries again, when it is open. */
  reloadLibrary(): void;
  /** navigator.ts: show the whole drawing (with `onlyIfOutside`, only when some of it is out of sight); false when the view stayed. */
  fitToScene(onlyIfOutside?: boolean): boolean;
  /** Shows what was added to a drawing that holds things, by the least move (see navigator.ts). */
  reveal(ids: readonly string[]): boolean;
  /** A drawing just opened with no view of its own (100 % from the origin) is shown whole when part of it cannot be seen (see files.ts). */
  showUnseen(view: { zoom: number; scrollX: number; scrollY: number }): void;
  /** navigator.ts: the small map drawn as things are now (the end of every draw). */
  drawNavigator(): void;
  /** The screen's pencil fills kept as bitmaps (render/fillBitmaps.ts). */
  fillBitmaps: PencilBitmaps;
  /** navigator.ts: what the map last showed, for the tests. */
  navigatorInfo(): unknown;
  /** tableColors.ts: the 表の色 window for table `id`. */
  openTableColors(id: string): void;
  /** tableColors.ts: the 表の色 window closed as by 取り消し (the table as it was); nothing when it is shut. */
  cancelTableColors(): void;
}

/** The element being drawn: a line bound to the shapes its ends are over, a highlight straight while Shift is held. */
/** Editing one label of `el` (a shape's position, or a line's label), in its font and size. */
export function labelTarget(el: DrawElement, slot: LabelSlot): EditTarget {
  const holds = canHoldLabels(el) || el.type === 'line' || el.type === 'arrow';
  const size = holds && el.labelSize ? el.labelSize : DEFAULT_LABEL_SIZE;
  const font = holds && el.labelFont ? el.labelFont : DEFAULT_FONT;
  return { id: el.id, label: slot, x: el.x, y: el.y, fontSize: size, fontFamily: font, style: el };
}

export function drawnElement({ el, start, candidate, straight, startTie, tie }: Extract<Action, { mode: 'draw' }>): DrawElement {
  if (isLinear(el)) {
    const first = start === null ? null : startTie?.elementId === start ? startTie : { elementId: start };
    const last = candidate === null ? null : tie?.elementId === candidate ? tie : { elementId: candidate };
    return bindEndTo(bindEndTo(el, 'start', first), 'end', last);
  }
  if (el.type === 'highlight' && straight) return straightHighlight(el);
  return el;
}

/** The element being drawn as it is shown: a freeshape is still an open pen line (it closes when let go). */
function shownWhileDrawn(action: Extract<Action, { mode: 'draw' }>): DrawElement {
  const el = drawnElement(action);
  return el.type === 'freeshape' ? freeshapeStroke(el) : el;
}

/** Stands in for an operation until the module that owns it is installed. */
/** Where an end tied to a table's row would sit, as shares of the table's box (shown with the anchor's mark); null for any other tie. */
function rowMark(elements: readonly DrawElement[], tie: Binding | null | undefined): Point | null {
  if (!tie || tie.row === undefined) return null;
  const table = elements.find((el) => el.id === tie.elementId);
  const share = table ? rowShare(table, tie.row) : null;
  return share === null ? null : [tie.side === 'left' ? 0 : 1, share];
}

const notInstalled = (name: string) => (): never => {
  throw new Error(`editor: ${name} is not installed`);
};

export function createEditor(): Editor {
  const canvas = $<HTMLCanvasElement>('canvas');
  const ctx = context2d(canvas);
  const rc = rough.canvas(canvas);
  // The screen's pencil fills, kept as bitmaps between frames (render/fillBitmaps.ts).
  const fillBitmaps = createFillBitmaps({
    createSurface(width, height) {
      // A canvas of the page's, as the screen's is: an OffscreenCanvas cuts a clip's edge otherwise (not
      // softened), and a table's round corners would not be the screen's, pixel for pixel.
      const tile = document.createElement('canvas');
      tile.width = width;
      tile.height = height;
      const tileCtx = tile.getContext('2d');
      if (!tileCtx) return null;
      return { ctx: tileCtx, rc: rough.canvas(tile), finish: () => ({ image: tile, release: () => { tile.width = 0; tile.height = 0; } }) };
    },
  });
  const textArea = $<HTMLTextAreaElement>('text-editor');
  const panel = $('style-panel');
  const api: KonaiApi | null = window.konai ?? null;

  const state: EditorState = {
    elements: [],
    selectedIds: new Set(),
    activePoint: null,
    editingGroupId: null,
    layoutGap: DEFAULT_LAYOUT_GAP,
    layoutDirection: 'vertical',
    diagramDirection: null,
    theme: null,
    kinds: [],
    template: null,
    templateMemo: null,
    templates: [],
    live: null,
    livePrefs: { ...DEFAULT_LIVE_PREFS },
    ownThemes: [],
    settings: emptySettings(),
    settingsLayer: emptySettings(),
    tool: 'selection',
    toolLocked: false,
    view: { zoom: 1, scrollX: 0, scrollY: 0 },
    background: DEFAULT_APP_STATE.viewBackgroundColor,
    currentStyle: { ...DEFAULT_STYLE },
    /** Font for the next text. Kept apart from currentStyle: only texts carry a font. */
    currentFont: DEFAULT_FONT,
    currentNoteStyle: { ...DEFAULT_NOTE_STYLE },
    currentBlurStyle: { ...DEFAULT_BLUR_STYLE },
    currentBlockArrowStyle: { ...DEFAULT_BLOCK_ARROW_STYLE },
    currentHighlightStyle: { ...DEFAULT_HIGHLIGHT_STYLE },
    currentFreeshapeStyle: { ...DEFAULT_FREESHAPE_STYLE },
    currentPenStyle: { ...DEFAULT_PEN_STYLE },
    currentBraceStyle: { ...DEFAULT_BRACE_STYLE },
    currentLineStyle: { ...DEFAULT_LINE_STYLE },
    currentFillStyle: { ...DEFAULT_FILL_STYLE },
    lastShape: DEFAULT_SHAPE,
    libraryOpen: false,
    chatOpen: false,
    scratchpadOpen: true,
    paletteOpen: false,
    paletteMode: 'single',
    libraryCardSize: DEFAULT_CARD_SIZE,
    recentColors: [],
    effectsOpen: false,
    minimapOpen: false,
    currentEffectKind: DEFAULT_EFFECT,
    windowPositions: {},
    filePath: null,
    dirty: false,
    edits: 0,
    revision: 0,
    /** Style taken by "copy style"; kept for this run only. */
    copiedStyle: null,
    copiedStyleFrom: null,
    cellSelection: null,
  };
  // (A step carries what the drawing remembers of its kinds: undone with it.)
  const history = createHistory<DrawElement, KindRecord[]>([], 200, []);
  /** Ends once a frame has been shown (in a window that shows none, after a quarter of a second). */
  const frameShown = (): Promise<void> => new Promise((ok) => {
    const late = setTimeout(ok, 250);
    requestAnimationFrame(() => { clearTimeout(late); setTimeout(ok); });
  });
  const images = createImageStore(() => requestDraw());
  const mermaids = createMermaidStore(() => { requestDraw(); editor.updateUi(); }, frameShown);
  const autosaveTimer = createAutosaveTimer(() => { void writeAutosave().catch(() => undefined); }, AUTOSAVE_DELAY, AUTOSAVE_MOST);
  let autosaveStarted = false;
  let framePending = false;
  let toastTimer: number | undefined;
  /** Pictures already handed to the work of the drawing that is open (emptied when another drawing comes: leaveWork). */
  const autosavedImages = new Set<string>();

  const selected = () => state.elements.filter((el) => state.selectedIds.has(el.id));
  const selectedLine = (): LinearElement | null => {
    const sel = state.selectedIds.size === 1 ? selected() : [];
    return sel.length === 1 && isLinear(sel[0]) ? sel[0] : null;
  };
  const selectedCurveShape = (): FreeshapeElement | null => {
    const sel = state.selectedIds.size === 1 ? selected() : [];
    return sel.length === 1 && sel[0].type === 'freeshape' && sel[0].form === 'curve' ? sel[0] : null;
  };
  const selectedBlockArrow = (): BlockArrowElement | null => {
    const sel = state.selectedIds.size === 1 ? selected() : [];
    return sel.length === 1 && sel[0].type === 'blockArrow' ? sel[0] : null;
  };
  const bendOf = (line: LinearElement | null): Point[] | null => {
    const at = line ? bendHandle(line) : null;
    return at ? [at] : null;
  };
  const bindCandidate = (): string | null => (editor.action?.mode === 'draw' || editor.action?.mode === 'endpoint' ? editor.action.candidate : null);
  const measure = (text: string, fontSize: number, fontId: string): number => {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.font = fontFor(fontSize, fontId);
    const w = ctx.measureText(text).width;
    ctx.restore();
    return w;
  };
  const scenePoint = (e: MouseEvent): Point => {
    const r = canvas.getBoundingClientRect();
    return toScene(state.view, e.clientX - r.left, e.clientY - r.top);
  };
  const visibleSize = (): Size => canvasArea({ width: window.innerWidth, height: window.innerHeight }, drawerWidth(state, window.innerWidth));
  const screenCenter = (): Point => {
    const { width, height } = visibleSize();
    return [width / 2, height / 2];
  };

  /** How long nothing must be drawn after a frame whose pencil fills changed or moved, before the frame that makes their bitmaps. */
  const FILL_SETTLE_MS = 150;
  let fillSettle: ReturnType<typeof setTimeout> | undefined;
  /** The next frame is that one. */
  let fillsStill = false;

  function requestDraw() {
    if (framePending) return;
    framePending = true;
    requestAnimationFrame(() => {
      framePending = false;
      draw();
    });
  }

  /** The paper's colour as the top row was last told it (topRow.ts: the plate under the drawing's name). */
  let paperShown: string | null = null;

  function draw() {
    // Whatever changed the paper (the paper window, a theme, a file opened or taken in, an operation) draws: told here.
    if (paperShown !== state.background) editor.showPaper(paperShown = state.background);
    const sel = selected();
    const { action, editing } = editor;
    // A line being drawn is shown with its ends already on the shapes they will bind to.
    // (A change of the file that is still being shown — added elements appearing, moved ones sliding — is drawn as far as it has come: liveSync.ts.)
    const drawing = action?.mode === 'draw' ? updateBoundArrows([...state.elements, shownWhileDrawn(action)]) : editor.presentLive(state.elements);
    // While a change is shown, a selected element's frame and handles stand where it is shown (on its way), not where it will be.
    const onWay = drawing === state.elements || action?.mode === 'draw' || !sel.length ? null : new Map(drawing.map((el) => [el.id, el]));
    const shownSel = onWay ? sel.map((el) => onWay.get(el.id) ?? el) : sel;
    const lineNow = editing ? null : selectedLine();
    const lineShown = lineNow && onWay ? onWay.get(lineNow.id) : lineNow;
    const line = lineShown && isLinear(lineShown) ? lineShown : lineNow;
    const blockArrow = editing ? null : selectedBlockArrow();
    const curveNow = editing ? null : selectedCurveShape();
    const curveShown = curveNow && onWay ? onWay.get(curveNow.id) : curveNow;
    const curveShape = curveShown?.type === 'freeshape' ? curveShown : curveNow;
    // The chosen point of the lone selected curve: its handles, and the point lit.
    const active = state.activePoint;
    const handleDots = !active ? [] : line && line.id === active.id ? curveDots(line, active.index) : curveShape && curveShape.id === active.id ? outlineHandleDots(curveShape, active.index) : [];
    const activeAt = !active ? null : line && line.id === active.id && isShaped(line) ? linePointAt(line, active.index) : curveShape && curveShape.id === active.id ? outlineDots(curveShape, Infinity).find((d) => d.index === active.index)?.point ?? null : null;
    const candidate = bindCandidate();
    const frame = editing || line ? null : currentFrame(shownSel);
    editor.frameShown = frame;
    // The frame after things held still makes the moved pencil fills' bitmaps again; not while a gesture goes on.
    fillBitmaps.beginFrame(canvas.width, canvas.height, { remake: fillsStill && !action });
    fillsStill = false;
    drawScene(ctx, rc, drawing, state.view, {
      fillBitmaps,
      held: action !== null,
      background: state.background,
      dpr: window.devicePixelRatio || 1,
      selected: shownSel,
      selectionFrame: frame,
      endHandles: line ? endHandles(line) : null,
      waypoints: line ? waypointHandles(line, WAYPOINT_GAP / state.view.zoom) : curveShape ? outlineDots(curveShape, WAYPOINT_GAP / state.view.zoom) : null,
      curveHandles: handleDots,
      activePoint: activeAt,
      // A lone block arrow's yellow handles; a lone elbow's one, on the section its turn moves.
      shapeHandles: blockArrow ? Object.values(blockArrowHandlesAt(blockArrow, state.view.zoom)) : bendOf(line),
      bindTarget: candidate === null ? null : state.elements.find((el) => el.id === candidate) ?? null,
      bindPort: (action?.mode === 'draw' || action?.mode === 'endpoint') && action.tie?.elementId === candidate ? action.tie?.port ?? null : null,
      bindAnchor: (action?.mode === 'draw' || action?.mode === 'endpoint') && action.tie?.elementId === candidate ? action.tie?.anchor ?? rowMark(state.elements, action.tie) : null,
      selectionBox: action?.mode === 'box' ? action.box : null,
      groupFrame: enteredGroupBox(),
      // A text being typed is the text box's; a label being typed is drawn as it is typed, with its shape.
      skipId: editing && !editing.note && !editing.label && !editing.cell ? editing.id : null,
      cellRange: cellRangeShown(),
      tableTabs: tabsShown(),
      bareId: editing?.note ? editing.id : null,
      blurOutlines: state.tool === 'blur',
      images,
      mermaids,
    });
    // A pencil fill that changed was drawn line by line (a zoom, a new size), one that moved from the bitmap of
    // where it was: once things hold still, one more frame makes their bitmaps, so the next pan or drag starts
    // with them ready. That frame's picture is what the lines give.
    clearTimeout(fillSettle);
    if (fillBitmaps.unmade || (fillBitmaps.moved && !editor.action)) fillSettle = setTimeout(() => { fillsStill = true; requestDraw(); }, FILL_SETTLE_MS);
    // What a change of the file brought, lit for a moment (liveSync.ts).
    editor.drawLive(ctx);
    $('hint').hidden = drawing.length > 0 || editing !== null;
    editor.drawNavigator();
  }

  /** The chosen cells' box, framed over their table; none while a cell is typed in (the text box shows where). */
  function cellRangeShown(): { table: TableElement; range: CellRange } | null {
    const cells = state.cellSelection;
    if (!cells || editor.editing) return null;
    const table = state.elements.find((el) => el.id === cells.id);
    return table?.type === 'table' ? { table, range: rangeOf(cells.anchor, cells.focus) } : null;
  }

  /** The lone selected table's row and column tabs (with the chosen cells lit), unless something is typed or dragged. */
  function tabsShown(): { table: TableElement; chosen: CellRange | null } | null {
    if (editor.editing || (editor.action && editor.action.mode !== 'tabs' && editor.action.mode !== 'cells')) return null;
    const sel = selected();
    const table = sel.length === 1 && sel[0].type === 'table' ? sel[0] : null;
    if (!table) return null;
    const cells = state.cellSelection;
    return { table, chosen: cells?.id === table.id ? rangeOf(cells.anchor, cells.focus) : null };
  }

  /** Where point `index` of a line is drawn (its angle folded in), or null when it has none. */
  const linePointAt = (line: LinearElement, index: number): Point | null => {
    const p = line.points[index];
    if (!p) return null;
    const at: Point = [line.x + p[0], line.y + p[1]];
    const angle = normalizeAngle(line.angle);
    return angle ? rotatePoint(at, centerOf(line), angle) : at;
  };

  /** The end dots of the lone selected line; a bound end is filled. */
  const endHandles = (line: LinearElement): EndHandle[] => endPoints(line).map((point, i) => ({ point, bound: !!bindingOf(line, i ? 'end' : 'start') }));

  /** The frame round the selection; while several turn together, the frame they started in, turned. */
  function currentFrame(sel: readonly DrawElement[]): SelectionFrame | null {
    const { action } = editor;
    if (action?.mode === 'rotate' && sel.length > 1) return { box: action.frame.box, angle: normalizeAngle(action.delta) };
    return selectionFrame(sel);
  }

  function resizeCanvas() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
    draw();
  }

  /** `stay`: it does not go by itself after a few seconds (only the next message takes its place). */
  function toast(message: string, stay = false) {
    const el = $('toast');
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    if (!stay) toastTimer = setTimeout(() => { el.hidden = true; }, 4000);
  }

  function updateTitle() {
    const doc = docName(state.filePath, state.dirty, workName);
    const title = `${doc.shown} — ${APP_NAME}`;
    document.title = title;
    api?.setTitle(title, state.filePath, state.dirty);
    // The same name at the top left of the page (topRow.ts): every way a drawing gets its name or loses it comes here.
    editor.showDocName(doc);
    editor.watchNotice();
  }

  function workNamed(ms: number): Promise<void> {
    // (Before the start is over, and after one that failed, no name is on its way.)
    if (workName || !autosaveStarted) return Promise.resolve();
    let timer: ReturnType<typeof setTimeout> | undefined;
    // (The name is given in the works' turn, asked for as the drawing came.)
    return Promise.race([inTurn(async () => undefined), new Promise<void>((r) => { timer = setTimeout(r, ms); })]).finally(() => clearTimeout(timer));
  }

  function scheduleAutosave() {
    if (api) autosaveTimer.changed();
  }

  /** The view the app moved by itself (navigator.ts), and the person's own before it: that one is saved while the lent one is on the screen. */
  let lent: { to: View; own: View } | null = null;
  const ownView = (): View => (lent?.to === state.view ? lent.own : state.view);
  const lendView = (to: View) => {
    lent = { to, own: ownView() };
    state.view = to;
  };

  /** The drawing's own settings as a file has them: background, view, and the diagram's direction when it has one. */
  const appStateNow = () => ({ viewBackgroundColor: state.background, ...ownView(), ...(state.diagramDirection ? { diagramDirection: state.diagramDirection } : {}), ...(state.theme ? { theme: state.theme } : {}), ...(state.kinds.length ? { kinds: state.kinds } : {}), ...(state.template ? { template: state.template } : {}), ...(state.templateMemo ? { templateMemo: state.templateMemo } : {}) });

  // ---------- the work the drawing is kept as (core/works.ts, main/works.ts) ----------
  // The drawing in the window is one work, with an id of its own; another drawing in the window is another work.
  // A drawing with no file is a draft: its work is kept when another drawing takes its place (the list of drafts
  // shows it: worksWindow.ts) — once somebody drew in it, and while there is anything in it. A new drawing nobody
  // drew in is not written at all. A file's work is kept only while its drawing is open, and after that when it
  // has changes the person was not asked about (the app was closed, or died).
  /** The work of the drawing that is open; null: it has none yet (a draft is given one as it comes; a file's drawing asks for one with its first write). */
  let workId: string | null = null;
  /** The name the open drawing bears as a draft; '': none (yet), or it is a file's. */
  let workName = '';
  /** The name a new draft came with (a picture's, for the drawing that was in it); '': none. */
  let nameToBear = '';
  /** Counts the drawings in the window: what a write waited for (a picture written, an id) may be over when another drawing is there. */
  let workNo = 0;
  /** The person changed this drawing at some time before it came back; and `state.edits` when it became this work's. */
  let workTouched = false, workFrom = 0;
  /** `state.edits` when the work was last written (-1: not yet): a write after nothing but the view moved leaves the time of the last change as it is. */
  let workWritten = -1;
  /** That write went without a picture of the drawing's (it could not be written, or came meanwhile): the drawing is not wholly kept. */
  let workLacks = false;
  /** `state.edits` when the work was given up (-1: it was not): nothing is written while the drawing is as it was then (see dropWork). */
  let droppedAt = -1;
  /** Counts the works given up (dropWork): a write that was under way then is of a work that is no more, and goes no further. */
  let drops = 0;
  /**
   * The text being written in the Mermaid editor (core/mermaidDraft.ts); how often it was changed; and as the work
   * last had it — written, and whether it may be there (sent, and no write without it done since: one that failed may have been done all the same).
   */
  let draft: MermaidDraft | null = null, draftEdits = 0, draftWritten = 'null', draftSent = false;
  /** Counts the writes handed over to the works. */
  let handedOver = 0;
  /** The taking away of one that was given up (dropMermaidDraft). */
  let dropping: Promise<unknown> = Promise.resolve();
  const draftKey = (): string => JSON.stringify(draft);
  const changeCount = (): number => state.edits + draftEdits;
  /** What is asked of the works, one after another: the last write of a drawing that is left comes before anything of the one after it. */
  let writingWork: Promise<void> = Promise.resolve();
  const inTurn = (job: () => Promise<void>): Promise<void> => {
    waitingWrite = null;
    return (writingWork = writingWork.then(job).catch(() => undefined));
  };
  /** The autosave that is last in that turn and not begun: it will write the drawing as it is then, so another one asked for meanwhile is this one (a slow disk: they would pile up). */
  let waitingWrite: Promise<void> | null = null;
  /**
   * A small picture of the drawing as it is in this moment (a PNG's data URL), for its work's card; null: nothing
   * to show, it could not be drawn — or not within THUMB_WAIT_MS (what waits for it waits no longer).
   */
  function pictureNow(): Promise<string | null> {
    if (state.elements.length === 0) return Promise.resolve(null);
    let timer: ReturnType<typeof setTimeout> | undefined;
    // (What is drawn is taken now: another drawing may be in the window a moment later.)
    const elements = state.elements, paper = state.background, files = images.files();
    const drawn = Promise.resolve().then(() => editor.pictureOf(elements, paper, WORK_THUMB_SIDE, files)).catch(() => null);
    return Promise.race([drawn, new Promise<null>((resolve) => { timer = setTimeout(resolve, THUMB_WAIT_MS, null); })]).finally(() => clearTimeout(timer));
  }
  /** Somebody drew in the open drawing at some time. */
  const touchedNow = (): boolean => workTouched || state.edits !== workFrom;
  const workKept = (): boolean => !state.filePath && touchedNow() && state.elements.length > 0;
  /** What is said of the open drawing with a write. */
  const saidNow = () => ({ file: state.filePath, dirty: state.dirty, seen: state.live?.seen ?? null, touched: touchedNow(), changed: state.edits !== workWritten || draftKey() !== draftWritten, edits: changeCount() });

  /**
   * Another drawing comes into the window (files.ts `loadScene`, before it changes anything). The drawing that is
   * there is taken as it is in this moment:
   * - a draft somebody drew in, with something in it, is kept: written a last time — its pictures first — and let
   *   go of. Nothing was asked: it is in the list of drafts from here on;
   * - anything else is not kept, and its work is taken away at once — a draft nobody drew in or with nothing in
   *   it; a file's work (the file has it all, or the person chose not to save what it had not: asked in files.ts).
   * Both before anything of the drawing that comes is written: an app that dies in between leaves the draft whole,
   * and never a work the person chose to give up beside the new one.
   * The pictures handed over belonged to that work: the new drawing's are handed over anew, to its own.
   */
  function leaveWork(next: { file?: string | null; work?: { id: string; touched: boolean; name: string; mermaid: MermaidDraft | null }; name?: string; touched?: boolean } = {}) {
    const left = workId, no = ++workNo;
    if (api && autosaveStarted) {
      if (workKept()) {
        const files = images.files();
        const pictures = state.elements.flatMap((el) => (el.type === 'image' && !autosavedImages.has(el.fileId) && files[el.fileId] ? [[el.fileId, files[el.fileId]] as const] : []));
        const text = serialize(state.elements, appStateNow()), said = saidNow();
        // (Its small picture, as it is left: begun now, while the drawing is still the one in the window.)
        const picture = pictureNow();
        void inTurn(async () => {
          // (Drawn in and left before it had its work — within a moment of coming: it gets one now.)
          const id = left ?? (await api.workNew({ draft: true })).id;
          for (const [fileId, entry] of pictures) await api.workImage(id, fileId, entry);
          const written = await api.workWrite(id, text, said);
          await api.workLeave(id);
          // The picture comes after the drawing is kept and let go of, and nothing waits for it (the drawing that
          // came gets its work and its name at once): without it the card is drawn from the drawing.
          if (written) void picture.then((png) => (png ? api.workThumbPut(id, png) : false)).catch(() => false);
        });
      } else if (left) {
        void inTurn(async () => { await api.workDiscard(left); });
      }
    }
    workId = null;
    workName = nameToBear = '';
    workTouched = false;
    workFrom = state.edits;
    workWritten = -1;
    workLacks = false;
    droppedAt = -1;
    draftWritten = JSON.stringify(next.work?.mermaid ?? null);
    draftSent = !!next.work?.mermaid;
    autosavedImages.clear();
    if (next.work) {
      // A work that was kept comes back: it goes on as the work it was.
      workId = next.work.id;
      workTouched = next.work.touched;
      workName = next.work.name;
      workWritten = state.edits;
    } else if (!next.file && api && autosaveStarted) {
      // A new draft: its work, and with it its name (無題 N — the first that is free, now that the work before is
      // taken away or kept). Nothing is written until somebody draws in it.
      // (One that comes with something of somebody's in it — the drawing that was in a picture — is kept as it comes.)
      const name = nameToBear = next.name ?? '';
      workTouched = next.touched === true;
      void inTurn(async () => {
        // (It has its work already: a write by itself that was under way as it came went on with it — see writeAutosave.)
        if (no === workNo && workId !== null) return;
        const made = await api.workNew({ draft: true, ...(name ? { name } : {}) });
        // (Another drawing came meanwhile: this one's work was never written, and is given back.)
        if (no !== workNo) {
          await api.workDiscard(made.id);
          return;
        }
        workId = made.id;
        workName = made.name;
        updateTitle();
      });
    }
  }

  function workFresh() {
    if (workWritten === -1 && !workTouched) workFrom = state.edits;
  }

  /** The drawing written to its work without its picture data; each picture is sent once, before the drawing that uses it. False: another drawing came meanwhile, nothing was written. */
  async function writeWorkOnce(): Promise<boolean> {
    if (!api) return true;
    const no = workNo, given = drops;
    // Given up as the window closes: not written again, as long as nothing more is drawn.
    if (droppedAt === state.edits) return true;
    // A new drawing nobody drew in is not kept: no folder is made for it.
    if (!state.filePath && !touchedNow() && workWritten === -1 && !draft && !draftSent) return true;
    if (!workId) {
      const made = await api.workNew({ draft: !state.filePath, ...(!state.filePath && nameToBear ? { name: nameToBear } : {}) });
      if (no !== workNo) {
        await api.workDiscard(made.id);
        return false;
      }
      if (given !== drops) {
        await api.workDiscard(made.id);
        return true;
      }
      workId = made.id;
      if (!state.filePath) {
        workName = made.name;
        updateTitle();
      }
    }
    const id = workId;
    const files = images.files(), sent = new Set<string>();
    for (const el of state.elements) {
      if (el.type !== 'image' || autosavedImages.has(el.fileId) || sent.has(el.fileId) || !files[el.fileId]) continue;
      sent.add(el.fileId);
      const put = await api.workImage(id, el.fileId, files[el.fileId]);
      if (no !== workNo) return false;
      // (Given up meanwhile. Should the drawing be kept after all, that is another work, with all its pictures.)
      if (given !== drops) return true;
      // (One that could not be written is handed over again with the next write.)
      if (put) autosavedImages.add(el.fileId);
    }
    // With its file, and whether it is saved there: the drawing comes back with its file (core/reopen.ts).
    await writeNow(id);
    return no === workNo;
  }
  /** Pictures of the drawing that its work has not got. */
  function lacksPictures(): boolean {
    const all = images.files();
    return state.elements.some((el) => el.type === 'image' && !autosavedImages.has(el.fileId) && !!all[el.fileId]);
  }
  /**
   * The drawing, and the text of the Mermaid editor, as they are in this moment handed over to their work `id` (in one
   * go: both are of this moment, and what is handed over later is written later). False: not written.
   */
  async function writeNow(id: string): Promise<boolean> {
    if (!api) return false;
    const no = workNo, given = drops, edits = state.edits, lacks = lacksPictures(), key = draftKey();
    const nth = ++handedOver, without = !draft;
    if (draft) draftSent = true;
    const written = await api.workWrite(id, serialize(state.elements, { ...appStateNow(), ...(draft ? { mermaidDraft: draft } : {}) }), saidNow());
    if (written && no === workNo && given === drops) {
      workWritten = edits;
      workLacks = lacks;
      draftWritten = key;
      // (Another handed over since may have the text again.)
      if (without && nth === handedOver) draftSent = false;
    }
    return written;
  }

  function setMermaidDraft(next: MermaidDraft | null): void {
    if (JSON.stringify(next) === draftKey()) return;
    draft = next;
    draftEdits++;
    // (The window stayed though its work was given up, and something is written: kept as ever.)
    if (draft) droppedAt = -1;
    scheduleAutosave();
  }
  /**
   * Not in the works' turn: a write under way may take longer than a closing window has, and would leave the text
   * there — the main process writes this one right after that, though the window is gone by then (as `dropWork`).
   */
  function dropMermaidDraft(): void {
    setMermaidDraft(null);
    if (!api || !draftSent || workId === null) return;
    // (Pictures come before their drawing.)
    if (lacksPictures()) dropping = flushAutosave();
    else dropping = writeNow(workId).catch(() => false).then((done) => { if (!done) scheduleAutosave(); });
  }

  function writeAutosave(): Promise<void> {
    // Only called with the preload there (see scheduleAutosave and start). Not before the start has decided what
    // is in the window: a work would be written for a drawing that is about to be replaced.
    if (!api || !autosaveStarted) return Promise.resolve();
    // (Another drawing came while this was written: that one is written, to its own work.)
    // Best effort, as the autosave always was; a save to a file reports its errors.
    if (waitingWrite) return waitingWrite;
    const mine = inTurn(async () => {
      if (waitingWrite === mine) waitingWrite = null;
      try {
        for (let tries = 0; tries < 5 && !(await writeWorkOnce()); tries++);
      } finally {
        // A text that was given up is still there (the disk said no): tried until it is not — it would come back.
        if (!draft && draftSent) autosaveTimer.again();
      }
    });
    return (waitingWrite = mine);
  }

  async function keepWork(): Promise<'kept' | 'lost' | 'replaced'> {
    if (!api || !autosaveStarted) return 'lost';
    const no = workNo, edits = state.edits;
    autosaveTimer.stop();
    await writeAutosave();
    if (no !== workNo) return 'replaced';
    return workId !== null && workWritten >= edits && !workLacks ? 'kept' : 'lost';
  }

  /**
   * The person chose not to save (asked as the window closes: app.ts `mayClose`): the work — the file's changes
   * that are not saved, or a draft that could not be kept as it is — is taken away, as when another drawing takes the place of one given up (leaveWork), and
   * the closing window's last write does not make it again. Should the window stay after all and something more
   * be drawn, that is kept as ever: a work of its own.
   */
  async function dropWork(): Promise<void> {
    if (!api) return;
    autosaveTimer.stop();
    const left = workId;
    // (Should the window stay after all, a draft goes on under the name it has.)
    if (!state.filePath) nameToBear = workName;
    droppedAt = state.edits;
    drops++;
    workId = null;
    workWritten = -1;
    draftWritten = 'null';
    draftSent = false;
    autosavedImages.clear();
    if (!left) return;
    // (Said at once, not when the write under way is over: the main process takes it away right after that write,
    // even when the window is gone by then.)
    const taken = api.workDiscard(left).catch(() => false);
    await inTurn(async () => { await taken; });
  }

  /** The work that was given up as the window was to close is kept again — the window stays after all (files.ts `closeKept`): written anew, as it is. */
  function keepDropped(): void {
    if (droppedAt === -1) return;
    droppedAt = -1;
    scheduleAutosave();
  }

  /** How many questions of the app's are on the screen (see Editor.ask). */
  let questions = 0;
  async function ask<T>(question: () => Promise<T>): Promise<T> {
    questions++;
    try {
      return await question();
    } finally {
      questions--;
    }
  }

  function startAutosave() {
    // (Nothing was kept before this: there is no drawing "before" to leave — what is in the window is the one that begins.)
    workFrom = state.edits;
    autosaveStarted = true;
    // The drawing the start begins with (an empty one) is a draft like any other: it gets its work, and its name.
    // (What was drawn while the start waited — a slow disk — is somebody's: kept as any draft.)
    leaveWork({ file: state.filePath, touched: state.elements.length > 0 });
    scheduleAutosave();
  }

  function flushAutosave() {
    autosaveTimer.stop();
    return writeAutosave();
  }

  function flushAtClose(): Promise<void> {
    if (!api || !autosaveStarted) return Promise.resolve();
    autosaveTimer.stop();
    const no = workNo, edits = state.edits;
    // (Only for a work a list would show: a draft that is kept, a file's with changes not saved.)
    const picture = (state.filePath ? state.dirty : workKept()) ? pictureNow() : Promise.resolve(null);
    return writeAutosave().then(() => inTurn(async () => {
      const id = workId;
      // (Only of the drawing that is written: the picture is of the drawing as it was when the closing began.)
      if (no !== workNo || id === null || workWritten !== edits || state.edits !== edits) return;
      // (The drawing is kept: the window goes. The picture has a moment, no longer — the card is drawn from the drawing without it.)
      const put = picture.then((png) => (png && no === workNo && workWritten === edits ? api.workThumbPut(id, png) : false)).catch(() => false);
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([put, new Promise<void>((r) => { timer = setTimeout(r, THUMB_WAIT_AT_CLOSE_MS); })]);
      clearTimeout(timer);
    }));
  }

  function workRenamed(id: string, name: string) {
    if (id !== workId || state.filePath || !name) return;
    workName = name;
    updateTitle();
  }

  /**
   * The open drawing is in its work as it is now: the last write of it was done, with all its pictures and the text
   * of the Mermaid editor. (One that was given up and is still there is nothing that would be lost.)
   */
  const workUpToDate = (): boolean => workId !== null && workWritten === state.edits && !workLacks && (!draft || draftWritten === draftKey());
  const droppedStill = (): boolean => droppedAt !== -1 && droppedAt === state.edits;
  const workSafe = (): boolean => droppedStill() || !(draft || (state.filePath ? state.dirty : workKept())) || workUpToDate();

  const sceneText = () => serialize(state.elements, appStateNow(), images.files());

  function markChanged() {
    state.dirty = true;
    state.edits++;
  }

  function commit() {
    history.commit(state.elements, state.kinds);
    state.revision++;
    markChanged();
    afterChange();
  }

  const opsContext = (): OpsContext => ({
    measure, now: Date.now(), style: state.currentStyle, font: state.currentFont, direction: state.diagramDirection ?? state.settingsLayer.defaults.direction, background: state.background, themes: allThemes(state.ownThemes), theme: state.theme, kinds: state.kinds,
    template: (id) => templateNamed(state.templates, id) ?? `no template ${id}`,
  });

  /**
   * Apply a list of operations (see core/ops.ts) as one undo step: all or nothing. Refused when another gesture
   * is going on, or when `expectedRevision` is given and the drawing has changed since (an agent working from an
   * old look of it). A text being typed is finished first.
   */
  function applyOpsNow(ops: unknown, opts: { expectedRevision?: number; icons?: Readonly<Record<string, DecodedImage>>; keep?: OpsContext['keep'] } = {}): OpsResult & { revision: number } {
    if (editor.action) return { ok: false, error: 'busy: a drag or drawing is going on', index: -1, revision: state.revision };
    // The 表の色 window shows colours not yet kept, the Mermaid editor a text: an agent waits until it is closed.
    const held = heldBy();
    if (held) return { ok: false, error: `busy: ${held} is open`, index: -1, revision: state.revision };
    if (editor.editing) editor.finishEditing();
    if (opts.expectedRevision !== undefined && opts.expectedRevision !== state.revision) {
      return { ok: false, error: `the drawing changed: revision ${state.revision}, not ${opts.expectedRevision}`, index: -1, revision: state.revision };
    }
    const r = applyOps(state.elements, ops, { ...opsContext(), ...(opts.keep ? { keep: opts.keep } : {}),
      ...(opts.icons ? { image: (id: string) => opts.icons?.[id] ?? `no icon ${id}` } : {}) });
    if (!r.ok) return { ...r, revision: state.revision };
    const lookWas = JSON.stringify([state.theme, state.background, state.diagramDirection, state.kinds]);
    // A theme an operation named is the drawing's from here on (saved in its file), with its paper colour.
    if (r.theme) state.theme = r.theme;
    if (r.kinds) state.kinds = r.kinds;
    // The pictures a template brought.
    for (const [id, entry] of Object.entries(r.files)) images.add(id, entry);
    // The paper an operation gave (the paper operation, or a theme with a paper of its own).
    if (r.paper) state.background = r.paper;
    // A diagram's direction is kept with the drawing (saved in its file), for the next diagram that names none.
    if (r.direction) state.diagramDirection = r.direction;
    const same = r.elements.length === state.elements.length && r.elements.every((el, i) => el === state.elements[i]);
    if (!same) {
      setElements(r.elements);
      // Selected elements that are gone are no longer selected.
      const alive = new Set(r.elements.map((el) => el.id));
      if ([...state.selectedIds].some((id) => !alive.has(id))) select([...state.selectedIds].filter((id) => alive.has(id)));
      commit();
      editor.refitText(r.elements.filter((el) => r.ids.includes(el.id)));
    } else if (JSON.stringify([state.theme, state.background, state.diagramDirection, state.kinds]) !== lookWas) {
      // No element changed, but what the file holds beside them did (a theme, a paper colour given alone): a change to save.
      markChanged();
      afterChange();
    }
    return { ...r, revision: state.revision };
  }

  function afterChange() {
    updateTitle();
    editor.updateUi();
    scheduleAutosave();
    requestDraw();
  }

  function setElements(elements: DrawElement[]) {
    state.elements = updateBoundArrows(unbindMissing(elements));
    // A group that is gone (undone, taken apart, deleted) cannot stay entered.
    if (state.editingGroupId !== null && !groupExists(state.elements, state.editingGroupId)) {
      leaveGroup();
      return;
    }
    // Gone ids leave the choice, and a group that came back (undo, a group made by an agent) is chosen whole.
    select(state.selectedIds);
  }

  function select(ids: Iterable<string>) {
    state.selectedIds = expandToUnits(state.elements, ids, state.editingGroupId);
    // A curve's chosen point stays only while that curve alone is selected.
    if (state.activePoint && !(state.selectedIds.size === 1 && state.selectedIds.has(state.activePoint.id))) state.activePoint = null;
    // Chosen cells stay only while their table alone is selected, inside its rows and columns as they are now.
    const cells = state.cellSelection;
    if (!cells) return;
    const table = state.selectedIds.size === 1 && state.selectedIds.has(cells.id) ? state.elements.find((el) => el.id === cells.id) : undefined;
    if (table?.type !== 'table') {
      state.cellSelection = null;
      return;
    }
    const inside = (c: CellRef): CellRef => ({ row: Math.min(c.row, table.cells.length - 1), col: Math.min(c.col, table.columnWidths.length - 1) });
    state.cellSelection = { id: cells.id, anchor: inside(cells.anchor), focus: inside(cells.focus) };
  }

  function enterGroup(id: string) {
    state.editingGroupId = id;
  }

  function leaveGroup() {
    if (state.editingGroupId === null) return;
    state.editingGroupId = null;
    select(state.selectedIds);
  }

  /** The box round the entered group's members, for its dashed frame; null when none is entered. */
  function enteredGroupBox(): Box | null {
    if (state.editingGroupId === null) return null;
    const members = unitMembers(state.elements, { kind: 'group', id: state.editingGroupId });
    if (!members.length) return null;
    const boxes = members.map((el) => outerBounds(el));
    const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
    return { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y };
  }

  function setTool(tool: Tool) {
    if (editor.editing) editor.finishEditing();
    // A drawing tool comes out of the entered group (what is drawn is not put in it).
    if (tool !== 'selection') leaveGroup();
    state.tool = tool;
    if (isShapeTool(tool) && tool !== state.lastShape) {
      // The shapes button now shows this shape.
      state.lastShape = tool;
      savePrefs();
    }
    if (tool !== 'selection') select([]);
    canvas.style.cursor = toolCursor(tool);
    editor.updateUi();
    requestDraw();
  }

  function toggleToolLock() {
    state.toolLocked = !state.toolLocked;
    savePrefs();
    editor.updateUi();
  }

  const prefsNow = (): SavedPrefs => ({
    currentStyle: state.currentStyle, currentFont: state.currentFont, konaiFont: true, currentNoteStyle: state.currentNoteStyle,
    currentBlurStyle: state.currentBlurStyle, currentBlockArrowStyle: state.currentBlockArrowStyle,
    currentHighlightStyle: state.currentHighlightStyle, currentFreeshapeStyle: state.currentFreeshapeStyle,
    currentPenStyle: state.currentPenStyle,
    currentBraceStyle: state.currentBraceStyle,
    currentLineStyle: state.currentLineStyle,
    currentFillStyle: state.currentFillStyle, toolLocked: state.toolLocked,
    live: state.livePrefs,
    lastShape: state.lastShape, libraryOpen: state.libraryOpen, libraryCardSize: state.libraryCardSize,
    paletteOpen: state.paletteOpen, paletteMode: state.paletteMode,
    recentColors: state.recentColors,
    effectsOpen: state.effectsOpen, currentEffectKind: state.currentEffectKind, windowPositions: state.windowPositions,
    layoutGap: state.layoutGap, layoutDirection: state.layoutDirection, minimapOpen: state.minimapOpen,
    chatOpen: state.chatOpen, scratchpadOpen: state.scratchpadOpen,
  });
  /** The preferences as this window read or last saved them: only what it changes is written (another window may have saved others). Null: not read. */
  let prefsWere: SavedPrefs | null = null;
  const prefsRead = () => { prefsWere = structuredClone(prefsNow()); };
  const savePrefs = () => {
    const now = structuredClone(prefsNow()), was = prefsWere;
    prefsWere = now;
    return api?.savePrefs(now, was);
  };

  const editor: Editor = {
    canvas, ctx, rc, textArea, panel, api, state, history, images, mermaids,
    action: null,
    editing: null,
    spaceDown: false,
    nudging: false,
    pointerScreen: null,
    selected, selectedLine, selectedCurveShape, selectedBlockArrow, bindCandidate, measure, scenePoint, visibleSize, screenCenter, requestDraw, resizeCanvas, toast, updateTitle, scheduleAutosave, lendView, ownView, startAutosave, flushAutosave, flushAtClose, workRenamed, leaveWork, workFresh, keepWork, workKept, workId: () => workId, workName: () => workName, workNamed, workUpToDate, setMermaidDraft, dropMermaidDraft, mermaidDraftGone: () => dropping, mermaidDraft: () => draft, changeCount,
    sceneText, markChanged, commit, afterChange, setElements, select, enterGroup, leaveGroup, enteredGroupBox, setTool, toggleToolLock, savePrefs, prefsRead, applyOps: applyOpsNow,
    updateUi: notInstalled('updateUi'),
    applyStyle: notInstalled('applyStyle'),
    applyStyles: notInstalled('applyStyles'),
    panelColor: notInstalled('panelColor'),
    startEditing: notInstalled('startEditing'),
    finishEditing: notInstalled('finishEditing'),
    resumeTyping: notInstalled('resumeTyping'),
    loadTextFonts: notInstalled('loadTextFonts'),
    fixTextSizes: notInstalled('fixTextSizes'),
    refitText: notInstalled('refitText'),
    endAction: notInstalled('endAction'),
    undo: notInstalled('undo'),
    redo: notInstalled('redo'),
    deleteSelected: notInstalled('deleteSelected'),
    duplicateSelected: notInstalled('duplicateSelected'),
    selectAll: notInstalled('selectAll'),
    groupSelected: notInstalled('groupSelected'),
    layoutCount: notInstalled('layoutCount'),
    shapeChoice: notInstalled('shapeChoice'),
    ungroupSelected: notInstalled('ungroupSelected'),
    reorder: notInstalled('reorder'),
    copyStyle: notInstalled('copyStyle'),
    pasteStyle: notInstalled('pasteStyle'),
    nudge: notInstalled('nudge'),
    endNudge: notInstalled('endNudge'),
    loadScene: notInstalled('loadScene'),
    newFile: notInstalled('newFile'),
    freshDrawing: notInstalled('freshDrawing'),
    openWork: notInstalled('openWork'),
    chooseWork: notInstalled('chooseWork'),
    pickWork: notInstalled('pickWork'),
    closeWorks: () => undefined,
    worksShown: () => false,
    ask, asking: () => questions > 0, dropWork, keepDropped, droppedStill, workSafe,
    showNotice: () => undefined, hideNotice: () => undefined, watchNotice: () => undefined,
    mayClose: notInstalled('mayClose'), closeKept: notInstalled('closeKept'), revertToSaved: notInstalled('revertToSaved'),
    openFile: notInstalled('openFile'), openRecent: notInstalled('openRecent'), openAsked: notInstalled('openAsked'),
    saveFile: notInstalled('saveFile'),
    savesOver: notInstalled('savesOver'),
    exportPng: notInstalled('exportPng'),
    pickPngHolds: notInstalled('pickPngHolds'), closePngWindow: () => undefined, pngWindowShown: () => false,
    exportSvg: notInstalled('exportSvg'),
    renderDrawing: notInstalled('renderDrawing'),
    exportDrawing: notInstalled('exportDrawing'),
    pictureOf: notInstalled('pictureOf'),
    openText: notInstalled('openText'),
    openTemplates: notInstalled('openTemplates'),
    openSaveTemplate: notInstalled('openSaveTemplate'), closeSaveTemplate: () => undefined,
    loadTemplates: notInstalled('loadTemplates'),
    templatesPane: notInstalled('templatesPane'),
    idTags: notInstalled('idTags'),
    copySelectionPng: notInstalled('copySelectionPng'),
    saveSelectionPng: notInstalled('saveSelectionPng'),
    pasteAt: notInstalled('pasteAt'),
    insertImage: notInstalled('insertImage'),
    importImages: notInstalled('importImages'),
    showLibrary: notInstalled('showLibrary'),
    closeLibrary: notInstalled('closeLibrary'),
    showScratchpad: notInstalled('showScratchpad'),
    scratchpadAim: notInstalled('scratchpadAim'),
    keepInScratchpad: notInstalled('keepInScratchpad'),
    showChat: notInstalled('showChat'),
    closeChat: notInstalled('closeChat'),
    showPalette: notInstalled('showPalette'),
    showEffects: notInstalled('showEffects'),
    toggleEffects: notInstalled('toggleEffects'),
    placeWindows: notInstalled('placeWindows'),
    showDocName: notInstalled('showDocName'),
    showPaper: notInstalled('showPaper'),
    layoutTopRow: notInstalled('layoutTopRow'),
    fillClick: notInstalled('fillClick'),
    placeTable: notInstalled('placeTable'),
    openTableGrid: notInstalled('openTableGrid'),
    openTableData: notInstalled('openTableData'),
    portItems: notInstalled('portItems'),
    releaseMermaid: notInstalled('releaseMermaid'),
    openMermaidEditor: notInstalled('openMermaidEditor'),
    reopenMermaidEditor: notInstalled('reopenMermaidEditor'),
    forgetMermaidEditor: () => undefined,
    mermaidEditorHolds: () => false,
    leaveMermaidEditor: () => Promise.resolve(true),
    resumeMermaidEditor: () => undefined,
    keepMermaidText: () => undefined,
    openSettings: notInstalled('openSettings'),
    loadSettings: notInstalled('loadSettings'),
    leaveSettings: () => Promise.resolve(true),
    settingsKept: () => undefined,
    closeSettings: notInstalled('closeSettings'),
    useTheme: notInstalled('useTheme'),
    reloadLibrary: notInstalled('reloadLibrary'),
    openPaper: notInstalled('openPaper'),
    openKinds: notInstalled('openKinds'),
    opsContext,
    liveArm: () => undefined,
    copyNames: () => undefined,
    liveTake: async () => undefined,
    liveSettle: async () => undefined,
    drawLive: () => undefined,
    frameShown: null,
    presentLive: (elements) => elements,
    fitToScene: notInstalled('fitToScene'),
    reveal: notInstalled('reveal'),
    showUnseen: notInstalled('showUnseen'),
    drawNavigator: () => {},
    fillBitmaps,
    navigatorInfo: () => null,
    openTableColors: notInstalled('openTableColors'),
    cancelTableColors: () => {},
    cellKey: notInstalled('cellKey'),
    syncCellStandby: notInstalled('syncCellStandby'),
    cellStandby: notInstalled('cellStandby'),
    copyCells: notInstalled('copyCells'),
    pasteCells: notInstalled('pasteCells'),
    tableCommand: notInstalled('tableCommand'),
  };
  return editor;
}
