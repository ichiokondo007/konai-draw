// Counting a finished drawing for the evaluation set: is everything that was asked for there (boxes, links,
// shapes, frames, texts), how many warnings does the whole drawing have, how many lines cross — and, for an
// edit, whether what was there kept its ids and stayed as it was. Pure: elements in, numbers out. The same
// count is used for a model answer replayed without an LLM and for what an LLM drew.
import { isBindable, isLinear } from '../../src/core/bindings.ts';
import { canHoldLabels } from '../../src/core/labels.ts';
import { sceneBounds } from '../../src/core/navigation.ts';
import { sceneWarnings } from '../../src/core/ops.ts';
import { outerBounds } from '../../src/core/rotate.ts';
import { lineOutline } from '../../src/core/route.ts';
import { shapeOf } from '../../src/core/shapes.ts';
import { tableTexts } from '../../src/core/table.ts';
import type { Box, DrawElement, LinearElement, Point } from '../../src/core/types.ts';
import { approxMeasure } from '../../src/mcp/measure.ts';

/** A box the request asks for: found when an element's text has one of these wordings; `shape` lists the kinds that suit it. */
export interface ExpectBox { name: string; text: string[]; shape?: string[] }
/** A frame the request asks for: something drawn round these boxes (with one of these wordings on it, when given). */
export interface ExpectGroup { text?: string[]; holds: string[] }
export interface Expect {
  boxes: ExpectBox[];
  /** Lines between boxes, by name, from → to; `a|b` is either of two, `*` anything (a line back to a step, from wherever). */
  links?: [string, string][];
  /** The request gives the lines no direction (a wiring, a relation). */
  undirected?: boolean;
  /** Words that must be somewhere in the drawing (a line's text, a title): each entry is its wordings. */
  texts?: string[][];
  groups?: ExpectGroup[];
  /** At least this many pictures (icons) are in the drawing. */
  minImages?: number;
}
/** What an edit must leave and change. */
export interface EditRule {
  /** The one thing to change: among the start's elements with these words, the one furthest `pick`; it must then have a new wording and, with `restyled`, another colour. */
  target?: { text: string[]; pick?: 'left' | 'right' | 'top' | 'bottom'; newText?: string[]; restyled?: boolean };
  /** Everything else must be exactly as it was (place too). */
  othersFixed?: boolean;
}
export interface Case {
  id: string;
  title: string;
  /** What kind of drawing it is, and which features it leans on (for the reader of a report). */
  kind: string;
  features: string[];
  /** The request, as a person would write it. */
  prompt: string;
  expect: Expect;
  /** Where it comes in the list. */
  order: number;
  /** An edit starts from this case's model answer (or, without this, from the case's own start.ops.json). */
  start?: string;
  /** The case needs the evaluation's little library of icons. */
  library?: boolean;
  edit?: EditRule;
}

export interface Found { found: number; total: number; missing: string[] }
export interface Metrics {
  /** There is a drawing with something in it. */
  complete: boolean;
  boxes: Found; links: Found; texts: Found; shapes: Found; groups: Found; images: Found;
  warnings: { overlap: number; label: number; lineAcross: number; total: number };
  /** Pairs of lines that cross (lines from or to one same box are not counted). */
  crossings: number;
  /** Lines and arrows with an end tied to nothing. */
  looseLines: number;
  elements: { total: number; byType: Record<string, number> };
  size: { width: number; height: number } | null;
  /** The share of elements that have a key. */
  keyShare: number;
  edit: { boxIdsKept: Found; targetChanged: boolean | null; othersUnchanged: Found | null } | null;
  pass: boolean;
}

