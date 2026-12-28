// A folder taken away once a process is gone (main/tidyLater.ts): the throwaway profile of a render.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeOnceGone } from '../src/main/tidyLater.ts';

const sleep = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
/** Waits until `is` holds; false when it does not within `ms` (a limit for a helper that never comes, not a wait that is counted on). */
async function until(is: () => boolean, ms = 60000): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end && !is();) await sleep(50);
  return is();
}

/** A process that stays until the file `go` is there, and then writes into `dir` as it ends (as Chromium does). */
const stays = (dir: string, go: string): ChildProcess => spawn(process.execPath, ['-e', `const fs = require('node:fs'); const [dir, go] = process.argv.slice(-2);
  const wait = () => { if (!fs.existsSync(go)) return setTimeout(wait, 20); fs.mkdirSync(dir + '/Cache', { recursive: true }); fs.writeFileSync(dir + '/Cache/at the end', 'x'); };
  wait();`, '--', dir, go], { stdio: 'ignore' });

test('a folder is removed once the process is gone — with what the process wrote into it at its very end; not before', async () => {
  const base = mkdtempSync(join(tmpdir(), 'konai-tidy-'));
  let child: ChildProcess | null = null;
  try {
    const dir = join(base, 'profile of a render'), go = join(base, 'go');
    mkdirSync(dir);
    writeFileSync(join(dir, 'written before'), 'x');
    const started = child = stays(dir, go);
    const ended = new Promise<void>((done) => { started.on('exit', () => done()); });
    assert.equal(typeof child.pid, 'number');
    assert.equal(removeOnceGone(dir, child.pid), true);
    // (While the process is there, the folder is its own. Long enough for a helper to have started and looked.)
    await sleep(1500);
    assert.equal(existsSync(join(dir, 'written before')), true, 'not removed while the process runs');
    writeFileSync(go, '');
    await ended;
    assert.equal(await until(() => !existsSync(dir)), true, 'removed once the process is gone');
    assert.equal(existsSync(base), true, 'nothing but that folder');
  } finally {
    // (Whatever failed above: the process started here does not outlive the test — the run would never end.)
    child?.kill('SIGKILL');
    rmSync(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  }
});

test('a folder that is gone already, and a process that is gone already, fail nothing', async () => {
  const base = mkdtempSync(join(tmpdir(), 'konai-tidy-'));
  try {
    const dir = join(base, 'left');
    mkdirSync(dir);
    writeFileSync(join(dir, 'a'), 'x');
    const child = spawn(process.execPath, ['-e', ''], { stdio: 'ignore' });
    await new Promise<void>((done) => { child.on('exit', () => done()); });
    assert.equal(removeOnceGone(dir, child.pid), true);
    assert.equal(await until(() => !existsSync(dir)), true);
    assert.equal(removeOnceGone(join(base, 'never there'), child.pid), true);
  } finally {
    rmSync(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  }
});

test('what is written into the folder after it was removed — by a helper of the process, at its own end — is removed too: the folder is removed once more', async () => {
  const base = mkdtempSync(join(tmpdir(), 'konai-tidy-'));
  let child: ChildProcess | null = null;
  try {
    const dir = join(base, 'profile'), go = join(base, 'go');
    mkdirSync(dir);
    const started = child = stays(dir, go);
    const ended = new Promise<void>((done) => { started.on('exit', () => done()); });
    // (The second removal a while after the first — longer than the app has it: what is written in between is
    // written by this test, which may be kept waiting by a busy machine.)
    assert.equal(removeOnceGone(dir, child.pid, 5000), true);
    writeFileSync(go, '');
    await ended;
    assert.equal(await until(() => !existsSync(dir)), true, 'removed once the process is gone');
    // Written again right after (as a helper of Chromium's does, which ends a moment after the app).
    mkdirSync(join(dir, 'Cache'), { recursive: true });
    writeFileSync(join(dir, 'Cache', 'written late'), 'x');
    assert.equal(await until(() => !existsSync(dir), 30000), true, 'removed once more');
  } finally {
    child?.kill('SIGKILL');
    rmSync(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  }
});
