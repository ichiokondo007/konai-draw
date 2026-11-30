// The pixel size a PNG or JPEG file claims in its header, read without decoding it. The main process checks it before
// handing a file to the decoder, so a small file that claims a huge picture (a decompression bomb) is never decoded.
// Pure: no DOM, no Node.

/** Largest side, and most pixels, of a picture the library decodes for a thumbnail. */
export const MAX_DECODE_SIDE = 16384;
export const MAX_DECODE_PIXELS = 100_000_000;

export interface PixelSize {
  width: number;
  height: number;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const u16 = (b: Uint8Array, i: number): number => (b[i] << 8) | b[i + 1];
const u32 = (b: Uint8Array, i: number): number => ((b[i] << 24) >>> 0) + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]);

/** PNG: the signature, then the IHDR chunk (length 13) with the width and height. */
function pngSize(b: Uint8Array): PixelSize | null {
  if (b.length < 24 || u32(b, 8) !== 13) return null;
  if (b[12] !== 0x49 || b[13] !== 0x48 || b[14] !== 0x44 || b[15] !== 0x52) return null;
  return { width: u32(b, 16), height: u32(b, 20) };
}

/** A start-of-frame marker: C0–CF but DHT (C4), JPG (C8) and DAC (CC). */
const isSof = (m: number): boolean => m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;
/** Markers without a length: TEM, RST0–7 (and SOI, which only comes first). */
const isStandalone = (m: number): boolean => m === 0x01 || (m >= 0xd0 && m <= 0xd8);

/** JPEG: step through the segments after SOI until a start-of-frame, which holds the height then the width. */
function jpegSize(b: Uint8Array): PixelSize | null {
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) return null;
    // Any number of 0xFF fill bytes may come before a marker.
    while (i < b.length && b[i] === 0xff) i++;
    if (i >= b.length) return null;
    const marker = b[i];
    i++;
    if (isStandalone(marker)) continue;
    // The end of the image, or the scan, before any frame: no size.
    if (marker === 0xd9 || marker === 0xda || marker === 0x00) return null;
    if (i + 2 > b.length) return null;
    const length = u16(b, i);
    if (length < 2) return null;
    if (isSof(marker)) {
      // length(2) precision(1) height(2) width(2) components(1)
      if (length < 8 || i + 7 > b.length) return null;
      return { width: u16(b, i + 5), height: u16(b, i + 3) };
    }
    i += length;
  }
  return null;
}

/** The size a PNG or JPEG claims, told apart by its first bytes (not its name); null for other data, truncated or malformed headers, or a zero side. */
export function imagePixelSize(bytes: Uint8Array): PixelSize | null {
  let size: PixelSize | null = null;
  if (bytes.length >= 8 && PNG_SIGNATURE.every((v, i) => bytes[i] === v)) size = pngSize(bytes);
  else if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) size = jpegSize(bytes);
  return size && size.width > 0 && size.height > 0 ? size : null;
}

/** The picture is small enough to decode: each side at most MAX_DECODE_SIDE, at most MAX_DECODE_PIXELS in all. */
export function fitsDecodeLimit(size: PixelSize): boolean {
  return size.width <= MAX_DECODE_SIDE && size.height <= MAX_DECODE_SIDE && size.width * size.height <= MAX_DECODE_PIXELS;
}
