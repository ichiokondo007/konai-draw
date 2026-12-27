// Live sync in the main process: the watch on the open drawing's file (see core/liveSync.ts and
// docs/superpowers/specs/2026-12-20-live-sync-design.md §3.2, §3.8). One file is watched — the one the window
// has open — by its folder (a writer that renames a new file over the old one would be lost by a watch on the
// file itself) and by a look every second (some places tell nothing: network folders, folders shared between
// systems). A tell-tale only says "look": what changed is found by reading. Node only, no Electron.
import { samePath } from './liveState.ts';
import { createHash } from 'node:crypto';
import { watch as fsWatch } from 'node:fs';
import type { FSWatcher } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parse } from '../core/scene.ts';

/** A drawing's file as it now is, when that is not what the app last saw of it. `gone`: the file is no longer there. */
export interface LiveChange { file: string; text: string; revision: string; gone: boolean }

/** A short name for a file's exact content (as the MCP server's revision: mcp/tools.ts revisionOf). */
export const revisionOfText = (text: string): string => (text ? createHash('sha256').update(text).digest('hex').slice(0, 12) : '');

/** Tell-tales that come within this time are one look. */
const SETTLE_MS = 80;

export interface LiveWatch {
  /** Watch `file`, whose content the app holds as `text`; null: watch nothing. An earlier watch ends. */
  watch(file: string | null, text: string | null): Promise<void>;
  /**
   * The app writes `text` to `file` itself (`put` does it; whether it was written): that is not a change from
   * outside. No look falls into the writing, however long it takes — it would find the file as it was before, or
   * half written — and what the app last saw is `text` only once it is written.
   * `put` is handed `justBefore`, to call at the last moment before the file is changed (when all it writes is
   * ready: writeWhole.ts): what was changed in the file from outside since the last look — while the writing
   * waited its turn, or took its time — is handed to onChange then. It is not in what the app writes, and would
   * else be written over without ever having been seen.
   */
  write(file: string, text: string, put: (justBefore: () => Promise<void>) => Promise<boolean>): Promise<boolean>;
  /** Look now: the change there is (it is then not handed to onChange too), or null. */
  look(): Promise<LiveChange | null>;
  /** The file watched, or null; and the revision the app last saw of it. */
  watched(): string | null;
  /** The watched file's real path (links followed; on Windows written as the folder writes it): what is told to the MCP server, which knows files by their real paths. */
  real(): string | null;
  known(): string;
  stop(): void;
}

export function createLiveWatch(opts: { onChange(change: LiveChange): void; pollMs?: number }): LiveWatch {
  let file: string | null = null;
  let realFile: string | null = null;
  /** The revision the app last saw (read or wrote), and the file's size and time when it was last looked at. */
  let known = '';
  let stamp = '';
  let watcher: FSWatcher | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let settle: ReturnType<typeof setTimeout> | null = null;
  /** Counts the watches: a look begun for an earlier one is thrown away. */
  let generation = 0;
  let busy: Promise<unknown> = Promise.resolve();

  function end() {
    watcher?.close();
    watcher = null;
    if (timer) clearInterval(timer);
    if (settle) clearTimeout(settle);
    timer = null;
    settle = null;
    file = null;
    realFile = null;
  }

  /** The change there is to the watched file, or null. `force`: read even when its size and time are as before. */
  async function find(force: boolean): Promise<LiveChange | null> {
    const at = file, gen = generation;
    if (!at) return null;
    let text: string;
    try {
      const st = await fs.stat(at);
      const now = `${st.size}:${st.mtimeMs}`;
      if (!force && now === stamp) return null;
      text = await fs.readFile(at, 'utf8');
      if (gen !== generation) return null;
      stamp = now;
    } catch {
      if (gen !== generation) return null;
      // Between a writer's two steps the file may be away for a moment: gone only when it is still away shortly after.
      await new Promise((r) => setTimeout(r, SETTLE_MS));
      if (gen !== generation) return null;
      try {
        await fs.stat(at);
        return null;
      } catch {
        end();
        return { file: at, text: '', revision: '', gone: true };
      }
    }
    const revision = revisionOfText(text);
    if (revision === known) return null;
    // Half written, or no drawing: not taken; the next tell-tale looks again.
    if (!parse(text).ok) { stamp = ''; return null; }
    known = revision;
    return { file: at, text, revision, gone: false };
  }
  /**
   * The last look before the app writes over the watched file: a change there is handed on (never a file that is
   * gone or half written — the app is about to write it anew). The file's size and time tell whether to read it,
   * as at every look: a save of a file nobody touched reads nothing twice.
   */
  async function lastLook(gen: number): Promise<void> {
    const at = file;
    if (!at || gen !== generation) return;
    try {
      const st = await fs.stat(at);
      const now = `${st.size}:${st.mtimeMs}`;
      if (now === stamp) return;
      const text = await fs.readFile(at, 'utf8');
      if (gen !== generation) return;
      stamp = now;
      const revision = revisionOfText(text);
      if (revision === known || !parse(text).ok) return;
      known = revision;
      opts.onChange({ file: at, text, revision, gone: false });
    } catch {
      // Not there, or not to be read: written anew.
    }
  }
  /** One look after another. */
  const queued = (force: boolean): Promise<LiveChange | null> => {
    const next = busy.then(() => find(force), () => find(force));
    busy = next.catch(() => null);
    return next;
  };
  const lookAndTell = () => { void queued(false).then((c) => { if (c) opts.onChange(c); }, () => undefined); };

  return {
    async watch(next, text) {
      end();
      generation++;
      // A look or a write of the watch before that hangs (a network gone away) does not hold this one up.
      busy = Promise.resolve();
      if (!next) return;
      file = next;
      known = revisionOfText(text ?? '');
      stamp = '';
      // The real path: a link in the way is followed, and on Windows the name comes as the folder writes it.
      const real = await fs.realpath(next).catch(() => next);
      if (file !== next) return;
      const dir = path.dirname(real), name = path.basename(real);
      realFile = real;
      // Where the system has no case in its names (Windows, macOS), none is looked at.
      const caseless = process.platform === 'win32' || process.platform === 'darwin';
      const named = (a: string, b: string): boolean => (caseless ? a.toLowerCase() === b.toLowerCase() : a === b);
      try {
        watcher = fsWatch(dir, (_event, changed) => {
          // Some systems name no file: then look anyway.
          if (changed && !named(path.basename(String(changed)), name) && !named(path.basename(String(changed)), `${name}.tmp`)) return;
          if (settle) clearTimeout(settle);
          settle = setTimeout(lookAndTell, SETTLE_MS);
        });
        watcher.on('error', () => { watcher?.close(); watcher = null; });
      } catch {
        watcher = null;
      }
      timer = setInterval(lookAndTell, opts.pollMs ?? 1000);
      timer.unref?.();
    },
    write(target, text, put) {
      if (!file || !(samePath(target, file) || (realFile !== null && samePath(target, realFile)))) return put(async () => undefined);
      const gen = generation;
      const run = async (): Promise<boolean> => {
        const ok = await put(() => lastLook(gen));
        // (Watched anew meanwhile: what the app holds of the file is what it was watched with.)
        if (ok && gen === generation) {
          known = revisionOfText(text);
          stamp = '';
        }
        return ok;
      };
      const next = busy.then(run, run);
      busy = next.catch(() => false);
      return next;
    },
    look: () => queued(true),
    watched: () => file,
    real: () => (file ? realFile ?? file : null),
    known: () => known,
    stop() {
      end();
      generation++;
    },
  };
}
