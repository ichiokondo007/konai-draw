// The pictures behind image elements: their stored data and the decoded <img> for drawing.
import type { FileEntry, Files } from './core/types.ts';

/** A picture ready to draw, or why it cannot be drawn yet. */
export type ImageLookup = HTMLImageElement | 'loading' | 'missing';

/** What drawing needs: the picture for an image element's fileId. */
export interface ImageSource {
  get(fileId: string): ImageLookup;
}

export interface ImageStore extends ImageSource {
  add(fileId: string, entry: FileEntry): void;
  replaceAll(next: Files): void;
  files(): Files;
  whenLoaded(fileIds: readonly string[]): Promise<void>;
}

interface Decoded {
  img: HTMLImageElement;
  status: 'loading' | 'ready' | 'missing';
  done: Promise<void>;
}

/**
 * `onLoad` runs whenever a picture finishes loading or fails, so the canvas can redraw.
 * Entries are only ever added, never changed: undo can bring back an element whose data is still here.
 */
export function createImageStore(onLoad: () => void): ImageStore {
  let files: Files = {};
  const decoded = new Map<string, Decoded>();

  function decode(fileId: string): Decoded {
    const entry = files[fileId];
    const img = new Image();
    const record: Decoded = {
      img,
      status: 'loading',
      done: new Promise((resolve) => {
        img.onload = () => { record.status = 'ready'; resolve(); onLoad(); };
        img.onerror = () => { record.status = 'missing'; resolve(); onLoad(); };
      }),
    };
    img.src = entry.dataURL;
    decoded.set(fileId, record);
    return record;
  }

  return {
    add(fileId, entry) {
      if (files[fileId]) return;
      files = { ...files, [fileId]: entry };
    },
    replaceAll(next) {
      files = { ...next };
      decoded.clear();
    },
    files: () => files,
    get(fileId) {
      if (!files[fileId]) return 'missing';
      const record = decoded.get(fileId) ?? decode(fileId);
      return record.status === 'ready' ? record.img : record.status;
    },
    async whenLoaded(fileIds) {
      await Promise.all(fileIds.filter((id) => files[id]).map((id) => (decoded.get(id) ?? decode(id)).done));
    },
  };
}
