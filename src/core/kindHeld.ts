// What a drawing holds of a diagram kind now. A record (kindBase.ts) says what was written when the diagram was
// last made; the drawing may have been changed by hand since. Here the two are brought together: what was written
// with every thing by its own key (told), then with the words, the ends and what is left as the drawing shows them
// (heldKind) — what the window's text is written from, and what a remaking starts from.
// What was taken away by hand is taken out (what hangs under it goes up to what is left above it); a line led to
// another thing of the diagram leads there; one led to something else is no longer the diagram's, and is let go as
// it is; what was added by hand is a person's own and is not read.
// Pure, no DOM.
import { isLinear } from './bindings.ts';
import { KindError, isFields, namedAt, pairUp, splitEnd } from './kindBase.ts';
import type { Fields, KindRecord } from './kindBase.ts';
import { readEr, readSwimlane } from './kinds.ts';
import { JSON_LETTERS, plain, readJson } from './kindJson.ts';
import type { JsonNode } from './kindJson.ts';
import { readManual, readPart, readWireframe, strings } from './kindScreens.ts';
import { canHoldLabels } from './labels.ts';
import type { DrawElement, LinearElement } from './types.ts';

type Spec = Record<string, unknown>;
export const fieldsOf = (v: unknown): Fields[] => (Array.isArray(v) ? v.filter(isFields) : []);
export const str = (v: unknown): string => (typeof v === 'string' ? v : '');
/** The fields of `v` that say something. */
const said = (v: Spec): Spec => Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined));

/** The name a line between two things goes by when it has none of its own; `names`: those given already (this one is added). */
export function lineName(from: string, to: string, names: Set<string>): string {
  let key = `${from}>${to}`;
  for (let n = 2; names.has(key); n++) key = `${from}>${to}#${n}`;
  names.add(key);
  return key;
}
/** Lines with the name of each as an element: its own key, else its ends'. */
function namedLines(lines: Spec[], ends: (l: Spec) => [string, string] = (l) => [str(l.from), str(l.to)]): Spec[] {
  const names = new Set<string>();
  return lines.map((l) => ({ ...l, key: str(l.key) || lineName(...ends(l), names) }));
}

/** A screen's parts with every part by its key (p1, p2… where it has none), other words for its fields brought to one. */
function toldParts(parts: unknown, path: string, count = { n: 0 }): Spec[] {
  return (Array.isArray(parts) ? parts : []).map((v: unknown, i) => {
    const part = readPart(v, `${path}[${i}]`), { type: _type, label: _label, key: _key, parts: inner, items, ...rest } = part.raw;
    const own = part.type === 'row' || part.type === 'space' ? undefined : part.key ?? `p${++count.n}`;
    return said({
      type: part.type, key: own, label: part.label || undefined, ...rest, items: items === undefined ? undefined : strings(items, path),
      parts: inner === undefined ? undefined : toldParts(inner, `${path}[${i}].parts`, count),
    });
  });
}