const norm = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
/** Every text an element shows. */
function textsOf(el: DrawElement): string[] {
  if (el.type === 'text' || el.type === 'note') return [el.text];
  if (el.type === 'table') return tableTexts(el).flat();
  if (isLinear(el)) return el.label ? [el.label] : [];
  if (canHoldLabels(el)) return Object.values(el.labels ?? {}).filter((v): v is string => !!v);
  return [];
}
const says = (el: DrawElement, wordings: readonly string[]): boolean => {
  const texts = textsOf(el).map(norm), all = texts.join('');
  return wordings.some((w) => all.includes(norm(w)));
};
const saysExactly = (el: DrawElement, wordings: readonly string[]): boolean => {
  const texts = textsOf(el).map(norm);
  return wordings.some((w) => texts.includes(norm(w)));
};
const area = (b: Box): number => b.width * b.height;
const holds = (a: Box, b: Box): boolean => a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height;
const kindOf = (el: DrawElement): string => shapeOf(el) ?? el.type;
const tally = (missing: string[], total: number): Found => ({ found: total - missing.length, total, missing });

/** The boxes asked for, each given an element: the best match first (a box before a bare text, the very words before words inside more, the smaller thing — a box, not the frame named like it). */
function findBoxes(elements: readonly DrawElement[], boxes: readonly ExpectBox[]): Map<string, DrawElement> {
  const taken = new Set<string>(), out = new Map<string, DrawElement>();
  const solid = elements.filter((el) => !isLinear(el));
  for (const box of boxes) {
    const match = solid.filter((el) => !taken.has(el.id) && says(el, box.text))
      .sort((a, b) => Number(!isBindable(a)) - Number(!isBindable(b)) || Number(!saysExactly(a, box.text)) - Number(!saysExactly(b, box.text)) || area(outerBounds(a)) - area(outerBounds(b)))[0];
    if (!match) continue;
    taken.add(match.id);
    out.set(box.name, match);
  }
  return out;
}

/** How far from its shape a name written beside it may stand, in px. */
const NAME_GAP = 48;
const gap = (a: Box, b: Box): number => Math.hypot(Math.max(0, a.x - (b.x + b.width), b.x - (a.x + a.width)), Math.max(0, a.y - (b.y + b.height), b.y - (a.y + a.height)));

/**
 * The ids a line may be tied to and still be tied to this box: itself, what is grouped with it (its picture),
 * and what stands inside it (the pins of a part). A box found by a bare text (a name written beside its shape)
 * is that shape: the one the text stands in, else the nearest within a short way. `taken`: what belongs to
 * other boxes asked for, which is never this one's.
 */
function idsOf(el: DrawElement, elements: readonly DrawElement[], taken: ReadonlySet<string>): Set<string> {
  const out = new Set([el.id]);
  let body: DrawElement | undefined = isBindable(el) ? el : undefined;
  if (!body && !isLinear(el)) {
    const mine = outerBounds(el);
    const near = elements.filter((o) => isBindable(o) && o.type !== 'image' && !taken.has(o.id) && textsOf(o).length === 0 && gap(outerBounds(o), mine) <= NAME_GAP)
      .sort((a, b) => gap(outerBounds(a), mine) - gap(outerBounds(b), mine) || area(outerBounds(a)) - area(outerBounds(b)))[0];
    if (near) {
      body = near;
      out.add(near.id);
    }
  }
  const group = el.groupIds?.[0];
  if (group !== undefined) for (const o of elements) if (o.groupIds?.[0] === group) out.add(o.id);
  if (body) {
    const box = outerBounds(body);
    for (const o of elements) if (o.id !== body.id && !isLinear(o) && !taken.has(o.id) && holds(box, outerBounds(o))) out.add(o.id);
  }
  return out;
}

const cross = (a: Point, b: Point, c: Point): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
/** Whether two stretches cross at a point inside both. */
const segmentsCross = (p: Point, q: Point, r: Point, s: Point): boolean => {
  const d1 = cross(r, s, p), d2 = cross(r, s, q), d3 = cross(p, q, r), d4 = cross(p, q, s);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
};
function countCrossings(lines: readonly LinearElement[]): number {
  const shown = lines.map((l) => ({ pts: lineOutline(l), ends: [l.startBinding?.elementId, l.endBinding?.elementId].filter((v): v is string => !!v) }));
  let n = 0;
  for (let i = 0; i < shown.length; i++) {
    for (let j = i + 1; j < shown.length; j++) {
      const a = shown[i], b = shown[j];
      // Lines leaving or reaching one same box meet there on purpose.
      if (a.ends.some((id) => b.ends.includes(id))) continue;
      if (a.pts.some((p, k) => k > 0 && b.pts.some((r, m) => m > 0 && segmentsCross(a.pts[k - 1], p, b.pts[m - 1], r)))) n += 1;
    }
  }
  return n;
}

