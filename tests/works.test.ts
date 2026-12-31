// The works: the drawings the app keeps by itself, one folder each (main/works.ts, core/works.ts) — written
// whole, listed from the folders, taken away, tidied; and the autosave of konai-draw up to 0.9.6 taken in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { LEFT_AFTER_MS, PEEK_PICTURES_BYTES, THUMB_MAX_BYTES, WORKS_DIR, createWorks } from '../src/main/works.ts';
import type { WorkMeta, WorkWrite, WorksHow } from '../src/main/works.ts';
import { noteAutosaveFile } from '../src/main/reopen.ts';
import { revisionOfText } from '../src/main/liveWatch.ts';
import { draftLabel, draftNameFrom, isWorkId, workIdFrom, workWhen } from '../src/core/works.ts';
import { createElement } from '../src/core/elements.ts';
import { serialize } from '../src/core/scene.ts';

function sandbox(run: (userData: string, dir: string) => Promise<void>) {
  return async () => {
    const top = mkdtempSync(join(tmpdir(), 'konai-works-'));
    const userData = join(top, 'userdata'), dir = join(top, 'work');
    mkdirSync(userData); mkdirSync(dir);
    try { await run(userData, dir); } finally { rmSync(top, { recursive: true, force: true }); }
  };
}
/** A drawing's text with `n` boxes (the first at `x`), and the pictures named. */
function drawing(n: number, x = 0, pictures: string[] = []): string {
  const boxes = Array.from({ length: n }, (_, i) => ({ ...createElement('rectangle', x + i * 10, 0, {}, () => 0.5), id: `box${i}` }));
  const pics = pictures.map((fileId, i) => ({ ...createElement('rectangle', 0, 100 + i * 10, {}, () => 0.5), id: `pic${i}`, type: 'image' as const, fileId, width: 40, height: 40 }));
  return serialize([...boxes, ...pics], {});
}
const DRAFT: WorkWrite = { link: null, dirty: true, touched: true, changed: true };
const worksDir = (userData: string): string => join(userData, WORKS_DIR);
const metaOf = (userData: string, id: string): WorkMeta => JSON.parse(readFileSync(join(worksDir(userData), id, 'meta.json'), 'utf8'));
const names = (userData: string): string[] => (existsSync(worksDir(userData)) ? readdirSync(worksDir(userData)).sort() : []);
/** Every file under `dir` (but the works) with its content and time: the old autosave must come out of a start as it went in. */
function snapshot(dir: string): string {
  const out: string[] = [];
  const walk = (at: string): void => {
    for (const name of readdirSync(at).sort()) {
      const full = join(at, name), st = statSync(full);
      if (st.isDirectory()) { if (full !== join(dir, WORKS_DIR)) walk(full); } else out.push(`${full.slice(dir.length)} ${st.mtimeMs} ${readFileSync(full).toString('base64')}`);
    }
  };
  walk(dir);
  return out.join('\n');
}
const coded = (code: string): Error => Object.assign(new Error(code), { code });
/** A clock the test sets. */
function clock(at = 1_800_000_000_000): { now: () => number; step: (ms: number) => void } {
  let t = at;
  return { now: () => t, step: (ms) => { t += ms; } };
}
const age = (file: string, ms: number): void => { const at = new Date(Date.now() - ms); utimesSync(file, at, at); };

test('an id is 26 letters: the time it was made, then 80 random bits; nothing else is taken for one', () => {
  const zero = new Uint8Array(10), ones = new Uint8Array(10).fill(255);
  assert.equal(workIdFrom(0, zero), '0'.repeat(26));
  assert.equal(workIdFrom(2 ** 48 - 1, ones), `7${'Z'.repeat(25)}`);
  // (The example of the ULID specification: 2016-07-30 23:54:10.259.)
  assert.equal(workIdFrom(1469918176385, zero).slice(0, 10), '01ARYZ6S41');
  assert.ok(workIdFrom(1000, ones) < workIdFrom(1001, zero), 'a later one sorts after an earlier one');
  for (let i = 0; i < 50; i++) assert.ok(isWorkId(workIdFrom(Date.now(), crypto.getRandomValues(new Uint8Array(10)))));
  assert.throws(() => workIdFrom(0, new Uint8Array(9)));
  const good = '01JGQ2X4ABCDEFGHJKMNPQRSTV';
  assert.ok(isWorkId(good));
  for (const bad of [
    '', good.slice(1), `${good}0`, good.toLowerCase(), `8${good.slice(1)}`, `${good.slice(0, 25)}I`, `${good.slice(0, 25)}L`, `${good.slice(0, 25)}O`, `${good.slice(0, 25)}U`,
    '..', '../../../../../../../etc/passwd', `../${good}`, `${good}/..`, `${good.slice(0, 13)}/${good.slice(14)}`, `${good.slice(0, 13)}\\${good.slice(14)}`, `${good.slice(0, 25)}\n`, `${good.slice(0, 25)}\0`,
    '.trash-01JGQ2X4ABCDEFGHJKMNPQRSTV', 'imported.json', 26, null, undefined, [good], { id: good },
  ]) assert.equal(isWorkId(bad), false, String(bad));
});

test('a work is a folder: its drawing, then its meta — which names it, counts it, and says which drawing it speaks of', sandbox(async (userData) => {
  const time = clock(), works = createWorks(userData, time);
  const id = (await works.create(true)).id;
  assert.ok(isWorkId(id));
  assert.deepEqual(names(userData), [], 'a new work is nothing on the disk until it is written');
  assert.equal(await works.read(id), null);
  const text = drawing(2);
  assert.equal(await works.write(id, text, DRAFT), true);
  assert.deepEqual(readdirSync(join(worksDir(userData), id)).sort(), ['drawing.konai', 'meta.json'], 'nothing is left beside them');
  assert.equal(readFileSync(join(worksDir(userData), id, 'drawing.konai'), 'utf8'), text);
  assert.deepEqual(metaOf(userData, id), { version: 1, id, name: '無題 1', createdAt: time.now(), updatedAt: time.now(), file: null, dirty: true, touched: true, elements: 2, drawing: revisionOfText(text), origin: null });
  const back = await works.read(id);
  assert.deepEqual(JSON.parse(back?.text ?? '').elements, JSON.parse(text).elements);
  assert.equal(back?.meta?.name, '無題 1');
  // The time of the last change is the person's last change: a write after the view alone moved leaves it.
  const made = time.now();
  time.step(5000);
  await works.write(id, drawing(2, 0), { ...DRAFT, changed: false });
  assert.deepEqual([metaOf(userData, id).createdAt, metaOf(userData, id).updatedAt], [made, made]);
  time.step(5000);
  await works.write(id, drawing(3), DRAFT);
  assert.deepEqual([metaOf(userData, id).createdAt, metaOf(userData, id).updatedAt, metaOf(userData, id).elements, metaOf(userData, id).name], [made, made + 10000, 3, '無題 1']);
  // Another run (nothing remembered): the work goes on under its name, from the time it was made.
  time.step(1000);
  await createWorks(userData, time).write(id, drawing(4), DRAFT);
  assert.deepEqual([metaOf(userData, id).createdAt, metaOf(userData, id).name, metaOf(userData, id).elements], [made, '無題 1', 4]);
}));

test('drafts are named 無題 1, 無題 2…: the first number no draft has', sandbox(async (userData) => {
  const works = createWorks(userData);
  const [a, b, c] = [(await works.create()).id, (await works.create()).id, (await works.create()).id];
  for (const id of [a, b, c]) await works.write(id, drawing(1), DRAFT);
  assert.deepEqual([a, b, c].map((id) => metaOf(userData, id).name), ['無題 1', '無題 2', '無題 3']);
  assert.equal(await works.discard(b), true);
  const d = (await works.create()).id;
  await works.write(d, drawing(1), DRAFT);
  assert.equal(metaOf(userData, d).name, '無題 2');
}));

test('a new draft whose window is gone before it was written keeps no name; one that was written keeps it', sandbox(async (userData) => {
  const works = createWorks(userData);
  const a = await works.create(true), b = await works.create(true);
  assert.deepEqual([a.name, b.name], ['無題 1', '無題 2']);
  // (Never written: with its window gone it is no work, and its name is the next draft's.)
  await works.release(a.id);
  assert.equal((await works.create(true)).name, '無題 1');
  // (Written: it is a draft, kept — released, it is still there under its name.)
  await works.write(b.id, drawing(1), DRAFT);
  await works.release(b.id);
  assert.equal(metaOf(userData, b.id).name, '無題 2');
  assert.equal((await works.create(true)).name, '無題 3');
}));

