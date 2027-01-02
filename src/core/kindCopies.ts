// Copies of a diagram kind: a diagram copied whole (duplicated, pasted, taken from the scratchpad or from a
// template) is a diagram of its own, made again on its own. Its things get keys of their own, and the drawing a
// record of it. Of a diagram copied in part the copies are shapes and lines like any other.
// Pure, no DOM.
import { splitEnd } from './kindBase.ts';
import type { Fields, KindName, KindRecord } from './kindBase.ts';
import { fieldsOf, heldKind, livingKinds, membersOf, str, thingKeys } from './kindHeld.ts';
import { freeKindKey, linesOf } from './kindNames.ts';
import { tidied } from './kindText.ts';
import { isKey } from './scene.ts';
import type { DrawElement } from './types.ts';

type Spec = Record<string, unknown>;

/** The diagrams that lie whole in `chosen` (some of `all`, a drawing's elements): what is to be kept with a part of a drawing. */
export function kindsWithin(chosen: readonly DrawElement[], all: readonly DrawElement[], kinds: readonly KindRecord[]): KindRecord[] {
  const mine = new Set(chosen.map((el) => el.key));
  return livingKinds(all, kinds).filter((k) => { const members = membersOf(k); return all.every((el) => el.key === undefined || !members.has(el.key) || mine.has(el.key)); });
}

/** What was written of a kind with its things called otherwise (a screen's parts keep their names: they are the screen's own). */
function called(kind: KindName, spec: Spec, as: (key: string) => string): Spec {
  const one = (v: Fields): Spec => ({ ...v, ...(v.key === undefined ? {} : { key: as(str(v.key)) }) });
  const end = (v: unknown): string => { const s = str(v); if (kind !== 'er' && kind !== 'wireframe') return as(s); const [thing] = splitEnd(s, (k) => fieldsOf(kind === 'er' ? spec.tables : spec.screens).some((t) => t.key === k)); return `${as(thing)}${s.slice(thing.length)}`; };
  const line = (v: Fields): Spec => ({ ...v, from: end(v.from), to: end(v.to), ...(str(v.key).includes('>') ? {} : { key: as(str(v.key)) }) });
  const tree = (v: Fields, kids: string): Spec => ({ ...one(v), ...(v[kids] === undefined ? {} : { [kids]: fieldsOf(v[kids]).map((c) => tree(c, kids)) }) });
  const list = (field: string, by: (v: Fields) => Spec): Spec => (spec[field] === undefined ? {} : { [field]: fieldsOf(spec[field]).map(by) });
  return {
    ...spec, ...list('actors', one), ...list('messages', line), ...list('tables', one), ...list('relations', line), ...list('lanes', one), ...list('edges', line), ...list('screens', one), ...list('links', line),
    ...list('steps', (v) => ({ ...one(v), ...(v.lane === undefined ? {} : { lane: as(str(v.lane)) }) })),
    ...(kind === 'mindmap' ? { root: tree(spec.root as Fields, 'children') } : {}), ...(kind === 'fishbone' ? list('causes', (v) => tree(v, 'causes')) : {}),
  };
}

/**
 * The record of a copy of a diagram, and the key of each of its elements (by the original's id); null when a key
 * would be none (too long). `as`: what its things are called in the copy; `key`: the copy's own key.
 */
