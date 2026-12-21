// Undo / redo over snapshots of the element array. Pure, no DOM.
// A step may carry something beside the elements (`meta`: what a drawing remembers of its kinds), which comes
// back with the step when it is undone or done again.

export interface History<T, M = undefined> {
  current(): T[];
  /** A new step — unless the elements are as they are: then only what goes with the present step is told anew. */
  commit(elements: readonly T[], meta?: M): void;
  /** Replace the present state without adding an undo step (e.g. text re-measured once its font loaded). */
  amend(elements: readonly T[], meta?: M): void;
  undo(): T[];
  redo(): T[];
  canUndo(): boolean;
  canRedo(): boolean;
  reset(elements: readonly T[], meta?: M): void;
  /** What goes with the present step. */
  meta(): M | undefined;
}

export function createHistory<T, M = undefined>(initialElements: readonly T[], limit = 200, initialMeta?: M): History<T, M> {
  interface Step { els: string; meta: M | undefined }
  const snap = (els: readonly T[]) => JSON.stringify(els);
  let past: Step[] = [];
  let present: Step = { els: snap(initialElements), meta: initialMeta };
  let future: Step[] = [];
  // The snapshots are our own JSON of T[], so reading one back gives T[].
  const value = (): T[] => {
    const parsed: unknown = JSON.parse(present.els);
    return parsed as T[];
  };

  return {
    current: value,
    commit(elements, meta) {
      const next = snap(elements);
      if (next === present.els) {
        if (meta !== undefined) present = { els: next, meta };
        return;
      }
      past.push(present);
      if (past.length > limit) past = past.slice(past.length - limit);
      present = { els: next, meta: meta === undefined ? present.meta : meta };
      future = [];
    },
    /** Replace the present state without adding an undo step (e.g. text re-measured once its font loaded). */
    amend(elements, meta) {
      present = { els: snap(elements), meta: meta === undefined ? present.meta : meta };
    },
    undo() {
      const prev = past.pop();
      if (prev !== undefined) {
        future.push(present);
        present = prev;
      }
      return value();
    },
    redo() {
      const next = future.pop();
      if (next !== undefined) {
        past.push(present);
        present = next;
      }
      return value();
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    reset(elements, meta) {
      past = [];
      future = [];
      present = { els: snap(elements), meta };
    },
    meta: () => present.meta,
  };
}
