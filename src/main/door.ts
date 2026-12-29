// The door: how a konai-draw that is started while one already runs over the same data folder reaches that one,
// and is gone (docs/architecture.md §5.31). There is one app over a data folder: it listens at a door of its own
// — a socket file, on Windows a named pipe — and leaves a small file in the data folder that says so (door.<id>):
// the one that is started reads those, and knocks.
//   Started with a drawing (`konai-draw <file>`):
//   1. It asks every door whether that app has the drawing open: the app that has brings its window to the front
//      (the drawing stays as it is, unsaved changes and all), and that is all.
//   2. Else it asks one app — the first over the data folder (main/instance.ts), else any that answered — to
//      take the drawing: that app opens it in its window, as 開く does (it asks before unsaved work is replaced).
//   Started with none (`konai-draw`): it asks the app to come to the front (`show`), its drawing as it is.
// (More than one door is there only beside apps of 0.9.6, which let a second app be.)
// A door nobody listens at (its app was killed) is taken away by whoever knocks. Nothing but "this file, please"
// — with how many more were named and are not opened — and "to the front, please" can be said through a door:
// what the app does with it is the app's (main.ts).
// Node only, no Electron.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { isOwnFolder, marksBeside } from './instance.ts';

/**
 * The file that says an app listens: door.<id>. It holds where: 'data' (a socket in the data folder), 'tmp' (in
 * the folder beside the temporary files: the data folder's path is too long for a socket, or it cannot be written)
 * or 'pipe' (Windows). It lies in the data folder — or, when that cannot be written, beside its socket in the
 * folder with the temporary files (an app over such a data folder is reached all the same).
 */
const MARK = /^door\.([0-9a-f]{12})$/;
/** A socket's path is at most about this long (104 bytes with its end on macOS, 108 on Linux). */
const MAX_SOCKET_PATH = 100;
/** A request is one line of JSON, at most this long. */
const MAX_LINE = 64 * 1024;
/** How long an app that let the knock in may take to answer (it may be starting: its page not yet there). */
const ANSWER_MS = 10000;

/**
 * What is asked: the drawing (a whole path, links followed), and whether the app is to take it when it has not got
 * it open. `more`: that many other drawings were named with it and are not opened (the app tells the person).
 * `show`: no drawing at all — the app is to come to the front (`file` is then the data folder: an app of 0.9.6,
 * which knows no `show`, takes the knock for a drawing it has not got open and answers so, which says it is there).
 */
export interface Knock { file: string; take: boolean; more?: number; show?: boolean }
/**
 * What an app answers: it has the drawing open (and came to the front); it is the first over the data folder; it
 * took the drawing. `shown`: asked to come to the front, whether it did (not: its window is being closed) — an
 * app that knows no `show` (0.9.6) says nothing of it.
 */
/** `asking`: the drawing is not taken because the person is being asked there whether the window is to close (answered first). */
export interface DoorAnswer { has: boolean; first: boolean; taken: boolean; shown?: boolean; asking?: boolean }
/** The most drawings a start says it did not open (a number to tell the person, no more). */
const MAX_MORE = 999;

