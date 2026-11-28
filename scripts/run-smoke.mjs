// Runs the two smoke steps against one throwaway profile.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

// The page loads out/app.js, so build it first: a stale bundle must not pass the smoke test.
const built = spawnSync(process.execPath, ['scripts/build.mjs'], { stdio: 'inherit' });
if (built.status !== 0) process.exit(1);

const electron = createRequire(import.meta.url)('electron');
const profile = mkdtempSync(join(tmpdir(), 'konai-smoke-'));
let failed = false;
for (const step of ['draw', 'restore']) {
  console.log(`--- ${step} ---`);
// Headless, with a fixed screen: no window appears on the desktop, the real mouse and
  // window manager cannot disturb the synthetic input, and the window is always 1280x800.
  const res = spawnSync(electron, ['--ozone-platform=headless', '--ozone-override-screen-size=1920,1200', 'scripts/smoke.cjs'], {
    env: { ...process.env, KONAI_STEP: step, KONAI_PROFILE: profile },
    encoding: 'utf8',
    timeout: 90000,
  });
  process.stdout.write(res.stdout.split('\n').filter((l) => /^(ok|FAIL|PROBLEMS)/.test(l)).join('\n') + '\n');
  if (res.status !== 0) failed = true;
}
rmSync(profile, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
