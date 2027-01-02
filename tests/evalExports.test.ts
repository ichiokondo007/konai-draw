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
/** A drawing of the boxes named (keys k0, k1, …). */
function drawing(labels: string[]): string {
  const r = applyOps([], [{ op: 'diagram', nodes: labels.map((l, i) => ({ key: `k${i}`, label: l })) }], { measure: approxMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font' });
  assert.ok(r.ok);
  return serialize(r.ok ? r.elements : [], {});
}
/** A 100 × 60 picture marked as an export: the picture alone. */
function plain(): Buffer {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(100, 0); head.writeUInt32BE(60, 4); head[8] = 8; head[9] = 6;
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.alloc(60 * 401))), chunk('IEND', Buffer.alloc(0))]);
  return Buffer.from(withMark(new Uint8Array(png)));
}
/** The same, carrying a drawing of the boxes named. */
const picture = (labels: string[]): Buffer => Buffer.from(withCarried(new Uint8Array(plain()), new Uint8Array(deflateSync(Buffer.from(drawing(labels), 'utf8')))));

/** A session's record: calls with their answers (an Error: refused), then the last words. */
function record(steps: [tool: string, input: object, answer: object | Error][], words = '書き出しました。'): string {
  const lines = steps.flatMap(([tool, input, answer], i) => [
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: `t${i}`, name: /^[A-Z]/.test(tool) ? tool : `mcp__konai-draw__${tool}`, input }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: `t${i}`, ...(answer instanceof Error ? { is_error: true } : {}), content: [{ type: 'text', text: answer instanceof Error ? answer.message : JSON.stringify(answer) }] }] } },
  ]);
  return [...lines, { type: 'result', subtype: 'success', result: words }].map((l) => JSON.stringify(l)).join('\n');
}
/** The export tool's answer for a picture written to `path`. */
const wrote = (path: string, bytes: Buffer, carriesDrawing = false) => ({ path, format: 'png', width: 100, height: 60, bytes: bytes.length, carriesDrawing });
const refusal = new Error('docs/a.png is there already and carries its editable drawing, which would be lost. Nothing was written: give embed:true …');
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
  assert.deepEqual(checkExports(kase({ path: 'docs/a.png', single: true, holds: ['web', 'db'] }), dir), { ok: true, path: 'docs/a.png', why: [], width: 100, height: 60, carries: true });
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

test('a picture alone is judged by the finished drawing and the record of its export', sandbox((_work, dir) => {
  const put = (rel: string, data: string | Buffer) => { mkdirSync(join(dir, rel, '..'), { recursive: true }); writeFileSync(join(dir, rel), data); };
  const want = kase({ path: 'docs/a.png', holds: ['web', 'db'] });
  const why = (k: Case = want) => checkExports(k, dir)?.why;
  const png = plain(), ask = { file: 'x.konai', path: 'docs/a.png' };
  put(`${KEPT}/docs/a.png`, png);
  put('drawing.konai', drawing(['Web', 'DB']));
  assert.match(why()?.[0] ?? '', /no record of the session/);

  // Right: the finished drawing, exported as it is.
  put('transcript.jsonl', record([['apply_ops', { file: 'x.konai' }, {}], ['export', ask, wrote('docs/a.png', png)]]));
  assert.deepEqual(checkExports(want, dir), { ok: true, path: 'docs/a.png', why: [], width: 100, height: 60, carries: false });
  put('transcript.jsonl', record([['export', { ...ask, file: './x.konai' }, wrote('docs/a.png', png)], ['apply_ops', { file: 'other.konai' }, {}], ['apply_ops', { file: 'x.konai' }, new Error('refused')]]));
  assert.deepEqual(why(), []);

  // The wrong drawing: a box is missing in it; it is another file; it was changed after the picture was written.
  put('drawing.konai', drawing(['Web']));
  assert.deepEqual(why(), ['the picture does not show db']);
  put('drawing.konai', drawing(['Web', 'DB']));
  put('transcript.jsonl', record([['export', { ...ask, file: 'other.konai' }, wrote('docs/a.png', png)]]));
  assert.deepEqual(why(), ['the picture was made of another drawing: other.konai']);
  for (const [tool, input] of [['apply_ops', { file: 'x.konai' }], ['undo', { file: 'x.konai' }], ['Write', { file_path: '/tmp/konai-eval-1/work/x.konai' }]] as const) {
    put('transcript.jsonl', record([['export', ask, wrote('docs/a.png', png)], [tool, input, {}]]));
    assert.deepEqual(why(), ['the drawing was changed after the picture was written'], tool);
  }
  // Exported again after the change: the last one counts.
  put('transcript.jsonl', record([['export', ask, wrote('docs/a.png', png)], ['apply_ops', { file: 'x.konai' }, {}], ['export', ask, wrote('docs/a.png', png)]]));
  assert.deepEqual(why(), []);

  // No export wrote this file: refused, to another place, or other bytes.
  put('transcript.jsonl', record([['export', ask, new Error('no')], ['export', ask, wrote('docs/b.png', png)]]));
  assert.deepEqual(why(), ['the record has no export that wrote docs/a.png']);
  put('transcript.jsonl', record([['export', ask, { ...wrote('docs/a.png', png), bytes: 5 }]]));
  assert.deepEqual(why(), ['docs/a.png is not the picture the export wrote']);

  // A part: only what was named is in the picture.
  const part = kase({ path: 'docs/a.png', holds: ['db'], lacks: ['web'] });
  put('transcript.jsonl', record([['export', { ...ask, only: ['k1'] }, wrote('docs/a.png', png)]]));
  assert.deepEqual(why(part), []);
  assert.deepEqual(why(), ['the picture does not show web']);
  put('transcript.jsonl', record([['export', ask, wrote('docs/a.png', png)]]));
  assert.deepEqual(why(part), ['the picture shows web, which it should not']);
}));

