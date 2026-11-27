// Runs the two smoke steps against one throwaway profile.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const electron = createRequire(import.meta.url)('electron');
const profile = mkdtempSync(join(tmpdir(), 'konai-smoke-'));
let failed = false;
for (const step of ['draw', 'restore']) {
  console.log(`--- ${step} ---`);
  const res = spawnSync(electron, ['scripts/smoke.cjs'], {
    env: { ...process.env, KONAI_STEP: step, KONAI_PROFILE: profile },
    encoding: 'utf8',
    timeout: 90000,
  });
  process.stdout.write(res.stdout.split('\n').filter((l) => /^(ok|FAIL|PROBLEMS)/.test(l)).join('\n') + '\n');
  if (res.status !== 0) failed = true;
}
rmSync(profile, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
