// The templates in the main process (see core/templates.ts): the user's folder of them read and written, the
// folder of the open drawing's working folder read (looked for upward, as a folder's settings are), templates
// taken in from files the user picks and written out into a folder the user picks. The page names no paths:
// a template is named by its id (its file's name), which is checked to be a plain file name.
import { replaceFile } from './replaceFile.ts';
import { ipcMain } from 'electron';
import type { OpenDialogOptions, OpenDialogReturnValue, WebContents } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { isPlainFileName } from '../core/library.ts';
import { isRecord } from '../core/scene.ts';
import { MAX_TEMPLATES, PROJECT_TEMPLATES_DIR, TEMPLATE_EXTENSION, USER_TEMPLATES_DIR, readTemplate, takenInTemplate } from '../core/templates.ts';
import type { TemplateSource } from '../core/templates.ts';
import type { TemplateFailure, TemplateFile, TemplatesLoaded } from '../konai-api.ts';

interface Deps {
  userFile(name: string): string;
  /** `from`: the page that asked — the dialog belongs to its window. */
  showOpenDialog(options: OpenDialogOptions, from: WebContents): Promise<OpenDialogReturnValue>;
}

/** A folder's templates are looked for in the drawing's folder and this many folders above it. */
const MAX_PARENTS = 16;
/** A template file larger than this is passed over (and refused when taken in or saved). */
const MAX_TEMPLATE_BYTES = 20 * 1024 * 1024;
const fail = (error: string): TemplateFailure => ({ ok: false, error });
const fileOf = (id: string): string => `${id}.${TEMPLATE_EXTENSION}`;
const isId = (v: unknown): v is string => typeof v === 'string' && v.length <= 80 && isPlainFileName(fileOf(v));

