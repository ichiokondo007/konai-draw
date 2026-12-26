// A conversation with Claude Code (src/main/chatSession.ts) and the chat's places (src/main/chatPaths.ts). The
// agent here is a stand-in that speaks the same lines (tests/fixtures/fake-claude.mjs), started as the real one is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createChatSession } from '../src/main/chatSession.ts';
import type { ChatSession, ChatStart } from '../src/main/chatSession.ts';
import { claudeCandidates, cmdQuote, mcpConfig, relativeDrawing, startCommand, workRoot } from '../src/main/chatPaths.ts';
import type { ChatEvent } from '../src/core/chat.ts';

const FAKE = fileURLToPath(new URL('./fixtures/fake-claude.mjs', import.meta.url));
const until = async (ok: () => boolean, ms = 8000) => { const end = Date.now() + ms; while (!ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 15)); return ok(); };
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const textOf = (events: ChatEvent[]): string => events.flatMap((e) => (e.kind === 'text' ? [e.text] : [])).join('');
const dones = (events: ChatEvent[]) => events.filter((e) => e.kind === 'done');

interface Box { dir: string; events: ChatEvent[]; errors: string[]; session: ChatSession; start: ChatStart; log: string }
function sandbox(run: (box: Box) => Promise<void>, env: Record<string, string> = {}, claude = FAKE) {
  return async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'konai-chat-'));
    const events: ChatEvent[] = [], errors: string[] = [];
    const log = path.join(dir, 'args.log');
    const session = createChatSession({ claude, execPath: process.execPath, env: { ...process.env, FAKE_CLAUDE_LOG: log, ...env }, onEvent: (e) => { events.push(e); }, onError: (t) => { errors.push(t); }, stopGraceMs: 400 });
    const start: ChatStart = { cwd: dir, mcpConfig: path.join(dir, 'mcp.json'), promptFile: path.join(dir, 'prompt.txt'), model: null };
    try { await run({ dir, events, errors, session, start, log }); } finally {
      // The folder is removed once the agent that ran in it is gone: on Windows a folder a program still runs in
      // cannot be removed (EBUSY), and rmSync does not try that again (it does for a folder not yet empty only).
      await session.end();
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  };
}
const starts = (log: string): string[][] => readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as string[]);

test('a request is answered: ready, the words, done — and the agent runs in the folder given, with the arguments', sandbox(async ({ dir, events, errors, session, start, log }) => {
  session.send('こんにちは', start);
  assert.ok(session.running());
  assert.ok(await until(() => dones(events).length === 1));
  assert.equal(textOf(events), '「こんにちは」と聞きました。');
  assert.deepEqual(events[0], { kind: 'state', running: true });
  assert.deepEqual(events[1], { kind: 'ready', sessionId: 'fake-session-1', model: 'fake-model' });
  assert.deepEqual(dones(events), [{ kind: 'done', outcome: 'ok', text: '' }]);
  assert.ok(!session.running());
  assert.equal(session.sessionId(), 'fake-session-1');
  assert.deepEqual(errors, []);
  const args = starts(log)[0];
  assert.deepEqual(args.slice(0, 5), ['-p', '--output-format', 'stream-json', '--input-format', 'stream-json']);
  assert.equal(args[args.indexOf('--mcp-config') + 1], path.join(dir, 'mcp.json'));
  assert.equal(args[args.indexOf('--setting-sources') + 1], '');
  assert.ok(!args.includes('--resume'));
  // Where it runs.
  events.length = 0;
  session.send('cwd', start);
  assert.ok(await until(() => dones(events).length === 1));
  // (By their real paths: a temporary folder is behind a link on macOS — /var is /private/var.)
  assert.equal(realpathSync.native(textOf(events)), realpathSync.native(dir));
}));

test('a second request goes to the same agent, not to a new one', sandbox(async ({ events, session, start, log }) => {
  session.send('一つ目', start);
  assert.ok(await until(() => dones(events).length === 1));
  session.send('二つ目', start);
  assert.ok(await until(() => dones(events).length === 2));
  assert.equal(textOf(events), '「一つ目」と聞きました。「二つ目」と聞きました。');
  assert.equal(starts(log).length, 1);
}));

test('a request while one is under way is not sent', sandbox(async ({ events, session, start }) => {
  session.send('slow', start);
  session.send('二つ目', start);
  await until(() => textOf(events).length > 0);
  session.stop();
  assert.ok(await until(() => dones(events).length === 1));
  await pause(150);
  assert.ok(!textOf(events).includes('二つ目'));
}));

