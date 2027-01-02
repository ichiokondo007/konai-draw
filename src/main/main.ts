// Electron main process: window, menu and file IPC.
// Bundled by esbuild into out/main.cjs, so __dirname is out/ at run time.
import { readOrNone } from './readOrNone.ts';
import { replaceFile } from './replaceFile.ts';
import { app, BrowserWindow, ClipboardItem, Menu, clipboard, dialog, ipcMain, nativeImage, powerMonitor, screen, shell } from 'electron';
import type { BaseWindow, IpcMainEvent, MenuItemConstructorOptions, MessageBoxOptions, OpenDialogOptions, SaveDialogOptions, WebContents } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fstatSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import os from 'node:os';
import type { DiscardChoice, OpenedFile, PickedImage, PickedImages, RecentLook, RevertedFile } from '../konai-api.ts';
import { registerLibraryIpc } from './library.ts';
import { registerSettingsIpc } from './settings.ts';
import { registerTemplatesIpc } from './templates.ts';
import { registerAiConnectIpc } from './aiConnect.ts';
import { addScratchpad, deleteScratchpad, listScratchpad, readScratchpad, setScratchpadThumb } from './scratchpadFiles.ts';
import { SCRATCHPAD_DIR } from '../core/scratchpad.ts';
import { registerChatIpc } from './chat.ts';
import { tidyChatFiles } from './chatPaths.ts';
import { pngSize } from '../core/pngMeta.ts';
import { isSvgOfOurs } from '../core/svgContext.ts';
import { carriedDrawing, exportBytes } from './pngExport.ts';
import { createLiveWatch, revisionOfText } from './liveWatch.ts';
import { registerWorksIpc } from './worksIpc.ts';
import { draftNameFrom } from '../core/works.ts';
import { createTurns } from './turns.ts';
import { createLook, createRecent } from './recent.ts';
import { isRecentFile, recentLabels } from '../core/recent.ts';
import type { RecentShown } from '../core/recent.ts';
import { writeWhole } from './writeWhole.ts';
import { claimInstance, heldSince } from './instance.ts';
import { hasDoor, knock, knockToShow, openDoor } from './door.ts';
import { removeOnceGone } from './tidyLater.ts';
import type { DoorAnswer, Knock } from './door.ts';
import { fileArguments } from '../core/startArgs.ts';
import { pathOfArgument } from './startFile.ts';
import { besideWindow } from './windowPlace.ts';
import { createFolderProbe, exportStart, saveAsStart, settleTarget } from './exportPath.ts';
import { parse as parseScene } from '../core/scene.ts';
import type { LiveChange, LiveWatch } from './liveWatch.ts';
import type { LiveEntry, LiveLine } from './liveState.ts';
import { MAX_SELECTED, agentWrote, liveLine as liveLineOf, tidyLiveState } from './liveState.ts';
import { aboutBox, REPOSITORY_URL } from '../core/about.ts';
import { changedPrefs, laidPrefs } from '../core/prefs.ts';
import { BUILD, buildLabel, buildReport } from '../core/buildInfo.ts';

const APP_NAME = 'konai-draw';
const APP_ICON = path.join(__dirname, '..', 'src', 'assets', 'kd-draw.png');
const FILTERS = [{ name: 'konai-draw の絵', extensions: ['konai', 'json'] }];
/** What 開く shows at first: every file it can open — drawings, and the PNGs (one that carries its drawing opens; of another it says how to put it in). */
const OPENABLE = { name: '開けるファイル（.konai・図の入った .png）', extensions: ['konai', 'json', 'png'] };
const ALL_FILES = { name: 'すべてのファイル', extensions: ['*'] };
/** A drawing put into a picture is at most this long (as a drawing's file may be). */
const MAX_CARRIED = 200 * 1024 * 1024;
/** An SVG the page hands over is at most this long (its pictures are inside it). */
const MAX_SVG = 300 * 1024 * 1024;
const CARRYING_PNG = { name: '図の入った PNG（konai-draw が書き出したもの）', extensions: ['png'] };
// NOTE(types): looked up with a plain index, so an inherited key ("x.constructor", "x.toString") yields a
// function instead of undefined; only reachable if the dialog returns such a name despite its filter.
const IMAGE_TYPES: Readonly<Record<string, string>> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml', gif: 'image/gif', webp: 'image/webp' };
/** Same limit as MAX_IMAGE_BYTES in src/core/images.ts. */
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
/** How long to wait for the page to save before closing anyway. */
const FLUSH_TIMEOUT = 2000;
/** How much longer a write of a work that is under way then is waited for (its drawing and its meta are two files: main/works.ts) — not when the system ends the session. */
const WORK_WRITE_WAIT = 3000;
/** How long the page has to say that it heard the window is to be closed: one that says nothing (it hangs, or is not there yet) is not asked, and the window closes as it always did. */
const CLOSE_HEARD_MS = 2000;
/** For how long a page that says it waits for a save being written (files.ts `mayClose`: 2 s, then it answers or asks) is not closed by another ×. */
const CLOSE_SAVE_WAIT_MS = 3000;
/** How often in a row a page may say that something would be lost, with no question put to the person since, before its window closes all the same (a page that cannot ask must not keep it). */
const UNSAFE_TIMES = 2;
/** For how long after the system said that it ends the session (or told the app to end) a window closes unasked. */
const ENDING_MS = 60000;

/** Paths the user picked in a dialog. The renderer may only overwrite these. */
const approvedPaths = new Set<string>();
/** The revision of each of those files as the page was last handed it or wrote it (opened, saved, reopened): what a work's meta says the drawing is in step with (main/works.ts), unless the page took in a later one. */
const handedRevisions = new Map<string, string>();
/** The saves, file by file (turns.ts): two to one file are written in the order they were asked for. */
const saves = createTurns();

// ---- the table of windows ----
/** The asking of a page whether its window may be closed, while it is not answered: its number, whether the page said it heard, and the answer (`settle` gives it: true — it may close). */
interface CloseAsked { n: number; /** Asked as the system ends the session (see `leaveAtEnd`). */ atEnd: boolean; heard: boolean; timer: NodeJS.Timeout; done: Promise<boolean>; settle: (may: boolean) => void; /** Until when the page waits for a save being written before it answers or asks (ms; 0: it does not): a × until then does nothing. */ waitUntil: number; /** Whether the unsaved changes are kept by the app, as the page says when it comes to ask about them (null: it has not); `looked`: it has. */ kept: boolean | null; looked: Promise<void>; look: (kept: boolean) => void }
/** A window of the app's and what the app knows of it: one row of the table. Each window shows one drawing; a drawing is open in one window. */
interface Shown {
  /** Its page's id: what the row is found by. */
  id: number;
  win: BrowserWindow;
  /** The page is there (its start is over). */
  pageReady: boolean;
  /** The file of the drawing in the window, as the page says with its title (a path the person opened or saved); null: none. */
  drawingFile: string | null;
  /** That file as the table knows it (its real path; on Windows in small letters): null: none. Set a moment after `drawingFile` (`keying` is over then). */
  fileKey: string | null;
  keying: Promise<void>;
  titleNo: number;
  /** The files (as `fileKey`) the window was handed from outside and has not opened yet: they are this window's already — no second window is made for one. */
  claims: Set<string>;
  /** A file (as `fileKey`) the window is about to have — picked in its 開く, or being saved to under a new name — until its title says so (or it did not come to that: `taking` is dropped after a while). */
  taking: string | null;
  takingTimer: NodeJS.Timeout | undefined;
  /** Closes the window: its page writes what it keeps, and the window goes — unless the page says that something would be lost by it: then the person is asked. */
  leave: () => void;
  /** The system ends the session, and the window's page is being asked whether all is kept (`leaveAtEnd`). */
  atEnd: boolean;
  /** That drawing is a file's and has unsaved changes: it can go back to what is saved (the menu's item). */
  revert: boolean;
  /** The window is being closed: it takes no drawing any more. */
  closing: boolean;
  closeAsked: CloseAsked | null;
  /** How many windows of the system's it shows just now and waits for (a question, a place to save, a file to open): while one is there, it is not closed by a press on × (see createWindow). */
  dialogsOpen: number;
  /** The drawings asked for from outside that are not yet handed to its page (it is still starting). */
  askedWaiting: string[];
  /** The watch on its drawing's file (liveWatch.ts). */
  live: LiveWatch;
  /** The changes on their way to its page: handed on in their order, and before the answer to a save begun after them. */
  told: Promise<void>;
  /** Its line of the state file, as the page says it: what is selected, whether there are unsaved changes; null: none. */
  liveLine: { selected: string[]; dirty: boolean } | null;
}
const windows = new Map<number, Shown>();
/** The window the person used last (the one made last, until one is used). */
let lastUsed: Shown | null = null;
/** Whether the app ever had a window. */
let everShown = false;
/** The row of the window `page` is in; null: it is in none (a render's hidden page). */
const shownOf = (page: WebContents): Shown | null => windows.get(page.id) ?? null;
/** The window that is meant when none is named (a menu's press with no window told, where a new window is put): the one used last; null: there is none. */
function current(): Shown | null {
  if (lastUsed && windows.get(lastUsed.id) === lastUsed) return lastUsed;
  for (const w of windows.values()) return w;
  return null;
}
/** A file as the table of windows knows it: its real path (links followed), on Windows whatever the letters' case. */
const keyOf = (real: string): string => (process.platform === 'win32' ? real.toLowerCase() : real);
/** How long a file a window said it is about to have (`taking`) is held for it with no word from its page (ms). */
const TAKING_MS = 15000;
/**
 * The file `key` is `w`'s from now on, before its page says so with its title — unless another window has it: that
 * window is returned, and nothing is marked. Looked at and marked in one go (nothing is waited for in between):
 * two windows that take one file in the same moment do not both get it.
 */
function takeFile(w: Shown | null, key: string): Shown | null {
  const other = holderOf(key, w);
  if (other || !w) return other;
  clearTimeout(w.takingTimer);
  w.taking = key;
  w.takingTimer = setTimeout(() => { if (w.taking === key) w.taking = null; }, TAKING_MS);
  return null;
}
function tookNot(w: Shown | null, key: string): void {
  if (!w || w.taking !== key) return;
  clearTimeout(w.takingTimer);
  w.taking = null;
}
/** The window that has the drawing of the file `key` open, or was handed it and is about to (not `but`, not one that is closing); null: none. */
function holderOf(key: string, but: Shown | null = null): Shown | null {
  for (const w of windows.values()) if (w !== but && !w.closing && !w.win.isDestroyed() && (w.fileKey === key || w.taking === key || w.claims.has(key))) return w;
  return null;
}
/** No window takes a drawing any more: every one there was is closing, or closed. (Not while the app is starting, with no window yet.) */
function leavingApp(): boolean {
  if (!everShown) return false;
  for (const w of windows.values()) if (!w.closing) return false;
  return true;
}

