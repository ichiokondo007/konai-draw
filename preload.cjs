// Bridge between the page and the main process. The page gets only these functions.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('konai', {
  openFile: () => ipcRenderer.invoke('open-file'),
  saveFile: (text, path) => ipcRenderer.invoke('save-file', text, path ?? null),
  exportPng: (dataUrl) => ipcRenderer.invoke('export-png', dataUrl),
  autosave: (text) => ipcRenderer.invoke('autosave', text),
  loadAutosave: () => ipcRenderer.invoke('load-autosave'),
  loadPrefs: () => ipcRenderer.invoke('load-prefs'),
  savePrefs: (obj) => ipcRenderer.invoke('save-prefs', obj),
  onMenu: (callback) => ipcRenderer.on('menu', (_e, action) => callback(action)),
  setTitle: (text) => ipcRenderer.send('set-title', text),
});