/** What was written of a kind with every thing in it by its key (a line by its name as an element), and no place. Throws a KindError where it cannot be read. */
export function told(kind: KindRecord['kind'], given: Fields, keyed: (key: string) => DrawElement | undefined = () => undefined): Spec {
  const own = given.key === undefined ? {} : { key: given.key }, name = str(given.key) || kind;
  if (kind === 'sequence') {
    const named = (v: Fields): Spec => ({ ...v, label: str(v.label) || str(v.key) });
    return { ...own, actors: fieldsOf(given.actors).map(named), messages: fieldsOf(given.messages).map((m, i) => ({ ...m, label: str(m.label), key: str(m.key) || `${given.key === undefined ? '' : `${name}.`}m${i + 1}` })) };
  }
  if (kind === 'er') {
    const r = readEr(given, keyed);
    const columns = (key: string): string[] => { const t = r.tables.find((x) => x.key === key), el = keyed(key); return t ? t.columns.map((c) => c.name) : el?.type === 'table' ? el.cells.slice(1).map((c) => c[0]?.text ?? '') : []; };
    const end = (e: { table: string; row: number }): string => { const c = e.row ? columns(e.table)[e.row - 1] : undefined; return c ? `${e.table}.${c}` : e.table; };
    return said({
      ...own, layout: given.layout, nodesep: given.nodesep, ranksep: given.ranksep,
      tables: r.tables.map((t) => said({ key: t.key, name: t.name, columns: t.columns.length ? t.columns.map((c, j) => said({
        name: c.name, type: c.type, pk: c.pk || undefined, fk: c.refers && (c.pk || !r.relations.some((x) => x.from.table === t.key && x.from.row === j + 1)) ? true : undefined,
      })) : undefined })),
      relations: namedLines(r.relations.map((x) => said({ from: end(x.from), to: end(x.to), kind: x.kind, label: x.label, key: x.key })), (l) => [l.from, l.to].map((v) => splitEnd(str(v), (k) => r.tables.some((t) => t.key === k), (k) => keyed(k)?.type === 'table')[0]) as [string, string]),
    });
  }
  if (kind === 'swimlane') {
    const r = readSwimlane(given);
    return said({ ...own, direction: given.direction, lanes: r.lanes.map(said2), steps: r.steps.map(said2), edges: namedLines(r.edges.map(said2)) });
  }
  if (kind === 'mindmap') {
    const walk = (v: Fields, place: string): Spec => {
      const key = str(v.key) || place;
      return said({ ...v, key, label: str(v.label), children: fieldsOf(v.children).length ? fieldsOf(v.children).map((c, i) => walk(c, `${key}.${i + 1}`)) : undefined });
    };
    if (!isFields(given.root)) throw new KindError('mindmap needs a root');
    return said({ ...own, sides: given.sides, root: walk(given.root, name) });
  }
  if (kind === 'fishbone') {
    // (What hangs under a cause is words in it, with no key.)
    const walk = (v: unknown, place: string, depth: number): Spec => {
      const node: Fields = typeof v === 'string' ? { label: v } : isFields(v) ? v : {}, kids = node.causes ?? node.children;
      const key = depth > 2 ? undefined : str(node.key) || place;
      return said({ label: str(node.label ?? node.name), key, style: node.style, causes: Array.isArray(kids) && kids.length ? kids.map((c: unknown, i) => walk(c, `${key}.${i + 1}`, depth + 1)) : undefined });
    };
    return { ...own, effect: str(given.effect), causes: (Array.isArray(given.causes) ? given.causes : []).map((c: unknown, i) => walk(c, `${name}.${i + 1}`, 1)) };
  }
  if (kind === 'json') {
    const r = readJson(given);
    return said({ ...own, title: r.raw.title, items: r.raw.items, depth: r.raw.depth, value: r.value });
  }
  if (kind === 'wireframe') {
    const r = readWireframe(given);
    const list = Array.isArray(r.raw.screens) ? fieldsOf(r.raw.screens) : [r.raw];
    const screens = r.screens.map((s, i) => said({ key: s.key, title: s.title || undefined, device: list[i]?.device === undefined ? undefined : s.device, width: list[i]?.width, parts: toldParts(list[i]?.parts ?? list[i]?.children, s.path) }));
    const screenOf = (v: string): string | undefined => r.screens[namedAt(r.screens, v, (s) => s.title)]?.key;
    const links = r.links.map((l) => {
      const [said1, part] = splitEnd(l.from, (k) => r.screens.some((s) => s.key === k), (k) => screenOf(k) !== undefined), inScreen = part ? screenOf(said1) : undefined;
      const holder = r.screens.find((s) => partsIn(toldParts(s.parts.map((p) => p.raw), s.path)).some((p) => p.key === l.from));
      const from = screenOf(l.from) ?? (inScreen ? `${inScreen}.${part}` : holder ? `${holder.key}.${l.from}` : l.from);
      return said({ from, to: screenOf(l.to) ?? l.to, label: l.label || undefined, key: l.key });
    });
    return said({ ...own, screens, links: links.length ? namedLines(links, (l) => [splitEnd(str(l.from), (k) => screens.some((s) => s.key === k))[0], str(l.to)]) : undefined });
  }
  const r = readManual(given);
  return said({
    ...own, title: r.title || undefined,
    steps: r.steps.map((s) => {
      const screen = Array.isArray(s.raw.screen) ? { parts: s.raw.screen } : isFields(s.raw.screen) ? s.raw.screen : null;
      return said({ key: s.key, title: s.title, text: s.words || undefined, caution: s.caution || undefined, note: s.note || undefined, screen: screen && s.screen ? said({ title: s.screen.title || undefined, device: screen.device, width: screen.width, parts: toldParts(screen.parts ?? screen.children, s.path) }) : undefined });
    }),
  });
}
const said2 = (v: object): Spec => said({ ...v });
/** Every part of a screen, those inside a card or a row too. */
export const partsIn = (parts: readonly Spec[]): Spec[] => parts.flatMap((p) => [p, ...partsIn(fieldsOf(p.parts) as Spec[])]);

/** The keys of the things a kind is made of (not of its lines, nor of a thing's pieces), what holds others first. */
export function thingKeys(kind: KindRecord['kind'], spec: Fields): string[] {
  const tree = (v: Fields, kids: string): string[] => [str(v.key), ...fieldsOf(v[kids]).flatMap((c) => tree(c, kids))].filter(Boolean);
  const keys = (v: unknown): string[] => fieldsOf(v).map((x) => str(x.key));
  return kind === 'sequence' ? keys(spec.actors) : kind === 'er' ? keys(spec.tables) : kind === 'swimlane' ? [...keys(spec.lanes), ...keys(spec.steps)]
    : kind === 'mindmap' ? (isFields(spec.root) ? tree(spec.root, 'children') : []) : kind === 'fishbone' ? fieldsOf(spec.causes).flatMap((c) => tree(c, 'causes'))
    : kind === 'wireframe' ? keys(spec.screens) : kind === 'manual' ? keys(spec.steps) : [];
}

