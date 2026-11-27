// Undo / redo over snapshots of the element array. Pure, no DOM.

export function createHistory(initialElements, limit = 200) {
  const snap = (els) => JSON.stringify(els);
  let past = [];
  let present = snap(initialElements);
  let future = [];
  const value = () => JSON.parse(present);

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
      if (past.length) {
        future.push(present);
        present = past.pop();
      }
      return value();
    },
    redo() {
      if (future.length) {
        past.push(present);
        present = future.pop();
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
