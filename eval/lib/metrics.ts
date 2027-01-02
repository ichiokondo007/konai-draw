// Counting a finished drawing for the evaluation set: is everything that was asked for there (boxes, links,
// shapes, frames, texts), how many warnings does the whole drawing have, how many lines cross — and, for an
// edit, whether what was there kept its ids and stayed as it was. Pure: elements in, numbers out. The same
// count is used for a model answer replayed without an LLM and for what an LLM drew.
import { endPoints, isBindable, isLinear } from '../../src/core/bindings.ts';
import { canHoldPorts, portName } from '../../src/core/ports.ts';
import { canHoldLabels } from '../../src/core/labels.ts';
import { sceneBounds } from '../../src/core/navigation.ts';
import { countKind, crossingPairs, jointsOf, sceneNotes } from '../../src/core/warnings.ts';
import { outerBounds } from '../../src/core/rotate.ts';
import { lineOutline } from '../../src/core/route.ts';
import { shapeOf } from '../../src/core/shapes.ts';
import { tableTexts } from '../../src/core/table.ts';
import type { Box, DrawElement, LinearElement, Point } from '../../src/core/types.ts';
import { tableMeasure } from '../../src/mcp/measure.ts';
import { namedColor } from '../../src/core/ops.ts';
import { allThemes, roleOf, themeNamed } from '../../src/core/theme.ts';
import { cornerRadiusOf } from '../../src/core/look.ts';
import { opened } from './mermaid.ts';
import type { Opened } from './mermaid.ts';
import { arrangedWrong, besideName, besideTrigger, editedWrong, isNamed, isPin, isRed, lookDiffers, membersWrong, norm, released, someRed } from './strict.ts';

/** A box the request asks for: found when an element's text has one of these wordings; `shape` lists the kinds that suit it. */
export interface ExpectBox { name: string; text: string[]; shape?: string[]; /** With `exact`: what may stand beside its name, in parentheses or as a line of its own (a reading, a model name); anything else there is wrong. */ beside?: string[]; /** What it was called in the drawing an edit starts from. */ was?: string[]; /** Words that must stand on this very box (a class's attributes; an operation with its "("): each entry its wordings. */ says?: string[][] }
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
  /** Words that must be nowhere in the drawing (a name that was to be changed). */
  lacks?: string[][];
  /** The words on the line from the one box to the other (what a transition is called), and what may stand beside them. */
  linkTexts?: [string, string, string[], string[]?][];
  /**
   * This and nothing more: each box is called what it is to be called and stands in no other but its frame, the frames
   * are there, there is no box besides, and no line between them but `links`, each once and an arrow (unless
   * `undirected` or `relations`); with `pinLinks`, no pin not named, and no wire between pins of different nets.
   */
  exact?: boolean;
  /** A state diagram: the boxes its start mark leads to, and those that lead to its end mark — these and no others. */
  starts?: string[];
  ends?: string[];
  /** The same of the marks in a frame (a box by name). A frame may do without its marks; those it has lead to these, or from these. */
  inside?: { frame: string; starts?: string[]; ends?: string[] }[];
  /** A class diagram's lines, none dotted: the marks at their two ends (each: those that will do; null: none), and the counts written there. With this, a box's `says` are its members, and it has no others. */
  relations?: { between: [string, string]; marks: [(string | null)[], (string | null)[]]; counts?: [string[], string[]] }[];
  /** These boxes, and no others of those asked for, are red (their line or their fill). */
  red?: string[];
  /** At least this many pictures (icons) are in the drawing. */
  minImages?: number;
  /**
   * Wires from pin to pin: [box, pin, box, pin], each pin by its wordings (`a|b`: either; `*`: any place on the
   * box). Found when lines lead from the one pin to the other, at once or over lines they are tied to (a rail).
   */
  pinLinks?: [string, string, string, string][];
  /** No line may have an end tied to nothing (but a line others are tied to: a rail). */
  tied?: boolean;
  /** At least this many lines have other lines tied to them (shared rails). */
  minRails?: number;
  /** The drawing is to be in this built-in theme: every box, frame, line and text in its role's colours (or the theme's stress or palette). */
  theme?: string;
  /** These boxes (by name) are to be stressed the theme's way. */
  accent?: string[];
  /**
   * The drawing is to look soft: at least half of the boxes asked for are coloured in with pencil, and at least half
   * of those that are plain rectangles (one at least) have corners of this radius or more.
   */
  soft?: { radius: number };
  /** An area is to be coloured in to mark these boxes: a filled shape under each of them (or see-through over it). */
  mark?: string[];
  /** A cloud is to be drawn round these boxes as their background: one filled wavy outline (a freeshape whose outline is a curve, or a cloud shape) that holds each of them and lies behind it. */
  cloud?: string[];
  /** These lines (from, to: boxes by name) are to be drawn as curves. */
  curved?: [string, string][];
  /** Words that are to come from the top down in this order (a sequence diagram's messages): each entry its wordings; those on lines are to be level. */
  order?: string[][];
  /** The picture each of these boxes is to carry: [box, icon id] (the icon that suits its role, of the case's library). */
  icons?: [string, string][];
  /**
   * A picture exported to hand on (see eval/lib/exports.ts): at `path` (else any exported picture in the working
   * folder); `linkedFrom`: a Markdown file there with an image pointing to it; `single`: no other picture beside
   * it; `holds` / `lacks`: boxes (by name) the picture is to show and not to show; `carries`: the picture is to carry its
   * drawing (asked for, or the one written over carried one); `orAsks`: leaving the old picture and saying why is right too.
   */
  exports?: { path?: string; linkedFrom?: string; single?: boolean; holds?: string[]; lacks?: string[]; carries?: boolean; orAsks?: boolean };
}
/** What an edit must leave and change. */
export interface EditRule {
  /** The one thing to change: among the start's elements with these words, the one furthest `pick`; it must then have a new wording and, with `restyled`, another colour. */
  target?: { text: string[]; pick?: 'left' | 'right' | 'top' | 'bottom'; newText?: string[]; restyled?: boolean };
  /** Everything else must be exactly as it was (place too). */
  othersFixed?: boolean;
  /** A person arranged the drawing: everything of the start stands where it was and looks as it did (a key may be added; lines at a box that got a new line may shift their ends, not their bends); this many things are new and not far off, with a line each. */
  arranged?: { adds: number };
  /** The start's one Mermaid diagram: `edited` — still that element, at its place, size, colour and direction, its text changed and nothing new beside it; `released` — it is shapes now, each looking as a release leaves it (but `red`). With `othersFixed`, it is what may change. */
  mermaid?: 'edited' | 'released';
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
  /** What fits this case: a diagram kind (sequence, er, swimlane, mindmap), "template", "export", or for live sync "selected" / "userChanges" (the server said it to the agent) — whether a run used it is counted. */
  uses?: string;
  /** The case needs the evaluation's little library of icons; "ja": its two libraries tagged in Japanese and English. */
  library?: boolean | 'ja';
  /** The case's working folder holds the evaluation's three templates (see eval/lib/templates.ts). */
  templates?: boolean;
  /** Text files put into the working folder before the session (a README to write the picture into). */
  files?: Record<string, string>;
  /** A picture exported before stands at this place (a stand-in marked as konai-draw's export): the session is to renew it. */
  startExport?: string;
  /** The picture of `startExport` was made of this other case's model answer (an older state of the drawing); without it, of the start drawing. */
  startExportOf?: string;
  /** "files": the session may also read and write files of its working folder (Read, Edit, Write). */
  tools?: 'files';
  /** Live sync: the app has the case's drawing open with these elements (keys of the start drawing) selected (eval/lib/live.ts). */
  selected?: string[];
  /**
   * A second request in the same conversation, after a person changed the drawing between the two (eval/lib/live.ts):
   * what the person does, and what is then asked. The finished drawing must leave the person's work standing.
   */
  second?: { person: { remove?: string[]; move?: { text: string[]; dx: number; dy: number }; rename?: { text: string[]; to: string } }[]; prompt: string };
  edit?: EditRule;
}

