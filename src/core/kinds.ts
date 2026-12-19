// The diagram kinds: drawings that are not laid out in ranks — a sequence diagram, an ER diagram (and, in their
// files' turn, swimlanes and a mind map) — said in one operation with no coordinates. Like the diagram operation
// (diagram.ts), each is done through the ordinary operations handed to the operations entry point one by one,
// by lasting keys: what a key does not name yet is made, what it names is changed in what is written, and a
// kind given again changes only what differs. The drawing remembers each kind it holds (key, kind, what was
// written, the keys it made), so that it can be given again, opened again in a window, or carried by a template.
// Pure, no DOM. See docs/superpowers/specs/2026-12-20-diagram-kinds-and-templates-design.md.
import { endPoints, isLinear } from './bindings.ts';
import type { DiagramHost } from './diagram.ts';
import { DEFAULT_LINE_LABEL_SIZE, canHoldLabels } from './labels.ts';
import { outerBounds } from './rotate.ts';
import { isKey } from './scene.ts';
import { isShapeName } from './shapes.ts';
import type { DrawElement, TableElement } from './types.ts';

export type KindName = 'sequence' | 'er';
export const KIND_NAMES: readonly KindName[] = ['sequence', 'er'];
export const isKindName = (v: unknown): v is KindName => KIND_NAMES.some((k) => k === v);

/** A kind a drawing holds: its key, which kind, what was written (to give it again), and the keys of what it made besides its boxes. */
export interface KindRecord {
  key: string;
  kind: KindName;
  spec: Record<string, unknown>;
  made: string[];
}

/** At most this many kinds are remembered with a drawing, and a kind's written form at most this long (JSON). */
export const MAX_KINDS = 20;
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
}

type Fields = Readonly<Record<string, unknown>>;
const isFields = (v: unknown): v is Fields => !!v && typeof v === 'object' && !Array.isArray(v);

