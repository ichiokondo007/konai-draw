// The file the autosaved drawing belongs to, kept beside the autosave so that a drawing saved to a file comes
// back with it when the app is started again (core/reopen.ts, docs/architecture.md §5.10). The note names the
// file, the revision of it the drawing was last in step with (what was opened, saved, or taken in from outside),
// whether the drawing had unsaved changes — and the autosave it speaks of: a note left over from another
// autosave (a crash between the two writes, an older konai-draw writing the autosave alone) is not believed.
// Node only, no Electron.
import fs from 'node:fs/promises';
import path from 'node:path';
import { replaceFile } from './replaceFile.ts';
import { revisionOfText } from './liveWatch.ts';
import type { ReopenedFile } from '../core/reopen.ts';

export const REOPEN_FILE = 'autosave-file.json';

/** Written with the autosave `autosaveText`: its file (null: it has none — the note is taken away). */
export async function noteAutosaveFile(userData: string, autosaveText: string, link: { file: string; revision: string; dirty: boolean } | null): Promise<void> {
  const at = path.join(userData, REOPEN_FILE);
  if (!link) {
    await fs.rm(at, { force: true });
    return;
  }
  await fs.writeFile(`${at}.tmp`, JSON.stringify({ file: link.file, revision: link.revision, dirty: link.dirty, autosave: revisionOfText(autosaveText) }));
  await replaceFile(`${at}.tmp`, at);
}

/** A drawing's file is at most this long (as a drawing put into a picture: main.ts MAX_CARRIED). */
export const MAX_REOPEN_BYTES = 200 * 1024 * 1024;
/** How long the file may take to be read at the start: one that does not answer (a folder on a network that is away, a drive that sleeps) must not hold the start up. */
export const REOPEN_TIMEOUT_MS = 2500;

/** `work`, or 'late' when it is not done in `ms`. (The work goes on by itself; what it gives then is dropped.) */
function within<T>(work: Promise<T>, ms: number): Promise<T | 'late'> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve('late'), ms);
    work.then((v) => { clearTimeout(timer); resolve(v); }, (err: unknown) => { clearTimeout(timer); reject(err); });
  });
}

/**
 * The file of the autosave `autosaveText` (as it lies on the disk), looked at now; null when it has none.
 * Not to be read ('unreadable', as against 'gone' — no such file): no access, no plain file (a folder, a pipe),
 * longer than a drawing may be, or no answer within the time allowed.
 */
export async function reopenedFile(userData: string, autosaveText: string, limits: { timeoutMs?: number; maxBytes?: number; stat?: (file: string) => Promise<{ isFile(): boolean; size: number }> } = {}): Promise<ReopenedFile | null> {
  let note: unknown;
  try {
    note = JSON.parse(await fs.readFile(path.join(userData, REOPEN_FILE), 'utf8'));
  } catch {
    return null;
  }
  if (!note || typeof note !== 'object' || !('file' in note) || !('revision' in note) || !('autosave' in note)) return null;
  const { file, revision, autosave } = note;
  if (typeof file !== 'string' || !path.isAbsolute(file) || typeof revision !== 'string' || autosave !== revisionOfText(autosaveText)) return null;
  // Anything but a plain "saved" is unsaved: the careful side.
  const dirty = !('dirty' in note) || note.dirty !== false;
  const read = async (): Promise<ReopenedFile> => {
    // Looked at before it is read: reading a pipe would wait for its writer, a huge file would be read whole.
    const st = await (limits.stat ?? fs.stat)(file);
    if (!st.isFile() || st.size > (limits.maxBytes ?? MAX_REOPEN_BYTES)) return { file, dirty, found: 'unreadable', text: null };
    const text = await fs.readFile(file, 'utf8');
    return { file, dirty, found: revisionOfText(text) === revision ? 'same' : 'changed', text };
  };
  try {
    const got = await within(read(), limits.timeoutMs ?? REOPEN_TIMEOUT_MS);
    return got === 'late' ? { file, dirty, found: 'unreadable', text: null } : got;
  } catch (err) {
    const gone = !!err && typeof err === 'object' && 'code' in err && (err.code === 'ENOENT' || err.code === 'ENOTDIR');
    return { file, dirty, found: gone ? 'gone' : 'unreadable', text: null };
  }
}