// KONAI_APP_DATA: the app's data folder put elsewhere (the checks of a package use it, so that the owner's own
// settings and autosave are never touched — on every system; XDG_CONFIG_HOME does this on Linux only).
if (process.env.KONAI_APP_DATA) app.setPath('userData', process.env.KONAI_APP_DATA);
const userFile = (name: string): string => path.join(app.getPath('userData'), name);
/** This start is the app's — one with a window: not the MCP server, not a render (those are no apps with a drawing of their own, and are not counted). */
const APP_START = !process.argv.includes('--mcp') && !process.argv.includes('--konai-render');
// Linux: an AI that starts the MCP server may hand on only a few of its variables (Codex, Claude Desktop) — no DISPLAY,
// without which no Electron app starts. The server and a render show nothing, so they do without a display then.
// (Chromium has chosen its platform by now: this same process becomes the program again, told so — its input and output stay.)
if (process.platform === 'linux' && !APP_START && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY && !process.argv.some((a) => a.startsWith('--ozone-platform'))) {
  try {
    process.execve?.(process.execPath, [process.execPath, '--ozone-platform=headless', ...process.argv.slice(1)], process.env);
  } catch { /* it goes on, and says itself that it has no display */ }
}
/** What this start was given besides switches, as written: the drawings to open (konai-draw <drawing>; see below). */
const START_WORDS = APP_START ? fileArguments(process.argv, !!process.defaultApp) : [];
/** The first drawing this start was given, as a path (as written, or what a `file:` URL names); null: none. (All of them: START_FILES.) */
const START_FILE = START_WORDS.length ? pathOfArgument(START_WORDS[0]) : null;
/** What this start was given in place of a drawing and cannot read as a file (a URL of another kind); null: nothing such. */
const START_UNREAD = START_WORDS.length && START_FILE === null ? START_WORDS[0] : null;
/** The drawings this start is to open, each in a window of its own, as paths (what cannot be read as a file is left out). */
const START_FILES = START_UNREAD === null ? START_WORDS.map((word) => pathOfArgument(word)).filter((f): f is string => f !== null) : [];
// Whether this is the first konai-draw (with a window) over this data folder (main/instance.ts). There is one app
// over a data folder: only the first becomes it. A start that finds the folder held brings the app that runs to
// the front, or hands it its drawing, and is gone (see `handedOver`) — two apps would write one autosave, and the
// one closed last would do away with the other's unsaved drawing unasked. Asked after the data folder is set
// (another data folder, KONAI_APP_DATA, is another app), and not by the MCP server or a render.
// (Asked again by a start that waits for the konai-draw that holds the folder: see `handedOver`.)
// (Not asked by a start that only says its argument cannot be read: it holds nothing while its window is shown.)
let instance = APP_START && START_UNREAD === null ? claimInstance(app.getPath('userData')) : null;
// However the app ends (quit, or exit at once), short of being killed (the mark left then is nobody's: instance.ts).
if (instance) process.on('exit', () => { instance?.release(); });

/** A non-null object (arrays too), whose fields can be read and checked one by one. */
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';

/**
 * What is tidied when a window goes (`w`; null: the app goes, with all of them): its line of the state file, the
 * chat's conversation. Done once it is settled that the window closes (`leave` in createWindow) and when the app
 * quits ('will-quit') — never at 'before-quit', which Electron tells before the window is asked: the person who
 * is asked about unsaved changes there may say "cancel", and the app that stays would be left without them.
 */
const goes: ((w: Shown | null) => void)[] = [];
const windowGoes = (w: Shown | null): void => { for (const tidy of goes) tidy(w); };
app.on('will-quit', () => windowGoes(null));
/** A window of the system's is shown and waited for: counted for the app's window it belongs to (`w`; null: none). */
async function shown<T>(w: Shown | null, dialogOf: (win: BrowserWindow | null) => Promise<T>): Promise<T> {
  if (w) w.dialogsOpen++;
  try {
    return await dialogOf(w && !w.win.isDestroyed() ? w.win : null);
  } finally {
    if (w) w.dialogsOpen--;
  }
}
// The dialogs belong to the window whose page asked (`from`). One asked by nobody's page, or by a page that is
// in no window of the table, belongs to no window: never to another window than the one that asked.
const askedFrom = (from: WebContents | null): Shown | null => (from ? shownOf(from) : null);
const showOpenDialog = (options: OpenDialogOptions, from: WebContents | null) => shown(askedFrom(from), (win) => (win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options)));
const showSaveDialog = (options: SaveDialogOptions, from: WebContents | null) => shown(askedFrom(from), (win) => (win ? dialog.showSaveDialog(win, options) : dialog.showSaveDialog(options)));
const showMessageBox = (options: MessageBoxOptions, from: WebContents | null) => shown(askedFrom(from), (win) => (win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options)));

/** Whether there is anything of that name: a file, a folder, a link that leads nowhere. What cannot be told counts as there. */
const isThere = (file: string): Promise<boolean> => fs.lstat(file).then(() => true, (err: NodeJS.ErrnoException) => err?.code !== 'ENOENT');
/**
 * Where to write, asked in a save dialog: the file, or null when the person gave up. A name given with no
 * extension gets one (`ext`); when a file of that longer name is there already — one the dialog did not ask about —
 * the app asks before it is written over, and on "no" the dialog comes back, starting at the name as it was
 * given, without the extension (exportPath.ts: settleTarget). Not at the longer name: where the dialog itself
 * does not ask (Linux with no portal), 保存 pressed once more would then write over the file just refused — the
 * name as it was given is asked about by the app again. `own`: the open drawing's file, which a save may write
 * without asking.
 */
async function askWhere(options: SaveDialogOptions, ext: string, own: string | null, from: WebContents): Promise<string | null> {
  for (let start = options.defaultPath; ;) {
    const res = await showSaveDialog({ ...options, defaultPath: start, properties: ['showOverwriteConfirmation'] }, from);
    if (res.canceled || !res.filePath) return null;
    const target = await settleTarget(res.filePath, ext, own, isThere, async (file) => {
      const { response } = await showMessageBox({
        type: 'warning',
        message: `「${path.basename(file)}」はすでにあります。上書きしますか？`,
        detail: `名前に「.${ext}」が付いていなかったので、付けました。\n${file}`,
        buttons: ['上書きする', 'いいえ'],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
      }, from);
      return response === 0;
    });
    if (target !== null) return target;
    start = res.filePath;
  }
}

async function readText(file: string): Promise<string | null> {
  try {
    return await fs.readFile(file, 'utf8');
  } catch {
    return null;
  }
}

