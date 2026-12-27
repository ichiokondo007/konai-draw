// A drawing's file is written whole or not at all: by a file beside it that takes its place. What dies in the
// middle of writing leaves the file as it was.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, linkSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeWhole } from '../src/main/writeWhole.ts';

function sandbox(run: (dir: string) => Promise<void>) {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), 'konai-whole-'));
    try { await run(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
  };
}
const coded = (code: string): Error => Object.assign(new Error(code), { code });
const posix = process.platform !== 'win32';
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
