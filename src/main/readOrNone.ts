// A file the app keeps and writes anew from what it holds: read, or none — and a file that is there and cannot be
// read (no permission, held by another program) is neither: thrown, so that it is not written over as if it were
// empty. Node only.
import fs from 'node:fs/promises';

/** `file`'s text; null: there is no such file. Anything else that keeps it from being read is thrown. */
export async function readOrNone(file: string): Promise<string | null> {
  try {
    return await fs.readFile(file, 'utf8');
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') return null;
    throw err;
  }
}
