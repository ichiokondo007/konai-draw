import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FONTS, DEFAULT_FONT, OLDER_FONT, isFontId, cssFont, fontStack, readCurrentFont, introducesKonaiFont } from '../src/core/fonts.ts';

test('five bundled fonts in a fixed order, konai-font first and the default', () => {
  assert.deepEqual(FONTS.map((f) => f.id), ['konai-font', 'klee-one', 'yusei-magic', 'yomogi', 'zen-kurenaido']);
  assert.deepEqual(FONTS.map((f) => f.label), ['konai-font', 'ペン字', 'マーカー', 'ペン', '筆ペン']);
  assert.equal(DEFAULT_FONT, 'konai-font');
  // Texts in files that name no font were drawn in Yusei Magic, and still are.
  assert.equal(OLDER_FONT, 'yusei-magic');
});
test('isFontId accepts only bundled ids', () => {
  assert.ok(isFontId('yomogi')); assert.ok(isFontId('konai-font')); assert.ok(!isFontId('Yomogi')); assert.ok(!isFontId(5)); assert.ok(!isFontId(undefined));
});
test('konai-font is Excalifont for Latin letters, Xiaolai for Japanese (as Excalidraw); Yusei Magic covers what a font lacks', () => {
  assert.equal(fontStack('konai-font'), '"Excalifont", "Xiaolai", "Yusei Magic", sans-serif');
  assert.equal(cssFont(20, 'konai-font'), '20px "Excalifont", "Xiaolai", "Yusei Magic", sans-serif');
  assert.equal(fontStack('klee-one'), '"Klee One", "Yusei Magic", sans-serif');
  assert.equal(cssFont(20, 'yomogi'), '20px "Yomogi", "Yusei Magic", sans-serif');
  assert.equal(cssFont(20, 'yusei-magic'), '20px "Yusei Magic", sans-serif');
  // Unknown: the older default, as files read it.
  assert.equal(cssFont(12.5, 'nope'), '12.5px "Yusei Magic", sans-serif');
});
test('saved preferences: konai-font becomes the next font once, then what was picked is kept', () => {
  assert.equal(readCurrentFont({ currentFont: 'yomogi' }), 'konai-font');
  assert.ok(introducesKonaiFont({ currentFont: 'yomogi' }));
  assert.equal(readCurrentFont({ currentFont: 'yomogi', konaiFont: true }), 'yomogi');
  assert.ok(!introducesKonaiFont({ konaiFont: true }));
  assert.equal(readCurrentFont({ currentFont: 'nope', konaiFont: true }), 'konai-font');
});
