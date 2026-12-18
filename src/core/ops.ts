// The operations entry point: one list of operations (create, update, move, delete, duplicate, connect, label,
// reorder, layout…),
// from a person's command, an AI agent or a feature, checked and applied all or nothing. The editor records a
// successful list as one undo step (editor.applyOps). Operations arrive as plain data (an agent's JSON), so
// every field is checked here; at the end every element made or changed must read back from a file unchanged.
// Pure, no DOM: measuring is passed in.
import { isArrowhead, isArrowheadSize } from './arrowheads.ts';
import { EFFECT_KINDS, EFFECT_SIZES, FILLABLE_EFFECTS, createEffect, isEffectKind } from './effects.ts';
import { createBlockArrow } from './blockArrow.ts';
import { createBrace } from './brace.ts';
import type { BindableElement } from './bindings.ts';
import { isBindable, isLinear, remapBindings, unbindMissing, unbindUnmoved, updateBoundArrows } from './bindings.ts';
import { DEFAULT_NODESEP, DEFAULT_RANKSEP, FRAME_PADDING, LAYOUT_DIRECTIONS, MAX_LAYOUT_EDGES, autoLayout, layoutTree, titleRoom } from './autoLayout.ts';
import { applyStyleTo } from './clipboard.ts';
import { DiagramError, applyDiagram } from './diagram.ts';
import { DEFAULT_STYLE, LINE_HEIGHT, STYLE_SECTIONS, createElement, createImageElement, measureText, randomId, randomSeed } from './elements.ts';
import type { MeasureFn, Rng } from './elements.ts';
import { isFontId } from './fonts.ts';
import { move } from './hit.ts';
import { ALIGN_TO, DIRECTIONS, alignMoves, distributeMoves, layoutTargets, spaceMoves } from './layout.ts';
import { MAX_GROUP_DEPTH, expandToUnits, groupElements, remapGroupIds, selectedUnits, wholeGroups, withoutGroups } from './groups.ts';
import { DEFAULT_LABEL_SIZE, LABEL_PADDING, LABEL_POSITIONS, canHoldLabels, labelsFit, withLabel } from './labels.ts';
import { MAX_MERMAID_TEXT, parseMermaid } from './mermaid.ts';
import { PALETTE, PALETTE_MODES, paletteStyle } from './palette.ts';
import type { LabelSlot } from './labels.ts';
import { bringForward, bringToFront, sendBackward, sendToBack } from './order.ts';
import { centerOf, keepTurnedCorner, outerBounds } from './rotate.ts';
import { isKey, parse, serialize, withoutKey } from './scene.ts';
import { SHAPE_CATALOG, SHAPE_NAMES, isBoxShape, isShapeName, shapeOf } from './shapes.ts';
import type { Binding, Box, BoxShape, DrawElement, ElementStyle, FileEntry, Files, FlowDirection, LinearElement, Point } from './types.ts';
import { SIDES, lineOutline } from './route.ts';
import { createNote, datedNow, fitNote } from './wrap.ts';
import { MAX_CELL_TEXT, MAX_COLUMNS, MAX_ROWS, MIN_COLUMN, createTable, deleteColumn, deleteRow, fitTable, insertColumn, insertRow, scaleColumns, scaleTable, setRowHeight, tableTexts, updateCells } from './table.ts';
import type { TableCell, TableElement } from './types.ts';

/** At most this many operations in one list. */
export const MAX_OPS = 500;
/** Coordinates and sizes stay within this. */
const MAX_COORD = 100000;
/** An operation names at most this many elements, and one list makes at most this many. */
const MAX_IDS = 10000;
/** What a mermaid operation takes: the text, and where and how the diagram is laid out (as diagram). */
const MERMAID_FIELDS = ['op', 'text', 'layout', 'nodesep', 'ranksep', 'x', 'y'];
/** A text, a note's text or a label is at most this long. */
const MAX_TEXT = 2000;

/** What the operations need from the editor: measuring text, the time, the next style and font, ids. */
export interface OpsContext {
  measure: MeasureFn;
  now: number;
  /** The next element's style: what a create leaves out is as a person would draw it. */
  style: ElementStyle;
  /** The next text's font. */
  font: string;
  rng?: Rng;
  /** A library picture by its id: its stored entry and pixel size, or why it cannot be had. Without it, no icons. */
  image?: (icon: string) => { fileId: string; entry: FileEntry; width: number; height: number } | string;
  /** The direction the drawing's diagram was last laid out in (kept with the drawing by the caller); none: null or left out. */
  direction?: FlowDirection | null;
}

export type OpsResult =
  | { ok: true; elements: DrawElement[]; ids: string[]; refs: Record<string, string>; files: Files; warnings: string[];
      /** The direction a diagram operation laid the drawing out in: the caller keeps it with the drawing. */
      direction?: FlowDirection }
  | { ok: false; error: string; index: number };

/** A refusal of one operation, with why. */
class OpError extends Error {}

type Fields = Readonly<Record<string, unknown>>;
const isFields = (v: unknown): v is Fields => !!v && typeof v === 'object' && !Array.isArray(v);
/** A field of any object (an element, a patch), by name. */
const field = (obj: object, key: string): unknown => Object.entries(obj).find(([k]) => k === key)?.[1];

function num(v: unknown, name: string, min = -MAX_COORD, max = MAX_COORD): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new OpError(`${name} must be a number from ${min} to ${max}`);
  return v;
}
function text(v: unknown, name: string): string {
  if (typeof v !== 'string' || v.length > MAX_TEXT) throw new OpError(`${name} must be a text of at most ${MAX_TEXT} characters`);
  return v;
}
/**
 * A colour as an operation may write it: #rrggbb, transparent, black, white, or a palette colour by name
 * (red, skyBlue, yellow, green, purple, orange, indigo, gray) with an optional level .1 (lightest) to .5
 * (darkest); without a level, 4 for a line or text and 2 for a background. Null when it is none of these.
 */
