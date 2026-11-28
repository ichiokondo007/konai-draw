import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { placeTooltip } from '../src/core/tooltip.ts';

const read = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
/** The page's script: the entry and the editor modules. */
const pageCode = () => ['app.ts', ...readdirSync(new URL('../src/editor/', import.meta.url)).filter((f) => f.endsWith('.ts')).map((f) => `editor/${f}`)].map(read).join('\n');

// Native tooltips (the title attribute) open a separate popup window. On GNOME Wayland the
// mouse cursor can vanish when the pointer goes from such a tooltip back to the canvas, so the
// page draws its own tooltips instead.
test('no element in the page uses a native title tooltip', () => {
  const html = read('index.html').replace(/<title>[^<]*<\/title>/, '');
  assert.deepEqual(html.match(/\stitle=/g) ?? [], []);
});
test('the script never gives an element a native title tooltip', () => {
  const code = pageCode();
  // document.title is the window title, not a tooltip; it is the only .title assignment allowed.
  assert.deepEqual([...code.matchAll(/([\w.]+)\.title\s*=(?!=)/g)].map((m) => m[1]).filter((who) => who !== 'document'), []);
  assert.deepEqual(code.match(/setAttribute\(\s*['"]title['"]/g) ?? [], []);
});

const viewport = { width: 1280, height: 800 };

test('a tooltip sits centred below the button it explains', () => {
  const anchor = { left: 100, top: 240, right: 130, bottom: 270 };
  assert.deepEqual(placeTooltip(anchor, { width: 60, height: 24 }, viewport), { left: 85, top: 276 });
});
test('a tooltip stays inside the window on the left and right', () => {
  assert.equal(placeTooltip({ left: 2, top: 10, right: 20, bottom: 30 }, { width: 80, height: 24 }, viewport).left, 4);
  assert.equal(placeTooltip({ left: 1260, top: 10, right: 1278, bottom: 30 }, { width: 80, height: 24 }, viewport).left, 1196);
});
test('a tooltip goes above the button when there is no room below', () => {
  const anchor = { left: 100, top: 760, right: 130, bottom: 790 };
  assert.deepEqual(placeTooltip(anchor, { width: 60, height: 24 }, viewport), { left: 85, top: 730 });
});
