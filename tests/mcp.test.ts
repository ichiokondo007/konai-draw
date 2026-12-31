import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTools } from '../src/mcp/tools.ts';
import type { ToolResult } from '../src/mcp/tools.ts';
import { approxMeasure } from '../src/mcp/measure.ts';
import { parse, serialize } from '../src/core/scene.ts';

const data = (r: ToolResult): Record<string, unknown> => {
  assert.ok(r.ok, r.ok ? '' : r.error);
  const d = r.ok ? r.data : null;
  assert.ok(d && typeof d === 'object');
  return { ...d };
};
const rect = (x: number, ref?: string) => ({ op: 'create', ref, element: { type: 'rectangle', x, y: 0, width: 100, height: 60 } });
/** A 2×1 PNG (signature, IHDR; enough for the header and a data URL). */
const PNG = Buffer.from('89504e470d0a1a0a0000000d494844520000000200000001080600000000000000', 'hex');

function sandbox(run: (dir: string, userData: string) => Promise<void>) {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), 'konai-mcp-'));
    const userData = join(dir, '.userdata');
    mkdirSync(userData);
    try { await run(join(dir, 'work'), userData); } finally { rmSync(dir, { recursive: true, force: true }); }
  };
}

test('estimated widths: wide characters take the whole size', () => {
  assert.equal(approxMeasure('ab', 20, 'konai-font'), 24);
  assert.equal(approxMeasure('配線', 20, 'konai-font'), 40);
});

test('apply_ops makes the file; describe reads it back with the same revision', sandbox(async (dir, userData) => {
  mkdirSync(dir);
  const tools = createTools({ cwd: dir, userDataDir: userData });
  const a = data(await tools.applyOps('d.konai', [rect(0, 'a'), rect(300, 'b'), { op: 'connect', from: 'a', to: 'b', fromSide: 'right', toSide: 'left' }]));
  assert.equal(typeof a.revision, 'string');
  const read = parse(readFileSync(join(dir, 'd.konai'), 'utf8'));
  assert.ok(read.ok && read.elements.length === 3);
  const d = data(await tools.describe('d.konai'));
  assert.equal(d.revision, a.revision);
  assert.ok(Array.isArray(d.elements) && d.elements.length === 3);
  assert.deepEqual(d.bounds, { x: 0, y: 0, width: 400, height: 60 });
}));

test('a stale revision is refused and the file is left as it is', sandbox(async (dir, userData) => {
  mkdirSync(dir);
  const tools = createTools({ cwd: dir, userDataDir: userData });
  const first = data(await tools.applyOps('d.konai', [rect(0)]));
  const text = readFileSync(join(dir, 'd.konai'), 'utf8').replace('"x": 0', '"x": 5');
  writeFileSync(join(dir, 'd.konai'), text);
  const r = await tools.applyOps('d.konai', [rect(200)], first.revision);
  assert.ok(!r.ok && /changed/.test(r.error));
  assert.equal(readFileSync(join(dir, 'd.konai'), 'utf8'), text);
}));

test('only .konai files inside the working folder', sandbox(async (dir, userData) => {
  mkdirSync(dir);
  mkdirSync(join(dir, 'e.konai'));
  const tools = createTools({ cwd: dir, userDataDir: userData });
  for (const f of ['x.json', '../d.konai', 'e.konai', '/tmp/elsewhere.konai', 'missing-folder/d.konai', 42]) {
    const r = await tools.applyOps(f, [rect(0)]);
    assert.ok(!r.ok, `${f} was taken`);
  }
}));

test('undo steps back through what this server wrote, and not past a change made elsewhere', sandbox(async (dir, userData) => {
  mkdirSync(dir);
  const tools = createTools({ cwd: dir, userDataDir: userData });
  const file = join(dir, 'd.konai');
  data(await tools.applyOps('d.konai', [rect(0)]));
  const one = readFileSync(file, 'utf8');
  data(await tools.applyOps('d.konai', [rect(300)]));
  data(await tools.undo('d.konai'));
  assert.equal(readFileSync(file, 'utf8'), one);
  data(await tools.undo('d.konai'));
  const empty = parse(readFileSync(file, 'utf8'));
  assert.ok(empty.ok && empty.elements.length === 0);
  assert.equal((await tools.undo('d.konai')).ok, false, 'nothing more to undo');
  data(await tools.applyOps('d.konai', [rect(0)]));
  writeFileSync(file, readFileSync(file, 'utf8').replace('"x": 0', '"x": 7'));
  const r = await tools.undo('d.konai');
  assert.ok(!r.ok && /changed/.test(r.error));
}));