test('a new draft whose window is gone while its first write is under way is kept, with its name', sandbox(async (userData) => {
  // (The meta comes into its place late: a slow disk. The window is gone meanwhile.)
  const works = createWorks(userData, { rename: async (from, to) => { if (basename(to) === 'meta.json') await new Promise((r) => setTimeout(r, 300)); await fs.rename(from, to); } });
  const a = await works.create(true);
  const written = works.write(a.id, drawing(2), DRAFT);
  const released = works.release(a.id);
  assert.equal(await written, true);
  await released;
  assert.equal(metaOf(userData, a.id).name, '無題 1');
  assert.deepEqual((await works.list()).map((w) => [w.id, w.name, w.elements]), [[a.id, '無題 1', 2]]);
  assert.equal((await works.create(true)).name, '無題 2');
  // A first write that failed after the drawing was there: the drawing is kept all the same.
  let failing = true;
  const poor = createWorks(userData, { rename: async (from, to) => { if (failing && basename(to) === 'meta.json') throw new Error('no'); await fs.rename(from, to); } });
  const b = await poor.create(true);
  assert.equal(await poor.write(b.id, drawing(3), DRAFT), false);
  await poor.release(b.id);
  failing = false;
  assert.equal((await poor.list()).some((w) => w.id === b.id && w.elements === 3), true);
}));

test('a work of a file notes the file, the revision the drawing is in step with, and whether it is saved', sandbox(async (userData, dir) => {
  const time = clock(), works = createWorks(userData, time);
  const file = join(dir, 'a.konai');
  writeFileSync(file, drawing(1));
  const saved = (await works.create()).id, unsaved = (await works.create()).id, draft = (await works.create()).id;
  await works.write(saved, drawing(1), { link: { file, revision: 'abc', dirty: false }, dirty: false, touched: true, changed: true });
  time.step(10);
  await works.write(unsaved, drawing(2), { link: { file, revision: 'abc', dirty: true }, dirty: true, touched: true, changed: true });
  time.step(10);
  await works.write(draft, drawing(3), DRAFT);
  assert.deepEqual(metaOf(userData, saved).file, { path: file, real: await fs.realpath(file), revision: 'abc' });
  assert.deepEqual([metaOf(userData, saved).dirty, metaOf(userData, saved).name, metaOf(userData, unsaved).dirty], [false, '', true]);
  // The list: what a person would look for — the drafts, and a file's work only with something unsaved; the newest first.
  assert.deepEqual((await works.list()).map((w) => [w.id, w.name, w.file, w.dirty, w.elements, w.open]), [[draft, '無題 1', null, true, 3, false], [unsaved, '', file, true, 2, false]]);
  // A file's work that goes on with no file (it came back so: the file changed, or is gone) is a draft that says
  // where it is from: it bears no name of its own (no 無題 N), and is called after the file.
  await works.write(unsaved, drawing(2), { ...DRAFT, changed: false });
  assert.deepEqual([metaOf(userData, unsaved).file, metaOf(userData, unsaved).origin, metaOf(userData, unsaved).name], [null, 'a.konai', '']);
  assert.deepEqual((await works.list()).map((w) => [w.id, w.name, w.file, w.origin]), [[draft, '無題 1', null, null], [unsaved, 'a（保存されなかった変更）', null, 'a.konai']]);
  // … and stays that through the writes that follow.
  await works.write(unsaved, drawing(4), DRAFT);
  assert.deepEqual([metaOf(userData, unsaved).origin, metaOf(userData, unsaved).name], ['a.konai', '']);
  // Saved to a file, a draft is that file's work: it is in the list no more, and its name is free again.
  await works.write(draft, drawing(3), { link: { file, revision: 'def', dirty: false }, dirty: false, touched: true, changed: false });
  assert.deepEqual([metaOf(userData, draft).file?.revision, metaOf(userData, draft).origin, metaOf(userData, draft).name], ['def', null, '']);
  assert.deepEqual((await works.list()).map((w) => w.id), [unsaved]);
  assert.equal((await works.create(true)).name, '無題 1');
  // A file whose real path does not answer holds no write up (it is noted by its path).
  const slow = createWorks(userData, { real: () => new Promise(() => undefined) });
  const from = Date.now(), w = (await slow.create()).id;
  assert.equal(await slow.write(w, drawing(1), { link: { file, revision: 'abc', dirty: true }, dirty: true, touched: true, changed: true }), true);
  assert.equal(await slow.write(w, drawing(2), { link: { file: join(dir, 'b.konai'), revision: 'abc', dirty: true }, dirty: true, touched: true, changed: true }), true);
  assert.ok(Date.now() - from < 3000, `${Date.now() - from} ms`);
  assert.equal(metaOf(userData, w).file?.real, join(dir, 'b.konai'));
}));

test('a write that ends between the drawing and its meta: the meta left beside its place is believed — name, file and all', sandbox(async (userData, dir) => {
  const file = join(dir, 'a.konai');
  let dying = false;
  // (As an app that is ended there: the meta is never put in its place.)
  const how: WorksHow = { rename: async (from, to) => { if (dying && basename(to) === 'meta.json') throw coded('EIO'); await fs.rename(from, to); } };
  const works = createWorks(userData, how);
  const id = (await works.create()).id, draft = await works.create(true);
  const link = { file, revision: 'abc', dirty: true };
  await works.write(id, drawing(1), { link, dirty: true, touched: true, changed: true });
  await works.write(draft.id, drawing(1, 50), DRAFT);
  dying = true;
  const newer = drawing(2);
  assert.equal(await works.write(id, newer, { link, dirty: true, touched: true, changed: true }), false);
  assert.equal(await works.write(draft.id, drawing(3, 50), DRAFT), false);
  assert.equal(metaOf(userData, id).drawing, revisionOfText(drawing(1)), 'meta.json speaks of the older drawing');
  // As a later run finds it.
  const later = createWorks(userData);
  assert.deepEqual((await later.list()).map((w) => [w.id, w.file, w.name, w.dirty, w.elements]).sort(), [[id, file, '', true, 2], [draft.id, null, draft.name, true, 3]].sort(), 'the file\'s work is the file\'s, the draft has its name');
  assert.deepEqual(await later.ofFile(file), [id]);
  assert.equal((await later.create(true)).name, '無題 2', 'the name of the draft is taken');
  assert.deepEqual(await later.tidy(new Set()), []);
  const back = await later.read(id);
  assert.deepEqual(JSON.parse(back?.text ?? '').elements, JSON.parse(newer).elements, 'the drawing is the newer one, whole');
  assert.deepEqual([back?.meta?.file?.path, back?.meta?.dirty, back?.meta?.elements], [file, true, 2]);
  // (Read by who may write: the meta is in its place from here on.)
  assert.equal(metaOf(userData, id).drawing, revisionOfText(newer));
  assert.deepEqual(readdirSync(join(worksDir(userData), id)).sort(), ['drawing.konai', 'meta.json']);
}));

test('a drawing neither meta speaks of (an older konai-draw ended between the two): kept, its file is not believed', sandbox(async (userData, dir) => {
  const file = join(dir, 'a.konai');
  const works = createWorks(userData);
  const id = (await works.create()).id;
  const link = { file, revision: 'abc', dirty: false };
  await works.write(id, drawing(1), { link, dirty: false, touched: true, changed: true });
  assert.equal((await works.read(id))?.meta?.file?.path, file);
  const folder = join(worksDir(userData), id), newer = drawing(2);
  // A meta left beside its place that speaks of another drawing is not believed either.
  writeFileSync(join(folder, 'meta.next.json'), JSON.stringify({ ...metaOf(userData, id), drawing: revisionOfText(drawing(7)) }));
  assert.equal((await createWorks(userData).read(id))?.meta?.file?.path, file, 'meta.json speaks of the drawing: it is the one believed');
  writeFileSync(join(folder, 'drawing.konai'), newer);
  const later = createWorks(userData);
  const back = await later.read(id);
  assert.deepEqual(JSON.parse(back?.text ?? '').elements, JSON.parse(newer).elements, 'the drawing is the newer one, whole');
  assert.equal(back?.meta, null, 'the metas speak of other drawings: not believed');
  assert.deepEqual((await later.list()).map((w) => [w.id, w.file, w.dirty, w.elements]), [[id, null, true, 2]], 'it is a draft with no file, and nothing of it is called saved');
  // … and is not tidied away as a saved file's work (which its meta still calls it).
  assert.deepEqual(await later.tidy(new Set()), []);
  assert.ok(existsSync(join(folder, 'drawing.konai')));
  // The next write makes it whole again.
  assert.equal(await later.write(id, newer, DRAFT), true);
  assert.equal((await later.read(id))?.meta?.file, null);
  assert.deepEqual(readdirSync(folder).sort(), ['drawing.konai', 'meta.json']);
}));

