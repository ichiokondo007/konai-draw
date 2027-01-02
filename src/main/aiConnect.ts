// 設定 → AI とつなぐ (editor/settingsWindow.ts): where this konai-draw can be started from the next time too, and a try of
// it as an AI starts it. Nothing of an AI's own settings is read or written: the person pastes the line.
import { ipcMain } from 'electron';
import type { OpenDialogOptions, OpenDialogReturnValue, WebContents } from 'electron';
import fs from 'node:fs/promises';
import os from 'node:os';
import type { AiPlace, AiTried } from '../konai-api.ts';
import { appImageOf, holdEntry, repointEntry } from './aiEntry.ts';
import { tryServer } from './aiTry.ts';

interface Deps {
  userFile(name: string): string;
  /** The app's folder when it runs from the repository, '' when installed. */
  appDir: () => string;
  showOpenDialog(options: OpenDialogOptions, from: WebContents): Promise<OpenDialogReturnValue>;
}

/** The name of the lasting entry in the data folder: what an AI is told to start, whichever AppImage is the one in use. */
const ENTRY = 'konai-draw-app';

/** Registers the pane's calls; `atStart`: for the start that is the app — an entry made before leads to this AppImage from now on. */
export function registerAiConnectIpc(deps: Deps): { atStart: () => Promise<void> } {
  const entry = deps.userFile(ENTRY);
  const appImage = (): ReturnType<typeof appImageOf> => appImageOf(process.platform, process.env, process.execPath);

  async function place(): Promise<AiPlace> {
    // (The portable one unpacks itself into the same temporary folder at every start: two at once would be in each other's way.)
    if (process.platform === 'win32' && process.env.PORTABLE_EXECUTABLE_FILE) return { state: 'portable' };
    const image = await appImage();
    if (image === 'gone') return { state: 'gone' };
    if (image !== null) {
      // (Made now, not at the start of the app: who never comes here finds nothing new in the data folder.)
      const held = await holdEntry(entry, image.file);
      return { state: 'ready', platform: process.platform, command: held === 'held' ? entry : image.file, args: ['--mcp'], entry: held };
    }
    const dir = deps.appDir();
    return { state: 'ready', platform: process.platform, command: process.execPath, args: [...(dir ? [dir] : []), '--mcp'], entry: null };
  }
  ipcMain.handle('ai-place', place);

  /** The folders chosen here: the page names no other. */
  const chosen = new Set<string>();
  ipcMain.handle('ai-folder', async (e): Promise<string | null> => {
    const res = await deps.showOpenDialog({ title: '図を置くフォルダを選ぶ', properties: ['openDirectory', 'createDirectory'] }, e.sender);
    const dir = res.canceled ? undefined : res.filePaths[0];
    if (!dir) return null;
    chosen.add(dir);
    return dir;
  });

  let trying: Promise<AiTried> | null = null;
  ipcMain.handle('ai-try', (_e, folder: unknown): Promise<AiTried> => (trying ??= (async (): Promise<AiTried> => {
    const at = await place();
    if (at.state === 'gone') return { ok: false, why: 'gone', detail: '' };
    if (at.state !== 'ready') return { ok: false, why: 'refused', detail: '' };
    const dir = typeof folder === 'string' && chosen.has(folder) ? folder : null;
    if (dir !== null && !(await fs.stat(dir).then((st) => st.isDirectory(), () => false))) return { ok: false, why: 'folder', detail: dir };
    return tryServer({ command: at.command, args: [...at.args, ...(dir === null ? [] : ['--workdir', dir])], cwd: os.tmpdir(), env: process.env, platform: process.platform });
  })().finally(() => { trying = null; })));

  return { atStart: async () => { const image = await appImage(); if (image !== null && image !== 'gone') await repointEntry(entry, image.file); } };
}
