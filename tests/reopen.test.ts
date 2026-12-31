// A drawing saved to a file comes back with its file when the app is started again: the note kept beside the
// autosave (main/reopen.ts) and what is done with it (core/reopen.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closeSync, constants, existsSync, mkdtempSync, mkdirSync, openSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
  // Its folder gone too (a drive taken off, a folder moved).
  await noteAutosaveFile(userData, AUTOSAVE, { file: join(dir, 'away', 'a.konai'), revision: revisionOfText(SAVED), dirty: false });
  assert.equal((await reopenedFile(userData, AUTOSAVE))?.found, 'gone');
}));

test('a file that is there and cannot be read: no plain file, too long, or no answer in time', sandbox(async (dir, userData) => {
  const file = join(dir, 'a.konai'), note = { file, revision: revisionOfText(SAVED), dirty: true };
  await noteAutosaveFile(userData, AUTOSAVE, note);
  // A folder where the file was.
  mkdirSync(file);
  assert.deepEqual(await reopenedFile(userData, AUTOSAVE), { file, dirty: true, found: 'unreadable', text: null });
  rmSync(file, { recursive: true });
  // Longer than a drawing may be: not read at all.
  writeFileSync(file, SAVED);
  assert.equal((await reopenedFile(userData, AUTOSAVE, { maxBytes: SAVED.length }))?.found, 'same');
  assert.deepEqual(await reopenedFile(userData, AUTOSAVE, { maxBytes: SAVED.length - 1 }), { file, dirty: true, found: 'unreadable', text: null });
  // A file that does not answer (a folder on a network that is away): given up after the time allowed.
  const from = Date.now();
  assert.deepEqual(await reopenedFile(userData, AUTOSAVE, { timeoutMs: 60, stat: () => new Promise(() => undefined) }), { file, dirty: true, found: 'unreadable', text: null });
  assert.ok(Date.now() - from < 2000, 'not waited for');
  // No access.
  assert.equal((await reopenedFile(userData, AUTOSAVE, { stat: () => Promise.reject(Object.assign(new Error('no'), { code: 'EACCES' })) }))?.found, 'unreadable');
  // A pipe nobody writes to is not opened (reading it would wait for ever).
  if (process.platform !== 'win32' && spawnSync('mkfifo', [join(dir, 'pipe.konai')]).status === 0) {
    await noteAutosaveFile(userData, AUTOSAVE, { ...note, file: join(dir, 'pipe.konai') });
    const t0 = Date.now();
    assert.equal((await reopenedFile(userData, AUTOSAVE))?.found, 'unreadable');
    assert.ok(Date.now() - t0 < 1000, 'the pipe is not waited for');
  }
}));

test('a file that stops answering after it was looked at: given up in time, and no read is left behind (the process ends)', { skip: process.platform === 'win32' }, sandbox(async (dir) => {
  // In a process of its own: a read left behind would keep that process from ending.
  const stuck = fileURLToPath(new URL('./fixtures/reopen-stuck.ts', import.meta.url));
  const res = spawnSync(process.execPath, [stuck, join(dir, 'stuck')], { encoding: 'utf8', timeout: 20000, killSignal: 'SIGKILL' });
  assert.equal(res.signal, null, `the process did not end by itself: ${res.stdout}${res.stderr}`);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), 'found unreadable');
  // And nobody is left reading the file.
  const looked = spawnSync(process.execPath, [stuck, join(dir, 'looked'), 'look'], { encoding: 'utf8', timeout: 20000, killSignal: 'SIGKILL' });
  assert.deepEqual(looked.stdout.trim().split('\n'), ['found unreadable', 'no reader is left'], looked.stderr);
}));

