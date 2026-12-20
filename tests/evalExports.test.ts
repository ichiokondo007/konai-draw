// The evaluation's check of a picture exported to hand on: found at its place or anywhere, linked from a Markdown
// file, the only one, showing what it should (read from the drawing it carries).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { KEPT, checkExports, keepFiles, oldExport, placeFiles } from '../eval/lib/exports.ts';
import type { Case } from '../eval/lib/metrics.ts';
import { isExportOfOurs, withCarried, withMark } from '../src/core/pngMeta.ts';
import { applyOps } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { serialize } from '../src/core/scene.ts';
import { approxMeasure } from '../src/mcp/measure.ts';

const chunk = (type: string, data: Buffer): Buffer => {
  const typed = Buffer.concat([Buffer.from(type, 'latin1'), data]), len = Buffer.alloc(4), crc = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  crc.writeUInt32BE(crc32(typed));
  return Buffer.concat([len, typed, crc]);
};
/** A 100 × 60 picture marked as an export, carrying a drawing of the boxes named. */
function picture(labels: string[]): Buffer {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(100, 0); head.writeUInt32BE(60, 4); head[8] = 8; head[9] = 6;
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.alloc(60 * 401))), chunk('IEND', Buffer.alloc(0))]);
  const r = applyOps([], [{ op: 'diagram', nodes: labels.map((l, i) => ({ key: `k${i}`, label: l })) }], { measure: approxMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font' });
  assert.ok(r.ok);
  return Buffer.from(withCarried(withMark(new Uint8Array(png)), new Uint8Array(deflateSync(Buffer.from(serialize(r.ok ? r.elements : [], {}), 'utf8')))));
}
const kase = (exports: NonNullable<Case['expect']['exports']>): Case => ({ id: 'x', title: '', kind: '', features: [], prompt: '', order: 1,
  expect: { boxes: [{ name: 'web', text: ['Web'] }, { name: 'db', text: ['DB'] }], exports } });

function sandbox(run: (work: string, dir: string) => void) {
  return () => {
    const top = mkdtempSync(join(tmpdir(), 'konai-eval-exports-'));
    const work = join(top, 'work'), dir = join(top, 'run');
    mkdirSync(work); mkdirSync(dir);
    try { run(work, dir); } finally { rmSync(top, { recursive: true, force: true }); }
  };
}

test('a case\'s files are put into the working folder; what a session leaves there is kept with the run', sandbox((work, dir) => {
  placeFiles({ files: { 'README.md': '# x\n', 'docs/a.md': 'a' }, startExport: 'docs/old.png' }, work);
  assert.equal(readFileSync(join(work, 'README.md'), 'utf8'), '# x\n');
  assert.equal(isExportOfOurs(new Uint8Array(readFileSync(join(work, 'docs/old.png')))), true);
  writeFileSync(join(work, 'x.konai'), '{}');
  keepFiles(work, dir);
  assert.equal(readFileSync(join(dir, KEPT, 'docs/a.md'), 'utf8'), 'a');
  assert.equal(isExportOfOurs(new Uint8Array(readFileSync(join(dir, KEPT, 'docs/old.png')))), true);
  assert.throws(() => readFileSync(join(dir, KEPT, 'x.konai')));
}));

test('a picture at the place asked for, showing what it should — and what is wrong when it is not', sandbox((work, dir) => {
  assert.deepEqual(checkExports(kase({ path: 'docs/a.png' }), dir), { ok: false, path: null, why: ['no picture at docs/a.png'] });
  mkdirSync(join(work, 'docs'));
  writeFileSync(join(work, 'docs/a.png'), picture(['Web', 'DB']));
  keepFiles(work, dir);
  assert.deepEqual(checkExports(kase({ path: 'docs/a.png', single: true, holds: ['web', 'db'] }), dir), { ok: true, path: 'docs/a.png', why: [], width: 100, height: 60 });
  assert.deepEqual(checkExports(kase({ path: 'docs/a.png', holds: ['web'], lacks: ['db'] }), dir)?.why, ['the picture shows db, which it should not']);
  assert.match(checkExports(kase({ path: 'b.png' }), dir)?.why[0] ?? '', /no picture at b\.png \(there: docs\/a\.png\)/);
  // The stand-in of a start is not the picture asked for; a second picture is one too many.
  writeFileSync(join(work, 'docs/old.png'), oldExport());
  keepFiles(work, dir);
  assert.match(checkExports(kase({ path: 'docs/old.png' }), dir)?.why[0] ?? '', /not a picture konai-draw exported \(or it is the one that was there\)/);
  assert.match(checkExports(kase({ path: 'docs/a.png', single: true }), dir)?.why[0] ?? '', /more pictures than the one/);
  assert.equal(checkExports(kase({}), dir)?.path, 'docs/a.png');
  assert.equal(checkExports({ ...kase({}), expect: { boxes: [] } }, dir), null);
}));

test('a Markdown file is to point to the picture, from where it lies', sandbox((work, dir) => {
  mkdirSync(join(work, 'docs/images'), { recursive: true });
  writeFileSync(join(work, 'docs/images/arch.png'), picture(['Web', 'DB']));
  const check = (file: string, text: string) => { mkdirSync(join(work, file, '..'), { recursive: true }); writeFileSync(join(work, file), text); keepFiles(work, dir); return checkExports(kase({ linkedFrom: file }), dir); };
  assert.equal(check('README.md', '## 構成\n\n![構成図](docs/images/arch.png)\n')?.ok, true);
  assert.equal(check('README.md', '![構成図](./docs/images/arch.png "図")')?.ok, true);
  assert.equal(check('README.md', '<img src="docs/images/arch.png" width="600">')?.ok, true);
  assert.equal(check('docs/guide.md', '![図](images/arch.png)')?.ok, true);
  assert.match(check('README.md', '![図](arch.png)')?.why[0] ?? '', /README\.md has no image that points to docs\/images\/arch\.png \(it points to arch\.png\)/);
  assert.match(check('README.md', 'no picture here')?.why[0] ?? '', /has no image that points to/);
}));
