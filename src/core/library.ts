// The asset library's pure logic: the per-folder metadata file, relative paths, filtering. No DOM, no Node.
//
// Each folder may hold konai-library.json:
//   { "version": 1, "items": { "<file name>": { "description"?: string, "tags"?: string[], ...anything else } } }
// Unknown fields, at any level, are kept when an item is updated, so other tools (an MCP server) can add their own.
// Imports nothing: the main process type-checks this file without the DOM types that images.ts needs.

/** The image types the library shows: the same five as ImageMime in images.ts (a test keeps them equal). */
export type LibraryMime = 'image/png' | 'image/jpeg' | 'image/svg+xml' | 'image/gif' | 'image/webp';

export const LIBRARY_META_FILE = 'konai-library.json';
export const LIBRARY_META_VERSION = 1;
/** Limits on what the page may store for one item. */
export const MAX_DESCRIPTION_LENGTH = 5000;
export const MAX_TAGS = 200;
export const MAX_TAG_LENGTH = 100;
/** Limits on a relative path the page may ask for. */
const MAX_PATH_SEGMENTS = 64;
const MAX_PATH_LENGTH = 4096;

/** The parsed metadata file: an object whose `items`, when present, is an object. Everything else is kept as read. */
export type LibraryMeta = Readonly<Record<string, unknown>>;

/** What the page edits for one image. */
export interface LibraryItemMeta {
  description: string;
  tags: string[];
}

/** One image of the library, as the main process reports it. `path` and `folder` are relative to the root, with '/'. */
export interface LibraryImage {
  name: string;
  path: string;
  folder: string;
  mimeType: LibraryMime;
  size: number;
  description: string;
  tags: string[];
}

export type ParsedLibraryMeta = { ok: true; meta: LibraryMeta } | { ok: false; error: string };

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** An own field only: a file named "constructor" or "__proto__" must not find Object.prototype's. */
const own = (obj: Record<string, unknown>, key: string): unknown => (Object.hasOwn(obj, key) ? obj[key] : undefined);

export function emptyLibraryMeta(): LibraryMeta {
  return { version: LIBRARY_META_VERSION, items: {} };
}

/** Read a metadata file. Broken JSON, or a top level or `items` that is not an object, is an error. */
export function parseLibraryMeta(text: string): ParsedLibraryMeta {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  if (!isObject(data)) return { ok: false, error: 'the top level is not an object' };
  const items = own(data, 'items');
  if (items !== undefined && !isObject(items)) return { ok: false, error: '"items" is not an object' };
  return { ok: true, meta: data };
}

const itemsOf = (meta: LibraryMeta): Record<string, unknown> => {
  const items = own(meta, 'items');
  return isObject(items) ? items : {};
};

/** The description and tags stored for `name`; empty when missing or of the wrong type. */
export function itemMeta(meta: LibraryMeta, name: string): LibraryItemMeta {
  const item = own(itemsOf(meta), name);
  if (!isObject(item)) return { description: '', tags: [] };
  const description = own(item, 'description');
  const tags = own(item, 'tags');
  return {
    description: typeof description === 'string' ? description : '',
    tags: Array.isArray(tags) ? tags.filter((t): t is string => typeof t === 'string') : [],
  };
}

/** A copy of `meta` with one item's description and tags replaced; its other fields and all other items stay. Empty values are left out. */
export function updateLibraryItem(meta: LibraryMeta, name: string, input: LibraryItemMeta): LibraryMeta {
  const items = itemsOf(meta);
  const old = own(items, name);
  const kept = Object.entries(isObject(old) ? old : {}).filter(([k]) => k !== 'description' && k !== 'tags');
  const fields: [string, unknown][] = [...kept];
  if (input.description) fields.push(['description', input.description]);
  if (input.tags.length) fields.push(['tags', [...input.tags]]);
  // Built with fromEntries so a "__proto__" name becomes an own field, not the prototype.
  const nextItems = Object.fromEntries([...Object.entries(items).filter(([k]) => k !== name), [name, Object.fromEntries(fields)]]);
  const top = Object.entries(meta).filter(([k]) => k !== 'items' && k !== 'version');
  return Object.fromEntries([...top, ['version', own(meta, 'version') ?? LIBRARY_META_VERSION], ['items', nextItems]]);
}

const sortKeys = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (!isObject(v)) return v;
  return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
};