export function namedColor(v: unknown, role: 'stroke' | 'background'): string | null {
  if (typeof v !== 'string') return null;
  if (/^#[0-9a-fA-F]{6}$/.test(v)) return v.toLowerCase();
  if (v === 'transparent') return v;
  if (v === 'black') return DEFAULT_STYLE.strokeColor;
  if (v === 'white') return '#ffffff';
  const m = /^([a-zA-Z]+)(?:\.([1-5]))?$/.exec(v);
  const levels = m ? PALETTE.hues.find((h) => h.id === m[1])?.levels : undefined;
  if (!m || !levels) return null;
  return levels[(m[2] ? Number(m[2]) : role === 'stroke' ? 4 : 2) - 1] ?? null;
}
const COLOR_HELP = 'a colour: #rrggbb, transparent, black, white, or red, skyBlue, yellow, green, purple, orange, indigo, gray (optionally .1 to .5)';
function color(v: unknown, name: string): string {
  const c = namedColor(v, name === 'backgroundColor' ? 'background' : 'stroke');
  if (c === null) throw new OpError(`${name} must be ${COLOR_HELP}`);
  return c;
}

/** The style fields an operation may give, checked for their kind of value (their values are checked at the end). */
const STYLE_FIELDS: readonly (keyof ElementStyle)[] = ['strokeColor', 'backgroundColor', 'fillStyle', 'strokeWidth', 'strokeStyle', 'roughness', 'rounded', 'opacity'];
function styleFrom(raw: unknown, hasBackground = true): Partial<ElementStyle> {
  if (raw === undefined) return {};
  // One word for how the line is drawn is a style too (an LLM writes style: "dashed").
  if (raw === 'solid' || raw === 'dashed' || raw === 'dotted') return { strokeStyle: raw };
  if (!isFields(raw)) throw new OpError('style must be an object such as {"strokeStyle": "dashed", "strokeColor": "red"}, or one of the words solid, dashed, dotted');
  const out: Partial<ElementStyle> = {};
  // A preset (the colour palette's ways to apply a colour) first; the fields written beside it go over it.
  if (raw.preset !== undefined || raw.color !== undefined) {
    const mode = PALETTE_MODES.find((m) => m === (raw.preset ?? 'single'));
    if (!mode) throw new OpError(`style.preset must be one of ${PALETTE_MODES.join(', ')}`);
    const hue = PALETTE.hues.find((h) => h.id === raw.color);
    if (!hue) throw new OpError(`style.color must be one of ${PALETTE.hues.map((h) => h.id).join(', ')}`);
    // 'single' is one colour: the background's level when there is one, else the line's; a set picks its own levels.
    Object.assign(out, paletteStyle(mode, hue.id, mode === 'single' && hasBackground ? 2 : 4, hasBackground));
    // A shape's text is drawn in its line colour, so the sets whose line would hide it are made readable: a
    // container gets its colour's dark line, a badge a white line and text on its strong fill.
    if (hasBackground && mode === 'container') out.strokeColor = hue.levels[3];
    if (hasBackground && mode === 'badge') out.strokeColor = '#ffffff';
  }
  for (const [k, v] of Object.entries(raw)) {
    if (k === 'preset' || k === 'color') continue;
    if (k === 'strokeColor') out.strokeColor = color(v, k);
    else if (k === 'backgroundColor') out.backgroundColor = color(v, k);
    else if (k === 'strokeWidth') out.strokeWidth = num(v, k, 0.1, 64);
    else if (k === 'opacity') out.opacity = num(v, k, 0, 100);
    else if (k === 'roughness' && (v === 0 || v === 1 || v === 2)) out.roughness = v;
    else if (k === 'rounded' && typeof v === 'boolean') out.rounded = v;
    else if (k === 'fillStyle' && (v === 'hachure' || v === 'cross-hatch' || v === 'solid')) out.fillStyle = v;
    else if (k === 'strokeStyle' && (v === 'solid' || v === 'dashed' || v === 'dotted')) out.strokeStyle = v;
    else throw new OpError(`style.${k}: ${STYLE_FIELDS.some((f) => f === k) ? 'not a value it takes' : 'not a style field'}`);
  }
  return out;
}

type ShapeKind = 'rectangle' | 'diamond' | 'ellipse' | 'blockArrow' | 'brace';
/** A shape's size when an operation leaves it out and its labels need no more. */
const DEFAULT_SIZE: Readonly<Record<ShapeKind, readonly [number, number]>> = {
  rectangle: [160, 80], ellipse: [120, 80], diamond: [140, 100], blockArrow: [160, 60], brace: [30, 120],
};
/** Room around labels in a shape whose size is left out. */
const SIZE_PADDING = 16;
/** Ellipses and diamonds hold their text in a smaller middle; their box grows by this. */
const CURVED_ROOM = 1.4;

/** The size the labels of `raw` need: the centre text's widest line, and the lines of all labels, with padding. */
function labelRoom(type: ShapeKind, raw: Fields, font: string, measure: MeasureFn): [number, number] {
  const labels = isFields(raw.labels) ? Object.entries(raw.labels).filter((e): e is [string, string] => typeof e[1] === 'string') : [];
  if (!labels.length) return [0, 0];
  const size = typeof raw.labelSize === 'number' && raw.labelSize > 0 ? raw.labelSize : DEFAULT_LABEL_SIZE;
  const labelFont = typeof raw.labelFont === 'string' ? raw.labelFont : font;
  let width = 0, height = 0;
  for (const [pos, value] of labels) {
    const fontSize = pos === 'center' ? size : size * 0.7;
    const lines = value.split('\n');
    width = Math.max(width, ...lines.map((l) => measure(l, fontSize, labelFont)));
    height += lines.length * fontSize * LINE_HEIGHT;
  }
  // An ellipse or diamond holds the text box (with the label padding) in its middle; a box adds room round it.
  if (type === 'ellipse' || type === 'diamond') return [Math.ceil((width + 2 * LABEL_PADDING) * CURVED_ROOM), Math.ceil((height + 2 * LABEL_PADDING) * CURVED_ROOM)];
  return [Math.ceil(width + 2 * (LABEL_PADDING + SIZE_PADDING)), Math.ceil(height + 2 * (LABEL_PADDING + SIZE_PADDING))];
}
const SHAPES: readonly ShapeKind[] = ['rectangle', 'diamond', 'ellipse', 'blockArrow', 'brace'];
const isShapeKind = (v: unknown): v is ShapeKind => SHAPES.some((s) => s === v);

/** The fields of a new element after its own: labels, a line's label and ends, written through the same checks as an update. */
function finishCreate(el: DrawElement, raw: Fields, measure: MeasureFn): DrawElement {
  let out = el;
  if (raw.labels !== undefined) {
    if (!isFields(raw.labels)) throw new OpError('labels must be an object of positions');
    for (const [k, v] of Object.entries(raw.labels)) out = setLabel(out, k, v);
  }
  if (raw.label !== undefined) out = setLabel(out, 'line', raw.label);
  const set: Record<string, unknown> = {};
  for (const k of ['labelSize', 'labelFont', 'labelSide', 'route', 'corners', 'startArrowhead', 'endArrowhead', 'arrowheadSize', 'direction', 'double']) {
    if (raw[k] !== undefined) set[k] = raw[k];
  }
  return Object.keys(set).length ? update(out, set, measure) : out;
}

/** A new element from its description (absolute coordinates). */
function create(raw: unknown, ctx: OpsContext, files: Files): DrawElement {
  if (!isFields(raw)) throw new OpError('element must be an object');
  const type = raw.type;
  // A preset fills what has a background: shapes, and effects with closed marks.
  const filled = isShapeKind(type) || isBoxShape(type) || type === 'table' || (type === 'effect' && isEffectKind(raw.kind) && FILLABLE_EFFECTS.has(raw.kind));
  const style = { ...ctx.style, ...styleFrom(raw.style, filled) };
  const rng = ctx.rng;
  if (isBoxShape(type)) {
    // A rectangle drawn as another shape (see shapes.ts): the shape's own size, made bigger until its text is held.
    const [w0, h0] = SHAPE_CATALOG.find((s) => s.name === type)?.size ?? DEFAULT_SIZE.rectangle;
    const width = raw.width === undefined ? w0 : num(raw.width, 'width', 1), height = raw.height === undefined ? h0 : num(raw.height, 'height', 1);
    let el = finishCreate({ ...createElement('rectangle', num(raw.x, 'x'), num(raw.y, 'y'), style, rng), width, height, shape: type }, raw, ctx.measure);
    for (let i = 0; i < 12 && !labelsFit(el, ctx.measure) && (raw.width === undefined || raw.height === undefined); i++) {
      el = { ...el, width: raw.width === undefined ? Math.ceil(el.width * 1.15) : el.width, height: raw.height === undefined ? Math.ceil(el.height * 1.1) : el.height };
    }
    return el;
  }
  if (isShapeKind(type)) {
    const x = num(raw.x, 'x'), y = num(raw.y, 'y');
    const [roomW, roomH] = labelRoom(type, raw, ctx.font, ctx.measure);
    const width = raw.width === undefined ? Math.max(DEFAULT_SIZE[type][0], roomW) : num(raw.width, 'width', 1);
    const height = raw.height === undefined ? Math.max(DEFAULT_SIZE[type][1], roomH) : num(raw.height, 'height', 1);
    const base = type === 'blockArrow' ? createBlockArrow(x, y, style, undefined, rng)
      : type === 'brace' ? createBrace(x, y, style, undefined, rng)
      : createElement(type, x, y, style, rng);
    return finishCreate({ ...base, width, height }, raw, ctx.measure);
  }
  if (type === 'effect') {
    if (!isEffectKind(raw.kind)) throw new OpError(`kind must be one of ${EFFECT_KINDS.join(', ')}`);
    const base = createEffect(num(raw.x, 'x'), num(raw.y, 'y'), raw.kind, style, rng);
    const size = EFFECT_SIZES[raw.kind];
    const width = raw.width === undefined ? size.width : num(raw.width, 'width', 1);
    const height = raw.height === undefined ? size.height : num(raw.height, 'height', 1);
    return { ...base, width, height };
  }
  if (type === 'table') {
    if (!Array.isArray(raw.rows) || !raw.rows.length || raw.rows.length > MAX_ROWS) throw new OpError(`rows must be a list of 1 to ${MAX_ROWS} rows`);
    const rowsIn: readonly unknown[] = raw.rows;
    const rows = rowsIn.map((r, i) => {
      if (!Array.isArray(r) || !r.length || r.length > MAX_COLUMNS) throw new OpError(`rows[${i}] must be a list of 1 to ${MAX_COLUMNS} texts`);
      const cells: readonly unknown[] = r;
      return cells.map((c, j) => {
        if (typeof c !== 'string' || c.length > MAX_CELL_TEXT) throw new OpError(`rows[${i}][${j}] must be a text of at most ${MAX_CELL_TEXT} characters`);
        return c;
      });
    });
    if (raw.header !== undefined && typeof raw.header !== 'boolean') throw new OpError('header must be true or false');
    const font = raw.labelFont === undefined ? undefined : isFontId(raw.labelFont) ? raw.labelFont : (() => { throw new OpError('labelFont must be a font id'); })();
    const el = createTable(num(raw.x, 'x'), num(raw.y, 'y'), rows, raw.header !== false, style, ctx.measure, font, rng);
    const set: Record<string, unknown> = {};
    for (const k of ['labelSize', 'headerColumn', 'headerTextColor', 'rowMinHeights']) if (raw[k] !== undefined) set[k] = raw[k];
    return Object.keys(set).length ? update(el, set, ctx.measure) : el;
  }
  if (type === 'text') {
    const el = { ...createElement('text', num(raw.x, 'x'), num(raw.y, 'y'), style, rng), text: text(raw.text, 'text'), fontFamily: ctx.font };
    const set: Record<string, unknown> = {};
    if (raw.fontSize !== undefined) set.fontSize = raw.fontSize;
    if (raw.fontFamily !== undefined) set.fontFamily = raw.fontFamily;
    const done = Object.keys(set).length ? update(el, set, ctx.measure) : el;
    return done.type === 'text' ? { ...done, ...measureText(done, ctx.measure) } : done;
  }
  if (type === 'note') {
    const note = createNote(num(raw.x, 'x'), num(raw.y, 'y'), { ...styleFrom(raw.style), fontFamily: ctx.font }, ctx.now, rng);
    const width = raw.width === undefined ? note.width : num(raw.width, 'width', 20);
    const height = raw.height === undefined ? note.height : num(raw.height, 'height', 20);
    return fitNote({ ...note, width, height, minHeight: height, text: raw.text === undefined ? '' : text(raw.text, 'text') }, ctx.measure);
  }
  if (type === 'line' || type === 'arrow') {
    const pts = pointsFrom(raw.points);
    const [ox, oy] = pts[0];
    const el = createElement(type, ox, oy, style, rng);
    return finishCreate({ ...el, points: pts.map(([x, y]): Point => [x - ox, y - oy]) }, raw, ctx.measure);
  }
  if (type === 'image') {
    if (!ctx.image) throw new OpError('icons are not available here');
    const got = ctx.image(text(raw.icon, 'icon'));
    if (typeof got === 'string') throw new OpError(`icon: ${got}`);
    // The long side ICON_SIZE unless a size is given; one side given keeps the picture's proportions.
    const ratio = got.width / got.height;
    const w = raw.width !== undefined ? num(raw.width, 'width', 1) : raw.height !== undefined ? num(raw.height, 'height', 1) * ratio : ratio >= 1 ? ICON_SIZE : ICON_SIZE * ratio;
    const h = raw.height !== undefined ? num(raw.height, 'height', 1) : w / ratio;
    files[got.fileId] = got.entry;
    return createImageElement(got.fileId, num(raw.x, 'x'), num(raw.y, 'y'), w, h, ctx.rng);
  }
  throw new OpError(`type ${String(type)} cannot be made here (rectangle, diamond, ellipse, cylinder, cloud, person, document, hexagon, parallelogram, trapezoid, pill, blockArrow, brace, text, note, line, arrow, image, effect, table)`);
}

/** An icon's long side when no size is given. */
const ICON_SIZE = 64;
/** The grid cell size for finding shapes near each other in the warnings. */
const CELL = 200;
/** A box over more cells than this is not put in the grid (see warningsFor). */
const MAX_CELLS = 1000;

/**
 * A frame's description: a rectangle or ellipse placed round `members` with FRAME_PADDING (and its title's
 * line above them when it has a top label), dashed with the gray container colours unless its style says else.
 */
function frameAround(raw: Fields, members: readonly DrawElement[]): Fields {
  if (raw.type !== 'rectangle' && raw.type !== 'ellipse') throw new OpError('contains: only a rectangle or an ellipse can be a frame');
  if (raw.x !== undefined || raw.y !== undefined || raw.width !== undefined || raw.height !== undefined) throw new OpError('contains: a frame takes its place and size from what it holds; leave out x, y, width and height');
  const boxes = members.map((el) => outerBounds(el));
  const left = Math.min(...boxes.map((b) => b.x)), top = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.width)), bottom = Math.max(...boxes.map((b) => b.y + b.height));
  const title = titleRoom(isFields(raw.labels) ? Object.keys(raw.labels) : [], typeof raw.labelSize === 'number' ? raw.labelSize : undefined);
  // Its style as written: an object's fields, or one word (which styleFrom reads, and refuses when it is no style).
  const given = raw.style === undefined ? {} : isFields(raw.style) ? raw.style : styleFrom(raw.style);
  const style = { preset: 'container', color: 'gray', strokeStyle: 'dashed', ...given };
  return {
    ...raw, style,
    x: left - FRAME_PADDING, y: top - FRAME_PADDING - title,
    width: right - left + 2 * FRAME_PADDING, height: bottom - top + 2 * FRAME_PADDING + title,
  };
}

