// A Mermaid diagram released: its one element turned into konai's own boxes, lines and texts, called by the names of
// its text. A flowchart, a sequence, an ER diagram and a mind map are drawn anew konai's way (mermaidShapes.ts); a state
// and a class diagram, and a text konai's reading refuses, are taken apart as they are seen (mermaidTakeApart.ts).
// Pure, no DOM. Mermaid is to be read first (mermaidEngine.ts).
// See docs/superpowers/specs/2026-12-31-mermaid-rebuild-design.md §7.
import { isLinear, updateBoundArrows } from './bindings.ts';
import { DEFAULT_STYLE } from './elements.ts';
import type { MeasureFn, Rng } from './elements.ts';
import { MAX_GROUP_DEPTH } from './groups.ts';
import { move } from './hit.ts';
import type { KindRecord } from './kindBase.ts';
import { canHoldLabels } from './labels.ts';
import { renderMermaid } from './mermaidEngine.ts';
import { RELEASE_NOTES, unreadable } from './mermaidNotes.ts';
import { mermaidParts } from './mermaidParts.ts';
import type { MermaidParts } from './mermaidParts.ts';
import { mermaidShapes } from './mermaidShapes.ts';
import { takeApart } from './mermaidTakeApart.ts';
import { outerBounds, unionOuterBounds } from './rotate.ts';
import type { DrawElement, ElementStyle, FlowDirection, MermaidElement } from './types.ts';
import { inkOn } from './warnings.ts';

type Fields = Record<string, unknown>;
export interface Released {
  elements: DrawElement[];
  /** The kind it is now one of (a sequence, an ER diagram, a mind map); the direction a flowchart was laid out in. */
  kind?: KindRecord;
  direction?: FlowDirection;
  /** Taken apart where it was seen, not laid out anew. */
  asSeen?: true;
  /** What the shapes do not show of what the diagram did, and names that had to change. */
  notes: string[];
}
export interface ReleaseContext {
  /** The rest of the drawing: its keys are taken, and its lines may be tied to the diagram. */
  others: readonly DrawElement[];
  kinds: readonly KindRecord[];
  /** The drawing's ground (#rrggbb). */
  paper: string;
  measure: MeasureFn;
  rng: Rng;
  /** One operation done on an empty drawing, in this style (ops.ts); why not, when it is refused. */
  draw: (op: Fields, style: ElementStyle) => { elements: DrawElement[]; kinds?: KindRecord[]; direction?: FlowDirection } | string;
}

/** At most this many things of a list are named. */
const NAMED = 5;
const few = (list: readonly string[]): string => `${list.slice(0, NAMED).join(', ')}${list.length > NAMED ? ` and ${list.length - NAMED} more` : ''}`;
const isFields = (v: unknown): v is Fields => !!v && typeof v === 'object' && !Array.isArray(v);
const listOf = (v: unknown): Fields[] => (Array.isArray(v) ? v.filter(isFields) : []);

