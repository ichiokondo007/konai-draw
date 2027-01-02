// A diagram kind made from a text, and made again from it: the operations that do it, as one step.
// A drawing holds any number of diagrams of one kind, each a record by its own key (kindBase.ts: sequence,
// sequence-2…); what belongs to one is told by the keys of its things. Making one again goes from what the drawing
// shows of it (kindHeld.ts): each thing and line the text still names stays the element it is, with its look, and is
// laid out anew; the whole stays with its top left where it is. A new one goes right of everything.
// Pure, no DOM.
import { isFields, pairUp } from './kindBase.ts';
import type { Fields, KindName, KindRecord } from './kindBase.ts';
import { heldKind, membersOf, thingKeys } from './kindHeld.ts';
import type { Held } from './kindHeld.ts';
import { readJson } from './kindJson.ts';
import type { JsonNode } from './kindJson.ts';
import { freeKindKey, keysOf, linesOf } from './kindNames.ts';
import { kindText, readKindText, tidied } from './kindText.ts';
import { applyOps } from './ops.ts';
import type { OpsContext } from './ops.ts';
import { unionOuterBounds } from './rotate.ts';
import type { DrawElement } from './types.ts';

type Spec = Record<string, unknown>;
export type KindOps = { ok: true; ops: Spec[] } | { ok: false; error: string; /** The text reads, but what it says cannot be drawn: the operation's own words. */ refused?: true };
/** Room between what a drawing holds and a diagram put beside it. */
const BESIDE = 160;

/** The tables of a json now and as the text has it: what each is called, and will be (one whose property was renamed is still that one). */
function jsonTables(held: Held, op: Fields): { was: string; now: string }[] {
  const { op: _op, ...spec } = op;
  const old = readJson(held.spec), now = readJson(spec), out: { was: string; now: string }[] = [];
  const valueAt = (value: unknown, path: readonly string[]): string => JSON.stringify(path.reduce<unknown>((v, k) => (Array.isArray(v) ? (v as unknown[])[Number(k)] : isFields(v) ? v[k] : undefined), value)) ?? '';
  const walk = (a: JsonNode, b: JsonNode): void => {
    const was = held.tables.get(JSON.stringify(a.path));
    if (was !== undefined) out.push({ was, now: b.key }, { was: `${was}.in`, now: `${b.key}.in` });
    const from = pairUp(a.rows, b.rows, [(o, n) => o.name === n.name], (o, n) => o.kids.length > 0 && n.kids.length > 0);
    b.rows.forEach((r, i) => {
      const kids = a.rows[from[i]]?.kids ?? [];
      const at = pairUp(kids, r.kids, [(o, n) => valueAt(old.value, o.path) === valueAt(now.value, n.path)]);
      r.kids.forEach((k, j) => { if (at[j] >= 0) walk(kids[at[j]], k); });
    });
  };
  walk(old.root, now.root);
  return out;
}

/** The operations that give elements other names, none of them ever on two. */
function renames(pairs: readonly { id: string; was: string; now: string }[]): Spec[] {
  const ops: Spec[] = [];
  let left = pairs.filter((p) => p.was !== p.now).map((p) => ({ ...p }));
  for (let n = 0; left.length;) {
    const free = left.filter((p) => !left.some((o) => o !== p && o.was === p.now));
    // Names that change places: one waits under a name of its own.
    if (!free.length) { const p = left[0], wait = `konai-renamed-${++n}`; ops.push({ op: 'update', id: p.id, set: { key: wait } }); p.was = wait; continue; }
    for (const p of free) ops.push({ op: 'update', id: p.id, set: { key: p.now } });
    left = left.filter((p) => !free.includes(p));
  }
  return ops;
}

/** The text of a diagram the drawing holds, as it is now: with the words, the lines and what is left as they were changed by hand. */
export const heldText = (record: KindRecord, elements: readonly DrawElement[]): string => kindText(record.kind, heldKind(record, elements).spec);

