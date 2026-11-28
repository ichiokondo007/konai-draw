// Turn the bytes of a picture into a stored image entry: check, shrink if huge, and name it by content.
import { isImageMime, fitWithin, computeFileId, MAX_IMAGE_BYTES } from './core/images.ts';
import type { FileEntry, Size } from './core/types.ts';

/** A picture taken in: its id by content, its stored data and its size. */
export interface DecodedImage {
  fileId: string;
  entry: FileEntry;
  width: number;
  height: number;
}

const JPEG_QUALITY = 0.92;

function toDataURL(bytes: Uint8Array<ArrayBuffer>, mimeType: string): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return `data:${mimeType};base64,${btoa(binary)}`;
}

/** Natural size of an SVG, or 0×0 when it does not say. Loaded through <img>, so its scripts never run. */
function svgSize(bytes: Uint8Array<ArrayBuffer>): Promise<Size> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/svg+xml' }));
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve({ width: img.naturalWidth, height: img.naturalHeight }); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('画像として読めませんでした')); };
    img.src = url;
  });
}

/**
 * Bytes and type of a picture → { fileId, entry: { mimeType, dataURL }, width, height }.
 * Throws an Error with a message for the user when the picture cannot be taken in.
 */
export async function decodeImage(bytes: Uint8Array<ArrayBuffer>, mimeType: string): Promise<DecodedImage> {
  if (!isImageMime(mimeType)) throw new Error('この形式の画像は取り込めません');
  if (bytes.length > MAX_IMAGE_BYTES) throw new Error('20MB を超える画像は取り込めません');

  if (mimeType === 'image/svg+xml') {
    const { width, height } = await svgSize(bytes);
    return { fileId: await computeFileId(bytes), entry: { mimeType, dataURL: toDataURL(bytes, mimeType) }, width, height };
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes], { type: mimeType }));
  } catch {
    throw new Error('画像として読めませんでした');
  }
  const size = fitWithin(bitmap.width, bitmap.height);
  // GIFs are flattened to their first frame; huge pictures are shrunk.
  const redraw = mimeType === 'image/gif' || size.width !== bitmap.width || size.height !== bitmap.height;
  let outBytes = bytes, outType = mimeType;
  if (redraw) {
    const canvas = new OffscreenCanvas(size.width, size.height);
    const octx = canvas.getContext('2d');
    // NOTE(types): getContext can return null; the old code then failed here with a TypeError, as this does.
    if (!octx) throw new TypeError('2D canvas is not available');
    octx.drawImage(bitmap, 0, 0, size.width, size.height);
    outType = mimeType === 'image/jpeg' ? 'image/jpeg' : 'image/png';
    const blob = await canvas.convertToBlob({ type: outType, quality: JPEG_QUALITY });
    outBytes = new Uint8Array(await blob.arrayBuffer());
  }
  bitmap.close();
  return {
    fileId: await computeFileId(outBytes),
    entry: { mimeType: outType, dataURL: toDataURL(outBytes, outType) },
    width: size.width,
    height: size.height,
  };
}