/** Names given out so that none is one of the drawing's: `id`, or `id-2`, `id-3`… */
class Names {
  private readonly taken = new Set<string>();
  private readonly given = new Map<string, string>();
  constructor(keys: Iterable<string>) {
    for (const key of keys) {
      this.taken.add(key);
      // (A line's ends and a lifeline's actor are taken with it: what is called after them would clash.)
      for (const part of key.replace(/#\d+$/, '').split('>')) this.taken.add(part);
      if (key.endsWith('.life')) this.taken.add(key.slice(0, -5));
    }
  }
  /** Names for `ids`, all of them known before the first is given: a number put to one never makes it another. */
  give(ids: readonly string[]): void {
    const all = new Set(ids);
    for (const id of all) {
      let name = id;
      for (let n = 2; this.taken.has(name) || (name !== id && all.has(name)); n++) name = `${id.slice(0, 60)}-${n}`;
      this.given.set(id, name);
    }
    for (const name of this.given.values()) this.taken.add(name);
  }
  readonly of = (id: unknown): unknown => (typeof id === 'string' ? this.given.get(id) ?? id : id);
  /** A line's name (a>b, a>b#2) and what is called after a thing (a#title, a.life), after the names given. */
  after(key: string): string {
    const line = /^(.*?)>(.*?)(#\d+)?$/s.exec(key), part = /^(.+?)(#.*|\.life|\.end)$/s.exec(key);
    const said = line ? `${String(this.of(line[1]))}>${String(this.of(line[2]))}${line[3] ?? ''}` : part ? `${String(this.of(part[1]))}${part[2]}` : String(this.of(key));
    return said.slice(0, 64);
  }
  notes(): string[] {
    const changed = [...this.given].filter(([id, name]) => id !== name).map(([id, name]) => `${id} → ${name}`);
    return changed.length ? [`${RELEASE_NOTES.keys}${few(changed)}`] : [];
  }
}

/** The operation with its things called by names the drawing has not. */
function renamed(op: Fields, names: Names, kinds: readonly KindRecord[], keys: ReadonlySet<string>): Fields {
  const { of } = names;
  const ends = (v: Fields): Fields => ({ ...v, from: of(v.from), to: of(v.to) });
  /** The kind's own name, where the usual one is taken: by another of the kind, or by what it calls its pieces. */
  const own = (name: string, piece: (name: string) => string[]): Fields => {
    let key = name;
    for (let n = 2; kinds.some((k) => k.key === key) || piece(key).some((k) => keys.has(k)); n++) key = `${name}-${n}`;
    return key === name ? {} : { key };
  };
  const keysOf = (list: Fields[]): string[] => list.map((x) => String(x.key));
  if (op.op === 'diagram') {
    const nodes = listOf(op.nodes), groups = listOf(op.groups);
    names.give(keysOf([...nodes, ...groups]));
    return {
      ...op, nodes: nodes.map((x) => ({ ...x, key: of(x.key) })), edges: listOf(op.edges).map((e) => ({ ...ends(e), key: names.after(String(e.key)) })),
      groups: groups.map((g) => ({ ...g, key: of(g.key), members: Array.isArray(g.members) ? g.members.map(of) : [] })),
    };
  }
  if (op.op === 'sequence') {
    const actors = listOf(op.actors), messages = listOf(op.messages);
    names.give(keysOf(actors));
    return { ...op, ...own('sequence', (name) => messages.map((_, i) => `${name === 'sequence' ? '' : `${name}.`}m${i + 1}`)), actors: actors.map((a) => ({ ...a, key: of(a.key) })), messages: messages.map(ends) };
  }
  if (op.op === 'er') {
    const tables = listOf(op.tables);
    names.give(keysOf(tables));
    return { ...op, ...own('er', () => []), tables: tables.map((t) => ({ ...t, key: of(t.key) })), ...(op.relations ? { relations: listOf(op.relations).map(ends) } : {}) };
  }
  const all: string[] = [];
  const walk = (node: unknown, on: (n: Fields) => Fields): unknown => (isFields(node) ? { ...on(node), ...(Array.isArray(node.children) ? { children: node.children.map((c) => walk(c, on)) } : {}) } : node);
  walk(op.root, (n) => { all.push(String(n.key)); return n; });
  names.give(all);
  return { ...op, ...own('mindmap', () => []), root: walk(op.root, (n) => ({ ...n, key: of(n.key) })) };
}

/**
 * Whether konai's reading of a text found the boxes Mermaid did (by its marks: n:id, s:id, p:id): a form of writing it
 * does not know may be read as another box, and then the picture is the one to go by.
 */
function sameThings(op: Fields, parts: MermaidParts): boolean {
  const drawn = new Set(parts.parts.flatMap((p) => { const id = /^[nsp]:(.+)$/s.exec(p.thing?.mark ?? '')?.[1]; return id === undefined ? [] : [plainId(id)]; }));
  const nodes = (v: unknown): number => (isFields(v) ? 1 + (Array.isArray(v.children) ? v.children.reduce((n: number, c) => n + nodes(c), 0) : 0) : 0);
  // (A mind map's nodes may share a name: counted.)
  if (op.op === 'mindmap') return nodes(op.root) === new Set(parts.parts.filter((p) => /^mindmap-node( |$)/.test(p.thing?.kind ?? '')).map((p) => p.thing)).size;
  const read = new Set([...listOf(op.nodes), ...listOf(op.groups), ...listOf(op.actors), ...listOf(op.tables)].map((x) => plainId(String(x.key))));
  return read.size === drawn.size && [...read].every((id) => drawn.has(id));
}
/** An id without what a key cannot hold. */
const plainId = (id: string): string => id.trim().replace(/[\s>]+/g, '_').slice(0, 64);

/** The words an element shows. */
function wordsOf(el: DrawElement): string[] {
  if (el.type === 'text' || el.type === 'note') return [el.text];
  if (el.type === 'table') return el.cells.flat().map((c) => c.text);
  if (isLinear(el)) return el.label ? [el.label] : [];
  return canHoldLabels(el) ? Object.values(el.labels ?? {}) : [];
}
/** The words of the picture that are in none of the shapes: said, not dropped in silence. (An ER key's PK / FK is said by the row's look, a message's number by the notes.) */
function wordsLeftOut(parts: MermaidParts, elements: readonly DrawElement[]): string[] {
  const plain = (s: string): string => s.replace(/\s+/g, '');
  const there = elements.flatMap(wordsOf).map(plain).join('\n');
  const left = new Set<string>();
  for (const p of parts.parts) if (p.type === 'text' && !/\b(attribute-keys|sequenceNumber|mindmap-icon)\b/.test(p.role) && !there.includes(plain(p.text))) left.add(p.text.trim());
  return left.size ? [`${RELEASE_NOTES.words}${few([...left].map((w) => JSON.stringify(w)))}`] : [];
}

/**
 * `el` as shapes, at its place in the drawing: its opacity and its groups are theirs, its colour that of their lines
 * and words. A string: why it cannot be (then nothing is to change).
 */
export function releaseMermaid(el: MermaidElement, ctx: ReleaseContext): Released | string {
  const drawn = renderMermaid(el.code);
  if (!drawn.ok) return unreadable(drawn);
  const parts = mermaidParts(drawn.svg);
  if (!parts.parts.length) return 'the text says nothing to draw';
  const keys = new Set(ctx.others.flatMap((e) => (e.key === undefined ? [] : [e.key])));
  const outer = el.groupIds ?? [];
  const inPlace = (made: DrawElement): DrawElement => ({
    ...made, opacity: el.opacity,
    ...(made.groupIds || outer.length ? { groupIds: [...(made.groupIds ?? []), ...outer].slice(0, MAX_GROUP_DEPTH) } : {}),
  });

  const read = drawn.kind === 'state' || drawn.kind === 'class' ? null : mermaidShapes(el.code);
  if (read?.ok && sameThings(read.op, parts)) {
    const names = new Names(keys);
    const done = ctx.draw(renamed(read.op, names, ctx.kinds, keys), { ...DEFAULT_STYLE, strokeColor: el.strokeColor });
    if (typeof done !== 'string' && done.elements.length) {
      const from = unionOuterBounds(done.elements), to = outerBounds(el);
      const moved = from ? done.elements.map((e) => move(e, to.x - from.x, to.y - from.y)) : done.elements;
      // Words on a ground of the text's own are in a colour that is seen on it.
      const elements = moved.map((e) => inPlace(!isLinear(e) && e.backgroundColor.startsWith('#') ? { ...e, ...(e.strokeColor === 'transparent' ? {} : { strokeColor: inkOn(e.backgroundColor, e.strokeColor) }) } : e));
      const notes = [...read.notes.map((n) => n.replace(/^mermaid: /, '')), ...names.notes(), ...wordsLeftOut(parts, elements)];
      const kind = done.kinds?.at(-1);
      return { elements: updateBoundArrows(elements), notes, ...(kind ? { kind } : {}), ...(done.direction ? { direction: done.direction } : {}) };
    }
  }

  const apart = takeApart(parts, el, { paper: ctx.paper, measure: ctx.measure, rng: ctx.rng });
  const names = new Names(keys);
  names.give(apart.elements.flatMap((e) => (e.key === undefined || /[>#]|\.(life|end)$/.test(e.key) ? [] : [e.key])));
  const used = new Set(keys);
  const elements = apart.elements.map((e) => {
    if (e.key === undefined) return inPlace(e);
    const said = names.after(e.key);
    let key = said;
    for (let n = 2; used.has(key); n++) key = `${said.slice(0, 60)}-${n}`;
    used.add(key);
    return inPlace({ ...e, key });
  });
  return { elements, asSeen: true, notes: [...parts.warnings, ...(apart.notes.length ? [`${RELEASE_NOTES.looks}${apart.notes.join('; ')}`] : []), ...names.notes(), ...wordsLeftOut(parts, elements)] };
}