/** The one element of the start drawing an edit is to change (see EditRule.target), if the rule names one and it is there. */
export function editTarget(start: readonly DrawElement[], rule: EditRule): DrawElement | undefined {
  const t = rule.target;
  if (!t) return undefined;
  const axis = t.pick === 'top' || t.pick === 'bottom' ? 'y' : 'x', last = t.pick === 'right' || t.pick === 'bottom';
  return start.filter((el) => !isLinear(el) && says(el, t.text)).sort((a, b) => (last ? b[axis] - a[axis] : a[axis] - b[axis]))[0];
}

/** What of an element must not change when it is "as it was": everything but what a re-reading may renumber. */
const same = (a: DrawElement, b: DrawElement): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * The numbers of a drawing against what a case asks for. `elements` null: there is no drawing (not finished).
 * `start`: the drawing an edit began from.
 */
export function measureDrawing(elements: readonly DrawElement[] | null, kase: Pick<Case, 'expect' | 'edit'>, start: readonly DrawElement[] | null = null): Metrics {
  const els = elements ?? [];
  const { expect } = kase;
  const complete = els.length > 0;
  const found = findBoxes(els, expect.boxes);
  const boxes = tally(expect.boxes.filter((b) => !found.has(b.name)).map((b) => b.name), expect.boxes.length);
  const shaped = expect.boxes.filter((b) => b.shape);
  const shapes = tally(shaped.filter((b) => { const el = found.get(b.name); return !el || !b.shape?.includes(kindOf(el)); }).map((b) => b.name), shaped.length);

  const lines = els.filter(isLinear);
  // What a line may be tied to for each box asked for: its element, and any other element with its words that no
  // box asked for has taken (two "end"s drawn where one was asked for), each with what belongs to it.
  const assigned = new Set([...found.values()].map((el) => el.id));
  const reach = new Map<string, Set<string>>();
  for (const box of expect.boxes) {
    const el = found.get(box.name);
    if (!el) continue;
    const alike = els.filter((o) => !isLinear(o) && !assigned.has(o.id) && isBindable(o) && says(o, box.text));
    const others = new Set([...assigned].filter((id) => id !== el.id));
    reach.set(box.name, new Set([el, ...alike].flatMap((o) => [...idsOf(o, els, others)])));
  }
  const owned = new Set([...reach.values()].flatMap((s) => [...s]));
  const ids = (names: string): Set<string> => new Set(names.split('|').flatMap((name) => [...(reach.get(name) ?? [])]));
  // The lines as steps from element to element: an arrow says a direction; a plain line, or one with a head at both ends, says none.
  const steps = new Map<string, string[]>();
  for (const l of lines) {
    const s = l.startBinding?.elementId, e = l.endBinding?.elementId;
    if (s === undefined || e === undefined || s === e) continue;
    steps.set(s, [...(steps.get(s) ?? []), e]);
    if (expect.undirected === true || l.type === 'line' || !!l.startArrowhead) steps.set(e, [...(steps.get(e) ?? []), s]);
  }
  /** Whether lines lead from one of `a` to one of `b`: at once, or through elements of the drawing's own (a decision, a joint) — never through another box that was asked for. */
  const joined = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => {
    const seen = new Set(a);
    let front = [...a];
    for (let depth = 0; depth < 4 && front.length; depth++) {
      const next: string[] = [];
      for (const id of front) {
        for (const to of steps.get(id) ?? []) {
          if (b.has(to)) return true;
          if (seen.has(to) || owned.has(to)) continue;
          seen.add(to);
          next.push(to);
        }
      }
      front = next;
    }
    return false;
  };
  const links = tally((expect.links ?? []).filter(([from, to]) => {
    const b = ids(to);
    // `*`: a line from anything else.
    const a = from === '*' ? new Set(els.filter((el) => !b.has(el.id)).map((el) => el.id)) : ids(from);
    return from === '*' ? ![...a].some((id) => (steps.get(id) ?? []).some((x) => b.has(x))) : !joined(a, b);
  }).map(([from, to]) => `${from}>${to}`), expect.links?.length ?? 0);
  const texts = tally((expect.texts ?? []).filter((wordings) => !els.some((el) => says(el, wordings))).map((w) => w[0]), expect.texts?.length ?? 0);
  const groups = tally((expect.groups ?? []).filter((g) => {
    const held = g.holds.map((name) => found.get(name));
    if (held.some((el) => !el)) return true;
    const inside = held.filter((el): el is DrawElement => !!el);
    return !els.some((f) => isBindable(f) && f.type !== 'image' && !inside.includes(f) && (!g.text || says(f, g.text)) && inside.every((el) => holds(outerBounds(f), outerBounds(el))));
  }).map((g) => g.holds.join('+')), expect.groups?.length ?? 0);

  const pictures = els.filter((el) => el.type === 'image').length, wanted = expect.minImages ?? 0;
  const images: Found = { found: Math.min(pictures, wanted), total: wanted, missing: pictures < wanted ? [`${wanted - pictures} more`] : [] };

  const said = sceneWarnings(els, approxMeasure);
  const warnings = {
    overlap: said.filter((w) => w.startsWith('overlap:')).length, label: said.filter((w) => w.startsWith('label too big')).length,
    lineAcross: said.filter((w) => w.startsWith('line across a shape')).length, total: said.length,
  };
  const byType: Record<string, number> = {};
  for (const el of els) byType[kindOf(el)] = (byType[kindOf(el)] ?? 0) + 1;
  const bounds = complete ? sceneBounds(els, approxMeasure) : null;

  let edit: Metrics['edit'] = null;
  if (kase.edit && start) {
    const now = new Map(els.map((el) => [el.id, el]));
    const label = (el: DrawElement): string => textsOf(el)[0] ?? el.key ?? el.id;
    const boxIdsKept = tally(start.filter((el) => !isLinear(el) && !now.has(el.id)).map(label), start.filter((el) => !isLinear(el)).length);
    const rule = kase.edit.target;
    let target: DrawElement | undefined, targetChanged: boolean | null = null;
    if (rule) {
      target = editTarget(start, kase.edit);
      const after = target ? now.get(target.id) : undefined;
      targetChanged = !!target && !!after && (!rule.newText || says(after, rule.newText))
        && (!rule.restyled || after.strokeColor !== target.strokeColor || after.backgroundColor !== target.backgroundColor);
    }
    let othersUnchanged: Found | null = null;
    if (kase.edit.othersFixed) {
      // Lines tied to the target may be drawn again when it changes; they are not "the rest".
      const rest = start.filter((el) => el.id !== target?.id && !(isLinear(el) && target && [el.startBinding?.elementId, el.endBinding?.elementId].includes(target.id)));
      othersUnchanged = tally(rest.filter((el) => { const after = now.get(el.id); return !after || !same(el, after); }).map(label), rest.length);
    }
    edit = { boxIdsKept, targetChanged, othersUnchanged };
  }

  const all = (f: Found): boolean => f.found === f.total;
  const pass = complete && all(boxes) && all(links) && all(texts) && all(images) && warnings.total === 0
    && (!edit || (all(edit.boxIdsKept) && edit.targetChanged !== false && (!edit.othersUnchanged || all(edit.othersUnchanged))));
  return {
    complete, boxes, links, texts, shapes, groups, images, warnings,
    crossings: countCrossings(lines), looseLines: lines.filter((l) => !l.startBinding || !l.endBinding).length,
    elements: { total: els.length, byType },
    size: bounds ? { width: Math.round(bounds.width), height: Math.round(bounds.height) } : null,
    keyShare: els.length ? Math.round(els.filter((el) => el.key !== undefined).length / els.length * 100) / 100 : 0,
    edit, pass,
  };
}
