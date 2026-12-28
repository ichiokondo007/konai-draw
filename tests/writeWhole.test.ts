// A drawing's file is written whole or not at all: by a file beside it that takes its place. What dies in the
// middle of writing leaves the file as it was.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, chownSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LEFT_AFTER_MS, sweepLeftovers, writeWhole } from '../src/main/writeWhole.ts';

function sandbox(run: (dir: string) => Promise<void>) {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), 'konai-whole-'));
    try { await run(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
  };
}
const coded = (code: string): Error => Object.assign(new Error(code), { code });
const posix = process.platform !== 'win32';
/** Waits until `is` holds (the look through the folder begins a moment after the save's answer); false when it never does. */
async function until(is: () => boolean): Promise<boolean> {
  for (let i = 0; i < 1000 && !is(); i++) await new Promise((r) => { setTimeout(r, 5); });
  return is();
}
const root = process.getuid?.() === 0;

test('a new file is written, an old one written over, a folder made on the way; nothing is left beside it', sandbox(async (dir) => {
  const file = join(dir, 'deep', 'er', 'a.konai');
  await writeWhole(file, 'one');
  assert.equal(readFileSync(file, 'utf8'), 'one');
  await writeWhole(file, 'two');
  assert.equal(readFileSync(file, 'utf8'), 'two');
  await writeWhole(file, new TextEncoder().encode('three'));
  assert.equal(readFileSync(file, 'utf8'), 'three');
  assert.deepEqual(readdirSync(join(dir, 'deep', 'er')), ['a.konai']);
}));

test('a write that ends in the middle (the app dies, the disk is full) leaves the file as it was', sandbox(async (dir) => {
  const file = join(dir, 'a.konai');
  writeFileSync(file, 'the drawing as it was saved');
  // Half of it gets onto the disk, wherever it is written to, and then no more.
  const half = async (to: string, data: string | Uint8Array): Promise<void> => {
    await fs.writeFile(to, String(data).slice(0, 5));
    throw coded('ENOSPC');
  };
  await assert.rejects(writeWhole(file, 'a longer drawing, changed', undefined, { write: half }), { code: 'ENOSPC' });
  assert.equal(readFileSync(file, 'utf8'), 'the drawing as it was saved');
  assert.deepEqual(readdirSync(dir), ['a.konai'], 'what was half written is taken away');
  // A new file that could not be written is not there at all.
  await assert.rejects(writeWhole(join(dir, 'new.konai'), 'a new drawing', undefined, { write: half }));
  assert.equal(existsSync(join(dir, 'new.konai')), false);
}));

test('the last look comes when all is written and the file is still as it was; when it fails, so does the write', sandbox(async (dir) => {
  const file = join(dir, 'a.konai');
  writeFileSync(file, 'old');
  const seen: string[] = [];
  await writeWhole(file, 'new', async () => {
    seen.push(readFileSync(file, 'utf8'));
    // (What is to take the file's place lies beside it by now, whole.)
    seen.push(...readdirSync(dir).filter((n) => n !== 'a.konai').map((n) => readFileSync(join(dir, n), 'utf8')));
  });
  assert.deepEqual(seen, ['old', 'new']);
  assert.equal(readFileSync(file, 'utf8'), 'new');
  await assert.rejects(writeWhole(file, 'never', async () => { throw new Error('no'); }));
  assert.equal(readFileSync(file, 'utf8'), 'new');
  assert.deepEqual(readdirSync(dir), ['a.konai']);
}));

test('a link stays a link: the file it leads to is written', { skip: !posix }, sandbox(async (dir) => {
  const real = join(dir, 'real.konai'), link = join(dir, 'link.konai');
  writeFileSync(real, 'old');
  symlinkSync(real, link);
  await writeWhole(link, 'new');
  assert.equal(lstatSync(link).isSymbolicLink(), true);
  assert.equal(readFileSync(real, 'utf8'), 'new');
}));

test('the file keeps its permissions; one that may not be written is not written', { skip: !posix }, sandbox(async (dir) => {
  const file = join(dir, 'a.konai');
  writeFileSync(file, 'old');
  chmodSync(file, 0o600);
  await writeWhole(file, 'new');
  assert.equal(statSync(file).mode & 0o777, 0o600);
  if (root) return;
  chmodSync(file, 0o400);
  await assert.rejects(writeWhole(file, 'never'), { code: 'EACCES' });
  assert.equal(readFileSync(file, 'utf8'), 'new');
}));

