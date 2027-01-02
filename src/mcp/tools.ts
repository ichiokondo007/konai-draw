// What the MCP server's tools do, apart from MCP itself: read a .konai file, change it through the operations
// entry point (core/ops.ts) and write it back; describe it; step back through what this server wrote; find
// icons in the konai-draw library. Node only (files), no Electron. See docs/superpowers/specs/2026-12-07-mcp-server-design.md.
import { replaceFile } from '../main/replaceFile.ts';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { loadMermaid } from '../core/mermaidEngine.ts';
import { mermaidCode, undrawnMermaid } from '../core/mermaidNotes.ts';
import { applyOps, describeScene, sceneNotes } from '../core/ops.ts';
import { capped, warningsLeft } from '../core/warnings.ts';
import type { OpsContext } from '../core/ops.ts';
import { DEFAULT_STYLE, bounds } from '../core/elements.ts';
import { DEFAULT_FONT } from '../core/fonts.ts';
import { tagTable, tagTexts, taggedElements } from '../core/idTags.ts';
import { computeFileId } from '../core/images.ts';
import { imagePixelSize } from '../core/imageHeader.ts';
import { collectTags, iconIdOf, inIconFolders, libraryMime, namedIcons, normalizeRelPath, rankIcons, splitIconId } from '../core/library.ts';
import type { LibraryImage } from '../core/library.ts';
import { DEFAULT_APP_STATE, parse, serialize } from '../core/scene.ts';
import { PROJECT_SETTINGS_FILE, SETTINGS_FILE, effectiveLibraries, layeredSettings, parseSettingsText, readSettings } from '../core/settings.ts';
import type { Settings } from '../core/settings.ts';
import { allThemes, themeNamed } from '../core/theme.ts';
import { MAX_LISTED_TEMPLATES, MAX_TEMPLATES, PROJECT_TEMPLATES_DIR, TEMPLATE_EXTENSION, USER_TEMPLATES_DIR, layeredTemplates, rankTemplates, readTemplate, templateListing, templateNamed, templateTags, templatesNear } from '../core/templates.ts';
import type { Template, TemplateSource } from '../core/templates.ts';
import { builtinTemplates } from '../core/builtinTemplates.ts';
import type { AppState, Box, DrawElement, FileEntry, Files } from '../core/types.ts';
import { MAX_IMAGE_BYTES, ROOT_FILE, isInside, savedLibraryRoot, walkLibrary } from '../main/libraryWalk.ts';
import { tableMeasure } from './measure.ts';
import { exportFile } from './render.ts';
import type { ExportInfo } from './render.ts';
import { exportPart, readExportOptions } from '../core/exportOptions.ts';
import { isExportOfOurs, readCarried } from '../core/pngMeta.ts';
import { isSvgOfOurs } from '../core/svgContext.ts';
import { changesBetween } from '../core/liveSync.ts';
import { noteAgentWrite, readLiveState } from '../main/liveState.ts';
import { unusableName } from './workDir.ts';

export type ToolResult = { ok: true; data: unknown } | { ok: false; error: string };

export interface Tools {
  describe(file: unknown): Promise<ToolResult>;
  applyOps(file: unknown, ops: unknown, expectedRevision?: unknown): Promise<ToolResult>;
  undo(file: unknown): Promise<ToolResult>;
  listIcons(query: unknown, tag?: unknown, library?: unknown): Promise<ToolResult>;
  /** The templates there are (the working folder's, then the user's): those that match, without their drawings. */
  listTemplates(query: unknown, tag?: unknown, kind?: unknown): Promise<ToolResult>;
  /**
   * The table that goes with a render with id tags: for each element drawn (of `region`, when given) its tag and
   * what to write for it in operations (see tagTable in core/idTags.ts); or why the file cannot be read.
   */
  idTable(file: unknown, region: Box | null): Promise<string | { error: string }>;
  /**
   * The settings as they stand now: the user's `settings.json` with the working folder's `konai-draw.settings.json`
   * over it (read at every call, so a change is taken at once), and what could not be read of them.
   */
  settings(): Promise<{ settings: Settings; problems: string[]; libraries: Library[] }>;
  /** Every template there is now (the working folder's, then the user's, then konai-draw's own), with its drawing. */
  templates(): Promise<Template[]>;
  /**
   * The drawing in `file` written as a picture at `to` (a .png inside the working folder; its folders are made),
   * for handing on: see core/exportOptions.ts for `options`. Only a picture konai-draw exported is written over;
   * one that carries its drawing loses it only when `options` says embed: false.
   */
  exportTo(file: unknown, to: unknown, options?: unknown): Promise<ToolResult>;
  /** A warning for each Mermaid diagram of the drawing (of `region`, when given) whose text cannot be drawn: its picture has a frame there. */
  undrawn(file: unknown, region: Box | null): Promise<string[]>;
  /** The checked absolute path of a .konai file (for render), or why it cannot be used. */
  filePath(file: unknown): Promise<string | { error: string }>;
}