/** The keys of every element of a kind: what it made, and the boxes it was made with. */
export function membersOf(record: KindRecord): Set<string> {
  let things: string[] = [];
  try { things = thingKeys(record.kind, told(record.kind, record.spec)); } catch (e) { if (!(e instanceof KindError)) throw e; }
  return new Set([...record.made, ...things]);
}
/** The kinds of which the drawing still holds something. */
export function livingKinds(elements: readonly DrawElement[], kinds: readonly KindRecord[]): KindRecord[] {
  const keys = new Set(elements.flatMap((el) => (el.key === undefined ? [] : [el.key])));
  return kinds.filter((k) => [...membersOf(k)].some((m) => keys.has(m)));
}
/** The kind all of these elements that belong to one belong to; null when none does, or they are of several. */
export function kindOf(chosen: readonly DrawElement[], elements: readonly DrawElement[], kinds: readonly KindRecord[]): KindRecord | null {
  const found = new Set<KindRecord>();
  const living = livingKinds(elements, kinds).map((k) => ({ k, members: membersOf(k) }));
  for (const el of chosen) {
    const key = el.key;
    if (key === undefined) continue;
    // (A box two kinds name is the one's that made it.)
    const of = living.filter((l) => l.members.has(key)), own = of.filter((l) => l.k.made.includes(key));
    const mine = (own.length ? own : of)[0];
    if (mine) found.add(mine.k);
  }
  return found.size === 1 ? [...found][0] : null;
}

// ---- words ----

const isWide = (c: string): boolean => /[\u2e80-\u9fff\uf900-\uffef]/.test(c);
/**
 * Words that were broken into lines to fit, as they are written: where they read as they did, `old` itself; else old
 * with only what was changed in them, its line breaks closed up.
 */
export function unwrapped(old: string, shown: string): string {
  const solid = (s: string): { c: string[]; at: number[] } => { const c: string[] = [], at: number[] = []; let i = 0; for (const ch of s) { if (!/\s/.test(ch)) { c.push(ch); at.push(i); } i += ch.length; } return { c, at }; };
  const a = solid(old), b = solid(shown);
  let p = 0, q = 0;
  while (p < a.c.length && p < b.c.length && a.c[p] === b.c[p]) p++;
  while (q < a.c.length - p && q < b.c.length - p && a.c[a.c.length - 1 - q] === b.c[b.c.length - 1 - q]) q++;
  if (p === a.c.length && p === b.c.length) return old;
  const after = (s: { c: string[]; at: number[] }, n: number): number => (n ? s.at[n - 1] + s.c[n - 1].length : 0);
  const from = (s: { c: string[]; at: number[] }, whole: string): number => (q ? s.at[s.c.length - q] : whole.length);
  const head = old.slice(0, after(a, p)), tail = old.slice(from(a, old)), mid = shown.slice(after(b, p), from(b, shown));
  const joined = mid.replace(/[ \t]*\n[ \t]*/g, (_m, i: number) => {
    const before = (head + mid.slice(0, i)).trimEnd().at(-1) ?? '', next = (mid.slice(i) + tail).trimStart()[0] ?? '';
    return !before || !next || isWide(before) || isWide(next) ? '' : ' ';
  });
  return (head + joined + tail).trim();
}
/** The words a thing shows (of a box, those in its middle, else any). */
export function shownWords(el: DrawElement | undefined): string {
  if (!el) return '';
  if (el.type === 'text' || el.type === 'note') return el.text;
  if (el.type === 'table') return el.cells[0]?.[0]?.text ?? '';
  if (isLinear(el)) return el.label ?? '';
  return canHoldLabels(el) ? el.labels?.center ?? Object.values(el.labels ?? {}).find((w) => !!w) ?? '' : '';
}

const COUNTS: Readonly<Record<string, string>> = { '1 : 1': '1-1', '1 : 多': '1-n', '多 : 1': 'n-1', '多 : 多': 'n-n' };

// ---- a kind as it is held ----

export interface Held {
  /** What was written, as the drawing shows it now: every thing by its key, every line by its name as an element. */
  spec: Spec;
  /** Lines of the diagram led to something outside it (element ids): no longer its own. */
  release: string[];
  /** Where a thing is joined to what is above it (or before it) by a line of its own: that line's name, by the thing's key. */
  into: Map<string, string>;
  /** Of a json: the key of the table that shows each place of the value (the place's names as JSON). */
  tables: Map<string, string>;
  /** Of tabs and a menu: the keys of the elements that show their items, by the part (the key of its element). */
  pieces: Map<string, string[]>;
  /** What the text cannot say as it is, in words for the person. */
  notes: string[];
}

