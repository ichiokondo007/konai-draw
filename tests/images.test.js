import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, createImageElement } from '../src/core/elements.js';
import { isImageMime, fitWithin, placementSize, placeImages, computeFileId, pruneFiles } from '../src/core/images.js';

test('isImageMime accepts only the five types', () => {
  for (const t of ['image/png', 'image/jpeg', 'image/svg+xml', 'image/gif', 'image/webp']) assert.ok(isImageMime(t));
  for (const t of ['image/bmp', 'text/plain', '', 'application/json', undefined]) assert.ok(!isImageMime(t));
});
test('fitWithin keeps small images and shrinks the long side to 4096', () => {
  assert.deepEqual(fitWithin(800, 600), { width: 800, height: 600 });
  assert.deepEqual(fitWithin(8192, 4096), { width: 4096, height: 2048 });
  assert.deepEqual(fitWithin(1000, 9000), { width: 455, height: 4096 });
});
test('placementSize keeps natural size, shrinks to 80% of the view, falls back to 200', () => {
  assert.deepEqual(placementSize({ width: 100, height: 50 }, { width: 1000, height: 800 }), { width: 100, height: 50 });
  assert.deepEqual(placementSize({ width: 2000, height: 1000 }, { width: 1000, height: 800 }), { width: 800, height: 400 });
  assert.deepEqual(placementSize({ width: 0, height: 0 }, { width: 1000, height: 800 }), { width: 200, height: 200 });
  assert.deepEqual(placementSize({ width: NaN, height: 10 }, { width: 1000, height: 800 }), { width: 200, height: 200 });
});
test('placeImages centres each image and offsets the next by 20', () => {
  assert.deepEqual(placeImages([{ width: 100, height: 50 }, { width: 10, height: 10 }], [500, 400]),
    [{ x: 450, y: 375 }, { x: 515, y: 415 }]);
});
test('computeFileId is 40 hex chars and depends only on the bytes', async () => {
  const a = await computeFileId(new Uint8Array([1, 2, 3]));
  assert.match(a, /^[0-9a-f]{40}$/);
  assert.equal(a, await computeFileId(new Uint8Array([1, 2, 3])));
  assert.notEqual(a, await computeFileId(new Uint8Array([1, 2, 4])));
});
test('pruneFiles drops entries no image refers to', () => {
  const files = { a: { mimeType: 'image/png', dataURL: 'data:image/png;base64,AA==' }, b: { mimeType: 'image/png', dataURL: 'data:image/png;base64,AQ==' } };
  const els = [createImageElement('a', 0, 0, 10, 10), createImageElement('a', 5, 5, 10, 10), createElement('rectangle', 0, 0)];
  assert.deepEqual(Object.keys(pruneFiles(files, els)), ['a']);
  assert.equal(Object.keys(files).length, 2);
});
test('createImageElement has the shared fields and the file reference', () => {
  const el = createImageElement('abc', 1, 2, 30, 40);
  assert.equal(el.type, 'image'); assert.equal(el.fileId, 'abc');
  assert.deepEqual([el.x, el.y, el.width, el.height, el.opacity, el.angle], [1, 2, 30, 40, 100, 0]);
  assert.ok(el.seed > 0 && typeof el.id === 'string');
});
