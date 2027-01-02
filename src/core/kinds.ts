// The diagram kinds: drawings that are not laid out in ranks — a sequence diagram, an ER diagram (and, in their
// files' turn, swimlanes and a mind map) — said in one operation with no coordinates. Like the diagram operation
// (diagram.ts), each is done through the ordinary operations handed to the operations entry point one by one,
// by lasting keys: what a key does not name yet is made, what it names is changed in what is written, and a
// kind given again changes only what differs. The drawing remembers each kind it holds (key, kind, what was
// written, the keys it made), so that it can be given again, opened again in a window, or carried by a template.
// Pure, no DOM. See docs/superpowers/specs/2026-12-20-diagram-kinds-and-templates-design.md.
import { endPoints, isLinear, updateBoundArrows } from './bindings.ts';
import { outerBounds } from './rotate.ts';
import { runsOver } from './warnings.ts';
import { DEFAULT_LINE_LABEL_SIZE, canHoldLabels } from './labels.ts';
import { isKey } from './scene.ts';
import { isShapeName } from './shapes.ts';
import type { DrawElement } from './types.ts';

import { KindError, aKey, dropStale, entries, fitTable, freeOrigin, isFields, isKindName, number, placeAt, text, widthOf, withForm } from './kindBase.ts';
import type { Fields, KindHost, KindRecord } from './kindBase.ts';
import { applyFishbone } from './kindFishbone.ts';
import { applyJson } from './kindJson.ts';
import { applyManual, applyWireframe } from './kindScreens.ts';
import { parseKindText } from './kindText.ts';

export { KIND_NAMES, KindError, MAX_KINDS, isKindName, readKinds } from './kindBase.ts';
export type { KindHost, KindName, KindRecord } from './kindBase.ts';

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

const ER_FIELDS = ['op', 'key', 'tables', 'relations', 'layout', 'nodesep', 'ranksep', 'x', 'y'];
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
export function relationKind(v: string): string | undefined {
  const m = /^\s*([^\s:\-]+)\s*(?:[:\-]|-?to-?)\s*([^\s:\-]+)\s*$/i.exec(v);
  const a = m ? countOf(m[1]) : undefined, b = m ? countOf(m[2]) : undefined;
  return a && b ? `${a}-${b}` : undefined;
}
const ER_EXAMPLE = '{op:"er", tables:[{key:"customer", name:"Customer", columns:[{name:"id", pk:true}, {name:"name"}]}, {key:"order", name:"Order", columns:[{name:"id", pk:true}, {name:"customer_id", fk:"customer.id"}]}]}';
const CARDINALITY: Readonly<Record<string, string>> = { '1-1': '1 : 1', '1-n': '1 : 多', 'n-1': '多 : 1', 'n-n': '多 : 多' };
const DIRECTIONS: readonly string[] = ['TB', 'LR', 'BT', 'RL'];

