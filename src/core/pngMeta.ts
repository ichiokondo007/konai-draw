// What a PNG says of itself beside its picture: its size, and two things konai-draw writes into the pictures it
// exports — a mark that it made the file (so that it may write over it again, and over nothing else), and the
// drawing the picture was made of (so that the picture can be opened and changed). Only the chunks are handled
// here; the drawing's text is compressed and read by the caller (zlib is not for the pure core).
// Pure, no DOM, no Node. See docs/superpowers/specs/2026-12-20-mcp-export-design.md §3.2, §3.3.

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** The text chunk that says who wrote the file, and what konai-draw writes there. */
const MARK_KEYWORD = 'Software';
export const EXPORT_MARK = 'konai-draw';
/** The keyword of the chunk that carries the drawing (iTXt, compressed). */
const CARRIED_KEYWORD = 'konai-draw';
/** A drawing the app puts into a picture is at most this long (its text, before it is compressed; as a drawing's file may be). */
export const MAX_CARRIED = 200 * 1024 * 1024;

export interface PngChunk { type: string; data: Uint8Array }

let table: Uint32Array | null = null;
/** The CRC a PNG chunk ends with (of its type and data). */
export function crc32(bytes: Uint8Array, start = 0xffffffff): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let c = start;
  for (const b of bytes) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export const isPng = (bytes: Uint8Array): boolean => bytes.length >= 8 && SIGNATURE.every((b, i) => bytes[i] === b);

const u32 = (bytes: Uint8Array, at: number): number => ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;

/** The chunks of a PNG in their order; null when it is no PNG or ends before its end. */
export function pngChunks(bytes: Uint8Array): PngChunk[] | null {
  if (!isPng(bytes)) return null;
  const out: PngChunk[] = [];
  let at = 8;
  while (at + 12 <= bytes.length) {
    const length = u32(bytes, at);
    if (at + 12 + length > bytes.length) return null;
    const type = String.fromCharCode(bytes[at + 4], bytes[at + 5], bytes[at + 6], bytes[at + 7]);
    out.push({ type, data: bytes.subarray(at + 8, at + 8 + length) });
    at += 12 + length;
    if (type === 'IEND') return out;
  }
  return null;
}

/** The picture's size in pixels, from its header. */
export function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  const head = pngChunks(bytes)?.[0];
  return head && head.type === 'IHDR' && head.data.length >= 8 ? { width: u32(head.data, 0), height: u32(head.data, 4) } : null;
}

function build(chunks: readonly PngChunk[]): Uint8Array {
  const out = new Uint8Array(8 + chunks.reduce((n, c) => n + 12 + c.data.length, 0));
  out.set(SIGNATURE, 0);
  let at = 8;
  for (const c of chunks) {
    const n = c.data.length;
    out.set([n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff], at);
    const typed = new Uint8Array(4 + n);
    for (let i = 0; i < 4; i++) typed[i] = c.type.charCodeAt(i);
    typed.set(c.data, 4);
    out.set(typed, at + 4);
    const crc = crc32(typed);
    out.set([crc >>> 24, (crc >>> 16) & 0xff, (crc >>> 8) & 0xff, crc & 0xff], at + 8 + n);
    at += 12 + n;
  }
  return out;
}

const latin = (s: string): number[] => [...s].map((ch) => ch.charCodeAt(0) & 0xff);
/** The keyword a text chunk begins with (up to its first zero byte; PNG allows 79). Somebody else's chunk may be of any length: no more of it is read. */
const keywordOf = (data: Uint8Array): string => { const head = data.subarray(0, 80), end = head.indexOf(0); return String.fromCharCode(...(end < 0 ? head : head.subarray(0, end))); };
const isMark = (c: PngChunk): boolean => c.type === 'tEXt' && keywordOf(c.data) === MARK_KEYWORD && String.fromCharCode(...c.data.subarray(MARK_KEYWORD.length + 1, MARK_KEYWORD.length + 1 + EXPORT_MARK.length)) === EXPORT_MARK;
const isCarried = (c: PngChunk): boolean => c.type === 'iTXt' && keywordOf(c.data) === CARRIED_KEYWORD;

/** Whether konai-draw exported this PNG (it carries the mark). A file that is no whole PNG is not. */
export function isExportOfOurs(bytes: Uint8Array): boolean {
  return pngChunks(bytes)?.some(isMark) ?? false;
}

/** The PNG with the mark of a konai-draw export (once), right after its header. The bytes as they are when it is no PNG. */
export function withMark(bytes: Uint8Array): Uint8Array {
  const chunks = pngChunks(bytes);
  if (!chunks || chunks.some(isMark)) return bytes;
  const mark: PngChunk = { type: 'tEXt', data: new Uint8Array([...latin(MARK_KEYWORD), 0, ...latin(EXPORT_MARK)]) };
  return build([chunks[0], mark, ...chunks.slice(1)]);
}

/** The PNG carrying `deflated` (a drawing's text, zlib-compressed) — in place of one it carried before. */
export function withCarried(bytes: Uint8Array, deflated: Uint8Array): Uint8Array {
  const chunks = pngChunks(bytes);
  if (!chunks) return bytes;
  // iTXt: keyword, 0, compressed (1), method (0), language "", 0, translated keyword "", 0, the text.
  const data = new Uint8Array(CARRIED_KEYWORD.length + 5 + deflated.length);
  data.set(latin(CARRIED_KEYWORD), 0);
  data.set([0, 1, 0, 0, 0], CARRIED_KEYWORD.length);
  data.set(deflated, CARRIED_KEYWORD.length + 5);
  const rest = chunks.filter((c) => !isCarried(c));
  return build([...rest.slice(0, -1), { type: 'iTXt', data }, rest[rest.length - 1]]);
}

/** The compressed text of the drawing a PNG carries; null when it carries none. */
export function readCarried(bytes: Uint8Array): Uint8Array | null {
  const c = pngChunks(bytes)?.find(isCarried);
  if (!c) return null;
  const at = CARRIED_KEYWORD.length + 1;
  if (c.data[at] !== 1 || c.data[at + 1] !== 0) return null;
  // Past the language and the translated keyword (both end with a zero byte).
  const lang = c.data.indexOf(0, at + 2), translated = lang < 0 ? -1 : c.data.indexOf(0, lang + 1);
  return translated < 0 ? null : c.data.subarray(translated + 1);
}
