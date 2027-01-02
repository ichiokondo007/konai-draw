// What the diagrams of a drawing are called: a key free for another one, and the names of a diagram's lines.
// Pure, no DOM.
import { isFields, splitEnd } from './kindBase.ts';
import type { Fields, KindName, KindRecord } from './kindBase.ts';
import { fieldsOf, lineName, livingKinds, str } from './kindHeld.ts';
import type { DrawElement } from './types.ts';

export const keysOf = (elements: readonly DrawElement[]): Set<string> => new Set(elements.flatMap((el) => (el.key === undefined ? [] : [el.key])));

/** A key for another diagram of a kind: `base`, or base-2, base-3…, whichever no diagram and no thing of the drawing goes by. */
export function freeKindKey(kind: KindName, base: string, elements: readonly DrawElement[], kinds: readonly KindRecord[]): string {
  const living = livingKinds(elements, kinds), keys = [...keysOf(elements)];
  const taken = (key: string): boolean => living.some((k) => k.key === key) || kinds.some((k) => k.key === key && k.kind !== kind) || keys.some((k) => k === key || k.startsWith(`${key}.`))
    // (The messages of the first sequence are m1, m2… with nothing before them.)
    || (key === 'sequence' && keys.some((k) => /^m\d+$/.test(k)));
  let key = base;
  for (let n = 2; taken(key); n++) key = `${base.slice(0, 50)}-${n}`;
  return key;
}

/** The lines of a kind's operation: the name each has as an element, and the name it goes by now (see lineName). `into`: the lines that hang on a thing (Held.into). */
export function linesOf(kind: KindName, op: Fields, into: ReadonlyMap<string, string>): { was: string; now: string }[] {
  const names = new Set<string>();
  const ended = (v: unknown, end: (x: unknown) => string = str): { was: string; now: string }[] => fieldsOf(v).map((l) => ({ was: str(l.key), now: l.key !== undefined && !str(l.key).includes('>') ? str(l.key) : lineName(end(l.from), end(l.to), names) }));
  const first = (v: unknown): string => splitEnd(str(v), (k) => fieldsOf(op.tables).some((t) => t.key === k))[0];
  if (kind === 'sequence') return fieldsOf(op.messages).map((m) => ({ was: str(m.key), now: str(m.key) }));
  if (kind === 'er') return ended(op.relations, first);
  if (kind === 'swimlane') return ended(op.edges);
  if (kind === 'wireframe') {
    const screens = fieldsOf(op.screens).map((s) => str(s.key));
    return ended(op.links, (v) => screens.find((k) => v === k || str(v).startsWith(`${k}.`)) ?? str(v));
  }
  const under = (from: string, to: string): { was: string; now: string } => ({ was: into.get(to) ?? '', now: `${from}>${to}` });
  if (kind === 'mindmap') {
    const walk = (v: Fields): { was: string; now: string }[] => fieldsOf(v.children).flatMap((c) => [under(str(v.key), str(c.key)), ...walk(c)]);
    return isFields(op.root) ? walk(op.root) : [];
  }
  if (kind === 'manual') { const steps = fieldsOf(op.steps).map((s) => str(s.key)); return steps.slice(1).map((k, i) => under(steps[i], k)); }
  return [];
}
