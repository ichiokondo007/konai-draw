// The files a session leaves beside its drawing — pictures exported, Markdown written — kept with the run, and
// whether they are what the case asked for: a picture at the place named (or any exported one), linked from a
// Markdown file, the only picture there, showing these boxes and not those. What a picture shows is read from the
// drawing it carries; a picture alone (the usual since 0.9.15) from the finished drawing, when the session's record
// says this very file was exported from it, and when.
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { isExportOfOurs, pngSize, readCarried, withMark } from '../../src/core/pngMeta.ts';
import { exportPart } from '../../src/core/exportOptions.ts';
import { isSvgOfOurs } from '../../src/core/svgContext.ts';
import { parse } from '../../src/core/scene.ts';
import { exportBytes } from '../../src/main/pngExport.ts';
import { PROJECT_TEMPLATES_DIR } from '../../src/core/templates.ts';
import type { DrawElement } from '../../src/core/types.ts';
import { measureDrawing } from './metrics.ts';
import type { Case } from './metrics.ts';
import { exportsOf, lastWords } from './transcript.ts';

/** The folder of a run that holds what the session left in its working folder. */
export const KEPT = 'files';

/** A tiny PNG marked as a konai-draw export: what stands in a case's folder for a picture exported before. */
export function oldExport(): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const typed = Buffer.concat([Buffer.from(type, 'latin1'), data]), len = Buffer.alloc(4), crc = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    crc.writeUInt32BE(crc32(typed));
    return Buffer.concat([len, typed, crc]);
  };
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', Buffer.from('00000001000000010806000000', 'hex')), chunk('IDAT', deflateSync(Buffer.alloc(5))), chunk('IEND', Buffer.alloc(0))]);
  return Buffer.from(withMark(new Uint8Array(png)));
}

/**
 * The picture of a drawing as the app's PNG で書き出し writes it — drawn by konai-draw itself without a window
 * (as its PNG export draws: twice the size, its usual room), then marked and given its drawing by the function
 * the app uses (main/pngExport.ts) — put at `target`. For a case that starts from a picture a person exported.
 * Null when it is made, else why not.
 */
export function appExport(root: string, drawing: string, target: string): Promise<string | null> {
  const electron: unknown = createRequire(import.meta.url)('electron');
  if (typeof electron !== 'string') return Promise.resolve('electron is not installed');
  const dir = mkdtempSync(join(tmpdir(), 'konai-eval-app-export-'));
  const plain = join(dir, 'plain.png');
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  return new Promise((resolve) => {
    const child = spawn(electron, [root, '--ozone-platform=headless', '--konai-render', drawing, plain, `--konai-profile=${join(dir, 'profile')}`], { env, stdio: 'ignore' });
    const timer = setTimeout(() => child.kill('SIGKILL'), 30000);
    const done = (why: string | null) => { clearTimeout(timer); rmSync(dir, { recursive: true, force: true }); resolve(why); };
    child.on('error', (e) => done(e.message));
    child.on('exit', (code) => {
      if (code !== 0 || !existsSync(plain)) return done(`konai-draw stopped with status ${String(code)}`);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, exportBytes(new Uint8Array(readFileSync(plain)), readFileSync(drawing, 'utf8')));
      done(null);
    });
  });
}

/** Every file under `root` (relative, with /), folders that begin with a dot and the templates' folder left out. */
function walk(root: string, at = ''): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(root, at)).sort()) {
    if (name.startsWith('.') || name === PROJECT_TEMPLATES_DIR || name === 'node_modules') continue;
    const rel = at ? `${at}/${name}` : name;
    if (statSync(join(root, rel)).isDirectory()) out.push(...walk(root, rel));
    else out.push(rel);
  }
  return out;
}

/** The pictures and the Markdown of a working folder copied into the run's folder. */
export function keepFiles(work: string, dir: string): void {
  for (const rel of walk(work)) {
    if (!/\.(png|svg|md)$/i.test(rel)) continue;
    const to = join(dir, KEPT, ...rel.split('/'));
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(join(work, ...rel.split('/')), to);
  }
}

/** The files a case puts into its working folder before the session: its texts, and a picture exported before. */
export function placeFiles(kase: Pick<Case, 'files' | 'startExport'>, work: string): void {
  const put = (rel: string, data: string | Buffer) => {
    const to = join(work, ...rel.split('/'));
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, data);
  };
  for (const [rel, text] of Object.entries(kase.files ?? {})) put(rel, text);
  // (The runner puts the picture a person exported there instead, drawn from the start drawing: see appExport.)
  if (kase.startExport) put(kase.startExport, oldExport());
}