const codeOf = (err: unknown): string => (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string' ? err.code : '');
const tagOf = (userData: string): string => {
  const full = path.resolve(userData);
  return createHash('sha256').update(process.platform === 'win32' ? full.toLowerCase() : full).digest('hex').slice(0, 16);
};
/** The folder beside the temporary files (as the first app's mark has there: main/instance.ts). Used only while it is this user's own: `isOwnFolder`. */
const tmpFolder = marksBeside;
/** Where the door `id` is listened at, for what its mark says; null when the mark says nothing known. */
function addressOf(userData: string, id: string, where: string): string | null {
  if (where === 'pipe') return `\\\\.\\pipe\\konai-draw-door-${tagOf(userData)}-${id}`;
  if (where === 'data') return path.join(userData, `door.${id}.sock`);
  if (where === 'tmp') return path.join(tmpFolder(userData), `door.${id}.sock`);
  return null;
}

/**
 * Listens for knocks over `userData`. `answer` says what the app does with one. Null when no door can be made
 * here (the folder cannot be written): the app then runs as it did before there were doors. `close`: at the end.
 */
export async function openDoor(userData: string, answer: (knock: Knock) => Promise<DoorAnswer>): Promise<{ close(): void } | null> {
  const id = randomBytes(6).toString('hex');
  const server = net.createServer((socket) => {
    let got = '', answered = false;
    socket.setEncoding('utf8');
    socket.setTimeout(ANSWER_MS * 2, () => socket.destroy());
    socket.on('error', () => undefined);
    socket.on('data', (chunk: string) => {
      if (answered) return;
      got += chunk;
      const end = got.indexOf('\n');
      if (end < 0) {
        if (got.length > MAX_LINE) socket.destroy();
        return;
      }
      answered = true;
      let said: unknown;
      try { said = JSON.parse(got.slice(0, end)); } catch { said = null; }
      const file = said && typeof said === 'object' && 'file' in said ? said.file : null;
      if (typeof file !== 'string' || !path.isAbsolute(file) || file.length > 4096) { socket.destroy(); return; }
      const take = !!said && typeof said === 'object' && 'take' in said && said.take === true;
      const show = !!said && typeof said === 'object' && 'show' in said && said.show === true;
      const n = said && typeof said === 'object' && 'more' in said ? said.more : 0;
      const more = typeof n === 'number' && Number.isInteger(n) && n > 0 ? Math.min(n, MAX_MORE) : 0;
      answer({ file, take: take && !show, ...(more && !show ? { more } : {}), ...(show ? { show } : {}) }).then((a) => { socket.end(`${JSON.stringify(a)}\n`); }, () => { socket.destroy(); });
    });
  });
  const listen = (at: string): Promise<boolean> => new Promise((resolve) => {
    if (process.platform !== 'win32' && Buffer.byteLength(at) > MAX_SOCKET_PATH) { resolve(false); return; }
    const failed = (): void => resolve(false);
    server.once('error', failed);
    server.listen(at, () => { server.removeListener('error', failed); resolve(true); });
  });
  try {
    fs.mkdirSync(userData, { recursive: true });
    let where: string | null = null;
    if (process.platform === 'win32') {
      if (await listen(addressOf(userData, id, 'pipe') ?? '')) where = 'pipe';
    } else if (await listen(addressOf(userData, id, 'data') ?? '')) {
      where = 'data';
    } else {
      fs.mkdirSync(tmpFolder(userData), { recursive: true, mode: 0o700 });
      // (Not in a folder that is somebody else's, or that others can write into: no door, rather than one anybody could stand at.)
      if (isOwnFolder(tmpFolder(userData)) && await listen(addressOf(userData, id, 'tmp') ?? '')) where = 'tmp';
    }
    if (where === null) { server.close(); return null; }
    // It keeps no process from ending, and fails nothing later.
    server.unref();
    server.on('error', () => undefined);
    let mark = path.join(userData, `door.${id}`);
    // Listened at before it is said: whoever reads the mark is let in.
    try {
      fs.writeFileSync(mark, where);
    } catch (err) {
      // The data folder cannot be written: said beside the socket, where a start looks too. (Without a mark the
      // app could not be reached, and every later start would take it for one that has no door — an old version.)
      if (where !== 'tmp') throw err;
      mark = path.join(tmpFolder(userData), `door.${id}`);
      fs.writeFileSync(mark, where);
    }
    const lay = where;
    // Doors left by apps that were killed (nobody listens there, and nobody will): tidied away, so that they do not gather.
    void sweep(userData, id).catch(() => undefined);
    let closed = false;
    return {
      close: () => {
        if (closed) return;
        closed = true;
        try {
          fs.rmSync(mark, { force: true });
          server.close();
          // (A socket file is taken away by the closing; the folder made for it, when it is empty.)
          if (lay !== 'pipe') fs.rmSync(addressOf(userData, id, lay) ?? mark, { force: true });
          if (lay === 'tmp') fs.rmdirSync(tmpFolder(userData));
        } catch { /* left: nobody listens there, and the next that knocks takes it away */ }
      },
    };
  } catch {
    server.close();
    return null;
  }
}

/** A door that is marked: its mark (the file), its id, where the mark says it lies, and where it is listened at. */
interface Door { mark: string; id: string; where: string; at: string }
/**
 * The doors marked over `userData` — in the data folder, and in the folder beside the temporary files (the marks
 * of an app whose data folder cannot be written). What lies beside the temporary files — a mark, a socket — is
 * looked at only while that folder is this user's own: in a shared place, anybody could make a folder of that name.
 */
function doorsOf(userData: string): Door[] {
  const beside = process.platform === 'win32' ? null : tmpFolder(userData);
  const own = beside !== null && isOwnFolder(beside);
  const doors: Door[] = [];
  for (const dir of [userData, ...(own && beside !== null ? [beside] : [])]) {
    let names: string[];
    try { names = fs.readdirSync(dir); } catch { continue; }
    for (const name of names) {
      const id = MARK.exec(name)?.[1];
      if (!id) continue;
      let where: string;
      try { where = fs.readFileSync(path.join(dir, name), 'utf8').trim(); } catch { continue; }
      // (Beside the temporary files, only doors that lie there are marked.)
      if (where === 'tmp' ? !own : dir !== userData) continue;
      const at = addressOf(userData, id, where);
      if (at) doors.push({ mark: path.join(dir, name), id, where, at });
    }
  }
  return doors;
}

/**
 * Whether any app says it listens over `userData` (a mark is there; whether somebody answers at it is another
 * matter: `knock` asks). A konai-draw that holds the data folder and has no door after a while is one from before
 * there were doors (0.9.5 and older), or one that hangs: no drawing can be handed to it (main.ts: handedOver).
 */
export const hasDoor = (userData: string): boolean => doorsOf(userData).length > 0;

/** The mark of a door nobody listens at is taken away, and its socket file. (The id is used once: nobody will listen there again.) */
function forget(door: Door): void {
  try {
    fs.rmSync(door.mark, { force: true });
    if (door.where !== 'pipe') fs.rmSync(door.at, { force: true });
  } catch { /* left for the next */ }
}

/** Whether nobody listens at `at`. Not known (no answer either way): taken as somebody — the careful side. */
function deserted(at: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect(at);
    const done = (yes: boolean): void => { clearTimeout(timer); socket.destroy(); resolve(yes); };
    const timer = setTimeout(() => done(false), 2000);
    socket.once('connect', () => done(false));
    socket.once('error', (err) => done(['ECONNREFUSED', 'ENOENT', 'ENOTSOCK'].includes(codeOf(err))));
  });
}