test('a write under way can be waited for: settled only once the drawing and its meta are both there', sandbox(async (userData) => {
  let held: (() => void) | null = null, reached: () => void = () => undefined;
  const atMeta = new Promise<void>((r) => { reached = r; });
  const works = createWorks(userData, { rename: async (from, to) => { if (basename(to) === 'meta.json') { reached(); await new Promise<void>((r) => { held = r; }); } await fs.rename(from, to); } });
  await works.settled();
  const id = (await works.create()).id;
  const written = works.write(id, drawing(1), DRAFT);
  let over = false;
  const settled = works.settled().then(() => { over = true; });
  await atMeta;
  assert.ok(existsSync(join(worksDir(userData), id, 'drawing.konai')) && !existsSync(join(worksDir(userData), id, 'meta.json')), 'the drawing is there, its meta not yet');
  await new Promise((r) => setImmediate(r));
  assert.equal(over, false, 'not settled while the meta is not in its place');
  (held as (() => void) | null)?.();
  await settled;
  assert.equal(await written, true);
  assert.equal(metaOf(userData, id).drawing, revisionOfText(drawing(1)));
}));

test('a write that cannot be done (a full disk, a folder not to be written) leaves the work as it was', sandbox(async (userData) => {
  let failing: 'write' | 'rename' | null = null;
  const works = createWorks(userData, {
    write: async (to, data) => { if (failing === 'write') { await fs.writeFile(to, data.slice(0, 10)); throw coded('ENOSPC'); } await fs.writeFile(to, data); },
    rename: async (from, to) => { if (failing === 'rename') throw coded('EROFS'); await fs.rename(from, to); },
  });
  const id = (await works.create()).id, first = drawing(1);
  await works.write(id, first, DRAFT);
  for (const how of ['write', 'rename'] as const) {
    failing = how;
    assert.equal(await works.write(id, drawing(5), DRAFT), false, how);
    assert.equal(readFileSync(join(worksDir(userData), id, 'drawing.konai'), 'utf8'), first, `${how}: the drawing is as it was, not half of another`);
    assert.deepEqual(readdirSync(join(worksDir(userData), id)).sort(), ['drawing.konai', 'meta.json'], `${how}: nothing is left beside it`);
    assert.equal(metaOf(userData, id).drawing, revisionOfText(first));
  }
  failing = null;
  assert.equal((await works.read(id))?.meta?.elements, 1);
  // A works folder that cannot be made at all: the write says no, and throws nothing.
  writeFileSync(join(userData, 'blocked'), 'a file where a folder would be');
  const blocked = createWorks(join(userData, 'blocked'));
  assert.equal(await blocked.write((await blocked.create()).id, drawing(1), DRAFT), false);
  assert.deepEqual(await blocked.list(), []);
  assert.equal(await blocked.importOld(), null);
  assert.deepEqual(await blocked.tidy(new Set()), []);
}));

test('the list is the folders: a meta that is missing or damaged makes a draft, a drawing that is missing or no drawing is not listed', sandbox(async (userData) => {
  const works = createWorks(userData);
  const [none, bad, other, empty, junk] = [(await works.create()).id, (await works.create()).id, (await works.create()).id, (await works.create()).id, (await works.create()).id];
  for (const id of [none, bad, other, empty, junk]) await works.write(id, drawing(2), DRAFT);
  const at = (id: string, name: string): string => join(worksDir(userData), id, name);
  rmSync(at(none, 'meta.json'));
  writeFileSync(at(bad, 'meta.json'), '{"version":1,');
  // (Another work's meta, put here: it names another id.)
  writeFileSync(at(other, 'meta.json'), JSON.stringify({ ...metaOf(userData, junk), file: { path: '/x/a.konai', real: '/x/a.konai', revision: 'abc' }, dirty: false }));
  rmSync(at(empty, 'drawing.konai'));
  writeFileSync(at(junk, 'drawing.konai'), '{"type":"konai-draw","elements":[{"id":');
  // What is no work at all: a file, a folder of another name, a folder half taken away.
  writeFileSync(join(worksDir(userData), 'notes.txt'), 'x');
  mkdirSync(join(worksDir(userData), 'not-an-id'));
  mkdirSync(join(worksDir(userData), `.trash-${(await works.create()).id}`));
  const listed = await works.list();
  assert.deepEqual(listed.map((w) => w.id).sort(), [none, bad, other].sort());
  for (const w of listed) assert.deepEqual([w.name, w.file, w.dirty, w.elements, w.origin], ['無題', null, true, 2, null], w.id);
  for (const id of [none, bad, other]) assert.equal((await works.read(id))?.meta, null, id);
  assert.equal(await works.read(empty), null);
  // A meta with a field of the wrong kind is no meta (each one alone).
  const good = (await works.create()).id, text = drawing(1);
  await works.write(good, text, DRAFT);
  const whole = metaOf(userData, good);
  for (const wrong of [{ version: 2 }, { id: none }, { name: 7 }, { createdAt: 'now' }, { updatedAt: null }, { dirty: 'no' }, { touched: 1 }, { elements: '1' }, { drawing: 'ffffffffffff' }, { file: 'a.konai' }, { file: { path: 'a.konai', real: 'a.konai', revision: 'abc' } }, { file: { path: '/a.konai', real: '/a.konai' } }]) {
    writeFileSync(at(good, 'meta.json'), JSON.stringify({ ...whole, ...wrong }));
    assert.equal((await works.read(good))?.meta, null, JSON.stringify(wrong));
  }
  writeFileSync(at(good, 'meta.json'), JSON.stringify(whole));
  assert.deepEqual((await works.read(good))?.meta, whole);
}));

test('a work is taken away folder and all, by another name first; nothing is written to it afterwards', sandbox(async (userData) => {
  let held = false;
  const works = createWorks(userData, { rename: async (from, to) => { if (held && basename(to).startsWith('.trash-')) throw coded('EPERM'); await fs.rename(from, to); } });
  const [a, b, c] = [(await works.create()).id, (await works.create()).id, (await works.create()).id];
  for (const id of [a, b, c]) {
    await works.image(id, 'pic', { mimeType: 'image/png', dataURL: 'data:image/png;base64,AAAA' });
    await works.write(id, drawing(1, 0, ['pic']), DRAFT);
  }
  assert.equal(await works.discard(a), true);
  assert.deepEqual(names(userData), [b, c].sort(), 'the folder is gone, and no folder of another name is left');
  // A write that was on its way does not make the folder again.
  assert.equal(await works.write(a, drawing(1), DRAFT), false);
  await works.image(a, 'pic', { mimeType: 'image/png', dataURL: 'data:image/png;base64,AAAA' });
  assert.deepEqual(names(userData), [b, c].sort());
  assert.deepEqual((await works.list()).map((w) => w.id).sort(), [b, c].sort());
  // A work that is not there is gone already.
  assert.equal(await works.discard((await works.create()).id), true);
  // A name that is no id is no work's: nothing is read, written or taken away by it — whatever it would lead to.
  writeFileSync(join(userData, 'drawing.konai'), drawing(1));
  writeFileSync(join(userData, 'prefs.json'), '{}');
  for (const name of ['..', '.', '', `../${WORKS_DIR}/${b}`, `${b}/../${c}`, b.toLowerCase(), join(worksDir(userData), b)]) {
    assert.equal(await works.discard(name), false, name);
    assert.equal(await works.write(name, drawing(9), DRAFT), false, name);
    await works.image(name, 'pic', { mimeType: 'image/png', dataURL: 'data:image/png;base64,AAAA' });
    assert.equal(await works.read(name), null, name);
  }
  assert.deepEqual(readdirSync(userData).sort(), ['drawing.konai', 'prefs.json', WORKS_DIR].sort());
  assert.deepEqual(names(userData), [b, c].sort());
  assert.deepEqual((await works.list()).map((w) => w.elements), [2, 2]);
  rmSync(join(userData, 'drawing.konai'));
  rmSync(join(userData, 'prefs.json'));
  // The folder cannot be given another name (a program holds it): without its drawing it is no work either.
  held = true;
  assert.equal(await works.discard(b), true);
  assert.deepEqual((await works.list()).map((w) => w.id), [c]);
  assert.equal(await works.read(b), null);
  // One that died half way through taking a work away left the folder under the other name: it is no work, and goes with the tidying.
  held = false;
  await fs.rename(join(worksDir(userData), c), join(worksDir(userData), `.trash-${c}`));
  assert.deepEqual(await works.list(), []);
  assert.deepEqual(await works.tidy(new Set()), [`.trash-${c}`]);
  assert.deepEqual(names(userData), []);
}));