async function writeFileSafe(file: string, data: string | Buffer): Promise<boolean> {
  try {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, data);
    return true;
  } catch (err) {
    dialog.showErrorBox('保存できませんでした', `${file}\n${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}

/**
 * A drawing written to its file, whole or not at all (writeWhole.ts). `justBefore`: called at the last moment
 * before the file is changed. `quiet`: a failure is not told in a window (a save by itself that is tried again).
 */
async function writeDrawing(file: string, text: string, justBefore: () => Promise<void>, quiet: boolean): Promise<boolean> {
  try {
    await writeWhole(file, text, justBefore);
    return true;
  } catch (err) {
    if (!quiet) dialog.showErrorBox('保存できませんでした', `${file}\n${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}

/** The window a press in the menu was made in (`at`; the one used last when the system names none). */
function pressedIn(at?: BaseWindow): Shown | null {
  for (const s of windows.values()) if (s.win === at) return s;
  return current();
}
/** A press in the menu, told to the page of the window it was pressed in. */
function sendMenu(action: string, at?: BaseWindow, file?: string): void {
  const w = pressedIn(at);
  if (w && !w.win.isDestroyed()) w.win.webContents.send('menu', action, file);
}

/** ヘルプ > konai-draw について: name, version and build, licence; one button copies the version, one opens the repository. */
async function showAbout(at?: BaseWindow): Promise<void> {
  const w = pressedIn(at);
  const box = aboutBox({
    version: buildLabel(BUILD),
    electron: process.versions.electron ?? '',
    chrome: process.versions.chrome ?? '',
    node: process.versions.node,
  });
  const { response } = await showMessageBox({
    type: 'info',
    title: box.title,
    message: box.message,
    detail: box.detail,
    buttons: box.buttons,
    defaultId: box.defaultId,
    cancelId: box.cancelId,
    noLink: true,
    icon: nativeImage.createFromPath(APP_ICON).resize({ width: 64, height: 64 }),
  }, w && !w.win.isDestroyed() ? w.win.webContents : null);
  if (response === box.copyVersion) await clipboard.writeText(buildReport(BUILD)).catch(() => {});
  if (response === box.openRepository) await shell.openExternal(REPOSITORY_URL);
}

// 最近使ったファイル (main/recent.ts): the files saved or opened in a window of this app, in the menu and in the list
// of drafts. A file is noted when it is written ('save-file') and when a window has its drawing ('set-title').
const recent = createRecent(userFile('recent.json'), () => { if (Menu.getApplicationMenu()) showMenu(); });
const lookAtRecent = createLook((file) => fs.stat(file).then(() => realOf(file)));
/** How long the real path of a file just read or written is waited for (ms). */
const REAL_WAIT = 1000;
/** The notes on their way to the list: a window that closes waits for them a little. Nothing else does. */
const recentNoted = new Set<Promise<void>>();
function noteRecent(file: string): void {
  if (!isRecentFile(file)) return;
  let timer: NodeJS.Timeout | undefined;
  const noted = Promise.race([realOf(file), new Promise<string>((r) => { timer = setTimeout(() => r(path.resolve(file)), REAL_WAIT); })])
    .then((real) => { clearTimeout(timer); return recent.add({ path: file, key: keyOf(real) }); })
    .finally(() => recentNoted.delete(noted));
  recentNoted.add(noted);
}
/** The menu is made anew (its files are others): Electron changes no item's label in place. */
function showMenu(): void {
  Menu.setApplicationMenu(buildMenu());
  showRevert();
}
function recentMenu(): MenuItemConstructorOptions[] {
  const files = recent.list().map((f) => f.path), labels = recentLabels(files);
  if (!files.length) return [{ label: 'まだありません', enabled: false }];
  // (A single & would mark the letter after it as the item's key.)
  return files.map((file, i) => ({ label: labels[i].replace(/&/g, '&&'), click: (_item, at) => sendMenu('recent', at, file) }));
}

const REVERT_ITEM = 'revert';
function buildMenu(): Menu {
  const item = (label: string, accelerator: string, action: string): MenuItemConstructorOptions => ({ label, ...(accelerator ? { accelerator } : {}), click: (_item, at) => sendMenu(action, at) });
  return Menu.buildFromTemplate([
    {
      label: 'ファイル',
      submenu: [
        item('新規', 'CmdOrCtrl+N', 'new'),
        // Another window: the list of drafts when there is something to choose from, else a new drawing (as a start with no drawing).
        { label: '新しいウィンドウ', accelerator: 'CmdOrCtrl+Shift+N', click: () => { newWindow(); } },
        item('開く…', 'CmdOrCtrl+O', 'open'),
        { label: '最近使ったファイル', submenu: recentMenu() },
        item('下書きの一覧…', '', 'works'),
        item('画像を挿入…', 'CmdOrCtrl+I', 'insertImage'),
        { type: 'separator' },
        item('保存', 'CmdOrCtrl+S', 'save'),
        item('名前を付けて保存…', 'CmdOrCtrl+Shift+S', 'saveAs'),
        // Only for a drawing of a file that has unsaved changes (the page says which it is: 'set-title').
        { ...item('保存済みの中身に戻す', '', 'revert'), id: REVERT_ITEM, enabled: false },
        item('PNG で書き出し…', 'CmdOrCtrl+Shift+E', 'exportPng'),
        item('SVG で書き出し…', '', 'exportSvg'),
        { type: 'separator' },
        item('設定…', '', 'settings'),
        { type: 'separator' },
        { label: '終了', role: 'quit' },
      ],
    },
    {
      label: '編集',
      submenu: [
        // Shortcuts for undo / redo are handled in the page so they do not fire while typing text.
        { label: '元に戻す', click: (_item, at) => sendMenu('undo', at) },
        { label: 'やり直し', click: (_item, at) => sendMenu('redo', at) },
      ],
    },
    { label: 'ヘルプ', submenu: [{ label: 'konai-draw について', click: (_item, at) => { void showAbout(at); } }, { type: 'separator' }, { label: '開発者ツール', role: 'toggleDevTools' }] },
  ]);
}

/**
 * A new window, and its row of the table. `asked`: the drawing it is to open (a real path, handed from outside);
 * null: none — its page shows the list of drafts when there is something to choose from, else a new drawing.
 * It is put a little to the right of and below the window used last, the same size (main/windowPlace.ts).
 */
function createWindow(asked: string | null = null): Shown {
  const beside = current()?.win;
  const plain = beside && !beside.isDestroyed() && !beside.isMinimized() && !beside.isMaximized() && !beside.isFullScreen() ? beside.getBounds() : null;
  const created = new BrowserWindow({
    ...(plain ? besideWindow(plain, screen.getDisplayMatching(plain).workArea, [...windows.values()].filter((o) => !o.win.isDestroyed() && !o.win.isMinimized()).map((o) => o.win.getBounds())) : { width: 1280, height: 800 }),
    minWidth: 640,
    minHeight: 480,
    title: APP_NAME,
    icon: APP_ICON,
    backgroundColor: '#ffffff',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  const page = created.webContents;
  // The window's row of the table, until it is closed.
  const w: Shown = {
    id: page.id, win: created, pageReady: false, drawingFile: null, fileKey: null, keying: Promise.resolve(), titleNo: 0,
    claims: new Set(asked === null ? [] : [keyOf(asked)]), taking: null, takingTimer: undefined, leave: () => leave(), atEnd: false,
    revert: false, closing: false, closeAsked: null, dialogsOpen: 0,
    askedWaiting: asked === null ? [] : [asked],
    live: createLiveWatch({ onChange: (change) => tellChange(w, change) }),
    told: Promise.resolve(),
    liveLine: null,
  };
  windows.set(w.id, w);
  lastUsed = w;
  everShown = true;
  created.on('focus', () => { lastUsed = w; showRevert(); });
  // (Starts that asked for the window before there was one are answered now: see answerKnock.)
  for (const tell of windowWaited.splice(0)) tell();
  created.loadFile(path.join(__dirname, '..', 'src', 'index.html'));
  // This app never navigates away from its own page or opens other windows.
  page.on('will-navigate', (e) => e.preventDefault());
  page.setWindowOpenHandler(() => ({ action: 'deny' }));
  created.on('page-title-updated', (e) => e.preventDefault());
  // The window is to be closed (×; for 終了 and the app told to quit see `quitAll`). The page is asked first whether it may be
  // (app.ts `mayClose`): a drawing of a file with unsaved changes is asked about there — save, do not save, or
  // stay. Then the page gets one chance to write what it keeps by itself, and the window goes.
  // Nobody is asked when the system ends the session, or tells the app to end (see `systemEnds`): the window
  // closes as it always did, and what was not saved is kept by the app (the file is opened with it the next time).
  // Never a window that cannot be closed: a page that does not say it heard (it hangs, or is not there yet) is
  // not asked; a second × while the page is busy — saving to a disk that does not answer — closes without
  // waiting longer; and what the page throws counts as "close". A × while a question of the app's is on the
  // screen does nothing: that question is answered first.
  // But a page that says, as it writes its last, that something would be lost (it could not be written) has the
  // person asked: the window stays until then. (Only so often with no question coming of it: UNSAFE_TIMES.)
  let flushed = false, leaving = false, unsafeTimes = 0, questionsThen = 0;
  /** Whether the window goes, by itself: the page is asked, and its person maybe. */
  const askThenLeave = (): void => { void askClose(w).then((may) => { if (may) leave(); }); };
  const leave = (): void => {
    if (leaving) return;
    leaving = true;
    w.closing = true;
    // (Whoever waits for the page's answer is told: the window closes.)
    w.closeAsked?.settle(true);
    /** As the page says: nothing would be lost if the window went now (null: it said nothing). */
    let safe: boolean | null = null;
    const finish = (): void => {
      clearTimeout(timer);
      ipcMain.removeListener('flushed', heard);
      ipcMain.removeListener('flushing', says);
      if (safe === false && !page.isDestroyed() && !page.isCrashed()) {
        if (closeQuestions !== questionsThen) unsafeTimes = 0;
        questionsThen = closeQuestions;
        if (++unsafeTimes <= UNSAFE_TIMES) {
          leaving = w.closing = false;
          if (endingUnasked()) void leaveAtEnd(w);
          else askThenLeave();
          return;
        }
      }
      const close = (): void => {
        clearTimeout(wait);
        if (flushed) return;
        flushed = true;
        windowGoes(w);
        if (!created.isDestroyed()) created.close();
      };
      let wait: NodeJS.Timeout | undefined;
      if (endingUnasked()) return close();
      // A page that was not done in time may have a work half written (the drawing, not yet its meta): that write is let finish.
      // So are the preferences the page asked to be saved (asked before it said it has written: the last window's go with the app else).
      wait = setTimeout(close, WORK_WRITE_WAIT);
      void Promise.all([worksIpc.settled(), prefsSaved, ...recentNoted]).then(close);
    };
    // (Each page says for itself that it has written.)
    const says = (e: IpcMainEvent, now: unknown): void => { if (e.sender === page && typeof now === 'boolean') safe = now; };
    const heard = (e: IpcMainEvent, now: unknown): void => {
      if (e.sender !== page) return;
      says(e, now);
      finish();
    };
    const timer = setTimeout(finish, FLUSH_TIMEOUT);
    ipcMain.on('flushing', says);
    ipcMain.on('flushed', heard);
    if (page.isDestroyed()) finish();
    else page.send('flush');
  };
  created.on('close', (e) => {
    if (flushed || page.isDestroyed() || page.isCrashed()) {
      w.closing = true;
      return;
    }
    e.preventDefault();
    if (leaving) return;
    if (endingUnasked()) return void leaveAtEnd(w);
    // (Asked already, and the page has not answered: with no question on the screen it is busy — not waited for longer.
    // But for a page that said it waits for a save being written: it answers, or asks, within that time.)
    if (w.closeAsked) {
      if (w.dialogsOpen > 0 || Date.now() < w.closeAsked.waitUntil) return;
      if (w.closeAsked.kept !== false) return leave();
      // (Answered, and what was chosen takes long — a save to a disk that does not answer —, with the changes kept
      // nowhere: asked anew, so that "do not save" can be chosen still.)
      w.closeAsked.settle(false);
    }
    if (w.dialogsOpen > 0) return;
    askThenLeave();
  });
  // Windows ends the session (shutdown, restart, log-off): the process is ended right after — no window is
  // closed, nothing is asked. The page writes what it keeps by itself once more while there is time.
  const sessionEnds = (): void => {
    systemEnds();
    if (!page.isDestroyed()) page.send('flush');
  };
  created.on('query-session-end', sessionEnds);
  created.on('session-end', sessionEnds);
  created.on('closed', () => {
    windows.delete(w.id);
    if (lastUsed === w) lastUsed = null;
    w.closing = true;
    w.closeAsked?.settle(true);
    w.live.stop();
    showRevert();
  });
  return w;
}
/** A new window with no drawing named (the menu's 新しいウィンドウ, the icon pressed again), before the others. */
function newWindow(): void {
  front(createWindow());
}

// ---- closing: asked first; not when the system ends the session ----
/** Counts the askings of a page whether its window may be closed (CloseAsked, in the window's row). */
let closeAskedNo = 0;
/**
 * The page of `w` is asked whether its window may be closed (app.ts `mayClose`: a file's drawing with unsaved
 * changes is asked about there): true — it may. A page that does not say it heard (it hangs, or is not there
 * yet) is not waited for: true. Asked already and not answered: that answer. `atEnd`: as the system ends the
 * session — asked in place of another asking that is not answered.
 */
function askClose(w: Shown, atEnd = false): Promise<boolean> {
  if (w.closeAsked && (!atEnd || w.closeAsked.atEnd)) return w.closeAsked.done;
  w.closeAsked?.settle(false);
  let answer: (may: boolean) => void = () => undefined;
  const done = new Promise<boolean>((r) => { answer = r; });
  let seen: () => void = () => undefined;
  const looked = new Promise<void>((r) => { seen = r; });
  const asked: CloseAsked = {
    atEnd, kept: null, looked,
    look: (kept) => {
      asked.kept = kept;
      seen();
    },
    n: ++closeAskedNo, heard: false, done, waitUntil: 0,
    timer: setTimeout(() => { if (!asked.heard) asked.settle(true); }, CLOSE_HEARD_MS),
    settle: (may) => {
      clearTimeout(asked.timer);
      if (w.closeAsked === asked) w.closeAsked = null;
      answer(may);
    },
  };
  w.closeAsked = asked;
  w.win.webContents.send('close-asked', asked.n, atEnd);
  return done;
}
/**
 * 終了, and the app told to quit: every window is asked in turn whether it may close — a window whose question is
 * about to be on the screen comes to the front for it —, and only when all may do they close, all of them; the
 * app quits when the last is gone. One "cancel", and none closes: the app stays as it is (what was saved on the
 * way is saved; a window whose person chose not to save keeps its changes as before: its page is told,
 * 'close-kept'). A window that shows a question of its own just now is not asked: that question is answered
 * first, and the app stays. When the system ends the session nobody is asked (see `systemEnds`).
 */
let quitAsking = false;
/** How many questions about unsaved changes were put on the screen (confirm-discard): 終了 asks its windows again after a round that showed one. */
let closeQuestions = 0;
/** 終了 asks a window once more (a round after the first). */
let quitAgain = false;
async function quitAll(): Promise<void> {
  if (quitAsking) return;
  quitAsking = true;
  try {
    const agreed: Shown[] = [];
    // Asked round after round, until a round shows no question: while one window's question was on the screen
    // the person may have drawn in a window that had answered — that one is asked again (its page asks nothing
    // when its drawing is as it was at its answer: files.ts `mayClose`), not closed with changes nobody was asked about.
    for (let round = 0, shown = -1; shown !== closeQuestions && round < 20; round++) {
      shown = closeQuestions;
      agreed.length = 0;
      for (const w of [...windows.values()]) {
      if (endingUnasked()) break;
      if (w.closing || w.win.isDestroyed() || w.win.webContents.isDestroyed() || w.win.webContents.isCrashed()) continue;
      let may = false;
      if (w.closeAsked || w.dialogsOpen === 0) {
        // (In a later round only the window that does ask comes to the front: see confirm-discard.)
        if (w.revert && round === 0) front(w);
        quitAgain = round > 0;
        may = await askClose(w);
        quitAgain = false;
      } else front(w);
      if (may || endingUnasked()) {
        agreed.push(w);
        continue;
      }
      // (Every window: one that agreed in a round before, and was not come to in this one, stays too.)
      for (const a of windows.values()) if (!a.closing && !a.win.isDestroyed() && !a.win.webContents.isDestroyed()) a.win.webContents.send('close-kept');
      return;
      }
    }
    for (const w of [...windows.values()]) {
      if (endingUnasked()) void leaveAtEnd(w);
      else w.leave();
    }
  } finally {
    quitAsking = false;
  }
}
// (Electron would close the windows one by one, and stop at the first that does not close at once: every window
// of ours first lets its page write. So the windows are closed here; with none left, the app quits as ever.)
app.on('before-quit', (e) => {
  if (!windows.size) return;
  e.preventDefault();
  if (endingUnasked()) for (const w of [...windows.values()]) void leaveAtEnd(w);
  else void quitAll();
});
// The page says it heard — and is told whether it is still asked: one that hears late (it was busy for longer
// than it is waited for) is not, and puts no question on a window that is closing.
ipcMain.handle('close-heard', (e, n: unknown): boolean => {
  const asked = shownOf(e.sender)?.closeAsked;
  if (!asked || n !== asked.n) return false;
  asked.heard = true;
  clearTimeout(asked.timer);
  return true;
});
// The page waits for a save being written before it answers (once in an asking, for a time that ends by itself:
// never a window that cannot be closed).
ipcMain.on('close-waiting', (e, n: unknown) => {
  const asked = shownOf(e.sender)?.closeAsked;
  if (asked && n === asked.n && asked.waitUntil === 0) asked.waitUntil = Date.now() + CLOSE_SAVE_WAIT_MS;
});
// The page's answer: true — the window may close (nothing unsaved, or saved, or given up); false — it stays.
ipcMain.on('close-answer', (e, n: unknown, may: unknown) => {
  const asked = shownOf(e.sender)?.closeAsked;
  if (asked && n === asked.n) asked.settle(may !== false);
});
/**
 * Until when a window closes unasked (ms; 0: never said). The system ends the session — shutdown, restart,
 * log-out — or tells the app to end: a question then would hold the system up (or be killed with the app, half
 * answered). What was not saved is not lost: the app keeps it, and the file is opened with it the next time.
 *   Linux    the session's end reaches the app as a signal (SIGTERM; SIGHUP, SIGINT from a terminal).
 *   macOS    the system says that it powers off or logs out (powerMonitor 'shutdown'), then tells the app to quit.
 *   Windows  the window is told (query-session-end, session-end: createWindow), and the process is ended at once.
 * Only for a while: a shutdown another program held up leaves the app running, and its next × asks again.
 */
let endingUntil = 0;
const endingUnasked = (): boolean => Date.now() < endingUntil;
function systemEnds(): void {
  endingUntil = Date.now() + ENDING_MS;
}
/** No question is put on the window: it is closing, or it was to be closed when the system ended the session. */
const asksNobody = (w: Shown | null): boolean => !!w && (w.closing || ((endingUnasked() || w.atEnd) && w.closeAsked !== null && w.closeAsked.kept !== false));
/**
 * The window goes as the system ends the session: unasked, once its page says that all is kept — written just now,
 * pictures and all. When it is not (the write failed, or is not done in time) the person is asked, and the window
 * goes, or stays, by the answer. A page that says nothing at all is not waited for longer.
 */
async function leaveAtEnd(w: Shown): Promise<void> {
  // (Its question is on the screen, held up by which the session does not end: should the app stay, it asks again as ever.)
  const held = (): boolean => w.closeAsked?.kept === false;
  if (w.closing) return;
  if (held()) endingUntil = 0;
  if (held() || w.atEnd) return;
  w.atEnd = true;
  const said = async (asked: CloseAsked): Promise<void> => {
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([asked.done, asked.looked, new Promise<void>((r) => { timer = setTimeout(r, CLOSE_SAVE_WAIT_MS); })]);
    clearTimeout(timer);
  };
  try {
    // It was about to be closed, and waits for a save or the write of what the app keeps: its page says in a moment.
    const first = w.closeAsked;
    if (first && !first.atEnd) {
      if (first.kept === null && w.dialogsOpen === 0) await said(first);
      if (w.closing) return;
      if (first.kept === true) return w.leave();
      if (held()) {
        endingUntil = 0;
        return;
      }
    }
    const answer = askClose(w, true), asked = w.closeAsked;
    if (asked) {
      await said(asked);
      if (asked.kept === null && w.closeAsked === asked) return w.leave();
    }
    if (await answer) w.leave();
    else endingUntil = 0;
  } finally {
    w.atEnd = false;
  }
}
/**
 * The signals that tell the app to end are heard from here on (called once Electron is ready: its own handlers,
 * which quit the app, are set while it starts, and take the place of any set before — a signal that comes
 * earlier quits an app that has no window yet). A handler of ours takes the place of Electron's: so it quits.
 */
function hearSignals(): void {
  if (process.platform === 'win32') return;
  for (const signal of ['SIGTERM', 'SIGHUP', 'SIGINT'] as const) process.on(signal, () => { systemEnds(); app.quit(); });
}
/** ファイル → 保存済みの中身に戻す can be pressed, or not: as the drawing of the window used last says (one menu for all windows). */
function showRevert(): void {
  const item = Menu.getApplicationMenu()?.getMenuItemById(REVERT_ITEM);
  if (item) item.enabled = current()?.revert === true;
}

/** The drawing in `file` — one the person chose in the dialog, or named when the app was started — for the page to open. */
async function readOpened(file: string): Promise<OpenedFile | null> {
  // A picture konai-draw exported carries its drawing: that drawing is opened, as a new one with no file (saving
  // it never writes over the picture).
  if (path.extname(file).toLowerCase() === '.png') {
    try {
      const drawing = carriedDrawing(new Uint8Array(await fs.readFile(file)));
      if (drawing === null) {
        dialog.showErrorBox('開けませんでした', `この PNG には図が入っていません（画像だけの PNG です）。\n画像として図に置くには、「ファイル」→「画像を挿入…」で選ぶか、キャンバスへドラッグしてください。\n${file}`);
        return null;
      }
      return { path: null, text: drawing, from: path.basename(file) };
    } catch {
      dialog.showErrorBox('開けませんでした', file);
      return null;
    }
  }
  // (Being saved just now: read once it is written.)
  await saves.over(file);
  const text = await readText(file);
  if (text === null) {
    dialog.showErrorBox('開けませんでした', file);
    return null;
  }
  approvedPaths.add(file);
  // (A file that is no drawing is refused by the page, which keeps the drawing it has: that drawing — maybe this very file's, as it was — is not in step with what was read here.)
  if (parseScene(text).ok) handedRevisions.set(file, revisionOfText(text));
  return { path: file, text };
}

ipcMain.handle('open-file', async (e): Promise<OpenedFile | null> => {
  const res = await showOpenDialog({ properties: ['openFile'], filters: [OPENABLE, ...FILTERS, CARRYING_PNG, ALL_FILES] }, e.sender);
  if (res.canceled || !res.filePaths[0]) return null;
  return openChosen(e.sender, res.filePaths[0]);
});
/** The file the person chose (in the dialog, or in 最近使ったファイル), for the page `from` to open; null: not opened here. */
async function openChosen(from: WebContents, file: string): Promise<OpenedFile | null> {
  // Open in another window: that window comes to the front, and this one stays as it is.
  // (This window's from here on, before its page says so: another window that picks it meanwhile is turned away.)
  // (A picture is opened as a drawing with no file: it is nobody's.)
  const me = shownOf(from), key = keyOf(await realOf(file));
  const other = path.extname(file).toLowerCase() === '.png' ? null : takeFile(me, key);
  if (other) {
    front(other);
    return null;
  }
  const opened = await readOpened(file);
  if (opened === null) tookNot(me, key);
  return opened;
}
// 最近使ったファイル. The list is given as it is kept: no file of it is looked at.
ipcMain.handle('recent-list', (): RecentShown[] => recent.list().map((f) => ({ path: f.path, open: holderOf(f.key) !== null })));
// One of them is chosen: looked at first, before anything is asked about the drawing that is open.
ipcMain.handle('recent-look', async (e, file: unknown): Promise<RecentLook> => {
  if (typeof file !== 'string' || !recent.knows(file)) return 'gone';
  // (By where it leads now: a link may lead elsewhere than when it was noted. Only a file that cannot be asked is known as it was noted.)
  const { look, real } = await lookAtRecent(file);
  const key = real === null ? recent.list().find((f) => f.path === file)?.key : keyOf(real);
  const holder = key === undefined ? null : holderOf(key);
  if (holder) {
    noteRecent(file);
    if (holder === shownOf(e.sender)) return 'here';
    front(holder);
    return 'elsewhere';
  }
  if (look === 'gone') await recent.remove(file);
  return look;
});
ipcMain.handle('recent-open', async (e, file: unknown): Promise<OpenedFile | null> => (typeof file === 'string' && recent.knows(file) ? openChosen(e.sender, file) : null));

// ---- one app over a data folder; konai-draw <drawing>: a drawing named when the app is started (docs/architecture.md §5.31) ----
// Another app (konai-note) starts konai-draw with a drawing, and so does the system for a .konai file that is
// double-clicked. There is one app over a data folder, with a window for each drawing: the drawing is opened in a
// new window of the konai-draw that runs — or, with none running, of this one. A drawing that is open already is
// not read again: its window comes to the front, the drawing as it is. Started with no drawing while a konai-draw
// runs (the icon pressed again), that one opens a new window (the list of drafts, or a new drawing). The one that
// was started says what it wants through the running app's door (main/door.ts) and is gone. Several drawings
// named at once are opened each in a window of its own.
/** The drawings asked for from outside (whole paths, links followed): the page may open these, and no other path it names. */
const askedPaths = new Set<string>();
/** Those asked for while the app could make no window yet (it is still starting): each gets its window once it can. */
const startFiles: string[] = [];
/** The app can make windows (Electron is ready, and this start is the app). */
let canShow = false;
/** Those waiting for this app's window to be there (it is still starting): told when it is made. */
const windowWaited: (() => void)[] = [];
/** Over once this app has a window (at once when it has one). */
const windowThere = (): Promise<void> => (windows.size ? Promise.resolve() : new Promise((r) => { windowWaited.push(r); }));
const realOf = async (file: string): Promise<string> => fs.realpath(file).catch(() => path.resolve(file));
/** Whether two paths name one file (links followed; on Windows, whatever the letters' case). */
async function sameFile(a: string, b: string): Promise<boolean> {
  const [ra, rb] = await Promise.all([realOf(a), realOf(b)]);
  return process.platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}
/** The window before the others, for the person to see what they asked for. */
function front({ win }: Shown): void {
  if (win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  if (process.platform === 'win32') {
    // Windows lets no app in the background take the front by asking (the taskbar blinks instead): over the
    // others for a moment, it is on top of them.
    win.setAlwaysOnTop(true);
    win.focus();
    win.setAlwaysOnTop(false);
  } else {
    win.focus();
  }
  if (process.platform === 'darwin') app.focus({ steal: true });
}
/** `file` (a real path) is opened in a new window of its own — once the app can make windows. Not twice: a file that waits for its window, waits once. */
function openInWindow(file: string): void {
  askedPaths.add(file);
  if (canShow) front(createWindow(file));
  else if (!startFiles.some((f) => keyOf(f) === keyOf(file))) startFiles.push(file);
}
/**
 * The person is told that a drawing handed to the app is not there. In a window of its own that nothing waits
 * for: the app goes on meanwhile (other drawings are handed over and opened), and whoever handed the file over has
 * its answer already. (Before the app can show anything — it is starting — once it can.)
 */
function tellMissing(file: string): void {
  void app.whenReady().then(() => dialog.showMessageBox({ type: 'error', title: APP_NAME, message: '開けませんでした', detail: file, buttons: ['OK'], noLink: true })).catch(() => undefined);
}
/** A knock at the door: another konai-draw was started — with `file`, or (`show`) with no drawing at all. */
async function answerKnock({ file, take, show = false }: Knock): Promise<DoorAnswer> {
  const first = (await instance?.first) === true;
  if (show) {
    // Started with no drawing: a new window (the list of drafts, or a new drawing). Nothing of the other windows is touched.
    // (Not when every window is being closed: the start waits for this app to be gone, and is the app then.)
    // No window yet — the app is starting: answered once its first window is there, not before. An app that is
    // killed, or hangs, before it has a window would else have told every start "it is shown": all of them gone
    // with status 0, and nothing on the screen. The start waits meanwhile, as it waits for a door: when this app is
    // gone it becomes the app itself, and when no answer comes in all its time it says so (main.ts: handedOver).
    if (!leavingApp()) await windowThere();
    if (leavingApp()) return { has: false, first, taken: false, shown: false };
    newWindow();
    return { has: false, first, taken: false, shown: true };
  }
  if (leavingApp()) return { has: false, first, taken: false };
  // The window that has the drawing open (or is about to), when one has: to the front, the drawing as it is.
  const has = holderOf(keyOf(file));
  if (has) {
    front(has);
    return { has: true, first, taken: false };
  }
  if (!take) return { has: false, first, taken: false };
  // A file that is not there gets no window: the person is told (as when it cannot be opened), and that is all.
  // (Answered first, and the notice not waited for: the start that handed it over is gone, and the app goes on.)
  if (!(await isThere(file))) {
    tellMissing(file);
    return { has: false, first, taken: true };
  }
  // (Looked at once more: the same drawing handed over in the same moment got its window meanwhile.)
  const meanwhile = holderOf(keyOf(file));
  if (meanwhile) {
    front(meanwhile);
    return { has: true, first, taken: false };
  }
  // A window of its own. (Taken before the app can make windows too — it is starting: opened once it can.)
  openInWindow(file);
  return { has: false, first, taken: true };
}
/** The door: a konai-draw started from here on reaches this one through it (it hands its drawing over, or asks for the window). Opened as soon as this is the app — before Electron is ready, long before there is a window. */
function beTheApp(): void {
  void openDoor(app.getPath('userData'), answerKnock).then((door) => { if (door) process.on('exit', door.close); });
}
/** How long a start waits for the konai-draw that holds the data folder to answer it (to take its drawing, or to come to the front). */
const HAND_OVER_MS = 30000;
/**
 * A konai-draw that holds the data folder has opened its door by this long after it took the folder: it opens it
 * the moment it is the app, before Electron is ready (beTheApp) — a matter of milliseconds, whatever the time its
 * window takes. One that holds the folder this long with no door will not open one.
 */
const DOOR_DUE_MS = 10000;
/**
 * What becomes of this start — one given `file` (its first drawing; the others follow: `handing`), or one given no
 * drawing (null). 'over': a konai-draw that runs answered — it shows the drawing, or will; with no drawing, its window
 * came to the front — nothing is left to do here. 'app': none runs — this one is the app. 'refused': another
 * konai-draw holds the data folder, has a door, and did not answer in all that time (it hangs). 'deaf': the
 * konai-draw that holds the data folder has no door (it is one from before 0.9.6, or hangs): waiting longer
 * would bring nothing. 'old' (no drawing given): a konai-draw of 0.9.6 runs — it answers at its door, and knows
 * no way to be brought to the front. In these three nothing is opened and nothing shown. Never a second app
 * beside the one that holds the folder: the two would write one autosave, and the one closed last would do away
 * with the other's unsaved drawing unasked. How long the other takes to start therefore decides nothing: it is
 * waited for as long as it is there and may yet open its door — whether it still is there, is asked of its mark
 * again and again (main/instance.ts: the mark of an app that is gone is taken, so one left behind by a crash
 * holds nobody up). Two started in the same moment: one of them holds the folder, and the other waits for its door.
 * (Where no mark can be made at all — a folder that cannot be written, no sockets — nothing says another
 * konai-draw is there: such a start is the app, as it always was; kept out, konai-draw would not start there at all.)
 */
async function handedOver(file: string | null): Promise<'over' | 'app' | 'refused' | 'asking' | 'deaf' | 'old'> {
  const userData = app.getPath('userData');
  /** Since when this start has seen the folder held with no door (null: a door was there when last looked). */
  let noDoorSince: number | null = null;
  for (const until = Date.now() + HAND_OVER_MS; ;) {
    const ms = Math.max(500, Math.min(10000, until - Date.now()));
    const got = await (file === null ? knockToShow(userData, ms) : knock(userData, file, ms)).catch(() => null);
    if (got === 'old') return 'old';
    if (got && got !== 'asking') return 'over';
    if (!instance || await instance.state !== 'second') return 'app';
    // (Not taken to the end because the person there is being asked whether the window is to close: said so.)
    if (Date.now() >= until) return got === 'asking' ? 'asking' : 'refused';
    // Another konai-draw holds the data folder and did not answer: it is starting, its door not yet open — or
    // its window is being closed — or it is gone by now, and the folder is this one's.
    await new Promise((r) => { setTimeout(r, 200); });
    instance.release();
    instance = claimInstance(userData);
    // Gone (the folder is this one's now), or a door is there: asked again above.
    if (await instance.state !== 'second' || hasDoor(userData)) {
      noDoorSince = null;
      continue;
    }
    // It is still there — it answered just now — and has no door. For as long as it has held the folder (as its
    // mark says, where marks have a time; else as seen from here), it is not one that is about to open one.
    noDoorSince ??= Date.now();
    const held = heldSince(userData);
    if (Math.max(Date.now() - noDoorSince, held === null ? 0 : Date.now() - held) >= DOOR_DUE_MS) return 'deaf';
  }
}
/**
 * Ends this process with `status`: what is to be used instead of `app.exit`, which must not be called while the
 * app is still starting — before 'ready', in its handlers, or in what follows app.whenReady() without a turn of the
 * event loop between. Chromium starts its helper processes on another thread then, and Electron ends by a plain C
 * exit() under it: on Windows, now and then, an access violation (status 0xC0000005 for the one that was
 * asked for; electron/electron#55011). A timer set once the app is ready comes when the main loop runs: from
 * there the app shuts down the whole way (with its 'quit' event).
 */
function endApp(status: number): void {
  void app.whenReady().then(() => setTimeout(() => app.exit(status), 0));
}
/** How long the window that says a start came to nothing stays when nobody answers it: the start ends then all the same. */
const REFUSAL_SHOWN_MS = 60000;
/**
 * This start comes to nothing — its drawing is not opened, or (given none) the konai-draw that runs could not be
 * brought to the front: said on standard error (`said`), for the program that started this one — and in a window,
 * for the person. A start is always somebody asking to see konai-draw (a press in konai-note, a double click, the
 * icon, a command line), and an app that started konai-draw may show nothing of its own: without the window,
 * nothing at all would happen on the screen. The reason is on standard error before the window is there, so a
 * program that reads it is not kept waiting; the status is 1, once the window is answered — or after a minute,
 * for a start nobody watches (a script must not hang on a window).
 */
async function tellNothing(said: string, message: string, detail: string): Promise<void> {
  process.stderr.write(`konai-draw: ${said}\n`);
  // (With no screen at all — Chromium started headless, as the checks start it — there is nothing to show a window on.)
  if (app.commandLine.getSwitchValue('ozone-platform') === 'headless') return;
  let timer: NodeJS.Timeout | undefined;
  const shown = dialog.showMessageBox({ type: 'warning', title: APP_NAME, message, detail, buttons: ['OK'], noLink: true }).catch(() => undefined);
  await Promise.race([shown, new Promise((r) => { timer = setTimeout(r, REFUSAL_SHOWN_MS); })]);
  clearTimeout(timer);
}
/** The konai-draw that runs did not answer this start (`end`): the drawing it was given is not opened; given none, that one's window is not brought to the front. */
async function tellRefused(end: 'refused' | 'asking' | 'deaf' | 'old'): Promise<void> {
  const secs = HAND_OVER_MS / 1000;
  if (end === 'asking') {
    // It answers — and waits for its person's answer: nothing is wrong with it, and it need not be closed.
    await tellNothing(
      `another konai-draw is running and asks its person whether its window is to close; the drawing was not taken in ${secs} s, and was not opened (${START_FILE ?? ''})`,
      '図を開けませんでした',
      `開いている konai-draw が、閉じる前の問い（保存していない変更があります）への答えを待っています。\n答えてから、もう一度開いてください。\n\n${START_FILE ?? ''}`,
    );
    return;
  }
  if (START_FILE !== null) {
    // (Never 'old': an app of 0.9.6 takes a drawing.)
    await tellNothing(
      end === 'refused'
        ? `another konai-draw is running and did not take the drawing in ${secs} s; it was not opened (${START_FILE})`
        : `another konai-draw is running and did not take the drawing: it has no door for one (it is a version before 0.9.6, or does not respond); it was not opened (${START_FILE})`,
      '図を開けませんでした',
      `${end === 'refused'
        ? `すでに開いている konai-draw が、${secs} 秒たっても図を受け取りませんでした（応答していません）。`
        : 'すでに開いている konai-draw が、図を受け取れません（0.9.5 以前の版か、応答していません）。'}\n開いている konai-draw を閉じてから、もう一度開いてください。\n\n${START_FILE}`,
    );
    return;
  }
  await tellNothing(
    end === 'refused'
      ? `another konai-draw is running and did not answer in ${secs} s; it was not brought to the front, and no second one was started`
      : 'another konai-draw is running and cannot be brought to the front (it is version 0.9.6 or older, or does not respond); no second one was started',
    'konai-draw はすでに開いています',
    `${end === 'refused'
      ? `すでに開いている konai-draw が、${secs} 秒たっても応えませんでした（応答していません）。`
      : 'すでに開いている konai-draw を、前に出せません（0.9.6 以前の版か、応答していません）。'}\nそのウィンドウを使ってください。新しく開くときは、開いている konai-draw を閉じてから、もう一度起動してください。`,
  );
}
/** What became of this start: asked at once, while Electron is still starting. (Null: the MCP server, a render, or a start that only says its argument cannot be read.) */
const handing = !APP_START || START_UNREAD !== null ? null : Promise.all(START_FILES.map((f) => realOf(path.resolve(f)))).then(async (named) => {
  // (A drawing named twice is opened once.)
  const files = named.filter((f, i) => named.findIndex((g) => keyOf(g) === keyOf(f)) === i);
  const end = await handedOver(files[0] ?? null);
  if (end === 'app') {
    // Each drawing gets its window once what the start brings back is there.
    for (const file of files) openInWindow(file);
    beTheApp();
  } else if (end === 'over') {
    // The konai-draw that runs took the first: the others are handed to it one by one, each for a window of its own.
    for (const file of files.slice(1)) {
      const got = await knock(app.getPath('userData'), file, 10000).catch(() => null);
      if (got !== 'shown' && got !== 'taken') process.stderr.write(`konai-draw: the konai-draw that runs did not take this drawing; it was not opened (${file})\n`);
    }
  }
  return end;
});
// The page is there (its start is over): what was asked for meanwhile is handed to it, in order.
ipcMain.on('open-asked-ready', (e) => {
  const w = shownOf(e.sender);
  if (!w || w.win.isDestroyed()) return;
  w.pageReady = true;
  for (const file of w.askedWaiting.splice(0)) e.sender.send('open-asked', file);
});
// The page is through with a drawing it was handed (it is open, or could not be opened): the window has it as its drawing, or not at all.
// The page's 開く (or save under a new name) is over. Its title — sent before this — says what its drawing's file
// is now: a file held for the window that is not that one did not come to it, and is let go at once (not after TAKING_MS).
ipcMain.on('take-done', (e) => {
  const w = shownOf(e.sender);
  if (w) void w.keying.then(() => { if (w.taking !== null && w.taking !== w.fileKey) tookNot(w, w.taking); });
});
ipcMain.on('asked-done', (e, file: unknown) => {
  const w = shownOf(e.sender);
  if (w && typeof file === 'string') void w.keying.then(() => { w.claims.delete(keyOf(file)); });
});
// Whether the drawing asked for is the one open (`current`: its file, as the page has it).
ipcMain.handle('asked-is-open', async (_e, file: unknown, current: unknown): Promise<boolean> => (
  typeof file === 'string' && askedPaths.has(file) && typeof current === 'string' && approvedPaths.has(current) && sameFile(file, current)));
ipcMain.handle('open-asked', async (_e, file: unknown): Promise<OpenedFile | null> => (typeof file === 'string' && askedPaths.has(file) ? readOpened(file) : null));

ipcMain.handle('open-images', async (e): Promise<PickedImages | null> => {
  const res = await showOpenDialog({
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: '画像', extensions: Object.keys(IMAGE_TYPES) }],
  }, e.sender);
  if (res.canceled || !res.filePaths.length) return null;
  const items: PickedImage[] = [], tooLarge: string[] = [];
  for (const file of res.filePaths) {
    const mimeType = IMAGE_TYPES[path.extname(file).slice(1).toLowerCase()];
    if (!mimeType) continue;
    try {
      if ((await fs.stat(file)).size > MAX_IMAGE_BYTES) {
        tooLarge.push(path.basename(file));
        continue;
      }
      items.push({ name: path.basename(file), mimeType, bytes: new Uint8Array(await fs.readFile(file)) });
    } catch {
      // Unreadable: the page reports what it could not take in.
    }
  }
  return { items, tooLarge };
});

// Live sync (liveWatch.ts): each window's drawing's file is watched (Shown.live); a change from outside is handed
// to that window's page, which takes it into the drawing it has open. Only a file the user opened or saved through
// a dialog can be watched.
function tellChange(w: Shown, change: LiveChange): void {
  // Whose change: the MCP server notes the revisions it writes (liveState.ts).
  const whose = agentWrote(app.getPath('userData'), w.live.real() ?? change.file, change.revision).catch(() => false);
  w.told = w.told.then(() => whose).then((agent) => {
    if (!w.win.isDestroyed()) w.win.webContents.send('live-change', { ...change, by: agent ? 'agent' : 'other' });
  });
}
// The app's lines of the state file, one for each window that shows a file's drawing: the drawing open, what is
// selected in it. Renewed while it is open (a line grown old is of an app that is gone), taken away when the
// window follows no file, when it closes and when the app quits.
/** The writes of the state file (liveState.ts): one after the other, none once the app quits. */
let liveSaidOf: LiveLine | null = null;
const liveSaid = (): LiveLine => (liveSaidOf ??= liveLineOf(app.getPath('userData')));
const tellLive = (): void => {
  const lines: LiveEntry[] = [], at = Date.now();
  for (const w of windows.values()) {
    const file = w.live.real();
    // (No line once the window is closing: what the page says while it writes its last is not put back in the
    // file — the app is gone a moment later, and a line written then would be left behind.)
    if (file && w.liveLine && !w.closing) lines.push({ file, revision: w.live.known(), selected: w.liveLine.selected, dirty: w.liveLine.dirty, at });
  }
  liveSaid().say(lines);
};
if (!process.argv.includes('--konai-render') && !process.argv.includes('--mcp')) {
  setInterval(() => { for (const w of windows.values()) if (w.live.watched() && w.liveLine) return tellLive(); }, 20000).unref();
  // (Not at 'before-quit': that comes before the window is asked to close, and the person may say no — the app
  // stays then, and its line with it. See `goes`.)
  goes.push((gone) => {
    for (const w of gone ? [gone] : windows.values()) w.liveLine = null;
    tellLive();
  });
  // At the quit itself the lines are taken away before the process is gone, and no write that goes on by itself is
  // begun: it would not be done by then, and would leave its temporary file in the data folder. (Told first of
  // all at 'will-quit' — before `goes` is gone through there, which asks for such a write.)
  app.prependListener('will-quit', () => {
    for (const w of windows.values()) w.liveLine = null;
    liveSaid().endNow();
  });
}
ipcMain.handle('live-state', async (e, said: unknown): Promise<void> => {
  const w = shownOf(e.sender);
  if (!w || !isRecord(said) || !Array.isArray(said.selected)) return;
  const names: readonly unknown[] = said.selected;
  w.liveLine = { selected: names.filter((s): s is string => typeof s === 'string' && s.length <= 100).slice(0, MAX_SELECTED), dirty: said.dirty === true };
  tellLive();
});
ipcMain.handle('live-watch', async (e, file: unknown, text: unknown): Promise<boolean> => {
  const w = shownOf(e.sender);
  if (!w) return false;
  const ok = typeof file === 'string' && approvedPaths.has(file) && typeof text === 'string';
  await w.live.watch(ok ? file : null, ok ? text : null);
  if (!ok) w.liveLine = null;
  tellLive();
  return ok;
});
ipcMain.handle('live-check', async (e): Promise<LiveChange | null> => shownOf(e.sender)?.live.look() ?? null);

// `quiet`: a failure is not told in a window — for a save by itself that the page tries again (editor/files.ts).
// Only a save to the drawing's own file can be quiet: one that asks where to save is the person's own.
// `of`: the file the page says its drawing is saved to — where the dialog starts when the save asks (名前を付けて
// 保存 of a saved drawing: its folder, its name; main/exportPath.ts). Taken only when it is one the user chose, and
// its folder only when it is there, as an export's (exportDialog below); the dialog asks before a file is written over,
// and the app does when it wrote the name out (askWhere).
// `name`: the name of a drawing with no file (a draft's: 無題 2) — what the dialog offers, as a plain file name.
/** How long the note of a save in the drawing's work is waited for before the file is written (ms): a data folder that does not answer must not hold a save up. */
const SAVING_NOTE_WAIT = 1000;
ipcMain.handle('save-file', async (e, text: unknown, file: unknown, quiet: unknown, of: unknown, name: unknown, work: unknown, edits: unknown, writing: unknown): Promise<string | null> => {
  if (typeof text !== 'string') return null;
  let target = typeof file === 'string' && approvedPaths.has(file) ? file : null;
  let taken: string | null = null;
  const silent = quiet === true && target !== null;
  if (!target) {
    // (The save waited for the drawing's name, and its window closes meanwhile: the app keeps the drawing, nothing is asked.)
    if (shownOf(e.sender)?.closing) return null;
    const own = typeof of === 'string' && approvedPaths.has(of) ? of : null;
    const there = own !== null && await folderThere(path.dirname(own));
    // (The drawing's own file, given again without its extension, is written as 保存 writes it: nothing is asked.)
    target = await askWhere({ defaultPath: saveAsStart(own, there, draftNameFrom(name)), filters: FILTERS }, 'konai', own, e.sender);
    if (target === null) return null;
    // Another window's drawing is that file: not written — one file is open in one window.
    // (And this window's from here on, before its page says so: see `takeFile`.)
    const key = keyOf(await realOf(target));
    taken = key;
    if (takeFile(shownOf(e.sender), key)) {
      taken = null;
      await showMessageBox({
        type: 'warning',
        message: `「${path.basename(target)}」は、別のウィンドウで開いています`,
        detail: '保存していません。別の名前で保存するか、そのウィンドウを閉じてから保存してください。',
        buttons: ['OK'],
        noLink: true,
      }, e.sender).catch(() => undefined);
      return null;
    }
  }
  const to = target, w = shownOf(e.sender);
  return saves.take(to, async () => {
    // What the app writes itself is not a change from outside (see liveWatch.ts): written through the window's watch.
    const put = (justBefore: () => Promise<void>): Promise<boolean> => writeDrawing(to, text, justBefore, silent);
    // The drawing's work says first that this save is begun (main/worksIpc.ts `saving`): an app that dies between
    // the file and the work's word that it is saved finds the file saved at the next start, not "unsaved changes".
    let noteWait: NodeJS.Timeout | undefined;
    await Promise.race([worksIpc.saving(e.sender, work, edits, to, revisionOfText(text), writing === true), new Promise<void>((r) => { noteWait = setTimeout(r, SAVING_NOTE_WAIT); })]);
    clearTimeout(noteWait);
    if (!(await (w ? w.live.write(to, text, put) : put(async () => undefined)))) {
      // (Not written: the file is not this window's after all.)
      if (taken !== null) tookNot(w, taken);
      return null;
    }
    approvedPaths.add(to);
    handedRevisions.set(to, revisionOfText(text));
    noteRecent(to);
    tellLive();
    // A change found before the file was changed — at the last look too (liveWatch.ts) — reaches the page before
    // the answer: it is not in what was written.
    await w?.told;
    return to;
  });
});

const PNG_PREFIX = 'data:image/png;base64,';
const isPngDataUrl = (v: unknown): v is string => typeof v === 'string' && v.startsWith(PNG_PREFIX);
/** A plain file name ending in .png that the page offers in the save dialog; anything else: null (the drawing's own name, or 無題.png). */
const pngName = (v: unknown): string | null => (
  typeof v === 'string' && v.length <= 100 && /^[^\\/:*?"<>|\0-\x1f]+\.png$/i.test(v) ? v : null);
/**
 * Where an export's save dialog starts (main/exportPath.ts): in the folder of the drawing's file, under the
 * drawing's name. `of` is the file the page says its drawing is saved to: taken only when it is one the user chose
 * (approvedPaths) — the page cannot make the dialog start anywhere else. The dialog asks before a file is written
 * over — the PNG exported before is offered again by name — and is told to (showOverwriteConfirmation, read on Linux).
 * A name given without its extension is asked about by the app (askWhere).
 * A folder that is gone, or gives no answer in time, is not offered (the name alone): the dialog opens all the same.
 */
const folderThere = createFolderProbe((dir) => fs.stat(dir).then((st) => st.isDirectory()));
async function exportDialog(of: unknown, name: string | null, ext: 'png' | 'svg', filterName: string, from: WebContents): Promise<string | null> {
  const file = typeof of === 'string' && approvedPaths.has(of) ? of : null;
  const there = file !== null && await folderThere(path.dirname(file));
  // (An export is never the open drawing's own save: a file that is there is always asked about.)
  return askWhere({ defaultPath: exportStart(file, there, name, ext), filters: [{ name: filterName, extensions: [ext] }] }, ext, null, from);
}

// The picture written where the user says, as every export of konai-draw's: marked, and carrying `drawing` (the
// text of what the picture shows) when the page gives one — so the MCP server may write over it and 開く opens it.
ipcMain.handle('export-png', async (e, dataUrl: unknown, name: unknown, drawing: unknown, of: unknown): Promise<string | null> => {
  if (!isPngDataUrl(dataUrl)) return null;
  if (drawing !== null && drawing !== undefined && (typeof drawing !== 'string' || drawing.length > MAX_CARRIED)) return null;
  const target = await exportDialog(of, pngName(name), 'png', 'PNG 画像', e.sender);
  if (target === null) return null;
  const ok = await writeFileSafe(target, Buffer.from(exportBytes(new Uint8Array(Buffer.from(dataUrl.slice(PNG_PREFIX.length), 'base64')), typeof drawing === 'string' ? drawing : null)));
  return ok ? target : null;
});

// An SVG the page made (see core/svgContext.ts), written where the user says. Only konai-draw's own: it has its mark.
ipcMain.handle('export-svg', async (e, svg: unknown, of: unknown): Promise<string | null> => {
  if (typeof svg !== 'string' || svg.length > MAX_SVG || !isSvgOfOurs(svg)) return null;
  const target = await exportDialog(of, null, 'svg', 'SVG 画像', e.sender);
  if (target === null) return null;
  return (await writeFileSafe(target, svg)) ? target : null;
});

// Electron 45 has no clipboard.writeImage: the picture goes in as a PNG item, once it is known to be one.
ipcMain.handle('copy-png', async (_e, dataUrl: unknown): Promise<boolean> => {
  if (!isPngDataUrl(dataUrl)) return false;
  try {
    const image = nativeImage.createFromDataURL(dataUrl);
    if (image.isEmpty()) return false;
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([image.toPNG()], { type: 'image/png' }) })]);
    return true;
  } catch {
    // The page tells the user it did not work.
    return false;
  }
});

// The works: the drawings the app keeps by itself, each in its own folder of the data folder (main/works.ts), and
// which window has which open (main/worksIpc.ts). A work notes its drawing's file — a path the user opened or
// saved — and the revision of it the drawing is in step with, so that the drawing comes back with its file.
const worksIpc = registerWorksIpc({
  userData: () => app.getPath('userData'),
  first: async () => (await instance?.first) === true,
  approved: (file) => approvedPaths.has(file),
  handed: (file) => handedRevisions.get(file) ?? null,
  comesBack: (file, text) => {
    approvedPaths.add(file);
    handedRevisions.set(file, revisionOfText(text));
  },
  asked: (page) => (shownOf(page)?.askedWaiting.length ?? 0) > 0,
  front: (pageId) => {
    const w = windows.get(pageId);
    if (w && !w.closing) front(w);
  },
  elsewhere: async (file, page) => {
    const other = holderOf(keyOf(await realOf(file)), shownOf(page));
    if (other) front(other);
    return other !== null;
  },
  renamed: (pageId, id, name) => {
    const page = windows.get(pageId)?.win.webContents;
    if (page && !page.isDestroyed()) page.send('work-renamed', id, name);
  },
  ask: async (options, page) => (await showMessageBox(options, page)).response,
});

/** What prefs.json holds; {} for none, and for one that is damaged. One that is there and cannot be read is thrown. */
async function readPrefs(): Promise<Record<string, unknown>> {
  const text = await readOrNone(userFile('prefs.json'));
  try {
    const data: unknown = JSON.parse(text ?? '{}');
    return isRecord(data) && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}
ipcMain.handle('load-prefs', () => readPrefs().catch(() => ({})));
/** What could not be written of the preferences: with the next save. */
let prefsOwed: Record<string, unknown> = {};
/** The saves of the preferences, one after another: two written at once could leave a file of both, unreadable. */
let prefsSaved: Promise<void> = Promise.resolve();
ipcMain.handle('save-prefs', async (_e, obj: unknown, was: unknown): Promise<boolean> => {
  if (!isRecord(obj)) return false;
  let written = false;
  const changed = changedPrefs(isRecord(was) ? was : null, obj);
  prefsSaved = prefsSaved.then(async () => {
    try {
      await fs.mkdir(app.getPath('userData'), { recursive: true });
      // Written beside and put in place: a reader never sees half a file.
      // Only what this window changed, over what the file holds: another window may have saved others. (What the file says nothing of: as this window has it.)
      prefsOwed = laidPrefs(prefsOwed, changed);
      const file = userFile('prefs.json');
      await fs.writeFile(`${file}.tmp`, JSON.stringify(laidPrefs({ ...obj, ...await readPrefs() }, prefsOwed)));
      await replaceFile(`${file}.tmp`, file);
      prefsOwed = {};
      written = true;
    } catch {
      // Not written (nor over a file that could not be read): with the next save.
    }
  });
  await prefsSaved;
  return written;
});
// 保存済みの中身に戻す: the drawing of `file` — one the user opened or saved — is to be its file's content again,
// what was not saved given up. Asked first, here: the page gets the file's content only after the person said so.
// A file that is gone, cannot be read or is no drawing is not gone back to: said, and the drawing stays as it is,
// with its changes (the page takes its work away only once it has the file's drawing: editor/files.ts).
ipcMain.handle('revert-file', async (e, file: unknown): Promise<RevertedFile> => {
  if (typeof file !== 'string' || !approvedPaths.has(file)) return { ok: false };
  const { response } = await showMessageBox({
    type: 'warning',
    message: '保存されなかった変更を捨てて、保存済みの中身に戻しますか？',
    detail: `${path.basename(file)} を読み直します。捨てた変更は、元に戻せません。`,
    buttons: ['戻す', 'キャンセル'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  }, e.sender);
  if (response !== 0) return { ok: false };
  // (Being saved just now: read once it is written.)
  await saves.over(file);
  const text = await readText(file);
  if (text === null || !parseScene(text).ok) {
    dialog.showErrorBox('戻せませんでした', `${text === null ? 'ファイルを読めません。' : 'ファイルを図として読めません。'}変更は、そのまま残っています。\n${file}`);
    return { ok: false };
  }
  handedRevisions.set(file, revisionOfText(text));
  return { ok: true, text };
});
/** The drawing a question is about, as its window's title has it: 「name」, or nothing where it has none. */
function drawingSaid(w: ReturnType<typeof shownOf>): string {
  const name = w?.drawingFile ? path.basename(w.drawingFile) : w && !w.win.isDestroyed() ? w.win.getTitle().replace(/^● /, '').replace(` — ${APP_NAME}`, '') : '';
  return name ? `「${name.slice(0, 80)}」` : '';
}
// What is asked before a drawing with unsaved changes is replaced. Only of a drawing saved to a file: one with
// no file is kept by the app as a draft, and nothing is asked (editor/files.ts `mayReplace`) — but for a draft
// the app could not keep (`lost`: 'drawing'): that one would be gone, and is asked about as it always was.
// It says which drawing it is about (the file's name; a draft's name as its title has it): with several windows —
// 終了 asks each in turn — the person knows what they answer for.
ipcMain.handle('confirm-discard', async (e, lost: unknown, kept: unknown): Promise<DiscardChoice> => {
  const w = shownOf(e.sender);
  // (A page that waited for a save before it asks — files.ts `mayClose` — may ask only after the system said that it
  // ends the session, or as its window closes: nobody is asked then — if the changes are kept ("cancel" leaves them
  // in their work). Those that are not would be lost: asked about, and the end of the session waits: `leaveAtEnd`.)
  if (typeof kept === 'boolean') w?.closeAsked?.look(kept);
  if (w?.closeAsked?.kept === false && !w.closing) endingUntil = 0;
  if (asksNobody(w)) return 'cancel';
  // (The window shows another window of the system's — a place to save, a file to open: that one is answered first.)
  if (w?.closeAsked?.atEnd && w.dialogsOpen > 0) return 'cancel';
  closeQuestions++;
  if (w && (quitAgain || w.atEnd || (quitAsking && lost === 'drawing'))) front(w);
  const about = drawingSaid(w) || 'この図';
  const res = await showMessageBox({
    type: 'question',
    message: lost === 'drawing' ? `${about}は、まだ保存されていません` : `${about}に、保存していない変更があります`,
    detail: lost === 'drawing' ? 'この図を下書きとして残せませんでした。保存しないと、いまの絵は失われます。' : '保存しないと、前に保存したあとの変更は失われます。',
    buttons: ['保存する', '保存しない', 'キャンセル'],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
  }, e.sender);
  const choices: readonly DiscardChoice[] = ['save', 'discard', 'cancel'];
  return choices[res.response] ?? 'cancel';
});
// What was written in the 設定 window, in a form with a 保存 button, would go (editor/settingsWindow.ts `leaveForm`).
ipcMain.handle('confirm-settings', async (e, what: unknown): Promise<DiscardChoice> => {
  const w = shownOf(e.sender);
  if (asksNobody(w)) return 'cancel';
  closeQuestions++;
  if (w && quitAsking) front(w);
  const res = await showMessageBox({
    type: 'question',
    message: `設定の${typeof what === 'string' ? what.slice(0, 80) : ''}に、保存していない変更があります`,
    detail: '保存しないと、書いた内容は失われます。',
    buttons: ['保存する', '保存しない', 'キャンセル'],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
  }, e.sender);
  const choices: readonly DiscardChoice[] = ['save', 'discard', 'cancel'];
  return choices[res.response] ?? 'cancel';
});
// The text written in the Mermaid editor would go: asked in the same way (editor/mermaidEditor.ts). And whether a
// Mermaid diagram is to be released (editor/mermaidRelease.ts).
ipcMain.handle('confirm-mermaid', async (e, what: unknown): Promise<boolean> => {
  if (what === 'release' || what === 'release-anew') {
    const { response } = await showMessageBox({
      type: 'question',
      message: 'この Mermaid 図を解除して、図形にしますか？',
      detail: `ふつうの図形・線・文字になり、Mermaid の文では直せなくなります。${what === 'release-anew' ? '並び方と大きさは konai のものに変わります。' : ''}元に戻すで、Mermaid 図に戻せます。`,
      buttons: ['解除する', 'キャンセル'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    }, e.sender);
    return response === 0;
  }
  const w = shownOf(e.sender);
  if (asksNobody(w)) return false;
  closeQuestions++;
  if (w && quitAsking) front(w);
  const res = await showMessageBox({
    type: 'question',
    message: `${drawingSaid(w) || 'この図'}に、書きかけの Mermaid 図があります`,
    detail: what === 'kind' ? '種類を変えると、書いた文が見本に置き換わります（元に戻すで戻せます）。' : '捨てると、書いた文は失われます。',
    buttons: ['編集に戻る', what === 'kind' ? '置き換える' : '捨てる'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  }, e.sender);
  return res.response === 1;
});
// A short text (the version and build, from the … menu) put on the system clipboard: false when it could not be.
ipcMain.handle('copy-text', async (_e, text: unknown): Promise<boolean> => {
  if (typeof text !== 'string' || !text || text.length > 20000) return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
});
// The right-click menu copies and pastes through the page's clipboard events, like the keys do.
ipcMain.on('edit-command', (e, name: unknown) => {
  if (name === 'copy' || name === 'cut' || name === 'paste') e.sender[name]();
});
const libraryHost = registerLibraryIpc({ userFile, showOpenDialog });
registerSettingsIpc({ userFile, showOpenDialog, showSaveDialog, folderSettingsAre: libraryHost.folderSettingsAre });
registerTemplatesIpc({ userFile, showOpenDialog });
const aiConnect = registerAiConnectIpc({ userFile, appDir: () => (app.isPackaged ? '' : path.dirname(__dirname)), showOpenDialog });
// The scratchpad (core/scratchpad.ts): things kept to be put into any drawing, one file each in the app's data folder.
// (The list is the ids and the small pictures; an item's contents are read when it is placed.)
ipcMain.handle('scratchpad-load', () => listScratchpad(userFile(SCRATCHPAD_DIR)));
ipcMain.handle('scratchpad-read', (_e, id: unknown) => readScratchpad(userFile(SCRATCHPAD_DIR), id));
ipcMain.handle('scratchpad-add', (_e, text: unknown, thumb: unknown) => addScratchpad(userFile(SCRATCHPAD_DIR), text, thumb));
ipcMain.handle('scratchpad-thumb', (_e, id: unknown, thumb: unknown) => setScratchpadThumb(userFile(SCRATCHPAD_DIR), id, thumb));
ipcMain.handle('scratchpad-delete', (_e, id: unknown) => deleteScratchpad(userFile(SCRATCHPAD_DIR), id));
// The chat: the person's own Claude Code, given this app's MCP server (out/mcp.cjs beside this script) and the
// folder of the open drawing. The app's folder is one above out/ when it runs from the repository.
const chat = registerChatIpc({
  userFile,
  userData: () => app.getPath('userData'),
  appDir: () => (app.isPackaged ? '' : path.dirname(__dirname)),
  script: path.join(__dirname, 'mcp.cjs'),
  approved: (file) => approvedPaths.has(file),
  send: (to, note) => { if (!to.isDestroyed()) to.send('chat-event', note); },
  openExternal: (url) => { void shell.openExternal(url); },
});
// (One conversation, in one window: it ends with that window, and with the app.)
goes.push((w) => { chat.end(w ? w.win.webContents : null); });
// With the title, the page says which file its drawing is (null: none): what a knock at the door is answered from.
// And whether it has unsaved changes (`dirty`): a file's drawing that has can go back to what is saved (the menu's item).
ipcMain.on('set-title', (e, text: unknown, file: unknown, dirty: unknown) => {
  const w = shownOf(e.sender);
  if (!w) return;
  if (!w.win.isDestroyed() && typeof text === 'string') w.win.setTitle(text.slice(0, 200));
  const now = typeof file === 'string' && approvedPaths.has(file) ? file : null;
  if (now !== w.drawingFile) {
    // (Its real path is found a moment later; until then the window is still known by the file before.)
    w.drawingFile = now;
    if (now !== null) noteRecent(now);
    const n = ++w.titleNo;
    const real = now === null ? Promise.resolve(null) : realOf(now);
    w.keying = w.keying.then(() => real).then((r) => {
      if (n !== w.titleNo) return;
      w.fileKey = r === null ? null : keyOf(r);
      // (What it was about to have, it has.)
      if (w.taking !== null && w.taking === w.fileKey) tookNot(w, w.taking);
    });
  }
  w.revert = w.drawingFile !== null && dirty === true;
  showRevert();
});

/**
 * konai-draw --mcp: the MCP server on stdio for Claude Code and other MCP clients (src/mcp/, bundled as
 * out/mcp.cjs), with no window; it ends when its client closes stdin. Settings are read from this app's user
 * data folder (the library's folder), never written.
 */
const MCP_MODE = process.argv.includes('--mcp');
if (MCP_MODE) {
  // The library's folder is read from the real user data; Electron's own files go to a throwaway folder, so a
  // konai-draw open at the same time is not disturbed.
  process.env.KONAI_USER_DATA ??= app.getPath('userData');
  const scratch = mkdtempSync(path.resolve(os.tmpdir(), 'konai-mcp-'));
  app.setPath('userData', scratch);
  process.on('exit', () => rmSync(scratch, { recursive: true, force: true }));
  // render starts this app again with --konai-render: from the repository, the app's folder goes with it.
  process.env.KONAI_APP_DIR = app.isPackaged ? '' : app.getAppPath();
  if (process.platform === 'win32') {
    // Windows: an app with windows cannot talk over its standard input and output from here (the CI showed it:
    // no answer to the first message). The server runs as this same program started as plain Node.js, which
    // can, with this process's input and output handed on as they are; this process waits for it and ends with it.
    if (process.env.KONAI_MCP_DEBUG) {
      const fds = [0, 1, 2].map((fd) => { try { const st = fstatSync(fd); return st.isFIFO() ? 'pipe' : st.isFile() ? 'file' : st.isCharacterDevice() ? 'char' : 'other'; } catch (err) { return err instanceof Error ? err.message.slice(0, 40) : 'error'; } });
      try { writeFileSync(process.env.KONAI_MCP_DEBUG, `fds ${fds.join(' | ')}\n`); } catch { /* only a note */ }
    }
    const server = spawn(process.execPath, [path.join(__dirname, 'mcp.cjs'), ...process.argv.slice(1)], { stdio: 'inherit', windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
    server.on('error', (err) => { process.stderr.write(`konai-draw MCP server: could not start (${err.message})\n`); endApp(1); });
    server.on('exit', (code) => endApp(code ?? 0));
  } else {
    process.stdin.on('end', () => app.quit());
    require(path.join(__dirname, 'mcp.cjs'));
  }
}

/**
 * konai-draw --konai-render <in.konai> <out.png> [--konai-region=x,y,w,h] [--konai-max=px] [--konai-ids] [--konai-export=…]: open the drawing in a
 * hidden window, write it as the PNG export draws it, and quit (status 1 and the reason on stderr when it cannot).
 * It runs with a throwaway user data folder, so no settings, autosave or library of the owner are touched — and
 * beside a konai-draw that is open, which it neither asks nor disturbs.
 * konai-draw --konai-render --konai-about <out.json>: what this konai-draw is and can do, for another app that
 * would start it (konai-note): its name, version and build, and `opens` — started as `konai-draw <drawing>` it
 * opens that drawing (a konai-draw before 0.9.6 does not know this, and writes nothing). No window.
 */
const RENDER_AT = process.argv.indexOf('--konai-render');
const RENDER_MODE = RENDER_AT >= 0;
// The profile: the folder the MCP server gives (it removes it, even when this process is stopped), else one
// made here and removed on exit (Chromium may still write into it while quitting).
const givenProfile = process.argv.find((a) => a.startsWith('--konai-profile='))?.slice('--konai-profile='.length);
// (A whole path, also where the temporary folder is named relative to where this was started: Electron takes no other.)
const renderProfile = RENDER_MODE ? givenProfile || mkdtempSync(path.resolve(os.tmpdir(), 'konai-render-')) : null;
if (renderProfile) app.setPath('userData', renderProfile);
// Not by this process itself: what it removes at its end, Chromium writes again while it shuts down (or, with
// nothing to write, makes the empty folder again) — a folder was left in the temporary folder with every render.
// A helper that belongs to nobody removes it once this process is gone (main/tidyLater.ts).
// (Never at the cost of the ending: on Windows a helper of the app may still hold a file there, and what is thrown
// at the very end keeps the process from ending — whoever started it would wait for ever. Nothing is removed
// here, nothing waited for, nothing thrown. A folder left behind after all is taken away later, with the other
// scratch folders: mcp/scratch.ts.)
let profileLeft = !!renderProfile && !givenProfile;
/** The render is about to end: its own throwaway profile is taken away once it has. (Once: at the end it asks for, or at whatever other end comes.) */
function tidyProfile(): void {
  if (!profileLeft || !renderProfile) return;
  profileLeft = false;
  removeOnceGone(renderProfile);
}
// (An end that was not asked for by the render itself. Not counted on for the others: an app told to exit while it
// is still starting ends without this being called.)
process.on('exit', tidyProfile);

// macOS: a server without a window, and a render that is over in a moment, have no place in the Dock (an
// icon would come up and bounce at every picture).
if (process.platform === 'darwin' && (MCP_MODE || RENDER_MODE)) app.dock?.hide();

async function renderAndQuit(): Promise<void> {
  const done = (status: number, why = ''): void => {
    if (why) process.stderr.write(`konai-draw render: ${why}\n`);
    tidyProfile();
    endApp(status);
  };
  try {
    const aboutAt = process.argv.indexOf('--konai-about');
    if (aboutAt >= 0) {
      const to = process.argv[aboutAt + 1];
      if (!to || to.startsWith('--')) return done(1, 'give the file to write (--konai-about <out.json>)');
      await fs.writeFile(to, JSON.stringify({ name: APP_NAME, ...BUILD, opens: true }));
      return done(0);
    }
    const [input, output] = [process.argv[RENDER_AT + 1], process.argv[RENDER_AT + 2]];
    if (!input || !output) return done(1, 'give the drawing and the PNG to write');
    const option = (name: string): string | undefined => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
    const nums = (option('konai-region') ?? '').split(',').map(Number);
    const region = nums.length === 4 && nums.every(Number.isFinite) && nums[2] > 0 && nums[3] > 0 ? { x: nums[0], y: nums[1], width: nums[2], height: nums[3] } : null;
    const maxSide = Number(option('konai-max') ?? 8000);
    const text = await fs.readFile(input, 'utf8');
    const hidden = new BrowserWindow({
      show: false, width: 1280, height: 800,
      webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
    });
    await hidden.loadFile(path.join(__dirname, '..', 'src', 'index.html'));
    // --konai-export=<options as base64 JSON>: a picture to hand on (the MCP server's export): the options say its
    // scale, room, ground and part; the file gets the mark of a konai-draw export and, when it may, carries its drawing.
    const exportOptions = option('konai-export');
    if (exportOptions !== undefined) {
      const got: unknown = await hidden.webContents.executeJavaScript(`(async () => {
        for (let i = 0; i < 400 && !window.__konaiDebug; i++) await new Promise((r) => setTimeout(r, 25));
        return window.__konaiDebug.exportDrawing(${JSON.stringify(text)}, JSON.parse(${JSON.stringify(Buffer.from(exportOptions, 'base64').toString('utf8'))}));
      })()`);
      if (!isRecord(got)) return done(1, 'the picture could not be drawn');
      if (typeof got.error === 'string') return done(1, got.error);
      if (typeof got.svg === 'string') {
        // An SVG: text, its size as the page says; it carries no drawing.
        const text8 = Buffer.from(got.svg, 'utf8');
        await fs.writeFile(output, text8);
        await fs.writeFile(`${output}.json`, JSON.stringify({ width: got.width, height: got.height, bytes: text8.length, scale: 1, lowered: false, elements: got.elements, carried: false }));
        return done(0);
      }
      if (!isPngDataUrl(got.png)) return done(1, 'the picture could not be drawn');
      const carried = typeof got.drawing === 'string';
      const bytes = exportBytes(new Uint8Array(Buffer.from(got.png.slice(PNG_PREFIX.length), 'base64')), typeof got.drawing === 'string' ? got.drawing : null);
      await fs.writeFile(output, bytes);
      // What the picture is, for the server to answer with.
      await fs.writeFile(`${output}.json`, JSON.stringify({ ...pngSize(bytes), bytes: bytes.length, scale: got.scale, lowered: got.lowered === true, elements: got.elements, carried, ...(got.notCarried === 'blur' ? { notCarried: 'blur' } : {}) }));
      return done(0);
    }
    const url: unknown = await hidden.webContents.executeJavaScript(`(async () => {
      for (let i = 0; i < 400 && !window.__konaiDebug; i++) await new Promise((r) => setTimeout(r, 25));
      return window.__konaiDebug.renderDrawing(${JSON.stringify(text)}, ${JSON.stringify(region)}, ${Number.isFinite(maxSide) && maxSide > 0 ? maxSide : 8000}, ${process.argv.includes('--konai-ids')});
    })()`);
    if (!isPngDataUrl(url)) return done(1, 'the file is not a drawing, or it is empty');
    await fs.writeFile(output, Buffer.from(url.slice(PNG_PREFIX.length), 'base64'));
    done(0);
  } catch (err) {
    done(1, err instanceof Error ? err.message : String(err));
  }
}

app.whenReady().then(async () => {
  if (APP_START) hearSignals();
  if (MCP_MODE) return;
  if (RENDER_MODE) {
    void renderAndQuit();
    return;
  }
  if (START_UNREAD !== null) {
    // What was given names no file of this computer (a URL of another kind): nothing is opened, nothing brought to the front.
    await tellNothing(`this names no file here, and was not opened (${START_UNREAD})`, '開けませんでした', `ファイルの場所として読めません。\n\n${START_UNREAD}`);
    endApp(1);
    return;
  }
  if (handing) {
    const end = await handing;
    // A konai-draw that runs shows what was asked for (the drawing — the one it has open, or this one in its window —, or with none its window): nothing is left to do here.
    if (end === 'over') {
      endApp(0);
      return;
    }
    if (end !== 'app') {
      await tellRefused(end);
      endApp(1);
      return;
    }
  }
  if (process.platform === 'darwin') {
    app.dock?.setIcon(APP_ICON);
    // macOS powers off, restarts or logs the person out: it says so, and then tells the app to quit (see `systemEnds`).
    powerMonitor.on('shutdown', systemEnds);
  }
  // (This start is the app. What an app that was gone in the middle of a write left of the state file is taken away.)
  void tidyLiveState(app.getPath('userData'), Date.now());
  // (An AI registered with this konai-draw starts the AppImage that was opened last. Nothing waits for it.)
  void aiConnect.atStart().catch(() => undefined);
  // (And what the conversations of a run before left: before there is a window, so none of this run's is there yet.)
  await tidyChatFiles(userFile('chat'), fs).catch(() => undefined);
  Menu.setApplicationMenu(buildMenu());
  // (The menu is made anew once the list is read.)
  void recent.load();
  // The app can make windows from here on: one for each drawing the start was given (and those handed to it meanwhile), else one.
  // A drawing named that is not there gets no window (as one handed to the app that runs): the person is told.
  // With none that is there, the start is one with no drawing.
  const named = startFiles.splice(0), there = await Promise.all(named.map(isThere));
  canShow = true;
  // (Those handed over while that was looked at: each its window, too.)
  const files = [...named.filter((_f, i) => there[i]), ...startFiles.splice(0).filter((f) => !named.some((n) => keyOf(n) === keyOf(f)))];
  for (const file of named.filter((_f, i) => !there[i])) tellMissing(file);
  if (files.length) for (const file of files) createWindow(file);
  else createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on('window-all-closed', () => app.quit());
