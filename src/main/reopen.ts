// The file a drawing the app kept by itself belongs to, looked at when the drawing comes back (core/reopen.ts,
// docs/architecture.md §5.10): the file as it is now — as the app last saw it, changed since, gone, not to be
// read. A work's own note of its file is in its meta.json (main/works.ts).
// Also here: the note konai-draw up to 0.9.6 kept beside its one autosave (autosave-file.json). It names the
// file, the revision of it the drawing was last in step with (what was opened, saved, or taken in from outside),
// whether the drawing had unsaved changes — and the autosave it speaks of: a note left over from another
// autosave (a crash between the two writes, an older konai-draw writing the autosave alone) is not believed.
// That note is only read now, when the old autosave is taken in as a work (main/works.ts `importOld`).
// Node only, no Electron.
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { replaceFile } from './replaceFile.ts';
import { revisionOfText } from './liveWatch.ts';
import type { ReopenedFile } from '../core/reopen.ts';

export const REOPEN_FILE = 'autosave-file.json';

/**
 * Written with the autosave `autosaveText`: its file (null: it has none — the note is taken away). As konai-draw
 * up to 0.9.6 wrote it: the app itself no longer does (it writes nothing of the old autosave); the tests write
 * the old note with it.
 */
export async function noteAutosaveFile(userData: string, autosaveText: string, link: { file: string; revision: string; dirty: boolean } | null): Promise<void> {
  const at = path.join(userData, REOPEN_FILE);
  if (!link) {
    await fs.rm(at, { force: true });
    return;
  }
  await fs.writeFile(`${at}.tmp`, JSON.stringify({ file: link.file, revision: link.revision, dirty: link.dirty, autosave: revisionOfText(autosaveText) }));
  await replaceFile(`${at}.tmp`, at);
}

/** A drawing's file is at most this long (as a drawing put into a picture: core/pngMeta.ts MAX_CARRIED). */
export const MAX_REOPEN_BYTES = 200 * 1024 * 1024;
/** How long the file may take to be read at the start: one that does not answer (a folder on a network that is away, a drive that sleeps) must not hold the start up. */
export const REOPEN_TIMEOUT_MS = 2500;

/** `work`, or 'late' when it is not done in `ms`. (The work goes on by itself; what it gives then is dropped.) */
function within<T>(work: Promise<T>, ms: number): Promise<T | 'late'> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve('late'), ms);
    work.then((v) => { clearTimeout(timer); resolve(v); }, (err: unknown) => { clearTimeout(timer); reject(err); });
  });
}

// The file is read by a program of its own (this same program, run as plain Node.js), not in the app: a read that
// never answers cannot be taken back, and one left behind in the app keeps the app from ending when its window
// is closed (the process waits for its reads at the very end). The other program can be stopped: when the time
// is over it is killed, and nothing is left (so it is when the app ends first). It says "ok", "gone" or "unreadable" in a first line; after "ok"
// come the file's bytes. `look`: it looks at the file before it reads (a plain file, not too long).
const READER = `const fs = require('fs');
const [file, max, look] = process.argv.slice(-3);
let head = 'ok', body = null;
try {
  if (look === '1') { const st = fs.statSync(file); if (!st.isFile() || st.size > Number(max)) head = 'unreadable'; }
  if (head === 'ok') body = fs.readFileSync(file);
} catch (err) {
  head = err && (err.code === 'ENOENT' || err.code === 'ENOTDIR') ? 'gone' : 'unreadable';
}
process.stdout.write(head + '\\n');
if (body) process.stdout.write(body);`;

type Read = { text: string } | 'gone' | 'unreadable' | 'late' | 'failed';

