import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LINE_HEIGHT } from '../src/core/elements.ts';
import { NOTE_COLORS, NOTE_DATE_LINE, NOTE_PADDING, NOTE_SIZE, createNote, noteDate, noteHeight, noteLines } from '../src/core/wrap.ts';
import { parse, serialize } from '../src/core/scene.ts';
import { STYLE_SECTIONS, ELEMENT_TYPES } from '../src/core/elements.ts';
import { DEFAULT_FONT } from '../src/core/fonts.ts';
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
  assert.deepEqual(STYLE_SECTIONS.note, ['strokeColor', 'backgroundColor', 'fontFamily', 'roughness', 'rounded', 'opacity']);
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
  assert.equal(n.fontFamily, DEFAULT_FONT);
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
