// The works as the page reaches them (main/works.ts; docs/architecture.md §5.10): read, write, list, take away,
// make a new one — always by a work's id, never "the one drawing". And the table of which window has which work
// open: a window writes only to a work it holds, and a work a window holds is not taken away by another.
// A window holds the work of the drawing it shows — and, for the moment in which another drawing takes its place,
// the work it leaves too: it writes that one a last time and lets it go (`work-leave`), or takes it away
// (`work-discard`: a draft nobody drew in, a file's work the person chose not to save).
// A work nobody holds is taken away only after the person said so, asked here (`work-throw-away`).
// (With more windows the table is what keeps two from opening one work.)
import { ipcMain } from 'electron';
import type { MessageBoxOptions, WebContents } from 'electron';
import path from 'node:path';
import { parse as parseScene } from '../core/scene.ts';
import { reopenPlan } from '../core/reopen.ts';
import { NOT_TAKEN_IN, draftLabel, isWorkId } from '../core/works.ts';
import type { NewWork, OpenedWork, SetAside, WorkInfo, WorksAtStart } from '../core/works.ts';
import { THUMB_MAX_BYTES, createWorks } from './works.ts';
import type { Works } from './works.ts';
import { fileAsItIs } from './reopen.ts';

export interface WorksHost {
  /** The app's data folder (asked when it is needed: it is set while the app starts). */
  userData(): string;
  /** Whether this konai-draw holds the data folder (the app: main/instance.ts). */
  first(): Promise<boolean>;
  /** Whether `file` is a path the user opened or saved in this run. */
  approved(file: string): boolean;
  /** The revision of `file` as the page was last handed it or wrote it; null: not known. */
  handed(file: string): string | null;
  /** A drawing comes back as `file`'s (its content now: `text`): the page may write that file again. */
  comesBack(file: string, text: string): void;
  /** `page`'s window was given a drawing to open, which the page has not been handed yet. */
  asked(page: WebContents): boolean;
  /** The window of the page `pageId` comes to the front. */
  front(pageId: number): void;
  /** Whether `file` is open in another window than `page`'s: that window comes to the front then. */
  elsewhere(file: string, page: WebContents): Promise<boolean>;
  /** The draft `id`, open in the window of the page `pageId`, is called `name` from here on: that page is told. */
  renamed(pageId: number, id: string, name: string): void;
  /** A question put to the person (in `page`'s window): which button they pressed. */
  ask(options: MessageBoxOptions, page: WebContents): Promise<number>;
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
const PNG_URL = 'data:image/png;base64,';

export interface WorksIpc {
  /** Resolves once no write of a work's drawing is under way (main/works.ts `settled`): a window that closes waits for it. */
  settled(): Promise<void>;
  /**
   * `page` saves its drawing — work `id`, as it was at its change number `edits` — to `file`, as `revision`:
   * noted in the work before the file is written (main/works.ts `savingTo`), so that an app that dies right after
   * the file is written does not find "unsaved changes" at the next start. Not noted when the work holds a later
   * drawing than the one saved. `writing`: a text is being written in the page's Mermaid editor.
   */
  saving(page: WebContents, id: unknown, edits: unknown, file: string, revision: string, writing: boolean): Promise<boolean>;
}

export function registerWorksIpc(host: WorksHost): WorksIpc {
  let made: Works | null = null;
  const works = (): Works => (made ??= createWorks(host.userData()));
  /** Which window (its page's id) holds which work. */
  const holders = new Map<string, number>();
  const watched = new Set<number>();
  /** The drawing each work was last written with: by which page, at which of its change numbers (Infinity: not said). */
  const drawn = new Map<string, { by: number; edits: number }>();
  /** The works a window let go of that nobody has taken since, and which window that was: its small picture of the drawing it left may still come. */
  const leftBy = new Map<string, number>();
  /** `id` is `page`'s from here on (with what else it holds, until it lets that go). */
  function hold(id: string, page: WebContents): void {
    holders.set(id, page.id);
    leftBy.delete(id);
    if (watched.has(page.id)) return;
    watched.add(page.id);
    const pageId = page.id;
    page.once('destroyed', () => {
      watched.delete(pageId);
      for (const [work, holder] of holders) {
        if (holder !== pageId) continue;
        holders.delete(work);
        // (A new draft nobody drew in: with its window gone, its name is free for another window's.)
        void made?.release(work);
      }
    });
  }
  const listed = async (): Promise<WorkInfo[]> => (await works().list().catch(() => [])).map((w) => ({ ...w, open: holders.has(w.id) }));

  /**
   * The other works that hold changes of `file` that were not saved — not `but`, not one a window has open — are
   * made drafts (main/works.ts `asDraft`): a file has one work with its changes, the one that is opened with it.
   * An older one would else stay behind as that file's and come back with it later, over what was done since.
   * Nothing of anybody's is taken away by this (but a work with nothing in it). Resolves to how many were made drafts.
   */
  async function othersAside(file: string, but: string): Promise<number> {
    let made = 0;
    for (const other of await works().ofFile(file).catch(() => [] as string[])) {
      if (other === but || holders.has(other)) continue;
      const draft = await works().asDraft(other).catch(() => null);
      if (!draft) continue;
      if (draft.elements === 0 && !draft.mermaid) await works().discard(other).catch(() => false);
      else made++;
    }
    return made;
  }

  /** The old autosave taken in — once in a run, and again when it could not be —; and whether what nobody will look for was tidied away. */
  let takenIn: Promise<unknown> | null = null, tidied = false;
  // A start: what there is to choose from. Nothing comes back by itself: a start with no drawing shows the works
  // a person would look for — the drafts, the files with changes that were not saved — to choose from, and a new
  // drawing when there are none (app.ts); a start with a drawing opens that drawing.
  // The autosave of an older konai-draw is taken in first, as a work. When that cannot be done (a full disk, a
  // folder not to be written), the start has failed: the page says so and writes nothing by itself this time
  // (app.ts) — the old autosave is still there, and the next start takes it in.
  // Then what nobody will look for is tidied away (main/works.ts `tidy`): a draft nobody drew in, a file's work
  // with nothing unsaved (the file has it all), what a start that died left half made.
  ipcMain.handle('works-start', async (e): Promise<WorksAtStart> => {
    takenIn ??= works().importOld();
    try {
      await takenIn;
    } catch (err) {
      takenIn = null;
      // (Named, so that the page says what is true of it: core/reopen.ts IMPORT_FAILED.)
      throw new Error(`${NOT_TAKEN_IN} (${err instanceof Error ? err.message : String(err)})`);
    }
    // Only the konai-draw that holds the data folder tidies: what another has open is not its to take away.
    if (!tidied && await host.first().catch(() => false)) {
      tidied = true;
      // (First, the saves an app that died had begun: a file that was written holds no unsaved changes.)
      await works().settleSaved(async (file, revision) => (await fileAsItIs({ file, revision, dirty: true })).found === 'same').catch(() => []);
      await works().tidy(new Set(holders.keys())).catch(() => []);
    }
    return { works: await listed(), asked: host.asked(e.sender) };
  });

  /**
   * A work for the page to show: its drawing, and its file as it is now (core/reopen.ts says what is done with
   * it). The user chose that file's path in a run before: it may be written again when — and only when — the
   * drawing comes back as that file's. Only the konai-draw that holds the data folder is told of a file; one
   * that could make no mark there gets the drawing with none.
   */
  ipcMain.handle('work-read', async (e, id: unknown): Promise<OpenedWork | null> => {
    if (!isWorkId(id)) return null;
    const holder = holders.get(id);
    // Open in another window: that window comes to the front, and this one stays as it is.
    if (holder !== undefined && holder !== e.sender.id) {
      host.front(holder);
      return null;
    }
    const got = await works().read(id);
    if (!got) return null;
    const { meta } = got;
    // (Its file is open in another window — which has that file's drawing, and its work: one file is open in one window.)
    if (meta?.file && await host.elsewhere(meta.file.path, e.sender).catch(() => false)) return null;
    // (Taken by another window meanwhile.)
    const now = holders.get(id);
    if (now !== undefined && now !== e.sender.id) return null;
    hold(id, e.sender);
    let link: OpenedWork['link'] = null, older = 0;
    if (meta?.file && await host.first().catch(() => false)) {
      link = await fileAsItIs({ file: meta.file.path, revision: meta.file.revision, dirty: meta.dirty }).catch(() => null);
      if (link && link.text !== null && reopenPlan(link, parseScene(link.text).ok, !!got.mermaid).file === link.file) {
        host.comesBack(link.file, link.text);
        // It comes with its file: it is that file's one work from here on.
        older = await othersAside(meta.file.path, id);
      }
    }
    // (With no meta that is believed, nothing says nobody drew in it.)
    return { text: got.text, name: draftLabel(meta?.name ?? '', meta?.origin ?? (meta?.file ? path.basename(meta.file.path) : null)), link, mermaid: got.mermaid, touched: meta ? meta.touched : true, older };
  });

  // A file's work the window read (and holds) does not come with its file: the file changed meanwhile, and is
  // opened as it is now (editor/files.ts). The changes are the person's all the same: the work is made a draft —
  // it is in the list of drafts from here on, under the file's name — and let go of. Nothing is written to the
  // file, and nothing of the work is taken away (but a work with nothing in it, nor a text of the Mermaid editor kept with it: there is nothing to keep).
  ipcMain.handle('work-set-aside', async (e, id: unknown): Promise<SetAside> => {
    if (!isWorkId(id) || holders.get(id) !== e.sender.id) return { kept: 'file' };
    const draft = await works().asDraft(id).catch(() => null);
    if (!draft) {
      holders.delete(id);
      return { kept: 'file' };
    }
    await othersAside(draft.file, id);
    if (draft.elements === 0 && !draft.mermaid && await works().discard(id).catch(() => false)) {
      holders.delete(id);
      return { kept: 'none' };
    }
    holders.delete(id);
    return { kept: 'draft', name: draft.name };
  });

  // `said.draft`: the drawing has no file — it gets a name (`said.name` when the page gives one: a picture's, for the drawing that was in it).
  ipcMain.handle('work-new', async (e, said: unknown): Promise<NewWork> => {
    const of = isRecord(said) ? said : {};
    const made = await works().create(of.draft === true, typeof of.name === 'string' ? of.name : undefined);
    hold(made.id, e.sender);
    return made;
  });

  // `said.file`: the drawing's file — taken only when it is a path the user opened or saved —, with the revision
  // of the file the page last took in from outside (`seen`; null: none since it was opened or saved): kept in
  // the work's meta, so that the drawing comes back with its file.
  ipcMain.handle('work-write', async (e, id: unknown, text: unknown, said: unknown): Promise<boolean> => {
    if (!isWorkId(id) || holders.get(id) !== e.sender.id || typeof text !== 'string') return false;
    const of = isRecord(said) ? said : {};
    drawn.set(id, { by: e.sender.id, edits: typeof of.edits === 'number' ? of.edits : Infinity });
    const file = typeof of.file === 'string' && host.approved(of.file) ? of.file : null;
    const seen = typeof of.seen === 'string' && /^[0-9a-f]{1,64}$/.test(of.seen) ? of.seen : null;
    const revision = file ? seen ?? host.handed(file) : null;
    return works().write(id, text, {
      link: file && revision !== null ? { file, revision, dirty: of.dirty !== false } : null,
      dirty: of.dirty !== false,
      touched: of.touched !== false,
      changed: of.changed !== false,
    });
  });

  ipcMain.handle('work-image', async (e, id: unknown, fileId: unknown, entry: unknown): Promise<boolean> => {
    if (!isWorkId(id) || holders.get(id) !== e.sender.id) return false;
    if (typeof fileId !== 'string' || !fileId || !isRecord(entry) || typeof entry.mimeType !== 'string' || typeof entry.dataURL !== 'string') return false;
    return works().image(id, fileId, { mimeType: entry.mimeType, dataURL: entry.dataURL });
  });

  ipcMain.handle('works-list', listed);

  // A work that another window has open is chosen in the list: that window comes to the front. True: it did.
  ipcMain.handle('work-front', (e, id: unknown): boolean => {
    const holder = isWorkId(id) ? holders.get(id) : undefined;
    if (holder === undefined || holder === e.sender.id) return false;
    host.front(holder);
    return true;
  });

  /** A work's drawing to look at (its small picture in the list): nothing is held, nothing changed. */
  ipcMain.handle('work-peek', async (_e, id: unknown): Promise<string | null> => (isWorkId(id) ? works().peek(id).catch(() => null) : null));

  // A work's small picture, for its card (main/works.ts `thumb`): a PNG as a data URL; null: it has none — the card is drawn from the drawing.
  ipcMain.handle('work-thumb', async (_e, id: unknown): Promise<string | null> => {
    const png = isWorkId(id) ? await works().thumbOf(id).catch(() => null) : null;
    return png ? `${PNG_URL}${Buffer.from(png).toString('base64')}` : null;
  });
  // … given by the window that holds the work, right after it wrote the drawing the picture shows.
  ipcMain.handle('work-thumb-put', async (e, id: unknown, url: unknown): Promise<boolean> => {
    if (!isWorkId(id)) return false;
    // (… or by the window that let go of it a moment ago, while nobody has taken it since: the drawing there is the one it left.)
    const mine = holders.get(id) === e.sender.id || (!holders.has(id) && leftBy.get(id) === e.sender.id);
    leftBy.delete(id);
    if (!mine) return false;
    if (typeof url !== 'string' || !url.startsWith(PNG_URL) || url.length > THUMB_MAX_BYTES * 2) return false;
    return works().thumb(id, Buffer.from(url.slice(PNG_URL.length), 'base64')).catch(() => false);
  });

  // A draft is given a name in the list (any window's list: the draft may be open in another window, which is told).
  // Resolves to what it is called now — the name it had, when nothing is left of the one given; null: not renamed.
  ipcMain.handle('work-rename', async (_e, id: unknown, name: unknown): Promise<string | null> => {
    if (!isWorkId(id) || typeof name !== 'string') return null;
    const now = await works().rename(id, name).catch(() => null);
    const holder = holders.get(id);
    if (now !== null && holder !== undefined) host.renamed(holder, id, now);
    return now;
  });

  // The work that holds `file`'s changes of a time before that were not saved (the newest, when there are more),
  // which no window has open: a file is opened with them (files.ts). Only for a file the user opened or saved in
  // this run; null: there is none.
  ipcMain.handle('work-of-file', async (_e, file: unknown): Promise<string | null> => {
    if (typeof file !== 'string' || !host.approved(file) || !(await host.first().catch(() => false))) return null;
    return (await works().ofFile(file).catch(() => [] as string[])).find((id) => !holders.has(id)) ?? null;
  });

  // The window lets go of a work it holds (another drawing took its place, and this one is kept): it is open no more.
  ipcMain.handle('work-leave', (e, id: unknown): boolean => {
    if (!isWorkId(id) || holders.get(id) !== e.sender.id) return false;
    holders.delete(id);
    leftBy.set(id, e.sender.id);
    return true;
  });

  // The window takes away a work it holds: the drawing it left that is not kept (a draft nobody drew in or with
  // nothing in it; a file's work — the file has it, or the person chose not to save what it had not).
  // Not a work of another window, and not one nobody holds: that is the person's to say (below).
  ipcMain.handle('work-discard', async (e, id: unknown): Promise<boolean> => {
    if (!isWorkId(id) || holders.get(id) !== e.sender.id) return false;
    const ok = await works().discard(id);
    if (ok) holders.delete(id);
    return ok;
  });

  // A work in the list is taken away for good: asked first, here — the page cannot take one away without the
  // person's word. A draft goes folder and all; of a file's work only what was not saved goes (the file stays as
  // it is). Not a work a window has open.
  ipcMain.handle('work-throw-away', async (e, id: unknown): Promise<boolean> => {
    if (!isWorkId(id) || holders.has(id)) return false;
    const work = (await works().list().catch(() => [])).find((w) => w.id === id);
    if (!work) return false;
    const file = work.file === null ? null : path.basename(work.file), WRITING = '書きかけの Mermaid 図';
    // (Of a file's work: its changes, the text being written in the Mermaid editor, or both.)
    const what = [...(work.dirty ? ['保存されなかった変更'] : []), ...(work.mermaid ? [WRITING] : [])].join('と');
    const pressed = await host.ask({
      type: 'warning',
      message: file === null ? 'この下書きを捨てますか？' : `${what}を捨てますか？`,
      detail: file === null ? `「${work.name}」を捨てます。${work.mermaid ? `${WRITING}も失われます。` : ''}元に戻せません。` : `${file} はそのまま残ります。捨てた${work.dirty ? '変更' : '文'}は、元に戻せません。`,
      buttons: ['捨てる', 'キャンセル'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    }, e.sender).catch(() => 1);
    // (Opened meanwhile — the question was on the screen: it stays.)
    if (pressed !== 0 || holders.has(id)) return false;
    return works().discard(id);
  });

  return {
    settled: () => made?.settled() ?? Promise.resolve(),
    saving: async (page, id, edits, file, revision, writing) => {
      if (!isWorkId(id) || typeof edits !== 'number' || holders.get(id) !== page.id) return false;
      // (What another window wrote, or a run before, is the drawing this one came from.)
      const still = (): boolean => { const last = drawn.get(id); return holders.get(id) === page.id && (!last || last.by !== page.id || last.edits <= edits); };
      return works().savingTo(id, file, revision, still, writing).catch(() => false);
    },
  };
}