/** `file` read by the other program, within `ms`. 'late': no answer in time (the program is killed). 'failed': the program could not be run. */
function readOutside(file: string, maxBytes: number, look: boolean, ms: number, exec: string): Promise<Read> {
  return new Promise((resolve) => {
    let over = false;
    const chunks: Buffer[] = [];
    const done = (got: Read): void => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      resolve(got);
    };
    const child = spawn(exec, ['-e', READER, '--', file, String(maxBytes), look ? '1' : '0'], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
    });
    const timer = setTimeout(() => {
      done('late');
      child.kill('SIGKILL');
    }, ms);
    // The app ends while the file is still being read (its window closed in those first seconds): the program is
    // stopped with it. Left to itself it would stay for as long as the file does not answer — and with it, for an
    // AppImage, the mount it runs from.
    const stop = (): void => { child.kill('SIGKILL'); };
    const ended = (): void => { process.removeListener('exit', stop); };
    process.once('exit', stop);
    child.stdout?.on('data', (chunk: Buffer) => { chunks.push(chunk); });
    child.on('error', () => { ended(); done('failed'); });
    child.on('close', (code) => {
      ended();
      const all = Buffer.concat(chunks), end = all.indexOf(10);
      const head = end < 0 ? '' : all.subarray(0, end).toString('latin1');
      if (code !== 0 || !['ok', 'gone', 'unreadable'].includes(head)) done('failed');
      else done(head === 'ok' ? { text: all.subarray(end + 1).toString('utf8') } : head === 'gone' ? 'gone' : 'unreadable');
    });
  });
}

/** `file` read here, in the app: only when the other program cannot be run. (A read that never answers stays behind.) */
async function readHere(file: string, maxBytes: number, look: boolean, ms: number): Promise<Read> {
  const read = async (): Promise<Read> => {
    if (look) {
      const st = await fs.stat(file);
      if (!st.isFile() || st.size > maxBytes) return 'unreadable';
    }
    return { text: await fs.readFile(file, 'utf8') };
  };
  try {
    return await within(read(), ms);
  } catch (err) {
    return isGone(err) ? 'gone' : 'unreadable';
  }
}

const isGone = (err: unknown): boolean => !!err && typeof err === 'object' && 'code' in err && (err.code === 'ENOENT' || err.code === 'ENOTDIR');

/** A drawing's note of its file: the path, the revision of the file the drawing was last in step with, and whether it had unsaved changes. */
export interface FileNote { file: string; revision: string; dirty: boolean }

export interface ReadLimits { timeoutMs?: number; maxBytes?: number; stat?: (file: string) => Promise<{ isFile(): boolean; size: number }>; exec?: string }

/** The old autosave's note, when it speaks of the autosave `autosaveText` (as it lies on the disk); null: none that is believed. */
export async function autosaveNote(userData: string, autosaveText: string): Promise<FileNote | null> {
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
  return { file, revision, dirty: !('dirty' in note) || note.dirty !== false };
}

/**
 * The file a drawing's note names, looked at now.
 * Not to be read ('unreadable', as against 'gone' — no such file): no access, no plain file (a folder, a pipe),
 * longer than a drawing may be, or no answer within the time allowed.
 * `limits` (for the tests): `stat` looks at the file in the other program's place; `exec` is the program run to read it.
 */
export async function fileAsItIs({ file, revision, dirty }: FileNote, limits: ReadLimits = {}): Promise<ReopenedFile> {
  const until = Date.now() + (limits.timeoutMs ?? REOPEN_TIMEOUT_MS), maxBytes = limits.maxBytes ?? MAX_REOPEN_BYTES;
  const left = (): number => Math.max(1, until - Date.now());
  const read = async (): Promise<Read> => {
    // Looked at before it is read: reading a pipe would wait for its writer, a huge file would be read whole.
    if (limits.stat) {
      try {
        const st = await within(limits.stat(file), left());
        if (st === 'late') return 'late';
        if (!st.isFile() || st.size > maxBytes) return 'unreadable';
      } catch (err) {
        return isGone(err) ? 'gone' : 'unreadable';
      }
    }
    const outside = await readOutside(file, maxBytes, !limits.stat, left(), limits.exec ?? process.execPath);
    return outside === 'failed' ? readHere(file, maxBytes, !limits.stat, left()) : outside;
  };
  const got = await read();
  if (typeof got === 'string') return { file, dirty, found: got === 'gone' ? 'gone' : 'unreadable', text: null };
  return { file, dirty, found: revisionOfText(got.text) === revision ? 'same' : 'changed', text: got.text };
}

/** The file of the old autosave `autosaveText` (as it lies on the disk), looked at now; null when it has none. */
export async function reopenedFile(userData: string, autosaveText: string, limits: ReadLimits = {}): Promise<ReopenedFile | null> {
  const note = await autosaveNote(userData, autosaveText);
  return note ? fileAsItIs(note, limits) : null;
}