/** The template folder of the folder `drawing` lies in, or of the nearest folder above that has one; null for none. */
async function projectDir(drawing: unknown): Promise<string | null> {
  if (typeof drawing !== 'string' || !path.isAbsolute(drawing)) return null;
  let dir = path.dirname(drawing);
  for (let i = 0; i <= MAX_PARENTS; i++) {
    const at = path.join(dir, PROJECT_TEMPLATES_DIR);
    try {
      if ((await fs.stat(at)).isDirectory()) return at;
    } catch {
      // None here: one folder up.
    }
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

/** The template files of one folder (their texts, by name); what cannot be read is passed over. */
async function filesIn(dir: string | null, source: TemplateSource): Promise<TemplateFile[]> {
  if (!dir) return [];
  let names: string[];
  try {
    names = (await fs.readdir(dir)).filter((n) => path.extname(n).toLowerCase() === `.${TEMPLATE_EXTENSION}` && !n.startsWith('.')).sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
  const out: TemplateFile[] = [];
  for (const name of names.slice(0, MAX_TEMPLATES)) {
    try {
      const full = path.join(dir, name);
      const st = await fs.stat(full);
      if (!st.isFile() || st.size > MAX_TEMPLATE_BYTES) continue;
      out.push({ id: path.basename(name, path.extname(name)), source, text: await fs.readFile(full, 'utf8') });
    } catch {
      // Unreadable: passed over.
    }
  }
  return out;
}

/** Written by a temporary file and a rename, so a reader never sees half a file. */
async function writeSafe(file: string, text: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, text);
  await replaceFile(tmp, file);
}

export function registerTemplatesIpc(deps: Deps): void {
  const userDir = deps.userFile(USER_TEMPLATES_DIR);
  /** What writes new files there, one after another: of two windows that save under one name at once, the second finds the first's file. */
  let writing: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(job: () => Promise<T>): Promise<T> => {
    const done = writing.then(job);
    writing = done.catch(() => undefined);
    return done;
  };

  // Every template file: the folder's of the open drawing (read only), then the user's.
  ipcMain.handle('templates-load', async (_e, drawing: unknown): Promise<TemplatesLoaded> => {
    const at = await projectDir(drawing);
    return { files: [...await filesIn(at, 'project'), ...await filesIn(userDir, 'user')], projectDir: at };
  });

  // One of the user's templates written: over the one of that id — or a new one (`fresh`), which writes over nothing:
  // not over a file the page does not know of either (one that cannot be read, one another window saved just now).
  ipcMain.handle('templates-save', async (_e, id: unknown, text: unknown, fresh: unknown): Promise<{ ok: true } | TemplateFailure> => {
    if (!isId(id) || typeof text !== 'string' || text.length > MAX_TEMPLATE_BYTES) return fail('invalid');
    if (!readTemplate(text, id, 'user')) return fail('テンプレートにする絵がありません');
    try {
      const at = path.join(userDir, fileOf(id));
      return await inTurn(async () => {
        if (fresh === true && await fs.stat(at).then(() => true, () => false)) return fail('taken');
        await writeSafe(at, text);
        return { ok: true };
      });
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  });

  ipcMain.handle('templates-delete', async (_e, id: unknown): Promise<{ ok: true } | TemplateFailure> => {
    if (!isId(id)) return fail('invalid');
    try {
      await fs.rm(path.join(userDir, fileOf(id)), { force: true });
      return { ok: true };
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  });

  // Drawings the user picks, taken in as the user's templates (one of an id or a name that is taken gets a number).
  ipcMain.handle('templates-import', async (e, seen: unknown): Promise<{ ok: true; added: string[]; renamed: { was: string; name: string }[] } | TemplateFailure | null> => {
    const res = await deps.showOpenDialog({ title: 'テンプレートを読み込む', properties: ['openFile', 'multiSelections'], filters: [{ name: 'konai-draw の図', extensions: [TEMPLATE_EXTENSION] }] }, e.sender);
    if (res.canceled || !res.filePaths.length) return null;
    const said = (key: string): string[] => (isRecord(seen) && Array.isArray(seen[key]) ? seen[key].filter((v) => typeof v === 'string') : []);
    try { return await inTurn(async () => {
      const mine = await filesIn(userDir, 'user'), added: string[] = [], renamed: { was: string; name: string }[] = [];
      const ids = [...said('ids'), ...mine.map((f) => f.id)], names = [...said('names'), ...mine.map((f) => readTemplate(f.text, f.id, 'user')?.name ?? f.id)];
      for (const picked of res.filePaths) {
        if ((await fs.stat(picked)).size > MAX_TEMPLATE_BYTES) return fail(`${path.basename(picked)} は大きすぎます`);
        const got = takenInTemplate(await fs.readFile(picked, 'utf8'), path.basename(picked, path.extname(picked)), ids, names);
        if (!got) return fail(`${path.basename(picked)} は konai-draw の図として読めません（または空です）`);
        await writeSafe(path.join(userDir, fileOf(got.id)), got.text);
        ids.push(got.id);
        names.push(got.name);
        added.push(got.id);
        if (got.name !== got.was) renamed.push({ was: got.was, name: got.name });
      }
      return { ok: true as const, added, renamed };
    });
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  });

  // The user's templates named, written into a folder the user picks as that folder's own (konai-draw.templates/).
  ipcMain.handle('templates-export-folder', async (e, ids: unknown): Promise<{ ok: true; path: string; count: number } | TemplateFailure | null> => {
    if (!Array.isArray(ids) || !ids.every(isId)) return fail('invalid');
    const res = await deps.showOpenDialog({ title: 'テンプレートを置くフォルダを選ぶ', properties: ['openDirectory', 'createDirectory'] }, e.sender);
    const dir = res.canceled ? undefined : res.filePaths[0];
    if (!dir || !path.isAbsolute(dir)) return null;
    const target = path.join(dir, PROJECT_TEMPLATES_DIR);
    try {
      let count = 0;
      for (const id of ids) {
        const text = await fs.readFile(path.join(userDir, fileOf(id)), 'utf8').catch(() => null);
        if (text === null) continue;
        await writeSafe(path.join(target, fileOf(id)), text);
        count++;
      }
      return { ok: true, path: target, count };
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  });
}
