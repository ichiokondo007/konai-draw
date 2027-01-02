// File format: { type: "konai-draw", version: 2, elements, appState, files }. Pure, no DOM.
// Version 1 had no `files`; it reads the same way. Fields added since (groups, keys, the diagram's direction)
// are optional, so the version stays 2 and a file without them reads as before.
import { readHandles } from './bezier.ts';
import { DEFAULT_STYLE, ELEMENT_TYPES, DEFAULT_FONT_SIZE, randomId, randomSeed } from './elements.ts';
import { clampZoom } from './view.ts';
import { isImageMime, pruneFiles } from './images.ts';
import { OLDER_FONT, isFontId } from './fonts.ts';
import { unbindMissing } from './bindings.ts';
import { NOTE_SIZE } from './wrap.ts';
import { readBlurStyle } from './blur.ts';
import { readBlockArrowShape } from './blockArrow.ts';
import { readBraceStyle } from './brace.ts';
import { SIDES, isLineRoute, readBend, readCorners } from './route.ts';
import { readLabelFields, readLineLabelFields } from './labels.ts';
import { highlightWidth } from './highlight.ts';
import { fillsField } from './fill.ts';
import { withoutClosingRepeats } from './freeshape.ts';
import { FREESHAPE_FORMS } from './freeshapeForm.ts';
import { readGroupIds } from './groups.ts';
import { isArrowhead, isArrowheadSize } from './arrowheads.ts';
import { isEffectKind } from './effects.ts';
import { isBoxShape, triangleDirection } from './shapes.ts';
import { readTable } from './table.ts';
import { readMermaid } from './mermaidElement.ts';
import { inkOn } from './warnings.ts';
import { isThemeId } from './theme.ts';
import { readKinds } from './kinds.ts';
import { readKeptTemplate } from './templates.ts';
import { MAX_PX_SCALE, hasCorners, hasFill, readCornerRadius, readFillAngle, readFillDensity } from './look.ts';
import { isPortId, readPorts } from './ports.ts';
import type { AppState, Binding, DrawElement, ElementType, FillStyle, Files, FlowDirection, Point, Roughness, StrokeStyle, TextAlign, LineRoute } from './types.ts';

export const FILE_TYPE = 'konai-draw';
export const FILE_VERSION = 2;
/** A key is at most this long. */
export const MAX_KEY = 64;
/**
 * A key (an element's lasting name): 1 to MAX_KEY characters, none of them a space or a control character.
 * (A line made by the diagram operation is named `from>to`; a box's key there may not hold `>`: see diagram.ts.)
 */
export function isKey(v: unknown): v is string {
  return typeof v === 'string' && v.length >= 1 && v.length <= MAX_KEY && !/[\s\u0000-\u001f\u007f]/.test(v);
}
/** The element without its key (a copy never carries one); the same object when it has none. */
export function withoutKey<T extends DrawElement>(el: T): T {
  if (el.key === undefined) return el;
  const copy: T = { ...el };
  delete copy.key;
  return copy;
}
const FLOW_DIRECTIONS: readonly FlowDirection[] = ['TB', 'LR', 'BT', 'RL'];

export const DEFAULT_APP_STATE: Readonly<AppState> = Object.freeze({ viewBackgroundColor: '#ffffff', zoom: 1, scrollX: 0, scrollY: 0 });

/** What `parse` gives back: the cleaned scene, or why the text is not one. */
export type ParseResult =
  | { ok: true; elements: DrawElement[]; appState: AppState; files: Files }
  | { ok: false; error: string };

const FILL_STYLES: readonly FillStyle[] = ['hachure', 'cross-hatch', 'solid', 'pencil'];
const STROKE_STYLES: readonly StrokeStyle[] = ['solid', 'dashed', 'dotted'];
const ROUGHNESS: readonly Roughness[] = [0, 1, 2];
const TEXT_ALIGNS: readonly TextAlign[] = ['left', 'center', 'right'];
const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string): string => (typeof v === 'string' && v ? v : fallback);

/** A non-null object (arrays too), whose fields can be read and checked one by one. */
export function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object';
}

