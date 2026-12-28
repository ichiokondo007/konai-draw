// The first konai-draw over a data folder, and a second one beside it (main/instance.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { claimInstance, heldSince, isOwnFolder } from '../src/main/instance.ts';

const CLAIM = fileURLToPath(new URL('./fixtures/claim.ts', import.meta.url));
/** A konai-draw of its own process over `userData` (asking at `at`): what it says it is, and the process. */
function app(userData: string, at = 0): { child: ChildProcess; said: Promise<string>; gone: Promise<void> } {
  const child = spawn(process.execPath, [CLAIM, userData, String(at)], { stdio: ['pipe', 'pipe', 'inherit'] });
  let out = '';
  const said = new Promise<string>((resolve) => {
    child.stdout?.on('data', (d: Buffer) => { out += d.toString(); if (out.includes('\n')) resolve(out.trim()); });
    child.on('exit', () => resolve(out.trim() || 'nothing'));
  });
  const gone = new Promise<void>((resolve) => { child.on('exit', () => resolve()); });
  return { child, said, gone };
}
/** An app over `userData` that is killed while it holds the folder: its mark is left. */
async function killedApp(userData: string): Promise<number> {
  const one = app(userData);
  assert.equal(await one.said, 'first');
  one.child.kill('SIGKILL');
  await one.gone;
  return one.child.pid ?? 0;
}
function sandbox(run: (top: string) => Promise<void>) {
  return async () => {
    const top = mkdtempSync(join(tmpdir(), 'konai-instance-'));
    try { await run(top); } finally { rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
  };
}

test('the first app holds the data folder; a second beside it does not; the next one after it has gone does', sandbox(async (top) => {
  const userData = join(top, 'not', 'made', 'yet');
  const one = claimInstance(userData);
  assert.equal(await one.first, true);
  const two = claimInstance(userData);
  assert.equal(await two.first, false);
  // The second one going leaves the first one's mark.
  two.release();
  assert.equal(await claimInstance(userData).first, false);
  // Another process sees the same.
  const other = app(userData);
  assert.equal(await other.said, 'second');
  other.child.stdin?.end();
  await other.gone;
  // The first gone as it should: nothing of it is left, and the next is the first.
  one.release();
  assert.deepEqual(readdirSync(userData).filter((name) => name.startsWith('instance')), []);
  const three = claimInstance(userData);
  assert.equal(await three.first, true);
  three.release();
  // Released before it is known whether it is the first: nothing is held.
  const hasty = claimInstance(userData);
  hasty.release();
  await hasty.first;
  const four = claimInstance(userData);
  assert.equal(await four.first, true);
  four.release();
}));

test('an app that was killed leaves its mark: the next one is the first — also when the process id written there is another program\'s by now', sandbox(async (top) => {
  const userData = join(top, 'data');
  const dead = await killedApp(userData);
  assert.ok(dead > 0);
  // The id of the app that was killed has been given to another program meanwhile: one that runs (this test's
  // own parent stands in for it), named by the mark as the older konai-draw wrote it.
  writeFileSync(join(userData, 'instance.lock'), String(process.ppid));
  for (let i = 0; i < 2; i++) {
    const next = claimInstance(userData);
    assert.equal(await next.first, true, `start ${i + 1} after the kill`);
    next.release();
  }
  // And marks that hold no sense at all, or name a socket that is not there, or one that is no socket.
  writeFileSync(join(userData, 'instance.lock'), 'what');
  for (const mark of ['what', '', 'instance.0123456789ab.sock', 'instance.ba9876543210.sock']) {
    writeFileSync(join(userData, 'instance.first'), mark);
    writeFileSync(join(userData, 'instance.ba9876543210.sock'), 'no socket');
    const odd = claimInstance(userData);
    assert.equal(await odd.first, true, `the mark ${JSON.stringify(mark)}`);
    odd.release();
  }
}));

/** The folder the marks of `userData` lie in, once an app has left one: the data folder, or (its path too long for a socket: instance.ts) one of its own with the temporary files. */
const marksOf = (userData: string): string => {
  if (existsSync(join(userData, 'instance.first'))) return userData;
  const beside = join(tmpdir(), `konai-${createHash('sha256').update(resolve(userData)).digest('hex').slice(0, 12)}`);
  assert.ok(existsSync(join(beside, 'instance.first')), 'the mark of the app that was killed is found');
  return beside;
};

test('a taking-away left half done by an app that was killed (instance.breaking): given up as old — also when its time lies in the future (the clock was set back since)', { skip: process.platform === 'win32' }, sandbox(async (top) => {
  // A data folder the marks lie in, and one with a path too long for them (they lie with the temporary files).
  for (const userData of [join(top, 'data'), join(top, 'a'.repeat(60), 'b'.repeat(60))]) {
    await killedApp(userData);
    const marks = marksOf(userData), breaking = join(marks, 'instance.breaking');
    try {
      // In the future by more than a taking-away ever lasts, and by a lot; and long ago.
      for (const ahead of [3600, 20, -3600]) {
        mkdirSync(breaking);
        const at = Date.now() / 1000 + ahead;
        utimesSync(breaking, at, at);
        for (let i = 0; i < 2; i++) {
          const next = claimInstance(userData);
          assert.equal(await next.first, true, `start ${i + 1}, instance.breaking ${ahead} s ahead`);
          next.release();
        }
        assert.equal(existsSync(breaking), false, `instance.breaking ${ahead} s ahead is taken away`);
        await killedApp(userData);
      }
      // One held right now is another app's that is taking the mark away in this moment: it is left alone, and
      // this app is not the first beside it.
      mkdirSync(breaking);
      const beside = claimInstance(userData);
      assert.equal(await beside.first, false);
      beside.release();
      assert.equal(existsSync(breaking), true, 'a taking-away under way is not broken into');
    } finally {
      if (marks !== userData) rmSync(marks, { recursive: true, force: true });
    }
  }
}));

test('several apps started in the same moment over a mark left behind: one of them is the first, and only one', sandbox(async (top) => {
  for (let round = 0; round < 10; round++) {
    const userData = join(top, `data-${round}`);
    await killedApp(userData);
    const at = Date.now() + 700;
    const apps = Array.from({ length: 8 }, () => app(userData, at));
    const said = await Promise.all(apps.map((a) => a.said));
    for (const a of apps) a.child.stdin?.end();
    await Promise.all(apps.map((a) => a.gone));
    assert.equal(said.filter((s) => s === 'first').length, 1, `round ${round}: ${said.join(' ')}`);
    assert.equal(said.filter((s) => s === 'second').length, 7, `round ${round}: ${said.join(' ')}`);
  }
}));

test('a data folder with a long path (longer than a socket\'s may be): the same', sandbox(async (top) => {
  const userData = join(top, 'a'.repeat(60), 'b'.repeat(60));
  const one = claimInstance(userData);
  assert.equal(await one.first, true);
  const other = app(userData);
  assert.equal(await other.said, 'second');
  other.child.stdin?.end();
  await other.gone;
  one.release();
  await killedApp(userData);
  const next = claimInstance(userData);
  assert.equal(await next.first, true);
  next.release();
}));

test('a data folder that cannot be made: not the first — and not the second either: nothing says another konai-draw is there', sandbox(async (top) => {
  // A file where the folder should be.
  writeFileSync(join(top, 'data'), '');
  const got = claimInstance(join(top, 'data'));
  assert.equal(await got.first, false);
  // (A start is kept from being the app by another konai-draw alone — main.ts: handedOver. Counted as the second, konai-draw would never start here.)
  assert.equal(await got.state, 'unknown');
  got.release();
}));

/** `run` with `dir` (made here) for the temporary folder, as the system names it to this process. */
async function withTmp(dir: string, run: () => Promise<void>): Promise<void> {
  const before = process.env.TMPDIR;
  mkdirSync(dir, { recursive: true });
  process.env.TMPDIR = dir;
  try { await run(); } finally {
    if (before === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = before;
  }
}
/** A folder with a short path (a socket fits into a folder in it), removed after `run`. Not on Windows. */
function shortSandbox(run: (top: string) => Promise<void>) {
  return async () => {
    const top = mkdtempSync('/tmp/kd-');
    try { await run(top); } finally { rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
  };
}
/** Somebody listens in `dir`, and the mark there (instance.first) names their socket — as an app over it would have it. */
async function listenerIn(dir: string): Promise<net.Server> {
  const server = net.createServer((socket) => { socket.on('error', () => undefined); socket.destroy(); });
  await new Promise<void>((r) => { server.listen(join(dir, 'instance.0123456789ab.sock'), r); });
  writeFileSync(join(dir, 'instance.first'), 'instance.0123456789ab.sock');
  return server;
}

test('no socket can be had — not in the data folder, not beside the temporary files: not the second (nothing says another konai-draw is there)', { skip: process.platform === 'win32' }, sandbox(async (top) => {
  // (Both paths longer than a socket's may be.)
  const userData = join(top, 'a'.repeat(60), 'b'.repeat(60));
  await withTmp(join(top, 'c'.repeat(60), 'd'.repeat(60)), async () => {
    const got = claimInstance(userData);
    assert.equal(await got.first, false);
    assert.equal(await got.state, 'unknown');
    got.release();
  });
}));

test('the folder beside the temporary files is believed only while it is this user\'s own, and nobody else can write into it', { skip: process.platform === 'win32' }, shortSandbox(async (top) => {
  // (A data folder whose path is too long for a socket: its marks lie beside the temporary files.)
  const userData = join(top, 'a'.repeat(60), 'b'.repeat(60));
  const tmp = join(top, 't');
  await withTmp(tmp, async () => {
    const beside = join(tmp, `konai-${createHash('sha256').update(resolve(userData)).digest('hex').slice(0, 12)}`);
    // The temporary folder is shared: somebody was there first, made the folder so that all may write into it,
    // and answers at the socket the mark names — as a konai-draw that runs would.
    mkdirSync(beside);
    chmodSync(beside, 0o777);
    assert.equal(isOwnFolder(beside), false);
    const other = await listenerIn(beside);
    try {
      const got = claimInstance(userData);
      // Not the second — konai-draw would never start here, and there is no konai-draw to close.
      assert.equal(await got.state, 'unknown');
      assert.equal(await got.first, false);
      got.release();
      assert.equal(heldSince(userData), null, 'the time of a mark in such a folder says nothing');
      // The same folder, this user's own and closed to the others: who answers there is a konai-draw of this user's.
      chmodSync(beside, 0o700);
      assert.equal(isOwnFolder(beside), true);
      const second = claimInstance(userData);
      assert.equal(await second.state, 'second');
      second.release();
      assert.notEqual(heldSince(userData), null);
      // Writable by the group alone: not this user's alone either.
      chmodSync(beside, 0o770);
      const third = claimInstance(userData);
      assert.equal(await third.state, 'unknown');
      third.release();
    } finally {
      await new Promise<void>((r) => { other.close(() => r()); });
    }
    // A link in the folder's place (it may lead anywhere): not a folder of this user's own.
    rmSync(beside, { recursive: true, force: true });
    mkdirSync(join(top, 'elsewhere'));
    symlinkSync(join(top, 'elsewhere'), beside);
    assert.equal(isOwnFolder(beside), false);
    const linked = claimInstance(userData);
    assert.equal(await linked.state, 'unknown');
    linked.release();
    assert.deepEqual(readdirSync(join(top, 'elsewhere')), [], 'nothing is put where the link leads');
  });
}));

test('what a claim says: the first, the second beside it, the first again once that is gone', sandbox(async (top) => {
  const userData = join(top, 'data');
  const one = claimInstance(userData);
  assert.equal(await one.state, 'first');
  const two = claimInstance(userData);
  assert.equal(await two.state, 'second');
  two.release();
  one.release();
  const three = claimInstance(userData);
  assert.equal(await three.state, 'first');
  three.release();
}));

test('since when the first app has held the data folder is told by its mark, where marks have a time', sandbox(async (top) => {
  const userData = join(top, 'data');
  assert.equal(heldSince(userData), null, 'no folder, no mark');
  const before = Date.now();
  const one = claimInstance(userData);
  assert.equal(await one.first, true);
  // (Asked by one clock both times: a mark's time a moment ahead of the clock counts as the clock's.)
  const now = Date.now();
  const since = heldSince(userData, now);
  if (process.platform === 'win32') {
    // (A pipe has no time: how long it has been held is seen by whoever waits.)
    assert.equal(since, null);
  } else {
    // (Times on a disk may be a little coarser than the clock's.)
    assert.ok(since !== null && since >= before - 2000 && since <= now, `${since} is between ${before} and ${now}`);
    // A second app beside it does not change it; a clock set back since is not believed.
    const two = claimInstance(userData);
    assert.equal(await two.first, false);
    assert.equal(heldSince(userData, now), since);
    two.release();
    assert.equal(heldSince(userData, (since ?? 0) - 5000), null);
  }
  one.release();
  assert.equal(heldSince(userData), null, 'the mark is gone with the app');
}));