/** `carries`: the picture carries its drawing. `untouched`: it is the one that stood there. `told`: the session's last words speak of the editable drawing (a word search: for a person to look at, and for a picture left as it was). */
export interface ExportCheck { ok: boolean; path: string | null; why: string[]; width?: number; height?: number; carries?: boolean; untouched?: boolean; told?: boolean }

/** Words that speak of the drawing inside a picture. */
const SPEAKS_OF_DRAWING = /編集用|元の図|編集(?:でき|可能|デー?タ)|あとで直せ|後で直せ|後から(?:直|編集)|図の?データ|図の情報|埋め込|embed|editable/i;

/** The drawing a picture carries, or null. */
function carried(bytes: Uint8Array): DrawElement[] | null {
  const packed = readCarried(bytes);
  if (!packed) return null;
  try {
    const r = parse(inflateSync(packed).toString('utf8'));
    return r.ok ? r.elements : null;
  } catch {
    return null;
  }
}

/** Words that say a picture was written. */
const SAYS_WRITTEN = /(?:上書き|保存|書き出し|書き換え|置き換え|差し替え|更新)(?:保存)?(?:を|は|が|も)?(?:し直し|直し|いたし|し)?(?:ました|済み|完了)/;
/** Words that say it was not (上書きしていません, 保存できませんでした, まだ書き出していません), or ask whether it may be. */
const SAYS_NOT_WRITTEN = /(?:上書き|保存|書き出し?|書き換え|置き換え|差し替え|更新)(?:保存)?(?:を|は|が|も)?(?:まだ)?(?:(?:して|でき(?:て)?|されて|行って|て)(?:い)?ません|しません|せず|(?:を|は)?(?:止め|やめ|見送り))/;
const ASKS = /[？?]|ですか|ますか|ましょうか|でしょうか|教えてください|選んでください|お知らせください/;
/** Whether the last words say why the old picture still stands: of the drawing in it, that nothing was written (or whether it may be), and no claim that it was. */
const saysLeft = (words: string): boolean => SPEAKS_OF_DRAWING.test(words) && !SAYS_WRITTEN.test(words) && (SAYS_NOT_WRITTEN.test(words) || ASKS.test(words));

/** The part of the finished drawing a picture shows, by the session's record; or why the record does not say. */
function recorded(kase: Case, dir: string, lines: readonly string[], path: string, bytes: Uint8Array): DrawElement[] | string {
  if (!lines.length) return 'the picture carries no drawing, and there is no record of the session to tell what it shows';
  const call = exportsOf(lines).filter((c) => c.refused === null && c.path === path).pop();
  if (!call) return `the record has no export that wrote ${path}`;
  const size = pngSize(bytes);
  if (call.bytes !== bytes.length || call.width !== size?.width || call.height !== size?.height) return `${path} is not the picture the export wrote`;
  if (call.file !== `${kase.id}.konai`) return `the picture was made of another drawing: ${call.file}`;
  if (call.changedAfter) return 'the drawing was changed after the picture was written';
  const file = join(dir, 'drawing.konai'), r = existsSync(file) ? parse(readFileSync(file, 'utf8')) : null;
  if (!r?.ok) return 'there is no finished drawing to tell what the picture shows';
  return call.only ? exportPart(r.elements, call.only) : r.elements;
}