/** An asset library the server may read: its id and name, and its folder's real path. */
export interface Library { id: string; name: string; root: string }
/** A picture of a library as the server lists it: with its library and its id. */
type Icon = LibraryImage & { id: string; lib: Library };
/** At most this many tags are listed with the icons. */
const MAX_LISTED_TAGS = 200;

/** How many changes per file undo can step back through. */
const MAX_UNDO = 50;
/** At most this many icons are listed for one search. */
const MAX_ICONS = 50;
/** An icon whose size cannot be read (SVG without one, GIF, WebP) is taken as this square. */
const UNKNOWN_ICON_SIZE = 64;
/** A template file larger than this is passed over. */
const MAX_TEMPLATE_BYTES = 20 * 1024 * 1024;

const fail = (error: string): ToolResult => ({ ok: false, error });

/** The drawing in a file: its elements, view and pictures, its text ('' when there is no file) and revision. */
interface Drawing {
  elements: DrawElement[];
  appState: AppState;
  files: Files;
  text: string;
  revision: string;
}

/** A short name for a file's exact content; '' for no file. */
export const revisionOf = (text: string): string => (text ? createHash('sha256').update(text).digest('hex').slice(0, 12) : '');

/** An SVG's size from its width and height, or its viewBox. */
function svgSize(text: string): { width: number; height: number } | null {
  const tag = /<svg\b[^>]*>/i.exec(text)?.[0];
  if (!tag) return null;
  const attr = (name: string) => Number.parseFloat(new RegExp(`\\s${name}\\s*=\\s*["']([\\d.]+)`, 'i').exec(tag)?.[1] ?? '');
  const w = attr('width'), h = attr('height');
  if (w > 0 && h > 0) return { width: w, height: h };
  const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(tag);
  return vb && Number(vb[1]) > 0 && Number(vb[2]) > 0 ? { width: Number(vb[1]), height: Number(vb[2]) } : null;
}

/** What draws a file's picture for an export (konai-draw itself, started headless; another in tests). */
export type ExportDrawer = (file: string, options: unknown) => Promise<{ png: Uint8Array; info: ExportInfo } | string>;

/**
 * `cwd`: the working folder. `noFolder`: there is none (the server was started where nothing is to be drawn
 * and was told no folder — see workDir.ts): why, said to whoever names a file. `platform`: the system whose
 * rules for file names hold (left out: this one).
 */
