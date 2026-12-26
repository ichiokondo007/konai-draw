// The first konai-draw over a data folder, and a second one beside it (main/instance.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { INSTANCE_FILE, claimInstance } from '../src/main/instance.ts';

test('the first app holds the data folder; a second beside it does not; the next one after it has gone does', () => {
  const top = mkdtempSync(join(tmpdir(), 'konai-instance-'));
  try {
    const userData = join(top, 'not', 'made', 'yet'), file = join(userData, INSTANCE_FILE);
    const everyone = (): boolean => true, nobody = (): boolean => false;
    const one = claimInstance(userData, 100, everyone);
    assert.equal(one.first, true);
    assert.equal(readFileSync(file, 'utf8'), '100');
    const two = claimInstance(userData, 200, everyone);
    assert.equal(two.first, false);
    // The second one going leaves the first one's file.
    two.release();
    assert.equal(readFileSync(file, 'utf8'), '100');
    assert.equal(claimInstance(userData, 300, everyone).first, false);
    // The first gone as it should: the next is the first.
    one.release();
    assert.equal(existsSync(file), false);
    const three = claimInstance(userData, 300, everyone);
    assert.equal(three.first, true);
    // Killed (its file is left, its process is gone): taken over.
    const four = claimInstance(userData, 400, nobody);
    assert.equal(four.first, true);
    assert.equal(readFileSync(file, 'utf8'), '400');
    // The one killed does not take the new holder's file away, should it still try.
    three.release();
    assert.equal(readFileSync(file, 'utf8'), '400');
    // A file that holds no process id is taken over; this process's own id (the file left by itself) too.
    writeFileSync(file, 'what');
    assert.equal(claimInstance(userData, 500, everyone).first, true);
    assert.equal(claimInstance(userData, 500, everyone).first, true);
    // Really asked of the system: this process is running, and holds it against another.
    writeFileSync(file, String(process.pid));
    assert.equal(claimInstance(userData, process.pid + 1).first, false);
  } finally { rmSync(top, { recursive: true, force: true }); }
});

test('a data folder that cannot be written: counted as the second', () => {
  const top = mkdtempSync(join(tmpdir(), 'konai-instance-'));
  try {
    // A file where the folder should be.
    writeFileSync(join(top, 'data'), '');
    const got = claimInstance(join(top, 'data'), 100, () => true);
    assert.equal(got.first, false);
    got.release();
  } finally { rmSync(top, { recursive: true, force: true }); }
});
