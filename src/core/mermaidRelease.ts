// A Mermaid diagram released: its one element turned into konai's own boxes, lines and texts, called by the names of
// its text. A flowchart, a sequence, an ER diagram and a mind map are drawn anew konai's way (mermaidShapes.ts) — when all
// the words and lines of the picture come along; else, and a state and a class diagram, they are taken apart as they
// are seen (mermaidTakeApart.ts).
// Pure, no DOM. Mermaid is to be read first (mermaidEngine.ts).
// See docs/superpowers/specs/2026-12-31-mermaid-rebuild-design.md §7.
import { ARROWHEAD_SIZES, arrowheadPoints } from './arrowheads.ts';
import { isLinear, updateBoundArrows } from './bindings.ts';
import { DEFAULT_STYLE, canDropStroke, drawnPoints } from './elements.ts';
import type { MeasureFn, Rng } from './elements.ts';
import { DEFAULT_FONT } from './fonts.ts';
import { MAX_GROUP_DEPTH } from './groups.ts';
import { move } from './hit.ts';
import type { KindRecord } from './kindBase.ts';
import { DEFAULT_LINE_LABEL_SIZE, LINE_LABEL_GAP, MAX_LABEL_SIZE, canHoldLabels, labelBoxes, labelColor } from './labels.ts';
import { renderMermaid } from './mermaidEngine.ts';
import { RELEASE_NOTES, unlooked, unreadable } from './mermaidNotes.ts';
import { lineWords, mermaidSet, USUAL_SIZE } from './mermaidElement.ts';
import { inkForBoth, paintMermaid, releasedFill, releasedWidth, writtenItself } from './mermaidPaint.ts';
import type { Painted, PaintedShape, PaintedText } from './mermaidPaint.ts';
import { faultOf, partsOrWhy } from './mermaidParts.ts';
import type { MermaidPart, MermaidParts, MermaidThing } from './mermaidParts.ts';
import { mermaidShapes } from './mermaidShapes.ts';
import { ONE_COLOUR, STYLED_WORDS, runsOver, styledWords, takeApart } from './mermaidTakeApart.ts';
import { madeSized, wordsInFont, wordsSized } from './mermaidReleaseSize.ts';
import { outerBounds, unionOuterBounds } from './rotate.ts';
import type { Box, DrawElement, ElementStyle, FlowDirection, MermaidElement } from './types.ts';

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
  /** One operation done on an empty drawing, in this style and font (ops.ts); why not, when it is refused. */
  draw: (op: Fields, style: ElementStyle, font: string) => { elements: DrawElement[]; kinds?: KindRecord[]; direction?: FlowDirection } | string;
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
  private readonly cut: [string, string][] = [];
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
    if (said.length > 64) this.cut.push([said, said.slice(0, 64)]);
    return said.slice(0, 64);
  }
  /** What is not called as the text calls it. `said`: the text's own names → what they became before a clash with the drawing was looked for. */
  notes(said: Iterable<readonly [string, string]>, more: readonly (readonly [string, string])[] = []): string[] {
    const list = [...said], known = new Set(list.map(([, id]) => id));
    const all = [...list.map(([name, id]) => [name, this.given.get(id) ?? id] as const), ...[...this.given].filter(([id]) => !known.has(id)), ...this.cut, ...more];
    const changed = [...new Set(all.filter(([name, key]) => name !== key).map(([name, key]) => `${name} → ${key}`))];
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
  const drawn = new Set([...idsOf(parts)].map(plainId));
  const nodes = (v: unknown): number => (isFields(v) ? 1 + (Array.isArray(v.children) ? v.children.reduce((n: number, c) => n + nodes(c), 0) : 0) : 0);
  // (A mind map's nodes may share a name: counted.)
  if (op.op === 'mindmap') return nodes(op.root) === new Set(parts.parts.filter((p) => /^mindmap-node( |$)/.test(p.thing?.kind ?? '')).map((p) => p.thing)).size;
  const read = new Set([...listOf(op.nodes), ...listOf(op.groups), ...listOf(op.actors), ...listOf(op.tables)].map((x) => plainId(String(x.key))));
  return read.size === drawn.size && [...read].every((id) => drawn.has(id));
}
/** The names the text gives its boxes, frames and actors, as Mermaid marks them. */
const idsOf = (parts: MermaidParts): Set<string> => new Set(parts.parts.flatMap((p) => { const id = /^[nsp]:(.+)$/s.exec(p.thing?.mark ?? '')?.[1]; return id === undefined ? [] : [id]; }));
/** An id without what a key cannot hold. */
const plainId = (id: string): string => id.trim().replace(/[\s>]+/g, '_').slice(0, 64);