const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const holds = (a: Box, b: Box): boolean => a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height;
const within = (b: Box, [x, y]: Point): boolean => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;
/** Whether the segment a–b runs through the box (Liang–Barsky). */
function crosses(b: Box, a: Point, c: Point): boolean {
  let t0 = 0, t1 = 1;
  const dx = c[0] - a[0], dy = c[1] - a[1];
  for (const [p, q] of [[-dx, a[0] - b.x], [dx, b.x + b.width - a[0]], [-dy, a[1] - b.y], [dy, b.y + b.height - a[1]]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r);
    if (t0 > t1) return false;
  }
  return true;
}
/** How an element is named in a warning: its id, and its first text when it has one. */
function nameOf(el: DrawElement): string {
  const t = el.type === 'text' || el.type === 'note' ? el.text : canHoldLabels(el) ? Object.values(el.labels ?? {}).find((v) => !!v) : isLinear(el) ? el.label : undefined;
  return t ? `${el.id} "${t.split('\n')[0].slice(0, 30)}"` : el.id;
}

/**
 * What may look wrong among the elements made or changed (not errors): shapes partly on top of each other
 * (one holding the other is a frame, and fine), a label bigger than its shape, a line running across a shape
 * it is not connected to with both ends of that stretch outside it.
 */
