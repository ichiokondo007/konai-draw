// The lasting entry of an AppImage: a link of a fixed name in the data folder that leads to the AppImage in use. An
// AI is told to start the link, so a newer AppImage — another file, with another name — needs no new registration.
// A link of konai-draw's own is known by how it is written: its target begins with "/./" (the same file to the
// system; nobody writes a link so). Anything else of that name is the person's, and is left as it is. Node only.
import fs from 'node:fs/promises';
import path from 'node:path';

const MARK = '/.';
/** What became of the entry: it leads to the AppImage; something else has its name; it could not be written. */
export type EntryState = 'held' | 'taken' | 'failed';

/**
 * The AppImage this program runs from; null: it runs from none. (APPIMAGE alone does not say so: a program started
 * from another AppImage — a terminal in one — has that one's.) 'gone': it runs from one that is not there any more —
 * moved, renamed or taken away while it is open; where the program itself lies then goes when it is closed.
 */
export async function appImageOf(platform: string, env: Readonly<Record<string, string | undefined>>, execPath: string): Promise<{ file: string } | 'gone' | null> {
  if (platform !== 'linux' || !env.APPIMAGE || !env.APPDIR || !path.isAbsolute(env.APPIMAGE)) return null;
  try {
    const rel = path.relative(await fs.realpath(env.APPDIR), await fs.realpath(execPath));
    if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  } catch {
    return null;
  }
  try {
    // (Started through the entry, or a link of the person's: the file itself, never a link that could lead to itself.)
    return { file: await fs.realpath(env.APPIMAGE) };
  } catch {
    return 'gone';
  }
}

/** What is at `entry`: where our own link leads, 'taken' for anything else, null for nothing. */
async function at(entry: string): Promise<{ target: string } | 'taken' | null> {
  try {
    if (!(await fs.lstat(entry)).isSymbolicLink()) return 'taken';
    const target = await fs.readlink(entry);
    return target.startsWith(`${MARK}/`) ? { target: target.slice(MARK.length) } : 'taken';
  } catch (err) {
    if (err instanceof Error && 'code' in err && err.code === 'ENOENT') return null;
    throw err;
  }
}

let made = 0;
/** Another AppImage in our own link's place, in one go: an AI that starts it meanwhile finds the one or the other. */
async function replaced(entry: string, image: string): Promise<void> {
  const fresh = `${entry}.${process.pid}-${++made}.new`;
  await fs.symlink(MARK + image, fresh);
  try {
    await fs.rename(fresh, entry);
  } catch (err) {
    await fs.rm(fresh, { force: true }).catch(() => undefined);
    throw err;
  }
}

/** The entry leads to `image` from now on: made when there is none. Never throws. */
export async function holdEntry(entry: string, image: string): Promise<EntryState> {
  try {
    const there = await at(entry);
    if (there === 'taken') return 'taken';
    if (there === null) {
      await fs.mkdir(path.dirname(entry), { recursive: true });
      await fs.symlink(MARK + image, entry);
    } else if (there.target !== image) await replaced(entry, image);
    return 'held';
  } catch {
    // (Made by another call in the same moment — a second window's: as good as made here.)
    const there = await at(entry).catch(() => null);
    return there !== null && there !== 'taken' && there.target === image ? 'held' : 'failed';
  }
}

/** The entry, when there is one of ours, leads to `image` from now on; none is made. Never throws. */
export async function repointEntry(entry: string, image: string): Promise<void> {
  if (await at(entry).catch(() => null)) await holdEntry(entry, image);
}
