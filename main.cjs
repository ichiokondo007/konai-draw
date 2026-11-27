// Electron main process: window, menu and file IPC.
const { app, BrowserWindow, Menu, dialog, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');

const APP_NAME = 'konai-draw';
const APP_ICON = path.join(__dirname, 'src', 'assets', 'kd-draw.png');
const FILTERS = [{ name: 'konai-draw の絵', extensions: ['konai', 'json'] }];
const ALL_FILES = { name: 'すべてのファイル', extensions: ['*'] };
const IMAGE_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml', gif: 'image/gif', webp: 'image/webp' };
/** Same limit as MAX_IMAGE_BYTES in src/core/images.js. */
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
/** How long to wait for the page to save before closing anyway. */
const FLUSH_TIMEOUT = 2000;

/** Linux save dialogs do not add the extension; without one the file would not show up in Open. */
const withExtension = (file, ext) => (path.extname(file) ? file : `${file}.${ext}`);
/** Paths the user picked in a dialog. The renderer may only overwrite these. */
const approvedPaths = new Set();
let win = null;

const userFile = (name) => path.join(app.getPath('userData'), name);

async function readText(file) {
  try {
    return await fs.readFile(file, 'utf8');
  } catch {
    return null;
  }
}

async function writeFileSafe(file, data) {
  try {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, data);
    return true;
  } catch (err) {
    dialog.showErrorBox('保存できませんでした', `${file}\n${err.message}`);
    return false;
  }
}

function sendMenu(action) {
  if (win && !win.isDestroyed()) win.webContents.send('menu', action);
}

function buildMenu() {
  const item = (label, accelerator, action) => ({ label, accelerator, click: () => sendMenu(action) });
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
  ]);
}

function createWindow() {
  win = new BrowserWindow({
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
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  // This app never navigates away from its own page or opens other windows.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.on('page-title-updated', (e) => e.preventDefault());
  // Give the page one chance to write the autosave before the window goes away.
  let flushed = false;
  win.on('close', (e) => {
    if (flushed || win.webContents.isDestroyed() || win.webContents.isCrashed()) return;
    e.preventDefault();
    flushed = true;
    const closing = win;
    const finish = () => {
      clearTimeout(timer);
      ipcMain.removeListener('flushed', finish);
      if (!closing.isDestroyed()) closing.close();
    };
    const timer = setTimeout(finish, FLUSH_TIMEOUT);
    ipcMain.once('flushed', finish);
    closing.webContents.send('flush');
  });
  win.on('closed', () => { win = null; });
}

ipcMain.handle('open-file', async () => {
  const res = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [...FILTERS, ALL_FILES] });
  if (res.canceled || !res.filePaths[0]) return null;
  const file = res.filePaths[0];
  const text = await readText(file);
  if (text === null) {
    dialog.showErrorBox('開けませんでした', file);
    return null;
  }
  approvedPaths.add(file);
  return { path: file, text };
});

ipcMain.handle('open-images', async () => {
  const res = await dialog.showOpenDialog(win, {
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: '画像', extensions: Object.keys(IMAGE_TYPES) }],
  });
  if (res.canceled || !res.filePaths.length) return null;
  const items = [], tooLarge = [];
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

ipcMain.handle('save-file', async (_e, text, file) => {
  if (typeof text !== 'string') return null;
  let target = typeof file === 'string' && approvedPaths.has(file) ? file : null;
  if (!target) {
    const res = await dialog.showSaveDialog(win, { defaultPath: '無題.konai', filters: FILTERS });
    if (res.canceled || !res.filePath) return null;
    target = withExtension(res.filePath, 'konai');
  }
  if (!(await writeFileSafe(target, text))) return null;
  approvedPaths.add(target);
  return target;
});

ipcMain.handle('export-png', async (_e, dataUrl) => {
  const prefix = 'data:image/png;base64,';
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith(prefix)) return null;
  const res = await dialog.showSaveDialog(win, { defaultPath: '無題.png', filters: [{ name: 'PNG 画像', extensions: ['png'] }] });
  if (res.canceled || !res.filePath) return null;
  const target = withExtension(res.filePath, 'png');
  const ok = await writeFileSafe(target, Buffer.from(dataUrl.slice(prefix.length), 'base64'));
  return ok ? target : null;
});

ipcMain.handle('autosave', async (_e, text) => {
  if (typeof text !== 'string') return;
  try {
    await fs.mkdir(app.getPath('userData'), { recursive: true });
    const tmp = userFile('autosave.konai.tmp');
    await fs.writeFile(tmp, text);
    await fs.rename(tmp, userFile('autosave.konai'));
  } catch {
    // Autosave is best effort; an explicit save reports errors.
  }
});
// Autosaved pictures live one per file, written once, so the frequent autosave of the drawing stays small.
const autosaveImageFile = (fileId) => path.join(userFile('autosave-images'), `${Buffer.from(fileId, 'utf8').toString('hex').slice(0, 200)}.json`);

ipcMain.handle('autosave-image', async (_e, fileId, entry) => {
  if (typeof fileId !== 'string' || !fileId || !entry || typeof entry.mimeType !== 'string' || typeof entry.dataURL !== 'string') return;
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
    await fs.rename(`${file}.tmp`, file);
  } catch {
    // Best effort, like the drawing's autosave.
  }
});

/** The autosaved drawing with its pictures put back. Pictures it no longer uses are removed. */
ipcMain.handle('load-autosave', async () => {
  const text = await readText(userFile('autosave.konai'));
  if (text === null) return null;
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return text;
  }
  if (!data || !Array.isArray(data.elements)) return text;
  const ids = [...new Set(data.elements.filter((el) => el && el.type === 'image' && typeof el.fileId === 'string').map((el) => el.fileId))];
  const files = data.files && typeof data.files === 'object' && !Array.isArray(data.files) ? { ...data.files } : {};
  for (const id of ids) {
    const stored = await readText(autosaveImageFile(id));
    if (stored === null) continue;
    try {
      files[id] = JSON.parse(stored);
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

ipcMain.handle('load-prefs', async () => {
  try {
    const data = JSON.parse((await readText(userFile('prefs.json'))) ?? '{}');
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
});
ipcMain.handle('save-prefs', async (_e, obj) => {
  try {
    await fs.mkdir(app.getPath('userData'), { recursive: true });
    await fs.writeFile(userFile('prefs.json'), JSON.stringify(obj ?? {}));
  } catch {
    // Preferences are best effort.
  }
});
ipcMain.handle('confirm-discard', async () => {
  const res = await dialog.showMessageBox(win, {
    type: 'question',
    message: '保存していない変更があります',
    detail: '保存しないと、いまの絵は失われます。',
    buttons: ['保存する', '保存しない', 'キャンセル'],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
  });
  return ['save', 'discard', 'cancel'][res.response] ?? 'cancel';
});
// The right-click menu copies and pastes through the page's clipboard events, like the keys do.
ipcMain.on('edit-command', (e, name) => {
  if (name === 'copy' || name === 'cut' || name === 'paste') e.sender[name]();
});
ipcMain.on('set-title', (_e, text) => {
  if (win && !win.isDestroyed() && typeof text === 'string') win.setTitle(text.slice(0, 200));
});

app.whenReady().then(() => {
  if (process.platform === 'darwin') app.dock.setIcon(APP_ICON);
  Menu.setApplicationMenu(buildMenu());
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on('window-all-closed', () => app.quit());
