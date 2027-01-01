// The settings in the main process (see core/settings.ts): the user's file read and written for the settings
// window, the settings of the folder a drawing lies in (read only), and handing settings on — written out to a
// file or into a folder the user picks in a dialog, read from a file the user picks. The page names no paths.
import { replaceFile } from './replaceFile.ts';
import { ipcMain } from 'electron';
import type { OpenDialogOptions, OpenDialogReturnValue, SaveDialogOptions, SaveDialogReturnValue, WebContents } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { PROJECT_SETTINGS_FILE, SETTINGS_FILE, mergedSettings, parseSettingsText, readSettings } from '../core/settings.ts';
import { SETTINGS_EXPORT_EXTENSION, exportContent } from '../core/settingsExchange.ts';
import type { ImportedSettings, SettingsFailure, SettingsLoaded } from '../konai-api.ts';
import { changeSettingsFile, readSettingsFile } from './settingsFile.ts';

interface Deps {
  userFile(name: string): string;
  /** `from`: the page that asked — the dialog belongs to its window. */
  showOpenDialog(options: OpenDialogOptions, from: WebContents): Promise<OpenDialogReturnValue>;
  showSaveDialog(options: SaveDialogOptions, from: WebContents): Promise<SaveDialogReturnValue>;
  /** Told the settings file of the open drawing's folder each time the page reads its settings (null for none). */
  folderSettingsAre?(file: string | null): void;
}

/** A folder's settings are looked for in the drawing's folder and this many folders above it. */
const MAX_PARENTS = 16;
/** A file to take in larger than this is refused. */
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const fail = (error: string): SettingsFailure => ({ ok: false, error });
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The settings file of the folder `drawing` lies in, or of the nearest folder above that has one; null for none. */
async function projectFile(drawing: unknown): Promise<string | null> {
  if (typeof drawing !== 'string' || !path.isAbsolute(drawing)) return null;
  let dir = path.dirname(drawing);
  for (let i = 0; i <= MAX_PARENTS; i++) {
    const file = path.join(dir, PROJECT_SETTINGS_FILE);
    try {
      if ((await fs.stat(file)).isFile()) return file;
    } catch {
      // None here: one folder up.
    }
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

/** What the page sent to write out, made clean: only what a settings file holds, each item checked. */
function cleanExport(content: unknown): Record<string, unknown> | null {
  if (!isObject(content)) return null;
  const s = readSettings(content);
  return exportContent(s, { themes: s.themes.map((t) => t.id), defaults: isObject(content.defaults), mcp: isObject(content.mcp), fonts: isObject(content.fonts) });
}

export function registerSettingsIpc(deps: Deps): void {
  const file = deps.userFile(SETTINGS_FILE);

  // The user's settings, and those of the folder the open drawing lies in (they go over the user's; read only).
  ipcMain.handle('settings-load', async (_e, drawing: unknown): Promise<SettingsLoaded> => {
    const user = await readSettingsFile(file);
    const at = await projectFile(drawing);
    const project = at ? await readSettingsFile(at) : null;
    // The asset libraries that folder names are listed with the user's (see library.ts).
    deps.folderSettingsAre?.(at);
    return {
      user: user.settings, userError: user.error,
      project: at && project && !project.error ? { file: at, settings: project.settings } : null,
      projectError: at && project?.error ? `${at}: ${project.error}` : null,
    };
  });

  // The user's settings written: each item checked; the libraries are the library's own to change (see library.ts).
  // `was`: the settings as the page had read them — only what it changed is laid over what the file holds now, so
  // what another window wrote meanwhile stays.
  ipcMain.handle('settings-save', async (_e, raw: unknown, was: unknown): Promise<{ ok: true } | SettingsFailure> => {
    if (!isObject(raw) || !isObject(was)) return fail('invalid');
    try {
      await changeSettingsFile(file, (now) => mergedSettings(readSettings(was), readSettings(raw), now));
      return { ok: true };
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  });

  // Written out to hand on: a file where the user says.
  ipcMain.handle('settings-export', async (e, content: unknown): Promise<{ ok: true; path: string } | SettingsFailure | null> => {
    const clean = cleanExport(content);
    if (!clean) return fail('invalid');
    const res = await deps.showSaveDialog({ title: '設定を書き出す', defaultPath: `konai-draw.${SETTINGS_EXPORT_EXTENSION}`, filters: [{ name: 'konai-draw の設定', extensions: [SETTINGS_EXPORT_EXTENSION] }] }, e.sender);
    if (res.canceled || !res.filePath) return null;
    try {
      await fs.writeFile(res.filePath, `${JSON.stringify(clean, null, 2)}\n`);
      return { ok: true, path: res.filePath };
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  });

  // Written into a folder as its own settings (konai-draw.settings.json): drawings in it, and an agent started
  // there, take them. What a file already there says of other things is kept.
  ipcMain.handle('settings-export-folder', async (e, content: unknown): Promise<{ ok: true; path: string } | SettingsFailure | null> => {
    const clean = cleanExport(content);
    if (!clean) return fail('invalid');
    const res = await deps.showOpenDialog({ title: '設定を置くフォルダを選ぶ', properties: ['openDirectory', 'createDirectory'] }, e.sender);
    const dir = res.canceled ? undefined : res.filePaths[0];
    if (!dir || !path.isAbsolute(dir)) return null;
    const target = path.join(dir, PROJECT_SETTINGS_FILE);
    try {
      const there = await readSettingsFile(target);
      if (there.error) return fail(`${target} を読めないため、書き込みません: ${there.error}`);
      const tmp = `${target}.tmp`;
      await fs.writeFile(tmp, `${JSON.stringify({ ...(there.raw ?? {}), ...clean }, null, 2)}\n`);
      await replaceFile(tmp, target);
      return { ok: true, path: target };
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  });

  // A file to take in, picked by the user: read and handed to the page, which asks what of it to take.
  ipcMain.handle('settings-import', async (e): Promise<ImportedSettings | SettingsFailure | null> => {
    const res = await deps.showOpenDialog({ title: '設定を読み込む', properties: ['openFile'], filters: [{ name: 'konai-draw の設定', extensions: [SETTINGS_EXPORT_EXTENSION, 'json'] }] }, e.sender);
    const picked = res.canceled ? undefined : res.filePaths[0];
    if (!picked) return null;
    try {
      if ((await fs.stat(picked)).size > MAX_IMPORT_BYTES) return fail('ファイルが大きすぎます');
      const r = parseSettingsText(await fs.readFile(picked, 'utf8'));
      return r.ok ? { ok: true, name: path.basename(picked), raw: r.raw } : fail(`konai-draw の設定として読めません: ${r.error}`);
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  });
}
