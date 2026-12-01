import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PALETTE, RECENT_LIMIT, inPalette, normalizeHex, isHexColor, hexToHsl, hslToHex, shades, isGreyFamily, addRecent, readRecentColors, paletteFor,
} from '../src/core/color.ts';

test('the palette is the fifteen colours of the design, in three rows of five', () => {
  assert.deepEqual(PALETTE.map((c) => c.color), [
    'transparent', '#ffffff', '#ced4da', '#868e96', '#1e1e1e',
    '#e03131', '#f08c00', '#fab005', '#2f9e44', '#0c8599',
    '#1971c2', '#3b5bdb', '#9c36b5', '#e64980', '#a0522d',
  ]);
  assert.deepEqual(PALETTE.map((c) => c.name), ['透明', '白', '薄い灰', '灰', '黒', '赤', 'オレンジ', '黄', '緑', '青緑', '青', '藍', '紫', 'ピンク', '茶']);
  for (const c of PALETTE) assert.ok(c.color === 'transparent' || isHexColor(c.color), c.color);
});

test('the line colour never offers transparent; the background does', () => {
  assert.equal(paletteFor(false).length, 15);
  assert.equal(paletteFor(true).length, 14);
  assert.ok(!paletteFor(true).some((c) => c.color === 'transparent'));
  assert.equal(paletteFor(true)[0].color, '#ffffff');
});

test('normalizeHex takes #rgb and #rrggbb, with or without #, any case, and gives #rrggbb lowercase', () => {
  assert.equal(normalizeHex('#ABC'), '#aabbcc');
  assert.equal(normalizeHex('abc'), '#aabbcc');
  assert.equal(normalizeHex('#1971C2'), '#1971c2');
  assert.equal(normalizeHex('1971c2'), '#1971c2');
  assert.equal(normalizeHex('  #e03131 '), '#e03131');
  for (const bad of ['', '#', '#ab', '#abcd', '#abcde', '#abcdefa', 'xyz', '#ggg', 'red', '##abc', 'transparent', '#12 345', '0x1971c2']) {
    assert.equal(normalizeHex(bad), null, bad);
  }
});

test('isHexColor is true only for the normalised form', () => {
  assert.ok(isHexColor('#1971c2'));
  for (const bad of ['#1971C2', '1971c2', '#abc', 'transparent', '', null, undefined, 3, {}]) assert.ok(!isHexColor(bad), String(bad));
});

test('hex and HSL convert both ways', () => {
  assert.deepEqual(hexToHsl('#ff0000'), { h: 0, s: 100, l: 50 });
  assert.deepEqual(hexToHsl('#ffffff'), { h: 0, s: 0, l: 100 });
  assert.deepEqual(hexToHsl('#000000'), { h: 0, s: 0, l: 0 });
  assert.equal(hslToHex({ h: 120, s: 100, l: 25 }), '#008000');
  assert.equal(hslToHex({ h: 240, s: 100, l: 50 }), '#0000ff');
  // Every palette colour comes back as itself.
  for (const { color } of PALETTE) if (color !== 'transparent') assert.equal(hslToHex(hexToHsl(color)), color, color);
});

test('shades: the same hue and saturation at L 90, 75, the colour itself, 40 and 25', () => {
  const blue = shades('#1971c2');
  assert.equal(blue.length, 5);
  assert.equal(blue[2], '#1971c2');
  const { h, s } = hexToHsl('#1971c2');
  const ls = blue.map((c) => hexToHsl(c).l);
  assert.ok(Math.abs(ls[0] - 90) <= 1 && Math.abs(ls[1] - 75) <= 1 && Math.abs(ls[3] - 40) <= 1 && Math.abs(ls[4] - 25) <= 1, JSON.stringify(ls));
  for (const i of [0, 1, 3, 4]) {
    const hsl = hexToHsl(blue[i]);
    assert.ok(Math.abs(hsl.h - h) <= 2 && Math.abs(hsl.s - s) <= 3, `${blue[i]} ${JSON.stringify(hsl)}`);
  }
  for (const c of shades('#1971c2')) assert.ok(isHexColor(c));
});

