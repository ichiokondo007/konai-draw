import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, createImageElement, sizeFromDrag } from '../src/core/elements.ts';
import type { StylePatch } from '../src/core/types.ts';
import { makeClipboard, readClipboard, placePasted, pickStyle, applyStyleTo, CLIPBOARD_TYPE } from '../src/core/clipboard.ts';

test('clipboard round-trips elements and only the pictures they use', () => {
  const rect = sizeFromDrag(createElement('rectangle', 0, 0), 0, 0, 50, 40);
  const img = createImageElement('f1', 10, 10, 20, 20);
  const files = { f1: { mimeType: 'image/png', dataURL: 'data:image/png;base64,AA==' }, f2: { mimeType: 'image/png', dataURL: 'data:image/png;base64,BB==' } };
  const text = makeClipboard([rect, img], files);
  assert.equal(CLIPBOARD_TYPE, 'konai-draw/clipboard');
  assert.equal(JSON.parse(text).type, 'konai-draw/clipboard');
  assert.equal(JSON.parse(text).version, 1);
  assert.deepEqual(Object.keys(JSON.parse(text).files), ['f1']);
  const back = readClipboard(text)!;
  assert.deepEqual(back.elements, [rect, img]);
  assert.deepEqual(Object.keys(back.files), ['f1']);
});
test('foreign or broken clipboard text reads as null', () => {
  for (const t of ['', 'hello', '42', 'null', '{"type":"konai-draw","elements":[]}', '{"type":"konai-draw/clipboard","elements":"x"}', '{"type":"konai-draw/clipboard","elements":[{"type":"blob"}]}', '{"type":"konai-draw/clipboard","elements":[]}']) {
    assert.equal(readClipboard(t), null, t);
  }
});
test('pasted elements are centred on the point with fresh ids and seeds', () => {
  const a = sizeFromDrag(createElement('rectangle', 0, 0), 0, 0, 40, 20);
  const [p] = placePasted([a], [100, 100]);
  assert.deepEqual([p.x, p.y, p.width, p.height], [80, 90, 40, 20]);
  assert.notEqual(p.id, a.id);
  assert.notEqual(p.seed, a.seed);
});
test('style picks only style fields and applies only what the type shows', () => {
  const rect = createElement('rectangle', 0, 0, { strokeColor: '#e03131', backgroundColor: '#a5d8ff', strokeWidth: 4, rounded: false });
  const style: StylePatch & Record<string, unknown> = pickStyle(rect);
  assert.equal(style.x, undefined);
  assert.equal(style.id, undefined);
  assert.equal(style.strokeColor, '#e03131');
  assert.equal(style.fontFamily, undefined);
  const text = { ...createElement('text', 0, 0), fontFamily: 'yomogi' };
  const t2 = applyStyleTo(text, { ...style, fontFamily: 'zen-kurenaido' });
  assert.equal(t2.strokeColor, '#e03131');
  assert.equal(t2.backgroundColor, text.backgroundColor);
  assert.equal(t2.strokeWidth, text.strokeWidth);
  assert.equal(t2.fontFamily, 'zen-kurenaido');
  assert.equal(pickStyle(text).fontFamily, 'yomogi');
  assert.equal(applyStyleTo(text, pickStyle(text)), text);
  const line = applyStyleTo(createElement('line', 0, 0), style);
  assert.equal(line.strokeWidth, 4);
  assert.equal(line.rounded, true);
  assert.equal(line.backgroundColor, 'transparent');
});
test('style is taken only from what the source type shows', () => {
  const img = { ...createImageElement('f1', 0, 0, 10, 10), opacity: 50 };
  assert.deepEqual(pickStyle(img), { opacity: 50 });
  const rect = createElement('rectangle', 0, 0, { strokeColor: '#e03131', backgroundColor: '#a5d8ff' });
  const r2 = applyStyleTo(rect, pickStyle(img));
  assert.equal(r2.strokeColor, '#e03131');
  assert.equal(r2.backgroundColor, '#a5d8ff');
  assert.equal(r2.opacity, 50);
});
test('paste centres the rotated outline', async () => {
  const { outerBounds, unionOuterBounds, centerOf } = await import('../src/core/rotate.ts');
  const r = { ...sizeFromDrag(createElement('rectangle', 0, 0), 0, 0, 100, 40), angle: Math.PI / 2 };
  const [p] = placePasted([r], [500, 500]);
  const b = outerBounds(p);
  assert.ok(Math.abs(b.x + b.width / 2 - 500) < 1e-9 && Math.abs(b.y + b.height / 2 - 500) < 1e-9);
  assert.deepEqual(centerOf(p).map((v) => Math.round(v * 1e6) / 1e6), [500, 500]);
  const tilted = { ...sizeFromDrag(createElement('rectangle', 0, 0), 0, 0, 100, 40), angle: Math.PI / 4 };
  const plain = sizeFromDrag(createElement('rectangle', 0, 0), 300, 0, 340, 20);
  const u = unionOuterBounds(placePasted([tilted, plain], [500, 500]))!;
  assert.ok(Math.abs(u.x + u.width / 2 - 500) < 1e-9 && Math.abs(u.y + u.height / 2 - 500) < 1e-9, JSON.stringify(u));
});

test('pasted copies carry no key; the clipboard text itself may', () => {
  const a = { ...sizeFromDrag(createElement('rectangle', 0, 0), 0, 0, 40, 20), key: 'api' };
  const [p] = placePasted([a], [100, 100]);
  assert.ok(!('key' in p));
  assert.equal(a.key, 'api');
  const read = readClipboard(makeClipboard([a], {}));
  assert.ok(read && !('key' in placePasted(read.elements, [0, 0])[0]));
});