/** `v` is one of `list`. */
function isOneOf<T>(list: readonly T[], v: unknown): v is T {
  const known: readonly unknown[] = list;
  return known.includes(v);
}

const isElementType = (v: unknown): v is ElementType => isOneOf(ELEMENT_TYPES, v);

/** A point with finite numbers for x and y (extra entries are ignored). */
function isPointLike(p: unknown): p is readonly [number, number, ...unknown[]] {
  if (!Array.isArray(p)) return false;
  const a: readonly unknown[] = p;
  return a.length >= 2 && Number.isFinite(a[0]) && Number.isFinite(a[1]) && typeof a[0] === 'number' && typeof a[1] === 'number';
}

/**
 * A binding: its `elementId`, and its side and place on it when they are valid (else the end is placed as
 * without them). Whether that shape exists is checked once all elements are read.
 */
function cleanBinding(v: unknown): Binding | null {
  if (!isRecord(v) || typeof v.elementId !== 'string') return null;
  // On a connection point of its shape: nothing else says where (whether the port exists is checked with the shape).
  if (isPortId(v.port)) return { elementId: v.elementId, port: v.port };
  // On one point of its shape: two shares of its box.
  const share = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1;
  if (Array.isArray(v.anchor)) {
    const a: readonly unknown[] = v.anchor;
    if (a.length === 2 && share(a[0]) && share(a[1])) return { elementId: v.elementId, anchor: [a[0], a[1]] };
    return { elementId: v.elementId };
  }
  const at = typeof v.at === 'number' && Number.isFinite(v.at) && v.at >= 0 && v.at <= 1 ? v.at : undefined;
  const side = SIDES.find((s) => s === v.side);
  // On a row of a table, by its left or right side (whether the table has that row is checked with the table).
  if (typeof v.row === 'number' && Number.isInteger(v.row) && v.row >= 0 && v.row < 100000 && (side === 'left' || side === 'right')) return { elementId: v.elementId, side, row: v.row };
  // No side: the end goes where its line meets the shape — or, tied to a line, to its place along it (`at`).
  if (!side) return at === undefined ? { elementId: v.elementId } : { elementId: v.elementId, at };
  return at === undefined ? { elementId: v.elementId, side } : { elementId: v.elementId, side, at };
}

/** `files` maps fileId to { mimeType, dataURL }; only the entries some image uses are written. */
export function serialize(elements: readonly DrawElement[], appState: Partial<AppState>, files: Files = {}): string {
  const { template, templateMemo, ...own } = appState;
  return JSON.stringify({
    type: FILE_TYPE,
    version: FILE_VERSION,
    elements,
    appState: { ...DEFAULT_APP_STATE, ...own },
    files: pruneFiles(files, elements),
    ...(template ? { template } : {}),
    ...(templateMemo ? { templateMemo } : {}),
  }, null, 2);
}

function cleanFiles(raw: unknown): Files {
  if (!isRecord(raw) || Array.isArray(raw)) return {};
  const files: Files = {};
  for (const [id, entry] of Object.entries(raw)) {
    if (!isRecord(entry)) continue;
    const { mimeType, dataURL } = entry;
    if (!isImageMime(mimeType) || typeof dataURL !== 'string') continue;
    // The data must be inline and of the type it claims.
    if (!dataURL.startsWith(`data:${mimeType};base64,`) && !dataURL.startsWith(`data:${mimeType},`)) continue;
    files[id] = { mimeType, dataURL };
  }
  return files;
}

/**
 * One element read from a file, its groups (when it has any) and then its key as its last fields. A key is kept
 * when it is a good one and no earlier element of the file has it (`seen`).
 */
function cleanElement(raw: unknown, seen: Set<string>): DrawElement | null {
  const body = cleanElementBody(raw);
  if (!body || !isRecord(raw)) return body;
  const groupIds = readGroupIds(raw.groupIds);
  const el = groupIds.length ? { ...body, groupIds } : body;
  if (!isKey(raw.key) || seen.has(raw.key)) return el;
  seen.add(raw.key);
  return { ...el, key: raw.key };
}

