// Tables: rows of cells drawn with rough lines. Making one from texts, measuring its rows, the cell under a
// point, its column borders, rows and columns in and out, changing a range of cells, and reading pasted
// TSV / CSV. Pure, no DOM: measuring is passed in. Drawing is in render/table.ts, editing in editor/table.ts.
import { LINE_HEIGHT, newElement } from './elements.ts';
import type { MeasureFn, Rng } from './elements.ts';
import { DEFAULT_FONT, isFontId } from './fonts.ts';
import { centerOf, normalizeAngle, rotatePoint } from './rotate.ts';
import { wrapText } from './wrap.ts';
import { labelColor } from './labels.ts';
import { paletteStyle } from './palette.ts';
import type { PaletteMode } from './palette.ts';
import type { Box, DrawElement, ElementBase, ElementStyle, TableCell, TableElement, TextAlign } from './types.ts';

/** Space between a cell's sides and its text. */
export const TABLE_PAD_X = 10;
/** Space between a cell's top or bottom and its text. */
export const TABLE_PAD_Y = 6;
/** The space beside the texts of this table's cells. */
export const tablePadX = (el: Pick<TableElement, 'pxScale'>): number => TABLE_PAD_X * (el.pxScale ?? 1);
/** A column dragged narrower stops here. */
export const MIN_COLUMN = 24;
/** The narrowest a column of this table is made: of one released smaller, as much narrower; and a width as it is kept (whole px; of such a one finer, or its words would break). */
const columnAs = (el: Pick<TableElement, 'pxScale'>, width: number): number => { const k = Math.min(1, el.pxScale ?? 1); return Math.max(MIN_COLUMN * k, k < 1 ? Math.round(width * 100) / 100 : Math.round(width)); };
/** A new column is at least this wide, and no wider than NEW_COLUMN_MAX (longer text wraps). */
export const NEW_COLUMN_MIN = 64;
export const NEW_COLUMN_MAX = 280;
export const TABLE_FONT_SIZE = 16;
export const MAX_ROWS = 200;
export const MAX_COLUMNS = 30;
export const MAX_CELL_TEXT = 2000;

/** What the right-click menu does to a table's rows and columns. */
export type TableCommand = 'columnLeft' | 'columnRight' | 'deleteColumn' | 'rowAbove' | 'rowBelow' | 'deleteRow' | 'selectRow' | 'selectColumn';

/** A cell by its row and column, from 0. */
export type CellRef = { row: number; col: number };
/** Cells from (r0, c0) to (r1, c1), both included; r0 ≤ r1 and c0 ≤ c1. */
export type CellRange = { r0: number; c0: number; r1: number; c1: number };

const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);
const clampInt = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.floor(v)));

/** The range from one cell to another, in order. */
export function rangeOf(a: CellRef, b: CellRef): CellRange {
  return { r0: Math.min(a.row, b.row), c0: Math.min(a.col, b.col), r1: Math.max(a.row, b.row), c1: Math.max(a.col, b.col) };
}

export const tableFontSize = (el: Pick<TableElement, 'labelSize'>): number => el.labelSize ?? TABLE_FONT_SIZE;
export const tableFont = (el: Pick<TableElement, 'labelFont'>): string => el.labelFont ?? DEFAULT_FONT;
/** One line of text's height in the table. */
export const tableLineHeight = (el: Pick<TableElement, 'labelSize'>): number => tableFontSize(el) * LINE_HEIGHT;

/** Whether a cell is a header cell: in a header row or a header column. */
const isHead = (el: TableElement, row: number, col: number) => (el.header && row === 0) || (!!el.headerColumn && col === 0);

/** How a cell's text is drawn: the table's font and size, the cell's weight, slant and alignment (a header row is bold and centred). */
export function cellFont(el: TableElement, row: number, col: number): { size: number; family: string; bold: boolean; italic: boolean; align: TextAlign } {
  const cell = el.cells[row]?.[col];
  const head = isHead(el, row, col);
  return {
    size: tableFontSize(el),
    family: tableFont(el),
    bold: head || !!cell?.bold,
    italic: !!cell?.italic,
    align: cell?.align ?? (head ? 'center' : 'left'),
  };
}

/**
 * The wrapped lines already worked out, by what measured them: a text is measured again only when it, its
 * column's width, its size or its font is another. Tables are drawn at every frame and fitted at every change,
 * and wrapping a cell measures it many times over.
 */
let wrapped = new WeakMap<MeasureFn, Map<string, readonly string[]>>();
/** The most wrapped texts kept for one measure. */
const WRAPPED_MOST = 4000;

