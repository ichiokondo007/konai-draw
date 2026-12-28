// Whether this konai-draw is the first one running over its data folder. Only the first becomes the app: a
// start that finds the folder held brings the app that holds it to the front — or hands it the drawing it was
// started with — and is gone (main.ts: `handedOver`, main/door.ts). Two apps over one folder would write one
// autosave, and the one closed last would do away with the other's unsaved drawing unasked. Electron's own
// single-instance lock is not used: on macOS a second app that is refused it never becomes ready.
//
// The first one's mark is something only a running process can hold: a socket it listens on (a named pipe on
// Windows). Whether the holder is still there is asked of the mark itself — somebody answers, or nobody does —
// and not of a process id, which the system gives to another program once the app is gone (the app would then
// count as the second for ever, its saved drawing coming back with no file at every start).
//   Windows: one pipe, named after the data folder. Only one process can make it, and it is gone with the
//     process, however that ends: nothing is ever left behind.
//   Elsewhere: every app listens on a socket file of its own, with a name no other has (instance.<random>.sock),
//     and the first is the one whose socket's name stands in the file instance.first. That file is made only
//     where there is none (which one app alone can do). One left by an app that was killed names a socket
//     nobody answers at — and nobody ever will, the name being used once: it is taken away, by one app at a
//     time (the folder instance.breaking is held meanwhile) and only while it still names that socket. Two apps
//     started in the same moment over a mark left behind are so never both the first.
// Node only, no Electron.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';

/** The name of an app's own socket file. */
const SOCKET = /^instance\.[0-9a-f]{12}\.sock$/;
/** The file that names the first app's socket. */
const FIRST = 'instance.first';
/** Held (a folder) by the one app that takes a dead mark away. */
const BREAKING = 'instance.breaking';
/**
 * A breaking held longer than this is of an app that was killed in that very moment. So is one whose time lies
 * further than this in the future: the clock was set back since (one that stayed would make every start the
 * second, for ever). One held by an app that runs is made and taken away within a moment, its time the present.
 */
const BREAKING_STALE_MS = 5000;
/** A socket file nobody answers at is tidied away when it is this old (one just made may not listen yet). */
const ORPHAN_MS = 60000;
/** The mark of konai-draw 0.9.4 (a file holding a process id): no longer believed, taken away. */
const OLD_MARK = 'instance.lock';
/** A socket's path is at most about this long (104 bytes with its end on macOS, 108 on Linux). */
const MAX_SOCKET_PATH = 100;

const codeOf = (err: unknown): string => (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string' ? err.code : '');
const sleep = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
/** The data folder as a short name (for what cannot lie in it). */
const tagOf = (userData: string): string => {
  const full = path.resolve(userData);
  return createHash('sha256').update(process.platform === 'win32' ? full.toLowerCase() : full).digest('hex').slice(0, 16);
};

/**
 * Where the marks of `userData` lie when they cannot lie in it (its path is too long for a socket, its disk has
 * none, or it cannot be written): a folder of this data folder's own, with the temporary files.
 * (Short names: the temporary folder's own path is long on macOS.)
 */
export const marksBeside = (userData: string): string => path.join(os.tmpdir(), `konai-${tagOf(userData).slice(0, 12)}`);
/**
 * Whether `dir` is a folder of this user's own that nobody else can write into. The temporary folder is shared:
 * a folder of that name may have been made there by somebody else, who could then leave a mark in it that keeps
 * konai-draw from ever starting — or answer in the app's place. What is found in such a folder is not believed,
 * and nothing is put there. (Windows has no such folder: its marks are pipes.)
 */
export function isOwnFolder(dir: string): boolean {
  try {
    const st = fs.lstatSync(dir);
    return st.isDirectory() && (typeof process.getuid !== 'function' || st.uid === process.getuid()) && (process.platform === 'win32' || (st.mode & 0o022) === 0);
  } catch {
    return false;
  }
}

/** Whether somebody listens at `at`. Not known (no answer either way, no right to ask): taken as yes — the careful side. */
function answers(at: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect(at);
    const done = (yes: boolean): void => { clearTimeout(timer); socket.destroy(); resolve(yes); };
    const timer = setTimeout(() => done(true), 2000);
    socket.once('connect', () => done(true));
    // Nobody listens (the file of an app that is gone), nothing is there, or it is no socket at all.
    socket.once('error', (err) => done(!['ECONNREFUSED', 'ENOENT', 'ENOTSOCK'].includes(codeOf(err))));
  });
}

