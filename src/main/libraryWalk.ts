// The library's folders read from disk, without Electron: listing a folder, walking the whole root, and where
// the root is saved. Used by the main process (library.ts) and by the MCP server (src/mcp/).
import path from 'node:path';
import { readOrNone } from './readOrNone.ts';
import fs from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import { LIBRARY_META_FILE, emptyLibraryMeta, iconFolderPlaces, itemMeta, joinRelPath, libraryMime, mapWithLimit, parseLibraryMeta } from '../core/library.ts';
import type { LibraryImage, LibraryMeta, LibraryMime } from '../core/library.ts';
import type { LibraryFolder } from '../konai-api.ts';

/** Same limit as MAX_IMAGE_BYTES in src/core/images.ts. */
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
/** A metadata file larger than this is treated as broken rather than parsed. */
const MAX_META_BYTES = 5 * 1024 * 1024;
/** One folder: how many images and folders are listed, and how many entries (of any kind) are looked at, before it stops. */
const LIST_MAX_IMAGES = 5000;
const LIST_MAX_FOLDERS = 2000;
const LIST_MAX_ENTRIES = 50_000;
/** Files asked about (their size) at once. */
const STAT_CONCURRENCY = 16;
/** Search: how deep below the root, how many folders and how many images, before it stops. */
const SEARCH_MAX_DEPTH = 6;
const SEARCH_MAX_FOLDERS = 2000;
const SEARCH_MAX_IMAGES = 5000;
/** Where the root is saved, in the app's user data folder. */
export const ROOT_FILE = 'library.json';