/** Forget the wrapped lines: what measures texts measures them differently now (a font has come). */
export function forgetCellLines(): void {
  wrapped = new WeakMap();
}

/** A text's lines wrapped to a column of `width`. The list is shared (see `wrapped`): never changed. */
function linesIn(text: string, width: number, size: number, family: string, pad: number, measure: MeasureFn): readonly string[] {
  // One line that holds nothing to wrap at: nothing to measure, nothing to keep.
  if (text === '') return NO_TEXT;
  let known = wrapped.get(measure);
  if (!known) {
    known = new Map();
    wrapped.set(measure, known);
  }
  const key = `${size}\n${family}\n${width}\n${pad}\n${text}`;
  let lines = known.get(key);
  if (!lines) {
    lines = Object.freeze(wrapText(text, Math.max(1, width - pad * 2), (line) => measure(line, size, family)));
    if (known.size >= WRAPPED_MOST) known.clear();
    known.set(key, lines);
  }
  return lines;
}
const NO_TEXT: readonly string[] = Object.freeze(['']);

/** A cell's text as it is drawn: wrapped to its column. */
export function cellLines(el: TableElement, row: number, col: number, measure: MeasureFn): readonly string[] {
  return linesIn(el.cells[row]?.[col]?.text ?? '', el.columnWidths[col] ?? NEW_COLUMN_MIN, tableFontSize(el), tableFont(el), tablePadX(el), measure);
}

/** The height a row's tallest cell needs (at least one line). */
function textHeight(el: TableElement, row: number, measure: MeasureFn): number {
  const lines = Math.max(1, ...el.columnWidths.map((_, col) => cellLines(el, row, col, measure).length));
  return lines * tableLineHeight(el) + TABLE_PAD_Y * 2 * (el.pxScale ?? 1);
}

/** A row's height: its least height, or what its text needs when that is more. */
function rowHeight(el: TableElement, row: number, measure: MeasureFn): number {
  return Math.max(el.rowMinHeights?.[row] ?? 0, textHeight(el, row, measure));
}

/** The least heights made one per row (missing ones 0); null when every one is 0 (the field is then left out). */
function minHeightsFor(list: readonly number[] | undefined, rows: number): number[] | null {
  if (!list) return null;
  const out = Array.from({ length: rows }, (_, i) => {
    const h = list[i];
    return typeof h === 'number' && Number.isFinite(h) && h > 0 ? Math.min(Math.round(h), 100000) : 0;
  });
  return out.some((h) => h > 0) ? out : null;
}

/** The table with its least heights `list` (one per row), the field left out when none is set. */
function withMinHeights(el: TableElement, list: readonly number[] | undefined): TableElement {
  const mins = minHeightsFor(list, el.cells.length);
  const { rowMinHeights: _old, ...rest } = el;
  return mins ? { ...rest, rowMinHeights: mins } : rest;
}

/** A column's width for its texts: the widest line plus the padding, from NEW_COLUMN_MIN to NEW_COLUMN_MAX. */
function fittedWidth(texts: readonly string[], size: number, family: string, measure: MeasureFn): number {
  const widest = Math.max(0, ...texts.flatMap((t) => t.split('\n')).map((line) => measure(line, size, family)));
  return Math.min(NEW_COLUMN_MAX, Math.max(NEW_COLUMN_MIN, Math.ceil(widest + TABLE_PAD_X * 2)));
}

/** The table with its row heights fitted to its text and its box to its columns and rows; the same object when nothing changes. */
export function fitTable(el: TableElement, measure: MeasureFn): TableElement {
  // Least heights kept one per row as rows come and go (see insertRow).
  if (el.rowMinHeights && (el.rowMinHeights.length !== el.cells.length || !minHeightsFor(el.rowMinHeights, el.cells.length))) el = withMinHeights(el, el.rowMinHeights);
  const rowHeights = el.cells.map((_, row) => rowHeight(el, row, measure));
  const width = sum(el.columnWidths), height = sum(rowHeights);
  const same = width === el.width && height === el.height && rowHeights.length === el.rowHeights.length && rowHeights.every((h, i) => h === el.rowHeights[i]);
  return same ? el : { ...el, rowHeights, width, height };
}

/** Texts made a rectangle within the limits: rows cut to MAX_ROWS, columns to MAX_COLUMNS, short rows padded, texts cut. */
function squared(texts: readonly (readonly string[])[]): string[][] {
  const rows = texts.slice(0, MAX_ROWS);
  const cols = Math.min(MAX_COLUMNS, Math.max(1, ...rows.map((r) => r.length)));
  const list = rows.length ? rows : [[]];
  return list.map((r) => Array.from({ length: cols }, (_, c) => (r[c] ?? '').slice(0, MAX_CELL_TEXT)));
}

