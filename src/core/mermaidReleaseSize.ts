// konai's own drawing of a Mermaid text (mermaidRelease.ts) with its words as big as the diagram's were: all of it is made
// as much bigger or smaller as its words are, so that they are in their boxes and lines as they were. Pure, no DOM.
// See docs/superpowers/specs/2026-12-31-mermaid-stage2-design.md §6.
import { arrowheadPoints } from './arrowheads.ts';
import { frameTitleRoom, titleRoom } from './autoLayout.ts';
import { isLinear, updateBoundArrows } from './bindings.ts';
import { LINE_HEIGHT, bounds } from './elements.ts';
import type { MeasureFn } from './elements.ts';
import { DEFAULT_FONT } from './fonts.ts';
import { fitToBox } from './hit.ts';
import { DEFAULT_LABEL_SIZE, DEFAULT_LINE_LABEL_SIZE, canHoldLabels, labelBoxes, labelsFit } from './labels.ts';
import type { LabeledElement } from './labels.ts';
import { MAX_CORNER_RADIUS, MAX_PX_SCALE, readCornerRadius } from './look.ts';
import { lineWords } from './mermaidElement.ts';
import { TABLE_FONT_SIZE, TABLE_PAD_X, fitTable } from './table.ts';
import type { DrawElement, LinearElement } from './types.ts';

/** A corner's words to the element's own size (labels.ts): a frame's title. */
const TITLE_WORDS = 0.7;
/** How much bigger than its words ask for a drawing may be made, tried in turn: the room round words is the same at every size, so small ones need more. */
const ROOMIER = [1, 1.05, 1.12, 1.25, 1.5, 2, 3];

const isFrame = (el: DrawElement): boolean => canHoldLabels(el) && !el.labels?.center && !!(el.labels?.topLeft ?? el.labels?.top);
/** The element with that size of its words, left out where it is what the element has without. */
function sizedAs<T extends DrawElement>(el: T, size: number, usual: number): T {
  if (!('labelSize' in el) && size === usual) return el;
  const { labelSize: _was, ...rest } = el as T & { labelSize?: number };
  return (size === usual ? rest : { ...rest, labelSize: size }) as T;
}
/** The elements with their words in that font: some that a kind makes are given their words after they are made. */
export const wordsInFont = (elements: readonly DrawElement[], font: string): DrawElement[] => (font === DEFAULT_FONT ? [...elements] : elements.map((el): DrawElement => (el.type === 'text' || el.type === 'note' ? { ...el, fontFamily: font }
  : el.type === 'table' || (canHoldLabels(el) && el.labels) || (isLinear(el) && el.label) ? { ...el, labelFont: font } : el)));
/** How many lines the words of a shape are broken into. */
const linesIn = (el: DrawElement, measure: MeasureFn): number => (canHoldLabels(el) ? labelBoxes(el, measure).reduce((n, b) => n + Math.round(b.height / LINE_HEIGHT / (el.labelSize ?? DEFAULT_LABEL_SIZE) * 100), 0) : 0);

/** How much of a line's own words, along the line, its heads are over (px): they are as big on a short line as on a long one. */
const headOnWords = (el: DrawElement, measure: MeasureFn): number => (!isLinear(el) ? 0 : Math.max(0, ...labelBoxes(el, measure).flatMap((b) => (['start', 'end'] as const).map((end) => {
  const head = (end === 'start' ? el.startArrowhead : el.endArrowhead) ? arrowheadPoints(el, end) ?? [] : [], xs = head.map(([x]) => x), ys = head.map(([, y]) => y);
  const wide = Math.min(Math.max(...xs), b.x + b.width) - Math.max(Math.min(...xs), b.x), high = Math.min(Math.max(...ys), b.y + b.height) - Math.max(Math.min(...ys), b.y);
  return Math.min(wide, high);
}))));

/** How many of the words of lines are over a box (not a frame). */
function wordsOverBoxes(elements: readonly DrawElement[], measure: MeasureFn): number {
  const boxes = elements.filter((el) => !isLinear(el) && !isFrame(el)).map((el) => bounds(el));
  return elements.reduce((n, el) => (isLinear(el) && el.label ? n + labelBoxes(el, measure).reduce((m, a) => m + boxes.filter((b) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 2 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 2).length, 0) : n), 0);
}

/**
 * `elements` (as an operation of theirs drew them) with the words of the boxes `size` big, those of the lines as much
 * smaller as a diagram has them. `natural`: the size of the words that the boxes were made for.
 */