test('the app ends while the file is still being read: the program that reads it ends with it', { skip: process.platform === 'win32' }, sandbox(async (dir) => {
  const stuck = fileURLToPath(new URL('./fixtures/reopen-stuck.ts', import.meta.url));
  const res = spawnSync(process.execPath, [stuck, join(dir, 'quit'), 'quit'], { encoding: 'utf8', timeout: 20000, killSignal: 'SIGKILL' });
  assert.equal(res.stdout.trim(), 'quit', res.stderr);
  assert.equal(res.status, 0, res.stderr);
  // Is somebody still reading the pipe? Opening it for writing, without waiting, is refused (ENXIO) only when
  // nobody is. (A reader that was left is let go by this very look: nothing stays behind the test either way.)
  await new Promise((r) => setTimeout(r, 500));
  let reader = true;
  try { closeSync(openSync(join(dir, 'quit', 'd.konai'), constants.O_WRONLY | constants.O_NONBLOCK)); } catch { reader = false; }
  assert.equal(reader, false, 'the program that reads the file is left behind');
}));

test('the program that reads the file cannot be started: the file is read here, as before', sandbox(async (dir, userData) => {
  const file = join(dir, 'a.konai');
  writeFileSync(file, SAVED);
  await noteAutosaveFile(userData, AUTOSAVE, { file, revision: revisionOfText(SAVED), dirty: false });
  assert.deepEqual(await reopenedFile(userData, AUTOSAVE, { exec: join(dir, 'no-such-program') }), { file, dirty: false, found: 'same', text: SAVED });
  rmSync(file);
  assert.equal((await reopenedFile(userData, AUTOSAVE, { exec: join(dir, 'no-such-program') }))?.found, 'gone');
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
  assert.match(both.say ?? '', /図\.konai.*下書きとして開きました/);
  // Changed into something that is no drawing: never shown in the drawing's place, saved or not.
  for (const dirty of [false, true]) assert.deepEqual({ ...reopenPlan({ file, dirty, found: 'changed', text: 'x' }, false), say: null }, { show: 'autosave', file: null, dirty: true, say: null });
  // Gone (deleted, moved, a drive that is away): the drawing is kept, as unsaved.
  for (const dirty of [false, true]) {
    const gone = reopenPlan({ file, dirty, found: 'gone', text: null }, false);
    assert.deepEqual({ ...gone, say: null }, { show: 'autosave', file: null, dirty: true, say: null });
    assert.match(gone.say ?? '', /図\.konai が見つからない/);
    // There, and not to be read (no access, no answer in time…): the same, said as it is.
    const unreadable = reopenPlan({ file, dirty, found: 'unreadable', text: null }, false);
    assert.deepEqual({ ...unreadable, say: null }, { show: 'autosave', file: null, dirty: true, say: null });
    assert.match(unreadable.say ?? '', /図\.konai を読めない/);
  }
  // A Windows path's name.
  assert.match(reopenPlan({ file: 'C:\\Users\\k\\図 2.konai', dirty: true, found: 'gone', text: null }, false).say ?? '', /^図 2\.konai が/);
});

test('a work with a text being written in the Mermaid editor and nothing unsaved: the file as it is now, with the text over it', () => {
  const file = '/work/f.konai';
  // (The file, not the work's own drawing: that may be of before the last save.)
  assert.deepEqual(reopenPlan({ file, dirty: false, found: 'same', text: SAVED }, true, true), { show: 'file', file, dirty: false, say: null });
  assert.deepEqual({ ...reopenPlan({ file, dirty: false, found: 'changed', text: SAVED }, true, true), say: null }, { show: 'file', file, dirty: false, say: null });
  // Unsaved changes, or no file to be read: as ever.
  assert.equal(reopenPlan({ file, dirty: true, found: 'same', text: SAVED }, true, true).show, 'autosave');
  assert.equal(reopenPlan({ file, dirty: true, found: 'changed', text: SAVED }, true, true).file, null);
  assert.deepEqual({ ...reopenPlan({ file, dirty: false, found: 'gone', text: null }, false, true), say: null }, { show: 'autosave', file: null, dirty: true, say: null });
  assert.equal(reopenPlan({ file, dirty: false, found: 'same', text: 'x' }, false, true).show, 'autosave');
});
