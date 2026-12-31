// The works: the drawings the app keeps by itself, each in a folder of its own in the data folder
// (docs/architecture.md §5.10; core/works.ts says what a work is).
//
//   <data folder>/works/
//     <id>/drawing.konai   the drawing as it is, whole — without its pictures' data
//     <id>/meta.json       what the app knows of it: name, times, its file and whether it is saved there
//     <id>/meta.next.json  the meta of the drawing being written, until it is put in meta.json's place
//     <id>/images/         its pictures, one file each, written once
//     <id>/thumb.png       a small picture of the drawing, for its card in the list — there only while it shows
//                          the drawing that is there (a write of another drawing takes it away)
//     imported.json        the old autosaves taken in as works (see importOld)
//
// There is no list beside the folders: the works there are, are the folders. What is written is written whole
// or not at all — beside its place, then put there by a rename (replaceFile.ts) — and in one order: the pictures,
// the new meta beside the meta (meta.next.json), the drawing, then that meta into its place. A meta says which
// drawing it speaks of (the revision of drawing.konai), and only one that speaks of the drawing there is believed:
// meta.json, else meta.next.json — the app died (or was ended) between the drawing and its meta. With neither,
// the drawing is a draft with no file — so that a file is never written over by a drawing it does not belong to.
// A work is taken away by giving its folder another name first (.trash-<id>): one half removed is never listed.
// Node only, no Electron.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { replaceFile } from './replaceFile.ts';
import { revisionOfText } from './liveWatch.ts';
import { autosaveNote } from './reopen.ts';
import type { FileNote } from './reopen.ts';
import { createTurns } from './turns.ts';
import { parse } from '../core/scene.ts';
import { readMermaidDraft } from '../core/mermaidDraft.ts';
import type { MermaidDraft } from '../core/mermaidDraft.ts';
import { draftLabel, draftNameFrom, draftNumbered, isWorkId, workIdFrom } from '../core/works.ts';
import type { NewWork, WorkInfo } from '../core/works.ts';

export const WORKS_DIR = 'works';
const DRAWING = 'drawing.konai', META = 'meta.json', NEXT = 'meta.next.json', IMAGES = 'images', IMPORTED = 'imported.json', THUMB = 'thumb.png';
/** A work's small picture is at most this long (bytes): a longer one is not written, nor read. */
export const THUMB_MAX_BYTES = 2 * 1024 * 1024;
/** How a PNG begins. */
const PNG_BEGINS = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const isPng = (data: Uint8Array): boolean => data.length > PNG_BEGINS.length && data.length <= THUMB_MAX_BYTES && PNG_BEGINS.equals(data.subarray(0, PNG_BEGINS.length));
/** A folder being taken away; and one an old autosave is being taken in to (not a work until it has its id for a name). */
const TRASH = '.trash-', TAKING_IN = '.import-';
/** What konai-draw up to 0.9.6 wrote: read when it is taken in, never written, never taken away. */
const OLD_AUTOSAVE = 'autosave.konai', OLD_IMAGES = 'autosave-images';
/** What is left half made (a folder with no drawing, a file written beside its place) is nobody's when it is this old (ms). */
export const LEFT_AFTER_MS = 60 * 60 * 1000;
/** How long the real path of a drawing's file is waited for (ms): a folder that does not answer must not hold a write up. */
const REAL_WAIT_MS = 250;
/** At most this many old autosaves are remembered as taken in. */
const MAX_IMPORTED = 50;
/** A drawing looked at for its small picture (`peek`) brings at most this much of pictures with it (bytes, as they lie on the disk): the rest show as missing there. */
export const PEEK_PICTURES_BYTES = 12 * 1024 * 1024;

/** What a work's meta.json holds. */
export interface WorkMeta {
  version: 1;
  id: string;
  /** A draft's name (無題 1…); '' for a file's work (and for a draft that was one: `origin` says what it is). */
  name: string;
  createdAt: number;
  /** When the person last changed the drawing. */
  updatedAt: number;
  /** The drawing's file: the path opened or saved, where that really is (links followed), and the revision of the file the drawing was last in step with. Null: a draft. */
  file: { path: string; real: string; revision: string } | null;
  /** The drawing has changes not saved to its file (of meaning only with a file). */
  dirty: boolean;
  /** The person changed the drawing at some time. */
  touched: boolean;
  elements: number;
  /** A text being written in the Mermaid editor is kept in the drawing (core/mermaidDraft.ts): a work to go on with, whatever else it holds. */
  mermaid?: true;
  /** The drawing.konai this meta speaks of (its revision). */
  drawing: string;
  /** A draft that was a file's work: that file's name. */
  origin: string | null;
  /** The old autosave this work was taken in from (its SHA-256). */
  imported?: string;
  /**
   * A save of this drawing — as it is here, or as it was changed since — was begun: to this file, as this revision.
   * Believed only at a start, and only when the file is that revision then (`settleSaved`): the app may have died
   * between the file and the work's own word that it is saved. Gone with the next write of the drawing.
   * `mermaid`: a text was being written in the Mermaid editor as the save was begun; without it, one that is
   * still kept here was over by then (put into the drawing, or given up).
   */
  saving?: { path: string; revision: string; mermaid?: true };
}

