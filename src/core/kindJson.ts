// The json kind: a JSON value's structure as a drawing. Each object is a table (its name over rows of key and
// value); a row whose value is an object or a list of objects has a line from that very row to the table of
// what it holds, to the right of it. The value itself is what is written — konai-draw reads the types, the
// lengths of lists and the nesting. Done through the ordinary operations by lasting keys, as every kind.
// Pure, no DOM. See docs/superpowers/specs/2026-12-22-examples-design.md §2.2.
import { KindError, aKey, dropStale, freeOrigin, joinedKey, number, placeAt, putLine, putTable, text, widthOf } from './kindBase.ts';
import type { Fields, KindHost, KindRecord } from './kindBase.ts';
import { NEW_COLUMN_MAX, TABLE_FONT_SIZE, TABLE_PAD_X } from './table.ts';

const JSON_FIELDS = ['op', 'key', 'value', 'text', 'title', 'items', 'depth', 'x', 'y'];
export const JSON_EXAMPLE = '{op:"json", title:"order", value:{id:1024, customer:{name:"Sato", vip:true}, items:[{sku:"A-1", qty:2}]}}';
/**
 * Between a table and the tables of what it holds; between tables one under the other; at most this many tables,
 * rows in one table, and letters of a text shown; a list of plain values is written in its row when this short.
 */
const TREE = { out: 90, apart: 28, tables: 60, rows: 30, letters: 24, inline: 34 } as const;

export interface JsonRow { name: string; value: string; kids: JsonNode[] }
/** One table: `path`: where what it shows lies in the value (its properties' names, a list's numbers). */
export interface JsonNode { key: string; title: string; mark: string; rows: JsonRow[]; depth: number; path: string[] }
type Node = JsonNode;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isPlain = (v: unknown): boolean => v === null || typeof v !== 'object';
/** At most this many letters of a text are shown. */
export const JSON_LETTERS = TREE.letters;
/** At most this many of an object's rows are drawn; the last row then says how many more there are. */
export const JSON_ROWS = TREE.rows;
/** A plain value as it is written in JSON, a long text cut short. */
export function plain(v: unknown): string {
  if (typeof v === 'string') { const t = v.replace(/\s+/g, ' '); return `"${t.length > TREE.letters ? `${t.slice(0, TREE.letters)}…` : t}"`; }
  return v === null || v === undefined ? 'null' : String(v);
}

