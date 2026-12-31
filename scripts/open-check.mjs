// konai-draw started by another app (konai-note) or by a double click: `konai-draw <drawing>` opens that drawing,
// in the konai-draw that runs when one does; a drawing that is open already comes to the front as it is; unsaved
// changes to a saved file are never given up without the person being asked — a drawing with no file is a draft,
// kept unasked, and stays in the list of drafts; a start with a drawing opens that drawing, with nothing of the
// time before in its way; a file is opened with its changes of the time before that were not saved; `--konai-render` (a picture, and `--konai-about`) works
// beside an app that is open. And there is one app over a data folder, with a window for each drawing: a drawing
// handed to it gets a window of its own (one that is open already: its window comes to the front); started again
// with no drawing, konai-draw opens a new window in the one that runs and is gone — however many are started at
// once, however slow the first is. A drawing is open in one window; each window is asked about its own unsaved
// changes as it closes; 終了 asks them all, and closes none when one says "cancel"; the app ends with its last window
// (docs/architecture.md §5.31). Checked in the real app, started headless again and again over a
// throwaway profile, as the reopen check is. `npm run open-check`.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const electron = createRequire(import.meta.url)('electron');
const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const dir = mkdtempSync(join(tmpdir(), 'konai-open-check-'));
const WORK = join(dir, 'work');
mkdirSync(WORK);
// The temporary folder of the renders started here: what a render leaves there is looked at.
const TMP = join(dir, 'tmp');
mkdirSync(TMP);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failed = true;
};

/** A drawing of one box that says `word`, in the work folder under `name`: its path as the app will name it (links followed). */
function drawing(name, word) {
  const file = join(WORK, name);
  writeFileSync(file, JSON.stringify({
    type: 'konai-draw', version: 2,
    elements: [{ id: `box-${word}`, type: 'rectangle', x: 240, y: 300, width: 160, height: 80, angle: 0, seed: 7, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100, labels: { center: word } }],
    appState: { viewBackgroundColor: '#ffffff' },
  }));
  return realpathSync.native(file);
}
const A = drawing('a.konai', 'A'), B = drawing('b.konai', 'B'), C = drawing('図 2.konai', 'C'), D = drawing('d.konai', 'D');
const doorsIn = (profile) => readdirSync(profile).filter((name) => /^door\.[0-9a-f]{12}$/.test(name)).length;
/** The windows `ws` of an app that has no others are closed one after another, as a person closes them: the app is to end with the last, not before. */
const closedAll = async (app, ws) => {
  for (const [i, w] of ws.entries()) {
    await app.ask('close', { w });
    if (i === ws.length - 1) break;
    const s = await app.until((t) => t.windows === ws.length - 1 - i, 20000, ws.at(-1));
    if (s.windows !== ws.length - 1 - i || app.child.exitCode !== null) check('a window that is not the last closes, and the app stays', false, JSON.stringify(s));
  }
  if (!(await app.within(30000))) { check('the app ends when its last window is closed', false, app.err()); app.child.kill('SIGKILL'); }
};
/** The window is closed, as a person closes it: the app is to end by that. */
const closed = async (app) => { await app.ask('close'); if (!(await app.within(30000))) { check('the app ends when its window is closed', false, app.err()); app.child.kill('SIGKILL'); } };
/** The app is ended as the system ends it (a shutdown, a log-out: nobody is asked — scripts/ending.cjs). */
const ended = async (app) => { await app.ask('end'); const end = await app.within(30000); check('the system ends the app: it is gone, and nobody was asked', !!end && !/BOX/.test(app.out()), `${JSON.stringify(end)} ${app.out().slice(-200)}`); if (!end) app.child.kill('SIGKILL'); };
const wordsIn = (file) => JSON.parse(readFileSync(file, 'utf8')).elements.map((el) => el.labels?.center).filter(Boolean).sort().join(',');

const HEADLESS = ['--ozone-platform=headless', '--ozone-override-screen-size=1920,1200'];
const apps = new Set();
/**
 * konai-draw started with `args` over `profile` (from the folder `cwd`): as the app (it says READY and stays:
 * `ask` tells it what to do), or as one that hands its drawing over and is gone (`ended`: its status, then).
 */
function start(profile, args, cwd = ROOT, more = {}) {
  const control = mkdtempSync(join(dir, 'control-'));
  const child = spawn(electron, [...HEADLESS, join(ROOT, 'scripts', 'open', 'main.cjs'), ...args], { cwd, env: { ...process.env, KONAI_PROFILE: profile, KONAI_APP_DATA: profile, KONAI_OPEN_CONTROL: control, ...more }, stdio: ['ignore', 'pipe', 'pipe'] });
  apps.add(child);
  let out = '', err = '', n = 0;
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  const ended = new Promise((done) => { child.on('exit', (status, signal) => { apps.delete(child); done({ status, signal }); }); });
  const within = (ms) => Promise.race([ended, sleep(ms).then(() => null)]);
  const ready = async (ms = 90000) => {
    for (const end = Date.now() + ms; Date.now() < end;) {
      if (out.includes('READY')) return true;
      if (child.exitCode !== null || child.signalCode !== null) return false;
      await sleep(100);
    }
    return false;
  };
  const ask = async (cmd, more = {}) => {
    n++;
    writeFileSync(join(control, `ask-${n}.json.tmp`), JSON.stringify({ cmd, ...more }));
    renameSync(join(control, `ask-${n}.json.tmp`), join(control, `ask-${n}.json`));
    const answer = join(control, `answer-${n}.json`);
    for (const end = Date.now() + 30000; Date.now() < end;) {
      if (existsSync(answer)) return JSON.parse(readFileSync(answer, 'utf8'));
      await sleep(50);
    }
    return { error: `no answer to ${cmd}` };
  };
  /** Its state once `is` holds of it (or as it is when the time is over). */
  const until = async (is, ms = 30000, w = 0) => {
    let s = await ask('state', { w });
    for (const end = Date.now() + ms; !is(s) && Date.now() < end;) { await sleep(150); s = await ask('state', { w }); }
    return s;
  };
  /** Its own script has run (it has asked for the data folder's mark), or it is gone. */
  const loaded = async () => { for (const end = Date.now() + 60000; Date.now() < end && !out.includes('LOADED') && child.exitCode === null && child.signalCode === null;) await sleep(50); return out.includes('LOADED'); };
  /** How often it has said `word` (a line of its own on standard output: see scripts/open/main.cjs). */
  const count = (word) => out.split(/\r?\n/).filter((line) => line === word).length;
  /** It has said `word` more than `n` times (false: not within `ms`, or it is gone). */
  const says = async (word, n = 0, ms = 60000) => {
    for (const end = Date.now() + ms; Date.now() < end && count(word) <= n && child.exitCode === null && child.signalCode === null;) await sleep(50);
    return count(word) > n;
  };
  return { child, control, ended, within, ready, loaded, ask, until, count, says, out: () => out, err: () => err.trim().split('\n').slice(-3).join(' | '), said: () => err };
}
/** A start that is to hand its drawing over (or, given none, to bring the app that runs to the front): gone by itself with status 0, having said nothing. */
async function handsOver(profile, args, cwd) {
  const s = start(profile, args, cwd);
  const end = await s.within(60000);
  if (!end) s.child.kill('SIGKILL');
  return { ok: !!end && end.status === 0 && !s.out().includes('READY'), detail: JSON.stringify({ end, out: s.out().slice(0, 200), err: s.err().slice(-300) }) };
}
/** A start that is to come to nothing: how it ended (null: it did not, and was killed), and what it said. */
async function comesToNothing(s) {
  const end = await s.within(150000);
  if (!end) s.child.kill('SIGKILL');
  return { end, failed: !!end && end.status === 1 && !s.out().includes('READY'), detail: JSON.stringify({ end, out: s.out().slice(0, 300), err: s.err().slice(-300) }) };
}
/** konai-draw itself, with no window (`--konai-render …`), over the data folder `profile`. `before`: Electron's own arguments. */
const render = (profile, args, before = []) => new Promise((done) => {
  // Waited for by its end, not by its output being closed: on Windows a helper of the app that just ended may hold the output a while longer (the MCP server waits so too: mcp/render.ts).
  const child = spawn(electron, [...before, ROOT, '--ozone-platform=headless', '--konai-render', ...args], { env: { ...process.env, KONAI_APP_DATA: profile, TMPDIR: TMP, TEMP: TMP, TMP }, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d; });
  const timer = setTimeout(() => child.kill('SIGKILL'), 90000);
  child.on('error', (error) => { clearTimeout(timer); done({ status: null, signal: null, stderr, error }); });
  child.on('exit', (status, signal) => { clearTimeout(timer); done({ status, signal, stderr }); });
});
/**
 * What the renders left in the temporary folder: each makes a folder of its own there (its throwaway profile),
 * which is taken away once the render is gone — by a helper it leaves behind (main/tidyLater.ts), so a moment
 * after its end: waited for, with a limit for a helper that never comes.
 */