/** The words an element shows. */
function wordsOf(el: DrawElement): string[] {
  if (el.type === 'text' || el.type === 'note') return [el.text];
  if (el.type === 'table') return el.cells.flat().map((c) => c.text);
  if (isLinear(el)) return el.label ? [el.label] : [];
  return canHoldLabels(el) ? Object.values(el.labels ?? {}) : [];
}
const closedUp = (s: string): string => s.replace(/\s+/g, '');
/** Whether a section of the picture holds lines between two others. */
const isLineSection = (section: string): boolean => /\b(edgePaths|mindmap-edges|messages)\b/.test(section);
const isLine = (p: MermaidPart): boolean => p.type === 'shape' && isLineSection(p.thing?.section ?? '');
const linesOf = (parts: MermaidParts): number => new Set(parts.parts.filter(isLine).map((p) => p.thing)).size;
/**
 * Whether konai's drawing says all that the picture does, and nothing else: the same words on as many things, as many
 * lines, a sequence with nothing in it but actors and messages, no label over another's words or over a box.
 */
function saysAll(op: Fields, parts: MermaidParts, elements: readonly DrawElement[], measure: MeasureFn): boolean {
  // (A lifeline is a line, a message an arrow.)
  if (elements.filter((e) => (op.op === 'sequence' ? e.type === 'arrow' : isLinear(e))).length !== linesOf(parts)) return false;
  if (op.op === 'sequence' && parts.parts.some((p) => !/^(participants|messages)$/.test(p.thing?.section ?? '') || /\bsequenceNumber/.test(p.role))) return false;
  const seen = new Map<unknown, string>();
  for (const p of parts.parts) {
    if (p.type !== 'text' || /\bactor-bottom\b/.test(p.role)) continue;
    // (A key's PK is said by the row's bold words, its FK by slanted ones. Of a table every word is its own.)
    if (/\battribute-keys\b/.test(p.role)) { if (/[^PFK,\s]/.test(p.text)) return false; continue; }
    const of = !p.thing || /\battribute-/.test(p.role) ? p : p.thing;
    seen.set(of, `${seen.get(of) ?? ''}${closedUp(p.text)}`);
  }
  // (A relation's label has how many of each side behind it.)
  const said = elements.flatMap((e) => wordsOf(e).map((w) => closedUp(op.op === 'er' && isLinear(e) ? w.replace(/（(1|多) : (1|多)）$|^(1|多) : (1|多)$/, '') : w))).filter((w) => w !== '');
  if ([...seen.values()].sort().join('\n') !== said.sort().join('\n')) return false;
  const lines = elements.filter(isLinear), labels = lines.map((e) => labelBoxes(e, measure)), boxes = elements.filter((e) => !isLinear(e) && !(e.type === 'rectangle' && e.backgroundColor === 'transparent' && elements.some((o) => o !== e && !isLinear(o) && holds(e, o))));
  const over = (a: Box, b: Box): boolean => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 2 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 2;
  // Lines side by side: one, or its head, through the words of another. (A message goes over the lifelines between its two.)
  const heads = lines.map((e) => (['start', 'end'] as const).flatMap((end) => ((end === 'start' ? e.startArrowhead : e.endArrowhead) ? [arrowheadPoints(e, end) ?? []] : [])));
  if (op.op !== 'sequence' && labels.some((mine, i) => mine.some((b) => {
    const inner = { x: b.x, y: b.y + 3, width: b.width, height: b.height - 6 };
    return lines.some((e, j) => j !== i && (runsOver(drawnPoints(e).map(([x, y]) => [e.x + x, e.y + y]), inner) || heads[j].some(([tip, one, two]) => runsOver([one, tip, two, one], inner))));
  }))) return false;
  return !labels.some((mine, i) => mine.some((a) => labels.some((other, j) => j > i && other.some((b) => over(a, b))) || boxes.some((e) => over(a, outerBounds(e)))));
}
/**
 * How far apart the ranks are set for the words of the lines: the tables of an ER diagram, whose words are right of
 * the middle between them; the boxes of a flowchart side by side with two lines between the same two (there and
 * back), whose words are to be clear of the other's head.
 */
