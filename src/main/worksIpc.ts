// The works as the page reaches them (main/works.ts; docs/architecture.md §5.10): read, write, list, take away,
// make a new one — always by a work's id, never "the one drawing". And the table of which window has which work
// open: a window writes only to the work it holds, and a work a window holds is not taken away.
// (One window today, so the table has one line. With more windows it is what keeps two from opening one work.)
import { ipcMain } from 'electron';
import type { WebContents } from 'electron';
import { parse as parseScene } from '../core/scene.ts';
import { reopenPlan } from '../core/reopen.ts';
import { NOT_TAKEN_IN, isWorkId } from '../core/works.ts';
import type { OpenedWork, WorkInfo } from '../core/works.ts';
import { createWorks } from './works.ts';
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
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';

export function registerWorksIpc(host: WorksHost): void {
  let made: Works | null = null;
  const works = (): Works => (made ??= createWorks(host.userData()));
  /** Which window (its page's id) has which work open. */
  const holders = new Map<string, number>();
  /** `id` is `page`'s from here on — and no other work is: a window shows one drawing. */
  function hold(id: string, page: WebContents): void {
    for (const [work, holder] of holders) if (holder === page.id) holders.delete(work);
    holders.set(id, page.id);
    if (watched.has(page.id)) return;
    watched.add(page.id);
    const pageId = page.id;
    page.once('destroyed', () => {
      watched.delete(pageId);
      for (const [work, holder] of holders) if (holder === pageId) holders.delete(work);
    });
  }
  const watched = new Set<number>();

  /** The old autosave taken in — once in a run, and again when it could not be —; and whether what nobody will look for was tidied away. */
  let takenIn: Promise<unknown> | null = null, tidied = false;
  // The work a start brings back: the one changed last. (Today a start always brings back the drawing of the
  // time before, as it did with one autosave; which work to show is the page's to ask for by id.)
  // The autosave of an older konai-draw is taken in first. When that cannot be done (a full disk, a folder not
  // to be written), the start has failed: the page says so and writes nothing by itself this time (app.ts) — the
  // old autosave is still there, and the next start takes it in.
  ipcMain.handle('work-resume', async (): Promise<string | null> => {
    takenIn ??= works().importOld();
    try {
      await takenIn;
    } catch (err) {
      takenIn = null;
      // (Named, so that the page says what is true of it: core/reopen.ts IMPORT_FAILED.)
      throw new Error(`${NOT_TAKEN_IN} (${err instanceof Error ? err.message : String(err)})`);
    }
    const latest = await works().latest();
    // Only the konai-draw that holds the data folder tidies: what another has open is not its to take away.
    if (!tidied && await host.first().catch(() => false)) {
      tidied = true;
      await works().tidy(new Set([...holders.keys(), ...(latest ? [latest] : [])])).catch(() => []);
    }
    return latest;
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
    if (holder !== undefined && holder !== e.sender.id) return null;
    const got = await works().read(id);
    if (!got) return null;
    hold(id, e.sender);
    const { meta } = got;
    let link: OpenedWork['link'] = null;
    if (meta?.file && await host.first().catch(() => false)) {
      link = await fileAsItIs({ file: meta.file.path, revision: meta.file.revision, dirty: meta.dirty }).catch(() => null);
      if (link && link.text !== null && reopenPlan(link, parseScene(link.text).ok).file === link.file) host.comesBack(link.file, link.text);
    }
    // (With no meta that is believed, nothing says nobody drew in it.)
    return { text: got.text, link, touched: meta ? meta.touched : true };
  });

  ipcMain.handle('work-new', (e): string => {
    const id = works().create();
    hold(id, e.sender);
    return id;
  });

  // `said.file`: the drawing's file — taken only when it is a path the user opened or saved —, with the revision
  // of the file the page last took in from outside (`seen`; null: none since it was opened or saved): kept in
  // the work's meta, so that the drawing comes back with its file.
  ipcMain.handle('work-write', async (e, id: unknown, text: unknown, said: unknown): Promise<boolean> => {
    if (!isWorkId(id) || holders.get(id) !== e.sender.id || typeof text !== 'string') return false;
    const of = isRecord(said) ? said : {};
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

  ipcMain.handle('work-image', async (e, id: unknown, fileId: unknown, entry: unknown): Promise<void> => {
    if (!isWorkId(id) || holders.get(id) !== e.sender.id) return;
    if (typeof fileId !== 'string' || !fileId || !isRecord(entry) || typeof entry.mimeType !== 'string' || typeof entry.dataURL !== 'string') return;
    await works().image(id, fileId, { mimeType: entry.mimeType, dataURL: entry.dataURL });
  });

  ipcMain.handle('works-list', async (): Promise<WorkInfo[]> => (await works().list().catch(() => [])).map((w) => ({ ...w, open: holders.has(w.id) })));

  // (Not a work a window has open — the asking window's own neither: it is let go of first, by taking another.)
  ipcMain.handle('work-discard', async (_e, id: unknown): Promise<boolean> => (isWorkId(id) && !holders.has(id) ? works().discard(id) : false));
}