test('a file with a second name is written in place: both names still hold the same', { skip: !posix }, sandbox(async (dir) => {
  const file = join(dir, 'a.konai'), other = join(dir, 'b.konai');
  writeFileSync(file, 'old');
  linkSync(file, other);
  let looked = 0;
  await writeWhole(file, 'new', async () => { looked++; });
  assert.equal(readFileSync(other, 'utf8'), 'new');
  assert.equal(looked, 1);
}));

test('where no file can be made beside it, or the file is held and cannot be replaced, it is written in place', sandbox(async (dir) => {
  const file = join(dir, 'a.konai');
  writeFileSync(file, 'old');
  // The folder takes no new file: only the drawing's own file can be written.
  const onlyTheFile = async (to: string, data: string | Uint8Array): Promise<void> => {
    if (to !== await fs.realpath(file)) throw coded('EACCES');
    await fs.writeFile(to, data);
  };
  let looked = 0;
  await writeWhole(file, 'in place', async () => { looked++; }, { write: onlyTheFile });
  assert.equal(readFileSync(file, 'utf8'), 'in place');
  assert.equal(looked, 1);
  // Another program holds the file: it cannot be replaced (replaceFile gives up), but may still be written.
  const held = async (tmp: string): Promise<void> => { await fs.rm(tmp, { force: true }); throw coded('EBUSY'); };
  await writeWhole(file, 'held', async () => { looked++; }, { replace: held });
  assert.equal(readFileSync(file, 'utf8'), 'held');
  assert.equal(looked, 2, 'looked at once, not again for the second way of writing');
  assert.deepEqual(readdirSync(dir), ['a.konai']);
  // Any other failure of the replacing is a failure: the file is as it was.
  await assert.rejects(writeWhole(file, 'never', undefined, { replace: async () => { throw coded('EIO'); } }), { code: 'EIO' });
  assert.equal(readFileSync(file, 'utf8'), 'held');
  assert.deepEqual(readdirSync(dir), ['a.konai']);
}));

// ---- what a file put in another's place must not change (found in the review of this way of writing) ----

test('a file with a name as long as a name may be is written (what is written beside it has a short name of its own)', sandbox(async (dir) => {
  // 255 bytes: the longest name most file systems take. In Japanese that is some 80 letters.
  const name = `${'あ'.repeat(83)}.konai`;
  assert.equal(Buffer.byteLength(name), 255);
  const file = join(dir, name);
  try { writeFileSync(file, 'old'); } catch { return; } // (A file system with shorter names: nothing to look at here.)
  let beside: string[] = [];
  await writeWhole(file, 'new', async () => { beside = readdirSync(dir).filter((n) => n !== name); });
  assert.equal(readFileSync(file, 'utf8'), 'new');
  assert.equal(beside.length, 1, 'written beside it and put in its place, not written in place');
  assert.deepEqual(readdirSync(dir), [name]);
}));

test('where no name is left for a file beside it, the file is written in place', sandbox(async (dir) => {
  const file = join(dir, 'a.konai');
  writeFileSync(file, 'old');
  const tooLong = async (to: string, data: string | Uint8Array): Promise<void> => {
    if (to !== await fs.realpath(file)) throw coded('ENAMETOOLONG');
    await fs.writeFile(to, data);
  };
  await writeWhole(file, 'in place', undefined, { write: tooLong });
  assert.equal(readFileSync(file, 'utf8'), 'in place');
}));

// A group this user is in that is not the one its new files get: where there is none, the group cannot be looked at.
const otherGroup = posix ? (process.getgroups?.() ?? []).find((g) => g !== process.getgid?.()) : undefined;

test('the file keeps its group (a drawing shared with a group stays writable for it)', { skip: otherGroup === undefined }, sandbox(async (dir) => {
  const file = join(dir, 'a.konai'), gid = otherGroup ?? 0;
  writeFileSync(file, 'old');
  try { chownSync(file, statSync(file).uid, gid); } catch { return; } // (A file system that keeps no groups.)
  chmodSync(file, 0o664);
  const was = statSync(file);
  await writeWhole(file, 'new');
  const now = statSync(file);
  assert.equal(readFileSync(file, 'utf8'), 'new');
  assert.equal(now.gid, gid);
  assert.equal(now.uid, was.uid);
  assert.equal(now.mode & 0o7777, 0o664);
  assert.notEqual(now.ino, was.ino, 'put in its place, not written in place');
  assert.deepEqual(readdirSync(dir), ['a.konai']);
}));

