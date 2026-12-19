import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LINE_HEIGHT } from '../src/core/elements.ts';
import {
  DEFAULT_NOTE_STYLE, NOTE_COLORS, NOTE_DATE_LINE, NOTE_MIN_SIZE, NOTE_PADDING, NOTE_SIZE, createNote, datedNow, fitNote, noteDate, noteHeight, noteLines,
  placeNote, readNoteStyle, refitNotes, resizeNote,
} from '../src/core/wrap.ts';
import { placePasted } from '../src/core/clipboard.ts';
import { createElement } from '../src/core/elements.ts';
import { parse, serialize } from '../src/core/scene.ts';
import { STYLE_SECTIONS, ELEMENT_TYPES } from '../src/core/elements.ts';
import { DEFAULT_FONT, OLDER_FONT } from '../src/core/fonts.ts';
import type { NoteElement } from '../src/core/types.ts';

/** Every character is half the font size wide. */
const measure = (line: string, fontSize: number): number => Array.from(line).length * fontSize / 2;
const noRandom = (): number => 0;
const NOW = new Date(2026, 10, 30, 15, 30).getTime(); // local time, so the date is 11/30 in any timezone

test('note constants', () => {
  assert.equal(NOTE_PADDING, 12);
  assert.equal(NOTE_SIZE, 200);
  assert.deepEqual([...NOTE_COLORS], ['#ffd43b', '#fcc2d7', '#b2f2bb', '#a5d8ff', '#ffd8a8']);
  assert.ok(ELEMENT_TYPES.includes('note'));
  assert.deepEqual(STYLE_SECTIONS.note, ['strokeColor', 'backgroundColor', 'fontFamily', 'roughness', 'rounded', 'cornerRadius', 'opacity']);
});

test('createNote: a 200x200 yellow note with no text, dated now', () => {
  const n = createNote(10, 20, {}, NOW, noRandom);
  assert.equal(n.type, 'note');
  assert.deepEqual([n.x, n.y, n.width, n.height, n.minHeight], [10, 20, 200, 200, 200]);
  assert.equal(n.text, '');
  assert.equal(n.fontSize, 20);
  assert.equal(n.fontFamily, DEFAULT_FONT);
  assert.equal(n.backgroundColor, '#ffd43b');
  assert.equal(n.strokeColor, '#1e1e1e');
  assert.equal(n.fillStyle, 'solid');
  assert.equal(n.createdAt, NOW);
  assert.equal(n.angle, 0);
  assert.ok(n.seed > 0);
});

test('createNote: takes the given style, but the fill is always solid', () => {
  const n = createNote(0, 0, { backgroundColor: '#a5d8ff', strokeColor: '#e03131', fontFamily: 'yomogi', roughness: 2, rounded: false, opacity: 50, fillStyle: 'hachure' }, NOW, noRandom);
  assert.equal(n.backgroundColor, '#a5d8ff');
  assert.equal(n.strokeColor, '#e03131');
  assert.equal(n.fontFamily, 'yomogi');
  assert.equal(n.roughness, 2);
  assert.equal(n.rounded, false);
  assert.equal(n.opacity, 50);
  assert.equal(n.fillStyle, 'solid');
});

test('noteLines: wraps inside the padding', () => {
  const n: NoteElement = { ...createNote(0, 0, {}, NOW, noRandom), width: 124 }; // 100 inside: 10 characters of 10
  assert.deepEqual(noteLines({ ...n, text: 'あいうえおかきくけこさ' }, measure), ['あいうえおかきくけこ', 'さ']);
});

test('noteHeight: never below minHeight, grows with the text', () => {
  const n: NoteElement = { ...createNote(0, 0, {}, NOW, noRandom), width: 124, minHeight: 100 };
  assert.equal(noteHeight(n, measure), 100);
  const lines = 10;
  const tall = { ...n, text: 'あいうえおかきくけこ'.repeat(lines) };
  assert.equal(noteHeight(tall, measure), NOTE_PADDING * 2 + lines * 20 * LINE_HEIGHT + NOTE_DATE_LINE);
  // Shorter again: back to minHeight.
  assert.equal(noteHeight({ ...tall, text: 'a' }, measure), 100);
});

test('noteDate: M/D in local time, empty for 0', () => {
  assert.equal(noteDate(NOW), '11/30');
  assert.equal(noteDate(new Date(2027, 0, 5, 0, 0).getTime()), '1/5');
  assert.equal(noteDate(new Date(2027, 0, 5, 23, 59).getTime()), '1/5');
  assert.equal(noteDate(0), '');
});

const fileWith = (el: Record<string, unknown>): string => JSON.stringify({ type: 'konai-draw', version: 2, elements: [el] });
const readOne = (el: Record<string, unknown>): NoteElement => {
  const r = parse(fileWith(el));
  assert.ok(r.ok);
  assert.equal(r.elements.length, 1);
  const n = r.elements[0];
  assert.ok(n.type === 'note');
  return n;
};

