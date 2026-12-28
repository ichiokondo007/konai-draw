// A folder taken away once a process is gone: the throwaway profile of `konai-draw --konai-render` when nobody
// else takes it away (main.ts). The process cannot do it itself: what it removes at its end, Chromium writes
// again while it shuts down (its preferences, its caches — or, with nothing to write, the empty folder). So a
// small helper is left behind, which belongs to nobody: it waits for the process to be gone, removes the folder
// and ends. It holds nothing of the process (no input, no output), and the process does not wait for it: the
// process ends as it would without it. Where no helper can be started, the folder is left, as before (the MCP
// server sweeps such folders a day later: mcp/scratch.ts).
// Node only, no Electron.
import { spawn } from 'node:child_process';

/** How long the helper waits for the process to be gone before it removes the folder anyway (ms). */
const GONE_WITHIN_MS = 10000;
/** Removed once more this much later (ms): what a helper of the process wrote at its own end. */
const AGAIN_MS = 1000;

// Elsewhere than on Windows: the system's shell (a program that is always there, and not this app's own — an
// AppImage's is gone with the app). $1: the folder, $2: the process, $3: how much later it is removed once more (s).
const SH = `i=0; while kill -0 "$2" 2>/dev/null && [ "$i" -lt ${GONE_WITHIN_MS / 100} ]; do sleep 0.1; i=$((i+1)); done; rm -rf -- "$1"; sleep "$3"; rm -rf -- "$1"`;
// Windows: this program itself, as plain Node.js (as the MCP server is started there). A file there may be held
// a moment longer by a program that has just ended: tried again for a while, and then left.
const JS = `const fs = require('node:fs'); const [dir, pid, again] = process.argv.slice(-3); const from = Date.now();
const gone = () => { try { process.kill(Number(pid), 0); return false; } catch (err) { return err.code !== 'EPERM'; } };
const remove = () => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); } catch { /* left */ } };
const wait = () => { if (gone() || Date.now() - from > ${GONE_WITHIN_MS}) { remove(); setTimeout(remove, Number(again)); } else setTimeout(wait, 100); };
wait();`;

/**
 * `dir` is removed, with all that is in it, once the process `pid` is gone. Returns at once, and never throws:
 * false when no helper could be started (the folder is then left). `again`: how much later it is removed once
 * more (ms; another for the tests alone, which wait for what is written in between).
 */
export function removeOnceGone(dir: string, pid: number = process.pid, again: number = AGAIN_MS): boolean {
  try {
    const helper = process.platform === 'win32'
      ? spawn(process.execPath, ['-e', JS, '--', dir, String(pid), String(again)], { detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
      : spawn('/bin/sh', ['-c', SH, 'sh', dir, String(pid), String(again / 1000)], { detached: true, stdio: 'ignore' });
    // (No shell here, or no right to start one: told later, when nobody listens any more.)
    helper.on('error', () => undefined);
    helper.unref();
    return helper.pid !== undefined;
  } catch {
    return false;
  }
}