/** `target` is `root` or below it. Both are real paths. */
export const isInside = (root: string, target: string): boolean => {
  const rel = path.relative(root, target);
  return rel === '' || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${path.sep}`));
};

/** Hidden entries (".git", ".DS_Store") are not part of the library. */
const isHidden = (name: string): boolean => name.startsWith('.');

/** Folders are sorted the same way everywhere: by name, numbers in order. */
export const byName = (a: { name: string }, b: { name: string }): number => a.name.localeCompare(b.name, undefined, { numeric: true });

/** The root as saved in `rootFile` (an absolute path), or null. `toChange`: the list made from it is to be written — one that is there and cannot be read is thrown, not taken for none. */
export async function savedLibraryRoot(rootFile: string, toChange = false): Promise<string | null> {
  let text: string | null = null;
  try {
    text = await readOrNone(rootFile);
  } catch (err) {
    if (toChange) throw err;
  }
  try {
    const data: unknown = JSON.parse(text ?? '{}');
    if (data && typeof data === 'object' && 'root' in data && typeof data.root === 'string' && path.isAbsolute(data.root)) return data.root;
  } catch {
    // No root yet, or a damaged file.
  }
  return null;
}

/**
 * A folder's metadata. A missing file is empty metadata; a file that cannot be parsed, is too large, or is not a
 * regular file (a symlink could point outside the root) is an error.
 */
export async function readMeta(folderReal: string): Promise<{ meta: LibraryMeta; error: string | null }> {
  const file = path.join(folderReal, LIBRARY_META_FILE);
  let st;
  try {
    st = await fs.lstat(file);
  } catch (err) {
    const gone = err instanceof Error && 'code' in err && err.code === 'ENOENT';
    return { meta: emptyLibraryMeta(), error: gone ? null : err instanceof Error ? err.message : String(err) };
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

export interface Folder {
  folders: LibraryFolder[];
  images: LibraryImage[];
  metaError: string | null;
  /** More images or folders than LIST_MAX_IMAGES / LIST_MAX_FOLDERS, or more entries than LIST_MAX_ENTRIES. */
  truncated: boolean;
}

/**
 * The subfolders and images directly in a folder, within the limits above. Symlinks and hidden entries are skipped,
 * so nothing listed leads outside the root. The folder is read as a stream, so a huge one is not read in full.
 */
export async function readFolder(folderReal: string, folderRel: string): Promise<Folder> {
  const folders: LibraryFolder[] = [], found: { name: string; mimeType: LibraryMime }[] = [];
  let truncated = false, seen = 0;
  try {
    for await (const e of await fs.opendir(folderReal)) {
      if (++seen > LIST_MAX_ENTRIES) {
        truncated = true;
        break;
      }
      if (isHidden(e.name) || e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (folders.length < LIST_MAX_FOLDERS) folders.push({ name: e.name, path: joinRelPath(folderRel, e.name) });
        else truncated = true;
      } else {
        const mimeType = e.isFile() ? libraryMime(e.name) : null;
        if (!mimeType) continue;
        if (found.length < LIST_MAX_IMAGES) found.push({ name: e.name, mimeType });
        else truncated = true;
      }
      // Both lists full and something more seen: nothing else would be listed.
      if (truncated && folders.length >= LIST_MAX_FOLDERS && found.length >= LIST_MAX_IMAGES) break;
    }
  } catch {
    // Unreadable: listed as empty.
  }
  const { meta, error } = await readMeta(folderReal);
  const sized = await mapWithLimit(found, STAT_CONCURRENCY, async (f): Promise<LibraryImage | null> => {
    try {
      const { size } = await fs.stat(path.join(folderReal, f.name));
      return { name: f.name, path: joinRelPath(folderRel, f.name), folder: folderRel, mimeType: f.mimeType, size, ...itemMeta(meta, f.name) };
    } catch {
      return null;
    }
  });
  const images = sized.filter((img): img is LibraryImage => img !== null);
  return { folders: folders.sort(byName), images: images.sort(byName), metaError: error, truncated };
}

export interface Walk {
  images: LibraryImage[];
  truncated: boolean;
  metaErrors: string[];
}

/**
 * Every image under the root, breadth first (so a deep corner cannot use up the limits before the folders near the
 * root), within SEARCH_MAX_DEPTH, SEARCH_MAX_FOLDERS and SEARCH_MAX_IMAGES. null as soon as `current` says the walk
 * is no longer wanted.
 */
export async function walkLibrary(root: string, current: () => boolean = () => true): Promise<Walk | null> {
  const images: LibraryImage[] = [], metaErrors: string[] = [];
  let truncated = false, visited = 0;
  let level: { real: string; rel: string }[] = [{ real: root, rel: '' }];
  for (let depth = 0; level.length && !truncated; depth++) {
    if (depth > SEARCH_MAX_DEPTH) {
      truncated = true;
      break;
    }
    const next: { real: string; rel: string }[] = [];
    for (const dir of level) {
      if (!current()) return null;
      if (visited >= SEARCH_MAX_FOLDERS) {
        truncated = true;
        break;
      }
      visited++;
      const folder = await readFolder(dir.real, dir.rel);
      if (folder.truncated) truncated = true;
      if (folder.metaError) metaErrors.push(dir.rel);
      const room = SEARCH_MAX_IMAGES - images.length;
      if (folder.images.length > room) truncated = true;
      images.push(...folder.images.slice(0, room));
      if (images.length >= SEARCH_MAX_IMAGES && truncated) break;
      // readFolder skipped symlinks, so these are real folders below this one.
      for (const f of folder.folders) next.push({ real: path.join(dir.real, f.name), rel: f.path });
    }
    level = next;
  }
  return current() ? { images, truncated, metaErrors } : null;
}

/** A library as listed: one of a folder's settings is marked (it is read, never changed from the app). */
export interface ListedLibrary { id: string; name: string; path: string; folder?: true }

/**
 * The libraries the settings file of a folder names (`entries`), each by its folder's real path: folders inside
 * that folder only — a path written absolute, one that leaves the folder (by .. or by a link), a file, and
 * what is not there are passed over, as the MCP server passes them over. An id listed twice is the first.
 */
export async function folderLibraries(settingsFile: string, entries: readonly { id: string; name: string; path: string }[]): Promise<ListedLibrary[]> {
  const out: ListedLibrary[] = [];
  let within: string;
  try {
    within = await fs.realpath(path.dirname(settingsFile));
  } catch {
    return out;
  }
  for (const l of entries) {
    if (path.isAbsolute(l.path) || out.some((o) => o.id === l.id)) continue;
    try {
      const root = await fs.realpath(path.resolve(within, l.path));
      if (root !== within && !isInside(within, root)) continue;
      if ((await fs.stat(root)).isDirectory()) out.push({ id: l.id, name: l.name, path: root });
    } catch {
      // Not there: passed over.
    }
  }
  return out;
}

/**
 * Of the lines of the icon folders (settings `mcp.iconFolders`), those that name nothing there is in `libraries` (in
 * their order): an agent finds no icon under them. Names are held against the disk letter by letter, as the ids are
 * (core/library.ts `inIconFolders`) — also where the system itself takes AWS for aws.
 */
export async function missingIconFolders(libraries: readonly { id: string; path: string }[], lines: readonly string[]): Promise<string[]> {
  const listed = new Map<string, Promise<Dirent[]>>();
  const list = (dir: string): Promise<Dirent[]> => {
    let entries = listed.get(dir);
    if (!entries) listed.set(dir, entries = fs.readdir(dir, { withFileTypes: true }).catch(() => []));
    return entries;
  };
  // (A library whose folder is not there is passed over by the MCP server: the next one is the first then.)
  const there: { id: string; path: string }[] = [];
  for (const l of libraries) if (await fs.stat(l.path).then((s) => s.isDirectory(), () => false)) there.push(l);
  const has = async (root: string, rel: string): Promise<boolean> => {
    const parts = rel ? rel.split('/') : [];
    let dir = root;
    for (const [i, part] of parts.entries()) {
      const entry = isHidden(part) ? undefined : (await list(dir)).find((e) => e.name === part);
      if (!entry?.isDirectory() && !(i === parts.length - 1 && entry?.isFile() && libraryMime(part))) return false;
      dir = path.join(dir, part);
    }
    return true;
  };
  const missing: string[] = [];
  for (const line of lines) {
    let found = false;
    for (const place of iconFolderPlaces(line, there[0]?.id ?? '')) {
      const library = there.find((l) => l.id === place.library);
      if (library && await has(library.path, place.path)) found = true;
    }
    if (!found) missing.push(line);
  }
  return missing;
}

/** The libraries there are: the folder's first (marked), then the user's; an id both have is the folder's. */
export function withFolderLibraries(folder: readonly ListedLibrary[], user: readonly ListedLibrary[]): ListedLibrary[] {
  return [...folder.map((l): ListedLibrary => ({ id: l.id, name: l.name, path: l.path, folder: true })), ...user.filter((u) => !folder.some((f) => f.id === u.id))];
}
