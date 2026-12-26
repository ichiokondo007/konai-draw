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

/** The file of the autosave `autosaveText` (as it lies on the disk), looked at now; null when it has none. */
export async function reopenedFile(userData: string, autosaveText: string): Promise<ReopenedFile | null> {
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
  let text: string;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch {
    return { file, dirty, found: 'gone', text: null };
  }
  return { file, dirty, found: revisionOfText(text) === revision ? 'same' : 'changed', text };
}
