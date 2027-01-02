// Runs the smoke steps: in lanes side by side, each lane its steps one after another against a throwaway profile
// of its own.
//   KONAI_SMOKE_JOBS=2   how many lanes run at once (all of them when not given; 1: one after another)
//   KONAI_SMOKE_LANE=3   that lane only (1 …). 3/5: and there must be 5 lanes (the CI's Windows runs a job for each)
//   KONAI_STEPS=draw,restore   these steps only, as one lane (restore:2 is the restore step's part 2)
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

// The restore step is most of the time, so it runs in four parts (scripts/smoke/restore.cjs), each after a draw
// step of its own: the restore step goes on from what the draw step left.
const LANES = [
  'draw,restore:1',
  'draw,restore:2',
  'draw,restore:3',
  'draw,restore:4',
  'curves,mermaid,mermaidElement,view,usability,saving,room',
];

// The page loads out/app.js, so build it first: a stale bundle must not pass the smoke test.
const built = spawnSync(process.execPath, ['scripts/build.mjs'], { stdio: 'inherit' });
if (built.status !== 0) process.exit(1);

const electron = createRequire(import.meta.url)('electron');
const [only, total] = (process.env.KONAI_SMOKE_LANE ?? '').split('/').map(Number);
// A lane that is not there, or lanes the caller does not know of, would be left out in silence.
if (process.env.KONAI_SMOKE_LANE && (!LANES[only - 1] || (total && total !== LANES.length))) {
  console.log(`FAIL KONAI_SMOKE_LANE=${process.env.KONAI_SMOKE_LANE}: there are ${LANES.length} lanes (the matrix of .github/workflows/smoke.yml is to have as many)`);
  process.exit(1);
}
const lanes = (process.env.KONAI_STEPS ? [process.env.KONAI_STEPS] : only ? [LANES[only - 1]] : LANES).map((steps) => steps.split(','));
const jobs = Math.max(1, Number(process.env.KONAI_SMOKE_JOBS) || lanes.length);
let failed = false;

/** One step in an app of its own: what it said (its ok, FAIL and PROBLEMS lines) and whether it passed. */
const runStep = (step, profile) => new Promise((done) => {
  const [name, restoreParts] = step.split(':');
  // Headless, with a fixed screen: no window appears on the desktop, the real mouse and
  // window manager cannot disturb the synthetic input, and the window is always 1280x800.
  const child = spawn(electron, ['--ozone-platform=headless', '--ozone-override-screen-size=1920,1200', 'scripts/smoke/main.cjs'], {
    env: { ...process.env, KONAI_STEP: name, KONAI_PROFILE: profile, KONAI_APP_DATA: profile, ...(restoreParts ? { KONAI_RESTORE_PARTS: restoreParts } : {}) },
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  let out = '', timedOut = false;
  child.stdout.setEncoding('utf8').on('data', (text) => { out += text; });
  const timer = setTimeout(() => { timedOut = true; child.kill(); }, 900000);
  const end = (status, why) => {
    clearTimeout(timer);
    const lines = out.split('\n').filter((l) => /^(ok|FAIL|PROBLEMS)/.test(l));
    // A killed Electron exits 0: a step that ran out of time must still fail.
    // So does one whose window was closed before its checks were through (main.cjs writes `step-done` at its end).
    const mark = join(profile, 'step-done');
    if (!why && status === 0 && !existsSync(mark)) why = 'the app ended before its last check';
    rmSync(mark, { force: true });
    if (why) lines.unshift(`FAIL ${step} step did not finish — ${why}`);
    done({ ok: status === 0 && !why, text: lines.join('\n') });
  };
  child.on('error', (err) => end(1, err.message));
  child.on('close', (status, signal) => end(status, timedOut ? 'not within 900 s' : signal));
});

/** A lane: its steps one after another in one profile. Its lines are written when it ends, in one piece. */
const runLane = async (steps) => {
  const profile = mkdtempSync(join(tmpdir(), 'konai-smoke-'));
  const from = Date.now();
  let text = '';
  for (const step of steps) {
    const res = await runStep(step, profile);
    text += `--- ${step} ---\n${res.text}\n`;
    if (!res.ok) failed = true;
  }
  rmSync(profile, { recursive: true, force: true });
  process.stdout.write(`${text}(${steps.join(', ')}: ${Math.round((Date.now() - from) / 1000)} s)\n`);
};

const waiting = [...lanes];
await Promise.all(Array.from({ length: Math.min(jobs, lanes.length) }, async () => { while (waiting.length) await runLane(waiting.shift()); }));
process.exit(failed ? 1 : 0);
