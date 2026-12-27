// Whether this konai-draw is the first one running over its data folder. A second one is not turned away (two
// drawings can be open side by side that way); it only does not take the autosaved drawing's file (main.ts
// 'reopened-file'). Electron's own single-instance lock is not used: on macOS a second app that is refused it
// never becomes ready.
//
// The first one's mark is something only a running process can hold: a socket it listens on (a named pipe on
// Windows). Whether the holder is still there is asked of the mark itself — somebody answers, or nobody does —
// and not of a process id, which the system gives to another program once the app is gone (the app would then
// count as the second for ever, its saved drawing coming back with no file at every start).
//   Windows: one pipe, named after the data folder. Only one process can make it, and it is gone with the
//     process, however that ends: nothing is ever left behind.
//   Elsewhere: a socket file in the data folder, instance.<n>.sock. An app that is killed leaves its file, which
//     nobody answers at. It is not taken away to make room (two apps doing that at once would each take the
//     other's): the next app makes the file with the next number, which only one of them can, then looks again
//     at all the others — one that answers is another konai-draw, and this one is the second — and only then
//     takes the dead ones away. Two apps started in the same moment are so never both the first.
// Node only, no Electron.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

const MARK = /^instance\.(\d+)\.sock$/;
/** The mark of konai-draw 0.9.3's main branch (a file holding a process id): no longer believed, taken away. */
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
    server.once('error', (err) => resolve(codeOf(err) === 'EADDRINUSE' ? 'taken' : 'failed'));
    server.listen(at, () => {
      // It keeps no process from ending, and fails nothing later.
      server.unref();
      server.on('error', () => undefined);
      resolve(server);
    });
  });
}

/** `emptied`: a folder made for the mark alone, taken away with it. */
interface Held { server: net.Server; file: string | null; ino: number | null; emptied?: string }

/** Windows: the pipe is made by one process only, and is gone with it. */
async function claimPipe(userData: string): Promise<Held | null> {
  const server = await listen(`\\\\.\\pipe\\konai-draw-instance-${tagOf(userData)}`);
  return typeof server === 'string' ? null : { server, file: null, ino: null };
}

/** The numbers of the marks in `dir`. */
const marksIn = (dir: string): number[] => fs.readdirSync(dir).flatMap((name) => { const m = MARK.exec(name); return m ? [Number(m[1])] : []; });

/** The socket files of `dir`: held (the first), null (another app answers: the second), or 'failed' (no socket can be made there). */
async function claimIn(dir: string): Promise<Held | null | 'failed'> {
  const at = (n: number): string => path.join(dir, `instance.${n}.sock`);
  // (Again when another app made the same file in the same moment: it is there then, and answers.)
  for (let round = 0; round < 8; round++) {
    const seen = marksIn(dir);
    for (const n of seen) if (await answers(at(n))) return null;
    // Every mark seen is of an app that is gone. They stay where they are for now: the next number is made, which
    // only one app can.
    const mine = Math.max(-1, ...seen) + 1;
    const server = await listen(at(mine));
    if (server === 'taken') continue;
    if (server === 'failed') return 'failed';
    let ino: number | null = null;
    try { ino = fs.statSync(at(mine)).ino; } catch { /* taken away already: nothing to tidy at the end */ }
    // Looked at again, now that this app's mark is there for the others to see: an app that got another number
    // (it saw other marks) answers at its own. Asked twice, a moment apart — a socket just made answers a moment later.
    const others = marksIn(dir).filter((n) => n !== mine);
    let beside = false;
    for (const n of others) beside ||= await answers(at(n));
    if (!beside && others.length) {
      await sleep(25);
      for (const n of others) beside ||= await answers(at(n));
    }
    if (beside) {
      server.close();
      return null;
    }
    // Nobody answers at them, and nobody will: no app makes a file that is there.
    for (const n of others) fs.rmSync(at(n), { force: true });
    return { server, file: at(mine), ino };
  }
  return null;
}

async function claim(userData: string): Promise<Held | null> {
  try {
    fs.mkdirSync(userData, { recursive: true });
    if (process.platform === 'win32') return await claimPipe(userData);
    const inData = await claimIn(userData);
    if (inData !== 'failed') return inData;
    // No socket can lie in the data folder (its path is too long for one, or its disk has none): in a folder of
    // this data folder's own, with the temporary files.
    const beside = path.join(os.tmpdir(), `konai-draw-${tagOf(userData)}`);
    fs.mkdirSync(beside, { recursive: true, mode: 0o700 });
    const there = await claimIn(beside);
    return there === 'failed' || there === null ? null : { ...there, emptied: beside };
  } catch {
    // The folder cannot be written: nothing else of this app's can be either. Counted as the second (the careful side).
    return null;
  }
}

/**
 * Claims the data folder for this process. `first`: no other konai-draw holds it. `release`: at the end (the
 * mark is taken away; it may be called before `first` is known, and at the process's exit).
 */
export function claimInstance(userData: string): { first: Promise<boolean>; release(): void } {
  let held: Held | null = null, released = false;
  const drop = (): void => {
    const mine = held;
    held = null;
    if (!mine) return;
    try {
      // The file is taken away only while it is this app's (closing the server takes the file of that name away).
      if (mine.file === null || (mine.ino !== null && fs.statSync(mine.file).ino === mine.ino)) mine.server.close();
      if (mine.emptied) fs.rmdirSync(mine.emptied);
    } catch { /* left: nobody answers at it, and the next app takes it away */ }
  };
  const first = claim(userData).then((got) => {
    held = got;
    if (released) drop();
    else if (got) fs.rmSync(path.join(userData, OLD_MARK), { force: true });
    return got !== null;
  }).catch(() => false);
  return { first, release: () => { released = true; drop(); } };
}
