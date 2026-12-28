// A folder taken away once a process is gone (main/tidyLater.ts): the throwaway profile of a render.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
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

test('a folder is removed once the process is gone — with what the process wrote into it at its very end; not before', async () => {
  const base = mkdtempSync(join(tmpdir(), 'konai-tidy-'));
  try {
    const dir = join(base, 'profile of a render'), go = join(base, 'go');
    mkdirSync(dir);
    writeFileSync(join(dir, 'written before'), 'x');
    // A process that stays until it is told to go, and then writes into the folder as it ends (as Chromium does).
    const child = spawn(process.execPath, ['-e', `const fs = require('node:fs'); const [dir, go] = process.argv.slice(-2);
      const wait = () => { if (!fs.existsSync(go)) return setTimeout(wait, 20); fs.mkdirSync(dir + '/Cache', { recursive: true }); fs.writeFileSync(dir + '/Cache/at the end', 'x'); };
      wait();`, '--', dir, go], { stdio: 'ignore' });
    const ended = new Promise<void>((done) => { child.on('exit', () => done()); });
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
