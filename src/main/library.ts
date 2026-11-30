// The asset library in the main process: the root folder, listing, search, thumbnails, reading and metadata.
//
// The page names files only by paths relative to the root. The root is set only from a folder dialog and kept in
// userData/library.json, which only this process writes. Every request is checked twice: the path must be a plain
// relative one (src/core/library.ts), and its real path (symlinks resolved) must lie inside the root's real path.
import { ipcMain, nativeImage } from 'electron';
import type { OpenDialogOptions, OpenDialogReturnValue } from 'electron';
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import {
  LIBRARY_META_FILE, cleanItemInput, collectTags, emptyLibraryMeta, filterLibraryImages, isPlainFileName, itemMeta,
  joinRelPath, libraryMime, normalizeRelPath, parseLibraryMeta, serializeLibraryMeta, updateLibraryItem,
} from '../core/library.ts';
import type { LibraryImage, LibraryMeta, LibraryMime } from '../core/library.ts';
import type {
  LibraryError, LibraryFailure, LibraryFile, LibraryFolder, LibraryListing, LibrarySearchResult, LibraryThumbnail,
} from '../konai-api.ts';

/** Same limit as MAX_IMAGE_BYTES in src/core/images.ts. */
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
/** A metadata file larger than this is treated as broken rather than parsed. */
const MAX_META_BYTES = 5 * 1024 * 1024;
const MAX_QUERY_LENGTH = 1000;
/** Search: how deep below the root, and how many images, before it stops. */
const SEARCH_MAX_DEPTH = 6;
const SEARCH_MAX_IMAGES = 5000;
const THUMBNAIL_SIDE = 256;
const ROOT_FILE = 'library.json';
const THUMBNAIL_DIR = 'library-thumbnails';

interface Deps {
  userFile(name: string): string;
  showOpenDialog(options: OpenDialogOptions): Promise<OpenDialogReturnValue>;
}

const fail = (error: LibraryError): LibraryFailure => ({ ok: false, error });
const isFailure = (v: unknown): v is LibraryFailure => !!v && typeof v === 'object' && 'ok' in v && v.ok === false;