/** What the drawing holds of a kind. What cannot be read is as it was written. */
export function heldKind(record: KindRecord, elements: readonly DrawElement[]): Held {
  const byKey = new Map<string, DrawElement>(), keyOf = new Map<string, string>();
  for (const el of elements) if (el.key !== undefined) { byKey.set(el.key, el); keyOf.set(el.id, el.key); }
  const held: Held = { spec: { ...record.spec }, release: [], into: new Map(), tables: new Map(), pieces: new Map(), notes: [] };
  let spec: Spec;
  try {
    spec = told(record.kind, record.spec, (k) => byKey.get(k));
  } catch (e) {
    if (e instanceof KindError) return held;
    throw e;
  }
  const { kind } = record;
  const has = (key: unknown): boolean => byKey.has(str(key));
  /** The words of what is called `key`, or `old` where it says nothing. */
  const words = (key: unknown, old: unknown): string => shownWords(byKey.get(str(key))) || str(old);
  const line = (key: unknown): LinearElement | null => { const el = byKey.get(str(key)); return el && isLinear(el) ? el : null; };
  /**
   * Lines as they stand: those taken away left out, each end where it leads. `of`: what the element of a key is an end
   * on, as the lines are written (undefined: nothing of the diagram's). An end that is tied to nothing is as it was.
   */
  const lines = (list: Fields[], lives: (end: string) => boolean, of: (key: string, was: string, l: LinearElement, end: 'from' | 'to') => string | undefined, apart = (a: string, b: string): boolean => a !== b): Spec[] => list.flatMap((l) => {
    const el = line(l.key);
    if (!el) return [];
    const ends = (['from', 'to'] as const).map((end) => {
      const tied = end === 'from' ? el.startBinding : el.endBinding, was = str(l[end]);
      if (!tied) return lives(was) ? was : undefined;
      const key = keyOf.get(tied.elementId);
      return key === undefined ? undefined : of(key, was, el, end);
    });
    if (ends[0] === undefined || ends[1] === undefined || (!apart(ends[0], ends[1]) && apart(str(l.from), str(l.to)))) { held.release.push(el.id); return []; }
    return [{ ...l, from: ends[0], to: ends[1], label: el.label }].map(said);
  });

  if (kind === 'sequence') {
    const actors = fieldsOf(spec.actors).filter((a) => has(a.key)).map((a) => ({ ...a, label: words(a.key, a.label) }) as Spec);
    const lives = (k: string): boolean => actors.some((a) => a.key === k);
    const messages = lines(fieldsOf(spec.messages), lives, (k) => [k, k.replace(/\.life$/, '')].find(lives), () => true).map((m) => {
      const el = line(m.key), dashed = el?.strokeStyle === 'dashed';
      const now = !el ? m.kind : dashed ? 'reply' : el.strokeStyle !== 'solid' ? m.kind : el.endArrowhead === 'triangle' ? 'call' : el.endArrowhead === 'arrow' ? 'async' : m.kind;
      return { ...m, label: str(m.label), kind: now };
    });
    held.spec = { ...spec, actors, messages };
  } else if (kind === 'er') {
    /** Each table's columns as they stand, by the rows they stand in, and where each was written. */
    const columnAt = new Map<string, Map<number, string>>(), calledNow = new Map<string, string>();
    const tables = fieldsOf(spec.tables).flatMap((t): Spec[] => {
      const el = byKey.get(str(t.key));
      if (el?.type !== 'table') return [];
      const olds = fieldsOf(t.columns), rows = el.cells.slice(1);
      const from = pairUp(olds, rows, [(o, r) => o.name === r[0]?.text]);
      const at = new Map<number, string>();
      columnAt.set(str(t.key), at);
      const columns = rows.flatMap((r, i): Spec[] => {
        const type = (r[1]?.text ?? '').trim(), name = r[0]?.text.trim() || str(olds[from[i]]?.name) || (type ? '?' : '');
        if (!name) return [];
        at.set(i + 1, name);
        if (olds[from[i]]) calledNow.set(`${str(t.key)}.${str(olds[from[i]].name)}`, `${str(t.key)}.${name}`);
        return [said({ name, type: type || undefined, pk: r[0]?.bold === true || undefined, fk: r[0]?.italic === true ? true : undefined })];
      });
      return [said({ ...t, name: words(t.key, t.name), columns: columns.length ? columns : undefined })];
    });
    const tableOf = (end: string): string => splitEnd(end, (k) => fieldsOf(spec.tables).some((t) => t.key === k), (k) => byKey.get(k)?.type === 'table')[0];
    const lives = (end: string): boolean => has(tableOf(end));
    /** An end that is tied to nothing, by what its column is called now (gone: the table alone). */
    const settled = (end: unknown): string => { const e = str(end), table = tableOf(e), at = table === e ? undefined : columnAt.get(table); return !at || [...at.values()].includes(e.slice(table.length + 1)) ? e : calledNow.get(e) ?? table; };
    const relations = lines(fieldsOf(spec.relations), lives, (key, was, el, end) => {
      const at = columnAt.get(key), row = (end === 'from' ? el.startBinding : el.endBinding)?.row;
      // (A table the diagram names and did not write is an end as it was.)
      if (!at) return tableOf(was) === key ? was : undefined;
      const column = row === undefined ? undefined : at.get(row);
      // (Tied to the table itself: the row it was on was taken out, or a person led it there.)
      if (row === undefined && at.size) return key;
      return column ? `${key}.${column}` : tableOf(was) === key ? settled(was) : key;
    }, (a, b) => tableOf(a) !== tableOf(b)).map(({ label, ...r }) => {
      // "所属（多 : 1）", or either alone.
      const m = /^(?:([\s\S]*)（(.+?)）|([\s\S]+))$/.exec(str(label)), count = COUNTS[m?.[2] ?? m?.[3] ?? ''];
      const own = count ? (m?.[2] ? m[1] : undefined) : str(label) || undefined;
      const { kind: _kind, ...rest } = r;
      return said({ ...rest, from: settled(rest.from), to: settled(rest.to), kind: count, label: own });
    });
    // A column a relation goes out from is told by it.
    for (const t of tables) for (const c of fieldsOf(t.columns) as Spec[]) if (c.pk !== true && relations.some((r) => r.from === `${str(t.key)}.${str(c.name)}`)) delete c.fk;
    held.spec = { ...spec, tables, relations };
  } else if (kind === 'swimlane') {
    const steps = fieldsOf(spec.steps).filter((s) => has(s.key)).map((s) => ({ ...s, label: words(s.key, s.label) }) as Spec);
    const lanes = fieldsOf(spec.lanes).filter((l) => has(l.key) || steps.some((s) => s.lane === l.key)).map((l) => ({ ...l, label: words(l.key, l.label) }));
    const lives = (k: string): boolean => steps.some((s) => s.key === k);
    held.spec = { ...spec, lanes, steps, edges: lines(fieldsOf(spec.edges), lives, (k) => (lives(k) ? k : undefined)) };
  } else if (kind === 'mindmap') {
    const root = isFields(spec.root) ? spec.root : {};
    const parent = new Map<string, string>(), order: Spec[] = [];
    const walk = (v: Fields, above: string | null): void => {
      const key = str(v.key);
      if (above !== null) held.into.set(key, `${above}>${key}`);
      const lives = above === null || has(key), { children: _c, ...rest } = v;
      if (lives) { order.push({ ...rest, label: words(key, v.label) }); if (above !== null) parent.set(key, str(alive.at(-1))); alive.push(key); }
      fieldsOf(v.children).forEach((c) => walk(c, key));
      if (lives) alive.pop();
    };
    const alive: string[] = [];
    walk(root, null);
    // A line led from another node: what hangs on it hangs there now (not under what hangs on itself).
    const under = (key: string, top: string): boolean => { for (let k: string | undefined = key; k !== undefined; k = parent.get(k)) if (k === top) return true; return false; };
    const moved: string[] = [];
    for (const [child, name] of held.into) {
      const el = line(name), ends = [el?.startBinding, el?.endBinding].map((b) => keyOf.get(b?.elementId ?? ''));
      if (!parent.has(child) || !ends.includes(child)) continue;
      const other = ends.find((k) => k !== child);
      if (other !== undefined && other !== parent.get(child) && name !== `${other}>${child}` && order.some((n) => n.key === other) && !under(other, child)) { parent.set(child, other); moved.push(child); }
    }
    // (One led elsewhere comes last of what hangs there.)
    const sorted = [...order.filter((n) => !moved.includes(str(n.key))), ...order.filter((n) => moved.includes(str(n.key)))];
    const build = (n: Spec): Spec => { const kids = sorted.filter((c) => parent.get(str(c.key)) === n.key); return kids.length ? { ...n, children: kids.map(build) } : n; };
    held.spec = { ...spec, root: build(order[0]) };
  } else if (kind === 'fishbone') {
    const causes = fieldsOf(spec.causes).flatMap((b): Spec[] => {
      const kids = fieldsOf(b.causes).filter((c) => has(c.key)).map((c) => causeWords(c, shownWords(byKey.get(str(c.key)))));
      const { causes: _c, ...rest } = b;
      return has(b.key) || kids.length ? [{ ...rest, label: words(b.key, b.label), ...(kids.length ? { causes: kids } : {}) }] : [];
    });
    held.spec = { ...spec, effect: words(`${record.key}.effect`, spec.effect), causes };
  } else if (kind === 'json') {
    heldJson(spec, byKey, held);
  } else if (kind === 'wireframe') {
    /** The screen (and the part of it) an element is. */
    const place = new Map<string, string>();
    const screens = fieldsOf(spec.screens).flatMap((s): Spec[] => {
      const key = str(s.key), before = fieldsOf(s.parts) as Spec[];
      const parts = heldParts(before, key, byKey, held.pieces);
      if (!parts.length && !has(key)) return [];
      for (const k of [key, `${key}.title`]) place.set(k, key);
      for (const p of partsIn(before)) if (p.key !== undefined) place.set(`${key}.${str(p.key)}`, partsIn(parts).some((x) => x.key === p.key) ? `${key}.${str(p.key)}` : key);
      return [said({ ...s, title: unwrapped(str(s.title), shownWords(byKey.get(`${key}.title`))) || s.title, parts: parts.length ? parts : [{ type: 'text', label: ' ', key: 'p1' }] })];
    });
    const screenOf = (end: string): string => screens.map((s) => str(s.key)).find((k) => end === k || end.startsWith(`${k}.`)) ?? '';
    const links = lines(fieldsOf(spec.links), (end) => screenOf(end) !== '', (k, was, _l, end) => {
      const at = place.get(k);
      if (at === undefined) return undefined;
      // An arrow starts at the screen's edge where it cannot start at its part: still from the part it was told.
      return end === 'to' ? screenOf(at) : screenOf(at) === screenOf(was) && place.get(was) === was && at === screenOf(at) ? was : at;
    }, (a, b) => screenOf(a) !== screenOf(b));
    held.spec = said({ ...spec, screens, links: links.length ? links : undefined });
  } else {
    const steps = fieldsOf(spec.steps), lives = (k: string): boolean => has(k) || ['title', 'text', 'caution', 'note', 'screen'].some((p) => has(`${k}.${p}`));
    steps.slice(1).forEach((s, i) => held.into.set(str(s.key), `${str(steps[i].key)}>${str(s.key)}`));
    /** Words in a box of their own: gone with the box; its lead (注意：) is the kind's. */
    const boxed = (key: string, old: unknown, lead = /^$/): string | undefined => (has(key) ? unwrapped(str(old), shownWords(byKey.get(key)).replace(lead, '')) || str(old) : undefined);
    held.spec = said({
      ...spec, title: unwrapped(str(spec.title), shownWords(byKey.get(`${record.key}.title`))) || spec.title,
      steps: steps.filter((s) => lives(str(s.key))).map((s) => {
        const key = str(s.key), screen = isFields(s.screen) ? s.screen : null, before = fieldsOf(screen?.parts) as Spec[];
        const parts = screen ? heldParts(before, `${key}.screen`, byKey, held.pieces) : [];
        return said({
          ...s, title: boxed(`${key}.title`, s.title) ?? s.title, text: s.text === undefined ? undefined : boxed(`${key}.text`, s.text),
          caution: s.caution === undefined ? undefined : boxed(`${key}.caution`, s.caution, /^(注意：|Caution:\s*)/), note: s.note === undefined ? undefined : boxed(`${key}.note`, s.note, /^(補足：|Note:\s*)/),
          screen: screen && (parts.length || has(`${key}.screen`)) ? said({ ...screen, title: boxed(`${key}.screen.title`, screen.title), parts: parts.length ? parts : [{ type: 'text', label: ' ', key: 'p1' }] }) : undefined,
        });
      }),
    });
  }
  // The lines a diagram hangs together by: one led to what is not the diagram's is a person's own from then on.
  if (kind === 'mindmap' || kind === 'fishbone' || kind === 'manual') {
    const members = membersOf(record), there = new Set(elements.map((el) => el.id));
    const outside = (b: LinearElement['startBinding']): boolean => !!b && there.has(b.elementId) && !members.has(keyOf.get(b.elementId) ?? '');
    for (const key of record.made) { const el = line(key); if (el && (outside(el.startBinding) || outside(el.endBinding))) held.release.push(el.id); }
  }
  return held;
}