/** The entries of a list field, each an object with only the fields its kind takes. */
function entries(raw: Fields, name: string, allowed: readonly string[], what: string): Fields[] {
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
const text = (v: unknown, path: string, must = false): string | undefined => {
  if (v === undefined && !must) return undefined;
  if (typeof v !== 'string' || (must && !v)) throw new KindError(`${path} must be a text`);
  return v;
};
const aKey = (v: unknown, path: string): string => {
  if (!isKey(v) || v.includes('>')) throw new KindError(`${path} must be a name of 1 to 64 characters with no space and no >`);
  return v;
};
const number = (v: unknown, path: string): number | undefined => {
  if (v === undefined) return undefined;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new KindError(`${path} must be a number`);
  return v;
};

/** Where a kind's first things go when no place is written: at 0, 0 on an empty drawing, else right of everything, level with its top. */
function freeOrigin(host: KindHost): { x: number; y: number } {
  const boxes = host.all().map((el) => outerBounds(el));
  if (!boxes.length) return { x: 0, y: 0 };
  return { x: Math.round(Math.max(...boxes.map((b) => b.x + b.width)) + 160), y: Math.round(Math.min(...boxes.map((b) => b.y))) };
}
/** Move the element of a key so that its top left is at x, y. */
function placeAt(host: KindHost, key: string, x: number, y: number, path: string): void {
  const el = host.keyed(key);
  if (!el) return;
  const dx = Math.round(x - el.x), dy = Math.round(y - el.y);
  if (dx || dy) host.run({ op: 'move', ids: [key], dx, dy }, path);
}
/** Take away what a kind made before and makes no more. */
function dropStale(host: KindHost, before: KindRecord | undefined, made: readonly string[], path: string): void {
  const gone = (before?.made ?? []).filter((k) => !made.includes(k) && host.keyed(k));
  if (gone.length) host.run({ op: 'delete', ids: gone }, path);
}

// ---- sequence ----

const SEQUENCE_FIELDS = ['op', 'key', 'actors', 'messages', 'x', 'y'];
const ACTOR_FIELDS = ['key', 'label', 'shape', 'style', 'before', 'after'];
const MESSAGE_FIELDS = ['from', 'to', 'label', 'kind', 'key', 'before', 'after', 'style', 'dashed'];
/** Other words for a message's kind, as they are written elsewhere. */
const MESSAGE_KINDS: Readonly<Record<string, 'call' | 'reply' | 'async'>> = { call: 'call', sync: 'call', request: 'call', reply: 'reply', return: 'reply', response: 'reply', dashed: 'reply', async: 'async' };
interface Actor { key: string; label: string; shape?: string; style?: unknown }
interface Message { from: string; to: string; label: string; kind: 'call' | 'reply' | 'async'; key: string }
const SEQUENCE_EXAMPLE = '{op:"sequence", actors:[{key:"user", label:"User"}, {key:"api", label:"API"}], messages:[{from:"user", to:"api", label:"log in"}, {from:"api", to:"user", label:"token", kind:"reply"}]}';
/** Between two actors' middles at least; between an actor's bottom and the first message, and from message to message; what a message to itself takes more; under the last message. */
const SEQ = { apart: 200, margin: 56, step: 56, self: 30, selfOut: 46, tail: 40, labelRoom: 48 } as const;

function applySequence(given: Fields, host: KindHost, before: KindRecord | undefined): KindRecord {
  // participants is another word for actors.
  const { participants, ...rest } = given;
  if (participants !== undefined && given.actors !== undefined) throw new KindError('participants and actors say the same thing: write actors only');
  const raw: Fields = participants === undefined ? given : { ...rest, actors: participants };
  const extra = Object.keys(raw).find((k) => !SEQUENCE_FIELDS.includes(k));
  if (extra !== undefined) throw new KindError(`${extra}: not a field of sequence (${SEQUENCE_FIELDS.filter((k) => k !== 'op').join(', ')})`);
  const name = raw.key === undefined ? 'sequence' : aKey(raw.key, 'key');
  const prefix = raw.key === undefined ? '' : `${name}.`;
  // An actor may be written as its name alone.
  const plain: Fields = Array.isArray(raw.actors) ? { ...raw, actors: raw.actors.map((a: unknown) => (typeof a === 'string' ? { key: isKey(a) && !a.includes('>') ? a : a.trim().replace(/[\s>]+/g, '_'), label: a } : a)) } : raw;
  const writtenActors = entries(plain, 'actors', ACTOR_FIELDS, 'an actor');
  const writtenMessages = entries(raw, 'messages', MESSAGE_FIELDS.filter((k) => k !== 'style' && k !== 'dashed').concat(['style', 'dashed']), 'a message');
  // What was written before (the same sequence given earlier): messages and actors with before / after are put into it.
  const was = before?.spec as { actors?: Actor[]; messages?: Message[] } | undefined;
  const into = [...writtenActors, ...writtenMessages].some((e) => e.before !== undefined || e.after !== undefined);
  if (into && !was?.messages) throw new KindError('no sequence here to put messages into (before / after name a message of a sequence already drawn): write all the actors and messages');
  if (!writtenMessages.length && !into) throw new KindError(`sequence needs messages: ${SEQUENCE_EXAMPLE}`);

  const actors: Actor[] = into ? [...(was?.actors ?? [])] : [];
  for (const [i, a] of writtenActors.entries()) {
    const key = aKey(a.key, `actors[${i}].key`);
    if (a.shape !== undefined && !isShapeName(a.shape)) throw new KindError(`actors[${i}].shape: no shape ${String(a.shape)}`);
    const actor: Actor = { key, label: text(a.label, `actors[${i}].label`) ?? key, ...(typeof a.shape === 'string' ? { shape: a.shape } : {}), ...(a.style === undefined ? {} : { style: a.style }) };
    const at = actors.findIndex((x) => x.key === key);
    if (at >= 0 && !into) throw new KindError('actors: a key is written twice');
    if (at >= 0) actors.splice(at, 1);
    const near = a.before ?? a.after;
    if (near === undefined) { if (at >= 0) actors.splice(at, 0, actor); else actors.push(actor); continue; }
    const place = actors.findIndex((x) => x.key === near || x.label === near);
    if (place < 0) throw new KindError(`actors[${i}].${a.before !== undefined ? 'before' : 'after'}: no actor ${String(near)} (the actors: ${actors.map((x) => x.key).join(', ')})`);
    actors.splice(a.before !== undefined ? place : place + 1, 0, actor);
  }
  /** An actor by its key, or by the name it shows. */
  const actorOf = (v: unknown): string | undefined => actors.find((a) => a.key === v)?.key ?? actors.find((a) => a.label === v)?.key;
  if (!writtenActors.length && !into) {
    for (const [i, m] of writtenMessages.entries()) for (const end of ['from', 'to'] as const) {
      const said = text(m[end], `messages[${i}].${end}`, true) ?? '';
      const key = isKey(said) && !said.includes('>') ? said : said.trim().replace(/[\s>]+/g, '_');
      if (!actors.some((a) => a.key === key)) actors.push({ key: aKey(key, `messages[${i}].${end}`), label: said });
    }
  }
  // A message with no key is called by a number of its own (m1, m2…): one put in later leaves the others' names as they were.
  const messages: Message[] = into ? [...(was?.messages ?? [])] : [];
  const taken = new Set([...messages.map((m) => m.key), ...writtenMessages.map((m) => m.key).filter((k): k is string => typeof k === 'string')]);
  let unnamed = 0;
  const freeName = (): string => { for (;;) { const k = `${prefix}m${++unnamed}`; if (!taken.has(k)) { taken.add(k); return k; } } };
  for (const [i, m] of writtenMessages.entries()) {
    const ends = (['from', 'to'] as const).map((end) => {
      const key = actorOf(text(m[end], `messages[${i}].${end}`, true));
      if (!key) throw new KindError(`messages[${i}].${end}: no actor ${String(m[end])} (the actors: ${actors.map((a) => a.key).join(', ')})`);
      return key;
    });
    const word = m.kind === undefined ? (m.style === 'dashed' || m.dashed === true || (isFields(m.style) && m.style.strokeStyle === 'dashed') ? 'reply' : 'call') : m.kind;
    const kind = typeof word === 'string' && Object.hasOwn(MESSAGE_KINDS, word) ? MESSAGE_KINDS[word] : undefined;
    if (!kind) throw new KindError(`messages[${i}].kind must be call, reply or async`);
    if (m.style !== undefined && m.style !== 'dashed' && m.style !== 'solid' && !isFields(m.style)) throw new KindError(`messages[${i}].style: a message is told by its kind ("reply": a dashed line back)`);
    const key = m.key === undefined ? freeName() : aKey(m.key, `messages[${i}].key`);
    const message: Message = { from: ends[0], to: ends[1], label: text(m.label, `messages[${i}].label`) ?? '', kind, key };
    const at = messages.findIndex((x) => x.key === key);
    if (at >= 0 && !into) throw new KindError('messages: a key is written twice');
    if (at >= 0) messages.splice(at, 1);
    const near = m.before ?? m.after;
    if (near === undefined) { if (at >= 0) messages.splice(at, 0, message); else messages.push(message); continue; }
    const place = messages.findIndex((x) => x.key === near);
    if (place < 0) throw new KindError(`messages[${i}].${m.before !== undefined ? 'before' : 'after'}: no message ${String(near)} (the messages: ${messages.map((x) => x.key).join(', ')})`);
    // Several put before one message stand in the order they are written.
    messages.splice(m.before !== undefined ? place : place + 1, 0, message);
  }
  const written = writtenActors.length ? [0] : [];
  const said = messages;
  const index0 = (key: string): number => actors.findIndex((a) => a.key === key);
  for (const [i, m] of said.entries()) if (index0(m.from) < 0 || index0(m.to) < 0) throw new KindError(`messages[${i}]: its actor is no longer among the actors`);
  const x0 = number(raw.x, 'x'), y0 = number(raw.y, 'y');

  // The actors' boxes: made where they are not there, their words set where they are.
  const there = actors.filter((a) => host.keyed(a.key));
  const origin = there.length ? { x: Math.min(...there.map((a) => host.keyed(a.key)?.x ?? 0)), y: Math.min(...there.map((a) => host.keyed(a.key)?.y ?? 0)) } : freeOrigin(host);
  const own: string[] = [];
  for (const [i, a] of actors.entries()) {
    const el = host.keyed(a.key);
    // A box this sequence made (now, or when it was given before) is its own: left out of a later list, it goes.
    if (!el || before?.made.includes(a.key)) own.push(a.key);
    if (!el) host.run({ op: 'create', element: { type: a.shape ?? 'rectangle', key: a.key, x: 0, y: 0, labels: { center: a.label }, ...(a.style === undefined ? {} : { style: a.style }) } }, `actors[${i}]`);
    else if (canHoldLabels(el) && (el.labels?.center ?? el.labels?.bottom) !== a.label && written.length) host.run({ op: 'label', id: a.key, text: a.label }, `actors[${i}]`);
  }
  // In a row, each as far from the last as the words of the messages between them need.
  const boxes = actors.map((a) => host.keyed(a.key)).filter((el): el is DrawElement => !!el);
  const wide = (t: string): number => (t ? Math.max(...t.split('\n').map((l) => host.measure(l, DEFAULT_LINE_LABEL_SIZE))) : 0);
  const index = (key: string): number => actors.findIndex((a) => a.key === key);
  const gaps = boxes.slice(1).map((b, i) => Math.max(SEQ.apart, (boxes[i].width + b.width) / 2 + 60));
  for (const m of said) {
    const [a, b] = [index(m.from), index(m.to)].sort((p, q) => p - q);
    if (b - a === 1) gaps[a] = Math.max(gaps[a], wide(m.label) + SEQ.labelRoom);
    else if (a === b && a < gaps.length) gaps[a] = Math.max(gaps[a], wide(m.label) + SEQ.selfOut + SEQ.labelRoom);
  }
  const left = x0 ?? origin.x, top = y0 ?? origin.y;
  const tall = Math.max(...boxes.map((b) => b.height));
  let middle = left + boxes[0].width / 2;
  const middles: number[] = [];
  for (const [i, b] of boxes.entries()) {
    if (i) middle += gaps[i - 1];
    middles.push(middle);
    // Standing on one line: the bottoms level.
    placeAt(host, actors[i].key, middle - b.width / 2, top + tall - b.height, `actors[${i}]`);
  }
  // Each message's height, from the top; one to itself takes a little more.
  const lifeTop = top + tall;
  let y = lifeTop + SEQ.margin;
  const heights = said.map((m) => {
    const at = y;
    y += SEQ.step + (m.from === m.to ? SEQ.self : 0);
    return at;
  });
  const lifeBottom = y - SEQ.step + SEQ.tail;
  // The lifelines: a dashed line down from under each actor, tied to it.
  const made: string[] = [...own];
  for (const [i, a] of actors.entries()) {
    const key = `${a.key}.life`, points = [[middles[i], lifeTop + 4], [middles[i], lifeBottom]];
    if (host.keyed(key)) host.run({ op: 'update', id: key, set: { points } }, `actors[${i}]`);
    else host.run({ op: 'create', element: { type: 'line', key, points, style: { strokeStyle: 'dashed', strokeWidth: 1 } } }, `actors[${i}]`);
    host.run({ op: 'reconnect', id: key, from: a.key, fromSide: 'bottom' }, `actors[${i}]`);
    // An actor and its lifeline are one group: moved by hand, they go together (and the messages' ends with them).
    const box = host.keyed(a.key), life = host.keyed(key);
    if (box && life && !(box.groupIds ?? []).some((g) => (life.groupIds ?? []).includes(g))) host.run({ op: 'group', ids: [a.key, key] }, `actors[${i}]`);
    made.push(key);
  }
  /** How far down a lifeline a height is (0 at its top, 1 at its bottom): its top is where it leaves its actor. */
  const share = (actor: string, at: number): number => {
    const life = host.keyed(`${actor}.life`);
    if (!life || !isLinear(life)) return 0;
    const [a, b] = endPoints(life);
    return Math.min(1, Math.max(0, Math.round(((at - a[1]) / (b[1] - a[1] || 1)) * 10000) / 10000));
  };
  // The messages: arrows from lifeline to lifeline, level; a call ends in a filled head, a reply is dashed.
  for (const [i, m] of said.entries()) {
    const path = `messages[${i}]`, at = heights[i], was = host.keyed(m.key);
    const look = { strokeStyle: m.kind === 'reply' ? 'dashed' : 'solid', endArrowhead: m.kind === 'call' ? 'triangle' : 'arrow' };
    const self = m.from === m.to;
    // One that was a turn back on itself and is no more (or the other way round) is made anew.
    const wasSelf = !!was && isLinear(was) && was.points.length > 2;
    if (was && (!isLinear(was) || wasSelf !== self)) host.run({ op: 'delete', ids: [m.key] }, path);
    const keep = !!was && isLinear(was) && wasSelf === self;
    if (self) {
      const cx = middles[index(m.from)];
      const points = [[cx, at], [cx + SEQ.selfOut, at], [cx + SEQ.selfOut, at + SEQ.self], [cx, at + SEQ.self]];
      if (keep) host.run({ op: 'update', id: m.key, set: { points, ...look } }, path);
      else host.run({ op: 'create', element: { type: 'arrow', key: m.key, points, style: { strokeStyle: look.strokeStyle }, endArrowhead: look.endArrowhead } }, path);
    } else {
      const ends = { from: `${m.from}.life`, to: `${m.to}.life`, fromAt: share(m.from, at), toAt: share(m.to, at) };
      if (keep) {
        host.run({ op: 'reconnect', id: m.key, ...ends }, path);
        host.run({ op: 'update', id: m.key, set: look }, path);
      } else host.run({ op: 'connect', key: m.key, ...ends, kind: 'arrow', style: { strokeStyle: look.strokeStyle }, endArrowhead: look.endArrowhead }, path);
    }
    const now = host.keyed(m.key);
    if (now && isLinear(now) && (now.label ?? '') !== m.label) host.run({ op: 'label', id: m.key, text: m.label }, path);
    made.push(m.key);
  }
  dropStale(host, before, made, 'sequence');
  // Kept as it now stands, every actor and message by its key: what a later one is put into.
  return { key: name, kind: 'sequence', spec: { ...(raw.key === undefined ? {} : { key: name }), actors, messages: said }, made };
}

// ---- ER ----

const ER_FIELDS = ['op', 'key', 'tables', 'relations', 'layout', 'x', 'y'];
const TABLE_FIELDS = ['key', 'name', 'columns'];
const COLUMN_FIELDS = ['name', 'type', 'pk', 'fk', 'key'];
const RELATION_FIELDS = ['from', 'to', 'kind', 'label', 'key', 'fromCard', 'toCard'];
/** One end of a relation as it is counted: one, or many. */
const countOf = (v: unknown): '1' | 'n' | undefined => {
  if (v === undefined) return undefined;
  const w = String(v).trim().toLowerCase();
  return w === '1' || w === 'one' || w === '0..1' || w === '1..1' ? '1' : w === 'n' || w === 'm' || w === '*' || w === 'many' || w === '多' || w === '0..*' || w === '1..*' || w === '0..n' || w === '1..n' ? 'n' : undefined;
};
/** A relation's kind as written (1-n, 1:N, one-to-many…) as 1-1, 1-n, n-1 or n-n. */
function relationKind(v: string): string | undefined {
  const m = /^\s*([^\s:\-]+)\s*(?:[:\-]|-?to-?)\s*([^\s:\-]+)\s*$/i.exec(v);
  const a = m ? countOf(m[1]) : undefined, b = m ? countOf(m[2]) : undefined;
  return a && b ? `${a}-${b}` : undefined;
}
const ER_EXAMPLE = '{op:"er", tables:[{key:"customer", name:"Customer", columns:[{name:"id", pk:true}, {name:"name"}]}, {key:"order", name:"Order", columns:[{name:"id", pk:true}, {name:"customer_id", fk:"customer.id"}]}]}';
const CARDINALITY: Readonly<Record<string, string>> = { '1-1': '1 : 1', '1-n': '1 : 多', 'n-1': '多 : 1', 'n-n': '多 : 多' };
const DIRECTIONS: readonly string[] = ['TB', 'LR', 'BT', 'RL'];

function applyEr(given: Fields, host: KindHost, before: KindRecord | undefined): KindRecord {
  // entities is another word for tables.
  const { entities, ...rest } = given;
  if (entities !== undefined && given.tables !== undefined) throw new KindError('entities and tables say the same thing: write tables only');
  const raw: Fields = entities === undefined ? given : { ...rest, tables: entities };
  const extra = Object.keys(raw).find((k) => !ER_FIELDS.includes(k));
  if (extra !== undefined) throw new KindError(`${extra}: not a field of er (${ER_FIELDS.filter((k) => k !== 'op').join(', ')})`);
  const written = entries(raw, 'tables', TABLE_FIELDS, 'a table');
  if (!written.length) throw new KindError(`er needs tables: ${ER_EXAMPLE}`);
  const name = raw.key === undefined ? 'er' : aKey(raw.key, 'key');
  const keep = raw.layout === 'keep';
  if (raw.layout !== undefined && !keep && !DIRECTIONS.includes(String(raw.layout))) throw new KindError('layout must be TB, LR, BT, RL or keep');
  const tables = written.map((t, i) => {
    const key = aKey(t.key, `tables[${i}].key`);
    const columns = entries(t, 'columns', COLUMN_FIELDS, 'a column').map((c, j) => {
      // key: "pk" / "fk" say the same as pk: true / fk: true; fk may name what it refers to (table.column, or a table for its key).
      if (c.key !== undefined && c.key !== 'pk' && c.key !== 'fk') throw new KindError(`tables[${i}].columns[${j}].key must be pk or fk (or write pk: true, fk: "table.column")`);
      if (c.fk !== undefined && typeof c.fk !== 'string' && typeof c.fk !== 'boolean') throw new KindError(`tables[${i}].columns[${j}].fk must be true, or what it refers to: "table.column"`);
      return {
        name: text(c.name, `tables[${i}].columns[${j}].name`, true) ?? '', type: text(c.type, `tables[${i}].columns[${j}].type`),
        pk: c.pk === true || c.key === 'pk', fk: typeof c.fk === 'string' ? c.fk : undefined, refers: c.fk === true || c.key === 'fk' || typeof c.fk === 'string',
      };
    });
    if (!columns.length) throw new KindError(`tables[${i}] needs columns: [{name:"id", pk:true}, {name:"name"}]`);
    return { key, name: text(t.name, `tables[${i}].name`) ?? key, columns };
  });
  if (new Set(tables.map((t) => t.key)).size !== tables.length) throw new KindError('tables: a key is written twice');
  /** A column named as table.column: its table (one written here, or one of the drawing) and its row there. */
  /** The columns of a table by name, from what is written or what is drawn; null: no such table. */
  const columnsOf = (key: string): { name: string; pk: boolean }[] | null => {
    const t = tables.find((x) => x.key === key);
    if (t) return t.columns.map((c) => ({ name: c.name, pk: c.pk }));
    const el = host.keyed(key);
    return el?.type === 'table' ? el.cells.slice(1).map((r) => ({ name: r[0]?.text ?? '', pk: r[0]?.bold === true })) : null;
  };
  /**
   * A table named alone as a relation's end: the row of the column that is the other table's key (the two share
   * its name), else of its own key, else its first column.
   */
  const whole = (key: string, other: string | undefined): { table: string; row: number } => {
    const mine = columnsOf(key) ?? [], theirs = other === undefined ? [] : columnsOf(other) ?? [];
    const theirKey = theirs.find((c) => c.pk)?.name;
    const shared = mine.findIndex((c) => !c.pk && c.name === theirKey);
    const own = mine.findIndex((c) => c.pk);
    return { table: key, row: (shared >= 0 ? shared : Math.max(0, own)) + 1 };
  };
  const tableOnly = (v: unknown): string | undefined => (typeof v === 'string' && !v.includes('.') && columnsOf(v) ? v : undefined);
  const column = (v: unknown, path: string, other?: unknown): { table: string; row: number } => {
    const said = text(v, path, true) ?? '';
    // A table alone: its key's row (or the row of the key it shares with the other end).
    if (tableOnly(said)) return whole(said, typeof other === 'string' ? other.split('.')[0] : undefined);
    const dot = said.indexOf('.');
    if (dot <= 0 || dot === said.length - 1) throw new KindError(`${path}: write it as table.column (${said} is not)`);
    const key = said.slice(0, dot), col = said.slice(dot + 1);
    const t = tables.find((x) => x.key === key);
    if (t) {
      const at = t.columns.findIndex((c) => c.name === col);
      if (at < 0) throw new KindError(`${path}: no column ${col} in ${key} (its columns: ${t.columns.map((c) => c.name).join(', ')})`);
      return { table: key, row: at + 1 };
    }
    // A table of the drawing that this call does not write: found by its rows' words.
    const el = host.keyed(key);
    if (!el || el.type !== 'table') throw new KindError(`${path}: no table ${key} (the tables: ${tables.map((x) => x.key).join(', ')})`);
    const row = el.cells.findIndex((r, i) => i > 0 && r[0]?.text === col);
    if (row < 0) throw new KindError(`${path}: no column ${col} in ${key} (its columns: ${el.cells.slice(1).map((r) => r[0]?.text ?? '').join(', ')})`);
    return { table: key, row };
  };
  const relations = entries(raw, 'relations', RELATION_FIELDS, 'a relation').map((r, i) => {
    // 1-n, 1:N, one-to-many; or each end counted by itself (fromCard, toCard).
    const counted = countOf(r.fromCard) && countOf(r.toCard) ? `${countOf(r.fromCard)}-${countOf(r.toCard)}` : undefined;
    const kind = r.kind === undefined ? counted : relationKind(text(r.kind, `relations[${i}].kind`) ?? '');
    if (r.kind !== undefined && kind === undefined) throw new KindError(`relations[${i}].kind must be 1-1, 1-n, n-1 or n-n`);
    const from = column(r.from, `relations[${i}].from`, r.to), to = column(r.to, `relations[${i}].to`, r.from);
    if (from.table === to.table) throw new KindError(`relations[${i}]: a relation of a table to itself is not drawn`);
    return { from, to, kind, label: text(r.label, `relations[${i}].label`), key: r.key === undefined ? undefined : aKey(r.key, `relations[${i}].key`) };
  });
  // A column that says what it refers to (fk) is a relation too, unless one is written for it.
  for (const [i, t] of tables.entries()) for (const [j, c] of t.columns.entries()) {
    // (A relation written the other way round — from the key to this column — is that relation too.)
    if (c.fk === undefined || relations.some((r) => [r.from, r.to].some((end) => end.table === t.key && end.row === j + 1))) continue;
    relations.push({ from: { table: t.key, row: j + 1 }, to: column(c.fk, `tables[${i}].columns[${j}].fk`), kind: 'n-1', label: undefined, key: undefined });
  }
  const x0 = number(raw.x, 'x'), y0 = number(raw.y, 'y');

  // The tables: made, or their rows and cells brought to what is written.
  const fresh: string[] = [];
  const anyBefore = tables.some((t) => host.keyed(t.key));
  const origin = freeOrigin(host);
  for (const [i, t] of tables.entries()) {
    const path = `tables[${i}]`, typed = t.columns.some((c) => c.type !== undefined);
    const rows = [typed ? [t.name, ''] : [t.name], ...t.columns.map((c) => (typed ? [c.name, c.type ?? ''] : [c.name]))];
    const was = host.keyed(t.key);
    if (was && was.type !== 'table') throw new KindError(`${path}: ${t.key} is a ${was.type}, not a table`);
    if (!was) {
      host.run({ op: 'create', element: { type: 'table', key: t.key, x: 0, y: 0, rows } }, path);
      fresh.push(t.key);
    } else {
      for (let n = was.columnWidths.length; n < rows[0].length; n++) host.run({ op: 'tableInsert', id: t.key, col: n }, path);
      for (let n = was.columnWidths.length; n > rows[0].length; n--) host.run({ op: 'tableDelete', id: t.key, col: n - 1 }, path);
      for (let n = was.cells.length; n < rows.length; n++) host.run({ op: 'tableInsert', id: t.key, row: n }, path);
      for (let n = was.cells.length; n > rows.length; n--) host.run({ op: 'tableDelete', id: t.key, row: n - 1 }, path);
    }
    // The words, and how a key column is told: the table's own key bold, one that refers elsewhere slanted.
    const now = host.keyed(t.key);
    const cells: Record<string, unknown>[] = [];
    if (now?.type === 'table') {
      rows.forEach((row, r) => row.forEach((words, c) => {
        const cell = now.cells[r]?.[c], col = r > 0 && c === 0 ? t.columns[r - 1] : undefined;
        const bold = col ? col.pk : undefined, italic = col ? col.refers || relations.some((x) => x.from.table === t.key && x.from.row === r && !col.pk) : undefined;
        if (!cell || cell.text !== words || (bold !== undefined && (cell.bold ?? false) !== bold) || (italic !== undefined && (cell.italic ?? false) !== italic)) {
          cells.push({ row: r, col: c, text: words, ...(bold === undefined ? {} : { bold }), ...(italic === undefined ? {} : { italic }) });
        }
      }));
    }
    if (cells.length) host.run({ op: 'update', id: t.key, set: { cells } }, path);
  }
  // Laid out by what refers to what (the tables as boxes); with keep, only the new ones are placed, beside the rest.
  const pairs = relations.filter((r) => r.from.table !== r.to.table).map((r) => [r.from.table, r.to.table]);
  if (!keep && tables.length >= 2) {
    const at = x0 !== undefined || y0 !== undefined || anyBefore ? {} : origin;
    host.run({ op: 'layout', ids: tables.map((t) => t.key), direction: raw.layout ?? 'LR', edges: pairs, nodesep: 60, ranksep: 120, ...at, ...(x0 === undefined ? {} : { x: x0 }), ...(y0 === undefined ? {} : { y: y0 }) }, 'er');
  } else {
    let x = x0 ?? origin.x;
    for (const key of fresh) {
      placeAt(host, key, x, y0 ?? origin.y, 'er');
      x += (host.keyed(key)?.width ?? 0) + 120;
    }
  }
  // The relations: a line from row to row, tied at the height of each column's row on the side that faces the other table.
  const made: string[] = [];
  const middleOf = (t: TableElement, row: number): number => (t.rowHeights.slice(0, row).reduce((a, b) => a + b, 0) + t.rowHeights[row] / 2) / (t.height || 1);
  for (const [i, r] of relations.entries()) {
    const path = `relations[${i}]`;
    const from = host.keyed(r.from.table), to = host.keyed(r.to.table);
    if (from?.type !== 'table' || to?.type !== 'table') continue;
    let key = r.key ?? `${r.from.table}>${r.to.table}`;
    for (let n = 2; made.includes(key); n++) key = `${r.from.table}>${r.to.table}#${n}`;
    // Side by side: the sides that face each other; one over the other: both on the right, round the outside.
    const apart = from.x + from.width <= to.x || to.x + to.width <= from.x;
    const fromRight = !apart || from.x < to.x;
    const round4 = (v: number): number => Math.round(v * 10000) / 10000;
    const ends = { from: r.from.table, to: r.to.table, fromAnchor: [fromRight ? 1 : 0, round4(middleOf(from, r.from.row))], toAnchor: [apart && fromRight ? 0 : 1, round4(middleOf(to, r.to.row))] };
    const was = host.keyed(key);
    if (was && !isLinear(was)) throw new KindError(`${path}: ${key} is a ${was.type}, not a line`);
    if (was) host.run({ op: 'reconnect', id: key, ...ends }, path);
    else host.run({ op: 'connect', key, ...ends, kind: 'line', route: 'elbow' }, path);
    const count = r.kind === undefined ? '' : CARDINALITY[r.kind];
    const words = r.label ? (count ? `${r.label}（${count}）` : r.label) : count;
    const now = host.keyed(key);
    if (now && isLinear(now) && (now.label ?? '') !== words) host.run({ op: 'label', id: key, text: words }, path);
    made.push(key);
  }
  dropStale(host, before, made, 'er');
  const { op: _op, ...spec } = raw;
  return { key: name, kind: 'er', spec, made };
}

/**
 * One kind applied through `host`. `kinds`: what the drawing holds (to know what the same kind made before).
 * Returns its record, and the keys of what it made or named (for the answer's names).
 */
export function applyKind(raw: Fields, host: KindHost, kinds: readonly KindRecord[]): { record: KindRecord; keys: string[] } {
  const kind = raw.op;
  if (!isKindName(kind)) throw new KindError(`no kind ${String(kind)}`);
  const name = raw.key === undefined ? kind : raw.key;
  const before = kinds.find((k) => k.key === name && k.kind === kind);
  const other = kinds.find((k) => k.key === name && k.kind !== kind);
  if (other) throw new KindError(`key ${String(name)} is the ${other.kind} of this drawing: give this ${kind} another key`);
  try {
    const record = kind === 'sequence' ? applySequence(raw, host, before) : applyEr(raw, host, before);
    const boxes = kind === 'sequence' ? record.made.filter((k) => k.endsWith('.life')).map((k) => k.slice(0, -5)) : record.made;
    return { record, keys: [...new Set([...boxes, ...record.made])] };
  } catch (e) {
    if (e instanceof KindError) throw new KindError(`${kind}: ${e.message}`);
    throw e;
  }
}

/**
 * A hint for a drawing put together piece by piece that one of the kinds draws in one operation — said when
 * what was just made is such a drawing: lifelines (lines hanging from boxes, with messages tied from one to
 * another), or tables with lines between them. Null: nothing to say.
 */
export function kindFor(elements: readonly DrawElement[], changed: ReadonlySet<DrawElement>): string | null {
  const byId = new Map(elements.map((el) => [el.id, el]));
  const lines = elements.filter(isLinear);
  // Lines from one line to another (messages), and the lines they are tied to (lifelines).
  const between = lines.filter((l) => { const a = byId.get(l.startBinding?.elementId ?? ''), b = byId.get(l.endBinding?.elementId ?? ''); return !!a && !!b && a !== b && isLinear(a) && isLinear(b); });
  const lifelines = new Set(between.flatMap((l) => [l.startBinding?.elementId, l.endBinding?.elementId]));
  if (between.length >= 2 && lifelines.size >= 2 && between.some((l) => changed.has(l))) {
    return 'kind: this is a sequence diagram put together line by line — {op:"sequence", actors:[{key, label}], messages:[{from, to, label}]} draws one in a single operation and keeps the messages in order when one is added (see the instructions)';
  }
  const tables = elements.filter((el) => el.type === 'table');
  const related = lines.filter((l) => byId.get(l.startBinding?.elementId ?? '')?.type === 'table' && byId.get(l.endBinding?.elementId ?? '')?.type === 'table');
  if (tables.length >= 2 && related.length >= 1 && (related.some((l) => changed.has(l)) || tables.some((t) => changed.has(t)))) {
    return 'kind: these are tables with relations — {op:"er", tables:[{key, name, columns:[{name, pk?, fk?:"table.column"}]}]} lays an ER diagram out in a single operation and ties each relation at its columns\' rows (see the instructions)';
  }
  return null;
}
