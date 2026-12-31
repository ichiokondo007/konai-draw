// A drawing saved to a file, with changes that were not saved, is there with its file when the app is started
// again — in the list the start shows, to be chosen (docs/architecture.md §5.10); a file with nothing unsaved is
// not offered. Checked in the real app, started headless several times over one throwaway
// profile, as the smoke test is. Each start is one step of scripts/reopen/main.cjs; between the starts the
// file is changed or taken away, as another program would. `npm run reopen-check`.
// A start that leaves a file's drawing with changes that were not saved ends as the system ends the app (a
// shutdown, a log-out: scripts/ending.cjs) — nobody is asked then, and the changes are kept. A person who closes
// the window is asked about them: scripts/works-check.mjs.
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const electron = createRequire(import.meta.url)('electron');
const dir = mkdtempSync(join(tmpdir(), 'konai-reopen-check-'));
mkdirSync(join(dir, 'profile'));
mkdirSync(join(dir, 'work'));
const A = join(dir, 'work', 'a.konai'), B = join(dir, 'work', 'b.konai'), D = join(dir, 'work', 'd.konai');
/** What another program does while the app is closed: the drawing in `file` gets one more box. */
const changeOutside = (file, word) => {
  const d = JSON.parse(readFileSync(file, 'utf8'));
  const box = d.elements.find((el) => el.labels?.center === 'one');
  d.elements.push({ ...box, id: `outside-${word}`, y: box.y + 400, labels: { center: word } });
  // (The first time, one more with no word at the top of the drawing: under the toolbar in a view that starts at the origin.)
  if (word === 'three') d.elements.push({ ...box, id: 'outside-under', y: 0, labels: {} });
  writeFileSync(file, JSON.stringify(d));
};
// A file that does not answer, as one in a folder on a network that is away: a pipe nobody writes to (not on Windows).
const PIPES = process.platform !== 'win32';
const PROFILE = join(dir, 'profile'), WORKS = join(PROFILE, 'works'), KEPT = join(dir, 'works-kept');
// (The drawing the app keeps by itself — its work, with the note of its file: src/main/works.ts — as the start
// before "stuck" left it: put back for "late", which is to meet the same.)
const AFTER = {
  unsaved: () => changeOutside(A, 'three'), taken: () => changeOutside(A, 'six'), both: () => rmSync(B),
  broken: () => {
    if (!PIPES) return;
    cpSync(WORKS, KEPT, { recursive: true });
    renameSync(D, `${D}.aside`);
    if (spawnSync('mkfifo', [D]).status !== 0) throw new Error('mkfifo failed');
  },
  stuck: () => { rmSync(WORKS, { recursive: true, force: true }); cpSync(KEPT, WORKS, { recursive: true }); },
  late: () => { rmSync(D); renameSync(`${D}.aside`, D); },
  // The process id of the app that was killed is another program's by now, and that program runs (this one
  // stands in for it): written as the mark an older konai-draw left (a file holding the id).
  crash: () => writeFileSync(join(PROFILE, 'instance.lock'), String(process.pid)),
  twins: () => writeFileSync(D, 'no drawing'),
};
const ARGS = ['--ozone-platform=headless', '--ozone-override-screen-size=1920,1200', 'scripts/reopen/main.cjs'];
const envOf = (step) => ({ ...process.env, KONAI_STEP: step, KONAI_PROFILE: PROFILE, KONAI_APP_DATA: PROFILE, KONAI_REOPEN_WORK: join(dir, 'work') });
/** One app started beside others (not waited for one by one): `gone` — what it wrote and how it ended, when it is gone. */
const startOne = (step) => {
  const child = spawn(electron, ARGS, { env: envOf(step) });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.resume();
  const timer = setTimeout(() => child.kill('SIGKILL'), 180000);
  return { gone: new Promise((done) => { child.on('exit', (status, signal) => { clearTimeout(timer); done({ out, status, signal }); }); }) };
};
/** Steps that end by being killed: how they end says nothing. */
const KILLED = new Set(['crash', 'killed']);
let failed = false;
for (const step of (process.env.KONAI_STEPS || `save,saved,unsaved,outside,taken,both,gone,untitled,resave,held,broken,${PIPES ? 'stuck,late,' : ''}crash,crashed,killed,twins,junk`).split(',')) {
  console.log(`--- ${step} ---`);
  if (step === 'twins') {
    // Two apps started in the same moment over the mark an app that was killed left: one of them is the first,
    // and the app — it stays until it is let go. The other is gone by itself: let go only once one of the two
    // has ended (were both to become apps, neither would: let go after a while, the step fails).
    const twins = [startOne('twin'), startOne('twin')];
    await Promise.race([...twins.map((t) => t.gone), new Promise((r) => setTimeout(r, 120000))]);
    writeFileSync(join(dir, 'work', 'twins-go'), '');
    const got = (await Promise.all(twins.map((t) => t.gone))).map(({ out, status, signal }) => {
      const line = out.split('\n').find((l) => l.startsWith('SECOND {'));
      return { ...(line ? JSON.parse(line.slice(7)) : { nothing: out.split('\n').filter((l) => l.startsWith('SECOND')).join(' / ') }), status: status ?? signal };
    });
    // (What it begins with: a new drawing, and over it the list — d.konai's changes that were not saved.)
    const withFile = got.filter((g) => g.file === null && g.dirty === false && g.texts === '' && g.list === 'file:d.konai');
    const gone = got.filter((g) => 'nothing' in g && g.status === 0 && !g.nothing.includes('SECOND:windows 1'));
    const ok = withFile.length === 1 && gone.length === 1;
    console.log(`${ok ? 'ok  ' : 'FAIL'} two konai-draws started together over a mark left behind: one is the app, and shows the list with the file's changes; the other is gone by itself, with no window — ${JSON.stringify(got)}`);
    if (!ok) failed = true;
    try { AFTER[step]?.(); } catch (err) { console.log(`FAIL the file could not be changed after ${step} — ${err.message}`); failed = true; }
    continue;
  }
  const from = Date.now();
  const res = spawnSync(electron, ARGS, {
    env: envOf(step),
    encoding: 'utf8',
    timeout: 120000,
    // An app that does not end is not asked to (it may be past answering): it is killed.
    killSignal: 'SIGKILL',
  });
  // A step that ran out of time must fail. (A killed Electron may exit 0.)
  if (res.error || (res.signal && !KILLED.has(step))) {
    console.log(`FAIL ${step} step did not finish — ${res.error?.message ?? res.signal}`);
    failed = true;
  }
  const lines = (res.stdout ?? '').split('\n');
  process.stdout.write(lines.filter((l) => /^(ok|FAIL|PROBLEMS)/.test(l)).join('\n') + '\n');
  // late: with the window closed the app ends, though a file it asked for never answered.
  if (step === 'late') {
    const ended = !res.error && !res.signal && Date.now() - from < 60000;
    console.log(`${ended ? 'ok  ' : 'FAIL'} the app ends when its window is closed, after a file that never answered — ${Date.now() - from} ms for the whole step`);
    if (!ended) failed = true;
  }
  // The app is closed as a person closes it: its status is not relied on. A FAIL line fails the check, and so
  // does a step that did not reach its last line.
  if ((res.status !== 0 && !KILLED.has(step)) || lines.some((l) => l.startsWith('FAIL'))) failed = true;
  if (!lines.some((l) => l.startsWith('END ')) && !res.error && !res.signal) {
    console.log(`FAIL ${step} step did not reach its end — status ${res.status}${res.stderr ? `: ${res.stderr.trim().split('\n').slice(-3).join(' | ')}` : ''}`);
    failed = true;
  }
  try { AFTER[step]?.(); } catch (err) { console.log(`FAIL the file could not be changed after ${step} — ${err.message}`); failed = true; }
}
// What may hold the folder a moment more (the app's own helpers) is waited for: one that cannot be removed is said, and fails nothing.
try { rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); } catch (err) { console.log(`     (the folder of the check could not be removed: ${err.message})`); }
process.exit(failed ? 1 : 0);
