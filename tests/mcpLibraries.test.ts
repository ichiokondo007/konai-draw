// Several asset libraries through the MCP server's tools: ids with a library before them, the order of list_icons,
// an icon by its tag or name, the folders an agent is kept to.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTools } from '../src/mcp/tools.ts';
import type { ToolResult } from '../src/mcp/tools.ts';
import { parse } from '../src/core/scene.ts';

const data = (r: ToolResult): Record<string, unknown> => {
  assert.ok(r.ok, r.ok ? '' : r.error);
  const d = r.ok ? r.data : null;
  assert.ok(d && typeof d === 'object');
  return { ...d };
};
const PNG = Buffer.from('89504e470d0a1a0a0000000d494844520000000200000001080600000000000000', 'hex');
interface Icon { id: string; name: string; tags: string[]; library?: string; favorite?: boolean }
const icons = (d: Record<string, unknown>): Icon[] => d.icons as Icon[];

/** Two libraries: the user's `main` (aws/ec2.png, db.png) and `team` (network/router.png starred, network/db.png). */
function sandbox(run: (dir: string, userData: string, top: string) => Promise<void>) {
  return async () => {
    const top = mkdtempSync(join(tmpdir(), 'konai-mcp-libs-'));
    const userData = join(top, '.userdata'), dir = join(top, 'work'), main = join(top, 'main'), team = join(top, 'team');
    for (const d of [userData, dir, join(main, 'aws'), join(team, 'network')]) mkdirSync(d, { recursive: true });
    writeFileSync(join(main, 'aws', 'ec2.png'), PNG);
    writeFileSync(join(main, 'db.png'), PNG);
    writeFileSync(join(main, 'konai-library.json'), JSON.stringify({ items: { 'db.png': { tags: ['database', 'データベース'] } } }));
    writeFileSync(join(main, 'aws', 'konai-library.json'), JSON.stringify({ items: { 'ec2.png': { tags: ['server', 'サーバー'], description: 'a virtual machine' } } }));
    writeFileSync(join(team, 'network', 'router.png'), PNG);
    writeFileSync(join(team, 'network', 'db.png'), PNG);
    writeFileSync(join(team, 'network', 'konai-library.json'), JSON.stringify({ items: { 'router.png': { tags: ['router', 'ルーター'], favorite: true }, 'db.png': { tags: ['storage'] } } }));
    writeFileSync(join(userData, 'settings.json'), JSON.stringify({ libraries: [{ id: 'main', name: '手元', path: main }, { id: 'team', name: 'チーム', path: team }] }));
    try { await run(dir, userData, top); } finally { rmSync(top, { recursive: true, force: true }); }
  };
}

test('list_icons looks in every library; ids of the first are bare, the others carry their library', sandbox(async (dir, userData) => {
  const tools = createTools({ cwd: dir, userDataDir: userData });
  const all = data(await tools.listIcons(''));
  assert.deepEqual(icons(all).map((i) => i.id), ['team:network/router.png', 'db.png', 'aws/ec2.png', 'team:network/db.png'], 'the starred first, then as the libraries are listed');
  assert.deepEqual(icons(all).map((i) => i.library), ['チーム', '手元', '手元', 'チーム']);
  assert.equal(icons(all)[0].favorite, true);
  // Nothing asked for: the tags and the libraries there are come with it.
  assert.deepEqual(all.tags, ['database', 'router', 'server', 'storage', 'サーバー', 'データベース', 'ルーター']);
  assert.deepEqual(all.libraries, [{ id: 'main', name: '手元', icons: 2 }, { id: 'team', name: 'チーム', icons: 2 }]);
  // Asked for: a tag that is the word before a name that has it.
  const db = data(await tools.listIcons('database'));
  assert.deepEqual(icons(db).map((i) => i.id), ['db.png']);
  assert.equal(db.tags, undefined);
  assert.deepEqual(icons(data(await tools.listIcons('db'))).map((i) => i.id), ['db.png', 'team:network/db.png']);
  // One library, by its id or its name.
  assert.deepEqual(icons(data(await tools.listIcons('', undefined, 'team'))).map((i) => i.id), ['team:network/router.png', 'team:network/db.png']);
  assert.deepEqual(icons(data(await tools.listIcons('db', undefined, 'チーム'))).map((i) => i.id), ['team:network/db.png']);
  const none = await tools.listIcons('', undefined, 'nowhere');
  assert.ok(!none.ok && /no library nowhere.*main \(手元\).*team \(チーム\)/.test(none.error));
}));

