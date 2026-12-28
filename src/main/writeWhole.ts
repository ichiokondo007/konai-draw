// A drawing written to its file so that the file is never half written: an app that dies while it writes (or a
// disk that fills up) leaves the file as it was. The text goes to a file beside the drawing's, and that one is put
// in the drawing's place by a rename (replaceFile.ts) — as the MCP server writes. Written over in place, as it was
// before, a file killed in the middle was the beginning of a drawing and nothing a program can read.
//
// A file put in another's place is another file: it must come out as the one it replaces — in its group, with
// its permissions, a link still a link — and what is written beside the drawing must never be open to more
// people than the drawing is (it is its user's alone until it is in the drawing's group). Where that cannot be
// had, or no file can be put in its place at all, the drawing is written in place as before (it is then what it
// was in every way, and only as safe as it was before):
//   - a file with a second name (a hard link), or of another user;
//   - a file whose group, or whose permissions, the file beside it cannot be given;
//   - a link that leads to no file yet (the file it leads to is made);
//   - a folder no file can be made in, or a path with no room for another name;
//   - a file another program holds (Windows) so that it cannot be replaced.
// Node only, no Electron.
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { replaceFile } from './replaceFile.ts';

type Data = string | Uint8Array;
const codeOf = (err: unknown): string => (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string' ? err.code : '');
/** No file can be made beside the drawing's: the folder is not to be written in (the file itself may be), or the path has no room for another name. */
const NO_ROOM_BESIDE = new Set(['EACCES', 'EPERM', 'EROFS', 'ENAMETOOLONG']);
/** The file is held by another program and cannot be replaced (replaceFile has tried for a while). */
const HELD = new Set(['EPERM', 'EBUSY', 'EACCES']);

// The file beside the drawing: a short name of its own, not made from the drawing's — a drawing whose name is as
// long as a name may be (255 bytes: some 80 Japanese letters) has no room for a longer one beside it.
const besideName = (): string => `.konai-save-${randomBytes(6).toString('hex')}.tmp`;
const BESIDE = /^\.konai-save-[0-9a-f]{12}\.tmp$/;
/** A file of that name this old (ms) is no save under way: an app that died left it. */
export const LEFT_AFTER_MS = 60 * 60 * 1000;

/**
 * What an app that died while saving left in `dir` is taken away: the files with the name of a file written
 * beside a drawing, not touched for an hour (one younger may be another konai-draw's, saving just now — a file
 * being written is touched all the time). Resolves to the names taken away. Nothing else in the folder is looked at.
 * `now`: the time by the clock the files' times are written with. On a network folder that is the server's, and
 * it may be hours off this machine's: writeWhole hands in the time of the file it has just written there.
 */
export async function sweepLeftovers(dir: string, now: number = Date.now()): Promise<string[]> {
  const gone: string[] = [];
  const names = await fs.readdir(dir).catch(() => [] as string[]);
  for (const name of names) {
    if (!BESIDE.test(name)) continue;
    try {
      const full = path.join(dir, name), st = await fs.lstat(full);
      if (!st.isFile() || now - st.mtimeMs < LEFT_AFTER_MS) continue;
      await fs.rm(full);
      gone.push(name);
    } catch {
      // Gone meanwhile, or not to be taken away: left.
    }
  }
  return gone;
}

/**
 * The folders looked through for such files, and when (by this machine's clock): each once an hour at most, and
 * never while a look at it is still under way — a folder of very many files, or one that answers slowly or not
 * at all (a network folder), is read once, not with every save.
 */
const sweeps = new Map<string, { at: number; under: boolean }>();

export interface WriteWholeHow {
  /** Writes `data` to `file` (fs.writeFile, with its options: the permissions of a file it makes, and whether it may be there already). */
  write?: (file: string, data: Data, options?: { mode?: number; flag?: string }) => Promise<void>;
  /** Puts `tmp` in `file`'s place (replaceFile). */
  replace?: (tmp: string, file: string) => Promise<void>;
  /** The group of the file just made at `file`; and the call that gives a file a user and a group (fs.chown). */
  groupOf?: (file: string) => number | Promise<number>;
  chown?: (file: string, uid: number, gid: number) => Promise<void>;
  /** The call that gives a file its permissions (fs.chmod). */
  chmod?: (file: string, mode: number) => Promise<void>;
  /** Takes away what an app that died left in the folder (sweepLeftovers); and this machine's clock (Date.now). */
  sweep?: (dir: string, now: number) => Promise<unknown>;
  now?: () => number;
}

/**
 * `data` written to `file`, whole or not at all. `justBefore` is called when everything is written and the file
 * is about to be changed: the last moment at which what the file holds can be looked at (see liveWatch.ts).
 * A link at `file` stays a link (what it leads to is written); the file keeps its user, its group and its
 * permissions. Throws when the file cannot be written — it is then as it was, unless it had to be written in place.
 */
export async function writeWhole(file: string, data: Data, justBefore: () => Promise<void> = async () => undefined, how: WriteWholeHow = {}): Promise<void> {
  // (Called as fs.writeFile each time, not kept: the smoke test holds the writes by putting its own in its place.)
  const write = how.write ?? ((to: string, what: Data, options?: { mode?: number; flag?: string }) => fs.writeFile(to, what, options));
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
  } else if ((await fs.lstat(file).catch(() => null))?.isSymbolicLink()) {
    // A link that leads to no file yet: written through, the file it leads to is made (nothing is there to be kept whole).
    return inPlace(file);
  }
  const tmp = path.join(path.dirname(real), besideName());
  const drop = (): Promise<void> => fs.rm(tmp, { force: true }).catch(() => undefined);
  try {
    // Made for its user alone (a new drawing: with the usual permissions), and never over a file that is there:
    // it is not open to anyone the drawing is not open to, not for a moment — not to the group it is made in
    // either, which is its maker's, not yet the drawing's. The others' permissions come when the group is right.
    await write(tmp, data, { flag: 'wx', ...(was ? { mode: was.mode & 0o700 } : {}) });
  } catch (err) {
    // (Not what another left there under that name: it is not ours to take away.)
    if (codeOf(err) !== 'EEXIST') await drop();
    if (NO_ROOM_BESIDE.has(codeOf(err))) return inPlace(real);
    throw err;
  }
  if (was && process.getgid) {
    // A new file is in its maker's group (or its folder's): the drawing's group is given to it. Where it may not
    // be (the user is not in that group), the drawing is written in place and stays in its group.
    try {
      const gid = await (how.groupOf ?? (async (f: string) => (await fs.stat(f)).gid))(tmp);
      if (gid !== was.gid) await (how.chown ?? fs.chown)(tmp, was.uid, was.gid);
    } catch {
      await drop();
      return inPlace(real);
    }
  }
  if (was) {
    // All the permissions, as they were, now that the group is the drawing's. Where they cannot be given (a disk
    // that keeps none gives every file the same, and says so), the drawing is written in place and stays as it is.
    try {
      await (how.chmod ?? fs.chmod)(tmp, was.mode & 0o7777);
    } catch {
      const got = await fs.stat(tmp).catch(() => null);
      if (!got || (got.mode & 0o7777) !== (was.mode & 0o7777)) {
        await drop();
        return inPlace(real);
      }
    }
  }
  try {
    // On the disk before it takes the file's place (a machine that goes down right after must not find an empty
    // file there). Where that cannot be asked for, it is left to the system.
    const handle = await fs.open(tmp, 'r+').catch(() => null);
    if (handle) {
      await handle.sync().catch(() => undefined);
      await handle.close().catch(() => undefined);
    }
    await justBefore();
  } catch (err) {
    await drop();
    throw err;
  }
  try {
    await replace(tmp, real);
  } catch (err) {
    await drop();
    // Held by another program: it may still let the file be written (as it was before this way of writing).
    if (was && HELD.has(codeOf(err))) {
      await write(real, data);
      return;
    }
    throw err;
  }
  // What an app that died in the middle of a save left in this folder goes after a save there. The save is over:
  // its answer does not wait for the folder to be read.
  const clock = how.now ?? Date.now;
  void (async () => {
    // (The folder by where it really is: a file that was not there before the save was named by the path as given.)
    const dir = await fs.realpath(path.dirname(real)), last = sweeps.get(dir);
    if (last && (last.under || clock() - last.at < LEFT_AFTER_MS)) return;
    const mine = { at: clock(), under: true };
    sweeps.set(dir, mine);
    try {
      // How old a file is, is told by the clock its time was written with: the folder's, as the file just written shows it.
      const { mtimeMs } = await fs.stat(real);
      await (how.sweep ?? sweepLeftovers)(dir, mtimeMs);
    } finally {
      mine.under = false;
    }
  })().catch(() => undefined);
}
