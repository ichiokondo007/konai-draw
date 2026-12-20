// The small file through which the app tells an agent's server what a person has open and selected, and the
// server tells the app which changes were its own; and what the server then says: open, selected, userChanges.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LIVE_STATE_FILE, agentWrote, noteAgentWrite, readLiveState, writeLiveState } from '../src/main/liveState.ts';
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
  const person = createTools({ cwd: dir, userDataDir: null });
  data(await person.applyOps('a.konai', [{ op: 'update', id: 'db', set: { label: 'PostgreSQL' } }, { op: 'delete', ids: ['web', 'web>api'] }, { op: 'create', element: { type: 'note', key: 'memo', x: 0, y: 300, text: 'あとで' } }]));
  const d = data(await tools.describe('a.konai'));
  assert.deepEqual(d.userChanges, { added: ['memo'], changed: ['db'], removed: ['web', 'web>api'] });
  const r = data(await tools.applyOps('a.konai', [{ op: 'update', id: 'api', set: { label: 'Gateway' } }]));
  assert.deepEqual(r.notes, ['the user changed the drawing since your last change — added: memo; changed: db; removed: web, web>api (keep their changes; describe shows the drawing as it is)']);
  // Said once: after the server wrote again, the two agree.
  assert.equal(data(await tools.describe('a.konai')).userChanges, undefined);
  assert.equal(data(await tools.applyOps('a.konai', [{ op: 'update', id: 'api', set: { label: 'API' } }])).notes, undefined);
  // Many changes are counted past the first eight of a kind.
  data(await person.applyOps('a.konai', [{ op: 'diagram', layout: 'keep', nodes: Array.from({ length: 11 }, (_, i) => ({ key: `n${i}`, label: `N${i}` })) }]));
  const many = data(await tools.describe('a.konai')).userChanges as { added: string[]; more?: number };
  assert.equal(many.added.length, 8);
  assert.equal(many.more, 3);
}));
