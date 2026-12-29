// The chat's places (docs/superpowers/specs/2026-12-22-chat-design.md §3.1): where the person's Claude Code may
// lie, the folder the agent works in, and the MCP server it is given. Pure: the path rules and what the disk
// holds are handed in, so that Windows' can be tested anywhere. Node only, no Electron.
import path from 'node:path';
import { MCP_NAME } from '../core/chat.ts';

/**
 * Where Claude Code may be, most likely first: what KONAI_CLAUDE says (the tests' agent; a person with it in an
 * odd place), every folder of PATH, then the places its installers use — an app started from the desktop does
 * not always have the shell's PATH.
 */
export function claudeCandidates(o: { platform: string; env: Readonly<Record<string, string | undefined>>; home: string }, p: path.PlatformPath = o.platform === 'win32' ? path.win32 : path.posix): string[] {
  const win = o.platform === 'win32';
  const names = win ? ['claude.exe', 'claude.cmd'] : ['claude'];
  const dirs = [
    ...(o.env.PATH ?? o.env.Path ?? '').split(p.delimiter).filter(Boolean),
    p.join(o.home, '.local', 'bin'),
    p.join(o.home, '.claude', 'local'),
    ...(win ? [o.env.APPDATA ? p.join(o.env.APPDATA, 'npm') : ''] : ['/usr/local/bin', '/opt/homebrew/bin', p.join(o.home, '.npm-global', 'bin')]).filter(Boolean),
  ];
  const out: string[] = o.env.KONAI_CLAUDE ? [o.env.KONAI_CLAUDE] : [];
  for (const dir of dirs) for (const name of names) {
    const file = p.join(dir, name);
    if (!out.includes(file)) out.push(file);
  }
  return out;
}

/**
 * The folder the agent works in for the drawing `file`: the nearest folder above it that is a Git repository's
 * (so that the code beside the drawing can be read without asking), else the drawing's own folder.
 */
export function workRoot(file: string, hasGit: (dir: string) => boolean, p: path.PlatformPath = path): string {
  const own = p.dirname(p.resolve(file));
  for (let dir = own; ; dir = p.dirname(dir)) {
    if (hasGit(dir)) return dir;
    if (p.dirname(dir) === dir) return own;
  }
}

/** The drawing as the agent is to name it: from the working folder, with '/' between the names. */
export function relativeDrawing(root: string, file: string, p: path.PlatformPath = path): string {
  return p.relative(root, p.resolve(file)).split(p.sep).join('/');
}

/**
 * The MCP servers the agent gets — konai-draw's alone — as --mcp-config's JSON. The server is this app's own
 * program run as plain Node.js on out/mcp.cjs (as konai-draw --mcp runs it on Windows): no window, nothing of a
 * display. It works in `workDir`, reads this app's data folder (the settings, what is selected), and starts the
 * app again for a picture (`appDir`: the app's folder when it runs from the repository, '' when installed).
 */
export function mcpConfig(o: { execPath: string; script: string; appDir: string; workDir: string; userData: string }): string {
  return JSON.stringify({
    mcpServers: {
      [MCP_NAME]: {
        command: o.execPath,
        args: [o.script, '--workdir', o.workDir],
        env: { ELECTRON_RUN_AS_NODE: '1', KONAI_USER_DATA: o.userData, KONAI_APP_DIR: o.appDir },
      },
    },
  });
}

/**
 * How Claude Code at `claude` is started: a script (the tests' agent) by this program as Node.js; a .cmd or .bat
 * (Claude Code installed with npm on Windows) through the shell, which alone can run one; anything else as it is.
 */
export function startCommand(claude: string, execPath: string): { command: string; prefix: string[]; shell: boolean; asNode: boolean } {
  const ext = path.extname(claude).toLowerCase();
  if (ext === '.mjs' || ext === '.cjs' || ext === '.js') return { command: execPath, prefix: [claude], shell: false, asNode: true };
  if (ext === '.cmd' || ext === '.bat') return { command: claude, prefix: [], shell: true, asNode: false };
  return { command: claude, prefix: [], shell: false, asNode: false };
}

/** An argument as cmd.exe takes it whole (for a .cmd started through the shell): in quotes, the quotes in it doubled; an empty one as "". */
export const cmdQuote = (arg: string): string => `"${arg.replace(/"/g, '""')}"`;

/** The files a conversation is started with, by their names in the data folder's chat/ (main/chat.ts; the two fixed names are those of konai-draw up to 0.9.7). */
export const CHAT_FILE = /^(?:mcp|prompt)(?:-\d+-\d+)?\.(?:json|txt)$/;
/**
 * What conversations of a run before left in `dir` (the data folder's chat/) is taken away: an app that ends
 * while an answer is under way leaves its conversation's files, and their names are new with every conversation.
 * For the start that is the app, before it has a window (no conversation of its own yet) — never for a start that
 * hands its drawing to the app that runs: that app's conversations are started with these files. Other files are left.
 */
export async function tidyChatFiles(dir: string, fsp: Pick<typeof import('node:fs/promises'), 'readdir' | 'rm'>): Promise<void> {
  let names: string[];
  try {
    names = await fsp.readdir(dir);
  } catch {
    return;
  }
  await Promise.all(names.filter((name) => CHAT_FILE.test(name)).map((name) => fsp.rm(path.join(dir, name), { force: true }).catch(() => undefined)));
}
