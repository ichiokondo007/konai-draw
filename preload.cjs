// Bridge between the page and the main process. The page gets only these functions.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('konai', {
  openFile: () => ipcRenderer.invoke('open-file'),
  /** Pick pictures. Resolves to null, or { items: [{ name, mimeType, bytes }], tooLarge: [name] }. */
  openImages: () => ipcRenderer.invoke('open-images'),
  saveFile: (text, path) => ipcRenderer.invoke('save-file', text, path ?? null),
  exportPng: (dataUrl) => ipcRenderer.invoke('export-png', dataUrl),
  autosave: (text) => ipcRenderer.invoke('autosave', text),
  /** Store one picture for the autosave; written once per fileId. */
  autosaveImage: (fileId, entry) => ipcRenderer.invoke('autosave-image', fileId, entry),
  loadAutosave: () => ipcRenderer.invoke('load-autosave'),
  loadPrefs: () => ipcRenderer.invoke('load-prefs'),
  savePrefs: (obj) => ipcRenderer.invoke('save-prefs', obj),
  /** Raise the page's own copy, cut or paste event, as the keyboard would. */
  editCommand: (name) => ipcRenderer.send('edit-command', name),
  onMenu: (callback) => ipcRenderer.on('menu', (_e, action) => callback(action)),
  setTitle: (text) => ipcRenderer.send('set-title', text),
  /** Ask what to do with unsaved work. Resolves to 'save', 'discard' or 'cancel'. */
  confirmDiscard: () => ipcRenderer.invoke('confirm-discard'),
  /** Register the function that saves everything before the window closes. */
  onFlush: (callback) => ipcRenderer.on('flush', async () => {
    try {
      await callback();
    } finally {
      ipcRenderer.send('flushed');
    }
  }),
});
