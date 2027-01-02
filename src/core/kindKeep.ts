// What was done by hand to a diagram, kept when it is made again from its text. The operation of a kind writes what it
// knows of: a label in a corner, a dotted line, a table's row called like another are not in the text, and would go
// back to what the kind draws. So the diagram is made twice: from its text as it was shown, and from the text as it is
// given. Where the two come out alike the text says nothing new, and what the drawing had stays — the look and the
// words of every element, and that an element was there or was not. Places are laid out anew; a size stays where
// there is room for it.
// Pure, no DOM.
import { isLinear, unbindMissing, updateBoundArrows } from './bindings.ts';
import { pairUp } from './kindBase.ts';
import { shownWords } from './kindHeld.ts';
import { canHoldLabels } from './labels.ts';
import type { Box, DrawElement, TableCell } from './types.ts';

/** What a layout decides, or what says which element it is: never taken from the drawing field by field. */
const PLACE = new Set(['id', 'type', 'key', 'seed', 'groupIds', 'x', 'y', 'width', 'height', 'points', 'handles', 'bend', 'startBinding', 'endBinding', 'columnWidths', 'rowHeights', 'cells', 'labels']);
/** A size that is not kept is told from this much of a difference on (less comes of measuring the letters elsewhere). */
const TOLD_PX = 8, TOLD_SHARE = 0.15;

type Any = Record<string, unknown>;
const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);
/** `now`, with each field of `mine` that `plain` and `now` have alike. */
function kept(mine: object, plain: object, now: object, skip: ReadonlySet<string> = new Set()): Any {
  const was = mine as Any, base = plain as Any, out: Any = { ...now };
  for (const k of new Set([...Object.keys(was), ...Object.keys(base), ...Object.keys(out)])) {
    if (skip.has(k) || !same(base[k], out[k]) || same(was[k], out[k])) continue;
    if (was[k] === undefined) delete out[k]; else out[k] = was[k];
  }
  return out;
}
const solid = (s: string | undefined): string => (s ?? '').replace(/\s+/g, '');
/**
 * A table's cells: each as it was where the text says nothing new of it, by the row it was in. Null: a row's words
 * cannot be kept. `names`: a json's table, whose first column's words are written in another table too (the row that
 * leads to it, or its own head): changed in the one, the other follows — but for one numbered only in the text.
 */
function keptCells(given: TableCell[][], plain: TableCell[][], now: TableCell[][], names: boolean): TableCell[][] | null {
  const words = (r: TableCell[]): string[] => r.map((c) => c.text), name = (r: TableCell[]): string => r[0]?.text ?? '';
  const pair = (olds: TableCell[][], news: TableCell[][]): number[] => pairUp(olds, news, [(o, n) => same(words(o), words(n)), (o, n) => name(o) === name(n), (o, n) => o.length > 1 && same(words(o).slice(1), words(n).slice(1))]);
  const follows = (was: string, is: string): boolean => names && solid(was) !== '' && solid(is) !== solid(was) && !solid(is).startsWith(`${solid(was)}(`);
  const to = pair(plain, given), mine = given.map((r, i) => (to[i] >= 0 && follows(name(r), name(plain[to[i]])) ? r.map((c, n) => (n ? c : { ...c, text: name(plain[to[i]]) })) : r)).map((r, i) => {
    // (What a cell tells of the table it leads to, "{ }" or "[2]", is the value's own.)
    const sum = /^\s*[[{].*[\]}]\s*$/, is = names && to[i] >= 0 ? plain[to[i]][1]?.text : undefined;
    return is !== undefined && r[1] && sum.test(is) && sum.test(r[1].text) ? r.map((c, n) => (n === 1 ? { ...c, text: is } : c)) : r;
  });
  if (same(plain, now)) return mine;
  const from = pair(plain, now), at = plain.map((_, i) => to.indexOf(i));
  // (A row the text did not have, and words it has otherwise than they stand, cannot be told apart from what it says now.)
  if (to.some((t, i) => t < 0 && words(mine[i]).some((w) => w.trim()))) return null;
  return now.map((row, i) => {
    const was = mine[at[from[i]]] as TableCell[] | undefined, base = plain[from[i]] as TableCell[] | undefined;
    return was && base ? row.map((cell, c) => (was[c] && base[c] ? kept(was[c], base[c], cell) as unknown as TableCell : cell)) : row;
  });
}

const hit = (a: Box, b: Box): boolean => a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;
const holds = (a: Box, b: Box): boolean => b.x >= a.x - 1 && b.y >= a.y - 1 && b.x + b.width <= a.x + a.width + 1 && b.y + b.height <= a.y + a.height + 1;
/** Whether a box may be `to` instead of `from`: it lies on, in and round the others as it did. */
const fits = (from: Box, to: Box, others: readonly Box[]): boolean => others.every((o) => (holds(from, o) ? holds(to, o) : holds(o, from) ? holds(o, to) : hit(from, o) || !hit(to, o)));

export interface Kept {
  elements: DrawElement[];
  /** What could not be kept, in words for the person ("「保存」の大きさ"). */
  lost: string[];
}

