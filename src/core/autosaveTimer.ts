// When the autosave is due (editor.ts): a moment after the last change — and, while changes go on without such a
// pause, every so often all the same: an app that dies then loses the last seconds, not all since the last pause. Pure.

export interface AutosaveTimer {
  /** Something changed. */
  changed(): void;
  /** What was written last did not come to an end: due once more, a while later. */
  again(): void;
  /** Not due any more: it is written now, or not at all. */
  stop(): void;
}

/** `run` is called `rest` ms after the last change, and no later than `most` ms after the first one not yet run for. */
export function createAutosaveTimer(run: () => void, rest: number, most: number): AutosaveTimer {
  let resting: ReturnType<typeof setTimeout> | undefined, latest: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    clearTimeout(resting);
    clearTimeout(latest);
    resting = latest = undefined;
  };
  const due = () => { stop(); run(); };
  const again = () => { latest ??= setTimeout(due, most); };
  return {
    changed() {
      clearTimeout(resting);
      resting = setTimeout(due, rest);
      again();
    },
    again,
    stop,
  };
}