test('pictures are kept beside the drawing, one file each, written once — each work has its own', sandbox(async (userData) => {
  const works = createWorks(userData);
  const [a, b] = [(await works.create()).id, (await works.create()).id];
  const pic = { mimeType: 'image/png', dataURL: 'data:image/png;base64,AAAA' }, other = { mimeType: 'image/png', dataURL: 'data:image/png;base64,BBBB' };
  await works.image(a, 'pic', pic);
  await works.image(a, 'pic', other);
  await works.image(a, 'gone', other);
  await works.write(a, drawing(1, 0, ['pic']), DRAFT);
  assert.ok(!readFileSync(join(worksDir(userData), a, 'drawing.konai'), 'utf8').includes('base64,'), 'the drawing is written without its pictures\' data');
  assert.equal(readdirSync(join(worksDir(userData), a, 'images')).length, 2);
  // The same picture in another work is that work's own file.
  await works.image(b, 'pic', other);
  await works.write(b, drawing(1, 0, ['pic', 'missing']), DRAFT);
  const backA = JSON.parse((await works.read(a))?.text ?? ''), backB = JSON.parse((await works.read(b))?.text ?? '');
  assert.deepEqual(backA.files, { pic }, 'written once: the first one stays');
  assert.deepEqual(backB.files, { pic: other }, 'a picture that is missing is left out');
  assert.equal(readdirSync(join(worksDir(userData), a, 'images')).length, 1, 'a picture the drawing no longer uses is taken away when it is read');
  // A picture's id never names a file outside the work's folder.
  await works.image(a, '../../../outside', pic);
  assert.deepEqual(readdirSync(userData), [WORKS_DIR]);
  assert.deepEqual(names(userData), [a, b].sort());
}));

test('tidying takes away what nobody will look for, and nothing else', sandbox(async (userData, dir) => {
  const works = createWorks(userData);
  const file = join(dir, 'a.konai');
  const make = async (text: string, said = DRAFT): Promise<string> => { const id = (await works.create()).id; await works.write(id, text, said); return id; };
  const saved = await make(drawing(2), { link: { file, revision: 'abc', dirty: false }, dirty: false, touched: true, changed: true });
  const unsaved = await make(drawing(2), { link: { file, revision: 'abc', dirty: true }, dirty: true, touched: true, changed: true });
  const untouched = await make(drawing(2), { ...DRAFT, touched: false });
  const emptied = await make(drawing(0));
  const draft = await make(drawing(1));
  const kept = await make(drawing(0), { ...DRAFT, touched: false });
  const noMeta = await make(drawing(1)), noMetaEmpty = await make(drawing(0)), junk = await make(drawing(1));
  const at = (id: string, ...name: string[]): string => join(worksDir(userData), id, ...name);
  rmSync(at(noMeta, 'meta.json'));
  rmSync(at(noMetaEmpty, 'meta.json'));
  writeFileSync(at(junk, 'drawing.konai'), 'no drawing');
  // A folder with no drawing: one being made just now (its pictures come first), and one that is old.
  const young = (await works.create()).id, stale = (await works.create()).id;
  for (const id of [young, stale]) await works.image(id, 'pic', { mimeType: 'image/png', dataURL: 'data:image/png;base64,AAAA' });
  age(at(stale, 'images'), LEFT_AFTER_MS + 60000);
  age(at(stale), LEFT_AFTER_MS + 60000);
  // What a write that died left beside its place: old, and of just now.
  writeFileSync(at(draft, 'drawing.konai.tmp'), 'half');
  writeFileSync(at(draft, 'meta.json.tmp'), 'half');
  age(at(draft, 'drawing.konai.tmp'), LEFT_AFTER_MS + 60000);
  // A folder half taken in, one half taken away; a file and a folder that are nobody's.
  mkdirSync(join(worksDir(userData), `.import-${(await works.create()).id}`));
  mkdirSync(join(worksDir(userData), `.trash-${(await works.create()).id}`));
  writeFileSync(join(worksDir(userData), 'notes.txt'), 'x');
  mkdirSync(join(worksDir(userData), 'not-an-id'));
  const went = await works.tidy(new Set([kept]));
  assert.deepEqual(names(userData).filter((n) => isWorkId(n)).sort(), [unsaved, draft, kept, noMeta, junk, young].sort());
  assert.deepEqual(names(userData).filter((n) => !isWorkId(n)), ['not-an-id', 'notes.txt'], 'what is not the works\' is left alone');
  for (const id of [saved, untouched, emptied, noMetaEmpty, stale]) assert.ok(went.includes(id), id);
  assert.ok(went.includes(`${draft}/drawing.konai.tmp`) && !existsSync(at(draft, 'drawing.konai.tmp')) && existsSync(at(draft, 'meta.json.tmp')));
  assert.equal(readFileSync(at(junk, 'drawing.konai'), 'utf8'), 'no drawing', 'a drawing that cannot be read is listed nowhere, and is not taken away');
  // A second tidying finds nothing more.
  assert.deepEqual(await works.tidy(new Set([kept])), []);
}));

// ---- the autosave of konai-draw up to 0.9.6, taken in ----
const PIC = { mimeType: 'image/png', dataURL: 'data:image/png;base64,AAAA' };
const imageFile = (fileId: string): string => `${Buffer.from(fileId, 'utf8').toString('hex')}.json`;
/** The old autosave as an older konai-draw left it: the drawing, its pictures, and (with `link`) the note of its file. */
async function oldAutosave(userData: string, text: string, link: { file: string; revision: string; dirty: boolean } | null = null, pictures: string[] = []): Promise<void> {
  writeFileSync(join(userData, 'autosave.konai'), text);
  if (pictures.length) mkdirSync(join(userData, 'autosave-images'), { recursive: true });
  for (const fileId of pictures) writeFileSync(join(userData, 'autosave-images', imageFile(fileId)), JSON.stringify(PIC));
  await noteAutosaveFile(userData, text, link);
}

test('the old autosave is taken in once: nothing, an empty one, a drawing with no file, a file\'s (unsaved, saved), a note of another autosave', sandbox(async (userData, dir) => {
  const file = join(dir, 'a.konai');
  // None at all.
  assert.equal(await createWorks(userData).importOld(), null);
  assert.deepEqual(names(userData), []);
  // Empty: nothing to take in.
  await oldAutosave(userData, drawing(0));
  assert.equal(await createWorks(userData).importOld(), null);
  assert.deepEqual(names(userData), []);
  // No drawing at all.
  writeFileSync(join(userData, 'autosave.konai'), 'no drawing');
  assert.equal(await createWorks(userData).importOld(), null);
  assert.deepEqual(names(userData), []);
  /** One case over a data folder of its own: what the old autosave becomes. */
  const taken = async (name: string, text: string, link: { file: string; revision: string; dirty: boolean } | null, pictures: string[], breakNote = false): Promise<{ data: string; id: string; meta: WorkMeta }> => {
    const data = join(dir, name);
    mkdirSync(data);
    await oldAutosave(data, text, link, pictures);
    // (The note of another autosave: the app died between the two writes, or an older konai-draw wrote the autosave alone.)
    if (breakNote) writeFileSync(join(data, 'autosave.konai'), `${text} `);
    const before = snapshot(data), works = createWorks(data);
    const id = await works.importOld();
    assert.ok(isWorkId(id), name);
    assert.equal(snapshot(data), before, `${name}: the old autosave, its pictures and its note are as they were — not written, not taken away`);
    assert.deepEqual(names(data), [id, 'imported.json'].sort(), name);
    // Once: a second start, and a third, take nothing in.
    assert.equal(await works.importOld(), null, name);
    assert.equal(await createWorks(data).importOld(), null, name);
    assert.deepEqual(names(data), [id, 'imported.json'].sort(), name);
    assert.equal(snapshot(data), before, name);
    return { data, id: id ?? '', meta: metaOf(data, id ?? '') };
  };
  // A drawing with no file, with a picture: a draft, its picture with it.
  const text = drawing(2, 0, ['pic']);
  const draft = await taken('untitled', text, null, ['pic']);
  assert.deepEqual([draft.meta.name, draft.meta.file, draft.meta.touched, draft.meta.elements, draft.meta.drawing], ['無題 1', null, true, 3, revisionOfText(text)]);
  assert.equal(draft.meta.updatedAt, statSync(join(draft.data, 'autosave.konai')).mtimeMs, 'changed last when the old autosave was written');
  const back = await createWorks(draft.data).read(draft.id);
  assert.deepEqual(JSON.parse(back?.text ?? '').files, { pic: PIC });
  assert.equal(back?.meta?.name, '無題 1');
  assert.deepEqual((await createWorks(draft.data).list()).map((w) => w.id), [draft.id]);
  // Taken away by the person, it does not come back with the next start: the old autosave was taken in.
  assert.equal(await createWorks(draft.data).discard(draft.id), true);
  assert.equal(await createWorks(draft.data).importOld(), null);
  assert.deepEqual(names(draft.data), ['imported.json']);
  // A file's drawing with unsaved changes: that file's work.
  const unsaved = await taken('unsaved', text, { file, revision: 'abc', dirty: true }, []);
  assert.deepEqual([unsaved.meta.file?.path, unsaved.meta.file?.revision, unsaved.meta.dirty, unsaved.meta.name], [file, 'abc', true, '']);
  assert.deepEqual((await createWorks(unsaved.data).list()).map((w) => [w.id, w.file, w.dirty]), [[unsaved.id, file, true]]);
  // A file's drawing with nothing unsaved: taken in as that file's work, saved. It is in no list (the file has
  // it all), and goes with the tidying of the start — taken in, it is not taken in again.
  const saved = await taken('saved', text, { file, revision: 'abc', dirty: false }, []);
  assert.deepEqual([saved.meta.file?.path, saved.meta.dirty], [file, false]);
  assert.deepEqual(await createWorks(saved.data).list(), []);
  assert.deepEqual(await createWorks(saved.data).tidy(new Set()), [saved.id]);
  assert.equal(await createWorks(saved.data).importOld(), null);
  // An empty drawing of a file, with that unsaved (the person took everything out of it, and had not saved that):
  // taken in as that file's work — it is the person's change. Empty and saved, or empty with no file: nothing.
  const emptied = await taken('emptied', drawing(0), { file, revision: 'abc', dirty: true }, []);
  assert.deepEqual([emptied.meta.file?.path, emptied.meta.dirty, emptied.meta.elements], [file, true, 0]);
  assert.deepEqual((await createWorks(emptied.data).list()).map((w) => [w.id, w.file, w.dirty, w.elements]), [[emptied.id, file, true, 0]]);
  assert.deepEqual(await createWorks(emptied.data).tidy(new Set()), []);
  mkdirSync(join(dir, 'empty-saved'));
  await oldAutosave(join(dir, 'empty-saved'), drawing(0), { file, revision: 'abc', dirty: false });
  assert.equal(await createWorks(join(dir, 'empty-saved')).importOld(), null);
  assert.deepEqual(names(join(dir, 'empty-saved')), []);
  // A note that speaks of another autosave is not believed: a draft.
  const other = await taken('other', text, { file, revision: 'abc', dirty: false }, [], true);
  assert.deepEqual([other.meta.file, other.meta.dirty, other.meta.name], [null, true, '無題 1']);
}));