test('parse: a note round-trips, empty text included', () => {
  const n = { ...createNote(5, 6, { backgroundColor: '#fcc2d7' }, NOW, noRandom), id: 'n1', text: '' };
  const r = parse(serialize([n], {}));
  assert.ok(r.ok);
  assert.deepEqual(r.elements, [n]);
});

test('parse: cleans a note\'s own fields', () => {
  const n = readOne({ type: 'note', x: 0, y: 0, width: 150, height: 120, text: 42, fontSize: -3, fontFamily: 'nope', minHeight: 'x', fillStyle: 'hachure' });
  assert.equal(n.text, '');
  assert.equal(n.fontSize, 20);
  // A file's note that names no font (or one unknown) is drawn as it always was.
  assert.equal(n.fontFamily, OLDER_FONT);
  assert.equal(n.createdAt, 0);
  assert.equal(n.minHeight, 120);
  assert.equal(n.fillStyle, 'solid');
  assert.equal(noteDate(n.createdAt), '');
});

test('parse: a missing or bad createdAt is 0, not the time of reading', () => {
  assert.equal(readOne({ type: 'note', x: 0, y: 0, width: 100, height: 100, text: 'a' }).createdAt, 0);
  assert.equal(readOne({ type: 'note', x: 0, y: 0, width: 100, height: 100, text: 'a', createdAt: '2026' }).createdAt, 0);
  assert.equal(readOne({ type: 'note', x: 0, y: 0, width: 100, height: 100, text: 'a', createdAt: -5 }).createdAt, 0);
  assert.equal(readOne({ type: 'note', x: 0, y: 0, width: 100, height: 100, text: 'a', createdAt: NOW }).createdAt, NOW);
});

test('parse: a note with no size gets the default size', () => {
  const n = readOne({ type: 'note', x: 0, y: 0, text: 'a' });
  assert.deepEqual([n.width, n.height, n.minHeight], [NOTE_SIZE, NOTE_SIZE, NOTE_SIZE]);
});

// ---------- editor helpers (Task 2) ----------

test('readNoteStyle: a saved style is taken field by field; anything damaged is the default', () => {
  assert.deepEqual(readNoteStyle(undefined), DEFAULT_NOTE_STYLE);
  assert.deepEqual(DEFAULT_NOTE_STYLE, { strokeColor: '#1e1e1e', backgroundColor: '#ffd43b', fontFamily: DEFAULT_FONT, roughness: 1, rounded: true, opacity: 100 });
  const good = { strokeColor: '#e03131', backgroundColor: '#a5d8ff', fontFamily: 'yomogi', roughness: 2, rounded: false, opacity: 40 };
  assert.deepEqual(readNoteStyle(good), good);
  for (const raw of [null, 'x', 42, [], { strokeColor: 3, backgroundColor: '#ffc9c', fontFamily: 'nope', roughness: 5, rounded: 'yes', opacity: 101 }]) {
    assert.deepEqual(readNoteStyle(raw), DEFAULT_NOTE_STYLE, JSON.stringify(raw));
  }
  // The paper is any colour (a custom one from the colour picker too), normalised; no background never becomes the next paper.
  assert.equal(readNoteStyle({ backgroundColor: 'transparent' }).backgroundColor, '#ffd43b');
  assert.equal(readNoteStyle({ backgroundColor: '#ffc9c9' }).backgroundColor, '#ffc9c9');
  assert.equal(readNoteStyle({ backgroundColor: '#5C940D' }).backgroundColor, '#5c940d');
  assert.equal(readNoteStyle({ backgroundColor: 'abc' }).backgroundColor, '#aabbcc');
  for (const bad of ['', 'red', '#12345g', 'none']) assert.equal(readNoteStyle({ backgroundColor: bad }).backgroundColor, '#ffd43b', bad);
  assert.equal(readNoteStyle({ opacity: -1 }).opacity, 100);
  // Extra fields are dropped.
  assert.deepEqual(Object.keys(readNoteStyle({ ...good, fillStyle: 'hachure', strokeWidth: 4 })).sort(), Object.keys(good).sort());
});

test('readNoteStyle: with a fallback, damaged fields keep the fallback (merging a pasted style)', () => {
  const current = { ...DEFAULT_NOTE_STYLE, backgroundColor: '#fcc2d7', strokeColor: '#e03131' };
  assert.deepEqual(readNoteStyle({ ...current, backgroundColor: 'transparent', roughness: 0 }, current), { ...current, roughness: 0 });
});

test('placeNote: a click is a NOTE_SIZE square, a drag sets the size and the placed height', () => {
  const draft = { ...createNote(30, 40, {}, NOW, noRandom), width: 1, height: 2 };
  const clicked = placeNote(draft, measure);
  assert.deepEqual([clicked.x, clicked.y, clicked.width, clicked.height, clicked.minHeight], [30, 40, NOTE_SIZE, NOTE_SIZE, NOTE_SIZE]);
  const dragged = placeNote({ ...draft, width: 300, height: 150 }, measure);
  assert.deepEqual([dragged.width, dragged.height, dragged.minHeight], [300, 150, 150]);
  // A thin drag still leaves room for a line of text.
  const thin = placeNote({ ...draft, width: 10, height: 120 }, measure);
  assert.deepEqual([thin.width, thin.minHeight], [NOTE_MIN_SIZE, 120]);
  assert.ok(thin.height >= noteHeight(thin, measure));
});