test('lines that come in pieces — letters of several bytes cut in two — are read whole', sandbox(async ({ events, session, start }) => {
  session.send('日本語の文をそのまま', start);
  assert.ok(await until(() => dones(events).length === 1));
  assert.equal(textOf(events), '「日本語の文をそのまま」と聞きました。');
}, { FAKE_CLAUDE_DRIBBLE: '1' }));

test('a question answered yes hands back what was asked for; the tool is done', sandbox(async ({ events, session, start }) => {
  session.send('ask', start);
  assert.ok(await until(() => events.some((e) => e.kind === 'ask')));
  const ask = events.find((e) => e.kind === 'ask');
  assert.ok(ask && ask.kind === 'ask' && ask.question === 'このコマンドを実行してよいですか？' && ask.detail === 'echo hi');
  assert.ok(session.running());
  session.answer('not-asked', true);
  session.answer(ask.requestId, true);
  assert.ok(await until(() => dones(events).length === 1));
  assert.equal(textOf(events), '許可されました: {"command":"echo hi","description":"say hi"}');
  assert.deepEqual(events.filter((e) => e.kind === 'toolDone'), [{ kind: 'toolDone', id: 'tool-ask', failed: false }]);
}));

test('a question answered no: the tool failed, the agent says so', sandbox(async ({ events, session, start }) => {
  session.send('ask', start);
  assert.ok(await until(() => events.some((e) => e.kind === 'ask')));
  session.answer('req-1', false);
  // A second answer to the same question is nobody's.
  session.answer('req-1', true);
  assert.ok(await until(() => dones(events).length === 1));
  assert.equal(textOf(events), '断られました');
  assert.deepEqual(events.filter((e) => e.kind === 'toolDone'), [{ kind: 'toolDone', id: 'tool-ask', failed: true }]);
}));

test('a stop ends the request as stopped, and the next request is answered by the same agent', sandbox(async ({ events, errors, session, start, log }) => {
  session.send('slow', start);
  assert.ok(await until(() => textOf(events).length > 0));
  session.stop();
  assert.ok(await until(() => dones(events).length === 1));
  assert.deepEqual(dones(events), [{ kind: 'done', outcome: 'stopped', text: '' }]);
  assert.ok(!session.running());
  session.send('次', start);
  assert.ok(await until(() => dones(events).length === 2));
  assert.ok(textOf(events).endsWith('「次」と聞きました。'));
  assert.equal(starts(log).length, 1);
  assert.deepEqual(errors, []);
}));

test('a stop while a question is open answers it no', sandbox(async ({ events, session, start }) => {
  session.send('ask', start);
  assert.ok(await until(() => events.some((e) => e.kind === 'ask')));
  session.stop();
  assert.ok(await until(() => dones(events).length === 1));
  assert.equal(textOf(events), '断られました');
}));

test('an agent that does not hear the stop is ended: the request is stopped, and the next one goes on with the conversation', sandbox(async ({ events, errors, session, start, log }) => {
  session.send('deaf', start);
  assert.ok(await until(() => textOf(events).length > 0));
  session.stop();
  assert.ok(await until(() => dones(events).length === 1, 3000));
  assert.deepEqual(dones(events), [{ kind: 'done', outcome: 'stopped', text: '' }]);
  assert.deepEqual(errors, []);
  session.send('次', start);
  assert.ok(await until(() => dones(events).length === 2));
  const again = starts(log)[1];
  assert.equal(again[again.indexOf('--resume') + 1], 'fake-session-1');
}));

test('an agent that dies in a request: why is said, and the next request starts it again, going on with the conversation', sandbox(async ({ events, errors, session, start, log }) => {
  session.send('crash', start);
  assert.ok(await until(() => errors.length === 1));
  assert.match(errors[0], /途中で終了しました（状態 3）/);
  assert.match(errors[0], /fake claude: boom/);
  assert.ok(!session.running());
  assert.deepEqual(dones(events), []);
  session.send('もう一度', start);
  assert.ok(await until(() => dones(events).length === 1));
  assert.ok(textOf(events).endsWith('「もう一度」と聞きました。'));
  assert.equal(starts(log).length, 2);
}));

