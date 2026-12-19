// Wrapping text to a width, and the sticky note built on it. Pure, no DOM: measuring is passed in.
import { readCornerRadius } from './look.ts';
import { DEFAULT_FONT_SIZE, DEFAULT_STYLE, LINE_HEIGHT, newElement } from './elements.ts';
import type { MeasureFn, Rng } from './elements.ts';
import { normalizeHex } from './color.ts';
import { DEFAULT_FONT, isFontId } from './fonts.ts';
import { centerOf, normalizeAngle, rotatePoint } from './rotate.ts';
import type { DrawElement, ElementStyle, NoteElement, Point, StylePatch } from './types.ts';

/** Width of one line of text (font and size already chosen). */
export type LineMeasure = (line: string) => number;

// Where a line may break, as Chromium breaks the note's text box (white-space: pre-wrap,
// line-break: strict, overflow-wrap: anywhere; see style.css). Text is cut into graphemes first, so an
// emoji sequence or a letter with its marks is never split.
const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Dashes a line may break after, never before. */
const DASHES = '\u2010\u2013';
/** Never at a line start: closing brackets and punctuation, small kana, the long vowel mark, iteration marks, the ideographic space. */
const CLOSE = new Set(Array.from(
  '、。，．・：；？！‼⁇⁈⁉゛゜ヽヾゝゞ々〻ー〜゠‥…\u3000' +
  'ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶㇰㇱㇲㇳㇴㇵㇶㇷㇸㇹㇺㇻㇼㇽㇾㇿ' +
  '）〕］｝〉》」』】〙〗〟’”｡｣､ｧｨｩｪｫｬｭｮｯｰﾞﾟ％' + DASHES,
));
/** Never at a line end: opening brackets, and currency signs before a number. */
const OPEN = new Set(Array.from('（〔［｛〈《「『【〘〖〝‘“｢¥￥£€'));
/** Opening brackets a line may break before even after a word (a「b). */
const OPEN_BRACKET = new Set(Array.from('（〔［｛〈《「『【〘〖〝‘“｢'));
/** Japanese, Chinese and Korean characters (and full-width forms): a line may break between any two. */
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u30ff\u31f0-\u31ff\uff00-\uffef]/u;
const isAscii = (g: string): boolean => /^[!-~]$/u.test(g);
/** Non-ASCII graphemes that break like CJK characters: CJK itself, emoji. Others (é, →) are like ASCII letters. */
const breaksLikeCjk = (g: string): boolean => CJK.test(g) || /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(g);
/** The spaces that wrap (and hang past the line end); a no-break space is not one of them. */
const isSpace = (s: string): boolean => s === ' ' || s === '\t';
const isDigit = (g: string): boolean => /^[0-9]$/u.test(g);

// Between two ASCII characters Chromium uses its own table: letters, digits and most symbols hold
// together (don't, e.g., a/b, x(y)); a line may break after '-' and '?', and before an opening bracket
// that follows closing punctuation.
const ASCII_OPENERS = '(<[{';
const BEFORE_OPENERS = '!"#%&)*+,.:;=>\\]|}~-?';
const NOT_AFTER_HYPHEN = '!$),./:;?]}';
const NOT_AFTER_QUESTION = '!"\'),./:;?]}';
function asciiBreaks(before: string | null, a: string, b: string): boolean {
  if (ASCII_OPENERS.includes(b) && BEFORE_OPENERS.includes(a)) return true;
  // A hyphen not after a letter or digit holds on to the number after it (-5).
  if (a === '-') return !NOT_AFTER_HYPHEN.includes(b) && !(isDigit(b) && !(before !== null && /^[\p{L}\p{N}]/u.test(before)));
  if (a === '?') return !NOT_AFTER_QUESTION.includes(b);
  return false;
}
/** ASCII that holds on to a CJK character after it. */
const ASCII_BEFORE_CJK_HOLDS = '$\'"([{<';
/** ASCII that holds on to a CJK character before it. */
const ASCII_AFTER_CJK_HOLDS = '!?-.,)]}>\'"/:;%';

/** May a line break between graphemes `a` and `b`? (`before` is the one before `a`, null at the start.) */
function breaksBetween(before: string | null, a: string, b: string): boolean {
  // Spaces stay at the end of the line before them.
  if (isSpace(b)) return false;
  if (isSpace(a)) return true;
  if (CLOSE.has(b)) return false;
  if (a === '\u00a0' || b === '\u00a0' || OPEN.has(a)) return false;
  if (OPEN_BRACKET.has(b)) return true;
  if (DASHES.includes(a)) return true;
  const cjkA = breaksLikeCjk(a) || CLOSE.has(a), cjkB = breaksLikeCjk(b);
  if (cjkA || cjkB) {
    if (cjkA && cjkB) return true;
    if (cjkA) return !ASCII_AFTER_CJK_HOLDS.includes(b);
    return !ASCII_BEFORE_CJK_HOLDS.includes(a);
  }
  // ASCII and letters of other alphabets (café): a letter counts as an ASCII one, except that a
  // line may break before it after ! ? - /.
  if (isAscii(a) && !isAscii(b)) return '!?-/'.includes(a);
  return asciiBreaks(before, isAscii(a) ? a : 'a', isAscii(b) ? b : 'a');
}