/** A cause with the words its box shows: its own, and what hangs under it each on a line of its own ("– なぜ"). */
function causeWords(cause: Fields, shown: string): Spec {
  const under = (v: Fields, depth: number): string[] => fieldsOf(v.causes).flatMap((c) => [`${'  '.repeat(depth)}– ${str(c.label)}`, ...under(c, depth + 1)]);
  if (!shown.trim() || shown === [str(cause.label), ...under(cause, 0)].join('\n')) return { ...cause };
  const all = shown.split('\n'), first = all.findIndex((l, i) => i > 0 && /^\s*–/.test(l));
  const { causes: _c, ...rest } = cause;
  const top: Spec = { ...rest, label: all.slice(0, first < 0 ? undefined : first).join('\n') || str(cause.label) }, stack: Spec[] = [top];
  for (const l of first < 0 ? [] : all.slice(first)) {
    const m = /^(\s*)–\s*(.*)$/.exec(l);
    if (!m) { const last = stack[stack.length - 1]; last.label = `${str(last.label)}\n${l}`; continue; }
    const depth = Math.min(stack.length - 1, Math.floor(m[1].length / 2)), node: Spec = { label: m[2] };
    stack.length = depth + 1;
    const above = stack[depth];
    above.causes = [...(Array.isArray(above.causes) ? above.causes : []), node];
    stack.push(node);
  }
  return top;
}

