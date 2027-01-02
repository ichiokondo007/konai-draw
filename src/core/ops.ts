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
import { BIND_TOLERANCE, bindableAt, endPoints, isBindable, isLinear, lineTargetAt, placeOnOutline, portAt, portPoint, remapBindings, rowShare, shareOnLine, shiftRows, sidePoint, unbindMissing, unbindUnmoved, updateBoundArrows, wouldLoop } from './bindings.ts';
import { MAX_PORTS, MAX_PORT_NAME, PORT_DOT, PORT_NAME_GAP, PORT_NAME_SIZE, PORT_PITCH, canHoldPorts, freshPortId, isPortId, makePort, portName, portsNamed, withPorts } from './ports.ts';
import { withPortsSet } from './portEdits.ts';
import { KindError, MAX_KINDS, applyKind, kindFor } from './kinds.ts';
import { copiedKinds, kindsWithin, templateKinds } from './kindCopies.ts';
import { heldKind, livingKinds } from './kindHeld.ts';
import { tidied } from './kindText.ts';
import type { KindRecord } from './kinds.ts';
import { relabeled } from './kindBase.ts';
import { MAX_CORNER_RADIUS, PAPER_COLORS, paperColor, cornerPatch, hasCorners, hasFill, readFillAngle, readFillDensity, withCorner } from './look.ts';
import { THEME_ROLES, allThemes, lineLook, restyled, roleNamed, roleStyle, themeFont, themeNamed } from './theme.ts';
import type { Theme, ThemeRole } from './theme.ts';
import { capped, inkOn, isBar, nameOf, notesFor } from './warnings.ts';
export { sceneNotes, sceneWarnings } from './warnings.ts';
import { DEFAULT_NODESEP, DEFAULT_RANKSEP, FRAME_PADDING, LAYOUT_DIRECTIONS, MAX_LAYOUT_EDGES, autoLayout, isCloud, layoutTree, titleRoom } from './autoLayout.ts';
import { applyStyleTo } from './clipboard.ts';
import { DiagramError, applyDiagram } from './diagram.ts';
import { smoothHandles } from './bezier.ts';
import type { Curve } from './bezier.ts';
import { cloudAround, withOutline } from './curveShape.ts';
import { DEFAULT_STYLE, LINE_HEIGHT, STYLE_SECTIONS, bounds, createElement, createImageElement, measureText, randomId, randomSeed } from './elements.ts';
import type { MeasureFn, Rng } from './elements.ts';
import { DEFAULT_FONT, fontNamed, fontsSaid } from './fonts.ts';
import type { FontId } from './fonts.ts';
import { move } from './hit.ts';
import { ALIGN_TO, DIRECTIONS, alignMoves, distributeMoves, layoutTargets, spaceMoves } from './layout.ts';
import { MAX_GROUP_DEPTH, expandToUnits, groupElements, remapGroupIds, selectedUnits, wholeGroups, withoutGroups } from './groups.ts';
import { DEFAULT_LABEL_SIZE, LABEL_PADDING, LABEL_POSITIONS, canHoldLabels, labelsFit, withLabel } from './labels.ts';
import { MAX_MERMAID_TEXT } from './mermaid.ts';
import { createMermaidElement, mermaidSet, withMermaidCode } from './mermaidElement.ts';
import { renderMermaid } from './mermaidEngine.ts';
import { MERMAID_HEADS, RELEASED, RELEASE_NOTES, mendedWords, mermaidCode, unreadable } from './mermaidNotes.ts';
import { paintMermaid } from './mermaidPaint.ts';
import { faultOf, partsOrWhy } from './mermaidParts.ts';
import { newMermaid, newWords, pickedMermaid, shownMermaid, wordsShown } from './mermaidLook.ts';
import { releaseMermaid } from './mermaidRelease.ts';
import { PALETTE, PALETTE_MODES, paletteStyle } from './palette.ts';
import type { LabelSlot } from './labels.ts';
import { bringForward, bringToFront, sendBackward, sendToBack } from './order.ts';
import { centerOf, keepTurnedCorner, outerBounds, unionOuterBounds } from './rotate.ts';
import { besidePlace, prefixedKey, templateCopy } from './templates.ts';
import type { Template } from './templates.ts';
import { isKey, parse, serialize, withoutKey } from './scene.ts';
import { SHAPE_CATALOG, SHAPE_NAMES, TRIANGLE_DIRECTIONS, isBoxShape, isShapeName, shapeOf, triangleDirection, withTriangleDirection } from './shapes.ts';
import type { Binding, Box, BoxShape, DrawElement, ElementStyle, FileEntry, Files, FillDensity, FillStyle, FlowDirection, FreeshapeElement, LineRoute, LinearElement, MermaidElement, Point, Port, Side, StrokeStyle } from './types.ts';
import { SIDES, isLaidOut, labelInMiddle, unshaped } from './route.ts';
import { createNote, datedNow, fitNote } from './wrap.ts';
import { MAX_CELL_TEXT, MAX_COLUMNS, MAX_ROWS, MIN_COLUMN, createTable, deleteColumn, deleteRow, fitTable, insertColumn, insertRow, scaleColumns, scaleTable, setRowHeight, tableTexts, updateCells } from './table.ts';
import type { TableCell, TableElement } from './types.ts';

/** At most this many operations in one list. */
export const MAX_OPS = 500;
/** Coordinates and sizes stay within this. */
const MAX_COORD = 100000;
/** An operation names at most this many elements, and one list makes at most this many. */
const MAX_IDS = 10000;
/** A word with its article: a table, an arrow. */
const aOf = (word: string): string => `${/^[aeiou]/.test(word) ? 'an' : 'a'} ${word}`;

/** What a mermaid operation takes to place a text or write it anew; to release a diagram, its key and `release` alone. */
const MERMAID_FIELDS = ['op', 'text', 'key', 'x', 'y'];
/** What a template operation takes. */
const TEMPLATE_FIELDS = ['op', 'id', 'name', 'x', 'y', 'prefix', 'fill', 'theme'];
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
  /** The canvas colour, for saying which texts are hard to read on it; white when left out. */
  background?: string;
  /** The themes there are (built in and the user's): what a theme named in an operation is looked up in. Left out: the built-in ones. */
  themes?: readonly Theme[];
  /** The drawing's theme (its id, kept with the drawing by the caller): laid on what is made. Left out or unknown: none. */
  theme?: string | null;
  /** The diagram kinds the drawing holds (kept with the drawing by the caller; see kinds.ts): what a kind given again is compared with. */
  kinds?: readonly KindRecord[];
  /** A template by its id or name (see templates.ts), or why there is none such. Without it, no templates. */
  template?: (id: string) => Template | string;
  /** A diagram made again from its text (kindRemake.ts): what was done to it by hand, put into what the operations made. */
  keep?: (elements: DrawElement[]) => DrawElement[];
}

export type OpsResult =
  | { ok: true; elements: DrawElement[]; ids: string[]; refs: Record<string, string>; files: Files;
      /** What looks wrong in what was made or changed and should be mended; and what may be better mended (see warnings.ts). */
      warnings: string[]; hints: string[];
      /** The direction a diagram operation laid the drawing out in: the caller keeps it with the drawing. */
      direction?: FlowDirection;
      /** The theme an operation gave the drawing (its id): the caller keeps it with the drawing, and takes its paper colour. */
      theme?: string;
      /** The paper colour an operation gave the drawing (the paper operation, or a theme with a paper of its own): the caller keeps it with the drawing. */
      paper?: string;
      /** The diagram kinds the drawing holds after a kind operation (sequence, er…): the caller keeps them with the drawing. */
      kinds?: KindRecord[] }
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

/**
 * The caller's next style, its style fields only: the editor's next style also carries the next text's and
 * label's sizes and the like, which are no fields of every element (a text made with one would not read back).
 */
function nextStyle(style: ElementStyle): ElementStyle {
  return {
    strokeColor: style.strokeColor, backgroundColor: style.backgroundColor, fillStyle: style.fillStyle, strokeWidth: style.strokeWidth,
    strokeStyle: style.strokeStyle, roughness: style.roughness, rounded: style.rounded, opacity: style.opacity,
  };
}

/** What an LLM writes for a dashed or dotted line when it does not know `strokeStyle`: taken as it is meant. */
const isDashWord = (k: string): boolean => k === 'dashed' || k === 'dotted' || k === 'dash';
function dashOf(k: string, v: unknown): StrokeStyle {
  if (v === false) return 'solid';
  if (v === true) return k === 'dotted' ? 'dotted' : 'dashed';
  if (k === 'dash' && (v === 'dashed' || v === 'dotted' || v === 'solid')) return v;
  throw new OpError(k === 'dash' ? 'dash must be "dashed", "dotted", true or false (or write strokeStyle: "dashed" | "dotted" | "solid")' : `${k} must be true or false (or write strokeStyle: "dashed" | "dotted" | "solid")`);
}

/** A line's route as an operation may write it: straight, elbow or curve — or the words an LLM uses for them. */
function routeOf(v: unknown): LineRoute {
  if (v === 'straight' || v === 'elbow' || v === 'curve') return v;
  if (v === 'orthogonal' || v === 'ortho' || v === 'step' || v === 'elbows') return 'elbow';
  if (v === 'curved' || v === 'bezier') return 'curve';
  if (v === 'direct' || v === 'line') return 'straight';
  throw new OpError('route must be straight, elbow (level and upright stretches) or curve');
}

