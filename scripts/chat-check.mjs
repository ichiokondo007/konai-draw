// The chat in the app, checked in the real app (docs/superpowers/specs/2026-12-22-chat-design.md §8): started
// headless with a throwaway profile, as the smoke test is, and with a stand-in for Claude Code
// (tests/fixtures/fake-claude.mjs) — or, with --real, the Claude Code of this computer (one small request; needs
// it installed and signed in). `npm run chat-check`, `npm run chat-check -- --real`.
// KONAI_SHOT=<file.png>: a picture of the window with a conversation in it.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
// What an app that ended in the middle of an answer left of its conversations (and a file that is none of them): looked at after the start.
mkdirSync(join(dir, 'profile', 'chat'));
for (const name of ['mcp-1-1.json', 'prompt-1-1.txt', 'mcp-2-2.json', 'prompt-2-2.txt', 'mcp.json', 'keep.txt']) writeFileSync(join(dir, 'profile', 'chat', name), '{}');

const env = { ...process.env, KONAI_PROFILE: join(dir, 'profile'), KONAI_APP_DATA: join(dir, 'profile'), KONAI_CHAT_WORK: dir, KONAI_CHAT_REAL: real ? '1' : '' };
if (real) {
  delete env.KONAI_CLAUDE;
  env.KONAI_CHAT_MODEL ??= 'haiku';
} else {
  env.KONAI_CLAUDE = fake;
  env.FAKE_CLAUDE_LOG = join(dir, 'starts.log');
  env.FAKE_CLAUDE_PIDS = join(dir, 'pids.log');
}
const res = spawnSync(electron, ['--ozone-platform=headless', '--ozone-override-screen-size=1920,1200', 'scripts/chat/main.cjs'], { env, encoding: 'utf8', timeout: real ? 300000 : 180000 });
let failed = res.status !== 0;
// A killed Electron exits 0: a run that ran out of time must still fail.
if (res.error || res.signal) {
  console.log(`FAIL the check did not finish — ${res.error?.message ?? res.signal}`);
  failed = true;
}
const lines = (res.stdout ?? '').split('\n');
process.stdout.write(lines.filter((l) => /^(ok|FAIL|PROBLEMS)/.test(l)).join('\n') + '\n');
// The app that quits as a person quits it is gone with status 0 whatever failed (scripts/chat/main.cjs): a FAIL
// line fails the check, and so does a run that did not reach its last line.
if (lines.some((l) => l.startsWith('FAIL'))) failed = true;
if (!lines.some((l) => l.startsWith('END ')) && !res.error && !res.signal) {
  console.log(`FAIL the check did not reach its end — status ${res.status}${res.stderr ? `: ${res.stderr.trim().split('\n').slice(-3).join(' | ')}` : ''}`);
  failed = true;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; } };
if (!real) {
  // The app is gone: so is every agent it started, within a moment (each wrote its process id when it started).
  // They are waited for, not slept through: the folder they ran in cannot be removed on Windows while one is there.
  const pids = existsSync(env.FAKE_CLAUDE_PIDS) ? readFileSync(env.FAKE_CLAUDE_PIDS, 'utf8').trim().split('\n').map(Number).filter((n) => n > 0) : [];
  let left = pids.filter(alive);
  for (const end = Date.now() + 10000; left.length && Date.now() < end; left = left.filter(alive)) await sleep(50);
  console.log(`${left.length ? 'FAIL' : 'ok  '} no agent is left running when the app is gone — ${left.length ? `still there after 10 s: ${left.join(' ')}` : `${pids.length} started`}`);
  if (left.length) {
    failed = true;
    for (const pid of left) { try { process.kill(pid, 'SIGKILL'); } catch { /* gone meanwhile */ } }
    for (const end = Date.now() + 5000; left.some(alive) && Date.now() < end;) await sleep(50);
  }
}
// What else may hold the folder a moment more (the app's own helpers; with --real, Claude Code's) is waited for
// too: rmSync does not try again a folder that is in use (EBUSY). One that cannot be removed is said, and fails nothing.
for (const end = Date.now() + 10000; ;) {
  try { rmSync(dir, { recursive: true, force: true }); break; } catch (err) {
    if (Date.now() > end) { console.log(`     (the folder of the check could not be removed: ${err.message})`); break; }
    await sleep(200);
  }
}
process.exit(failed ? 1 : 0);