/** Listens at `at`: the server; 'taken' when something is there already; 'failed' when it cannot be done here. */
function listen(at: string): Promise<net.Server | 'taken' | 'failed'> {
  return new Promise((resolve) => {
    if (process.platform !== 'win32' && Buffer.byteLength(at) > MAX_SOCKET_PATH) { resolve('failed'); return; }
    // Whoever asks is answered by being let in, and let go.
    const server = net.createServer((socket) => { socket.on('error', () => undefined); socket.destroy(); });
    // (Windows: a pipe of that name that may not be made is somebody's — another's, with other rights.)
    server.once('error', (err) => resolve(codeOf(err) === 'EADDRINUSE' || (process.platform === 'win32' && ['EACCES', 'EPERM'].includes(codeOf(err))) ? 'taken' : 'failed'));
    server.listen(at, () => {
      // It keeps no process from ending, and fails nothing later.
      server.unref();
      server.on('error', () => undefined);
      resolve(server);
    });
  });
}

/** `first`: the file naming this app's socket (null on Windows). `emptied`: a folder made for the mark alone, taken away with it. */
interface Held { server: net.Server; first: string | null; name: string; emptied?: string }

/**
 * What became of a claim: held (the first); 'second' — another konai-draw holds the folder; 'unknown' — no mark
 * can be made here at all (the folder cannot be written, no socket can be had, the folder with the temporary
 * files is not this user's own), so nothing says another does.
 */
type Claim = Held | 'second' | 'unknown';

/** Windows: the pipe is made by one process only, and is gone with it. */
async function claimPipe(userData: string): Promise<Claim> {
  const server = await listen(`\\\\.\\pipe\\konai-draw-instance-${tagOf(userData)}`);
  return typeof server !== 'string' ? { server, first: null, name: '' } : server === 'taken' ? 'second' : 'unknown';
}

const readOr = (file: string): string | null => { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } };

