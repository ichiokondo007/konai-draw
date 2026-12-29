// The small file through which the app tells an agent's server what a person has open and selected, and the
// server tells the app which changes were its own; and what the server then says: open, selected, userChanges.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LIVE_STATE_FILE, agentWrote, liveLine, noteAgentWrite, readLiveState, tidyLiveState, writeLiveState } from '../src/main/liveState.ts';
import { createTools } from '../src/mcp/tools.ts';
import type { ToolResult } from '../src/mcp/tools.ts';

const data = (r: ToolResult): Record<string, unknown> => { assert.ok(r.ok, r.ok ? '' : r.error); return { ...(r.ok ? r.data as object : {}) }; };
function sandbox(run: (dir: string, userData: string) => Promise<void>) {
  return async () => {
    const top = mkdtempSync(join(tmpdir(), 'konai-live-state-'));
    const dir = join(top, 'work'), userData = join(top, 'userdata');
    mkdirSync(dir); mkdirSync(userData);
    try { await run(dir, userData); } finally { rmSync(top, { recursive: true, force: true }); }
  };
}
const DIAGRAM = [{ op: 'diagram', layout: 'LR', nodes: [{ key: 'web', label: 'Web' }, { key: 'api', label: 'API' }, { key: 'db', label: 'DB' }], edges: [{ from: 'web', to: 'api' }, { from: 'api', to: 'db' }] }];

test('the state file: what is open and selected is written, read while it is fresh, and taken away', sandbox(async (_dir, userData) => {
  const file = '/work/a.konai';
  assert.equal(await readLiveState(userData, file, 1000), null);
  await writeLiveState(userData, { file, revision: 'abc', selected: ['api', 'api>db'], dirty: false, at: 1000 });
  assert.deepEqual(await readLiveState(userData, file, 30000), { revision: 'abc', selected: ['api', 'api>db'], dirty: false });
  assert.equal(await readLiveState(userData, '/work/other.konai', 30000), null, 'another drawing is not open');
  assert.equal(await readLiveState(userData, file, 1000 + 61000), null, 'a line not renewed for a minute is of an app that is gone');
  assert.equal(JSON.parse(readFileSync(join(userData, LIVE_STATE_FILE), 'utf8')).drawings.length, 1);
  await writeLiveState(userData, null);
  assert.equal(await readLiveState(userData, file, 1000), null);
  // A file that is no JSON, or holds something else, is nothing open.
  writeFileSync(join(userData, LIVE_STATE_FILE), 'not json');
  assert.equal(await readLiveState(userData, file, 1000), null);
  assert.equal(await readLiveState(null, file, 1000), null);
}));

test('the server notes what it wrote, so the app can tell an agent\'s change from another', sandbox(async (_dir, userData) => {
  assert.equal(await agentWrote(userData, '/work/a.konai', 'r1'), false);
  await noteAgentWrite(userData, '/work/a.konai', 'r1');
  assert.equal(await agentWrote(userData, '/work/a.konai', 'r1'), true);
  assert.equal(await agentWrote(userData, '/work/a.konai', 'r2'), false);
  assert.equal(await agentWrote(userData, '/work/b.konai', 'r1'), false);
  await noteAgentWrite(userData, '/work/b.konai', 'r9');
  assert.equal(await agentWrote(userData, '/work/a.konai', 'r1'), true, 'the last few are remembered');
  await noteAgentWrite(null, '/work/a.konai', 'r1');
}));

test('describe says that the drawing is open in the app and what the person has selected there', sandbox(async (dir, userData) => {
  const tools = createTools({ cwd: dir, userDataDir: userData });
  const made = data(await tools.applyOps('a.konai', DIAGRAM));
  const plain = data(await tools.describe('a.konai'));
  assert.equal(plain.open, undefined);
  assert.equal(plain.selected, undefined);
  await writeLiveState(userData, { file: join(dir, 'a.konai'), revision: String(made.revision), selected: ['api'], dirty: false, at: Date.now() });
  const seen = data(await tools.describe('a.konai'));
  assert.equal(seen.open, true);
  assert.deepEqual(seen.selected, ['api']);
  // Open with nothing selected: open is said, selected is not.
  await writeLiveState(userData, { file: join(dir, 'a.konai'), revision: String(made.revision), selected: [], dirty: false, at: Date.now() });
  const none = data(await tools.describe('a.konai'));
  assert.deepEqual([none.open, none.selected], [true, undefined]);
  // The server noted its own write for the app.
  assert.equal(await agentWrote(userData, join(dir, 'a.konai'), String(made.revision)), true);
}));

