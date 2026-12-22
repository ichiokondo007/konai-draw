// Live sync: a drawing open in the app whose file is changed from outside (an agent through the MCP server, a
// sync, a checkout). The file is the copy both sides share; here is the merge that takes the file's changes
// into the open drawing without loading it anew — element by element, three ways: what the file held when the
// two last agreed (`base`), what the app holds now (`mine`), what the file holds now (`theirs`).
// Pure, no DOM. See docs/superpowers/specs/2026-12-20-live-sync-design.md §3.3, §3.4.
import { isLinear, updateBoundArrows } from './bindings.ts';
import type { DrawElement } from './types.ts';

/**
 * An element as far as someone meant it: its JSON without what the app works out for itself — a text's or a
 * note's measured size, and where a line tied to shapes runs (it follows them; a curve shaped by hand keeps its points and handles). Two elements with one print
 * are the same to a person, though the app measured a font or led a line since the file was written.
 */
export function printOf(el: DrawElement): string {
  if (el.type === 'text' || el.type === 'note') {
    const { width: _w, height: _h, ...rest } = el;
    return canonical(rest);
  }
  if (isLinear(el) && (el.startBinding || el.endBinding)) {
    const { x, y, width: _w, height: _h, points, handles, ...rest } = el;
    if (!handles) return canonical(rest);
    // A curve shaped by hand: its points between the ends and its handles are a person's; an end follows its
    // shape, and its handle's tip stays where it was put — so the tip is told as a place, not as far from the end.
    const near = (v: number) => Math.round(v * 100) / 100;
    const last = points.length - 1;
    const shape = points.map(([px, py], i) => {
      const h = handles[i] ?? null;
      if (i > 0 && i < last) return [near(x + px), near(y + py), h];
      const [dx, dy] = !h ? [0, 0] : i === 0 ? [h[2], h[3]] : [h[0], h[1]];
      return dx || dy ? [near(x + px + dx), near(y + py + dy)] : null;
    });
    return canonical({ ...rest, shape });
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
/** An element that differs from its print of before only in having been given a key. */
function keyOnly(el: DrawElement, was: string): boolean {
  if (el.key === undefined) return false;
  const { key: _key, ...rest } = el;
  return printOf(rest as DrawElement) === was;
}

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
    // The person's only change is a key given to it (the Mermaid pane names what it writes about): the file's change is taken, the key stays.
    if (keyOnly(my, was) && their.key === undefined) {
      out.push({ ...their, key: my.key });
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
    if (printOf(my) === was || keyOnly(my, was)) { removed.push(my.id); continue; }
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

// ---- How a change is shown (stage 3): what merely moved, and the order in which what was added appears ----

/** A move seen: less is put right on the spot. */
export const MOVE_SEEN = 4;
/** One element's appearing (ms), the time between two, a line after its ends, the whole at most; more elements than REVEAL_MANY come all at once, in REVEAL_AT_ONCE ms. */
export const REVEAL = { each: 120, gap: 60, lineAfter: 40, max: 1200, many: 150, atOnce: 200, least: 8 } as const;

/** Where and how big an element stands. */
export interface Place { x: number; y: number; width: number; height: number }
export interface Move { id: string; from: Place; to: Place }

export const placeOf = (el: DrawElement): Place => ({ x: el.x, y: el.y, width: el.width, height: el.height });
/** An element's print without its place: equal for the same thing standing elsewhere. */
function printUnplaced(el: DrawElement, sized: boolean): string {
  const { x: _x, y: _y, ...rest } = el;
  if (sized) return printOf({ ...rest, x: 0, y: 0 } as DrawElement);
  const { width: _w, height: _h, ...unsized } = rest;
  return printOf({ ...unsized, x: 0, y: 0, width: 0, height: 0 } as DrawElement);
}
const within = (a: DrawElement, b: DrawElement): boolean => a !== b && a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height;

/**
 * Of the elements a change changed (`ids`), those that merely stand elsewhere than before — nothing else of
 * them differs; a shape that holds others (a frame) may have another size too. `moved`: by MOVE_SEEN px and
 * more (or with another size); `still`: by less — not worth showing as a move, nor as a change.
 */
export function movedOnly(before: readonly DrawElement[], after: readonly DrawElement[], ids: readonly string[]): { moved: Move[]; still: string[] } {
  const was = new Map(before.map((el) => [el.id, el])), now = new Map(after.map((el) => [el.id, el]));
  const moved: Move[] = [], still: string[] = [];
  for (const id of ids) {
    const b = was.get(id), a = now.get(id);
    if (!b || !a) continue;
    // (A text's size is the app's own measure: it says nothing.)
    const sameSize = a.type === 'text' || a.type === 'note' || (a.width === b.width && a.height === b.height);
    // Another size counts as a move only for a shape that holds things (a frame grows round what moved in it).
    const frame = !sameSize && !isLinear(a) && after.some((el) => within(el, a));
    if (!sameSize && !frame) continue;
    if (printUnplaced(a, sameSize) !== printUnplaced(b, sameSize)) continue;
    if (sameSize && Math.hypot(a.x - b.x, a.y - b.y) < MOVE_SEEN) still.push(id);
    else moved.push({ id, from: placeOf(b), to: placeOf(a) });
  }
  return { moved, still };
}

/**
 * Of the elements a change changed (`ids`), those that were reworked and stand elsewhere too (by MOVE_SEEN px and
 * more) — a box reworded by a diagram that was then laid out again. Each is carried to its place as its new
 * self: from where it stood, its middle on the old middle, in its new size all the way. Not lines (a tied line
 * is led by its shapes), and not what merely moved (see movedOnly).
 */
export function carriedMoves(before: readonly DrawElement[], after: readonly DrawElement[], ids: readonly string[]): Move[] {
  const was = new Map(before.map((el) => [el.id, el])), now = new Map(after.map((el) => [el.id, el]));
  const merely = movedOnly(before, after, ids);
  const quiet = new Set([...merely.moved.map((v) => v.id), ...merely.still]);
  const out: Move[] = [];
  for (const id of ids) {
    const b = was.get(id), a = now.get(id);
    if (!b || !a || quiet.has(id) || isLinear(a) || isLinear(b)) continue;
    if (Math.hypot(a.x - b.x, a.y - b.y) < MOVE_SEEN) continue;
    out.push({ id, from: { x: b.x + (b.width - a.width) / 2, y: b.y + (b.height - a.height) / 2, width: a.width, height: a.height }, to: placeOf(a) });
  }
  return out;
}

/**
 * When each element a change added appears, in ms from the start: the boxes (and loose lines and texts) one
 * after another along the drawing's flow (`direction`: left to right for LR / RL, else top down), a line tied
 * to boxes a little after both its ends, a shape that holds added things with the first of them. `each`: how
 * long one takes to appear; `total`: when all are there — never more than REVEAL.max (the times are drawn
 * together), and more than REVEAL.many elements come all at once.
 */
export function revealPlan(added: readonly DrawElement[], all: readonly DrawElement[], direction: string | null): { at: Map<string, number>; each: number; total: number } {
  const at = new Map<string, number>();
  if (!added.length) return { at, each: REVEAL.each, total: 0 };
  if (added.length > REVEAL.many) {
    for (const el of added) at.set(el.id, 0);
    return { at, each: REVEAL.atOnce, total: REVEAL.atOnce };
  }
  const across = direction === 'LR' || direction === 'RL';
  const tied = (el: DrawElement) => isLinear(el) && (!!el.startBinding || !!el.endBinding);
  // Frames: shapes that hold other added things. They come with the first thing in them.
  const holds = new Map<string, DrawElement[]>();
  for (const el of added) {
    if (isLinear(el) || el.type === 'text' || el.type === 'note') continue;
    const inside = added.filter((o) => !tied(o) && within(o, el));
    if (inside.length) holds.set(el.id, inside);
  }
  const first = added.filter((el) => !tied(el) && !holds.has(el.id))
    .sort((a, b) => (across ? a.x - b.x || a.y - b.y : a.y - b.y || a.x - b.x));
  first.forEach((el, i) => at.set(el.id, i * REVEAL.gap));
  // A frame inside a frame waits for the inner one's first thing: the outermost are settled last.
  for (const [id, inside] of [...holds].sort((a, b) => a[1].length - b[1].length)) at.set(id, Math.min(...inside.map((o) => at.get(o.id) ?? 0)));
  const addedIds = new Set(added.map((el) => el.id));
  for (const el of added) {
    if (!tied(el) || !isLinear(el)) continue;
    const ends = [el.startBinding?.elementId, el.endBinding?.elementId].filter((id): id is string => id !== undefined && addedIds.has(id));
    at.set(el.id, ends.length ? Math.max(...ends.map((id) => at.get(id) ?? 0)) + REVEAL.lineAfter : 0);
  }
  for (const el of added) if (!at.has(el.id)) at.set(el.id, 0);
  void all;
  const last = Math.max(...at.values());
  if (last + REVEAL.each > REVEAL.max) {
    // Drawn together: the same order, all there by REVEAL.max.
    const scale = (REVEAL.max - REVEAL.each) / last;
    for (const [id, t] of at) at.set(id, Math.round(t * scale));
    return { at, each: REVEAL.each, total: REVEAL.max };
  }
  return { at, each: REVEAL.each, total: last + REVEAL.each };
}

/** A slide: how long what merely moved takes to its place (ms), and how many may slide (more stand there at once). */
export const SLIDE = { ms: 240, most: 200 } as const;
/** Fast first, then slower: how far along (0..1) something is at `p` (0..1) of its time. */
export const easeOut = (p: number): number => 1 - (1 - Math.max(0, Math.min(1, p))) ** 3;

/**
 * The drawing as it is shown `p` (0..1) of the way through a slide: each moved element between where it stood
 * and where it stands, the lines tied to them led to where they are just now. Everything else is the same
 * object; with nothing to move, or at the end, the list itself.
 */
export function slideFrame(elements: readonly DrawElement[], moves: readonly Move[], p: number): readonly DrawElement[] {
  if (!moves.length || p >= 1) return elements;
  const e = easeOut(p), mix = (a: number, b: number) => a + (b - a) * e;
  const going = new Map(moves.map((v) => [v.id, v]));
  const shown = new Map<string, DrawElement>();
  const ends = new Set<string>(), tied: DrawElement[] = [];
  for (const el of elements) {
    const v = going.get(el.id);
    if (v) shown.set(el.id, { ...el, x: mix(v.from.x, v.to.x), y: mix(v.from.y, v.to.y), width: mix(v.from.width, v.to.width), height: mix(v.from.height, v.to.height) } as DrawElement);
    if (!isLinear(el)) continue;
    const a = el.startBinding?.elementId, b = el.endBinding?.elementId;
    if ((a === undefined || !going.has(a)) && (b === undefined || !going.has(b))) continue;
    tied.push(el);
    if (a !== undefined) ends.add(a);
    if (b !== undefined) ends.add(b);
  }
  if (tied.length) {
    // Only these lines and the shapes at their ends are worked out again — not the whole drawing, every frame.
    const part = [...elements.filter((el) => ends.has(el.id)).map((el) => shown.get(el.id) ?? el), ...tied];
    for (const el of updateBoundArrows(part)) if (isLinear(el)) shown.set(el.id, el);
  }
  return elements.map((el) => shown.get(el.id) ?? el);
}

/**
 * How a person wants changes shown (kept in the app's preferences, not in a drawing): `motion` — auto follows
 * the system's wish for less motion —, `reveal`: added elements appear in turn and moved ones slide, `follow`:
 * the view may move to what changed, `pinned`: it goes on following even after the person moved the view.
 */
export interface LivePrefs { motion: 'auto' | 'on' | 'off'; reveal: boolean; follow: boolean; pinned: boolean }
export const DEFAULT_LIVE_PREFS: Readonly<LivePrefs> = Object.freeze({ motion: 'auto', reveal: true, follow: true, pinned: false });

/** The preferences' `live`, each item that is good. */
export function readLivePrefs(prefs: Readonly<Record<string, unknown>>): LivePrefs {
  const v = prefs.live;
  const o: Readonly<Record<string, unknown>> = v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
  return {
    motion: o.motion === 'on' || o.motion === 'off' ? o.motion : 'auto',
    reveal: typeof o.reveal === 'boolean' ? o.reveal : DEFAULT_LIVE_PREFS.reveal,
    follow: typeof o.follow === 'boolean' ? o.follow : DEFAULT_LIVE_PREFS.follow,
    pinned: typeof o.pinned === 'boolean' ? o.pinned : DEFAULT_LIVE_PREFS.pinned,
  };
}
