// The settings file on disk (see core/settings.ts), without Electron: read with what is wrong passed over, and
// written whole by a temporary file and a rename, keeping what this version does not know. Used by the main
// process (the library's list, the settings window).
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
  let text: string;
  try {
    const st = await fs.stat(file);
    if (st.size > MAX_SETTINGS_BYTES) return { raw: null, settings: emptySettings(), error: 'the file is too large' };
    text = await fs.readFile(file, 'utf8');
  } catch {
    return { raw: null, settings: emptySettings(), error: null };
  }
  const r = parseSettingsText(text);
  return r.ok ? { raw: r.raw, settings: readSettings(r.raw), error: null } : { raw: null, settings: emptySettings(), error: r.error };
}

/** Write `settings` over what the file holds now (read again just before, so what others wrote meanwhile in fields unknown here is kept). */
export async function writeSettingsFile(file: string, settings: Settings): Promise<void> {
  const now = await readSettingsFile(file);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    await fs.writeFile(tmp, settingsText(now.raw, settings));
    await replaceFile(tmp, file);
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => undefined);
    throw err;
  }
}