/** A table of these texts, its columns fitted to them and its rows to their lines, its top-left at (x, y). */
export function createTable(
  x: number, y: number, texts: readonly (readonly string[])[], header: boolean, style: Partial<ElementStyle>, measure: MeasureFn, font?: string, rng: Rng = Math.random,
): TableElement {
  const grid = squared(texts);
  const family = font && isFontId(font) ? font : DEFAULT_FONT;
  const columnWidths = grid[0].map((_, c) => fittedWidth(grid.map((r) => r[c]), TABLE_FONT_SIZE, family, measure));
  const base: TableElement = {
    ...newElement('table', x, y, style, rng),
    columnWidths,
    rowHeights: grid.map(() => 0),
    cells: grid.map((r) => r.map((text) => ({ text }))),
    header,
    ...(family === DEFAULT_FONT ? {} : { labelFont: family }),
  };
  return fitTable(base, measure);
}

/** The point in the table's own (unturned) frame. */
function unturned(el: TableElement, x: number, y: number): [number, number] {
  const angle = normalizeAngle(el.angle);
  return angle ? rotatePoint([x, y], centerOf(el), -angle) : [x, y];
}

/** Where each column starts, from the table's left, and where the last ends. */
const edges = (sizes: readonly number[]): number[] => sizes.reduce<number[]>((acc, s) => [...acc, acc[acc.length - 1] + s], [0]);

/** The cell's box in scene coordinates, unturned. */
export function cellBox(el: TableElement, row: number, col: number): Box {
  const xs = edges(el.columnWidths), ys = edges(el.rowHeights);
  return { x: el.x + xs[col], y: el.y + ys[row], width: el.columnWidths[col] ?? 0, height: el.rowHeights[row] ?? 0 };
}

/** The box of a range of cells in scene coordinates, unturned. */
export function rangeBox(el: TableElement, r: CellRange): Box {
  const a = cellBox(el, r.r0, r.c0), b = cellBox(el, r.r1, r.c1);
  return { x: a.x, y: a.y, width: b.x + b.width - a.x, height: b.y + b.height - a.y };
}

/** The cell under a scene point, or null outside the table. */
export function cellAt(el: TableElement, x: number, y: number): CellRef | null {
  const [ux, uy] = unturned(el, x, y);
  const dx = ux - el.x, dy = uy - el.y;
  if (dx < 0 || dy < 0 || dx > el.width || dy > el.height) return null;
  const xs = edges(el.columnWidths), ys = edges(el.rowHeights);
  // The last edge at or before the point; the far border belongs to the last row or column.
  const last = (list: readonly number[], d: number, count: number) => Math.min(count - 1, list.filter((e) => e <= d).length - 1);
  return { row: Math.max(0, last(ys, dy, el.rowHeights.length)), col: Math.max(0, last(xs, dx, el.columnWidths.length)) };
}

/** The column whose right border is within `tolerance` of a scene point (inside the table's height), or null. */
export function columnBorderAt(el: TableElement, x: number, y: number, tolerance: number): number | null {
  const [ux, uy] = unturned(el, x, y);
  if (uy < el.y - tolerance || uy > el.y + el.height + tolerance) return null;
  const xs = edges(el.columnWidths).slice(1);
  let best: number | null = null, bestDist = tolerance;
  xs.forEach((e, i) => {
    const d = Math.abs(ux - (el.x + e));
    if (d <= bestDist) {
      best = i;
      bestDist = d;
    }
  });
  return best;
}

/** One column set to a width (at least MIN_COLUMN), the rows fitted again. */
export function setColumnWidth(el: TableElement, col: number, width: number, measure: MeasureFn): TableElement {
  if (col < 0 || col >= el.columnWidths.length) return el;
  const columnWidths = el.columnWidths.map((w, i) => (i === col ? columnAs(el, width) : w));
  return fitTable({ ...el, columnWidths }, measure);
}

/** Every column scaled by the same ratio so the table is about `width` wide (each at least MIN_COLUMN). */
export function scaleColumns(el: TableElement, width: number, measure: MeasureFn): TableElement {
  const total = sum(el.columnWidths) || 1;
  const k = Math.max(0, width) / total;
  return fitTable({ ...el, columnWidths: el.columnWidths.map((w) => columnAs(el, w * k)) }, measure);
}

const emptyCell = (): TableCell => ({ text: '' });