/** A screen's parts as they stand: their words, and none that was taken away whole. */
function heldParts(parts: readonly Spec[], screen: string, byKey: ReadonlyMap<string, DrawElement>, pieces: Map<string, string[]>): Spec[] {
  return parts.flatMap((p): Spec[] => {
    const inner = p.parts === undefined ? [] : heldParts(fieldsOf(p.parts) as Spec[], screen, byKey, pieces);
    if (p.type === 'space') return [p];
    if (p.type === 'row') return inner.length > 1 ? [{ ...p, parts: inner }] : inner;
    const key = `${screen}.${str(p.key)}`, el = byKey.get(key), piece = (n: string): DrawElement | undefined => byKey.get(`${key}.${n}`);
    /** Words of a piece that may be broken into lines: gone with it. */
    const label = (from: DrawElement | undefined): string | undefined => (from ? unwrapped(str(p.label), shownWords(from)) || str(p.label) || undefined : undefined);
    switch (p.type) {
      case 'input': case 'textarea': case 'select': {
        if (!el && !piece('label')) return [];
        const labels = el && canHoldLabels(el) ? el.labels ?? {} : {}, inside = labels.left || labels.topLeft || labels.center;
        const field = typeof p.value === 'string' ? 'value' : 'placeholder';
        return [said({ ...p, label: label(piece('label')), ...(inside ? { [field]: inside } : {}) })];
      }
      case 'checkbox': case 'radio': return el || piece('label') ? [said({ ...p, label: label(piece('label')) })] : [];
      case 'list': return el?.type === 'table' ? [said({ ...p, items: el.cells.map((r) => r.map((c) => c.text).join(' ').trim()).filter(Boolean) })].filter((x) => (x.items as string[]).length) : [];
      case 'table': {
        if (el?.type !== 'table') return [];
        const rows = el.cells.map((r) => r.map((c) => c.text)), head = el.header && Array.isArray(p.columns) && p.columns.length > 0;
        return [said({ ...p, columns: head ? rows[0] : undefined, rows: rows.length > (head ? 1 : 0) ? rows.slice(head ? 1 : 0) : undefined })];
      }
      case 'tabs': {
        const items = (p.items as string[] ?? []).flatMap((t, i) => { const tab = i ? piece(`t${i + 1}`) : el; return tab ? [{ t: shownWords(tab) || t, i }] : []; });
        pieces.set(key, items.map(({ i }) => (i ? `${key}.t${i + 1}` : key)));
        // (The one that stands out, by where it is now; gone: none is told.)
        const was = typeof p.active === 'number' ? p.active : typeof p.active === 'string' ? Math.max(0, (p.items as string[] ?? []).indexOf(p.active)) : undefined, active = items.findIndex(({ i }) => i === was);
        return items.length ? [said({ ...p, items: items.map(({ t }) => t), active: active < 0 ? undefined : active })] : [];
      }
      case 'nav': {
        const there = (p.items as string[] ?? []).flatMap((t, i) => { const at = piece(`i${i + 1}`); return at ? [{ t: shownWords(at) || t, k: `${key}.i${i + 1}` }] : []; }), items = there.map(({ t }) => t);
        pieces.set(key, there.map(({ k }) => k));
        if (!el && !items.length) return [];
        const own = el && canHoldLabels(el) ? el.labels?.left || el.labels?.center : undefined;
        return [said({ ...p, items, label: own || p.label })];
      }
      case 'card': return el || inner.length || piece('title') ? [said({ ...p, label: label(piece('title')), parts: inner.length ? inner : [{ type: 'text', label: ' ', key: `${str(p.key)}-1` }] })] : [];
      case 'divider': return el ? [p] : [];
      case 'image': case 'button': return el ? [said({ ...p, label: shownWords(el) === (p.label ?? '画像') || (p.label === undefined && shownWords(el) === 'image') ? p.label : shownWords(el).trim() || p.label })] : [];
      default: return el ? [said({ ...p, label: p.label === undefined && /^(link)?\s*$/.test(shownWords(el)) ? undefined : label(el) })] : [];
    }
  });
}