test('what a person changed since the server last wrote is said: by describe, and with the next change', sandbox(async (dir, userData) => {
  const tools = createTools({ cwd: dir, userDataDir: userData });
  data(await tools.applyOps('a.konai', DIAGRAM));
  assert.equal(data(await tools.describe('a.konai')).userChanges, undefined, 'nothing changed since');
  // The person (the app, another tool) changes the file: db is renamed, web taken away, a note added.
  // (A new one each time: a server that wrote the file before would itself be told of the other's changes.)
  const person = { applyOps: (f: string, ops: unknown) => createTools({ cwd: dir, userDataDir: null }).applyOps(f, ops), describe: (f: string) => createTools({ cwd: dir, userDataDir: null }).describe(f) };
  data(await person.applyOps('a.konai', [{ op: 'update', id: 'db', set: { label: 'PostgreSQL' } }, { op: 'delete', ids: ['web', 'web>api'] }, { op: 'create', element: { type: 'note', key: 'memo', x: 0, y: 300, text: 'あとで' } }]));
  // A change written without having looked is held back once, with what the person changed; nothing is applied.
  const held = await tools.applyOps('a.konai', [{ op: 'update', id: 'api', set: { label: 'Gateway' } }]);
  assert.ok(!held.ok && /^the user changed the drawing since your last change — added: memo; changed: db; removed: web, web>api\. Nothing was applied/.test(held.error), held.ok ? '' : held.error);
  const d = data(await tools.describe('a.konai'));
  assert.deepEqual(d.userChanges, { added: ['memo'], changed: ['db'], removed: ['web', 'web>api'] });
  assert.equal((d.elements as { key?: string; labels?: { center?: string } }[]).find((e) => e.key === 'api')?.labels?.center, 'API', 'nothing was applied');
  // Given again it is applied, and the answer says once more what the person had changed.
  const r = data(await tools.applyOps('a.konai', [{ op: 'update', id: 'api', set: { label: 'Gateway' } }]));
  assert.deepEqual(r.notes, ['the user changed the drawing since your last change — added: memo; changed: db; removed: web, web>api (their changes are kept unless your operations wrote over them)']);
  // Said once: after the server wrote again, the two agree.
  assert.equal(data(await tools.describe('a.konai')).userChanges, undefined);
  assert.equal(data(await tools.applyOps('a.konai', [{ op: 'update', id: 'api', set: { label: 'API' } }])).notes, undefined);
  // Having looked first (describe), or naming the revision it saw, an agent's change goes through at once.
  data(await person.applyOps('a.konai', [{ op: 'update', id: 'db', set: { label: 'MySQL' } }]));
  const looked = data(await tools.describe('a.konai'));
  assert.ok(looked.userChanges);
  assert.ok((await tools.applyOps('a.konai', [{ op: 'update', id: 'api', set: { label: 'A' } }])).ok);
  data(await person.applyOps('a.konai', [{ op: 'update', id: 'db', set: { label: 'DB' } }]));
  const rev = String(data(await person.describe('a.konai')).revision);
  assert.ok((await tools.applyOps('a.konai', [{ op: 'update', id: 'api', set: { label: 'B' } }], rev)).ok);
  // Many changes are counted past the first eight of a kind.
  data(await person.applyOps('a.konai', [{ op: 'diagram', layout: 'keep', nodes: Array.from({ length: 11 }, (_, i) => ({ key: `n${i}`, label: `N${i}` })) }]));
  const many = data(await tools.describe('a.konai')).userChanges as { added: string[]; more?: number };
  assert.equal(many.added.length, 8);
  assert.equal(many.more, 3);
}));

// ---- the app's line while it runs, and at its quit ----
const entryOf = (file: string) => ({ file, revision: 'abc', selected: [], dirty: true, at: Date.now() });
const drawingsIn = (userData: string): number => JSON.parse(readFileSync(join(userData, LIVE_STATE_FILE), 'utf8')).drawings.length;
const tmpIn = (userData: string): string => readdirSync(userData).filter((name) => name.endsWith('.tmp')).join(' ');

test('the app\'s line: the last asked for is the last written; no line asked for twice is written once', sandbox(async (_dir, userData) => {
  const line = liveLine(userData);
  line.say([entryOf('/work/a.konai')]);
  line.say([]);
  line.say([entryOf('/work/b.konai')]);
  await line.written();
  assert.equal(JSON.parse(readFileSync(join(userData, LIVE_STATE_FILE), 'utf8')).drawings[0].file, '/work/b.konai');
  line.say([]);
  const once = line.written();
  line.say([]);
  assert.equal(line.written(), once, 'no second write for a line that is taken away already');
  await line.written();
  assert.equal(drawingsIn(userData), 0);
  line.say([entryOf('/work/a.konai')]);
  await line.written();
  assert.equal(drawingsIn(userData), 1, 'a line after none is written again');
  assert.equal(tmpIn(userData), '');
}));