function warningsFor(els: readonly DrawElement[], changed: ReadonlySet<DrawElement>, measure: MeasureFn): string[] {
  const out: string[] = [];
  const solid: BindableElement[] = els.filter(isBindable);
  const boxOf = new Map(solid.map((el) => [el, outerBounds(el)]));
  // The shapes by grid cell, so each check looks only at shapes near it.
  const grid = new Map<string, BindableElement[]>();
  const cells = (b: Box): string[] => {
    const keys: string[] = [];
    for (let i = Math.floor(b.x / CELL); i <= Math.floor((b.x + b.width) / CELL); i++) for (let j = Math.floor(b.y / CELL); j <= Math.floor((b.y + b.height) / CELL); j++) keys.push(`${i},${j}`);
    return keys;
  };
  // A shape covering very many cells (a huge frame) is kept apart and looked at every time instead.
  const wide: BindableElement[] = [];
  const many = (b: Box): boolean => (Math.floor((b.x + b.width) / CELL) - Math.floor(b.x / CELL) + 1) * (Math.floor((b.y + b.height) / CELL) - Math.floor(b.y / CELL) + 1) > MAX_CELLS;
  for (const [el, b] of boxOf) {
    if (many(b)) { wide.push(el); continue; }
    for (const k of cells(b)) {
      const list = grid.get(k);
      if (list) list.push(el); else grid.set(k, [el]);
    }
  }
  const near = (b: Box): Set<BindableElement> => new Set([...wide, ...(many(b) ? solid : cells(b).flatMap((k) => grid.get(k) ?? []))]);
  for (const a of solid) {
    if (!changed.has(a)) continue;
    const ba = boxOf.get(a);
    if (!ba) continue;
    for (const b of near(ba)) {
      const bb = boxOf.get(b);
      if (b === a || !bb || (changed.has(b) && b.id < a.id)) continue;
      // Pictures are often put over shapes or each other on purpose (a database sign on a box), so not them.
      if (a.type !== 'image' && b.type !== 'image' && overlaps(ba, bb) && !holds(ba, bb) && !holds(bb, ba)) out.push(`overlap: ${nameOf(a)} and ${nameOf(b)}`);
    }
    if (canHoldLabels(a) && !labelsFit(a, measure)) out.push(`label too big for its shape: ${nameOf(a)}`);
  }
  for (const line of els) {
    if (!changed.has(line) || !isLinear(line)) continue;
    const pts = lineOutline(line);
    const tied = new Set([line.startBinding?.elementId, line.endBinding?.elementId]);
    // A shape round either end (a frame the line starts or ends in) is crossed on purpose.
    const ends = [pts[0], pts[pts.length - 1]];
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const span = { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
    for (const el of near(span)) {
      const b = boxOf.get(el);
      if (!b || tied.has(el.id) || el.type === 'image' || ends.some((p) => within(b, p))) continue;
      if (pts.some((p, i) => i > 0 && crosses(b, pts[i - 1], p))) out.push(`line across a shape: ${nameOf(line)} runs over ${nameOf(el)}`);
    }
  }
  return out;
}

/**
 * The warnings of a whole drawing, as if every element had just been made: what apply_ops would say of it all at
 * once (its own answers speak only of what that call made or changed). For counting a finished drawing.
 */
export function sceneWarnings(els: readonly DrawElement[], measure: MeasureFn): string[] {
  return warningsFor(els, new Set(els), measure);
}

/** A line's points as an operation writes them: 2 to 100 of [x, y], in the scene. */
function pointsFrom(raw: unknown): Point[] {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 100) throw new OpError('points must be 2 to 100 points');
  const list: readonly unknown[] = raw;
  return list.map((p, i): Point => {
    if (!Array.isArray(p) || p.length !== 2) throw new OpError(`points[${i}] must be [x, y]`);
    return [num(p[0], `points[${i}].x`), num(p[1], `points[${i}].y`)];
  });
}

/** The element with one label set (a shape's position or a line's 'line'); left out, the slot is a shape's middle or the line's own. */
function setLabel(el: DrawElement, given: unknown, value: unknown): DrawElement {
  const slot = given === undefined ? (isLinear(el) ? 'line' : 'center') : given;
  const isSlot = (v: unknown): v is LabelSlot => v === 'line' || LABEL_POSITIONS.some((p) => p === v);
  if (!isSlot(slot)) throw new OpError(`slot must be one of ${LABEL_POSITIONS.join(', ')} or line`);
  if (slot === 'line' ? !isLinear(el) : !canHoldLabels(el)) throw new OpError(`${el.type} has no ${slot} text`);
  return withLabel(el, slot, text(value, 'text'));
}

/** What to write instead, for a field of set that is no field of this element but plainly means its text. */
function textHint(k: string, el: DrawElement): string {
  if (!/^(labels?|texts?)\b/.test(k)) return '';
  if (el.type === 'table') return ' (a table\'s texts: cells: [{row, col, text}])';
  if (el.type === 'text' || el.type === 'note') return ' (its words: text: "…")';
  if (isLinear(el)) return ' (a line\'s text: label: "…")';
  return canHoldLabels(el) ? ' (a shape\'s text: labels: {"center": "…"})' : '';
}


/** The element with fields set: its place, size and angle, and the style rows its kind shows. */
function update(el: DrawElement, raw: unknown, measure: MeasureFn): DrawElement {
  if (!isFields(raw)) throw new OpError('set must be an object');
  // style: {…} as create writes it is its fields written here (what stands beside it goes over it).
  const { style, ...beside } = raw;
  if (style !== undefined && !isFields(style)) throw new OpError('style must be an object of the fields to set (or write them in set itself)');
  const fields = style === undefined ? raw : { ...style, ...beside };
  let out = el;
  const hasPoints = isLinear(el) || el.type === 'freedraw' || el.type === 'freeshape' || el.type === 'highlight';
  for (const [k, v] of Object.entries(fields)) {
    if (out.type === 'table' && (k === 'cells' || k === 'header' || k === 'headerColumn' || k === 'headerTextColor' || k === 'columnWidths' || k === 'rowMinHeights' || k === 'rowHeights' || k === 'width' || k === 'height')) {
      out = setTableField(out, k, v, measure);
      continue;
    }
    if (k === 'x') out = { ...out, x: num(v, k) };
    else if (k === 'y') out = { ...out, y: num(v, k) };
    else if (k === 'angle') out = { ...out, angle: num(v, k, -10, 10) };
    else if ((k === 'width' || k === 'height') && !hasPoints && el.type !== 'text') {
      out = k === 'width' ? { ...out, width: num(v, k, 1) } : { ...out, height: num(v, k, 1) };
      if (out.type === 'note' && k === 'height') out = { ...out, minHeight: out.height };
    } else if (k === 'fontSize' && (out.type === 'text' || out.type === 'note')) {
      out = { ...out, fontSize: num(v, k, 4, 400) };
    } else if (k === 'labels' && canHoldLabels(out)) {
      // A shape's texts by place, as describe shows them: those written are set (null or "" takes one away), the others stay.
      if (!isFields(v)) throw new OpError('labels must be an object of positions');
      for (const [slot, value] of Object.entries(v)) out = setLabel(out, slot, value === null ? '' : value);
    } else if ((k === 'text' || k === 'label') && (canHoldLabels(out) || isLinear(out))) {
      // The one text most shapes and lines have: a shape's middle, a line's own.
      out = setLabel(out, undefined, v);
    } else if (k === 'text' && (out.type === 'text' || out.type === 'note')) {
      out = { ...out, text: text(v, k) };
    } else if (k === 'points' && isLinear(out)) {
      // The line put somewhere else point by point, as create writes it: its ends let go of their shapes, and it runs through these points.
      const pts = pointsFrom(v);
      const [ox, oy] = pts[0];
      out = { ...out, x: ox, y: oy, points: pts.map(([x, y]): Point => [x - ox, y - oy]), startBinding: null, endBinding: null, route: 'straight' };
    } else if (k === 'labelFont' && (canHoldLabels(out) || isLinear(out) || out.type === 'table')) {
      if (!isFontId(v)) throw new OpError('labelFont must be a font id');
      out = { ...out, labelFont: v };
    } else if ((STYLE_SECTIONS[el.type] ?? []).some((p) => p === k)) {
      const value = k === 'strokeColor' || k === 'backgroundColor' ? color(v, k) : v;
      if (k === 'fontFamily' && !isFontId(value)) throw new OpError('fontFamily must be a font id');
      if ((k === 'startArrowhead' || k === 'endArrowhead') && value !== null && !isArrowhead(value)) throw new OpError(`${k} must be arrow, triangle or null`);
      if (k === 'arrowheadSize' && !isArrowheadSize(value)) throw new OpError('arrowheadSize must be small, medium or large');
      // Through the panel's own rules (a route made straight keeps its ends, a form remade from the hand points).
      const styled = applyStyleTo(out, { [k]: value });
      if (JSON.stringify(field(styled, k)) !== JSON.stringify(value)) throw new OpError(`${k}: ${el.type} cannot take ${JSON.stringify(value)}`);
      out = styled;
    } else {
      throw new OpError(`${k}: not a field of ${el.type} that can be set${textHint(k, el)}`);
    }
  }
  // A text's box and a note's height follow its font, size and width, as when a person changes them.
  if (out.type === 'text' && out !== el) return keepTurnedCorner(el, { ...out, ...measureText(out, measure) });
  if (out.type === 'note' && out !== el) return fitNote(out, measure);
  // A table's rows follow its text, its size and its font.
  if (out.type === 'table' && out !== el) return fitTable(out, measure);
  return out;
}

const ALIGN_VALUES: readonly TableCell['align'][] = ['left', 'center', 'right'];