/** The file's text: keys sorted by name at every level, 2-space indent, ending with a newline. */
export function serializeLibraryMeta(meta: LibraryMeta): string {
  return `${JSON.stringify(sortKeys(meta), null, 2)}\n`;
}

/**
 * A path relative to the library root, with '/' or '\' between names, as '/'-joined names; '' is the root.
 * null for anything that could leave the root or is not a plain relative path: '..', '.', an absolute path,
 * a drive letter (any ':'), empty names ('a//b', 'a/'), NUL, or a non-string.
 */
export function normalizeRelPath(rel: unknown): string | null {
  if (typeof rel !== 'string' || rel.length > MAX_PATH_LENGTH) return null;
  if (rel === '') return '';
  const parts = rel.split(/[\\/]/);
  if (parts.length > MAX_PATH_SEGMENTS) return null;
  for (const p of parts) {
    if (p === '' || p === '.' || p === '..' || p.includes(':') || p.includes('\0')) return null;
  }
  return parts.join('/');
}

/** A single file name: no separators, not '.' or '..'. */
export function isPlainFileName(name: unknown): name is string {
  const norm = normalizeRelPath(name);
  return !!norm && !norm.includes('/') && norm === name;
}

export function joinRelPath(folder: string, name: string): string {
  return folder ? `${folder}/${name}` : name;
}

const MIME_BY_EXTENSION: Readonly<Record<string, LibraryMime>> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml', gif: 'image/gif', webp: 'image/webp',
};

/** The image type the library shows a file as, from its extension; null for anything else. */
export function libraryMime(name: string): LibraryMime | null {
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return null;
  const ext = name.slice(dot + 1).toLowerCase();
  return Object.hasOwn(MIME_BY_EXTENSION, ext) ? MIME_BY_EXTENSION[ext] : null;
}

/** The page's edit, checked: a description and tags (trimmed, blanks and repeats dropped); null when the shape or size is wrong. */
export function cleanItemInput(input: unknown): LibraryItemMeta | null {
  if (!isObject(input)) return null;
  const description = own(input, 'description') ?? '';
  const tags = own(input, 'tags') ?? [];
  if (typeof description !== 'string' || description.length > MAX_DESCRIPTION_LENGTH) return null;
  if (!Array.isArray(tags) || tags.length > MAX_TAGS) return null;
  const clean: string[] = [];
  for (const t of tags) {
    if (typeof t !== 'string' || t.length > MAX_TAG_LENGTH) return null;
    const s = t.trim();
    if (s && !clean.includes(s)) clean.push(s);
  }
  return { description: description.trim(), tags: clean };
}

/** Tags typed as text: split on ',' or '，', trimmed, blanks dropped. */
export function parseTagText(text: string): string[] {
  return text.split(/[,，]/).map((t) => t.trim()).filter(Boolean);
}

/**
 * Images whose name, description or a tag contains every word of `query` (ignoring case),
 * and, when `tag` is given, that carry exactly that tag.
 */
export function filterLibraryImages<T extends LibraryImage>(images: readonly T[], query: string, tag?: string | null): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return images.filter((img) => {
    if (tag && !img.tags.includes(tag)) return false;
    const fields = [img.name, img.description, ...img.tags].map((f) => f.toLowerCase());
    return words.every((w) => fields.some((f) => f.includes(w)));
  });
}

/** Every tag used, once each, sorted. */
export function collectTags(images: readonly LibraryImage[]): string[] {
  return [...new Set(images.flatMap((img) => img.tags))].sort();
}

/** Run `fn` on every item, at most `limit` at once; the results in the items' order. The first failure is passed on. */
export async function mapWithLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, worker));
  return out;
}

// ---- the drawer (src/editor/library.ts) ----

/** How many characters of thumbnail data URLs the drawer keeps (the main process keeps its own on disk). */
export const THUMBNAIL_CACHE_BUDGET = 64 * 1024 * 1024;

/** Thumbnails by path, as data URLs, kept within a budget of characters; the least recently used go first. */
export class ThumbnailCache {
  readonly #budget: number;
  /** In order of use: the least recent first. */
  readonly #map = new Map<string, string>();
  #chars = 0;

  constructor(budget: number) {
    this.#budget = budget;
  }

  /** The characters held. */
  get chars(): number {
    return this.#chars;
  }

  get(key: string): string | undefined {
    const value = this.#map.get(key);
    if (value === undefined) return undefined;
    this.#map.delete(key);
    this.#map.set(key, value);
    return value;
  }

