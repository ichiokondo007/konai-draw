// The drawings the app keeps by itself, one folder each (works/<id>/; docs/architecture.md §5.10), checked in
// the real app, started headless again and again over throwaway data folders, as the reopen check is:
//   - nothing comes back by itself: a start with no drawing shows the list of what there is to go on with (下書きの
//     一覧: the drafts, the files with changes that were not saved) and a new drawing when there is nothing;
//   - the autosave of konai-draw up to 0.9.6 is taken in once at the first start of this one, is in that list as
//     it would have come back (a drawing with no file, a file's — unsaved, changed meanwhile, gone, emptied; a
//     saved file's is not offered), and is left as it was: an older konai-draw started again finds it;
//   - what is drawn is kept a moment later, and is there after the app is killed;
//   - a work's file is believed only when its meta speaks of its drawing;
//   - the page reaches a work only by an id, and only one its window holds;
//   - a drawing that replaces another gets a work of its own, with its own pictures; a draft that is replaced is
//     kept, unasked, and nothing of it is lost when the app dies in between; changes the person chose not to save
//     are gone before anything of the next drawing is kept;
//   - the list: choosing, 捨てる (asked first; not the open drawing), the names (無題 N, the first that is free),
//     what is not kept (a drawing nobody drew in), a hundred drafts, drawings that cannot be read or are full of
//     pictures, a file that does not answer;
//   - closing: a file's drawing with unsaved changes is asked about (save, do not save, stay) — the changes are
//     taken away only after "do not save", a save that fails keeps the window, no key or command reaches the
//     drawing while the question is there; the system ending the app asks nobody and the changes are kept;
//   - what the app could not keep — no name for its work, a write that fails or is not done, a picture — is asked
//     about, whoever closes the window, and "do not save" always closes it;
//   - an app ended between a drawing and its meta loses neither name nor file; a window that is closed waits
//     for a write that is under way;
//   - a file is opened with its changes that were not saved, and a bar that stays says so; 保存済みの中身に戻す
//     (asked first; never without the file); a file that changed meanwhile is opened as it is, never written, and
//     the changes are a draft from then on; two works of one file; 名前を付けて保存 under another name;
//   - a window closed while a save is being written waits for it (no longer than a closing window waits) and asks
//     only about what is left unsaved; an app killed right after a save finds nothing unsaved at the next start,
//     one killed before the file was written finds the changes, whole;
//   - a draft that is left, or whose window closes, has a small picture beside it, which its card shows — and
//     nothing waits for one that cannot be written; a draft is given a name on its card, and the window that has
//     it open says so; a text being written in the Mermaid editor is kept, and is there again; the name at the top left opens the list; a closing window waits for the preferences;
//   - two windows change the settings: neither takes back what the other wrote;
//   - an AppImage's lasting entry for AIs is made only by 設定 → AI とつなぐ, and leads to the AppImage opened last.
// Each start is one step of scripts/works/main.cjs. `npm run works-check`.
import { spawnSync } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import kept from './noted.cjs';

