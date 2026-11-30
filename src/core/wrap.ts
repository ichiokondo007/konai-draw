// Wrapping text to a width, and the sticky note built on it. Pure, no DOM: measuring is passed in.
import { DEFAULT_FONT_SIZE, LINE_HEIGHT, newElement } from './elements.ts';
import type { MeasureFn, Rng } from './elements.ts';
import { DEFAULT_FONT, isFontId } from './fonts.ts';
import type { NoteElement, StylePatch } from './types.ts';

/** Width of one line of text (font and size already chosen). */
export type LineMeasure = (line: string) => number;

/** A run of ASCII letters and digits is a word; any other character stands alone. */
const TOKEN = /[A-Za-z0-9]+|[^]/gu;
const isSpace = (s: string): boolean => /^\s$/u.test(s);

/** One paragraph (no newlines) broken into lines no wider than `maxWidth`. */
function wrapParagraph(paragraph: string, maxWidth: number, measure: LineMeasure): string[] {
  const lines: string[] = [];
  let line = '';
  // A line ended by wrapping drops its trailing spaces, and the next line the spaces it would start with.
  const breakLine = () => {
    lines.push(line.replace(/\s+$/u, ''));
    line = '';
  };
  const add = (piece: string) => {
    if (line === '' && lines.length > 0 && isSpace(piece)) return;
    line += piece;
  };
  for (const token of paragraph.match(TOKEN) ?? []) {
    if (measure(line + token) <= maxWidth) {
      add(token);
      continue;
    }
    // Does not fit: a whole word moves to the next line when it fits there.
    if (line !== '') breakLine();
    if (measure(token) <= maxWidth) {
      add(token);
      continue;
    }
    // A word too wide for any line, or one wide character: split it by characters.
    for (const ch of Array.from(token)) {
      if (line !== '' && measure(line + ch) > maxWidth) breakLine();
      add(ch);
    }
  }
  lines.push(line);
  return lines;
}

/**
 * The text broken into lines no wider than `maxWidth`: each newline starts a paragraph; a run of ASCII
 * letters and digits wraps as a word (split by characters when wider than a line), every other
 * character (Japanese, punctuation, spaces) on its own; at a wrap, the spaces around the break are dropped. A
 * character wider than a line still gets one. Empty text is one empty line.
 */
export function wrapText(text: string, maxWidth: number, measure: LineMeasure): string[] {
  return text.split('\n').flatMap((p) => wrapParagraph(p, maxWidth, measure));
}

/** Space between a note's edge and its text. */
export const NOTE_PADDING = 12;
/** A note placed with a click is this wide and tall. */
export const NOTE_SIZE = 200;
/** The paper colours; the first is the default. */
export const NOTE_COLORS: readonly string[] = Object.freeze(['#ffd43b', '#fcc2d7', '#b2f2bb', '#a5d8ff', '#ffd8a8']);
/** Font size of the date in a note's bottom right corner. */
export const NOTE_DATE_SIZE = 12;
/** Height kept under a note's text for the date. */
export const NOTE_DATE_LINE = NOTE_DATE_SIZE * LINE_HEIGHT;

/** The note's text wrapped to the width inside its padding. */
export function noteLines(note: Pick<NoteElement, 'text' | 'width' | 'fontSize' | 'fontFamily'>, measure: MeasureFn): string[] {
  return wrapText(note.text, note.width - NOTE_PADDING * 2, (line) => measure(line, note.fontSize, note.fontFamily));
}

/** The note's height: as placed (minHeight), or taller when the wrapped text and the date need it. */
export function noteHeight(note: Pick<NoteElement, 'text' | 'width' | 'fontSize' | 'fontFamily' | 'minHeight'>, measure: MeasureFn): number {
  const textHeight = noteLines(note, measure).length * note.fontSize * LINE_HEIGHT;
  return Math.max(note.minHeight, NOTE_PADDING * 2 + textHeight + NOTE_DATE_LINE);
}

/** The day a note was made as M/D in local time; empty when unknown (0). */
export function noteDate(createdAt: number): string {
  if (!createdAt) return '';
  const d = new Date(createdAt);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

/** A NOTE_SIZE square note at x, y with no text, made at `now`; its fill is always solid. */
export function createNote(x: number, y: number, style: StylePatch, now: number, rng: Rng = Math.random): NoteElement {
  const { fontFamily, ...shared } = style;
  return {
    ...newElement('note', x, y, { backgroundColor: NOTE_COLORS[0], ...shared, fillStyle: 'solid' }, rng),
    width: NOTE_SIZE,
    height: NOTE_SIZE,
    text: '',
    fontSize: DEFAULT_FONT_SIZE,
    fontFamily: isFontId(fontFamily) ? fontFamily : DEFAULT_FONT,
    createdAt: now,
    minHeight: NOTE_SIZE,
  };
}