/** What is said of the drawing with a write. */
export interface WorkWrite {
  /** Its file, the revision of it the drawing is in step with, whether it has unsaved changes; null: it has no file. */
  link: FileNote | null;
  dirty: boolean;
  touched: boolean;
  /** The drawing changed since it was last written: the time of its last change is now. */
  changed: boolean;
}

/** For the tests: the clock, and the calls that write and rename (to fail one of them at a chosen moment). */
export interface WorksHow {
  now?: () => number;
  /** Writes `data` to `file` (it is on the disk when this returns). */
  write?: (file: string, data: string) => Promise<void>;
  rename?: (from: string, to: string) => Promise<void>;
  /** Copies a picture of the old autosave into the work it is taken in as. */
  copy?: (from: string, to: string) => Promise<void>;
  real?: (file: string) => Promise<string>;
  /** The system the app runs on (`process.platform`): on Windows two paths that differ only in the case of their letters name one file. */
  platform?: string;
}

export interface Works {
  /**
   * A new work: its id and, for a draft, its name — `name` when one is given (see draftNameFrom), else the first
   * of 無題 1, 無題 2… that no draft has. Nothing is written yet: its folder comes with the first write, and
   * until then the name is kept for it here (no other new draft gets it).
   */
  create(draft?: boolean, name?: string): Promise<NewWork>;
  /** The drawing of work `id` written, then its meta. False when it could not be (the work is then as it was, or its drawing is newer than its meta.json — its meta is then the one left beside that). */
  write(id: string, text: string, said: WorkWrite): Promise<boolean>;
  /** Resolves once no write of a drawing is under way (the drawing and its meta are two files: an app that ends between them leaves the meta beside its place). */
  settled(): Promise<void>;
  /**
   * The drawing of work `id` is about to be written to `file`, as `revision`: noted in its meta (WorkMeta.saving),
   * nothing else changed. Only while `still()` holds when the work's turn comes: the drawing here is the one being
   * saved, or one it came from — not a later one. False: not noted (the work is as it was). `writing`: a text is
   * being written in the Mermaid editor (WorkMeta.saving).
   */
  savingTo(id: string, file: string, revision: string, still: () => boolean, writing?: boolean): Promise<boolean>;
  /**
   * At a start: every work that notes a save (`savingTo`) is looked at once — `saved(file, revision)`: the file is
   * that revision now. It is: the work is that file's, with nothing unsaved (the save was done, and the app died
   * before the work said so) — and a text of the Mermaid editor that was over by then is over. It is not, or
   * cannot be told: the work is as it was. The note goes either way.
   * Resolves to the works found saved.
   */
  settleSaved(saved: (file: string, revision: string) => Promise<boolean>): Promise<string[]>;
  /** One picture of work `id`, written once. False when it is not there after this (it could not be written, or the work is no more). */
  image(id: string, fileId: string, entry: { mimeType: string; dataURL: string }): Promise<boolean>;
  /** The drawing of work `id` with its pictures put back, and its meta when that speaks of this drawing (null: not believed, or none). Null: no such work. Pictures the drawing no longer uses are taken away. */
  read(id: string): Promise<{ text: string; meta: WorkMeta | null; mermaid: MermaidDraft | null } | null>;
  /**
   * The drawing of work `id` to look at — for its small picture in a list —, with its pictures put back as far as
   * they are not too much (PEEK_PICTURES_BYTES). Nothing is changed by it. Null: no such work, or not to be read.
   */
  peek(id: string): Promise<string | null>;
  /**
   * The works a person would look for, the newest first: the drafts somebody drew in that have anything in them,
   * of the works of a file those with unsaved changes, and any with a text being written in the Mermaid editor. (`open` is the caller's to say.) No file a work
   * belongs to is looked at for this: a list is never held up by a folder that does not answer.
   */
  list(): Promise<WorkInfo[]>;
  /**
   * The works of the file `file` that have unsaved changes or a text being written in the Mermaid editor (the changes of a time before that were not saved:
   * a file is opened with them — files.ts), the newest first. By the file's path as it was opened or saved, and
   * by where it really is.
   */
  ofFile(file: string): Promise<string[]>;
  /**
   * Work `id` — a file's, with changes that were not saved — is a draft from here on: it belongs to no file any
   * more (the file changed meanwhile, or newer changes of that file are opened in its place), and says where it
   * is from (`a（保存されなかった変更）`). Only its meta is written: the drawing is as it was. Resolves to what it
   * is called now, how many elements it has, whether a text of the Mermaid editor is kept with it and the file it was of; null: it could not be made one (it is then as
   * it was), or it is no file's work.
   */
  asDraft(id: string): Promise<{ name: string; elements: number; mermaid: boolean; file: string } | null>;
  /**
   * The small picture (a PNG) of the drawing of work `id` as it is there now, for its card: put beside the drawing.
   * It is the caller's to give it right after it wrote that drawing; the next write of another drawing takes it
   * away. False when it was not written (no such work, no PNG, too long, a disk that cannot be written): the work
   * is as it was, and its card is drawn from its drawing.
   */
  thumb(id: string, png: Uint8Array): Promise<boolean>;
  /** That picture; null: there is none. */
  thumbOf(id: string): Promise<Uint8Array | null>;
  /**
   * The draft `id` bears `name` from here on (as draftNameFrom leaves it; with nothing left of it the draft keeps
   * the name it has). Only its meta is written. Resolves to what it is called now; null: it is no draft (a
   * file's work is called by its file), there is no such work, or the name could not be written.
   */
  rename(id: string, name: string): Promise<string | null>;
  /** Work `id` is taken away, folder and all. False when it could not be. */
  discard(id: string): Promise<boolean>;
  /** The window that had work `id` is gone: a new draft that was never written is no work any more — its name (無題 N) is free for the next. */
  release(id: string): Promise<void>;
  /**
   * What nobody will look for is taken away, but for the works in `keep`: folders half taken away or half taken
   * in, works of a file with nothing unsaved (the file has it all), drafts nobody drew in or with nothing in
   * them, and — when they are old — folders with no drawing and files left beside their place. Resolves to what went.
   */
  tidy(keep: ReadonlySet<string>): Promise<string[]>;
  /**
   * The autosave of konai-draw up to 0.9.6 (autosave.konai, its pictures, its note of the file) taken in as a
   * work, once: the id of the work made, or null — there is none, it is empty, or it was taken in before. The
   * old files are left as they are: an older konai-draw started again finds them as it left them.
   */
  importOld(): Promise<string | null>;
}

