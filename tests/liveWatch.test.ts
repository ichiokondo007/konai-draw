// The watch on an open drawing's file: a change from outside is handed on once, with the file's new text; what
// the app wrote itself is not; another file in the folder is nobody's business; a file gone is said.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLiveWatch, revisionOfText } from '../src/main/liveWatch.ts';
import type { LiveChange } from '../src/main/liveWatch.ts';
import { revisionOf } from '../src/mcp/tools.ts';

const drawing = (label: string): string => JSON.stringify({ type: 'konai-draw', version: 2, elements: [{ id: 'aaaaaaaaaaaaaaaa', type: 'rectangle', x: 0, y: 0, width: 100, height: 60, labels: { center: label } }] });
/** Written as the MCP server writes: a temporary file, then a rename over the drawing. */
const writeOver = async (file: string, text: string): Promise<void> => {
  writeFileSync(`${file}.tmp`, text);
  // (On Windows a file that is being read — by the watch under test, in this very process — cannot be renamed
  // over until the read is done: tried again after a pause that lets it finish, as the server itself tries again.)
  for (let go = 0; ; go++) {
    try { renameSync(`${file}.tmp`, file); return; } catch (err) {
      if (go >= 80 || !(err instanceof Error && 'code' in err && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES'))) throw err;
      await new Promise((r) => setTimeout(r, 25));
    }
  }
};
const until = async (ok: () => boolean, ms = 4000) => { const end = Date.now() + ms; while (!ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 20)); return ok(); };
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

function sandbox(run: (dir: string, got: LiveChange[], watch: ReturnType<typeof createLiveWatch>) => Promise<void>) {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), 'konai-live-'));
    const got: LiveChange[] = [];
    const watch = createLiveWatch({ onChange: (c) => { got.push(c); }, pollMs: 150 });
    try { await run(dir, got, watch); } finally { watch.stop(); rmSync(dir, { recursive: true, force: true }); }
  };
}

test('the revision of a text is the one the MCP server gives', () => {
  assert.equal(revisionOfText(drawing('A')), revisionOf(drawing('A')));
});

test('a change from outside is handed on once, with the new text; the same text written again is not', sandbox(async (dir, got, watch) => {
  const file = join(dir, 'a.konai');
  writeFileSync(file, drawing('A'));
  await watch.watch(file, drawing('A'));
  await writeOver(file, drawing('B'));
  assert.ok(await until(() => got.length === 1), 'the change arrives');
  assert.deepEqual({ file: got[0].file, text: got[0].text, revision: got[0].revision, gone: got[0].gone }, { file, text: drawing('B'), revision: revisionOfText(drawing('B')), gone: false });
  await writeOver(file, drawing('B'));
  await pause(500);
  assert.equal(got.length, 1, 'nothing new, nothing said');
  await writeOver(file, drawing('C'));
  assert.ok(await until(() => got.length === 2));
  assert.equal(got[1].text, drawing('C'));
}));

test('what the app wrote itself is not handed back to it; a look on demand finds what is there', sandbox(async (dir, got, watch) => {
  const file = join(dir, 'a.konai');
  writeFileSync(file, drawing('A'));
  await watch.watch(file, drawing('A'));
  assert.equal(await watch.write(file, drawing('mine'), async () => { await writeOver(file, drawing('mine')); return true; }), true);
  await pause(500);
  assert.equal(got.length, 0);
  // Asked at once (before saving): the change is the answer, and it is not said a second time.
  writeFileSync(file, drawing('theirs'));
  const found = await watch.look();
  assert.equal(found?.text, drawing('theirs'));
  await pause(500);
  assert.equal(got.length, 0);
  assert.equal(await watch.look(), null);
}));

test('while the app writes the file, however long it takes, the file as it was is not told as a change', sandbox(async (dir, got, watch) => {
  const file = join(dir, 'a.konai');
  writeFileSync(file, drawing('A'));
  await watch.watch(file, drawing('A'));
  let finish: () => void = () => undefined;
  const slow = new Promise<void>((r) => { finish = r; });
  const saved = watch.write(file, drawing('mine'), async () => { writeFileSync(`${file}.tmp`, 'x'); await slow; await writeOver(file, drawing('mine')); return true; });
  await pause(500);
  assert.equal(got.length, 0, 'the watch looked at nothing meanwhile');
  assert.equal(watch.known(), revisionOfText(drawing('A')), 'not written yet: not what the file holds');
  finish();
  assert.equal(await saved, true);
  assert.equal(watch.known(), revisionOfText(drawing('mine')));
  await pause(500);
  assert.equal(got.length, 0);
  // What could not be written is not what the file holds.
  assert.equal(await watch.write(file, drawing('never'), async () => false), false);
  assert.equal(await watch.look(), null);
  assert.equal(got.length, 0);
}));

