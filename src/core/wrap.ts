// Wrapping text to a width, and the sticky note built on it. Pure, no DOM: measuring is passed in.
import { DEFAULT_FONT_SIZE, DEFAULT_STYLE, LINE_HEIGHT, newElement } from './elements.ts';
import type { MeasureFn, Rng } from './elements.ts';
import { DEFAULT_FONT, isFontId } from './fonts.ts';
import { centerOf, normalizeAngle, rotatePoint } from './rotate.ts';
import type { DrawElement, ElementStyle, NoteElement, Point, StylePatch } from './types.ts';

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

// ---------- the editor's notes: placing, resizing, re-measuring, copies, the next style ----------

/** The narrowest and shortest a note can be dragged or resized to: room for a line of text. */
export const NOTE_MIN_SIZE = 48;
/** A drag smaller than this both ways is a click. */
const CLICK_SIZE = 3;

/**
 * `after` (the same note with a new size) moved so the corner of `before` named by `right` / `bottom`
 * stays where it is on screen, turned or not.
 */
function keepCorner(before: NoteElement, after: NoteElement, right: boolean, bottom: boolean): NoteElement {
  const angle = normalizeAngle(before.angle);
  const corner = (n: NoteElement): Point => rotatePoint([n.x + (right ? n.width : 0), n.y + (bottom ? n.height : 0)], centerOf(n), angle);
  const [bx, by] = corner(before), [ax, ay] = corner(after);
  return { ...after, x: after.x + bx - ax, y: after.y + by - ay };
}

/** The note with the height its text needs (never below minHeight), its turned top-left corner kept; the same object when it already fits. */
export function fitNote(note: NoteElement, measure: MeasureFn): NoteElement {
  const height = noteHeight(note, measure);
  if (Math.abs(height - note.height) < 0.5) return note;
  return keepCorner(note, { ...note, height }, false, false);
}

/** Re-measure every note (see fitNote). Returns the new list, or null when nothing changed. */
export function refitNotes(elements: readonly DrawElement[], measure: MeasureFn): DrawElement[] | null {
  let changed = false;
  const next = elements.map((el) => {
    if (el.type !== 'note') return el;
    const fitted = fitNote(el, measure);
    if (fitted !== el) changed = true;
    return fitted;
  });
  return changed ? next : null;
}

/**
 * A note drawn with the note tool: a click (`draft` smaller than CLICK_SIZE both ways) is a NOTE_SIZE
 * square at its corner, a drag keeps its size (at least NOTE_MIN_SIZE); the height drawn is its minHeight.
 */
export function placeNote(draft: NoteElement, measure: MeasureFn): NoteElement {
  const click = draft.width < CLICK_SIZE && draft.height < CLICK_SIZE;
  const width = click ? NOTE_SIZE : Math.max(NOTE_MIN_SIZE, draft.width);
  const minHeight = click ? NOTE_SIZE : Math.max(NOTE_MIN_SIZE, draft.height);
  const placed: NoteElement = { ...draft, width, minHeight, height: minHeight };
  return { ...placed, height: noteHeight(placed, measure) };
}

/**
 * A note just resized by dragging `handle` (the box already has the dragged size): a height dragged
 * with a top or bottom handle becomes its minHeight; the text wraps to the new width and the height is
 * max(minHeight, what the text needs). The side away from the handle stays where it is.
 */
export function resizeNote(resized: NoteElement, measure: MeasureFn, handle: string): NoteElement {
  const vertical = handle.includes('n') || handle.includes('s');
  const sized: NoteElement = {
    ...resized,
    width: Math.max(NOTE_MIN_SIZE, resized.width),
    minHeight: vertical ? Math.max(NOTE_MIN_SIZE, resized.height) : resized.minHeight,
  };
  return keepCorner(resized, { ...sized, height: noteHeight(sized, measure) }, handle.includes('w'), handle.includes('n'));
}

/** A copy of the element made now: a note is dated `now` (copies are new notes); anything else is left alone. */
export function datedNow<T extends DrawElement>(el: T, now: number): T {
  if (el.type !== 'note') return el;
  return { ...el, createdAt: now };
}

/** The next note's style, kept apart from the shapes' next style. */
export type NoteStyle = Pick<ElementStyle, 'strokeColor' | 'backgroundColor' | 'roughness' | 'rounded' | 'opacity'> & { fontFamily: string };

export const DEFAULT_NOTE_STYLE: Readonly<NoteStyle> = Object.freeze({
  strokeColor: DEFAULT_STYLE.strokeColor,
  backgroundColor: NOTE_COLORS[0],
  fontFamily: DEFAULT_FONT,
  roughness: DEFAULT_STYLE.roughness,
  rounded: DEFAULT_STYLE.rounded,
  opacity: DEFAULT_STYLE.opacity,
});

const isFields = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';

/**
 * A next-note style from saved or pasted fields, checked one by one: a field missing or damaged is
 * the fallback's. The paper is one of NOTE_COLORS, so a shape colour (or none) never becomes it.
 */
export function readNoteStyle(raw: unknown, fallback: Readonly<NoteStyle> = DEFAULT_NOTE_STYLE): NoteStyle {
  const r = isFields(raw) ? raw : {};
  const { strokeColor, backgroundColor, fontFamily, roughness, rounded, opacity } = r;
  return {
    strokeColor: typeof strokeColor === 'string' && strokeColor !== '' ? strokeColor : fallback.strokeColor,
    backgroundColor: typeof backgroundColor === 'string' && NOTE_COLORS.includes(backgroundColor) ? backgroundColor : fallback.backgroundColor,
    fontFamily: isFontId(fontFamily) ? fontFamily : fallback.fontFamily,
    roughness: roughness === 0 || roughness === 1 || roughness === 2 ? roughness : fallback.roughness,
    rounded: typeof rounded === 'boolean' ? rounded : fallback.rounded,
    opacity: typeof opacity === 'number' && opacity >= 0 && opacity <= 100 ? opacity : fallback.opacity,
  };
}
