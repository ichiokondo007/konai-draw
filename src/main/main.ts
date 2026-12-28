// Electron main process: window, menu and file IPC.
// Bundled by esbuild into out/main.cjs, so __dirname is out/ at run time.
import { replaceFile } from './replaceFile.ts';
import { app, BrowserWindow, ClipboardItem, Menu, clipboard, dialog, ipcMain, nativeImage, shell } from 'electron';
import type { MenuItemConstructorOptions, MessageBoxOptions, OpenDialogOptions, SaveDialogOptions } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fstatSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import os from 'node:os';
import type { DiscardChoice, OpenedFile, PickedImage, PickedImages } from '../konai-api.ts';
import { reopenPlan } from '../core/reopen.ts';
import type { ReopenedFile } from '../core/reopen.ts';
import { registerLibraryIpc } from './library.ts';
import { registerSettingsIpc } from './settings.ts';
import { registerTemplatesIpc } from './templates.ts';
import { registerChatIpc } from './chat.ts';
import { pngSize } from '../core/pngMeta.ts';
import { isSvgOfOurs } from '../core/svgContext.ts';
import { carriedDrawing, exportBytes } from './pngExport.ts';
import { createLiveWatch, revisionOfText } from './liveWatch.ts';
import { noteAutosaveFile, reopenedFile } from './reopen.ts';
import { createTurns } from './turns.ts';
import { writeWhole } from './writeWhole.ts';
import { claimInstance, heldSince } from './instance.ts';
import { hasDoor, knock, knockToShow, openDoor } from './door.ts';
import { removeOnceGone } from './tidyLater.ts';
import type { DoorAnswer, Knock } from './door.ts';
import { fileArguments } from '../core/startArgs.ts';
import { pathOfArgument } from './startFile.ts';
import { createFolderProbe, exportStart, saveAsStart, settleTarget } from './exportPath.ts';
import { parse as parseScene } from '../core/scene.ts';
import type { LiveChange } from './liveWatch.ts';
import { MAX_SELECTED, agentWrote, writeLiveState } from './liveState.ts';
import { aboutBox, REPOSITORY_URL } from '../core/about.ts';
import { BUILD, buildLabel, buildReport } from '../core/buildInfo.ts';

const APP_NAME = 'konai-draw';
const APP_ICON = path.join(__dirname, '..', 'src', 'assets', 'kd-draw.png');
const FILTERS = [{ name: 'konai-draw の絵', extensions: ['konai', 'json'] }];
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

/** Paths the user picked in a dialog. The renderer may only overwrite these. */
const approvedPaths = new Set<string>();
/** The revision of each of those files as the page was last handed it or wrote it (opened, saved, reopened): what the autosave's note says the drawing is in step with (main/reopen.ts), unless the page took in a later one. */
const handedRevisions = new Map<string, string>();
/** The saves, file by file (turns.ts): two to one file are written in the order they were asked for. */
const saves = createTurns();
let win: BrowserWindow | null = null;

// KONAI_APP_DATA: the app's data folder put elsewhere (the checks of a package use it, so that the owner's own
// settings and autosave are never touched — on every system; XDG_CONFIG_HOME does this on Linux only).
if (process.env.KONAI_APP_DATA) app.setPath('userData', process.env.KONAI_APP_DATA);
const userFile = (name: string): string => path.join(app.getPath('userData'), name);
/** This start is the app's — one with a window: not the MCP server, not a render (those are no apps with a drawing of their own, and are not counted). */
const APP_START = !process.argv.includes('--mcp') && !process.argv.includes('--konai-render');
/** What this start was given besides switches, as written: the drawings to open (konai-draw <drawing>; see below). */
const START_WORDS = APP_START ? fileArguments(process.argv, !!process.defaultApp) : [];
/** The drawing this start is to open — the first it was given —, as a path (as written, or what a `file:` URL names); null: none. */
const START_FILE = START_WORDS.length ? pathOfArgument(START_WORDS[0]) : null;
/** What this start was given in place of a drawing and cannot read as a file (a URL of another kind); null: nothing such. */
const START_UNREAD = START_WORDS.length && START_FILE === null ? START_WORDS[0] : null;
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