test('a taking in that dies on the way leaves the old autosave, and nothing half made that is listed; the next start begins again — and makes one work, not two', sandbox(async (userData) => {
  const text = drawing(2, 0, ['pic']);
  await oldAutosave(userData, text, null, ['pic']);
  const before = snapshot(userData);
  // It dies at each write and rename of the way, one after another.
  for (const dies of ['drawing.konai.tmp', 'drawing.konai', 'meta.json.tmp', 'meta.json', 'work']) {
    const works = createWorks(userData, {
      write: async (to, data) => { if (basename(to) === dies) throw coded('ENOSPC'); await fs.writeFile(to, data); },
      rename: async (from, to) => { if (basename(to) === dies || (dies === 'work' && isWorkId(basename(to)))) throw coded('EIO'); await fs.rename(from, to); },
    });
    await assert.rejects(works.importOld(), dies);
    assert.equal(snapshot(userData), before, `${dies}: the old autosave is as it was`);
    assert.deepEqual(await works.list(), [], dies);
    assert.deepEqual(names(userData).filter((n) => isWorkId(n)), [], dies);
  }
  // Killed outright in the middle (nothing tidied behind it): the folder half made is no work, and goes with the tidying.
  mkdirSync(join(worksDir(userData), '.import-01JGQ2X4ABCDEFGHJKMNPQRSTV', 'images'), { recursive: true });
  writeFileSync(join(worksDir(userData), '.import-01JGQ2X4ABCDEFGHJKMNPQRSTV', 'drawing.konai'), text);
  assert.deepEqual(await createWorks(userData).list(), []);
  assert.deepEqual(await createWorks(userData).tidy(new Set()), ['.import-01JGQ2X4ABCDEFGHJKMNPQRSTV']);
  // It dies after the work is made, before that is noted: the next start notes it, and does not take it in twice.
  const dying = createWorks(userData, { write: async (to, data) => { if (basename(to) === 'imported.json.tmp') throw coded('EIO'); await fs.writeFile(to, data); } });
  await assert.rejects(dying.importOld());
  const made = names(userData).filter((n) => isWorkId(n));
  assert.equal(made.length, 1);
  assert.ok(!existsSync(join(worksDir(userData), 'imported.json')));
  const next = createWorks(userData);
  assert.equal(await next.importOld(), null);
  assert.deepEqual(names(userData), [...made, 'imported.json'].sort());
  assert.equal(JSON.parse(readFileSync(join(worksDir(userData), 'imported.json'), 'utf8')).autosaves[0].work, made[0]);
  assert.equal(await next.importOld(), null);
  assert.deepEqual((await next.list()).map((w) => w.id), made);
  assert.deepEqual(JSON.parse((await next.read(made[0]))?.text ?? '').files, { pic: PIC });
  assert.equal(snapshot(userData), before);
}));

test('back to an older konai-draw and forth: it finds its autosave as it left it; what it draws is taken in when the newer one starts again', sandbox(async (userData) => {
  const old = drawing(1);
  await oldAutosave(userData, old);
  age(join(userData, 'autosave.konai'), 3 * 60 * 60 * 1000);
  // (The newer konai-draw was used an hour ago — a time given, not the clock's: the order of the two works below
  // is then not a matter of which millisecond a file was written in.)
  const works = createWorks(userData, { now: () => Date.now() - 60 * 60 * 1000 });
  const first = await works.importOld();
  assert.ok(first);
  // The newer konai-draw goes on drawing — in the work. The old autosave is what the older one left.
  await works.write(first, drawing(5), DRAFT);
  assert.equal(readFileSync(join(userData, 'autosave.konai'), 'utf8'), old, 'an older konai-draw started now shows the drawing as it was when the newer one took over');
  assert.equal(await works.importOld(), null);
  // The older konai-draw is used again, and draws: its autosave is another one.
  writeFileSync(join(userData, 'autosave.konai'), drawing(7));
  const again = createWorks(userData);
  const second = await again.importOld();
  assert.ok(second && second !== first);
  assert.deepEqual((await again.list()).map((w) => [w.id, w.elements]), [[second, 7], [first, 5]], 'what was drawn in the older one is a work of its own; nothing of the newer one\'s is lost');
  assert.deepEqual([metaOf(userData, first).name, metaOf(userData, second).name], ['無題 1', '無題 2']);
  assert.equal(await createWorks(userData).importOld(), null);
  // Back to the first of the two autosaves (an older one put back by hand): known already, not taken in a third time.
  writeFileSync(join(userData, 'autosave.konai'), old);
  assert.equal(await createWorks(userData).importOld(), null);
  assert.equal(names(userData).filter((n) => isWorkId(n)).length, 2);
}));

test('a picture of the old autosave that cannot be copied fails the taking in; only one that is not there is passed over', sandbox(async (userData) => {
  const text = drawing(1, 0, ['pic', 'pic2']);
  await oldAutosave(userData, text, null, ['pic', 'pic2']);
  const before = snapshot(userData);
  // The disk is full when the second picture is copied (pictures are what is large).
  const full = createWorks(userData, { copy: async (from, to) => { if (basename(from) === imageFile('pic2')) throw coded('ENOSPC'); await fs.copyFile(from, to); } });
  await assert.rejects(full.importOld(), /ENOSPC/);
  assert.equal(snapshot(userData), before, 'the old autosave is as it was');
  assert.deepEqual(names(userData).filter((n) => isWorkId(n) || n === 'imported.json'), [], 'no work is made, and nothing is noted as taken in');
  // The next start takes it in, whole.
  const works = createWorks(userData);
  const id = await works.importOld();
  assert.ok(id);
  assert.deepEqual(readdirSync(join(worksDir(userData), id, 'images')).sort(), [imageFile('pic'), imageFile('pic2')].sort());
  assert.deepEqual(Object.keys(JSON.parse((await works.read(id))?.text ?? '{}').files).sort(), ['pic', 'pic2']);
}));

test('a picture the old autosave no longer has is passed over: the drawing is taken in without it, as it showed', sandbox(async (userData) => {
  await oldAutosave(userData, drawing(1, 0, ['pic', 'pic2']), null, ['pic']);
  const works = createWorks(userData);
  const id = await works.importOld();
  assert.ok(id);
  assert.deepEqual(readdirSync(join(worksDir(userData), id, 'images')), [imageFile('pic')]);
  assert.equal(await createWorks(userData).importOld(), null);
}));

test('a drawing that cannot be read is not taken for a folder nobody needs: tidying leaves it, however old', sandbox(async (userData) => {
  const works = createWorks(userData);
  const at = (id: string, ...name: string[]): string => join(worksDir(userData), id, ...name);
  const unread = (await works.create()).id, none = (await works.create()).id;
  for (const id of [unread, none]) {
    await works.write(id, drawing(2), DRAFT);
    rmSync(at(id, 'drawing.konai'));
  }
  // Read as a file it gives an error that is not "there is none" (the same on every system: a folder in its place).
  mkdirSync(at(unread, 'drawing.konai'));
  for (const id of [unread, none]) age(at(id), LEFT_AFTER_MS + 60000);
  assert.deepEqual(await works.tidy(new Set()), [none]);
  assert.deepEqual(names(userData).filter((n) => isWorkId(n)), [unread]);
  assert.deepEqual(await works.list(), [], 'it is listed nowhere');
  assert.equal(await works.peek(unread), null);
}));