function copyOf(record: KindRecord, elements: readonly DrawElement[], key: string, as: (key: string) => string): { record: KindRecord; keys: Map<string, string> } | null {
  const held = heldKind(record, elements), { kind } = record;
  // What holds others first: a thing called after what it hangs on is called after that one's copy.
  const names = new Map<string, string>([[record.key, key]]);
  const after = (k: string): string | undefined => { for (let at = k.lastIndexOf('.'); at > 0; at = k.lastIndexOf('.', at - 1)) { const of = names.get(k.slice(0, at)); if (of !== undefined) return `${of}${k.slice(at)}`; } return undefined; };
  const messages = kind === 'sequence' ? fieldsOf(held.spec.messages).map((m) => str(m.key)) : [];
  const own = [held.spec.relations, held.spec.edges, held.spec.links].flatMap(fieldsOf).map((l) => str(l.key)).filter((k) => !k.includes('>'));
  for (const k of [...thingKeys(kind, held.spec), ...messages, ...own]) if (!names.has(k)) names.set(k, after(k) ?? as(k));
  const to = (k: string): string => names.get(k) ?? after(k) ?? as(k);
  const spec = { ...called(kind, held.spec, to), ...(key === kind ? {} : { key }) } as Spec;
  if (key === kind) delete spec.key;
  const into = new Map([...held.into].map(([k, line]) => [to(k), line])), lines = new Map(linesOf(kind, spec, into).map((l) => [l.was, l.now]));
  const members = membersOf(record), keys = new Map<string, string>();
  for (const el of elements) {
    if (el.key === undefined || !members.has(el.key) || held.release.includes(el.id)) continue;
    const now = el.key.includes('>') ? lines.get(el.key) : to(el.key);
    if (now === undefined) continue;
    if (!isKey(now)) return null;
    keys.set(el.id, now);
  }
  if (!isKey(key)) return null;
  const { op: _op, ...written } = tidied({ op: kind, ...spec });
  const made = elements.flatMap((el) => (el.key !== undefined && record.made.includes(el.key) && keys.has(el.id) ? [keys.get(el.id) ?? ''] : []));
  return { record: { key, kind, spec: written, made }, keys };
}

/**
 * Copies put into a drawing (`copies[i]` is that of `originals[i]`, with no key) with the diagrams among them their
 * own: their keys, and the records the drawing holds from then on besides its own. `held`: the diagrams that lie
 * whole in the originals (kindsWithin); `there`: the drawing they go into, and its diagrams.
 */
export function copiedKinds(originals: readonly DrawElement[], copies: readonly DrawElement[], held: readonly KindRecord[], there: readonly DrawElement[], kinds: readonly KindRecord[]): { copies: DrawElement[]; kinds: KindRecord[] } {
  const taken = new Set(there.flatMap((el) => (el.key === undefined ? [] : [el.key])));
  const keys = new Map<string, string>();
  let all = [...kinds], els = [...there];
  for (const k of held) {
    // Called as they were where nothing else is (cut and put back); else with a number after them.
    for (let n = 1; n < 1000; n++) {
      const key = freeKindKey(k.kind, n === 1 ? k.key : k.key.replace(/-\d+$/, ''), els, all);
      const done = copyOf(k, originals, key, (name) => (n === 1 ? name : `${name}-${n}`));
      if (!done) break;
      const given = [...done.keys.values()];
      if (given.some((name) => taken.has(name)) || new Set(given).size !== given.length) continue;
      for (const [id, name] of done.keys) { keys.set(id, name); taken.add(name); }
      all = [...all.filter((o) => o.key !== key), done.record];
      els = [...els, ...originals.flatMap((el) => { const name = done.keys.get(el.id); return name === undefined ? [] : [{ ...el, key: name }]; })];
      break;
    }
  }
  return { copies: copies.map((c, i) => { const key = keys.get(originals[i].id); return key === undefined ? c : { ...c, key }; }), kinds: all };
}

/** The diagrams of a template as they come into a drawing under `prefix` (null: as they are), each key by the element's id in the template. */
export function templateKinds(elements: readonly DrawElement[], held: readonly KindRecord[], prefix: string | null, there: readonly DrawElement[], kinds: readonly KindRecord[]): { records: KindRecord[]; keys: Map<string, string> } {
  const records: KindRecord[] = [], keys = new Map<string, string>();
  for (const k of held) {
    const base = prefix ? `${prefix}.${k.key}` : k.key, key = freeKindKey(k.kind, base, there, [...kinds, ...records]);
    const done = copyOf(k, elements, key, (name) => (prefix ? `${prefix}.${name}` : name));
    if (!done) continue;
    records.push(!prefix && key === k.key ? k : done.record);
    for (const [id, name] of done.keys) keys.set(id, name);
  }
  return { records, keys };
}
