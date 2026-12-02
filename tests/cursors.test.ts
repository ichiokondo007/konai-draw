import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { toolCursor, CROSSHAIR } from '../src/core/cursors.ts';

// The drawing tools used the system 'crosshair' cursor, which on the owner's GNOME Wayland desktop
// left the pointer invisible over the canvas. The page now draws its own cross.

test('drawing tools use the page-drawn cross with its hotspot in the middle', () => {
  for (const tool of ['rectangle', 'diamond', 'ellipse', 'arrow', 'line', 'freedraw', 'eraser']) {
    assert.equal(toolCursor(tool), CROSSHAIR, tool);
  }
  assert.match(CROSSHAIR, /^url\("data:image\/svg\+xml,[^"]+"\) 12 12, crosshair$/);
});
test('selection and text keep their usual cursors', () => {
  assert.equal(toolCursor('selection'), 'default');
  assert.equal(toolCursor('text'), 'text');
});
test('the fill tool shows a page-drawn bucket, the cross where image cursors fail', async () => {
  const { FILL_CURSOR } = await import('../src/core/cursors.ts');
  assert.equal(toolCursor('fill'), FILL_CURSOR);
  assert.notEqual(FILL_CURSOR, CROSSHAIR);
  assert.match(FILL_CURSOR, /^url\("data:image\/svg\+xml,[^"]+"\) 5 22, crosshair$/);
  const svg = decodeURIComponent(FILL_CURSOR.match(/data:image\/svg\+xml,([^"]+)/)?.[1] ?? '');
  assert.match(svg, /width="24" height="24"/);
  assert.match(svg, /stroke="#fff"/);
});
test('the hand tool shows an open hand', () => {
  assert.equal(toolCursor('hand'), 'grab');
});
test('the cross is a 24px image, dark with a light outline so it shows on any fill', () => {
  const svg = decodeURIComponent(CROSSHAIR.match(/data:image\/svg\+xml,([^"]+)/)![1]);
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="24" height="24"/);
  assert.match(svg, /stroke="#fff"/);
  assert.match(svg, /stroke="#23272b"/);
});
/** The page's script: the entry and the editor modules. */
const pageCode = () => ['app.ts', ...readdirSync(new URL('../src/editor/', import.meta.url)).filter((f) => f.endsWith('.ts')).map((f) => `editor/${f}`)]
  .map((f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')).join('\n');

test('the canvas never asks for the system crosshair directly', () => {
  const code = pageCode();
  assert.deepEqual(code.match(/['"]crosshair['"]/g) ?? [], []);
});
test('the rotation cursor is a page-drawn arrow with a grab fallback', async () => {
  const { ROTATE } = await import('../src/core/cursors.ts');
  assert.match(ROTATE, /^url\("data:image\/svg\+xml,[^"]+"\) 12 12, grab$/);
});