/** The json kind as it is written, read: the value, and the tables it is drawn as (the first one `root`). */
export function readJson(given: Fields): { raw: Fields; name: string; value: unknown; title: string; all: JsonNode[]; root: JsonNode; x0?: number; y0?: number; keyFor: (parent: string, prop: string) => string } {
  // data is another word for value; a text given as the value is read as the JSON it holds.
  const { data, json, ...others } = given;
  const valued: Fields = given.value === undefined && given.text === undefined && (data !== undefined || json !== undefined) ? { ...others, [typeof (data ?? json) === 'string' ? 'text' : 'value']: data ?? json } : given;
  // name and label are other words for title.
  const { name: called, label, ...unnamed } = valued;
  const raw: Fields = valued.title === undefined && (called !== undefined || label !== undefined) ? { ...unnamed, title: called ?? label } : valued;
  const extra = Object.keys(raw).find((k) => !JSON_FIELDS.includes(k));
  if (extra !== undefined) throw new KindError(`${extra}: not a field of json (${JSON_FIELDS.filter((k) => k !== 'op').join(', ')})`);
  const name = raw.key === undefined ? 'json' : aKey(raw.key, 'key');
  if ((raw.value === undefined) === (raw.text === undefined)) throw new KindError(`json needs the value itself (or its text): ${JSON_EXAMPLE}`);
  let value: unknown = raw.value;
  const written = raw.text ?? (typeof raw.value === 'string' && /^\s*[[{]/.test(raw.value) ? raw.value : undefined);
  if (written !== undefined) {
    try {
      value = JSON.parse(text(written, 'text', true) ?? '');
    } catch (e) {
      throw new KindError(`text is not JSON: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (isPlain(value)) throw new KindError(`json draws an object or a list (this is ${plain(value)}): ${JSON_EXAMPLE}`);
  const title = text(raw.title, 'title') ?? 'JSON';
  const items = number(raw.items, 'items') ?? 3, deep = number(raw.depth, 'depth') ?? 8;
  if (!Number.isInteger(items) || items < 1 || items > 10) throw new KindError('items (how many of a list\'s objects are drawn) must be 1 to 10');
  if (!Number.isInteger(deep) || deep < 1 || deep > 8) throw new KindError('depth (how deep it is drawn) must be 1 to 8');
  const x0 = number(raw.x, 'x'), y0 = number(raw.y, 'y');

  // The tables: one for each object, and for each list that is not written in its row.
  const all: Node[] = [];
  const taken = new Set<string>();
  /** A key for what `prop` of the table `parent` holds: by its place when it can be a key, else by a number. */
  const keyFor = (parent: string, prop: string): string => {
    const k = joinedKey(parent, prop.trim().replace(/[\s>.]+/g, '_') || '_');
    if (k && !taken.has(k)) { taken.add(k); return k; }
    for (let n = 1; ; n++) { const short = `${name}.t${n}`; if (!taken.has(short)) { taken.add(short); return short; } }
  };
  const build = (v: unknown, key: string, heading: string, depth: number, path: string[]): Node => {
    if (all.length >= TREE.tables) throw new KindError(`this JSON makes more than ${TREE.tables} tables: draw a part of it, or less deep (depth: 2)`);
    const list = Array.isArray(v);
    const entries: [string, unknown][] = list ? (v as unknown[]).map((x, i): [string, unknown] => [String(i), x]) : Object.entries(isObject(v) ? v : {});
    const node: Node = { key, title: heading, mark: list ? `[ ${entries.length} ]` : '{ }', rows: [], depth, path };
    all.push(node);
    const shown = entries.slice(0, TREE.rows);
    for (const [prop, x] of shown) {
      if (isPlain(x)) { node.rows.push({ name: prop, value: plain(x), kids: [] }); continue; }
      const inner = Array.isArray(x) ? x as unknown[] : null;
      const size = inner ? inner.length : Object.keys(x as object).length;
      const mark = inner ? `[ ${size} ]` : '{ }';
      // Nothing in it, or as deep as is drawn: said in its row.
      if (!size) { node.rows.push({ name: prop, value: inner ? '[ ]' : '{ }', kids: [] }); continue; }
      if (depth + 1 >= deep) { node.rows.push({ name: prop, value: inner ? `[ ${size} … ]` : '{ … }', kids: [] }); continue; }
      const label = list ? `${heading}[${prop}]` : prop;
      if (inner && inner.every(isPlain)) {
        // A list of plain values: in its row when short, else a table of its own.
        const line = `[${inner.map(plain).join(', ')}]`;
        if (line.length <= TREE.inline) { node.rows.push({ name: prop, value: line, kids: [] }); continue; }
        node.rows.push({ name: prop, value: mark, kids: [build(x, keyFor(key, prop), label, depth + 1, [...path, prop])] });
      } else if (inner && inner.every((e) => !isPlain(e))) {
        // A list of objects: the first few, each a table (the row says how many there are).
        const base = keyFor(key, prop);
        node.rows.push({ name: prop, value: mark, kids: inner.slice(0, items).map((e, i) => build(e, i ? keyFor(base, String(i)) : base, `${label}[${i}]`, depth + 1, [...path, prop, String(i)])) });
      } else node.rows.push({ name: prop, value: mark, kids: [build(x, keyFor(key, prop), label, depth + 1, [...path, prop])] });
    }
    if (entries.length > shown.length) node.rows.push({ name: '…', value: `+${entries.length - shown.length}`, kids: [] });
    return node;
  };
  taken.add(name);
  const root = build(value, name, title, 0, []);
  return { raw, name, value, title, all, root, x0, y0, keyFor };
}

export function applyJson(given: Fields, host: KindHost, before: KindRecord | undefined): KindRecord {
  const { raw, name, all, root, x0, y0, keyFor } = readJson(given);

  const made: string[] = [];
  const rootWas = host.keyed(root.key);
  for (const n of all) {
    const rows = [[n.title, n.mark], ...n.rows.map((r) => [r.name, r.value])];
    putTable(host, n.key, n.key, rows, {}, 2);
    // A column has a little room to spare: a value is one line, though its letters be drawn wider than measured here.
    const drawn = host.keyed(n.key);
    if (drawn?.type === 'table') {
      const wide = drawn.columnWidths.map((w, c) => Math.max(w, Math.min(NEW_COLUMN_MAX, Math.round(Math.max(...rows.map((r) => widthOf(host, r[c] ?? '', drawn.labelSize ?? TABLE_FONT_SIZE))) * 1.12 + TABLE_PAD_X * 2 + 4))));
      if (wide.some((w, c) => w > drawn.columnWidths[c])) host.run({ op: 'update', id: n.key, set: { columnWidths: wide } }, n.key);
    }
    made.push(n.key);
  }
  // Laid out: each table right of the one that holds it, those of one table one under the other, a table level
  // with the middle of what hangs on it.
  const size = (key: string): { w: number; h: number } => { const el = host.keyed(key); return { w: el?.width ?? 160, h: el?.height ?? 60 }; };
  const kidsOf = (n: Node): Node[] => n.rows.flatMap((r) => r.kids);
  const tall = new Map<string, number>();
  const height = (n: Node): number => {
    const kids = kidsOf(n);
    const h = Math.max(size(n.key).h, kids.reduce((sum, c) => sum + height(c), 0) + Math.max(0, kids.length - 1) * TREE.apart);
    tall.set(n.key, h);
    return h;
  };
  height(root);
  const wide: number[] = [];
  for (const n of all) wide[n.depth] = Math.max(wide[n.depth] ?? 0, size(n.key).w);
  const left: number[] = [];
  wide.forEach((w, d) => { left[d] = d ? left[d - 1] + wide[d - 1] + TREE.out : 0; });
  const pos = new Map<string, { x: number; y: number }>();
  const lay = (n: Node, top: number): void => {
    const h = tall.get(n.key) ?? 0, kids = kidsOf(n);
    pos.set(n.key, { x: left[n.depth], y: top + (h - size(n.key).h) / 2 });
    let y = top + (h - (kids.reduce((sum, c) => sum + (tall.get(c.key) ?? 0), 0) + Math.max(0, kids.length - 1) * TREE.apart)) / 2;
    for (const c of kids) { lay(c, y); y += (tall.get(c.key) ?? 0) + TREE.apart; }
  };
  lay(root, 0);
  // Where the whole goes: as written; else the first table stays where it is; else beside what is there.
  const at = pos.get(root.key) ?? { x: 0, y: 0 };
  const free = rootWas || (x0 !== undefined && y0 !== undefined) ? { x: 0, y: 0 } : freeOrigin(host);
  const dx = x0 !== undefined ? x0 : rootWas ? rootWas.x - at.x : free.x, dy = y0 !== undefined ? y0 : rootWas ? rootWas.y - at.y : free.y;
  for (const n of all) { const p = pos.get(n.key); if (p) placeAt(host, n.key, p.x + dx, p.y + dy, n.key); }
  // The lines: from the row that names a thing to the table of what it holds.
  for (const n of all) {
    n.rows.forEach((row, r) => {
      for (const c of row.kids) {
        const key = joinedKey(c.key, 'in') ?? keyFor(name, 'in');
        putLine(host, key, c.key, { from: n.key, fromRow: r + 1, fromSide: 'right', to: c.key, toRow: 0, toSide: 'left' }, { kind: 'line', route: 'curve' });
        made.push(key);
      }
    });
  }
  dropStale(host, before, made, 'json');
  const { op: _op, ...spec } = raw;
  return { key: name, kind: 'json', spec, made };
}
