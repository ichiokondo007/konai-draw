// Stacking order: the element array is drawn first to last, so later means on top. Pure, no DOM.

/** Anything with an id; the order functions only look at ids. */
type HasId = { id: string };

export function bringToFront<T extends HasId>(elements: readonly T[], ids: ReadonlySet<string>): T[] {
  return [...elements.filter((el) => !ids.has(el.id)), ...elements.filter((el) => ids.has(el.id))];
}

export function sendToBack<T extends HasId>(elements: readonly T[], ids: ReadonlySet<string>): T[] {
  return [...elements.filter((el) => ids.has(el.id)), ...elements.filter((el) => !ids.has(el.id))];
}

/** Each picked element swaps with the unpicked one right above it; a block already on top stays. */
export function bringForward<T extends HasId>(elements: readonly T[], ids: ReadonlySet<string>): T[] {
  const out = [...elements];
  for (let i = out.length - 2; i >= 0; i--) {
    if (ids.has(out[i].id) && !ids.has(out[i + 1].id)) [out[i], out[i + 1]] = [out[i + 1], out[i]];
  }
  return out;
}

/** Each picked element swaps with the unpicked one right below it; a block already at the bottom stays. */
export function sendBackward<T extends HasId>(elements: readonly T[], ids: ReadonlySet<string>): T[] {
  const out = [...elements];
  for (let i = 1; i < out.length; i++) {
    if (ids.has(out[i].id) && !ids.has(out[i - 1].id)) [out[i], out[i - 1]] = [out[i - 1], out[i]];
  }
  return out;
}

/** True when some picked element has an unpicked one above it. */
export function canRaise(elements: readonly HasId[], ids: ReadonlySet<string>): boolean {
  const last = elements.findLastIndex((el) => !ids.has(el.id));
  return last > 0 && elements.slice(0, last).some((el) => ids.has(el.id));
}

/** True when some picked element has an unpicked one below it. */
export function canLower(elements: readonly HasId[], ids: ReadonlySet<string>): boolean {
  const first = elements.findIndex((el) => !ids.has(el.id));
  return first >= 0 && elements.slice(first + 1).some((el) => ids.has(el.id));
}
