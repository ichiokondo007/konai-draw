import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FONTS, DEFAULT_FONT, isFontId, cssFont } from '../src/core/fonts.js';

test('three bundled fonts in a fixed order', () => {
  assert.deepEqual(FONTS.map((f) => f.id), ['yusei-magic', 'yomogi', 'zen-kurenaido']);
  assert.deepEqual(FONTS.map((f) => f.family), ['Yusei Magic', 'Yomogi', 'Zen Kurenaido']);
  assert.deepEqual(FONTS.map((f) => f.label), ['マーカー', 'ペン', '筆ペン']);
  assert.equal(DEFAULT_FONT, 'yusei-magic');
});
test('isFontId accepts only bundled ids', () => {
  assert.ok(isFontId('yomogi')); assert.ok(!isFontId('Yomogi')); assert.ok(!isFontId(5)); assert.ok(!isFontId(undefined));
});
test('cssFont names the font with Yusei Magic as the fallback', () => {
  assert.equal(cssFont(20, 'yomogi'), '20px "Yomogi", "Yusei Magic", sans-serif');
  assert.equal(cssFont(12.5, 'nope'), '12.5px "Yusei Magic", "Yusei Magic", sans-serif');
});