function roomFor(op: Fields, measure: MeasureFn, font: string, size: number | undefined): Fields {
  // (Small words of lines are nearly as big as those of the boxes, by whose size the drawing is then made smaller.)
  const more = size === undefined ? 1 : Math.max(1, lineWords(size) / DEFAULT_LINE_LABEL_SIZE / (size / madeFor(op)));
  if (op.op === 'diagram' && (op.layout === 'LR' || op.layout === 'RL')) {
    const edges = listOf(op.edges), pair = (e: Fields): string => JSON.stringify([String(e.from), String(e.to)].sort());
    const beside = edges.filter((e) => edges.some((o) => o !== e && pair(o) === pair(e)));
    const wide = Math.max(0, ...beside.flatMap((e) => String(e.label ?? '').split('\n').map((l) => measure(l, DEFAULT_LINE_LABEL_SIZE, font))));
    return wide ? { ranksep: Math.ceil((wide + 2 * (ARROWHEAD_SIZES.medium + 2 * LINE_LABEL_GAP)) * more) } : {};
  }
  const widest = Math.max(0, ...listOf(op.relations).flatMap((r) => String(r.label ?? '').split('\n').map((l) => measure(`${l}（1 : 多）`, DEFAULT_LINE_LABEL_SIZE, font))));
  return widest ? { ranksep: Math.max(120, Math.ceil((widest + 2 * LINE_LABEL_GAP) * more) * 2) } : {};
}
const holds = (a: Box, b: Box): boolean => a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height;

/** Whether the words of the diagram are all of the one size it has, none of a size its text writes: konai's own drawing can have them so. */
const plainWords = (el: MermaidElement, parts: MermaidParts): boolean => parts.parts.every((p) => p.type !== 'text' || (p.size === (el.labelSize ?? USUAL_SIZE) && (el.labelSize === undefined || !p.sizeSaid)));
/** The size that each operation makes its boxes for. */
const madeFor = (op: Fields): number => (op.op === 'er' || op.op === 'mindmap' ? 16 : 20);
/**
 * konai's own drawing of the text (`elements`, at 1:1) in the look the diagram is seen in (`painted`, at its scale): every box, frame,
 * lifeline and line in the colours, fill, width and dashes of its thing, its words in its line's colour (inkForBoth;
 * `notes`: said when that changes one). Null when that cannot be: a thing the text itself writes several colours for, or
 * words in another, no line at all, a thing or an element that has no other.
 */