test('a new draft has its name from the moment it is made — the first number that is free — before anything is written', sandbox(async (userData) => {
  const works = createWorks(userData);
  // Not written yet, their names are kept for them: a second new draft gets the next.
  const a = await works.create(true), b = await works.create(true);
  assert.deepEqual([a.name, b.name], ['無題 1', '無題 2']);
  assert.deepEqual(names(userData), [], 'nothing is on the disk for a draft nobody drew in');
  // A file's work has no name, and takes no number.
  assert.equal((await works.create()).name, '');
  assert.equal((await works.create(false, 'x')).name, '');
  // Written, it bears the name it was given.
  await works.write(b.id, drawing(1), DRAFT);
  assert.equal(metaOf(userData, b.id).name, '無題 2');
  // A draft given back unwritten (another drawing took its place before anybody drew in it) frees its name:
  // the next new draft gets the smallest number that is free, not one more than the last.
  assert.equal(await works.discard(a.id), true);
  const c = await works.create(true);
  assert.equal(c.name, '無題 1');
  await works.write(c.id, drawing(1), DRAFT);
  assert.equal(metaOf(userData, c.id).name, '無題 1');
  // A draft taken away frees its number too: 無題 2 is gone, 無題 1 is there.
  assert.equal(await works.discard(b.id), true);
  assert.equal((await works.create(true)).name, '無題 2');
  // Two made in the same moment do not get one name.
  const fresh = createWorks(userData);
  const made = await Promise.all([fresh.create(true), fresh.create(true), fresh.create(true)]);
  assert.deepEqual(made.map((w) => w.name).sort(), ['無題 2', '無題 3', '無題 4']);
  // A name given (a picture's, for the drawing that was in it) is borne as it is — made fit for a file's name.
  const named = await fresh.create(true, '  設計/図:v2?  ');
  assert.equal(named.name, '設計 図 v2');
  await fresh.write(named.id, drawing(1), DRAFT);
  assert.equal(metaOf(userData, named.id).name, '設計 図 v2');
  assert.equal((await fresh.create(true, '///')).name, '無題 5', 'a name with nothing left of it is no name');
}));

test('the list holds what a person would look for: not a draft nobody drew in, nor one with nothing in it', sandbox(async (userData, dir) => {
  const time = clock(), works = createWorks(userData, time);
  const file = join(dir, 'a.konai');
  writeFileSync(file, drawing(2));
  const make = async (text: string, said: WorkWrite): Promise<string> => { const { id } = await works.create(!said.link); await works.write(id, text, said); time.step(1000); return id; };
  const untouched = await make(drawing(2), { ...DRAFT, touched: false });
  const emptied = await make(drawing(0), DRAFT);
  const draft = await make(drawing(1), DRAFT);
  const saved = await make(drawing(2), { link: { file, revision: 'abc', dirty: false }, dirty: false, touched: true, changed: true });
  const unsaved = await make(drawing(2), { link: { file, revision: 'abc', dirty: true }, dirty: true, touched: true, changed: true });
  // (A file's work with nothing in it and that unsaved is the person's change: listed.)
  const emptiedFile = await make(drawing(0), { link: { file, revision: 'abc', dirty: true }, dirty: true, touched: true, changed: true });
  assert.deepEqual((await works.list()).map((w) => w.id), [emptiedFile, unsaved, draft], 'the newest first');
  // The works of a file with changes that were not saved (a file is opened with them): the newest first — not the
  // saved one, not a draft; by the path as it was opened, or by where the file really is. Another file has none.
  assert.deepEqual(await works.ofFile(file), [emptiedFile, unsaved]);
  // (Where a link cannot be made — Windows without the leave to — only the path is checked.)
  let linked = true;
  try { symlinkSync(file, join(dir, 'link.konai')); } catch { linked = false; }
  if (linked) assert.deepEqual(await works.ofFile(join(dir, 'link.konai')), [emptiedFile, unsaved]);
  assert.deepEqual(await works.ofFile(join(dir, 'b.konai')), []);
  // What is not listed is what the tidying of a start takes away — and nothing that is listed.
  const went = await works.tidy(new Set());
  assert.deepEqual(went.sort(), [untouched, emptied, saved].sort());
  assert.deepEqual((await works.list()).map((w) => w.id), [emptiedFile, unsaved, draft]);
  // The file a work belongs to is not looked at for the list: one whose real path never answers holds nothing up.
  const stuck = createWorks(userData, { real: () => new Promise(() => undefined) });
  const from = Date.now();
  assert.equal((await stuck.list()).length, 3);
  assert.ok(Date.now() - from < 2000, `${Date.now() - from} ms`);
}));

test('a work is looked at for its small picture without anything being changed; pictures come with it up to a limit', sandbox(async (userData) => {
  const works = createWorks(userData);
  const { id } = await works.create(true);
  const small = { mimeType: 'image/png', dataURL: 'data:image/png;base64,AAAA' };
  const large = { mimeType: 'image/png', dataURL: `data:image/png;base64,${'A'.repeat(PEEK_PICTURES_BYTES)}` };
  await works.image(id, 'small', small);
  await works.image(id, 'large', large);
  await works.image(id, 'unused', small);
  await works.write(id, drawing(1, 0, ['small', 'large', 'missing']), DRAFT);
  const before = readdirSync(join(worksDir(userData), id, 'images')).sort();
  const text = await works.peek(id);
  assert.deepEqual(JSON.parse(text ?? '{}').files, { small }, 'the picture that is too much, and the one that is not there, are left out');
  assert.equal(JSON.parse(text ?? '{}').elements.length, 4);
  assert.deepEqual(readdirSync(join(worksDir(userData), id, 'images')).sort(), before, 'no picture is taken away by a look (reading the work to open it does that)');
  // No such work, a name that is no id: nothing.
  assert.equal(await works.peek((await works.create()).id), null);
  for (const name of ['..', `../${WORKS_DIR}/${id}`, '']) assert.equal(await works.peek(name), null, name);
}));

test('what a draft is called, and when a work was last changed', () => {
  assert.equal(draftLabel('無題 3', null), '無題 3');
  assert.equal(draftLabel('無題 3', 'a.konai'), '無題 3');
  assert.equal(draftLabel('', 'a.konai'), 'a（保存されなかった変更）');
  assert.equal(draftLabel('', '設計.v2.konai'), '設計.v2（保存されなかった変更）');
  assert.equal(draftLabel('', 'plain'), 'plain（保存されなかった変更）');
  assert.equal(draftLabel('', '.konai'), '.konai（保存されなかった変更）');
  assert.equal(draftLabel('', null), '無題');
  assert.equal(draftNameFrom('export'), 'export');
  assert.equal(draftNameFrom(' a\\b/c:d*e?f"g<h>i|j\n k '), 'a b c d e f g h i j k');
  assert.equal(draftNameFrom('...hidden'), 'hidden');
  assert.equal(draftNameFrom('あ'.repeat(100)).length, 60);
  for (const none of ['', '   ', '/\\:', 7, null, undefined, {}]) assert.equal(draftNameFrom(none), '', String(none));
  // Nothing to be seen: blanks of every kind, letters of no width, marks that only steer the writing.
  for (const unseen of ['\u3000\u3000', '\u200b', '\u200b \u200d\ufeff', '\u00a0\u2003', '\u200e\u200f', '\u2800', '\u3164', '\u00ad', '\u034f', '\u0301', '\u3099 \u20dd', '\u{e0100}', '\u0085', '\u2065', '\ud800']) assert.equal(draftNameFrom(unseen), '', JSON.stringify(unseen));
  // (Among letters that are seen they stay: a name is not rewritten.)
  assert.equal(draftNameFrom('\u200b図\u200b'), '\u200b図\u200b');
  assert.equal(draftNameFrom('  a\u3000b  '), 'a b');
  // (A letter with a mark on it is seen.)
  for (const seen of ['か\u3099', 'e\u0301', '\ue000']) assert.equal(draftNameFrom(seen), seen);
  const at = (y: number, mo: number, d: number, h: number, mi: number): number => new Date(y, mo - 1, d, h, mi).getTime();
  const now = at(2026, 12, 29, 15, 0);
  assert.equal(workWhen(at(2026, 12, 29, 14, 32), now), '14:32');
  assert.equal(workWhen(at(2026, 12, 29, 0, 5), now), '0:05');
  assert.equal(workWhen(at(2026, 12, 28, 23, 59), now), '12/28 23:59');
  assert.equal(workWhen(at(2026, 1, 29, 9, 7), now), '1/29 9:07');
  assert.equal(workWhen(at(2025, 12, 29, 14, 32), now), '2025/12/29 14:32');
});