/** A table's own field set: its cells (texts and looks, by row and column), header, column widths or width. */
function setTableField(el: TableElement, k: string, v: unknown, measure: MeasureFn): TableElement {
  if (k === 'header') {
    if (typeof v !== 'boolean') throw new OpError('header must be true or false');
    return { ...el, header: v };
  }
  if (k === 'headerColumn') {
    if (typeof v !== 'boolean') throw new OpError('headerColumn must be true or false');
    const { headerColumn: _old, ...rest } = el;
    return v ? { ...rest, headerColumn: true } : rest;
  }
  if (k === 'headerTextColor') {
    const { headerTextColor: _old, ...rest } = el;
    return v === null ? rest : { ...rest, headerTextColor: color(v, k) };
  }
  if (k === 'rowMinHeights' || k === 'rowHeights') {
    if (!Array.isArray(v) || v.length !== el.cells.length) throw new OpError(`${k} must be a list of ${el.cells.length} heights (0: as the text needs)`);
    const list: readonly unknown[] = v;
    let out = el;
    list.forEach((h, i) => { out = setRowHeight(out, i, num(h, `${k}[${i}]`, 0), measure); });
    return out;
  }
  // Taller: every row by the same ratio (never under its text).
  if (k === 'height') return scaleTable(el, el.width, num(v, k, 1), measure);
  if (k === 'width') return scaleColumns(el, num(v, k, MIN_COLUMN), measure);
  if (k === 'columnWidths') {
    if (!Array.isArray(v) || v.length !== el.columnWidths.length) throw new OpError(`columnWidths must be a list of ${el.columnWidths.length} widths`);
    const list: readonly unknown[] = v;
    return fitTable({ ...el, columnWidths: list.map((w, i) => Math.round(num(w, `columnWidths[${i}]`, MIN_COLUMN))) }, measure);
  }
  if (!Array.isArray(v) || !v.length || v.length > MAX_IDS) throw new OpError('cells must be a list of {row, col, text?, fill?, align?, bold?, italic?}');
  const list: readonly unknown[] = v;
  let out = el;
  list.forEach((c, i) => {
    if (!isFields(c)) throw new OpError(`cells[${i}] must be an object`);
    const row = num(c.row, `cells[${i}].row`, 0, out.cells.length - 1), col = num(c.col, `cells[${i}].col`, 0, out.columnWidths.length - 1);
    if (!Number.isInteger(row) || !Number.isInteger(col)) throw new OpError(`cells[${i}]: row and col must be whole numbers`);
    const patch: Partial<TableCell> = {};
    for (const [key, value] of Object.entries(c)) {
      if (key === 'row' || key === 'col') continue;
      if (key === 'text') {
        if (typeof value !== 'string' || value.length > MAX_CELL_TEXT) throw new OpError(`cells[${i}].text must be a text of at most ${MAX_CELL_TEXT} characters`);
        patch.text = value;
      } else if (key === 'fill') patch.fill = value === null || value === 'transparent' ? undefined : color(value, `cells[${i}].fill`);
      else if (key === 'align') {
        const a = ALIGN_VALUES.find((x) => x === value);
        if (value !== null && !a) throw new OpError(`cells[${i}].align must be left, center, right or null`);
        patch.align = a;
      } else if (key === 'bold' || key === 'italic') {
        if (typeof value !== 'boolean') throw new OpError(`cells[${i}].${key} must be true or false`);
        patch[key] = value || undefined;
      } else throw new OpError(`cells[${i}].${key}: not a field of a cell (text, fill, align, bold, italic)`);
    }
    out = updateCells(out, { r0: row, c0: col, r1: row, c1: col }, patch, measure);
  });
  return out;
}

/** A row or a column (exactly one) of table `el`, for tableInsert / tableDelete. */
function rowOrColumn(op: Fields, el: TableElement, inserting: boolean): { row: number } | { col: number } {
  if ((op.row === undefined) === (op.col === undefined)) throw new OpError('give exactly one of row or col');
  const extra = inserting ? 1 : 0;
  if (op.row !== undefined) {
    const row = num(op.row, 'row', 0, el.cells.length - 1 + extra);
    if (!Number.isInteger(row)) throw new OpError('row must be a whole number');
    return { row };
  }
  const col = num(op.col, 'col', 0, el.columnWidths.length - 1 + extra);
  if (!Number.isInteger(col)) throw new OpError('col must be a whole number');
  return { col };
}

/** A connection to shape `id`: on `side` ('auto' or left out: none) at `at` (0..1, or left out: shared out). */
function binding(id: string, side: unknown, at: unknown, name: string): Binding {
  if (side === undefined || side === 'auto') {
    if (at !== undefined) throw new OpError(`${name}At needs ${name}Side`);
    return { elementId: id };
  }
  const s = SIDES.find((v) => v === side);
  if (!s) throw new OpError(`${name}Side must be top, right, bottom, left or auto`);
  return at === undefined ? { elementId: id, side: s } : { elementId: id, side: s, at: num(at, `${name}At`, 0, 1) };
}