/** Makes `file` with `text`, only where there is none: false when it is there. (All of it at once where the disk can, so that no reader finds it half written.) */
function createOnly(file: string, text: string, tmp: string): boolean {
  try {
    fs.writeFileSync(tmp, text);
    try {
      fs.linkSync(tmp, file);
      return true;
    } catch (err) {
      if (codeOf(err) === 'EEXIST') return false;
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  } catch { /* no second name for a file on this disk: made the plain way */ }
  try {
    fs.writeFileSync(file, text, { flag: 'wx' });
    return true;
  } catch (err) {
    if (codeOf(err) === 'EEXIST') return false;
    throw err;
  }
}

/**
 * The socket files of `dir`: held (the first), 'second' (another app answers, or the mark could not be had in all
 * the rounds: asked again by whoever needs to know), 'unknown' (it went wrong on the way), or 'failed' (no socket can be made there).
 */
async function claimIn(dir: string): Promise<Claim | 'failed'> {
  const name = `instance.${randomBytes(6).toString('hex')}.sock`, mine = path.join(dir, name);
  const first = path.join(dir, FIRST), breaking = path.join(dir, BREAKING);
  // Listened on before its name is written anywhere: whoever reads the name is answered.
  const server = await listen(mine);
  if (typeof server === 'string') return 'failed';
  const second = (): 'second' => { server.close(); return 'second'; };
  try {
    for (let round = 0; round < 60; round++) {
      if (createOnly(first, name, `${mine}.tmp`)) {
        // Socket files left by apps that were killed while they were the second: tidied away, once they are old.
        for (const other of fs.readdirSync(dir)) {
          if (!SOCKET.test(other) || other === name) continue;
          try {
            if (Date.now() - fs.statSync(path.join(dir, other)).mtimeMs > ORPHAN_MS && !(await answers(path.join(dir, other)))) fs.rmSync(path.join(dir, other), { force: true });
          } catch { /* gone meanwhile */ }
        }
        return { server, first, name };
      }
      let holder = readOr(first);
      // Gone meanwhile (its app ended): asked again.
      if (holder === null) continue;
      if (!SOCKET.test(holder)) {
        // Maybe just being written (a disk where it cannot be made all at once): looked at again in a moment.
        await sleep(30);
        if (readOr(first) !== holder) continue;
      } else if (await answers(path.join(dir, holder))) {
        return second();
      }
      // Nobody answers at the socket named, and nobody will (its name is used once; no sense is no name at all):
      // the mark is of an app that is gone. Taken away by one app at a time, and only while it is still that mark
      // — another app may have taken it away and made its own by now.
      try {
        fs.mkdirSync(breaking);
      } catch {
        try { if (Math.abs(Date.now() - fs.statSync(breaking).mtimeMs) > BREAKING_STALE_MS) fs.rmdirSync(breaking); } catch { /* gone meanwhile */ }
        await sleep(10 + Math.random() * 20);
        continue;
      }
      try {
        if (readOr(first) === holder) {
          fs.rmSync(first, { force: true });
          if (SOCKET.test(holder)) fs.rmSync(path.join(dir, holder), { force: true });
        }
      } finally {
        fs.rmdirSync(breaking);
      }
    }
    return second();
  } catch {
    server.close();
    return 'unknown';
  }
}

async function claim(userData: string): Promise<Claim> {
  try {
    fs.mkdirSync(userData, { recursive: true });
    if (process.platform === 'win32') return await claimPipe(userData);
    const inData = await claimIn(userData);
    if (inData !== 'failed') return inData;
    // No socket can lie in the data folder (its path is too long for one, or its disk has none): in a folder of
    // this data folder's own, with the temporary files.
    const beside = marksBeside(userData);
    fs.mkdirSync(beside, { recursive: true, mode: 0o700 });
    // (Somebody else's folder, or one others can write into: a mark found there is anybody's — it says nothing.)
    if (!isOwnFolder(beside)) return 'unknown';
    const there = await claimIn(beside);
    return there === 'failed' ? 'unknown' : typeof there === 'string' ? there : { ...there, emptied: beside };
  } catch {
    // The folder cannot be written: nothing else of this app's can be either.
    return 'unknown';
  }
}

/** A mark's time this far ahead of the clock (ms) is still the present. */
const HELD_AHEAD_MS = 2000;
/**
 * Since when the first app over `userData` has held it (ms, by the time its mark was made), where that can be
 * told: null on Windows (a pipe has no time), with no mark there, and when the time lies in the future (the
 * clock was set back since). Whether that app is still there is not said by this: `claimInstance` asks.
 */
export function heldSince(userData: string, now: number = Date.now()): number | null {
  if (process.platform === 'win32') return null;
  for (const dir of [userData, marksBeside(userData)]) {
    try {
      if (dir !== userData && !isOwnFolder(dir)) continue;
      const at = fs.statSync(path.join(dir, FIRST)).mtimeMs;
      // (A disk's time may be a moment ahead of the clock's — it is kept finer, and by another count: not the future.)
      return at <= now + HELD_AHEAD_MS ? Math.min(at, now) : null;
    } catch { /* no mark there */ }
  }
  return null;
}

/**
 * Claims the data folder for this process. `first`: no other konai-draw holds it, and this one does (false also
 * when no mark could be made: the careful side for what only the first may do). `state` tells the two apart:
 * 'second' — another konai-draw holds the folder; 'unknown' — no mark can be made here, so nothing is known of
 * another (such a start is not kept from being the app: it would never start at all). `release`: at the end (the
 * mark is taken away; it may be called before `first` is known, and at the process's exit).
 */
export function claimInstance(userData: string): { first: Promise<boolean>; state: Promise<'first' | 'second' | 'unknown'>; release(): void } {
  let held: Held | null = null, released = false;
  const drop = (): void => {
    const mine = held;
    held = null;
    if (!mine) return;
    try {
      // The mark first (only while it names this app), then the socket it names: never a mark nobody answers at.
      if (mine.first !== null && readOr(mine.first) === mine.name) fs.rmSync(mine.first, { force: true });
      mine.server.close();
      if (mine.emptied) fs.rmdirSync(mine.emptied);
    } catch { /* left: nobody answers at it, and the next app takes it away */ }
  };
  const state = claim(userData).then((got) => {
    if (typeof got === 'string') return got;
    held = got;
    if (released) drop();
    else fs.rmSync(path.join(userData, OLD_MARK), { force: true });
    return 'first' as const;
  }).catch(() => 'unknown' as const);
  return { first: state.then((s) => s === 'first'), state, release: () => { released = true; drop(); } };
}
