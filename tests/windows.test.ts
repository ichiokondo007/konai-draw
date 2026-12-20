// What Windows (and macOS) ask of the MCP server and of live sync, tested here with Node's own path rules for
// Windows (path.win32): the folder the server works in, whether two paths are one file, names Windows cannot
// hold, files that begin with a byte order mark, and tidying that must not cost a result.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdtempSync, mkdirSync, utimesSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { chooseWorkDir, unusableName } from '../src/mcp/workDir.ts';
import { samePath } from '../src/main/liveState.ts';
import { sweepScratch, tidy } from '../src/mcp/scratch.ts';
import { parse, serialize } from '../src/core/scene.ts';
import { parseSettingsText } from '../src/core/settings.ts';

const win = (over: Partial<Parameters<typeof chooseWorkDir>[0]> = {}) => chooseWorkDir({ argv: ['konai-draw.exe', '--mcp'], env: { SystemRoot: 'C:\\Windows', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local', APPDATA: 'C:\\Users\\me\\AppData\\Roaming', ProgramFiles: 'C:\\Program Files' }, cwd: 'C:\\work\\proj', execPath: 'C:\\Users\\me\\AppData\\Local\\Programs\\konai-draw\\konai-draw.exe', platform: 'win32', ...over }, path.win32);
const nix = (over: Partial<Parameters<typeof chooseWorkDir>[0]> = {}) => chooseWorkDir({ argv: ['node', 'mcp.cjs'], env: {}, cwd: '/home/me/proj', execPath: '/usr/bin/node', platform: 'linux', ...over }, path.posix);

test('the folder the server works in: --workdir, then KONAI_WORKDIR, then the client\'s project folder, then where it was started', () => {
  assert.deepEqual(win(), { dir: 'C:\\work\\proj', from: 'cwd' });
  assert.deepEqual(win({ env: { CLAUDE_PROJECT_DIR: 'D:\\code\\app' } }), { dir: 'D:\\code\\app', from: 'CLAUDE_PROJECT_DIR' });
  assert.deepEqual(win({ env: { CLAUDE_PROJECT_DIR: 'D:\\code\\app', KONAI_WORKDIR: 'D:\\figures' } }), { dir: 'D:\\figures', from: 'KONAI_WORKDIR' });
  assert.deepEqual(win({ argv: ['konai-draw.exe', '--mcp', '--workdir', 'E:\\docs'], env: { KONAI_WORKDIR: 'D:\\figures' } }), { dir: 'E:\\docs', from: '--workdir' });
  assert.deepEqual(win({ argv: ['konai-draw.exe', '--mcp', '--workdir=C:/Users/me/Documents/figures'] }), { dir: 'C:\\Users\\me\\Documents\\figures', from: '--workdir' });
  // A folder written from where the server was started.
  assert.deepEqual(nix({ argv: ['node', 'mcp.cjs', '--workdir', 'docs'] }), { dir: '/home/me/proj/docs', from: '--workdir' });
  assert.deepEqual(nix({ env: { KONAI_WORKDIR: '' , CLAUDE_PROJECT_DIR: '/srv/app' } }), { dir: '/srv/app', from: 'CLAUDE_PROJECT_DIR' });
  const none = win({ argv: ['konai-draw.exe', '--mcp', '--workdir'] });
  assert.ok('error' in none && /--workdir needs a folder/.test(none.error));
});

test('started in a folder of the system (a client that knows no project), the server asks for its folder instead of writing there', () => {
  for (const cwd of ['C:\\Windows\\System32', 'C:\\', 'C:\\Program Files\\Claude', 'C:\\Users\\me\\AppData\\Local\\AnthropicClaude\\app-1.0', 'C:\\Users\\me\\AppData\\Local\\Programs\\konai-draw']) {
    const r = win({ cwd });
    assert.ok('error' in r && r.error.includes('--workdir') && r.error.includes(cwd), cwd);
  }
  for (const cwd of ['/', '/Applications/Claude.app/Contents/MacOS']) {
    const r = chooseWorkDir({ argv: ['konai-draw', '--mcp'], env: {}, cwd, execPath: '/Applications/konai-draw.app/Contents/MacOS/konai-draw', platform: 'darwin' }, path.posix);
    assert.ok('error' in r && r.error.includes('--workdir'), cwd);
  }
  assert.ok('error' in nix({ cwd: '/' }));
  // Said outright, such a folder is the person's own choice.
  assert.deepEqual(win({ cwd: 'C:\\Windows\\System32', env: { KONAI_WORKDIR: 'C:\\' } }), { dir: 'C:\\', from: 'KONAI_WORKDIR' });
  // A home folder and anything below it is a place to work.
  assert.deepEqual(win({ cwd: 'C:\\Users\\me' }), { dir: 'C:\\Users\\me', from: 'cwd' });
  assert.deepEqual(nix({ cwd: '/tmp/x' }), { dir: '/tmp/x', from: 'cwd' });
});

test('two paths are one file: by Windows\' rules whatever the case and the slashes; by case elsewhere unless the system leaves case out', () => {
  assert.equal(samePath('C:\\Work\\a.konai', 'c:\\work\\A.konai', path.win32, true), true);
  assert.equal(samePath('C:/Work/docs/../a.konai', 'C:\\Work\\a.konai', path.win32, true), true);
  assert.equal(samePath('C:\\Work\\a.konai', 'D:\\Work\\a.konai', path.win32, true), false);
  assert.equal(samePath('C:\\Work\\a.konai', 'C:\\Work\\b.konai', path.win32, true), false);
  assert.equal(samePath('/home/me/A.konai', '/home/me/a.konai', path.posix, false), false);
  assert.equal(samePath('/Users/me/A.konai', '/Users/me/a.konai', path.posix, true), true, 'macOS leaves case out');
  assert.equal(samePath('/home/me/x/../a.konai', '/home/me/a.konai', path.posix, false), true);
});

test('names Windows cannot hold are refused in plain words there, and only there', () => {
  for (const name of ['con.konai', 'NUL.konai', 'com1.konai', 'LPT9.png', 'a.txt:x.konai', 'what?.konai', 'a<b>.konai', 'tail .konai', 'dot..konai']) assert.ok(unusableName(name, 'win32'), name);
  for (const name of ['a.konai', '構成図.konai', 'console.konai', 'com10.konai', 'a b.konai', 'v1.2.konai']) assert.equal(unusableName(name, 'win32'), null, name);
  assert.match(unusableName('con.konai', 'win32') ?? '', /Windows keeps the name con/);
  assert.match(unusableName('a.txt:x.konai', 'win32') ?? '', /cannot hold : in a file name/);
  assert.equal(unusableName('a:b.konai', 'linux'), null);
  assert.equal(unusableName('con.konai', 'darwin'), null);
});

test('a file that begins with a byte order mark (saved by an editor of Windows) is read as it is without it', () => {
  const text = serialize([], {});
  const r = parse(`\ufeff${text}`);
  assert.ok(r.ok);
  assert.ok(parse(text.replace(/\n/g, '\r\n')).ok, 'and with Windows\' line ends');
  assert.equal(parseSettingsText('\ufeff{"defaults":{"direction":"LR"}}').ok, true);
});

test('tidying a scratch folder never costs the result; old scratch folders are swept, new ones and others left', async () => {
  // A folder that cannot be taken away (a program still holds a file in it, on Windows): no failure comes of it.
  await tidy('whatever', async () => { throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' }); });
  const top = mkdtempSync(path.join(tmpdir(), 'konai-sweep-test-'));
  try {
    const old = new Date(Date.now() - 3 * 24 * 3600 * 1000);
    for (const name of ['konai-mcp-old1', 'konai-render-old2', 'konai-mcp-render-old3', 'konai-mcp-export-old4', 'konai-mcp-new', 'other-old', 'konai-notes']) mkdirSync(path.join(top, name));
    writeFileSync(path.join(top, 'konai-mcp-old1', 'x'), 'x');
    for (const name of ['konai-mcp-old1', 'konai-render-old2', 'konai-mcp-render-old3', 'konai-mcp-export-old4', 'other-old', 'konai-notes']) utimesSync(path.join(top, name), old, old);
    const gone = await sweepScratch(top, Date.now());
    assert.equal(gone, 4);
    assert.deepEqual(['konai-mcp-old1', 'konai-render-old2', 'konai-mcp-render-old3', 'konai-mcp-export-old4', 'konai-mcp-new', 'other-old', 'konai-notes'].map((n) => existsSync(path.join(top, n))), [false, false, false, false, true, true, true]);
    assert.equal(await sweepScratch(path.join(top, 'no-such-folder'), Date.now()), 0);
  } finally {
    rmSync(top, { recursive: true, force: true });
  }
});

import { createTools } from '../src/mcp/tools.ts';
import { createLiveWatch } from '../src/main/liveWatch.ts';
import { symlinkSync, realpathSync } from 'node:fs';

test('the tools: with no folder to work in every file is refused with the way out; on Windows a name it cannot hold is refused before anything is written', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'konai-win-tools-'));
  try {
    const BOX = [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, labels: { center: 'A' } } }];
    const why = 'konai-draw was started in C:\\Windows\\System32, which is no folder to draw in: say the folder — start the server with --workdir <folder> (or set KONAI_WORKDIR)';
    const none = createTools({ cwd: path.join(dir, 'nowhere'), userDataDir: null, noFolder: why });
    for (const r of [await none.applyOps('a.konai', BOX), await none.describe('a.konai'), await none.exportTo('a.konai', 'a.png')]) assert.ok(!r.ok && r.error === why, JSON.stringify(r));
    const tools = createTools({ cwd: dir, userDataDir: null, platform: 'win32' });
    const con = await tools.applyOps('con.konai', BOX);
    assert.ok(!con.ok && /con\.konai: Windows keeps the name con to itself/.test(con.error));
    const stream = await tools.applyOps('a.txt:x.konai', BOX);
    assert.ok(!stream.ok && /cannot hold : in a file name/.test(stream.error));
    assert.equal(existsSync(path.join(dir, 'con.konai')), false);
    assert.ok((await tools.applyOps('a.konai', BOX)).ok);
    const pic = await tools.exportTo('a.konai', 'what?.png');
    assert.ok(!pic.ok && /cannot hold \? in a file name/.test(pic.error));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a watched file is told of by its real path, whatever way it was opened', async () => {
  const top = mkdtempSync(path.join(tmpdir(), 'konai-win-watch-'));
  const watch = createLiveWatch({ onChange: () => undefined, pollMs: 100000 });
  try {
    mkdirSync(path.join(top, 'real'));
    const text = serialize([], {});
    writeFileSync(path.join(top, 'real', 'a.konai'), text);
    let via = path.join(top, 'real', 'a.konai');
    // Through a link where one can be made (not everywhere on Windows): the real path is told.
    try { symlinkSync(path.join(top, 'real'), path.join(top, 'link'), 'dir'); via = path.join(top, 'link', 'a.konai'); } catch { /* no links here */ }
    await watch.watch(via, text);
    assert.equal(watch.watched(), via);
    assert.equal(watch.real(), realpathSync.native(path.join(top, 'real', 'a.konai')));
    watch.stop();
    assert.equal(watch.real(), null);
  } finally {
    watch.stop();
    rmSync(top, { recursive: true, force: true });
  }
});

import { replaceFile } from '../src/main/replaceFile.ts';
import { readFileSync, readdirSync } from 'node:fs';

test('a file is put in place by a rename that is tried again while another program holds it (Windows), and refused in plain words when it stays held', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'konai-win-replace-'));
  const held = (code: string) => Object.assign(new Error(`${code}: operation not permitted, rename`), { code });
  try {
    const file = path.join(dir, 'a.konai'), tmp = path.join(dir, 'a.konai.tmp');
    // As it is everywhere: the new text in the old one's place, the temporary file gone.
    writeFileSync(file, 'old'); writeFileSync(tmp, 'new');
    await replaceFile(tmp, file);
    assert.deepEqual([readFileSync(file, 'utf8'), readdirSync(dir)], ['new', ['a.konai']]);
    // Held twice, then let go: it goes through, having waited in between.
    writeFileSync(tmp, 'newer');
    let tries = 0;
    const waited: number[] = [];
    const { rename } = await import('node:fs/promises');
    await replaceFile(tmp, file, { rename: async (a, b) => { if (tries++ < 2) throw held(tries === 1 ? 'EPERM' : 'EBUSY'); await rename(a, b); }, wait: async (ms) => { waited.push(ms); } });
    assert.deepEqual([readFileSync(file, 'utf8'), tries, waited.length], ['newer', 3, 2]);
    assert.ok(waited.every((ms) => ms > 0 && ms <= 500));
    // Held for good: said so, the file as it was, no temporary file left.
    writeFileSync(tmp, 'never');
    let asked = 0;
    await assert.rejects(replaceFile(tmp, file, { rename: async () => { asked++; throw held('EACCES'); }, wait: async () => undefined }), /a\.konai is held by another program \(EACCES\): close it there, or wait a moment, and try again/);
    assert.ok(asked >= 4 && asked <= 8, String(asked));
    assert.deepEqual([readFileSync(file, 'utf8'), readdirSync(dir)], ['newer', ['a.konai']]);
    // Anything else is not waited for.
    asked = 0;
    await assert.rejects(replaceFile(path.join(dir, 'gone.tmp'), file, { rename: async () => { asked++; throw held('ENOENT'); }, wait: async () => undefined }), /ENOENT/);
    assert.equal(asked, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

import { readLiveState, writeLiveState, noteAgentWrite, agentWrote } from '../src/main/liveState.ts';

test('the app\'s line and the server\'s notes are found though one side wrote the file by another way to it (a link, a short name)', async () => {
  const top = mkdtempSync(path.join(tmpdir(), 'konai-win-live-'));
  try {
    mkdirSync(path.join(top, 'real'));
    mkdirSync(path.join(top, 'data'));
    writeFileSync(path.join(top, 'real', 'a.konai'), serialize([], {}));
    let via: string;
    try { symlinkSync(path.join(top, 'real'), path.join(top, 'link'), 'dir'); via = path.join(top, 'link', 'a.konai'); } catch { return; }
    const real = realpathSync.native(path.join(top, 'real', 'a.konai')), userData = path.join(top, 'data');
    await writeLiveState(userData, { file: via, revision: 'r1', selected: ['api'], dirty: false, at: Date.now() });
    assert.deepEqual(await readLiveState(userData, real, Date.now()), { revision: 'r1', selected: ['api'], dirty: false });
    await noteAgentWrite(userData, real, 'r2');
    assert.equal(await agentWrote(userData, via, 'r2'), true);
    assert.equal(await agentWrote(userData, path.join(top, 'real', 'b.konai'), 'r2'), false);
  } finally {
    rmSync(top, { recursive: true, force: true });
  }
});