/** Equal as data, whatever the order of an object's keys. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => same(v, b[i]));
  if (isFields(a) && isFields(b)) {
    const ka = Object.keys(a).filter((k) => a[k] !== undefined), kb = Object.keys(b).filter((k) => b[k] !== undefined);
    return ka.length === kb.length && ka.every((k) => same(a[k], b[k]));
  }
  return false;
}

/** Apply the operations to `elements`: all or nothing. Lines connected to moved shapes follow; ends of removed ones come loose. */
export function applyOps(elements: readonly DrawElement[], ops: unknown, ctx: OpsContext): OpsResult {
  if (!Array.isArray(ops)) return { ok: false, error: 'ops must be a list', index: -1 };
  if (ops.length > MAX_OPS) return { ok: false, error: `at most ${MAX_OPS} operations at once`, index: -1 };
  const list: readonly unknown[] = ops;
  let els: DrawElement[] = [...elements];
  const refs = new Map<string, string>();
  const files: Files = {};
  const ids: string[] = [];
  // The frames made in this list with `contains`, each with what it was put round: a layout later in the list
  // lays those out inside it (where things stand cannot say: they are often all made at 0, 0).
  const framed = new Map<string, Set<string>>();
  // The elements by id, made again only after an operation changed the list (each lookup is then quick).
  let byId = new Map<string, DrawElement>();
  let byKey = new Map<string, DrawElement>();
  let byGroup = new Map<string, string[]>();
  let indexed: DrawElement[] | null = null;
  const index = () => {
    if (indexed === els) return;
    byId = new Map(els.map((el) => [el.id, el]));
    byKey = new Map();
    byGroup = new Map();
    for (const el of els) {
      if (el.key !== undefined && !byKey.has(el.key)) byKey.set(el.key, el);
      for (const g of el.groupIds ?? []) {
        const list = byGroup.get(g);
        if (list) list.push(el.id);
        else byGroup.set(g, [el.id]);
      }
    }
    indexed = els;
  };
  const lookup = (id: string): DrawElement | undefined => {
    index();
    return byId.get(id);
  };
  /** The members of group `id` (by its id or a ref), or null when it is no group. */
  const groupNamed = (v: unknown): string[] | null => {
    if (typeof v !== 'string') return null;
    index();
    return byGroup.get(refs.get(v) ?? v) ?? null;
  };
  /** The element with this key (see isKey in scene.ts), or undefined. */
  const keyed = (key: string): DrawElement | undefined => {
    index();
    return byKey.get(key);
  };
  // A name is a ref of this list, else an element's id, else an element's key.
  const resolve = (v: unknown, name: string): string => {
    if (typeof v !== 'string') throw new OpError(`${name} must be an id`);
    const id = refs.get(v) ?? (lookup(v) ? v : keyed(v)?.id ?? v);
    if (!lookup(id)) throw new OpError(`${name}: no element ${v}`);
    return id;
  };
  /** A key an operation gives an element: a good one, on no other element. */
  const newKey = (v: unknown, owner: string | null): string => {
    if (!isKey(v)) throw new OpError('key must be 1 to 64 characters with no space');
    const holder = keyed(v);
    if (holder && holder.id !== owner) throw new OpError(`key ${v} is already used`);
    return v;
  };
  const resolveAll = (v: unknown, name: string): Set<string> => {
    if (!Array.isArray(v) || !v.length || v.length > MAX_IDS) throw new OpError(`${name} must be a list of 1 to ${MAX_IDS} ids`);
    const given: readonly unknown[] = v;
    // A group (its id, or the ref it was made with) stands for all its members.
    return new Set(given.flatMap((x) => groupNamed(x) ?? [resolve(x, name)]));
  };
  /**
   * The group the things are in, for group and duplicate: `within` when given (the app's entered group; all of
   * them must be in it), else the deepest group they all share that they are not the whole of.
   */
  const withinOf = (given: unknown, which: ReadonlySet<string>): string | null => {
    const shared = sharedGroups(which);
    if (given !== undefined) {
      const g = typeof given === 'string' ? refs.get(given) ?? given : null;
      if (g === null || !shared.includes(g)) throw new OpError('within must be a group all of them are in');
      return g;
    }
    return shared.find((g) => !(byGroup.get(g) ?? []).every((id) => which.has(id))) ?? null;
  };
  /** The groups all of `ids` are in, innermost first (their deepest shared group is the first). */
  const sharedGroups = (which: ReadonlySet<string>): string[] => {
    const lists = [...which].map((id) => lookup(id)?.groupIds ?? []);
    return (lists[0] ?? []).filter((g) => lists.every((l) => l.includes(g)));
  };
  // A ref names a new element for the later operations; it may not hide an element that is there.
  const named = (ref: unknown, id: string) => {
    if (ref === undefined) return;
    if (typeof ref !== 'string' || !ref || refs.has(ref) || lookup(ref) || keyed(ref)) throw new OpError('ref must be a new name, not one already used nor an element\'s id or key');
    refs.set(ref, id);
  };
  const made = () => { if (ids.length > MAX_IDS) throw new OpError(`at most ${MAX_IDS} new elements at once`); };
  // The keys a diagram named (their ids go into the result's refs), and the direction it laid out in.
  const diagramKeys = new Set<string>();
  /** What a mermaid operation read and left out: said first among the warnings. */
  const notes: string[] = [];
  let direction: FlowDirection | undefined;
  /** One operation applied to `els`; a refusal is thrown. */
  const runOp = (op: Fields): void => {
      switch (op.op) {
        case 'create': {
          // A frame (contains) is placed round its members and sent to the very back.
          const members = isFields(op.element) && op.element.contains !== undefined ? [...resolveAll(op.element.contains, 'contains')].map((id) => lookup(id)).filter((el): el is DrawElement => !!el) : null;
          const raw = members && isFields(op.element) ? frameAround(op.element, members) : op.element;
          const key = isFields(op.element) && op.element.key !== undefined ? newKey(op.element.key, null) : undefined;
          const fresh = create(raw, ctx, files);
          const el = key === undefined ? fresh : { ...fresh, key };
          named(op.ref, el.id);
          if (members) framed.set(el.id, new Set(members.map((m) => m.id)));
          // A frame goes just below the lowest of what it holds (so a frame made inside another stays above it).
          const lowest = members ? Math.min(...members.map((m) => els.indexOf(m))) : -1;
          els = members ? [...els.slice(0, lowest), el, ...els.slice(lowest)] : [...els, el];
          ids.push(el.id);
          made();
          break;
        }
        case 'update': {
          const id = resolve(op.id, 'id');
          if (!isFields(op.set)) throw new OpError('set must be an object');
          // Its key and its kind of shape are not fields of a kind of element: taken here, the rest by update.
          const { key, shape, ...rest } = op.set;
          const keyTo = key === undefined || key === null ? key : newKey(key, id);
          if (shape !== undefined && !isShapeName(shape)) throw new OpError(`shape must be one of ${SHAPE_NAMES.join(', ')}`);
          els = els.map((el) => {
            if (el.id !== id) return el;
            let out = Object.keys(rest).length ? update(el, rest, ctx.measure) : el;
            if (isShapeName(shape) && shape !== shapeOf(out)) {
              if (out.type !== 'rectangle' && out.type !== 'ellipse' && out.type !== 'diamond') throw new OpError('shape: only a box shape can change its shape (a rectangle, an ellipse, a diamond, a cylinder…)');
              // An older shape is an element type of its own; the others are rectangles carrying the shape.
              const { shape: _was, ...plain } = out;
              out = isBoxShape(shape) ? { ...plain, type: 'rectangle', shape } : { ...plain, type: shape };
            }
            if (keyTo === null) out = withoutKey(out);
            else if (keyTo !== undefined && keyTo !== out.key) out = { ...out, key: keyTo };
            return out;
          });
          break;
        }
        case 'move': {
          const which = resolveAll(op.ids, 'ids');
          const dx = num(op.dx, 'dx'), dy = num(op.dy, 'dy');
          // As the arrow keys do: a line moved without the shapes it is connected to lets go of them.
          els = unbindUnmoved(els.map((el) => (which.has(el.id) ? move(el, dx, dy) : el)), which);
          break;
        }
        case 'delete': {
          const which = resolveAll(op.ids, 'ids');
          els = unbindMissing(els.filter((el) => !which.has(el.id)));
          break;
        }
        case 'connect': {
          const from = lookup(resolve(op.from, 'from'));
          const to = lookup(resolve(op.to, 'to'));
          if (!from || !to || from.id === to.id) throw new OpError('from and to must be two different shapes, not the same one itself');
          if (!isBindable(from) || !isBindable(to)) throw new OpError('from and to must be shapes a line can connect to');
          const kind = op.kind ?? 'arrow';
          if (kind !== 'arrow' && kind !== 'line') throw new OpError('kind must be arrow or line');
          const [a, b] = [centerOf(from), centerOf(to)];
          const line: LinearElement = {
            ...createElement(kind, a[0], a[1], { ...ctx.style, ...styleFrom(op.style, false) }, ctx.rng),
            points: [[0, 0], [b[0] - a[0], b[1] - a[1]]],
            startBinding: binding(from.id, op.fromSide, op.fromAt, 'from'), endBinding: binding(to.id, op.toSide, op.toAt, 'to'),
          };
          const raw: Record<string, unknown> = {};
          for (const k of ['route', 'corners', 'label', 'labelSide', 'labelSize', 'startArrowhead', 'endArrowhead', 'arrowheadSize']) if (op[k] !== undefined) raw[k] = op[k];
          const key = op.key === undefined ? undefined : newKey(op.key, null);
          const finished = finishCreate(line, raw, ctx.measure);
          const el = key === undefined ? finished : { ...finished, key };
          named(op.ref, el.id);
          els = [...els, el];
          ids.push(el.id);
          made();
          break;
        }
        case 'reconnect': {
          // Another shape, side or place for either end of a line; the line keeps its id. A new side drops the
          // place on the old one; 'auto' drops the side.
          const line = lookup(resolve(op.id, 'id'));
          if (!line || !isLinear(line)) throw new OpError('id must be a line or an arrow');
          const again = (b: Binding | null | undefined, target: unknown, side: unknown, at: unknown, name: 'from' | 'to'): Binding | null => {
            const el = target === undefined ? (b ? lookup(b.elementId) : undefined) : lookup(resolve(target, name));
            if (!el) {
              if (side !== undefined || at !== undefined) throw new OpError(`${name}: this end is not connected; give ${name}`);
              return null;
            }
            if (!isBindable(el)) throw new OpError(`${name} must be a shape a line can connect to`);
            const keptSide = side === undefined ? b?.side : side;
            const keptAt = at !== undefined ? at : side === undefined ? b?.at : undefined;
            return binding(el.id, keptSide, keptAt, name);
          };
          const startBinding = again(line.startBinding, op.from, op.fromSide, op.fromAt, 'from');
          const endBinding = again(line.endBinding, op.to, op.toSide, op.toAt, 'to');
          if (startBinding && endBinding && startBinding.elementId === endBinding.elementId) throw new OpError('from and to must be two different shapes');
          els = els.map((el) => (el.id === line.id ? { ...line, startBinding, endBinding } : el));
          break;
        }
        case 'align':
        case 'distribute':
        case 'space': {
          // The units (a group is one), inside `within` when given; lines that follow a shape follow it.
          const which = resolveAll(op.ids, 'ids');
          // Things that are all of one group (named one by one) are laid out inside it: one thing cannot be.
          let targets = layoutTargets(els, which, withinOf(op.within, which));
          const shared = sharedGroups(which);
          if (targets.length < 2 && op.within === undefined && shared.length) targets = layoutTargets(els, which, shared[0]);
          if (targets.length < 2) throw new OpError(`${op.op} needs at least two things (a whole group counts as one)`);
          const dir = op.op === 'align' ? null : DIRECTIONS.find((d) => d === op.direction);
          if (op.op !== 'align' && !dir) throw new OpError('direction must be horizontal or vertical');
          let moves: Point[] | null;
          if (op.op === 'align') {
            const to = ALIGN_TO.find((a) => a === op.to);
            if (!to) throw new OpError(`to must be one of ${ALIGN_TO.join(', ')}`);
            moves = alignMoves(targets, to);
          } else if (op.op === 'distribute') {
            if (targets.length < 3) throw new OpError('distribute needs at least three things');
            moves = dir ? distributeMoves(targets, dir) : null;
            if (!moves) throw new OpError('there is no room to distribute them evenly (they would overlap)');
          } else {
            moves = dir ? spaceMoves(targets, dir, num(op.gap, 'gap', 0, 1000)) : null;
          }
          const by = new Map<string, Point>();
          targets.forEach((t, i) => { for (const id of t.ids) by.set(id, moves?.[i] ?? [0, 0]); });
          els = els.map((el) => {
            const d = by.get(el.id);
            return d && (d[0] || d[1]) ? move(el, d[0], d[1]) : el;
          });
          break;
        }
        case 'layout': {
          // The things placed in ranks from the lines that connect them (or `edges`): see autoLayout.ts. The
          // units as align takes them; a frame named with what it holds is laid out inside and fitted round it.
          const which = resolveAll(op.ids, 'ids');
          let targets = layoutTargets(els, which, withinOf(op.within, which));
          const shared = sharedGroups(which);
          if (targets.length < 2 && op.within === undefined && shared.length) targets = layoutTargets(els, which, shared[0]);
          if (targets.length < 2) throw new OpError('layout needs at least two things (a whole group counts as one)');
          const direction = op.direction === undefined ? 'TB' : LAYOUT_DIRECTIONS.find((d) => d === op.direction);
          if (!direction) throw new OpError('direction must be TB, LR, BT or RL');
          const sides = op.sides ?? 'flow';
          if (sides !== 'flow' && sides !== 'keep') throw new OpError('sides must be flow or keep');
          const nodesep = op.nodesep === undefined ? DEFAULT_NODESEP : num(op.nodesep, 'nodesep', 0, 1000);
          const ranksep = op.ranksep === undefined ? DEFAULT_RANKSEP : num(op.ranksep, 'ranksep', 0, 1000);
          if ((op.x === undefined) !== (op.y === undefined)) throw new OpError('give both x and y, or neither');
          const origin: Point | null = op.x === undefined ? null : [num(op.x, 'x'), num(op.y, 'y')];
          let edges: [string, string][] | null = null;
          if (op.edges !== undefined) {
            const bad = `edges must be a list of at most ${MAX_LAYOUT_EDGES} [from, to] pairs`;
            if (!Array.isArray(op.edges) || op.edges.length > MAX_LAYOUT_EDGES) throw new OpError(bad);
            const pairs: readonly unknown[] = op.edges;
            edges = pairs.map((pair, i): [string, string] => {
              if (!Array.isArray(pair) || pair.length !== 2) throw new OpError(bad);
              return [resolve(pair[0], `edges[${i}]`), resolve(pair[1], `edges[${i}]`)];
            });
          }
          // Frames: those made with `contains` in this list; or the ones `frames` names with what each holds; or
          // ('auto') read from where things stand, for a drawing already laid out.
          let declared: Map<string, Set<string>> | null = framed;
          if (op.frames === 'auto') declared = null;
          else if (op.frames !== undefined) {
            if (!isFields(op.frames)) throw new OpError('frames must be auto, or an object of frame: [the things it holds]');
            declared = new Map(Object.entries(op.frames).map(([frame, held]) => [resolve(frame, 'frames'), resolveAll(held, `frames.${frame}`)]));
          }
          const tree = layoutTree(els, targets, declared);
          if (typeof tree === 'string') throw new OpError(tree);
          const laid = autoLayout(els, tree, edges, { direction, nodesep, ranksep, origin, sides }, ctx.measure);
          if (typeof laid === 'string') throw new OpError(laid);
          els = laid;
          break;
        }
        case 'diagram':
        case 'mermaid': {
          // Boxes, lines and frames said in one piece: diagram.ts turns them into the operations above and
          // hands them back here one by one. What comes out as it was before is the old object again.
          // mermaid is the same diagram written as a flowchart text: mermaid.ts reads it, nothing else differs.
          const fromText = op.op === 'mermaid';
          let said = op;
          if (fromText) {
            const extra = Object.keys(op).find((k) => !MERMAID_FIELDS.includes(k));
            if (extra !== undefined) throw new OpError(`mermaid: ${extra}: not a field of mermaid`);
            if (typeof op.text !== 'string') throw new OpError('mermaid: text must be the flowchart as a text');
            if (op.text.length > MAX_MERMAID_TEXT) throw new OpError(`mermaid: the text is at most ${MAX_MERMAID_TEXT} characters`);
            const got = parseMermaid(op.text);
            if (!got.ok) throw new OpError(`mermaid: ${got.error}`);
            notes.push(...got.notes);
            const { text: _text, ...placing } = op;
            said = { ...got.diagram, ...placing, op: 'diagram' };
          }
          const old = new Map(els.map((el) => [el.id, el]));
          try {
            const done = applyDiagram(said, {
              run: (inner, path) => {
                try {
                  runOp(inner);
                } catch (e) {
                  if (e instanceof OpError) throw new OpError(`${path}: ${e.message}`);
                  throw e;
                }
              },
              all: () => els,
              keyed,
              resolve: (name) => lookup(refs.get(name) ?? (lookup(name) ? name : keyed(name)?.id ?? name)),
              icon: (id) => (ctx.image ? ctx.image(id) : 'icons are not available here'),
              style: (raw, filled, path) => {
                try {
                  return styleFrom(raw, filled);
                } catch (e) {
                  if (e instanceof OpError) throw new OpError(`${path}: ${e.message}`);
                  throw e;
                }
              },
            }, ctx.direction ?? null);
            for (const key of done.keys) diagramKeys.add(key);
            if (done.direction) direction = done.direction;
          } catch (e) {
            if (e instanceof DiagramError || (fromText && e instanceof OpError)) throw new OpError(fromText ? `mermaid: ${e.message}` : e.message);
            throw e;
          }
          els = updateBoundArrows(unbindMissing(els)).map((el) => {
            const was = old.get(el.id);
            return was && was !== el && same(was, el) ? was : el;
          });
          break;
        }
        case 'group': {
          // Grouped where they all are: inside the deepest group they share (as inside an entered group in the
          // app), else outermost; each thing taken whole (a group is never split).
          const which = resolveAll(op.ids, 'ids');
          const within = withinOf(op.within, which);
          const units = selectedUnits(els, which, within);
          if (units.length < 2) throw new OpError('group needs at least two things (a whole group counts as one)');
          const members = expandToUnits(els, which, within);
          if ([...members].some((m) => (lookup(m)?.groupIds?.length ?? 0) >= MAX_GROUP_DEPTH)) throw new OpError(`groups go at most ${MAX_GROUP_DEPTH} deep`);
          const id = randomId(ctx.rng);
          els = groupElements(els, members, within, id);
          named(op.ref, id);
          ids.push(id);
          break;
        }
        case 'ungroup': {
          // A group named takes that group apart; an element, its outermost group.
          if (!Array.isArray(op.ids) || !op.ids.length || op.ids.length > MAX_IDS) throw new OpError(`ids must be a list of 1 to ${MAX_IDS} ids`);
          const given: readonly unknown[] = op.ids;
          const gone = new Set<string>();
          for (const x of given) {
            if (groupNamed(x) && typeof x === 'string') { gone.add(refs.get(x) ?? x); continue; }
            const el = lookup(resolve(x, 'ids'));
            const outer = el?.groupIds?.at(-1);
            if (outer) gone.add(outer);
          }
          els = els.map((el) => (el.groupIds?.some((g) => gone.has(g)) ? withoutGroups(el, gone) : el));
          break;
        }
        case 'duplicate': {
          // Copies offset by dx, dy: connected to each other as the originals were; an end connected to a shape
          // not copied comes loose; a copied note is dated now.
          const which = resolveAll(op.ids, 'ids');
          const dx = op.dx === undefined ? 10 : num(op.dx, 'dx'), dy = op.dy === undefined ? 10 : num(op.dy, 'dy');
          const originals = els.filter((el) => which.has(el.id));
          const idMap = new Map(originals.map((el) => [el.id, randomId(ctx.rng)]));
          const moved = remapBindings(originals.map((el) => datedNow({ ...move(withoutKey(el), dx, dy), id: idMap.get(el.id) ?? randomId(ctx.rng), seed: randomSeed(ctx.rng) }, ctx.now)), idMap);
          // Groups copied whole become new groups; the copies stay in the group they were made in (see withinOf).
          const whole = wholeGroups(els, which);
          const within = withinOf(op.within, which);
          const chain = within === null ? [] : sharedGroups(which).slice(sharedGroups(which).indexOf(within));
          const copies = remapGroupIds(moved, new Set([...whole].filter((g) => !chain.includes(g))), chain, () => randomId(ctx.rng));
          els = [...els, ...copies];
          ids.push(...copies.map((el) => el.id));
          made();
          break;
        }
        case 'tableInsert':
        case 'tableDelete': {
          // An empty row or column put in before `row` / `col` (the count: at the end), or one taken out.
          const el = lookup(resolve(op.id, 'id'));
          if (!el || el.type !== 'table') throw new OpError('id must be a table');
          const at = rowOrColumn(op, el, op.op === 'tableInsert');
          let next: TableElement;
          if (op.op === 'tableInsert') {
            next = 'row' in at ? insertRow(el, at.row, ctx.measure) : insertColumn(el, at.col, ctx.measure);
            if (next === el) throw new OpError(`a table has at most ${MAX_ROWS} rows and ${MAX_COLUMNS} columns`);
          } else {
            next = 'row' in at ? deleteRow(el, at.row, ctx.measure) : deleteColumn(el, at.col, ctx.measure);
            if (next === el) throw new OpError('a table keeps at least one row and one column');
          }
          els = els.map((e) => (e.id === el.id ? next : e));
          break;
        }
        case 'label': {
          const id = resolve(op.id, 'id');
          els = els.map((el) => (el.id === id ? setLabel(el, op.slot, op.text) : el));
          break;
        }
        case 'reorder': {
          const which = resolveAll(op.ids, 'ids');
          const to = op.to;
          els = to === 'front' ? bringToFront(els, which) : to === 'back' ? sendToBack(els, which)
            : to === 'forward' ? bringForward(els, which) : to === 'backward' ? sendBackward(els, which)
            : (() => { throw new OpError('to must be front, back, forward or backward'); })();
          break;
        }
        default:
          throw new OpError(`op must be create, update, move, delete, duplicate, connect, reconnect, group, ungroup, align, distribute, space, layout, diagram, mermaid, label, reorder, tableInsert or tableDelete, not ${String(op.op)}`);
      }
  };
  for (let index = 0; index < list.length; index++) {
    const op = list[index];
    try {
      if (!isFields(op)) throw new OpError('op must be an object with an op name');
      runOp(op);
    } catch (e) {
      if (e instanceof OpError) return { ok: false, error: e.message, index };
      throw e;
    }
  }
  els = updateBoundArrows(unbindMissing(els));
  // Every element made or changed must read back from a file as it is: no value the file would change or drop.
  const before = new Set(elements);
  const changed = els.filter((el) => !before.has(el));
  const outside = changed.find((el) => Math.abs(el.x) > MAX_COORD || Math.abs(el.y) > MAX_COORD);
  if (outside) return { ok: false, error: `${outside.type} ${outside.id}: would go outside the drawing area (±${MAX_COORD})`, index: -1 };
  if (changed.length) {
    const read = parse(serialize(els, {}));
    if (!read.ok) return { ok: false, error: 'the result would not read back from a file', index: -1 };
    const readById = new Map(read.elements.map((e) => [e.id, e]));
    for (const el of changed) {
      const back = readById.get(el.id);
      if (!back || !same(back, el)) {
        const bad = Object.keys(el).filter((k) => !back || !same(field(back, k), field(el, k)));
        return { ok: false, error: `${el.type} ${el.id}: not a value it takes for ${bad.join(', ')}`, index: -1 };
      }
    }
  }
  // A key that is on two elements at the end (it cannot be: every way to set one checks) would break the file.
  const seen = new Set<string>();
  for (const el of els) {
    if (el.key === undefined) continue;
    if (seen.has(el.key)) return { ok: false, error: `key ${el.key} would be on two elements`, index: -1 };
    seen.add(el.key);
  }
  const names: Record<string, string> = Object.fromEntries(refs);
  for (const key of diagramKeys) {
    const el = keyed(key);
    if (el && names[key] === undefined) names[key] = el.id;
  }
  return { ok: true, elements: els, ids, refs: names, files, warnings: [...notes, ...warningsFor(els, new Set(changed), ctx.measure)], ...(direction ? { direction } : {}) };
}