/** The doors of `userData` nobody listens at are taken away (not `mine`). */
async function sweep(userData: string, mine: string): Promise<void> {
  for (const door of doorsOf(userData)) if (door.id !== mine && await deserted(door.at)) forget(door);
}

/** One knock at `at`: the answer; 'nobody' — nobody listens there (the app is gone); 'silent' — no answer in time, or none that can be read. */
function ask(at: string, knock: Knock, ms: number): Promise<DoorAnswer | 'nobody' | 'silent'> {
  return new Promise((resolve) => {
    let got = '', over = false;
    const socket = net.connect(at);
    const done = (a: DoorAnswer | 'nobody' | 'silent'): void => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(a);
    };
    const timer = setTimeout(() => done('silent'), ms);
    socket.setEncoding('utf8');
    socket.once('connect', () => { socket.write(`${JSON.stringify(knock)}\n`); });
    socket.on('data', (chunk: string) => {
      got += chunk;
      const end = got.indexOf('\n');
      if (end < 0) {
        if (got.length > MAX_LINE) done('silent');
        return;
      }
      try {
        const a: unknown = JSON.parse(got.slice(0, end));
        if (!a || typeof a !== 'object') throw new Error('no answer');
        done({ has: 'has' in a && a.has === true, first: 'first' in a && a.first === true, taken: 'taken' in a && a.taken === true, ...('shown' in a ? { shown: a.shown === true } : {}), ...('asking' in a && a.asking === true ? { asking: true } : {}) });
      } catch {
        done('silent');
      }
    });
    socket.once('close', () => done('silent'));
    socket.once('error', (err) => done(['ECONNREFUSED', 'ENOENT', 'ENOTSOCK'].includes(codeOf(err)) ? 'nobody' : 'silent'));
  });
}

/**
 * Hands `file` (a whole path, links followed) to a konai-draw that runs over `userData`: 'shown' — one has it
 * open and came to the front; 'taken' — one took it, to open it in its window; 'asking' — one is there, and takes
 * none while its person is asked whether its window is to close; null — none did (none runs, or
 * none answered): whether the one that asked is the app that opens it is the data folder's mark to say
 * (main/instance.ts). `more`: that many other drawings were named with it, which nobody opens.
 */
export async function knock(userData: string, file: string, ms = ANSWER_MS, more = 0): Promise<'shown' | 'taken' | 'asking' | null> {
  let asking = false;
  const doors: { at: string; first: boolean }[] = [];
  for (const door of doorsOf(userData)) {
    const { at } = door;
    // (How many more were named is said here too: the app that has the drawing open tells the person.)
    const a = await ask(at, { file, take: false, ...(more > 0 ? { more } : {}) }, ms);
    if (a === 'nobody') {
      // Its app is gone (killed: it took nothing away).
      forget(door);
      continue;
    }
    if (a === 'silent') continue;
    if (a.has) return 'shown';
    doors.push({ at, first: a.first });
  }
  // The first app's window is the one a drawing is opened in; with none (it was killed, a second lives on), any.
  for (const door of [...doors.filter((d) => d.first), ...doors.filter((d) => !d.first)]) {
    const a = await ask(door.at, { file, take: true, ...(more > 0 ? { more } : {}) }, ms);
    if (typeof a === 'string') continue;
    if (a.has) return 'shown';
    if (a.taken) return 'taken';
    if (a.asking) asking = true;
  }
  return asking ? 'asking' : null;
}

/**
 * Asks the konai-draw that runs over `userData` to come to the front, its drawing as it is: 'shown' — it did;
 * 'old' — one is there and answered, but knows no such knock (0.9.6): it stays where it is; null — none did
 * (none runs, none answered, or its window is being closed).
 */
export async function knockToShow(userData: string, ms = ANSWER_MS): Promise<'shown' | 'old' | null> {
  let old = false;
  for (const door of doorsOf(userData)) {
    // (The data folder for the drawing: a whole path that is no drawing's — see Knock.)
    const a = await ask(door.at, { file: path.resolve(userData), take: false, show: true }, ms);
    if (a === 'nobody') {
      forget(door);
      continue;
    }
    if (a === 'silent') continue;
    if (a.shown === true) return 'shown';
    if (a.shown === undefined) old = true;
  }
  return old ? 'old' : null;
}
