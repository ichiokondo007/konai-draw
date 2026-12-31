// 最近使ったファイル: the drawings' files saved or opened last, the newest first (main/recent.ts keeps them; the
// menu and the list of drafts show them). Pure: what goes into the list, and what its files are called there.

export const RECENT_MAX = 5;
/** `path`: the file as the person opened or saved it. `key`: what tells one file from another (its real path; on Windows in small letters). */
export interface RecentFile { path: string; key: string }
/** One of them as the list of drafts shows it. `open`: a window has it open. */
export interface RecentShown { path: string; open: boolean }

/** Only a drawing's own file is listed (not a .json, nor a picture that carries a drawing). */
export const isRecentFile = (file: string): boolean => /\.konai$/i.test(file);

const same = (a: RecentFile, b: RecentFile): boolean => a.key === b.key || a.path === b.path;

/** The list with `file` at its head: listed once, the oldest dropped. */
export const withRecent = (list: readonly RecentFile[], file: RecentFile): RecentFile[] => [file, ...list.filter((f) => !same(f, file))].slice(0, RECENT_MAX);

/** What the file of the list holds; null: it is no such list. What is wrong in it is passed over. */
export function readRecent(text: string): RecentFile[] | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const files: unknown = raw && typeof raw === 'object' && 'files' in raw ? raw.files : null;
  if (!Array.isArray(files)) return null;
  const list: RecentFile[] = [];
  for (const f of files as readonly unknown[]) {
    if (!f || typeof f !== 'object' || !('path' in f) || typeof f.path !== 'string') continue;
    // (A whole path: /…, C:\…, \\server\….)
    if (!/^(\/|[A-Za-z]:[\\/]|\\\\)/.test(f.path) || f.path.includes('\0') || !isRecentFile(f.path)) continue;
    const file = { path: f.path, key: 'key' in f && typeof f.key === 'string' ? f.key : f.path };
    if (!list.some((g) => same(g, file))) list.push(file);
  }
  return list.slice(0, RECENT_MAX);
}
export const recentText = (list: readonly RecentFile[]): string => JSON.stringify({ version: 1, files: list });

/** A text of at most `max` letters: its middle left out (a name's end tells as much as its beginning). */
function shortened(text: string, max: number): string {
  const letters = [...text];
  if (letters.length <= max) return text;
  const tail = Math.floor((max - 1) / 2);
  return `${letters.slice(0, max - 1 - tail).join('')}…${letters.slice(-tail).join('')}`;
}

/**
 * What the files are called in the menu: the name; where two would read the same, with as much of the folder as tells
 * them apart (`a.konai — 仕事/2027`). Long names and folders are shortened, as far as they still differ.
 */
export function recentLabels(paths: readonly string[]): string[] {
  // (One line, and nothing that turns the direction of the writing round.)
  const parts = paths.map((p) => p.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').split(/[\\/]/).filter(Boolean));
  const name = (i: number, max: number): string => shortened(parts[i].at(-1) ?? '', max);
  const depth = Math.max(0, ...parts.map((p) => p.length - 1));
  return paths.map((path, i) => {
    const alike = paths.map((_p, j) => j).filter((j) => name(j, 40).toLowerCase() === name(i, 40).toLowerCase());
    if (alike.length === 1) return name(i, 40);
    for (const max of [40, 80, 160, Infinity]) {
      for (let n = 1; n <= depth; n++) {
        const label = (j: number): string => `${name(j, max)} — ${shortened(parts[j].slice(0, -1).slice(-n).join('/') || '/', max)}`;
        if (new Set(alike.map(label)).size === alike.length) return label(i);
      }
    }
    return path;
  });
}