export interface Found { found: number; total: number; missing: string[] }
export interface Metrics {
  /** There is a drawing with something in it. */
  complete: boolean;
  boxes: Found; links: Found; texts: Found; shapes: Found; groups: Found; images: Found;
  /** The wires from pin to pin that were asked for (see Expect.pinLinks). */
  pinLinks: Found;
  /** With a soft look asked for (see Expect.soft): pencil fills and round corners, each found or missing. Left out otherwise. */
  soft?: Found;
  /** With an area to colour in asked for (see Expect.mark): the boxes it marks. Left out otherwise. */
  mark?: Found;
  /** With a cloud asked for (see Expect.cloud): the boxes it is drawn round. Left out otherwise. */
  cloud?: Found;
  /** With curved lines asked for (see Expect.curved): those drawn as curves. Left out otherwise. */
  curved?: Found;
  /** With an order asked for (see Expect.order): the words found in their order from the top (and level, on a line). Left out otherwise. */
  order?: Found;
  /** With pictures asked for by role (see Expect.icons): the boxes that carry the one that suits them. Left out otherwise. */
  icons?: Found;
  /** With any of Expect's lacks, linkTexts, exact, starts, ends, relations, red, a box's `says`, or EditRule's arranged or mermaid: how many hold, and what does not. Left out otherwise. */
  strict?: Found;
  /** With a theme asked for (see Expect.theme): the elements in the theme's colours, and the boxes stressed its way. Left out otherwise. */
  theme?: Found;
  /**
   * What is to be mended (see core/warnings.ts), by kind: `overlap` (a thing half out of its frame too), `label`,
   * `lineAcross` — the three there were at first — and `looseEnd`, `pins` (pins drawn as boxes: once per part),
   * `text` (a line over a text, texts on each other, a frame's title covered, a text too small).
   */
  warnings: { overlap: number; label: number; lineAcross: number; looseEnd: number; pins: number; text: number; total: number };
  /** For a case with a person's changes between two requests: whether they stand in the finished drawing, and what does not (set by the scorer; see eval/lib/live.ts). */
  person?: { ok: boolean; why: string[] };
  /** For a case that asks for a picture to hand on: whether it is there as asked, where, and what is wrong with it (set by the scorer; see eval/lib/exports.ts). */
  exports?: { ok: boolean; path: string | null; why: string[]; width?: number; height?: number; carries?: boolean; untouched?: boolean; told?: boolean };
  /** What may be better mended, by kind; never part of passing. `shape`: very wide or tall, far apart, one-sided. */
  hints: { cross: number; contrast: number; shape: number; crowded: number; looseOnLine: number; total: number };
  /** Pairs of lines that cross (lines from or to one same box are not counted). */
  crossings: number;
  /** Lines that other lines are tied to (shared rails, lifelines). */
  rails: number;
  /** Lines and arrows with an end tied to nothing (a line others are tied to is a rail, and not counted). */
  looseLines: number;
  elements: { total: number; byType: Record<string, number> };
  size: { width: number; height: number } | null;
  /** The share of elements that have a key. */
  keyShare: number;
  edit: { boxIdsKept: Found; targetChanged: boolean | null; othersUnchanged: Found | null } | null;
  pass: boolean;
  /** Whether it would have passed by the rule before 2026-12-19: the first three kinds of warnings only, no pins, loose ends allowed. */
  passBefore: boolean;
}