test('an icon is placed by its id in any library, or by a tag or a name that says which', sandbox(async (dir, userData) => {
  const tools = createTools({ cwd: dir, userDataDir: userData });
  const r = data(await tools.applyOps('d.konai', [{ op: 'diagram', nodes: [
    { key: 'r', label: 'Router', icon: 'team:network/router.png' }, { key: 's', label: 'Server', icon: 'サーバー' }, { key: 'd', label: 'DB', icon: 'aws/ec2.png' }, { key: 'x', label: 'X', icon: 'router' },
  ] }]));
  // What a word was taken for is said.
  assert.deepEqual(r.icons, { 'サーバー': 'aws/ec2.png', router: 'team:network/router.png' });
  const d = parse(readFileSync(join(dir, 'd.konai'), 'utf8'));
  assert.ok(d.ok && d.elements.filter((e) => e.type === 'image').length === 4);
  const bad = await tools.applyOps('d.konai', [{ op: 'create', element: { type: 'image', icon: 'unicorn', x: 0, y: 0 } }]);
  assert.ok(!bad.ok && /no icon unicorn/.test(bad.error) && /list_icons/.test(bad.error));
  // A word two pictures are called, none of them starred: refused with both ids.
  const two = await tools.applyOps('d.konai', [{ op: 'create', element: { type: 'image', icon: 'db', x: 0, y: 0 } }]);
  assert.ok(!two.ok && /icon db names 2 pictures \(db\.png, team:network\/db\.png\)/.test(two.error), two.ok ? '' : two.error);
  const out = await tools.applyOps('d.konai', [{ op: 'create', element: { type: 'image', icon: 'team:../main/db.png', x: 0, y: 0 } }]);
  assert.ok(!out.ok);
}));

test('the folders an agent is kept to: other icons are neither listed nor placed', sandbox(async (dir, userData, top) => {
  writeFileSync(join(dir, 'konai-draw.settings.json'), JSON.stringify({ mcp: { iconFolders: ['aws', 'team:network'] } }));
  const tools = createTools({ cwd: dir, userDataDir: userData });
  assert.deepEqual(icons(data(await tools.listIcons(''))).map((i) => i.id), ['team:network/router.png', 'aws/ec2.png', 'team:network/db.png']);
  const kept = await tools.applyOps('d.konai', [{ op: 'create', element: { type: 'image', icon: 'db.png', x: 0, y: 0 } }]);
  assert.ok(!kept.ok && /db\.png.*aws, team:network/.test(kept.error), kept.ok ? '' : kept.error);
  data(await tools.applyOps('d.konai', [{ op: 'create', element: { type: 'image', icon: 'aws/ec2.png', x: 0, y: 0 } }]));
  void top;
}));

test('a library in the working folder\'s settings: inside that folder only, before the user\'s', sandbox(async (dir, userData, top) => {
  mkdirSync(join(dir, 'icons'));
  writeFileSync(join(dir, 'icons', 'gate.png'), PNG);
  writeFileSync(join(dir, 'konai-draw.settings.json'), JSON.stringify({ libraries: [{ id: 'repo', name: 'このリポジトリ', path: 'icons' }, { id: 'out', name: '外', path: '../team' }, { id: 'abs', name: '絶対', path: join(top, 'team') }] }));
  const tools = createTools({ cwd: dir, userDataDir: userData });
  const all = data(await tools.listIcons(''));
  assert.deepEqual(all.libraries, [{ id: 'repo', name: 'このリポジトリ', icons: 1 }, { id: 'main', name: '手元', icons: 2 }, { id: 'team', name: 'チーム', icons: 2 }]);
  // The folder's library is the first: its ids are bare, the user's carry theirs.
  assert.ok(icons(all).some((i) => i.id === 'gate.png') && icons(all).some((i) => i.id === 'main:db.png'));
  const s = await tools.settings();
  assert.equal(s.problems.filter((p) => /outside the working folder/.test(p)).length, 2);
}));

test('the one folder of before there were several is the library main', async () => {
  const top = mkdtempSync(join(tmpdir(), 'konai-mcp-libs-'));
  try {
    const userData = join(top, '.userdata'), dir = join(top, 'work'), lib = join(top, 'lib');
    for (const d of [userData, dir, lib]) mkdirSync(d);
    writeFileSync(join(lib, 'a.png'), PNG);
    writeFileSync(join(userData, 'library.json'), JSON.stringify({ root: lib }));
    const tools = createTools({ cwd: dir, userDataDir: userData });
    const all = data(await tools.listIcons(''));
    assert.deepEqual(icons(all).map((i) => [i.id, i.library]), [['a.png', undefined]]);
    assert.deepEqual(all.libraries, [{ id: 'main', name: 'lib', icons: 1 }]);
    data(await tools.applyOps('d.konai', [{ op: 'create', element: { type: 'image', icon: 'main:a.png', x: 0, y: 0 } }]));
  } finally { rmSync(top, { recursive: true, force: true }); }
});
