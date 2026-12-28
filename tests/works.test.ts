// The works: the drawings the app keeps by itself, one folder each (main/works.ts, core/works.ts) — written
// whole, listed from the folders, taken away, tidied; and the autosave of konai-draw up to 0.9.6 taken in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { LEFT_AFTER_MS, WORKS_DIR, createWorks } from '../src/main/works.ts';
import type { WorkMeta, WorkWrite, WorksHow } from '../src/main/works.ts';
import { noteAutosaveFile } from '../src/main/reopen.ts';
import { revisionOfText } from '../src/main/liveWatch.ts';
import { isWorkId, workIdFrom } from '../src/core/works.ts';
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
  const id = works.create();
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
  const [a, b, c] = [works.create(), works.create(), works.create()];
  for (const id of [a, b, c]) await works.write(id, drawing(1), DRAFT);
  assert.deepEqual([a, b, c].map((id) => metaOf(userData, id).name), ['無題 1', '無題 2', '無題 3']);
  assert.equal(await works.discard(b), true);
  const d = works.create();
  await works.write(d, drawing(1), DRAFT);
  assert.equal(metaOf(userData, d).name, '無題 2');
}));

test('a work of a file notes the file, the revision the drawing is in step with, and whether it is saved', sandbox(async (userData, dir) => {
  const time = clock(), works = createWorks(userData, time);
  const file = join(dir, 'a.konai');
  writeFileSync(file, drawing(1));
  const saved = works.create(), unsaved = works.create(), draft = works.create();
  await works.write(saved, drawing(1), { link: { file, revision: 'abc', dirty: false }, dirty: false, touched: true, changed: true });
  time.step(10);
  await works.write(unsaved, drawing(2), { link: { file, revision: 'abc', dirty: true }, dirty: true, touched: true, changed: true });
  time.step(10);
  await works.write(draft, drawing(3), DRAFT);
  assert.deepEqual(metaOf(userData, saved).file, { path: file, real: await fs.realpath(file), revision: 'abc' });
  assert.deepEqual([metaOf(userData, saved).dirty, metaOf(userData, saved).name, metaOf(userData, unsaved).dirty], [false, '', true]);
  // The list: what a person would look for — the drafts, and a file's work only with something unsaved; the newest first.
  assert.deepEqual((await works.list()).map((w) => [w.id, w.name, w.file, w.dirty, w.elements, w.open]), [[draft, '無題 1', null, true, 3, false], [unsaved, '', file, true, 2, false]]);
  // The work changed last is any of them, a saved file's too.
  assert.equal(await works.latest(), draft);
  time.step(10);
  await works.write(saved, drawing(1, 5), { link: { file, revision: 'abc', dirty: false }, dirty: false, touched: true, changed: true });
  assert.equal(await works.latest(), saved);
  // A file's work that goes on with no file (it came back so: the file changed, or is gone) is a draft that says where it is from.
  await works.write(unsaved, drawing(2), { ...DRAFT, changed: false });
  assert.deepEqual([metaOf(userData, unsaved).file, metaOf(userData, unsaved).origin, metaOf(userData, unsaved).name], [null, 'a.konai', '無題 2']);
  // Saved to a file, a draft is that file's work.
  await works.write(draft, drawing(3), { link: { file, revision: 'def', dirty: false }, dirty: false, touched: true, changed: false });
  assert.deepEqual([metaOf(userData, draft).file?.revision, metaOf(userData, draft).origin], ['def', null]);
  // A file whose real path does not answer holds no write up (it is noted by its path).
  const slow = createWorks(userData, { real: () => new Promise(() => undefined) });
  const from = Date.now(), w = slow.create();
  assert.equal(await slow.write(w, drawing(1), { link: { file, revision: 'abc', dirty: true }, dirty: true, touched: true, changed: true }), true);
  assert.equal(await slow.write(w, drawing(2), { link: { file: join(dir, 'b.konai'), revision: 'abc', dirty: true }, dirty: true, touched: true, changed: true }), true);
  assert.ok(Date.now() - from < 3000, `${Date.now() - from} ms`);
  assert.equal(metaOf(userData, w).file?.real, join(dir, 'b.konai'));
}));

