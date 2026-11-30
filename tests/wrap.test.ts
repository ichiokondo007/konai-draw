import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wrapText } from '../src/core/wrap.ts';

/** Every character is 10 wide. */
const measure = (line: string): number => Array.from(line).length * 10;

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
