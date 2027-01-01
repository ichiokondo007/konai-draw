// The scratchpad's files (see core/scratchpad.ts), without Electron. Each item is a file of its own
// (<id>.konai), so one that cannot be read never stands in the way of the others (or of the app's start), with
// its small picture beside it (<id>.png). The list is the ids and those pictures alone: an item's contents are
// read when it is placed, so a scratchpad of large things is listed as fast as one of small things, and takes no
// more memory. The page names no paths: an item is named by its id, checked to be a plain one.
import fs from 'node:fs/promises';
import path from 'node:path';
import { MAX_SCRATCHPAD_BYTES, MAX_SCRATCHPAD_ITEMS, MAX_SCRATCHPAD_THUMB_BYTES, SCRATCHPAD_EXTENSION, isScratchpadId, readScratchpadItem, scratchpadId } from '../core/scratchpad.ts';
import type { ScratchpadCard } from '../core/scratchpadList.ts';
import { replaceFile } from './replaceFile.ts';

export type ScratchpadResult<T> = ({ ok: true } & T) | { ok: false; error: string };

const fileOf = (id: string): string => `${id}.${SCRATCHPAD_EXTENSION}`;
const thumbOf = (id: string): string => `${id}.png`;
const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const PNG_URL = 'data:image/png;base64,';
const PNG_SIGN = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The bytes of a small picture given as a PNG's data URL; null for anything else, or one too large. */
function thumbBytes(thumb: unknown): Buffer | null {
  if (typeof thumb !== 'string' || !thumb.startsWith(PNG_URL) || thumb.length > MAX_SCRATCHPAD_THUMB_BYTES * 2) return null;
  const bytes = Buffer.from(thumb.slice(PNG_URL.length), 'base64');
  return bytes.length <= MAX_SCRATCHPAD_THUMB_BYTES && bytes.subarray(0, PNG_SIGN.length).equals(PNG_SIGN) ? bytes : null;
}

/** Written by a temporary file and a rename, so a reader never sees half a file. */
async function writeWhole(file: string, data: string | Buffer): Promise<void> {
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, data);
  await replaceFile(tmp, file);
}

/** The ids of the items in `dir`, in the order they were made; none when the folder is not there or cannot be read. */
async function idsIn(dir: string): Promise<string[]> {
  try {
    const names = await fs.readdir(dir);
    return names.filter((n) => path.extname(n) === `.${SCRATCHPAD_EXTENSION}`).map((n) => path.basename(n, path.extname(n))).filter(isScratchpadId).sort();
  } catch {
    return [];
  }
}

/** An item's file is one that can be an item: a file, not empty, within the most bytes. */
async function isItemFile(full: string): Promise<boolean> {
  try {
    const st = await fs.stat(full);
    return st.isFile() && st.size > 0 && st.size <= MAX_SCRATCHPAD_BYTES;
  } catch {
    return false;
  }
}

/**
 * The items of `dir` in the order they were made, each with its small picture when it has one. No item's
 * contents are read (see readScratchpad); a file that cannot be an item is passed over.
 */
export async function listScratchpad(dir: string): Promise<ScratchpadCard[]> {
  const out: ScratchpadCard[] = [];
  for (const id of (await idsIn(dir)).slice(0, MAX_SCRATCHPAD_ITEMS)) {
    if (!(await isItemFile(path.join(dir, fileOf(id))))) continue;
    let thumb: string | null = null;
    try {
      const at = path.join(dir, thumbOf(id));
      if ((await fs.stat(at)).size <= MAX_SCRATCHPAD_THUMB_BYTES) {
        const bytes = await fs.readFile(at);
        if (bytes.subarray(0, PNG_SIGN.length).equals(PNG_SIGN)) thumb = PNG_URL + bytes.toString('base64');
      }
    } catch {
      // No picture (yet): the page makes one.
    }
    out.push({ id, thumb });
  }
  return out;
}

/** The text of the item of that id; 'unreadable' when it is not there, too large, or no drawing. */
export async function readScratchpad(dir: string, id: unknown): Promise<ScratchpadResult<{ text: string }>> {
  if (!isScratchpadId(id)) return { ok: false, error: 'invalid' };
  try {
    const full = path.join(dir, fileOf(id));
    if (!(await isItemFile(full))) return { ok: false, error: 'unreadable' };
    const text = await fs.readFile(full, 'utf8');
    return readScratchpadItem(text, id) ? { ok: true, text } : { ok: false, error: 'unreadable' };
  } catch {
    return { ok: false, error: 'unreadable' };
  }
}

/**
 * An item written into `dir` (made if missing), with its small picture when one is given; its new id is given
 * back. Its size is its bytes as a file, as it is when the list is read: what is kept is listed.
 */
export async function addScratchpad(dir: string, text: unknown, thumb: unknown = null, now: number = Date.now()): Promise<ScratchpadResult<{ id: string }>> {
  if (typeof text !== 'string') return { ok: false, error: 'empty' };
  // (Never fewer bytes than letters: the letters are counted first, and the bytes only of what may fit.)
  if (text.length > MAX_SCRATCHPAD_BYTES || Buffer.byteLength(text, 'utf8') > MAX_SCRATCHPAD_BYTES) return { ok: false, error: 'too-large' };
  if (!readScratchpadItem(text, '')) return { ok: false, error: 'empty' };
  try {
    const taken = await idsIn(dir);
    if (taken.length >= MAX_SCRATCHPAD_ITEMS) return { ok: false, error: 'full' };
    let id = scratchpadId(now);
    while (taken.includes(id)) id = scratchpadId(now);
    await fs.mkdir(dir, { recursive: true });
    await writeWhole(path.join(dir, fileOf(id)), text);
    // The picture after the item: one that could not be written is made again by the page.
    const picture = thumbBytes(thumb);
    if (picture) await writeWhole(path.join(dir, thumbOf(id)), picture).catch(() => undefined);
    return { ok: true, id };
  } catch (err) {
    return { ok: false, error: reason(err) };
  }
}

/** The small picture of an item that is there, written (the page made it for an item that had none). */
export async function setScratchpadThumb(dir: string, id: unknown, thumb: unknown): Promise<ScratchpadResult<object>> {
  const picture = thumbBytes(thumb);
  if (!isScratchpadId(id) || !picture) return { ok: false, error: 'invalid' };
  try {
    if (!(await isItemFile(path.join(dir, fileOf(id))))) return { ok: false, error: 'unreadable' };
    await writeWhole(path.join(dir, thumbOf(id)), picture);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: reason(err) };
  }
}

/** The item of that id taken away, with its picture (one that is not there is no failure). */
export async function deleteScratchpad(dir: string, id: unknown): Promise<ScratchpadResult<object>> {
  if (!isScratchpadId(id)) return { ok: false, error: 'invalid' };
  try {
    await fs.rm(path.join(dir, fileOf(id)), { force: true });
    await fs.rm(path.join(dir, thumbOf(id)), { force: true }).catch(() => undefined);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: reason(err) };
  }
}
