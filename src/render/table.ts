// Tables: their background and cell colours, their rough lines, and each cell's text. Drawn by render.ts.
import type { RoughCanvas } from 'roughjs/bin/canvas';
import type { Drawable, Options } from 'roughjs/bin/core';
import { cssFont } from '../core/fonts.ts';
import { TAB_DEPTH, TAB_GAP, bodyBox, cellBox, cellFont, cellLines, cellTextColor, rangeBox, tableLineHeight, tablePadX } from '../core/table.ts';
import type { CellRange, CellRef } from '../core/table.ts';
import { centerOf, normalizeAngle } from '../core/rotate.ts';
import { ACCENT } from './shared.ts';
import type { TableElement, View } from '../core/types.ts';
import { TracedPath, drawFillBitmap, fillOptions, roundedRectPath } from './shared.ts';
import type { PencilBitmaps } from './shared.ts';
import { cornerRadiusOf } from '../core/look.ts';
import { measureOn } from './text.ts';

/** A table's corner radius when its corners are round: smaller than a rectangle's. */
const tableRadius = (el: TableElement) => cornerRadiusOf(el);
/** The table's outline when its corners are round: what its colours are clipped to. */
export const tableOutlinePath = (el: TableElement): string => roundedRectPath(el.x, el.y, el.width, el.height, tableRadius(el));

/** An inner line's width: thinner than the outline, never under 1. */
export const innerWidth = (el: TableElement): number => Math.max(1, el.strokeWidth * 0.6);

/** Colours and lines, apart, so the colours can be clipped to round corners. */
export interface TableDrawables {
  fills: Drawable[];
  lines: Drawable[];
}

const fillCache = new WeakMap<TableElement, TableDrawables>();
const plainCache = new WeakMap<TableElement, TableDrawables>();

function build(rc: RoughCanvas, el: TableElement, plain: boolean): TableDrawables {
  const g = rc.generator;
  const line: Options = {
    roughness: el.roughness,
    // The fill tool's picture: solid and dark, so its lines close what they hold.
    stroke: plain && el.strokeColor === 'transparent' ? '#1e1e1e' : el.strokeColor,
    strokeWidth: el.strokeWidth,
    preserveVertices: true,
  };
  if (!plain && el.strokeStyle === 'dashed') line.strokeLineDash = [8, 8];
  if (!plain && el.strokeStyle === 'dotted') line.strokeLineDash = [1.5, 6];
  // A fill of the table's kind in a colour: one pass, or a pencil's layers (see fillOptions).
  const fillOf = (b: { x: number; y: number; width: number; height: number }, color: string, seed: number): Drawable[] =>
    fillOptions({ ...el, width: b.width, height: b.height }, color, seed).map((o) => g.rectangle(b.x, b.y, b.width, b.height, { ...o, preserveVertices: undefined }));
  const { x, y, width: w, height: h } = el;
  const fills: Drawable[] = [];
  if (!plain) {
    // Under the body only: the header cells' own colours are not edged with it.
    const body = bodyBox(el);
    if (body && el.backgroundColor && el.backgroundColor !== 'transparent') fills.push(...fillOf(body, el.backgroundColor, el.seed));
    el.cells.forEach((row, r) => row.forEach((cell, c) => {
      if (!cell.fill) return;
      const b = cellBox(el, r, c);
      fills.push(...fillOf(b, cell.fill, el.seed + 7 * r + 13 * c + 1));
    }));
  }
  const lines: Drawable[] = [];
  const inner = { ...line, strokeWidth: innerWidth(el) };
  let seed = el.seed + 1000;
  let cx = x;
  for (let c = 0; c < el.columnWidths.length - 1; c++) {
    cx += el.columnWidths[c];
    // The line right of a header column is as thick as the outline.
    lines.push(g.line(cx, y, cx, y + h, { ...(el.headerColumn && c === 0 ? line : inner), seed: seed++ }));
  }
  let cy = y;
  for (let r = 0; r < el.rowHeights.length - 1; r++) {
    cy += el.rowHeights[r];
    // The line under a header row is as thick as the outline.
    lines.push(g.line(x, cy, x + w, cy, { ...(el.header && r === 0 ? line : inner), seed: seed++ }));
  }
  const outer = { ...line, seed: el.seed };
  lines.push(tableRadius(el) > 0 ? g.path(tableOutlinePath(el), outer) : g.rectangle(x, y, w, h, outer));
  return { fills, lines };
}

