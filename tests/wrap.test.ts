import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wrapText } from '../src/core/wrap.ts';

/** Every character (grapheme) is 10 wide. */
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const measure = (line: string): number => Array.from(graphemes.segment(line)).length * 10;

test('wrapText: empty text is one empty line', () => {
  assert.deepEqual(wrapText('', 100, measure), ['']);
});

test('wrapText: text that fits stays on one line', () => {
  assert.deepEqual(wrapText('hello', 100, measure), ['hello']);
  assert.deepEqual(wrapText('0123456789', 100, measure), ['0123456789']);
});

test('wrapText: Japanese wraps one character at a time', () => {
  assert.deepEqual(wrapText('あいうえおかきくけこさし', 50, measure), ['あいうえお', 'かきくけこ', 'さし']);
});

test('wrapText: English wraps at words, and the space at the start of the next line is dropped', () => {
  assert.deepEqual(wrapText('one two three four', 100, measure), ['one two', 'three four']);
  assert.deepEqual(wrapText('ab cd', 20, measure), ['ab', 'cd']);
});

test('wrapText: a word wider than the line is split by characters', () => {
  assert.deepEqual(wrapText('abcdefghijkl', 50, measure), ['abcde', 'fghij', 'kl']);
  // A long word after a short one starts on its own line, then splits.
  assert.deepEqual(wrapText('hi abcdefghijkl', 50, measure), ['hi', 'abcde', 'fghij', 'kl']);
});

test('wrapText: Japanese and English mixed', () => {
  assert.deepEqual(wrapText('今日はmeetingです', 60, measure), ['今日は', 'meetin', 'gです']);
  assert.deepEqual(wrapText('これはpenです', 50, measure), ['これは', 'penです']);
  assert.deepEqual(wrapText('明日 review する', 80, measure), ['明日', 'review す', 'る']);
});

test('wrapText: newlines start new paragraphs, empty ones kept', () => {
  assert.deepEqual(wrapText('a\n\nb', 100, measure), ['a', '', 'b']);
  assert.deepEqual(wrapText('abc def\nghi', 30, measure), ['abc', 'def', 'ghi']);
  assert.deepEqual(wrapText('a\n', 100, measure), ['a', '']);
});

test('wrapText: spaces at the start of a paragraph stay, only wrapped lines lose them', () => {
  assert.deepEqual(wrapText('  ab', 100, measure), ['  ab']);
  assert.deepEqual(wrapText('ab    cd', 40, measure), ['ab', 'cd']);
});

test('wrapText: a character wider than the line still gets a line of its own', () => {
  assert.deepEqual(wrapText('あい', 5, measure), ['あ', 'い']);
  assert.deepEqual(wrapText('ab', 0, measure), ['a', 'b']);
});

test('wrapText: characters outside the BMP are not split', () => {
  assert.deepEqual(wrapText('𠮷𠮷𠮷', 20, measure), ['𠮷𠮷', '𠮷']);
});

// Lines break where Chromium breaks them in the note's text box (white-space: pre-wrap, line-break: strict).

test('wrapText: closing punctuation never starts a line; it takes the character before along', () => {
  assert.deepEqual(wrapText('あいうえ。かき', 40, measure), ['あいう', 'え。かき']);
  assert.deepEqual(wrapText('あいうえ、かき', 40, measure), ['あいう', 'え、かき']);
  assert.deepEqual(wrapText('あいうえ！か', 40, measure), ['あいう', 'え！か']);
  assert.deepEqual(wrapText('あい」。か', 30, measure), ['あ', 'い」。', 'か']);
  assert.deepEqual(wrapText('ab cd.', 50, measure), ['ab', 'cd.']);
});

test('wrapText: small kana and the long vowel mark never start a line', () => {
  assert.deepEqual(wrapText('あいうしょ', 40, measure), ['あいう', 'しょ']);
  assert.deepEqual(wrapText('あいうラー', 40, measure), ['あいう', 'ラー']);
  assert.deepEqual(wrapText('あいうきっと', 40, measure), ['あいう', 'きっと']);
});

test('wrapText: an opening bracket never ends a line; it goes with the character after', () => {
  assert.deepEqual(wrapText('あいう「えお」', 40, measure), ['あいう', '「えお」']);
  assert.deepEqual(wrapText('あいう（え）', 40, measure), ['あいう', '（え）']);
});

test("wrapText: ASCII words joined by ' . / stay one word", () => {
  assert.deepEqual(wrapText('ab e.g. cd', 60, measure), ['ab', 'e.g.', 'cd']);
  assert.deepEqual(wrapText('see a/b/c', 60, measure), ['see', 'a/b/c']);
  assert.deepEqual(wrapText("ab it's", 50, measure), ['ab', "it's"]);
});

test('wrapText: a line may break after a hyphen, never before it', () => {
  assert.deepEqual(wrapText('ab cd-ef', 50, measure), ['ab', 'cd-ef']);
  assert.deepEqual(wrapText('ab-cdef', 50, measure), ['ab-', 'cdef']);
  assert.deepEqual(wrapText('abc-def', 50, measure), ['abc-', 'def']);
});

test('wrapText: letters with accents are word characters', () => {
  assert.deepEqual(wrapText('ab café', 60, measure), ['ab', 'café']);
  assert.deepEqual(wrapText('ab cafe\u0301', 60, measure), ['ab', 'cafe\u0301']);
});

test('wrapText: emoji sequences and combining marks are never split', () => {
  assert.deepEqual(wrapText('ab\u{1F468}\u200D\u{1F469}\u200D\u{1F467}', 20, measure), ['ab', '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}']);
  assert.deepEqual(wrapText('e\u0301e\u0301e\u0301', 20, measure), ['e\u0301e\u0301', 'e\u0301']);
  // Even when one is wider than the line.
  assert.deepEqual(wrapText('\u{1F44D}\u{1F3FD}\u{1F44D}\u{1F3FD}', 5, measure), ['\u{1F44D}\u{1F3FD}', '\u{1F44D}\u{1F3FD}']);
  assert.deepEqual(wrapText('\u{1F468}\u200D\u{1F469}', 5, measure), ['\u{1F468}\u200D\u{1F469}']);
  assert.deepEqual(wrapText('e\u0301e\u0301', 5, measure), ['e\u0301', 'e\u0301']);
});

test('wrapText: a no-break space holds the words around it together', () => {
  assert.deepEqual(wrapText('ab cd\u00a0ef', 50, measure), ['ab', 'cd\u00a0ef']);
});

test('wrapText: spaces hang past the line end, so they never wrap to a line of their own', () => {
  assert.deepEqual(wrapText('ab cd ', 50, measure), ['ab cd ']);
  assert.deepEqual(wrapText('abcde  fg', 50, measure), ['abcde', 'fg']);
});

test('wrapText: between ASCII characters a line may break after ? and before a bracket after punctuation', () => {
  assert.deepEqual(wrapText('ab?cd', 30, measure), ['ab?', 'cd']);
  assert.deepEqual(wrapText('x ab!cd', 50, measure), ['x', 'ab!cd'], 'but not after !');
  assert.deepEqual(wrapText('ab.(cd)', 40, measure), ['ab.', '(cd)']);
  // An ellipsis lets the line break before a word.
  assert.deepEqual(wrapText('あ…abc', 30, measure), ['あ…', 'abc']);
});