// The dialogs belong to the window when there is one.
const showOpenDialog = (options: OpenDialogOptions) => (win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options));
const showSaveDialog = (options: SaveDialogOptions) => (win ? dialog.showSaveDialog(win, options) : dialog.showSaveDialog(options));
const showMessageBox = (options: MessageBoxOptions) => (win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options));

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
async function askWhere(options: SaveDialogOptions, ext: string, own: string | null): Promise<string | null> {
  for (let start = options.defaultPath; ;) {
    const res = await showSaveDialog({ ...options, defaultPath: start, properties: ['showOverwriteConfirmation'] });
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
      });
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

function sendMenu(action: string): void {
  if (win && !win.isDestroyed()) win.webContents.send('menu', action);
}

/** ヘルプ > konai-draw について: name, version and build, licence; one button copies the version, one opens the repository. */
async function showAbout(): Promise<void> {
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
  });
  if (response === box.copyVersion) await clipboard.writeText(buildReport(BUILD)).catch(() => {});
  if (response === box.openRepository) await shell.openExternal(REPOSITORY_URL);
}

function buildMenu(): Menu {
  const item = (label: string, accelerator: string, action: string): MenuItemConstructorOptions => ({ label, ...(accelerator ? { accelerator } : {}), click: () => sendMenu(action) });
  return Menu.buildFromTemplate([
    {
      label: 'ファイル',
      submenu: [
        item('新規', 'CmdOrCtrl+N', 'new'),
        item('開く…', 'CmdOrCtrl+O', 'open'),
        item('画像を挿入…', 'CmdOrCtrl+I', 'insertImage'),
        { type: 'separator' },
        item('保存', 'CmdOrCtrl+S', 'save'),
        item('名前を付けて保存…', 'CmdOrCtrl+Shift+S', 'saveAs'),
        item('PNG で書き出し…', 'CmdOrCtrl+Shift+E', 'exportPng'),
        item('SVG で書き出し…', '', 'exportSvg'),
        { type: 'separator' },
        { label: '終了', role: 'quit' },
      ],
    },
    {
      label: '編集',
      submenu: [
        // Shortcuts for undo / redo are handled in the page so they do not fire while typing text.
        { label: '元に戻す', click: () => sendMenu('undo') },
        { label: 'やり直し', click: () => sendMenu('redo') },
      ],
    },
    { label: '表示', submenu: [{ label: '開発者ツール', role: 'toggleDevTools' }] },
    { label: 'ヘルプ', submenu: [{ label: 'konai-draw について', click: () => { void showAbout(); } }] },
  ]);
}

