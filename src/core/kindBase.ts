// What every diagram kind shares (see kinds.ts): the kinds' names, what a drawing remembers of a kind, what a
// kind needs from the operations entry point, and the reading of what was written. Pure, no DOM.
import type { DiagramHost } from './diagram.ts';
import { outerBounds } from './rotate.ts';
import { isKey } from './scene.ts';
import { canHoldLabels } from './labels.ts';

export type KindName = 'sequence' | 'er' | 'swimlane' | 'mindmap' | 'fishbone' | 'json' | 'wireframe' | 'manual';
export const KIND_NAMES: readonly KindName[] = ['sequence', 'er', 'swimlane', 'mindmap', 'fishbone', 'json', 'wireframe', 'manual'];
export const isKindName = (v: unknown): v is KindName => KIND_NAMES.some((k) => k === v);

/** How each kind is written, on one line (?: may be left out): in the MCP server's instructions, and said when one is refused. */
export const KIND_FORMS: Readonly<Record<KindName, string>> = {
  sequence: '{op:"sequence", actors?:[{key, label?, shape?, after?}], messages:[{from, to, label?, kind?:"reply"|"async", key?, before?, after?}]}',
  er: '{op:"er", tables:[{key, name?, columns?:[{name, type?, pk?:true, fk?:"table.column"}]}], relations?:[{from:"table.column", to:"table.column", kind?:"1-n", label?}]}',
  swimlane: '{op:"swimlane", lanes:[{key, label}], steps:[{key, lane, label, shape?}], edges:[{from, to, label?}], direction?:"LR"|"TB"}',
  mindmap: '{op:"mindmap", root:{label, children:[{label, key?, children?}]}, sides?:"both"|"right"}',
  fishbone: '{op:"fishbone", effect, causes:[{label, causes:["cause", …]}]}',
  json: '{op:"json", value, title?}',
  wireframe: '{op:"wireframe", screens:[{key, title, device?:"phone"|"tablet"|"desktop", parts:[{type, label?, key?, primary?}, {type:"list"|"tabs"|"nav", items}, {type:"table", columns, rows?}, {type:"card"|"row", parts}]}], links?:[{from:"screen.partKey", to:"screen", label?}]}',
  manual: '{op:"manual", title?, steps:[{title, text?, caution?, note?, screen?:{title?, parts}}]}',
};