function dressed(op: Fields, painted: readonly Painted[], elements: readonly DrawElement[], roughness: MermaidElement['roughness'], names: Names, notes: Set<string>): DrawElement[] | null {
  const things = new Map<MermaidThing, { shapes: PaintedShape[]; words: PaintedText[]; text: string }>(), labels = new Map<string, PaintedText[]>();
  for (const q of painted) {
    const thing = q.part.thing;
    if (!thing) return null;
    // (A lifeline goes on under its actor's second box, which konai does not draw.)
    if (/\bactor-bottom\b/.test(q.part.role)) continue;
    if (/\bedgeLabels\b/.test(thing.section)) { if (q.type === 'text') labels.set(thing.id, [...(labels.get(thing.id) ?? []), q]); continue; }
    const t = things.get(thing) ?? { shapes: [], words: [], text: '' };
    things.set(thing, t);
    if (q.type === 'shape') t.shapes.push(q); else { t.words.push(q); t.text += closedUp(q.part.text); }
  }
  const keyed = new Map(elements.flatMap((e) => (e.key === undefined ? [] : [[e.key, e] as const]))), looks = new Map<DrawElement, Partial<ElementStyle>>();
  const line = (q: PaintedShape, ink = q.stroke ?? 'transparent'): Partial<ElementStyle> => ({ strokeColor: ink, strokeStyle: q.dash, roughness, ...(q.stroke ? { strokeWidth: releasedWidth(q) } : {}) });
  /** The colour of a thing with its words; null: there is none for both. */
  const inkOf = (q: PaintedShape, words: readonly PaintedText[], on?: readonly string[]): string | null => {
    const ink = inkForBoth(q, words, on);
    if (ink !== null && (ink !== (q.stroke ?? 'transparent') || words.some((w) => w.color !== labelColor({ strokeColor: ink })))) notes.add(ONE_COLOUR);
    return ink;
  };

  // The boxes; a mind map's by their place in the text (they may share a name).
  const nodes: Fields[] = [], walk = (v: unknown): void => { if (isFields(v)) { nodes.push(v); listOf(v.children).forEach(walk); } };
  walk(op.root);
  const boxes = new Map<string, DrawElement>();
  for (const [thing, { shapes, words, text }] of things) {
    if (isLineSection(thing.section)) continue;
    const node = op.op === 'mindmap' ? nodes.shift() : undefined;
    if (op.op === 'mindmap' && closedUp(String(node?.label ?? '')) !== text) return null;
    const key = names.of(node ? node.key : plainId(/^[nsp]:(.+)$/s.exec(thing.mark ?? '')?.[1] ?? '')), made = keyed.get(String(key));
    const outline = shapes.filter((q) => !/\bactor-line\b/.test(q.part.role)), main = outline.find((q) => q.fill !== null) ?? outline[0];
    if (!main || !made || (main.stroke === null && !canDropStroke(made.type))) return null;
    // (A line or a fill of its that is only mended, to be seen where it is, goes with the rest.)
    if (outline.some((q) => (q.stroke !== null && ((q.stroke !== main.stroke && writtenItself(q.part.stroke)) || q.dash !== main.dash || (q.width !== main.width && !/\bdivider\b/.test(q.part.role)))) || (q.fill !== null && q.fill !== main.fill && writtenItself(q.part.fill)))) return null;
    // (A person's name is under it in the picture, on it in konai's.)
    const ink = inkOf(main, words, outline.some((q) => /\bactor-man\b/.test(q.part.role)) && !main.paper && main.ground ? [main.ground] : undefined);
    if (ink === null) return null;
    const backgroundColor = releasedFill(main);
    looks.set(made, { ...line(main, ink), backgroundColor, ...(main.paper && backgroundColor === 'transparent' ? {} : { fillStyle: main.fillStyle, ...(main.fillDensity === undefined ? {} : { fillDensity: main.fillDensity }), ...(main.fillAngle === undefined ? {} : { fillAngle: main.fillAngle }) }) });
    boxes.set(thing.id, made);
    const life = shapes.find((q) => /\bactor-line\b/.test(q.part.role)), led = keyed.get(`${String(key)}.life`);
    if (life?.stroke && led) looks.set(led, line(life));
  }
  // The lines: a sequence's in their order, a mind map's by the box they go to, the others by name.
  const arrows = elements.filter((e) => e.type === 'arrow');
  for (const [thing, { shapes, words }] of things) {
    if (!isLineSection(thing.section)) continue;
    const child = boxes.get(thing.id.replace(/^edge:/, ''))?.id;
    const made = op.op === 'sequence' ? arrows.shift() : op.op === 'mindmap' ? elements.find((e) => isLinear(e) && child !== undefined && e.endBinding?.elementId === child) : keyed.get(names.after((thing.mark ?? '').replace(/^e:/, '')));
    const way = shapes.find((q) => !/\b(marker|arrowhead)\b/.test(q.part.role));
    if (!way?.stroke || !made || !isLinear(made)) return null;
    if (shapes.some((q) => (q.stroke !== null && q.stroke !== way.stroke && writtenItself(q.part.stroke)) || (q !== way && q.fill !== null && !q.paper && q.fill !== way.stroke && writtenItself(q.part.fill)))) return null;
    const ink = inkOf(way, [...words, ...(labels.get(thing.id) ?? [])]);
    if (ink === null) return null;
    looks.set(made, line(way, ink));
  }
  return elements.every((e) => looks.has(e)) ? elements.map((e) => ({ ...e, ...looks.get(e) }) as DrawElement) : null;
}