test('the end: nothing more is told, a question left open is no one\'s, and the agent is gone', sandbox(async ({ events, errors, session, start }) => {
  session.send('ask', start);
  assert.ok(await until(() => events.some((e) => e.kind === 'ask')));
  const told = events.length;
  void session.end();
  session.answer('req-1', true);
  session.send('まだいますか', start);
  await pause(400);
  assert.equal(events.length, told);
  assert.deepEqual(errors, []);
  assert.ok(!session.running());
}));

// (With a time limit, these: an end that is never settled is a failure here, not a run that stands until the job's.)
test('the end is settled once the agent is gone — its folder can be removed then (Windows keeps a folder a program runs in)', { timeout: 30000 }, sandbox(async ({ events, session, start }) => {
  session.send('pid', start);
  assert.ok(await until(() => dones(events).length === 1));
  const pid = Number(textOf(events));
  const alive = (): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };
  assert.ok(pid > 0 && alive());
  const first = session.end();
  // Asked again (as the app does when it quits after a conversation was ended): the same going, not one already over.
  assert.equal(session.end(), first);
  await first;
  assert.ok(!alive());
}));

test('the end of a conversation with no agent, or whose agent has died, is settled at once', { timeout: 30000 }, sandbox(async ({ errors, session, start }) => {
  // At once: well before an agent would be told to end (1.5 s).
  const atOnce = (end: Promise<void>) => Promise.race([end.then(() => 'settled'), pause(500).then(() => 'not settled')]);
  assert.equal(await atOnce(createChatSession({ claude: FAKE, execPath: process.execPath, env: process.env, onEvent: () => undefined, onError: () => undefined }).end()), 'settled');
  session.send('crash', start);
  assert.ok(await until(() => errors.length === 1));
  assert.equal(await atOnce(session.end()), 'settled');
}));