  /** Keep `value`, dropping the least recently used until it fits. A value larger than the whole budget is not kept. */
  set(key: string, value: string): void {
    if (value.length > this.#budget) return;
    const old = this.#map.get(key);
    if (old !== undefined) {
      this.#map.delete(key);
      this.#chars -= old.length;
    }
    for (const [k, v] of this.#map) {
      if (this.#chars + value.length <= this.#budget) break;
      this.#map.delete(k);
      this.#chars -= v.length;
    }
    this.#map.set(key, value);
    this.#chars += value.length;
  }

  clear(): void {
    this.#map.clear();
    this.#chars = 0;
  }
}

/** The drawer's width in CSS pixels; it lies over the right edge of the canvas. */
export const LIBRARY_DRAWER_WIDTH = 340;
/** The cards' size range (the size slider) and the size before the user picks one. */
export const MIN_CARD_SIZE = 70;
export const MAX_CARD_SIZE = 200;
export const DEFAULT_CARD_SIZE = 96;

/** A card size from the preferences or the slider: rounded and kept in range; anything that is not a finite number gives the default. */
export function clampCardSize(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_CARD_SIZE;
  return Math.min(MAX_CARD_SIZE, Math.max(MIN_CARD_SIZE, Math.round(value)));
}

/** What the preferences keep for the drawer. */
export interface LibraryPrefs {
  libraryOpen: boolean;
  libraryCardSize: number;
}

/** The drawer's saved state from whatever the preferences file held. */
export function readLibraryPrefs(prefs: Readonly<Record<string, unknown>>): LibraryPrefs {
  return { libraryOpen: own(prefs, 'libraryOpen') === true, libraryCardSize: clampCardSize(own(prefs, 'libraryCardSize')) };
}

/** One step of the path shown over the cards: '' (name and path) is the root. */
export interface LibraryCrumb {
  name: string;
  path: string;
}

/** The root, then each folder down to `path`. A path that is not a plain relative one gives the root alone: nothing above it. */
export function libraryCrumbs(path: string): LibraryCrumb[] {
  const norm = normalizeRelPath(path);
  const crumbs: LibraryCrumb[] = [{ name: '', path: '' }];
  if (!norm) return crumbs;
  const parts = norm.split('/');
  parts.forEach((name, i) => crumbs.push({ name, path: parts.slice(0, i + 1).join('/') }));
  return crumbs;
}

/** The folder one up from `path`; the root stays the root. */
export function parentFolder(path: string): string {
  const crumbs = libraryCrumbs(path);
  return crumbs[Math.max(0, crumbs.length - 2)].path;
}

/** The part of the window the canvas shows: all of it, or the part left of the open drawer. */
export function canvasArea(window: { width: number; height: number }, drawerOpen: boolean): { width: number; height: number } {
  return { width: Math.max(0, window.width - (drawerOpen ? LIBRARY_DRAWER_WIDTH : 0)), height: window.height };
}

/** The last name of a folder path, with '/' or '\' between names. */
export function folderName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.at(-1) ?? path;
}

/** A card's tooltip: the file name, then its description and its tags when it has them. */
export function libraryTip(image: Pick<LibraryImage, 'name' | 'description' | 'tags'>): string {
  const lines = [image.name];
  if (image.description) lines.push(image.description);
  if (image.tags.length) lines.push(`タグ: ${image.tags.join(', ')}`);
  return lines.join('\n');
}

const ERROR_TEXT: Readonly<Record<string, string>> = {
  'no-root': '素材のフォルダが選ばれていません。「フォルダを変更…」で選んでください',
  invalid: '素材の場所が正しくありません',
  'outside-root': '素材のフォルダの外にあるファイルは開けません',
  'not-found': 'ファイルが見つかりません。「更新」で読み直してください',
  'too-large': '20MB を超える画像は取り込めません',
  'broken-meta': 'konai-library.json が壊れているため保存できません。ファイルを直してから保存してください',
  failed: '素材の読み書きに失敗しました',
};

/** What to tell the user when the library refused a request (the error codes of LibraryError), naming the file when given. */
export function libraryErrorText(error: string, name?: string): string {
  const text = Object.hasOwn(ERROR_TEXT, error) ? ERROR_TEXT[error] : ERROR_TEXT.failed;
  return name ? `${text}（${name}）` : text;
}
