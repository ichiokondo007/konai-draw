// The asset library in the main process: the root folder, listing, search, thumbnails, reading and metadata.
//
// There may be several libraries, each a folder under a name and an id (see core/settings.ts): they are listed in
// userData/settings.json; the first one's folder is still written to userData/library.json, which was all there
// was before (an older konai-draw reads it), and a library.json alone is taken as the first library.
// The page names files only by paths relative to a library's root, and the library by its id. A root is set only
// from a folder dialog, and only this process writes the list. Every request is checked twice: the path must be a plain
// relative one (src/core/library.ts), and its real path (symlinks resolved) must lie inside the root's real path.
import { replaceFile } from './replaceFile.ts';
import { ipcMain, nativeImage } from 'electron';
import type { OpenDialogOptions, OpenDialogReturnValue, WebContents } from 'electron';
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import {
  ALL_LIBRARIES, LIBRARY_META_FILE, changeItemMeta, cleanItemChange, cleanItemInput, collectTags, isPlainFileName, itemMeta,
  joinRelPath, libraryIdFrom, libraryMime, normalizeRelPath, rankIcons, serializeLibraryMeta, updateLibraryItem,
} from '../core/library.ts';
import type { ItemChange, LibraryImage, LibraryItemMeta, LibraryMime } from '../core/library.ts';
import { MAX_LIBRARIES, SETTINGS_FILE, effectiveLibraries } from '../core/settings.ts';
import type { LibraryEntry, Settings } from '../core/settings.ts';
import { changeSettingsFile, readSettingsFile } from './settingsFile.ts';
import { fitsDecodeLimit, imagePixelSize } from '../core/imageHeader.ts';
import { MAX_IMAGE_BYTES, ROOT_FILE, folderLibraries, isInside, missingIconFolders, readFolder, readMeta, savedLibraryRoot, walkLibrary, withFolderLibraries } from './libraryWalk.ts';
import type { ListedLibrary } from './libraryWalk.ts';
import type {
  LibraryError, LibraryFailure, LibraryFile, LibraryInfo, LibraryListing, LibrarySearchResult, LibraryTags, LibraryThumbnail,
} from '../konai-api.ts';

const MAX_QUERY_LENGTH = 1000;
const THUMBNAIL_SIDE = 256;
/** A GIF, WebP or SVG is its own thumbnail (sent whole to the page), so only up to this size. */
const THUMBNAIL_AS_IS_MAX_BYTES = 2 * 1024 * 1024;
const THUMBNAIL_DIR = 'library-thumbnails';
/** At most this many pictures are changed by one change of several. */
const MAX_CHANGED = 2000;

interface Deps {
  userFile(name: string): string;
  /** `from`: the page that asked — the dialog belongs to its window. */
  showOpenDialog(options: OpenDialogOptions, from: WebContents): Promise<OpenDialogReturnValue>;
}

const fail = (error: LibraryError): LibraryFailure => ({ ok: false, error });
const isFailure = (v: unknown): v is LibraryFailure => !!v && typeof v === 'object' && 'ok' in v && v.ok === false;

/** What the rest of the main process tells the libraries. */
export interface LibraryHost {
  /** The settings file of the folder the open drawing lies in (null for none): its libraries are listed too, read only. */
  folderSettingsAre(file: string | null): void;
}

