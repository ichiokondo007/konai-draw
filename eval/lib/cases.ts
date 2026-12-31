// The evaluation's cases on disk (eval/cases/<id>/): the request and what it expects (case.json), a model
// answer as a list of operations (golden.ops.json), for an edit the drawing it starts from, and the numbers the
// model answer gives (expected.json). Replaying a model answer goes through the MCP server's own tools.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import { parse } from '../../src/core/scene.ts';
import type { DrawElement } from '../../src/core/types.ts';
import { createTools } from '../../src/mcp/tools.ts';
import { mermaidReady } from './mermaid.ts';
import { editTarget, measureDrawing } from './metrics.ts';
import { writeEvalTemplates } from './templates.ts';
import type { Case, Metrics } from './metrics.ts';

export const EVAL_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
export const CASES_DIR = join(EVAL_DIR, 'cases');

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));

/** Every case, in its order. */
export function loadCases(): Case[] {
  return readdirSync(CASES_DIR, { withFileTypes: true }).filter((d) => d.isDirectory())
    // The files are our own, written to the Case shape (tests/evalCases.test.ts replays every one).
    .map((d) => readJson(join(CASES_DIR, d.name, 'case.json')) as Case)
    .sort((a, b) => a.order - b.order);
}

/** A list of operations of a case (`golden`, `start`), or null when it has none. */
export function caseOps(id: string, name: 'golden' | 'start'): unknown[] | null {
  const file = join(CASES_DIR, id, `${name}.ops.json`);
  if (!existsSync(file)) return null;
  const ops = readJson(file);
  return Array.isArray(ops) ? ops : null;
}

/** The operations that make the drawing an edit starts from: the case's own, or another case's model answer. */
export function startOpsOf(kase: Case): unknown[] | null {
  return kase.start ? caseOps(kase.start, 'golden') : caseOps(kase.id, 'start');
}

/** The numbers a case's model answer gave when they were last written. */
export function expectedOf(id: string): Metrics | null {
  const file = join(CASES_DIR, id, 'expected.json');
  return existsSync(file) ? (readJson(file) as Metrics) : null;
}

