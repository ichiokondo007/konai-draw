// Undo / redo over snapshots of the element array. Pure, no DOM.

export interface History<T> {
  current(): T[];
  commit(elements: readonly T[]): void;
  /** Replace the present state without adding an undo step (e.g. text re-measured once its font loaded). */
  amend(elements: readonly T[]): void;
  undo(): T[];
  redo(): T[];
  canUndo(): boolean;
  canRedo(): boolean;
  reset(elements: readonly T[]): void;
}

export function createHistory<T>(initialElements: readonly T[], limit = 200): History<T> {
  const snap = (els: readonly T[]) => JSON.stringify(els);
  let past: string[] = [];
  let present = snap(initialElements);
  let future: string[] = [];
  // The snapshots are our own JSON of T[], so reading one back gives T[].
  const value = (): T[] => {
    const parsed: unknown = JSON.parse(present);
    return parsed as T[];
  };

  return {
    current: value,
    commit(elements) {
      const next = snap(elements);
      if (next === present) return;
      past.push(present);
      if (past.length > limit) past = past.slice(past.length - limit);
      present = next;
      future = [];
    },
    /** Replace the present state without adding an undo step (e.g. text re-measured once its font loaded). */
    amend(elements) {
      present = snap(elements);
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
    reset(elements) {
      past = [];
      future = [];
      present = snap(elements);
    },
  };
}
