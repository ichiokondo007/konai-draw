// Image import logic: types, sizes, placement, file ids. Pure, no DOM.
import type { DrawElement, Files, Point, Size } from './types.ts';

export type ImageMime = 'image/png' | 'image/jpeg' | 'image/svg+xml' | 'image/gif' | 'image/webp';
export const IMAGE_MIME_TYPES: readonly ImageMime[] = ['image/png', 'image/jpeg', 'image/svg+xml', 'image/gif', 'image/webp'];
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_IMAGE_SIDE = 4096;
export const FALLBACK_IMAGE_SIZE = 200;
/** Share of the visible area a newly placed image may take up. */
const VIEW_SHARE = 0.8;

export function isImageMime(type: unknown): type is ImageMime {
  const known: readonly unknown[] = IMAGE_MIME_TYPES;
  return known.includes(type);
}

/** Shrink so the long side is at most `max`, keeping the aspect ratio. */
export function fitWithin(width: number, height: number, max: number = MAX_IMAGE_SIDE): Size {
  const long = Math.max(width, height);
  if (long <= max) return { width, height };
  const k = max / long;
  return { width: Math.round(width * k), height: Math.round(height * k) };
}

const usable = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

/** Size to place an image at: its natural size, shrunk to fit 80% of the visible area. */
export function placementSize(natural: Partial<Size> | null | undefined, visible: Size): Size {
  const width = natural?.width, height = natural?.height;
  if (!usable(width) || !usable(height)) {
    return { width: FALLBACK_IMAGE_SIZE, height: FALLBACK_IMAGE_SIZE };
  }
  const k = Math.min(1, (VIEW_SHARE * visible.width) / width, (VIEW_SHARE * visible.height) / height);
  return { width: width * k, height: height * k };
}

/** Top-left corners: the i-th image is centred on `center` moved by i*step both ways. */
export function placeImages(sizes: readonly Size[], center: Point, step = 20): { x: number; y: number }[] {
  return sizes.map((s, i) => ({ x: center[0] + i * step - s.width / 2, y: center[1] + i * step - s.height / 2 }));
}

/** First 40 hex digits of the SHA-256 of the bytes. */
export async function computeFileId(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
}

/** Copy of `files` without the entries no image element refers to. */
export function pruneFiles(files: Files, elements: readonly DrawElement[]): Files {
  const used = new Set(elements.filter((el) => el.type === 'image').map((el) => el.fileId));
  return Object.fromEntries(Object.entries(files).filter(([id]) => used.has(id)));
}