test('placeNote: click or drag is decided in screen pixels, at any zoom', () => {
  const draft = { ...createNote(30, 40, {}, NOW, noRandom), width: 4, height: 4 };
  // At 50%, 4 scene units are 2 screen pixels: a slightly moving tap.
  const tap = placeNote(draft, measure, 0.5);
  assert.deepEqual([tap.width, tap.height, tap.minHeight], [NOTE_SIZE, NOTE_SIZE, NOTE_SIZE]);
  // At 200%, 2 scene units are 4 screen pixels: a (tiny) drag.
  const drag = placeNote({ ...draft, width: 2, height: 2 }, measure, 2);
  assert.deepEqual([drag.width, drag.minHeight], [NOTE_MIN_SIZE, NOTE_MIN_SIZE]);
});

test('fitNote: the height follows the text, never below minHeight; the turned top-left corner stays', () => {
  const n: NoteElement = { ...createNote(0, 0, {}, NOW, noRandom), width: 124, minHeight: 100, height: 100 };
  const tall = fitNote({ ...n, text: 'あいうえおかきくけこ'.repeat(10) }, measure);
  assert.equal(tall.height, noteHeight(tall, measure));
  assert.ok(tall.height > 100);
  assert.equal(tall.y, 0);
  assert.equal(fitNote({ ...tall, text: '' }, measure).height, 100);
  assert.equal(fitNote(n, measure), n, 'unchanged notes stay the same object');
  const turned = { ...n, angle: Math.PI / 2 };
  const grown = fitNote({ ...turned, text: 'あ'.repeat(100) }, measure);
  assert.deepEqual(turnedCorner(grown).map(Math.round), turnedCorner(turned).map(Math.round));
});

/** Where a note's top-left corner is on screen once turned. */
function turnedCorner(n: NoteElement): [number, number] {
  const c = [n.x + n.width / 2, n.y + n.height / 2], d = [n.x - c[0], n.y - c[1]], a = n.angle;
  return [c[0] + d[0] * Math.cos(a) - d[1] * Math.sin(a), c[1] + d[0] * Math.sin(a) + d[1] * Math.cos(a)];
}

test('refitNotes: fixes notes whose height is off, null when all fit', () => {
  const n: NoteElement = { ...createNote(0, 0, {}, NOW, noRandom), width: 124, text: 'あいうえおかきくけこ'.repeat(10) };
  const fixed = refitNotes([n], measure);
  assert.ok(fixed);
  assert.equal(fixed[0].height, noteHeight(n, measure));
  assert.equal(refitNotes(fixed, measure), null);
});

test('resizeNote: a dragged height is the new minHeight; the text keeps the note from getting shorter', () => {
  const n: NoteElement = { ...createNote(0, 0, {}, NOW, noRandom), width: 124, text: 'あいうえおかきくけこ'.repeat(4) };
  const textH = NOTE_PADDING * 2 + 4 * 25 + NOTE_DATE_LINE;
  const fit = fitNote(n, measure);
  assert.equal(fit.height, 200);
  // Taller from the bottom: placed height and height grow, top stays.
  const taller = resizeNote({ ...fit, height: 300 }, measure, 's');
  assert.deepEqual([taller.y, taller.height, taller.minHeight], [0, 300, 300]);
  // Shorter than the text from the bottom: stops at the text, the top stays.
  const short = resizeNote({ ...fit, height: 50 }, measure, 's');
  assert.deepEqual([short.y, short.height, short.minHeight], [0, textH, 50]);
  // From the top: the bottom stays where it was.
  const fromTop = resizeNote({ ...fit, y: 150, height: 50 }, measure, 'n');
  assert.deepEqual([fromTop.y + fromTop.height, fromTop.height], [200, textH]);
  // Sideways: the placed height is kept, the text wraps again.
  const narrow = resizeNote({ ...fit, width: 64 }, measure, 'e');
  assert.equal(narrow.minHeight, fit.minHeight);
  assert.equal(narrow.height, noteHeight(narrow, measure));
  assert.ok(narrow.height > fit.height);
  // Never narrower than NOTE_MIN_SIZE; from the left the right edge stays.
  const tiny = resizeNote({ ...fit, x: 120, width: 4 }, measure, 'w');
  assert.deepEqual([tiny.width, tiny.x + tiny.width], [NOTE_MIN_SIZE, 124]);
});

test('datedNow: a copied note is dated now, other elements are left alone', () => {
  const n = createNote(0, 0, {}, 1, noRandom);
  assert.equal(datedNow(n, NOW).createdAt, NOW);
  const r = createElement('rectangle', 0, 0);
  assert.equal(datedNow(r, NOW), r);
});

test('placePasted: pasted notes are dated now', () => {
  const n = createNote(0, 0, {}, 1, noRandom);
  const [p] = placePasted([n], [100, 100], Math.random, NOW);
  assert.equal(p.type, 'note');
  assert.ok(p.type === 'note' && p.createdAt === NOW);
});