test('a file\'s work made a draft: only its meta changes — no file, a name from the file\'s, unsaved; a draft stays as it is', sandbox(async (userData, dir) => {
  const time = clock(), works = createWorks(userData, time);
  const file = join(dir, 'a.konai');
  writeFileSync(file, drawing(2));
  const { id } = await works.create(false);
  await works.write(id, drawing(3), { link: { file, revision: 'abc', dirty: true }, dirty: true, touched: true, changed: true });
  const before = readFileSync(join(userData, 'works', id, 'drawing.konai'), 'utf8'), saved = readFileSync(file, 'utf8');
  assert.deepEqual(await works.ofFile(file), [id]);
  assert.deepEqual(await works.asDraft(id), { name: 'a（保存されなかった変更）', elements: 3, mermaid: false, file });
  const meta = metaOf(userData, id);
  assert.equal(meta.file, null);
  assert.equal(meta.origin, 'a.konai');
  assert.equal(meta.dirty, true);
  assert.equal(meta.touched, true);
  // The drawing is not written again, the file is not touched; the work is no longer the file's.
  assert.equal(readFileSync(join(userData, 'works', id, 'drawing.konai'), 'utf8'), before);
  assert.equal(readFileSync(file, 'utf8'), saved);
  assert.deepEqual(await works.ofFile(file), []);
  // It is listed as a draft, and a start's tidying leaves it (it is the person's change) — also to an app started later.
  assert.deepEqual((await works.list()).map((w) => [w.id, w.file, w.name]), [[id, null, 'a（保存されなかった変更）']]);
  assert.deepEqual(await createWorks(userData, time).tidy(new Set()), []);
  assert.equal((await createWorks(userData, time).read(id))?.meta?.file, null);
  // A draft, a work that is not there, and what is no id: nothing is done.
  assert.equal(await works.asDraft(id), null);
  assert.equal(await works.asDraft('01JGQ2X4ABCDEFGHJKMNPQRSTV'), null);
  assert.equal(await works.asDraft('../x'), null);
}));

test('the works of a file: on Windows a path names the same file in capitals and in small letters — elsewhere it does not', sandbox(async (userData, dir) => {
  const file = join(dir, 'Fig.konai');
  writeFileSync(file, drawing(1));
  // (Where the file really is, is asked of the system in the app: here it is the path as given, so that only the
  // comparing differs.)
  const real = async (p: string): Promise<string> => p;
  for (const [platform, same] of [['win32', true], ['linux', false], ['darwin', false]] as const) {
    const works = createWorks(join(userData, platform), { real, platform });
    const { id } = await works.create(false);
    await works.write(id, drawing(2), { link: { file, revision: 'abc', dirty: true }, dirty: true, touched: true, changed: true });
    assert.deepEqual(await works.ofFile(file), [id], platform);
    assert.deepEqual(await works.ofFile(join(dir, 'fig.KONAI')), same ? [id] : [], platform);
    assert.deepEqual(await works.ofFile(join(dir, 'other.konai')), [], platform);
  }
}));

test('a work\'s small picture: kept beside its drawing, gone with the next drawing; never in the way of the work', sandbox(async (userData) => {
  const works = createWorks(userData);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('a picture')]);
  const { id } = await works.create(true);
  // (No drawing yet: no folder is made for a picture.)
  assert.equal(await works.thumb(id, png), false);
  assert.deepEqual(names(userData), []);
  await works.write(id, drawing(1), DRAFT);
  assert.equal(await works.thumbOf(id), null);
  assert.equal(await works.thumb(id, png), true);
  assert.deepEqual(await works.thumbOf(id), png);
  // Written again as it is: the picture is of that drawing still. Another drawing: it is not, and goes.
  await works.write(id, drawing(1), DRAFT);
  assert.deepEqual(await works.thumbOf(id), png);
  await works.write(id, drawing(2), DRAFT);
  assert.equal(await works.thumbOf(id), null);
  assert.equal(existsSync(join(worksDir(userData), id, 'thumb.png')), false);
  // What is no PNG, is too long, or names no work is not written; a damaged one is not given.
  assert.equal(await works.thumb(id, Buffer.from('not a picture')), false);
  assert.equal(await works.thumb(id, Buffer.concat([png, Buffer.alloc(THUMB_MAX_BYTES)])), false);
  assert.equal(await works.thumb('../x', png), false);
  writeFileSync(join(worksDir(userData), id, 'thumb.png'), 'damaged');
  assert.equal(await works.thumbOf(id), null);
  // A picture that cannot be put in its place: the work is as it was, and nothing is left beside it.
  const stuck = createWorks(userData, { rename: async (from, to) => { if (basename(to) === 'thumb.png') throw coded('EIO'); await fs.rename(from, to); } });
  rmSync(join(worksDir(userData), id, 'thumb.png'));
  assert.equal(await stuck.thumb(id, png), false);
  assert.deepEqual(readdirSync(join(worksDir(userData), id)).sort(), ['drawing.konai', 'meta.json']);
  assert.equal((await stuck.read(id))?.meta?.name, '無題 1');
  // Taken away with its work.
  await works.thumb(id, png);
  await works.discard(id);
  assert.deepEqual(names(userData), []);
}));

test('a draft is given a name: kept through its writes, in the list; an empty name leaves it; a file\'s work is not renamed', sandbox(async (userData, dir) => {
  const works = createWorks(userData);
  const { id } = await works.create(true);
  // Not written yet: the name is the one it is written with.
  assert.equal(await works.rename(id, '  図の/案  '), '図の 案');
  await works.write(id, drawing(1), DRAFT);
  assert.equal(metaOf(userData, id).name, '図の 案');
  const before = readFileSync(join(worksDir(userData), id, 'drawing.konai'), 'utf8'), at = metaOf(userData, id).updatedAt;
  assert.equal(await works.rename(id, '構成図'), '構成図');
  assert.equal(metaOf(userData, id).name, '構成図');
  // Only the meta is written: the drawing and the time of its last change are as they were.
  assert.equal(readFileSync(join(worksDir(userData), id, 'drawing.konai'), 'utf8'), before);
  assert.equal(metaOf(userData, id).updatedAt, at);
  // Nothing left of the name: it keeps the one it has.
  assert.equal(await works.rename(id, '   '), '構成図');
  assert.equal(await works.rename(id, '///'), '構成図');
  // The next write (the window that has it open knows nothing of the name) keeps it; so does an app started later.
  await works.write(id, drawing(2), DRAFT);
  assert.equal(metaOf(userData, id).name, '構成図');
  assert.deepEqual((await createWorks(userData).list()).map((w) => w.name), ['構成図']);
  // The name is in use: the next new draft is 無題 1 all the same, and one named 無題 1 by a person is passed over.
  assert.equal(await works.rename(id, '無題 1'), '無題 1');
  assert.equal((await works.create(true)).name, '無題 2');
  // A file's work is called by its file. Made a draft (the file changed), it says where it is from — until it is given a name, which it keeps.
  const file = join(dir, 'a.konai');
  writeFileSync(file, drawing(1));
  const { id: of } = await works.create(false);
  await works.write(of, drawing(3), { link: { file, revision: 'abc', dirty: true }, dirty: true, touched: true, changed: true });
  assert.equal(await works.rename(of, '別の名前'), null);
  assert.equal(metaOf(userData, of).name, '');
  await works.asDraft(of);
  assert.equal(await works.rename(of, ''), 'a（保存されなかった変更）');
  assert.equal(await works.rename(of, '控えの図'), '控えの図');
  await works.write(of, drawing(4), DRAFT);
  assert.equal(metaOf(userData, of).name, '控えの図');
  assert.equal(metaOf(userData, of).origin, 'a.konai');
  // A work with no meta that is believed is a draft: it gets one with its name. No such work, no id: nothing.
  const { id: bare } = await works.create(true);
  await works.write(bare, drawing(1), DRAFT);
  rmSync(join(worksDir(userData), bare, 'meta.json'));
  assert.equal(await createWorks(userData).rename(bare, '拾った図'), '拾った図');
  assert.equal(metaOf(userData, bare).name, '拾った図');
  assert.equal(await works.rename('01JGQ2X4ABCDEFGHJKMNPQRSTV', 'x'), null);
  assert.equal(await works.rename('../x', 'x'), null);
}));

// ---- a save that was begun: noted in the work, believed at a start only when the file is as it was saved ----
const FILE_WORK = (file: string, revision: string): WorkWrite => ({ link: { file, revision, dirty: true }, dirty: true, touched: true, changed: true });
const listed = async (userData: string): Promise<string> => (await createWorks(userData).list()).map((w) => `${w.file ? basename(w.file) : w.name}${w.dirty ? '*' : ''}`).join(' ');