test('the app\'s lines: one for each drawing, each read by its own file; one taken away leaves the others', sandbox(async (_dir, userData) => {
  const line = liveLine(userData);
  line.say([{ ...entryOf('/work/a.konai'), selected: ['a1'] }, { ...entryOf('/work/b.konai'), selected: ['b1'], dirty: false }]);
  await line.written();
  assert.equal(drawingsIn(userData), 2);
  assert.deepEqual(await readLiveState(userData, '/work/a.konai', Date.now()), { revision: 'abc', selected: ['a1'], dirty: true });
  assert.deepEqual(await readLiveState(userData, '/work/b.konai', Date.now()), { revision: 'abc', selected: ['b1'], dirty: false });
  assert.equal(await readLiveState(userData, '/work/c.konai', Date.now()), null);
  line.say([{ ...entryOf('/work/b.konai'), selected: ['b1'] }]);
  await line.written();
  assert.equal(await readLiveState(userData, '/work/a.konai', Date.now()), null);
  assert.deepEqual((await readLiveState(userData, '/work/b.konai', Date.now()))?.selected, ['b1']);
  assert.equal(tmpIn(userData), '');
}));

test('the app quits: the line is taken away at once, and a write asked for just before is never begun', sandbox(async (_dir, userData) => {
  const line = liveLine(userData);
  line.say([entryOf('/work/a.konai')]);
  await line.written();
  // (As at the quit: a write is asked for, and the app is gone before it has begun.)
  line.say([]);
  line.say([entryOf('/work/a.konai')]);
  line.endNow();
  assert.equal(drawingsIn(userData), 0, 'taken away before endNow returns');
  assert.equal(tmpIn(userData), '', 'no temporary file at that moment: the process may be gone right now');
  await line.written();
  assert.equal(drawingsIn(userData), 0, 'the write asked for before is not done afterwards');
  assert.equal(tmpIn(userData), '');
  line.say([entryOf('/work/a.konai')]);
  await line.written();
  assert.equal(drawingsIn(userData), 0, 'nothing is written once the app quits');
  assert.equal(tmpIn(userData), '');
}));

test('the app quits while a write is under way: its line is not put back, its temporary file not left', sandbox(async (_dir, userData) => {
  const line = liveLine(userData);
  line.say([entryOf('/work/a.konai')]);
  // (The write has begun: its temporary file is being written.)
  await new Promise((r) => setImmediate(r));
  line.endNow();
  assert.equal(drawingsIn(userData), 0);
  await line.written();
  assert.equal(drawingsIn(userData), 0, 'the line of the write under way is not put in the file\'s place');
  assert.equal(tmpIn(userData), '');
}));

test('temporary files of the state file left by an app that is gone are taken away at the start; one written just now is not', sandbox(async (_dir, userData) => {
  const now = Date.now(), old = new Date(now - 61000), fresh = new Date(now - 30000);
  const put = (name: string, at: Date): void => { writeFileSync(join(userData, name), '{}'); utimesSync(join(userData, name), at, at); };
  put('live.json.0123abcd.tmp', old);
  put('live.json.89abcdef.tmp', old);
  put('live.json.11112222.tmp', fresh);
  // Not the state file's: left alone, however old.
  put('live.json', old);
  put('live-agent.json.0123abcd.tmp', old);
  put('live.json.0123abcd.tmp.bak', old);
  put('live.json.xyz.tmp', old);
  put('prefs.json.0123abcd.tmp', old);
  mkdirSync(join(userData, 'live.json.aaaabbbb.tmp'));
  utimesSync(join(userData, 'live.json.aaaabbbb.tmp'), old, old);
  await tidyLiveState(userData, now);
  assert.deepEqual(readdirSync(userData).sort(), ['live-agent.json.0123abcd.tmp', 'live.json', 'live.json.0123abcd.tmp.bak', 'live.json.11112222.tmp', 'live.json.aaaabbbb.tmp', 'live.json.xyz.tmp', 'prefs.json.0123abcd.tmp']);
  // A folder that is not there: nothing happens.
  await tidyLiveState(join(userData, 'none'), now);
}));
