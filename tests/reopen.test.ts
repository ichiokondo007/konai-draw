// A drawing saved to a file comes back with its file when the app is started again: the note kept beside the
// autosave (main/reopen.ts) and what is done with it (core/reopen.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REOPEN_FILE, noteAutosaveFile, reopenedFile } from '../src/main/reopen.ts';
import { revisionOfText } from '../src/main/liveWatch.ts';
import { reopenPlan } from '../src/core/reopen.ts';

function sandbox(run: (dir: string, userData: string) => Promise<void>) {
  return async () => {
    const top = mkdtempSync(join(tmpdir(), 'konai-reopen-'));
    const dir = join(top, 'work'), userData = join(top, 'userdata');
    mkdirSync(dir); mkdirSync(userData);
    try { await run(dir, userData); } finally { rmSync(top, { recursive: true, force: true }); }
  };
}
const SAVED = '{"type":"konai-draw","elements":[]}', AUTOSAVE = '{"type":"konai-draw","elements":[],"appState":{"zoom":2}}';

test('the note: the file is found as it was, changed, or gone', sandbox(async (dir, userData) => {
  const file = join(dir, '図 1.konai');
  assert.equal(await reopenedFile(userData, AUTOSAVE), null, 'no note: the drawing had no file');
  writeFileSync(file, SAVED);
  await noteAutosaveFile(userData, AUTOSAVE, { file, revision: revisionOfText(SAVED), dirty: false });
  assert.deepEqual(await reopenedFile(userData, AUTOSAVE), { file, dirty: false, found: 'same', text: SAVED });
  await noteAutosaveFile(userData, AUTOSAVE, { file, revision: revisionOfText(SAVED), dirty: true });
  assert.deepEqual(await reopenedFile(userData, AUTOSAVE), { file, dirty: true, found: 'same', text: SAVED });
  writeFileSync(file, `${SAVED} `);
  assert.deepEqual(await reopenedFile(userData, AUTOSAVE), { file, dirty: true, found: 'changed', text: `${SAVED} ` });
  rmSync(file);
  assert.deepEqual(await reopenedFile(userData, AUTOSAVE), { file, dirty: true, found: 'gone', text: null });
  // A folder where the file was is no file to read either.
  mkdirSync(file);
  assert.equal((await reopenedFile(userData, AUTOSAVE))?.found, 'gone');
}));

test('the note is believed only for the autosave it was written with', sandbox(async (dir, userData) => {
  const file = join(dir, 'a.konai');
  writeFileSync(file, SAVED);
  await noteAutosaveFile(userData, AUTOSAVE, { file, revision: revisionOfText(SAVED), dirty: false });
  assert.equal(await reopenedFile(userData, `${AUTOSAVE} `), null, 'another autosave (written by itself, or by an older konai-draw)');
  assert.ok(await reopenedFile(userData, AUTOSAVE));
  // A drawing with no file takes the note away.
  await noteAutosaveFile(userData, AUTOSAVE, null);
  assert.equal(existsSync(join(userData, REOPEN_FILE)), false);
  assert.equal(await reopenedFile(userData, AUTOSAVE), null);
  await noteAutosaveFile(userData, AUTOSAVE, null);
}));

test('a damaged note is no note', sandbox(async (dir, userData) => {
  const file = join(dir, 'a.konai'), at = join(userData, REOPEN_FILE), autosave = revisionOfText(AUTOSAVE), revision = revisionOfText(SAVED);
  writeFileSync(file, SAVED);
  for (const bad of ['not json', 'null', '[]', '{}', JSON.stringify({ file: 7, revision, autosave }), JSON.stringify({ file, autosave }), JSON.stringify({ file: 'a.konai', revision, autosave }), JSON.stringify({ file, revision })]) {
    writeFileSync(at, bad);
    assert.equal(await reopenedFile(userData, AUTOSAVE), null, bad);
  }
  // Whether it was saved is not said: taken as unsaved.
  writeFileSync(at, JSON.stringify({ file, revision, autosave }));
  assert.equal((await reopenedFile(userData, AUTOSAVE))?.dirty, true);
  writeFileSync(at, JSON.stringify({ file, revision, autosave, dirty: 'no' }));
  assert.equal((await reopenedFile(userData, AUTOSAVE))?.dirty, true);
}));

test('what comes back: the autosave with its file, the newer file, or the autosave with no file', () => {
  const file = '/work/docs/図.konai';
  assert.deepEqual(reopenPlan(null, false), { show: 'autosave', file: null, dirty: 'ifAny', say: null });
  // The file is as the app left it: the drawing is that file's, saved or not as it was.
  assert.deepEqual(reopenPlan({ file, dirty: false, found: 'same', text: SAVED }, true), { show: 'autosave', file, dirty: false, say: null });
  assert.deepEqual(reopenPlan({ file, dirty: true, found: 'same', text: SAVED }, true), { show: 'autosave', file, dirty: true, say: null });
  // Changed outside, nothing unsaved: the file as it now is.
  const newer = reopenPlan({ file, dirty: false, found: 'changed', text: SAVED }, true);
  assert.deepEqual({ ...newer, say: null }, { show: 'file', file, dirty: false, say: null });
  assert.match(newer.say ?? '', /^図\.konai は/);
  // Changed outside and unsaved changes: the person's drawing, with no file — saving it writes over nothing.
  const both = reopenPlan({ file, dirty: true, found: 'changed', text: SAVED }, true);
  assert.deepEqual({ ...both, say: null }, { show: 'autosave', file: null, dirty: true, say: null });
  assert.match(both.say ?? '', /図\.konai.*無題/);
  // Changed into something that is no drawing: never shown in the drawing's place, saved or not.
  for (const dirty of [false, true]) assert.deepEqual({ ...reopenPlan({ file, dirty, found: 'changed', text: 'x' }, false), say: null }, { show: 'autosave', file: null, dirty: true, say: null });
  // Gone (deleted, moved, a drive that is away): the drawing is kept, as unsaved.
  for (const dirty of [false, true]) {
    const gone = reopenPlan({ file, dirty, found: 'gone', text: null }, false);
    assert.deepEqual({ ...gone, say: null }, { show: 'autosave', file: null, dirty: true, say: null });
    assert.match(gone.say ?? '', /図\.konai が見つからない/);
  }
  // A Windows path's name.
  assert.match(reopenPlan({ file: 'C:\\Users\\k\\図 2.konai', dirty: true, found: 'gone', text: null }, false).say ?? '', /^図 2\.konai が/);
});