test('icons: found in the library, placed with their picture; paths out of the library refused', sandbox(async (dir, userData) => {
  mkdirSync(dir);
  const lib = join(dir, 'lib');
  mkdirSync(lib);
  writeFileSync(join(lib, 'db.png'), PNG);
  writeFileSync(join(dir, 'secret.png'), PNG);
  writeFileSync(join(userData, 'library.json'), JSON.stringify({ root: lib }));
  const tools = createTools({ cwd: dir, userDataDir: userData });
  const found = data(await tools.listIcons('db'));
  assert.ok(Array.isArray(found.icons) && found.icons.length === 1 && found.icons[0].id === 'db.png');
  const r = data(await tools.applyOps('d.konai', [{ op: 'create', element: { type: 'image', icon: 'db.png', x: 0, y: 0 } }]));
  assert.deepEqual(r.warnings, []);
  const read = parse(readFileSync(join(dir, 'd.konai'), 'utf8'));
  assert.ok(read.ok && Object.keys(read.files).length === 1 && read.elements[0].width === 64 && read.elements[0].height === 32);
  const bad = await tools.applyOps('d.konai', [{ op: 'create', element: { type: 'image', icon: '../secret.png', x: 0, y: 0 } }]);
  assert.ok(!bad.ok);
  const none = createTools({ cwd: dir, userDataDir: join(dir, 'nowhere') });
  const nr = await none.listIcons('db');
  assert.ok(!nr.ok && /library/.test(nr.error));
}));

test('warnings come back with a successful apply', sandbox(async (dir, userData) => {
  mkdirSync(dir);
  const tools = createTools({ cwd: dir, userDataDir: userData });
  const r = data(await tools.applyOps('d.konai', [rect(0), rect(50)]));
  assert.ok(Array.isArray(r.warnings) && r.warnings.length === 1);
}));

test('render starts konai-draw headless: itself inside Electron, else the repository\'s electron with the app folder', async () => {
  const { renderCommand } = await import('../src/mcp/render.ts');
  const inside = renderCommand({ inElectron: true, execPath: '/opt/konai-draw/konai-draw', electronPath: null, appDir: '' }, '/w/a.konai', '/t/a.png', null, 1600, '/t/p');
  assert.equal(inside.cmd, '/opt/konai-draw/konai-draw');
  assert.deepEqual(inside.args, ['--ozone-platform=headless', '--konai-render', '/w/a.konai', '/t/a.png', '--konai-max=1600', '--konai-profile=/t/p']);
  const dev = renderCommand({ inElectron: false, execPath: '/usr/bin/node', electronPath: '/repo/node_modules/electron/dist/electron', appDir: '/repo' }, '/w/a.konai', '/t/a.png', { x: 1, y: 2, width: 30, height: 40 }, 1600, '/t/p');
  assert.equal(dev.cmd, '/repo/node_modules/electron/dist/electron');
  assert.deepEqual(dev.args, ['/repo', '--ozone-platform=headless', '--konai-render', '/w/a.konai', '/t/a.png', '--konai-max=1600', '--konai-profile=/t/p', '--konai-region=1,2,30,40']);
  const devInside = renderCommand({ inElectron: true, execPath: '/repo/node_modules/electron/dist/electron', electronPath: null, appDir: '/repo' }, '/w/a.konai', '/t/a.png', null, 1600, '/t/p');
  assert.deepEqual(devInside.args.slice(0, 2), ['/repo', '--ozone-platform=headless']);
});

