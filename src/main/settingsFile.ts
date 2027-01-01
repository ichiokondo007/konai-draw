// The settings file on disk (see core/settings.ts), without Electron: read with what is wrong passed over, and
// written whole by a temporary file and a rename, keeping what this version does not know. Used by the main
// process (the library's list, the settings window).
import { readOrNone } from './readOrNone.ts';
import { replaceFile } from './replaceFile.ts';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { emptySettings, parseSettingsText, readSettings, settingsText } from '../core/settings.ts';
import type { Settings } from '../core/settings.ts';

/** A settings file larger than this is taken as broken. */
const MAX_SETTINGS_BYTES = 5 * 1024 * 1024;

export interface SettingsOnDisk {
  /** The file as it was read (null: none, or one that cannot be read). */
  raw: Record<string, unknown> | null;
  settings: Settings;
  /** Why the file could not be read; null when it was, or when there is none. */
  error: string | null;
}

export async function readSettingsFile(file: string): Promise<SettingsOnDisk> {
  const none = (error: string | null): SettingsOnDisk => ({ raw: null, settings: emptySettings(), error });
  let text: string | null;
  try {
    const st = await fs.stat(file).catch(() => null);
    if (st && st.size > MAX_SETTINGS_BYTES) return none('the file is too large');
    text = await readOrNone(file);
  } catch (err) {
    // (There, and not to be read: not the same as none — what it holds is not to be written over.)
    return none(err instanceof Error ? err.message : String(err));
  }
  if (text === null) return none(null);
  const r = parseSettingsText(text);
  return r.ok ? { raw: r.raw, settings: readSettings(r.raw), error: null } : { raw: null, settings: emptySettings(), error: r.error };
}

/** What is being written to each file: one change after another, each on what the one before it left. */
const writing = new Map<string, Promise<unknown>>();

/**
 * The settings file changed: read just now, given to `change`, and what that gives written over it (what is
 * unknown here is kept). One at a time, so two windows do not write over each other. A file that cannot be read is
 * left alone: thrown, with why. `then`: done once it is written, before the next change.
 */
export function changeSettingsFile(file: string, change: (now: Settings) => Settings | Promise<Settings>, then?: (written: Settings) => Promise<void>): Promise<void> {
  const done = (writing.get(file) ?? Promise.resolve()).then(async () => {
    const now = await readSettingsFile(file);
    if (now.error) throw new Error(`settings.json を読めないため、書き込みません: ${now.error}`);
    const next = await change(now.settings), text = settingsText(now.raw, next);
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`;
    try {
      await fs.writeFile(tmp, text);
      await replaceFile(tmp, file);
    } catch (err) {
      await fs.rm(tmp, { force: true }).catch(() => undefined);
      throw err;
    }
    await then?.(next);
  });
  writing.set(file, done.catch(() => undefined));
  return done;
}
