// konai-draw started by another app (konai-note): `konai-draw <drawing>` opens that drawing, in the konai-draw
// that runs when one does; a drawing that is open already comes to the front as it is; unsaved work is never
// replaced without the person being asked; `--konai-render` (a picture, and `--konai-about`) works beside an app
// that is open (docs/architecture.md §5.31). Checked in the real app, started headless again and again over a
// throwaway profile, as the reopen check is. `npm run open-check`.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const electron = createRequire(import.meta.url)('electron');
const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const dir = mkdtempSync(join(tmpdir(), 'konai-open-check-'));
const WORK = join(dir, 'work');
mkdirSync(WORK);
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
const closed = async (app) => { await app.ask('close'); if (!(await app.within(30000))) app.child.kill('SIGKILL'); };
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
  return { child, ended, within, ready, loaded, ask, until, out: () => out, err: () => err.trim().split('\n').slice(-3).join(' | ') };
}
/** A start that is to hand its drawing over: gone by itself with status 0, having said nothing. */
async function handsOver(profile, args, cwd) {
  const s = start(profile, args, cwd);
  const end = await s.within(60000);
  if (!end) s.child.kill('SIGKILL');
  return { ok: !!end && end.status === 0 && !s.out().includes('READY'), detail: JSON.stringify({ end, out: s.out().slice(0, 200), err: s.err().slice(-300) }) };
}
/** konai-draw itself, with no window (`--konai-render …`), over the data folder `profile`. */
const render = (profile, args) => new Promise((done) => {
  // Waited for by its end, not by its output being closed: on Windows a helper of the app that just ended may hold the output a while longer (the MCP server waits so too: mcp/render.ts).
  const child = spawn(electron, [ROOT, '--ozone-platform=headless', '--konai-render', ...args], { env: { ...process.env, KONAI_APP_DATA: profile }, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d; });
  const timer = setTimeout(() => child.kill('SIGKILL'), 90000);
  child.on('error', (error) => { clearTimeout(timer); done({ status: null, signal: null, stderr, error }); });
  child.on('exit', (status, signal) => { clearTimeout(timer); done({ status, signal, stderr }); });
});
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
  }

  console.log('--- konai-draw a.konai (none running) ---');
  const app = start(P, [A]);
  check('it becomes the app', await app.ready(), app.err());
  let s = await app.until((t) => t.file === A);
  check('a.konai is open in its window, saved', s.file === A && s.dirty === false && s.texts === 'A' && s.asked === 0 && s.windows === 1, JSON.stringify(s));
  await app.ask('draw', { word: 'mine' });
  s = await app.until((t) => t.dirty === true);
  check('a change is made and not saved', s.dirty === true && s.texts === 'A,mine', JSON.stringify(s));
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
  }

  console.log('--- konai-draw b.konai (another drawing; a.konai has unsaved changes) ---');
  {
    const other = await handsOver(P, [B]);
    check('the start hands the drawing over and is gone', other.ok, other.detail);
    s = await app.until((t) => t.asked === 1, 10000);
    await sleep(500);
    s = await app.ask('state');
    check('the person is asked about the unsaved changes; cancelled, the drawing stays as it is', s.asked === 1 && s.file === A && s.dirty === true && s.texts === 'A,mine' && wordsIn(A) === 'A', JSON.stringify(s));
    check('the window comes to the front for the question', s.fronts > fronts + 1, JSON.stringify(s));
    await app.ask('answer', { n: 0 });
    const again = await handsOver(P, [B]);
    check('asked again, and answered "save"', again.ok, again.detail);
    s = await app.until((t) => t.file === B, 15000);
    check('the changes are saved to a.konai, and b.konai is open in the same window', s.file === B && s.dirty === false && s.texts === 'B' && s.asked === 2 && wordsIn(A) === 'A,mine' && s.windows === 1, `${JSON.stringify(s)} a.konai: ${wordsIn(A)}`);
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

  console.log('--- a drawing with no file, closed; then konai-draw a.konai ---');
  {
    await app.ask('menu', { name: 'new' });
    s = await app.until((t) => t.file === null);
    await app.ask('draw', { word: 'loose' });
    s = await app.until((t) => t.dirty === true);
    check('a new drawing with no file, not saved', s.file === null && s.dirty === true && s.texts === 'loose', JSON.stringify(s));
    await app.ask('close');
    const end = await app.within(30000);
    check('the app ends when its window is closed', !!end, app.err());
    if (!end) app.child.kill('SIGKILL');
    check('its door is taken away', !readdirSync(P).some((name) => name.startsWith('door.')), readdirSync(P).join(' '));

    const cold = start(P, [A]);
    check('konai-draw a.konai becomes the app', await cold.ready(), cold.err());
    s = await cold.until((t) => t.asked === 1, 15000);
    await sleep(500);
    s = await cold.ask('state');
    check('the drawing of the time before is back, and is not replaced without asking: cancelled, it stays', s.asked === 1 && s.file === null && s.dirty === true && s.texts === 'loose', JSON.stringify(s));
    await cold.ask('close');
    if (!(await cold.within(30000))) cold.child.kill('SIGKILL');
    const next = start(P, []);
    check('started again with no drawing named', await next.ready(), next.err());
    s = await next.until((t) => t.texts === 'loose');
    check('that drawing is still there', s.file === null && s.texts === 'loose' && s.asked === 0, JSON.stringify(s));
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

  console.log('--- the app that holds the data folder is slow to open its door; konai-draw b.konai meanwhile ---');
  {
    // (Slower than a start waited for one before it became an app itself — 3 s: two apps then wrote one autosave.)
    const P3 = join(dir, 'profile 3');
    mkdirSync(P3);
    const slow = start(P3, [A], ROOT, { KONAI_OPEN_DOOR_LATE: '8000' });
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

  console.log('--- the app that holds the data folder never takes the drawing; then it is killed ---');
  {
    const P4 = join(dir, 'profile 4');
    mkdirSync(P4);
    const deaf = start(P4, [], ROOT, { KONAI_OPEN_DOOR_LATE: '3600000' });
    check('an app with no door (as one that hangs, or one from before there were doors)', await deaf.ready(), deaf.err());
    await deaf.ask('draw', { word: 'kept' });
    const from = Date.now();
    const refused = start(P4, [A]);
    const end = await refused.within(90000);
    if (!end) refused.child.kill('SIGKILL');
    check('konai-draw a.konai ends with a failure, the drawing not opened — it does not become an app beside it', !!end && end.status === 1 && !refused.out().includes('READY'), JSON.stringify({ end, ms: Date.now() - from, out: refused.out().slice(0, 100), err: refused.err().slice(-300) }));
    s = await deaf.ask('state');
    check('the app that runs is as it was', s.file === null && s.dirty === true && s.texts === 'kept' && s.asked === 0, JSON.stringify(s));
    // Killed: its mark of holding the data folder is left where marks are files. It holds nobody up.
    deaf.child.kill('SIGKILL');
    await deaf.ended;
    const after = start(P4, [A]);
    check('after the app was killed, konai-draw a.konai becomes the app', await after.ready(), after.err());
    s = await after.until((t) => t.asked === 1, 15000);
    check('the unsaved drawing of the app that was killed is back, and is asked about before a.konai replaces it', s.asked === 1 && s.file === null && s.texts === 'kept', JSON.stringify(s));
    await closed(after);
  }

  console.log('--- the drawing asked for is the one that comes back at the start, with unsaved changes ---');
  {
    // (No app runs: nobody is asked at a door. That it is the drawing open is seen by the page alone.)
    const P5 = join(dir, 'profile 5');
    mkdirSync(P5);
    const one = start(P5, [D]);
    check('konai-draw d.konai', await one.ready(), one.err());
    s = await one.until((t) => t.file === D);
    await one.ask('draw', { word: 'mine' });
    s = await one.until((t) => t.dirty === true);
    await closed(one);
    const again = start(P5, [D]);
    check('closed with a change not saved, and started again as konai-draw d.konai', await again.ready(), again.err());
    s = await again.until((t) => t.file === D);
    await sleep(1500);
    s = await again.ask('state');
    check('the drawing is back as it was left — not read again: the unsaved change is there, and nothing was asked', s.file === D && s.dirty === true && s.texts === 'D,mine' && s.asked === 0 && wordsIn(D) === 'D', JSON.stringify(s));
    await closed(again);
  }

  console.log('--- two apps over one data folder; the drawing asked for is open in the second ---');
  {
    // (That an app has the drawing open is answered at its door, by the app itself: the first is not asked to open it.)
    const P6 = join(dir, 'profile 6');
    mkdirSync(P6);
    const first = start(P6, [B]);
    check('the first app, with b.konai', await first.ready(), first.err());
    s = await first.until((t) => t.file === B);
    const second = start(P6, []);
    check('a second app beside it (started with no drawing: not turned away)', await second.ready(), second.err());
    await second.ask('answer', { n: 1 });
    await second.ask('open', { path: D });
    s = await second.until((t) => t.file === D);
    check('d.konai is opened in the second', s.file === D, JSON.stringify(s));
    const [f0, s0] = [await first.ask('state'), await second.ask('state')];
    const handed = await handsOver(P6, [D]);
    check('konai-draw d.konai hands the drawing over and is gone', handed.ok, handed.detail);
    s = await second.until((t) => t.fronts > s0.fronts, 10000);
    check('the second, which has it open, comes to the front', s.fronts > s0.fronts && s.file === D, JSON.stringify(s));
    await sleep(1000);
    s = await first.ask('state');
    check('the first is left alone: b.konai, not brought to the front', s.file === B && s.fronts === f0.fronts && s.asked === f0.asked, JSON.stringify(s));
    await closed(second);
    await closed(first);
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
