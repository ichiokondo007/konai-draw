// A drawing saved to a file comes back with its file when the app is started again
// (docs/architecture.md §5.10): checked in the real app, started headless several times over one throwaway
// profile, as the smoke test is. Each start is one step of scripts/reopen/main.cjs; between the starts the
// file is changed or taken away, as another program would. `npm run reopen-check`.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const electron = createRequire(import.meta.url)('electron');
const dir = mkdtempSync(join(tmpdir(), 'konai-reopen-check-'));
mkdirSync(join(dir, 'profile'));
mkdirSync(join(dir, 'work'));
const A = join(dir, 'work', 'a.konai'), B = join(dir, 'work', 'b.konai');
/** What another program does while the app is closed: the drawing in `file` gets one more box. */
const changeOutside = (file, word) => {
  const d = JSON.parse(readFileSync(file, 'utf8'));
  const box = d.elements.find((el) => el.labels?.center === 'one');
  d.elements.push({ ...box, id: `outside-${word}`, y: box.y + 400, labels: { center: word } });
  writeFileSync(file, JSON.stringify(d));
};
const AFTER = { unsaved: () => changeOutside(A, 'three'), taken: () => changeOutside(A, 'six'), both: () => rmSync(B) };
let failed = false;
for (const step of (process.env.KONAI_STEPS || 'save,saved,unsaved,outside,taken,both,gone,untitled').split(',')) {
  console.log(`--- ${step} ---`);
  const res = spawnSync(electron, ['--ozone-platform=headless', '--ozone-override-screen-size=1920,1200', 'scripts/reopen/main.cjs'], {
    env: { ...process.env, KONAI_STEP: step, KONAI_PROFILE: join(dir, 'profile'), KONAI_REOPEN_WORK: join(dir, 'work') },
    encoding: 'utf8',
    timeout: 120000,
  });
  // A killed Electron exits 0: a step that ran out of time must still fail.
  if (res.error || res.signal) {
    console.log(`FAIL ${step} step did not finish — ${res.error?.message ?? res.signal}`);
    failed = true;
  }
  const lines = (res.stdout ?? '').split('\n');
  process.stdout.write(lines.filter((l) => /^(ok|FAIL|PROBLEMS)/.test(l)).join('\n') + '\n');
  // The app is closed as a person closes it: its status is not relied on. A FAIL line fails the check, and so
  // does a step that did not reach its last line.
  if (res.status !== 0 || lines.some((l) => l.startsWith('FAIL'))) failed = true;
  if (!lines.some((l) => l.startsWith('END ')) && !res.error && !res.signal) {
    console.log(`FAIL ${step} step did not reach its end — status ${res.status}${res.stderr ? `: ${res.stderr.trim().split('\n').slice(-3).join(' | ')}` : ''}`);
    failed = true;
  }
  try { AFTER[step]?.(); } catch (err) { console.log(`FAIL the file could not be changed after ${step} — ${err.message}`); failed = true; }
}
// What may hold the folder a moment more (the app's own helpers) is waited for: one that cannot be removed is said, and fails nothing.
try { rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); } catch (err) { console.log(`     (the folder of the check could not be removed: ${err.message})`); }
process.exit(failed ? 1 : 0);
