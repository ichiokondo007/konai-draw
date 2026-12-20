// The folder the MCP server works in — the one a drawing must lie in to be read or written — and the names a
// file cannot have on Windows. Pure: the path rules are handed in, so Windows' can be tested anywhere.
// See docs/superpowers/specs/2026-12-21-windows-design.md (W1, W7).
import path from 'node:path';

export interface StartedAs {
  argv: readonly string[];
  env: Readonly<Record<string, string | undefined>>;
  /** Where the process was started. */
  cwd: string;
  execPath: string;
  platform: string;
}
export type WorkDir = { dir: string; from: '--workdir' | 'KONAI_WORKDIR' | 'CLAUDE_PROJECT_DIR' | 'cwd' } | { error: string };

/**
 * The working folder: what the one who starts the server says (--workdir <folder>, or KONAI_WORKDIR), else the
 * project folder the client tells of (Claude Code: CLAUDE_PROJECT_DIR), else where the server was started —
 * unless that is a folder of the system or of a program (a client that knows no project starts servers there):
 * then no folder, and why.
 */
export function chooseWorkDir(as: StartedAs, p: path.PlatformPath = path): WorkDir {
  const at = as.argv.findIndex((a) => a === '--workdir' || a.startsWith('--workdir='));
  if (at >= 0) {
    const given = as.argv[at] === '--workdir' ? as.argv[at + 1] : as.argv[at].slice('--workdir='.length);
    if (!given || given.startsWith('--')) return { error: '--workdir needs a folder: --workdir <the folder to draw in>' };
    return { dir: p.resolve(as.cwd, given), from: '--workdir' };
  }
  if (as.env.KONAI_WORKDIR) return { dir: p.resolve(as.cwd, as.env.KONAI_WORKDIR), from: 'KONAI_WORKDIR' };
  if (as.env.CLAUDE_PROJECT_DIR) return { dir: p.resolve(as.cwd, as.env.CLAUDE_PROJECT_DIR), from: 'CLAUDE_PROJECT_DIR' };
  const cwd = p.resolve(as.cwd);
  const within = (root: string | undefined): boolean => {
    if (!root) return false;
    const rel = p.relative(p.resolve(root), cwd);
    return rel === '' || (!p.isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${p.sep}`));
  };
  const system = cwd === p.parse(cwd).root
    || within(p.dirname(as.execPath))
    || (as.platform === 'win32' && [as.env.SystemRoot ?? as.env.windir ?? 'C:\\Windows', as.env.ProgramFiles, as.env['ProgramFiles(x86)'], as.env.ProgramData, as.env.LOCALAPPDATA, as.env.APPDATA].some(within))
    || (as.platform === 'darwin' && ['/Applications', '/System', '/Library', '/usr'].some(within))
    || (as.platform !== 'win32' && as.platform !== 'darwin' && ['/usr', '/bin', '/opt', '/snap'].some(within));
  if (system) return { error: `konai-draw was started in ${cwd}, which is no folder to draw in: say the folder — start the server with --workdir <folder> (or set KONAI_WORKDIR)` };
  return { dir: cwd, from: 'cwd' };
}

/** Why a file of this name cannot be made on this system (Windows keeps some names and characters to itself), or null. */
export function unusableName(name: string, platform: string): string | null {
  if (platform !== 'win32') return null;
  const stem = name.split('.')[0];
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(stem)) return `Windows keeps the name ${stem} to itself: choose another name`;
  const bad = /[<>:"|?*]/.exec(name);
  if (bad) return `Windows cannot hold ${bad[0]} in a file name: choose another name`;
  if (/[. ]$/.test(name.slice(0, name.length - path.extname(name).length)) || /[. ]$/.test(name)) return 'Windows cannot hold a name that ends in a dot or a space (before its ending, too): choose another name';
  return null;
}
