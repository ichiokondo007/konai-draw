import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appImageOf, holdEntry, repointEntry } from '../src/main/aiEntry.ts';

// (Links, and the AppImage, are Linux's; Windows lets no ordinary user make one.)
const skip = process.platform === 'win32';
const scratch = (): { dir: string; entry: string; old: string; fresh: string; end: () => void } => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'konai-entry-')));
  const old = join(dir, '図 1.AppImage'), fresh = join(dir, '図 2.AppImage');
  writeFileSync(old, 'old');
  writeFileSync(fresh, 'new');
  return { dir, entry: join(dir, 'data', 'konai-draw-app'), old, fresh, end: () => rmSync(dir, { recursive: true, force: true }) };
};

test('the entry is made when it is asked for, and leads to the AppImage opened last', { skip }, async () => {
  const s = scratch();
  try {
    await repointEntry(s.entry, s.old);
    assert.throws(() => lstatSync(s.entry), 'the start of the app makes none');
    assert.equal(await holdEntry(s.entry, s.old), 'held');
    assert.equal(readFileSync(s.entry, 'utf8'), 'old');
    // (The old AppImage is gone by then, as when it was thrown away first.)
    rmSync(s.old);
    await repointEntry(s.entry, s.fresh);
    assert.equal(readFileSync(s.entry, 'utf8'), 'new');
    assert.deepEqual(readdirSync(join(s.dir, 'data')), ['konai-draw-app']);
  } finally { s.end(); }
});

test('asked for several times in one moment, it is held for each', { skip }, async () => {
  const s = scratch();
  try {
    for (const image of [s.old, s.fresh]) {
      assert.deepEqual(new Set(await Promise.all(Array.from({ length: 8 }, () => holdEntry(s.entry, image)))), new Set(['held']));
      assert.equal(readFileSync(s.entry, 'utf8'), image === s.old ? 'old' : 'new');
    }
    assert.deepEqual(readdirSync(join(s.dir, 'data')), ['konai-draw-app']);
  } finally { s.end(); }
});

test('something of the person\'s with that name is left as it is', { skip }, async () => {
  const s = scratch();
  try {
    mkdirSync(join(s.dir, 'data'));
    writeFileSync(s.entry, 'mine');
    await repointEntry(s.entry, s.fresh);
    assert.equal(await holdEntry(s.entry, s.fresh), 'taken');
    assert.equal(readFileSync(s.entry, 'utf8'), 'mine');
    rmSync(s.entry);
    symlinkSync(s.old, s.entry);
    await repointEntry(s.entry, s.fresh);
    assert.equal(await holdEntry(s.entry, s.fresh), 'taken');
    assert.equal(readlinkSync(s.entry), s.old);
    rmSync(s.entry);
    mkdirSync(s.entry);
    assert.equal(await holdEntry(s.entry, s.fresh), 'taken');
  } finally { s.end(); }
});

test('a folder that cannot be written to is said, and stops nothing', { skip: skip || process.getuid?.() === 0 }, async () => {
  const s = scratch();
  try {
    assert.equal(await holdEntry(s.entry, s.old), 'held');
    chmodSync(join(s.dir, 'data'), 0o500);
    await repointEntry(s.entry, s.fresh);
    assert.equal(await holdEntry(s.entry, s.fresh), 'failed');
    chmodSync(join(s.dir, 'data'), 0o700);
    assert.equal(readFileSync(s.entry, 'utf8'), 'old');
  } finally { s.end(); }
});

test('only a program inside its own AppImage is one', { skip }, async () => {
  const s = scratch();
  try {
    const mount = join(s.dir, 'mount'), program = join(mount, 'konai-draw');
    mkdirSync(mount);
    writeFileSync(program, '');
    const env = { APPIMAGE: s.old, APPDIR: mount };
    assert.deepEqual(await appImageOf('linux', env, program), { file: s.old });
    // (Started through the entry: the file, not the link.)
    await holdEntry(s.entry, s.old);
    assert.deepEqual(await appImageOf('linux', { ...env, APPIMAGE: s.entry }, program), { file: s.old });
    assert.equal(await appImageOf('linux', env, process.execPath), null, 'started from a terminal of another AppImage');
    assert.equal(await appImageOf('linux', { APPIMAGE: s.old }, program), null);
    assert.equal(await appImageOf('linux', {}, program), null);
    assert.equal(await appImageOf('win32', env, program), null);
    // (Moved or taken away while it is open: not the same as none.)
    rmSync(s.old);
    assert.equal(await appImageOf('linux', env, program), 'gone');
  } finally { s.end(); }
});