test('a save begun and done, the app gone before the work said so: at the next start the file\'s work has nothing unsaved (and is tidied away)', sandbox(async (userData, dir) => {
  const file = join(dir, 'f.konai'), works = createWorks(userData), { id } = await works.create();
  writeFileSync(file, drawing(1));
  await works.write(id, drawing(2), FILE_WORK(file, revisionOfText(drawing(1))));
  assert.equal(await works.savingTo(id, file, revisionOfText(drawing(2)), () => true), true);
  // (The note alone changes nothing: the changes are unsaved until a start finds the file saved.)
  assert.equal(await listed(userData), 'f.konai*');
  writeFileSync(file, drawing(2));
  const next = createWorks(userData);
  assert.deepEqual(await next.settleSaved(async (f, r) => revisionOfText(readFileSync(f, 'utf8')) === r), [id]);
  const meta = metaOf(userData, id);
  assert.deepEqual([meta.dirty, meta.file?.path, meta.file?.revision, meta.saving], [false, file, revisionOfText(drawing(2)), undefined]);
  assert.equal(await listed(userData), '');
  assert.deepEqual(await next.ofFile(file), []);
  assert.deepEqual(await next.tidy(new Set()), [id]);
}));

test('a save begun and never done (the app died before the file was written, or the file could not be): the changes stay unsaved, whole', sandbox(async (userData, dir) => {
  const file = join(dir, 'f.konai'), works = createWorks(userData), { id } = await works.create();
  writeFileSync(file, drawing(1));
  await works.write(id, drawing(2), FILE_WORK(file, revisionOfText(drawing(1))));
  await works.savingTo(id, file, revisionOfText(drawing(2)), () => true);
  for (const how of ['as it was', 'gone', 'not to be read'] as const) {
    if (how === 'gone') rmSync(file);
    const next = createWorks(userData);
    assert.deepEqual(await next.settleSaved(async (f, r) => { if (how === 'not to be read') throw coded('EIO'); return existsSync(f) && revisionOfText(readFileSync(f, 'utf8')) === r; }), [], how);
    assert.equal(await listed(userData), 'f.konai*', how);
    const meta = metaOf(userData, id);
    assert.deepEqual([meta.dirty, meta.file?.revision, meta.saving], [true, revisionOfText(drawing(1)), undefined], how);
    assert.deepEqual(await next.tidy(new Set()), [], how);
    assert.equal((await next.read(id))?.text.includes('box1'), true, how);
    // (Noted again for the next way.)
    await next.savingTo(id, file, revisionOfText(drawing(2)), () => true);
  }
}));

test('the note of a save is of the drawing it was made for: a later drawing in the work is not called saved', sandbox(async (userData, dir) => {
  const file = join(dir, 'f.konai'), works = createWorks(userData), { id } = await works.create();
  writeFileSync(file, drawing(1));
  await works.write(id, drawing(2), FILE_WORK(file, revisionOfText(drawing(1))));
  // The work holds a later drawing by the time its turn comes: not noted.
  assert.equal(await works.savingTo(id, file, revisionOfText(drawing(2)), () => false), false);
  assert.equal(metaOf(userData, id).saving, undefined);
  // Noted, then drawn on (the work is written anew) while the file is being written: the note is gone.
  assert.equal(await works.savingTo(id, file, revisionOfText(drawing(2)), () => true), true);
  await works.write(id, drawing(3), FILE_WORK(file, revisionOfText(drawing(1))));
  assert.equal(metaOf(userData, id).saving, undefined);
  writeFileSync(file, drawing(2));
  assert.deepEqual(await createWorks(userData).settleSaved(async () => true), []);
  assert.equal(await listed(userData), 'f.konai*');
  // A work made a draft bears no note either; nor is one made for a work that is not there.
  await works.savingTo(id, file, revisionOfText(drawing(3)), () => true);
  await works.asDraft(id);
  assert.equal(metaOf(userData, id).saving, undefined);
  assert.equal(await works.savingTo((await works.create()).id, file, 'abc', () => true), false);
}));

test('a draft saved to a file for the first time, the app gone before the work said so: it is that file\'s, saved', sandbox(async (userData, dir) => {
  const file = join(dir, 'new.konai'), works = createWorks(userData), { id } = await works.create(true);
  await works.write(id, drawing(2), DRAFT);
  await works.savingTo(id, file, revisionOfText(drawing(2)), () => true);
  assert.equal(await listed(userData), '無題 1*');
  writeFileSync(file, drawing(2));
  const next = createWorks(userData);
  assert.deepEqual(await next.settleSaved(async (f, r) => revisionOfText(readFileSync(f, 'utf8')) === r), [id]);
  assert.equal(await listed(userData), '');
  assert.deepEqual(await next.tidy(new Set()), [id]);
}));

// ---- a text being written in the Mermaid editor, kept with the drawing ----
const WRITING = { text: 'flowchart LR\n  half', from: 'flowchart LR' };
const writing = (text: string): string => { const d = JSON.parse(text); return JSON.stringify({ ...d, appState: { ...d.appState, mermaidDraft: WRITING } }); };

test('a work with a text being written is one to go on with, whatever its drawing: listed, found by its file, not tidied away — until the text is gone', sandbox(async (userData, dir) => {
  const works = createWorks(userData), file = join(dir, 'a.konai');
  const saved: WorkWrite = { link: { file, revision: 'abc', dirty: false }, dirty: false, touched: true, changed: true };
  const blank: WorkWrite = { ...DRAFT, touched: false, dirty: false };
  const { id: empty } = await works.create(true), { id: ofFile } = await works.create();
  await works.write(empty, writing(drawing(0)), blank);
  await works.write(ofFile, writing(drawing(2)), saved);
  for (const run of [works, createWorks(userData)]) {
    assert.deepEqual((await run.list()).map((w) => [w.id, w.mermaid, w.dirty]).sort(), [[empty, true, false], [ofFile, true, false]].sort());
    assert.deepEqual(await run.ofFile(file), [ofFile]);
    assert.deepEqual(await run.tidy(new Set()), []);
    assert.deepEqual((await run.read(empty))?.mermaid, WRITING);
  }
  // With no meta to be believed, the drawing itself says so.
  const { id: lone } = await works.create();
  await works.write(lone, writing(drawing(0)), blank);
  rmSync(join(worksDir(userData), lone, 'meta.json'));
  const next = createWorks(userData);
  assert.ok((await next.list()).some((w) => w.id === lone && w.mermaid));
  assert.deepEqual(await next.tidy(new Set()), []);
  assert.deepEqual((await next.read(lone))?.mermaid, WRITING);
  // Given up, or put into the drawing: as any other work.
  await works.write(empty, drawing(0), blank);
  await works.write(ofFile, drawing(2), saved);
  await works.write(lone, drawing(0), blank);
  assert.deepEqual(await works.list(), []);
  assert.deepEqual(await works.ofFile(file), []);
  assert.equal((await works.read(empty))?.mermaid, null);
  assert.deepEqual((await works.tidy(new Set())).sort(), [empty, ofFile, lone].sort());
}));

test('a file\'s work with a text being written that is made a draft keeps the text', sandbox(async (userData, dir) => {
  const works = createWorks(userData), { id } = await works.create();
  await works.write(id, writing(drawing(0)), { link: { file: join(dir, 'a.konai'), revision: 'abc', dirty: false }, dirty: false, touched: true, changed: true });
  assert.equal((await works.asDraft(id))?.mermaid, true);
  assert.deepEqual((await works.list()).map((w) => [w.file, w.mermaid]), [[null, true]]);
  assert.deepEqual((await works.read(id))?.mermaid, WRITING);
}));

test('a save found done at the next start: the text that was being written then stays; one that was over by then (更新, saved, and the app died) does not come back', sandbox(async (userData, dir) => {
  const file = join(dir, 'f.konai');
  writeFileSync(file, drawing(2));
  for (const still of [true, false]) {
    const works = createWorks(userData), { id } = await works.create();
    await works.write(id, writing(drawing(1)), FILE_WORK(file, 'before'));
    await works.savingTo(id, file, revisionOfText(drawing(2)), () => true, still);
    const next = createWorks(userData);
    assert.deepEqual(await next.settleSaved(async () => true), [id]);
    assert.deepEqual((await next.list()).map((w) => [w.id, w.dirty, w.mermaid]), still ? [[id, false, true]] : []);
    assert.deepEqual((await next.read(id))?.mermaid, still ? WRITING : null);
    assert.deepEqual(await next.tidy(new Set()), still ? [] : [id]);
    await next.discard(id);
  }
  // A save that was not done: nothing was over.
  const works = createWorks(userData), { id } = await works.create();
  await works.write(id, writing(drawing(1)), FILE_WORK(file, 'before'));
  await works.savingTo(id, file, 'never', () => true, false);
  await createWorks(userData).settleSaved(async () => false);
  assert.deepEqual((await createWorks(userData).read(id))?.mermaid, WRITING);
}));