/** Each cell's text, wrapped to its column, in the middle of its row's height; `hide` is left blank (being typed). */
function drawCellTexts(ctx: CanvasRenderingContext2D, el: TableElement, hide: CellRef | null) {
  const measure = measureOn(ctx);
  const lineHeight = tableLineHeight(el);
  ctx.textBaseline = 'middle';
  el.cells.forEach((row, r) => row.forEach((cell, c) => {
    if (!cell.text || (hide && hide.row === r && hide.col === c)) return;
    const lines = cellLines(el, r, c, measure);
    const f = cellFont(el, r, c);
    const b = cellBox(el, r, c);
    ctx.font = `${f.italic ? 'italic ' : ''}${f.bold ? 'bold ' : ''}${cssFont(f.size, f.family)}`;
    ctx.textAlign = f.align;
    ctx.fillStyle = cellTextColor(el, r, c);
    const tx = f.align === 'left' ? b.x + tablePadX(el) : f.align === 'right' ? b.x + b.width - tablePadX(el) : b.x + b.width / 2;
    const top = b.y + b.height / 2 - (lines.length * lineHeight) / 2;
    lines.forEach((text, i) => ctx.fillText(text, tx, top + i * lineHeight + lineHeight / 2));
  }));
}

/**
 * A table: its colours (clipped to its round corners), its lines, then its texts. The fill tool's picture
 * (`plain`) has its lines only. `bitmaps`: where pencil colours are kept as bitmaps (see fillBitmaps.ts).
 */
export function drawTable(ctx: CanvasRenderingContext2D, rc: RoughCanvas, el: TableElement, plain: boolean, hideCell: CellRef | null = null, bitmaps?: PencilBitmaps) {
  if (el.width < 1 || el.height < 1) return;
  const store = plain ? plainCache : fillCache;
  let d = store.get(el);
  if (!d) {
    d = build(rc, el, plain);
    store.set(el, d);
  }
  if (d.fills.length) {
    const corners = tableRadius(el) > 0 ? (c: CanvasRenderingContext2D) => c.clip(new TracedPath(tableOutlinePath(el))) : undefined;
    if (!(el.fillStyle === 'pencil' && drawFillBitmap(bitmaps, ctx, el, d.fills, corners))) {
      ctx.save();
      corners?.(ctx);
      for (const f of d.fills) rc.draw(f);
      ctx.restore();
    }
  }
  for (const l of d.lines) rc.draw(l);
  if (!plain) {
    ctx.save();
    drawCellTexts(ctx, el, hideCell);
    ctx.restore();
  }
}

/** The chosen cells of a table: a thick accent frame round them, turned with the table, the same on screen at any zoom. */
export function drawCellRange(ctx: CanvasRenderingContext2D, el: TableElement, range: CellRange, view: View, dpr: number) {
  const b = rangeBox(el, range);
  const zoom = view.zoom;
  ctx.save();
  const scale = zoom * dpr;
  ctx.setTransform(scale, 0, 0, scale, view.scrollX * scale, view.scrollY * scale);
  const angle = normalizeAngle(el.angle);
  if (angle) {
    const [cx, cy] = centerOf(el);
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.translate(-cx, -cy);
  }
  ctx.fillStyle = 'rgba(15, 118, 110, 0.08)';
  ctx.fillRect(b.x, b.y, b.width, b.height);
  ctx.strokeStyle = ACCENT;
  ctx.lineWidth = 2.5 / zoom;
  ctx.strokeRect(b.x, b.y, b.width, b.height);
  ctx.restore();
}

/** A column's tab name, as a spreadsheet's: A … Z, AA, AB … */
export function columnName(i: number): string {
  let n = i + 1, name = '';
  while (n > 0) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

/**
 * The lone selected table's tabs: A, B, C… above its columns and 1, 2, 3… left of its rows, the same size on
 * screen at any zoom, turned with the table; the tabs of the chosen cells' columns and rows lit.
 */
export function drawTableTabs(ctx: CanvasRenderingContext2D, el: TableElement, chosen: CellRange | null, view: View, dpr: number) {
  const zoom = view.zoom;
  const scale = zoom * dpr;
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, view.scrollX * scale, view.scrollY * scale);
  const angle = normalizeAngle(el.angle);
  if (angle) {
    const [cx, cy] = centerOf(el);
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.translate(-cx, -cy);
  }
  const depth = TAB_DEPTH / zoom, gap = TAB_GAP / zoom;
  ctx.lineWidth = 1 / zoom;
  ctx.font = `${11 / zoom}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const tab = (x: number, y: number, w: number, h: number, label: string, lit: boolean) => {
    ctx.fillStyle = lit ? 'rgba(15, 118, 110, 0.22)' : 'rgba(243, 244, 246, 0.95)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = lit ? ACCENT : '#c9cfd4';
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = lit ? ACCENT : '#6b7280';
    ctx.fillText(label, x + w / 2, y + h / 2);
  };
  let x = el.x;
  el.columnWidths.forEach((w, c) => {
    tab(x, el.y - gap - depth, w, depth, columnName(c), !!chosen && c >= chosen.c0 && c <= chosen.c1);
    x += w;
  });
  let y = el.y;
  el.rowHeights.forEach((h, r) => {
    tab(el.x - gap - depth, y, depth, h, String(r + 1), !!chosen && r >= chosen.r0 && r <= chosen.r1);
    y += h;
  });
  ctx.restore();
}