/**
 * `now` (a drawing whose diagram was made again from a new text) with what was done by hand in `mine` (the drawing
 * before), by `plain` (the same diagram made again from its text as it was). `members`: the keys of the diagram's elements.
 * `json`: it is a json's. `frames`: the keys of what is as big as what stands in it needs (a lane, a screen, a card);
 * `first`: the diagram as it was when it was made new, for what of a frame's size is a person's.
 */
export function keepHand(mine: readonly DrawElement[], plain: readonly DrawElement[], now: readonly DrawElement[], members: ReadonlySet<string>, { json = false, frames = new Set(), first = [] }: { json?: boolean; frames?: ReadonlySet<string>; first?: readonly DrawElement[] } = {}): Kept {
  const byId = (els: readonly DrawElement[]): Map<string, DrawElement> => new Map(els.map((el) => [el.id, el]));
  const wasOf = byId(mine), plainOf = byId(plain), nowOf = byId(now), lost = new Set<string>();
  const called = (el: DrawElement): string => { const words = shownWords(el).split('\n')[0].trim(); return words ? `「${words.length > 20 ? `${words.slice(0, 20)}…` : words}」` : isLinear(el) ? '文字のない線' : '文字のない箱'; };
  // What both makings put in again of what the diagram had: the person took it away (or led its line elsewhere). What both
  // took away: as it was — where another of its name was made for it, in that one's place.
  const fresh = (els: readonly DrawElement[]): Map<string, DrawElement> => new Map(els.flatMap((el) => (el.key !== undefined && !wasOf.has(el.id) ? [[el.key, el] as const] : [])));
  const plainNew = fresh(plain), nowNew = fresh(now);
  /** The element that stands for another, by the other's id; null: none does. */
  const stands = new Map<string, DrawElement | null>();
  const back: DrawElement[] = [];
  for (const el of mine) {
    if (el.key === undefined || !members.has(el.key) || plainOf.has(el.id) || nowOf.has(el.id)) continue;
    // (A line whose thing was taken away by hand goes with it.)
    if (isLinear(el) && (!el.startBinding || !el.endBinding)) {
      if (el.label) lost.add(`消した箱の線の文字${called(el)}`);
      continue;
    }
    const p = plainNew.get(el.key), n = nowNew.get(el.key);
    const alike = (o: DrawElement): boolean => (isLinear(el) && isLinear(o)) || (canHoldLabels(el) && canHoldLabels(o));
    if (p && n && alike(p) && alike(n)) { stands.set(n.id, el); plainNew.delete(el.key); continue; }
    const { key: _key, ...loose } = el;
    back.push(nowNew.has(el.key) ? loose as DrawElement : el);
  }
  for (const [key, el] of nowNew) if (!stands.has(el.id) && members.has(key) && plainNew.get(key)?.type === el.type) stands.set(el.id, null);

  const rows = new Map<string, number[]>();
  const merged = (was: DrawElement, base: DrawElement, el: DrawElement): DrawElement => {
    const out = kept(was, base, el, PLACE);
    // (A line whose row was taken out of its table leads to the table, not to the row that came there.)
    if (isLinear(was) && isLinear(base) && isLinear(el)) for (const end of ['startBinding', 'endBinding'] as const) {
      const [a, b, c] = [was[end], base[end], el[end]];
      if (a && b && c && a.elementId === b.elementId && b.elementId === c.elementId && a.row === undefined && b.row === c.row && c.row !== undefined) { const { row: _row, ...rest } = c; out[end] = rest; }
    }
    if (canHoldLabels(was)) {
      const labels = kept(was.labels ?? {}, 'labels' in base ? base.labels ?? {} : {}, 'labels' in el ? el.labels ?? {} : {});
      if (Object.keys(labels).length) out.labels = labels; else delete out.labels;
    }
    if (was.type === 'table' && base.type === 'table' && el.type === 'table') {
      const cells = keptCells(was.cells, base.cells, el.cells, json);
      if (cells) {
        out.cells = cells;
        // (With a row the text has not: what is tied to a row is tied to it where it is now.)
        if (cells.length !== el.cells.length) { const text = (r: TableCell[]): string => JSON.stringify(r.map((c) => c.text)), to = pairUp(cells, el.cells, [(o, n) => text(o) === text(n)]); rows.set(el.id, to); }
      }
      else if (!same(was.cells.map((r) => r.map((c) => c.text)), base.cells.map((r) => r.map((c) => c.text)))) lost.add(`表${called(was)}の、文に書けない行`);
      // (As many rows and columns as it had: as high and as wide as they were.)
      if (cells && same(cells, was.cells)) { out.columnWidths = was.columnWidths; out.rowHeights = was.rowHeights; out.width = was.width; out.height = was.height; }
    }
    if (was.type === 'text' && out.text === was.text && out.fontSize === was.fontSize && out.fontFamily === was.fontFamily) { out.width = was.width; out.height = was.height; }
    return out as unknown as DrawElement;
  };
  let out = now.flatMap((el): DrawElement[] => {
    const was = wasOf.get(el.id), base = plainOf.get(el.id), other = stands.get(el.id);
    if (other === null) return [];
    if (other) {
      const made = plain.find((p) => p.key === el.key && !wasOf.has(p.id));
      return [{ ...merged(other, made ?? el, { ...el, ...Object.fromEntries(Object.entries(other).filter(([k]) => !(k in el) && !PLACE.has(k))) } as DrawElement), id: other.id, type: other.type, seed: other.seed } as DrawElement];
    }
    return [was && base && was !== el && el.key !== undefined && was.key !== undefined && members.has(was.key) ? merged(was, base, el) : el];
  });
  if (rows.size) out = out.map((el) => {
    if (!isLinear(el)) return el;
    const at = (b: typeof el.startBinding): typeof el.startBinding => { const to = b?.row === undefined ? -1 : rows.get(b.elementId)?.[b.row] ?? -1; return b && to >= 0 ? { ...b, row: to } : b; };
    return { ...el, startBinding: at(el.startBinding), endBinding: at(el.endBinding) };
  });
  const ids = new Map([...stands].flatMap(([id, el]) => (el ? [[id, el.id] as const] : [])));
  if (ids.size) out = out.map((el) => {
    if (!isLinear(el)) return el;
    const led = (b: typeof el.startBinding): typeof el.startBinding => (b && ids.has(b.elementId) ? { ...b, elementId: ids.get(b.elementId) ?? b.elementId } : b);
    return { ...el, startBinding: led(el.startBinding), endBinding: led(el.endBinding) };
  });
  // Put back where they lay: each over what it lay over.
  const again = [...back, ...[...stands.values()].filter((el): el is DrawElement => !!el)];
  for (const el of mine) {
    if (!again.includes(el) && !back.some((b) => b.id === el.id)) continue;
    const here = out.findIndex((o) => o.id === el.id), put = here >= 0 ? out.splice(here, 1)[0] : back.find((b) => b.id === el.id) ?? el;
    const under = mine.slice(0, mine.indexOf(el)).reverse().find((o) => out.some((x) => x.id === o.id));
    out.splice(under ? out.findIndex((o) => o.id === under.id) + 1 : 0, 0, put);
  }

  const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1;
  const firstOf = new Map(first.flatMap((el) => (el.key === undefined ? [] : [[el.key, el] as const])));
  /** Something in the diagram is no more as big as it was made: the frames are to fit it. */
  const sized = mine.some((el) => { const was = el.key !== undefined && members.has(el.key) && !frames.has(el.key) && !isLinear(el) ? firstOf.get(el.key) : undefined; return !!was && !(near(was.width, el.width) && near(was.height, el.height)); });
  /** A frame no one gave a size: as it was made, or smaller than what stands in it needs now. */
  const followed = (was: DrawElement, base: DrawElement): boolean => frames.has(was.key ?? '') && (['width', 'height'] as const).every((side) => near(was[side], base[side]) || near(was[side], firstOf.get(was.key ?? '')?.[side] ?? NaN) || (sized && was[side] < base[side]));
  // Sizes: kept round the same middle where nothing is in the way.
  const boxes = new Map(out.filter((el) => !isLinear(el) && el.key !== undefined && members.has(wasOf.get(el.id)?.key ?? el.key)).map((el) => [el.id, { x: el.x, y: el.y, width: el.width, height: el.height }]));
  out = out.map((el) => {
    const was = wasOf.get(el.id), here = boxes.get(el.id);
    // (A table with other rows than it had is as high and wide as those are.)
    if (!was || !here || el.type === 'text' || was.type !== el.type || (el.type === 'table' && !(was.type === 'table' && was.columnWidths.length === el.columnWidths.length && was.rowHeights.length === el.rowHeights.length))) return el;
    const base = plainOf.get(el.id) ?? plain.find((p) => p.key === was.key), at = nowOf.get(el.id) ?? now.find((n) => n.key === el.key);
    if (!base || !at) return el;
    if (followed(was, base) || (near(was.width, base.width) && near(was.height, base.height)) || !near(base.width, at.width) || !near(base.height, at.height)) return el;
    const from = { x: at.x, y: at.y, width: at.width, height: at.height };
    const to = { x: Math.round(from.x + (from.width - was.width) / 2), y: Math.round(from.y + (from.height - was.height) / 2), width: was.width, height: was.height };
    const others = [...boxes].filter(([id]) => id !== el.id).map(([, b]) => b);
    // (A table's rows are as high as their words need, whatever is in the way.)
    if (fits(from, to, others) || (el.type === 'table' && same([el.width, el.height], [was.width, was.height]))) {
      boxes.set(el.id, to);
      return { ...el, ...to, ...(was.type === 'table' ? { columnWidths: was.columnWidths, rowHeights: was.rowHeights } : {}) } as DrawElement;
    }
    if ([[was.width, base.width], [was.height, base.height]].some(([a, b]) => Math.abs(a - b) > TOLD_PX && Math.abs(a - b) > b * TOLD_SHARE)) lost.add(`${called(was)}の大きさ`);
    return el;
  });
  return { elements: updateBoundArrows(unbindMissing(out)), lost: [...lost] };
}
