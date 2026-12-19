// What the MCP server takes from the settings files: themes, the defaults, the picture's size, the words added
// to its instructions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTools } from '../src/mcp/tools.ts';
import type { ToolResult } from '../src/mcp/tools.ts';
import { settingsGuide } from '../src/mcp/guide.ts';
import { parse } from '../src/core/scene.ts';
import { emptySettings } from '../src/core/settings.ts';

const data = (r: ToolResult): Record<string, unknown> => {
  assert.ok(r.ok, r.ok ? '' : r.error);
  const d = r.ok ? r.data : null;
  assert.ok(d && typeof d === 'object');
  return { ...d };
};
function sandbox(run: (dir: string, userData: string) => Promise<void>) {
  return async () => {
    const top = mkdtempSync(join(tmpdir(), 'konai-mcp-settings-'));
    const userData = join(top, '.userdata'), dir = join(top, 'work');
    mkdirSync(userData); mkdirSync(dir);
    try { await run(dir, userData); } finally { rmSync(top, { recursive: true, force: true }); }
  };
}
const read = (dir: string, name = 'd.konai') => {
  const r = parse(readFileSync(join(dir, name), 'utf8'));
  assert.ok(r.ok);
  return r;
};
const two = { op: 'diagram', nodes: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }], edges: [{ from: 'a', to: 'b' }] };
const OWN = { id: 'team', name: 'チーム', background: '#fafafa', roles: { box: { strokeColor: '#112233', backgroundColor: '#ddeeff', fillStyle: 'solid' } } };

test('a theme named in an operation is kept with the file, with its paper; later calls draw in it', sandbox(async (dir, userData) => {
  const tools = createTools({ cwd: dir, userDataDir: userData });
  const first = data(await tools.applyOps('d.konai', [{ ...two, theme: 'pop' }]));
  assert.equal(first.theme, 'pop');
  let d = read(dir);
  assert.equal(d.appState.theme, 'pop');
  assert.equal(d.appState.viewBackgroundColor, '#ffffff');
  assert.equal(d.elements.find((e) => e.key === 'a')?.backgroundColor, '#b3e3fc');
  // The next call names no theme: what it makes is in the file's.
  data(await tools.applyOps('d.konai', [{ op: 'create', element: { type: 'rectangle', key: 'c', x: 0, y: 400 } }]));
  d = read(dir);
  assert.equal(d.elements.find((e) => e.key === 'c')?.backgroundColor, '#b3e3fc');
  assert.equal(data(await tools.describe('d.konai')).theme, 'pop');
}));

test('the default theme of the settings is laid on a new drawing; the folder\'s file goes over the user\'s', sandbox(async (dir, userData) => {
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ defaults: { theme: 'mono', direction: 'LR' }, themes: [OWN] }));
  const tools = createTools({ cwd: dir, userDataDir: userData });
  data(await tools.applyOps('user.konai', [two]));
  let d = read(dir, 'user.konai');
  assert.equal(d.appState.theme, 'mono');
  assert.equal(d.appState.diagramDirection, 'LR');
  const [a, b] = ['a', 'b'].map((k) => d.elements.find((e) => e.key === k));
  assert.ok(a && b && b.x > a.x && b.y === a.y, 'left to right');
  // The user's own theme, by its name too.
  data(await tools.applyOps('own.konai', [{ ...two, theme: 'チーム' }]));
  d = read(dir, 'own.konai');
  assert.equal(d.appState.theme, 'team');
  assert.equal(d.appState.viewBackgroundColor, '#fafafa');
  assert.equal(d.elements.find((e) => e.key === 'a')?.strokeColor, '#112233');
  // The folder's file: read at every call, and it wins.
  writeFileSync(join(dir, 'konai-draw.settings.json'), JSON.stringify({ defaults: { theme: 'spec' } }));
  data(await tools.applyOps('folder.konai', [two]));
  d = read(dir, 'folder.konai');
  assert.equal(d.appState.theme, 'spec');
  assert.equal(d.appState.diagramDirection, 'LR');
}));

test('a drawing that has things and no theme stays as it is under a default theme', sandbox(async (dir, userData) => {
  const tools = createTools({ cwd: dir, userDataDir: userData });
  data(await tools.applyOps('d.konai', [two]));
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ defaults: { theme: 'pop' } }));
  data(await tools.applyOps('d.konai', [{ op: 'create', element: { type: 'rectangle', key: 'c', x: 0, y: 400 } }]));
  const d = read(dir);
  assert.equal(d.appState.theme, undefined);
  assert.equal(d.elements.find((e) => e.key === 'c')?.backgroundColor, 'transparent');
}));

test('without settings a drawing is as it always was', sandbox(async (dir, userData) => {
  const tools = createTools({ cwd: dir, userDataDir: userData });
  data(await tools.applyOps('d.konai', [two]));
  const d = read(dir);
  assert.equal(d.appState.theme, undefined);
  assert.equal(d.appState.viewBackgroundColor, '#ffffff');
  const s = await tools.settings();
  assert.deepEqual(s.settings, emptySettings());
  assert.deepEqual(s.problems, []);
}));

test('a settings file that cannot be read is said and passed over', sandbox(async (dir, userData) => {
  writeFileSync(join(userData, 'settings.json'), '{ not json');
  writeFileSync(join(dir, 'konai-draw.settings.json'), JSON.stringify({ mcp: { renderMaxSide: 800, instructions: 'Labels in Japanese.' } }));
  const tools = createTools({ cwd: dir, userDataDir: userData });
  const s = await tools.settings();
  assert.equal(s.problems.length, 1);
  assert.match(s.problems[0], /settings\.json/);
  assert.equal(s.settings.mcp.renderMaxSide, 800);
  data(await tools.applyOps('d.konai', [two]));
}));

test('the instructions say the themes, the default, the fonts and the user\'s own words', () => {
  const none = settingsGuide(emptySettings());
  assert.match(none, /standard \(標準\)/);
  assert.match(none, /pop \(ポップ\)/);
  assert.match(none, /\{op:"theme", name/);
  assert.match(none, /klee-one/);
  assert.doesNotMatch(none, /default theme of this setup/);
  const s = emptySettings();
  s.defaults.theme = 'spec';
  s.defaults.direction = 'LR';
  s.themes.push({ id: 'team', name: 'チーム', description: '社内の色', roles: {} });
  s.fonts = { order: ['yomogi'], hidden: ['klee-one'] };
  s.mcp.instructions = 'Labels in Japanese.';
  const g = settingsGuide(s);
  assert.match(g, /team \(チーム\): 社内の色/);
  assert.match(g, /new drawing.*spec/);
  assert.match(g, /LR/);
  assert.doesNotMatch(g, /klee-one \(/);
  assert.ok(g.indexOf('yomogi (') < g.indexOf('konai-font ('), 'the order the user gave');
  assert.match(g, /Labels in Japanese\./);
});
