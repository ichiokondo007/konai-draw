// The scratchpad's files (see core/scratchpad.ts), without Electron: the items of the folder read, one written,
// one taken away. Each item is a file of its own, so one that cannot be read never stands in the way of the
// others (or of the app's start). The page names no paths: an item is named by its id, checked to be a plain one.
import fs from 'node:fs/promises';
import path from 'node:path';
import { MAX_SCRATCHPAD_BYTES, MAX_SCRATCHPAD_ITEMS, SCRATCHPAD_EXTENSION, isScratchpadId, readScratchpadItem, scratchpadId } from '../core/scratchpad.ts';
import { replaceFile } from './replaceFile.ts';

/** An item's file as it was read: its id and its text. */
export interface ScratchpadFile { id: string; text: string }
export type ScratchpadResult<T> = ({ ok: true } & T) | { ok: false; error: string };

const fileOf = (id: string): string => `${id}.${SCRATCHPAD_EXTENSION}`;
const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** The ids of the items in `dir`, in the order they were made; none when the folder is not there or cannot be read. */
async function idsIn(dir: string): Promise<string[]> {
  try {
    const names = await fs.readdir(dir);
    return names.filter((n) => path.extname(n) === `.${SCRATCHPAD_EXTENSION}`).map((n) => path.basename(n, path.extname(n))).filter(isScratchpadId).sort();
  } catch {
    return [];
  }
}

/** The items of `dir` that are drawings, in the order they were made; what cannot be read is passed over. */
export async function loadScratchpad(dir: string): Promise<ScratchpadFile[]> {
  const out: ScratchpadFile[] = [];
  for (const id of (await idsIn(dir)).slice(0, MAX_SCRATCHPAD_ITEMS)) {
    try {
      const full = path.join(dir, fileOf(id));
      const st = await fs.stat(full);
      if (!st.isFile() || st.size > MAX_SCRATCHPAD_BYTES) continue;
      const text = await fs.readFile(full, 'utf8');
      if (readScratchpadItem(text, id)) out.push({ id, text });
    } catch {
      // Unreadable: passed over.
    }
  }
  return out;
}

/** An item written into `dir` (made if missing), by a temporary file and a rename; its new id is given back. */
export async function addScratchpad(dir: string, text: unknown, now: number = Date.now()): Promise<ScratchpadResult<{ id: string }>> {
  if (typeof text !== 'string' || text.length > MAX_SCRATCHPAD_BYTES) return { ok: false, error: 'too-large' };
  if (!readScratchpadItem(text, '')) return { ok: false, error: 'empty' };
  try {
    const taken = await idsIn(dir);
    if (taken.length >= MAX_SCRATCHPAD_ITEMS) return { ok: false, error: 'full' };
    let id = scratchpadId(now);
    while (taken.includes(id)) id = scratchpadId(now);
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, fileOf(id)), tmp = `${file}.tmp`;
    await fs.writeFile(tmp, text);
    await replaceFile(tmp, file);
    return { ok: true, id };
  } catch (err) {
    return { ok: false, error: reason(err) };
  }
}

/** The item of that id taken away (one that is not there is no failure). */
export async function deleteScratchpad(dir: string, id: unknown): Promise<ScratchpadResult<object>> {
  if (!isScratchpadId(id)) return { ok: false, error: 'invalid' };
  try {
    await fs.rm(path.join(dir, fileOf(id)), { force: true });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: reason(err) };
  }
}
