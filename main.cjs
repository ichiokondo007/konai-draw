// Electron main process: window, menu and file IPC.
const { app, BrowserWindow, Menu, dialog, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');

const APP_NAME = 'konai-draw';
const FILTERS = [{ name: 'konai-draw の絵', extensions: ['konai', 'json'] }];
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
  win.on('closed', () => { win = null; });
}

ipcMain.handle('open-file', async () => {
  const res = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: FILTERS });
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

ipcMain.handle('save-file', async (_e, text, file) => {
  if (typeof text !== 'string') return null;
  let target = typeof file === 'string' && approvedPaths.has(file) ? file : null;
  if (!target) {
    const res = await dialog.showSaveDialog(win, { defaultPath: '無題.konai', filters: FILTERS });
    if (res.canceled || !res.filePath) return null;
    target = res.filePath;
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
  const ok = await writeFileSafe(res.filePath, Buffer.from(dataUrl.slice(prefix.length), 'base64'));
  return ok ? res.filePath : null;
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
ipcMain.handle('load-autosave', () => readText(userFile('autosave.konai')));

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
ipcMain.on('set-title', (_e, text) => {
  if (win && !win.isDestroyed() && typeof text === 'string') win.setTitle(text.slice(0, 200));
});

app.whenReady().then(() => {
  Menu.setApplicationMenu(buildMenu());
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on('window-all-closed', () => app.quit());