test('where the group cannot be kept on a file put in its place, the file is written in place: it stays what it was', { skip: !posix }, sandbox(async (dir) => {
  const file = join(dir, 'a.konai');
  writeFileSync(file, 'old');
  chmodSync(file, 0o640);
  const was = statSync(file);
  let asked = 0, looked = 0;
  // The file beside it comes out in another group than the drawing's, and may not be given the drawing's.
  await writeWhole(file, 'new', async () => { looked++; }, { groupOf: () => was.gid + 1, chown: async () => { asked++; throw coded('EPERM'); } });
  const now = statSync(file);
  assert.equal(readFileSync(file, 'utf8'), 'new');
  assert.equal(asked, 1);
  assert.equal(looked, 1);
  assert.deepEqual([now.ino, now.uid, now.gid, now.mode], [was.ino, was.uid, was.gid, was.mode]);
  assert.deepEqual(readdirSync(dir), ['a.konai']);
}));

test('a link that leads to no file yet stays a link: the file it leads to is made', { skip: !posix }, sandbox(async (dir) => {
  const real = join(dir, 'not-yet.konai'), link = join(dir, 'link.konai');
  symlinkSync(real, link);
  await writeWhole(link, 'new');
  assert.equal(lstatSync(link).isSymbolicLink(), true);
  assert.equal(readFileSync(real, 'utf8'), 'new');
  assert.deepEqual(readdirSync(dir).sort(), ['link.konai', 'not-yet.konai']);
}));

test('what is written beside the file is never open to more people than the file itself', { skip: !posix }, sandbox(async (dir) => {
  const file = join(dir, 'a.konai');
  writeFileSync(file, 'old');
  chmodSync(file, 0o600);
  // The permissions of what was written, looked at the moment it is on the disk.
  const seen: string[] = [];
  const watched = async (to: string, data: string | Uint8Array, options?: { mode?: number; flag?: string }): Promise<void> => {
    await fs.writeFile(to, data, options);
    seen.push((statSync(to).mode & 0o777).toString(8));
  };
  await writeWhole(file, 'new', undefined, { write: watched });
  assert.deepEqual(seen, ['600']);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  // A new file gets what new files get here.
  await writeWhole(join(dir, 'new.konai'), 'new', undefined, { write: watched });
  writeFileSync(join(dir, 'usual'), '');
  assert.equal(seen[1], (statSync(join(dir, 'usual')).mode & 0o777).toString(8));
}));

test('what an app that died left beside its drawings is taken away after the next save there, once it is old', sandbox(async (dir) => {
  const old = new Date(Date.now() - LEFT_AFTER_MS - 60000);
  const left = join(dir, '.konai-save-0123456789ab.tmp'), fresh = join(dir, '.konai-save-ba9876543210.tmp');
  const others = join(dir, '.b.konai.0123456789ab.tmp'), folder = join(dir, '.konai-save-aaaaaaaaaaaa.tmp');
  writeFileSync(left, 'half a drawing');
  utimesSync(left, old, old);
  // One being written just now (by another konai-draw), another program's file, and a folder are left alone.
  writeFileSync(fresh, 'being written');
  writeFileSync(others, 'not ours');
  utimesSync(others, old, old);
  mkdirSync(folder);
  utimesSync(folder, old, old);
  // (The save does not wait for it: what it began is waited for here.)
  let swept: Promise<unknown> | null = null;
  await writeWhole(join(dir, 'a.konai'), 'new', undefined, { sweep: (d, now) => (swept = sweepLeftovers(d, now)) });
  assert.equal(await until(() => swept !== null), true);
  await swept;
  assert.deepEqual(readdirSync(dir).sort(), ['.b.konai.0123456789ab.tmp', '.konai-save-aaaaaaaaaaaa.tmp', '.konai-save-ba9876543210.tmp', 'a.konai']);
  // By itself: what is old by the clock handed in goes.
  assert.deepEqual(await sweepLeftovers(dir, Date.now() + LEFT_AFTER_MS + 60000), ['.konai-save-ba9876543210.tmp']);
  assert.equal(existsSync(fresh), false);
  assert.deepEqual(await sweepLeftovers(join(dir, 'no-such-folder')), []);
}));

