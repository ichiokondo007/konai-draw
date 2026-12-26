import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aboutBox, REPOSITORY_URL } from '../src/core/about.ts';

test('the about box names the app, its version and its licence', () => {
  const box = aboutBox({ version: '0.4.0 (a3b2a9b, 2026-12-27)', electron: '45.5.0', chrome: '140.0.1', node: '22.20.0' });
  assert.equal(box.title, 'konai-draw について');
  assert.equal(box.message, 'konai-draw\nバージョン 0.4.0 (a3b2a9b, 2026-12-27)');
  assert.match(box.detail, /手書き風の簡単なドローソフト/);
  assert.match(box.detail, /Electron 45\.5\.0 \/ Chromium 140\.0\.1 \/ Node\.js 22\.20\.0/);
  assert.match(box.detail, /MIT License © 2026 KD/);
  assert.ok(box.detail.includes(REPOSITORY_URL));
  assert.deepEqual(box.buttons, ['OK', 'バージョンをコピー', 'GitHub を開く']);
  assert.equal(box.defaultId, 0); assert.equal(box.cancelId, 0);
  assert.equal(box.copyVersion, 1);
  assert.equal(box.openRepository, 2);
});
test('the repository is the public GitHub one', () => {
  assert.equal(REPOSITORY_URL, 'https://github.com/ichiokondo007/konai-draw');
});