/** The style fields an operation may give, checked for their kind of value (their values are checked at the end). */
const STYLE_FIELDS: readonly (keyof ElementStyle)[] = ['strokeColor', 'backgroundColor', 'fillStyle', 'strokeWidth', 'strokeStyle', 'roughness', 'rounded', 'cornerRadius', 'fillDensity', 'fillAngle', 'opacity'];
/** Other words a style's fields are written in (as a drawing program or a stylesheet names them). */
const STYLE_WORDS: Readonly<Record<string, string>> = { fill: 'backgroundColor', stroke: 'strokeColor', roundness: 'cornerRadius', radius: 'cornerRadius', borderRadius: 'cornerRadius' };
/** Fields with those words put as the fields they mean; a word beside its own field is refused (one thing said twice). */
function plainWords(raw: Fields, where = ''): Fields {
  if (!Object.keys(raw).some((k) => Object.hasOwn(STYLE_WORDS, k))) return raw;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    const field = Object.hasOwn(STYLE_WORDS, k) ? STYLE_WORDS[k] : k;
    if (field !== k && raw[field] !== undefined) throw new OpError(`${where}${k} and ${field} say the same thing: write ${field} only`);
    out[field] = v;
  }
  return out;
}
const FILL_WORDS: readonly FillStyle[] = ['solid', 'hachure', 'cross-hatch', 'pencil'];
function fillStyleFrom(v: unknown): FillStyle {
  const fill = FILL_WORDS.find((f) => f === v);
  if (!fill) throw new OpError(`fillStyle must be one of ${FILL_WORDS.join(', ')} (pencil: coloured in as with a coloured pencil)`);
  return fill;
}
function densityFrom(v: unknown): FillDensity {
  const d = readFillDensity(v);
  if (d === undefined) throw new OpError('fillDensity must be a whole number from 1 (light) to 5 (dense): how close the lines of a hachure, cross-hatch or pencil fill lie');
  return d;
}
function angleFrom(v: unknown): number {
  const a = readFillAngle(v);
  if (a === undefined) throw new OpError('fillAngle must be a number of degrees from -90 to 90: the direction of the lines of a hachure, cross-hatch or pencil fill');
  return a;
}
/** A corner's radius as an operation writes it: 0 (sharp) to 200 px. */
function cornerFrom(v: unknown): { rounded: boolean; cornerRadius: number | undefined } {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > MAX_CORNER_RADIUS) throw new OpError(`cornerRadius must be a number from 0 to ${MAX_CORNER_RADIUS} (px; 0 is a sharp corner)`);
  return cornerPatch(v);
}
function styleFrom(raw: unknown, hasBackground = true, theme: Theme | null = null): Partial<ElementStyle> {
  if (raw === undefined) return {};
  // One word for how the line is drawn is a style too (an LLM writes style: "dashed").
  if (raw === 'solid' || raw === 'dashed' || raw === 'dotted') return { strokeStyle: raw };
  // A role of the drawing's theme by its name ("accent": what is stressed), with no colour written.
  const named = roleNamed(raw);
  if (named) return roleStyle(theme, named);
  if (!isFields(raw)) throw new OpError('style must be an object such as {"strokeStyle": "dashed", "strokeColor": "red"}, one of the words solid, dashed, dotted, or a role of the theme (accent, box, frame, line, text, note)');
  const out: Partial<ElementStyle> = {};
  if (raw.role !== undefined) {
    const role = roleNamed(raw.role);
    if (!role) throw new OpError(`style.role must be one of ${THEME_ROLES.join(', ')}`);
    Object.assign(out, roleStyle(theme, role));
  }
  // A preset (the colour palette's ways to apply a colour) first; the fields written beside it go over it.
  if (raw.preset !== undefined || raw.color !== undefined) {
    const mode = PALETTE_MODES.find((m) => m === (raw.preset ?? 'single'));
    if (!mode) throw new OpError(`style.preset must be one of ${PALETTE_MODES.join(', ')}`);
    const hue = PALETTE.hues.find((h) => h.id === raw.color);
    if (!hue) throw new OpError(`style.color must be one of ${PALETTE.hues.map((h) => h.id).join(', ')}`);
    // 'single' is one colour: the background's level when there is one, else the line's; a set picks its own levels.
    // The pencil way fills with the colour's light step (an area marked, not a thing stressed).
    Object.assign(out, paletteStyle(mode, hue.id, mode === 'pencil' ? 2 : mode === 'single' && hasBackground ? 2 : 4, hasBackground));
    // A shape's text is drawn in its line colour, so the sets whose line would hide it are made readable: a
    // container gets its colour's dark line, a badge a white line and text on its strong fill.
    if (hasBackground && mode === 'container') out.strokeColor = hue.levels[3];
    if (hasBackground && mode === 'badge') out.strokeColor = '#ffffff';
  }
  for (const [k, v] of Object.entries(plainWords(raw, 'style.'))) {
    if (k === 'preset' || k === 'color' || k === 'role') continue;
    if (k === 'strokeColor') out.strokeColor = color(v, k);
    else if (k === 'backgroundColor') out.backgroundColor = color(v, k);
    else if (k === 'strokeWidth') out.strokeWidth = num(v, k, 0.1, 64);
    else if (k === 'opacity') out.opacity = num(v, k, 0, 100);
    else if (k === 'roughness' && (v === 0 || v === 1 || v === 2)) out.roughness = v;
    else if (k === 'rounded' && typeof v === 'boolean') { out.rounded = v; if (!v) out.cornerRadius = undefined; }
    // The corner's radius in px (rounded: 16 says the same); 0 is a sharp corner.
    else if (k === 'cornerRadius' || (k === 'rounded' && typeof v === 'number')) Object.assign(out, cornerFrom(v));
    else if (k === 'fillStyle') out.fillStyle = fillStyleFrom(v);
    else if (k === 'fillDensity') out.fillDensity = densityFrom(v);
    else if (k === 'fillAngle') out.fillAngle = angleFrom(v);
    else if (k === 'strokeStyle' && (v === 'solid' || v === 'dashed' || v === 'dotted')) out.strokeStyle = v;
    else if (isDashWord(k)) out.strokeStyle = dashOf(k, v);
    else throw new OpError(`style.${k}: ${STYLE_FIELDS.some((f) => f === k) ? 'not a value it takes' : `not a style field (the fields: ${STYLE_FIELDS.join(', ')}, preset, color; a dotted line is strokeStyle: "dotted", a dashed one "dashed"; to stress a thing write style: "accent")`}`);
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
/** A port's fields by the words they may be written with. */
const PORT_WORDS: Readonly<Record<string, 'id' | 'name' | 'side' | 'at'>> = { id: 'id', key: 'id', name: 'name', label: 'name', side: 'side', at: 'at', offset: 'at', position: 'at' };
const PORTS_HELP = 'ports must be {"left": ["A", "B"], "right": ["C"]} (names by side: top, right, bottom, left) or a list of {id?, name?, side, at?}';
/** Connection points as an operation writes them: names by side, or one by one. A name used again gets a numbered id (GND, GND#2). */
function portsFrom(raw: unknown): Port[] {
  const said: { id?: string; name?: string; side: Side; at?: number }[] = [];
  const one = (v: unknown, side: unknown, where: string) => {
    const s = SIDES.find((x) => x === side);
    if (!s) throw new OpError(`${where}: a port's side is top, right, bottom or left`);
    if (typeof v === 'string') { said.push({ name: portText(v, where), side: s }); return; }
    if (!isFields(v)) throw new OpError(`${where}: a port is a name or {id?, name?, side, at?}`);
    // What an LLM writes for the same things is taken: key for id, label for name, offset or position for at.
    const given: Record<string, unknown> = {};
    for (const [k, value] of Object.entries(v)) {
      const field = PORT_WORDS[k];
      if (!field) throw new OpError(`${where}.${k}: not a field of a port (id, name, side, at)`);
      if (field in given) throw new OpError(`${where}: ${field} is written twice (as ${k} too)`);
      given[field] = value;
    }
    if (given.id !== undefined && !isPortId(given.id)) throw new OpError(`${where}.id must be a text of 1 to ${MAX_PORT_NAME} characters`);
    said.push({ ...(typeof given.id === 'string' ? { id: given.id } : {}), ...(given.name === undefined ? {} : { name: portText(given.name, `${where}.name`) }), side: s, ...(given.at === undefined ? {} : { at: num(given.at, `${where}.at`, 0, 1) }) });
  };
  if (Array.isArray(raw)) {
    const list: readonly unknown[] = raw;
    list.forEach((v, i) => one(v, isFields(v) ? v.side : undefined, `ports[${i}]`));
  } else if (isFields(raw)) {
    for (const [side, names] of Object.entries(raw)) {
      if (!SIDES.some((x) => x === side)) throw new OpError(`ports.${side}: a port's side is top, right, bottom or left`);
      if (!Array.isArray(names)) throw new OpError(`ports.${side} must be a list of names`);
      const list: readonly unknown[] = names;
      list.forEach((v, i) => one(v, side, `ports.${side}[${i}]`));
    }
  } else throw new OpError(PORTS_HELP);
  if (said.length > MAX_PORTS) throw new OpError(`a shape has at most ${MAX_PORTS} ports`);
  const taken = new Set<string>();
  for (const p of said) {
    if (p.id === undefined) continue;
    if (taken.has(p.id)) throw new OpError(`ports: id ${p.id} is written twice`);
    taken.add(p.id);
  }
  return said.map((p) => {
    const id = p.id ?? freshPortId(p.name ?? '', taken);
    taken.add(id);
    // A port with neither id nor name shows no text.
    return makePort(id, p.side, p.name ?? (p.id === undefined ? '' : undefined), p.at);
  });
}
function portText(v: unknown, where: string): string {
  if (typeof v !== 'string' || v.length > MAX_PORT_NAME || /[\u0000-\u001f\u007f]/.test(v)) throw new OpError(`${where} must be a text of at most ${MAX_PORT_NAME} characters on one line`);
  return v;
}
/** The size a shape needs to hold its ports' names: [the width beside its own text, the least width, the height beside its own text, the least height]. */
function portRoom(ports: readonly Port[], font: string, measure: MeasureFn): { beside: number; width: number; above: number; height: number } {
  const wide = (side: Side): number => Math.max(0, ...ports.filter((p) => p.side === side).map((p) => measure(portName(p), PORT_NAME_SIZE, font)));
  const count = (side: Side): number => ports.filter((p) => p.side === side).length;
  const room = (side: Side): number => (count(side) && wide(side) > 0 ? wide(side) + PORT_NAME_GAP + 8 : 0);
  const along = Math.max(...(['top', 'bottom'] as const).map((side) => (count(side) ? (count(side) + 1) * Math.max(PORT_PITCH, wide(side) + 12) : 0)));
  const name = PORT_NAME_SIZE * LINE_HEIGHT + PORT_NAME_GAP;
  return {
    beside: room('left') + room('right'), width: along,
    above: (count('top') && wide('top') > 0 ? name : 0) + (count('bottom') && wide('bottom') > 0 ? name : 0),
    height: Math.max(count('left'), count('right')) ? (Math.max(count('left'), count('right')) + 1) * PORT_PITCH : 0,
  };
}
const NO_PORTS = 'has no ports (rectangles and their shapes, diamonds, ellipses and pictures do)';

const SHAPES: readonly ShapeKind[] = ['rectangle', 'diamond', 'ellipse', 'blockArrow', 'brace'];
const isShapeKind = (v: unknown): v is ShapeKind => SHAPES.some((s) => s === v);

/** The fields of a new element after its own: labels, a line's label and ends, written through the same checks as an update. */
/** The font named by `v` (see fontNamed), or a refusal that says which fonts there are. */
function fontIn(v: unknown, field: string): FontId {
  const id = fontNamed(v);
  if (!id) throw new OpError(`${field}: no font ${typeof v === 'string' ? v : JSON.stringify(v)}: there are ${fontsSaid()}`);
  return id;
}
/** Whether a font is named in these fields, by any of the words for it. */
const fontGiven = (raw: Fields): boolean => raw.fontFamily !== undefined || raw.labelFont !== undefined || raw.font !== undefined;
/**
 * The font among these fields put right: named by id, by the app's name or by family; and under the word the
 * element has for it — a text's or note's is fontFamily, the font of a shape's, line's or table's texts is
 * labelFont. Either word, or plain font, is taken for the one that fits.
 */
function fontFields(raw: Fields, textual: boolean): Fields {
  const said = ['fontFamily', 'labelFont', 'font'].find((k) => raw[k] !== undefined);
  if (!said) return raw;
  const { fontFamily: _f, labelFont: _l, font: _n, ...rest } = raw;
  return { ...rest, [textual ? 'fontFamily' : 'labelFont']: fontIn(raw[said], said) };
}

/**
 * The size of an element's texts among these fields put right: a text's or note's is fontSize, that of a
 * shape's, line's or table's texts is labelSize. Either word is taken for the one that fits (the element's own
 * word wins when both are written) — beside the fields or in style.
 */
function sizeFields(raw: Fields, textual: boolean): Fields {
  let out = raw;
  if (isFields(raw.style) && (raw.style.fontSize !== undefined || raw.style.labelSize !== undefined)) {
    const { fontSize, labelSize, ...style } = raw.style;
    const beside = raw.fontSize !== undefined || raw.labelSize !== undefined;
    out = { ...raw, style, ...(beside || fontSize === undefined ? {} : { fontSize }), ...(beside || labelSize === undefined ? {} : { labelSize }) };
  }
  const own = textual ? 'fontSize' : 'labelSize', other = textual ? 'labelSize' : 'fontSize';
  if (out[other] === undefined) return out;
  const { [other]: v, ...rest } = out;
  return rest[own] === undefined ? { ...rest, [own]: v } : rest;
}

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
function create(element: unknown, ctx: OpsContext, files: Files, theme: Theme | null = null, frame = false, around: Box | null = null): DrawElement {
  if (!isFields(element)) throw new OpError('element must be an object');
  let given: Fields = element;
  const type = given.type;
  // The one text of a thing, written the way a shape's is: a text's or note's words as label or labels.center, a
  // line's label as labels.center.
  let raw = sizeFields(fontFields(given, type === 'text' || type === 'note'), type === 'text' || type === 'note');
  given = raw;
  const centre = isFields(given.labels) && Object.keys(given.labels).length === 1 && typeof given.labels.center === 'string' ? given.labels.center : undefined;
  if ((type === 'text' || type === 'note') && given.text === undefined) {
    const words = typeof given.label === 'string' ? given.label : centre;
    if (words !== undefined) { const { label: _l, labels: _ls, ...rest } = given; raw = { ...rest, text: words }; }
  } else if ((type === 'line' || type === 'arrow') && given.label === undefined && centre !== undefined) {
    const { labels: _ls, ...rest } = given;
    raw = { ...rest, label: centre };
  }
  // A preset fills what has a background: shapes, and effects with closed marks.
  const filled = isShapeKind(type) || isBoxShape(type) || type === 'table' || type === 'freeshape' || (type === 'effect' && isEffectKind(raw.kind) && FILLABLE_EFFECTS.has(raw.kind));
  // What is not written is the theme's for the role the element plays, else the caller's next style.
  const role: ThemeRole = frame ? 'frame' : type === 'line' || type === 'arrow' || type === 'brace' ? 'line' : type === 'text' ? 'text' : type === 'note' ? 'note' : 'box';
  const style = { ...nextStyle(ctx.style), ...roleStyle(theme, role), ...styleFrom(raw.style, filled, theme) };
  const font = themeFont(theme) ?? ctx.font;
  const rng = ctx.rng;
  const ports = raw.ports === undefined ? null : portsFrom(raw.ports);
  if (ports && !(isBoxShape(type) || type === 'rectangle' || type === 'diamond' || type === 'ellipse' || type === 'image')) throw new OpError(`ports: a ${String(type)} ${NO_PORTS}`);
  const pinned = <T extends DrawElement>(el: T): T => (ports && canHoldPorts(el) ? withPorts(el, ports) : el);
  const need = ports?.length ? portRoom(ports, typeof raw.labelFont === 'string' ? raw.labelFont : font, ctx.measure) : { beside: 0, width: 0, above: 0, height: 0 };
  if (isBoxShape(type)) {
    // A rectangle drawn as another shape (see shapes.ts): the shape's own size, made bigger until its text is held.
    const [w0, h0] = SHAPE_CATALOG.find((s) => s.name === type)?.size ?? DEFAULT_SIZE.rectangle;
    const width = raw.width === undefined ? Math.max(w0, need.width) : num(raw.width, 'width', 1), height = raw.height === undefined ? Math.max(h0, need.height) : num(raw.height, 'height', 1);
    let el = pinned(finishCreate({ ...createElement('rectangle', num(raw.x, 'x'), num(raw.y, 'y'), style, rng), width, height, shape: type }, raw, ctx.measure));
    for (let i = 0; i < 12 && !labelsFit(el, ctx.measure) && (raw.width === undefined || raw.height === undefined); i++) {
      el = { ...el, width: raw.width === undefined ? Math.ceil(el.width * 1.15) : el.width, height: raw.height === undefined ? Math.ceil(el.height * 1.1) : el.height };
    }
    return el;
  }
  if (isShapeKind(type)) {
    const x = num(raw.x, 'x'), y = num(raw.y, 'y');
    const [roomW, roomH] = labelRoom(type, raw, font, ctx.measure);
    const width = raw.width === undefined ? Math.max(DEFAULT_SIZE[type][0], roomW + need.beside, need.width) : num(raw.width, 'width', 1);
    const height = raw.height === undefined ? Math.max(DEFAULT_SIZE[type][1], roomH + need.above, need.height) : num(raw.height, 'height', 1);
    const base = type === 'blockArrow' ? createBlockArrow(x, y, style, undefined, rng)
      : type === 'brace' ? createBrace(x, y, style, undefined, rng)
      : createElement(type, x, y, style, rng);
    return pinned(finishCreate({ ...base, width, height }, raw, ctx.measure));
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
    const tableFont = raw.labelFont === undefined ? themeFont(theme) ?? undefined : fontIn(raw.labelFont, 'labelFont');
    const el = createTable(num(raw.x, 'x'), num(raw.y, 'y'), rows, raw.header !== false, style, ctx.measure, tableFont, rng);
    const set: Record<string, unknown> = {};
    for (const k of ['labelSize', 'headerColumn', 'headerTextColor', 'rowMinHeights']) if (raw[k] !== undefined) set[k] = raw[k];
    return Object.keys(set).length ? update(el, set, ctx.measure) : el;
  }
  if (type === 'text') {
    const el = { ...createElement('text', num(raw.x, 'x'), num(raw.y, 'y'), style, rng), text: text(raw.text, 'text'), fontFamily: font };
    const set: Record<string, unknown> = {};
    if (raw.fontSize !== undefined) set.fontSize = raw.fontSize;
    if (raw.fontFamily !== undefined) set.fontFamily = raw.fontFamily;
    const done = Object.keys(set).length ? update(el, set, ctx.measure) : el;
    return done.type === 'text' ? { ...done, ...measureText(done, ctx.measure) } : done;
  }
  if (type === 'note') {
    const paper = roleStyle(theme, 'note');
    const note = createNote(num(raw.x, 'x'), num(raw.y, 'y'), { ...(paper.strokeColor ? { strokeColor: paper.strokeColor } : {}), ...(paper.backgroundColor ? { backgroundColor: paper.backgroundColor } : {}), ...styleFrom(raw.style, true, theme), fontFamily: typeof raw.fontFamily === 'string' ? raw.fontFamily : font }, ctx.now, rng);
    const width = raw.width === undefined ? note.width : num(raw.width, 'width', 20);
    const height = raw.height === undefined ? note.height : num(raw.height, 'height', 20);
    const fontSize = raw.fontSize === undefined ? note.fontSize : num(raw.fontSize, 'fontSize', 4, 400);
    return fitNote({ ...note, fontSize, width, height, minHeight: height, text: raw.text === undefined ? '' : text(raw.text, 'text') }, ctx.measure);
  }
  if (type === 'line' || type === 'arrow') {
    if (raw.points === undefined) throw new OpError(`a ${type} takes points:[[x, y], …] (2 to 100) — or from and to, the things it connects`);
    const pts = linePoints(raw);
    const [ox, oy] = pts[0];
    const el = createElement(type, ox, oy, style, rng);
    return finishCreate({ ...el, points: pts.map(([x, y]): Point => [x - ox, y - oy]) }, raw, ctx.measure);
  }
  if (type === 'freeshape') {
    // A free outline: a smooth closed curve through the points said, or a cloud round the things it contains.
    if ((raw.points === undefined) === !around) throw new OpError('a freeshape takes points (3 to 100 [x, y]: its outline runs smoothly through them) or contains (the things a cloud is drawn round), one of the two');
    return finishCreate(withOutline(createElement('freeshape', 0, 0, style, rng), around ? cloudAround(around) : outlineFrom(raw.points)), raw, ctx.measure);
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
    return pinned(createImageElement(got.fileId, num(raw.x, 'x'), num(raw.y, 'y'), w, h, ctx.rng));
  }
  throw new OpError(`type ${String(type)} cannot be made here (rectangle, diamond, ellipse, cylinder, cloud, person, document, hexagon, parallelogram, trapezoid, pill, triangle, blockArrow, brace, freeshape, text, note, line, arrow, image, effect, table)`);
}

/** A free outline as an operation writes it: 3 to 100 points [x, y] in the scene, the curve smooth through each. */
function outlineFrom(raw: unknown): Curve {
  if (!Array.isArray(raw) || raw.length < 3) throw new OpError('points must be 3 to 100 points [x, y] of the outline');
  const points = pointsFrom(raw);
  return { points, handles: smoothHandles(points, true) };
}

/** The box a cloud is drawn round: what it holds, with a line free above for its title when it has a top text. */
function cloudRoom(raw: Fields, members: readonly DrawElement[]): Box {
  const box = unionOuterBounds(members);
  if (!box) throw new OpError('contains: name the things the cloud is drawn round');
  const title = titleRoom(isFields(raw.labels) ? Object.keys(raw.labels) : [], typeof raw.labelSize === 'number' ? raw.labelSize : undefined);
  return { x: box.x, y: box.y - title, width: box.width, height: box.height + title };
}

/** An icon's long side when no size is given. */
const ICON_SIZE = 64;

/**
 * A frame's description: a rectangle or ellipse placed round `members` with FRAME_PADDING (and its title's
 * line above them when it has a top label), dashed with the gray container colours unless its style says else.
 */
function frameAround(raw: Fields, members: readonly DrawElement[], theme: Theme | null = null): Fields {
  if (raw.type !== 'rectangle' && raw.type !== 'ellipse') throw new OpError('contains: only a rectangle or an ellipse can be a frame (type "cloud": a cloud drawn round the things)');
  if (raw.x !== undefined || raw.y !== undefined || raw.width !== undefined || raw.height !== undefined) throw new OpError('contains: a frame takes its place and size from what it holds; leave out x, y, width and height');
  const boxes = members.map((el) => outerBounds(el));
  const left = Math.min(...boxes.map((b) => b.x)), top = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.width)), bottom = Math.max(...boxes.map((b) => b.y + b.height));
  const title = titleRoom(isFields(raw.labels) ? Object.keys(raw.labels) : [], typeof raw.labelSize === 'number' ? raw.labelSize : undefined);
  // Its style as written: an object's fields, or one word (which styleFrom reads, and refuses when it is no style).
  const given = raw.style === undefined ? {} : isFields(raw.style) ? raw.style : styleFrom(raw.style, true, theme);
  // A theme that says how frames look says it all; else the light gray dashed container.
  const style = theme?.roles.frame ? given : { preset: 'container', color: 'gray', strokeStyle: 'dashed', ...given };
  return {
    ...raw, style,
    x: left - FRAME_PADDING, y: top - FRAME_PADDING - title,
    width: right - left + 2 * FRAME_PADDING, height: bottom - top + 2 * FRAME_PADDING + title,
  };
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

/** A line's points as create writes them: in the scene — or, with x and y given and the first point [0, 0], from there. */
function linePoints(raw: Fields): Point[] {
  const pts = pointsFrom(raw.points);
  const from = typeof raw.x === 'number' && typeof raw.y === 'number' && pts[0][0] === 0 && pts[0][1] === 0 ? [raw.x, raw.y] : null;
  return from ? pts.map(([x, y]): Point => [x + from[0], y + from[1]]) : pts;
}

/** The element with one label set (a shape's position or a line's 'line'); left out, the slot is a shape's middle or the line's own. */
function setLabel(el: DrawElement, given: unknown, value: unknown): DrawElement {
  const slot = given === undefined ? (isLinear(el) ? 'line' : 'center') : given;
  const isSlot = (v: unknown): v is LabelSlot => v === 'line' || LABEL_POSITIONS.some((p) => p === v);
  if (!isSlot(slot)) throw new OpError(`slot must be one of ${LABEL_POSITIONS.join(', ')} or line`);
  if (slot === 'line' ? !isLinear(el) : !canHoldLabels(el)) throw new OpError(`${el.type} has no ${slot} text`);
  return withLabel(el, slot, text(value, 'text'));
}

/** Where an agent reads how a table is changed: said when a change of one is refused. */
const TABLE_HELP = ' — how a table is changed: guide({topic:"table"})';

/** What to write instead, for a field of set that is no field of this element but plainly means its text. */
function textHint(k: string, el: DrawElement): string {
  if (el.type === 'table') return ` (a table's texts: cells: [{row, col, text}])${TABLE_HELP}`;
  if (!/^(labels?|texts?)\b/.test(k)) return '';
  if (el.type === 'text' || el.type === 'note') return ' (its words: text: "…")';
  if (isLinear(el)) return ' (a line\'s text: label: "…")';
  return canHoldLabels(el) ? ' (a shape\'s text: labels: {"center": "…"})' : '';
}


/** The element with fields set: its place, size and angle, and the style rows its kind shows. */
function update(el: DrawElement, given: unknown, measure: MeasureFn, theme: Theme | null = null): DrawElement {
  if (!isFields(given)) throw new OpError('set must be an object');
  // (A font by any of its names, under the word this element has for it.)
  const raw = sizeFields(fontFields(given, el.type === 'text' || el.type === 'note'), el.type === 'text' || el.type === 'note');
  // style: {…} as create writes it is its fields written here (what stands beside it goes over it).
  const { style: styleRaw, role: roleBeside, ...beside } = raw;
  // A role of the theme — style: "accent", style: {role: "accent"}, or role beside the fields — is that role's
  // look, as far as the element has such fields (a line has no fill); a word for a line's dashes is its strokeStyle.
  const word = typeof styleRaw === 'string' ? styleRaw : isFields(styleRaw) && styleRaw.role !== undefined ? styleRaw.role : roleBeside;
  let fromRole: Record<string, unknown> = {};
  if (word !== undefined) {
    const role = roleNamed(word);
    if (role) fromRole = Object.fromEntries(Object.entries(roleStyle(theme, role)).filter(([k]) => (STYLE_SECTIONS[el.type] ?? []).some((p) => p === k)));
    else if (typeof styleRaw === 'string' && (word === 'solid' || word === 'dashed' || word === 'dotted')) fromRole = { strokeStyle: word };
    else throw new OpError(`${typeof styleRaw === 'string' ? 'style' : 'role'} must be a role of the theme (accent — to stress a thing —, box, frame, line, text, note)${typeof styleRaw === 'string' ? ', one of the words solid, dashed, dotted, or an object of the fields to set' : ''}`);
  }
  const { role: _role, ...styleFields } = isFields(styleRaw) ? styleRaw : {};
  if (styleRaw !== undefined && typeof styleRaw !== 'string' && !isFields(styleRaw)) throw new OpError('style must be an object of the fields to set (or write them in set itself)');
  for (const k of Object.keys(plainWords(styleFields, 'style.'))) if (!STYLE_FIELDS.some((f) => f === k) && !isDashWord(k) && k !== 'preset' && k !== 'color' && !(STYLE_SECTIONS[el.type] ?? []).some((p) => p === k)) throw new OpError(`style.${k}: not a style field (the fields: ${STYLE_FIELDS.join(', ')}; to stress a thing write style: "accent")`);
  const written = plainWords({ ...fromRole, ...plainWords(styleFields, 'style.'), ...plainWords(beside) });
  // dashed: true and the like are the line's strokeStyle (see dashOf).
  const fields = Object.fromEntries(Object.entries(written).map(([k, v]): [string, unknown] => (isDashWord(k) ? ['strokeStyle', dashOf(k, v)] : k === 'route' && isLinear(el) ? [k, routeOf(v)] : [k, v])));
  let out = el;
  // A Mermaid diagram's words first: laid out again for them, it has another width and height.
  if (out.type === 'mermaid' && (fields.labelSize !== undefined || fields.labelFont !== undefined || fields.fontFamily !== undefined)) {
    const { labelSize, fontFamily, labelFont = fontFamily, ...rest } = fields;
    const wanted = { ...(labelSize === undefined ? {} : { labelSize: num(labelSize, 'labelSize', 4, 400) }), ...(labelFont === undefined ? {} : { fontFamily: fontIn(labelFont, 'labelFont') }) };
    const sized = pickedMermaid(out, wanted), now = wordsShown(sized);
    if (now.labelSize !== (wanted.labelSize ?? now.labelSize) || now.fontFamily !== (wanted.fontFamily ?? now.fontFamily)) throw new OpError(`${labelSize === undefined ? 'labelFont' : 'labelSize'}: Mermaid could not be read, which lays the diagram out for it`);
    return update(sized, rest, measure, theme);
  }
  const hasPoints = isLinear(el) || el.type === 'freedraw' || el.type === 'freeshape' || el.type === 'highlight';
  for (const [k, v] of Object.entries(fields)) {
    if (out.type === 'table' && (k === 'cells' || k === 'header' || k === 'headerColumn' || k === 'headerTextColor' || k === 'columnWidths' || k === 'rowMinHeights' || k === 'rowHeights' || k === 'width' || k === 'height')) {
      try {
        out = setTableField(out, k, v, measure);
      } catch (e) {
        if (e instanceof OpError) throw new OpError(`${e.message}${TABLE_HELP}`);
        throw e;
      }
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
      out = { ...labelInMiddle(out), x: ox, y: oy, points: pts.map(([x, y]): Point => [x - ox, y - oy]), startBinding: null, endBinding: null, route: 'straight' };
    } else if (k === 'points' && out.type === 'freeshape' && out.form === 'curve') {
      // A free outline's points set again: the curve runs smoothly through the new ones.
      out = withOutline(out, outlineFrom(v));
    } else if (k === 'labelFont' && (canHoldLabels(out) || isLinear(out) || out.type === 'table')) {
      out = { ...out, labelFont: fontIn(v, 'labelFont') };
    } else if (out.type === 'mermaid' && (k === 'fillDensity' || k === 'fillAngle' || k === 'fillStyle')) {
      out = pickedMermaid(out, { [k]: k === 'fillStyle' ? fillStyleFrom(v) : v === null ? null : k === 'fillDensity' ? densityFrom(v) : angleFrom(v) });
    } else if ((k === 'fillDensity' || k === 'fillAngle') && hasFill(out.type)) {
      // A fill's density and direction: a value, or null for what they always were.
      const { [k]: _was, ...rest } = out;
      out = (v === null ? rest : { ...rest, [k]: k === 'fillDensity' ? densityFrom(v) : angleFrom(v) }) as typeof out;
    } else if (k === 'fillStyle' && hasFill(out.type)) {
      out = { ...out, fillStyle: fillStyleFrom(v) };
    } else if ((k === 'cornerRadius' || (k === 'rounded' && typeof v === 'number')) && hasCorners(out.type)) {
      out = withCorner(out, cornerFrom(v));
    } else if (k === 'rounded' && typeof v === 'boolean' && hasCorners(out.type)) {
      // Round as it always was, or sharp: a radius written before is gone.
      out = withCorner(out, { rounded: v, cornerRadius: undefined });
    } else if (k === 'direction' && out.type === 'rectangle' && out.shape === 'triangle') {
      // Where a triangle's point faces.
      const to = triangleDirection(v);
      if (!to) throw new OpError(`direction must be one of ${TRIANGLE_DIRECTIONS.join(', ')}`);
      out = withTriangleDirection(out, to);
    } else if ((STYLE_SECTIONS[el.type] ?? []).some((p) => p === k)) {
      const value = k === 'strokeColor' || k === 'backgroundColor' ? color(v, k) : k === 'fontFamily' ? fontIn(v, k) : v;
      if ((k === 'startArrowhead' || k === 'endArrowhead') && value !== null && !isArrowhead(value)) throw new OpError(`${k} must be arrow, triangle, dot or null`);
      if (k === 'arrowheadSize' && !isArrowheadSize(value)) throw new OpError('arrowheadSize must be small, medium or large');
      if (k === 'smooth' && typeof value !== 'boolean') throw new OpError('smooth must be true or false');
      // Through the panel's own rules (a route made straight keeps its ends, a form remade from the hand points).
      const styled = applyStyleTo(out, { [k]: value });
      // (smooth: false is the field left out.)
      if (JSON.stringify(field(styled, k)) !== JSON.stringify(value) && !(k === 'smooth' && value === false && field(styled, k) === undefined)) throw new OpError(`${k}: ${el.type} cannot take ${JSON.stringify(value)}`);
      out = styled;
    } else {
      throw new OpError(`${k}: not a field of ${el.type} that can be set${textHint(k, el)}`);
    }
  }
  // A Mermaid diagram keeps its proportions: the side not written follows, and of two the diagram fits in both.
  if (out.type === 'mermaid' && (fields.width !== undefined || fields.height !== undefined)) {
    const k = Math.min(...(['width', 'height'] as const).flatMap((side) => (fields[side] === undefined || !(el[side] > 0) ? [] : [out[side] / el[side]])));
    if (Number.isFinite(k)) out = { ...out, width: el.width * k, height: el.height * k };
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
  if ((op.row === undefined) === (op.col === undefined)) throw new OpError(`give exactly one of row or col${TABLE_HELP}`);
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
function binding(id: string, side: unknown, at: unknown, name: string, anchor?: unknown): Binding {
  if (anchor !== undefined) {
    if ((side !== undefined && side !== 'auto') || at !== undefined) throw new OpError(`${name}Anchor and ${name}Side / ${name}At cannot both be given: an anchor is a place of its own`);
    if (!Array.isArray(anchor) || anchor.length !== 2) throw new OpError(`${name}Anchor must be [x, y]: shares of the shape's width and height, each 0 to 1`);
    return { elementId: id, anchor: [num(anchor[0], `${name}Anchor[0]`, 0, 1), num(anchor[1], `${name}Anchor[1]`, 0, 1)] };
  }
  if (side === undefined || side === 'auto') {
    if (at !== undefined) throw new OpError(`${name}At needs ${name}Side`);
    return { elementId: id };
  }
  const s = SIDES.find((v) => v === side);
  if (!s) throw new OpError(`${name}Side must be top, right, bottom, left or auto`);
  return at === undefined ? { elementId: id, side: s } : { elementId: id, side: s, at: num(at, `${name}At`, 0, 1) };
}

/** What connect takes: a field it does not know is refused (dropped without a word, a line would not be what was asked for). */
/** The fields of update's set that say a line's ends: taken as a reconnect. */
const LINE_END_FIELDS = /^((from|to)(Side|At|Port|Row|Anchor)?|via|waypoints)$/;
const CONNECT_FIELDS = ['op', 'ref', 'key', 'from', 'to', 'kind', 'fromPort', 'toPort', 'fromSide', 'fromAt', 'toSide', 'toAt', 'fromAnchor', 'toAnchor', 'fromRow', 'toRow', 'route', 'via', 'waypoints', 'corners',
  'label', 'labelSide', 'labelSize', 'labelFont', 'style', 'startArrowhead', 'endArrowhead', 'arrowheadSize'];
/** Said after "no element X": the commonest reason is a ref of an earlier call. */
const NO_SUCH_NAME = ' (a ref names an element only in its own list of operations, unless it became its key: name elements by key, or by the id the call returned)';

/** A connection to the line or arrow `id` (a shared rail): at `at` of the way along it (0..1), or left out: at its nearest point. */
/**
 * An end on a bar (a rail drawn as a thin box) with no place said: straight across from the line's other end,
 * on the side that end is on — as an end drops onto a rail that is a line. Null when the shape is no bar.
 */
function barDrop(el: DrawElement, other: Point): Binding | null {
  if (!isBar(el) || el.angle) return null;
  const share = (v: number, from: number, size: number): number => Math.round(Math.min(1, Math.max(0, (v - from) / size)) * 10000) / 10000;
  return el.width >= el.height
    ? { elementId: el.id, side: other[1] < el.y + el.height / 2 ? 'top' : 'bottom', at: share(other[0], el.x, el.width) }
    : { elementId: el.id, side: other[0] < el.x + el.width / 2 ? 'left' : 'right', at: share(other[1], el.y, el.height) };
}

/** Where an end tied like this sits on its shape, near enough to aim the other end at: its port, anchor or side, else the middle. */
function aimOf(el: DrawElement, b: Binding | null | undefined): Point {
  if (!b || !isBindable(el)) return centerOf(el);
  if (b.port !== undefined) return portPoint(el, b.port, 0) ?? centerOf(el);
  if (b.anchor) return [el.x + b.anchor[0] * el.width, el.y + b.anchor[1] * el.height];
  const row = b.row === undefined ? null : rowShare(el, b.row);
  if (row !== null) return sidePoint(el, b.side === 'left' ? 'left' : 'right', row, 0);
  return b.side ? sidePoint(el, b.side, b.at ?? 0.5, 0) : centerOf(el);
}

function lineBinding(id: string, side: unknown, at: unknown, port: unknown, name: string, anchor?: unknown): Binding {
  if (anchor !== undefined) throw new OpError(`${name}Anchor: a line has no inside: ${name}At (0..1) says where along it the end sits`);
  if (side !== undefined && side !== 'auto') throw new OpError(`${name}Side: a line has no sides: ${name}At (0..1) says where along it the end sits (left out: at its nearest point)`);
  if (port !== undefined) throw new OpError(`${name}Port: a line has no ports: ${name}At (0..1) says where along it the end sits`);
  return at === undefined ? { elementId: id } : { elementId: id, at: num(at, `${name}At`, 0, 1) };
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

/**
 * A line placed by its points with its loose ends tied where they lie, as when a person draws it there: on a
 * shape's port, on a place of its outline (kept: the end stays where it was put), on another line (at that place
 * along it), or inside a small shape (to the shape as a whole). A line with both ends on one same shape divides
 * it and is left as it is.
 */
function tiedWhereItLies(line: LinearElement, els: readonly DrawElement[]): LinearElement {
  const tieAt = (p: Point): Binding | null => {
    const shape = bindableAt(els, p, BIND_TOLERANCE);
    const port = shape ? portAt(shape, p, BIND_TOLERANCE + PORT_DOT) : null;
    if (shape && port) return { elementId: shape.id, port: port.id };
    const place = shape ? placeOnOutline(shape, p, BIND_TOLERANCE) : null;
    if (shape && place) return { elementId: shape.id, ...place };
    const on = lineTargetAt(els, p, BIND_TOLERANCE / 2, line.id);
    if (on) return { elementId: on.id, at: shareOnLine(on, p) };
    return shape ? { elementId: shape.id } : null;
  };
  const [first, last] = endPoints(line);
  const start = line.startBinding ?? tieAt(first), end = line.endBinding ?? tieAt(last);
  if ((!start && !end) || (start && end && start.elementId === end.elementId)) return line;
  if (start === (line.startBinding ?? null) && end === (line.endBinding ?? null)) return line;
  return { ...line, startBinding: start, endBinding: end };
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
  // The clouds made in this list round things (a freeshape with `contains`): put round them again when they move.
  const clouds = new Map<string, { raw: Fields; held: string[]; room: Box }>();
  const refitClouds = (): void => {
    for (const [id, c] of clouds) {
      const cloud = lookup(id), members = c.held.map((m) => lookup(m)).filter((m): m is DrawElement => !!m);
      if (!cloud || cloud.type !== 'freeshape' || !members.length) { clouds.delete(id); continue; }
      const room = cloudRoom(c.raw, members);
      if (room.x === c.room.x && room.y === c.room.y && room.width === c.room.width && room.height === c.room.height) continue;
      c.room = room;
      const next = withOutline(cloud, cloudAround(room));
      els = els.map((el) => (el.id === id ? next : el));
    }
  };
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
    if (!lookup(id)) throw new OpError(`${name}: no element ${v}${NO_SUCH_NAME}`);
    return id;
  };
  /** The id a name stands for (a ref, an id, a key), or undefined when it names nothing. */
  const idNamed = (v: string): string | undefined => {
    const id = refs.get(v) ?? (lookup(v) ? v : keyed(v)?.id);
    return id !== undefined && lookup(id) ? id : undefined;
  };
  /**
   * An end as connect and reconnect name it: an element, with the port said beside it (`port`) or in the short
   * way "part.port" ("part:port") — read so only when the whole is no element's name and it can be read one way.
   */
  const endNamed = (v: unknown, port: unknown, name: 'from' | 'to'): { el: DrawElement; port?: string; row?: number } => {
    // The end written as one object: {id (or key, or ref), port}.
    if (isFields(v)) {
      const who = v.id ?? v.key ?? v.ref;
      if (typeof who !== 'string' || (port !== undefined && v.port !== undefined)) throw new OpError(`${name} must be an id (or {id, port}); a port is written once: "${name}Port"`);
      return endNamed(who, v.port ?? port, name);
    }
    if (typeof v !== 'string') throw new OpError(`${name} must be an id`);
    if (port !== undefined && typeof port !== 'string') throw new OpError(`${name}Port must be a port's name`);
    const id = idNamed(v);
    const whole = id === undefined ? undefined : lookup(id);
    if (whole) return { el: whole, ...(port === undefined ? {} : { port }) };
    const ways: { el: DrawElement; port?: string; row?: number }[] = [];
    for (let i = 1; i < v.length - 1; i++) {
      if (v[i] !== '.' && v[i] !== ':') continue;
      const left = idNamed(v.slice(0, i)), el = left === undefined ? undefined : lookup(left);
      if (el && canHoldPorts(el) && portsNamed(el.ports, v.slice(i + 1)).length) ways.push({ el, port: v.slice(i + 1) });
      // A table's row by the words of its first cell ("order.customer_id"), as a part's pin by its name.
      const row = el?.type === 'table' ? el.cells.findIndex((r) => (r[0]?.text ?? '').trim() === v.slice(i + 1).trim()) : -1;
      if (el && row >= 0) ways.push({ el, row });
    }
    if (!ways.length) throw new OpError(`${name}: no element ${v}${NO_SUCH_NAME}`);
    if (ways.length > 1) throw new OpError(`${name}: ${v} can be read more than one way: write ${name} and ${name}Port apart`);
    if (port !== undefined) throw new OpError(`${name}Port is said twice: in ${name} ("${v}") and as ${name}Port`);
    return ways[0];
  };
  /**
   * A connection to a row of the table `el`: the row by its number (0 the first) or the words of its first cell;
   * on the side written (left or right), else the side that faces `toward`.
   */
  const rowBinding = (el: DrawElement, said: unknown, side: unknown, at: unknown, name: 'from' | 'to', toward: Point): Binding => {
    if (el.type !== 'table') throw new OpError(`${name}Row: ${nameOf(el)} is a ${el.type}, not a table: only a table has rows`);
    if (at !== undefined) throw new OpError(`${name}Row and ${name}At cannot both be given: a row has its own place`);
    const firsts = el.cells.map((r) => (r[0]?.text ?? '').trim());
    const row = typeof said === 'number' ? said : typeof said === 'string' ? firsts.indexOf(said.trim()) : NaN;
    if (typeof said === 'string' && row < 0) throw new OpError(`${name}Row: ${nameOf(el)} has no row "${said}": its rows are ${firsts.map((t, i) => `${i} ${JSON.stringify(t)}`).join(', ')}`);
    if (!Number.isInteger(row) || row < 0 || row >= el.cells.length) throw new OpError(`${name}Row must be a row of ${nameOf(el)}: 0 to ${el.cells.length - 1}, or the words of its first cell`);
    if (side !== undefined && side !== 'auto' && side !== 'left' && side !== 'right') throw new OpError(`${name}Side: a row is tied by the table's left or right side`);
    return { elementId: el.id, side: side === 'left' || side === 'right' ? side : toward[0] < centerOf(el)[0] ? 'left' : 'right', row };
  };
  /**
   * A connection to the port `said` of `el`. A name several ports have (a part's GNDs) means the one of them with
   * no line yet that is nearest `toward`.
   */
  const portBinding = (el: DrawElement, said: string, side: unknown, at: unknown, name: 'from' | 'to', toward: Point): Binding => {
    if (side !== undefined || at !== undefined) throw new OpError(`${name}Port and ${name}Side / ${name}At cannot both be given: a port has its own side and place`);
    if (!isBindable(el) || !canHoldPorts(el) || !el.ports?.length) throw new OpError(`${name}Port: ${nameOf(el)} has no ports: give it some with ports: {"left": ["A", "B"], "right": ["C"]} (in create, or in update's set)`);
    const found = portsNamed(el.ports, said);
    if (!found.length) throw new OpError(`${name}Port: ${nameOf(el)} has no port "${said}": ${el.ports.map((p) => p.id).join(', ')}`);
    if (found.length === 1) return { elementId: el.id, port: found[0].id };
    const used = new Set<string>();
    for (const l of els) {
      if (!isLinear(l)) continue;
      for (const b of [l.startBinding, l.endBinding]) if (b?.elementId === el.id && b.port !== undefined) used.add(b.port);
    }
    const free = found.filter((p) => !used.has(p.id));
    const far = (p: Port): number => { const q = portPoint(el, p.id, 0); return q ? Math.hypot(q[0] - toward[0], q[1] - toward[1]) : Infinity; };
    const best = (free.length ? free : found).reduce((a, b) => (far(b) < far(a) ? b : a));
    return { elementId: el.id, port: best.id };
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
    const holder = typeof ref === 'string' ? keyed(ref) : undefined;
    if (holder) throw new OpError(`ref ${String(ref)} is already the name (key) of ${nameOf(holder)}: give the new element another name, or name that one in this operation`);
    if (typeof ref !== 'string' || !ref || refs.has(ref) || lookup(ref)) throw new OpError('ref must be a new name, not one already used nor an element\'s id or key');
    refs.set(ref, id);
  };
  /**
   * The lasting name a new element takes from its ref when it is given no key: the ref itself, when it can be a
   * key and no element is called so — the next call then names the element as this one did. (A ref that cannot
   * be a key names its element in this list only.)
   */
  const lasting = (ref: unknown): string | undefined => (typeof ref === 'string' && isKey(ref) && !ref.includes('>') && !keyed(ref) && !lookup(ref) ? ref : undefined);
  const made = () => { if (ids.length > MAX_IDS) throw new OpError(`at most ${MAX_IDS} new elements at once`); };
  // The drawing's theme: the one the caller kept with it, until an operation names another.
  const themes = ctx.themes ?? allThemes();
  let theme: Theme | null = ctx.theme ? themeNamed(themes, ctx.theme) : null;
  let themeSet: string | undefined;
  /** The paper's colour, once an operation gave one (the paper operation, or a theme with a paper of its own): the last one stands. */
  let paper: string | undefined;
  const setTheme = (name: unknown, restyle: unknown): void => {
    const found = themeNamed(themes, name);
    if (!found) throw new OpError(`theme: no theme ${typeof name === 'string' ? name : JSON.stringify(name)}: there are ${themes.map((t) => `${t.id} (${t.name})`).join(', ')}`);
    if (restyle !== undefined && typeof restyle !== 'boolean') throw new OpError('restyle must be true or false');
    theme = found;
    themeSet = found.id;
    // A theme that has a paper of its own brings it.
    if (found.background) paper = found.background;
    if (restyle === true) els = restyled(els, found);
  };
  /** A new element's texts in the theme's font, when it has texts and names no font of its own. */
  const fonted = <T extends DrawElement>(el: T, own: unknown): T => {
    const font = themeFont(theme);
    if (!font || own !== undefined) return el;
    if (canHoldLabels(el) ? !!el.labels : isLinear(el) ? !!el.label : false) return { ...el, labelFont: font };
    return el;
  };
  // The lines and arrows this list placed by their points (create, or update's points): at the end their loose
  // ends are tied where they lie (see tiedWhereItLies).
  const placed = new Set<string>();
  // The keys a diagram named (their ids go into the result's refs), and the direction it laid out in.
  const diagramKeys = new Set<string>();
  /** The shapes of a diagram released as it was seen: where they stand is Mermaid's doing, nothing to be mended. */
  const asSeen = new Set<string>();
  /** What Mermaid said of a text it drew: said first among the warnings. */
  const notes: string[] = [];
  let direction: FlowDirection | undefined;
  /** The kinds the drawing holds, once a kind operation changed them. */
  let kinds: KindRecord[] | undefined;
  /** A Mermaid diagram turned into boxes, lines and texts of its own (mermaidRelease.ts), where it stands in the order. */
  const releaseOne = (op: Fields): void => {
    const extra = Object.keys(op).find((k) => k !== 'op' && k !== 'key' && k !== 'release');
    if (op.release !== true || extra !== undefined) throw new OpError(`mermaid: release goes with key alone: {op:"mermaid", key, release:true}${extra === undefined ? '' : ` (not with ${extra})`}`);
    const el = typeof op.key === 'string' ? lookup(refs.get(op.key) ?? op.key) ?? keyed(op.key) : undefined;
    if (!el) throw new OpError(`mermaid: release: key must name a Mermaid diagram of the drawing${op.key === undefined ? '' : `: no element ${String(op.key)}`}`);
    if (el.type !== 'mermaid') throw new OpError(`mermaid: release: ${el.key ?? el.id} is ${aOf(shapeOf(el) ?? el.type)}, not a Mermaid diagram`);
    const held = kinds ?? [...(ctx.kinds ?? [])], others = els.filter((e) => e !== el);
    const done = releaseMermaid(el, {
      others, kinds: held, paper: paper ?? ctx.background ?? '#ffffff', measure: ctx.measure, rng: ctx.rng ?? Math.random,
      draw: (inner, style, font) => {
        const r = applyOps([], [inner], { measure: ctx.measure, now: ctx.now, style, font, ...(font === DEFAULT_FONT ? {} : { theme: 'words', themes: [{ id: 'words', name: 'words', font, roles: {} }] }), ...(ctx.rng ? { rng: ctx.rng } : {}) });
        return r.ok ? r : r.error;
      },
    });
    if (typeof done === 'string') throw new OpError(`mermaid: release: ${el.key ?? el.id} is left as it is: ${done}`);
    const tied = others.filter((e) => isLinear(e) && (e.startBinding?.elementId === el.id || e.endBinding?.elementId === el.id));
    // Lines from outside stay as they are seen; which of the shapes they meant is not guessed.
    els = unbindMissing(els.flatMap((e) => (e === el ? done.elements : [e])));
    for (const e of done.elements) {
      if (done.asSeen) asSeen.add(e.id);
      ids.push(e.id);
      if (e.key !== undefined) diagramKeys.add(e.key);
    }
    made();
    if (done.kind) kinds = [...held, done.kind].slice(-MAX_KINDS);
    if (done.direction && !(direction ?? ctx.direction)) direction = done.direction;
    const loose = tied.length ? [`${RELEASE_NOTES.lines}, tied to nothing (reconnect them): ${tied.slice(0, 5).map((e) => e.key ?? e.id).join(', ')}${tied.length > 5 ? ' …' : ''}`] : [];
    notes.push(...[...done.notes, ...loose].map((w) => `${RELEASED}${w}`));
  };
  /** One operation applied to `els`; a refusal is thrown. */
  const runOp = (given: Fields): void => {
      // What is to be changed, said another way: key for id (update, reconnect, label), keys / key / id for ids (delete, move, duplicate, reorder).
      let op = given;
      if (op.id === undefined && typeof op.key === 'string' && (op.op === 'update' || op.op === 'reconnect' || op.op === 'label')) { const { key: said, ...rest } = op; op = { ...rest, id: said }; }
      if (op.ids === undefined && (op.op === 'delete' || op.op === 'move' || op.op === 'duplicate' || op.op === 'reorder')) {
        const { keys, key: one, id, ...rest } = op;
        const said = Array.isArray(keys) ? keys : typeof one === 'string' ? [one] : typeof id === 'string' ? [id] : undefined;
        if (said) op = { ...rest, ids: said };
      }
      switch (op.op) {
        case 'create': {
          // A line or arrow written with from and to is a connect (its points between the ends, if any, are its via).
          if (isFields(op.element) && (op.element.type === 'line' || op.element.type === 'arrow') && op.element.from !== undefined && op.element.to !== undefined) {
            const { type, x: _x, y: _y, width: _w, height: _h, points, labels, ...rest } = op.element;
            const centre = isFields(labels) && typeof labels.center === 'string' ? labels.center : undefined;
            const between = rest.via === undefined && rest.waypoints === undefined && Array.isArray(points) && points.length > 2 ? linePoints(op.element).slice(1, -1) : undefined;
            runOp({ ...rest, op: 'connect', kind: type, ...(op.ref === undefined ? {} : { ref: op.ref }), ...(centre !== undefined && rest.label === undefined ? { label: centre } : {}), ...(between ? { via: between } : {}) });
            break;
          }
          // A frame (contains) is placed round its members and sent to the very back.
          const members = isFields(op.element) && op.element.contains !== undefined ? [...resolveAll(op.element.contains, 'contains')].map((id) => lookup(id)).filter((el): el is DrawElement => !!el) : null;
          // (type "cloud" with contains means the same as "freeshape" with it: a cloud drawn round the things.)
          const cloud = members && isFields(op.element) && (op.element.type === 'freeshape' || op.element.type === 'cloud') ? ({ ...op.element, type: 'freeshape' } as Fields) : null;
          // (A cloud's look where nothing says it: the light gray of a frame, its line whole.)
          const raw = cloud ? (theme?.roles.frame || cloud.style !== undefined ? cloud : { ...cloud, style: { preset: 'container', color: 'gray' } }) : members && isFields(op.element) ? frameAround(op.element, members, theme) : op.element;
          const key = isFields(op.element) && op.element.key !== undefined ? newKey(op.element.key, null) : lasting(op.ref);
          const fresh = fonted(create(raw, ctx, files, theme, !!members, cloud && members ? cloudRoom(cloud, members) : null), isFields(op.element) && fontGiven(op.element) ? true : undefined);
          const el = key === undefined ? fresh : { ...fresh, key };
          if (isLinear(el)) placed.add(el.id);
          named(op.ref, el.id);
          if (members && cloud) clouds.set(el.id, { raw: cloud, held: members.map((m) => m.id), room: cloudRoom(cloud, members) });
          if (members) framed.set(el.id, new Set(members.map((m) => m.id)));
          // A frame goes just below the lowest of what it holds (so a frame made inside another stays above it).
          const lowest = members ? Math.min(...members.map((m) => els.indexOf(m))) : -1;
          els = members ? [...els.slice(0, lowest), el, ...els.slice(lowest)] : [...els, el];
          ids.push(el.id);
          made();
          break;
        }
        case 'update': {
          // (Its element is named by id; one that says key or target instead means the same.)
          const id = resolve(op.id ?? op.key ?? op.target, 'id');
          // What to change is in set; written beside op instead (no set at all), it is taken as set.
          const { op: _o, id: _i, key: _k, target: _t, set: saidSet, ...beside } = op;
          const given: unknown = saidSet === undefined && Object.keys(beside).length ? beside : saidSet;
          if (!isFields(given)) throw new OpError('set must be an object');
          // Its key and its kind of shape are not fields of a kind of element: taken here, the rest by update.
          const { key, shape, ports, icon, contains, ...fields } = given;
          // A line's ends written in set (from, to, their sides and places, via) are a reconnect of that line: done after the rest.
          const ends: Record<string, unknown> = {}, rest: Record<string, unknown> = {};
          const target = lookup(id);
          for (const [k, v] of Object.entries(fields)) (target && isLinear(target) && LINE_END_FIELDS.test(k) ? ends : rest)[k] = v;
          const heldNow = contains === undefined ? null : [...resolveAll(contains, 'contains')].map((m) => lookup(m)).filter((m): m is DrawElement => !!m);
          if (rest.points !== undefined) placed.add(id);
          const keyTo = key === undefined || key === null ? key : newKey(key, id);
          if (shape !== undefined && !isShapeName(shape)) throw new OpError(`shape must be one of ${SHAPE_NAMES.join(', ')}`);
          els = els.map((el) => {
            if (el.id !== id) return el;
            // A triangle's direction written with the shape that makes it one: set once it is a triangle.
            const { direction: facing, ...others } = rest;
            const late = shape === 'triangle' && facing !== undefined && shapeOf(el) !== 'triangle';
            const now = late ? others : rest;
            let out = Object.keys(now).length ? update(el, now, ctx.measure, theme) : el;
            if (heldNow) {
              // A cloud put round these things again (after they moved, or round others).
              if (out.type !== 'freeshape' || !isCloud(out)) throw new OpError('contains: only a cloud drawn round things (a freeshape made with contains) is put round them again');
              out = withOutline(out, cloudAround(cloudRoom({ labels: out.labels ?? {}, labelSize: out.labelSize }, heldNow)));
            }
            if (isShapeName(shape) && shape !== shapeOf(out)) {
              if (out.type !== 'rectangle' && out.type !== 'ellipse' && out.type !== 'diamond') throw new OpError('shape: only a box shape can change its shape (a rectangle, an ellipse, a diamond, a cylinder…)');
              // An older shape is an element type of its own; the others are rectangles carrying the shape.
              const { shape: _was, direction: _facing, ...plain } = out;
              out = isBoxShape(shape) ? { ...plain, type: 'rectangle', shape } : { ...plain, type: shape };
            }
            if (late) out = update(out, { direction: facing }, ctx.measure, theme);
            if (keyTo === null) out = withoutKey(out);
            else if (keyTo !== undefined && keyTo !== out.key) out = { ...out, key: keyTo };
            return out;
          });
          if (Object.keys(ends).length) runOp({ ...ends, op: 'reconnect', id });
          if (icon !== undefined) {
            // Its picture anew. A picture: the new one where the old one stood — the same middle, the same long side,
            // its own proportions. A box that holds one (a diagram's node): the box's picture, as a diagram changes it.
            const el = lookup(id);
            if (el?.type === 'image') {
              if (!ctx.image) throw new OpError('icons are not available here');
              const got = ctx.image(text(icon, 'icon'));
              if (typeof got === 'string') throw new OpError(`icon: ${got}`);
              const long = Math.max(el.width, el.height), ratio = got.width / got.height;
              const width = ratio >= 1 ? long : long * ratio, height = width / ratio;
              files[got.fileId] = got.entry;
              els = els.map((e) => (e.id === id && e.type === 'image' ? { ...e, fileId: got.fileId, x: e.x + (e.width - width) / 2, y: e.y + (e.height - height) / 2, width, height } : e));
            } else if (el && el.key !== undefined && el.type === 'rectangle' && shapeOf(el) === 'rectangle') {
              runOp({ op: 'diagram', layout: 'keep', nodes: [{ key: el.key, icon }] });
            } else {
              throw new OpError(`icon: only a picture (an image) or a rectangle with a key takes a picture${el && el.key === undefined && el.type === 'rectangle' ? ': give the box a key first (set: {key: "name"})' : ''}`);
            }
          }
          if (ports !== undefined) {
            // Its connection points anew (null: none). A line on a port that is gone keeps its place as a side and a share of it.
            const el = lookup(id);
            if (!el || !canHoldPorts(el)) throw new OpError(`ports: a ${el?.type ?? 'thing'} ${NO_PORTS}`);
            els = withPortsSet(els, id, ports === null ? [] : portsFrom(ports));
          }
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
          // (A label's size written fontSize is its labelSize.)
          op = sizeFields(op, false);
          const unknown = Object.keys(op).find((k) => !CONNECT_FIELDS.includes(k));
          if (unknown !== undefined) throw new OpError(`${unknown}: not a field of connect (${CONNECT_FIELDS.filter((k) => k !== 'op' && k !== 'waypoints').join(', ')})`);
          const fromEnd = endNamed(op.from, op.fromPort, 'from'), toEnd = endNamed(op.to, op.toPort, 'to');
          const from = fromEnd.el, to = toEnd.el;
          if (from.id === to.id) throw new OpError('from and to must be two different shapes, not the same one itself');
          if (!(isBindable(from) || isLinear(from)) || !(isBindable(to) || isLinear(to))) throw new OpError('from and to must be shapes (or lines) a line can connect to');
          const kind = op.kind ?? 'arrow';
          if (kind !== 'arrow' && kind !== 'line') throw new OpError('kind must be arrow or line');
          const [a, b] = [centerOf(from), centerOf(to)];
          for (const end of ['from', 'to']) if (op[`${end}Anchor`] !== undefined && (end === 'from' ? fromEnd : toEnd).port !== undefined) throw new OpError(`${end}Anchor and ${end}Port cannot both be given`);
          // A row of a table: said as fromRow / toRow, or in the name ("order.customer_id").
          const fromRow = op.fromRow ?? fromEnd.row, toRow = op.toRow ?? toEnd.row;
          for (const [end, row, said] of [['from', fromRow, fromEnd], ['to', toRow, toEnd]] as const) if (row !== undefined && (said.port !== undefined || op[`${end}Anchor`] !== undefined)) throw new OpError(`${end}Row cannot go with ${end}Port or ${end}Anchor`);
          let startBinding = fromRow !== undefined ? rowBinding(from, fromRow, op.fromSide, op.fromAt, 'from', b) : isLinear(from) ? lineBinding(from.id, op.fromSide, op.fromAt, fromEnd.port, 'from', op.fromAnchor)
            : fromEnd.port === undefined ? binding(from.id, op.fromSide, op.fromAt, 'from', op.fromAnchor) : portBinding(from, fromEnd.port, op.fromSide, op.fromAt, 'from', b);
          const startAt = startBinding.port === undefined || !isBindable(from) ? null : portPoint(from, startBinding.port, 0);
          let endBinding = toRow !== undefined ? rowBinding(to, toRow, op.toSide, op.toAt, 'to', a) : isLinear(to) ? lineBinding(to.id, op.toSide, op.toAt, toEnd.port, 'to', op.toAnchor)
            : toEnd.port === undefined ? binding(to.id, op.toSide, op.toAt, 'to', op.toAnchor) : portBinding(to, toEnd.port, op.toSide, op.toAt, 'to', startAt ?? a);
          // An end on a bar with no place said drops straight onto it, across from the other end (its port, else its middle).
          const placed = (end: 'from' | 'to', port: unknown): boolean => port !== undefined || (end === 'from' ? fromRow : toRow) !== undefined || op[`${end}Side`] !== undefined || op[`${end}At`] !== undefined || op[`${end}Anchor`] !== undefined;
          if (!placed('to', toEnd.port)) endBinding = barDrop(to, aimOf(from, startBinding)) ?? endBinding;
          if (!placed('from', fromEnd.port)) startBinding = barDrop(from, aimOf(to, endBinding)) ?? startBinding;
          const line: LinearElement = {
            ...createElement(kind, a[0], a[1], { ...nextStyle(ctx.style), ...roleStyle(theme, 'line'), ...styleFrom(op.style, false, theme) }, ctx.rng),
            points: [[0, 0], [b[0] - a[0], b[1] - a[1]]],
            startBinding, endBinding,
          };
          const raw: Record<string, unknown> = {};
          for (const k of ['route', 'corners', 'label', 'labelSide', 'labelSize', 'labelFont', 'startArrowhead', 'endArrowhead', 'arrowheadSize']) if (op[k] !== undefined) raw[k] = op[k];
          // Its name: the key given, else its ref, else from>to as a diagram's edge is called — when both ends
          // have keys and nothing is called so (an end on a port or a row said by words: key.port).
          const endName = (end: { el: DrawElement; port?: string }, row: unknown): string | undefined => (end.el.key === undefined ? undefined : `${end.el.key}${end.port !== undefined ? `.${end.port}` : typeof row === 'string' ? `.${row.trim()}` : ''}`);
          const [fromName, toName] = [endName(fromEnd, op.fromRow), endName(toEnd, op.toRow)];
          const between = fromName === undefined || toName === undefined ? undefined : `${fromName}>${toName}`;
          const key = op.key !== undefined ? newKey(op.key, null) : lasting(op.ref) ?? (between !== undefined && isKey(between) && !keyed(between) && !lookup(between) && !refs.has(between) ? between : undefined);
          // via: the points the line is led through, in order — then it runs straight from point to point (its
          // turns where they are said), tied at both ends all the same.
          const through = op.via ?? op.waypoints;
          if (through !== undefined) {
            if (!Array.isArray(through) || !through.length || through.length > 98) throw new OpError('via must be 1 to 98 points [[x, y], …] the line is led through');
            const via = pointsFrom([a, ...through]).slice(1);
            line.points = [[0, 0], ...via.map(([x, y]): Point => [x - a[0], y - a[1]]), [b[0] - a[0], b[1] - a[1]]];
            // With route curve the line runs smoothly through them (the straight line's points kept: see withRoute).
            raw.route = op.route !== undefined && routeOf(op.route) === 'curve' ? 'curve' : 'straight';
          }
          // How the theme's lines run and how big their heads are, where the operation does not say.
          const look = lineLook(theme);
          if (raw.route === undefined && look.route) raw.route = look.route;
          if (raw.arrowheadSize === undefined && look.arrowheadSize) raw.arrowheadSize = look.arrowheadSize;
          const finished = fonted(finishCreate(line, raw, ctx.measure), op.labelFont);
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
          const [first, last] = endPoints(line);
          /** Where the line's other end is: on its shape as it is tied, else where it lies. */
          const aim = (other: Binding | null | undefined, lies: Point): Point => { const on = other ? lookup(other.elementId) : undefined; return on && isBindable(on) ? aimOf(on, other) : lies; };
          const again = (b: Binding | null | undefined, target: unknown, side: unknown, at: unknown, port: unknown, name: 'from' | 'to', anchor: unknown, rowSaid: unknown): Binding | null => {
            const said = target === undefined ? null : endNamed(target, port, name);
            const row = rowSaid ?? said?.row;
            const el = said ? said.el : b ? lookup(b.elementId) : undefined;
            const onPort = said ? said.port : typeof port === 'string' ? port : port === undefined ? undefined : (() => { throw new OpError(`${name}Port must be a port's name`); })();
            if (!el) {
              if (side !== undefined || at !== undefined || onPort !== undefined || anchor !== undefined || row !== undefined) throw new OpError(`${name}: this end is not connected; give ${name}`);
              return null;
            }
            if (row !== undefined) {
              if (onPort !== undefined || anchor !== undefined) throw new OpError(`${name}Row cannot go with ${name}Port or ${name}Anchor`);
              return rowBinding(el, row, side, at, name, aim(name === 'from' ? line.endBinding : line.startBinding, name === 'from' ? last : first));
            }
            // An end on a row told only another side: the same row, by that side.
            if (!said && b?.row !== undefined && at === undefined && onPort === undefined && anchor === undefined && (side === 'left' || side === 'right')) return { ...b, side };
            if (isLinear(el)) {
              // Onto another line (a rail): never itself, never a line that hangs on this one.
              if (el.id === line.id) throw new OpError(`${name}: a line cannot be tied to itself`);
              if (wouldLoop(els, line.id, el.id)) throw new OpError(`${name}: ${nameOf(el)} is tied to this line already: that would tie them in a ring`);
              if (!said && side === undefined && at === undefined && onPort === undefined && anchor === undefined) return b ?? null;
              return lineBinding(el.id, side, at !== undefined ? at : said ? undefined : b?.at, onPort, name, anchor);
            }
            if (!isBindable(el)) throw new OpError(`${name} must be a shape (or a line) a line can connect to`);
            if (onPort !== undefined && anchor !== undefined) throw new OpError(`${name}Anchor and ${name}Port cannot both be given`);
            if (onPort !== undefined) return portBinding(el, onPort, side, at, name, name === 'from' ? last : first);
            if (anchor !== undefined) return binding(el.id, side, at, name, anchor);
            // Nothing said of this end: as it is (on its port or anchor too).
            if (!said && side === undefined && at === undefined) return b ?? null;
            // Onto a bar with no place said: straight across from the line's other end.
            const drop = said && side === undefined && at === undefined ? barDrop(el, aim(name === 'from' ? line.endBinding : line.startBinding, name === 'from' ? last : first)) : null;
            if (drop) return drop;
            const keptSide = side === undefined ? b?.side : side;
            const keptAt = at !== undefined ? at : side === undefined ? b?.at : undefined;
            return binding(el.id, keptSide, keptAt, name);
          };
          const startBinding = again(line.startBinding, op.from, op.fromSide, op.fromAt, op.fromPort, 'from', op.fromAnchor, op.fromRow);
          const endBinding = again(line.endBinding, op.to, op.toSide, op.toAt, op.toPort, 'to', op.toAnchor, op.toRow);
          if (startBinding && endBinding && startBinding.elementId === endBinding.elementId) throw new OpError('from and to must be two different shapes');
          let next: LinearElement = { ...labelInMiddle(line), startBinding, endBinding };
          // via: the points the line is led through from here on (as connect takes them); none: straight from end to end again.
          const through = op.via ?? op.waypoints;
          if (through !== undefined) {
            if (!Array.isArray(through) || through.length > 98) throw new OpError('via must be up to 98 points [[x, y], …] the line is led through ([] for none)');
            const via = through.length ? pointsFrom([first, ...through]).slice(1) : [];
            // A curve stays one, smooth through the new points (none: worked out from its ends again); another line runs straight through them.
            const curve = next.route === 'curve';
            if (via.length && !curve && (next.route ?? 'straight') !== 'straight') { const made = update(next, { route: 'straight' }, ctx.measure); if (isLinear(made)) next = made; }
            const [ox, oy] = first;
            const points: Point[] = [[0, 0], ...via.map(([x, y]): Point => [x - ox, y - oy]), [last[0] - ox, last[1] - oy]];
            if (!curve) next = { ...next, x: ox, y: oy, points };
            else if (via.length) next = { ...next, x: ox, y: oy, points, handles: smoothHandles(points, false) };
            else next = unshaped(next);
          }
          els = els.map((el) => (el.id === line.id ? next : el));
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
        case 'mermaid': {
          // A Mermaid text kept as one element, drawn by Mermaid (mermaidEngine.ts, read beforehand by the caller).
          // A known key: that diagram's text anew, where it is and at its scale.
          if (op.release !== undefined) {
            releaseOne(op);
            break;
          }
          const extra = Object.keys(op).find((k) => !MERMAID_FIELDS.includes(k));
          if (extra !== undefined) throw new OpError(`mermaid: ${extra}: not a field of mermaid (${MERMAID_FIELDS.slice(1).join(', ')}); the direction is said in the text; what the text writes no colour for takes update's style`);
          if (typeof op.text !== 'string' || !op.text.trim()) throw new OpError(`mermaid: text must be the diagram as a Mermaid text (${MERMAID_HEADS})`);
          if (op.text.length > MAX_MERMAID_TEXT) throw new OpError(`mermaid: the text is at most ${MAX_MERMAID_TEXT} characters`);
          const code = mermaidCode(op.text);
          const there = typeof op.key === 'string' ? lookup(refs.get(op.key) ?? op.key) ?? keyed(op.key) : undefined;
          const drawn = renderMermaid(code, there?.type === 'mermaid' ? mermaidSet(there) : newWords(theme));
          if (!drawn.ok) throw new OpError(`mermaid: ${unreadable(drawn)}`);
          const shown = partsOrWhy(drawn);
          if (!shown.ok) throw new OpError(`mermaid: ${unreadable(shown)}`);
          if (!shown.parts.length) throw new OpError('mermaid: the text says nothing to draw');
          if (there && there.type !== 'mermaid') throw new OpError(`mermaid: key ${String(op.key)} is ${aOf(shapeOf(there) ?? there.type)}, not a Mermaid diagram: give the diagram another key`);
          const x = op.x === undefined ? undefined : num(op.x, 'x'), y = op.y === undefined ? undefined : num(op.y, 'y');
          const kept = code.replace(/^\s*\n|\s+$/g, '');
          let el: MermaidElement;
          if (there) {
            const anew = withMermaidCode(there, kept, drawn);
            el = { ...anew, x: x ?? anew.x, y: y ?? anew.y };
            if (same(there, el)) el = there;
            els = els.map((e) => (e.id === there.id ? el : e));
          } else {
            const key = op.key === undefined ? undefined : newKey(op.key, null);
            const beside = besidePlace(unionOuterBounds(els), { x: 0, y: 0, width: drawn.width, height: drawn.height });
            const fresh = createMermaidElement(kept, drawn, x ?? beside.dx, y ?? beside.dy, ctx.rng, newWords(theme));
            // In the theme's look, its lines and words in colours that are seen on the paper.
            el = { ...newMermaid(fresh, theme, (c) => inkOn(paper ?? ctx.background ?? '#ffffff', c)), ...(key === undefined ? {} : { key }) };
            els = [...els, el];
            ids.push(el.id);
            made();
          }
          if (el.key !== undefined) diagramKeys.add(el.key);
          let mended: string | null;
          try {
            mended = mendedWords(paintMermaid(shown.parts, el, paper ?? ctx.background ?? '#ffffff'));
          } catch (e) {
            throw new OpError(`mermaid: ${unreadable(faultOf(e))}`);
          }
          notes.push(...[...drawn.warnings, ...shown.warnings, ...(mended === null ? [] : [mended])].map((w) => `mermaid: ${w}`));
          break;
        }
        case 'diagram': {
          // Boxes, lines and frames said in one piece: diagram.ts turns them into the operations above and
          // hands them back here one by one. What comes out as it was before is the old object again.
          // A theme named on the diagram is the drawing's from here on (and, with restyle, laid on what is there).
          if (op.theme !== undefined) setTheme(op.theme, op.restyle);
          else if (op.restyle !== undefined) throw new OpError('restyle goes with theme: name the theme to lay on what is there');
          const { theme: _theme, restyle: _restyle, ...said } = op;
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
                  return styleFrom(raw, filled, theme);
                } catch (e) {
                  if (e instanceof OpError) throw new OpError(`${path}: ${e.message}`);
                  throw e;
                }
              },
            }, ctx.direction ?? null);
            for (const key of done.keys) diagramKeys.add(key);
            if (done.direction) direction = done.direction;
          } catch (e) {
            if (e instanceof DiagramError) throw new OpError(e.message);
            throw e;
          }
          els = updateBoundArrows(unbindMissing(els)).map((el) => {
            const was = old.get(el.id);
            return was && was !== el && same(was, el) ? was : el;
          });
          break;
        }
        case 'sequence':
        case 'er':
        case 'swimlane':
        case 'mindmap':
        case 'fishbone':
        case 'json':
        case 'wireframe':
        case 'manual': {
          // A diagram kind (kinds.ts): said in one piece, turned into the operations above and handed back here
          // one by one. A theme named on it is the drawing's from here on, as on a diagram.
          if (op.theme !== undefined) setTheme(op.theme, op.restyle);
          else if (op.restyle !== undefined) throw new OpError('restyle goes with theme: name the theme to lay on what is there');
          const { theme: _theme, restyle: _restyle, ...plain } = op;
          const old = new Map(els.map((el) => [el.id, el]));
          // A message put into a sequence already drawn: into it as it is now, with what was changed by hand.
          const into = op.op === 'sequence' && [op.actors, op.participants, op.messages].some((v) => Array.isArray(v) && v.some((m) => isFields(m) && (m.before !== undefined || m.after !== undefined)));
          const held = (kinds ?? [...(ctx.kinds ?? [])]).map((k) => (into && k.kind === 'sequence' && k.key === (op.key ?? 'sequence') ? { ...k, spec: heldKind(k, els).spec } : k));
          try {
            const done = applyKind(plain, {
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
              style: (raw, filled) => styleFrom(raw, filled, theme),
              measure: (words, size) => ctx.measure(words, size, themeFont(theme) ?? ctx.font),
              colors: theme?.colors ?? [],
              byHand: ctx.keep !== undefined,
            }, held);
            for (const key of done.keys) diagramKeys.add(key);
            kinds = [...held.filter((k) => k.key !== done.record.key), done.record].slice(-MAX_KINDS);
          } catch (e) {
            if (e instanceof KindError) throw new OpError(e.message);
            if (e instanceof OpError) throw new OpError(`${String(op.op)}: ${e.message}`);
            throw e;
          }
          els = updateBoundArrows(unbindMissing(els)).map((el) => {
            const was = old.get(el.id);
            return was && was !== el && same(was, el) ? was : el;
          });
          break;
        }
        case 'template': {
          // A template (templates.ts): a copy of its drawing put in — as the drawing itself when there is nothing
          // yet (its theme, paper and kinds with it), else beside what is there — and its slots written over.
          const extra = Object.keys(op).find((k) => !TEMPLATE_FIELDS.includes(k));
          if (extra !== undefined) throw new OpError(`${extra}: not a field of template (${TEMPLATE_FIELDS.slice(1).join(', ')})`);
          if (!ctx.template) throw new OpError('templates are not available here');
          const got = ctx.template(text(op.id ?? op.name, 'id'));
          if (typeof got === 'string') throw new OpError(got);
          if (op.prefix !== undefined && (!isKey(op.prefix) || op.prefix.includes('>'))) throw new OpError('prefix must be 1 to 64 characters with no space');
          const prefix = typeof op.prefix === 'string' ? op.prefix : null;
          const slotList = got.slots.length ? got.slots.map((s) => `${s.key}${s.hint ? ` (${s.hint})` : ''}`).join(', ') : 'none';
          if (op.fill !== undefined && !isFields(op.fill)) throw new OpError(`fill must be an object of the template's slots, each with its new text: {"key": "text"}; ${got.id}'s slots: ${slotList}`);
          const fill = isFields(op.fill) ? op.fill : {};
          for (const k of Object.keys(fill)) if (!got.slots.some((s) => s.key === k)) throw new OpError(`fill.${k}: ${got.id} has no slot ${k}; its slots: ${slotList} (anything else is changed after placing, by update)`);
          const empty = els.length === 0;
          const box = unionOuterBounds(got.elements);
          const beside = empty ? { dx: 0, dy: 0 } : besidePlace(unionOuterBounds(els), box);
          const dx = op.x === undefined ? beside.dx : num(op.x, 'x') - (box?.x ?? 0), dy = op.y === undefined ? beside.dy : num(op.y, 'y') - (box?.y ?? 0);
          let copies = templateCopy(got, { dx, dy, prefix, ...(ctx.rng ? { rng: ctx.rng } : {}), now: ctx.now });
          const lost = got.elements.find((el) => el.key !== undefined && prefixedKey(el.key, prefix) === null);
          if (lost) throw new OpError(`prefix: ${prefix ?? ''}.${lost.key ?? ''} is too long for a key: give a shorter prefix`);
          // The diagrams it was made with come along, each its own here (so that it can be given, or made, again).
          const heldNow = kinds ?? [...(ctx.kinds ?? [])];
          const brought = templateKinds(got.elements, livingKinds(got.elements, got.appState.kinds ?? []), prefix, els, livingKinds(els, heldNow));
          copies = copies.map((c, i) => { const key = brought.keys.get(got.elements[i].id); return key === undefined || key === c.key ? c : { ...c, key }; });
          const clash = copies.find((c) => c.key !== undefined && keyed(c.key));
          if (clash) throw new OpError(`the drawing already has an element called ${clash.key ?? ''}: to place ${got.id} beside it give a prefix ("prefix": "b" — its elements are then b.${got.elements.find((el) => el.key !== undefined)?.key ?? 'key'}…)`);
          // The look: a theme named here is laid on the copy; else the template's own theme comes with it when the drawing has none.
          const carried = op.theme !== undefined ? themeNamed(themes, op.theme) : empty || !theme ? themeNamed(themes, got.appState.theme) : null;
          if (op.theme !== undefined && !carried) throw new OpError(`theme: no theme ${typeof op.theme === 'string' ? op.theme : JSON.stringify(op.theme)}: there are ${themes.map((t) => `${t.id} (${t.name})`).join(', ')}`);
          if (carried && op.theme !== undefined) copies = restyled(copies, carried);
          if (carried && (empty || !theme)) {
            theme = carried;
            themeSet = carried.id;
          }
          if (empty) {
            const tone = carried && op.theme !== undefined && carried.background ? carried.background : got.appState.viewBackgroundColor;
            if (tone.toLowerCase() !== '#ffffff' || (ctx.background ?? '#ffffff').toLowerCase() !== '#ffffff') paper = tone;
          }
          if (brought.records.length) kinds = [...heldNow.filter((k) => !brought.records.some((b) => b.key === k.key)), ...brought.records].slice(-MAX_KINDS);
          els = [...els, ...copies];
          for (const c of copies) {
            if (c.type === 'image' && got.files[c.fileId]) files[c.fileId] = got.files[c.fileId];
            if (c.key !== undefined) diagramKeys.add(c.key);
          }
          ids.push(...copies.map((c) => c.id));
          made();
          // A slot of a template made with a kind is written into what the kind was told, and the kind given again:
          // the diagram is then laid out for the new words. Any other slot is the element's own words written over.
          // (As it stands in the template: what was changed there by hand is kept.)
          const carriedKinds = Object.keys(fill).length ? brought.records.map((k) => ({ ...k, spec: heldKind(k, els).spec })) : [];
          const respec = new Map<string, { kind: string; spec: Record<string, unknown> }>();
          for (const [k, v] of Object.entries(fill)) {
            const slot = got.slots.find((s) => s.key === k);
            if (typeof v === 'string') {
              const at = prefixedKey(k, prefix) ?? k;
              const rec = carriedKinds.find((c) => relabeled(respec.get(c.key)?.spec ?? c.spec, at, v, c.key) !== null);
              if (rec) {
                respec.set(rec.key, { kind: rec.kind, spec: relabeled(respec.get(rec.key)?.spec ?? rec.spec, at, v, rec.key) ?? rec.spec });
                continue;
              }
            }
            // The words go where the element has its words: a shape's one label wherever it stands (a band's title), else its middle.
            const target = keyed(prefixedKey(k, prefix) ?? k);
            const at = target && canHoldLabels(target) ? Object.entries(target.labels ?? {}).filter(([, t]) => !!t).map(([pos]) => pos) : [];
            const set = typeof v === 'string' ? (slot?.what === 'cells' ? null : slot?.what === 'icon' ? { icon: v } : at.length === 1 && at[0] !== 'center' ? { labels: { [at[0]]: v } } : { text: v })
              : isFields(v) && Object.keys(v).length && Object.keys(v).every((f) => f === 'label' || f === 'text' || f === 'cells' || f === 'icon') ? v : null;
            if (!set) throw new OpError(`fill.${k} must be ${slot?.what === 'cells' ? 'the table\'s cells: {"cells": [["a", "b"], ["c", "d"]]}' : slot?.what === 'icon' ? 'a picture: an id or a word from list_icons' : 'a text (or {"cells": [[…]]} for a table, {"icon": "…"} for a picture)'}`);
            try {
              runOp({ op: 'update', id: prefixedKey(k, prefix) ?? k, set });
            } catch (e) {
              if (e instanceof OpError) throw new OpError(`fill.${k}: ${e.message}`);
              throw e;
            }
          }
          for (const [key, r] of respec) runOp(tidied({ ...r.spec, op: r.kind, key }));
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
          const plain = remapGroupIds(moved, new Set([...whole].filter((g) => !chain.includes(g))), chain, () => randomId(ctx.rng));
          // A diagram copied whole is another diagram of its kind (kindCopies.ts).
          const heldNow = kinds ?? ctx.kinds ?? [], wholeKinds = kindsWithin(originals, els, heldNow);
          const done = wholeKinds.length ? copiedKinds(originals, plain, wholeKinds, els, heldNow) : null;
          if (done) kinds = done.kinds.slice(-MAX_KINDS);
          const copies = done?.copies ?? plain;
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
          // The ends on its rows follow their rows.
          if ('row' in at) els = [...shiftRows(els, el.id, at.row, op.op === 'tableInsert' ? 1 : -1)];
          break;
        }
        case 'theme': {
          // The drawing's theme from here on: what is made after takes its roles' styles where none is written.
          // restyle: laid on what is already there too.
          const extra = Object.keys(op).find((k) => k !== 'op' && k !== 'name' && k !== 'restyle');
          if (extra !== undefined) throw new OpError(`${extra}: not a field of theme (name, restyle)`);
          setTheme(op.name, op.restyle);
          break;
        }
        case 'paper': {
          // The drawing's paper colour: the caller keeps it with the drawing.
          const extra = Object.keys(op).find((k) => k !== 'op' && k !== 'color');
          if (extra !== undefined) throw new OpError(`${extra}: not a field of paper (color)`);
          const c = paperColor(op.color);
          if (!c) throw new OpError(`paper: color must be ${PAPER_COLORS.map((p) => p.id).join(', ')} or #rrggbb`);
          paper = c;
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
          throw new OpError(`op must be create, update, move, delete, duplicate, connect, reconnect, group, ungroup, align, distribute, space, layout, diagram, mermaid, sequence, er, swimlane, mindmap, fishbone, json, wireframe, manual, template, theme, paper, label, reorder, tableInsert or tableDelete, not ${String(op.op)}`);
      }
  };
  for (let index = 0; index < list.length; index++) {
    const op = list[index];
    try {
      if (!isFields(op)) throw new OpError('op must be an object with an op name');
      runOp(op);
      if (clouds.size) refitClouds();
    } catch (e) {
      if (e instanceof OpError) return { ok: false, error: e.message, index };
      throw e;
    }
  }
  if (placed.size) els = els.map((el) => (isLinear(el) && placed.has(el.id) ? tiedWhereItLies(el, els) : el));
  els = updateBoundArrows(unbindMissing(els));
  if (ctx.keep) els = ctx.keep(els);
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
  const judged = new Set(asSeen.size ? changed.filter((el) => !asSeen.has(el.id)) : changed);
  const said = notesFor(els, judged, ctx.measure, paper ?? ctx.background);
  // (Of a diagram taken apart as it was seen, only words that lie on each other.)
  if (asSeen.size) said.warnings.push(...notesFor(els, new Set(changed.filter((el) => asSeen.has(el.id))), ctx.measure, paper ?? ctx.background).warnings.filter((w) => w.startsWith('text over text')));
  // A drawing put together by hand that one of the kinds draws in one operation: said once, as a hint.
  const kindHint = kinds || ctx.kinds?.length ? null : kindFor(els, judged);
  if (kindHint) said.hints.push(kindHint);
  return { ok: true, elements: els, ids, refs: names, files, warnings: [...notes, ...capped(said.warnings)], hints: capped(said.hints), ...(direction ? { direction } : {}), ...(themeSet ? { theme: themeSet } : {}), ...(paper ? { paper } : {}), ...(kinds ? { kinds } : {}) };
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
  /** The radius of its round corners, when one is written (else worked out from its size). */
  cornerRadius?: number;
  /** Where a triangle's point faces, when not up. */
  direction?: string;
  /** Its fill when it is not solid, and the density (1–5) and direction (degrees) of the fill's lines when written. */
  fillStyle?: FillStyle;
  fillDensity?: number;
  fillAngle?: number;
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
  /** The points a line is led through between its ends (a curve shaped by them, or a straight line's turns). */
  via?: Point[];
  /** A freeshape whose outline is a curve: 'curve', and the points it runs through. */
  form?: string;
  points?: Point[];
  /** A pen stroke drawn なめらか (set it with smooth: true or false). */
  smooth?: boolean;
  startArrowhead?: string | null;
  endArrowhead?: string | null;
  arrowheadSize?: string;
  from?: string;
  fromSide?: string;
  fromAt?: number;
  /** The connection point of `from` the line starts on. */
  fromPort?: string;
  toPort?: string;
  /** The point of `from` (of `to`) an end is fixed on: shares of the shape's width and height. */
  fromAnchor?: Point;
  toAnchor?: Point;
  /** The row of the table `from` (`to`) an end is on (0 the first). */
  fromRow?: number;
  toRow?: number;
  /** The size and the font of a Mermaid diagram's words, when they are its own. */
  labelSize?: number;
  labelFont?: string;
  /** A shape's connection points by side: each its id, or {id, name?, at?} when its name or place is its own. */
  ports?: Partial<Record<Side, (string | { id: string; name?: string; at?: number })[]>>;
  to?: string;
  toSide?: string;
  toAt?: number;
}