/** The code of an error of the file system ('ENOENT'…), or ''. */
const codeOf = (err: unknown): string => (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string' ? err.code : '');
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
/** The name of a picture's file: as the old autosave's (so that one is taken in by copying the file). */
const imageName = (fileId: string): string => `${Buffer.from(fileId, 'utf8').toString('hex').slice(0, 200)}.json`;

/** The pictures a drawing's text uses (their ids); how many elements it has (0 when it is no drawing's text); and the text being written in the Mermaid editor that is kept in it. */
function contentOf(text: string): { data: Record<string, unknown> | null; ids: string[]; elements: number; mermaid: MermaidDraft | null } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { data: null, ids: [], elements: 0, mermaid: null };
  }
  if (!isRecord(data) || !Array.isArray(data.elements)) return { data: null, ids: [], elements: 0, mermaid: null };
  const elements: readonly unknown[] = data.elements;
  const ids = [...new Set(elements.flatMap((el) => (isRecord(el) && el.type === 'image' && typeof el.fileId === 'string' ? [el.fileId] : [])))];
  return { data, ids, elements: elements.length, mermaid: isRecord(data.appState) ? readMermaidDraft(data.appState.mermaidDraft) : null };
}

/** A meta.json's content when it is one, of work `id`, speaking of the drawing `text`; else null. */
function metaFrom(raw: string, id: string, text: string): WorkMeta | null {
  let m: unknown;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(m) || m.version !== 1 || m.id !== id || m.drawing !== revisionOfText(text)) return null;
  if (typeof m.name !== 'string' || typeof m.createdAt !== 'number' || typeof m.updatedAt !== 'number' || !Number.isFinite(m.createdAt) || !Number.isFinite(m.updatedAt)) return null;
  if (typeof m.dirty !== 'boolean' || typeof m.touched !== 'boolean' || typeof m.elements !== 'number') return null;
  let file: WorkMeta['file'] = null;
  if (m.file !== null) {
    const f = m.file;
    if (!isRecord(f) || typeof f.path !== 'string' || !path.isAbsolute(f.path) || typeof f.real !== 'string' || typeof f.revision !== 'string') return null;
    file = { path: f.path, real: f.real, revision: f.revision };
  }
  return {
    version: 1, id, name: m.name, createdAt: m.createdAt, updatedAt: m.updatedAt, file, dirty: m.dirty, touched: m.touched, elements: m.elements, drawing: m.drawing,
    origin: typeof m.origin === 'string' ? m.origin : null,
    ...(m.mermaid === true ? { mermaid: true } : {}),
    ...(typeof m.imported === 'string' ? { imported: m.imported } : {}),
    ...(isRecord(m.saving) && typeof m.saving.path === 'string' && path.isAbsolute(m.saving.path) && typeof m.saving.revision === 'string' ? { saving: { path: m.saving.path, revision: m.saving.revision, ...(m.saving.mermaid === true ? { mermaid: true } : {}) } } : {}),
  };
}

/** A work as it lies on the disk. */
interface Looked {
  id: string;
  /** Its drawing's text; null: it has none (yet, or any more) — or it could not be read (`unread`). */
  text: string | null;
  /** There is a drawing, and it could not be read (no leave to, an error of the disk): it may be somebody's work. */
  unread: boolean;
  /** How many elements; null: the text is not a drawing's. */
  elements: number | null;
  /** A text being written in the Mermaid editor is kept with it. */
  mermaid: boolean;
  /** Its meta, when that speaks of this drawing. */
  meta: WorkMeta | null;
  /** That meta is the one beside its place (meta.next.json): the write of this drawing was not finished. */
  beside: boolean;
  /** When it was last changed: as its meta says, else when its drawing was written. */
  at: number;
}