/** The paragraph cut where lines may break; each piece a list of graphemes. */
function tokens(paragraph: string): string[][] {
  const out: string[][] = [];
  let before: string | null = null, prev: string | null = null;
  for (const { segment } of GRAPHEMES.segment(paragraph)) {
    const last = out.at(-1);
    if (prev === null || !last || breaksBetween(before, prev, segment)) out.push([segment]);
    else last.push(segment);
    before = prev;
    prev = segment;
  }
  return out;
}

const trimSpaces = (s: string): string => s.replace(/[ \t]+$/u, '');

/** One paragraph (no newlines) broken into lines no wider than `maxWidth`. */
function wrapParagraph(paragraph: string, maxWidth: number, measure: LineMeasure): string[] {
  const lines: string[] = [];
  let line = '';
  // Spaces hang past the line end, so they never wrap; a line ended by wrapping drops them.
  const fits = (s: string) => measure(trimSpaces(s)) <= maxWidth;
  const breakLine = () => {
    lines.push(trimSpaces(line));
    line = '';
  };
  for (const parts of tokens(paragraph)) {
    const token = parts.join('');
    if (fits(line + token)) {
      line += token;
      continue;
    }
    // Does not fit: the whole piece moves to the next line when it fits there.
    if (line !== '') breakLine();
    if (fits(token)) {
      line = token;
      continue;
    }
    // A piece too wide for any line: split it between graphemes.
    for (const g of parts) {
      if (line !== '' && !fits(line + g)) breakLine();
      line += g;
    }
  }
  lines.push(line);
  return lines;
}

/**
 * The text broken into lines no wider than `maxWidth`, as the note's text box breaks them: each
 * newline starts a paragraph; lines break after spaces (which hang past the line end), after a hyphen
 * and between Japanese characters, but closing punctuation and small kana never start a line and
 * opening brackets never end one; a run of letters, digits and ASCII symbols (don't, e.g., a/b, café)
 * is a word, split between graphemes only when wider than a line. At a wrap, the spaces before the
 * break are dropped. A grapheme wider than a line still gets one. Empty text is one empty line.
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
/** A drag smaller than this many screen pixels both ways is a click. */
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
 * A note drawn with the note tool at `zoom`: a click (`draft` smaller than CLICK_SIZE screen pixels both
 * ways) is a NOTE_SIZE square at its corner, a drag keeps its size (at least NOTE_MIN_SIZE); the height
 * drawn is its minHeight.
 */
export function placeNote(draft: NoteElement, measure: MeasureFn, zoom = 1): NoteElement {
  const click = draft.width * zoom < CLICK_SIZE && draft.height * zoom < CLICK_SIZE;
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
export type NoteStyle = Pick<ElementStyle, 'strokeColor' | 'backgroundColor' | 'roughness' | 'rounded' | 'cornerRadius' | 'opacity'> & { fontFamily: string };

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
 * the fallback's. The paper is any colour (one of NOTE_COLORS or one from the colour picker), as #rrggbb;
 * no background ('transparent') never becomes it.
 */
export function readNoteStyle(raw: unknown, fallback: Readonly<NoteStyle> = DEFAULT_NOTE_STYLE): NoteStyle {
  const r = isFields(raw) ? raw : {};
  const { strokeColor, backgroundColor, fontFamily, roughness, rounded, opacity } = r;
  const round = typeof rounded === 'boolean' ? rounded : fallback.rounded;
  const radius = 'cornerRadius' in r ? readCornerRadius(r.cornerRadius) : fallback.cornerRadius;
  return {
    strokeColor: typeof strokeColor === 'string' && strokeColor !== '' ? strokeColor : fallback.strokeColor,
    backgroundColor: (typeof backgroundColor === 'string' ? normalizeHex(backgroundColor) : null) ?? fallback.backgroundColor,
    fontFamily: isFontId(fontFamily) ? fontFamily : fallback.fontFamily,
    roughness: roughness === 0 || roughness === 1 || roughness === 2 ? roughness : fallback.roughness,
    rounded: round,
    // The corner's radius, of round corners only (none: as a note's corners always were).
    ...(round && radius !== undefined ? { cornerRadius: radius } : {}),
    opacity: typeof opacity === 'number' && opacity >= 0 && opacity <= 100 ? opacity : fallback.opacity,
  };
}
