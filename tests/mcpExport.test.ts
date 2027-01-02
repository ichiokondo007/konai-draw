// The export tool of the MCP server, without konai-draw (a stand-in draws the picture): where it may write, what
// it writes over, what it answers and refuses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, symlinkSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync, crc32 as zcrc } from 'node:zlib';
import { createTools } from '../src/mcp/tools.ts';
import type { ExportDrawer, ToolResult } from '../src/mcp/tools.ts';
import { isExportOfOurs, withMark } from '../src/core/pngMeta.ts';
import { carriedDrawing, exportBytes } from '../src/main/pngExport.ts';
import { SVG_MARK } from '../src/core/svgContext.ts';

const chunk = (type: string, data: Buffer): Buffer => {
  const typed = Buffer.concat([Buffer.from(type, 'latin1'), data]), len = Buffer.alloc(4), crc = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  crc.writeUInt32BE(zcrc(typed));
  return Buffer.concat([len, typed, crc]);
};
/** A small PNG that is nobody's export. */
const PLAIN = new Uint8Array(Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', Buffer.from('00000002000000010806000000', 'hex')), chunk('IDAT', deflateSync(Buffer.alloc(9))), chunk('IEND', Buffer.alloc(0))]));
const asked: unknown[] = [];
/** Draws nothing: the marked small PNG, and says what it was asked. */
const drawer: ExportDrawer = async (_file, options) => {
  asked.push(options);
  const png = withMark(PLAIN);
  return { png, info: { width: 2, height: 1, bytes: png.length, scale: 2, lowered: false, elements: 1, carried: false } };
};
const data = (r: ToolResult): Record<string, unknown> => { assert.ok(r.ok, r.ok ? '' : r.error); return { ...(r.ok ? r.data as object : {}) }; };
const refused = (r: ToolResult): string => { assert.equal(r.ok, false); return r.ok ? '' : r.error; };
const BOX = [{ op: 'create', element: { type: 'rectangle', key: 'a', x: 0, y: 0, width: 120, height: 60, labels: { center: 'A' } } }];

function sandbox(run: (dir: string, top: string) => Promise<void>) {
  return async () => {
    const top = mkdtempSync(join(tmpdir(), 'konai-mcp-export-'));
    const dir = join(top, 'work');
    mkdirSync(dir);
    try { await run(dir, top); } finally { rmSync(top, { recursive: true, force: true }); }
  };
}

test('export writes the picture inside the working folder, making its folders, and answers with what it is — no image', sandbox(async (dir) => {
  const tools = createTools({ cwd: dir, userDataDir: null, exportDrawer: drawer });
  await tools.applyOps('a.konai', BOX);
  const r = data(await tools.exportTo('a.konai', 'docs/images/a.png', { scale: 3 }));
  assert.deepEqual(r, { path: 'docs/images/a.png', format: 'png', width: 2, height: 1, bytes: withMark(PLAIN).length, scale: 2, carriesDrawing: false });
  assert.equal(isExportOfOurs(new Uint8Array(readFileSync(join(dir, 'docs/images/a.png')))), true);
  assert.deepEqual(asked.at(-1), { scale: 3, padding: 16, background: null, only: null, embed: false, format: 'png' });
  // No temporary file is left beside it.
  assert.deepEqual(readdirSync(join(dir, 'docs/images')), ['a.png']);
}));

test('a picture konai-draw exported is written over; anybody else\'s file is not, and another name is offered', sandbox(async (dir) => {
  const tools = createTools({ cwd: dir, userDataDir: null, exportDrawer: drawer });
  await tools.applyOps('a.konai', BOX);
  data(await tools.exportTo('a.konai', 'a.png'));
  assert.equal(data(await tools.exportTo('a.konai', 'a.png')).replaced, true);
  writeFileSync(join(dir, 'photo.png'), PLAIN);
  writeFileSync(join(dir, 'notes.png'), 'not a picture at all');
  assert.match(refused(await tools.exportTo('a.konai', 'photo.png')), /photo\.png is there already and konai-draw did not export it.*"photo-diagram\.png"/);
  assert.match(refused(await tools.exportTo('a.konai', 'notes.png')), /did not export it/);
  assert.deepEqual(new Uint8Array(readFileSync(join(dir, 'photo.png'))), PLAIN);
  // The name offered is free: one taken is passed over.
  writeFileSync(join(dir, 'photo-diagram.png'), PLAIN);
  assert.match(refused(await tools.exportTo('a.konai', 'photo.png')), /"photo-diagram-2\.png"/);
}));

test('export refuses a place outside the working folder (by a path or by a link), another kind of file, an empty drawing, options that cannot be', sandbox(async (dir, top) => {
  const tools = createTools({ cwd: dir, userDataDir: null, exportDrawer: drawer });
  await tools.applyOps('a.konai', BOX);
  const before = asked.length;
  assert.match(refused(await tools.exportTo('a.konai', '../out.png')), /outside the working folder/);
  assert.match(refused(await tools.exportTo('a.konai', join(top, 'out.png'))), /outside the working folder/);
  mkdirSync(join(top, 'elsewhere'));
  // (Links: where the system lets none be made — Windows without its developer mode — this part is passed over.)
  const linked = (target: string, at: string, kind: 'dir' | 'file'): boolean => { try { symlinkSync(target, at, kind); return true; } catch { return false; } };
  if (linked(join(top, 'elsewhere'), join(dir, 'link'), 'dir')) {
    assert.match(refused(await tools.exportTo('a.konai', 'link/out.png')), /outside the working folder/);
    assert.match(refused(await tools.exportTo('a.konai', 'link/deeper/out.png')), /outside the working folder/);
  }
  writeFileSync(join(top, 'elsewhere', 'x.png'), withMark(PLAIN));
  if (linked(join(top, 'elsewhere', 'x.png'), join(dir, 'ln.png'), 'file')) assert.match(refused(await tools.exportTo('a.konai', 'ln.png')), /not a regular file/);
  assert.match(refused(await tools.exportTo('a.konai', 'a.jpg')), /must end in \.png or \.svg/);
  assert.match(refused(await tools.exportTo('a.konai', 'a.konai')), /the drawing itself is the \.konai file/);
  assert.match(refused(await tools.exportTo('a.konai', 'README.md')), /must end in \.png/);
  assert.match(refused(await tools.exportTo('a.konai', '')), /path must be where to write/);
  writeFileSync(join(dir, 'file'), 'x');
  assert.match(refused(await tools.exportTo('a.konai', 'file/a.png')), /is a file, not a folder/);
  assert.match(refused(await tools.exportTo('none.konai', 'a.png')), /nothing in it yet: draw it first/);
  assert.match(refused(await tools.exportTo('a.konai', 'a.png', { scale: 10 })), /scale must be a number from 1 to 4/);
  assert.equal(asked.length, before, 'nothing was drawn for a refusal');
  assert.equal(existsSync(join(top, 'out.png')) || existsSync(join(top, 'elsewhere', 'out.png')), false);
}));

test('what is worth knowing comes as notes: warnings left in the drawing, a scale lowered, a drawing not carried', sandbox(async (dir) => {
  const low: ExportDrawer = async () => ({ png: withMark(PLAIN), info: { width: 8000, height: 10, bytes: 1, scale: 0.5, lowered: true, elements: 2, carried: false, notCarried: 'blur' } });
  const tools = createTools({ cwd: dir, userDataDir: null, exportDrawer: low });
  await tools.applyOps('a.konai', [...BOX, { op: 'create', element: { type: 'rectangle', key: 'b', x: 30, y: 20, width: 120, height: 60, labels: { center: 'B' } } }]);
  const notes = data(await tools.exportTo('a.konai', 'a.png', { embed: true })).notes as string[];
  assert.equal(notes.length, 3);
  assert.match(notes[0], /drawn at scale 0\.5, not 2/);
  assert.match(notes[1], /does not carry its drawing: the drawing has a blur/);
  assert.match(notes[2], /still has 1 warning \(describe lists them\)/);
  const failing: ExportDrawer = async () => 'export needs konai-draw: …';
  assert.match(refused(await createTools({ cwd: dir, userDataDir: null, exportDrawer: failing }).exportTo('a.konai', 'b.png')), /export needs konai-draw/);
}));

test('the drawing goes into a PNG only when asked for; a PNG that carries one loses it only when embed is said to be false', sandbox(async (dir) => {
  const OLD = '{"old":true}', NOW = '{"now":true}';
  let drawnTimes = 0;
  // As konai-draw does: the drawing goes in when it is asked for and there is no blur.
  const real: ExportDrawer = async (file, options) => {
    drawnTimes++;
    const { embed } = options as { embed: boolean };
    const blur = readFileSync(file, 'utf8').includes('"blur"');
    const png = exportBytes(PLAIN, embed && !blur ? NOW : null);
    return { png, info: { width: 2, height: 1, bytes: png.length, scale: 2, lowered: false, elements: 1, carried: embed && !blur, ...(embed && blur ? { notCarried: 'blur' as const } : {}) } };
  };
  const tools = createTools({ cwd: dir, userDataDir: null, exportDrawer: real });
  data(await tools.applyOps('a.konai', BOX));
  const at = join(dir, 'a.png');
  const held = (): string | null => carriedDrawing(new Uint8Array(readFileSync(at)));
  const put = (drawing: string | null): void => writeFileSync(at, exportBytes(PLAIN, drawing));
  const out = async (file: string, options?: unknown) => data(await tools.exportTo(file, 'a.png', options));

  // A new file, and one over a picture that carries none: never refused.
  assert.equal((await out('a.konai')).carriesDrawing, false);
  assert.equal(held(), null);
  for (const embed of [undefined, false, true]) {
    put(null);
    const r = await out('a.konai', { embed });
    assert.deepEqual([r.replaced, r.carriesDrawing, r.notes, held()], [true, embed === true, undefined, embed ? NOW : null], String(embed));
  }
  // Over one that carries a drawing: left unsaid it is refused, and nothing is drawn or written.
  put(OLD);
  const before = drawnTimes;
  for (const options of [undefined, {}, { embed: undefined, scale: 3 }]) assert.match(refused(await tools.exportTo('a.konai', 'a.png', options)), /a\.png is there already and carries its editable drawing, which would be lost\. Nothing was written: give embed:true .* embed:false/);
  assert.deepEqual([drawnTimes, held()], [before, OLD]);
  const renewed = await out('a.konai', { embed: true });
  assert.deepEqual([renewed.carriesDrawing, renewed.notes, held()], [true, undefined, NOW]);
  const lost = await out('a.konai', { embed: false });
  assert.deepEqual([lost.replaced, lost.carriesDrawing, held()], [true, false, null]);
  assert.match((lost.notes as string[]).join(), /the editable drawing that the picture before carried is gone: tell the user/);

  // A drawing with a blur: asked for, it is not put in, and why is said; over a picture that carries one it is refused first.
  const blurred = JSON.parse(readFileSync(join(dir, 'a.konai'), 'utf8')) as { elements: Record<string, unknown>[] };
  blurred.elements.push({ id: 'blurblurblurblur', type: 'blur', x: 0, y: 0, width: 60, height: 40 });
  writeFileSync(join(dir, 'b.konai'), JSON.stringify(blurred));
  put(null);
  const asked = await out('b.konai', { embed: true });
  assert.equal(asked.carriesDrawing, false);
  assert.match((asked.notes as string[]).join(), /does not carry its drawing: the drawing has a blur/);
  put(OLD);
  for (const options of [{ embed: true }, {}]) {
    const why = refused(await tools.exportTo('b.konai', 'a.png', options));
    assert.match(why, /Nothing was written: this drawing has a blur.*embed:false/);
    assert.doesNotMatch(why, /embed:true/);
  }
  assert.equal(held(), OLD);
  assert.match(((await out('b.konai', { embed: false })).notes as string[]).join(), /is gone: tell the user/);
  assert.equal(held(), null);
}));

test('export: a path ending in .svg asks for an SVG and writes it; only an SVG konai-draw exported is written over; a blur is refused by the drawer in its words', sandbox(async (dir) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="152" height="92" viewBox="0 0 152 92">\n${SVG_MARK}\n</svg>\n`;
  const seen: unknown[] = [];
  const svgDrawer: ExportDrawer = async (_file, options) => {
    seen.push(options);
    const png = new Uint8Array(Buffer.from(svg, 'utf8'));
    return { png, info: { width: 152, height: 92, bytes: png.length, scale: 1, lowered: false, elements: 1, carried: false } };
  };
  const tools = createTools({ cwd: dir, userDataDir: null, exportDrawer: svgDrawer });
  data(await tools.applyOps('a.konai', BOX));
  const r = data(await tools.exportTo('a.konai', 'docs/a.svg', { scale: 3 }));
  assert.deepEqual(r, { path: 'docs/a.svg', format: 'svg', width: 152, height: 92, bytes: svg.length, notes: ['an SVG has no scale (it is sharp at any size); its words are drawn in the fonts of where it is shown, held to their widths'] });
  assert.equal((seen[0] as { format: string }).format, 'svg');
  assert.equal(readFileSync(join(dir, 'docs/a.svg'), 'utf8'), svg);
  // Again: its own export is replaced; somebody else's SVG is not.
  assert.equal(data(await tools.exportTo('a.konai', 'docs/a.svg')).replaced, true);
  writeFileSync(join(dir, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  assert.match(refused(await tools.exportTo('a.konai', 'logo.svg')), /logo\.svg is there already and konai-draw did not export it.*"logo-diagram\.svg"/);
  // An SVG carries no drawing: asked for, that is said.
  assert.match((data(await tools.exportTo('a.konai', 'docs/a.svg', { embed: true })).notes as string[]).join(), /an SVG does not carry its drawing.*\.png with embed:true/);
  // A .png asks for a PNG, as before.
  data(await tools.exportTo('a.konai', 'b.png'));
  assert.equal((seen.at(-1) as { format: string }).format, 'png');
}));