/** A json's value as its tables show it: names and values written over, rows and tables taken away or put in. */
function heldJson(spec: Spec, byKey: ReadonlyMap<string, DrawElement>, held: Held): void {
  const { root, value } = readJson(spec);
  const lives = (n: JsonNode): boolean => byKey.get(n.key)?.type === 'table' || n.rows.some((r) => r.kids.some(lives));
  /** A cell's words as a value: JSON where they are, else the words. */
  const read = (words: string, old: unknown): unknown => {
    const t = words.trim();
    if (typeof old === 'string' && plain(old).endsWith('…"') && t.endsWith('…"') && t.startsWith('"')) return t.slice(1, -2) + old.replace(/\s+/g, ' ').slice(JSON_LETTERS);
    try { return JSON.parse(t) as unknown; } catch { return t.replace(/^"([\s\S]*)"$/, '$1'); }
  };
  const walk = (n: JsonNode, v: unknown, path: string[]): unknown => {
    held.tables.set(JSON.stringify(path), n.key);
    const el = byKey.get(n.key), list = Array.isArray(v) ? v as unknown[] : null;
    const entries: [string, unknown][] = list ? list.map((x, i) => [String(i), x]) : isFields(v) ? Object.entries(v) : [];
    const cells = el?.type === 'table' ? el.cells.slice(1).map((r) => [r[0]?.text ?? '', r[1]?.text ?? '']) : n.rows.map((r) => [r.name, r.value]);
    const from = pairUp(n.rows, cells, [(o, r) => o.name === r[0] && o.value === r[1], (o, r) => o.name === r[0], (o, r) => o.value === r[1] && o.kids.length > 0]);
    const out: [string, unknown][] = [];
    /** A name not given yet in this table: a json has each once. */
    const only = (name: string): string => {
      if (list || !out.some(([k]) => k === name)) return name;
      let other = name;
      for (let i = 2; out.some(([k]) => k === other) || cells.some(([k]) => k.trim() === other); i++) other = `${name} (${i})`;
      held.notes.push(`「${name}」が同じ表に 2 つあります。JSON では 1 つしか書けないので、あとの方を「${other}」と書いています`);
      return other;
    };
    const put = (called: string, at: number, shown: string | null): void => {
      const name = only(called);
      const row = n.rows[at], old = entries[at]?.[1], here = [...path, list ? String(out.length) : name];
      if (!row.kids.length) { out.push([name, shown === null || shown === row.value || (old !== null && typeof old === 'object' && /^[[{].*[\]}]$/.test(shown) && shown.includes('…')) ? old : read(shown, old)]); return; }
      const kids = row.kids.filter(lives);
      // What a row leads to was taken away: the row stays, with nothing in it.
      if (!kids.length) { out.push([name, Array.isArray(old) ? [] : {}]); return; }
      if (Array.isArray(old) && row.kids.every((k) => k.path.length === n.path.length + 2)) {
        const kept = row.kids.flatMap((k, i) => (kids.includes(k) ? [{ k, v: (old as unknown[])[i] }] : []));
        out.push([name, [...kept.map((x, i) => walk(x.k, x.v, [...here, String(i)])), ...(old as unknown[]).slice(row.kids.length)]]);
      } else out.push([name, walk(kids[0], old, here)]);
    };
    cells.forEach(([name, shown], i) => {
      const at = from[i], row = n.rows[at];
      if (row && at >= entries.length) return;
      if (row && row.name === '…' && entries.length > n.rows.length - 1 && at === n.rows.length - 1) return;
      // The name a table was given in its own head is the name of what it shows.
      const head = row?.kids.length === 1 && row.kids[0].title === row.name ? shownWords(byKey.get(row.kids[0].key)) : '';
      if (row) put(list ? row.name : (name === row.name && head ? head : name.trim()) || row.name, at, shown);
      else if (name.trim() || shown.trim()) out.push([only(name.trim()), read(shown, undefined)]);
    });
    // A row taken away stays while what it leads to stands; what was not drawn is as it was.
    n.rows.forEach((row, at) => { if (!from.includes(at) && row.kids.some(lives)) put(row.name, at, null); });
    const drawn = entries.length > n.rows.length || n.rows.at(-1)?.name === '…' ? n.rows.length - 1 : n.rows.length;
    for (const [k, x] of entries.slice(drawn)) out.push([only(k), x]);
    return list ? out.map(([, x]) => x) : Object.fromEntries(out);
  };
  const title = shownWords(byKey.get(root.key)), now = walk(root, value, []);
  held.spec = said({ ...spec, title: title && title !== root.title ? title : spec.title, value: now });
}
