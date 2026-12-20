// Live sync: a drawing open in the app whose file is changed from outside (an agent through the MCP server, a
// sync, a checkout). The file is the copy both sides share; here is the merge that takes the file's changes
// into the open drawing without loading it anew — element by element, three ways: what the file held when the
// two last agreed (`base`), what the app holds now (`mine`), what the file holds now (`theirs`).
// Pure, no DOM. See docs/superpowers/specs/2026-12-20-live-sync-design.md §3.3, §3.4.
import { isLinear } from './bindings.ts';
import type { DrawElement } from './types.ts';

/**
 * An element as far as someone meant it: its JSON without what the app works out for itself — a text's or a
 * note's measured size, and where a line tied to shapes runs (it follows them). Two elements with one print
 * are the same to a person, though the app measured a font or led a line since the file was written.
 */
export function printOf(el: DrawElement): string {
  if (el.type === 'text' || el.type === 'note') {
    const { width: _w, height: _h, ...rest } = el;
    return canonical(rest);
  }
  if (isLinear(el) && (el.startBinding || el.endBinding)) {
    const { x: _x, y: _y, width: _w, height: _h, points: _p, ...rest } = el;
    return canonical(rest);
  }
  return canonical(el);
}

/** JSON with every object's fields in one order (an element read from a file and the same one made in the app name their fields in different orders), and nothing for a field that is undefined. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** The prints of a drawing's elements by id: what is kept of the file between two looks at it. */
export function printsOf(elements: readonly DrawElement[]): Map<string, string> {
  return new Map(elements.map((el) => [el.id, printOf(el)]));
}

/** One thing both sides changed: the app kept the person's (`mine`: null when they took it away); `theirs` is the file's (null: it took it away). */
export interface LiveConflict { id: string; key?: string; mine: DrawElement | null; theirs: DrawElement | null }

export interface LiveMerge {
  /** The drawing after the merge: unchanged elements are the very objects of `mine`. */
  elements: DrawElement[];
  /** The ids the file added, changed and took away (and the merge took over). */
  added: string[];
  changed: string[];
  removed: string[];
  /** What both changed differently: left as the person has it. */
  conflicts: LiveConflict[];
}

/**
 * The file's changes since `base` taken into `mine`. An element only the file changed is the file's; one only
 * the person changed (or added, or took away) is the person's; one both changed alike is either; one both
 * changed differently stays the person's and is listed. The order is the file's, with what the person added —
 * or kept though the file took it away — on top.
 */
export function mergeLive(base: ReadonlyMap<string, string>, mine: readonly DrawElement[], theirs: readonly DrawElement[]): LiveMerge {
  const mineById = new Map(mine.map((el) => [el.id, el]));
  const theirIds = new Set(theirs.map((el) => el.id));
  const out: DrawElement[] = [];
  const added: string[] = [], changed: string[] = [], removed: string[] = [];
  const conflicts: LiveConflict[] = [];
  const named = (el: DrawElement | null | undefined) => (el?.key === undefined ? {} : { key: el.key });
  for (const their of theirs) {
    const was = base.get(their.id), my = mineById.get(their.id);
    const theirPrint = printOf(their);
    if (was === undefined) {
      // New in the file — unless the app has one of that id too (it cannot, but then the app's stands).
      if (my) { out.push(my); continue; }
      out.push(their);
      added.push(their.id);
      continue;
    }
    if (!my) {
      // The person took it away: it stays away; said when the file changed it meanwhile.
      if (theirPrint !== was) conflicts.push({ id: their.id, ...named(their), mine: null, theirs: their });
      continue;
    }
    const myPrint = printOf(my);
    if (theirPrint === was || theirPrint === myPrint) { out.push(my); continue; }
    if (myPrint === was) {
      out.push(their);
      changed.push(their.id);
      continue;
    }
    out.push(my);
    conflicts.push({ id: their.id, ...named(my), mine: my, theirs: their });
  }
  // What the file no longer has: gone when the person left it alone; kept (on top) when they changed it, or added it.
  for (const my of mine) {
    if (theirIds.has(my.id)) continue;
    const was = base.get(my.id);
    if (was === undefined) { out.push(my); continue; }
    if (printOf(my) === was) { removed.push(my.id); continue; }
    out.push(my);
    conflicts.push({ id: my.id, ...named(my), mine: my, theirs: null });
  }
  return { elements: out, added, changed, removed, conflicts };
}

/** What changed from one drawing to another, each element by its key (else its id): for telling an agent what a person did. */
export function changesBetween(before: readonly DrawElement[], after: readonly DrawElement[]): { added: string[]; changed: string[]; removed: string[] } {
  const was = printsOf(before), now = new Set(after.map((el) => el.id));
  const name = (el: DrawElement): string => el.key ?? el.id;
  return {
    added: after.filter((el) => !was.has(el.id)).map(name),
    changed: after.filter((el) => { const p = was.get(el.id); return p !== undefined && p !== printOf(el); }).map(name),
    removed: before.filter((el) => !now.has(el.id)).map(name),
  };
}
