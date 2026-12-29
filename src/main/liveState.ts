// Live sync's two small files in the app's data folder, through which the app and an agent's MCP server tell
// each other what the drawing's file cannot say (docs/superpowers/specs/2026-12-20-live-sync-design.md §3.7):
// - live.json, written by the app: which drawing a person has open, what they have selected in it, whether they
//   have changes not yet saved. The server reads it when it describes that drawing.
// - live-agent.json, written by the server: the revisions it wrote last. The app reads it to say "the AI
//   changed" rather than "the file changed" for those.
// Paths and ids only, no drawing's content. Node only, no Electron.
import { replaceFile } from './replaceFile.ts';
import { randomBytes } from 'node:crypto';
import { renameSync, rmSync, writeFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

export const LIVE_STATE_FILE = 'live.json';
export const AGENT_WRITES_FILE = 'live-agent.json';
/** A line of live.json older than this (ms) is of an app that is gone: the app renews its line more often. */
export const LIVE_STATE_FRESH_MS = 60000;
/** At most this many selected elements are handed on, and this many of the server's writes remembered. */
export const MAX_SELECTED = 20;
const MAX_AGENT_WRITES = 8;

/** A drawing open in the app: its file (absolute), the revision the app holds, the selected elements (keys, else ids), unsaved changes, when written (ms). */
export interface LiveEntry { file: string; revision: string; selected: string[]; dirty: boolean; at: number }

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/**
 * Whether two paths are one file, as far as their writing tells: resolved by the system's rules, and without
 * regard to case where the system has none (Windows, macOS). (Both sides write real paths — see liveWatch.ts.)
 */
export function samePath(a: string, b: string, p: path.PlatformPath = path, caseless: boolean = process.platform === 'win32' || process.platform === 'darwin'): boolean {
  const x = p.resolve(a), y = p.resolve(b);
  return caseless ? x.toLowerCase() === y.toLowerCase() : x === y;
}
const same = (a: string, b: string): boolean => samePath(a, b);
/** One file, though written two ways (through a link, by Windows' short name): by their writing, else by where they really are. */
async function sameFile(a: string, b: string): Promise<boolean> {
  if (same(a, b)) return true;
  try {
    return same(await fs.realpath(a), await fs.realpath(b));
  } catch {
    return false;
  }
}

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return null;
  }
}
/** Written by a temporary file and a rename; a failure is not worth stopping for. */
async function writeJson(file: string, value: unknown): Promise<void> {
  const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    await fs.writeFile(tmp, JSON.stringify(value));
    await replaceFile(tmp, file);
  } catch {
    await fs.rm(tmp, { force: true }).catch(() => undefined);
  }
}

/**
 * The app's line is taken away at once, before this returns: for the moment the app quits, when a write that
 * goes on by itself may not be done before the process is gone (the line would be left behind until it grows old).
 */
export function clearLiveStateNow(userData: string): void {
  const file = path.join(userData, LIVE_STATE_FILE), tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify({ version: 1, drawings: [] }));
    renameSync(tmp, file);
  } catch {
    try { rmSync(tmp, { force: true }); } catch { /* nothing to take away */ }
  }
}

/** The app's line: the drawing it has open, or none (null). */
export async function writeLiveState(userData: string, entry: LiveEntry | null): Promise<void> {
  await writeJson(path.join(userData, LIVE_STATE_FILE), { version: 1, drawings: entry ? [{ ...entry, selected: entry.selected.slice(0, MAX_SELECTED) }] : [] });
}

/** What the app says of `file` (an absolute path), when it has it open and said so lately; else null. */
export async function readLiveState(userData: string | null, file: string, now: number): Promise<{ revision: string; selected: string[]; dirty: boolean } | null> {
  if (!userData) return null;
  const data = await readJson(path.join(userData, LIVE_STATE_FILE));
  const list: readonly unknown[] = isRecord(data) && Array.isArray(data.drawings) ? data.drawings : [];
  for (const v of list) {
    if (!isRecord(v) || typeof v.file !== 'string' || typeof v.at !== 'number' || now - v.at > LIVE_STATE_FRESH_MS || now < v.at - LIVE_STATE_FRESH_MS || !(await sameFile(v.file, file))) continue;
    const selected: readonly unknown[] = Array.isArray(v.selected) ? v.selected : [];
    return { revision: typeof v.revision === 'string' ? v.revision : '', selected: selected.filter((s): s is string => typeof s === 'string' && s !== '').slice(0, MAX_SELECTED), dirty: v.dirty === true };
  }
  return null;
}

/** The server wrote `revision` to `file`. */
export async function noteAgentWrite(userData: string | null, file: string, revision: string): Promise<void> {
  if (!userData) return;
  const data = await readJson(path.join(userData, AGENT_WRITES_FILE));
  const was: readonly unknown[] = isRecord(data) && Array.isArray(data.writes) ? data.writes : [];
  const kept = was.filter((w): w is { file: string; revision: string } => isRecord(w) && typeof w.file === 'string' && typeof w.revision === 'string' && !same(w.file, file));
  await writeJson(path.join(userData, AGENT_WRITES_FILE), { version: 1, writes: [...kept, { file, revision }].slice(-MAX_AGENT_WRITES) });
}

/** Whether the server wrote `revision` to `file` (the last time it wrote that file). */
export async function agentWrote(userData: string | null, file: string, revision: string): Promise<boolean> {
  if (!userData) return false;
  const data = await readJson(path.join(userData, AGENT_WRITES_FILE));
  const list: readonly unknown[] = isRecord(data) && Array.isArray(data.writes) ? data.writes : [];
  for (const w of list) if (isRecord(w) && typeof w.file === 'string' && w.revision === revision && await sameFile(w.file, file)) return true;
  return false;
}
