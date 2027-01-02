// Bridge between the page and the main process. The page gets only these functions.
// Bundled by esbuild into out/preload.cjs. Typed against KonaiApi, the page's view of `window.konai`.
import { contextBridge, ipcRenderer } from 'electron';
import type { KonaiApi, LiveChange } from '../konai-api.ts';
import type { ChatNote } from '../core/chat.ts';

const api: KonaiApi = {
  openFile: () => ipcRenderer.invoke('open-file'),
  recentList: () => ipcRenderer.invoke('recent-list'),
  recentLook: (file) => ipcRenderer.invoke('recent-look', file),
  recentOpen: (file) => ipcRenderer.invoke('recent-open', file),
  /** Pick pictures. Resolves to null, or { items: [{ name, mimeType, bytes }], tooLarge: [name] }. */
  openImages: () => ipcRenderer.invoke('open-images'),
  saveFile: (text, path, quiet, of, name, work) => ipcRenderer.invoke('save-file', text, path ?? null, quiet === true, of ?? null, name ?? null, work?.id ?? null, work?.edits ?? null, work?.mermaid === true),
  exportPng: (dataUrl, name, drawing, of) => ipcRenderer.invoke('export-png', dataUrl, name ?? null, drawing ?? null, of ?? null),
  exportSvg: (svg, of) => ipcRenderer.invoke('export-svg', svg, of ?? null),
  copyPng: (dataUrl) => ipcRenderer.invoke('copy-png', dataUrl),
  copyText: (text) => ipcRenderer.invoke('copy-text', text),
  // The works (main/worksIpc.ts): always by a work's id.
  worksStart: () => ipcRenderer.invoke('works-start'),
  workRead: (id) => ipcRenderer.invoke('work-read', id),
  workFront: (id) => ipcRenderer.invoke('work-front', id),
  workNew: (said) => ipcRenderer.invoke('work-new', said ?? {}),
  workWrite: (id, text, said) => ipcRenderer.invoke('work-write', id, text, said),
  /** Store one picture of a work; written once per fileId. */
  workImage: (id, fileId, entry) => ipcRenderer.invoke('work-image', id, fileId, entry),
  worksList: () => ipcRenderer.invoke('works-list'),
  workPeek: (id) => ipcRenderer.invoke('work-peek', id),
  workThumb: (id) => ipcRenderer.invoke('work-thumb', id),
  workThumbPut: (id, png) => ipcRenderer.invoke('work-thumb-put', id, png),
  workRename: (id, name) => ipcRenderer.invoke('work-rename', id, name),
  onWorkRenamed: (callback) => ipcRenderer.on('work-renamed', (_e, id, name) => callback(id, name)),
  workLeave: (id) => ipcRenderer.invoke('work-leave', id),
  workOfFile: (file) => ipcRenderer.invoke('work-of-file', file),
  workDiscard: (id) => ipcRenderer.invoke('work-discard', id),
  workSetAside: (id) => ipcRenderer.invoke('work-set-aside', id),
  workThrowAway: (id) => ipcRenderer.invoke('work-throw-away', id),
  loadPrefs: () => ipcRenderer.invoke('load-prefs'),
  savePrefs: (prefs, was) => ipcRenderer.invoke('save-prefs', prefs, was),
  /** Raise the page's own copy, cut or paste event, as the keyboard would. */
  editCommand: (name) => ipcRenderer.send('edit-command', name),
  onMenu: (callback) => ipcRenderer.on('menu', (_e, action: string, file?: string) => callback(action, file)),
  setTitle: (text, file, dirty) => ipcRenderer.send('set-title', text, file ?? null, dirty === true),
  /** A drawing named when konai-draw was started (again): handed over once the page says it is there. */
  onOpenAsked: (callback) => {
    ipcRenderer.on('open-asked', (_e, file: string) => callback(file));
    ipcRenderer.send('open-asked-ready');
  },
  askedIsOpen: (file, current) => ipcRenderer.invoke('asked-is-open', file, current),
  openAsked: (file) => ipcRenderer.invoke('open-asked', file),
  askedDone: (file) => ipcRenderer.send('asked-done', file),
  takeDone: () => ipcRenderer.send('take-done'),
  /** Ask what to do with unsaved work. Resolves to 'save', 'discard' or 'cancel'. */
  confirmDiscard: (lost, kept) => ipcRenderer.invoke('confirm-discard', lost ?? 'changes', kept ?? null),
  confirmMermaid: (what) => ipcRenderer.invoke('confirm-mermaid', what),
  confirmSettings: (what) => ipcRenderer.invoke('confirm-settings', what),
  revertFile: (file) => ipcRenderer.invoke('revert-file', file),
  /** The window is to be closed: the page says at once that it heard, then whether it may be (what it throws counts as yes: never a window that cannot be closed). */
  onCloseAsked: (callback) => ipcRenderer.on('close-asked', async (_e, n: number, atEnd: boolean) => {
    // (Heard late — the window is closing unasked by now: nothing is asked.)
    if (!(await ipcRenderer.invoke('close-heard', n).catch(() => false))) return;
    let may = true;
    try {
      may = await callback(() => ipcRenderer.send('close-waiting', n), atEnd);
    } finally {
      ipcRenderer.send('close-answer', n, may);
    }
  }),
  onCloseKept: (callback) => ipcRenderer.on('close-kept', () => callback()),
  /** Register the function that saves everything before the window closes. */
  onFlush: (callback) => ipcRenderer.on('flush', async () => {
    let safe: boolean | null = null;
    try {
      safe = await callback((now) => ipcRenderer.send('flushing', now));
    } finally {
      ipcRenderer.send('flushed', safe);
    }
  }),
  // The asset library: paths relative to the root the user chose; the main process checks every one.
  libraryChooseRoot: (library) => ipcRenderer.invoke('library-choose-root', library ?? null),
  libraryRoot: () => ipcRenderer.invoke('library-root'),
  libraryLibraries: () => ipcRenderer.invoke('library-libraries'),
  libraryMissingFolders: (lines) => ipcRenderer.invoke('library-missing-folders', lines),
  libraryAdd: () => ipcRenderer.invoke('library-add'),
  libraryRename: (id, name) => ipcRenderer.invoke('library-rename', id, name),
  libraryRemove: (id) => ipcRenderer.invoke('library-remove', id),
  libraryOrder: (ids) => ipcRenderer.invoke('library-order', ids),
  libraryList: (path, library) => ipcRenderer.invoke('library-list', path, library ?? null),
  librarySearch: (query, tag, library) => ipcRenderer.invoke('library-search', query, tag ?? null, library ?? null),
  libraryTags: (fresh, library) => ipcRenderer.invoke('library-tags', fresh === true, library ?? null),
  libraryThumbnail: (path, library) => ipcRenderer.invoke('library-thumbnail', path, library ?? null),
  libraryRead: (path, library) => ipcRenderer.invoke('library-read', path, library ?? null),
  librarySaveMeta: (folder, name, meta, library) => ipcRenderer.invoke('library-save-meta', folder, name, meta, library ?? null),
  libraryChangeMeta: (items, change) => ipcRenderer.invoke('library-change-meta', items, change),
  settingsLoad: (drawing) => ipcRenderer.invoke('settings-load', drawing ?? null),
  settingsSave: (settings, was) => ipcRenderer.invoke('settings-save', settings, was),
  settingsExport: (content) => ipcRenderer.invoke('settings-export', content),
  settingsExportFolder: (content) => ipcRenderer.invoke('settings-export-folder', content),
  aiPlace: () => ipcRenderer.invoke('ai-place'),
  aiFolder: () => ipcRenderer.invoke('ai-folder'),
  aiTry: (folder) => ipcRenderer.invoke('ai-try', folder ?? null),
  settingsImport: () => ipcRenderer.invoke('settings-import'),
  liveWatch: (file, text) => ipcRenderer.invoke('live-watch', file, text),
  liveCheck: () => ipcRenderer.invoke('live-check'),
  liveState: (state) => ipcRenderer.invoke('live-state', state),
  onLiveChange: (callback) => ipcRenderer.on('live-change', (_e, change: LiveChange) => callback(change)),
  templatesLoad: (drawing) => ipcRenderer.invoke('templates-load', drawing ?? null),
  templatesSave: (id, text, fresh) => ipcRenderer.invoke('templates-save', id, text, fresh === true),
  templatesDelete: (id) => ipcRenderer.invoke('templates-delete', id),
  templatesImport: (seen) => ipcRenderer.invoke('templates-import', seen),
  templatesExportFolder: (ids) => ipcRenderer.invoke('templates-export-folder', ids),
  scratchpadLoad: () => ipcRenderer.invoke('scratchpad-load'),
  scratchpadRead: (id) => ipcRenderer.invoke('scratchpad-read', id),
  scratchpadAdd: (text, thumb) => ipcRenderer.invoke('scratchpad-add', text, thumb),
  scratchpadThumb: (id, thumb) => ipcRenderer.invoke('scratchpad-thumb', id, thumb),
  scratchpadDelete: (id) => ipcRenderer.invoke('scratchpad-delete', id),
  chatStatus: () => ipcRenderer.invoke('chat-status'),
  chatSend: (text, drawing) => ipcRenderer.invoke('chat-send', text, drawing),
  chatAnswer: (requestId, allow) => ipcRenderer.send('chat-answer', requestId, allow),
  chatStop: () => ipcRenderer.send('chat-stop'),
  chatReset: () => ipcRenderer.send('chat-reset'),
  chatHelp: () => ipcRenderer.send('chat-help'),
  onChatEvent: (callback) => ipcRenderer.on('chat-event', (_e, note: ChatNote) => callback(note)),
};

contextBridge.exposeInMainWorld('konai', api);