/** One element as an agent reads it. */
export interface SceneElement {
  id: string;
  /** Its lasting name, when it has one: operations take it where they take an id. */
  key?: string;
  /** The kind of element; a rectangle drawn as another shape is named by that shape (cylinder, cloud…). */
  type: DrawElement['type'] | BoxShape;
  x: number;
  y: number;
  width: number;
  height: number;
  angle?: number;
  strokeColor: string;
  backgroundColor: string;
  text?: string;
  labels?: Partial<Record<string, string>>;
  label?: string;
  kind?: string;
  /** A table's size in cells, header and texts (row by row). */
  rows?: number;
  columns?: number;
  header?: boolean;
  headerColumn?: boolean;
  headerTextColor?: string;
  texts?: string[][];
  groupIds?: string[];
  route?: string;
  startArrowhead?: string | null;
  endArrowhead?: string | null;
  arrowheadSize?: string;
  from?: string;
  fromSide?: string;
  fromAt?: number;
  to?: string;
  toSide?: string;
  toAt?: number;
}

const round = (v: number) => Math.round(v * 10) / 10;

/** The scene as an agent reads it: each element's id, kind, place, size, colours, texts and connections. */
export function describeScene(elements: readonly DrawElement[], revision: number): { revision: number; elements: SceneElement[] } {
  return {
    revision,
    elements: elements.map((el): SceneElement => {
      const out: SceneElement = { id: el.id, type: shapeOf(el) ?? el.type, x: round(el.x), y: round(el.y), width: round(el.width), height: round(el.height), strokeColor: el.strokeColor, backgroundColor: el.backgroundColor };
      if (el.key !== undefined) out.key = el.key;
      if (el.angle) out.angle = round(el.angle * 1000) / 1000;
      if (el.groupIds?.length) out.groupIds = [...el.groupIds];
      if (el.type === 'text' || el.type === 'note') out.text = el.text;
      if (el.type === 'effect') out.kind = el.kind;
      if (el.type === 'table') {
        out.rows = el.cells.length;
        out.columns = el.columnWidths.length;
        out.header = el.header;
        if (el.headerColumn) out.headerColumn = true;
        if (el.headerTextColor) out.headerTextColor = el.headerTextColor;
        out.texts = tableTexts(el);
      }
      if (canHoldLabels(el) && el.labels) out.labels = { ...el.labels };
      if (isLinear(el)) {
        if (el.label) out.label = el.label;
        if (el.route !== 'straight') out.route = el.route;
        // Arrowheads where they differ from the kind's own (an arrow ends with ＜; a line has none).
        if (el.startArrowhead) out.startArrowhead = el.startArrowhead;
        const end = el.endArrowhead ?? null;
        if (end !== (el.type === 'arrow' ? 'arrow' : null)) out.endArrowhead = end;
        if (el.arrowheadSize && el.arrowheadSize !== 'medium') out.arrowheadSize = el.arrowheadSize;
        if (el.startBinding) {
          out.from = el.startBinding.elementId;
          if (el.startBinding.side) out.fromSide = el.startBinding.side;
          if (el.startBinding.at !== undefined) out.fromAt = el.startBinding.at;
        }
        if (el.endBinding) {
          out.to = el.endBinding.elementId;
          if (el.endBinding.side) out.toSide = el.endBinding.side;
          if (el.endBinding.at !== undefined) out.toAt = el.endBinding.at;
        }
      }
      return out;
    }),
  };
}

