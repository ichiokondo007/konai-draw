// The scratch folders of the MCP server and of a render (konai-draw's throwaway profile, the picture before it
// is handed on): taken away without ever failing what they were made for, and swept when they were left
// behind. On Windows a process that has just ended may still hold a file for a moment, and a server that is
// killed by its client tidies nothing. Node only.
import fs from 'node:fs/promises';
import path from 'node:path';

/** Scratch folders are named like this (os.tmpdir()/konai-mcp-…, konai-render-…, konai-mcp-render-…, konai-mcp-export-…). */
const SCRATCH = /^konai-(mcp|render|mcp-render|mcp-export)-/;
/** Left behind longer than this (ms): of a process that is gone. */
const STALE_MS = 24 * 3600 * 1000;

type Remove = (dir: string) => Promise<void>;
/** Tried again for a while: a file may be held for a moment after its process ended. */
const removeAgain: Remove = (dir) => fs.rm(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 });

/** Take a scratch folder away. Never fails: what is left is swept another time. */
export async function tidy(dir: string, remove: Remove = removeAgain): Promise<void> {
  try {
    await remove(dir);
  } catch {
    // Left for sweepScratch.
  }
}

/** Take away the scratch folders in `tmp` that were left behind a day ago or more; how many went. */
export async function sweepScratch(tmp: string, now: number): Promise<number> {
  let names: string[];
  try {
    names = await fs.readdir(tmp);
  } catch {
    return 0;
  }
  let gone = 0;
  for (const name of names) {
    if (!SCRATCH.test(name)) continue;
    const dir = path.join(tmp, name);
    try {
      const st = await fs.stat(dir);
      if (!st.isDirectory() || now - st.mtimeMs < STALE_MS) continue;
      await fs.rm(dir, { recursive: true, force: true });
      gone++;
    } catch {
      // Another process's, or held: left.
    }
  }
  return gone;
}
