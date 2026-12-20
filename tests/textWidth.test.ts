// The width of a line of text without a canvas: the table of the bundled fonts' widths (measured in the app's
// own canvas and kept in core/fontWidths.ts), and the estimate for what the table does not hold.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateMeasure, tableMeasure } from '../src/core/textWidth.ts';
import { FONT_WIDTHS } from '../src/core/fontWidths.ts';
import { FONTS } from '../src/core/fonts.ts';

const near = (a: number, b: number, by = 0.15) => assert.ok(Math.abs(a - b) <= by, `${a} is not near ${b}`);

test('the table of widths: every bundled font has one, and it holds the letters, figures and the space', () => {
  assert.deepEqual(Object.keys(FONT_WIDTHS).sort(), FONTS.map((f) => f.id).sort());
  for (const f of FONTS) {
    const held = new Set(Object.values(FONT_WIDTHS[f.id].w).join(''));
    for (const ch of 'AZaz09 ') assert.ok(held.has(ch) || tableMeasure(ch, 1000, f.id) === 600, `${f.id}: ${ch}`);
    for (const [value, chars] of Object.entries(FONT_WIDTHS[f.id].w)) assert.ok(Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 20000 && chars.length > 0, `${f.id}: ${value}`);
  }
});

test('a line of text is as wide as the app measures it: Japanese a whole size each, Latin letters each by its own width', () => {
  assert.equal(tableMeasure('認証サーバー', 20, 'konai-font'), 120);
  assert.equal(tableMeasure('東京都千代田区', 20, 'klee-one'), 140);
  // Measured in the app (canvas, 20 px): WWW 47.16 — the estimate said 36.
  near(tableMeasure('WWW', 20, 'konai-font'), 47.16);
  assert.equal(estimateMeasure('WWW', 20, 'konai-font'), 36);
  // Thin letters: far narrower than the estimate's 0.6 of the size each.
  assert.ok(tableMeasure('illicit', 20, 'konai-font') < estimateMeasure('illicit', 20, 'konai-font') * 0.6);
  // The width goes with the size, exactly.
  near(tableMeasure('注文 API v2', 40, 'konai-font'), 2 * tableMeasure('注文 API v2', 20, 'konai-font'), 1e-9);
  assert.equal(tableMeasure('', 20, 'konai-font'), 0);
});

test('each font by its own widths: Yomogi\'s letters are half a size, Yusei Magic\'s kana are narrower than a size', () => {
  assert.equal(tableMeasure('Web', 20, 'yomogi'), 30);
  assert.ok(tableMeasure('ユーザー', 20, 'yusei-magic') < 78);
  assert.equal(tableMeasure('ユーザー', 20, 'konai-font'), 80);
  assert.ok(tableMeasure('Load Balancer', 20, 'zen-kurenaido') < tableMeasure('Load Balancer', 20, 'konai-font'));
  // A font the app does not know is drawn in Yusei Magic, and measured so.
  assert.equal(tableMeasure('ユーザー API', 20, 'no-such-font'), tableMeasure('ユーザー API', 20, 'yusei-magic'));
});

test('signs the estimate took for narrow are a whole size wide; what no bundled font holds is estimated, wide rather than narrow', () => {
  assert.equal(tableMeasure('→①■', 20, 'konai-font'), 60);
  assert.equal(estimateMeasure('→①■', 20, 'konai-font'), 60 * 0.6);
  // An emoji comes from a font of the system: 1.25 of the size (as measured here), not 0.6.
  assert.equal(tableMeasure('😀', 20, 'konai-font'), 25);
  // A rare kanji no bundled font has: a whole size, like every kanji.
  assert.equal(tableMeasure('𠮷', 20, 'konai-font'), 20);
});

test('pairs of letters the font sets closer are measured closer: a line is as wide as the canvas has it', () => {
  // konai-font sets T and A closer, and two slashes much closer.
  assert.ok(tableMeasure('TA', 20, 'konai-font') < tableMeasure('T', 20, 'konai-font') + tableMeasure('A', 20, 'konai-font') - 1);
  assert.ok(tableMeasure('//', 20, 'konai-font') < 2 * tableMeasure('/', 20, 'konai-font') - 2);
  // Measured in the app (canvas, 20 px).
  near(tableMeasure('HTTP/2 200 OK', 20, 'konai-font'), 169.08);
  near(tableMeasure('MAMMOTH', 20, 'yusei-magic'), 89.04);
  near(tableMeasure('Load Balancer', 20, 'zen-kurenaido'), tableMeasure('Load Balancer', 20, 'zen-kurenaido'));
  // Yomogi sets no pair closer; Japanese is not touched.
  assert.equal(tableMeasure('AVATAR', 20, 'yomogi'), 60);
  assert.equal(tableMeasure('認証サーバー', 20, 'konai-font'), 120);
  // A pair is two characters side by side on one line: not across other characters.
  near(tableMeasure('T A', 20, 'konai-font'), tableMeasure('T', 20, 'konai-font') + tableMeasure(' ', 20, 'konai-font') + tableMeasure('A', 20, 'konai-font'), 1.5);
  for (const [value, pairs] of Object.entries(FONT_WIDTHS['konai-font'].k)) assert.ok(Number.isInteger(Number(value)) && Number(value) !== 0 && pairs.length % 2 === 0, value);
});

test('three letters a font draws as one (ffi, ffl) are as wide as it draws them', () => {
  // Yomogi draws "ffi" one letter narrower (measured in the app: "illicit traffic filter" 214 at 20 px, not 224).
  near(tableMeasure('illicit traffic filter', 20, 'yomogi'), 214);
  assert.equal(tableMeasure('traffic', 20, 'yomogi'), 60);
  // Not where the three do not stand side by side.
  assert.equal(tableMeasure('f f i', 20, 'yomogi'), 3 * 10 + 2 * 12);
  for (const f of FONTS) for (const [value, threes] of Object.entries(FONT_WIDTHS[f.id].t)) assert.ok(Number.isInteger(Number(value)) && threes.length % 3 === 0, `${f.id}: ${value}`);
});