export function createTools(opts: { cwd: string; userDataDir: string | null; exportDrawer?: ExportDrawer; noFolder?: string; platform?: string }): Tools {
  const platform = opts.platform ?? process.platform;
  /** Per file: the texts before each change this server made (oldest first), and the text it wrote last. */
  const history = new Map<string, { before: string[]; wrote: string }>();

  async function filePath(file: unknown): Promise<string | { error: string }> {
    if (typeof file !== 'string' || !file) return { error: 'file must be the path of a .konai file' };
    if (path.extname(file).toLowerCase() !== '.konai') return { error: 'file must end in .konai' };
    if (opts.noFolder) return { error: opts.noFolder };
    const unusable = unusableName(path.basename(file), platform);
    if (unusable) return { error: `${path.basename(file)}: ${unusable}` };
    let cwd: string, parent: string;
    try {
      cwd = await fs.realpath(opts.cwd);
      parent = await fs.realpath(path.dirname(path.resolve(cwd, file)));
    } catch {
      return { error: `the folder of ${file} does not exist` };
    }
    const full = path.join(parent, path.basename(file));
    if (!isInside(cwd, full)) return { error: `${file} is outside the working folder ${cwd}` };
    try {
      const st = await fs.lstat(full);
      if (!st.isFile()) return { error: `${file} is not a regular file` };
    } catch {
      // Not there yet: it will be made.
    }
    return full;
  }

  /**
   * Where an export may be written: a .png inside the working folder (its folders need not be there yet), on
   * no link and no folder; a file already there must be a picture konai-draw exported. The absolute path and
   * whether a file is replaced, or why not.
   */
  async function exportPath(to: unknown): Promise<{ full: string; replaced: boolean; carries: boolean } | { error: string }> {
    if (typeof to !== 'string' || !to.trim()) return { error: 'path must be where to write the picture: a .png or .svg inside the working folder, e.g. "docs/images/architecture.png"' };
    const ext = path.extname(to).toLowerCase();
    if (ext !== '.png' && ext !== '.svg') return { error: `path must end in .png or .svg (the formats there are)${ext === '.konai' ? ': the drawing itself is the .konai file' : ''}` };
    if (opts.noFolder) return { error: opts.noFolder };
    const unusable = unusableName(path.basename(to), platform);
    if (unusable) return { error: `${path.basename(to)}: ${unusable}` };
    let cwd: string;
    try {
      cwd = await fs.realpath(opts.cwd);
    } catch {
      return { error: 'the working folder does not exist' };
    }
    const full = path.resolve(cwd, to);
    const outside = { error: `${to} is outside the working folder: write a path inside it, e.g. "${path.basename(to)}" or "docs/${path.basename(to)}"` };
    if (!isInside(cwd, full)) return outside;
    // The nearest folder above it that is there, by its real path: a link out of the working folder is refused.
    let dir = path.dirname(full);
    for (;;) {
      try {
        const real = await fs.realpath(dir);
        if (real !== cwd && !isInside(cwd, real)) return outside;
        if (!(await fs.stat(real)).isDirectory()) return { error: `${path.relative(cwd, dir)} is a file, not a folder` };
        break;
      } catch {
        const up = path.dirname(dir);
        if (up === dir) return outside;
        dir = up;
      }
    }
    try {
      const st = await fs.lstat(full);
      if (!st.isFile()) return { error: `${to} is not a regular file` };
      const there = await fs.readFile(full);
      const ours = ext === '.svg' ? isSvgOfOurs(there.subarray(0, 2000).toString('utf8')) : isExportOfOurs(new Uint8Array(there));
      if (!ours) {
        // Another name beside it that is free.
        const stem = path.join(path.dirname(to), path.basename(to, path.extname(to)));
        let other = `${stem}-diagram${ext}`;
        for (let n = 2; n < 100; n++) {
          try { await fs.lstat(path.resolve(cwd, other)); other = `${stem}-diagram-${n}${ext}`; } catch { break; }
        }
        return { error: `${to} is there already and konai-draw did not export it (only its own exports are written over): choose another name, e.g. "${other.split(path.sep).join('/')}"` };
      }
      return { full, replaced: true, carries: ext === '.png' && readCarried(new Uint8Array(there)) !== null };
    } catch (err) {
      // Only a file that is not there is free to write: one that cannot be read may be anybody's, or carry a drawing.
      if (err instanceof Error && 'code' in err && err.code === 'ENOENT') return { full, replaced: false, carries: false };
      return { error: `${to} could not be read, so it is not known whether it may be written over (${err instanceof Error ? err.message : String(err)}). Nothing was written: choose another path` };
    }
  }

  async function read(full: string): Promise<Drawing | { error: string }> {
    let text = '';
    try {
      text = await fs.readFile(full, 'utf8');
    } catch {
      return { elements: [], appState: { ...DEFAULT_APP_STATE }, files: {}, text: '', revision: '' };
    }
    const r = parse(text);
    if (!r.ok) return { error: `${path.basename(full)} is not a konai-draw drawing: ${r.error}` };
    return { elements: r.elements, appState: r.appState, files: r.files, text, revision: revisionOf(text) };
  }

  /** Write by a temporary file and a rename, so a reader never sees half a file. */
  async function write(full: string, text: string | Uint8Array): Promise<void> {
    const tmp = path.join(path.dirname(full), `.${path.basename(full)}.${randomBytes(6).toString('hex')}.tmp`);
    try {
      await fs.writeFile(tmp, text);
      await replaceFile(tmp, full);
    } catch (err) {
      await fs.rm(tmp, { force: true });
      throw err;
    }
  }

  async function settings(): Promise<{ settings: Settings; problems: string[]; libraries: Library[] }> {
    const problems: string[] = [];
    const one = async (file: string | null): Promise<Settings | null> => {
      if (!file) return null;
      let text: string;
      try {
        text = await fs.readFile(file, 'utf8');
      } catch {
        return null;
      }
      const r = parseSettingsText(text);
      if (!r.ok) {
        problems.push(`${file} is passed over: ${r.error}`);
        return null;
      }
      return readSettings(r.raw);
    };
    const user = await one(opts.userDataDir ? path.join(opts.userDataDir, SETTINGS_FILE) : null);
    const project = await one(path.join(opts.cwd, PROJECT_SETTINGS_FILE));
    const layered = layeredSettings(user, project);
    // The libraries, each by its folder's real path: the working folder's own (a path inside that folder only),
    // then the user's — or, with none listed, the one folder kept from before there were several.
    const libraries: Library[] = [];
    const add = async (id: string, name: string, folder: string, within: string | null) => {
      if (libraries.some((l) => l.id === id)) return;
      try {
        const root = await fs.realpath(folder);
        if (within !== null && !isInside(await fs.realpath(within), root)) {
          problems.push(`library ${id} is passed over: ${folder} is outside the working folder`);
          return;
        }
        if ((await fs.stat(root)).isDirectory()) libraries.push({ id, name, root });
      } catch {
        // Not there (yet): passed over.
      }
    };
    for (const l of project?.libraries ?? []) {
      if (path.isAbsolute(l.path)) problems.push(`library ${l.id} is passed over: ${l.path} is outside the working folder (a folder's settings name folders inside it)`);
      else await add(l.id, l.name, path.resolve(opts.cwd, l.path), opts.cwd);
    }
    const legacy = opts.userDataDir ? await savedLibraryRoot(path.join(opts.userDataDir, ROOT_FILE)) : null;
    for (const l of effectiveLibraries(user?.libraries ?? [], legacy)) if (path.isAbsolute(l.path)) await add(l.id, l.name, l.path, null);
    return { settings: layered, problems, libraries };
  }

  /** The templates of one folder, by name; a file that is no drawing is passed over. */
  async function templatesIn(dir: string | null, source: TemplateSource): Promise<Template[]> {
    if (!dir) return [];
    let names: string[];
    try {
      names = (await fs.readdir(dir)).filter((n) => path.extname(n).toLowerCase() === `.${TEMPLATE_EXTENSION}` && !n.startsWith('.')).sort((a, b) => a.localeCompare(b));
    } catch {
      return [];
    }
    const out: Template[] = [];
    for (const name of names.slice(0, MAX_TEMPLATES)) {
      try {
        const full = path.join(dir, name);
        const st = await fs.stat(full);
        if (!st.isFile() || st.size > MAX_TEMPLATE_BYTES) continue;
        const t = readTemplate(await fs.readFile(full, 'utf8'), path.basename(name, path.extname(name)), source);
        if (t) out.push(t);
      } catch {
        // Unreadable: passed over.
      }
    }
    return out;
  }
  /** Every template: the working folder's (konai-draw.templates), then the user's, then konai-draw's own; of two with one id the first. Read at every call. */
  async function templates(): Promise<Template[]> {
    return layeredTemplates(await templatesIn(path.join(opts.cwd, PROJECT_TEMPLATES_DIR), 'project'), await templatesIn(opts.userDataDir ? path.join(opts.userDataDir, USER_TEMPLATES_DIR) : null, 'user'), builtinTemplates());
  }
  const names = (list: readonly Template[]): string => list.map((t) => (t.name === t.id ? t.id : `${t.id} (${t.name})`)).join(', ');

  /** Per file: the revision at which a person's changes were last said to the agent (by describe, or by a change held back). */
  const shown = new Map<string, string>();
  /** At most this many names of a kind are said of what a person changed; the rest are counted. */
  const MAX_CHANGED = 8;
  /**
   * What a person (the app, anything but this server) changed in the file since this server last wrote it: the
   * elements added, changed and taken away, by their keys (else ids). Null when this server has not written the
   * file, or nothing changed since.
   */
  function userChangesOf(full: string, d: Drawing): { added: string[]; changed: string[]; removed: string[]; more?: number } | null {
    const h = history.get(full);
    if (!h || h.wrote === d.text) return null;
    const was = parse(h.wrote);
    if (!was.ok) return null;
    const c = changesBetween(was.elements, d.elements);
    const more = Math.max(0, c.added.length - MAX_CHANGED) + Math.max(0, c.changed.length - MAX_CHANGED) + Math.max(0, c.removed.length - MAX_CHANGED);
    if (!c.added.length && !c.changed.length && !c.removed.length) return null;
    return { added: c.added.slice(0, MAX_CHANGED), changed: c.changed.slice(0, MAX_CHANGED), removed: c.removed.slice(0, MAX_CHANGED), ...(more ? { more } : {}) };
  }

  /**
   * Mermaid read, when these elements or operations hold a text of it (applyOps and the warnings draw it at once,
   * without waiting). Why it could not be read, or null.
   */
  async function readyMermaid(elements: readonly DrawElement[], ops: unknown = []): Promise<string | null> {
    const given = (Array.isArray(ops) ? ops as unknown[] : []).flatMap((op) => (op && typeof op === 'object' && 'op' in op && op.op === 'mermaid' && 'text' in op && typeof op.text === 'string' ? [mermaidCode(op.text)] : []));
    const texts = [...elements.flatMap((el) => (el.type === 'mermaid' ? [el.code] : [])), ...given];
    if (!texts.length) return null;
    try {
      await loadMermaid(texts);
      return null;
    } catch (err) {
      return given.length ? `mermaid: Mermaid could not be read: ${err instanceof Error ? err.message : String(err)}` : null;
    }
  }

  const NO_LIBRARY = 'the konai-draw library is not set up: choose its folder in konai-draw (素材 → フォルダ)';

  /** Every picture of the libraries, in their order, each with its id; only what the settings let an agent take. */
  async function allIcons(libraries: readonly Library[], folders: readonly string[]): Promise<Icon[]> {
    const first = libraries[0]?.id ?? '';
    const out: Icon[] = [];
    for (const lib of libraries) {
      const w = await walkLibrary(lib.root);
      for (const image of w?.images ?? []) {
        const id = iconIdOf(lib.id, image.path, first);
        if (inIconFolders(id, folders, first)) out.push({ ...image, id, lib });
      }
    }
    return out;
  }

  /** One icon's picture, read and checked: inside its library, a library picture type, within the size limit. */
  async function loadIcon(root: string, rel: string, id: string): Promise<{ fileId: string; entry: FileEntry; width: number; height: number } | string> {
    let real: string;
    try {
      real = await fs.realpath(path.join(root, ...rel.split('/')));
    } catch {
      return `no icon ${id}`;
    }
    const mimeType = libraryMime(path.basename(real));
    if (!isInside(root, real) || !mimeType || libraryMime(path.basename(rel)) !== mimeType) return `no icon ${id}`;
    const st = await fs.stat(real);
    if (!st.isFile()) return `no icon ${id}`;
    if (st.size > MAX_IMAGE_BYTES) return `${id} is larger than ${MAX_IMAGE_BYTES / 1024 / 1024} MB`;
    const bytes = new Uint8Array(await fs.readFile(real));
    const size = mimeType === 'image/svg+xml' ? svgSize(new TextDecoder().decode(bytes)) : imagePixelSize(bytes);
    return {
      fileId: await computeFileId(bytes),
      entry: { mimeType, dataURL: `data:${mimeType};base64,${Buffer.from(bytes).toString('base64')}` },
      width: size?.width ?? UNKNOWN_ICON_SIZE,
      height: size?.height ?? UNKNOWN_ICON_SIZE,
    };
  }

  /**
   * The icons the operations name, loaded before they run (the entry point asks for them one by one, at once).
   * An icon is named by its id (`path`, or `library:path`), or by a word that is a picture's tag or name; `named`
   * says which id each such word was taken for.
   */
  async function iconsFor(ops: unknown, known: readonly Template[] = []): Promise<{ icons: Map<string, Awaited<ReturnType<typeof loadIcon>>>; named: Record<string, string> } | { error: string }> {
    const ids = new Set<string>();
    if (Array.isArray(ops)) {
      const list: readonly unknown[] = ops;
      for (const op of list) {
        if (!op || typeof op !== 'object') continue;
        // A diagram's nodes name icons too.
        if ('nodes' in op && Array.isArray(op.nodes)) {
          const nodes: readonly unknown[] = op.nodes;
          for (const node of nodes) if (node && typeof node === 'object' && 'icon' in node && typeof node.icon === 'string') ids.add(node.icon);
        }
        // An update that changes a picture: its icon in set (or beside op, when there is no set).
        if ('op' in op && op.op === 'update') {
          const set: unknown = 'set' in op && op.set !== undefined ? op.set : op;
          if (set && typeof set === 'object' && 'icon' in set && typeof set.icon === 'string') ids.add(set.icon);
        }
        // A template's picture slots: what fill writes for them.
        if ('op' in op && op.op === 'template' && 'fill' in op && op.fill && typeof op.fill === 'object') {
          const slots = templateNamed(known, 'id' in op ? op.id : undefined)?.slots ?? [];
          for (const [k, v] of Object.entries(op.fill)) if (typeof v === 'string' && slots.some((sl) => sl.key === k && sl.what === 'icon')) ids.add(v);
        }
        if (!('element' in op)) continue;
        const el = op.element;
        if (el && typeof el === 'object' && 'icon' in el && typeof el.icon === 'string') ids.add(el.icon);
      }
    }
    const icons = new Map<string, Awaited<ReturnType<typeof loadIcon>>>(), named: Record<string, string> = {};
    if (!ids.size) return { icons, named };
    const s = await settings();
    if (!s.libraries.length) return { error: NO_LIBRARY };
    const first = s.libraries[0].id, folders = s.settings.mcp.iconFolders;
    let all: Icon[] | null = null;
    for (const id of ids) {
      const at = splitIconId(id, s.libraries.map((l) => l.id));
      const lib = at ? s.libraries.find((l) => l.id === at.library) : undefined;
      const rel = at ? normalizeRelPath(at.path) : null;
      if (lib && rel && libraryMime(rel)) {
        if (!inIconFolders(iconIdOf(lib.id, rel, first), folders, first)) {
          icons.set(id, `${id} is outside the folders this setup lets an agent take icons from (${folders.join(', ')})`);
          continue;
        }
        const loaded = await loadIcon(lib.root, rel, id);
        if (typeof loaded !== 'string' || !loaded.startsWith('no icon')) {
          icons.set(id, loaded);
          continue;
        }
      }
      // Not an id of a picture there is: a word that is a picture's tag or its name.
      all ??= await allIcons(s.libraries, folders);
      const hits = namedIcons(all, id);
      if (hits.length !== 1) {
        // No picture is called that, or several are and none of them alone is starred: the word does not say which.
        icons.set(id, hits.length ? `icon ${id} names ${hits.length} pictures (${hits.slice(0, 8).map((h) => h.id).join(', ')}): write the id of the one you mean` : `no icon ${id}: list_icons finds icons and gives their ids`);
        continue;
      }
      const hit = hits[0];
      named[id] = hit.id;
      icons.set(id, await loadIcon(hit.lib.root, hit.path, hit.id));
    }
    return { icons, named };
  }

  return {
    filePath,
    settings,
    templates,

    async describe(file) {
      const full = await filePath(file);
      if (typeof full !== 'string') return fail(full.error);
      const d = await read(full);
      if ('error' in d) return fail(d.error);
      await readyMermaid(d.elements);
      const boxes = d.elements.map((el): Box => bounds(el));
      const box = boxes.length ? {
        x: Math.min(...boxes.map((b) => b.x)), y: Math.min(...boxes.map((b) => b.y)),
        width: Math.max(...boxes.map((b) => b.x + b.width)) - Math.min(...boxes.map((b) => b.x)),
        height: Math.max(...boxes.map((b) => b.y + b.height)) - Math.min(...boxes.map((b) => b.y)),
      } : null;
      const scene = describeScene(d.elements, 0);
      // What looks wrong in the drawing as it stands (see core/warnings.ts): said when there is something to say.
      const said = sceneNotes(d.elements, tableMeasure, d.appState.viewBackgroundColor);
      const warnings = capped(said.warnings), hints = capped(said.hints);
      // Live sync: whether a person has the drawing open in konai-draw (they then see every change at once), what
      // they have selected there, and what they changed since this server last wrote.
      const live = await readLiveState(opts.userDataDir, full, Date.now());
      const userChanges = userChangesOf(full, d);
      if (userChanges) shown.set(full, d.revision);
      const liveSaid = { ...(live ? { open: true, ...(live.selected.length ? { selected: live.selected } : {}) } : {}), ...(userChanges ? { userChanges } : {}) };
      return { ok: true, data: { revision: d.revision, ...(d.appState.theme ? { theme: d.appState.theme } : {}), ...(d.appState.viewBackgroundColor.toLowerCase() !== '#ffffff' ? { paper: d.appState.viewBackgroundColor } : {}),
        // The kinds the drawing was made with: each is changed by giving its operation again (with its key).
        ...(d.appState.kinds?.length ? { kinds: d.appState.kinds.map((k) => ({ key: k.key, kind: k.kind })) } : {}), ...liveSaid, bounds: box, elements: scene.elements, ...(warnings.length ? { warnings } : {}), ...(hints.length ? { hints } : {}) } };
    },

    async applyOps(file, ops, expectedRevision) {
      const full = await filePath(file);
      if (typeof full !== 'string') return fail(full.error);
      const d = await read(full);
      if ('error' in d) return fail(d.error);
      if (expectedRevision !== undefined && expectedRevision !== d.revision) {
        return fail(`the drawing changed since revision ${String(expectedRevision)} (it is now ${d.revision || 'empty'}): describe it again`);
      }
      // The templates, read when an operation names one — or when the drawing is empty (to say that there are some).
      const wantsTemplate = Array.isArray(ops) && ops.some((op: unknown) => !!op && typeof op === 'object' && 'op' in op && op.op === 'template');
      const known = wantsTemplate || !d.elements.length ? await templates() : [];
      const loaded = await iconsFor(ops, known);
      if ('error' in loaded) return fail(loaded.error);
      // What a person changed since this server last wrote. A change written without having seen theirs is held
      // back once — nothing applied, their changes said — so that an agent looks before it writes over a person's
      // work; given again (or with the drawing's revision, which says it was looked at), it is applied.
      const userChanged = userChangesOf(full, d);
      const list = (name: string, keys: readonly string[]) => (keys.length ? `${name}: ${keys.join(', ')}` : '');
      const theirs = userChanged ? `${[list('added', userChanged.added), list('changed', userChanged.changed), list('removed', userChanged.removed)].filter(Boolean).join('; ')}${userChanged.more ? ` (and ${userChanged.more} more)` : ''}` : '';
      if (userChanged && expectedRevision !== d.revision && shown.get(full) !== d.revision) {
        shown.set(full, d.revision);
        return fail(`the user changed the drawing since your last change — ${theirs}. Nothing was applied: keep their changes (describe shows the drawing as it is now; in a diagram, layout:"keep" leaves what they placed where it is), then give your operations again`);
      }
      const unread = await readyMermaid(d.elements, ops);
      if (unread) return fail(unread);
      const icons = loaded.icons;
      const set = (await settings()).settings;
      const themes = allThemes(set.themes);
      // The drawing's theme: the one kept with it; a drawing with nothing in it yet takes the settings' default.
      const usual = d.elements.length || d.appState.theme ? null : themeNamed(themes, set.defaults.theme);
      const drawingTheme = d.appState.theme ?? usual?.id ?? null;
      const paper = usual?.background ?? d.appState.viewBackgroundColor;
      const ctx: OpsContext = {
        measure: tableMeasure, now: Date.now(), style: { ...DEFAULT_STYLE }, font: DEFAULT_FONT,
        image: (icon) => icons.get(icon) ?? `no icon ${icon}`,
        direction: d.appState.diagramDirection ?? set.defaults.direction,
        background: paper,
        themes,
        theme: drawingTheme,
        kinds: d.appState.kinds ?? [],
        template: (id) => templateNamed(known, id) ?? (known.length
          ? `no template ${id}: ${templatesNear(known, id).length ? `near it: ${names(templatesNear(known, id))}` : `there are ${names(known.slice(0, 8))}`} (list_templates shows them all)`
          : `no template ${id}: there are no templates here (${PROJECT_TEMPLATES_DIR}/ in the working folder holds them)`),
      };
      const r = applyOps(d.elements, ops, ctx);
      if (!r.ok) return fail(r.index >= 0 ? `operation ${r.index}: ${r.error}` : r.error);
      // Kept in the file: a diagram's direction, for the next diagram that names none; the theme (named by an
      // operation, or the default a new drawing took) and its paper colour.
      const theme = r.theme ?? drawingTheme;
      const appState: AppState = {
        ...d.appState,
        viewBackgroundColor: r.paper ?? paper,
        ...(r.direction ? { diagramDirection: r.direction } : {}),
        ...(theme ? { theme } : {}),
        // The kinds it holds (a sequence diagram, an ER diagram…), for giving one again.
        ...(r.kinds ? { kinds: r.kinds } : {}),
      };
      const text = serialize(r.elements, appState, { ...d.files, ...r.files });
      try {
        await write(full, text);
      } catch (err) {
        return fail(`could not write ${path.basename(full)}: ${err instanceof Error ? err.message : String(err)}`);
      }
      const h = history.get(full);
      history.set(full, { before: [...(h && h.wrote === d.text ? h.before : []), d.text].slice(-MAX_UNDO), wrote: text });
      await noteAgentWrite(opts.userDataDir, full, revisionOf(text));
      const userNote = userChanged ? [`the user changed the drawing since your last change — ${theirs} (their changes are kept unless your operations wrote over them)`] : [];
      // Warnings that stand elsewhere in the drawing (not of what this call made or changed): their number, so the
      // agent does not take an empty list for a clean drawing. describe lists them.
      const otherWarnings = warningsLeft(sceneNotes(r.elements, tableMeasure, appState.viewBackgroundColor).warnings, r.warnings);
      // A drawing begun from nothing where there are templates: said once, so the next one may start from one.
      // (Of the templates people put there: konai-draw's own are not pressed on anyone.)
      const own = known.filter((t) => t.source !== 'builtin');
      const hints = !d.elements.length && !wantsTemplate && own.length ? [...r.hints, `templates: this setup has ${own.length} (${names(own.slice(0, 6))}${own.length > 6 ? '…' : ''}): when one fits, {"op":"template","id":…,"fill":{…}} starts from it (list_templates shows their slots)`] : r.hints;
      return { ok: true, data: { revision: revisionOf(text), ...(r.theme ? { theme: r.theme } : {}), ...(r.paper ? { paper: r.paper } : {}), ids: r.ids, refs: r.refs, warnings: r.warnings, ...(otherWarnings ? { otherWarnings } : {}), ...(hints.length ? { hints } : {}), ...(Object.keys(loaded.named).length ? { icons: loaded.named } : {}), ...(userNote.length ? { notes: userNote } : {}) } };
    },

    async exportTo(file, to, options) {
      const full = await filePath(file);
      if (typeof full !== 'string') return fail(full.error);
      const d = await read(full);
      if ('error' in d) return fail(d.error);
      if (!d.elements.length) return fail(`${String(file)} has nothing in it yet: draw it first (apply_ops), then export`);
      let target = await exportPath(to);
      if ('error' in target) return fail(target.error);
      // The path's ending says what is written.
      const svg = target.full.toLowerCase().endsWith('.svg');
      const checked = readExportOptions({ ...(options && typeof options === 'object' ? options : {}), format: svg ? 'svg' : 'png' });
      if (typeof checked === 'string') return fail(checked);
      // The picture there holds a drawing that can be changed, and this one would not: not without a word for it.
      const blurred = d.elements.some((el) => el.type === 'blur');
      const unsaid = !options || typeof options !== 'object' || !('embed' in options) || options.embed === undefined;
      const losing = (carries: boolean, hidden: boolean): string | null => (!carries || !(unsaid || (checked.embed && hidden)) ? null
        : `${String(to)} is there already and carries its editable drawing, which would be lost. Nothing was written: `
          + (hidden
            ? 'this drawing has a blur, so its picture cannot carry it (what the blur hides would go with it). Ask the user, then give embed:false to write the picture alone over it, or another path'
            : 'give embed:true to write a picture that carries the drawing as it is now; or, when the user is content to lose it, embed:false for the picture alone; or another path'));
      const lost = losing(target.carries, blurred);
      if (lost) return fail(lost);
      const made = await (opts.exportDrawer ?? exportFile)(full, checked);
      if (typeof made === 'string') return fail(made);
      await readyMermaid(d.elements);
      // Drawing takes seconds: what is there now is looked at again (and a blur may have come into the drawing).
      target = await exportPath(to);
      if ('error' in target) return fail(target.error);
      const lostNow = losing(target.carries, made.info.notCarried === 'blur');
      if (lostNow) return fail(lostNow);
      try {
        await fs.mkdir(path.dirname(target.full), { recursive: true });
        await write(target.full, made.png);
      } catch (err) {
        return fail(`could not write ${String(to)}: ${err instanceof Error ? err.message : String(err)}`);
      }
      const i = made.info;
      const left = sceneNotes(d.elements, tableMeasure, d.appState.viewBackgroundColor).warnings.length;
      const notes = [
        ...(svg ? ['an SVG has no scale (it is sharp at any size); its words are drawn in the fonts of where it is shown, held to their widths'] : []),
        ...(i.lowered ? [`drawn at scale ${i.scale}, not ${checked.scale}: a picture's long side is at most 8000 px`] : []),
        ...(target.carries && !i.carried ? ['the editable drawing that the picture before carried is gone: tell the user'] : []),
        ...(target.carries && i.carried && checked.only ? ['the picture before carried an editable drawing; this one carries only the part exported (only): tell the user'] : []),
        ...(svg && checked.embed ? ['an SVG does not carry its drawing: for a picture konai-draw can open and change, export a .png with embed:true'] : []),
        ...(i.notCarried === 'blur' ? ['the picture does not carry its drawing: the drawing has a blur, and what it hides would go with it'] : []),
        ...(left ? [`the drawing still has ${left} warning${left === 1 ? '' : 's'} (describe lists them)`] : []),
      ];
      const part = checked.only ? exportPart(d.elements, checked.only) : d.elements;
      const undrawn = undrawnMermaid(typeof part === 'string' ? d.elements : part);
      return { ok: true, data: {
        path: path.relative(await fs.realpath(opts.cwd), target.full).split(path.sep).join('/'), format: svg ? 'svg' : 'png', width: i.width, height: i.height, bytes: i.bytes, ...(svg ? {} : { scale: i.scale }),
        ...(target.replaced ? { replaced: true } : {}), ...(svg ? {} : { carriesDrawing: i.carried }), ...(undrawn.length ? { warnings: undrawn } : {}), ...(notes.length ? { notes } : {}),
      } };
    },

    async undrawn(file, region) {
      const full = await filePath(file);
      const d = typeof full === 'string' ? await read(full) : full;
      if ('error' in d) return [];
      await readyMermaid(d.elements);
      return undrawnMermaid(taggedElements(d.elements, region));
    },

    async idTable(file, region) {
      const full = await filePath(file);
      if (typeof full !== 'string') return full;
      const d = await read(full);
      if ('error' in d) return d;
      // The tags' texts are worked out over the whole drawing, as the picture's are; the rows are what it shows.
      return tagTable(taggedElements(d.elements, region), tagTexts(d.elements));
    },

    async undo(file) {
      const full = await filePath(file);
      if (typeof full !== 'string') return fail(full.error);
      const h = history.get(full);
      if (!h || !h.before.length) return fail('nothing to undo: this server has not changed this file (since it started)');
      const d = await read(full);
      if ('error' in d) return fail(d.error);
      if (d.text !== h.wrote) return fail('the drawing changed after this server last wrote it; undo is not possible');
      const before = h.before[h.before.length - 1];
      // A file this server made goes back to an empty drawing (files are never deleted).
      const text = before || serialize([], DEFAULT_APP_STATE);
      try {
        await write(full, text);
      } catch (err) {
        return fail(`could not write ${path.basename(full)}: ${err instanceof Error ? err.message : String(err)}`);
      }
      history.set(full, { before: h.before.slice(0, -1), wrote: text });
      await noteAgentWrite(opts.userDataDir, full, revisionOf(text));
      return { ok: true, data: { revision: revisionOf(text) } };
    },

    async listTemplates(query, tag, kind) {
      const all = await templates();
      const asked = typeof query === 'string' ? query : '', tagged = typeof tag === 'string' && tag ? tag : null, ofKind = typeof kind === 'string' && kind ? kind : null;
      const found = rankTemplates(all, asked, tagged, ofKind);
      return {
        ok: true,
        data: {
          templates: found.slice(0, MAX_LISTED_TEMPLATES).map(templateListing),
          more: found.length > MAX_LISTED_TEMPLATES,
          ...(!asked.trim() && !tagged && !ofKind ? { tags: templateTags(all) } : {}),
          ...(!found.length ? { note: `nothing matches; there are ${names(all.slice(0, 8))}` } : {}),
        },
      };
    },

    async listIcons(query, tag, library) {
      const s = await settings();
      if (!s.libraries.length) return fail(NO_LIBRARY);
      // One library, by its id or its name; else all of them.
      const only = typeof library === 'string' && library ? s.libraries.find((l) => l.id === library) ?? s.libraries.find((l) => l.name === library) : undefined;
      if (typeof library === 'string' && library && !only) return fail(`no library ${library}: there are ${s.libraries.map((l) => `${l.id} (${l.name})`).join(', ')}`);
      const all = await allIcons(s.libraries, s.settings.mcp.iconFolders);
      const asked = typeof query === 'string' ? query : '', tagged = typeof tag === 'string' && tag ? tag : null;
      const found = rankIcons(only ? all.filter((i) => i.lib === only) : all, asked, tagged);
      const several = s.libraries.length > 1;
      return {
        ok: true,
        data: {
          icons: found.slice(0, MAX_ICONS).map((i) => ({ id: i.id, name: i.name, tags: i.tags, description: i.description, ...(several ? { library: i.lib.name } : {}), ...(i.favorite ? { favorite: true } : {}) })),
          more: found.length > MAX_ICONS,
          // Nothing asked for: what there is to ask for — the tags in use and the libraries.
          ...(!asked.trim() && !tagged ? {
            tags: collectTags(only ? all.filter((i) => i.lib === only) : all).slice(0, MAX_LISTED_TAGS),
            libraries: s.libraries.map((l) => ({ id: l.id, name: l.name, icons: all.filter((i) => i.lib === l).length })),
          } : {}),
        },
      };
    },
  };
}
