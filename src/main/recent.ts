// 最近使ったファイル on disk (core/recent.ts): recent.json in the data folder, written whole by a temporary file and a
// rename. Kept for convenience only: nothing here throws, and nothing waits for it. The files listed are never
// looked at here but when one is chosen (`createLook`): a folder that does not answer holds no menu up. No Electron.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { replaceFile } from './replaceFile.ts';
import { readRecent, recentText, withRecent } from '../core/recent.ts';
import type { RecentFile } from '../core/recent.ts';

const MAX_BYTES = 1024 * 1024;

export interface Recent {
  /** The list as it is known now. */
  list(): readonly RecentFile[];
  /** Whether `file` is, or was in this run, in the list: the page may name no other. */
  knows(file: string): boolean;
  load(): Promise<void>;
  add(file: RecentFile): Promise<void>;
  remove(file: string): Promise<void>;
  /** Resolves once what was asked for so far is written (or could not be). */
  settled(): Promise<void>;
}

/** `changed` is told whenever the list is another one. */
export function createRecent(file: string, changed: () => void): Recent {
  let list: readonly RecentFile[] = [];
  const known = new Set<string>();
  /** The last write failed: the list here is newer than the file's. */
  let unwritten = false;
  let last: Promise<void> = Promise.resolve();

  async function onDisk(): Promise<RecentFile[] | null> {
    try {
      return (await fs.stat(file)).size > MAX_BYTES ? null : readRecent(await fs.readFile(file, 'utf8'));
    } catch {
      return null;
    }
  }
  function take(next: readonly RecentFile[]): void {
    const was = recentText(list);
    list = next;
    for (const f of next) known.add(f.path);
    if (recentText(next) !== was) changed();
  }
  async function write(next: readonly RecentFile[]): Promise<void> {
    const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`;
    try {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(tmp, recentText(next));
      await replaceFile(tmp, file);
      unwritten = false;
    } catch {
      unwritten = true;
      await fs.rm(tmp, { force: true }).catch(() => undefined);
    }
  }
  /** One change after another, each made to what the file holds then (another konai-draw may have written it). */
  function change(how: (list: readonly RecentFile[]) => readonly RecentFile[]): Promise<void> {
    last = last.then(async () => {
      const disk = unwritten ? null : await onDisk();
      const next = how(disk ?? list);
      take(next);
      if (!disk || recentText(disk) !== recentText(next)) await write(next);
    }).catch(() => undefined);
    return last;
  }
  return {
    list: () => list,
    knows: (f) => known.has(f),
    load: () => (last = last.then(async () => take(await onDisk() ?? list)).catch(() => undefined)),
    add: (f) => change((now) => withRecent(now, f)),
    remove: (f) => change((now) => now.filter((g) => g.path !== f)),
    settled: () => last,
  };
}

/** How long a chosen file is given to say that it is there. */
export const LOOK_MS = 5000;
/** How many looks may be unanswered: each holds one of the few threads Node does its file work on. */
const LOOKS = 2;
/** `real`: where the file really is (null: not known). */
export interface Look { look: 'there' | 'gone' | 'silent'; real: string | null }

/** Whether a file is there; 'silent': no answer in time. Anything but "there is no such file" counts as there (opening it says what is wrong). */
export function createLook(realPath: (file: string) => Promise<string>, ms: number = LOOK_MS): (file: string) => Promise<Look> {
  const asked = new Map<string, Promise<Look>>();
  return (file) => {
    let answer = asked.get(file);
    if (!answer) {
      if (asked.size >= LOOKS) return Promise.resolve({ look: 'silent', real: null });
      answer = realPath(file).then((real): Look => ({ look: 'there', real }), (err: NodeJS.ErrnoException): Look => ({ look: err?.code === 'ENOENT' || err?.code === 'ENOTDIR' ? 'gone' : 'there', real: null }));
      asked.set(file, answer);
      void answer.then(() => asked.delete(file));
    }
    const mine = answer;
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ look: 'silent', real: null }), ms);
      void mine.then((look) => { clearTimeout(timer); resolve(look); });
    });
  };
}