/** An empty row before row `at` (0 to the row count), following its text. */
export function insertRow(el: TableElement, at: number, measure: MeasureFn): TableElement {
  if (el.cells.length >= MAX_ROWS) return el;
  const i = clampInt(at, 0, el.cells.length);
  const cells = [...el.cells.slice(0, i), el.columnWidths.map(emptyCell), ...el.cells.slice(i)];
  const mins = el.rowMinHeights ? [...el.rowMinHeights.slice(0, i), 0, ...el.rowMinHeights.slice(i)] : undefined;
  return fitTable(withMinHeights({ ...el, cells, rowHeights: [...el.rowHeights.slice(0, i), 0, ...el.rowHeights.slice(i)] }, mins), measure);
}

/** Row `row` taken out, with its height; the last row stays (the same table back). */
export function deleteRow(el: TableElement, row: number, measure: MeasureFn): TableElement {
  if (el.cells.length <= 1 || row < 0 || row >= el.cells.length) return el;
  const mins = el.rowMinHeights?.filter((_, i) => i !== row);
  return fitTable(withMinHeights({ ...el, cells: el.cells.filter((_, i) => i !== row), rowHeights: el.rowHeights.filter((_, i) => i !== row) }, mins), measure);
}

/** One row set to a height; under what its text needs it follows its text. */
export function setRowHeight(el: TableElement, row: number, height: number, measure: MeasureFn): TableElement {
  if (row < 0 || row >= el.cells.length) return el;
  const want = textHeight(el, row, measure) < height ? Math.round(height) : 0;
  const mins = Array.from({ length: el.cells.length }, (_, i) => (i === row ? want : el.rowMinHeights?.[i] ?? 0));
  return fitTable(withMinHeights(el, mins), measure);
}

/**
 * Every column and row scaled by the same ratio so the table is about `width` × `height` (`height` 0 or less:
 * the columns only). Rows take their scaled heights as their least heights; the top-left stays.
 */
export function scaleTable(el: TableElement, width: number, height: number, measure: MeasureFn): TableElement {
  const wide = scaleColumns(el, width, measure);
  if (height <= 0) return wide;
  const k = Math.max(0, height) / (sum(el.rowHeights) || 1);
  return fitTable(withMinHeights(wide, el.rowHeights.map((h) => Math.max(1, Math.round(h * k)))), measure);
}

/** An empty column NEW_COLUMN_MIN wide before column `at` (0 to the column count). */
export function insertColumn(el: TableElement, at: number, measure: MeasureFn): TableElement {
  if (el.columnWidths.length >= MAX_COLUMNS) return el;
  const i = clampInt(at, 0, el.columnWidths.length);
  const cells = el.cells.map((r) => [...r.slice(0, i), emptyCell(), ...r.slice(i)]);
  return fitTable({ ...el, cells, columnWidths: [...el.columnWidths.slice(0, i), NEW_COLUMN_MIN, ...el.columnWidths.slice(i)] }, measure);
}

/** Column `col` taken out; the last column stays (the same table back). */
export function deleteColumn(el: TableElement, col: number, measure: MeasureFn): TableElement {
  if (el.columnWidths.length <= 1 || col < 0 || col >= el.columnWidths.length) return el;
  return fitTable({ ...el, cells: el.cells.map((r) => r.filter((_, i) => i !== col)), columnWidths: el.columnWidths.filter((_, i) => i !== col) }, measure);
}

/** A cell with a patch laid over it; a field set to undefined is taken off. */
function patched(cell: TableCell, patch: Partial<TableCell>): TableCell {
  const out: TableCell = { ...cell };
  if ('text' in patch) out.text = (patch.text ?? '').slice(0, MAX_CELL_TEXT);
  if ('fill' in patch) {
    if (patch.fill && patch.fill !== 'transparent') out.fill = patch.fill;
    else delete out.fill;
  }
  if ('align' in patch) {
    if (patch.align) out.align = patch.align;
    else delete out.align;
  }
  if ('bold' in patch) {
    if (patch.bold) out.bold = true;
    else delete out.bold;
  }
  if ('italic' in patch) {
    if (patch.italic) out.italic = true;
    else delete out.italic;
  }
  return out;
}

/** The cells of a range changed by a patch (or a function of each cell), the rows fitted again. */
export function updateCells(el: TableElement, range: CellRange, change: Partial<TableCell> | ((cell: TableCell) => TableCell), measure: MeasureFn): TableElement {
  const inside = (r: number, c: number) => r >= range.r0 && r <= range.r1 && c >= range.c0 && c <= range.c1;
  const cells = el.cells.map((row, r) => row.map((cell, c) => {
    if (!inside(r, c)) return cell;
    return typeof change === 'function' ? change(cell) : patched(cell, change);
  }));
  return fitTable({ ...el, cells }, measure);
}