const HAS_FIXED_PX: readonly ElementType[] = ['rectangle', 'diamond', 'ellipse', 'freeshape', 'line', 'arrow', 'table'];
/** How many times as big the fixed px on it are (ElementBase.pxScale): of what has words, arrowheads or cells. */
const readPxScale = (type: ElementType, v: unknown): { pxScale?: number } => (typeof v === 'number' && v > 0 && v <= MAX_PX_SCALE && v !== 1 && HAS_FIXED_PX.includes(type) ? { pxScale: v } : {});

function cleanElementBody(raw: unknown): DrawElement | null {
  if (!isRecord(raw) || !isElementType(raw.type)) return null;
  const type = raw.type;
  // Without a place an element is left out — but a Mermaid diagram is its text, which is not lost for that: it goes to 0.
  const nowhere = type === 'mermaid' ? 0 : NaN;
  const x = num(raw.x, nowhere), y = num(raw.y, nowhere);
  if (Number.isNaN(x) || Number.isNaN(y)) return null;
  const seed = num(raw.seed, 0);
  const strokeWidth = num(raw.strokeWidth, 0);
  const opacity = num(raw.opacity, -1);
  const rounded = typeof raw.rounded === 'boolean' ? raw.rounded : DEFAULT_STYLE.rounded;
  const radius = rounded && hasCorners(type) ? readCornerRadius(raw.cornerRadius) : undefined;
  // A fill's density and direction: of what is filled, in a way that has lines.
  const lined = hasFill(type) && isOneOf(FILL_STYLES, raw.fillStyle) && raw.fillStyle !== 'solid';
  const density = lined ? readFillDensity(raw.fillDensity) : undefined, angle = lined ? readFillAngle(raw.fillAngle) : undefined;
  const el = {
    id: str(raw.id, randomId()),
    type,
    x,
    y,
    width: Math.abs(num(raw.width, 0)),
    height: Math.abs(num(raw.height, 0)),
    angle: num(raw.angle, 0),
    seed: seed > 0 ? Math.floor(seed) : randomSeed(),
    strokeColor: str(raw.strokeColor, DEFAULT_STYLE.strokeColor),
    backgroundColor: str(raw.backgroundColor, DEFAULT_STYLE.backgroundColor),
    fillStyle: isOneOf(FILL_STYLES, raw.fillStyle) ? raw.fillStyle : DEFAULT_STYLE.fillStyle,
    strokeWidth: strokeWidth > 0 ? Math.min(strokeWidth, 64) : DEFAULT_STYLE.strokeWidth,
    strokeStyle: isOneOf(STROKE_STYLES, raw.strokeStyle) ? raw.strokeStyle : DEFAULT_STYLE.strokeStyle,
    roughness: isOneOf(ROUGHNESS, raw.roughness) ? raw.roughness : DEFAULT_STYLE.roughness,
    rounded,
    // A radius only where there are round corners; left out, the corners are as they always were.
    ...(radius === undefined ? {} : { cornerRadius: radius }),
    ...(density === undefined ? {} : { fillDensity: density }),
    ...(angle === undefined ? {} : { fillAngle: angle }),
    opacity: opacity >= 0 && opacity <= 100 ? opacity : DEFAULT_STYLE.opacity,
    ...readPxScale(type, raw.pxScale),
  };
  if (type === 'freeshape') {
    // Closed by its type: an end repeating the start is dropped, and it needs three points to have an inside.
    const rawPoints = raw.points;
    if (!Array.isArray(rawPoints)) return null;
    const list: readonly unknown[] = rawPoints;
    const points = withoutClosingRepeats(list.filter(isPointLike).map((p): Point => [p[0], p[1]]));
    if (points.length < 3) return null;
    // Its form; one not by hand keeps the hand points to go back to (its own points when they are missing or bad).
    const form = isOneOf(FREESHAPE_FORMS, raw.form) ? raw.form : 'hand';
    const roundCorners = raw.roundCorners === true;
    if (form === 'hand') return { ...el, type, points, form, roundCorners, ...fillsField(raw), ...readLabelFields(raw) };
    // A curve: its points with their handles (bad or missing ones: all corners); it keeps no hand points.
    if (form === 'curve') {
      const handles = readHandles(raw.handles, points.length);
      return { ...el, type, points, form, roundCorners, ...(handles ? { handles } : {}), ...fillsField(raw), ...readLabelFields(raw) };
    }
    const rawHand: readonly unknown[] = Array.isArray(raw.handPoints) ? raw.handPoints : [];
    const hand = withoutClosingRepeats(rawHand.filter(isPointLike).map((p): Point => [p[0], p[1]]));
    return { ...el, type, points, form, roundCorners, handPoints: hand.length >= 3 ? hand : points.map((p): Point => [p[0], p[1]]), ...fillsField(raw), ...readLabelFields(raw) };
  }
  if (type === 'line' || type === 'arrow' || type === 'freedraw' || type === 'highlight') {
    const rawPoints = raw.points;
    if (!Array.isArray(rawPoints)) return null;
    const list: readonly unknown[] = rawPoints;
    const points = list.filter(isPointLike).map((p): Point => [p[0], p[1]]);
    if (points.length < 2) return null;
    if (type === 'freedraw') return { ...el, type, points, ...(raw.smooth === true ? { smooth: true } : {}), ...fillsField(raw) };
    // A width off the three becomes the nearest of them; a missing or damaged one the default.
    if (type === 'highlight') return { ...el, type, points, strokeWidth: highlightWidth(raw.strokeWidth) };
    // Its route, corners and turn; its arrowheads: an arrow ends with one unless it says none, a line has one
    // only where it says so.
    const route: LineRoute = isLineRoute(raw.route) ? raw.route : 'straight';
    const startArrowhead = isArrowhead(raw.startArrowhead) ? raw.startArrowhead : null;
    // A curve shaped by hand: its points' handles (see bezier.ts); on any other line, or damaged, they are dropped.
    const handles = route === 'curve' ? readHandles(raw.handles, points.length) : undefined;
    // In the order an element is made in (see createElement), so a file read and written again is the same.
    const ends = {
      startArrowhead,
      route,
      corners: readCorners(raw),
      bend: readBend(raw.bend),
      startBinding: cleanBinding(raw.startBinding), endBinding: cleanBinding(raw.endBinding),
      // Added after the rest when a size is picked (a new line takes the next line style last).
      ...(isArrowheadSize(raw.arrowheadSize) ? { arrowheadSize: raw.arrowheadSize } : {}),
      ...(handles ? { handles } : {}),
    };
    if (type === 'arrow') return { ...el, type, points, endArrowhead: raw.endArrowhead === null ? null : isArrowhead(raw.endArrowhead) ? raw.endArrowhead : 'arrow', ...ends, ...readLineLabelFields(raw) };
    return { ...el, type, points, endArrowhead: isArrowhead(raw.endArrowhead) ? raw.endArrowhead : null, ...ends, ...readLineLabelFields(raw) };
  }
  if (type === 'text') {
    if (typeof raw.text !== 'string' || raw.text.trim() === '') return null;
    const fontSize = num(raw.fontSize, 0);
    return {
      ...el,
      type,
      text: raw.text,
      fontSize: fontSize > 0 ? fontSize : DEFAULT_FONT_SIZE,
      textAlign: isOneOf(TEXT_ALIGNS, raw.textAlign) ? raw.textAlign : 'left',
      fontFamily: isFontId(raw.fontFamily) ? raw.fontFamily : OLDER_FONT,
    };
  }
  if (type === 'note') {
    // An unknown day stays unknown (0, no date shown) rather than becoming the time of reading.
    const createdAt = num(raw.createdAt, 0);
    const fontSize = num(raw.fontSize, 0);
    const minHeight = num(raw.minHeight, 0);
    const width = el.width > 0 ? el.width : NOTE_SIZE;
    const height = el.height > 0 ? el.height : NOTE_SIZE;
    return {
      ...el,
      type,
      width,
      height,
      fillStyle: 'solid',
      text: typeof raw.text === 'string' ? raw.text : '',
      fontSize: fontSize > 0 ? fontSize : DEFAULT_FONT_SIZE,
      fontFamily: isFontId(raw.fontFamily) ? raw.fontFamily : OLDER_FONT,
      createdAt: createdAt > 0 ? createdAt : 0,
      minHeight: minHeight > 0 ? minHeight : height,
    };
  }
  if (type === 'blur') {
    // Unknown ways and strengths become the defaults; a blur is never see-through.
    return { ...el, type, opacity: 100, ...readBlurStyle(raw) };
  }
  if (type === 'effect') {
    // An unknown kind is not one of ours: left out.
    return isEffectKind(raw.kind) ? { ...el, type, kind: raw.kind } : null;
  }
  if (type === 'table') {
    // Mended where it can be; without cells it is left out.
    return readTable(raw, { ...el, type });
  }
  if (type === 'mermaid') {
    // Its text is kept whatever it says; without one it is left out.
    return readMermaid(raw, { ...el, type });
  }
  if (type === 'brace') {
    // An unknown direction faces left.
    return { ...el, type, ...readBraceStyle(raw) };
  }
  if (type === 'blockArrow') {
    // Ratios out of range and a missing direction become the defaults.
    return { ...el, type, ...readBlockArrowShape(raw), ...fillsField(raw), ...readLabelFields(raw) };
  }
  if (type === 'image') {
    if (typeof raw.fileId !== 'string' || raw.fileId === '' || !(el.width > 0) || !(el.height > 0)) return null;
    return { ...el, type, fileId: raw.fileId, ...fillsField(raw), ...readLabelFields(raw), ...readPorts(raw) };
  }
  // A rectangle, diamond or ellipse. Fills on any other type are dropped. A rectangle may be drawn as another
  // shape (one of shapes.ts's); an unknown one, or one on an ellipse or diamond, is dropped: a plain shape.
  return { ...el, type, ...fillsField(raw), ...readLabelFields(raw), ...(type === 'rectangle' && isBoxShape(raw.shape) ? { shape: raw.shape } : {}),
    // A triangle's direction when it is not up; on anything else, or unknown, it is dropped.
    ...(type === 'rectangle' && raw.shape === 'triangle' && triangleDirection(raw.direction) && raw.direction !== 'up' ? { direction: triangleDirection(raw.direction) } : {}), ...readPorts(raw) };
}

