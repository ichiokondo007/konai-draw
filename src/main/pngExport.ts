// What konai-draw writes into every PNG it exports — from the app's PNG で書き出し and from the MCP server's
// export alike (see core/pngMeta.ts for the chunks): the mark that it made the file, and the drawing the picture
// was made of, compressed; and the drawing taken back out of such a PNG. Node only (zlib), no Electron.
import { deflateSync, inflateSync } from 'node:zlib';
import { readCarried, withCarried, withMark } from '../core/pngMeta.ts';

/** A PNG as konai-draw exports it: marked, and carrying `drawing` (a .konai text) when there is one to carry. */
export function exportBytes(png: Uint8Array, drawing: string | null): Uint8Array {
  const marked = withMark(png);
  return drawing === null ? marked : withCarried(marked, new Uint8Array(deflateSync(Buffer.from(drawing, 'utf8'))));
}

/** The drawing (a .konai text) a PNG carries; null when it carries none, or it cannot be read. */
export function carriedDrawing(png: Uint8Array): string | null {
  const packed = readCarried(png);
  if (!packed) return null;
  try {
    return inflateSync(packed).toString('utf8');
  } catch {
    return null;
  }
}
