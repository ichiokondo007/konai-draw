import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTools } from '../src/mcp/tools.ts';
import type { ToolResult } from '../src/mcp/tools.ts';
import { approxMeasure } from '../src/mcp/measure.ts';
import { parse } from '../src/core/scene.ts';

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
      assert.deepEqual(r.warnings, [], name);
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
    assert.deepEqual(counts.wiring, { text: 13, rectangle: 6, arrow: 5, line: 5 });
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