// ---- the smaller things left over from that review (0.9.7) ----

test('the answer to a save does not wait for the folder to be looked through, and a folder is looked through once, not with every save', sandbox(async (dir) => {
  const file = join(dir, 'a.konai');
  // A folder that never answers (a network folder gone quiet), or takes long (very many files).
  let asked = 0, clock = 1_000_000;
  const never = (): Promise<unknown> => { asked++; return new Promise(() => undefined); };
  const done = writeWhole(file, 'one', undefined, { sweep: never, now: () => clock }).then(() => 'saved');
  // (Whatever comes first: the save, or — the save waiting for the folder — the end of this wait.)
  let timer: NodeJS.Timeout | undefined;
  const waited = new Promise<string>((resolve) => { timer = setTimeout(() => resolve('still waiting for the folder'), 5000); });
  assert.equal(await Promise.race([done, waited]), 'saved');
  clearTimeout(timer);
  assert.equal(readFileSync(file, 'utf8'), 'one');
  assert.equal(await until(() => asked === 1), true);
  // The next saves there, the look still under way — and long after: not looked through again while it is.
  await writeWhole(file, 'two', undefined, { sweep: never, now: () => clock });
  clock += LEFT_AFTER_MS * 3;
  await writeWhole(file, 'three', undefined, { sweep: never, now: () => clock });
  // (A look that should not be begun is given the time one takes to begin.)
  await new Promise((r) => { setTimeout(r, 100); });
  assert.equal(asked, 1);
  assert.equal(readFileSync(file, 'utf8'), 'three');
}));

test('a folder is one folder by whatever path it is named (a new file is named as given, one that is there by where it really is)', { skip: !posix }, sandbox(async (dir) => {
  const folder = join(dir, 'real'), link = join(dir, 'link');
  mkdirSync(folder);
  symlinkSync(folder, link);
  let asked = 0, last: Promise<unknown> = Promise.resolve();
  const how = { sweep: (d: string, now: number) => { asked++; return (last = sweepLeftovers(d, now)); } };
  await writeWhole(join(link, 'a.konai'), 'one', undefined, how);
  assert.equal(await until(() => asked === 1), true);
  await last;
  await new Promise((r) => { setTimeout(r, 0); });
  await writeWhole(join(link, 'a.konai'), 'two', undefined, how);
  await writeWhole(join(folder, 'b.konai'), 'three', undefined, how);
  await new Promise((r) => { setTimeout(r, 100); });
  assert.equal(asked, 1);
}));

test('a folder that was looked through is looked through again an hour later, not before', sandbox(async (dir) => {
  const file = join(dir, 'a.konai');
  let asked = 0, clock = 1_000_000, last: Promise<unknown> = Promise.resolve();
  const how = { sweep: (d: string, now: number) => { asked++; return (last = sweepLeftovers(d, now)); }, now: () => clock };
  const save = async (text: string): Promise<void> => {
    await writeWhole(file, text, undefined, how);
  };
  /** The look that was begun is over, and known to be (the next save may begin another). */
  const over = async (n: number): Promise<void> => {
    assert.equal(await until(() => asked === n), true, `${asked} looks, not ${n}`);
    await last;
    await new Promise((r) => { setTimeout(r, 0); });
  };
  await save('one');
  await over(1);
  await save('two');
  clock += LEFT_AFTER_MS - 1000;
  await save('three');
  // (A look that should not be begun is given the time one takes to begin.)
  await new Promise((r) => { setTimeout(r, 100); });
  assert.equal(asked, 1);
  clock += 2000;
  await save('four');
  await over(2);
  // A failure of the look fails no save, and is not held against the folder.
  clock += LEFT_AFTER_MS + 1000;
  await writeWhole(file, 'five', undefined, { sweep: async () => { asked++; throw coded('EIO'); }, now: () => clock });
  assert.equal(readFileSync(file, 'utf8'), 'five');
}));