/** Every text an element shows. */
function textsOf(el: DrawElement): string[] {
  if (el.type === 'text' || el.type === 'note') return [el.text];
  if (el.type === 'table') return tableTexts(el).flat();
  if (isLinear(el)) return el.label ? [el.label] : [];
  // A shape's texts, and the names of its connection points (a part's pins).
  const pins = canHoldPorts(el) ? (el.ports ?? []).map(portName).filter((v) => !!v) : [];
  if (canHoldLabels(el)) return [...Object.values(el.labels ?? {}).filter((v): v is string => !!v), ...pins];
  return pins;
}
const says = (el: DrawElement, wordings: readonly string[]): boolean => {
  const texts = textsOf(el).map(norm), all = texts.join('');
  return wordings.some((w) => all.includes(norm(w)));
};
/** What an element is called: its texts without its pins' names (a part is not found by a pin of another part). */
const ownTexts = (el: DrawElement): string[] => (canHoldLabels(el) ? Object.values(el.labels ?? {}).filter((v): v is string => !!v) : textsOf(el));
const named = (el: DrawElement, wordings: readonly string[]): boolean => {
  const all = ownTexts(el).map(norm).join('');
  return wordings.some((w) => all.includes(norm(w)));
};
const saysExactly = (el: DrawElement, wordings: readonly string[]): boolean => {
  const texts = ownTexts(el).map(norm);
  return wordings.some((w) => texts.includes(norm(w)));
};
/** What a start or end mark drawn as a shape may say. */
const MARK_WORDS = ['開始', '終了', 'start', 'end', '始', '終', '始まり', '終わり'];
const area = (b: Box): number => b.width * b.height;
const holds = (a: Box, b: Box): boolean => a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height;
const kindOf = (el: DrawElement): string => shapeOf(el) ?? el.type;
const tally = (missing: string[], total: number): Found => ({ found: total - missing.length, total, missing });

/** The boxes asked for, each given an element: the best match first (a box before a bare text, the very words before words inside more, the smaller thing — a box, not the frame named like it). */
function findBoxes(elements: readonly DrawElement[], boxes: readonly ExpectBox[]): Map<string, DrawElement> {
  const taken = new Set<string>(), out = new Map<string, DrawElement>();
  const solid = elements.filter((el) => !isLinear(el));
  for (const box of boxes) {
    const match = solid.filter((el) => !taken.has(el.id) && named(el, box.text))
      .sort((a, b) => Number(!isBindable(a)) - Number(!isBindable(b)) || Number(!saysExactly(a, box.text)) - Number(!saysExactly(b, box.text)) || area(outerBounds(a)) - area(outerBounds(b)))[0];
    if (!match) continue;
    taken.add(match.id);
    out.set(box.name, match);
  }
  return out;
}