function createWindow(): void {
  // `win` is this window until it is closed (a new one is only made when none is left).
  const created = new BrowserWindow({
    width: 1280,
    height: 800,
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
  win = created;
  windowClosing = false;
  // (Starts that asked for the window before there was one are answered now: see answerKnock.)
  for (const tell of windowWaited.splice(0)) tell();
  created.loadFile(path.join(__dirname, '..', 'src', 'index.html'));
  // This app never navigates away from its own page or opens other windows.
  created.webContents.on('will-navigate', (e) => e.preventDefault());
  created.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  created.on('page-title-updated', (e) => e.preventDefault());
  // Give the page one chance to write the autosave before the window goes away.
  let flushed = false;
  created.on('close', (e) => {
    windowClosing = true;
    if (flushed || created.webContents.isDestroyed() || created.webContents.isCrashed()) return;
    e.preventDefault();
    flushed = true;
    const closing = created;
    const finish = (): void => {
      clearTimeout(timer);
      ipcMain.removeListener('flushed', finish);
      if (!closing.isDestroyed()) closing.close();
    };
    const timer = setTimeout(finish, FLUSH_TIMEOUT);
    ipcMain.once('flushed', finish);
    closing.webContents.send('flush');
  });
  created.on('closed', () => { win = null; pageReady = false; drawingFile = null; });
}

/** The drawing in `file` — one the person chose in the dialog, or named when the app was started — for the page to open. */
async function readOpened(file: string): Promise<OpenedFile | null> {
  // A picture konai-draw exported carries its drawing: that drawing is opened, as a new one with no file (saving
  // it never writes over the picture).
  if (path.extname(file).toLowerCase() === '.png') {
    try {
      const drawing = carriedDrawing(new Uint8Array(await fs.readFile(file)));
      if (drawing === null) {
        dialog.showErrorBox('開けませんでした', `この PNG には図が入っていません。\n（konai-draw の MCP が書き出した PNG には、元の図が入っています）\n${file}`);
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

ipcMain.handle('open-file', async (): Promise<OpenedFile | null> => {
  const res = await showOpenDialog({ properties: ['openFile'], filters: [...FILTERS, CARRYING_PNG, ALL_FILES] });
  if (res.canceled || !res.filePaths[0]) return null;
  return readOpened(res.filePaths[0]);
});

// ---- one app over a data folder; konai-draw <drawing>: a drawing named when the app is started (docs/architecture.md §5.31) ----
// Another app (konai-note) starts konai-draw with a drawing, and so does the system for a .konai file that is
// double-clicked. The drawing is opened in the window of the konai-draw that runs — this app has one window and
// one autosave, so a drawing is opened in it as 開く opens one: the page asks before unsaved work is replaced —
// or, with none running, in this one's. A drawing that is open already is not read again: its window comes to
// the front, the drawing as it is. Started with no drawing while a konai-draw runs (the icon pressed again), that
// one's window comes to the front, its drawing as it is. The one that was started says what it wants through the
// running app's door (main/door.ts) and is gone. Of several drawings named at once, the first is opened and the
// person is told that the others are not (one window shows one drawing).
/** The drawings asked for from outside (whole paths, links followed): the page may open these, and no other path it names. */
const askedPaths = new Set<string>();
/** Those not yet handed to the page (it is still starting), each with how many more were named with it and are not opened. */
let askedWaiting: { file: string; more: number }[] = [];
let pageReady = false;
/** The file of the drawing in the window, as the page says with its title (a path the person opened or saved); null: none. */
let drawingFile: string | null = null;
/** The window is being closed: it takes no drawing any more. */
let windowClosing = false;
/** Those waiting for this app's window to be there (it is still starting): told when it is made. */
const windowWaited: (() => void)[] = [];
/** Over once this app has a window (at once when it has one). */
const windowThere = (): Promise<void> => (win ? Promise.resolve() : new Promise((r) => { windowWaited.push(r); }));
const realOf = async (file: string): Promise<string> => fs.realpath(file).catch(() => path.resolve(file));
/** Whether two paths name one file (links followed; on Windows, whatever the letters' case). */
async function sameFile(a: string, b: string): Promise<boolean> {
  const [ra, rb] = await Promise.all([realOf(a), realOf(b)]);
  return process.platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}
/** The window before the others, for the person to see what they asked for. */
function front(): void {
  if (!win || win.isDestroyed()) return;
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
/** `file` is handed to the page to open (when it is there). `more`: that many other drawings were named with it, which are not opened (the page has the person told, once it is through with this one). */
function askToOpen(file: string, more = 0): void {
  askedPaths.add(file);
  if (pageReady && win && !win.isDestroyed()) win.webContents.send('open-asked', file, more);
  else askedWaiting.push({ file, more });
}
/** The person is told that `more` drawings named at the start were not opened: one window shows one drawing. */
async function tellUnopened(more: number): Promise<void> {
  await showMessageBox({
    type: 'info',
    title: APP_NAME,
    message: `ほかの ${more} 個の図は開いていません`,
    detail: '図は 1 つずつ開きます。',
    buttons: ['OK'],
    noLink: true,
  }).catch(() => undefined);
}
/** A knock at the door: another konai-draw was started — with `file`, or (`show`) with no drawing at all. */
async function answerKnock({ file, take, more = 0, show = false }: Knock): Promise<DoorAnswer> {
  const first = (await instance?.first) === true;
  if (show) {
    // Started with no drawing: this app's window to the front, its drawing as it is — nothing is read, nothing asked.
    // (Not a window that is being closed: the start waits for this app to be gone, and is the app then.)
    // No window yet — the app is starting: answered once the window is there, not before. An app that is killed, or
    // hangs, before it has a window would else have told every start "it is shown": all of them gone with status
    // 0, and nothing on the screen. The start waits meanwhile, as it waits for a door: when this app is gone it
    // becomes the app itself, and when no answer comes in all its time it says so (main.ts: handedOver).
    if (!windowClosing) await windowThere();
    if (!windowClosing) front();
    return { has: false, first, taken: false, shown: !windowClosing };
  }
  if (windowClosing) return { has: false, first, taken: false };
  if (win && !win.isDestroyed() && drawingFile !== null && await sameFile(drawingFile, file)) {
    front();
    if (more > 0) void tellUnopened(more);
    return { has: true, first, taken: false };
  }
  if (!take) return { has: false, first, taken: false };
  // Taken before there is a window too (the app is starting): kept until the page is there.
  // (Whether it is the drawing open after all — the page was still starting — is asked by the page: 'asked-is-open'.)
  askToOpen(file, more);
  front();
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
 * What becomes of this start — one given `file` (with `more` others, which nobody opens), or one given no drawing
 * (null). 'over': a konai-draw that runs answered — it shows the drawing, or will; with no drawing, its window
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
async function handedOver(file: string | null, more: number): Promise<'over' | 'app' | 'refused' | 'deaf' | 'old'> {
  const userData = app.getPath('userData');
  /** Since when this start has seen the folder held with no door (null: a door was there when last looked). */
  let noDoorSince: number | null = null;
  for (const until = Date.now() + HAND_OVER_MS; ;) {
    const ms = Math.max(500, Math.min(10000, until - Date.now()));
    const got = await (file === null ? knockToShow(userData, ms) : knock(userData, file, ms, more)).catch(() => null);
    if (got === 'old') return 'old';
    if (got) return 'over';
    if (!instance || await instance.state !== 'second') return 'app';
    if (Date.now() >= until) return 'refused';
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
async function tellRefused(end: 'refused' | 'deaf' | 'old'): Promise<void> {
  const secs = HAND_OVER_MS / 1000;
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
const handing = !APP_START || START_UNREAD !== null ? null : (START_FILE === null ? Promise.resolve(null) : realOf(path.resolve(START_FILE))).then(async (file) => {
  const more = Math.max(0, START_WORDS.length - 1);
  const end = await handedOver(file, more);
  if (end === 'app') {
    // The drawing is opened once what the start brings back is there.
    if (file !== null) askToOpen(file, more);
    beTheApp();
  }
  return end;
});
// The page is there (its start is over): what was asked for meanwhile is handed to it, in order.
ipcMain.on('open-asked-ready', (e) => {
  if (!win || win.isDestroyed() || e.sender !== win.webContents) return;
  pageReady = true;
  for (const { file, more } of askedWaiting.splice(0)) e.sender.send('open-asked', file, more);
});
// The page is through with a drawing that was named with others (it is open, or the person kept theirs): the others are not opened, and that is said.
ipcMain.handle('tell-unopened', async (_e, more: unknown): Promise<void> => {
  if (typeof more === 'number' && Number.isInteger(more) && more > 0) await tellUnopened(Math.min(more, 999));
});
// Whether the drawing asked for is the one open (`current`: its file, as the page has it).
ipcMain.handle('asked-is-open', async (_e, file: unknown, current: unknown): Promise<boolean> => (
  typeof file === 'string' && askedPaths.has(file) && typeof current === 'string' && approvedPaths.has(current) && sameFile(file, current)));
ipcMain.handle('open-asked', async (_e, file: unknown): Promise<OpenedFile | null> => (typeof file === 'string' && askedPaths.has(file) ? readOpened(file) : null));

ipcMain.handle('open-images', async (): Promise<PickedImages | null> => {
  const res = await showOpenDialog({
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: '画像', extensions: Object.keys(IMAGE_TYPES) }],
  });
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

// Live sync (liveWatch.ts): the open drawing's file is watched; a change from outside is handed to the page, which
// takes it into the drawing it has open. Only a file the user opened or saved through a dialog can be watched.
/** The changes on their way to the page: handed on in their order, and before the answer to a save begun after them. */
let told: Promise<void> = Promise.resolve();
const live = createLiveWatch({
  onChange: (change) => {
    // Whose change: the MCP server notes the revisions it writes (liveState.ts).
    const whose = agentWrote(app.getPath('userData'), live.real() ?? change.file, change.revision).catch(() => false);
    told = told.then(() => whose).then((agent) => {
      if (win && !win.isDestroyed()) win.webContents.send('live-change', { ...change, by: agent ? 'agent' : 'other' });
    });
  },
});
// The app's line of the state file: the drawing open, what is selected in it. Renewed while it is open (a line
// grown old is of an app that is gone), taken away when no file is followed and when the app quits.
let liveLine: { selected: string[]; dirty: boolean } | null = null;
const tellLive = (): void => {
  const file = live.real();
  void writeLiveState(app.getPath('userData'), file && liveLine ? { file, revision: live.known(), selected: liveLine.selected, dirty: liveLine.dirty, at: Date.now() } : null);
};
if (!process.argv.includes('--konai-render') && !process.argv.includes('--mcp')) {
  setInterval(() => { if (live.watched() && liveLine) tellLive(); }, 20000).unref();
  app.on('before-quit', () => { liveLine = null; tellLive(); });
}
ipcMain.handle('live-state', async (_e, said: unknown): Promise<void> => {
  if (!isRecord(said) || !Array.isArray(said.selected)) return;
  const names: readonly unknown[] = said.selected;
  liveLine = { selected: names.filter((s): s is string => typeof s === 'string' && s.length <= 100).slice(0, MAX_SELECTED), dirty: said.dirty === true };
  tellLive();
});
ipcMain.handle('live-watch', async (_e, file: unknown, text: unknown): Promise<boolean> => {
  const ok = typeof file === 'string' && approvedPaths.has(file) && typeof text === 'string';
  await live.watch(ok ? file : null, ok ? text : null);
  if (!ok) liveLine = null;
  tellLive();
  return ok;
});
ipcMain.handle('live-check', async (): Promise<LiveChange | null> => live.look());

// `quiet`: a failure is not told in a window — for a save by itself that the page tries again (editor/files.ts).
// Only a save to the drawing's own file can be quiet: one that asks where to save is the person's own.
// `of`: the file the page says its drawing is saved to — where the dialog starts when the save asks (名前を付けて
// 保存 of a saved drawing: its folder, its name; main/exportPath.ts). Taken only when it is one the user chose, and
// its folder only when it is there, as an export's (exportDialog below); the dialog asks before a file is written over,
// and the app does when it wrote the name out (askWhere).
ipcMain.handle('save-file', async (_e, text: unknown, file: unknown, quiet: unknown, of: unknown): Promise<string | null> => {
  if (typeof text !== 'string') return null;
  let target = typeof file === 'string' && approvedPaths.has(file) ? file : null;
  const silent = quiet === true && target !== null;
  if (!target) {
    const own = typeof of === 'string' && approvedPaths.has(of) ? of : null;
    const there = own !== null && await folderThere(path.dirname(own));
    // (The drawing's own file, given again without its extension, is written as 保存 writes it: nothing is asked.)
    target = await askWhere({ defaultPath: saveAsStart(own, there), filters: FILTERS }, 'konai', own);
    if (target === null) return null;
  }
  const to = target;
  return saves.take(to, async () => {
    // What the app writes itself is not a change from outside (see liveWatch.ts).
    if (!(await live.write(to, text, (justBefore) => writeDrawing(to, text, justBefore, silent)))) return null;
    approvedPaths.add(to);
    handedRevisions.set(to, revisionOfText(text));
    tellLive();
    // A change found before the file was changed — at the last look too (liveWatch.ts) — reaches the page before
    // the answer: it is not in what was written.
    await told;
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
async function exportDialog(of: unknown, name: string | null, ext: 'png' | 'svg', filterName: string): Promise<string | null> {
  const file = typeof of === 'string' && approvedPaths.has(of) ? of : null;
  const there = file !== null && await folderThere(path.dirname(file));
  // (An export is never the open drawing's own save: a file that is there is always asked about.)
  return askWhere({ defaultPath: exportStart(file, there, name, ext), filters: [{ name: filterName, extensions: [ext] }] }, ext, null);
}

// The picture written where the user says, as every export of konai-draw's: marked, and carrying `drawing` (the
// text of what the picture shows) when the page gives one — so the MCP server may write over it and 開く opens it.
ipcMain.handle('export-png', async (_e, dataUrl: unknown, name: unknown, drawing: unknown, of: unknown): Promise<string | null> => {
  if (!isPngDataUrl(dataUrl)) return null;
  if (drawing !== null && drawing !== undefined && (typeof drawing !== 'string' || drawing.length > MAX_CARRIED)) return null;
  const target = await exportDialog(of, pngName(name), 'png', 'PNG 画像');
  if (target === null) return null;
  const ok = await writeFileSafe(target, Buffer.from(exportBytes(new Uint8Array(Buffer.from(dataUrl.slice(PNG_PREFIX.length), 'base64')), typeof drawing === 'string' ? drawing : null)));
  return ok ? target : null;
});

// An SVG the page made (see core/svgContext.ts), written where the user says. Only konai-draw's own: it has its mark.
ipcMain.handle('export-svg', async (_e, svg: unknown, of: unknown): Promise<string | null> => {
  if (typeof svg !== 'string' || svg.length > MAX_SVG || !isSvgOfOurs(svg)) return null;
  const target = await exportDialog(of, null, 'svg', 'SVG 画像');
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

/** The autosaves, one after another: two written at once (the timer's and the one at closing) could leave one's drawing with the other's note. */
let autosaved: Promise<void> = Promise.resolve();
// `of`: the drawing's file — a path the user opened or saved —, whether the drawing has unsaved changes, and the
// revision of the file the page last took in from outside (null: none since it was opened or saved). Noted
// beside the autosave, so that the drawing comes back with its file (main/reopen.ts).
ipcMain.handle('autosave', async (_e, text: unknown, of: unknown): Promise<void> => {
  if (typeof text !== 'string') return;
  const file = isRecord(of) && typeof of.file === 'string' && approvedPaths.has(of.file) ? of.file : null;
  const seen = isRecord(of) && typeof of.seen === 'string' && /^[0-9a-f]{1,64}$/.test(of.seen) ? of.seen : null;
  const revision = file ? seen ?? handedRevisions.get(file) ?? null : null;
  const link = file && revision !== null ? { file, revision, dirty: !isRecord(of) || of.dirty !== false } : null;
  autosaved = autosaved.then(async () => {
    try {
      await fs.mkdir(app.getPath('userData'), { recursive: true });
      const tmp = userFile('autosave.konai.tmp');
      await fs.writeFile(tmp, text);
      await replaceFile(tmp, userFile('autosave.konai'));
      await noteAutosaveFile(app.getPath('userData'), text, link);
    } catch {
      // Autosave is best effort; an explicit save reports errors.
    }
  });
  await autosaved;
});
/**
 * The file the autosaved drawing was saved to, as it is now (core/reopen.ts says what is done with it). The user
 * chose that path in a session before: it may be written again when — and only when — the drawing comes back as
 * that file's: the file unchanged, or changed into another drawing with nothing unsaved (the page then shows the file).
 * Only for the konai-draw that holds the data folder (the app; main/instance.ts). One that could make no mark
 * there — nothing then says it is the only one — gets none: the drawing comes back with no file.
 */
ipcMain.handle('reopened-file', async (): Promise<ReopenedFile | null> => {
  if (!(await instance?.first)) return null;
  const text = await readText(userFile('autosave.konai'));
  if (text === null) return null;
  const found = await reopenedFile(app.getPath('userData'), text).catch(() => null);
  if (found && found.text !== null && reopenPlan(found, parseScene(found.text).ok).file === found.file) {
    approvedPaths.add(found.file);
    handedRevisions.set(found.file, revisionOfText(found.text));
  }
  return found;
});
// Autosaved pictures live one per file, written once, so the frequent autosave of the drawing stays small.
const autosaveImageFile = (fileId: string): string => path.join(userFile('autosave-images'), `${Buffer.from(fileId, 'utf8').toString('hex').slice(0, 200)}.json`);

ipcMain.handle('autosave-image', async (_e, fileId: unknown, entry: unknown): Promise<void> => {
  if (typeof fileId !== 'string' || !fileId || !isRecord(entry) || typeof entry.mimeType !== 'string' || typeof entry.dataURL !== 'string') return;
  const file = autosaveImageFile(fileId);
  try {
    await fs.access(file);
    return;
  } catch {
    // Not written yet.
  }
  try {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(`${file}.tmp`, JSON.stringify({ mimeType: entry.mimeType, dataURL: entry.dataURL }));
    await replaceFile(`${file}.tmp`, file);
  } catch {
    // Best effort, like the drawing's autosave.
  }
});

/** The autosaved drawing with its pictures put back. Pictures it no longer uses are removed. */
ipcMain.handle('load-autosave', async (): Promise<string | null> => {
  const text = await readText(userFile('autosave.konai'));
  if (text === null) return null;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return text;
  }
  if (!isRecord(data) || !Array.isArray(data.elements)) return text;
  const elements: readonly unknown[] = data.elements;
  const ids = [...new Set(elements.flatMap((el) => (isRecord(el) && el.type === 'image' && typeof el.fileId === 'string' ? [el.fileId] : [])))];
  const files: Record<string, unknown> = isRecord(data.files) && !Array.isArray(data.files) ? { ...data.files } : {};
  for (const id of ids) {
    const stored = await readText(autosaveImageFile(id));
    if (stored === null) continue;
    try {
      const entry: unknown = JSON.parse(stored);
      files[id] = entry;
    } catch {
      // A damaged picture shows as missing.
    }
  }
  const keep = new Set(ids.map(autosaveImageFile));
  try {
    for (const name of await fs.readdir(userFile('autosave-images'))) {
      const file = path.join(userFile('autosave-images'), name);
      if (!keep.has(file)) await fs.rm(file, { force: true });
    }
  } catch {
    // No pictures autosaved yet.
  }
  return JSON.stringify({ ...data, files });
});

ipcMain.handle('load-prefs', async (): Promise<Record<string, unknown>> => {
  try {
    const data: unknown = JSON.parse((await readText(userFile('prefs.json'))) ?? '{}');
    return isRecord(data) && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
});
/** The saves of the preferences, one after another: two written at once could leave a file of both, unreadable. */
let prefsSaved: Promise<void> = Promise.resolve();
ipcMain.handle('save-prefs', async (_e, obj: unknown): Promise<void> => {
  const text = JSON.stringify(obj ?? {});
  prefsSaved = prefsSaved.then(async () => {
    try {
      await fs.mkdir(app.getPath('userData'), { recursive: true });
      // Written beside and put in place: a reader never sees half a file.
      const file = userFile('prefs.json');
      await fs.writeFile(`${file}.tmp`, text);
      await replaceFile(`${file}.tmp`, file);
    } catch {
      // Preferences are best effort.
    }
  });
  await prefsSaved;
});
ipcMain.handle('confirm-discard', async (): Promise<DiscardChoice> => {
  const res = await showMessageBox({
    type: 'question',
    message: '保存していない変更があります',
    detail: '保存しないと、いまの絵は失われます。',
    buttons: ['保存する', '保存しない', 'キャンセル'],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
  });
  const choices: readonly DiscardChoice[] = ['save', 'discard', 'cancel'];
  return choices[res.response] ?? 'cancel';
});
// A short text (the version and build, from the … menu) put on the system clipboard: false when it could not be.
ipcMain.handle('copy-text', async (_e, text: unknown): Promise<boolean> => {
  if (typeof text !== 'string' || !text || text.length > 2000) return false;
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
// The chat: the person's own Claude Code, given this app's MCP server (out/mcp.cjs beside this script) and the
// folder of the open drawing. The app's folder is one above out/ when it runs from the repository.
const chat = registerChatIpc({
  userFile,
  userData: () => app.getPath('userData'),
  appDir: () => (app.isPackaged ? '' : path.dirname(__dirname)),
  script: path.join(__dirname, 'mcp.cjs'),
  approved: (file) => approvedPaths.has(file),
  send: (note) => { if (win && !win.isDestroyed()) win.webContents.send('chat-event', note); },
  openExternal: (url) => { void shell.openExternal(url); },
});
app.on('before-quit', () => { chat.end(); });
// With the title, the page says which file its drawing is (null: none): what a knock at the door is answered from.
ipcMain.on('set-title', (_e, text: unknown, file: unknown) => {
  if (win && !win.isDestroyed() && typeof text === 'string') win.setTitle(text.slice(0, 200));
  drawingFile = typeof file === 'string' && approvedPaths.has(file) ? file : null;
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
    server.on('error', (err) => { process.stderr.write(`konai-draw MCP server: could not start (${err.message})\n`); app.exit(1); });
    server.on('exit', (code) => app.exit(code ?? 0));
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
    app.exit(status);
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
  if (MCP_MODE) return;
  if (RENDER_MODE) {
    void renderAndQuit();
    return;
  }
  if (START_UNREAD !== null) {
    // What was given names no file of this computer (a URL of another kind): nothing is opened, nothing brought to the front.
    await tellNothing(`this names no file here, and was not opened (${START_UNREAD})`, '開けませんでした', `ファイルの場所として読めません。\n\n${START_UNREAD}`);
    app.exit(1);
    return;
  }
  if (handing) {
    const end = await handing;
    // A konai-draw that runs shows what was asked for (the drawing — the one it has open, or this one in its window —, or with none its window): nothing is left to do here.
    if (end === 'over') {
      app.exit(0);
      return;
    }
    if (end !== 'app') {
      await tellRefused(end);
      app.exit(1);
      return;
    }
  }
  if (process.platform === 'darwin') app.dock?.setIcon(APP_ICON);
  Menu.setApplicationMenu(buildMenu());
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on('window-all-closed', () => app.quit());