const electron = createRequire(import.meta.url)('electron');
const dir = mkdtempSync(join(tmpdir(), 'konai-works-check-'));
const WORK = join(dir, 'work');
mkdirSync(WORK);
const F = join(WORK, 'f.konai'), G = join(WORK, 'g.konai'), P1 = join(WORK, 'p1.konai'), P2 = join(WORK, 'p2.konai'), P3 = join(WORK, 'p3.konai'), P4 = join(WORK, 'p4.konai');
let failed = false;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`); if (!ok) failed = true; };

const box = (word, x) => ({ id: `box-${word}`, type: 'rectangle', x, y: 300, width: 160, height: 80, angle: 0, seed: 7, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100, labels: { center: word } });
const picture = { ...box('x', 240), id: 'picture', type: 'image', fileId: 'pic', y: 100, width: 64, height: 64, labels: undefined };
const picture2 = { ...picture, id: 'picture2', fileId: 'pic2', x: 400 };
const PIC = { mimeType: 'image/png', dataURL: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==' };
/** A drawing's text: boxes with these words, and (`withPicture`: 1 or 2, or true for 1) pictures — their data in the file (`whole`) or not, as an autosave has it. */
const drawing = (words, withPicture = false, whole = false) => JSON.stringify({
  type: 'konai-draw', version: 2,
  elements: [...words.map((word, i) => box(word, 240 + i * 200)), ...(withPicture ? [picture] : []), ...(withPicture === 2 ? [picture2] : [])],
  appState: { viewBackgroundColor: '#ffffff', zoom: 1, scrollX: 0, scrollY: 0 },
  files: withPicture && whole ? { pic: PIC, ...(withPicture === 2 ? { pic2: PIC2 } : {}) } : {},
});
/** What konai-draw up to 0.9.6 left in its data folder: the autosave, its pictures, and (with `note`) the note of its file. */
function oldAutosave(profile, text, note = null, pictures = false) {
  mkdirSync(profile, { recursive: true });
  writeFileSync(join(profile, 'autosave.konai'), text);
  if (pictures) {
    mkdirSync(join(profile, 'autosave-images'), { recursive: true });
    writeFileSync(join(profile, 'autosave-images', `${Buffer.from('pic', 'utf8').toString('hex')}.json`), JSON.stringify(PIC));
  }
  if (note) writeFileSync(join(profile, 'autosave-file.json'), JSON.stringify({ file: note.file, revision: kept.revisionOf(note.saved), dirty: note.dirty, autosave: kept.revisionOf(text) }));
  // (Written a while ago, not in this very moment.)
  const at = new Date(Date.now() - 3600000);
  for (const name of ['autosave.konai', 'autosave-file.json']) if (existsSync(join(profile, name))) utimesSync(join(profile, name), at, at);
}
// (Another picture: one more pixel.)
const PIC2 = { mimeType: 'image/png', dataURL: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAC0lEQVR4nGNggAIAAAkAAftSuKkAAAAASUVORK5CYII=' };
const texts = (text) => JSON.parse(text).elements.map((el) => el.labels?.center).filter(Boolean).sort().join(',');

const ARGS = ['--ozone-platform=headless', '--ozone-override-screen-size=1920,1200', 'scripts/works/main.cjs'];
/** Steps that end by being killed: how they end says nothing. */
const KILLED = new Set(['draw-kill', 'unsaved-kill', 'switch-kill', 'save-kill', 'save-cut', 'save-drawn', 'cut', 'md-new', 'md-new-after', 'md-file', 'md-file-after', 'md-file-again', 'md-draft', 'md-list', 'md-open', 'md-other', 'md-aside', 'md-saved']);
/** One start of the app over `profile`: step `step` of scripts/works/main.cjs. */
function start(step, profile, more = {}) {
  console.log(`--- ${step} ---`);
  const res = spawnSync(electron, ARGS, {
    env: { ...process.env, KONAI_STEP: step, KONAI_PROFILE: profile, KONAI_APP_DATA: profile, KONAI_WORKS_WORK: WORK, ...more },
    encoding: 'utf8', timeout: 180000, killSignal: 'SIGKILL',
  });
  if (res.error || (res.signal && !KILLED.has(step))) check(`${step} step finished`, false, res.error?.message ?? res.signal);
  const lines = (res.stdout ?? '').split('\n');
  process.stdout.write(`${lines.filter((l) => /^(ok|FAIL|PROBLEMS)/.test(l)).join('\n')}\n`);
  if ((res.status !== 0 && !KILLED.has(step)) || lines.some((l) => l.startsWith('FAIL'))) failed = true;
  if (!lines.some((l) => l.startsWith('END ')) && !res.error && !res.signal) check(`${step} step reached its end`, false, `status ${res.status}${res.stderr ? `: ${res.stderr.trim().split('\n').slice(-3).join(' | ')}` : ''}`);
}
/** A start over what an older konai-draw left: the old autosave must come out of it as it went in. */
function startOverOld(step, profile) {
  const before = kept.oldSnapshot(profile);
  start(step, profile);
  check('the old autosave, its pictures and its note are as they were: not written, not taken away', kept.oldSnapshot(profile) === before && before !== '');
}
const only = process.env.KONAI_STEPS ? new Set(process.env.KONAI_STEPS.split(',')) : null;
const wanted = (name) => !only || only.has(name);

// ---- the old autosave of a drawing with no file; back to an older konai-draw, and forth ----
if (wanted('old')) {
  const profile = join(dir, 'old');
  oldAutosave(profile, drawing(['one', 'two'], true), null, true);
  const old = readFileSync(join(profile, 'autosave.konai'), 'utf8');
  // Nothing can be written where the works go (a file is in the folder's place): the taking in fails, and is done by the next start.
  writeFileSync(join(profile, 'works'), 'in the way');
  startOverOld('old-blocked', profile);
  rmSync(join(profile, 'works'));
  startOverOld('old-untitled', profile);
  startOverOld('old-again', profile);
  // An older konai-draw started now reads the old autosave: the drawing as it was when this one took over.
  check('an older konai-draw started now finds its autosave as it left it (the drawing of the moment the newer one took over)', readFileSync(join(profile, 'autosave.konai'), 'utf8') === old && texts(old) === 'one,two');
  // … and draws: it writes its autosave (and takes the pictures it no longer uses away).
  writeFileSync(join(profile, 'autosave.konai'), drawing(['elder']));
  rmSync(join(profile, 'autosave-images'), { recursive: true, force: true });
  startOverOld('old-back', profile);
}

// ---- the old autosave of a file's drawing ----
if (wanted('files')) {
  const cases = [
    // step, the file as it was saved, the autosave, unsaved, what another program made of the file meanwhile (null: nothing; false: took it away)
    // … and how many works are kept after it (a saved file's, with nothing unsaved, is nobody's to look for).
    ['old-saved', ['one'], ['one'], false, null, 0],
    // (Saved in the step: its work is the open drawing's until the window is closed, and goes with the next start's tidying.)
    ['old-unsaved', ['one'], ['one', 'two'], true, null, 1],
    ['old-changed', ['one'], ['one'], false, ['one', 'outside'], 0],
    ['old-changed-unsaved', ['one'], ['one', 'two'], true, ['one', 'outside'], 1],
    ['old-gone', ['one'], ['one', 'two'], true, false, 1],
    // (0.9.6 kept the note of a file whose drawing was emptied: the emptying is a change that was not saved.)
    ['old-emptied', ['one'], [], true, null, 1],
  ];
  for (const [step, saved, autosave, dirty, outside, left] of cases) {
    const profile = join(dir, step);
    writeFileSync(F, drawing(saved));
    oldAutosave(profile, drawing(autosave), { file: F, saved: drawing(saved), dirty });
    if (outside) writeFileSync(F, drawing(outside));
    if (outside === false) rmSync(F);
    startOverOld(step, profile);
    check(left ? 'one work is kept' : 'no work is kept: the file has it all', kept.works(profile).length === left, String(kept.works(profile).length));
  }
}

// ---- a work whose meta speaks of another drawing; what nobody will look for is tidied away ----
if (wanted('mismatch')) {
  const profile = join(dir, 'mismatch'), works = join(profile, 'works');
  const saved = drawing(['one', 'two']);
  writeFileSync(F, saved);
  // As the app leaves a saved file's work — and then died between writing a newer drawing and its meta.
  const id = '01JGQ2X4ABCDEFGHJKMNPQRSTV';
  mkdirSync(join(works, id), { recursive: true });
  writeFileSync(join(works, id, 'meta.json'), JSON.stringify({ version: 1, id, name: '', createdAt: Date.now() - 5000, updatedAt: Date.now() - 5000, file: { path: F, real: F, revision: kept.revisionOf(saved) }, dirty: false, touched: true, elements: 2, drawing: kept.revisionOf(saved), origin: null }));
  writeFileSync(join(works, id, 'drawing.konai'), drawing(['one', 'two', 'torn']));
  // Beside it: a folder half taken away, a draft nobody drew in, a saved file's work (older), and a folder that is nobody's.
  const trash = '.trash-01JGQ2X4ABCDEFGHJKMNPQRSTW', untouched = '01JGQ2X3ABCDEFGHJKMNPQRSTX', done = '01JGQ2X3ABCDEFGHJKMNPQRSTY';
  mkdirSync(join(works, trash));
  writeFileSync(join(works, trash, 'drawing.konai'), drawing(['trash']));
  for (const [work, text, more] of [[untouched, drawing([]), { file: null, dirty: false, touched: false }], [done, saved, { file: { path: F, real: F, revision: kept.revisionOf(saved) }, dirty: false, touched: true }]]) {
    mkdirSync(join(works, work));
    writeFileSync(join(works, work, 'drawing.konai'), text);
    writeFileSync(join(works, work, 'meta.json'), JSON.stringify({ version: 1, id: work, name: '', createdAt: 1000, updatedAt: 1000, elements: JSON.parse(text).elements.length, drawing: kept.revisionOf(text), origin: null, ...more }));
  }
  mkdirSync(join(works, 'not-an-id'));
  start('mismatch', profile);
  const left = readdirSync(works).sort().join(' ');
  check('what nobody will look for is tidied away at the start (a folder half taken away, a draft nobody drew in, a saved file\'s work); the rest is left', left === `${id} not-an-id`, left);
  check('the file is as it was', texts(readFileSync(F, 'utf8')) === 'one,two');
}

// ---- a file's drawing that comes back with no file is somebody's drawing from then on ----
if (wanted('gone')) {
  const profile = join(dir, 'gone'), works = join(profile, 'works');
  const saved = drawing(['one']);
  // As the app leaves the work of a file with changes that were not saved (nothing says that somebody drew in it:
  // as a work taken in from an older konai-draw) — and the file is taken away meanwhile.
  const id = '01JGQ2X4ABCDEFGHJKMNPQRSTV', newer = '01JGQ2X5ABCDEFGHJKMNPQRSTV';
  const meta = (work, text, more) => JSON.stringify({ version: 1, id: work, name: '', createdAt: 1000, updatedAt: Date.now() - 5000, elements: JSON.parse(text).elements.length, drawing: kept.revisionOf(text), origin: null, ...more });
  mkdirSync(join(works, id), { recursive: true });
  writeFileSync(join(works, id, 'drawing.konai'), saved);
  writeFileSync(join(works, id, 'meta.json'), meta(id, saved, { file: { path: F, real: F, revision: kept.revisionOf(drawing(['zero'])) }, dirty: true, touched: false }));
  rmSync(F, { force: true });
  start('work-gone', profile);
  const now = kept.works(profile).find((w) => w.id === id)?.meta;
  check('the work is a drawing with no file from here on, and somebody\'s: not one nobody drew in', !!now && now.file === null && now.dirty === true && now.touched === true, JSON.stringify(now));
  // Another drawing is the newest at the next start (as after an older konai-draw was used meanwhile): the tidying of that start leaves this one.
  mkdirSync(join(works, newer));
  writeFileSync(join(works, newer, 'drawing.konai'), drawing(['newer']));
  writeFileSync(join(works, newer, 'meta.json'), meta(newer, drawing(['newer']), { name: '無題 9', updatedAt: Date.now() + 60000, file: null, dirty: true, touched: true }));
  start('work-gone-after', profile);
  const left = kept.works(profile).map((w) => texts(w.text)).sort().join(' / ');
  check('the drawing that came with no file is still kept when it is not the newest any more', left === 'newer / one', left);
}

// ---- kept a moment after it is drawn; a drawing that replaces another; the pictures of each ----
if (wanted('kill')) {
  const profile = join(dir, 'kill');
  mkdirSync(profile);
  writeFileSync(P1, drawing(['p1'], true, true));
  writeFileSync(P2, drawing(['p2'], true, true));
  writeFileSync(P3, drawing(['p3'], 2, true));
  writeFileSync(P4, drawing(['p4'], 2, true));
  start('draw-kill', profile);
  check('the app that was killed left its drawing, whole', kept.works(profile).length === 1 && texts(kept.latest(profile).text) === 'kept' && kept.latest(profile).meta !== null);
  start('after-kill', profile);
  start('replace', profile);
  start('pictures', profile);
  check('three works are kept: the two drafts, and the file\'s changes that were not saved', kept.works(profile).length === 3 && kept.noted(profile)?.file === P2 && kept.noted(profile).dirty === true, `${kept.works(profile).length} ${JSON.stringify(kept.noted(profile))}`);
  start('pictures-back', profile);
  start('switching', profile);
  check('the two drafts and the last file\'s work are what is kept', kept.works(profile).length === 3 && kept.noted(profile)?.file === P4, `${kept.works(profile).length} ${JSON.stringify(kept.noted(profile))}`);
  check('this konai-draw writes nothing of the old autosave', !['autosave.konai', 'autosave-file.json', 'autosave-images'].some((name) => existsSync(join(profile, name))), readdirSync(profile).join(' '));
}

// ---- drawn on without a pause ----
if (wanted('draw-on')) {
  const profile = join(dir, 'draw-on');
  mkdirSync(profile);
  start('draw-on', profile);
}

// ---- the list of drafts: two drafts, choosing, 捨てる, the names; nothing to choose from ----
if (wanted('drafts')) {
  const profile = join(dir, 'drafts');
  mkdirSync(profile);
  start('two-drafts', profile);
  check('two drafts are kept, by their names', kept.works(profile).map((w) => `${w.meta?.name}=${texts(w.text)}`).sort().join(' / ') === '無題 1=a / 無題 2=b', kept.works(profile).map((w) => `${w.meta?.name}=${texts(w.text)}`).join(' / '));
  start('choose', profile);
  check('two drafts are kept: the one that was chosen, and the last that was drawn in', kept.works(profile).map((w) => `${w.meta?.name}=${texts(w.text)}`).sort().join(' / ') === '無題 1=a / 無題 3=d', kept.works(profile).map((w) => `${w.meta?.name}=${texts(w.text)}`).join(' / '));
  start('drop-all', profile);
  check('nothing is left of the drafts that were taken away (no folder half taken away either)', readdirSync(join(profile, 'works')).filter((name) => name !== 'imported.json').length === 0, readdirSync(join(profile, 'works')).join(' '));
  start('nothing', profile);
  // The list over a drawing: its keys and the menu do nothing to the drawing behind it.
  const keys = join(dir, 'keys');
  mkdirSync(keys);
  start('keys', keys);
  check('the drawing behind the list is kept as it was left: only what was taken away once the list was closed is gone', kept.works(keys).map((w) => `${w.meta?.name}=${texts(w.text)}`).join(' / ') === '無題 1=d', kept.works(keys).map((w) => `${w.meta?.name}=${texts(w.text)}`).join(' / '));
}

// ---- the app dies in the middle of one drawing taking another's place ----
if (wanted('crash')) {
  const profile = join(dir, 'crash');
  mkdirSync(profile);
  writeFileSync(F, drawing(['one']));
  writeFileSync(G, drawing(['gee']));
  start('unsaved-kill', profile);
  check('the app that was killed left nothing of the changes the person gave up', kept.works(profile).length === 0, kept.works(profile).map((w) => texts(w.text)).join(' / '));
  start('unsaved-kill-after', profile);
  start('switch-kill', profile);
  check('the app that was killed left the draft, whole', kept.works(profile).length === 1 && texts(kept.latest(profile).text) === 'd1' && kept.latest(profile).meta?.name === '無題 1', kept.works(profile).map((w) => texts(w.text)).join(' / '));
  start('switch-kill-after', profile);
}

// ---- something is drawn while the start is still held up ----
if (wanted('early')) {
  const profile = join(dir, 'early');
  mkdirSync(profile);
  start('early', profile);
  start('early-after', profile);
}

// ---- what is nobody's drawing yet is not kept; what is somebody's is ----
if (wanted('template')) {
  const profile = join(dir, 'template');
  mkdirSync(profile);
  // (A template the app brings with it, as the start of every new drawing.)
  writeFileSync(join(profile, 'settings.json'), JSON.stringify({ defaults: { template: 'three-tier' } }));
  start('template', profile);
}

// ---- a long list; works that cannot be read, are full of pictures, or whose file does not answer ----
if (wanted('many')) {
  const profile = join(dir, 'many'), works = join(profile, 'works');
  const id = (n) => `01JGQ2X4ABCDEFGHJKMNPQR${String(n).padStart(3, '0')}`;
  const make = (work, text, more, pictures = {}) => {
    mkdirSync(join(works, work, 'images'), { recursive: true });
    writeFileSync(join(works, work, 'drawing.konai'), text);
    for (const [fileId, entry] of Object.entries(pictures)) writeFileSync(join(works, work, 'images', `${Buffer.from(fileId, 'utf8').toString('hex')}.json`), JSON.stringify(entry));
    if (more) writeFileSync(join(works, work, 'meta.json'), JSON.stringify({ version: 1, id: work, name: '', createdAt: 1000, updatedAt: 1000, file: null, dirty: true, touched: true, elements: more.elements ?? JSON.parse(text).elements.length, drawing: kept.revisionOf(text), origin: null, ...more }));
  };
  const at = Date.now() - 86400000;
  for (let n = 1; n <= 100; n++) make(id(n), drawing([`d${n}`]), { name: `無題 ${n}`, updatedAt: at + n * 1000 });
  // One whose drawing is no drawing at all (its meta speaks of it as of one); and one such with no meta.
  const broken = id(200), lost = id(500);
  make(broken, '{ this is not a drawing', { name: '読めない図', elements: 3, updatedAt: at - 1000 });
  make(lost, '{ nor is this', null);
  // One with thirty pictures of a megabyte each.
  const heavy = id(300), big = 'A'.repeat(1024 * 1024);
  const many = Array.from({ length: 30 }, (_, i) => ({ ...picture, id: `picture-${i}`, fileId: `big${String(i).padStart(2, '0')}`, x: 240 + (i % 6) * 80, y: 500 + Math.floor(i / 6) * 80 }));
  const heavyText = JSON.stringify({ type: 'konai-draw', version: 2, elements: [box('heavy', 240), ...many], appState: { viewBackgroundColor: '#ffffff', zoom: 1, scrollX: 0, scrollY: 0 }, files: {} });
  make(heavy, heavyText, { name: '絵の多い図', updatedAt: at - 2000 }, Object.fromEntries(many.map((el) => [el.fileId, { mimeType: 'image/png', dataURL: `${PIC.dataURL.slice(0, -4)}${big}` }])));
  // A file's work with changes that were not saved, whose file does not answer: a pipe nobody writes to (not on
  // Windows, where no such file can be made here).
  let slow = null;
  if (process.platform !== 'win32') {
    const pipe = join(WORK, 'slow.konai');
    execFileSync('mkfifo', [pipe]);
    slow = id(400);
    make(slow, drawing(['slow']), { file: { path: pipe, real: pipe, revision: kept.revisionOf(drawing(['was'])) }, dirty: true, updatedAt: at - 3000 });
  }
  writeFileSync(join(WORK, 'many.json'), JSON.stringify({ broken, heavy, slow }));
  start('many', profile);
  check('what cannot be read as a drawing and has no meta is in no list — and is left where it is: it may be somebody\'s work', existsSync(join(works, lost, 'drawing.konai')) && existsSync(join(works, broken, 'drawing.konai')));
}

// ---- closing a file's drawing with unsaved changes; the system ending the app; the file opened with its changes ----
/** A work as the app leaves it for `file` (saved there as `saved`) with changes that were not saved (`text`), last changed `ago` ms ago. */
function leftChanges(profile, id, file, saved, text, ago) {
  const at = Date.now() - ago;
  mkdirSync(join(profile, 'works', id), { recursive: true });
  writeFileSync(join(profile, 'works', id, 'drawing.konai'), text);
  writeFileSync(join(profile, 'works', id, 'meta.json'), JSON.stringify({ version: 1, id, name: '', createdAt: at, updatedAt: at, file: { path: file, real: file, revision: kept.revisionOf(saved) }, dirty: true, touched: true, elements: JSON.parse(text).elements.length, drawing: kept.revisionOf(text), origin: null }));
}
const fileChanges = (profile) => kept.works(profile).filter((w) => w.meta?.file && w.meta.dirty).map((w) => texts(w.text)).join(' / ');
/** The temporary files left in the data folder itself (a write of the state file that was not finished leaves one). */
const tmpLeft = (profile) => readdirSync(profile).filter((name) => name.endsWith('.tmp')).join(' ');
const ONE = '01JGQ2X4ABCDEFGHJKMNPQRSTV', TWO = '01JGQ2X5ABCDEFGHJKMNPQRSTV';
if (wanted('closing')) {
  const profile = join(dir, 'closing');
  mkdirSync(profile);
  writeFileSync(F, drawing(['one']));
  start('close-ask', profile);
  check('saved at closing: the file has the change, and no changes are left over', texts(readFileSync(F, 'utf8')) === 'mine,one' && fileChanges(profile) === '', `${texts(readFileSync(F, 'utf8'))} [${fileChanges(profile)}]`);
  start('close-discard', profile);
  check('"do not save" at closing: nothing is kept of the changes, the file is as it was', kept.works(profile).length === 0 && texts(readFileSync(F, 'utf8')) === 'mine,one', `${kept.works(profile).length} ${texts(readFileSync(F, 'utf8'))}`);
  check('… and no temporary file is left in the data folder (×, "do not save")', tmpLeft(profile) === '', tmpLeft(profile));
  start('close-after', profile);
  check('a linked drawing closed at once: the file has the change', texts(readFileSync(F, 'utf8')) === 'auto,mine,one,outside', texts(readFileSync(F, 'utf8')));
  const saved = readFileSync(F, 'utf8');
  start('system-end', profile);
  check('the system ended the app: the changes are kept by the app, whole, and the file was not written', fileChanges(profile) === 'auto,mine,one,outside,sys' && kept.noted(profile)?.file === F && readFileSync(F, 'utf8') === saved, `[${fileChanges(profile)}] ${JSON.stringify(kept.noted(profile))}`);
  start('restored', profile);
  check('gone back to what is saved, then changed and saved: no changes are left over', fileChanges(profile) === '' && texts(readFileSync(F, 'utf8')) === 'again,auto,mine,one,outside', `[${fileChanges(profile)}] ${texts(readFileSync(F, 'utf8'))}`);
}
if (wanted('deaf')) {
  const profile = join(dir, 'deaf');
  mkdirSync(profile);
  writeFileSync(F, drawing(['one']));
  start('deaf', profile);
  check('closed unasked: the changes are kept by the app, the file is as it was', fileChanges(profile) === 'one,quiet' && texts(readFileSync(F, 'utf8')) === 'one', `[${fileChanges(profile)}]`);
}
if (wanted('late')) {
  const profile = join(dir, 'late');
  mkdirSync(profile);
  writeFileSync(F, drawing(['one']));
  start('late', profile);
  check('closed unasked: the changes are kept by the app, the file is as it was', fileChanges(profile) === 'late,one' && texts(readFileSync(F, 'utf8')) === 'one', `[${fileChanges(profile)}]`);
}
// ---- the window is closed while a save is being written; the app is killed right after a save, and in the middle of one ----
if (wanted('saving')) {
  const profile = join(dir, 'saving');
  mkdirSync(profile);
  writeFileSync(F, drawing(['one']));
  start('close-saving', profile);
  check('closed while a save was being written: the file has the changes, and none are left over', texts(readFileSync(F, 'utf8')) === 'b,c,d,e,g,mine,more,one' && fileChanges(profile) === '', `${texts(readFileSync(F, 'utf8'))} [${fileChanges(profile)}]`);
  const killed = join(dir, 'save-kill');
  mkdirSync(killed);
  writeFileSync(F, drawing(['one']));
  start('save-kill', killed);
  check('killed right after the save: the file is written — and the work still speaks of unsaved changes, with a note of the save', texts(readFileSync(F, 'utf8')) === 'mine,one' && fileChanges(killed) === 'mine,one' && typeof kept.latest(killed)?.meta?.saving?.revision === 'string', `${texts(readFileSync(F, 'utf8'))} [${fileChanges(killed)}] ${JSON.stringify(kept.latest(killed)?.meta)}`);
  start('save-kill-after', killed);
  check('… after the next start no changes of it are kept: the file has it all', fileChanges(killed) === '' && kept.works(killed).every((w) => w.meta?.file && !w.meta.dirty && !w.meta.saving), JSON.stringify(kept.works(killed).map((w) => w.meta)));
  start('save-cut', killed);
  check('killed before the file was written: the file is as it was, the changes are kept by the app (with the note of the save that was begun)', texts(readFileSync(F, 'utf8')) === 'mine,one' && fileChanges(killed) === 'mine,more,one' && typeof kept.latest(killed)?.meta?.saving?.revision === 'string', `${texts(readFileSync(F, 'utf8'))} [${fileChanges(killed)}] ${JSON.stringify(kept.latest(killed)?.meta)}`);
  start('save-cut-after', killed);
  check('… and are kept still, unsaved, after the next start; the file was not written', fileChanges(killed) === 'mine,more,one' && texts(readFileSync(F, 'utf8')) === 'mine,one', `[${fileChanges(killed)}] ${texts(readFileSync(F, 'utf8'))}`);
  const drawn = join(dir, 'save-drawn');
  mkdirSync(drawn);
  writeFileSync(F, drawing(['one']));
  start('save-drawn', drawn);
  check('drawn on while the save was written, killed right after the file: the file has what the save took, the work what was drawn since — with no note of that save', texts(readFileSync(F, 'utf8')) === 'mine,one' && fileChanges(drawn) === 'late,mine,one' && kept.latest(drawn)?.meta?.saving === undefined, `${texts(readFileSync(F, 'utf8'))} [${fileChanges(drawn)}] ${JSON.stringify(kept.latest(drawn)?.meta)}`);
  start('save-drawn-after', drawn);
  check('… and what was drawn since is kept after the next start', kept.works(drawn).some((w) => texts(w.text) === 'late,mine,one'), kept.works(drawn).map((w) => texts(w.text)).join(' / '));
}
if (wanted('system-end-saving')) {
  const profile = join(dir, 'system-end-saving');
  mkdirSync(profile);
  writeFileSync(F, drawing(['one']));
  start('system-end-saving', profile);
  check('the system ended the app while a closing window waited for a save: the changes are kept by the app, whole', fileChanges(profile) === 'mine,one', `[${fileChanges(profile)}]`);
}
for (const step of ['system-end-late', 'system-end-fails', 'draft-nameless', 'draft-fails', 'end-late', 'end-fails', 'end-picture', 'end-two', 'flush-fails', 'save-hangs', 'drop-pictures', 'drop-twice', 'name-late']) {
  if (!wanted(step)) continue;
  const profile = join(dir, step);
  mkdirSync(profile);
  const pictures = step === 'drop-pictures' ? 2 : step === 'end-picture' ? 1 : false, d = JSON.parse(drawing(['one'], pictures, true));
  // (A third picture: the first two's, under a name of its own.)
  if (pictures === 2) {
    d.elements.push({ ...picture, id: 'picture3', fileId: 'pic3', x: 560 });
    d.files.pic3 = Object.values(d.files)[0];
  }
  writeFileSync(F, JSON.stringify(d));
  writeFileSync(G, drawing(['g1']));
  start(step, profile);
  if (step === 'system-end-fails') check('… then the write was done, and the system ended the app: unasked, the changes are kept', fileChanges(profile) === 'last,mine,one,since', `[${fileChanges(profile)}]`);
  if (step.startsWith('drop-')) check('after the app has ended: nothing of what was given up is kept', !kept.works(profile).some((w) => texts(w.text).includes('one')), kept.works(profile).map((w) => texts(w.text)).join(' / '));
}
if (wanted('cut')) {
  const profile = join(dir, 'cut');
  mkdirSync(profile);
  writeFileSync(F, drawing(['one']));
  start('cut', profile);
  check('the meta of the last drawing is left beside its place', kept.works(profile).some((w) => existsSync(join(w.dir, 'meta.next.json'))) && fileChanges(profile) === '', `[${fileChanges(profile)}]`);
  start('cut-after', profile);
  check('the changes are kept by the app as the file\'s, whole; the file is as it was', fileChanges(profile) === 'last,mine,one' && texts(readFileSync(F, 'utf8')) === 'one', `[${fileChanges(profile)}]`);
}
if (wanted('slow')) {
  const profile = join(dir, 'slow');
  mkdirSync(profile);
  start('slow', profile);
}
if (wanted('quit')) {
  const profile = join(dir, 'quit');
  mkdirSync(profile);
  writeFileSync(F, drawing(['one']));
  // Temporary files of the state file, as an app that was gone in the middle of a write left them: one an hour
  // ago, one in this very moment (which may be of an app that is writing it).
  writeFileSync(join(profile, 'live.json.0000dead.tmp'), '{}');
  utimesSync(join(profile, 'live.json.0000dead.tmp'), new Date(Date.now() - 3600000), new Date(Date.now() - 3600000));
  writeFileSync(join(profile, 'live.json.0000f5e5.tmp'), '{}');
  start('quit-cancel', profile);
  let lines = '?';
  try { lines = JSON.stringify(JSON.parse(readFileSync(join(profile, 'live.json'), 'utf8')).drawings); } catch { /* said below */ }
  check('the app has quit: its line of the state file is taken away, the changes were given up, the file is as it was', lines === '[]' && fileChanges(profile) === '' && texts(readFileSync(F, 'utf8')) === 'one', `${lines} [${fileChanges(profile)}]`);
  check('… and no temporary file is left in the data folder (終了, "do not save"): none of this app, and the old one was taken away at the start — the one of this moment was not', tmpLeft(profile) === 'live.json.0000f5e5.tmp', tmpLeft(profile));
}
if (wanted('bar')) {
  const profile = join(dir, 'bar');
  writeFileSync(F, drawing(['one']));
  writeFileSync(G, drawing(['gee']));
  leftChanges(profile, ONE, F, drawing(['one']), drawing(['one', 'two']), 60000);
  leftChanges(profile, TWO, G, drawing(['gee']), drawing(['gee', 'two']), 30000);
  start('bar', profile);
  check('both files are as they were (their changes were given up, asked each time)', texts(readFileSync(F, 'utf8')) === 'one' && texts(readFileSync(G, 'utf8')) === 'gee' && fileChanges(profile) === '', `[${fileChanges(profile)}]`);
}
if (wanted('aside')) {
  const profile = join(dir, 'aside');
  writeFileSync(F, drawing(['one']));
  leftChanges(profile, ONE, F, drawing(['one']), drawing(['one', 'two']), 60000);
  // Another program changes the file while the app is closed.
  writeFileSync(F, drawing(['one', 'outside']));
  start('aside', profile);
  check('the changes that were not saved are kept as a draft, whole', kept.works(profile).some((w) => w.id === ONE && w.meta?.file === null && w.meta.origin === 'f.konai' && texts(w.text) === 'one,two'), JSON.stringify(kept.works(profile).map((w) => w.meta)));
  start('aside-after', profile);
}
if (wanted('twins')) {
  for (const step of ['twins', 'twins-card']) {
    const profile = join(dir, step);
    writeFileSync(F, drawing(['one']));
    leftChanges(profile, ONE, F, drawing(['one']), drawing(['one', 'old']), 60000);
    leftChanges(profile, TWO, F, drawing(['one']), drawing(['one', 'new']), 30000);
    start(step, profile);
    check('the older changes are still kept, as a draft; the file is as it was', kept.works(profile).some((w) => w.id === ONE && w.meta?.file === null && texts(w.text) === 'old,one') && texts(readFileSync(F, 'utf8')) === 'one' && fileChanges(profile) === '', JSON.stringify(kept.works(profile).map((w) => [w.id, w.meta?.file?.path ?? null, texts(w.text)])));
  }
}
if (wanted('save-as')) {
  const profile = join(dir, 'save-as');
  mkdirSync(profile);
  writeFileSync(F, drawing(['one']));
  rmSync(G, { force: true });
  start('save-as', profile);
  check('the file before is as it was saved, the new one has the change, and no changes are left over', texts(readFileSync(F, 'utf8')) === 'one' && texts(readFileSync(G, 'utf8')) === 'one,x' && fileChanges(profile) === '', `[${fileChanges(profile)}]`);
}
// ---- the small pictures of the drafts, their names, the name at the top left; the preferences at closing ----
if (wanted('finish')) {
  const profile = join(dir, 'finish');
  mkdirSync(profile);
  start('thumbs', profile);
  start('thumbs-after', profile);
  start('rename', profile);
  check('after the app has ended: the drafts are kept by the names they were given', kept.works(profile).map((w) => `${w.meta?.name}=${texts(w.text)}`).sort().join(' / ') === '全体図=a,more / 無題 2=b,c,d', JSON.stringify(kept.works(profile).map((w) => w.meta)));
  mkdirSync(join(dir, 'prefs-late'));
  start('prefs-late', join(dir, 'prefs-late'));
}
// (Only where two paths that differ in the case of their letters name one file.)
// ---- two windows: each has its drawing and its work; a work is open in one window ----
if (wanted('settings')) {
  const profile = join(dir, 'settings');
  mkdirSync(profile);
  start('settings', profile);
}
if (wanted('connect') && process.platform === 'win32') {
  const profile = join(dir, 'connect-portable');
  mkdirSync(profile);
  start('connect-portable', profile, { PORTABLE_EXECUTABLE_FILE: 'C:\\konai-draw-portable.exe' });
}
// (A script stands in for the AppImage: to the app, one is a file named by APPIMAGE, with the program inside APPDIR.)
if (wanted('connect') && process.platform === 'linux') {
  const profile = join(dir, "connect 図's"), other = join(dir, 'connect-taken');
  const sh = (word) => `'${word.replaceAll("'", `'\\''`)}'`;
  const image = (name) => {
    const file = join(WORK, name);
    writeFileSync(file, `#!/bin/sh\necho $$ >> ${sh(`${file}.started`)}\nexec ${sh(electron)} ${sh(process.cwd())} "$@"\n`, { mode: 0o755 });
    return file;
  };
  const from = (file) => ({ APPIMAGE: file, APPDIR: dirname(electron) });
  const one = image('konai 1.AppImage'), two = image('konai 2.AppImage');
  mkdirSync(profile);
  start('connect', profile, from(one));
  rmSync(one);
  start('connect-after', profile, from(two));
  mkdirSync(other);
  start('connect-after-none', other, from(two));
  check('opened from an AppImage, and AI とつなぐ never shown: no entry is made', !existsSync(join(other, 'konai-draw-app')));
  start('connect-gone', other, from(two));
  rmSync(join(other, 'konai-draw-app'));
  writeFileSync(join(other, 'konai-draw-app'), 'mine');
  start('connect-taken', other, from(two));
}
if (wanted('windows')) {
  const profile = join(dir, 'windows');
  mkdirSync(profile);
  start('windows', profile);
  check('after the app has ended: the drafts are kept, each as its window left it', kept.works(profile).map((w) => `${w.meta?.name}=${texts(w.text)}`).sort().join(' / ') === '無題 1=more,one / 無題 2=two / 無題 3=three', JSON.stringify(kept.works(profile).map((w) => w.meta)));
}
// ---- a text being written in the Mermaid editor (scripts/works/mermaidDraft.cjs) ----
{
  const OLD = 'flowchart LR\n  old --> was';
  const diagram = (code) => ({ ...box('x', 240), id: 'diagram', type: 'mermaid', y: 480, width: 300, height: 100, labels: undefined, code, kind: 'flowchart', naturalWidth: 300, naturalHeight: 100 });
  const withDiagram = (words, code = OLD) => { const d = JSON.parse(drawing(words)); return JSON.stringify({ ...d, elements: [...d.elements, diagram(code)] }); };
  const run = (name, steps, between = {}) => {
    if (!wanted(name)) return;
    const profile = join(dir, name);
    mkdirSync(profile, { recursive: true });
    writeFileSync(F, withDiagram(['one']));
    for (const step of steps) { start(step, profile); between[step]?.(); }
  };
  run('md-new', ['md-new', 'md-new-after', 'md-new-done']);
  run('md-file', ['md-file', 'md-file-after', 'md-file-again', 'md-file-done']);
  run('md-draft', ['md-draft', 'md-draft-after']);
  run('md-list', ['md-list', 'md-list-after'], { 'md-list': () => writeFileSync(F, withDiagram(['one', 'outside'])) });
  run('md-open', ['md-open', 'md-open-after'], { 'md-open': () => writeFileSync(F, withDiagram(['one', 'outside'])) });
  run('md-other', ['md-other', 'md-other-after'], { 'md-other': () => writeFileSync(F, withDiagram(['one', 'outside'], `${OLD} --> outside`)) });
  run('md-aside', ['md-aside', 'md-aside-after'], { 'md-aside': () => writeFileSync(F, withDiagram(['one', 'outside'])) });
  run('md-saved', ['md-saved', 'md-saved-after']);
  run('md-close', ['md-close']);
  run('md-end', ['md-end']);
  run('md-typing', ['md-typing']);
  run('md-drop-fails', ['md-drop-fails']);
  run('md-windows', ['md-windows']);
  if (wanted('md-throw')) {
    const profile = join(dir, 'md-throw');
    writeFileSync(G, drawing(['gee']));
    const put = (id, words, ago, more) => {
      const d = JSON.parse(drawing(words)), text = JSON.stringify({ ...d, appState: { ...d.appState, mermaidDraft: { text: 'flowchart LR\n  a', from: OLD } } }), at = Date.now() - ago;
      mkdirSync(join(profile, 'works', id), { recursive: true });
      writeFileSync(join(profile, 'works', id, 'drawing.konai'), text);
      writeFileSync(join(profile, 'works', id, 'meta.json'), JSON.stringify({ version: 1, id, name: '', createdAt: at, updatedAt: at, file: null, dirty: false, touched: false, elements: words.length, mermaid: true, drawing: kept.revisionOf(text), origin: null, ...more }));
    };
    const of = (file) => ({ path: file, real: file, revision: kept.revisionOf(readFileSync(file, 'utf8')) });
    writeFileSync(F, drawing(['one']));
    put('01JGQ2X6ABCDEFGHJKMNPQRSTV', [], 1000, { name: '無題 1' });
    put(TWO, ['one'], 2000, { file: of(F) });
    put(ONE, ['gee', 'two'], 3000, { file: of(G), dirty: true, touched: true });
    start('md-throw', profile);
  }
}
// ---- 最近使ったファイル ----
if (wanted('recent')) {
  const profile = join(dir, 'recent'), files = join(WORK, 'recent');
  for (const d of [profile, join(files, 'one'), join(files, 'two')]) mkdirSync(d, { recursive: true });
  writeFileSync(join(profile, 'recent.json'), '{"version":1,"files":[{"pa');
  for (const [name, word] of [['two/a.konai', 'a2'], ['j.json', 'j'], ['b & c.konai', 'b'], ['c.konai', 'c'], ['d.konai', 'd'], [`${'長い名前'.repeat(15)}.konai`, 'e']]) writeFileSync(join(files, name), drawing([word]));
  start('recent', profile);
  start('recent-after', profile);
}
// ---- a file's kept changes, and that file open in another window ----
if (wanted('elsewhere')) {
  const profile = join(dir, 'elsewhere');
  writeFileSync(F, drawing(['one']));
  leftChanges(profile, ONE, F, drawing(['one']), drawing(['one', 'two']), 60000);
  start('elsewhere', profile);
}
if (wanted('other-case') && process.platform === 'win32') {
  const profile = join(dir, 'other-case');
  writeFileSync(F, drawing(['one']));
  leftChanges(profile, ONE, F, drawing(['one']), drawing(['one', 'two']), 60000);
  start('other-case', profile);
}

// What may hold the folder a moment more (the app's own helpers) is waited for: one that cannot be removed is said, and fails nothing.
try { rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); } catch (err) { console.log(`     (the folder of the check could not be removed: ${err.message})`); }
process.exit(failed ? 1 : 0);