/** `target` is `root` or below it. Both are real paths. */
const isInside = (root: string, target: string): boolean => {
  const rel = path.relative(root, target);
  return rel === '' || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${path.sep}`));
};

/** Hidden entries (".git", ".DS_Store") are not part of the library. */
const isHidden = (name: string): boolean => name.startsWith('.');

/** Folders are sorted the same way everywhere: by name, numbers in order. */
const byName = (a: { name: string }, b: { name: string }): number => a.name.localeCompare(b.name, undefined, { numeric: true });

export function registerLibraryIpc(deps: Deps): void {
  const rootFile = deps.userFile(ROOT_FILE);
  const thumbDir = deps.userFile(THUMBNAIL_DIR);

  /** The root as saved, or null. */
  async function savedRoot(): Promise<string | null> {
    try {
      const data: unknown = JSON.parse(await fs.readFile(rootFile, 'utf8'));
      if (data && typeof data === 'object' && 'root' in data && typeof data.root === 'string' && path.isAbsolute(data.root)) return data.root;
    } catch {
      // No root yet, or a damaged file: the page asks for one.
    }
    return null;
  }

  /** The root's real path, or why there is none to use. */
  async function realRoot(): Promise<string | LibraryFailure> {
    const root = await savedRoot();
    if (!root) return fail('no-root');
    try {
      const real = await fs.realpath(root);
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

  /** Check a relative path from the page and find its real path inside the root. */
  async function resolve(rel: unknown): Promise<Resolved | LibraryFailure> {
    const norm = normalizeRelPath(rel);
    if (norm === null) return fail('invalid');
    const root = await realRoot();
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
  async function resolveImage(rel: unknown): Promise<(Resolved & { mimeType: LibraryMime; size: number; mtimeMs: number }) | LibraryFailure> {
    const r = await resolve(rel);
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

  /**
   * A folder's metadata. A missing file is empty metadata; a file that cannot be parsed, is too large, or is not a
   * regular file (a symlink could point outside the root) is an error.
   */
  async function readMeta(folderReal: string): Promise<{ meta: LibraryMeta; error: string | null }> {
    const file = path.join(folderReal, LIBRARY_META_FILE);
    let st;
    try {
      st = await fs.lstat(file);
    } catch {
      return { meta: emptyLibraryMeta(), error: null };
    }
    if (!st.isFile()) return { meta: emptyLibraryMeta(), error: `${LIBRARY_META_FILE} is not a regular file` };
    if (st.size > MAX_META_BYTES) return { meta: emptyLibraryMeta(), error: `${LIBRARY_META_FILE} is too large` };
    try {
      const parsed = parseLibraryMeta(await fs.readFile(file, 'utf8'));
      return parsed.ok ? { meta: parsed.meta, error: null } : { meta: emptyLibraryMeta(), error: parsed.error };
    } catch (err) {
      return { meta: emptyLibraryMeta(), error: err instanceof Error ? err.message : String(err) };
    }
  }

  /**
   * The subfolders and images directly in a folder. Symlinks and hidden entries are skipped, so nothing listed
   * leads outside the root.
   */
  async function readFolder(folderReal: string, folderRel: string): Promise<{ folders: LibraryFolder[]; images: LibraryImage[]; metaError: string | null }> {
    let entries: Dirent[];
    try {
      entries = await fs.readdir(folderReal, { withFileTypes: true });
    } catch {
      entries = [];
    }
    const { meta, error } = await readMeta(folderReal);
    const folders: LibraryFolder[] = [], images: LibraryImage[] = [];
    for (const e of entries) {
      if (isHidden(e.name) || e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        folders.push({ name: e.name, path: joinRelPath(folderRel, e.name) });
        continue;
      }
      const mimeType = e.isFile() ? libraryMime(e.name) : null;
      if (!mimeType) continue;
      let size = 0;
      try {
        size = (await fs.stat(path.join(folderReal, e.name))).size;
      } catch {
        continue;
      }
      images.push({ name: e.name, path: joinRelPath(folderRel, e.name), folder: folderRel, mimeType, size, ...itemMeta(meta, e.name) });
    }
    return { folders: folders.sort(byName), images: images.sort(byName), metaError: error };
  }

  ipcMain.handle('library-choose-root', async (): Promise<string | null> => {
    const res = await deps.showOpenDialog({ title: '素材フォルダを選ぶ', properties: ['openDirectory'] });
    const picked = res.canceled ? undefined : res.filePaths[0];
    if (!picked || !path.isAbsolute(picked)) return null;
    try {
      if (!(await fs.stat(picked)).isDirectory()) return null;
      await fs.mkdir(path.dirname(rootFile), { recursive: true });
      const tmp = `${rootFile}.tmp`;
      await fs.writeFile(tmp, JSON.stringify({ root: picked }));
      await fs.rename(tmp, rootFile);
    } catch {
      return null;
    }
    return picked;
  });

  ipcMain.handle('library-root', (): Promise<string | null> => savedRoot());

  ipcMain.handle('library-list', async (_e, rel: unknown): Promise<LibraryListing | LibraryFailure> => {
    const r = await resolve(rel);
    if (isFailure(r)) return r;
    try {
      if (!(await fs.stat(r.real)).isDirectory()) return fail('not-found');
    } catch {
      return fail('not-found');
    }
    return { ok: true, path: r.rel, ...(await readFolder(r.real, r.rel)) };
  });

  ipcMain.handle('library-search', async (_e, query: unknown, tag: unknown): Promise<LibrarySearchResult | LibraryFailure> => {
    if (typeof query !== 'string' || query.length > MAX_QUERY_LENGTH) return fail('invalid');
    if (tag !== undefined && tag !== null && typeof tag !== 'string') return fail('invalid');
    const root = await realRoot();
    if (isFailure(root)) return root;
    // Breadth first, so a deep corner cannot use up the image limit before the folders near the root.
    const all: LibraryImage[] = [], metaErrors: string[] = [];
    let truncated = false;
    let level: { real: string; rel: string }[] = [{ real: root, rel: '' }];
    for (let depth = 0; depth <= SEARCH_MAX_DEPTH && level.length && !truncated; depth++) {
      const next: { real: string; rel: string }[] = [];
      for (const dir of level) {
        const { folders, images, metaError } = await readFolder(dir.real, dir.rel);
        if (metaError) metaErrors.push(dir.rel);
        for (const img of images) {
          if (all.length >= SEARCH_MAX_IMAGES) {
            truncated = true;
            break;
          }
          all.push(img);
        }
        if (truncated) break;
        // readFolder skipped symlinks, so these are real folders below this one.
        for (const f of folders) next.push({ real: path.join(dir.real, f.name), rel: f.path });
      }
      level = next;
    }
    return { ok: true, images: filterLibraryImages(all, query, tag), tags: collectTags(all), truncated, metaErrors };
  });

  ipcMain.handle('library-thumbnail', async (_e, rel: unknown): Promise<LibraryThumbnail | LibraryFailure> => {
    const img = await resolveImage(rel);
    if (isFailure(img)) return img;
    const dataUrl = (mime: string, bytes: Buffer): string => `data:${mime};base64,${bytes.toString('base64')}`;
    // GIF, WebP and SVG are shown as they are.
    if (img.mimeType !== 'image/png' && img.mimeType !== 'image/jpeg') {
      try {
        return { ok: true, dataUrl: dataUrl(img.mimeType, await fs.readFile(img.real)), mimeType: img.mimeType, cached: false };
      } catch {
        return fail('not-found');
      }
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
    let image;
    try {
      image = nativeImage.createFromBuffer(await fs.readFile(img.real));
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
      await fs.rename(tmp, cacheFile);
    } catch {
      // The cache is best effort; the thumbnail is still shown.
    }
    return { ok: true, dataUrl: dataUrl(img.mimeType, bytes), mimeType: img.mimeType, cached: false };
  });

  ipcMain.handle('library-read', async (_e, rel: unknown): Promise<LibraryFile | LibraryFailure> => {
    const img = await resolveImage(rel);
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
  ipcMain.handle('library-save-meta', (_e, folder: unknown, name: unknown, input: unknown): Promise<{ ok: true } | LibraryFailure> => {
    const run = saving.then(() => saveMeta(folder, name, input));
    saving = run.catch(() => undefined);
    return run;
  });

  async function saveMeta(folder: unknown, name: unknown, input: unknown): Promise<{ ok: true } | LibraryFailure> {
    const meta = cleanItemInput(input);
    if (!meta || !isPlainFileName(name) || normalizeRelPath(folder) === null) return fail('invalid');
    const dir = await resolve(folder);
    if (isFailure(dir)) return dir;
    // The image must be in that folder, itself inside the root.
    const img = await resolveImage(joinRelPath(dir.rel, name));
    if (isFailure(img)) return img;
    if (path.dirname(img.real) !== dir.real) return fail('outside-root');
    const file = path.join(dir.real, LIBRARY_META_FILE);
    // Read again just before writing, so changes made meanwhile by others (an MCP server) are kept.
    const current = await readMeta(dir.real);
    if (current.error) return fail('broken-meta');
    const text = serializeLibraryMeta(updateLibraryItem(current.meta, name, meta));
    const tmp = path.join(dir.real, `.${LIBRARY_META_FILE}.${randomBytes(6).toString('hex')}.tmp`);
    try {
      await fs.writeFile(tmp, text, { flag: 'wx' });
      await fs.rename(tmp, file);
      return { ok: true };
    } catch {
      await fs.rm(tmp, { force: true }).catch(() => undefined);
      return fail('failed');
    }
  }
}
