// The pictures behind image elements: their stored data and the decoded <img> for drawing.

/**
 * `onLoad` runs whenever a picture finishes loading or fails, so the canvas can redraw.
 * Entries are only ever added, never changed: undo can bring back an element whose data is still here.
 */
export function createImageStore(onLoad) {
  let files = {};
  /** fileId → { img, status: 'loading' | 'ready' | 'missing', done: Promise } */
  const decoded = new Map();

  function decode(fileId) {
    const entry = files[fileId];
    const img = new Image();
    const record = { img, status: 'loading' };
    record.done = new Promise((resolve) => {
      img.onload = () => { record.status = 'ready'; resolve(); onLoad(); };
      img.onerror = () => { record.status = 'missing'; resolve(); onLoad(); };
    });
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