/** Texts written from cell `at` on, the table growing (within the limits) to take them; new columns fitted. */
export function pasteTexts(el: TableElement, at: CellRef, texts: readonly (readonly string[])[], measure: MeasureFn): TableElement {
  const block = squared(texts);
  const rows = Math.min(MAX_ROWS, Math.max(el.cells.length, at.row + block.length));
  const cols = Math.min(MAX_COLUMNS, Math.max(el.columnWidths.length, at.col + block[0].length));
  const size = tableFontSize(el), family = tableFont(el);
  const cells = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => {
    const old = el.cells[r]?.[c] ?? emptyCell();
    const text = block[r - at.row]?.[c - at.col];
    return text === undefined ? old : patched(old, { text });
  }));
  const columnWidths = Array.from({ length: cols }, (_, c) => el.columnWidths[c] ?? fittedWidth(cells.map((r) => r[c].text), size, family, measure));
  return fitTable({ ...el, cells, columnWidths, rowHeights: cells.map(() => 0) }, measure);
}

/**
 * The data window's update: these texts and looks, the header as given; colours kept on the cells still there
 * (by row and column), kept columns keep their widths, new ones fitted to their text.
 */
export function withData(
  el: TableElement, texts: readonly (readonly string[])[], formats: readonly (readonly Pick<TableCell, 'align' | 'bold' | 'italic'>[])[], header: boolean, measure: MeasureFn,
): TableElement {
  const grid = squared(texts);
  const size = tableFontSize(el), family = tableFont(el);
  const cells = grid.map((row, r) => row.map((text, c) => {
    const f = formats[r]?.[c] ?? {};
    const fill = el.cells[r]?.[c]?.fill;
    return patched({ text: '', ...(fill ? { fill } : {}) }, { text, align: f.align, bold: f.bold, italic: f.italic });
  }));
  const columnWidths = grid[0].map((_, c) => el.columnWidths[c] ?? fittedWidth(grid.map((r) => r[c]), size, family, measure));
  return fitTable({ ...el, cells, columnWidths, rowHeights: cells.map(() => 0), header }, measure);
}

/** The table's texts, row by row. */
export function tableTexts(el: TableElement): string[][] {
  return el.cells.map((r) => r.map((c) => c.text));
}

/**
 * Pasted rows: split on `separator`, or on tabs when there are any, else on commas. A cell in double quotes may hold line
 * breaks, separators and doubled quotes (as Excel writes them). CRLF is a line break; a last empty line is
 * not a row. Short rows are padded with empty cells.
 */
export function parseDelimited(text: string, separator?: '\t' | ','): string[][] {
  const src = text.replace(/\r\n?/g, '\n');
  const delim = separator ?? (src.includes('\t') ? '\t' : ',');
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false, i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i += 2; continue; }
      if (ch === '"') { quoted = false; i++; continue; }
      field += ch;
      i++;
      continue;
    }
    if (ch === '"' && field === '') { quoted = true; i++; continue; }
    if (ch === delim) { row.push(field); field = ''; i++; continue; }
    if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
    field += ch;
    i++;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  const cols = Math.max(0, ...rows.map((r) => r.length));
  return rows.map((r) => Array.from({ length: cols }, (_, c) => r[c] ?? ''));
}

/** Rows that make a table: at least two rows or two columns. */
export function looksLikeTable(rows: readonly (readonly string[])[]): boolean {
  return rows.length >= 2 || (rows.length === 1 && rows[0].length >= 2);
}