test('what is old is told by the folder\'s clock, not this machine\'s: a server whose clock is hours behind loses no file being written', sandbox(async (dir) => {
  // Every file in this folder gets its time from a clock two hours behind (a network folder's server).
  const behind = 2 * LEFT_AFTER_MS, there = (): Date => new Date(Date.now() - behind);
  const stamped = async (to: string, data: string | Uint8Array, options?: { mode?: number; flag?: string }): Promise<void> => {
    await fs.writeFile(to, data, options);
    utimesSync(to, there(), there());
  };
  // Another konai-draw is writing this one just now; and this one was left by an app that died long ago.
  const fresh = join(dir, '.konai-save-ba9876543210.tmp'), left = join(dir, '.konai-save-0123456789ab.tmp');
  await stamped(fresh, 'being written');
  writeFileSync(left, 'half a drawing');
  const old = new Date(Date.now() - behind - LEFT_AFTER_MS - 60000);
  utimesSync(left, old, old);
  let swept: Promise<unknown> = Promise.resolve(), now = 0;
  await writeWhole(join(dir, 'a.konai'), 'new', undefined, { write: stamped, sweep: (d, at) => { now = at; return (swept = sweepLeftovers(d, at)); } });
  assert.equal(await until(() => now !== 0), true);
  await swept;
  assert.equal(existsSync(fresh), true, 'the file being written is still there');
  assert.equal(existsSync(left), false, 'what was left long ago is gone');
  assert.ok(Math.abs(now - (Date.now() - behind)) < 60000, `looked through by the folder's clock (${now - Date.now()} ms from this machine's)`);
}));

test('what is written beside the file is its user\'s alone until it is in the file\'s group', { skip: !posix }, sandbox(async (dir) => {
  const file = join(dir, 'a.konai');
  writeFileSync(file, 'old');
  chmodSync(file, 0o664);
  const was = statSync(file);
  // The permissions of the file beside it: the moment it is written, and when it is given its group.
  const seen: string[] = [];
  const mode = (f: string): string => (statSync(f).mode & 0o777).toString(8);
  const watched = async (to: string, data: string | Uint8Array, options?: { mode?: number; flag?: string }): Promise<void> => {
    await fs.writeFile(to, data, options);
    seen.push(`written ${mode(to)}`);
  };
  // (Made in another group than the drawing's, as in a folder shared with a group the user is in but does not make files in.)
  const chown = async (f: string): Promise<void> => { seen.push(`group given ${mode(f)}`); };
  await writeWhole(file, 'new', async () => { seen.push(`about to take its place ${readdirSync(dir).filter((n) => n !== 'a.konai').map((n) => mode(join(dir, n))).join()}`); }, { write: watched, groupOf: () => was.gid + 1, chown });
  assert.deepEqual(seen, ['written 600', 'group given 600', 'about to take its place 664']);
  const now = statSync(file);
  assert.equal(readFileSync(file, 'utf8'), 'new');
  assert.equal(now.mode & 0o7777, 0o664);
  assert.notEqual(now.ino, was.ino, 'put in its place, not written in place');
  assert.deepEqual(readdirSync(dir), ['a.konai']);
}));

test('where the file beside it cannot be given the file\'s permissions, the file is written in place: it stays what it was', { skip: !posix }, sandbox(async (dir) => {
  const file = join(dir, 'a.konai');
  writeFileSync(file, 'old');
  chmodSync(file, 0o664);
  const was = statSync(file);
  let looked = 0;
  await writeWhole(file, 'new', async () => { looked++; }, { chmod: async () => { throw coded('EPERM'); } });
  const now = statSync(file);
  assert.equal(readFileSync(file, 'utf8'), 'new');
  assert.equal(looked, 1);
  assert.deepEqual([now.ino, now.mode], [was.ino, was.mode]);
  assert.deepEqual(readdirSync(dir), ['a.konai']);
  // A disk that gives every file the same permissions, and says no to the asking: the file beside it has them already.
  chmodSync(file, 0o600);
  await writeWhole(file, 'again', undefined, { chmod: async () => { throw coded('EPERM'); } });
  assert.equal(readFileSync(file, 'utf8'), 'again');
  assert.notEqual(statSync(file).ino, now.ino, 'put in its place');
  assert.equal(statSync(file).mode & 0o7777, 0o600);
}));
