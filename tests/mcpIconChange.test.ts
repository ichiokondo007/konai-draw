// A picture changed through the MCP server's tools: update's icon, and a template's picture slot. (The pictures
// an operation names are read before the operations run: these two ways of naming one are read too.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTools } from '../src/mcp/tools.ts';
import type { ToolResult } from '../src/mcp/tools.ts';
import { parse } from '../src/core/scene.ts';

const data = (r: ToolResult): Record<string, unknown> => { assert.ok(r.ok, r.ok ? '' : r.error); return { ...(r.ok ? r.data as object : {}) }; };
/** PNGs of two sizes (signature and IHDR: enough for the header and a data URL). */
const png = (w: number, h: number): Buffer => Buffer.from(`89504e470d0a1a0a0000000d49484452${w.toString(16).padStart(8, '0')}${h.toString(16).padStart(8, '0')}080600000000000000`, 'hex');

function sandbox(run: (dir: string, userData: string) => Promise<void>) {
  return async () => {
    const top = mkdtempSync(join(tmpdir(), 'konai-mcp-icon-'));
    const dir = join(top, 'work'), userData = join(top, '.userdata'), lib = join(dir, 'lib');
    mkdirSync(lib, { recursive: true });
    mkdirSync(userData);
    writeFileSync(join(lib, 'db.png'), png(2, 1));
    writeFileSync(join(lib, 'web.png'), png(1, 3));
    writeFileSync(join(userData, 'library.json'), JSON.stringify({ root: lib }));
    try { await run(dir, userData); } finally { rmSync(top, { recursive: true, force: true }); }
  };
}
const picture = (dir: string, file: string, key: string) => {
  const read = parse(readFileSync(join(dir, file), 'utf8'));
  assert.ok(read.ok);
  const el = read.elements.find((e) => e.key === key);
  assert.ok(el && el.type === 'image', key);
  return { el, files: Object.keys(read.files).length };
};

test('update with an icon changes a picture through the server — in set, or beside op; a picture there is not is said', sandbox(async (dir, userData) => {
  const tools = createTools({ cwd: dir, userDataDir: userData });
  data(await tools.applyOps('d.konai', [{ op: 'create', element: { type: 'image', key: 'pic', icon: 'db.png', x: 0, y: 0 } }]));
  const was = picture(dir, 'd.konai', 'pic').el;
  data(await tools.applyOps('d.konai', [{ op: 'update', id: 'pic', set: { icon: 'web.png' } }]));
  const now = picture(dir, 'd.konai', 'pic').el;
  assert.notEqual(now.fileId, was.fileId);
  assert.ok(now.height > now.width, 'the new picture\'s own proportions');
  data(await tools.applyOps('d.konai', [{ op: 'update', key: 'pic', icon: 'db.png' }]));
  assert.equal(picture(dir, 'd.konai', 'pic').el.fileId, was.fileId);
  const none = await tools.applyOps('d.konai', [{ op: 'update', id: 'pic', set: { icon: 'nothing.png' } }]);
  assert.ok(!none.ok && /no icon nothing\.png/.test(none.error), none.ok ? '' : none.error);
}));

test('a template\'s picture slot is filled through the server with a picture of the libraries', sandbox(async (dir, userData) => {
  const tools = createTools({ cwd: dir, userDataDir: userData });
  // A template of the working folder: a picture and a box, the picture a slot.
  data(await tools.applyOps('t.konai', [{ op: 'create', element: { type: 'image', key: 'logo', icon: 'db.png', x: 0, y: 0 } }, { op: 'create', element: { type: 'rectangle', key: 'name', x: 0, y: 100, labels: { center: '名前' } } }]));
  const doc = JSON.parse(readFileSync(join(dir, 't.konai'), 'utf8'));
  doc.template = { name: '絵つき', description: 'a picture and a name', slots: [{ key: 'logo', hint: 'the picture', what: 'icon' }, { key: 'name', hint: 'the name' }] };
  mkdirSync(join(dir, 'konai-draw.templates'));
  writeFileSync(join(dir, 'konai-draw.templates', 'with-picture.konai'), JSON.stringify(doc));
  const was = picture(dir, 't.konai', 'logo').el;
  data(await tools.applyOps('d.konai', [{ op: 'template', id: 'with-picture', fill: { logo: 'web.png', name: '受付' } }]));
  const placed = picture(dir, 'd.konai', 'logo');
  assert.notEqual(placed.el.fileId, was.fileId);
  assert.ok(placed.el.height > placed.el.width);
}));