export function wordsSized(elements: readonly DrawElement[], size: number, natural: number, measure: MeasureFn): DrawElement[] {
  const small = lineWords(size);
  const made = (k: number): DrawElement[] => elements.map((el): DrawElement => {
    const from = bounds(el), to = k === 1 ? el : fitToBox(el, from, { x: from.x * k, y: from.y * k, width: from.width * k, height: from.height * k });
    if (to.type === 'table') {
      const { rowMinHeights } = to;
      const columnWidths = to.columnWidths.map((w) => (k === 1 ? w : Math.ceil((w - 2 * TABLE_PAD_X) * k) + 2 * TABLE_PAD_X));
      return fitTable({ ...sizedAs(to, size, TABLE_FONT_SIZE), columnWidths, ...(rowMinHeights && k !== 1 ? { rowMinHeights: rowMinHeights.map((h) => Math.round(h * k)) } : {}) }, measure);
    }
    if (isLinear(to)) return to.label ? sizedAs(to, small, DEFAULT_LINE_LABEL_SIZE) : to;
    if (!canHoldLabels(to) || !to.labels) return to;
    return isFrame(to) ? titled(to, size, k, measure) : sizedAs(to, size, DEFAULT_LABEL_SIZE);
  });
  const over = wordsOverBoxes(elements, measure);
  const fits = (list: readonly DrawElement[]): boolean => wordsOverBoxes(list, measure) <= over && list.every((el, i) => isFrame(el) || (linesIn(el, measure) <= linesIn(elements[i], measure)
    && (labelsFit(el, measure) || !labelsFit(elements[i], measure)) && headOnWords(el, measure) <= headOnWords(elements[i], measure) + 1));
  let out: DrawElement[] = [];
  for (const more of ROOMIER) if (fits(out = updateBoundArrows(made((size / natural) * more)))) break;
  return out;
}

/** A frame with its title as big as the words in its boxes, as a diagram has it, if that is still one line; more room is made for it above. */
function titled(frame: LabeledElement, size: number, k: number, measure: MeasureFn): DrawElement {
  const room = frameTitleRoom(frame) * k, lines = linesIn({ ...frame, width: frame.width / k, height: frame.height / k }, measure);
  const full = sizedAs(frame, Math.round((size / TITLE_WORDS) * 100) / 100, DEFAULT_LABEL_SIZE), title = linesIn(full, measure) <= lines ? full : sizedAs(frame, size, DEFAULT_LABEL_SIZE);
  const up = Math.max(0, titleRoom(Object.keys(frame.labels ?? {}), title.labelSize) - room);
  return { ...title, y: title.y - up, height: title.height + up };
}

/**
 * `elements` — as the diagram is released at 1:1 — all of it `k` times as big, as the diagram was seen: places, boxes,
 * words, heads, and the room round them (pxScale), so that the words break where they did. Only the lines' widths are
 * those given already (a diagram's are thinner when it is made smaller, not thicker when it is made bigger).
 */
export function madeSized(elements: readonly DrawElement[], k: number): DrawElement[] {
  if (k === 1) return [...elements];
  const words = (size: number): { labelSize: number } => ({ labelSize: size * k });
  return updateBoundArrows(elements.map((el): DrawElement => {
    const from = bounds(el), to = fitToBox(el, from, { x: from.x * k, y: from.y * k, width: from.width * k, height: from.height * k });
    const corner = 'cornerRadius' in to && to.cornerRadius !== undefined ? { cornerRadius: readCornerRadius(Math.min(MAX_CORNER_RADIUS, to.cornerRadius * k)) } : {}, px = { ...corner, pxScale: Math.min(MAX_PX_SCALE, k) };
    if (to.type === 'text' && el.type === 'text') return { ...to, fontSize: el.fontSize * k, width: el.width * k, height: el.height * k };
    if (to.type === 'table') {
      const { rowMinHeights: least, ...table } = to;
      const columnWidths = to.columnWidths.map((w) => w * k), rowHeights = to.rowHeights.map((h) => h * k), sum = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0);
      // (Least heights are whole px.)
      return { ...table, ...px, ...words(to.labelSize ?? TABLE_FONT_SIZE), columnWidths, rowHeights, width: sum(columnWidths), height: sum(rowHeights), ...(least ? { rowMinHeights: least.map((h) => (h > 0 ? Math.max(1, Math.floor(h * k)) : 0)) } : {}) };
    }
    if (isLinear(to)) return { ...to, ...px, ...(to.label ? words(to.labelSize ?? DEFAULT_LINE_LABEL_SIZE) : {}) } satisfies LinearElement;
    return canHoldLabels(to) ? { ...to, ...px, ...(to.labels ? words(to.labelSize ?? DEFAULT_LABEL_SIZE) : {}) } : to;
  }));
}