async function leftByRenders() {
  const left = () => readdirSync(TMP).filter((name) => name.startsWith('konai-render-'));
  for (const end = Date.now() + 60000; Date.now() < end && left().length;) await sleep(200);
  return left();
}
const said = (res) => JSON.stringify({ status: res.status, signal: res.signal, err: String(res.stderr || res.error?.message || '').trim().slice(-300) });
const isPng = (file) => existsSync(file) && readFileSync(file).subarray(1, 4).toString() === 'PNG';
function aboutIs(file) {
  try {
    const about = JSON.parse(readFileSync(file, 'utf8'));
    return { ok: about.name === 'konai-draw' && about.version === VERSION && about.opens === true, text: JSON.stringify(about) };
  } catch (err) {
    return { ok: false, text: err.message };
  }
}

try {
  const P = join(dir, 'profile');
  mkdirSync(P);

  console.log('--- about (no konai-draw running) ---');
  {
    const out = join(WORK, 'about 1.json');
    const res = await render(P, ['--konai-about', out]);
    const about = aboutIs(out);
    check('--konai-render --konai-about writes the name, the version and opens: true, and ends', res.status === 0 && about.ok, `${about.text} ${said(res)}`);
    check('it leaves nothing in the data folder (no window, no drawing of its own)', readdirSync(P).length === 0, readdirSync(P).join(' '));
    const none = await render(P, ['--konai-about']);
    check('with no file to write, it says so and fails', none.status === 1 && /konai-about/.test(none.stderr), said(none));
    // app.exit while the app is still starting is a plain C exit() under Chromium's threads: no 'quit', and on Windows now and then an
    // access violation in place of the status (electron/electron#55011). Seen on every system by the event that is missing.
    const quit = join(WORK, 'quit.txt'), hook = join(WORK, 'quit.cjs');
    writeFileSync(hook, `require('electron').app.on('quit', (_e, code) => require('node:fs').writeFileSync(${JSON.stringify(quit)}, String(code)));`);
    const whole = await render(P, ['--konai-about'], ['-r', hook]);
    const code = existsSync(quit) ? readFileSync(quit, 'utf8') : 'no quit event';
    check('it ends once the app has started, by the whole shutdown (not in the middle of the start)', whole.status === 1 && code === '1', `${code} ${said(whole)}`);
    const left = await leftByRenders();
    check('nothing is left in the temporary folder either (the folder each made for itself there is taken away)', left.length === 0, left.join(' '));
  }

  console.log('--- konai-draw a.konai (none running) ---');
  const app = start(P, [A]);
  check('it becomes the app', await app.ready(), app.err());
  let s = await app.until((t) => t.file === A);
  check('a.konai is open in its window, saved', s.file === A && s.dirty === false && s.texts === 'A' && s.asked === 0 && s.windows === 1, JSON.stringify(s));
  s = await app.until((t) => t.name === 'a.konai');
  check('the top left of the page names it: a.konai, as the window\'s title does', s.name === 'a.konai' && s.title === 'a.konai — konai-draw', JSON.stringify(s));
  await app.ask('draw', { word: 'mine' });
  s = await app.until((t) => t.dirty === true);
  check('a change is made and not saved', s.dirty === true && s.texts === 'A,mine', JSON.stringify(s));
  s = await app.until((t) => t.name === '● a.konai');
  check('the top left marks the unsaved change: ● a.konai', s.name === '● a.konai', JSON.stringify(s));
  const fronts = s.fronts;

  console.log('--- konai-draw a.konai again (it is open, with unsaved changes; its window minimized) ---');
  {
    // (Named as another app may name it: from the folder it lies in.)
    const before = await app.ask('state');
    await app.ask('minimized');
    const second = await handsOver(P, ['a.konai'], WORK);
    check('the second start hands the drawing over and is gone', second.ok, second.detail);
    s = await app.until((t) => t.fronts > fronts, 10000);
    check('the window is restored and comes to the front', s.fronts > fronts && s.restores === before.restores + 1, JSON.stringify(s));
    check('the drawing is as it was — not read again: the unsaved change is there, nothing was asked, and there is no second window', s.file === A && s.dirty === true && s.texts === 'A,mine' && s.asked === 0 && s.windows === 1 && s.made === 1 && wordsIn(A) === 'A', JSON.stringify(s));
  }

  console.log('--- konai-draw again, with no drawing (the app runs, its drawing unsaved) ---');
  {
    const before = await app.ask('state');
    const again = await handsOver(P, []);
    check('the second start does not become an app: it is gone by itself, with status 0', again.ok, again.detail);
    s = await app.until((t) => t.windows === 2, 15000);
    const fresh = await app.until((t) => !t.gone, 15000, 1);
    check('the app has a new window: a new drawing in it (the drawing open in the first window is not offered: no list)', s.windows === 2 && fresh.gone !== true && fresh.file === null && fresh.texts === '' && fresh.dirty === false && fresh.list === null, JSON.stringify(fresh));
    await sleep(500);
    s = await app.ask('state');
    check('the first window is as it was, unsaved change and all — not brought to the front; nothing was asked; one door over the data folder', s.file === A && s.dirty === true && s.texts === 'A,mine' && s.asked === before.asked && s.fronts === before.fronts && doorsIn(P) === 1 && wordsIn(A) === 'A', `${JSON.stringify(s)} doors: ${doorsIn(P)}`);
    await app.ask('close', { w: 1 });
    s = await app.until((t) => t.windows === 1, 15000);
    check('the new window is closed: the app stays, with the first window as it was', s.windows === 1 && app.child.exitCode === null && s.file === A && s.dirty === true && s.asked === before.asked, JSON.stringify(s));
  }

  console.log('--- --konai-render beside the app ---');
  {
    const png = join(WORK, 'a.png'), out = join(WORK, 'about 2.json');
    const before = await app.ask('state');
    const res = await render(P, [A, png]);
    check('a picture of a drawing is written while konai-draw is open', res.status === 0 && isPng(png), said(res));
    const res2 = await render(P, ['--konai-about', out]);
    check('--konai-about answers while konai-draw is open', res2.status === 0 && aboutIs(out).ok, `${aboutIs(out).text} ${said(res2)}`);
    await sleep(500);
    s = await app.ask('state');
    check('the app is not disturbed: the same drawing, unsaved as before, not brought to the front, nothing asked', s.file === A && s.dirty === true && s.texts === 'A,mine' && s.fronts === before.fronts && s.asked === 0 && s.windows === 1, JSON.stringify(s));
    const left = await leftByRenders();
    check('a render of a picture leaves nothing in the temporary folder (its throwaway profile is taken away once it has ended)', left.length === 0, left.join(' '));
  }

  console.log('--- konai-draw b.konai (another drawing; a.konai has unsaved changes): a window of its own ---');
  {
    const before = await app.ask('state');
    const other = await handsOver(P, [B]);
    check('the start hands the drawing over and is gone', other.ok, other.detail);
    let b = await app.until((t) => t.file === B, 15000, 2);
    check('b.konai is open in a new window, saved; nobody was asked', b.file === B && b.dirty === false && b.texts === 'B' && b.asked === before.asked && b.windows === 2, JSON.stringify(b));
    b = await app.until((t) => t.name === 'b.konai', 10000, 2);
    check('the top left of the new window names it: b.konai', b.name === 'b.konai' && b.title === 'b.konai — konai-draw', JSON.stringify(b));
    s = await app.ask('state');
    check('the first window is as it was: a.konai with its unsaved change, not brought to the front', s.file === A && s.dirty === true && s.texts === 'A,mine' && s.fronts === before.fronts && wordsIn(A) === 'A', JSON.stringify(s));
    const again = await handsOver(P, [B]);
    const b2 = await app.until((t) => t.fronts > b.fronts, 10000, 2);
    check('konai-draw b.konai again: its window comes to the front — no third window', again.ok && b2.fronts > b.fronts && b2.windows === 2 && b2.made === 3 && b2.file === B, `${again.detail} ${JSON.stringify(b2)}`);
  }

  console.log('--- a name with a space and Japanese in it, from its folder; a file that is not there ---');
  {
    const named = await handsOver(P, ['図 2.konai'], WORK);
    check('the start hands the drawing over and is gone', named.ok, named.detail);
    s = await app.until((t) => t.file === C, 15000, 3);
    check('it is open, in a window of its own (nothing asked)', s.file === C && s.dirty === false && s.texts === 'C' && s.asked === 0 && s.windows === 3, JSON.stringify(s));
    const missing = await handsOver(P, [join(WORK, 'not there.konai')]);
    check('a file that is not there is handed over too', missing.ok, missing.detail);
    s = await app.until((t) => t.errors.length === 1, 10000);
    await sleep(500);
    s = await app.ask('state');
    check('the person is told it could not be opened; no window is made for it, and the others stay', s.errors.length === 1 && s.errors[0].includes('not there.konai') && s.windows === 3 && s.made === 4 && s.file === A, JSON.stringify(s));
  }

  console.log('--- a drawing named as a file: URL, as a desktop hands it on; a URL that names no file ---');
  {
    const urlA = pathToFileURL(A).href, urlC = pathToFileURL(C).href;
    const a0 = await app.ask('state');
    const plain = await handsOver(P, [urlA]);
    check('the start hands the drawing over and is gone', plain.ok, `${urlA} ${plain.detail}`);
    s = await app.until((t) => t.fronts > a0.fronts, 15000);
    check('the file the URL names is open already: its window comes to the front, the drawing as it is', s.fronts > a0.fronts && s.file === A && s.dirty === true && s.texts === 'A,mine' && s.windows === 3 && s.errors.length === 1, `${urlA} ${JSON.stringify(s)}`);
    const c0 = await app.ask('state', { w: 3 });
    const named = await handsOver(P, [urlC]);
    check('a URL with a space and Japanese in it, written with %: handed over', named.ok && urlC.includes('%E5%9B%B3%202.konai'), `${urlC} ${named.detail}`);
    s = await app.until((t) => t.fronts > c0.fronts, 15000, 3);
    check('the window of the file it names comes to the front (what was written with % is put back)', s.fronts > c0.fronts && s.file === C && s.texts === 'C' && s.windows === 3 && s.made === 4, `${urlC} ${JSON.stringify(s)}`);
    const before = await app.ask('state');
    const none = start(P, ['smb://server/share/a.konai']);
    const got = await comesToNothing(none);
    check('a URL that names no file of this computer: the start ends with a failure — it is not taken for a path', got.failed, got.detail);
    check('the person is told that it could not be opened, with what was given; so is standard error', /BOX .*開けませんでした.*smb:\/\/server\/share\/a\.konai/.test(none.out()) && none.said().includes('smb://server/share/a.konai'), got.detail);
    await sleep(500);
    s = await app.ask('state');
    check('the app that runs is left alone: the same windows, none brought to the front, nothing asked or said in it', s.file === A && s.texts === 'A,mine' && s.fronts === before.fronts && s.asked === before.asked && s.errors.length === before.errors.length && s.windows === 3 && s.made === 4, JSON.stringify(s));
  }

  console.log('--- several drawings named at once: each in a window of its own ---');
  {
    const b0 = await app.ask('state', { w: 2 });
    const two = await handsOver(P, [B, D]);
    check('the start hands over and is gone', two.ok, two.detail);
    const d = await app.until((t) => t.file === D, 15000, 4);
    const b = await app.until((t) => t.fronts > b0.fronts, 10000, 2);
    check('the one that is open comes to the front, the other is opened in a new window; nobody is told that a drawing was not opened', b.fronts > b0.fronts && b.file === B && d.file === D && d.texts === 'D' && d.windows === 4 && d.made === 5 && d.asked === 0 && !/開いていません/.test(app.out()), `${JSON.stringify(d)} ${app.out().split('\n').filter((l) => l.startsWith('BOX')).slice(-2).join(' ')}`);
    const fronts4 = [0, 2, 3, 4].map(async (w) => (await app.ask('state', { w })).fronts);
    const was = await Promise.all(fronts4);
    const four = await handsOver(P, [D, A, C, B]);
    check('four named at once, all of them open: handed over', four.ok, four.detail);
    s = await app.until((t) => t.fronts > was[0], 15000);
    await sleep(500);
    const now = await Promise.all([0, 2, 3, 4].map(async (w) => (await app.ask('state', { w })).fronts));
    s = await app.ask('state');
    check('each window comes to the front; no window is made, nothing read again, nothing asked', now.every((n, i) => n > was[i]) && s.windows === 4 && s.made === 5 && s.asked === 0 && s.file === A && s.dirty === true && s.texts === 'A,mine', `${JSON.stringify(now)} ${JSON.stringify(was)} ${JSON.stringify(s)}`);
    // The windows of the saved drawings are closed, one by one: nobody is asked, and the app stays with the first.
    for (const [w, left] of [[4, 3], [3, 2], [2, 1]]) {
      await app.ask('close', { w });
      s = await app.until((t) => t.windows === left, 15000);
    }
    check('the other windows closed, one by one: nobody asked; the app stays, with a.konai and its unsaved change', s.windows === 1 && s.asked === 0 && app.child.exitCode === null && s.file === A && s.dirty === true && s.texts === 'A,mine', JSON.stringify(s));
    await app.ask('menu', { name: 'save' });
    s = await app.until((t) => t.dirty === false, 15000);
    check('a.konai is saved', s.dirty === false && wordsIn(A) === 'A,mine', JSON.stringify(s));
  }

  console.log('--- a drawing with no file, closed; then konai-draw a.konai ---');
  {
    await app.ask('menu', { name: 'new' });
    s = await app.until((t) => t.file === null);
    await app.ask('draw', { word: 'loose' });
    s = await app.until((t) => t.dirty === true);
    check('a new drawing with no file, not saved', s.file === null && s.dirty === true && s.texts === 'loose', JSON.stringify(s));
    s = await app.until((t) => t.name === '● 無題 1');
    check('the top left says ● 無題 1: its name as a draft', s.name === '● 無題 1' && s.title === '● 無題 1 — konai-draw', JSON.stringify(s));
    await app.ask('close');
    const end = await app.within(30000);
    check('the app ends when its window is closed', !!end, app.err());
    if (!end) app.child.kill('SIGKILL');
    check('its door is taken away', !readdirSync(P).some((name) => name.startsWith('door.')), readdirSync(P).join(' '));

    const cold = start(P, [A]);
    check('konai-draw a.konai becomes the app', await cold.ready(), cold.err());
    s = await cold.until((t) => t.file === A, 15000);
    await sleep(500);
    s = await cold.ask('state');
    check('a.konai is opened at once: nothing of the time before is put in its way — nothing is asked, no list is shown', s.file === A && s.dirty === false && s.texts === 'A,mine' && s.asked === 0 && s.list === null && s.windows === 1, JSON.stringify(s));
    await cold.ask('works');
    s = await cold.until((t) => t.list !== null, 10000);
    check('the drawing of the time before is a draft, in the list of drafts', s.list === 'draft:無題 1', JSON.stringify(s));
    await cold.ask('esc');
    s = await cold.until((t) => t.list === null, 10000);
    check('Esc closes the list: a.konai stays', s.list === null && s.file === A && s.texts === 'A,mine', JSON.stringify(s));
    await cold.ask('close');
    if (!(await cold.within(30000))) cold.child.kill('SIGKILL');
    const next = start(P, []);
    check('started again with no drawing named', await next.ready(), next.err());
    s = await next.until((t) => t.list !== null, 15000);
    check('the start shows the list, with that draft', s.list === 'draft:無題 1' && s.file === null && s.texts === '' && s.asked === 0, JSON.stringify(s));
    await next.ask('pick', { n: 0 });
    s = await next.until((t) => t.texts === 'loose');
    check('chosen, that drawing is there, as it was left', s.file === null && s.dirty === true && s.texts === 'loose' && s.name === '● 無題 1' && s.list === null && s.asked === 0, JSON.stringify(s));
    await next.ask('close');
    if (!(await next.within(30000))) next.child.kill('SIGKILL');
  }

  console.log('--- two started in the same moment with one drawing (none running) ---');
  {
    const P2 = join(dir, 'profile 2');
    mkdirSync(P2);
    const twins = [start(P2, [A]), start(P2, [A])];
    const ends = await Promise.all(twins.map((t) => Promise.race([t.ready().then((yes) => (yes ? 'app' : 'gone')), t.ended.then(() => 'gone')])));
    check('one becomes the app, the other hands the drawing over and is gone', ends.filter((e) => e === 'app').length === 1, JSON.stringify(ends));
    const one = twins[ends.indexOf('app')];
    if (one) {
      s = await one.until((t) => t.file === A);
      await sleep(1000);
      s = await one.ask('state');
      check('a.konai is open once, saved, nothing asked', s.file === A && s.dirty === false && s.texts === 'A,mine' && s.asked === 0 && s.windows === 1, JSON.stringify(s));
      check('nothing went wrong in the page', s.problems.length === 0, s.problems.join(' | '));
      await one.ask('close');
      if (!(await one.within(30000))) one.child.kill('SIGKILL');
    }
  }

  console.log('--- three started in the same moment with no drawing (none running) ---');
  {
    const P9 = join(dir, 'profile 9');
    mkdirSync(P9);
    const trio = [start(P9, []), start(P9, []), start(P9, [])];
    const ends = await Promise.all(trio.map(async (t) => ((await t.ready()) ? 'app' : `gone ${(await t.ended).status}`)));
    check('one becomes the app; the two others ask it for a window and are gone, with status 0', ends.filter((e) => e === 'app').length === 1 && ends.filter((e) => e === 'gone 0').length === 2, JSON.stringify(ends));
    const one = trio[ends.indexOf('app')];
    if (one) {
      s = await one.until((t) => t.windows === 3, 20000);
      await sleep(1000);
      s = await one.ask('state');
      const others = [await one.ask('state', { w: 1 }), await one.ask('state', { w: 2 })];
      check('one app, one door over the data folder, three windows — one for each start —, a new drawing in each; nothing asked, nothing wrong in the pages', s.windows === 3 && s.made === 3 && doorsIn(P9) === 1 && s.asked === 0 && [s, ...others].every((t) => t.gone !== true && t.file === null && t.texts === '' && t.list === null && t.problems.length === 0), `${JSON.stringify([s, ...others])} doors: ${doorsIn(P9)}`);
      await closedAll(one, [2, 1, 0]);
    }
    for (const t of trio) if (t !== one && t.child.exitCode === null && t.child.signalCode === null) await closed(t);
  }

  console.log('--- two drawings named at a start with none running ---');
  {
    const P10 = join(dir, 'profile 10');
    mkdirSync(P10);
    const cold = start(P10, [A, B]);
    check('konai-draw a.konai b.konai becomes the app', await cold.ready(), cold.err());
    s = await cold.until((t) => t.file === A, 15000);
    const b = await cold.until((t) => t.file === B, 15000, 1);
    check('each is opened in a window of its own; nobody is asked or told anything', s.file === A && s.texts === 'A,mine' && b.file === B && b.texts === 'B' && b.asked === 0 && b.windows === 2 && b.made === 2 && !/BOX/.test(cold.out()), `${JSON.stringify(s)} ${JSON.stringify(b)} ${cold.out().slice(0, 300)}`);
    // (A conversation's files of the app that runs — as if a chat were under way: a start that only hands its drawing over takes nothing away. Looked at below.)
    mkdirSync(join(P10, 'chat'), { recursive: true });
    for (const name of ['mcp-1-1.json', 'prompt-1-1.txt']) writeFileSync(join(P10, 'chat', name), '{}');
    // One drawing handed over by four starts in the same moment, six times: one window each time, never two of one file.
    const twice = [];
    for (let i = 0; i < 6; i++) {
      const R = drawing(`r${i}.konai`, `R${i}`);
      const all = await Promise.all([0, 1, 2, 3].map(() => handsOver(P10, [R])));
      await cold.until((t) => t.windows >= 3 + i, 20000);
      await sleep(700);
      const t = await cold.ask('state');
      if (!all.every((h) => h.ok) || t.windows !== 3 + i || t.made !== 3 + i) twice.push(`r${i}: ${t.windows} windows, ${t.made} made, ${all.filter((h) => !h.ok).map((h) => h.detail).join(' ')}`);
    }
    check('one drawing handed over by four starts at once (six times over): one window for it each time', twice.length === 0, twice.join(' | '));
    check('the starts that handed their drawing over left the running app\'s conversation files alone', readdirSync(join(P10, 'chat')).sort().join() === 'mcp-1-1.json,prompt-1-1.txt', readdirSync(join(P10, 'chat')).join());
    await closedAll(cold, [7, 6, 5, 4, 3, 2, 1, 0]);
  }

  console.log('--- two drawings with a Mermaid diagram each, open at once ---');
  {
    const PM = join(dir, 'profile mermaid');
    mkdirSync(PM);
    // The same element in both (a file copied and changed): only the text differs, and one asks for a theme.
    const diagram = (name, code) => {
      const file = join(WORK, name);
      writeFileSync(file, JSON.stringify({ type: 'konai-draw', version: 2, elements: [{ id: 'm', type: 'mermaid', x: 300, y: 200, width: 400, height: 100, seed: 7, code, naturalWidth: 400, naturalHeight: 100 }], appState: { viewBackgroundColor: '#ffffff' } }));
      return realpathSync.native(file);
    };
    const M1 = diagram('m1.konai', 'flowchart LR\n  a[ONE] --> b[UN]'), M2 = diagram('m2.konai', '%%{init: {"theme":"forest"}}%%\nflowchart LR\n  a[TWO] --> b[DEUX]');
    const both = start(PM, [M1, M2]);
    check('konai-draw m1.konai m2.konai becomes the app', await both.ready(), both.err());
    await both.until((t) => t.file === M1, 15000);
    await both.until((t) => t.file === M2, 15000, 1);
    const drawn = async (w, words) => {
      let d = [];
      for (const end = Date.now() + 15000; Date.now() < end; await sleep(100)) { d = (await both.ask('diagrams', { w })).diagrams ?? []; if (d.length === 1 && d[0].words === words && d[0].dark > 100) break; }
      return { ok: d.length === 1 && d[0].words === words && d[0].dark > 100, detail: JSON.stringify(d) };
    };
    const one = await drawn(0, 'ONE,UN'), two = await drawn(1, 'TWO,DEUX');
    check('each window draws its own diagram', one.ok && two.ok, `${one.detail} ${two.detail}`);
    // One window changed: the other stays as it is.
    await both.ask('menu', { name: 'new', w: 1 });
    await both.until((t) => t.file === null, 15000, 1);
    const still = await drawn(0, 'ONE,UN'), w0 = await both.ask('state'), w1 = await both.ask('state', { w: 1 });
    check('a new drawing in one window: the other still draws its own; nothing changed, asked or wrong in either', still.ok && w0.file === M1 && w0.dirty === false && w0.asked === 0 && w0.windows === 2 && w0.problems.concat(w1.problems).every((p) => p.includes('willReadFrequently')), `${still.detail} ${JSON.stringify([w0, w1])}`);
    await closedAll(both, [1, 0]);
  }

  console.log('--- a drawing that is there and one that is not, named at a start with none running ---');
  {
    const P22 = join(dir, 'profile 22');
    mkdirSync(P22);
    const part = start(P22, [A, join(WORK, 'not there.konai')]);
    check('konai-draw a.konai <a file that is not there> becomes the app', await part.ready(), part.err());
    s = await part.until((t) => t.file === A && t.errors.length === 1, 15000);
    await sleep(700);
    s = await part.ask('state');
    check('one window, with a.konai — none for the file that is not there, of which the person is told (and the notice is not waited for)', s.file === A && s.windows === 1 && s.made === 1 && s.errors.length === 1 && s.errors[0].includes('not there.konai') && s.asked === 0, JSON.stringify(s));
    await closed(part);
    const none = start(P22, [join(WORK, 'not there.konai')]);
    check('konai-draw <a file that is not there> becomes the app', await none.ready(), none.err());
    s = await none.until((t) => t.errors.length === 1, 15000);
    check('one window, as a start with no drawing; the person is told', s.file === null && s.windows === 1 && s.made === 1 && s.errors.length === 1, JSON.stringify(s));
    await closedAll(none, [0]);
  }

  console.log('--- the app that holds the data folder is slow to open its door; konai-draw (no drawing) meanwhile ---');
  {
    const P11 = join(dir, 'profile 11');
    mkdirSync(P11);
    const slow = start(P11, [], ROOT, { KONAI_OPEN_DOOR_LATE: '4000' });
    check('the first has asked for the data folder', await slow.loaded(), slow.err());
    await sleep(500);
    const next = start(P11, []);
    const end = await next.within(90000);
    if (!end) next.child.kill('SIGKILL');
    check('the second waits for the first, and is gone with status 0 — it does not become an app beside it', !!end && end.status === 0 && !next.out().includes('READY'), JSON.stringify({ end, out: next.out().slice(0, 100), err: next.err().slice(-300) }));
    check('the first becomes the app', await slow.ready(), slow.err());
    s = await slow.until((t) => t.windows === 2, 20000);
    check('with one door over the data folder, and two windows — the second for the start that waited; nothing asked', s.windows === 2 && s.made === 2 && doorsIn(P11) === 1 && s.asked === 0 && s.file === null, `${JSON.stringify(s)} doors: ${doorsIn(P11)}`);
    await closedAll(slow, [1, 0]);
  }

  console.log('--- the app that holds the data folder is slow to open its door; konai-draw b.konai meanwhile ---');
  {
    // (Slower than a start waited for one before it became an app itself — 3 s: two apps then wrote one autosave.
    // And well within the time after which an app that holds the folder with no door is taken for one that has none.)
    const P3 = join(dir, 'profile 3');
    mkdirSync(P3);
    const slow = start(P3, [A], ROOT, { KONAI_OPEN_DOOR_LATE: '4000' });
    check('the first has asked for the data folder', await slow.loaded(), slow.err());
    await sleep(500);
    const next = start(P3, [B]);
    const end = await next.within(90000);
    if (!end) next.child.kill('SIGKILL');
    check('the second waits for the first, hands its drawing over and is gone — it does not become an app beside it', !!end && end.status === 0 && !next.out().includes('READY'), JSON.stringify({ end, out: next.out().slice(0, 100), err: next.err().slice(-300) }));
    check('the first becomes the app', await slow.ready(), slow.err());
    s = await slow.until((t) => t.file === A, 20000);
    const b = await slow.until((t) => t.file === B, 20000, 1);
    check('each drawing has its window, the app\'s own first; one door over the data folder; nothing asked', s.file === A && b.file === B && b.dirty === false && b.texts === 'B' && b.asked === 0 && b.windows === 2 && b.made === 2 && doorsIn(P3) === 1, `${JSON.stringify(s)} ${JSON.stringify(b)} doors: ${doorsIn(P3)}`);
    await closedAll(slow, [1, 0]);
  }

  console.log('--- the app that holds the data folder has no door (as one from before 0.9.6); then it is killed ---');
  {
    const P4 = join(dir, 'profile 4');
    mkdirSync(P4);
    const deaf = start(P4, [], ROOT, { KONAI_OPEN_DOOR_LATE: '3600000' });
    check('an app with no door (as one from before there were doors)', await deaf.ready(), deaf.err());
    await deaf.ask('draw', { word: 'kept' });
    const from = Date.now();
    // (Two starts at once, one with a drawing and one with none: neither becomes an app.)
    const refused = start(P4, [A]), idle = start(P4, []);
    const end = await refused.within(150000);
    if (!end) refused.child.kill('SIGKILL');
    const idled = await comesToNothing(idle);
    check('konai-draw with no drawing ends with a failure too — it does not become a second app', idled.failed, idled.detail);
    check('it says why on standard error, and tells the person in a window to use the konai-draw that is open', /cannot be brought to the front/.test(idle.said()) && /BOX .*konai-draw はすでに開いています.*0\.9\.6 以前.*閉じてから/.test(idle.out()), idled.detail);
    check('konai-draw a.konai ends with a failure, the drawing not opened — it does not become an app beside it', !!end && end.status === 1 && !refused.out().includes('READY'), JSON.stringify({ end, ms: Date.now() - from, out: refused.out().slice(0, 100), err: refused.err().slice(-300) }));
    check('it gives up once it is plain that the app has no door — it does not wait the 30 s an app that does not answer is given', /did not take the drawing: it has no door/.test(refused.said()) && !/in 30 s/.test(refused.said()), `${Date.now() - from} ms: ${refused.err().slice(-300)}`);
    check('the reason is on standard error with the drawing\'s name, and the person is told in a window', refused.said().includes('a.konai') && /BOX .*図を開けませんでした.*0\.9\.5.*閉じてから.*a\.konai/.test(refused.out()), `${refused.out().slice(0, 300)} | ${refused.err().slice(-300)}`);
    s = await deaf.ask('state');
    check('the app that runs is as it was', s.file === null && s.dirty === true && s.texts === 'kept' && s.asked === 0, JSON.stringify(s));
    // Killed: its mark of holding the data folder is left where marks are files. It holds nobody up.
    deaf.child.kill('SIGKILL');
    await deaf.ended;
    const after = start(P4, [A]);
    check('after the app was killed, konai-draw a.konai becomes the app', await after.ready(), after.err());
    s = await after.until((t) => t.file === A, 15000);
    check('a.konai is opened, nothing asked', s.file === A && s.asked === 0 && s.list === null, JSON.stringify(s));
    await after.ask('works');
    s = await after.until((t) => t.list !== null, 10000);
    check('the drawing of the app that was killed is a draft, in the list of drafts', s.list === 'draft:無題 1', JSON.stringify(s));
    await after.ask('pick', { n: 0 });
    s = await after.until((t) => t.texts === 'kept', 10000);
    check('chosen, it is there (a.konai had nothing unsaved: nothing is asked)', s.file === null && s.texts === 'kept' && s.dirty === true && s.asked === 0, JSON.stringify(s));
    await closed(after);
  }

  console.log('--- the app that holds the data folder has a door and never answers (it hangs); then it is killed while a start waits ---');
  {
    const P7 = join(dir, 'profile 7');
    mkdirSync(P7);
    const hung = start(P7, [], ROOT, { KONAI_OPEN_DOOR_SILENT: '1' });
    check('an app that lets every knock in and never answers', await hung.ready(), hung.err());
    await hung.ask('draw', { word: 'kept' });
    const from = Date.now();
    const refused = start(P7, [A]), idle = start(P7, []);
    // (The app's own wait is 30 s; the script that runs it would end with status 3, and no reason, were there neither an end nor a window in two minutes.)
    const end = await refused.within(150000);
    if (!end) refused.child.kill('SIGKILL');
    const idled = await comesToNothing(idle);
    check('konai-draw with no drawing ends with a failure too — it does not become a second app', idled.failed, idled.detail);
    check('it says why on standard error (no answer in 30 s), and tells the person in a window', /did not answer in 30 s/.test(idle.said()) && /BOX .*konai-draw はすでに開いています.*30 秒.*閉じてから/.test(idle.out()), idled.detail);
    check('konai-draw a.konai ends with a failure, the drawing not opened — it does not become an app beside it', !!end && end.status === 1 && !refused.out().includes('READY'), JSON.stringify({ end, ms: Date.now() - from, out: refused.out().slice(0, 100), err: refused.err().slice(-300) }));
    check('the reason is on standard error with the drawing\'s name: not taken in 30 s', /did not take the drawing in 30 s/.test(refused.said()) && refused.said().includes('a.konai'), refused.err().slice(-300));
    check('the person is told in a window', /BOX .*図を開けませんでした.*30 秒.*閉じてから.*a\.konai/.test(refused.out()), refused.out().slice(0, 300));
    s = await hung.ask('state');
    check('the app that runs is as it was', s.file === null && s.dirty === true && s.texts === 'kept' && s.windows === 1, JSON.stringify(s));

    // A start that waits, and the app it waits for goes away: the folder is the start's, and it becomes the app.
    const knocks = s.knocks;
    const waiter = start(P7, [A]);
    s = await hung.until((t) => t.knocks > knocks, 60000);
    check('konai-draw a.konai again: it has knocked, and waits (no app, no end)', s.knocks > knocks && !waiter.out().includes('READY') && waiter.child.exitCode === null && waiter.child.signalCode === null, JSON.stringify({ knocks: s.knocks, out: waiter.out().slice(0, 100), err: waiter.err().slice(-300) }));
    hung.child.kill('SIGKILL');
    await hung.ended;
    check('the app it waited for is killed: the start that waited becomes the app', await waiter.ready(), `${waiter.out().slice(0, 200)} | ${waiter.err()}`);
    s = await waiter.until((t) => t.file === A, 20000);
    check('with one window and one door over the data folder; the drawing it was given is opened, nothing asked (the drawing of the app that was killed is a draft, kept)', s.windows === 1 && doorsIn(P7) === 1 && s.file === A && s.asked === 0, `${JSON.stringify(s)} doors: ${doorsIn(P7)}`);
    await waiter.ask('works');
    s = await waiter.until((t) => t.list !== null, 10000);
    check('… which is in the list of drafts', s.list === 'draft:無題 1', JSON.stringify(s));
    await waiter.ask('esc');
    await waiter.until((t) => t.list === null, 10000);
    await closed(waiter);
  }

  console.log('--- the app is slow to get its window; konai-draw a.konai and b.konai meanwhile ---');
  {
    // (The app answers at its door from the moment it is the app: what it is given before it has a window is kept, and opened once the page is there.)
    const P8 = join(dir, 'profile 8');
    mkdirSync(P8);
    const held = start(P8, [], ROOT, { KONAI_OPEN_WINDOW_HELD: '1' });
    check('an app whose script has run and which has no window yet', await held.loaded() && !held.out().includes('READY'), held.err());
    const one = await handsOver(P8, [A]);
    const two = await handsOver(P8, [B]);
    check('both starts hand their drawing over and are gone, while the app still has no window', one.ok && two.ok && !held.out().includes('READY'), `${one.detail} ${two.detail}`);
    writeFileSync(join(held.control, 'go'), '');
    check('the app gets its window', await held.ready(), held.err());
    s = await held.until((t) => t.file === A, 20000);
    const b = await held.until((t) => t.file === B, 20000, 1);
    check('each drawing has its window, in their order — and there is no window without one; nothing asked', s.file === A && b.file === B && b.dirty === false && b.texts === 'B' && b.asked === 0 && b.windows === 2 && b.made === 2 && b.errors.length === 0, `${JSON.stringify(s)} ${JSON.stringify(b)}`);
    check('nothing went wrong in the pages', s.problems.length === 0 && b.problems.length === 0, [...s.problems, ...b.problems].join(' | '));
    await closedAll(held, [1, 0]);
  }

  console.log('--- the app has no window yet; konai-draw (no drawing) meanwhile: it waits for the window ---');
  {
    // (Told "it is shown" before there is a window, the start would be gone with nothing on the screen — and with
    // nothing ever, should the app not get as far as its window.)
    const P13 = join(dir, 'profile 13');
    mkdirSync(P13);
    const held = start(P13, [], ROOT, { KONAI_OPEN_WINDOW_HELD: '1' });
    check('an app whose script has run and which has no window yet', await held.loaded() && !held.out().includes('READY'), held.err());
    const idle = start(P13, []);
    check('the start has knocked at its door', await held.says('KNOCK'), `${held.out().slice(0, 200)} | ${idle.err()}`);
    writeFileSync(join(held.control, 'go'), '');
    check('the app gets its window', await held.ready(), held.err());
    const end = await idle.within(60000);
    if (!end) idle.child.kill('SIGKILL');
    check('the start is gone with status 0, and does not become an app', !!end && end.status === 0 && !idle.out().includes('READY'), JSON.stringify({ end, out: idle.out().slice(0, 100), err: idle.err().slice(-300) }));
    s = await held.until((t) => t.windows === 2, 15000);
    check('the start that asked before got its window once the app could make one: two windows, one door', s.windows === 2 && s.made === 2 && s.asked === 0 && doorsIn(P13) === 1, `${JSON.stringify(s)} doors: ${doorsIn(P13)}`);
    await closedAll(held, [1, 0]);
  }

  console.log('--- the app is killed before it has a window; konai-draw (no drawing) was started meanwhile ---');
  {
    const P14 = join(dir, 'profile 14');
    mkdirSync(P14);
    const held = start(P14, [], ROOT, { KONAI_OPEN_WINDOW_HELD: '1' });
    check('an app whose script has run and which has no window yet', await held.loaded() && !held.out().includes('READY'), held.err());
    const idle = start(P14, []);
    check('the start has knocked at its door', await held.says('KNOCK'), `${held.out().slice(0, 200)} | ${idle.err()}`);
    // (Were the start answered before there is a window, it would be by now, or in a moment: waited for, so that
    // what is checked below is that answer, and not who was faster.)
    await held.says('ANSWERED', 0, 2000);
    held.child.kill('SIGKILL');
    await held.ended;
    check('the start was not told that a window is shown: with the app gone, it becomes the app itself', await idle.ready(), `${idle.out().slice(0, 200)} | ${idle.err()}`);
    s = await idle.ask('state');
    check('with one window and one door over the data folder', s.windows === 1 && doorsIn(P14) === 1 && s.file === null, `${JSON.stringify(s)} doors: ${doorsIn(P14)}`);
    await closed(idle);
  }

  console.log('--- the window of the app is being closed; konai-draw (no drawing) meanwhile ---');
  {
    const P12 = join(dir, 'profile 12');
    mkdirSync(P12);
    const closing = start(P12, [], ROOT, { KONAI_OPEN_CLOSE_HELD: '1' });
    check('an app', await closing.ready(), closing.err());
    await closing.ask('draw', { word: 'kept' });
    await closing.until((t) => t.dirty === true);
    await closing.ask('close');
    check('its window is being closed: the page has saved, the window is not gone yet', await closing.says('CLOSING') && closing.child.exitCode === null, closing.out().slice(-200));
    const next = start(P12, []);
    // (Answered — "not shown" — the start knocks again and again until the app is gone: the first answer is waited for.)
    check('a start knocks at its door meanwhile, and is answered', await closing.says('ANSWERED'), `${closing.out().slice(-200)} | ${next.err()}`);
    writeFileSync(join(closing.control, 'go'), '');
    const end = await closing.within(30000);
    if (!end) closing.child.kill('SIGKILL');
    check('the app ends once its window is closed', !!end, closing.err());
    check('the start was not told that the window came to the front (it is going away): it waited for the app to be gone, and is the app now', await next.ready(), `${next.out().slice(0, 200)} | ${next.err()}`);
    s = await next.until((t) => t.list !== null, 15000);
    check('it shows the list, with the drawing of the app that was closed; one window, one door over the data folder', s.list === 'draft:無題 1' && s.windows === 1 && doorsIn(P12) === 1, `${JSON.stringify(s)} doors: ${doorsIn(P12)}`);
    await next.ask('pick', { n: 0 });
    s = await next.until((t) => t.texts === 'kept', 15000);
    check('chosen, that drawing is there', s.file === null && s.texts === 'kept' && s.list === null, JSON.stringify(s));
    await closed(next);
  }

  if (process.platform !== 'win32') {
    console.log('--- the app that holds the data folder has no door, and has held the folder for a minute; konai-draw a.konai ---');
    // (Where the mark is a file, it has a time: an app that has held the folder for longer than a door takes to
    // open will not open one — the start does not look on for 10 s of its own. Windows: the mark is a pipe, with no time.)
    const P15 = join(dir, 'profile 15');
    mkdirSync(P15);
    const deaf = start(P15, [], ROOT, { KONAI_OPEN_DOOR_LATE: '3600000' });
    check('an app with no door', await deaf.ready(), deaf.err());
    // Its mark lies in the data folder, or (the folder's path too long for a socket) beside the temporary files.
    const mark = [P15, join(tmpdir(), `konai-${createHash('sha256').update(resolve(P15)).digest('hex').slice(0, 12)}`)].map((d) => join(d, 'instance.first')).find((f) => existsSync(f));
    check('its mark is found', !!mark, readdirSync(P15).join(' '));
    if (mark) {
      const at = Date.now() / 1000 - 60;
      utimesSync(mark, at, at);
      const asked = deaf.count('CLAIMED');
      const refused = start(P15, [A]);
      const got = await comesToNothing(refused);
      check('konai-draw a.konai ends with a failure: the app has no door for a drawing', got.failed && /did not take the drawing: it has no door/.test(refused.said()), got.detail);
      // (Counted, not timed: the start asks at the mark once when it starts, and once more before it gives up. One
      // that looked on for 10 s of its own would have asked every fraction of a second.)
      check('it gave up at once — it asked at the app\'s mark twice, and did not look on any longer', deaf.count('CLAIMED') - asked === 2, `asked ${deaf.count('CLAIMED') - asked} times`);
    }
    deaf.child.kill('SIGKILL');
    await deaf.ended;
  }

  console.log('--- the drawing asked for has changes of the time before that were not saved ---');
  {
    // (No app runs: nobody is asked at a door. That it is the drawing open is seen by the page alone.)
    const P5 = join(dir, 'profile 5');
    mkdirSync(P5);
    const one = start(P5, [D]);
    check('konai-draw d.konai', await one.ready(), one.err());
    s = await one.until((t) => t.file === D);
    await one.ask('draw', { word: 'mine' });
    s = await one.until((t) => t.dirty === true);
    // (Ended by the system: a person who closes the window is asked — the next part.)
    await ended(one);
    const again = start(P5, [D]);
    check('ended with a change not saved, and started again as konai-draw d.konai', await again.ready(), again.err());
    s = await again.until((t) => t.file === D);
    await sleep(1500);
    s = await again.ask('state');
    check('it is opened with them — as it was left: the unsaved change is there, nothing was asked, no list is shown — and that is said', s.file === D && s.dirty === true && s.texts === 'D,mine' && s.asked === 0 && s.list === null && wordsIn(D) === 'D' && s.bar === '前回、保存されなかった変更を戻しました [保存済みの中身に戻す] [閉じる]', JSON.stringify(s));
    await ended(again);
    // Started with no drawing: the file's changes are in the list — and come with the file when chosen.
    const bare = start(P5, []);
    check('started with no drawing', await bare.ready(), bare.err());
    s = await bare.until((t) => t.list !== null, 15000);
    check('the list has the file, under its name', s.list === 'file:d.konai' && s.file === null, JSON.stringify(s));
    await bare.ask('pick', { n: 0 });
    s = await bare.until((t) => t.file === D, 15000);
    check('chosen, the drawing comes with its file and the unsaved change', s.file === D && s.dirty === true && s.texts === 'D,mine' && s.asked === 0 && wordsIn(D) === 'D', JSON.stringify(s));
    await ended(bare);
    // The file is changed by another program meanwhile: asked for, it is opened as it is now — the changes that
    // were not saved are a draft from then on, in the list, and a bar that stays says so (nothing is written over).
    drawing('d.konai', 'D2');
    const later = start(P5, [D]);
    check('d.konai is changed outside; started again as konai-draw d.konai', await later.ready(), later.err());
    s = await later.until((t) => t.file === D, 15000);
    await sleep(1000);
    s = await later.ask('state');
    check('the file is opened as it is now, saved; the person is told that changes of the time before are left', s.file === D && s.dirty === false && s.texts === 'D2' && s.asked === 0 && s.list === null && wordsIn(D) === 'D2' && s.bar === 'd.konai は、閉じている間に変わっていました。前回保存されなかった変更は、下書き「d（保存されなかった変更）」に残しました [その下書きを開く] [閉じる]', JSON.stringify(s));
    await later.ask('works');
    s = await later.until((t) => t.list !== null, 10000);
    check('they are in the list, as a draft', s.list === 'draft:d（保存されなかった変更）', JSON.stringify(s));
    await later.ask('pick', { n: 0 });
    s = await later.until((t) => t.texts === 'D,mine', 15000);
    check('chosen, they come as a draft — a drawing with no file, named after the file; no bar (the name says it); the file is as the other program left it', s.file === null && s.dirty === true && s.texts === 'D,mine' && s.name === '● d（保存されなかった変更）' && s.bar === '' && wordsIn(D) === 'D2', JSON.stringify(s));
    await closed(later);
  }

  console.log('--- the person is asked about unsaved changes at closing; konai-draw, konai-draw b.konai meanwhile: windows of their own ---');
  {
    const P20 = join(dir, 'profile 20');
    mkdirSync(P20);
    const E = drawing('e.konai', 'E'), H = drawing('h.konai', 'H');
    const one = start(P20, [E]);
    check('konai-draw e.konai', await one.ready(), one.err());
    s = await one.until((t) => t.file === E);
    await one.ask('draw', { word: 'mine' });
    s = await one.until((t) => t.dirty === true);
    await one.ask('hold');
    await one.ask('close');
    s = await one.until((t) => t.asked === 1, 15000);
    check('the window is closed with a change not saved: the person is asked', s.asked === 1 && /BOX .*保存していない変更があります/.test(one.out()), one.out().slice(-200));
    const fronts = s.fronts;
    const shown = await handsOver(P20, []);
    s = await one.until((t) => t.windows === 2, 15000);
    let w1 = await one.until((t) => !t.gone, 15000, 1);
    check('konai-draw (no drawing) meanwhile: a new window, at once; the question stays where it is', shown.ok && s.windows === 2 && w1.gone !== true && w1.file === null && w1.list === null && s.asked === 1 && s.fronts === fronts, `${shown.detail} ${JSON.stringify(s)} ${JSON.stringify(w1)}`);
    await one.ask('close');
    await sleep(1500);
    s = await one.ask('state');
    check('the window closed once more while the question is there: it stays, with the question (not asked twice)', one.child.exitCode === null && s.asked === 1 && s.texts === 'E,mine' && s.dirty === true && s.windows === 2, JSON.stringify(s));
    const other = await handsOver(P20, [H]);
    let w2 = await one.until((t) => t.file === H, 15000, 2);
    check('konai-draw h.konai meanwhile: not kept waiting — handed over, and open in a window of its own', other.ok && w2.file === H && w2.texts === 'H' && w2.windows === 3 && w2.asked === 1, `${other.detail} ${JSON.stringify(w2)}`);
    await one.ask('release', { n: 2 });
    await sleep(1000);
    s = await one.ask('state');
    check('"cancel": the window stays, the drawing as it was', s.gone !== true && s.file === E && s.dirty === true && s.texts === 'E,mine' && s.windows === 3 && wordsIn(E) === 'E', JSON.stringify(s));
    // "Do not save": that window closes, and no other; the app stays.
    await one.ask('answer', { n: 1 });
    await one.ask('close');
    s = await one.until((t) => t.windows === 2, 15000, 2);
    check('closed again, "do not save": that window closes — the app stays, with the two others; the file is as it was saved', s.windows === 2 && one.child.exitCode === null && s.asked === 2 && wordsIn(E) === 'E', JSON.stringify(s));
    await one.ask('open', { path: E, w: 2 });
    s = await one.until((t) => t.file === E, 15000, 2);
    check('e.konai, opened in another window, is as it was saved: the changes were given up (no bar)', s.texts === 'E' && s.dirty === false && s.bar === '', JSON.stringify(s));
    // A drawing is open in one window.
    const front2 = s.fronts;
    await one.ask('open', { path: E, w: 1 });
    s = await one.until((t) => t.fronts > front2, 10000, 2);
    await sleep(500);
    w1 = await one.ask('state', { w: 1 });
    check('開く of e.konai in the other window: the window that has it comes to the front; the one that asked stays as it is', s.fronts > front2 && w1.file === null && w1.texts === '' && w1.windows === 2 && w1.asked === 2 && w1.errors.length === 0, `${JSON.stringify(s)} ${JSON.stringify(w1)}`);
    await one.ask('draw', { word: 'loose', w: 1 });
    await one.until((t) => t.dirty === true, 10000, 1);
    await one.ask('save-as', { path: E, w: 1 });
    w1 = await one.until((t) => t.asked === 3, 10000, 1);
    await sleep(500);
    w1 = await one.ask('state', { w: 1 });
    check('名前を付けて保存 onto e.konai there: not written — the person is told that it is open in another window', w1.asked === 3 && /BOX .*e\.konai」は、別のウィンドウで開いています/.test(one.out()) && w1.file === null && w1.dirty === true && w1.texts === 'loose' && wordsIn(E) === 'E', `${JSON.stringify(w1)} ${one.out().split('\n').filter((l) => l.startsWith('BOX')).slice(-1)}`);
    // A window with a draft closes unasked: the draft is kept, and is in the list of the window that is left.
    await one.ask('close', { w: 1 });
    w2 = await one.until((t) => t.windows === 1, 15000, 2);
    check('the window with the draft is closed: nobody is asked, the app stays', w2.windows === 1 && w2.asked === 3 && one.child.exitCode === null, JSON.stringify(w2));
    await one.ask('works', { w: 2 });
    w2 = await one.until((t) => t.list !== null, 10000, 2);
    check('its drawing is a draft, in the list of the window that is left', /^draft:無題 \d+$/.test(w2.list ?? ''), JSON.stringify(w2));
    await one.ask('esc', { w: 2 });
    await one.until((t) => t.list === null, 10000, 2);
    await one.ask('close', { w: 2 });
    const end = await one.within(30000);
    if (!end) one.child.kill('SIGKILL');
    check('the last window is closed: the app ends', !!end, one.err());
  }

  console.log('--- the list of drafts is shown (a start with no drawing); konai-draw again, konai-draw <file> meanwhile ---');
  {
    const P16 = join(dir, 'profile 16');
    mkdirSync(P16);
    const K = drawing('k.konai', 'K');
    const one = start(P16, []);
    check('a first start: no list (there is nothing to go on with)', await one.ready() && (await one.ask('state')).list === null, one.err());
    await one.ask('draw', { word: 'draft' });
    await one.until((t) => t.dirty === true);
    await closed(one);
    const app2 = start(P16, []);
    check('something is drawn, the app closed and started again', await app2.ready(), app2.err());
    s = await app2.until((t) => t.list !== null, 15000);
    check('the start shows the list', s.list === 'draft:無題 1' && s.file === null && s.texts === '', JSON.stringify(s));
    // konai-draw again, with no drawing: a new window, which shows the list too. The first stays as it is.
    let before = s;
    const idle = await handsOver(P16, []);
    check('konai-draw again, with no drawing: gone by itself, with status 0', idle.ok, idle.detail);
    let w1 = await app2.until((t) => t.list !== null, 15000, 1);
    s = await app2.ask('state');
    check('a new window, with the list to choose from; the first window is as it was — its list there, nothing chosen, nothing asked', w1.list === 'draft:無題 1' && w1.file === null && s.windows === 2 && s.fronts === before.fronts && s.list === 'draft:無題 1' && s.file === null && s.texts === '' && s.asked === 0, `${JSON.stringify(w1)} ${JSON.stringify(s)}`);
    // A file that is not there: the person is told; no window for it.
    const missing = await handsOver(P16, [join(WORK, 'not there.konai')]);
    check('konai-draw <a file that is not there>: handed over', missing.ok, missing.detail);
    s = await app2.until((t) => t.errors.length === 1, 10000);
    await sleep(500);
    s = await app2.ask('state');
    check('the person is told that it could not be opened; no window is made, the lists are still there to choose from', s.errors.length === 1 && s.list === 'draft:無題 1' && s.file === null && s.windows === 2 && s.made === 2, JSON.stringify(s));
    // A drawing: a window of its own. The lists stay.
    const given = await handsOver(P16, [K]);
    check('konai-draw k.konai: handed over', given.ok, given.detail);
    let w2 = await app2.until((t) => t.file === K, 15000, 2);
    s = await app2.ask('state');
    check('k.konai is opened in a window of its own; the list of the first window stays; nothing asked', w2.file === K && w2.dirty === false && w2.texts === 'K' && w2.list === null && w2.windows === 3 && s.list === 'draft:無題 1' && s.asked === 0, `${JSON.stringify(w2)} ${JSON.stringify(s)}`);
    // The draft is chosen in the first window — and then in the second, whose list is from before: a drawing is open in one window.
    await app2.ask('pick', { n: 0 });
    s = await app2.until((t) => t.texts === 'draft', 15000);
    check('the draft is chosen in the first window: it is there', s.file === null && s.texts === 'draft' && s.list === null && s.name === '● 無題 1', JSON.stringify(s));
    let f0 = s.fronts;
    await app2.ask('pick', { n: 0, w: 1 });
    s = await app2.until((t) => t.fronts > f0, 10000);
    w1 = await app2.until((t) => t.list === 'draft:無題 1(open)', 10000, 1);
    check('the same draft chosen in the second window: the window that has it comes to the front; the second keeps its list, the draft now marked as open', s.fronts > f0 && s.texts === 'draft' && w1.list === 'draft:無題 1(open)' && w1.file === null && w1.texts === '', `${JSON.stringify(s)} ${JSON.stringify(w1)}`);
    f0 = s.fronts;
    await app2.ask('pick', { n: 0, w: 1 });
    s = await app2.until((t) => t.fronts > f0, 10000);
    w1 = await app2.until((t) => t.list === null, 10000, 1);
    check('pressed again, marked as open: its window comes to the front once more; the list closes over a new drawing', s.fronts > f0 && w1.list === null && w1.file === null && w1.texts === '' && w1.asked === 0, `${JSON.stringify(s)} ${JSON.stringify(w1)}`);
    // Each window is asked about its own unsaved changes as it closes.
    await app2.ask('draw', { word: 'mine', w: 2 });
    await app2.until((t) => t.dirty === true, 10000, 2);
    await app2.ask('answer', { n: 2 });
    await app2.ask('close', { w: 2 });
    w2 = await app2.until((t) => t.asked === 1, 15000, 2);
    await sleep(500);
    w2 = await app2.ask('state', { w: 2 });
    check('the window of k.konai, changed, is closed: the person is asked; cancelled, it stays — no other window is asked or closed', w2.gone !== true && w2.asked === 1 && w2.dirty === true && w2.texts === 'K,mine' && w2.windows === 3 && wordsIn(K) === 'K', JSON.stringify(w2));
    await app2.ask('answer', { n: 0 });
    await app2.ask('close', { w: 2 });
    s = await app2.until((t) => t.windows === 2, 15000);
    check('closed again, "save": the changes are saved and that window closes; the app stays with the two others', s.windows === 2 && s.asked === 2 && wordsIn(K) === 'K,mine' && app2.child.exitCode === null && s.texts === 'draft', JSON.stringify(s));
    // (The second window: a new drawing nobody drew in. The first: the draft — closed unasked, and kept.)
    await closedAll(app2, [1, 0]);
    const next = start(P16, []);
    check('started again', await next.ready(), next.err());
    s = await next.until((t) => t.list !== null, 15000);
    check('the list has the draft, and nothing else (the new drawing nobody drew in was not kept)', s.list === 'draft:無題 1', JSON.stringify(s));
    await closed(next);
  }

  console.log('--- 終了 with several windows: all are asked, and none closes when one says "cancel" ---');
  {
    const P21 = join(dir, 'profile 21');
    mkdirSync(P21);
    const F = drawing('f.konai', 'F'), G = drawing('g.konai', 'G');
    const three = start(P21, [F, G]);
    check('konai-draw f.konai g.konai', await three.ready(), three.err());
    let f = await three.until((t) => t.file === F, 15000), g = await three.until((t) => t.file === G, 15000, 1);
    await three.ask('new-window');
    let n = await three.until((t) => !t.gone, 15000, 2);
    check('ファイル → 新しいウィンドウ: a third window, with a new drawing; the two others as they were', n.gone !== true && n.windows === 3 && n.file === null && n.texts === '' && n.list === null && f.file === F && g.file === G, JSON.stringify(n));
    await three.ask('draw', { word: 'f2' });
    await three.ask('draw', { word: 'g2', w: 1 });
    await three.until((t) => t.dirty === true, 10000);
    await three.until((t) => t.dirty === true, 10000, 1);
    // The first says "do not save", the second "cancel".
    await three.ask('answers', { list: [1, 2] });
    await three.ask('quit');
    f = await three.until((t) => t.asked === 2, 15000);
    await sleep(1500);
    f = await three.ask('state');
    g = await three.ask('state', { w: 1 });
    n = await three.ask('state', { w: 2 });
    check('終了: the windows with unsaved changes are asked in turn; the second said "cancel" — no window closes, and the app stays', three.child.exitCode === null && f.asked === 2 && f.windows === 3 && [f, g, n].every((t) => t.gone !== true) && f.dirty === true && f.texts === 'F,f2' && g.dirty === true && g.texts === 'G,g2' && wordsIn(F) === 'F' && wordsIn(G) === 'G', `${JSON.stringify(f)} ${JSON.stringify(g)}`);
    f = await three.until((t) => t.work !== null, 10000);
    check('… and the changes of the window that said "do not save" are kept by the app again', f.work !== null && f.dirty === true, JSON.stringify(f));
    // The first says "cancel": the second is not asked.
    await three.ask('answers', { list: [2] });
    await three.ask('quit');
    f = await three.until((t) => t.asked === 3, 15000);
    await sleep(1000);
    f = await three.ask('state');
    check('終了 again, "cancel" in the first: the others are not asked; the app stays', three.child.exitCode === null && f.asked === 3 && f.windows === 3 && f.dirty === true, JSON.stringify(f));
    check('each question says which drawing it is about', three.out().includes('「f.konai」に、保存していない変更があります') && three.out().includes('「g.konai」に、保存していない変更があります'), three.out().split('\n').filter((l) => l.startsWith('BOX')).join(' '));
    // "Save" in the first; while the second's question is on the screen, the first is drawn in. Then "do not save"
    // in the second: the first is asked again (not closed with a change nobody was asked about) — "cancel": all stay.
    await three.ask('answers', { list: [0, 'hold', 2] });
    await three.ask('quit');
    f = await three.until((t) => t.asked === 5 && t.dirty === false, 15000);
    check('終了, "save" in the first: saved; the second\'s question is on the screen', f.asked === 5 && f.dirty === false && wordsIn(F) === 'F,f2', JSON.stringify(f));
    await three.ask('draw', { word: 'f3' });
    await three.until((t) => t.dirty === true, 10000);
    await three.ask('release', { n: 1 });
    f = await three.until((t) => t.asked === 6, 15000);
    await sleep(1500);
    f = await three.ask('state');
    g = await three.until((t) => t.work !== null, 10000, 1);
    check('drawn in meanwhile, the first window is asked again; "cancel" — no window closes, nothing more is saved, and what the second gave up is kept again', three.child.exitCode === null && f.asked === 6 && f.windows === 3 && f.dirty === true && f.texts === 'F,f2,f3' && wordsIn(F) === 'F,f2' && g.dirty === true && g.texts === 'G,g2' && g.work !== null && wordsIn(G) === 'G', `${JSON.stringify(f)} ${JSON.stringify(g)}`);
    // "Save" in the first, "do not save" in the second: all close.
    await three.ask('answers', { list: [0, 1] });
    await three.ask('quit');
    const end = await three.within(30000);
    if (!end) three.child.kill('SIGKILL');
    check('終了 once more, "save" and "do not save": every window closes, and the app ends', !!end && end.status === 0, `${JSON.stringify(end)} ${three.err()}`);
    check('f.konai has its changes, g.konai is as it was saved', wordsIn(F) === 'F,f2,f3' && wordsIn(G) === 'G', `${wordsIn(F)} / ${wordsIn(G)}`);
    const after = start(P21, []);
    check('started again', await after.ready(), after.err());
    await sleep(500);
    s = await after.ask('state');
    check('nothing is left to choose from: no list (the changes were saved, or given up)', s.list === null && s.file === null && s.texts === '', JSON.stringify(s));
    await closed(after);
  }

  console.log('--- 開く of one file in two windows at the same moment; of a file that is no drawing in one window, then in the other ---');
  {
    const P23 = join(dir, 'profile 23');
    mkdirSync(P23);
    const two = start(P23, []);
    check('konai-draw, and a second window', await two.ready() && (await two.ask('new-window')).ok === true && (await two.until((t) => !t.gone, 15000, 1)).windows === 2, two.err());
    // Picked in both windows at once, eight files one after another: the file is the window's that picked it first, from the moment it is picked.
    const both = [];
    for (let i = 0; i < 8; i++) {
      const M = drawing(`m${i}.konai`, `M${i}`);
      await Promise.all([two.ask('open', { path: M, w: 0 }), two.ask('open', { path: M, w: 1 })]);
      let w0 = await two.ask('state'), w1 = await two.ask('state', { w: 1 });
      for (const end = Date.now() + 15000; w0.file !== M && w1.file !== M && Date.now() < end;) { await sleep(100); w0 = await two.ask('state'); w1 = await two.ask('state', { w: 1 }); }
      await sleep(500);
      w0 = await two.ask('state'); w1 = await two.ask('state', { w: 1 });
      if ((w0.file === M) === (w1.file === M)) both.push(`m${i}: ${w0.file} / ${w1.file}`);
    }
    check('one file picked in 開く of two windows at once (eight times over): open in one of them each time, never in both', both.length === 0, both.join(' | '));
    // A file that is no drawing: the window that picked it is told, and has it not. The other window picks it right after — and is told the same, at once (the file is not held for the first).
    const X = join(WORK, 'no drawing.konai');
    writeFileSync(X, 'no drawing');
    await two.ask('open', { path: X, w: 0 });
    let w0 = await two.until((t) => t.toast.includes('開けませんでした'), 10000);
    const fronts0 = w0.fronts;
    await two.ask('open', { path: X, w: 1 });
    const w1 = await two.until((t) => t.toast.includes('開けませんでした'), 10000, 1);
    w0 = await two.ask('state');
    check('a file that could not be opened in one window is not held for it: picked in the other right after, that one is told so too, and the first is not brought to the front', w0.toast.includes('開けませんでした') && w1.toast.includes('開けませんでした') && w0.fronts === fronts0 && w0.file !== X && w1.file !== X, `${JSON.stringify(w0)} ${JSON.stringify(w1)}`);
    await closedAll(two, [1, 0]);
  }

  console.log('--- the app that runs is konai-draw 0.9.6 (it answers at its door, and knows no way to the front); konai-draw with no drawing ---');
  {
    const P6 = join(dir, 'profile 6');
    mkdirSync(P6);
    const old = start(P6, [], ROOT, { KONAI_OPEN_DOOR_OLD: '1' });
    check('an app whose door answers as 0.9.6 did', await old.ready(), old.err());
    await old.ask('draw', { word: 'kept' });
    const before = await old.until((t) => t.dirty === true);
    const idle = start(P6, []);
    const idled = await comesToNothing(idle);
    check('konai-draw with no drawing ends with a failure — it does not become a second app beside it', idled.failed, idled.detail);
    check('at once, on its answer: not after the 30 s an app that does not answer is given', /cannot be brought to the front/.test(idle.said()) && !/in 30 s/.test(idle.said()) && /BOX .*konai-draw はすでに開いています.*0\.9\.6 以前/.test(idle.out()), idled.detail);
    s = await old.ask('state');
    check('the app that runs was asked, and is as it was', s.knocks > before.knocks && s.file === null && s.dirty === true && s.texts === 'kept' && s.asked === 0 && s.fronts === before.fronts && s.windows === 1, JSON.stringify(s));
    await closed(old);
  }
} catch (err) {
  console.log(`FAIL the check itself failed — ${err.stack ?? err}`);
  failed = true;
} finally {
  for (const child of apps) child.kill('SIGKILL');
}
// What may hold the folder a moment more (the app's own helpers) is waited for: one that cannot be removed is said, and fails nothing.
try { rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); } catch (err) { console.log(`     (the folder of the check could not be removed: ${err.message})`); }
process.exit(failed ? 1 : 0);