/** A relation's end: the table, and the row there its column stands in (0: a table drawn by its name alone). */
interface ErEnd { table: string; row: number }
/** An er as it is written, read: its tables with their columns, and every relation (those a column's fk says too). `keyed`: the drawing's things, for a table it does not write. */
export function readEr(given: Fields, keyed: (key: string) => DrawElement | undefined): { spec: Fields; name: string; keep: boolean; x0?: number; y0?: number
  tables: { key: string; name: string; columns: { name: string; type?: string; pk: boolean; fk?: string; refers: boolean }[] }[]
  relations: { from: ErEnd; to: ErEnd; kind?: string; label?: string; key?: string }[] } {
  // entities is another word for tables.
  const { entities, ...rest } = given;
  if (entities !== undefined && given.tables !== undefined) throw new KindError('entities and tables say the same thing: write tables only');
  const named: Fields = entities === undefined ? given : { ...rest, tables: entities };
  // A table's label is its name, its attributes its columns; a column's key may be written PK / FK.
  const raw: Fields = !Array.isArray(named.tables) ? named : { ...named, tables: named.tables.map((t: unknown) => {
    if (!isFields(t)) return t;
    const { label, attributes, ...plain } = t;
    const out: Record<string, unknown> = { ...plain, ...(label !== undefined ? { [plain.name === undefined ? 'name' : 'label']: label } : {}), ...(attributes !== undefined ? { [plain.columns === undefined ? 'columns' : 'attributes']: attributes } : {}) };
    if (Array.isArray(out.columns)) out.columns = out.columns.map((c: unknown) => (isFields(c) && typeof c.key === 'string' && /^(pk|fk)$/i.test(c.key) ? { ...c, key: c.key.toLowerCase() } : c));
    return out;
  }) };
  const extra = Object.keys(raw).find((k) => !ER_FIELDS.includes(k));
  if (extra !== undefined) throw new KindError(`${extra}: not a field of er (${ER_FIELDS.filter((k) => k !== 'op').join(', ')})`);
  const written = entries(raw, 'tables', TABLE_FIELDS, 'a table');
  if (!written.length) throw new KindError(`er needs tables: ${ER_EXAMPLE}`);
  const name = raw.key === undefined ? 'er' : aKey(raw.key, 'key');
  const keep = raw.layout === 'keep';
  if (raw.layout !== undefined && !keep && !DIRECTIONS.includes(String(raw.layout))) throw new KindError('layout must be TB, LR, BT, RL or keep');
  const tables = written.map((t, i) => {
    const key = aKey(t.key, `tables[${i}].key`);
    // (A column written as its name alone is that column.)
    const named: Fields = Array.isArray(t.columns) ? { ...t, columns: t.columns.map((c: unknown) => (typeof c === 'string' ? { name: c } : c)) } : t;
    const columns = entries(named, 'columns', COLUMN_FIELDS, 'a column').map((c, j) => {
      // key: "pk" / "fk" say the same as pk: true / fk: true; fk may name what it refers to (table.column, or a table for its key).
      if (c.key !== undefined && c.key !== 'pk' && c.key !== 'fk') throw new KindError(`tables[${i}].columns[${j}].key must be pk or fk (or write pk: true, fk: "table.column")`);
      if (c.fk !== undefined && typeof c.fk !== 'string' && typeof c.fk !== 'boolean') throw new KindError(`tables[${i}].columns[${j}].fk must be true, or what it refers to: "table.column"`);
      return {
        name: text(c.name, `tables[${i}].columns[${j}].name`, true) ?? '', type: text(c.type, `tables[${i}].columns[${j}].type`),
        pk: c.pk === true || c.key === 'pk', fk: typeof c.fk === 'string' ? c.fk : undefined, refers: c.fk === true || c.key === 'fk' || typeof c.fk === 'string',
      };
    });
    return { key, name: text(t.name, `tables[${i}].name`) ?? key, columns };
  });
  if (new Set(tables.map((t) => t.key)).size !== tables.length) throw new KindError('tables: a key is written twice');
  /** A column named as table.column: its table (one written here, or one of the drawing) and its row there. */
  /** The columns of a table by name, from what is written or what is drawn; null: no such table. */
  const columnsOf = (key: string): { name: string; pk: boolean }[] | null => {
    const t = tables.find((x) => x.key === key);
    if (t) return t.columns.map((c) => ({ name: c.name, pk: c.pk }));
    const el = keyed(key);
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
    // A table drawn by its name alone (an overview): its one row.
    return { table: key, row: mine.length ? (shared >= 0 ? shared : Math.max(0, own)) + 1 : 0 };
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
    const el = keyed(key);
    if (!el || el.type !== 'table') throw new KindError(`${path}: no table ${key} (the tables: ${tables.map((x) => x.key).join(', ')})`);
    const row = el.cells.findIndex((r, i) => i > 0 && r[0]?.text === col);
    if (row < 0) throw new KindError(`${path}: no column ${col} in ${key} (its columns: ${el.cells.slice(1).map((r) => r[0]?.text ?? '').join(', ')})`);
    return { table: key, row };
  };
  // A relation's type is its kind, said in another word.
  const related: Fields = !Array.isArray(raw.relations) ? raw : { ...raw, relations: raw.relations.map((r: unknown) => {
    if (!isFields(r) || r.type === undefined || r.kind !== undefined) return r;
    const { type: kind, ...rest } = r;
    return { ...rest, kind };
  }) };
  const relations = entries(related, 'relations', RELATION_FIELDS, 'a relation').map((r, i) => {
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
  return { spec: related, name, keep, x0: number(raw.x, 'x'), y0: number(raw.y, 'y'), tables, relations };
}

function applyEr(given: Fields, host: KindHost, before: KindRecord | undefined): KindRecord {
  const { spec: raw, name, keep, x0, y0, tables, relations } = readEr(given, (k) => host.keyed(k));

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
      fitTable(host, t.key, path, rows, 2);
    }
    // The words, and how a key column is told: the table's own key bold, one that refers elsewhere slanted.
    const now = host.keyed(t.key);
    const cells: Record<string, unknown>[] = [];
    if (now?.type === 'table') {
      rows.forEach((row, r) => row.forEach((words, c) => {
        // (Words a person wrote in the header beside the name stay.)
        if (r === 0 && c === 1 && now.cells[0]?.[1]?.text) return;
        const cell = now.cells[r]?.[c], col = r > 0 && c === 0 ? t.columns[r - 1] : undefined;
        const bold = col ? col.pk : undefined, italic = col ? col.refers || relations.some((x) => x.from.table === t.key && x.from.row === r && !col.pk) : undefined;
        if (!cell || cell.text !== words || (bold !== undefined && (cell.bold ?? false) !== bold) || (italic !== undefined && (cell.italic ?? false) !== italic)) {
          cells.push({ row: r, col: c, text: words, ...(bold === undefined ? {} : { bold }), ...(italic === undefined ? {} : { italic }) });
        }
      }));
    }
    if (cells.length) host.run({ op: 'update', id: t.key, set: { cells } }, path);
    // A table drawn by its name alone (an overview): a box wide enough for the name on one line, whatever the font.
    const alone = host.keyed(t.key);
    if (!t.columns.length && alone?.type === 'table') {
      const wide = Math.max(150, Math.round(widthOf(host, t.name, alone.labelSize ?? 16) * 1.3 + 56));
      if (alone.columnWidths[0] < wide) host.run({ op: 'update', id: t.key, set: { columnWidths: [wide], rowMinHeights: [Math.max(52, alone.rowMinHeights?.[0] ?? 0)] } }, path);
    }
  }
  // Laid out by what refers to what (the tables as boxes); with keep, only the new ones are placed, beside the rest.
  const pairs = relations.filter((r) => r.from.table !== r.to.table).map((r) => [r.from.table, r.to.table]);
  if (!keep && tables.length >= 2) {
    const at = x0 !== undefined || y0 !== undefined || anyBefore ? {} : origin;
    host.run({ op: 'layout', ids: tables.map((t) => t.key), direction: raw.layout ?? 'LR', edges: pairs, nodesep: number(raw.nodesep, 'nodesep') ?? 60, ranksep: number(raw.ranksep, 'ranksep') ?? 120, ...at, ...(x0 === undefined ? {} : { x: x0 }), ...(y0 === undefined ? {} : { y: y0 }) }, 'er');
  } else {
    let x = x0 ?? origin.x;
    for (const key of fresh) {
      placeAt(host, key, x, y0 ?? origin.y, 'er');
      x += (host.keyed(key)?.width ?? 0) + 120;
    }
  }
  // The relations: a line from row to row, tied on each column's row by the side that faces the other table.
  const made: string[] = [];
  for (const [i, r] of relations.entries()) {
    const path = `relations[${i}]`;
    const from = host.keyed(r.from.table), to = host.keyed(r.to.table);
    if (from?.type !== 'table' || to?.type !== 'table') continue;
    let key = r.key ?? `${r.from.table}>${r.to.table}`;
    for (let n = 2; made.includes(key); n++) key = `${r.from.table}>${r.to.table}#${n}`;
    // Side by side: the sides that face each other; one over the other: both on the right, round the outside.
    const apart = from.x + from.width <= to.x || to.x + to.width <= from.x;
    const fromRight = !apart || from.x < to.x;
    // Each end on its column's row (it follows the row when rows come and go). A table drawn by its name alone has
    // no rows to tell apart: an end is on its side, and several there are spread along it.
    const fromRowed = from.cells.length > 1, toRowed = to.cells.length > 1;
    // An end on a table of its name alone may be on its top or bottom too: where the tables stand one over the
    // other (or run from the top down and are apart that way), the sides that face each other up and down.
    const gapX = Math.max(to.x - (from.x + from.width), from.x - (to.x + to.width)), gapY = Math.max(to.y - (from.y + from.height), from.y - (to.y + to.height));
    const upDown = gapY > 0 && (gapX <= 0 || raw.layout === 'TB' || raw.layout === 'BT'), above = from.y < to.y;
    const ends = { from: r.from.table, to: r.to.table,
      ...(fromRowed ? { fromRow: Math.min(r.from.row, from.cells.length - 1), fromSide: fromRight ? 'right' : 'left' } : { fromSide: upDown ? (above ? 'bottom' : 'top') : fromRight ? 'right' : 'left' }),
      ...(toRowed ? { toRow: Math.min(r.to.row, to.cells.length - 1), toSide: apart && fromRight ? 'left' : 'right' } : { toSide: upDown ? (above ? 'top' : 'bottom') : apart && fromRight ? 'left' : 'right' }) };
    let was = host.keyed(key);
    if (was && !isLinear(was)) throw new KindError(`${path}: ${key} is a ${was.type}, not a line`);
    // (A line whose table got its first column, or lost its last, is drawn anew.)
    if (was && isLinear(was) && ((was.startBinding?.row !== undefined) !== fromRowed || (was.endBinding?.row !== undefined) !== toRowed)) {
      host.run({ op: 'delete', ids: [key] }, path);
      was = undefined;
    }
    if (was) host.run({ op: 'reconnect', id: key, ...ends }, path);
    else host.run({ op: 'connect', key, ...ends, kind: 'line', route: 'elbow' }, path);
    // Between tables of their names alone: a line that would run over another table (a relation that skips a
    // rank) goes round the outside instead — by the left sides, else the right ones (side by side: the tops, the bottoms).
    if (!fromRowed && !toRowed) {
      const over = (): boolean => {
        const l = host.keyed(key), a = host.keyed(r.from.table), b = host.keyed(r.to.table);
        if (!l || !isLinear(l) || !a || !b) return false;
        const led = updateBoundArrows([a, b, l]).find((el) => el.id === l.id);
        return !!led && isLinear(led) && tables.some((t) => { const el = t.key === r.from.table || t.key === r.to.table ? undefined : host.keyed(t.key); return !!el && runsOver(led, outerBounds(el)); });
      };
      if (over()) {
        const round = upDown ? ['left', 'right'] : ['top', 'bottom'];
        const clear = round.find((side) => { host.run({ op: 'reconnect', id: key, fromSide: side, toSide: side }, path); return !over(); });
        if (!clear) host.run({ op: 'reconnect', id: key, fromSide: ends.fromSide, toSide: ends.toSide }, path);
      }
    }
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

// ---- swimlane ----

const SWIMLANE_FIELDS = ['op', 'key', 'lanes', 'steps', 'edges', 'direction', 'x', 'y'];
const LANE_FIELDS = ['key', 'label', 'style'];
const STEP_FIELDS = ['key', 'label', 'lane', 'shape', 'style'];
const FLOW_FIELDS = ['from', 'to', 'label', 'key', 'style'];
const SWIMLANE_EXAMPLE = '{op:"swimlane", lanes:[{key:"sales", label:"Sales"}, {key:"boss", label:"Manager"}], steps:[{key:"quote", lane:"sales", label:"Write a quote"}, {key:"ok", lane:"boss", label:"Approve?", shape:"diamond"}], edges:[{from:"quote", to:"ok"}]}';
/** A lane's title room and the room round its steps; between steps along the flow, and across it. */
const LANE = { title: 34, pad: 28, along: 90, across: 28 } as const;

/** A swimlane as it is written, read: each step's lane and each edge's ends by their keys. */
export function readSwimlane(given: Fields): { raw: Fields; down: boolean; x0?: number; y0?: number
  lanes: { key: string; label: string; style?: unknown }[]; steps: { key: string; label: string; lane: string; shape?: string; style?: unknown }[]
  edges: { from: string; to: string; label?: string; key?: string; style?: unknown }[] } {
  // nodes is another word for steps.
  const { nodes, ...unnamed } = given;
  const raw: Fields = nodes === undefined || given.steps !== undefined ? given : { ...unnamed, steps: nodes };
  const extra = Object.keys(raw).find((k) => !SWIMLANE_FIELDS.includes(k));
  if (extra !== undefined) throw new KindError(`${extra}: not a field of swimlane (${SWIMLANE_FIELDS.filter((k) => k !== 'op').join(', ')})`);
  const lanes = entries(raw, 'lanes', LANE_FIELDS, 'a lane').map((l, i) => ({ key: aKey(l.key, `lanes[${i}].key`), label: text(l.label, `lanes[${i}].label`) ?? String(l.key), style: l.style }));
  const steps = entries(raw, 'steps', STEP_FIELDS, 'a step').map((st, i) => {
    const lane = text(st.lane, `steps[${i}].lane`, true) ?? '';
    const found = lanes.find((l) => l.key === lane || l.label === lane);
    if (!found) throw new KindError(`steps[${i}].lane: no lane ${lane} (the lanes: ${lanes.map((l) => l.key).join(', ')})`);
    if (st.shape !== undefined && !isShapeName(st.shape)) throw new KindError(`steps[${i}].shape: no shape ${String(st.shape)}`);
    return { key: aKey(st.key, `steps[${i}].key`), label: text(st.label, `steps[${i}].label`) ?? String(st.key), lane: found.key, shape: typeof st.shape === 'string' ? st.shape : undefined, style: st.style };
  });
  if (!lanes.length || !steps.length) throw new KindError(`swimlane needs lanes and steps: ${SWIMLANE_EXAMPLE}`);
  if (new Set([...lanes, ...steps].map((x) => x.key)).size !== lanes.length + steps.length) throw new KindError('lanes, steps: a key is written twice');
  const stepOf = (v: unknown): string | undefined => steps.find((st) => st.key === v)?.key ?? steps.find((st) => st.label === v)?.key;
  const edges = entries(raw, 'edges', FLOW_FIELDS, 'an edge').map((e, i) => {
    const [from, to] = (['from', 'to'] as const).map((end) => {
      const key = stepOf(e[end]);
      if (!key) throw new KindError(`edges[${i}].${end}: no step ${String(e[end])} (the steps: ${steps.map((st) => st.key).join(', ')})`);
      return key;
    });
    return { from, to, label: text(e.label, `edges[${i}].label`), key: e.key === undefined ? undefined : aKey(e.key, `edges[${i}].key`), style: e.style };
  });
  const down = raw.direction === 'TB';
  if (raw.direction !== undefined && raw.direction !== 'LR' && raw.direction !== 'TB') throw new KindError('direction must be LR (lanes one under the other, the flow to the right) or TB');
  return { raw, down, x0: number(raw.x, 'x'), y0: number(raw.y, 'y'), lanes, steps, edges };
}

function applySwimlane(given: Fields, host: KindHost, before: KindRecord | undefined): KindRecord {
  const { raw, down, x0, y0, lanes, steps, edges } = readSwimlane(given);

  // The steps' boxes: made where they are not there, their words set where they are.
  const made: string[] = [];
  const fresh = new Set<string>();
  for (const [i, st] of steps.entries()) {
    const el = host.keyed(st.key);
    if (!el || before?.made.includes(st.key)) made.push(st.key);
    if (!el) { host.run({ op: 'create', element: { type: st.shape ?? 'rectangle', key: st.key, x: 0, y: 0, labels: { center: st.label }, ...(st.style === undefined ? {} : { style: st.style }) } }, `steps[${i}]`); fresh.add(st.key); }
    else if (canHoldLabels(el) && el.labels?.center !== st.label) host.run({ op: 'label', id: st.key, text: st.label }, `steps[${i}]`);
  }
  // How far along the flow each step stands: one further than the furthest step that leads to it (an edge that leads back does not count).
  const rank = new Map(steps.map((st) => [st.key, 0]));
  const state = new Map<string, 'open' | 'done'>();
  const back = new Set<number>();
  const visit = (key: string): void => {
    state.set(key, 'open');
    edges.forEach((e, i) => {
      if (e.from !== key || back.has(i)) return;
      if (state.get(e.to) === 'open') { back.add(i); return; }
      if (!state.has(e.to)) visit(e.to);
    });
    state.set(key, 'done');
  };
  for (const st of steps) if (!state.has(st.key)) visit(st.key);
  for (let pass = 0; pass < steps.length; pass++) {
    let moved = false;
    edges.forEach((e, i) => {
      if (back.has(i) || e.from === e.to) return;
      const want = (rank.get(e.from) ?? 0) + 1;
      if ((rank.get(e.to) ?? 0) < want) { rank.set(e.to, want); moved = true; }
    });
    if (!moved) break;
  }
  // Sizes along the flow and across it (LR: along = x; TB: along = y).
  const size = (key: string): { along: number; across: number } => { const el = host.keyed(key); const w = el?.width ?? 160, h = el?.height ?? 80; return down ? { along: h, across: w } : { along: w, across: h }; };
  const ranks = Math.max(...rank.values()) + 1;
  const wide = Array.from({ length: ranks }, (_, r) => Math.max(0, ...steps.filter((st) => rank.get(st.key) === r).map((st) => size(st.key).along)));
  const there = lanes.filter((l) => host.keyed(l.key));
  const origin = there.length ? { x: Math.min(...there.map((l) => host.keyed(l.key)?.x ?? 0)), y: Math.min(...there.map((l) => host.keyed(l.key)?.y ?? 0)) } : freeOrigin(host);
  const left = x0 ?? origin.x, top = y0 ?? origin.y;
  // Along the flow: a lane's title first (TB: above its steps), then the ranks.
  const start = LANE.pad + (down ? LANE.title : 0);
  const at: number[] = [];
  let run = start;
  for (const w of wide) { at.push(run); run += w + LANE.along; }
  const length = run - LANE.along + LANE.pad;
  // Across it: each lane as thick as its fullest rank needs.
  let cross = 0;
  const places = new Map<string, { along: number; across: number }>();
  const bands: { key: string; across: number; thick: number }[] = [];
  for (const lane of lanes) {
    const mine = steps.filter((st) => st.lane === lane.key);
    const tall = Math.max(60, ...mine.map((st) => size(st.key).across));
    const slots = new Map<number, number>();
    for (const st of mine) {
      const r = rank.get(st.key) ?? 0, slot = slots.get(r) ?? 0;
      slots.set(r, slot + 1);
      const s = size(st.key);
      places.set(st.key, { along: at[r] + (wide[r] - s.along) / 2, across: cross + (down ? 0 : LANE.title) + LANE.pad + slot * (tall + LANE.across) + (tall - s.across) / 2 });
    }
    const rows = Math.max(1, ...slots.values());
    const thick = (down ? 0 : LANE.title) + LANE.pad * 2 + rows * tall + (rows - 1) * LANE.across;
    bands.push({ key: lane.key, across: cross, thick });
    cross += thick;
  }
  const xy = (along: number, across: number): { x: number; y: number } => (down ? { x: left + across, y: top + along } : { x: left + along, y: top + across });
  // The lanes: bands that touch, behind everything; a line may cross a band on its way (see warnings.ts).
  for (const [i, lane] of lanes.entries()) {
    const band = bands[i], p = xy(0, band.across), box = down ? { width: band.thick, height: length } : { width: length, height: band.thick };
    const was = host.keyed(lane.key);
    if (!was || before?.made.includes(lane.key)) made.push(lane.key);
    if (!was) {
      host.run({ op: 'create', element: { type: 'rectangle', key: lane.key, x: Math.round(p.x), y: Math.round(p.y), ...box, labels: { [down ? 'top' : 'topLeft']: lane.label }, style: lane.style ?? { strokeColor: 'gray', strokeWidth: 1, backgroundColor: 'transparent', rounded: false } } }, `lanes[${i}]`);
      host.run({ op: 'reorder', ids: [lane.key], to: 'back' }, `lanes[${i}]`);
    } else {
      host.run({ op: 'update', id: lane.key, set: { x: Math.round(p.x), y: Math.round(p.y), ...box } }, `lanes[${i}]`);
      if (canHoldLabels(was) && !Object.values(was.labels ?? {}).includes(lane.label)) host.run({ op: 'label', id: lane.key, slot: down ? 'top' : 'topLeft', text: lane.label }, `lanes[${i}]`);
    }
  }
  for (const [i, st] of steps.entries()) {
    const p = places.get(st.key);
    if (p) { const q = xy(p.along, p.across); placeAt(host, st.key, q.x, q.y, `steps[${i}]`); }
  }
  // The edges: forward from the far side of one step to the near side of the next; one that leads back, round by the other sides.
  const laneAt = (key: string): number => lanes.findIndex((l) => l.key === steps.find((st) => st.key === key)?.lane);
  const [near, far, low, high] = down ? ['top', 'bottom', 'left', 'right'] : ['left', 'right', 'top', 'bottom'];
  for (const [i, e] of edges.entries()) {
    const path = `edges[${i}]`;
    let key = e.key ?? `${e.from}>${e.to}`;
    for (let n = 2; made.includes(key); n++) key = `${e.from}>${e.to}#${n}`;
    const forward = (rank.get(e.to) ?? 0) > (rank.get(e.from) ?? 0);
    const sameRank = (rank.get(e.to) ?? 0) === (rank.get(e.from) ?? 0);
    const below = laneAt(e.to) > laneAt(e.from), above = laneAt(e.to) < laneAt(e.from);
    // One that leads back past other steps to another lane runs back along its own lane (when that is free there) and
    // comes in from the side that faces it — not through the steps that stand between in the lane it goes to.
    const rf = rank.get(e.from) ?? 0, rt = rank.get(e.to) ?? 0;
    const clear = (below || above) && rf - rt >= 2 && !steps.some((st) => st.key !== e.from && laneAt(st.key) === laneAt(e.from) && (rank.get(st.key) ?? 0) >= rt && (rank.get(st.key) ?? 0) < rf);
    const sides = forward ? { fromSide: far, toSide: near }
      : sameRank ? { fromSide: below ? high : low, toSide: below ? low : high }
      : clear ? { fromSide: near, toSide: below ? low : high }
      : { fromSide: below ? high : low, toSide: below || above ? far : low };
    const was = host.keyed(key);
    if (was && !isLinear(was)) throw new KindError(`${path}: ${key} is a ${was.type}, not a line`);
    if (was) host.run({ op: 'reconnect', id: key, from: e.from, to: e.to, ...sides }, path);
    else host.run({ op: 'connect', key, from: e.from, to: e.to, ...sides, kind: 'arrow', route: 'elbow', ...(e.style === undefined ? {} : { style: e.style }) }, path);
    const now = host.keyed(key);
    if (now && isLinear(now) && (now.label ?? '') !== (e.label ?? '')) host.run({ op: 'label', id: key, text: e.label ?? '' }, path);
    made.push(key);
  }
  dropStale(host, before, made, 'swimlane');
  const { op: _op, ...spec } = raw;
  return { key: raw.key === undefined ? 'swimlane' : aKey(raw.key, 'key'), kind: 'swimlane', spec, made };
}

// ---- mindmap ----

const MINDMAP_FIELDS = ['op', 'key', 'root', 'sides', 'x', 'y'];
const NODE_FIELDS = ['key', 'label', 'children', 'style'];
const MINDMAP_EXAMPLE = '{op:"mindmap", root:{label:"Plan", children:[{label:"Market", children:[{label:"Rivals"}]}, {label:"Cost"}]}}';
/** Between a node and its children; between neighbours; at most this deep and this many nodes. */
const MIND = { out: 70, apart: 14, depth: 8, nodes: 300 } as const;
interface MindNode { key: string; label: string; style?: unknown; children: MindNode[]; depth: number; branch: number }

/** A node's text is its label, said in another word. */
function wordsAsLabel(node: Fields, path: string): Fields {
  if (node.text === undefined) return node;
  if (node.label !== undefined) throw new KindError(`${path}text and ${path}label say the same thing: write label only`);
  const { text: label, ...rest } = node;
  return { ...rest, label };
}
/** A node and all under it with their words as label (what is no node is left to be refused where it is read). */
function labelled(v: unknown, path: string, depth = 0): unknown {
  if (!isFields(v) || depth > MIND.depth) return v;
  const node = wordsAsLabel(v, `${path}.`);
  return Array.isArray(node.children) ? { ...node, children: node.children.map((c: unknown, i) => labelled(c, `${path}.children[${i}]`, depth + 1)) } : node;
}

function applyMindmap(given: Fields, host: KindHost, before: KindRecord | undefined): KindRecord {
  const plain = given.root === undefined ? wordsAsLabel(given, '') : given;
  // A whole outline as the text (a line for each node, two spaces a level) is that tree.
  const outline = given.root === undefined && given.children === undefined && typeof given.text === 'string' && given.text.trim().includes('\n') ? parseKindText('mindmap', given.text) : null;
  if (outline && !outline.ok) throw new KindError('text is not an outline (the middle on the first line, each branch under it two spaces further in)');
  // The root written flat — root: "Plan" (or label) with children beside it — is the root with those children.
  const { label: flatLabel, children: flatChildren, ...flatRest } = plain;
  const flat = typeof plain.root === 'string' ? plain.root : plain.root === undefined && typeof flatLabel === 'string' ? flatLabel : null;
  const rooted: Fields = outline ? { ...flatRest, root: outline.op.root } : flat === null ? plain : { ...flatRest, root: { label: flat, ...(flatChildren === undefined ? {} : { children: flatChildren }) } };
  const raw: Fields = { ...rooted, ...(rooted.root === undefined ? {} : { root: labelled(rooted.root, 'root') }) };
  const extra = Object.keys(raw).find((k) => !MINDMAP_FIELDS.includes(k));
  if (extra !== undefined) throw new KindError(`${extra}: not a field of mindmap (${MINDMAP_FIELDS.filter((k) => k !== 'op').join(', ')})`);
  if (!isFields(raw.root)) throw new KindError(`mindmap needs a root: ${MINDMAP_EXAMPLE}`);
  const name = raw.key === undefined ? 'mindmap' : aKey(raw.key, 'key');
  if (raw.sides !== undefined && raw.sides !== 'both' && raw.sides !== 'right') throw new KindError('sides must be both or right');
  let count = 0;
  const seen = new Set<string>();
  /** The tree as written; a node with no key is called by its place (plan.2.1). */
  const read = (v: Fields, path: string, place: string, depth: number, branch: number): MindNode => {
    const bad = Object.keys(v).find((k) => !NODE_FIELDS.includes(k));
    if (bad !== undefined) throw new KindError(`${path}.${bad}: not a field of a node (${NODE_FIELDS.join(', ')})`);
    if (depth > MIND.depth || ++count > MIND.nodes) throw new KindError(`a mindmap has at most ${MIND.nodes} nodes, ${MIND.depth} deep`);
    const key = v.key === undefined ? place : aKey(v.key, `${path}.key`);
    if (seen.has(key)) throw new KindError(`${path}: key ${key} is written twice`);
    seen.add(key);
    const kids = v.children === undefined ? [] : v.children;
    if (!Array.isArray(kids)) throw new KindError(`${path}.children must be a list`);
    const list: readonly unknown[] = kids;
    return {
      key, label: text(v.label, `${path}.label`, true) ?? '', style: v.style, depth, branch,
      children: list.map((c, i) => {
        if (!isFields(c)) throw new KindError(`${path}.children[${i}] must be an object`);
        return read(c, `${path}.children[${i}]`, `${key}.${i + 1}`, depth + 1, depth === 0 ? i : branch);
      }),
    };
  };
  const root = read(raw.root, 'root', name, 0, -1);
  const x0 = number(raw.x, 'x'), y0 = number(raw.y, 'y');
  const all: MindNode[] = [];
  const walk = (n: MindNode): void => { all.push(n); n.children.forEach(walk); };
  walk(root);

  // The nodes: the root a box, its branches boxes in the theme's colours, what hangs on them words on a line.
  const made: string[] = [];
  const rootWas = host.keyed(root.key);
  for (const n of all) {
    const el = host.keyed(n.key);
    made.push(n.key);
    if (el) { if (canHoldLabels(el) && el.labels?.center !== n.label) host.run({ op: 'label', id: n.key, text: n.label }, n.key); continue; }
    const hue = n.depth >= 1 && host.colors.length ? host.colors[n.branch % host.colors.length] : undefined;
    const style = n.style ?? (n.depth === 0 ? { strokeWidth: 4 } : n.depth === 1 ? (hue ? { preset: 'card', color: hue } : {}) : { strokeColor: 'transparent', backgroundColor: 'transparent' });
    // Words on a line (past the branches) take only the room their words need.
    const leaf = n.depth >= 2 ? { labelSize: 16, width: Math.round(Math.max(...n.label.split('\n').map((l) => host.measure(l, 16))) + 20), height: 22 * n.label.split('\n').length + 12 } : {};
    host.run({ op: 'create', element: { type: 'rectangle', key: n.key, x: 0, y: 0, labels: { center: n.label }, ...leaf, style } }, n.key);
  }
  // Laid out: each node beside its parent, its children one under the other, a subtree as tall as what hangs on it.
  const box = (key: string): { w: number; h: number } => { const el = host.keyed(key); return { w: el?.width ?? 120, h: el?.height ?? 40 }; };
  const tall = new Map<string, number>();
  const height = (n: MindNode): number => {
    const kids = n.children.reduce((sum, c) => sum + height(c), 0) + Math.max(0, n.children.length - 1) * MIND.apart;
    const h = Math.max(box(n.key).h, kids);
    tall.set(n.key, h);
    return h;
  };
  // The branches to the two sides, as even as they come (each to the side that has less so far).
  const right: MindNode[] = [], leftSide: MindNode[] = [];
  let rightTall = 0, leftTall = 0;
  for (const c of root.children) {
    const h = height(c);
    if (raw.sides === 'right' || rightTall <= leftTall) { right.push(c); rightTall += h + MIND.apart; } else { leftSide.push(c); leftTall += h + MIND.apart; }
  }
  const rootBox = box(root.key);
  const pos = new Map<string, { x: number; y: number }>([[root.key, { x: -rootBox.w / 2, y: -rootBox.h / 2 }]]);
  const lay = (n: MindNode, side: 1 | -1, edge: number, top: number): void => {
    const b = box(n.key), h = tall.get(n.key) ?? b.h;
    pos.set(n.key, { x: side > 0 ? edge : edge - b.w, y: top + (h - b.h) / 2 });
    const kids = n.children.reduce((sum, c) => sum + (tall.get(c.key) ?? 0), 0) + Math.max(0, n.children.length - 1) * MIND.apart;
    let y = top + (h - kids) / 2;
    for (const c of n.children) { lay(c, side, side > 0 ? edge + b.w + MIND.out : edge - b.w - MIND.out, y); y += (tall.get(c.key) ?? 0) + MIND.apart; }
  };
  for (const [list, side, total] of [[right, 1, rightTall], [leftSide, -1, leftTall]] as const) {
    let y = -(total - MIND.apart) / 2;
    for (const c of list) { lay(c, side, side * (rootBox.w / 2 + MIND.out), y); y += (tall.get(c.key) ?? 0) + MIND.apart; }
  }
  // Where the whole goes: as written; else the root stays where it is; else beside what is there.
  const minX = Math.min(...[...pos].map(([k, p]) => p.x)), minY = Math.min(...[...pos].map(([, p]) => p.y));
  const free = freeOrigin(host);
  const rootAt = pos.get(root.key) ?? { x: 0, y: 0 };
  const dx = x0 !== undefined ? x0 - minX : rootWas ? rootWas.x - rootAt.x : free.x - minX;
  const dy = y0 !== undefined ? y0 - minY : rootWas ? rootWas.y - rootAt.y : free.y - minY;
  for (const n of all) { const p = pos.get(n.key); if (p) placeAt(host, n.key, p.x + dx, p.y + dy, n.key); }
  // The lines: curves from parent to child, in the branch's colour.
  const sideOf = new Map<string, 1 | -1>();
  const mark = (n: MindNode, side: 1 | -1): void => { sideOf.set(n.key, side); n.children.forEach((c) => mark(c, side)); };
  right.forEach((c) => mark(c, 1));
  leftSide.forEach((c) => mark(c, -1));
  const join = (parent: MindNode): void => {
    for (const c of parent.children) {
      const key = `${parent.key}>${c.key}`, side = sideOf.get(c.key) ?? 1;
      const sides = { fromSide: side > 0 ? 'right' : 'left', toSide: side > 0 ? 'left' : 'right' };
      const was = host.keyed(key);
      if (was && isLinear(was)) host.run({ op: 'reconnect', id: key, from: parent.key, to: c.key, ...sides }, key);
      else {
        const branch = host.keyed(all.find((n) => n.depth === 1 && n.branch === c.branch)?.key ?? '');
        const colour = host.colors.length && branch && branch.strokeColor !== 'transparent' ? { style: { strokeColor: branch.strokeColor } } : {};
        host.run({ op: 'connect', key, from: parent.key, to: c.key, ...sides, kind: 'line', route: 'curve', ...colour }, key);
      }
      made.push(key);
      join(c);
    }
  };
  join(root);
  dropStale(host, before, made, 'mindmap');
  const { op: _op, ...spec } = raw;
  return { key: name, kind: 'mindmap', spec, made };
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
    const record = kind === 'sequence' ? applySequence(raw, host, before) : kind === 'er' ? applyEr(raw, host, before) : kind === 'swimlane' ? applySwimlane(raw, host, before)
      : kind === 'mindmap' ? applyMindmap(raw, host, before) : kind === 'fishbone' ? applyFishbone(raw, host, before) : kind === 'json' ? applyJson(raw, host, before)
      : kind === 'wireframe' ? applyWireframe(raw, host, before) : applyManual(raw, host, before);
    const boxes = kind === 'sequence' ? record.made.filter((k) => k.endsWith('.life')).map((k) => k.slice(0, -5)) : record.made;
    return { record, keys: [...new Set([...boxes, ...record.made])] };
  } catch (e) {
    // What is wrong, and how the whole is written (unless what is wrong is said with an example of it).
    if (e instanceof KindError) throw new KindError(withForm(kind, `${kind}: ${e.message}`));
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
    return 'kind: this is a sequence diagram put together line by line — {op:"sequence", actors:[{key, label}], messages:[{from, to, label}]} draws one in a single operation and keeps the messages in order when one is added (form: guide)';
  }
  const tables = elements.filter((el) => el.type === 'table');
  const related = lines.filter((l) => byId.get(l.startBinding?.elementId ?? '')?.type === 'table' && byId.get(l.endBinding?.elementId ?? '')?.type === 'table');
  if (tables.length >= 2 && related.length >= 1 && (related.some((l) => changed.has(l)) || tables.some((t) => changed.has(t)))) {
    return 'kind: these are tables with relations — {op:"er", tables:[{key, name, columns:[{name, pk?, fk?:"table.column"}]}]} lays an ER diagram out in a single operation and ties each relation at its columns\' rows (form: guide)';
  }
  return null;
}