test('a write that dies between the drawing and its meta: the drawing is kept, its file is not believed', sandbox(async (userData, dir) => {
  const file = join(dir, 'a.konai');
  let dying = false;
  const how: WorksHow = { write: async (to, data) => { if (dying && basename(to) === 'meta.json.tmp') throw coded('EIO'); await fs.writeFile(to, data); } };
  const works = createWorks(userData, how);
  const id = works.create();
  const link = { file, revision: 'abc', dirty: false };
  await works.write(id, drawing(1), { link, dirty: false, touched: true, changed: true });
  assert.equal((await works.read(id))?.meta?.file?.path, file);
  dying = true;
  const newer = drawing(2);
  assert.equal(await works.write(id, newer, { link, dirty: false, touched: true, changed: true }), false);
  // As a later run finds it: the newer drawing, and a meta that speaks of the older one.
  const later = createWorks(userData);
  const back = await later.read(id);
  assert.deepEqual(JSON.parse(back?.text ?? '').elements, JSON.parse(newer).elements, 'the drawing is the newer one, whole');
  assert.equal(back?.meta, null, 'the meta speaks of another drawing: it is not believed');
  assert.deepEqual((await later.list()).map((w) => [w.id, w.file, w.dirty, w.elements]), [[id, null, true, 2]], 'it is a draft with no file, and nothing of it is called saved');
  assert.equal(await later.latest(), id);
  // … and is not tidied away as a saved file's work (which its meta still calls it).
  assert.deepEqual(await later.tidy(new Set()), []);
  assert.ok(existsSync(join(worksDir(userData), id, 'drawing.konai')));
  // The next write makes it whole again.
  assert.equal(await later.write(id, newer, DRAFT), true);
  assert.equal((await later.read(id))?.meta?.file, null);
}));

test('a write that cannot be done (a full disk, a folder not to be written) leaves the work as it was', sandbox(async (userData) => {
  let failing: 'write' | 'rename' | null = null;
  const works = createWorks(userData, {
    write: async (to, data) => { if (failing === 'write') { await fs.writeFile(to, data.slice(0, 10)); throw coded('ENOSPC'); } await fs.writeFile(to, data); },
    rename: async (from, to) => { if (failing === 'rename') throw coded('EROFS'); await fs.rename(from, to); },
  });
  const id = works.create(), first = drawing(1);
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
  assert.equal(await blocked.write(blocked.create(), drawing(1), DRAFT), false);
  assert.deepEqual(await blocked.list(), []);
  assert.equal(await blocked.latest(), null);
  assert.equal(await blocked.importOld(), null);
  assert.deepEqual(await blocked.tidy(new Set()), []);
}));

test('the list is the folders: a meta that is missing or damaged makes a draft, a drawing that is missing or no drawing is not listed', sandbox(async (userData) => {
  const works = createWorks(userData);
  const [none, bad, other, empty, junk] = [works.create(), works.create(), works.create(), works.create(), works.create()];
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
  mkdirSync(join(worksDir(userData), `.trash-${works.create()}`));
  const listed = await works.list();
  assert.deepEqual(listed.map((w) => w.id).sort(), [none, bad, other].sort());
  for (const w of listed) assert.deepEqual([w.name, w.file, w.dirty, w.elements, w.origin], ['', null, true, 2, null], w.id);
  for (const id of [none, bad, other]) assert.equal((await works.read(id))?.meta, null, id);
  assert.equal(await works.read(empty), null);
  // A meta with a field of the wrong kind is no meta (each one alone).
  const good = works.create(), text = drawing(1);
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
  const [a, b, c] = [works.create(), works.create(), works.create()];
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
  assert.equal(await works.discard(works.create()), true);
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
  assert.equal(await works.latest(), null);
  assert.deepEqual(await works.tidy(new Set()), [`.trash-${c}`]);
  assert.deepEqual(names(userData), []);
}));

test('pictures are kept beside the drawing, one file each, written once — each work has its own', sandbox(async (userData) => {
  const works = createWorks(userData);
  const [a, b] = [works.create(), works.create()];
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
  const make = async (text: string, said = DRAFT): Promise<string> => { const id = works.create(); await works.write(id, text, said); return id; };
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
  const young = works.create(), stale = works.create();
  for (const id of [young, stale]) await works.image(id, 'pic', { mimeType: 'image/png', dataURL: 'data:image/png;base64,AAAA' });
  age(at(stale, 'images'), LEFT_AFTER_MS + 60000);
  age(at(stale), LEFT_AFTER_MS + 60000);
  // What a write that died left beside its place: old, and of just now.
  writeFileSync(at(draft, 'drawing.konai.tmp'), 'half');
  writeFileSync(at(draft, 'meta.json.tmp'), 'half');
  age(at(draft, 'drawing.konai.tmp'), LEFT_AFTER_MS + 60000);
  // A folder half taken in, one half taken away; a file and a folder that are nobody's.
  mkdirSync(join(worksDir(userData), `.import-${works.create()}`));
  mkdirSync(join(worksDir(userData), `.trash-${works.create()}`));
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
  // A file's drawing with nothing unsaved: taken in as that file's work, saved — it is what comes back at the
  // start, as it always did. It is in no list (the file has it all).
  const saved = await taken('saved', text, { file, revision: 'abc', dirty: false }, []);
  assert.deepEqual([saved.meta.file?.path, saved.meta.dirty], [file, false]);
  assert.deepEqual(await createWorks(saved.data).list(), []);
  assert.equal(await createWorks(saved.data).latest(), saved.id);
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
    assert.equal(await works.latest(), null, dies);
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
  assert.equal(await again.latest(), second, 'the drawing last drawn in — in the older konai-draw — is what comes back');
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
  const unread = works.create(), none = works.create();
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
  assert.equal(await works.latest(), null);
}));