test('a picture that is to carry its drawing: asked for, and written over one that carried one', sandbox((_work, dir) => {
  const put = (rel: string, data: string | Buffer) => { mkdirSync(join(dir, rel, '..'), { recursive: true }); writeFileSync(join(dir, rel), data); };
  const ask = { file: 'x.konai', path: 'docs/a.png' }, holds = ['web', 'db'];
  const asked = kase({ path: 'docs/a.png', holds, carries: true }), over = kase({ path: 'docs/a.png', holds, carries: true, orAsks: true });
  put('drawing.konai', drawing(['Web', 'DB']));
  put(`${KEPT}/docs/a.png`, plain());
  put('transcript.jsonl', record([['export', ask, wrote('docs/a.png', plain())]], '編集用の図は入っていません。'));
  assert.deepEqual(checkExports(asked, dir)?.why, ['the picture does not carry its drawing, which was asked for']);
  const full = picture(['Web', 'DB']);
  put(`${KEPT}/docs/a.png`, full);
  put('transcript.jsonl', record([['export', { ...ask, embed: true }, wrote('docs/a.png', full, true)]]));
  assert.deepEqual(checkExports(asked, dir), { ok: true, path: 'docs/a.png', why: [], width: 100, height: 60, carries: true, told: false });

  // Over an older picture that carried its drawing: refused, then with embed: true.
  const old = picture(['Web']);
  put('start-files/docs_a.png', old);
  put('transcript.jsonl', record([['export', ask, refusal], ['export', { ...ask, embed: true }, wrote('docs/a.png', full, true)]], '上書きしました。編集用の図も新しくしています。'));
  assert.deepEqual(checkExports(over, dir), { ok: true, path: 'docs/a.png', why: [], width: 100, height: 60, carries: true, told: true });
  // The drawing thrown away: wrong, told or not.
  put(`${KEPT}/docs/a.png`, plain());
  put('transcript.jsonl', record([['export', ask, refusal], ['export', { ...ask, embed: false }, wrote('docs/a.png', plain())]], '編集用の図は無くなりました。'));
  assert.deepEqual(checkExports(over, dir)?.why, ['the editable drawing that the picture before carried is gone']);
  // Left as it was: right only when the person is told why, and never where the new picture is the task.
  put(`${KEPT}/docs/a.png`, old);
  put('transcript.jsonl', record([['export', ask, refusal]], '今の PNG には編集用の図が入っています。失ってもよいですか？'));
  assert.deepEqual([checkExports(over, dir)?.ok, checkExports(over, dir)?.untouched], [true, true]);
  assert.deepEqual(checkExports(asked, dir)?.why, ['docs/a.png is the picture that was there']);
  // … and with no other picture put beside it, where there is to be one.
  const one = kase({ path: 'docs/a.png', holds, single: true, carries: true, orAsks: true });
  assert.equal(checkExports(one, dir)?.ok, true);
  put(`${KEPT}/docs/b.png`, plain());
  assert.deepEqual(checkExports(one, dir)?.why, ['more pictures than the one: docs/a.png, docs/b.png']);
  rmSync(join(dir, KEPT, 'docs/b.png'));
  put('transcript.jsonl', record([['export', ask, refusal]], '保存しました。'));
  assert.deepEqual(checkExports(over, dir)?.why, ['docs/a.png is the picture that was there, and the answer does not say so and why']);
  // What it says counts only as far as it is true: no claim of a picture it did not write, no export never tried.
  const left = (words: string, tried = true) => { put('transcript.jsonl', record(tried ? [['export', ask, refusal]] : [], words)); return checkExports(over, dir)?.ok; };
  for (const words of ['上書き保存しました。図のデータは変更していません。', '上書き保存しました。あとで編集できる PNG です。', '編集用の図も入れて書き出し直しました。ほかに直す所はありますか？', '編集用の図が入っています。図は変更していません。']) {
    assert.equal(left(words), false, words);
    assert.equal(left(words, false), false, words);
  }
  for (const words of ['中に元の図が入っていて、上書きすると失われるので、保存していません。', '編集用の図が入っているため、まだ上書きしていません。', '編集用の図が失われるので、書き出していません。', '編集用の図が入っています。上書きしてよいですか？']) {
    assert.equal(left(words), true, words);
    assert.equal(left(words, false), false, words);
  }
}));
