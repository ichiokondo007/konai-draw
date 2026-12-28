// The door: how a konai-draw that is started with a drawing (`konai-draw <file>`) hands it to a konai-draw that
// already runs over the same data folder, and is gone (docs/architecture.md §5.31). Every app with a window
// listens at a door of its own — a socket file, on Windows a named pipe — and leaves a small file in the data
// folder that says so (door.<id>): the one that is started reads those, and knocks.
//   1. It asks every door whether that app has the drawing open: the app that has brings its window to the front
//      (the drawing stays as it is, unsaved changes and all), and that is all.
//   2. Else it asks one app — the first over the data folder (main/instance.ts), else any that answered — to
//      take the drawing: that app opens it in its window, as 開く does (it asks before unsaved work is replaced).
// A door nobody listens at (its app was killed) is taken away by whoever knocks. Nothing but "this file, please"
// can be said through a door: what the app does with it is the app's (main.ts).
// Node only, no Electron.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';

/** The file that says an app listens: door.<id>. It holds where: 'data' (a socket in the data folder), 'tmp' (in the temporary folder: the data folder's path is too long for a socket) or 'pipe' (Windows). */
const MARK = /^door\.([0-9a-f]{12})$/;
/** A socket's path is at most about this long (104 bytes with its end on macOS, 108 on Linux). */
const MAX_SOCKET_PATH = 100;
/** A request is one line of JSON, at most this long. */
const MAX_LINE = 64 * 1024;
/** How long an app that let the knock in may take to answer (it may be starting: its page not yet there). */
const ANSWER_MS = 10000;

/** What is asked: the drawing (a whole path, links followed), and whether the app is to take it when it has not got it open. */
export interface Knock { file: string; take: boolean }
/** What an app answers: it has the drawing open (and came to the front); it is the first over the data folder; it took the drawing. */
export interface DoorAnswer { has: boolean; first: boolean; taken: boolean }

const codeOf = (err: unknown): string => (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string' ? err.code : '');
const tagOf = (userData: string): string => {
  const full = path.resolve(userData);
  return createHash('sha256').update(process.platform === 'win32' ? full.toLowerCase() : full).digest('hex').slice(0, 16);
};
const tmpFolder = (userData: string): string => path.join(os.tmpdir(), `konai-${tagOf(userData).slice(0, 12)}`);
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
      answer({ file, take }).then((a) => { socket.end(`${JSON.stringify(a)}\n`); }, () => { socket.destroy(); });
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
      // (Short names, as the first app's mark has there: the temporary folder's own path is long on macOS.)
      fs.mkdirSync(tmpFolder(userData), { recursive: true, mode: 0o700 });
      if (await listen(addressOf(userData, id, 'tmp') ?? '')) where = 'tmp';
    }
    if (where === null) { server.close(); return null; }
    // It keeps no process from ending, and fails nothing later.
    server.unref();
    server.on('error', () => undefined);
    const mark = path.join(userData, `door.${id}`);
    // Listened at before it is said: whoever reads the mark is let in.
    fs.writeFileSync(mark, where);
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

/** The doors marked in `userData`: each one's mark (the file's name), where it says it lies, and where it is listened at. */
function doorsOf(userData: string): { name: string; id: string; where: string; at: string }[] {
  let names: string[];
  try { names = fs.readdirSync(userData); } catch { return []; }
  const doors = [];
  for (const name of names) {
    const id = MARK.exec(name)?.[1];
    if (!id) continue;
    let where: string;
    try { where = fs.readFileSync(path.join(userData, name), 'utf8').trim(); } catch { continue; }
    const at = addressOf(userData, id, where);
    if (at) doors.push({ name, id, where, at });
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
function forget(userData: string, door: { name: string; where: string; at: string }): void {
  try {
    fs.rmSync(path.join(userData, door.name), { force: true });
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
  for (const door of doorsOf(userData)) if (door.id !== mine && await deserted(door.at)) forget(userData, door);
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
        done({ has: 'has' in a && a.has === true, first: 'first' in a && a.first === true, taken: 'taken' in a && a.taken === true });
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
 * open and came to the front; 'taken' — one took it, to open it in its window; null — none did (none runs, or
 * none answered): the one that asked is the app that opens it.
 */
export async function knock(userData: string, file: string, ms = ANSWER_MS): Promise<'shown' | 'taken' | null> {
  const doors: { at: string; first: boolean }[] = [];
  for (const door of doorsOf(userData)) {
    const { at } = door;
    const a = await ask(at, { file, take: false }, ms);
    if (a === 'nobody') {
      // Its app is gone (killed: it took nothing away).
      forget(userData, door);
      continue;
    }
    if (a === 'silent') continue;
    if (a.has) return 'shown';
    doors.push({ at, first: a.first });
  }
  // The first app's window is the one a drawing is opened in; with none (it was killed, a second lives on), any.
  for (const door of [...doors.filter((d) => d.first), ...doors.filter((d) => !d.first)]) {
    const a = await ask(door.at, { file, take: true }, ms);
    if (typeof a === 'string') continue;
    if (a.has) return 'shown';
    if (a.taken) return 'taken';
  }
  return null;
}