/** `ops`, and the move that brings what they make of the diagram `key` to where `to` says; why not, when they are refused. */
function placed(ops: Spec[], key: string, elements: readonly DrawElement[], ctx: OpsContext, to: { x: number; y: number } | null): KindOps {
  const r = applyOps(elements, ops, ctx);
  if (!r.ok) return { ok: false, error: r.error, refused: true };
  const record = r.kinds?.find((k) => k.key === key);
  if (!to || !record) return { ok: true, ops };
  const members = membersOf(record), mine = r.elements.filter((el) => el.key !== undefined && members.has(el.key)), box = unionOuterBounds(mine);
  const dx = Math.round(to.x - (box?.x ?? to.x)), dy = Math.round(to.y - (box?.y ?? to.y));
  return { ok: true, ops: dx || dy ? [...ops, { op: 'move', ids: mine.map((el) => el.key), dx, dy }] : ops };
}

/** A new diagram of a kind from its text: right of everything, level with its top; in an empty drawing at `first`, else where the kind puts it. */
export function makeKindOps(kind: KindName, text: string, elements: readonly DrawElement[], ctx: OpsContext, first: { x: number; y: number } | null = null): KindOps {
  const key = freeKindKey(kind, kind, elements, ctx.kinds ?? []);
  const read = readKindText(kind, text, { taken: keysOf(elements), ...(key === kind ? {} : { key }) });
  if (!read.ok) return read;
  const box = unionOuterBounds(elements);
  return placed([tidied(read.op)], key, elements, ctx, box ? { x: Math.round(box.x + box.width + BESIDE), y: Math.round(box.y) } : first);
}

/** A diagram the drawing holds made again from a text (see the head of this file). No other diagram is touched. */
export function remakeKindOps(record: KindRecord, text: string, elements: readonly DrawElement[], ctx: OpsContext): KindOps {
  const held = heldKind(record, elements), { kind } = record;
  const byKey = new Map(elements.flatMap((el) => (el.key === undefined ? [] : [[el.key, el] as const])));
  const read = readKindText(kind, text, { before: held.spec, taken: keysOf(elements), ...(record.key === kind ? {} : { key: record.key }) });
  if (!read.ok) return read;
  const op: Spec = { ...read.op, ...(record.key === kind && read.op.key === undefined ? {} : { key: record.key }) };
  const members = membersOf(record), mine = elements.filter((el) => el.key !== undefined && members.has(el.key) && !held.release.includes(el.id));
  let pairs: { was: string; now: string }[], before: string[];
  try {
    pairs = kind === 'json' ? jsonTables(held, op) : linesOf(kind, op, held.into);
    before = kind === 'json' ? [...held.tables.values()].flatMap((k) => [k, `${k}.in`]) : linesOf(kind, held.spec, held.into).map((l) => l.was);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e), refused: true };
  }
  const kept = new Set(pairs.map((p) => p.was));
  // Lines the text has no more go first (a new one may be called as they were); tables of an er, which its operation leaves.
  const gone = new Set(before.filter((k) => !kept.has(k)));
  if (kind === 'er') {
    const now = new Set(thingKeys('er', op)), others = (ctx.kinds ?? []).filter((k) => k.key !== record.key).map(membersOf);
    for (const k of thingKeys('er', held.spec)) if (!now.has(k) && !others.some((o) => o.has(k))) gone.add(k);
  }
  const dropped = [...gone].filter((k) => { const el = byKey.get(k); return !!el && !held.release.includes(el.id); });
  const ops: Spec[] = [
    ...held.release.map((id) => ({ op: 'update', id, set: { key: null } })),
    ...(dropped.length ? [{ op: 'delete', ids: dropped.map((k) => byKey.get(k)?.id) }] : []),
    ...renames(pairs.flatMap((p) => { const el = byKey.get(p.was); return el && !held.release.includes(el.id) ? [{ id: el.id, ...p }] : []; })),
    tidied(op),
  ];
  const box = unionOuterBounds(mine);
  return placed(ops, record.key, elements, ctx, box && { x: Math.round(box.x), y: Math.round(box.y) });
}