test('an agent that does not end — not with its input closed, not when told to — is killed, and the end is settled', { timeout: 30000 }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'konai-chat-'));
  const events: ChatEvent[] = [];
  const session = createChatSession({ claude: FAKE, execPath: process.execPath, env: { ...process.env, FAKE_CLAUDE_STUBBORN: '1' }, onEvent: (e) => { events.push(e); }, onError: () => undefined, endGraceMs: 300 });
  let pid = 0;
  const alive = (): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };
  try {
    session.send('pid', { cwd: dir, mcpConfig: path.join(dir, 'mcp.json'), promptFile: path.join(dir, 'prompt.txt'), model: null });
    assert.ok(await until(() => dones(events).length === 1));
    pid = Number(textOf(events));
    assert.ok(pid > 0 && alive());
    const from = Date.now();
    await session.end();
    const took = Date.now() - from;
    assert.ok(!alive());
    // Not when its input was closed (it would be gone at once), and before the wait is given up (900 ms): at the
    // first telling on Windows (a kill there: 300 ms), at the kill elsewhere (600 ms).
    assert.ok(took >= 250 && took < 900 + 2000, String(took));
    if (process.platform !== 'win32') assert.ok(took >= 550, String(took));
  } finally {
    if (pid && alive()) process.kill(pid, 'SIGKILL');
    await session.end();
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('a program that is not there: why is said and the request is over', sandbox(async ({ events, errors, session, start }) => {
  session.send('hello', start);
  assert.ok(await until(() => errors.length === 1));
  assert.match(errors[0], /Claude Code を起動できませんでした/);
  assert.ok(!session.running());
  assert.deepEqual(events, []);
}, {}, path.join(tmpdir(), 'no-such-claude-here')));

test('a drawing changed by the agent is written as the MCP server writes it', sandbox(async ({ dir, events, session, start }) => {
  const file = path.join(dir, 'a.konai');
  writeFileSync(file, JSON.stringify({ type: 'konai-draw', version: 2, elements: [] }));
  session.send('draw a.konai', start);
  assert.ok(await until(() => dones(events).length === 1));
  assert.deepEqual(events.filter((e) => e.kind === 'tool').map((e) => (e.kind === 'tool' ? e.line : '')), ['図を編集しています']);
  assert.equal((JSON.parse(readFileSync(file, 'utf8')) as { elements: unknown[] }).elements.length, 1);
}));

// ---- the places ----

test('where Claude Code may be: what KONAI_CLAUDE says, PATH, then its installers\' places', () => {
  assert.deepEqual(claudeCandidates({ platform: 'linux', env: { PATH: '/usr/bin:/home/k/bin', KONAI_CLAUDE: '/x/claude' }, home: '/home/k' }), [
    '/x/claude', '/usr/bin/claude', '/home/k/bin/claude', '/home/k/.local/bin/claude', '/home/k/.claude/local/claude', '/usr/local/bin/claude', '/opt/homebrew/bin/claude', '/home/k/.npm-global/bin/claude',
  ]);
  // No PATH at all (an app started from the desktop): the installers' places still.
  assert.deepEqual(claudeCandidates({ platform: 'darwin', env: {}, home: '/Users/k' }).slice(0, 2), ['/Users/k/.local/bin/claude', '/Users/k/.claude/local/claude']);
  assert.deepEqual(claudeCandidates({ platform: 'win32', env: { Path: 'C:\\Windows;C:\\tools', APPDATA: 'C:\\Users\\k\\AppData\\Roaming' }, home: 'C:\\Users\\k' }), [
    'C:\\Windows\\claude.exe', 'C:\\Windows\\claude.cmd', 'C:\\tools\\claude.exe', 'C:\\tools\\claude.cmd',
    'C:\\Users\\k\\.local\\bin\\claude.exe', 'C:\\Users\\k\\.local\\bin\\claude.cmd', 'C:\\Users\\k\\.claude\\local\\claude.exe', 'C:\\Users\\k\\.claude\\local\\claude.cmd',
    'C:\\Users\\k\\AppData\\Roaming\\npm\\claude.exe', 'C:\\Users\\k\\AppData\\Roaming\\npm\\claude.cmd',
  ]);
  // A folder named twice is looked in once.
  assert.equal(claudeCandidates({ platform: 'linux', env: { PATH: '/home/k/.local/bin:/home/k/.local/bin' }, home: '/home/k' }).filter((f) => f === '/home/k/.local/bin/claude').length, 1);
});

test('the working folder: the repository the drawing lies in, else the drawing\'s folder', () => {
  const p = path.posix, w = path.win32;
  assert.equal(workRoot('/repo/docs/figs/arch.konai', (d) => d === '/repo', p), '/repo');
  assert.equal(workRoot('/repo/docs/figs/arch.konai', (d) => d === '/repo/docs' || d === '/repo', p), '/repo/docs');
  assert.equal(workRoot('/home/k/figs/a.konai', () => false, p), '/home/k/figs');
  assert.equal(workRoot('/a.konai', () => false, p), '/');
  assert.equal(workRoot('C:\\work\\repo\\docs\\a.konai', (d) => d === 'C:\\work\\repo', w), 'C:\\work\\repo');
  assert.equal(relativeDrawing('/repo', '/repo/docs/figs/arch.konai', p), 'docs/figs/arch.konai');
  assert.equal(relativeDrawing('C:\\work\\repo', 'C:\\work\\repo\\docs\\a.konai', w), 'docs/a.konai');
  assert.equal(relativeDrawing('/home/k/figs', '/home/k/figs/a.konai', p), 'a.konai');
});

test('the MCP servers given: konai-draw alone, this program as Node.js on the server\'s script, in the working folder', () => {
  assert.deepEqual(JSON.parse(mcpConfig({ execPath: '/opt/konai-draw/konai-draw', script: '/opt/konai-draw/resources/app.asar/out/mcp.cjs', appDir: '', workDir: '/repo', userData: '/home/k/.config/konai-draw' })), {
    mcpServers: { 'konai-draw': { command: '/opt/konai-draw/konai-draw', args: ['/opt/konai-draw/resources/app.asar/out/mcp.cjs', '--workdir', '/repo'], env: { ELECTRON_RUN_AS_NODE: '1', KONAI_USER_DATA: '/home/k/.config/konai-draw', KONAI_APP_DIR: '' } } },
  });
});

test('how Claude Code is started: a script by this program, a .cmd through the shell, a program as it is', () => {
  assert.deepEqual(startCommand('/t/fake-claude.mjs', '/usr/bin/node'), { command: '/usr/bin/node', prefix: ['/t/fake-claude.mjs'], shell: false, asNode: true });
  assert.deepEqual(startCommand('C:\\Users\\k\\AppData\\Roaming\\npm\\claude.CMD', 'x'), { command: 'C:\\Users\\k\\AppData\\Roaming\\npm\\claude.CMD', prefix: [], shell: true, asNode: false });
  assert.deepEqual(startCommand('/home/k/.local/bin/claude', 'x'), { command: '/home/k/.local/bin/claude', prefix: [], shell: false, asNode: false });
  assert.equal(cmdQuote(''), '""');
  assert.equal(cmdQuote('C:\\Program Files\\a "b".json'), '"C:\\Program Files\\a ""b"".json"');
});
