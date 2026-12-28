// The drawing named when konai-draw is started (core/startArgs.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileArgument, fileArguments } from '../src/core/startArgs.ts';

test('a packaged konai-draw takes the first word that is no switch as the drawing', () => {
  assert.equal(fileArgument(['/opt/konai-draw/konai-draw', '/home/me/図 1.konai'], false), '/home/me/図 1.konai');
  assert.equal(fileArgument(['C:\\Program Files\\konai-draw\\konai-draw.exe', 'C:\\Users\\me\\図 1.konai'], false), 'C:\\Users\\me\\図 1.konai');
  assert.equal(fileArgument(['konai-draw', 'a.konai', 'b.konai'], false), 'a.konai');
});

test('switches are no drawings, wherever they stand (the launcher adds its own)', () => {
  assert.equal(fileArgument(['konai-draw', '--no-sandbox', 'a.konai'], false), 'a.konai');
  assert.equal(fileArgument(['konai-draw', 'a.konai', '--no-sandbox', '--ozone-platform=headless'], false), 'a.konai');
  assert.equal(fileArgument(['konai-draw', '--no-sandbox'], false), null);
  assert.equal(fileArgument(['konai-draw', ''], false), null);
  assert.equal(fileArgument(['konai-draw'], false), null);
});

test('run from the repository, the first word is the app itself', () => {
  assert.equal(fileArgument(['electron', '.'], true), null);
  assert.equal(fileArgument(['electron', '.', 'a.konai'], true), 'a.konai');
  assert.equal(fileArgument(['electron', '--ozone-platform=headless', 'scripts/open/main.cjs', 'a.konai'], true), 'a.konai');
  assert.equal(fileArgument(['electron', '--ozone-platform=headless', 'scripts/smoke/main.cjs'], true), null);
});

test('every drawing named is told, in order: the first is the one opened, the others are counted', () => {
  assert.deepEqual(fileArguments(['konai-draw', 'a.konai', '--no-sandbox', 'b.konai', 'file:///home/me/c.konai'], false), ['a.konai', 'b.konai', 'file:///home/me/c.konai']);
  assert.deepEqual(fileArguments(['electron', '.', 'a.konai', 'b.konai'], true), ['a.konai', 'b.konai']);
  assert.deepEqual(fileArguments(['electron', '.'], true), []);
  assert.deepEqual(fileArguments(['konai-draw', '--no-sandbox'], false), []);
});