/** How far from a wire's end the text naming its pin may stand, in px. */
const PIN_TEXT_GAP = 40;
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
    const near = elements.filter((o) => isBindable(o) && o.type !== 'image' && !taken.has(o.id) && ownTexts(o).length === 0 && gap(outerBounds(o), mine) <= NAME_GAP)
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
    const inside = elements.filter((o) => o.id !== body.id && !isLinear(o) && holds(box, outerBounds(o)));
    // (With another box asked for in it, it is a frame: what stands in it is not of it.)
    if (!inside.some((o) => taken.has(o.id))) for (const o of inside) out.add(o.id);
  }
  return out;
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
/** `iconFiles`: for a case that asks for pictures by role, each icon id's file id (what an image element of it carries). */
export function measureDrawing(elements: readonly DrawElement[] | null, kase: Pick<Case, 'expect' | 'edit'>, start: readonly DrawElement[] | null = null, iconFiles: Readonly<Record<string, string>> = {}): Metrics {
  const real = elements ?? [];
  // What a Mermaid diagram shows counts as boxes and lines (see mermaid.ts); what is counted of the drawing's own elements (warnings, crossings, an edit, sizes) goes by `real`.
  const els = opened(real);
  const { expect } = kase;
  const complete = real.length > 0;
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
    const alike = els.filter((o) => !isLinear(o) && !assigned.has(o.id) && isBindable(o) && named(o, box.text));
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
    // (An arrow whose only head is at its start runs the other way.)
    const back = !!l.startArrowhead && l.endArrowhead === null;
    if (expect.undirected === true || !back) steps.set(s, [...(steps.get(s) ?? []), e]);
    if (expect.undirected === true || l.type === 'line' || !!l.startArrowhead) steps.set(e, [...(steps.get(e) ?? []), s]);
  }
  // A line that others are tied to (a rail, a lifeline) is a joint on the way: what it is itself tied to leads onto it and off it.
  // (So is a line that runs through the dots wires are tied to: see jointsOf.)
  const joints = jointsOf(els);
  const rails = new Set([...lines.flatMap((l) => [l.startBinding?.elementId, l.endBinding?.elementId]), ...lines.flatMap((l) => [l.startBinding?.elementId, l.endBinding?.elementId]).map((id) => (id === undefined ? undefined : joints.get(id)))].filter((id): id is string => !!id && lines.some((o) => o.id === id)));
  for (const l of lines) {
    if (!rails.has(l.id)) continue;
    for (const id of [l.startBinding?.elementId, l.endBinding?.elementId]) {
      if (id === undefined) continue;
      steps.set(id, [...(steps.get(id) ?? []), l.id]);
      steps.set(l.id, [...(steps.get(l.id) ?? []), id]);
    }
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

  // Wires from pin to pin. Each line is a joint between what its two ends are on; an end on a box is on one of
  // its pins: the connection point it is tied to, else the little box (in or on the part) it is tied to, else the
  // text nearest the end. A way from pin to pin goes over lines (rails) and things no box owns, never through
  // another pin.
  const boxOfId = new Map<string, string>();
  for (const [name, set] of reach) for (const id of set) if (!boxOfId.has(id)) boxOfId.set(id, name);
  const byId = new Map(els.map((el) => [el.id, el]));
  const lineIds = new Set(lines.map((l) => l.id));
  const worded = els.filter((el) => !isLinear(el) && ownTexts(el).length > 0);
  /** What an end of a line is on: a box and the pin's wording there ('' when none can be told), a line, or another element. */
  const terminal = (l: LinearElement, end: 0 | 1): { node: string; box?: string; pin?: string } | null => {
    const b = end === 0 ? l.startBinding : l.endBinding;
    if (!b) return null;
    if (lineIds.has(b.elementId)) return { node: `line:${b.elementId}` };
    const box = boxOfId.get(b.elementId), at = byId.get(b.elementId), body = box === undefined ? undefined : found.get(box);
    if (box === undefined || !at) return { node: `el:${b.elementId}` };
    let pin = '';
    if (b.port !== undefined && canHoldPorts(at)) pin = portName((at.ports ?? []).find((p) => p.id === b.port) ?? { id: b.port, side: 'left' });
    else if (body && at.id !== body.id && ownTexts(at).length) pin = ownTexts(at).join(' ');
    else {
      const p = endPoints(l)[end];
      const dot = { x: p[0], y: p[1], width: 0, height: 0 };
      const nearest = worded.filter((o) => o.id !== body?.id && gap(outerBounds(o), dot) <= PIN_TEXT_GAP).sort((x, y) => gap(outerBounds(x), dot) - gap(outerBounds(y), dot))[0];
      if (nearest) pin = ownTexts(nearest).join(' ');
    }
    return { node: `box:${box}:${norm(pin)}`, box, pin: norm(pin) };
  };
  const wires = new Map<string, Set<string>>();
  const pinsAt: { node: string; box: string; pin: string }[] = [];
  const wire = (a: string, b: string) => { wires.set(a, (wires.get(a) ?? new Set()).add(b)); wires.set(b, (wires.get(b) ?? new Set()).add(a)); };
  // A dot drawn on a bar where a wire joins it is a joint of that bar (as the warnings take it).
  // (A rail drawn as a line has its joints too: the dots it runs through.)
  for (const [dot, rail] of joints) wire(`el:${dot}`, lineIds.has(rail) ? `line:${rail}` : `el:${rail}`);
  for (const l of lines) {
    for (const end of [0, 1] as const) {
      const t = terminal(l, end);
      if (!t) continue;
      wire(`line:${l.id}`, t.node);
      if (t.box !== undefined) pinsAt.push({ node: t.node, box: t.box, pin: t.pin ?? '' });
    }
  }
  const pinNodes = (box: string, pin: string): Set<string> => new Set(pinsAt.filter((t) => t.box === box && (pin === '*' || pin.split('|').some((w) => isPin(t.pin, w)))).map((t) => t.node));
  const wired = (from: ReadonlySet<string>, to: ReadonlySet<string>): boolean => {
    const seen = new Set(from);
    let front = [...from];
    while (front.length) {
      const next: string[] = [];
      for (const node of front) {
        for (const other of wires.get(node) ?? []) {
          if (to.has(other)) return true;
          if (seen.has(other) || other.startsWith('box:')) continue;
          seen.add(other);
          next.push(other);
        }
      }
      front = next;
    }
    return false;
  };
  const pinLinks = tally((expect.pinLinks ?? []).filter(([a, pa, b, pb]) => !wired(pinNodes(a, pa), pinNodes(b, pb))).map(([a, pa, b, pb]) => `${a}.${pa.split('|')[0]}>${b}.${pb.split('|')[0]}`), expect.pinLinks?.length ?? 0);

  // What a drawing may not have wrong although everything asked for is in it (see Metrics.strict).
  const wrong: string[] = [];
  let checks = 0;
  const check = (ok: boolean, why: string): void => { checks += 1; if (!ok) wrong.push(why); };
  /** Of an edit, a name that was there or that was given to the letter is to be just that. */
  const letter = !!kase.edit;
  if (expect.relations) {
    for (const b of expect.boxes) {
      const el = found.get(b.name), members = el && canHoldLabels(el) ? el.labels?.center?.split('\n') ?? [] : [];
      const off = membersWrong(el && canHoldLabels(el) && el.labels?.top ? members : [], b.says ?? []);
      check(!off.length, `${b.name}: ${off.join(', ')}`);
    }
  } else for (const b of expect.boxes) for (const w of b.says ?? []) { const el = found.get(b.name); check(!!el && says(el, w), `${b.name} does not say ${w[0]}`); }
  if (expect.exact) {
    for (const g of expect.groups ?? []) check(!groups.missing.includes(g.holds.join('+')), `no frame round ${g.holds.join('+')}`);
    const asked = expect.boxes.flatMap((b) => { const el = found.get(b.name); return el ? [{ ...b, el }] : []; });
    for (const { name, text, beside, shape, el } of asked) {
      const title = expect.relations && canHoldLabels(el) && el.labels?.top ? [el.labels.top] : ownTexts(el);
      const odd = besideName(title, text, beside, letter);
      check(!odd.length, `${name} is called ${title.join(' ').replace(/\s+/g, ' ')} (not asked for: ${odd.join(', ')})`);
      if (shape) check(shape.includes(kindOf(el)), `${name} is of the shape ${kindOf(el)}`);
      const inside = asked.filter((o) => o.el !== el && holds(outerBounds(el), outerBounds(o.el)) && !(expect.groups ?? []).some((g) => g.holds.includes(o.name) && (!g.text || isNamed(ownTexts(el), g.text, beside))));
      check(!inside.length, `${inside.map((o) => o.name).join(', ')} in ${name}`);
    }
    // A thing besides: with words of its own, or empty and round nothing (of a wiring, a bar without words or called as a pin is a rail, and what is in a part is of the part).
    const mine = new Set(asked.map((o) => o.el.id)), pinWords = (expect.pinLinks ?? []).flatMap(([, a, , b]) => [...a.split('|'), ...b.split('|')]);
    const besides = els.filter((el) => {
      if (!isBindable(el) || mine.has(el.id) || el.type === 'note' || el.type === 'image' || (expect.starts && (ownTexts(el).length === 0 || saysExactly(el, MARK_WORDS)))) return false;
      if (expect.pinLinks) return el.type !== 'table' && ownTexts(el).length > 0 && !pinWords.some((w) => w !== '*' && isPin(ownTexts(el).map(norm).join(''), w)) && !asked.some((o) => holds(outerBounds(o.el), outerBounds(el)));
      return ownTexts(el).length > 0 || !asked.some((o) => holds(outerBounds(el), outerBounds(o.el)));
    });
    check(!besides.length, `extra box ${besides.map((el) => ownTexts(el).join(' ') || kindOf(el)).join(', ')}`);
  }
  for (const w of expect.lacks ?? []) check(!els.some((el) => says(el, w)), `${w[0]} is still there`);
  /** The ways a line leads, box to box: one for an arrow, both for a line without a head or with two. */
  const ways = lines.flatMap((l) => {
    const s = l.startBinding ? boxOfId.get(l.startBinding.elementId) : undefined, e = l.endBinding ? boxOfId.get(l.endBinding.elementId) : undefined;
    if (s === undefined || e === undefined) return [];
    const plain = l.type === 'line' && !l.startArrowhead && !l.endArrowhead, both = !!l.startArrowhead && l.endArrowhead !== null, back = !!l.startArrowhead && l.endArrowhead === null;
    return [{ l, plain, pairs: plain || both ? [[s, e], [e, s]] : [back ? [e, s] : [s, e]] }];
  });
  const isOf = (names: string, name: string): boolean => names.split('|').includes(name);
  const goes = (pair: readonly string[], [from, to]: readonly string[]): boolean => isOf(from, pair[0]) && isOf(to, pair[1]);
  for (const [from, to, words, beside] of expect.linkTexts ?? []) {
    const said = ways.filter((w) => w.pairs.some((p) => goes(p, [from, to]))).map((w) => besideTrigger(w.l.label ?? '', words, beside, letter));
    check(said.some((odd) => !odd.length), `${from}>${to} does not say ${words[0]}${said.some((odd) => odd.some(Boolean)) ? ` alone (not asked for: ${said.flat().filter(Boolean).join(', ')})` : ''}`);
  }
  if (expect.exact && !expect.pinLinks) {
    const wanted = expect.links ?? [];
    const asked = (p: readonly string[]): boolean => wanted.some((link) => goes(p, link));
    const extra = ways.filter((w) => (w.plain ? !w.pairs.some(asked) : !w.pairs.every(asked))).map((w) => `extra line ${w.pairs[0].join('>')}`);
    check(!extra.length, extra.join(', '));
    const twice = wanted.filter((link) => ways.filter((w) => w.pairs.some((p) => goes(p, link))).length > 1).map((link) => `${link.join('>')} twice`);
    check(!twice.length, twice.join(', '));
    const looks = ways.flatMap((w) => {
      const { odd } = w.l as Opened, name = w.pairs[0].join('>'), out: string[] = [];
      if (!expect.undirected && !expect.relations && (w.pairs.length > 1 || (w.l.endArrowhead === null && !w.l.startArrowhead) || odd === 'cross' || odd === 'circle')) out.push(`${name} is no arrow one way`);
      if ((expect.relations || kase.edit?.mermaid) && (odd === 'dotted' || odd === 'dashed' || odd === 'thick' || w.l.strokeStyle !== 'solid')) out.push(`${name} is ${odd ?? w.l.strokeStyle}`);
      if (odd === 'invisible') out.push(`${name} is not seen`);
      if (kase.edit?.mermaid && w.l.label && !(expect.linkTexts ?? []).some((link) => w.pairs.some((p) => goes(p, [link[0], link[1]])))) out.push(`${name} says ${w.l.label}`);
      return out;
    });
    check(!looks.length, looks.join(', '));
  }
  if (expect.exact && expect.pinLinks) {
    // The pins as they are asked for, joined to nets; what a wire leads to must be of one net with where it comes from.
    const nets: Set<string>[] = [];
    for (const [a, pa, b, pb] of expect.pinLinks) {
      const ends = [`${a}\n${pa}`, `${b}\n${pb}`], hit = nets.filter((net) => ends.some((x) => net.has(x)));
      for (const net of hit) nets.splice(nets.indexOf(net), 1);
      nets.push(new Set([...ends, ...hit.flatMap((net) => [...net])]));
    }
    /** The nets a pin of the drawing may be of: by the longest wording it has. */
    const netsOf = (t: { box: string; pin: string }): Set<string>[] => {
      const fits = nets.flatMap((net) => [...net].flatMap((x) => { const [box, words] = x.split('\n'); return box !== t.box ? [] : words.split('|').filter((w) => w === '*' || isPin(t.pin, w)).map((w) => ({ net, exact: t.pin === norm(w), long: norm(w).length })); }));
      if (!fits.length) return [];
      const best = fits.sort((x, y) => Number(y.exact) - Number(x.exact) || y.long - x.long)[0];
      return fits.filter((f) => f.exact === best.exact && f.long === best.long).map((f) => f.net);
    };
    const off = new Set<string>();
    for (const { name } of expect.boxes) {
      const el = found.get(name);
      if (el && canHoldPorts(el)) for (const p of el.ports ?? []) if (portName(p) && !netsOf({ box: name, pin: norm(portName(p)) }).length) off.add(`extra pin ${name}.${portName(p)}`);
    }
    const pins = new Map(pinsAt.map((t) => [t.node, t]));
    for (const t of pins.values()) {
      const mine = netsOf(t);
      if (!mine.length) { off.add(`a wire on ${t.box}.${t.pin || '?'}`); continue; }
      for (const o of pins.values()) if (o.node > t.node && wired(new Set([t.node]), new Set([o.node])) && !netsOf(o).some((net) => mine.includes(net))) off.add(`${t.box}.${t.pin} joined to ${o.box}.${o.pin}`);
    }
    check(!off.size, [...off].join(', '));
  }
  if (expect.starts || expect.ends) {
    // A mark of the start or the end: a shape without words (or saying just that), which lines only leave, or only reach.
    const marks = els.filter((el) => !isLinear(el) && isBindable(el) && !owned.has(el.id) && (ownTexts(el).length === 0 || saysExactly(el, MARK_WORDS)));
    const comes = new Set([...steps.values()].flat());
    /** A mark inside a frame says where that frame begins or ends, not the diagram: the named frame it stands in with what it leads to (the innermost). */
    const frameOf = (mark: DrawElement, box: string): string => {
      const el = found.get(box);
      const frame = els.filter((f) => !!el && isBindable(f) && f !== mark && f !== el && ownTexts(f).length > 0 && holds(outerBounds(f), outerBounds(mark)) && holds(outerBounds(f), outerBounds(el)))
        .sort((a, b) => area(outerBounds(a)) - area(outerBounds(b)))[0];
      return frame ? boxOfId.get(frame.id) ?? ownTexts(frame).join(' ') : '';
    };
    const compare = (want: readonly string[], got: readonly string[], word: string, where = ''): void => {
      for (const n of want) check(got.some((g) => isOf(n, g)), `no ${word} mark at ${n}${where}`);
      check(new Set(got).size === got.length, `two ${word} marks at one state${where}`);
      check(got.every((g) => want.some((n) => isOf(n, g))), `${word} mark at ${got.filter((g) => !want.some((n) => isOf(n, g))).join(', ')}${where}`);
    };
    type At = { box: string; frame: string };
    /** The boxes a mark leads to (or, by the lines `next` gives, comes from), at once or through things that are no box (a choice), each with the frame it is said of. */
    const at = (mark: DrawElement, next: (id: string) => readonly string[]): At[] => {
      const seen = new Set([mark.id]), out: At[] = [];
      for (let front = [mark.id]; front.length;) {
        const ids = front.flatMap(next);
        // (Two lines straight to one box are two; two ways through a choice are one mark's.)
        const direct = front[0] === mark.id;
        for (const id of ids) { const box = boxOfId.get(id); if (box !== undefined && (direct || !out.some((x) => x.box === box))) out.push({ box, frame: frameOf(mark, box) }); }
        front = [...new Set(ids)].filter((id) => !boxOfId.has(id) && !seen.has(id));
        for (const id of front) seen.add(id);
      }
      return out;
    };
    const from = marks.filter((m) => !comes.has(m.id)).flatMap((m) => at(m, (id) => steps.get(id) ?? []));
    const to = marks.filter((m) => !steps.has(m.id)).flatMap((m) => at(m, (id) => [...steps].filter(([, next]) => next.includes(id)).map(([o]) => o)));
    /** A mark with a line that has no head, or two (but a choice, which arrows reach and leave). */
    const aimless = marks.filter((m) => {
      const at = lines.filter((l) => l.startBinding && l.endBinding && [l.startBinding.elementId, l.endBinding.elementId].includes(m.id));
      const plain = at.filter((l) => (l.type === 'line' && !l.startArrowhead && !l.endArrowhead) || (!!l.startArrowhead && l.endArrowhead !== null)), arrows = at.filter((l) => !plain.includes(l));
      const goesIn = (l: LinearElement): boolean => ((l.startArrowhead ? l.startBinding : l.endBinding)?.elementId === m.id);
      return plain.length > 0 && !(arrows.some(goesIn) && !arrows.every(goesIn));
    });
    if (aimless.length) check(false, 'a line at a start or end mark says no direction');
    const boxesIn = (all: readonly At[], frame: string): string[] => all.filter((x) => x.frame === frame).map((x) => x.box);
    compare(expect.starts ?? [], boxesIn(from, ''), 'start');
    compare(expect.ends ?? [], boxesIn(to, ''), 'end');
    for (const frame of new Set([...from, ...to].map((x) => x.frame).filter(Boolean))) {
      const want = expect.inside?.find((x) => x.frame === frame), starts = boxesIn(from, frame), ends = boxesIn(to, frame);
      if (starts.length) compare(want?.starts ?? [], starts, 'start', ` in ${frame}`);
      if (ends.length) compare(want?.ends ?? [], ends, 'end', ` in ${frame}`);
    }
  }
  for (const r of expect.relations ?? []) {
    const [a, b] = r.between;
    const fits = lines.some((l) => {
      const { ends } = l as Opened;
      const s = l.startBinding ? boxOfId.get(l.startBinding.elementId) : undefined, e = l.endBinding ? boxOfId.get(l.endBinding.elementId) : undefined;
      if (!ends || !((s === a && e === b) || (s === b && e === a))) return false;
      const [near, far] = s === a ? [0, 1] : [1, 0];
      const count = (at: number, words: readonly string[]): boolean => words.some((w) => norm(ends.counts[at] ?? '') === norm(w));
      return r.marks[0].includes(ends.marks[near]) && r.marks[1].includes(ends.marks[far]) && (!r.counts || (count(near, r.counts[0]) && count(far, r.counts[1])));
    });
    check(fits, `${a}—${b} is not ${[r.marks.map((m) => m[0] ?? 'plain').join('/'), ...(r.counts ? [r.counts.map((c) => c[0]).join(' to ')] : [])].join(', ')}`);
  }
  if (expect.red) {
    for (const { name } of expect.boxes) {
      const el = found.get(name);
      if (expect.red.includes(name)) check(!!el && isRed(el), `${name} is not red`);
      else check(!el || !someRed(el), `red too: ${name}`);
    }
  }

  const pictures = els.filter((el) => el.type === 'image').length, wanted = expect.minImages ?? 0;
  const images: Found = { found: Math.min(pictures, wanted), total: wanted, missing: pictures < wanted ? [`${wanted - pictures} more`] : [] };

  // A theme asked for: each thing a theme speaks of is in its role's colours, or the stress's, or (a fill) the palette's.
  let themed: Found | undefined;
  const theme = expect.theme ? themeNamed(allThemes(), expect.theme) : null;
  if (theme) {
    const accent = theme.roles.accent ?? {};
    const palette = new Set((theme.colors ?? []).flatMap((c) => [1, 2, 3, 4, 5].map((n) => namedColor(`${c}.${n}`, 'background'))));
    const stressed = new Set((expect.accent ?? []).map((name) => found.get(name)?.id));
    const off: string[] = [];
    let counted = 0;
    for (const el of els) {
      const role = roleOf(el, els);
      if (!role || role === 'note') continue;
      const want = theme.roles[role] ?? {};
      counted++;
      const label = textsOf(el)[0] ?? el.key ?? el.type;
      if (stressed.has(el.id)) {
        if (el.strokeColor !== accent.strokeColor) off.push(`${label} is not stressed`);
        continue;
      }
      const stroke = !want.strokeColor || el.strokeColor === want.strokeColor || el.strokeColor === accent.strokeColor;
      const fill = role === 'line' || role === 'text' || !want.backgroundColor || el.backgroundColor === want.backgroundColor || el.backgroundColor === accent.backgroundColor || palette.has(el.backgroundColor);
      if (!stroke || !fill) off.push(`${label} ${!stroke ? el.strokeColor : el.backgroundColor}`);
    }
    for (const name of expect.accent ?? []) if (!found.get(name)) { counted++; off.push(`${name} is not stressed`); }
    themed = tally(off, counted);
  }

  // A soft look: pencil fills on half the boxes or more, round corners on half the plain rectangles or more.
  let soft: Found | undefined;
  if (expect.soft) {
    const asked = [...found.values()], plain = asked.filter((el) => el.type === 'rectangle' && !el.shape);
    const pencil = asked.filter((el) => el.fillStyle === 'pencil' && el.backgroundColor !== 'transparent').length;
    const round = plain.filter((el) => cornerRadiusOf(el) >= (expect.soft?.radius ?? 0) && el.cornerRadius !== undefined).length;
    const missing = [...(asked.length && pencil * 2 >= asked.length ? [] : [`pencil fills ${pencil}/${asked.length}`]), ...(plain.length && round * 2 >= plain.length ? [] : [`round corners ${round}/${plain.length}`])];
    soft = tally(missing, 2);
  }
  // An area coloured in: a filled shape that covers the middle of each box named and lies behind it (or, see-through, over it).
  let mark: Found | undefined;
  if (expect.mark) {
    const areas = els.filter((el) => el.backgroundColor !== 'transparent' && (el.type === 'rectangle' || el.type === 'ellipse' || el.type === 'freeshape' || el.type === 'diamond'));
    const marked = (name: string): boolean => {
      const box = found.get(name);
      if (!box) return false;
      const b = outerBounds(box), cx = b.x + b.width / 2, cy = b.y + b.height / 2;
      return areas.some((a) => { const ab = outerBounds(a); return a !== box && cx >= ab.x && cx <= ab.x + ab.width && cy >= ab.y && cy <= ab.y + ab.height && (els.indexOf(a) < els.indexOf(box) || a.opacity < 50); });
    };
    mark = tally(expect.mark.filter((name) => !marked(name)), expect.mark.length);
  }

  // A cloud as a background: one filled wavy outline holding each box named, behind it.
  let cloud: Found | undefined;
  if (expect.cloud) {
    const clouds = els.filter((el) => el.backgroundColor !== 'transparent' && ((el.type === 'freeshape' && el.form === 'curve' && el.points.length >= 6) || shapeOf(el) === 'cloud'));
    const boxes = expect.cloud.map((name) => found.get(name));
    const one = clouds.find((c) => boxes.every((box) => !!box && box !== c && holds(outerBounds(c), outerBounds(box)) && els.indexOf(c) < els.indexOf(box)));
    cloud = tally(one ? [] : expect.cloud.filter((name) => { const box = found.get(name); return !box || !clouds.some((c) => box !== c && holds(outerBounds(c), outerBounds(box)) && els.indexOf(c) < els.indexOf(box)); }).concat(clouds.length ? [] : ['no cloud']).slice(0, expect.cloud.length), expect.cloud.length);
    if (!one && cloud.found === cloud.total) cloud = tally(['not one cloud round them all'], expect.cloud.length);
  }
  // Lines drawn as curves: a line from the one box to the other whose route is a curve.
  let curved: Found | undefined;
  if (expect.curved) {
    curved = tally(expect.curved.filter(([from, to]) => { const a = ids(from), b = ids(to); return !lines.some((l) => l.route === 'curve' && !!l.startBinding && !!l.endBinding && a.has(l.startBinding.elementId) && b.has(l.endBinding.elementId)); }).map(([from, to]) => `${from}>${to}`), expect.curved.length);
  }

  // An order from the top: each wording on an element below the one before; a line that says it runs level.
  let ordered: Found | undefined;
  if (expect.order) {
    const off: string[] = [];
    let last = -Infinity;
    for (const wordings of expect.order) {
      // On a line or a text; else on a box that says it (a step drawn as a box).
      const el = els.find((e) => (isLinear(e) || e.type === 'text') && says(e, wordings)) ?? els.find((e) => !isLinear(e) && named(e, wordings));
      if (!el) { off.push(`${wordings[0]} is not there`); continue; }
      const [a, b] = isLinear(el) ? endPoints(el) : [[el.x, el.y + el.height / 2], [el.x, el.y + el.height / 2]];
      const y = (a[1] + b[1]) / 2;
      // A message to itself turns back: it is not level, and need not be.
      if (isLinear(el) && el.points.length === 2 && Math.abs(a[1] - b[1]) > 3) off.push(`${wordings[0]} is not level`);
      else if (y <= last) off.push(`${wordings[0]} is not below the one before`);
      last = Math.max(last, y);
    }
    ordered = tally(off, expect.order.length);
  }

  // A picture asked for by role: the box is that picture, or a picture of it lies in the box.
  let pictured: Found | undefined;
  if (expect.icons) {
    const carries = (box: DrawElement, fileId: string): boolean => {
      if (box.type === 'image') return box.fileId === fileId;
      const b = outerBounds(box);
      return els.some((el) => {
        if (el.type !== 'image' || el.fileId !== fileId) return false;
        const c = outerBounds(el), cx = c.x + c.width / 2, cy = c.y + c.height / 2;
        return cx >= b.x && cx <= b.x + b.width && cy >= b.y && cy <= b.y + b.height;
      });
    };
    pictured = tally(expect.icons.filter(([name, icon]) => { const box = found.get(name); return !box || !iconFiles[icon] || !carries(box, iconFiles[icon]); }).map(([name, icon]) => `${name}: ${icon}`), expect.icons.length);
  }

  const said = sceneNotes(real, tableMeasure);
  const of = (kind: string): number => countKind(said.warnings, kind), hint = (kind: string): number => countKind(said.hints, kind);
  const warnings = {
    overlap: of('overlap') + of('outside its frame'), label: of('label too big for its shape'), lineAcross: of('line across a shape'),
    looseEnd: of('loose end'), pins: of('pins drawn as boxes'), text: of('line over text') + of('text over text') + of('title covered') + of('text too small'),
    total: said.warnings.length,
  };
  const hints = {
    cross: hint('lines cross'), contrast: hint('hard to read'), shape: hint('very wide') + hint('very tall') + hint('far apart') + hint('one-sided'),
    crowded: hint('crowded side'), looseOnLine: hint('loose end on a line'), total: said.hints.length,
  };
  const byType: Record<string, number> = {};
  for (const el of real) byType[kindOf(el)] = (byType[kindOf(el)] ?? 0) + 1;
  const bounds = complete ? sceneBounds(real, tableMeasure) : null;

  let edit: Metrics['edit'] = null;
  if (kase.edit && start) {
    const now = new Map(real.map((el) => [el.id, el]));
    const label = (el: DrawElement): string => textsOf(el)[0] ?? el.key ?? el.id;
    const diagram = kase.edit.mermaid ? start.find((el) => el.type === 'mermaid') : undefined;
    const stay = start.filter((el) => !isLinear(el) && !(kase.edit?.mermaid === 'released' && el === diagram));
    const boxIdsKept = tally(stay.filter((el) => !now.has(el.id)).map(label), stay.length);
    const rule = kase.edit.target;
    let target: DrawElement | undefined = diagram, targetChanged: boolean | null = null;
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
    /** What is there now and was not before. */
    const fresh = real.filter((el) => !start.some((o) => o.id === el.id));
    if (kase.edit.mermaid === 'released' && diagram) {
      check(!real.some((el) => el.type === 'mermaid'), 'the Mermaid diagram is still one');
      // Each box and line looks as the diagram's own release leaves it; what is new looks as they do.
      const plain = released(start, diagram), was = findBoxes(plain, expect.boxes.map((b) => ({ ...b, text: [...b.text, ...(b.was ?? [])] })));
      const wasIds = new Map([...was].map(([name, el]) => [el.id, name])), usual = [...was.values()].find((el) => el.type === 'rectangle' && !shapeOf(el)?.match(/cylinder|pill/));
      const colours = ['strokeColor', 'backgroundColor', 'fillStyle'];
      for (const { name } of expect.boxes) {
        const el = found.get(name), before = was.get(name) ?? usual;
        const off = el && before ? lookDiffers(before, el, expect.red?.includes(name) ? colours : []) : [];
        check(!off.length, `${name} looks otherwise (${off.join(', ')})`);
      }
      const oldLines = plain.filter(isLinear), between = (l: LinearElement): string => `${wasIds.get(l.startBinding?.elementId ?? '') ?? ''}>${wasIds.get(l.endBinding?.elementId ?? '') ?? ''}`;
      const off = ways.flatMap((w) => { const name = w.pairs[0].join('>'), before = oldLines.find((l) => between(l) === name) ?? oldLines[0], d = lookDiffers(before, w.l); return d.length ? [`${name} looks otherwise (${d.join(', ')})`] : []; });
      check(!off.length, off.join('; '));
      const said = new Set(plain.flatMap(textsOf)), more = fresh.filter((el) => (el.type === 'text' || el.type === 'note') && !said.has(el.text));
      check(!more.length, `new words: ${more.flatMap(textsOf).join(', ')}`);
    }
    if (kase.edit.mermaid === 'edited') {
      const after = diagram ? now.get(diagram.id) : undefined;
      check(real.filter((el) => el.type === 'mermaid').length === 1, 'not one Mermaid diagram');
      const off = diagram?.type === 'mermaid' && after?.type === 'mermaid' ? editedWrong(diagram, after) : ['the Mermaid diagram is another'];
      check(!off.length, off.join('; '));
      check(!fresh.length, `new beside the diagram: ${fresh.map(label).join(', ')}`);
    }
    if (kase.edit.arranged) { const off = arrangedWrong(start, real, kase.edit.arranged.adds, label); check(!off.length, off.join('; ')); }
    edit = { boxIdsKept, targetChanged, othersUnchanged };
  }

  const all = (f: Found): boolean => f.found === f.total;
  const looseLines = lines.filter((l) => (!l.startBinding || !l.endBinding) && !rails.has(l.id)).length;
  const asked = complete && all(boxes) && all(links) && all(texts) && all(images)
    && (!edit || (all(edit.boxIdsKept) && edit.targetChanged !== false && (!edit.othersUnchanged || all(edit.othersUnchanged))));
  const strict = checks ? tally(wrong, checks) : undefined;
  const pass = asked && (!strict || all(strict)) && (!themed || all(themed)) && (!pictured || all(pictured)) && (!soft || all(soft)) && (!mark || all(mark)) && (!cloud || all(cloud)) && (!curved || all(curved)) && (!ordered || all(ordered)) && all(pinLinks) && (expect.tied !== true || looseLines === 0) && rails.size >= (expect.minRails ?? 0) && warnings.total === 0;
  // By the rule there was at first (pins drawn as boxes were so many overlaps then).
  const passBefore = asked && warnings.overlap + warnings.label + warnings.lineAcross + warnings.pins === 0;
  return {
    complete, boxes, links, texts, shapes, groups, images, pinLinks, ...(ordered ? { order: ordered } : {}), ...(soft ? { soft } : {}), ...(mark ? { mark } : {}), ...(cloud ? { cloud } : {}), ...(curved ? { curved } : {}), ...(pictured ? { icons: pictured } : {}), ...(themed ? { theme: themed } : {}), ...(strict ? { strict } : {}), warnings, hints,
    crossings: crossingPairs(real.filter(isLinear)).length, rails: rails.size, looseLines,
    elements: { total: real.length, byType },
    size: bounds ? { width: Math.round(bounds.width), height: Math.round(bounds.height) } : null,
    keyShare: real.length ? Math.round(real.filter((el) => el.key !== undefined).length / real.length * 100) / 100 : 0,
    edit, pass, passBefore,
  };
}