export function parse(text: string): ParseResult {
  let data: unknown;
  try {
    // (An editor of Windows may put a byte order mark first: passed over.)
    data = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    return { ok: false, error: 'JSON として読めません' };
  }
  if (!isRecord(data) || Array.isArray(data)) return { ok: false, error: 'ファイルの形式が違います' };
  if (data.type !== FILE_TYPE) return { ok: false, error: 'konai-draw のファイルではありません' };
  const elements = data.elements;
  if (!Array.isArray(elements)) return { ok: false, error: '要素の一覧がありません' };
  const list: readonly unknown[] = elements;
  const raw: Record<string, unknown> = isRecord(data.appState) ? data.appState : {};
  const keys = new Set<string>();
  const paper = str(raw.viewBackgroundColor, DEFAULT_APP_STATE.viewBackgroundColor);
  // A Mermaid diagram's one colour is that of its words and lines: with none (0.9.10 put it so after a shape with no line) nothing of it is seen.
  const inked = (el: DrawElement | null): DrawElement | null => (el?.type === 'mermaid' && el.strokeColor === 'transparent' ? { ...el, strokeColor: inkOn(paper, el.strokeColor) } : el);
  const direction = FLOW_DIRECTIONS.find((d) => d === raw.diagramDirection);
  const template = readKeptTemplate(data.template), templateMemo = readKeptTemplate(data.templateMemo);
  return {
    ok: true,
    // Bindings to shapes missing from the file, or to things that cannot be bound, come loose.
    elements: unbindMissing(list.map((el) => inked(cleanElement(el, keys))).filter((el) => el !== null)),
    appState: {
      viewBackgroundColor: paper,
      zoom: clampZoom(num(raw.zoom, 1)),
      scrollX: num(raw.scrollX, 0),
      scrollY: num(raw.scrollY, 0),
      ...(direction ? { diagramDirection: direction } : {}),
      ...(isThemeId(raw.theme) ? { theme: raw.theme } : {}),
      ...(readKinds(raw.kinds).length ? { kinds: readKinds(raw.kinds) } : {}),
      ...(template ? { template } : {}),
      ...(templateMemo ? { templateMemo } : {}),
    },
    files: cleanFiles(data.files),
  };
}
