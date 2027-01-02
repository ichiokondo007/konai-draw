import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tryServer } from '../src/main/aiTry.ts';
import type { AiTried } from '../src/konai-api.ts';

const SERVER = (name: string, tool: string): string => `
  let rest = '';
  process.stdin.on('data', (d) => { rest += d; for (let i; (i = rest.indexOf('\\n')) >= 0;) { const m = JSON.parse(rest.slice(0, i)); rest = rest.slice(i + 1);
    if (m.id === 1) console.log('a line that is no message\\n' + JSON.stringify({ jsonrpc: '2.0', id: 1, result: { serverInfo: { name: '${name}' } } }));
    if (m.id === 2) console.log(JSON.stringify({ jsonrpc: '2.0', id: 2, result: { tools: [{ name: '${tool}' }, { name: 'render' }] } })); } });`;
const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** A try of a server made of these lines; `pid`: the one it wrote into the file it was given. */
async function tried(code: string, env: NodeJS.ProcessEnv = process.env): Promise<{ came: AiTried; pids: number[] }> {
  const dir = mkdtempSync(join(tmpdir(), 'konai-try-')), script = join(dir, '図 s.cjs'), note = join(dir, 'pids');
  try {
    writeFileSync(script, `const fs = require('node:fs'); const note = process.argv[2]; fs.writeFileSync(note, process.pid + '\\n');\n${code}`);
    const came = await tryServer({ command: process.execPath, args: [script, note], cwd: dir, env, platform: process.platform, answerMs: 4000, endMs: 1000 });
    return { came, pids: existsSync(note) ? readFileSync(note, 'utf8').trim().split('\n').map(Number) : [] };
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
}
async function gone(pids: readonly number[]): Promise<boolean> {
  for (const end = Date.now() + 5000; pids.some(alive) && Date.now() < end;) await new Promise((r) => setTimeout(r, 50));
  const left = pids.filter(alive);
  // (Not left to run on, nor to keep this test from ending, when the check fails.)
  for (const pid of left) try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ }
  return pids.length > 0 && left.length === 0;
}

test('a konai-draw that answers with its tools works, and is ended', async () => {
  const { came, pids } = await tried(SERVER('konai-draw', 'apply_ops'));
  assert.deepEqual(came, { ok: true, tools: 2 });
  assert.ok(await gone(pids));
});

test('one that never answers, and will not end, is stopped with what it started', async () => {
  const { came, pids } = await tried(`process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);
    const c = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }); fs.appendFileSync(note, c.pid + '\\n');`);
  assert.equal(!came.ok && came.why, 'silent');
  assert.equal(pids.length, 2);
  assert.ok(await gone(pids));
});

test('what went wrong is told apart', async () => {
  const why = async (code: string): Promise<string> => { const { came } = await tried(code); return came.ok ? 'ok' : `${came.why}: ${came.detail}`; };
  assert.match(await why(`console.error('connection refused'); process.exit(3);`), /^ended: connection refused/);
  assert.match(await why(`console.error('dlopen(): error loading libfuse.so.2'); process.exit(127);`), /^fuse: /);
  assert.match(await why(SERVER('another', 'apply_ops')), /^other: /);
  assert.match(await why(SERVER('konai-draw', 'nothing')), /^other: /);
  const missing = await tryServer({ command: join(tmpdir(), 'konai-not-there', 'konai-draw'), args: [], cwd: tmpdir(), env: process.env, platform: process.platform });
  assert.equal(!missing.ok && missing.why, 'missing');
});

test('it gets only what an AI hands on: no display, nothing of this app\'s own', async () => {
  const { came } = await tried(`console.error(JSON.stringify([process.env.DISPLAY, process.env.ELECTRON_RUN_AS_NODE, !!(process.env.PATH ?? process.env.Path)])); process.exit(1);`, { ...process.env, DISPLAY: ':9', ELECTRON_RUN_AS_NODE: '1' });
  assert.equal(!came.ok && came.detail, '[null,null,true]');
});