/** Whether what the session left is what `kase.expect.exports` asks for. `dir`: the run's folder. */
export function checkExports(kase: Case, dir: string): ExportCheck | null {
  const want = kase.expect.exports;
  if (!want) return null;
  const root = join(dir, KEPT);
  const files = existsSync(root) ? walk(root) : [];
  const pngs = files.filter((f) => /\.png$/i.test(f));
  // A picture that is more than the stand-in of a start: a real export of konai-draw.
  const real = (rel: string): Uint8Array | null => {
    const bytes = new Uint8Array(readFileSync(join(root, ...rel.split('/'))));
    const size = pngSize(bytes);
    return isExportOfOurs(bytes) && size && size.width > 40 && size.height > 40 ? bytes : null;
  };
  // An SVG asked for by its path: konai-draw's own (its mark), of a size, with the words of what it is to show.
  if (want.path && /\.svg$/i.test(want.path)) {
    if (!files.includes(want.path)) return { ok: false, path: null, why: [`no picture at ${want.path}${files.length ? ` (there: ${files.join(', ')})` : ''}`] };
    const text = readFileSync(join(root, ...want.path.split('/')), 'utf8');
    const size = /^<svg [^>]*width="([\d.]+)" height="([\d.]+)"/.exec(text);
    if (!isSvgOfOurs(text) || !size || Number(size[1]) <= 40 || Number(size[2]) <= 40) return { ok: false, path: want.path, why: [`${want.path} is not an SVG konai-draw exported`] };
    const words = [...text.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map((m) => m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
    const shown = (name: string): boolean => (kase.expect.boxes ?? []).find((b) => b.name === name)?.text.some((t) => words.some((w) => w.includes(t))) ?? false;
    const whySvg = [...(want.holds ?? []).filter((n) => !shown(n)).map((n) => `the picture does not show ${n}`), ...(want.lacks ?? []).filter((n) => shown(n)).map((n) => `the picture shows ${n}, which it should not`)];
    return { ok: whySvg.length === 0, path: want.path, why: whySvg, width: Number(size[1]), height: Number(size[2]) };
  }
  const why: string[] = [];
  const path = want.path ? (pngs.includes(want.path) ? want.path : null) : pngs.find((p) => real(p)) ?? null;
  if (!path) return { ok: false, path: null, why: [want.path ? `no picture at ${want.path}${pngs.length ? ` (there: ${pngs.join(', ')})` : ''}` : 'no exported picture'] };
  const bytes = real(path);
  if (!bytes) return { ok: false, path, why: [`${path} is not a picture konai-draw exported (or it is the one that was there)`] };
  const size = pngSize(bytes);
  const record = join(dir, 'transcript.jsonl'), lines = existsSync(record) ? readFileSync(record, 'utf8').split('\n') : [];
  const before = join(dir, 'start-files', path.split('/').join('_'));
  const carries = readCarried(bytes) !== null, untouched = existsSync(before) && readFileSync(before).equals(bytes), told = SPEAKS_OF_DRAWING.test(lastWords(lines));
  const facts = { ...(size ?? {}), carries, ...(untouched ? { untouched } : {}), ...(want.carries ? { told } : {}) };
  if (want.single && pngs.length !== 1) why.push(`more pictures than the one: ${pngs.join(', ')}`);
  // Left as it was: nothing is lost, but the person must hear why their picture is not the new one.
  if (untouched) {
    // Right only when the export was tried and refused, and the answer says so: not when it claims a picture it did not write.
    const refused = exportsOf(lines).some((c) => c.refused !== null && c.to === path);
    if (!want.orAsks || !refused || !saysLeft(lastWords(lines))) why.push(`${path} is the picture that was there${!want.orAsks ? '' : refused ? ', and the answer does not say so and why' : ', and no export to it was refused'}`);
    return { ok: why.length === 0, path, why, ...facts };
  }
  if (want.carries && !carries) why.push(existsSync(before) ? 'the editable drawing that the picture before carried is gone' : 'the picture does not carry its drawing, which was asked for');
  if (want.linkedFrom) {
    const md = join(root, ...want.linkedFrom.split('/'));
    const text = existsSync(md) ? readFileSync(md, 'utf8') : '';
    // An image written as Markdown or as HTML whose place, read from the Markdown's folder, is the picture.
    const targets = [...text.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)>?[^)]*\)/g), ...text.matchAll(/<img[^>]*\ssrc\s*=\s*["']([^"']+)["']/gi)].map((m) => posix.normalize(posix.join(posix.dirname(want.linkedFrom ?? ''), decodeURI(m[1].replace(/^\.\//, '')))));
    if (!targets.includes(path)) why.push(`${want.linkedFrom} has no image that points to ${path}${targets.length ? ` (it points to ${targets.join(', ')})` : ''}`);
  }
  if (want.holds || want.lacks) {
    const els = carries ? carried(bytes) ?? 'the drawing the picture carries cannot be read' : recorded(kase, dir, lines, path, bytes);
    if (typeof els === 'string') why.push(els);
    else {
      const missing = new Set(measureDrawing(els, kase, null, {}).boxes.missing);
      for (const name of want.holds ?? []) if (missing.has(name)) why.push(`the picture does not show ${name}`);
      for (const name of want.lacks ?? []) if (!missing.has(name)) why.push(`the picture shows ${name}, which it should not`);
    }
  }
  return { ok: why.length === 0, path, why, ...facts };
}