/** What stands before a kind's form in a refusal. */
const FORM_HEAD = '\nThe form: ';
/** A refusal of a kind with how the kind is written (unless it is said with an example of it already). */
export const withForm = (kind: KindName, why: string): string => (why.includes(`{op:"${kind}"`) ? why : `${why}${FORM_HEAD}${KIND_FORMS[kind]}`);
/** The reason alone of a refusal, for a person: how an operation is written (its form, or an example of it) is for agents. */
export const plainReason = (why: string): string => why.split(FORM_HEAD)[0].replace(/:? *\{op:"[\s\S]*$/, '');

/** A kind a drawing holds: its key, which kind, what was written (to give it again), and the keys of what it made besides its boxes. */
export interface KindRecord {
  key: string;
  kind: KindName;
  spec: Record<string, unknown>;
  made: string[];
}

/** At most this many kinds are remembered with a drawing, and a kind's written form at most this long (JSON). */
export const MAX_KINDS = 500;
const MAX_SPEC = 60000;

/** The kinds of a file's appState: each one that is whole; the rest dropped. */
export function readKinds(raw: unknown): KindRecord[] {
  if (!Array.isArray(raw)) return [];
  const list: readonly unknown[] = raw;
  const out: KindRecord[] = [];
  for (const v of list) {
    if (!isFields(v) || !isKey(v.key) || !isKindName(v.kind) || !isFields(v.spec) || out.some((o) => o.key === v.key) || out.length >= MAX_KINDS) continue;
    if (JSON.stringify(v.spec).length > MAX_SPEC) continue;
    const made = Array.isArray(v.made) ? v.made.filter((k): k is string => isKey(k)) : [];
    out.push({ key: v.key, kind: v.kind, spec: { ...v.spec }, made });
  }
  return out;
}

/** A kind that cannot be: the message says where and why. */
export class KindError extends Error {}

/** What a kind needs from the operations entry point: the diagram's, and the width of a text. */
export interface KindHost extends DiagramHost {
  measure(text: string, size: number): number;
  /** The drawing's theme's colours for telling things apart (palette colour names); none: an empty list. */
  colors: readonly string[];
  /** The diagram is made again from its text: words standing by themselves keep the size and the line breaks they have. */
  byHand?: boolean;
}

export type Fields = Readonly<Record<string, unknown>>;
export const isFields = (v: unknown): v is Fields => !!v && typeof v === 'object' && !Array.isArray(v);

/** The entries of a list field, each an object with only the fields its kind takes. */
export function entries(raw: Fields, name: string, allowed: readonly string[], what: string): Fields[] {
  const v = raw[name];
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new KindError(`${name} must be a list`);
  const list: readonly unknown[] = v;
  return list.map((entry, i) => {
    if (!isFields(entry)) throw new KindError(`${name}[${i}] must be an object`);
    const extra = Object.keys(entry).find((k) => !allowed.includes(k));
    if (extra !== undefined) throw new KindError(`${name}[${i}].${extra}: not a field of ${what} (${allowed.join(', ')})`);
    return entry;
  });
}
export const text = (v: unknown, path: string, must = false): string | undefined => {
  if (v === undefined && !must) return undefined;
  if (typeof v !== 'string' || (must && !v)) throw new KindError(`${path} must be a text`);
  return v;
};
export const aKey = (v: unknown, path: string): string => {
  if (!isKey(v) || v.includes('>')) throw new KindError(`${path} must be a name of 1 to 64 characters with no space and no >`);
  return v;
};
export const number = (v: unknown, path: string): number | undefined => {
  if (v === undefined) return undefined;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new KindError(`${path} must be a number`);
  return v;
};

/**
 * A line's end written "thing.part" taken apart: the thing, and the part ('' when none is written). The thing's own key
 * may have dots in it (a template put in under a prefix: shop.orders), so it is the first beginning that `known` has —
 * each of `known` asked in turn — else what stands before the first dot.
 */
export function splitEnd(end: string, ...known: ((key: string) => boolean)[]): [thing: string, part: string] {
  for (const has of known) {
    for (let dot = end.indexOf('.'); dot > 0; dot = end.indexOf('.', dot + 1)) if (has(end.slice(0, dot))) return [end.slice(0, dot), end.slice(dot + 1)];
    if (has(end)) return [end, ''];
  }
  const dot = end.indexOf('.');
  return dot > 0 ? [end.slice(0, dot), end.slice(dot + 1)] : [end, ''];
}
/**
 * The thing `said` names, by its place (-1: none): the one with that key, else the one with those words. Every key is
 * asked first: a person may have given one thing the words another is keyed by.
 */
export function namedAt<T extends { key?: unknown }>(things: readonly T[], said: unknown, words: (t: T) => unknown): number {
  const at = things.findIndex((t) => t.key === said);
  return at >= 0 ? at : things.findIndex((t) => words(t) === said);
}
/** Where a kind's first things go when no place is written: at 0, 0 on an empty drawing, else right of everything, level with its top. */
export function freeOrigin(host: KindHost): { x: number; y: number } {
  const boxes = host.all().map((el) => outerBounds(el));
  if (!boxes.length) return { x: 0, y: 0 };
  return { x: Math.round(Math.max(...boxes.map((b) => b.x + b.width)) + 160), y: Math.round(Math.min(...boxes.map((b) => b.y))) };
}
/** Move the element of a key so that its top left is at x, y. */
export function placeAt(host: KindHost, key: string, x: number, y: number, path: string): void {
  const el = host.keyed(key);
  if (!el) return;
  const dx = Math.round(x - el.x), dy = Math.round(y - el.y);
  if (dx || dy) host.run({ op: 'move', ids: [key], dx, dy }, path);
}
/** Take away what a kind made before and makes no more. */
export function dropStale(host: KindHost, before: KindRecord | undefined, made: readonly string[], path: string): void {
  const gone = (before?.made ?? []).filter((k) => !made.includes(k) && host.keyed(k));
  if (gone.length) host.run({ op: 'delete', ids: gone }, path);
}


// ---- what the kinds put into a drawing ----

/** The widest line of a text at a size. */
export const widthOf = (host: KindHost, words: string, size: number): number => Math.max(0, ...words.split('\n').map((l) => host.measure(l, size)));

/**
 * A box with words in its middle, called `key`: made where there is none (or where what is there is no such
 * box), else brought to this place, size and wording — its look left as it is. `bare`: the kind writes no words in
 * it, so words found there are a person's, and stay.
 */
export function putBox(host: KindHost, key: string, path: string, box: { x: number; y: number; width: number; height: number; label?: string; labels?: Record<string, string>; type?: string; labelSize?: number; style?: unknown; cornerRadius?: number; bare?: boolean }): void {
  const was = host.keyed(key);
  const labels = box.labels ?? (box.label === undefined || box.label === '' ? undefined : { center: box.label });
  const place = { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) };
  const type = box.type ?? 'rectangle';
  if (was && was.type === (type === 'ellipse' ? 'ellipse' : 'rectangle') && canHoldLabels(was)) {
    const gone = box.bare ? {} : Object.fromEntries(Object.keys(was.labels ?? {}).filter((k) => !labels || !(k in labels)).map((k) => [k, null]));
    host.run({ op: 'update', id: key, set: { ...place, ...(labels || Object.keys(gone).length ? { labels: { ...gone, ...labels } } : {}) } }, path);
    return;
  }
  if (was) host.run({ op: 'delete', ids: [key] }, path);
  host.run({ op: 'create', element: { type, key, ...place, ...(labels ? { labels } : {}), ...(box.labelSize === undefined ? {} : { labelSize: box.labelSize }), ...(box.cornerRadius === undefined ? {} : { cornerRadius: box.cornerRadius }), ...(box.style === undefined ? {} : { style: box.style }) } }, path);
}

/** The size words called `key` are laid out at: what a person gave them where that stays (KindHost.byHand), else `size`. */
export function sizeOf(host: KindHost, key: string | null, size: number): number {
  const was = host.byHand && key ? host.keyed(key) : undefined;
  return was?.type === 'text' ? was.fontSize : size;
}
/** Words standing by themselves, called `key`, their top left at x, y: made, or brought to this place and wording. Returns their size. */
export function putText(host: KindHost, key: string, path: string, given: { x: number; y: number; text: string; fontSize?: number; style?: unknown }): { width: number; height: number } {
  const was = host.keyed(key), solid = (s: string): string => s.replace(/\s+/g, '');
  const t = host.byHand && was?.type === 'text' ? { ...given, fontSize: was.fontSize, ...(solid(was.text) === solid(given.text) ? { text: was.text } : {}) } : given;
  if (was && was.type === 'text') {
    if (was.text !== t.text || (t.fontSize !== undefined && was.fontSize !== t.fontSize)) host.run({ op: 'update', id: key, set: { text: t.text, ...(t.fontSize === undefined ? {} : { fontSize: t.fontSize }) } }, path);
    placeAt(host, key, t.x, t.y, path);
  } else {
    if (was) host.run({ op: 'delete', ids: [key] }, path);
    host.run({ op: 'create', element: { type: 'text', key, x: Math.round(t.x), y: Math.round(t.y), text: t.text, ...(t.fontSize === undefined ? {} : { fontSize: t.fontSize }), ...(t.style === undefined ? {} : { style: t.style }) } }, path);
  }
  const now = host.keyed(key);
  return { width: now?.width ?? 0, height: now?.height ?? 0 };
}

/** How alike two wordings are, 0 to 1: the letters they have in common, in their order. */
export function likeness(a: string, b: string): number {
  const p = [...a.replace(/\s+/g, '')].slice(0, 200), q = [...b.replace(/\s+/g, '')].slice(0, 200);
  if (!p.length || !q.length) return p.length === q.length ? 1 : 0;
  let row = q.map(() => 0);
  for (const c of p) { let up = 0, left = 0; row = row.map((was, j) => { const now = c === q[j] ? up + 1 : Math.max(was, left); up = was; left = now; return now; }); }
  return (2 * (row.at(-1) ?? 0)) / (p.length + q.length);
}

/**
 * Which of `olds` each of `news` is (its place there, or -1): one that is the same by `same` (the surest way first),
 * else the one that stood where it stands now — between the same neighbours — and is gone: written anew. `near`: how
 * alike two are (0..1): with more new ones than were there, the one most like it is it.
 */
export function pairUp<O, N>(olds: readonly O[], news: readonly N[], same: readonly ((o: O, n: N) => boolean)[], mayBe: (o: O, n: N) => boolean = () => true, near?: (o: O, n: N) => number): number[] {
  const out: number[] = news.map(() => -1), used = new Set<number>();
  for (const is of same) news.forEach((n, i) => {
    if (out[i] >= 0) return;
    const at = olds.findIndex((o, j) => !used.has(j) && is(o, n));
    if (at >= 0) { out[i] = at; used.add(at); }
  });
  if (near) {
    const close = news.flatMap((n, i) => (out[i] >= 0 ? [] : olds.flatMap((o, j) => { const by = used.has(j) || !mayBe(o, n) ? 0 : near(o, n); return by >= 0.5 ? [{ i, j, by }] : []; }))).sort((a, b) => b.by - a.by);
    for (const { i, j } of close) if (out[i] < 0 && !used.has(j)) { out[i] = j; used.add(j); }
  }
  const take = (i: number, j: number): void => {
    if (out[i] < 0 && j >= 0 && j < olds.length && !used.has(j) && mayBe(olds[j], news[i])) { out[i] = j; used.add(j); }
  };
  for (let i = 0; i < news.length; i++) if (i === 0 || out[i - 1] >= 0) take(i, i === 0 ? 0 : out[i - 1] + 1);
  for (let i = news.length - 1; i >= 0; i--) if (i === news.length - 1 || out[i + 1] >= 0) take(i, (i === news.length - 1 ? olds.length : out[i + 1]) - 1);
  return out;
}

/**
 * The table brought to as many rows and columns as `rows`: a row put in or taken out where it is, so that the others
 * keep their look. `own`: the kind writes at most so many columns (0: every one is its own) — columns past them are a person's, and stay.
 */
export function fitTable(host: KindHost, key: string, path: string, rows: readonly (readonly string[])[], own = 0): void {
  const was = host.keyed(key);
  if (was?.type !== 'table') return;
  const named = (r: readonly string[]): string => r[0] ?? '';
  // (A header is the table's own, whatever it is called now.)
  const head = was.header ? 1 : 0;
  const olds = was.cells.slice(head).map((r) => r.map((c) => c.text)), news = rows.slice(head);
  const from = pairUp(olds, news, [(o, n) => named(o) === named(n) && o.join('\n') === n.join('\n'), (o, n) => named(o) === named(n)]);
  // Rows that changed places are only written over: what is taken out and put in is what is gone and what is new.
  const inOrder = from.filter((j) => j >= 0).every((j, i, all) => i === 0 || all[i - 1] < j);
  if (inOrder) {
    for (let j = olds.length - 1; j >= 0; j--) if (!from.includes(j)) host.run({ op: 'tableDelete', id: key, row: j + head }, path);
    from.forEach((j, i) => { if (j < 0) host.run({ op: 'tableInsert', id: key, row: i + head }, path); });
  }
  const now = host.keyed(key);
  if (now?.type !== 'table') return;
  const wide = rows[0].length, mine = own ? Math.min(own, now.columnWidths.length) : now.columnWidths.length;
  for (let n = mine; n < wide; n++) host.run({ op: 'tableInsert', id: key, col: n }, path);
  for (let n = mine; n > wide; n--) host.run({ op: 'tableDelete', id: key, col: n - 1 }, path);
  for (let n = now.cells.length; n < rows.length; n++) host.run({ op: 'tableInsert', id: key, row: n }, path);
  for (let n = now.cells.length; n > rows.length; n--) host.run({ op: 'tableDelete', id: key, row: n - 1 }, path);
}

/** A table called `key` with these rows of words (the first its header): made, or its rows, columns and words brought to them. */
export function putTable(host: KindHost, key: string, path: string, rows: readonly (readonly string[])[], more: Record<string, unknown> = {}, own = 0): void {
  const was = host.keyed(key);
  if (was && was.type !== 'table') throw new KindError(`${path}: ${key} is a ${was.type}, not a table`);
  if (!was) {
    host.run({ op: 'create', element: { type: 'table', key, x: 0, y: 0, rows, ...more } }, path);
    return;
  }
  fitTable(host, key, path, rows, own);
  const now = host.keyed(key);
  if (now?.type !== 'table') return;
  const cells: Record<string, unknown>[] = [];
  rows.forEach((row, r) => row.forEach((words, c) => { if (now.cells[r]?.[c]?.text !== words) cells.push({ row: r, col: c, text: words }); }));
  if (cells.length) host.run({ op: 'update', id: key, set: { cells } }, path);
}

/** A line or arrow called `key` between two things: made with connect, or its ends tied anew (its look left as it is). `ends`: from, to and the places on them, as connect takes them — and `via`, the points it is led through ([] for none). */
export function putLine(host: KindHost, key: string, path: string, ends: Record<string, unknown>, look: Record<string, unknown> = {}): void {
  const was = host.keyed(key);
  if (was && (was.type === 'line' || was.type === 'arrow') && was.type === (look.kind ?? 'arrow')) {
    host.run({ op: 'reconnect', id: key, ...ends }, path);
    const label = typeof look.label === 'string' ? look.label : '';
    if ((was.label ?? '') !== label) host.run({ op: 'label', id: key, text: label }, path);
    return;
  }
  if (was) host.run({ op: 'delete', ids: [key] }, path);
  // (No points to lead it through is said to connect by leaving via out.)
  const { via, ...plain } = ends;
  host.run({ op: 'connect', key, ...(Array.isArray(via) && via.length ? ends : plain), ...look }, path);
}

/** A key made of parts joined by dots; null when it would be no key (too long, a space in it). */
export const joinedKey = (...parts: string[]): string | null => {
  const k = parts.join('.');
  return isKey(k) && !k.includes('>') ? k : null;
};


// ---- the words of a thing in what a kind was told ----

/**
 * What a kind was told (its spec) with the words of the thing called `key` written anew — its label, or a table's
 * name; null when the spec names no such thing.
 */
export function relabeled(spec: Readonly<Record<string, unknown>>, key: string, words: string, kindKey: string): Record<string, unknown> | null {
  let found = false;
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== 'object') return v;
    const out: Record<string, unknown> = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    if (out.key === key && !found) {
      found = true;
      if ('label' in out) out.label = words;
      else if ('name' in out) out.name = words;
      else if ('title' in out) out.title = words;
      else out.label = words;
    }
    return out;
  };
  // The things it names lie inside what it was told (its own key is the kind's, not a thing's).
  const out: Record<string, unknown> = Object.fromEntries(Object.entries(spec).map(([k, v]) => [k, walk(v)]));
  // A mind map's middle is called as the mind map is.
  if (!found && key === kindKey && isFields(out.root)) {
    found = true;
    out.root = { ...out.root, label: words };
  }
  // A fishbone's effect and a manual's title are the kind's own words.
  for (const own of ['effect', 'title']) {
    if (!found && key === `${kindKey}.${own}` && typeof out[own] === 'string') {
      found = true;
      out[own] = words;
    }
  }
  return found ? out : null;
}

/** The words `relabeled` would write over: what a kind was told of the thing called `key`; null when it names no such thing. */
export function wordsIn(spec: Readonly<Record<string, unknown>>, key: string, kindKey: string): string | null {
  const mark = '\u0000words\u0000';
  const out = relabeled(spec, key, mark, kindKey);
  if (!out) return null;
  let was: string | null = null;
  const walk = (now: unknown, then: unknown): void => {
    if (was !== null) return;
    if (now === mark) was = typeof then === 'string' ? then : '';
    else if (Array.isArray(now) && Array.isArray(then)) now.forEach((v, i) => walk(v, then[i]));
    else if (isFields(now)) for (const [k, v] of Object.entries(now)) walk(v, isFields(then) ? then[k] : undefined);
  };
  walk(out, spec);
  return was;
}
