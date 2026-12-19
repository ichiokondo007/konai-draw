import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PALETTE, PALETTE_MODES, paletteStyle, readPalettePrefs } from '../src/core/palette.ts';

test('Infographic Pastel: eight colours of five steps, light to dark, as given', () => {
  assert.equal(PALETTE.id, 'infographic-pastel');
  assert.deepEqual(PALETTE.hues.map((h) => h.id), ['red', 'skyBlue', 'yellow', 'green', 'purple', 'orange', 'indigo', 'gray']);
  assert.ok(PALETTE.hues.every((h) => h.levels.length === 5 && h.levels.every((c) => /^#[0-9a-f]{6}$/.test(c))));
  assert.deepEqual(PALETTE.hues[1].levels, ['#d6edfc', '#b3e3fc', '#78c5ed', '#1153bf', '#19396c']);
  assert.equal(PALETTE.hues[1].name, 'Sky Blue');
  assert.equal(PALETTE.hues[1].label, '水色');
  assert.equal(PALETTE.neutralText, '#1c212d');
  assert.deepEqual([...PALETTE_MODES], ['single', 'container', 'card', 'badge', 'icon', 'pencil']);
});

test('one colour: steps 1–3 the background, 4–5 the line; with nothing that has a background, always the line', () => {
  assert.deepEqual(paletteStyle('single', 'skyBlue', 2, true), { backgroundColor: '#b3e3fc' });
  assert.deepEqual(paletteStyle('single', 'skyBlue', 4, true), { strokeColor: '#1153bf' });
  assert.deepEqual(paletteStyle('single', 'red', 2, false), { strokeColor: '#feb8c0' });
});

test('the sets: container, card, badge and icon, each with a solid background', () => {
  assert.deepEqual(paletteStyle('container', 'skyBlue', 3, true), { backgroundColor: '#d6edfc', strokeColor: '#b3e3fc', fillStyle: 'solid' });
  assert.deepEqual(paletteStyle('card', 'skyBlue', 1, true), { backgroundColor: '#b3e3fc', strokeColor: '#1153bf', fillStyle: 'solid' });
  assert.deepEqual(paletteStyle('badge', 'green', 5, true), { backgroundColor: '#29974b', strokeColor: '#29974b', fillStyle: 'solid' });
  assert.deepEqual(paletteStyle('icon', 'yellow', 2, true), { backgroundColor: '#fbb005', strokeColor: '#77500a', fillStyle: 'solid' });
  // Lines and texts alone take the set's line.
  assert.deepEqual(paletteStyle('card', 'skyBlue', 1, false), { strokeColor: '#1153bf' });
  // An unknown colour gives nothing.
  assert.deepEqual(paletteStyle('card', 'teal', 1, true), {});
});

test('the palette\'s saved state: open or not and the way, damaged ones the defaults', () => {
  assert.deepEqual(readPalettePrefs({}), { paletteOpen: false, paletteMode: 'single' });
  assert.deepEqual(readPalettePrefs({ paletteOpen: true, paletteMode: 'card' }), { paletteOpen: true, paletteMode: 'card' });
  assert.deepEqual(readPalettePrefs({ paletteOpen: 'yes', paletteMode: 'stripes' }), { paletteOpen: false, paletteMode: 'single' });
});

test('the colour a click means for the fill tool: the clicked one, or a set\'s background', async () => {
  const { paletteColor } = await import('../src/core/palette.ts');
  assert.equal(paletteColor('single', 'skyBlue', 2), '#b3e3fc');
  assert.equal(paletteColor('single', 'skyBlue', 5), '#19396c');
  assert.equal(paletteColor('card', 'skyBlue', 5), '#b3e3fc');
  assert.equal(paletteColor('icon', 'green', 1), '#77da8a');
  assert.equal(paletteColor('card', 'teal', 1), null);
});