/** The words of the picture that are in none of the shapes: said, not dropped in silence. */
function wordsLeftOut(parts: MermaidParts, elements: readonly DrawElement[]): string[] {
  const there = elements.flatMap(wordsOf).map(closedUp).join('\n');
  const left = new Set<string>();
  for (const p of parts.parts) if (p.type === 'text' && !there.includes(closedUp(p.text))) left.add(p.text.trim());
  return left.size ? [`${RELEASE_NOTES.words}${few([...left].map((w) => JSON.stringify(w)))}`] : [];
}

/** How many of its lines are in none of the shapes. */
const linesLeftOut = (parts: MermaidParts, elements: readonly DrawElement[]): string[] => {
  const drawn = linesOf(parts), there = elements.filter((e) => isLinear(e) && (e.key?.includes('>') || e.startBinding || e.endBinding) && !e.key?.endsWith('.life')).length;
  return there < drawn ? [`${RELEASE_NOTES.gone}${drawn - there}`] : [];
};

/**
 * `el` as shapes, at its place in the drawing: its opacity and its groups are theirs, their colours,
 * fills and lines those it is seen in (mermaidPaint.ts). A string: why it cannot be (then nothing is to change).
 */
export function releaseMermaid(el: MermaidElement, ctx: ReleaseContext): Released | string {
  try {
    return released(el, ctx);
  } catch (e) {
    return unreadable(faultOf(e));
  }
}
/** The part of its box that a diagram is seen in. */
function seenIn(el: MermaidElement, parts: MermaidParts, scale: number): MermaidElement {
  const width = parts.width * scale, height = parts.height * scale;
  return { ...el, x: el.x + (el.width - width) / 2, y: el.y + (el.height - height) / 2, width, height };
}
function released(el: MermaidElement, ctx: ReleaseContext): Released | string {
  const drawn = renderMermaid(el.code, mermaidSet(el));
  if (!drawn.ok) return unreadable(drawn);
  const parts = partsOrWhy(drawn);
  if (!parts.ok) return unreadable(parts);
  if (!parts.parts.length) return 'the text says nothing to draw';
  const keys = new Set(ctx.others.flatMap((e) => (e.key === undefined ? [] : [e.key])));
  const outer = el.groupIds ?? [];
  const inPlace = (made: DrawElement): DrawElement => ({
    ...made, opacity: el.opacity,
    // (Bigger words a file does not keep.)
    ...('labelSize' in made && made.labelSize !== undefined && made.labelSize > MAX_LABEL_SIZE ? { labelSize: MAX_LABEL_SIZE } : {}),
    ...(made.groupIds || outer.length ? { groupIds: [...(made.groupIds ?? []), ...outer].slice(0, MAX_GROUP_DEPTH) } : {}),
  });

  // As it is seen: in a box of other proportions as big as fits, in the middle (render/mermaid.ts).
  const seen = Math.min(el.width / parts.width, el.height / parts.height);
  // (One that nobody made bigger or smaller is 1:1, should another version of Mermaid draw it a little otherwise.)
  const asMade = el.width === el.naturalWidth && el.height === el.naturalHeight, scale = asMade || Math.abs(seen - 1) < 1e-6 ? 1 : seen;

  const read = drawn.kind === 'state' || drawn.kind === 'class' ? null : mermaidShapes(el.code);
  if (read?.ok && plainWords(el, parts) && sameThings(read.op, parts)) {
    const names = new Names(keys);
    const font = el.labelFont ?? DEFAULT_FONT, done = ctx.draw({ ...renamed(read.op, names, ctx.kinds, keys), ...roomFor(read.op, ctx.measure, font, el.labelSize) }, { ...DEFAULT_STYLE, strokeColor: el.strokeColor }, font);
    // (One that says no size — of before — has konai's own sizes now.)
    const shapes = typeof done === 'string' ? [] : el.labelSize === undefined ? wordsInFont(done.elements, font) : wordsSized(wordsInFont(done.elements, font), el.labelSize, madeFor(read.op), ctx.measure);
    let made: DrawElement[] | null = null;
    const changed = new Set<string>();
    if (shapes.length && saysAll(read.op, parts, shapes, ctx.measure)) made = dressed(read.op, paintMermaid(parts.parts, el, ctx.paper, scale), shapes, el.roughness, names, changed);
    if (made && typeof done !== 'string') {
      const sized = madeSized(made, scale), from = unionOuterBounds(sized), to = outerBounds(asMade ? el : seenIn(el, parts, seen));
      const moved = from ? sized.map((e) => move(e, to.x - from.x, to.y - from.y)) : sized;
      const elements = moved.map(inPlace);
      if (parts.parts.some((p) => p.type === 'text' && styledWords(p))) changed.add(STYLED_WORDS);
      const notes = [...unlooked(read.notes), ...[...changed].map((n) => `${RELEASE_NOTES.looks}${n}`), ...names.notes(read.names ?? [...idsOf(parts)].map((id) => [id, plainId(id)] as const))];
      const kind = done.kinds?.at(-1);
      return { elements: updateBoundArrows(elements), notes, ...(kind ? { kind } : {}), ...(done.direction ? { direction: done.direction } : {}) };
    }
  }

  const painted = paintMermaid(parts.parts, el, ctx.paper, seen);
  const apart = takeApart({ width: parts.width, height: parts.height, painted }, el, { paper: ctx.paper, measure: ctx.measure, rng: ctx.rng });
  const names = new Names(keys);
  names.give(apart.elements.flatMap((e) => (e.key === undefined || /[>#]|\.(life|end)$/.test(e.key) ? [] : [e.key])));
  const used = new Set(keys), numbered: [string, string][] = [];
  const elements = apart.elements.map((e) => {
    if (e.key === undefined) return inPlace(e);
    const said = names.after(e.key);
    let key = said;
    for (let n = 2; used.has(key); n++) key = `${said.slice(0, 60)}-${n}`;
    used.add(key);
    if (key !== said) numbered.push([said, key]);
    return inPlace({ ...e, key });
  });
  return { elements, asSeen: true, notes: [...parts.warnings, ...(apart.notes.length ? [`${RELEASE_NOTES.looks}${apart.notes.join('; ')}`] : []), ...names.notes(apart.names, numbered), ...wordsLeftOut(parts, elements), ...linesLeftOut(parts, elements)] };
}