export function createWorks(userData: string, how: WorksHow = {}): Works {
  const root = path.join(userData, WORKS_DIR);
  const now = how.now ?? Date.now;
  const rename = how.rename ?? fs.rename;
  const copy = how.copy ?? ((from: string, to: string): Promise<void> => fs.copyFile(from, to));
  const write = how.write ?? (async (file: string, data: string): Promise<void> => {
    const handle = await fs.open(file, 'w');
    try {
      await handle.writeFile(data);
      // On the disk before it takes the other's place (a machine that goes down right after must not find an empty file there).
      await handle.sync().catch(() => undefined);
    } finally {
      await handle.close();
    }
  });
  const dirOf = (id: string): string => path.join(root, id);
  /** Whether two paths, as they are written, name one file: on Windows whatever the case of their letters (as main.ts `sameFile`). */
  const windows = (how.platform ?? process.platform) === 'win32';
  const samePath = (a: string, b: string): boolean => (windows ? a.toLowerCase() === b.toLowerCase() : a === b);
  /** The works, one at a time each: a write, a read and a taking away of one work never fall into each other. */
  const turns = createTurns();
  /** The names of new drafts, found one at a time. */
  const naming = createTurns();
  /** The metas last written or read in this run (null: the work has none that is believed). */
  const known = new Map<string, WorkMeta | null>();
  /** The works taken away in this run: nothing is written to them any more (a write that was on its way would make the folder again). */
  const gone = new Set<string>();
  /** The writes of drawings and the takings away under way. */
  const writing = new Set<Promise<boolean>>();
  function underWay(done: Promise<boolean>): Promise<boolean> {
    writing.add(done);
    const over = (): void => { writing.delete(done); };
    done.then(over, over);
    return done;
  }

  /** `data` at `file`, whole or not at all. */
  async function put(file: string, data: string): Promise<void> {
    const tmp = `${file}.tmp`;
    try {
      await write(tmp, data);
    } catch (err) {
      await fs.rm(tmp, { force: true }).catch(() => undefined);
      throw err;
    }
    await replaceFile(tmp, file, { rename });
  }

  async function look(id: string): Promise<Looked> {
    const file = path.join(dirOf(id), DRAWING);
    let text: string | null = null, at = 0;
    try {
      text = await fs.readFile(file, 'utf8');
      at = (await fs.stat(file)).mtimeMs;
    } catch (err) {
      // No drawing only when there is none: one that cannot be read just now is not taken for a folder nobody needs.
      return { id, text: null, unread: codeOf(err) !== 'ENOENT', elements: null, mermaid: false, meta: null, beside: false, at: 0 };
    }
    let meta: WorkMeta | null = null, beside = false;
    for (const name of [META, NEXT]) {
      const raw = await fs.readFile(path.join(dirOf(id), name), 'utf8').catch(() => null);
      meta = raw === null ? null : metaFrom(raw, id, text);
      beside = !!meta && name === NEXT;
      if (meta) break;
    }
    // (A meta that speaks of this very text was written with it, by the app, from a drawing: that text is not read through again — a list of many works, of long drawings, is made from their metas.)
    if (meta) return { id, text, unread: false, elements: meta.elements, mermaid: meta.mermaid === true, meta, beside, at: meta.updatedAt };
    const drawing = parse(text);
    return { id, text, unread: false, elements: drawing.ok ? drawing.elements.length : null, mermaid: contentOf(text).mermaid !== null, meta, beside, at };
  }
  /**
   * Somebody would look for this work: a draft somebody drew in, with anything in it (with no meta that is believed,
   * nothing says nobody did); a file's with unsaved changes (else the file has it all); and any with a text being
   * written in the Mermaid editor.
   */
  const wanted = (w: Looked): boolean => w.mermaid || (w.meta?.file ? w.meta.dirty : (w.elements ?? 0) > 0 && (w.meta ? w.meta.touched : true));
  /** `look`, by who has the work's turn: a meta found beside its place is put there (when it cannot be, it is believed where it is). */
  async function lookWhole(id: string): Promise<Looked> {
    const got = await look(id);
    if (got.beside) await replaceFile(path.join(dirOf(id), NEXT), path.join(dirOf(id), META), { rename, keep: true }).catch(() => undefined);
    return got;
  }

  /** The names in the works' folder that are ids of folders. */
  async function ids(): Promise<string[]> {
    const names = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
    return names.filter((n) => n.isDirectory() && isWorkId(n.name)).map((n) => n.name).sort();
  }

  /** Every work with a drawing that can be read as one, the newest first. */
  async function drawings(): Promise<Looked[]> {
    const all: Looked[] = [];
    for (const id of await ids()) {
      const got = await look(id);
      if (got.elements !== null) all.push(got);
    }
    return all.sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
  }

  /** The names kept for the new drafts that are not written yet (by their ids). */
  const named = new Map<string, string>();
  /** The first of 無題 1, 無題 2… no draft has — nor is kept for one not written yet. */
  async function freeName(): Promise<string> {
    const used = new Set<string>(named.values());
    for (const id of await ids()) {
      for (const meta of [META, NEXT]) {
        try {
          const m: unknown = JSON.parse(await fs.readFile(path.join(dirOf(id), meta), 'utf8'));
          if (isRecord(m) && typeof m.name === 'string') used.add(m.name);
        } catch {
          // No meta, or none to be read: no name.
        }
      }
    }
    for (let n = 1; ; n++) if (!used.has(draftNumbered(n))) return draftNumbered(n);
  }

  /** The real paths found so far; and the one being asked for (one at a time: a folder that never answers holds one call, not one with every write). */
  const reals = new Map<string, string>();
  let asking: Promise<void> | null = null;
  async function realOf(file: string): Promise<string> {
    const got = reals.get(file);
    if (got !== undefined) return got;
    if (!asking) {
      const mine: Promise<void> = (how.real ?? fs.realpath)(file).then((r) => { reals.set(file, r); }, () => { reals.set(file, path.resolve(file)); }).finally(() => { if (asking === mine) asking = null; });
      asking = mine;
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([mine, new Promise<void>((r) => { timer = setTimeout(r, REAL_WAIT_MS); })]);
      clearTimeout(timer);
    }
    return reals.get(file) ?? path.resolve(file);
  }

  /** The folder at `dir` taken away: given another name first, so that it is no work from that moment on. */
  async function remove(dir: string, id: string): Promise<boolean> {
    const trash = path.join(root, `${TRASH}${id}`);
    try {
      await fs.rm(trash, { recursive: true, force: true });
      if (!(await fs.stat(dir).then(() => true, () => false))) return true;
      // (Tried again for a moment while another program holds the folder — Windows: replaceFile.ts.)
      await replaceFile(dir, trash, { rename });
    } catch {
      // The folder cannot be given another name (Windows: a program holds something in it): without its drawing it is no work either.
      await fs.rm(path.join(dir, DRAWING), { force: true }).catch(() => undefined);
      await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
      return fs.access(path.join(dir, DRAWING)).then(() => false, () => true);
    }
    // (What cannot be removed just now stays under the other name, and goes with the next tidying.)
    await fs.rm(trash, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }).catch(() => undefined);
    return true;
  }

  function discard(id: string): Promise<boolean> {
    // (A name that is no id names no work: it is a folder's name from here on, and must be nothing else.)
    if (!isWorkId(id)) return Promise.resolve(false);
    return underWay(turns.take(id, async () => {
      gone.add(id);
      known.delete(id);
      named.delete(id);
      const ok = await remove(dirOf(id), id);
      if (!ok) gone.delete(id);
      return ok;
    }));
  }

  interface Imported { autosave: string; work: string; at: number }
  async function importedSoFar(): Promise<Imported[]> {
    try {
      const got: unknown = JSON.parse(await fs.readFile(path.join(root, IMPORTED), 'utf8'));
      if (!isRecord(got) || !Array.isArray(got.autosaves)) return [];
      const list: readonly unknown[] = got.autosaves;
      return list.flatMap((e) => (isRecord(e) && typeof e.autosave === 'string' && typeof e.work === 'string' && typeof e.at === 'number' ? [{ autosave: e.autosave, work: e.work, at: e.at }] : []));
    } catch {
      return [];
    }
  }

  return {
    release(id) {
      if (!named.has(id)) return Promise.resolve();
      // In the work's turn: a first write that is under way is over by then. Only a draft that has no drawing — never
      // written — gives its name back; one that was written, even with its meta not yet in place, is kept whole.
      return turns.take(id, async () => {
        if (!named.has(id)) return;
        const dir = dirOf(id);
        if (await fs.access(path.join(dir, DRAWING)).then(() => true, () => false)) return;
        named.delete(id);
        // (What is left of it — pictures, a meta of no drawing — is no work.)
        await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
      });
    },

    async create(draft = false, name) {
      const id = workIdFrom(now(), randomBytes(10));
      if (!draft) return { id, name: '' };
      // (Found and kept in one go: two drafts made in the same moment do not get one name.)
      const given = await naming.take('name', async () => {
        const mine = draftNameFrom(name) || await freeName();
        named.set(id, mine);
        return mine;
      });
      return { id, name: given };
    },

    write(id, text, said) {
      if (!isWorkId(id)) return Promise.resolve(false);
      const done = turns.take(id, async () => {
        if (gone.has(id)) return false;
        const dir = dirOf(id);
        let noted = false, drawn = false;
        try {
          await fs.mkdir(dir, { recursive: true });
          let prev = known.get(id);
          if (prev === undefined) prev = (await lookWhole(id)).meta;
          const at = now(), link = said.link;
          // A draft bears a name: the one it has, the one kept for it when it was made, else the first that is free.
          // A file's work bears none (its file's name says what it is) — nor does a draft that was a file's work
          // (the file changed, or is gone): it says where it is from (`origin`).
          const wasFile = !!prev && (prev.file !== null || prev.origin !== null);
          // (But for the name a person gave it since: `rename`.)
          const name = link ? '' : prev?.name || (wasFile ? '' : named.get(id) || await naming.take('name', freeName));
          const file = link ? { path: link.file, real: await realOf(link.file), revision: link.revision } : null;
          const content = contentOf(text);
          const meta: WorkMeta = {
            version: 1, id, name,
            createdAt: prev?.createdAt ?? at,
            updatedAt: prev && !said.changed ? prev.updatedAt : at,
            file,
            dirty: link ? link.dirty : said.dirty,
            touched: said.touched,
            elements: content.elements,
            ...(content.mermaid ? { mermaid: true } : {}),
            drawing: revisionOfText(text),
            // A file's work that came back with no file (the file changed, or is gone): a draft that says where it is from.
            origin: link ? null : prev?.file ? path.basename(prev.file.path) : prev?.origin ?? null,
            ...(prev?.imported ? { imported: prev.imported } : {}),
          };
          // The meta first, beside its place: an app that ends between the drawing and its meta leaves the meta
          // of that drawing there, and it is believed (`look`). Before the drawing is there it speaks of no drawing.
          await put(path.join(dir, NEXT), JSON.stringify(meta));
          noted = true;
          // (The small picture shows the drawing that was there: with another drawing it goes — its card is drawn from the drawing until a new one is given.)
          if (prev?.drawing !== meta.drawing) await fs.rm(path.join(dir, THUMB), { force: true }).catch(() => undefined);
          await put(path.join(dir, DRAWING), text);
          drawn = true;
          await replaceFile(path.join(dir, NEXT), path.join(dir, META), { rename, keep: true });
          known.set(id, meta);
          // (Its name is in its meta from here on.)
          named.delete(id);
          return true;
        } catch {
          // (The meta of a drawing that was never written is of no use.)
          if (noted && !drawn) await fs.rm(path.join(dir, NEXT), { force: true }).catch(() => undefined);
          // Best effort, as the autosave always was; a save to a file reports its errors.
          return false;
        }
      });
      return underWay(done);
    },

    async settled() {
      while (writing.size > 0) await Promise.allSettled([...writing]);
    },

    savingTo(id, file, revision, still, writing = false) {
      if (!isWorkId(id)) return Promise.resolve(false);
      return turns.take(id, async () => {
        if (gone.has(id) || !still()) return false;
        const { meta } = await lookWhole(id);
        // (No drawing, or no meta that is believed: nothing a start would take for unsaved changes of a file.)
        if (!meta) return false;
        const next: WorkMeta = { ...meta, saving: { path: file, revision, ...(writing ? { mermaid: true } : {}) } };
        try {
          await put(path.join(dirOf(id), META), JSON.stringify(next));
        } catch {
          return false;
        }
        known.set(id, next);
        return true;
      });
    },

    async settleSaved(saved) {
      const found: string[] = [];
      for (const { id, meta: noted } of await drawings()) {
        if (!noted?.saving) continue;
        await turns.take(id, async () => {
          if (gone.has(id)) return;
          const { meta } = await lookWhole(id);
          if (!meta?.saving) return;
          const { saving, ...rest } = meta;
          const { mermaid: _over, ...plain } = rest;
          const is = await saved(saving.path, saving.revision).catch(() => false);
          const next: WorkMeta = is ? { ...(saving.mermaid ? rest : plain), name: '', file: { path: saving.path, real: await realOf(saving.path), revision: saving.revision }, dirty: false, origin: null } : rest;
          try {
            await put(path.join(dirOf(id), META), JSON.stringify(next));
          } catch {
            return;
          }
          known.set(id, next);
          if (is) found.push(id);
        });
      }
      return found;
    },

    image(id, fileId, entry) {
      if (!isWorkId(id)) return Promise.resolve(false);
      return turns.take(id, async () => {
        if (gone.has(id)) return false;
        const file = path.join(dirOf(id), IMAGES, imageName(fileId));
        try {
          await fs.access(file);
          return true;
        } catch {
          // Not written yet.
        }
        try {
          await fs.mkdir(path.dirname(file), { recursive: true });
          await put(file, JSON.stringify({ mimeType: entry.mimeType, dataURL: entry.dataURL }));
          return true;
        } catch {
          // Best effort, like the drawing's — and told, like the drawing's.
          return false;
        }
      });
    },

    read(id) {
      if (!isWorkId(id)) return Promise.resolve(null);
      return turns.take(id, async () => {
        const got = await lookWhole(id);
        if (got.text === null) return null;
        known.set(id, got.meta);
        const { data, ids: used, mermaid: written } = contentOf(got.text);
        const mermaid = got.mermaid ? written : null;
        if (!data) return { text: got.text, meta: got.meta, mermaid };
        const images = path.join(dirOf(id), IMAGES);
        const files: Record<string, unknown> = isRecord(data.files) ? { ...data.files } : {};
        for (const fileId of used) {
          try {
            const entry: unknown = JSON.parse(await fs.readFile(path.join(images, imageName(fileId)), 'utf8'));
            files[fileId] = entry;
          } catch {
            // A picture that is missing or damaged shows as missing.
          }
        }
        const keep = new Set(used.map(imageName));
        for (const name of await fs.readdir(images).catch(() => [] as string[])) {
          if (!keep.has(name)) await fs.rm(path.join(images, name), { force: true }).catch(() => undefined);
        }
        return { text: JSON.stringify({ ...data, files }), meta: got.meta, mermaid };
      });
    },

    peek(id) {
      if (!isWorkId(id)) return Promise.resolve(null);
      return turns.take(id, async () => {
        const text = await fs.readFile(path.join(dirOf(id), DRAWING), 'utf8').catch(() => null);
        if (text === null) return null;
        const { data, ids: used } = contentOf(text);
        if (!data) return text;
        const images = path.join(dirOf(id), IMAGES);
        const files: Record<string, unknown> = isRecord(data.files) ? { ...data.files } : {};
        let left = PEEK_PICTURES_BYTES;
        for (const fileId of used) {
          try {
            const file = path.join(images, imageName(fileId));
            const { size } = await fs.stat(file);
            if (size > left) continue;
            left -= size;
            files[fileId] = JSON.parse(await fs.readFile(file, 'utf8'));
          } catch {
            // A picture that is missing or damaged shows as missing.
          }
        }
        return JSON.stringify({ ...data, files });
      });
    },

    async list() {
      return (await drawings()).filter(wanted).map((w): WorkInfo => ({
        id: w.id,
        name: w.meta?.file ? '' : draftLabel(w.meta?.name ?? '', w.meta?.origin ?? null),
        createdAt: w.meta?.createdAt ?? w.at,
        updatedAt: w.at,
        file: w.meta?.file?.path ?? null,
        dirty: w.meta ? w.meta.dirty : true,
        mermaid: w.mermaid,
        elements: w.elements ?? 0,
        origin: w.meta?.origin ?? null,
        open: false,
      }));
    },

    async ofFile(file) {
      const real = await realOf(file);
      return (await drawings()).filter((w) => !!w.meta?.file && wanted(w) && (samePath(w.meta.file.path, file) || samePath(w.meta.file.real, real))).map((w) => w.id);
    },

    asDraft(id) {
      if (!isWorkId(id)) return Promise.resolve(null);
      return turns.take(id, async () => {
        if (gone.has(id)) return null;
        const { meta } = await lookWhole(id);
        // (With no meta that is believed it is a draft already, and names no file.)
        if (!meta?.file) return null;
        const file = meta.file.path;
        // Somebody's from here on, whatever was changed in it — as a file's work that comes back with no file (`write`).
        const { saving: _saving, ...rest } = meta;
        const next: WorkMeta = { ...rest, name: '', file: null, dirty: true, touched: true, origin: path.basename(file) };
        try {
          await put(path.join(dirOf(id), META), JSON.stringify(next));
        } catch {
          return null;
        }
        known.set(id, next);
        return { name: draftLabel('', next.origin), elements: next.elements, mermaid: next.mermaid === true, file };
      });
    },

    discard,

    thumb(id, png) {
      if (!isWorkId(id) || !isPng(png)) return Promise.resolve(false);
      return turns.take(id, async () => {
        if (gone.has(id)) return false;
        const file = path.join(dirOf(id), THUMB), tmp = `${file}.tmp`;
        try {
          // (Only beside a drawing: a folder is not made for a picture.)
          await fs.access(path.join(dirOf(id), DRAWING));
          await fs.writeFile(tmp, png);
          await replaceFile(tmp, file, { rename });
          return true;
        } catch {
          await fs.rm(tmp, { force: true }).catch(() => undefined);
          return false;
        }
      });
    },

    async thumbOf(id) {
      if (!isWorkId(id)) return null;
      try {
        const file = path.join(dirOf(id), THUMB);
        if ((await fs.stat(file)).size > THUMB_MAX_BYTES) return null;
        const png = await fs.readFile(file);
        return isPng(png) ? png : null;
      } catch {
        return null;
      }
    },

    rename(id, given) {
      if (!isWorkId(id)) return Promise.resolve(null);
      return turns.take(id, async () => {
        if (gone.has(id)) return null;
        const name = draftNameFrom(given);
        const got = await lookWhole(id);
        // Not written yet (a new draft of a window): the name kept for it is the one it will be written with.
        if (got.text === null) {
          if (got.unread || !named.has(id)) return null;
          if (name) named.set(id, name);
          return named.get(id) ?? null;
        }
        if (got.elements === null || got.meta?.file) return null;
        const was = draftLabel(got.meta?.name ?? '', got.meta?.origin ?? null);
        if (!name || name === got.meta?.name) return was;
        // (With no meta that is believed it is a draft, somebody's: it gets one, of the drawing that is there.)
        const next: WorkMeta = got.meta
          ? { ...got.meta, name }
          : { version: 1, id, name, createdAt: got.at, updatedAt: got.at, file: null, dirty: true, touched: true, elements: got.elements, ...(got.mermaid ? { mermaid: true } : {}), drawing: revisionOfText(got.text), origin: null };
        try {
          await put(path.join(dirOf(id), META), JSON.stringify(next));
        } catch {
          return null;
        }
        known.set(id, next);
        return name;
      });
    },

    async tidy(keep) {
      const went: string[] = [];
      const names = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
      const old = async (file: string): Promise<boolean> => fs.stat(file).then((st) => now() - st.mtimeMs >= LEFT_AFTER_MS, () => false);
      for (const entry of names) {
        const { name } = entry, full = path.join(root, name);
        try {
          if (name.startsWith(TRASH) || name.startsWith(TAKING_IN)) {
            await fs.rm(full, { recursive: true, force: true });
            went.push(name);
            continue;
          }
          if (!entry.isDirectory() || !isWorkId(name)) {
            if (name.endsWith('.tmp') && await old(full)) {
              await fs.rm(full, { force: true });
              went.push(name);
            }
            continue;
          }
          // What a write that died left beside its place.
          for (const dir of [full, path.join(full, IMAGES)]) {
            for (const inner of await fs.readdir(dir).catch(() => [] as string[])) {
              if (inner.endsWith('.tmp') && await old(path.join(dir, inner))) {
                await fs.rm(path.join(dir, inner), { force: true });
                went.push(`${name}/${inner}`);
              }
            }
          }
          if (keep.has(name)) continue;
          const w = await look(name);
          let leave: boolean;
          // No drawing: a work being made just now (its pictures come first) — or, when it is old, one that never was.
          // A drawing that cannot be read (no leave to read it, an error of the disk) is left where it is: it may be somebody's work.
          if (w.unread) leave = true;
          else if (w.text === null) leave = !(await old(full)) || !(await fs.stat(path.join(full, IMAGES)).then((st) => now() - st.mtimeMs >= LEFT_AFTER_MS, () => true));
          // A drawing that cannot be read as one is listed nowhere, and is left where it is: it may be somebody's work.
          else if (w.elements === null) leave = true;
          else leave = wanted(w);
          if (!leave && await discard(name)) went.push(name);
        } catch {
          // Not to be taken away just now: left for the next time.
        }
      }
      return went;
    },

    async importOld() {
      const old = path.join(userData, OLD_AUTOSAVE);
      let text: string, at: number;
      try {
        text = await fs.readFile(old, 'utf8');
        at = (await fs.stat(old)).mtimeMs;
      } catch {
        return null;
      }
      const mark = sha256(text);
      const done = await importedSoFar();
      if (done.some((e) => e.autosave === mark)) return null;
      const drawing = parse(text);
      if (!drawing.ok) return null;
      const link = await autosaveNote(userData, text);
      // An empty drawing is nobody's — but for a file's with unsaved changes: the person emptied it and had not saved that.
      if (drawing.elements.length === 0 && !link?.dirty) return null;
      const note = async (work: string): Promise<void> => {
        await fs.mkdir(root, { recursive: true });
        await put(path.join(root, IMPORTED), JSON.stringify({ version: 1, autosaves: [...done, { autosave: mark, work, at: now() }].slice(-MAX_IMPORTED) }));
      };
      // Taken in already, by a start that died before it could note so: noted now, and not taken in twice.
      for (const w of await drawings()) {
        if (w.meta?.imported !== mark) continue;
        await note(w.id);
        return null;
      }
      const id = workIdFrom(now(), randomBytes(10));
      // Made under a name that is no work's, and given its id when it is whole: a start that dies on the way
      // leaves nothing that is listed, and the next start begins again (the old autosave is still there).
      const staging = path.join(root, `${TAKING_IN}${id}`);
      try {
        await fs.rm(staging, { recursive: true, force: true });
        await fs.mkdir(path.join(staging, IMAGES), { recursive: true });
        for (const fileId of contentOf(text).ids) {
          // A picture that is not there shows as missing, as it did. One that is there and cannot be copied (a
          // full disk, an error of the disk) is not passed over: the taking in fails, and is done again at the
          // next start — a work noted as taken in with pictures missing would never get them.
          await copy(path.join(userData, OLD_IMAGES, imageName(fileId)), path.join(staging, IMAGES, imageName(fileId))).catch((err: unknown) => {
            if (codeOf(err) !== 'ENOENT') throw err;
          });
        }
        await put(path.join(staging, DRAWING), text);
        const meta: WorkMeta = {
          version: 1, id,
          name: link ? '' : await naming.take('name', freeName),
          createdAt: at, updatedAt: at,
          file: link ? { path: link.file, real: await realOf(link.file), revision: link.revision } : null,
          dirty: link ? link.dirty : true,
          touched: true,
          elements: drawing.elements.length,
          drawing: revisionOfText(text),
          origin: null,
          imported: mark,
        };
        await put(path.join(staging, META), JSON.stringify(meta));
        // (Tried again for a moment while another program holds a file just written — Windows: replaceFile.ts.)
        await replaceFile(staging, dirOf(id), { rename });
      } catch (err) {
        await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
        throw err;
      }
      await note(id);
      return id;
    },
  };
}