test('what is changed outside before the app changes the file is handed on at the last look, not written over unseen', sandbox(async (dir, got, watch) => {
  const file = join(dir, 'a.konai');
  writeFileSync(file, drawing('A'));
  await watch.watch(file, drawing('A'));
  assert.equal(await watch.look(), null);
  // The app's writing takes its time; meanwhile the file is changed outside. Then the app is ready to change the file.
  let ready: () => void = () => undefined;
  const slow = new Promise<void>((r) => { ready = r; });
  const seenAtLastLook: number[] = [];
  const saved = watch.write(file, drawing('mine'), async (justBefore) => {
    await slow;
    await justBefore();
    seenAtLastLook.push(got.length);
    await writeOver(file, drawing('mine'));
    return true;
  });
  await pause(50);
  await writeOver(file, drawing('theirs'));
  await pause(400);
  assert.equal(got.length, 0, 'no look falls into the writing');
  ready();
  assert.equal(await saved, true);
  assert.deepEqual(seenAtLastLook, [1], 'handed on before the file is changed');
  assert.equal(got[0].text, drawing('theirs'));
  assert.equal(got[0].gone, false);
  assert.equal(watch.known(), revisionOfText(drawing('mine')));
  await pause(500);
  assert.equal(got.length, 1, 'and the app\'s own writing after it is no change');
  // Nothing changed outside: the last look hands nothing on. A file half written, or gone, is not handed on either.
  assert.equal(await watch.write(file, drawing('mine2'), async (justBefore) => { await justBefore(); await writeOver(file, drawing('mine2')); return true; }), true);
  assert.equal(await watch.write(file, drawing('mine3'), async (justBefore) => { writeFileSync(file, '{"type":"konai-dr'); await justBefore(); await writeOver(file, drawing('mine3')); return true; }), true);
  assert.equal(await watch.write(file, drawing('mine4'), async (justBefore) => { rmSync(file); await justBefore(); writeFileSync(file, drawing('mine4')); return true; }), true);
  await pause(500);
  assert.equal(got.length, 1);
  assert.equal(watch.watched(), file, 'the watch goes on');
  // A file that is not the watched one is written without a look.
  assert.equal(await watch.write(join(dir, 'other.konai'), drawing('x'), async (justBefore) => { await justBefore(); return true; }), true);
  assert.equal(got.length, 1);
}));

test('a write that hangs does not hold up the watch on the next file', sandbox(async (dir, got, watch) => {
  const file = join(dir, 'a.konai'), other = join(dir, 'b.konai');
  writeFileSync(file, drawing('A'));
  writeFileSync(other, drawing('B'));
  await watch.watch(file, drawing('A'));
  void watch.write(file, drawing('mine'), () => new Promise(() => undefined));
  await watch.watch(other, drawing('B'));
  await writeOver(other, drawing('B2'));
  assert.ok(await until(() => got.length === 1));
  assert.equal(got[0].text, drawing('B2'));
}));

test('another file of the folder, a file half written, and a drawing no longer watched say nothing', sandbox(async (dir, got, watch) => {
  const file = join(dir, 'a.konai'), other = join(dir, 'b.konai');
  writeFileSync(file, drawing('A'));
  writeFileSync(other, drawing('B'));
  await watch.watch(file, drawing('A'));
  await writeOver(other, drawing('B2'));
  writeFileSync(file, '{"type":"konai-draw","elements":[');
  await pause(500);
  assert.equal(got.length, 0, 'not a drawing yet: not handed on');
  await writeOver(file, drawing('A2'));
  assert.ok(await until(() => got.length === 1));
  // Another drawing is opened: the first is watched no more.
  await watch.watch(other, drawing('B2'));
  await writeOver(file, drawing('A3'));
  await pause(500);
  assert.equal(got.length, 1);
  await writeOver(other, drawing('B3'));
  assert.ok(await until(() => got.length === 2));
  assert.equal(got[1].file, other);
  await watch.watch(null, null);
  await writeOver(other, drawing('B4'));
  await pause(500);
  assert.equal(got.length, 2);
}));

test('a file that is gone is said once, and the watch ends', sandbox(async (dir, got, watch) => {
  const file = join(dir, 'a.konai');
  writeFileSync(file, drawing('A'));
  await watch.watch(file, drawing('A'));
  rmSync(file);
  assert.ok(await until(() => got.length === 1));
  assert.equal(got[0].gone, true);
  writeFileSync(file, drawing('back'));
  await pause(500);
  assert.equal(got.length, 1);
}));