export function registerLibraryIpc(deps: Deps): LibraryHost {
  const rootFile = deps.userFile(ROOT_FILE);
  const thumbDir = deps.userFile(THUMBNAIL_DIR);

  const settingsFile = deps.userFile(SETTINGS_FILE);

  /** The user's libraries, in their order: those of the settings, or the one folder of before as the first. These are the ones the app changes. */
  async function userLibraries(): Promise<LibraryEntry[]> {
    return librariesIn((await readSettingsFile(settingsFile)).settings);
  }
  async function librariesIn(settings: Settings, toChange = false): Promise<LibraryEntry[]> {
    const listed = settings.libraries.filter((l) => path.isAbsolute(l.path));
    return effectiveLibraries(listed, listed.length ? null : await savedLibraryRoot(rootFile, toChange));
  }

  /** The settings file of the open drawing's folder, when it has one (see settings.ts). */
  let folderSettings: string | null = null;
  /**
   * The libraries there are to look in: those the open drawing's folder names in its settings first (read
   * only: folders inside that folder), then the user's — the order an agent's MCP server reads them in.
   */
  async function libraries(): Promise<ListedLibrary[]> {
    const user = await userLibraries();
    if (!folderSettings) return user;
    const read = await readSettingsFile(folderSettings);
    return withFolderLibraries(read.error ? [] : await folderLibraries(folderSettings, read.settings.libraries), user);
  }

  /**
   * The list changed: `change` is given the libraries there are now (another window may have changed them since the
   * page read them). Kept in the settings, and the first one's folder where it always was.
   */
  async function changeLibraries(change: (list: LibraryEntry[]) => LibraryEntry[]): Promise<void> {
    await changeSettingsFile(settingsFile, async (now) => ({ ...now, libraries: change(await librariesIn(now, true)) }), async ({ libraries }) => {
      const tmp = `${rootFile}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(libraries.length ? { root: libraries[0].path } : {}));
      await replaceFile(tmp, rootFile);
    });
    tagCache.clear();
  }

  /** The library a request names: by its id; the first when none is named. */
  async function libraryOf(lib: unknown): Promise<ListedLibrary | LibraryFailure> {
    const list = await libraries();
    if (lib === undefined || lib === null || lib === '') return list[0] ?? fail('no-root');
    if (typeof lib !== 'string') return fail('invalid');
    return list.find((l) => l.id === lib) ?? fail('not-found');
  }

  /** A library's real path, or why there is none to use. */
  async function realRoot(lib?: unknown): Promise<string | LibraryFailure> {
    const entry = await libraryOf(lib);
    if (isFailure(entry)) return entry;
    try {
      const real = await fs.realpath(entry.path);
      return (await fs.stat(real)).isDirectory() ? real : fail('not-found');
    } catch {
      return fail('not-found');
    }
  }

  interface Resolved {
    root: string;
    /** The relative path, normalised to '/'. */
    rel: string;
    /** The real path, inside the root. */
    real: string;
  }

  /** Check a relative path from the page and find its real path inside the root of the library named (the first when none is). */
  async function resolve(rel: unknown, lib?: unknown): Promise<Resolved | LibraryFailure> {
    const norm = normalizeRelPath(rel);
    if (norm === null) return fail('invalid');
    const root = await realRoot(lib);
    if (isFailure(root)) return root;
    let real: string;
    try {
      real = await fs.realpath(path.join(root, ...norm.split('/')));
    } catch {
      return fail('not-found');
    }
    if (!isInside(root, real)) return fail('outside-root');
    return { root, rel: norm, real };
  }

  /** An image file the page asked for: inside the root, a regular file of a library type. */
  async function resolveImage(rel: unknown, lib?: unknown): Promise<(Resolved & { mimeType: LibraryMime; size: number; mtimeMs: number }) | LibraryFailure> {
    const r = await resolve(rel, lib);
    if (isFailure(r)) return r;
    // The type comes from the name asked for and from the file it really is, so a link "a.png" to "b.txt" is refused.
    const mimeType = libraryMime(path.basename(r.rel));
    if (!mimeType || libraryMime(path.basename(r.real)) !== mimeType) return fail('invalid');
    try {
      const st = await fs.stat(r.real);
      if (!st.isFile()) return fail('not-found');
      if (st.size > MAX_IMAGE_BYTES) return fail('too-large');
      return { ...r, mimeType, size: st.size, mtimeMs: st.mtimeMs };
    } catch {
      return fail('not-found');
    }
  }


  /** The tag lists by what they are of (a library's root, or all), kept until a fresh one is asked for, a save, or a change of the libraries. */
  const tagCache = new Map<string, Promise<LibraryTags>>();

  /** The pictures of one library or (ALL_LIBRARIES) of all, each with its library's id; null when `current` says the walk is no longer wanted. */
  async function walk(lib: unknown, current: () => boolean = () => true): Promise<{ images: LibraryImage[]; truncated: boolean; metaErrors: string[] } | LibraryFailure | null> {
    let entries: ListedLibrary[];
    if (lib === ALL_LIBRARIES) {
      entries = await libraries();
      if (!entries.length) return fail('no-root');
    } else {
      const one = await libraryOf(lib);
      if (isFailure(one)) return one;
      entries = [one];
    }
    const out = { images: [] as LibraryImage[], truncated: false, metaErrors: [] as string[] };
    for (const entry of entries) {
      const root = await realRoot(entry.id);
      // Of all libraries, one whose folder is gone is passed over; asked for by itself, it is said.
      if (isFailure(root)) {
        if (entries.length === 1) return root;
        continue;
      }
      const found = await walkLibrary(root, current);
      if (!found) return null;
      out.images.push(...found.images.map((i) => ({ ...i, library: entry.id })));
      out.truncated ||= found.truncated;
      out.metaErrors.push(...found.metaErrors);
    }
    return out;
  }

  /** Each page's latest search: an older one still walking stops. */
  const latestSearch = new Map<number, number>();
  let searches = 0;

  /** A folder picked in the folder dialog (an absolute path of a folder), or null. */
  async function pickFolder(title: string, from: WebContents): Promise<string | null> {
    const res = await deps.showOpenDialog({ title, properties: ['openDirectory'] }, from);
    const picked = res.canceled ? undefined : res.filePaths[0];
    if (!picked || !path.isAbsolute(picked)) return null;
    try {
      return (await fs.stat(picked)).isDirectory() ? picked : null;
    } catch {
      return null;
    }
  }
  const info = (list: readonly ListedLibrary[]): LibraryInfo[] => list.map((l) => ({ id: l.id, name: l.name, path: l.path, ...(l.folder ? { folder: true as const } : {}) }));

  // The folder of a library (the first when none is named) is chosen anew; with no library yet, it is the first.
  ipcMain.handle('library-choose-root', async (e, lib: unknown): Promise<string | LibraryFailure | null> => {
    const picked = await pickFolder('素材フォルダを選ぶ', e.sender);
    if (!picked) return null;
    try {
      const list = await userLibraries();
      // (Of the user's own: a library of a folder's settings is not changed from here.)
      const entry = lib === undefined || lib === null || lib === '' ? list[0] : list.find((l) => l.id === lib);
      if (!entry) {
        if (list.length) return null;
        await changeLibraries((now) => (now.length ? now : [{ id: 'main', name: path.basename(picked) || 'main', path: picked }]));
      } else {
        // A library still called by its folder's name is called by the new folder's.
        const named = (l: LibraryEntry) => (l.name === path.basename(l.path) ? path.basename(picked) || l.name : l.name);
        await changeLibraries((now) => now.map((l) => (l.id === entry.id ? { ...l, name: named(l), path: picked } : l)));
      }
    } catch {
      return fail('failed');
    }
    return picked;
  });

  ipcMain.handle('library-root', async (): Promise<string | null> => (await userLibraries())[0]?.path ?? null);

  ipcMain.handle('library-libraries', async (): Promise<LibraryInfo[]> => info(await libraries()));

  // Another library: a folder from the dialog, under its folder's name. A folder already listed is that library.
  ipcMain.handle('library-add', async (e): Promise<LibraryInfo | LibraryFailure | null> => {
    const picked = await pickFolder('素材ライブラリに足すフォルダを選ぶ', e.sender);
    if (!picked) return null;
    try {
      const list = await userLibraries();
      const known = list.find((l) => l.path === picked);
      if (known) return info([known])[0];
      if (list.length >= MAX_LIBRARIES) return null;
      const name = path.basename(picked) || 'library';
      // (An id no library has, the folder's settings' ones too.)
      const entry = { id: list.length ? libraryIdFrom(name, (await libraries()).map((l) => l.id)) : 'main', name, path: picked };
      await changeLibraries((now) => [...now, entry]);
      return info([entry])[0];
    } catch {
      return fail('failed');
    }
  });

  ipcMain.handle('library-rename', async (_e, id: unknown, name: unknown): Promise<LibraryInfo[] | LibraryFailure> => {
    if (typeof id !== 'string' || typeof name !== 'string' || !name.trim() || name.length > 64) return fail('invalid');
    const list = await userLibraries();
    if (!list.some((l) => l.id === id)) return fail('not-found');
    try {
      await changeLibraries((now) => now.map((l) => (l.id === id ? { ...l, name: name.trim() } : l)));
    } catch {
      return fail('failed');
    }
    return info(await libraries());
  });

  // Taken off the list only: the folder and what is in it stay as they are.
  ipcMain.handle('library-remove', async (_e, id: unknown): Promise<LibraryInfo[] | LibraryFailure> => {
    if (typeof id !== 'string') return fail('invalid');
    const list = await userLibraries();
    if (!list.some((l) => l.id === id)) return fail('not-found');
    try {
      await changeLibraries((now) => now.filter((l) => l.id !== id));
    } catch {
      return fail('failed');
    }
    return info(await libraries());
  });

  // The libraries in a new order (the first is the one ids without a library name).
  ipcMain.handle('library-order', async (_e, ids: unknown): Promise<LibraryInfo[] | LibraryFailure> => {
    if (!Array.isArray(ids)) return fail('invalid');
    const order: readonly unknown[] = ids;
    try {
      // (One another window added meanwhile stays, after those the page knew; one it took away stays away.)
      await changeLibraries((now) => [...order.map((id) => now.find((l) => l.id === id)).filter((l, i, all) => l !== undefined && all.indexOf(l) === i), ...now.filter((l) => !order.includes(l.id))].filter((l) => l !== undefined));
    } catch {
      return fail('failed');
    }
    return info(await libraries());
  });

  let lookedUp: Promise<unknown> = Promise.resolve();
  // Of the lines written for the icons an agent may take, those that name nothing: neither among the user's own
  // libraries nor with those of the open drawing's folder before them (the settings are for both).
  ipcMain.handle('library-missing-folders', async (_e, lines: unknown): Promise<string[]> => {
    if (!Array.isArray(lines)) return [];
    const asked = lines.filter((l): l is string => typeof l === 'string');
    // One at a time: a folder that does not answer holds a thread of the few that read files, and each asking would hold another.
    const look = lookedUp.then(async () => missingIconFolders(await libraries(), await missingIconFolders(await userLibraries(), asked)));
    lookedUp = look.catch(() => undefined);
    return look;
  });

  ipcMain.handle('library-list', async (_e, rel: unknown, lib: unknown): Promise<LibraryListing | LibraryFailure> => {
    const entry = await libraryOf(lib);
    if (isFailure(entry)) return entry;
    const r = await resolve(rel, entry.id);
    if (isFailure(r)) return r;
    try {
      if (!(await fs.stat(r.real)).isDirectory()) return fail('not-found');
    } catch {
      return fail('not-found');
    }
    const folder = await readFolder(r.real, r.rel);
    return { ok: true, path: r.rel, ...folder, images: folder.images.map((i) => ({ ...i, library: entry.id })) };
  });

  ipcMain.handle('library-tags', async (_e, fresh: unknown, lib: unknown): Promise<LibraryTags | LibraryFailure> => {
    let key: string;
    if (lib === ALL_LIBRARIES) key = ALL_LIBRARIES;
    else {
      const root = await realRoot(lib);
      if (isFailure(root)) return root;
      key = `root:${root}`;
    }
    let tags = fresh === true ? undefined : tagCache.get(key);
    if (!tags) {
      tags = walk(lib).then((w): LibraryTags => (w && !isFailure(w) ? { ok: true, tags: collectTags(w.images), truncated: w.truncated } : { ok: true, tags: [], truncated: false }));
      tagCache.set(key, tags);
    }
    return tags;
  });

  ipcMain.handle('library-search', async (e, query: unknown, tag: unknown, lib: unknown): Promise<LibrarySearchResult | LibraryFailure> => {
    if (typeof query !== 'string' || query.length > MAX_QUERY_LENGTH) return fail('invalid');
    if (tag !== undefined && tag !== null && typeof tag !== 'string') return fail('invalid');
    const page = e.sender.id, id = ++searches;
    latestSearch.set(page, id);
    const current = () => latestSearch.get(page) === id;
    const found = await walk(lib, current);
    if (!found) return fail('superseded');
    if (isFailure(found)) return found;
    // The best first: a tag that is the word, a name with it, the starred (see rankIcons).
    return { ok: true, images: rankIcons(found.images, query, tag), truncated: found.truncated, metaErrors: found.metaErrors };
  });

  ipcMain.handle('library-thumbnail', async (_e, rel: unknown, lib: unknown): Promise<LibraryThumbnail | LibraryFailure> => {
    const img = await resolveImage(rel, lib);
    if (isFailure(img)) return img;
    const dataUrl = (mime: string, bytes: Buffer): string => `data:${mime};base64,${bytes.toString('base64')}`;
    // GIF, WebP and SVG are shown as they are, when small enough to send whole.
    if (img.mimeType !== 'image/png' && img.mimeType !== 'image/jpeg') {
      if (img.size > THUMBNAIL_AS_IS_MAX_BYTES) return fail('too-large');
      let bytes: Buffer;
      try {
        bytes = await fs.readFile(img.real);
      } catch {
        return fail('not-found');
      }
      // It may have grown since it was looked at.
      if (bytes.length > THUMBNAIL_AS_IS_MAX_BYTES) return fail('too-large');
      return { ok: true, dataUrl: dataUrl(img.mimeType, bytes), mimeType: img.mimeType, cached: false };
    }
    // Known by the file's real path, time and size: a changed file gets a new thumbnail.
    const ext = img.mimeType === 'image/png' ? 'png' : 'jpg';
    const key = createHash('sha256').update(`${img.real}\0${img.mtimeMs}\0${img.size}`).digest('hex').slice(0, 40);
    const cacheFile = path.join(thumbDir, `${key}.${ext}`);
    try {
      return { ok: true, dataUrl: dataUrl(img.mimeType, await fs.readFile(cacheFile)), mimeType: img.mimeType, cached: true };
    } catch {
      // Not made yet.
    }
    let file: Buffer;
    try {
      file = await fs.readFile(img.real);
    } catch {
      return fail('not-found');
    }
    if (file.length > MAX_IMAGE_BYTES) return fail('too-large');
    // The size the header claims, checked before decoding: a small file claiming a huge picture is never decoded.
    // The type is told from the bytes, so a JPEG named .png is checked as a JPEG, and anything else is not decoded.
    const claimed = imagePixelSize(file);
    if (!claimed) return fail('invalid');
    if (!fitsDecodeLimit(claimed)) return fail('too-large');
    let image;
    try {
      image = nativeImage.createFromBuffer(file);
    } catch {
      return fail('not-found');
    }
    if (image.isEmpty()) return fail('not-found');
    const { width, height } = image.getSize();
    if (Math.max(width, height) > THUMBNAIL_SIDE) {
      image = image.resize(width >= height ? { width: THUMBNAIL_SIDE, quality: 'good' } : { height: THUMBNAIL_SIDE, quality: 'good' });
    }
    const bytes = ext === 'png' ? image.toPNG() : image.toJPEG(85);
    try {
      await fs.mkdir(thumbDir, { recursive: true });
      const tmp = `${cacheFile}.${randomBytes(6).toString('hex')}.tmp`;
      await fs.writeFile(tmp, bytes);
      await replaceFile(tmp, cacheFile);
    } catch {
      // The cache is best effort; the thumbnail is still shown.
    }
    return { ok: true, dataUrl: dataUrl(img.mimeType, bytes), mimeType: img.mimeType, cached: false };
  });

  ipcMain.handle('library-read', async (_e, rel: unknown, lib: unknown): Promise<LibraryFile | LibraryFailure> => {
    const img = await resolveImage(rel, lib);
    if (isFailure(img)) return img;
    try {
      const bytes = new Uint8Array(await fs.readFile(img.real));
      if (bytes.length > MAX_IMAGE_BYTES) return fail('too-large');
      return { ok: true, name: path.basename(img.rel), mimeType: img.mimeType, bytes };
    } catch {
      return fail('not-found');
    }
  });

  // Saves run one at a time, so two quick edits of one folder cannot drop each other's item.
  let saving: Promise<unknown> = Promise.resolve();
  ipcMain.handle('library-save-meta', (_e, folder: unknown, name: unknown, input: unknown, lib: unknown): Promise<{ ok: true } | LibraryFailure> => {
    const meta = cleanItemInput(input);
    if (!meta) return Promise.resolve(fail('invalid'));
    const run = saving.then(() => saveMeta(folder, name, () => meta, lib));
    saving = run.catch(() => undefined);
    return run;
  });

  // Tags added or taken away, the star set or taken, on several pictures at once: each keeps its description and
  // its other tags. Answers how many were changed; the first refusal stops it and is said.
  ipcMain.handle('library-change-meta', (_e, items: unknown, input: unknown): Promise<{ ok: true; changed: number } | LibraryFailure> => {
    const change = cleanItemChange(input);
    if (!change || !Array.isArray(items) || items.length > MAX_CHANGED) return Promise.resolve(fail('invalid'));
    const list: readonly unknown[] = items;
    const run = saving.then(async (): Promise<{ ok: true; changed: number } | LibraryFailure> => {
      let changed = 0;
      for (const item of list) {
        if (!item || typeof item !== 'object' || !('folder' in item) || !('name' in item)) return fail('invalid');
        const res = await saveMeta(item.folder, item.name, (now) => changeItemMeta(now, change), 'library' in item ? item.library : undefined);
        if (!res.ok) return res;
        changed++;
      }
      return { ok: true, changed };
    });
    saving = run.catch(() => undefined);
    return run;
  });

  /** Write one picture's item: `edit` gives what it is to be from what it is now. */
  async function saveMeta(folder: unknown, name: unknown, edit: (now: LibraryItemMeta) => LibraryItemMeta, lib: unknown): Promise<{ ok: true } | LibraryFailure> {
    if (!isPlainFileName(name) || normalizeRelPath(folder) === null) return fail('invalid');
    const dir = await resolve(folder, lib);
    if (isFailure(dir)) return dir;
    // The image must be in that folder, itself inside the root.
    const img = await resolveImage(joinRelPath(dir.rel, name), lib);
    if (isFailure(img)) return img;
    if (path.dirname(img.real) !== dir.real) return fail('outside-root');
    const file = path.join(dir.real, LIBRARY_META_FILE);
    // Read again just before writing, so changes made meanwhile by others (an MCP server) are kept.
    const current = await readMeta(dir.real);
    if (current.error) return fail('broken-meta');
    const text = serializeLibraryMeta(updateLibraryItem(current.meta, name, edit(itemMeta(current.meta, name))));
    const tmp = path.join(dir.real, `.${LIBRARY_META_FILE}.${randomBytes(6).toString('hex')}.tmp`);
    try {
      await fs.writeFile(tmp, text, { flag: 'wx' });
      await replaceFile(tmp, file);
      tagCache.clear();
      return { ok: true };
    } catch {
      await fs.rm(tmp, { force: true }).catch(() => undefined);
      return fail('failed');
    }
  }
  return {
    folderSettingsAre(file) {
      if (file === folderSettings) return;
      folderSettings = file;
      tagCache.clear();
    },
  };
}
