// konai-draw started by another app (konai-note) or by a double click: `konai-draw <drawing>` opens that drawing,
// in the konai-draw that runs when one does; a drawing that is open already comes to the front as it is; unsaved
// changes to a saved file are never given up without the person being asked — a drawing with no file is a draft,
// kept unasked, and stays in the list of drafts; a start with a drawing opens that drawing, with nothing of the
// time before in its way; a file is opened with its changes of the time before that were not saved; `--konai-render` (a picture, and `--konai-about`) works
// beside an app that is open. And there is one app over a data folder: started again with no drawing, konai-draw
// brings the one that runs to the front and is gone — however many are started at once, however slow the first is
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
  const child = spawn(electron, [...HEADLESS, join(ROOT, 'scripts', 'open', 'main.cjs'), ...args], { cwd, env: { ...process.env, KONAI_PROFILE: profile, KONAI_OPEN_CONTROL: control, ...more }, stdio: ['ignore', 'pipe', 'pipe'] });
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
  const until = async (is, ms = 30000) => {
    let s = await ask('state');
    for (const end = Date.now() + ms; !is(s) && Date.now() < end;) { await sleep(150); s = await ask('state'); }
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
/** konai-draw itself, with no window (`--konai-render …`), over the data folder `profile`. */
const render = (profile, args) => new Promise((done) => {
  // Waited for by its end, not by its output being closed: on Windows a helper of the app that just ended may hold the output a while longer (the MCP server waits so too: mcp/render.ts).
  const child = spawn(electron, [ROOT, '--ozone-platform=headless', '--konai-render', ...args], { env: { ...process.env, KONAI_APP_DATA: profile, TMPDIR: TMP, TEMP: TMP, TMP }, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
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

  console.log('--- konai-draw a.konai again (it is open, with unsaved changes) ---');
  {
    // (Named as another app may name it: from the folder it lies in.)
    const second = await handsOver(P, ['a.konai'], WORK);
    check('the second start hands the drawing over and is gone', second.ok, second.detail);
    s = await app.until((t) => t.fronts > fronts, 10000);
    check('the window comes to the front', s.fronts > fronts, JSON.stringify(s));
    check('the drawing is as it was — not read again: the unsaved change is there, and nothing was asked', s.file === A && s.dirty === true && s.texts === 'A,mine' && s.asked === 0 && wordsIn(A) === 'A', JSON.stringify(s));
  }

  console.log('--- konai-draw again, with no drawing (the app runs, its drawing unsaved, its window minimized) ---');
  {
    const before = await app.ask('state');
    await app.ask('minimized');
    const again = await handsOver(P, []);
    check('the second start does not become an app: it is gone by itself, with status 0', again.ok, again.detail);
    s = await app.until((t) => t.fronts > before.fronts, 10000);
    check('the window of the app that runs is restored and comes to the front', s.fronts > before.fronts && s.restores === before.restores + 1, JSON.stringify(s));
    await sleep(500);
    s = await app.ask('state');
    check('its drawing is as it was, unsaved change and all; nothing was asked; one window, one door over the data folder', s.file === A && s.dirty === true && s.texts === 'A,mine' && s.asked === before.asked && s.windows === 1 && doorsIn(P) === 1 && wordsIn(A) === 'A', `${JSON.stringify(s)} doors: ${doorsIn(P)}`);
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

  console.log('--- konai-draw b.konai (another drawing; a.konai has unsaved changes) ---');
  {
    const base = (await app.ask('state')).fronts;
    const other = await handsOver(P, [B]);
    check('the start hands the drawing over and is gone', other.ok, other.detail);
    s = await app.until((t) => t.asked === 1, 10000);
    await sleep(500);
    s = await app.ask('state');
    check('the person is asked about the unsaved changes; cancelled, the drawing stays as it is', s.asked === 1 && s.file === A && s.dirty === true && s.texts === 'A,mine' && wordsIn(A) === 'A', JSON.stringify(s));
    check('the window comes to the front for the question', s.fronts > base && base > fronts, JSON.stringify(s));
    await app.ask('answer', { n: 0 });
    const again = await handsOver(P, [B]);
    check('asked again, and answered "save"', again.ok, again.detail);
    s = await app.until((t) => t.file === B, 15000);
    check('the changes are saved to a.konai, and b.konai is open in the same window', s.file === B && s.dirty === false && s.texts === 'B' && s.asked === 2 && wordsIn(A) === 'A,mine' && s.windows === 1, `${JSON.stringify(s)} a.konai: ${wordsIn(A)}`);
    s = await app.until((t) => t.name === 'b.konai');
    check('the top left names the drawing handed over at once: b.konai', s.name === 'b.konai' && s.title === 'b.konai — konai-draw', JSON.stringify(s));
  }

  console.log('--- a name with a space and Japanese in it, from its folder; a file that is not there ---');
  {
    const named = await handsOver(P, ['図 2.konai'], WORK);
    check('the start hands the drawing over and is gone', named.ok, named.detail);
    s = await app.until((t) => t.file === C, 15000);
    check('it is open (nothing unsaved was there: nothing asked)', s.file === C && s.dirty === false && s.texts === 'C' && s.asked === 2, JSON.stringify(s));
    const missing = await handsOver(P, [join(WORK, 'not there.konai')]);
    check('a file that is not there is handed over too', missing.ok, missing.detail);
    s = await app.until((t) => t.errors.length === 1, 10000);
    check('the person is told it could not be opened; the drawing stays', s.errors.length === 1 && s.errors[0].includes('not there.konai') && s.file === C && s.texts === 'C', JSON.stringify(s));
  }

  console.log('--- a drawing named as a file: URL, as a desktop hands it on; a URL that names no file ---');
  {
    const urlA = pathToFileURL(A).href, urlC = pathToFileURL(C).href;
    const plain = await handsOver(P, [urlA]);
    check('the start hands the drawing over and is gone', plain.ok, `${urlA} ${plain.detail}`);
    s = await app.until((t) => t.file === A, 15000);
    check('the file the URL names is open', s.file === A && s.dirty === false && s.texts === 'A,mine' && s.errors.length === 1, `${urlA} ${JSON.stringify(s)}`);
    const named = await handsOver(P, [urlC]);
    check('a URL with a space and Japanese in it, written with %: handed over', named.ok && urlC.includes('%E5%9B%B3%202.konai'), `${urlC} ${named.detail}`);
    s = await app.until((t) => t.file === C, 15000);
    check('the file it names is open (what was written with % is put back)', s.file === C && s.dirty === false && s.texts === 'C' && s.errors.length === 1, `${urlC} ${JSON.stringify(s)}`);
    const before = await app.ask('state');
    const none = start(P, ['smb://server/share/a.konai']);
    const got = await comesToNothing(none);
    check('a URL that names no file of this computer: the start ends with a failure — it is not taken for a path', got.failed, got.detail);
    check('the person is told that it could not be opened, with what was given; so is standard error', /BOX .*開けませんでした.*smb:\/\/server\/share\/a\.konai/.test(none.out()) && none.said().includes('smb://server/share/a.konai'), got.detail);
    await sleep(500);
    s = await app.ask('state');
    check('the app that runs is left alone: the same drawing, not brought to the front, nothing asked or said in it', s.file === C && s.texts === 'C' && s.fronts === before.fronts && s.asked === before.asked && s.errors.length === before.errors.length && s.windows === 1, JSON.stringify(s));
  }

  console.log('--- several drawings named at once ---');
  {
    const before = await app.ask('state');
    const two = await handsOver(P, [B, D]);
    check('the start hands over and is gone', two.ok, two.detail);
    s = await app.until((t) => t.file === B && t.asked === before.asked + 1, 15000);
    check('the first is opened in the one window, and the person is told that the other is not opened', s.file === B && s.dirty === false && s.texts === 'B' && s.asked === before.asked + 1 && s.windows === 1 && /BOX .*ほかの 1 個の図は開いていません/.test(app.out()), `${JSON.stringify(s)} ${app.out().split('\n').filter((l) => l.startsWith('BOX')).slice(-2).join(' ')}`);
    const three = await handsOver(P, [B, D, A]);
    check('named again, the first of three, while it is open: handed over', three.ok, three.detail);
    s = await app.until((t) => t.asked === before.asked + 2, 15000);
    check('it stays as it is, and the person is told that the two others are not opened', s.file === B && s.texts === 'B' && s.asked === before.asked + 2 && /BOX .*ほかの 2 個の図は開いていません/.test(app.out()), `${JSON.stringify(s)} ${app.out().split('\n').filter((l) => l.startsWith('BOX')).slice(-2).join(' ')}`);
  }

  console.log('--- several drawings named at once, while the open one has unsaved changes: asked, and cancelled ---');
  {
    await app.ask('answer', { n: 2 });
    await app.ask('draw', { word: 'mine' });
    const before = await app.until((t) => t.dirty === true);
    const four = await handsOver(P, [C, D, A, B]);
    check('the start hands over and is gone', four.ok, four.detail);
    s = await app.until((t) => t.asked === before.asked + 2, 15000);
    check('the person is asked about the unsaved changes; cancelled, the drawing stays as it is, the first of the four is not opened', s.file === B && s.dirty === true && s.texts === 'B,mine' && wordsIn(B) === 'B', JSON.stringify(s));
    check('and is told all the same that the three others are not opened', s.asked === before.asked + 2 && /BOX .*ほかの 3 個の図は開いていません/.test(app.out()), `${JSON.stringify(s)} ${app.out().split('\n').filter((l) => l.startsWith('BOX')).slice(-2).join(' ')}`);
    // (From here on, unsaved changes are thrown away when asked about: b.konai stays as it is.)
    await app.ask('answer', { n: 1 });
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
    check('one becomes the app; the two others bring it to the front and are gone, with status 0', ends.filter((e) => e === 'app').length === 1 && ends.filter((e) => e === 'gone 0').length === 2, JSON.stringify(ends));
    const one = trio[ends.indexOf('app')];
    if (one) {
      await sleep(1000);
      s = await one.ask('state');
      check('one window, one door over the data folder; nothing asked, nothing wrong in the page', s.windows === 1 && doorsIn(P9) === 1 && s.asked === 0 && s.file === null && s.problems.length === 0, `${JSON.stringify(s)} doors: ${doorsIn(P9)}`);
      await closed(one);
    }
    for (const t of trio) if (t !== one && t.child.exitCode === null && t.child.signalCode === null) await closed(t);
  }

  console.log('--- two drawings named at a start with none running ---');
  {
    const P10 = join(dir, 'profile 10');
    mkdirSync(P10);
    const cold = start(P10, [A, B]);
    check('konai-draw a.konai b.konai becomes the app', await cold.ready(), cold.err());
    s = await cold.until((t) => t.file === A && t.asked === 1, 15000);
    check('the first is opened, and the person is told that the other is not', s.file === A && s.texts === 'A,mine' && s.asked === 1 && s.windows === 1 && /BOX .*ほかの 1 個の図は開いていません/.test(cold.out()), `${JSON.stringify(s)} ${cold.out().slice(0, 300)}`);
    await closed(cold);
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
    s = await slow.ask('state');
    check('with one window and one door over the data folder; nothing asked', s.windows === 1 && doorsIn(P11) === 1 && s.asked === 0 && s.file === null, `${JSON.stringify(s)} doors: ${doorsIn(P11)}`);
    await closed(slow);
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
    s = await slow.until((t) => t.file === B, 20000);
    check('both drawings came to its one window, the second last; one door over the data folder', s.file === B && s.dirty === false && s.texts === 'B' && s.asked === 0 && s.windows === 1 && doorsIn(P3) === 1, `${JSON.stringify(s)} doors: ${doorsIn(P3)}`);
    await closed(slow);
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
    s = await held.until((t) => t.file === B, 20000);
    check('both drawings came to its window, in their order, the second last; nothing asked', s.file === B && s.dirty === false && s.texts === 'B' && s.asked === 0 && s.windows === 1 && s.errors.length === 0, JSON.stringify(s));
    check('nothing went wrong in the page', s.problems.length === 0, s.problems.join(' | '));
    await closed(held);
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
    s = await held.until((t) => t.fronts > 0, 10000);
    check('the window was brought to the front once it was there — for the start that asked before', s.fronts > 0 && s.windows === 1 && s.asked === 0 && doorsIn(P13) === 1, `${JSON.stringify(s)} doors: ${doorsIn(P13)}`);
    await closed(held);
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

  console.log('--- the person is asked about unsaved changes at closing; konai-draw, konai-draw b.konai meanwhile ---');
  {
    const P20 = join(dir, 'profile 20');
    mkdirSync(P20);
    const E = drawing('e.konai', 'E');
    const one = start(P20, [E]);
    check('konai-draw e.konai', await one.ready(), one.err());
    s = await one.until((t) => t.file === E);
    await one.ask('draw', { word: 'mine' });
    s = await one.until((t) => t.dirty === true);
    await one.ask('hold');
    await one.ask('close');
    s = await one.until((t) => t.asked === 1, 15000);
    check('the window is closed with a change not saved: the person is asked', s.asked === 1 && /BOX .*保存していない変更があります/.test(one.out()), one.out().slice(-200));
    const fronts = (await one.ask('state')).fronts;
    const shown = await handsOver(P20, []);
    s = await one.until((t) => t.fronts > fronts, 10000);
    const shownFronts = s.fronts;
    check('konai-draw (no drawing) meanwhile: handed over, the window comes to the front, with its question', shown.ok && s.fronts > fronts && s.asked === 1 && s.windows === 1, `${shown.detail} ${JSON.stringify(s)}`);
    await one.ask('close');
    await sleep(1500);
    s = await one.ask('state');
    check('the window closed once more while the question is there: it stays, with the question (not asked twice)', one.child.exitCode === null && s.asked === 1 && s.texts === 'E,mine' && s.dirty === true, JSON.stringify(s));
    const knocks = one.count('ANSWERED');
    const other = start(P20, [B]);
    check('konai-draw b.konai meanwhile: it knocks, and is answered — not taken', await one.says('ANSWERED', knocks), `${one.out().slice(-200)} | ${other.err()}`);
    await sleep(1500);
    s = await one.ask('state');
    check('the start waits (it is neither gone nor an app of its own); the drawing and the question are as they were', other.child.exitCode === null && !other.out().includes('READY') && s.file === E && s.texts === 'E,mine' && s.asked === 1, JSON.stringify(s));
    // (The start asks again several times a second: the window is not brought to the front each time.)
    check('the window came to the front once for that, not each time the start asked again', one.count('ANSWERED') - knocks >= 3 && s.fronts === shownFronts + 1, `${one.count('ANSWERED') - knocks} knocks answered, to the front ${s.fronts - shownFronts} times`);
    // "Cancel": the window stays — and the drawing that waited is handed over (asked about, as ever: cancelled too).
    await one.ask('release', { n: 2 });
    const end = await other.within(60000);
    if (!end) other.child.kill('SIGKILL');
    s = await one.until((t) => t.asked === 2, 10000);
    check('cancelled: the window stays, and the start hands b.konai over (the unsaved change is asked about; e.konai stays)', !!end && end.status === 0 && !other.out().includes('READY') && s.file === E && s.dirty === true && s.texts === 'E,mine' && s.asked === 2 && wordsIn(E) === 'E', `${JSON.stringify(end)} ${JSON.stringify(s)}`);
    // "Do not save": the app ends — and the drawing that waits is opened by a start that becomes the app.
    await one.ask('hold');
    await one.ask('close');
    s = await one.until((t) => t.asked === 3, 15000);
    check('closed again: asked again', s.asked === 3, one.out().slice(-200));
    // A start that waits all its time (30 s) while the question is not answered: it comes to nothing, and says
    // why — the app waits for its person's answer (it is not one that does not respond). The window came to the
    // front once in all that time.
    {
      const before = (await one.ask('state')).fronts, asked = one.count('ANSWERED');
      const late = start(P20, [C]);
      const got = await comesToNothing(late);
      s = await one.ask('state');
      check('a start that waits 30 s for the answer ends with a failure, and says that the app waits for an answer to its question', got.failed && /asks its person whether its window is to close/.test(late.said()) && !/did not take the drawing in/.test(late.said()), got.detail);
      check('in all that time the window came to the front once; the question and the drawing are as they were', one.count('ANSWERED') - asked >= 20 && s.fronts === before + 1 && s.asked === 3 && s.file === E && s.texts === 'E,mine', `${one.count('ANSWERED') - asked} knocks answered, to the front ${s.fronts - before} times ${JSON.stringify(s)}`);
    }
    const answered = one.count('ANSWERED');
    const next = start(P20, [B]);
    check('konai-draw b.konai meanwhile: answered, not taken', await one.says('ANSWERED', answered), one.out().slice(-200));
    await one.ask('release', { n: 1 });
    const gone = await one.within(30000);
    if (!gone) one.child.kill('SIGKILL');
    check('"do not save": the app ends; the file is as it was saved', !!gone && wordsIn(E) === 'E', JSON.stringify(gone));
    check('the start that waited becomes the app', await next.ready(), next.err());
    s = await next.until((t) => t.file === B, 15000);
    check('b.konai is open in it, nothing asked', s.file === B && s.dirty === false && s.asked === 0 && s.windows === 1, JSON.stringify(s));
    await next.ask('open', { path: E });
    s = await next.until((t) => t.file === E, 15000);
    check('e.konai, opened again, is as it was saved: the changes were given up (no bar)', s.texts === 'E' && s.dirty === false && s.bar === '', JSON.stringify(s));
    await closed(next);
  }

  console.log('--- the list of drafts is shown (a start with no drawing); konai-draw again, konai-draw <file> meanwhile ---');
  {
    const P16 = join(dir, 'profile 16');
    mkdirSync(P16);
    const one = start(P16, []);
    check('a first start: no list (there is nothing to go on with)', await one.ready() && (await one.ask('state')).list === null, one.err());
    await one.ask('draw', { word: 'draft' });
    await one.until((t) => t.dirty === true);
    await closed(one);
    const app2 = start(P16, []);
    check('something is drawn, the app closed and started again', await app2.ready(), app2.err());
    s = await app2.until((t) => t.list !== null, 15000);
    check('the start shows the list', s.list === 'draft:無題 1' && s.file === null && s.texts === '', JSON.stringify(s));
    // konai-draw again, with no drawing: the window comes to the front, the list stays as it is.
    let before = s;
    const idle = await handsOver(P16, []);
    check('konai-draw again, with no drawing: gone by itself, with status 0', idle.ok, idle.detail);
    s = await app2.until((t) => t.fronts > before.fronts, 10000);
    await sleep(500);
    s = await app2.ask('state');
    check('the window comes to the front; the list is there as it was, nothing chosen, nothing asked', s.fronts > before.fronts && s.list === 'draft:無題 1' && s.file === null && s.texts === '' && s.asked === 0 && s.windows === 1, JSON.stringify(s));
    // A file that is not there: the person is told; the list stays.
    const missing = await handsOver(P16, [join(WORK, 'not there.konai')]);
    check('konai-draw <a file that is not there>: handed over', missing.ok, missing.detail);
    s = await app2.until((t) => t.errors.length === 1, 10000);
    await sleep(500);
    s = await app2.ask('state');
    check('the person is told that it could not be opened; the list is still there to choose from', s.errors.length === 1 && s.list === 'draft:無題 1' && s.file === null, JSON.stringify(s));
    // A drawing: it is opened — that is the choice — and the list is closed. The draft stays a draft.
    const given = await handsOver(P16, [B]);
    check('konai-draw b.konai: handed over', given.ok, given.detail);
    s = await app2.until((t) => t.file === B, 15000);
    check('b.konai is opened in the window, and the list is closed; nothing asked', s.file === B && s.dirty === false && s.texts === 'B' && s.list === null && s.asked === 0, JSON.stringify(s));
    // The list from the menu, over a file with unsaved changes; another drawing is handed over.
    await app2.ask('draw', { word: 'mine' });
    await app2.until((t) => t.dirty === true);
    await app2.ask('works');
    s = await app2.until((t) => t.list !== null, 10000);
    check('the list from the menu: the draft, and b.konai with its change as the open one', s.list === 'draft:無題 1 | file:b.konai(open)', JSON.stringify(s));
    before = s;
    const other = await handsOver(P16, [A]);
    check('konai-draw a.konai meanwhile: handed over', other.ok, other.detail);
    s = await app2.until((t) => t.asked === before.asked + 1, 10000);
    await sleep(500);
    s = await app2.ask('state');
    check('the person is asked about the unsaved changes; cancelled, b.konai stays as it is — and so does the list', s.asked === before.asked + 1 && s.file === B && s.dirty === true && s.texts === 'B,mine' && s.list === 'draft:無題 1 | file:b.konai(open)', JSON.stringify(s));
    await app2.ask('answer', { n: 1 });
    const again = await handsOver(P16, [A]);
    check('handed over again, and answered "do not save"', again.ok, again.detail);
    s = await app2.until((t) => t.file === A, 15000);
    check('a.konai is opened, and the list is closed; b.konai is as it was saved', s.file === A && s.dirty === false && s.list === null && wordsIn(B) === 'B', JSON.stringify(s));
    await app2.ask('works');
    s = await app2.until((t) => t.list !== null, 10000);
    check('the changes given up are in no list; the draft is', s.list === 'draft:無題 1', JSON.stringify(s));
    await closed(app2);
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
