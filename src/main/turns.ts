// Works on one thing, one after another: two saves to one file begun at almost the same time are written in the
// order they were asked for, so that an older drawing never ends up over a newer one; and who reads a file that is
// being written waits until it is. Works on different things do not wait for each other. Node only, no Electron.

export interface Turns {
  /** Does `work` once every work on `name` asked for before is over (however it ended). Resolves to what it gives. */
  take<T>(name: string, work: () => Promise<T>): Promise<T>;
  /** Resolves once every work on `name` asked for so far is over. */
  over(name: string): Promise<void>;
}

export function createTurns(): Turns {
  const last = new Map<string, Promise<void>>();
  return {
    take(name, work) {
      const done = (last.get(name) ?? Promise.resolve()).then(work);
      const over = done.then(() => undefined, () => undefined).then(() => { if (last.get(name) === over) last.delete(name); });
      last.set(name, over);
      return done;
    },
    over: (name) => last.get(name) ?? Promise.resolve(),
  };
}