test('shades of transparent, white and the greys are greys', () => {
  for (const c of ['transparent', '#ffffff', '#ced4da', '#868e96', '#1e1e1e']) {
    assert.ok(isGreyFamily(c), c);
    const list = shades(c);
    assert.equal(list.length, 5, c);
    for (const shade of list) assert.ok(hexToHsl(shade).s <= 15, `${c} → ${shade}`);
  }
  assert.deepEqual(shades('transparent'), shades('#ffffff'));
  assert.equal(shades('#868e96')[2], '#868e96');
  assert.ok(!isGreyFamily('#e03131'));
  // A damaged colour gives the greys, never a throw.
  assert.equal(shades('nonsense').length, 5);
});

test('addRecent: newest first, no duplicates, five at most, only colours outside the palette', () => {
  let r: string[] = [];
  r = addRecent(r, '#123456');
  assert.deepEqual(r, ['#123456']);
  r = addRecent(r, '#1971c2'); // a palette colour
  assert.deepEqual(r, ['#123456']);
  r = addRecent(r, 'transparent');
  assert.deepEqual(r, ['#123456']);
  for (const c of ['#000001', '#000002', '#000003', '#000004', '#000005']) r = addRecent(r, c);
  assert.deepEqual(r, ['#000005', '#000004', '#000003', '#000002', '#000001']);
  assert.equal(r.length, RECENT_LIMIT);
  r = addRecent(r, '#000002');
  assert.deepEqual(r, ['#000002', '#000005', '#000004', '#000003', '#000001']);
  // Upper case and short forms are the same colour.
  r = addRecent(r, '#ABCDEF');
  assert.equal(r[0], '#abcdef');
  r = addRecent(r, '#abcdef');
  assert.equal(r.filter((c) => c === '#abcdef').length, 1);
  // Not a colour: no change.
  assert.deepEqual(addRecent(r, 'nope'), r);
  assert.ok(inPalette('#E03131') && !inPalette('#e03132'));
});

test('readRecentColors keeps only good saved colours', () => {
  assert.deepEqual(readRecentColors({ recentColors: ['#123456', '#ABCDEF'] }), ['#123456', '#abcdef']);
  for (const bad of [{}, { recentColors: 'x' }, { recentColors: null }, { recentColors: { 0: '#123456' } }, { recentColors: 5 }]) {
    assert.deepEqual(readRecentColors(bad), [], JSON.stringify(bad));
  }
  assert.deepEqual(readRecentColors({ recentColors: [1, null, 'red', '#1971c2', '#123456', '#123456', 'transparent', {}, '#111111', '#222222', '#333333', '#444444', '#555555'] }),
    ['#123456', '#111111', '#222222', '#333333', '#444444']);
});

test('normalizeHex takes full-width input (Japanese IME) as typed in half width', () => {
  assert.equal(normalizeHex('ＦＦ００００'), '#ff0000');
  assert.equal(normalizeHex('＃ｆｆ０'), '#ffff00');
  assert.equal(normalizeHex('　＃１９７１ｃ２　'), '#1971c2');
  assert.equal(normalizeHex('＃ｇｇｇ'), null);
});

test('shades of a near-white or near-black colour are neutral greys, not vivid tints', () => {
  for (const c of ['#fefffe', '#010000']) {
    const list = shades(c);
    assert.equal(list[2], c);
    for (const i of [0, 1, 3, 4]) {
      const shade = list[i];
      const [r, g, b] = [1, 3, 5].map((k) => shade.slice(k, k + 2));
      assert.ok(r === g && g === b, `${c} → ${shade}`);
    }
  }
  // A greyish colour is a grey too.
  for (const shade of shades('#868e96')) if (shade !== '#868e96') assert.equal(hexToHsl(shade).s, 0, shade);
});

test('shades of a saturated colour keep its hue and saturation', () => {
  const { h, s } = hexToHsl('#e03131');
  assert.deepEqual(shades('#e03131'), [90, 75, null, 40, 25].map((l) => (l === null ? '#e03131' : hslToHex({ h, s, l }))));
});
