// What konai-draw writes into every PNG it exports — from the app's menu and from the MCP server alike: the
// mark, and the drawing (compressed) when it is given one; and the drawing read back out of such a PNG.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { carriedDrawing, exportBytes } from '../src/main/pngExport.ts';
import { isExportOfOurs, pngChunks, pngSize } from '../src/core/pngMeta.ts';
import { createTools } from '../src/mcp/tools.ts';
import type { ExportDrawer } from '../src/mcp/tools.ts';

const chunk = (type: string, data: Buffer): Buffer => {
  const typed = Buffer.concat([Buffer.from(type, 'latin1'), data]), len = Buffer.alloc(4), crc = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  crc.writeUInt32BE(crc32(typed));
  return Buffer.concat([len, typed, crc]);
};
const PLAIN = new Uint8Array(Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', Buffer.from('00000002000000010806000000', 'hex')), chunk('IDAT', deflateSync(Buffer.alloc(9))), chunk('IEND', Buffer.alloc(0))]));
const DRAWING = JSON.stringify({ type: 'konai-draw', version: 2, elements: [{ id: 'a', type: 'rectangle', x: 0, y: 0, width: 10, height: 10, labels: { center: '日本語' } }] });

test('a PNG exported with its drawing carries the mark and the drawing; without one, the mark alone', () => {
  const full = exportBytes(PLAIN, DRAWING);
  assert.equal(isExportOfOurs(full), true);
  assert.equal(carriedDrawing(full), DRAWING);
  assert.deepEqual(pngSize(full), { width: 2, height: 1 });
  assert.deepEqual(pngChunks(full)?.map((c) => c.type), ['IHDR', 'tEXt', 'IDAT', 'iTXt', 'IEND']);
  const bare = exportBytes(PLAIN, null);
  assert.equal(isExportOfOurs(bare), true);
  assert.equal(carriedDrawing(bare), null);
  // A picture that is no export of konai-draw's, or no PNG at all, carries nothing.
  assert.equal(carriedDrawing(PLAIN), null);
  assert.equal(carriedDrawing(new Uint8Array([1, 2, 3])), null);
  // Exported again (a picture opened and exported anew) it carries the new drawing, once.
  const again = exportBytes(full, '{"type":"konai-draw","elements":[]}');
  assert.equal(carriedDrawing(again), '{"type":"konai-draw","elements":[]}');
  assert.equal(pngChunks(again)?.filter((c) => c.type === 'iTXt' || c.type === 'tEXt').length, 2);
});

test('a PNG the app exported is one the MCP server\'s export writes over', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'konai-app-png-'));
  try {
    mkdirSync(join(dir, 'docs'));
    writeFileSync(join(dir, 'docs', 'arch.png'), exportBytes(PLAIN, DRAWING));
    writeFileSync(join(dir, 'docs', 'old-app.png'), PLAIN);
    const drawer: ExportDrawer = async () => { const png = exportBytes(PLAIN, null); return { png, info: { width: 2, height: 1, bytes: png.length, scale: 2, lowered: false, elements: 1, carried: false } }; };
    const tools = createTools({ cwd: dir, userDataDir: null, exportDrawer: drawer });
    await tools.applyOps('a.konai', [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, width: 100, height: 60 } }]);
    // (With its drawing in it, it is not lost without a word for it.)
    assert.equal((await tools.exportTo('a.konai', 'docs/arch.png')).ok, false);
    assert.equal(carriedDrawing(new Uint8Array(readFileSync(join(dir, 'docs', 'arch.png')))), DRAWING);
    const r = await tools.exportTo('a.konai', 'docs/arch.png', { embed: false });
    assert.ok(r.ok && (r.data as { replaced?: boolean }).replaced === true);
    assert.equal(carriedDrawing(new Uint8Array(readFileSync(join(dir, 'docs', 'arch.png')))), null, 'the old picture is gone');
    // One written by the app before it marked its pictures is still not written over.
    const old = await tools.exportTo('a.konai', 'docs/old-app.png');
    assert.ok(!old.ok && /did not export it/.test(old.error));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