const round = (v: number) => Math.round(v * 10) / 10;

/** The scene as an agent reads it: each element's id, kind, place, size, colours, texts and connections. */
export function describeScene(elements: readonly DrawElement[], revision: number): { revision: number; elements: SceneElement[] } {
  return {
    revision,
    elements: elements.map((given): SceneElement => {
      // (Of a Mermaid diagram, the look of its boxes.)
      const el = given.type === 'mermaid' ? shownMermaid(given) : given;
      const out: SceneElement = { id: el.id, type: shapeOf(el) ?? el.type, x: round(el.x), y: round(el.y), width: round(el.width), height: round(el.height), strokeColor: el.strokeColor, backgroundColor: el.backgroundColor };
      if (el.cornerRadius !== undefined) out.cornerRadius = el.cornerRadius;
      // How it is filled, when not solid (hatched, cross-hatched, pencil), with what is written of its lines.
      if ((hasFill(el.type) || el.type === 'mermaid') && el.backgroundColor !== 'transparent' && el.fillStyle !== 'solid') {
        out.fillStyle = el.fillStyle;
        if (el.fillDensity !== undefined) out.fillDensity = el.fillDensity;
        if (el.fillAngle !== undefined) out.fillAngle = el.fillAngle;
      }
      if (el.key !== undefined) out.key = el.key;
      if (el.angle) out.angle = round(el.angle * 1000) / 1000;
      if (el.groupIds?.length) out.groupIds = [...el.groupIds];
      if (el.type === 'text' || el.type === 'note') out.text = el.text;
      if (el.type === 'effect') out.kind = el.kind;
      if (el.type === 'mermaid') {
        if (el.kind) out.kind = el.kind;
        out.text = el.code;
        // (Left out: 14, as every one was until 0.9.10.)
        if (el.labelSize !== undefined) out.labelSize = el.labelSize;
        if (el.labelFont !== undefined) out.labelFont = el.labelFont;
      }
      if (el.type === 'rectangle' && el.direction) out.direction = el.direction;
      if (el.type === 'table') {
        out.rows = el.cells.length;
        out.columns = el.columnWidths.length;
        out.header = el.header;
        if (el.headerColumn) out.headerColumn = true;
        if (el.headerTextColor) out.headerTextColor = el.headerTextColor;
        out.texts = tableTexts(el);
      }
      if (el.type === 'freeshape' && el.form === 'curve') { out.form = el.form; out.points = el.points.map(([x, y]): Point => [round(el.x + x), round(el.y + y)]); }
      if (el.type === 'freedraw' && el.smooth) out.smooth = true;
      if (canHoldLabels(el) && el.labels) out.labels = { ...el.labels };
      if (canHoldPorts(el) && el.ports?.length) {
        const ports: NonNullable<SceneElement['ports']> = {};
        for (const p of el.ports) (ports[p.side] ??= []).push(p.name === undefined && p.at === undefined ? p.id : { id: p.id, ...(p.name === undefined ? {} : { name: p.name }), ...(p.at === undefined ? {} : { at: p.at }) });
        out.ports = ports;
      }
      if (isLinear(el)) {
        if (el.label) out.label = el.label;
        if (el.route !== 'straight') out.route = el.route;
        if (!isLaidOut(el) && el.points.length > 2) out.via = el.points.slice(1, -1).map(([x, y]): Point => [round(el.x + x), round(el.y + y)]);
        // Arrowheads where they differ from the kind's own (an arrow ends with ＜; a line has none).
        if (el.startArrowhead) out.startArrowhead = el.startArrowhead;
        const end = el.endArrowhead ?? null;
        if (end !== (el.type === 'arrow' ? 'arrow' : null)) out.endArrowhead = end;
        if (el.arrowheadSize && el.arrowheadSize !== 'medium') out.arrowheadSize = el.arrowheadSize;
        if (el.startBinding) {
          out.from = el.startBinding.elementId;
          if (el.startBinding.port !== undefined) out.fromPort = el.startBinding.port;
          if (el.startBinding.anchor) out.fromAnchor = [...el.startBinding.anchor];
          if (el.startBinding.row !== undefined) out.fromRow = el.startBinding.row;
          if (el.startBinding.side) out.fromSide = el.startBinding.side;
          if (el.startBinding.at !== undefined) out.fromAt = el.startBinding.at;
        }
        if (el.endBinding) {
          out.to = el.endBinding.elementId;
          if (el.endBinding.port !== undefined) out.toPort = el.endBinding.port;
          if (el.endBinding.anchor) out.toAnchor = [...el.endBinding.anchor];
          if (el.endBinding.row !== undefined) out.toRow = el.endBinding.row;
          if (el.endBinding.side) out.toSide = el.endBinding.side;
          if (el.endBinding.at !== undefined) out.toAt = el.endBinding.at;
        }
      }
      return out;
    }),
  };
}

