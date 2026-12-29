// A file put in place of another by a rename — how the app and the MCP server write, so that a reader never
// sees half a file. On Windows the rename fails while another program holds the file (a virus scanner, a
// sync of the folder, an indexer, an editor): mostly for a moment, so it is tried again; when the file stays
// held, the reason is said in plain words. Node only. See docs/superpowers/specs/2026-12-21-windows-design.md (W3).
import fs from 'node:fs/promises';
import path from 'node:path';

/** The waits between the tries (ms): 0.77 s in all. */
const WAITS = [20, 50, 100, 200, 400];
const HELD = new Set(['EPERM', 'EBUSY', 'EACCES']);
const codeOf = (err: unknown): string => (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string' ? err.code : '');

/**
 * `tmp` renamed to `file` (written over what is there). Tried again while the file is held; when it stays
 * held, or the rename fails otherwise, `tmp` is taken away (not with `keep`: it is of use where it is) and the
 * failure thrown — `file` is as it was.
 */
export async function replaceFile(tmp: string, file: string, how: { rename?: (from: string, to: string) => Promise<void>; wait?: (ms: number) => Promise<void>; keep?: boolean } = {}): Promise<void> {
  const rename = how.rename ?? fs.rename, wait = how.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let i = 0; ; i++) {
    try {
      await rename(tmp, file);
      return;
    } catch (err) {
      const code = codeOf(err);
      if (HELD.has(code) && i < WAITS.length) {
        await wait(WAITS[i]);
        continue;
      }
      if (!how.keep) await fs.rm(tmp, { force: true }).catch(() => undefined);
      if (HELD.has(code)) throw Object.assign(new Error(`${path.basename(file)} is held by another program (${code}): close it there, or wait a moment, and try again`), { code });
      throw err;
    }
  }
}