/** A w×h PNG of one colour (the evaluation's icons are plain squares of our own). */
function solidPng(w: number, h: number, rgb: readonly [number, number, number]): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(rgb, y * (w * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const ICONS: readonly [string, readonly [number, number, number]][] = [['user', [110, 60, 240]], ['server', [80, 160, 220]], ['database', [210, 20, 110]], ['mail', [240, 170, 40]], ['cloud', [120, 190, 120]]];

/**
 * The libraries of the cases that find icons by Japanese wordings: two of them (the first: 手元, the second:
 * チーム), files with names that say nothing, tags in Japanese and English mixed, one starred. Plain squares.
 */
const JA_LIBRARIES: readonly { id: string; name: string; icons: readonly { path: string; rgb: readonly [number, number, number]; tags: string[]; favorite?: boolean; description?: string }[] }[] = [
  { id: 'main', name: '手元', icons: [
    { path: 'people/p01.png', rgb: [110, 60, 240], tags: ['利用者', 'ユーザー', 'user'] },
    { path: 'infra/n01.png', rgb: [80, 160, 220], tags: ['Web サーバー', 'サーバー', 'server'], favorite: true },
    { path: 'infra/n02.png', rgb: [210, 20, 110], tags: ['データベース', 'DB'], favorite: true },
    { path: 'infra/n03.png', rgb: [240, 120, 40], tags: ['キャッシュ', 'cache'] },
    { path: 'infra/n04.png', rgb: [240, 170, 40], tags: ['メール', 'mail'], description: 'メール配信' },
    { path: 'infra/n05.png', rgb: [120, 190, 120], tags: ['ストレージ', 'storage'], description: 'ファイルの置き場' },
  ] },
  { id: 'team', name: 'チーム', icons: [
    { path: 'net/r01.png', rgb: [20, 150, 130], tags: ['ルーター', 'router'] },
    { path: 'net/f01.png', rgb: [200, 60, 40], tags: ['ファイアウォール', 'firewall'], description: '防火壁' },
    { path: 'net/l01.png', rgb: [60, 90, 200], tags: ['ロードバランサー', 'LB'], description: '負荷分散' },
    { path: 'net/s01.png', rgb: [90, 110, 130], tags: ['スイッチ', 'switch'] },
    { path: 'misc/c01.png', rgb: [150, 200, 240], tags: ['クラウド', 'cloud'] },
  ] },
];
const JA_ICON_SIZE = 32;

/** For a case with the Japanese libraries: each icon id's file id (what an image element made of it carries). */
export function iconFilesOf(kase: Pick<Case, 'library'>): Record<string, string> {
  if (kase.library !== 'ja') return {};
  const out: Record<string, string> = {};
  for (const lib of JA_LIBRARIES) {
    for (const icon of lib.icons) out[lib === JA_LIBRARIES[0] ? icon.path : `${lib.id}:${icon.path}`] = createHash('sha256').update(solidPng(JA_ICON_SIZE, JA_ICON_SIZE, icon.rgb)).digest('hex').slice(0, 40);
  }
  return out;
}

/**
 * A throwaway working folder and settings folder for one case: nothing of the person's own drawings, settings
 * or library is in reach. With `library`, a small library of plain icons is set up there; with "ja", the two
 * libraries tagged in Japanese and English (listed in the settings file).
 */
export function workspace(library: boolean | 'ja' = false, under: string = tmpdir()): { dir: string; work: string; userData: string; done: () => void } {
  mkdirSync(under, { recursive: true });
  const dir = mkdtempSync(join(under, 'konai-eval-'));
  const work = join(dir, 'work'), userData = join(dir, 'userdata');
  for (const d of [work, userData]) mkdirSync(d);
  if (library === 'ja') {
    for (const lib of JA_LIBRARIES) {
      const metas = new Map<string, Record<string, unknown>>();
      for (const icon of lib.icons) {
        const file = join(dir, `library-${lib.id}`, icon.path);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, solidPng(JA_ICON_SIZE, JA_ICON_SIZE, icon.rgb));
        const items = metas.get(dirname(file)) ?? {};
        items[icon.path.split('/').pop() ?? ''] = { tags: icon.tags, ...(icon.favorite ? { favorite: true } : {}), ...(icon.description ? { description: icon.description } : {}) };
        metas.set(dirname(file), items);
      }
      for (const [folder, items] of metas) writeFileSync(join(folder, 'konai-library.json'), JSON.stringify({ version: 1, items }));
    }
    writeFileSync(join(userData, 'settings.json'), JSON.stringify({ type: 'konai-draw-settings', version: 1, libraries: JA_LIBRARIES.map((l) => ({ id: l.id, name: l.name, path: join(dir, `library-${l.id}`) })) }));
  } else if (library) {
    const lib = join(dir, 'library');
    mkdirSync(lib);
    for (const [name, rgb] of ICONS) writeFileSync(join(lib, `${name}.png`), solidPng(32, 32, rgb));
    writeFileSync(join(userData, 'library.json'), JSON.stringify({ root: lib }));
  }
  return { dir, work, userData, done: () => rmSync(dir, { recursive: true, force: true }) };
}

/** The elements of a drawing file, or null when it is not there or cannot be read. */
export function readDrawing(file: string): DrawElement[] | null {
  if (!existsSync(file)) return null;
  const r = parse(readFileSync(file, 'utf8'));
  return r.ok ? r.elements : null;
}

/** Operations with the text "$target" replaced by the id of what an edit is to change, and "$words" by that of the start's element saying just these words (how a model answer names what has no key). */
export function withTarget(ops: unknown[], start: readonly DrawElement[] | null, edit: Case['edit']): unknown[] {
  const ids = new Map((start ?? []).flatMap((el): [string, string][] => { const said = ('labels' in el && el.labels?.center) || ('label' in el && el.label) || ('text' in el && el.text); return said ? [[`$${said}`, el.id]] : []; }));
  const target = start && edit ? editTarget(start, edit)?.id : undefined;
  if (target !== undefined) ids.set('$target', target);
  return JSON.parse(JSON.stringify(ops), (_, v: unknown) => (typeof v === 'string' ? ids.get(v) ?? v : v)) as unknown[];
}

/** The drawing an edit starts from, made in `work` as `<id>.konai`; null for a case that starts empty. Throws when its operations are refused. */
export async function makeStart(kase: Case, work: string, userData: string): Promise<DrawElement[] | null> {
  const ops = startOpsOf(kase);
  if (!ops) return null;
  const r = await createTools({ cwd: work, userDataDir: userData }).applyOps(`${kase.id}.konai`, ops);
  if (!r.ok) throw new Error(`${kase.id}: its start drawing was refused: ${r.error}`);
  return readDrawing(join(work, `${kase.id}.konai`));
}

/** A case's model answer (or another list of operations) replayed and counted, with the warnings apply_ops gave on the way. */
export async function replay(kase: Case, answer: unknown[] | null = caseOps(kase.id, 'golden')): Promise<{ metrics: Metrics; warnings: string[]; elements: DrawElement[]; start: DrawElement[] | null; text: string; startText: string | null }> {
  const golden = answer;
  if (!golden) throw new Error(`${kase.id}: no golden.ops.json`);
  const ws = workspace(kase.library ?? false);
  try {
    if (kase.templates) writeEvalTemplates(ws.work);
    const start = await makeStart(kase, ws.work, ws.userData);
    const file = join(ws.work, `${kase.id}.konai`);
    const startText = start ? readFileSync(file, 'utf8') : null;
    const r = await createTools({ cwd: ws.work, userDataDir: ws.userData }).applyOps(`${kase.id}.konai`, withTarget(golden, start, kase.edit));
    if (!r.ok) throw new Error(`${kase.id}: its model answer was refused: ${r.error}`);
    const elements = readDrawing(join(ws.work, `${kase.id}.konai`)) ?? [];
    const data = r.data as { warnings?: string[] };
    await mermaidReady(elements);
    return { metrics: measureDrawing(elements, kase, start, iconFilesOf(kase)), warnings: data.warnings ?? [], elements, start, text: readFileSync(file, 'utf8'), startText };
  } finally {
    ws.done();
  }
}