/** Rows as TSV, as Excel reads it: a cell with a tab, line break or quote is quoted, its quotes doubled. */
export function toTsv(rows: readonly (readonly string[])[]): string {
  const cell = (t: string) => (/[\t\n"]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t);
  return rows.map((r) => r.map(cell).join('\t')).join('\n');
}

const ALIGNS: readonly TextAlign[] = ['left', 'center', 'right'];
const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** One cell read from a file: its text, and its colour and look when they are valid. */
function readCell(raw: unknown): TableCell {
  if (!isRec(raw)) return emptyCell();
  const cell: TableCell = { text: typeof raw.text === 'string' ? raw.text.slice(0, MAX_CELL_TEXT) : '' };
  if (typeof raw.fill === 'string' && raw.fill && raw.fill !== 'transparent' && raw.fill.length <= 64) cell.fill = raw.fill;
  const align = ALIGNS.find((a) => a === raw.align);
  if (align) cell.align = align;
  if (raw.bold === true) cell.bold = true;
  if (raw.italic === true) cell.italic = true;
  return cell;
}

/** Least row heights from a file: one per row, a bad one 0; nothing when none is set. */
function readMinHeights(v: unknown, rows: number): { rowMinHeights?: number[] } {
  const list: readonly unknown[] = Array.isArray(v) ? v : [];
  const mins = minHeightsFor(list.map((h) => (typeof h === 'number' ? h : 0)), rows);
  return mins ? { rowMinHeights: mins } : {};
}

const sizeOr = (v: unknown, fallback: number, min: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min ? Math.min(v, 100000) : fallback);

/**
 * A table read from a file, on the common fields already read (`base`): cells made a rectangle within the
 * limits, widths and heights mended (a bad width is NEW_COLUMN_MIN, a bad height one line); null without cells.
 * Heights are measured again by the editor once fonts are there.
 */
export function readTable(raw: Readonly<Record<string, unknown>>, base: ElementBase): TableElement | null {
  const rawCells: unknown = raw.cells;
  if (!Array.isArray(rawCells) || !rawCells.length) return null;
  const rowsIn: readonly unknown[] = rawCells.slice(0, MAX_ROWS);
  const rows = rowsIn.map((r): unknown[] => (Array.isArray(r) ? r : []));
  const cols = Math.min(MAX_COLUMNS, Math.max(1, ...rows.map((r) => r.length)));
  const cells = rows.map((r) => Array.from({ length: cols }, (_, c) => readCell(r[c])));
  const widthsIn: readonly unknown[] = Array.isArray(raw.columnWidths) ? raw.columnWidths : [];
  const heightsIn: readonly unknown[] = Array.isArray(raw.rowHeights) ? raw.rowHeights : [];
  const labelSize = typeof raw.labelSize === 'number' && Number.isFinite(raw.labelSize) && raw.labelSize > 0 && raw.labelSize <= 400 ? raw.labelSize : undefined;
  const oneLine = (labelSize ?? TABLE_FONT_SIZE) * LINE_HEIGHT + TABLE_PAD_Y * 2 * (base.pxScale ?? 1);
  const columnWidths = Array.from({ length: cols }, (_, c) => sizeOr(widthsIn[c], NEW_COLUMN_MIN, MIN_COLUMN * Math.min(1, base.pxScale ?? 1)));
  const rowHeights = cells.map((_, r) => sizeOr(heightsIn[r], oneLine, 1));
  return {
    ...base,
    type: 'table',
    width: sum(columnWidths),
    height: sum(rowHeights),
    columnWidths,
    rowHeights,
    cells,
    header: raw.header === true,
    // The font first: a table is made with it, and takes a size later (a file read and written again is the same).
    ...(isFontId(raw.labelFont) ? { labelFont: raw.labelFont } : {}),
    ...(labelSize === undefined ? {} : { labelSize }),
    ...(raw.headerColumn === true ? { headerColumn: true } : {}),
    ...(typeof raw.headerTextColor === 'string' && raw.headerTextColor && raw.headerTextColor.length <= 64 ? { headerTextColor: raw.headerTextColor } : {}),
    ...readMinHeights(raw.rowMinHeights, cells.length),
  };
}

/** Tables among these elements with their rows measured again; null when every one already fits. */
export function refitTables(elements: readonly DrawElement[], measure: MeasureFn): DrawElement[] | null {
  let changed = false;
  const out = elements.map((el) => {
    if (el.type !== 'table') return el;
    const fitted = fitTable(el, measure);
    if (fitted !== el) changed = true;
    return fitted;
  });
  return changed ? out : null;
}

/**
 * `after` (a resize of `before`) moved so the corner away from the resize stays where it was on screen, turned
 * or not: the top-left one, or the right side's when `fromLeft`, the bottom's when `fromTop`.
 */
export function keepCorner(before: TableElement, after: TableElement, fromLeft = false, fromTop = false): TableElement {
  const anchor = (t: TableElement): [number, number] => {
    const corner: [number, number] = [fromLeft ? t.x + t.width : t.x, fromTop ? t.y + t.height : t.y];
    const angle = normalizeAngle(t.angle);
    return angle ? rotatePoint(corner, centerOf(t), angle) : corner;
  };
  const [ax, ay] = anchor(before), [bx, by] = anchor(after);
  return ax === bx && ay === by ? after : { ...after, x: after.x + ax - bx, y: after.y + ay - by };
}

/**
 * A table resized by a frame handle to about `width` wide (and `height` high when more than 0): its columns
 * (and rows) scaled (see scaleTable). The corner away from the handle stays where it is on screen, turned or not.
 */
export function resizedTable(el: TableElement, width: number, fromLeft: boolean, measure: MeasureFn, height = 0, fromTop = false): TableElement {
  return keepCorner(el, scaleTable(el, width, height, measure), fromLeft, fromTop);
}

/** A scene point inside the table within `tolerance` of its outline (where a press moves the table, not a cell). */
export function nearTableEdge(el: TableElement, x: number, y: number, tolerance: number): boolean {
  const [ux, uy] = unturned(el, x, y);
  const dx = ux - el.x, dy = uy - el.y;
  if (dx < -tolerance || dy < -tolerance || dx > el.width + tolerance || dy > el.height + tolerance) return false;
  return dx <= tolerance || dy <= tolerance || el.width - dx <= tolerance || el.height - dy <= tolerance;
}

/** A background colour (none: transparent) given to the table with no cells chosen: its header cells, or its background without a header. */
export function tableBackground(el: TableElement, color: string, measure: MeasureFn): TableElement {
  const heads = headerRanges(el);
  if (!heads.length) return color === el.backgroundColor ? el : { ...el, backgroundColor: color };
  let out = el;
  for (const r of heads) out = updateCells(out, r, { fill: color === 'transparent' ? undefined : color }, measure);
  return out;
}

/** The colour the panel shows as a table's background: its first header cell's, else its own background. */
export function tableBackgroundShown(el: TableElement): string {
  return headerRanges(el).length ? el.cells[0]?.[0]?.fill ?? 'transparent' : el.backgroundColor;
}

/** A table's four colours, as the 表の色 window shows them. */
export interface TableColors {
  /** Every header cell's fill (the first one's read; transparent when none). */
  headerFill: string;
  /** The header cells' text. */
  headerText: string;
  /** The table's background, painted under the body. */
  bodyFill: string;
  /** The lines and the body's text. */
  bodyText: string;
}

export function tableColors(el: TableElement): TableColors {
  return {
    headerFill: headerRanges(el).length ? el.cells[0]?.[0]?.fill ?? 'transparent' : 'transparent',
    headerText: el.headerTextColor ?? labelColor(el),
    bodyFill: el.backgroundColor,
    bodyText: el.strokeColor,
  };
}

/**
 * The table with its four colours set. Only what differs from the table's own colours is written: its header cells
 * keep the colours they were given one by one unless the header background is picked, and the header text keeps
 * following the lines unless it is picked (with a header to show it).
 */
export function withTableColors(el: TableElement, colors: TableColors, measure: MeasureFn): TableElement {
  const was = tableColors(el);
  const { headerTextColor: _old, ...rest } = el;
  const pickedText = colors.headerText !== was.headerText && headerRanges(el).length > 0;
  const own = pickedText ? (colors.headerText === labelColor({ strokeColor: colors.bodyText }) ? undefined : colors.headerText) : el.headerTextColor;
  let out: TableElement = { ...rest, backgroundColor: colors.bodyFill, strokeColor: colors.bodyText, ...(own === undefined ? {} : { headerTextColor: own }) };
  if (colors.headerFill !== was.headerFill) {
    const fill = colors.headerFill === 'transparent' ? undefined : colors.headerFill;
    for (const r of headerRanges(el)) out = updateCells(out, r, { fill }, measure);
  }
  return out;
}

/** The table with the colours of its body cells (not its header's) taken off; the same table when none has one. */
export function clearBodyFills(el: TableElement): TableElement {
  if (!el.cells.some((row, r) => row.some((cell, c) => cell.fill && !isHead(el, r, c)))) return el;
  return {
    ...el,
    cells: el.cells.map((row, r) => row.map((cell, c) => (cell.fill && !isHead(el, r, c) ? patched(cell, { fill: undefined }) : cell))),
  };
}

/** Where the table's background is painted: below a header row and right of a header column; null when no body. */
export function bodyBox(el: TableElement): Box | null {
  const top = el.header ? el.rowHeights[0] ?? 0 : 0;
  const left = el.headerColumn ? el.columnWidths[0] ?? 0 : 0;
  const width = el.width - left, height = el.height - top;
  return width > 0.5 && height > 0.5 ? { x: el.x + left, y: el.y + top, width, height } : null;
}

/** A cell's text colour: the header text colour in a header cell, else the lines' (as a label's when they have none). */
export function cellTextColor(el: TableElement, row: number, col: number): string {
  if (el.headerTextColor && isHead(el, row, col)) return el.headerTextColor;
  return labelColor(el);
}

/** The table's header cells: its first row and / or first column (none without a header). */
export function headerRanges(el: TableElement): CellRange[] {
  const out: CellRange[] = [];
  if (el.header) out.push({ r0: 0, c0: 0, r1: 0, c1: el.columnWidths.length - 1 });
  if (el.headerColumn) out.push({ r0: 0, c0: 0, r1: el.cells.length - 1, c1: 0 });
  return out;
}

/**
 * A palette click on a table with no cells chosen: a background colour goes to its header cells (to the table's
 * background when it has no header), a line colour to its lines and text; a set (container, card…) does both and
 * makes the fill solid. Its other cells are left as they are. Null when the click means nothing.
 */
export function tableScheme(el: TableElement, mode: PaletteMode, hue: string, level: number, measure: MeasureFn): TableElement | null {
  const patch = paletteStyle(mode, hue, level, true);
  if (!patch.backgroundColor && !patch.strokeColor) return null;
  // A table keeps its lines (the pencil way has none): only a colour that can be seen goes to them.
  const line = patch.strokeColor && patch.strokeColor !== 'transparent' ? { strokeColor: patch.strokeColor } : {};
  let out: TableElement = { ...el, ...line, ...(patch.fillStyle ? { fillStyle: patch.fillStyle } : {}), ...(patch.fillDensity ? { fillDensity: patch.fillDensity } : {}) };
  const bg = patch.backgroundColor;
  if (bg) {
    const heads = headerRanges(el);
    if (heads.length) for (const r of heads) out = updateCells(out, r, { fill: bg }, measure);
    else out = { ...out, backgroundColor: bg };
  }
  return out;
}

/**
 * A palette click with cells chosen: a background colour (a set's background step) fills the cells; a line
 * colour (steps 4–5 of one colour) goes to the whole table's lines and text. Null when the click means nothing.
 */
export function cellsScheme(el: TableElement, range: CellRange, mode: PaletteMode, hue: string, level: number, measure: MeasureFn): TableElement | null {
  const patch = paletteStyle(mode, hue, level, true);
  if (patch.backgroundColor) return updateCells({ ...el, ...(patch.fillStyle ? { fillStyle: patch.fillStyle } : {}) }, range, { fill: patch.backgroundColor }, measure);
  return patch.strokeColor && patch.strokeColor !== 'transparent' ? { ...el, strokeColor: patch.strokeColor } : null;
}

/** The row and column tabs' depth and their gap from the table, in screen pixels. */
export const TAB_DEPTH = 16;
export const TAB_GAP = 4;
/** Near a corner of the table (screen pixels) no tab is hit: the frame's handles are there. */
const TAB_CORNER = 10;
/** How near (screen pixels) a tab's border must be to take it. */
const TAB_BORDER = 3;

/**
 * The tab under a scene point of a table shown at `zoom`: a column's (above the table, A, B, C…) or a row's (left
 * of it, 1, 2, 3…), and whether the point is on its far border (to drag that column's width or row's height).
 */
export function tabAt(el: TableElement, x: number, y: number, zoom: number): { kind: 'col' | 'row'; index: number; border: boolean } | null {
  const [ux, uy] = unturned(el, x, y);
  const px = (v: number) => v / zoom;
  const dx = ux - el.x, dy = uy - el.y;
  const near = (d: number, len: number) => d < px(TAB_CORNER) || len - d < px(TAB_CORNER);
  const pick = (d: number, sizes: readonly number[]) => {
    const ends = edges(sizes).slice(1);
    const border = ends.findIndex((e) => Math.abs(d - e) <= px(TAB_BORDER));
    if (border >= 0) return { index: border, border: true };
    const index = ends.findIndex((e) => d < e);
    return index >= 0 ? { index, border: false } : null;
  };
  const band = (d: number) => d <= -px(TAB_GAP) && d >= -px(TAB_GAP + TAB_DEPTH);
  if (band(dy) && dx >= 0 && dx <= el.width && !near(dx, el.width)) {
    const got = pick(dx, el.columnWidths);
    return got && { kind: 'col', ...got };
  }
  if (band(dx) && dy >= 0 && dy <= el.height && !near(dy, el.height)) {
    const got = pick(dy, el.rowHeights);
    return got && { kind: 'row', ...got };
  }
  return null;
}

/** The row whose lower border is within `tolerance` of a scene point (inside the table's width), or null. */
export function rowBorderAt(el: TableElement, x: number, y: number, tolerance: number): number | null {
  const [ux, uy] = unturned(el, x, y);
  if (ux < el.x - tolerance || ux > el.x + el.width + tolerance) return null;
  let best: number | null = null, bestDist = tolerance;
  edges(el.rowHeights).slice(1).forEach((e, i) => {
    const d = Math.abs(uy - (el.y + e));
    if (d <= bestDist) {
      best = i;
      bestDist = d;
    }
  });
  return best;
}