test('the two reference diagrams build through the tools with no warnings', async () => {
  const { SAMPLES, sampleOps, sampleWorkspace } = await import('./fixtures/mcp/make.ts');
  const ws = sampleWorkspace();
  try {
    const tools = createTools({ cwd: ws.work, userDataDir: ws.userData });
    const counts: Record<string, Record<string, number>> = {};
    for (const name of SAMPLES) {
      const r = data(await tools.applyOps(`${name}.konai`, sampleOps(name)));
      // The docker figure's one labelled line of three leaving a side has its label across its two neighbours:
      // said since lines over texts are looked for (the figure is the owner's reference and is left as it is).
      const said: string[] = Array.isArray(r.warnings) ? r.warnings.map(String) : [];
      if (name === 'docker') assert.deepEqual(said.map((w) => w.replace(/^(line over text): \S+ (runs over "[^"]*").*$/, '$1 $2')), ['line over text runs over "Scaling (動的)"', 'line over text runs over "Scaling (動的)"']);
      else assert.deepEqual(said, [], name);
      const read = parse(readFileSync(join(ws.work, `${name}.konai`), 'utf8'));
      assert.ok(read.ok);
      counts[name] = {};
      for (const el of read.elements) counts[name][el.type] = (counts[name][el.type] ?? 0) + 1;
      if (name === 'docker') {
        // The frames hold their members; the icons came with their pictures.
        const app = read.elements.find((el) => el.type === 'rectangle' && el.labels?.topRight === 'APP');
        const ws1 = read.elements.find((el) => el.type === 'ellipse' && el.labels?.center?.includes('scale 1'));
        assert.ok(app && ws1 && app.x < ws1.x && app.x + app.width > ws1.x + ws1.width);
        assert.equal(Object.keys(read.files).length, 4);
      }
    }
    assert.deepEqual(counts.wiring, { text: 14, rectangle: 6, arrow: 5, line: 5 });
    assert.ok(counts.docker.arrow === 17 && counts.docker.image === 9 && counts.docker.rectangle === 4 && counts.docker.ellipse === 15, JSON.stringify(counts.docker));
  } finally {
    ws.done();
  }
});

test('apply_ops with layout places what was made at 0, 0; undo puts the file back; a stale revision is refused', sandbox(async (dir, userData) => {
  mkdirSync(dir);
  const tools = createTools({ cwd: dir, userDataDir: userData });
  const box = (ref: string, i: number) => ({ op: 'create', ref, element: { type: 'rectangle', x: i * 10, y: i * 10, labels: { center: ref } } });
  const made = data(await tools.applyOps('d.konai', [box('a', 0), box('b', 1), box('c', 2), { op: 'connect', from: 'a', to: 'b' }, { op: 'connect', from: 'b', to: 'c' }]));
  assert.ok(Array.isArray(made.warnings) && made.warnings.length > 0, 'three boxes partly on top of each other');
  const before = readFileSync(join(dir, 'd.konai'), 'utf8');
  const refs = { ...(made.refs as Record<string, string>) };
  const laid = data(await tools.applyOps('d.konai', [{ op: 'layout', ids: [refs.a, refs.b, refs.c] }], made.revision));
  assert.deepEqual(laid.warnings, []);
  assert.notEqual(laid.revision, made.revision);
  const d = data(await tools.describe('d.konai'));
  const ys = (d.elements as { id: string; y: number }[]).filter((el) => [refs.a, refs.b, refs.c].includes(el.id)).map((el) => el.y);
  assert.ok(ys[0] < ys[1] && ys[1] < ys[2]);
  const stale = await tools.applyOps('d.konai', [{ op: 'layout', ids: [refs.a, refs.b, refs.c], direction: 'LR' }], made.revision);
  assert.equal(stale.ok, false);
  data(await tools.undo('d.konai'));
  assert.equal(readFileSync(join(dir, 'd.konai'), 'utf8'), before);
}));

const DIAGRAM = {
  op: 'diagram', layout: 'LR',
  nodes: [{ key: 'web', label: 'Web' }, { key: 'api1', label: 'API 1' }, { key: 'api2', label: 'API 2' }, { key: 'db', label: 'DB' }],
  edges: [{ from: 'web', to: 'api1' }, { from: 'web', to: 'api2' }, { from: 'api1', to: 'db' }, { from: 'api2', to: 'db' }],
  groups: [{ key: 'app', label: 'APP', members: ['api1', 'api2'] }],
};
type Described = { id: string; key?: string; type: string; x: number; y: number };

test('apply_ops with a diagram makes the file; a second diagram adds to it; describe shows the keys; undo steps back', sandbox(async (dir, userData) => {
  mkdirSync(dir);
  const tools = createTools({ cwd: dir, userDataDir: userData });
  const made = data(await tools.applyOps('d.konai', [DIAGRAM]));
  assert.deepEqual(made.warnings, []);
  const first = readFileSync(join(dir, 'd.konai'), 'utf8');
  const before = data(await tools.describe('d.konai')).elements as Described[];
  assert.deepEqual(before.filter((el) => el.type === 'rectangle').map((el) => el.key).sort(), ['api1', 'api2', 'app', 'db', 'web']);
  assert.ok(before.filter((el) => el.type === 'arrow').every((el) => typeof el.key === 'string' && el.key.includes('>')));
  const added = data(await tools.applyOps('d.konai', [{ op: 'diagram', nodes: [{ key: 'cache', label: 'Redis' }], edges: [{ from: 'api1', to: 'cache' }] }], made.revision));
  assert.deepEqual(added.warnings, []);
  assert.deepEqual(Object.keys(added.refs as object).sort(), ['api1>cache', 'cache']);
  const after = data(await tools.describe('d.konai')).elements as Described[];
  assert.equal(after.length, before.length + 2);
  for (const el of before) assert.equal(after.find((a) => a.key === el.key)?.id, el.id, `${el.key} keeps its id`);
  // A key names an element in any later operation.
  assert.ok((await tools.applyOps('d.konai', [{ op: 'update', id: 'cache', set: { strokeColor: 'red' } }, { op: 'delete', ids: ['api1>cache'] }])).ok);
  data(await tools.undo('d.konai'));
  data(await tools.undo('d.konai'));
  assert.equal(readFileSync(join(dir, 'd.konai'), 'utf8'), first);
}));

test('apply_ops with mermaid: a text makes one element, read beforehand; given again with its key it is changed in place; undo steps back', sandbox(async (dir, userData) => {
  mkdirSync(dir);
  const tools = createTools({ cwd: dir, userDataDir: userData });
  const flow = 'flowchart LR\n  user([User]) --> api[API]';
  const made = data(await tools.applyOps('m.konai', [{ op: 'mermaid', key: 'plan', text: flow }]));
  assert.deepEqual([made.warnings, Object.keys(made.refs as object)], [[], ['plan']]);
  const first = readFileSync(join(dir, 'm.konai'), 'utf8');
  const [was] = data(await tools.describe('m.konai')).elements as (Described & { text: string })[];
  assert.deepEqual([was.type, was.key, was.text], ['mermaid', 'plan', flow]);
  data(await tools.applyOps('m.konai', [{ op: 'mermaid', key: 'plan', text: `${was.text}\n  api --> db[(DB)]` }]));
  const [now, ...more] = data(await tools.describe('m.konai')).elements as (Described & { text: string })[];
  assert.deepEqual([now.id, now.text, more], [was.id, `${flow}\n  api --> db[(DB)]`, []]);
  const changed = readFileSync(join(dir, 'm.konai'), 'utf8');
  const refused = await tools.applyOps('m.konai', [{ op: 'mermaid', key: 'plan', text: 'pie title Pets\n  "Dogs" : 3' }]);
  assert.ok(!refused.ok && /mermaid: pie is not drawn yet/.test(refused.error), JSON.stringify(refused));
  assert.equal(readFileSync(join(dir, 'm.konai'), 'utf8'), changed);
  data(await tools.undo('m.konai'));
  assert.equal(readFileSync(join(dir, 'm.konai'), 'utf8'), first);
}));

test('a text between ``` lines that names a theme is drawn: what is loaded is what is drawn (each theme here is read for the first time)', sandbox(async (dir, userData) => {
  mkdirSync(dir);
  const tools = createTools({ cwd: dir, userDataDir: userData });
  const heads = ["%%{init: {'theme':'forest'}}%%", '---\nconfig:\n  theme: dark\n---'];
  for (const [i, head] of heads.entries()) {
    const made = data(await tools.applyOps('m.konai', [{ op: 'mermaid', key: `plan${i}`, text: `\n\`\`\`mermaid\n${head}\nflowchart LR\n  a --> b\n\`\`\`` }]));
    assert.deepEqual([made.warnings, Object.keys(made.refs as object)], [[], [`plan${i}`]]);
  }
}));

test('a Mermaid diagram in a file that cannot be drawn is in the warnings of describe, of a change elsewhere (counted), of an export and beside a render', sandbox(async (dir, userData) => {
  mkdirSync(dir);
  const exportDrawer = () => Promise.resolve({ png: new Uint8Array([1]), info: { width: 1, height: 1, bytes: 1, scale: 2, lowered: false, elements: 1, carried: false } });
  const tools = createTools({ cwd: dir, userDataDir: userData, exportDrawer });
  data(await tools.applyOps('m.konai', [{ op: 'mermaid', key: 'plan', text: 'flowchart LR\n  a --> b' }, { op: 'create', element: { type: 'rectangle', key: 'box', x: 0, y: 400 } }]));
  assert.equal(data(await tools.exportTo('m.konai', 'm.png')).warnings, undefined);
  assert.deepEqual(await tools.undrawn('m.konai', null), []);
  const text = readFileSync(join(dir, 'm.konai'), 'utf8');
  writeFileSync(join(dir, 'm.konai'), text.replace('a --> b', 'a ->> b'));
  // (A server of its own: nothing it wrote itself was changed by another.)
  const later = createTools({ cwd: dir, userDataDir: userData, exportDrawer });
  const why = /^mermaid not drawn: plan: line 2, column 5: /;
  const one = (warnings: unknown) => { assert.ok(Array.isArray(warnings) && warnings.length === 1, JSON.stringify(warnings)); assert.match(String(warnings[0]), why); };
  one(data(await later.describe('m.konai')).warnings);
  one(data(await later.exportTo('m.konai', 'broken.png')).warnings);
  assert.equal(data(await later.exportTo('m.konai', 'box.png', { only: ['box'] })).warnings, undefined);
  one(await later.undrawn('m.konai', null));
  assert.deepEqual(await later.undrawn('m.konai', { x: 0, y: 390, width: 50, height: 50 }), []);
  assert.equal(data(await later.applyOps('m.konai', [{ op: 'move', ids: ['box'], dx: 5, dy: 0 }])).otherWarnings, 1);
}));

test('apply_ops takes a text changed the way describe shows it, and a style as one word', sandbox(async (dir, userData) => {
  mkdirSync(dir);
  const tools = createTools({ cwd: dir, userDataDir: userData });
  data(await tools.applyOps('w.konai', [{ op: 'diagram', nodes: [{ key: 'a', label: 'Worker' }, { key: 'b', label: 'Queue' }], edges: [{ from: 'a', to: 'b', style: 'dashed' }] }]));
  data(await tools.applyOps('w.konai', [{ op: 'update', id: 'a', set: { labels: { center: 'Worker（旧）' }, style: { strokeColor: '#e03131' } } }, { op: 'update', id: 'a>b', set: { label: 'push' } }]));
  const els = data(await tools.describe('w.konai')).elements as (Described & { labels?: unknown; strokeColor?: string; label?: string })[];
  const a = els.find((el) => el.key === 'a'), line = els.find((el) => el.key === 'a>b');
  assert.deepEqual([a?.labels, a?.strokeColor, line?.label], [{ center: 'Worker（旧）' }, '#e03131', 'push']);
  const file = parse(readFileSync(join(dir, 'w.konai'), 'utf8'));
  assert.equal(file.ok && file.elements.find((el) => el.key === 'a>b')?.strokeStyle, 'dashed');
  const refused = await tools.applyOps('w.konai', [{ op: 'setLabel', id: 'a', text: 'x' }]);
  assert.ok(!refused.ok && /mermaid, sequence, er, swimlane, mindmap, fishbone, json, wireframe, manual, template, theme, paper, label, reorder/.test(refused.error), JSON.stringify(refused));
}));

test("a diagram's direction is saved in the file and used by the next diagram without one", sandbox(async (dir, userData) => {
  mkdirSync(dir);
  const tools = createTools({ cwd: dir, userDataDir: userData });
  const saved = () => { const r = parse(readFileSync(join(dir, 'd.konai'), 'utf8')); return r.ok ? r.appState.diagramDirection : 'unreadable'; };
  const x = async (key: string) => (data(await tools.describe('d.konai')).elements as Described[]).find((el) => el.key === key)?.x ?? NaN;
  data(await tools.applyOps('d.konai', [DIAGRAM]));
  assert.equal(saved(), 'LR');
  data(await tools.applyOps('d.konai', [{ op: 'diagram', nodes: [{ key: 'cache', label: 'Redis' }], edges: [{ from: 'db', to: 'cache' }] }]));
  assert.equal(saved(), 'LR');
  assert.ok((await x('web')) < (await x('db')) && (await x('db')) < (await x('cache')), 'still left to right');
  // A layout operation, and a diagram that moves nothing, leave the saved direction alone.
  data(await tools.applyOps('d.konai', [{ op: 'layout', ids: ['web', 'db', 'cache'], direction: 'TB' }]));
  data(await tools.applyOps('d.konai', [{ op: 'diagram', nodes: [{ key: 'log' }], layout: 'keep' }]));
  assert.equal(saved(), 'LR');
  data(await tools.applyOps('d.konai', [{ op: 'diagram', nodes: [{ key: 'web' }], layout: 'TB' }]));
  assert.equal(saved(), 'TB');
  // A file made without a diagram has none.
  data(await tools.applyOps('plain.konai', [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0 } }]));
  const plain = parse(readFileSync(join(dir, 'plain.konai'), 'utf8'));
  assert.ok(plain.ok && !('diagramDirection' in plain.appState));
}));

test("a diagram's icon is read from the library", sandbox(async (dir, userData) => {
  mkdirSync(dir);
  const lib = join(dir, 'lib');
  mkdirSync(lib);
  writeFileSync(join(lib, 'db.png'), PNG);
  writeFileSync(join(userData, 'library.json'), JSON.stringify({ root: lib }));
  const tools = createTools({ cwd: dir, userDataDir: userData });
  const r = data(await tools.applyOps('d.konai', [{ op: 'diagram', nodes: [{ key: 'db', label: 'mongo', icon: 'db.png' }, { key: 'api' }], edges: [{ from: 'api', to: 'db' }] }]));
  assert.deepEqual(r.warnings, []);
  const read = parse(readFileSync(join(dir, 'd.konai'), 'utf8'));
  assert.ok(read.ok && read.elements.filter((el) => el.type === 'image').length === 1 && Object.keys(read.files).length === 1);
  const bad = await tools.applyOps('d.konai', [{ op: 'diagram', nodes: [{ key: 'x', icon: 'nope.png' }] }]);
  assert.ok(!bad.ok && /nodes\[0\]\.icon/.test(bad.error));
}));

test('render with ids: the command says so only when asked', async () => {
  const { renderCommand } = await import('../src/mcp/render.ts');
  const env = { inElectron: true, execPath: '/opt/konai-draw/konai-draw', electronPath: null, appDir: '' };
  assert.ok(!renderCommand(env, '/w/a.konai', '/t/a.png', null, 1600, '/t/p').args.includes('--konai-ids'));
  assert.ok(!renderCommand(env, '/w/a.konai', '/t/a.png', null, 1600, '/t/p', false).args.includes('--konai-ids'));
  assert.ok(renderCommand(env, '/w/a.konai', '/t/a.png', null, 1600, '/t/p', true).args.includes('--konai-ids'));
});

test('render with ids: the table says what to write for each tag', sandbox(async (dir, userData) => {
  mkdirSync(dir);
  const tools = createTools({ cwd: dir, userDataDir: userData });
  const made = data(await tools.applyOps('d.konai', [DIAGRAM, { op: 'create', ref: 'far text', element: { type: 'text', x: 2000, y: 0, text: 'far away' } }]));
  const table = await tools.idTable('d.konai', null);
  assert.ok(typeof table === 'string');
  const rows = String(table).split('\n').map((r) => r.split('\t'));
  assert.deepEqual(rows[0], ['tag', 'use', 'type', 'text', 'group']);
  assert.equal(rows.length, 1 + 10);
  const web = rows.find((r) => r[0] === 'web');
  assert.deepEqual(web, ['web', 'web', 'rectangle', 'Web', '']);
  const textId = (made.refs as Record<string, string>)['far text'];
  const far = rows.find((r) => r[1] === textId);
  assert.ok(far && far[0] === textId.slice(0, far[0].length) && far[0].length >= 4 && far[0].length < 16 && far[2] === 'text' && far[3] === 'far away');
  // A region lists only what is in it; a file that is not there, or not a drawing, says why.
  const part = String(await tools.idTable('d.konai', { x: 1900, y: -100, width: 400, height: 300 })).split('\n');
  assert.equal(part.length, 2);
  const none = await tools.idTable('../x.konai', null);
  assert.ok(typeof none !== 'string' && /outside/.test(none.error));
}));

test('apply_ops says how many warnings stand elsewhere in the drawing, beside those of what it changed', sandbox(async (dir, userData) => {
  mkdirSync(dir);
  const tools = createTools({ cwd: dir, userDataDir: userData });
  const first = data(await tools.applyOps('w.konai', [
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 0, width: 200, height: 100 } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', x: 150, y: 50, width: 200, height: 100 } },
  ]));
  assert.deepEqual([(first.warnings as string[]).length, first.otherWarnings], [1, undefined]);
  // A change elsewhere: nothing of its own to say, one warning left in the drawing.
  const next = data(await tools.applyOps('w.konai', [{ op: 'create', element: { type: 'text', x: 0, y: 600, text: 'later' } }]));
  assert.deepEqual([next.warnings, next.otherWarnings], [[], 1]);
  // Mended: the count is gone.
  const mended = data(await tools.applyOps('w.konai', [{ op: 'move', ids: ['b'], dx: 300, dy: 0 }]));
  assert.deepEqual([mended.warnings, mended.otherWarnings], [[], undefined]);
}));
