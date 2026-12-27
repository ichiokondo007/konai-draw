// A drawing written to its file so that the file is never half written: an app that dies while it writes (or a
// disk that fills up) leaves the file as it was. The text goes to a file beside the drawing's, and that one is put
// in the drawing's place by a rename (replaceFile.ts) — as the MCP server writes. Written over in place, as it was
// before, a file killed in the middle was the beginning of a drawing and nothing a program can read.
// Where putting another file in its place would change what the file is, or cannot be done, it is written in
// place as before: a file with a second name (a hard link) or of another user; a folder no file can be made in;
// a file another program holds (Windows) so that it cannot be replaced. Node only, no Electron.
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { replaceFile } from './replaceFile.ts';

type Data = string | Uint8Array;
const codeOf = (err: unknown): string => (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string' ? err.code : '');
/** No file can be made beside the drawing's (the folder is not to be written in; the file itself may be). */
const NO_ROOM_BESIDE = new Set(['EACCES', 'EPERM', 'EROFS']);
/** The file is held by another program and cannot be replaced (replaceFile has tried for a while). */
const HELD = new Set(['EPERM', 'EBUSY', 'EACCES']);

export interface WriteWholeHow {
  /** Writes `data` to `file` (fs.writeFile). */
  write?: (file: string, data: Data) => Promise<void>;
  /** Puts `tmp` in `file`'s place (replaceFile). */
  replace?: (tmp: string, file: string) => Promise<void>;
}

/**
 * `data` written to `file`, whole or not at all. `justBefore` is called when everything is written and the file
 * is about to be changed: the last moment at which what the file holds can be looked at (see liveWatch.ts).
 * A link at `file` stays a link (what it leads to is written); the file keeps its permissions. Throws when the
 * file cannot be written — it is then as it was, unless it had to be written in place.
 */
export async function writeWhole(file: string, data: Data, justBefore: () => Promise<void> = async () => undefined, how: WriteWholeHow = {}): Promise<void> {
  // (Called as fs.writeFile each time, not kept: the smoke test holds the writes by putting its own in its place.)
  const write = how.write ?? ((to: string, what: Data) => fs.writeFile(to, what));
  const replace = how.replace ?? replaceFile;
  const inPlace = async (to: string): Promise<void> => {
    await justBefore();
    await write(to, data);
  };
  await fs.mkdir(path.dirname(file), { recursive: true });
  // Where the file really is: a link in the way is followed, not replaced by a file.
  const real = await fs.realpath(file).catch(() => file);
  const was = await fs.stat(real).catch(() => null);
  if (was) {
    // A file that may not be written is not written by way of its folder either.
    await fs.access(real, constants.W_OK);
    const me = process.getuid?.();
    if (was.nlink > 1 || (me !== undefined && was.uid !== me)) return inPlace(real);
  }
  const tmp = path.join(path.dirname(real), `.${path.basename(real)}.${randomBytes(6).toString('hex')}.tmp`);
  try {
    await write(tmp, data);
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => undefined);
    if (NO_ROOM_BESIDE.has(codeOf(err))) return inPlace(real);
    throw err;
  }
  try {
    if (was) await fs.chmod(tmp, was.mode & 0o7777).catch(() => undefined);
    // On the disk before it takes the file's place (a machine that goes down right after must not find an empty
    // file there). Where that cannot be asked for, it is left to the system.
    const handle = await fs.open(tmp, 'r+').catch(() => null);
    if (handle) {
      await handle.sync().catch(() => undefined);
      await handle.close().catch(() => undefined);
    }
    await justBefore();
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => undefined);
    throw err;
  }
  try {
    await replace(tmp, real);
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => undefined);
    // Held by another program: it may still let the file be written (as it was before this way of writing).
    if (was && HELD.has(codeOf(err))) {
      await write(real, data);
      return;
    }
    throw err;
  }
}
