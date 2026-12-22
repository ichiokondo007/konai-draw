// The chat in the app, checked in the real app (docs/superpowers/specs/2026-12-22-chat-design.md §8): started
// headless with a throwaway profile, as the smoke test is, and with a stand-in for Claude Code
// (tests/fixtures/fake-claude.mjs) — or, with --real, the Claude Code of this computer (one small request; needs
// it installed and signed in). `npm run chat-check`, `npm run chat-check -- --real`.
// KONAI_SHOT=<file.png>: a picture of the window with a conversation in it.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const real = process.argv.includes('--real');
const electron = createRequire(import.meta.url)('electron');
const fake = fileURLToPath(new URL('../tests/fixtures/fake-claude.mjs', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'konai-chat-check-'));
// The drawing lies two folders down in a repository: the agent is to work in the repository's folder.
mkdirSync(join(dir, 'repo', '.git'), { recursive: true });
mkdirSync(join(dir, 'repo', 'docs'), { recursive: true });
mkdirSync(join(dir, 'profile'));
mkdirSync(join(dir, 'empty-home'));

const env = { ...process.env, KONAI_PROFILE: join(dir, 'profile'), KONAI_CHAT_WORK: dir, KONAI_CHAT_REAL: real ? '1' : '' };
if (real) {
  delete env.KONAI_CLAUDE;
  env.KONAI_CHAT_MODEL ??= 'haiku';
} else {
  env.KONAI_CLAUDE = fake;
  env.FAKE_CLAUDE_LOG = join(dir, 'starts.log');
}
const res = spawnSync(electron, ['--ozone-platform=headless', '--ozone-override-screen-size=1920,1200', 'scripts/chat/main.cjs'], { env, encoding: 'utf8', timeout: real ? 300000 : 180000 });
let failed = res.status !== 0;
// A killed Electron exits 0: a run that ran out of time must still fail.
if (res.error || res.signal) {
  console.log(`FAIL the check did not finish — ${res.error?.message ?? res.signal}`);
  failed = true;
}
process.stdout.write((res.stdout ?? '').split('\n').filter((l) => /^(ok|FAIL|PROBLEMS)/.test(l)).join('\n') + '\n');
if (!real && process.platform !== 'win32') {
  // The app is gone: so is every agent it started.
  await new Promise((r) => setTimeout(r, 2500));
  const left = spawnSync('pgrep', ['-f', fake], { encoding: 'utf8' }).stdout.trim();
  console.log(`${left ? 'FAIL' : 'ok  '} no agent is left running when the app is gone${left ? ` — ${left.split('\n').join(' ')}` : ''}`);
  if (left) { failed = true; spawnSync('pkill', ['-f', fake]); }
}
rmSync(dir, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
