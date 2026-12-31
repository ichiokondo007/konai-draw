// What may look wrong in a drawing, said in words an agent can act on: not errors, the drawing is made all the
// same. Two kinds. Warnings: plainly wrong and mended in one step (shapes on each other, a loose end on a shape,
// a line over a text…) — to be mended. Hints: often better mended, but a matter of judgement or not always
// possible (lines that cross, colours hard to read, a lopsided drawing). apply_ops says both of what a call made
// or changed; the evaluation counts them for a whole drawing, and passes a drawing on its warnings alone.
// Each begins with its kind ("overlap:", "loose end:"…), which is what is counted. Pure, no DOM.
import { BIND_TOLERANCE, bindableAt, endPoints, isBindable, isLinear, lineTargetAt } from './bindings.ts';
import type { BindableElement } from './bindings.ts';
import { DEFAULT_STYLE } from './elements.ts';
import type { MeasureFn } from './elements.ts';
import { DEFAULT_LABEL_SIZE, DEFAULT_LINE_LABEL_SIZE, LABEL_POSITIONS, canHoldLabels, labelBoxes, labelColor, labelsFit } from './labels.ts';
import type { LabeledElement } from './labels.ts';
import { DEFAULT_FONT } from './fonts.ts';
import { undrawnMermaid } from './mermaidNotes.ts';
import { canHoldPorts, portPlace } from './ports.ts';
import { outerBounds } from './rotate.ts';
import { fillCoverage } from './look.ts';
import { lineOutline } from './route.ts';
import type { Box, DrawElement, LinearElement, Point, Side } from './types.ts';

/** The grid cell size for finding shapes near each other. */
const CELL = 200;
/** A box over more cells than this is not put in the grid (see warningsFor). */
const MAX_CELLS = 1000;
/** A box whose shorter side is at most this may be a pin drawn on a part's edge. */
const PIN_BOX = 40;
/** This many small boxes on one shape's edge are taken for its pins. */
const PIN_COUNT = 3;
/**
 * A thing this many lines are tied to is a rail when it is a line, or a bar: a box at most BAR_WIDTH wide and
 * BAR_LONG times as long — or, when it carries a title ("3V3", "GND 共通線"), at most TITLED_BAR_WIDTH wide and
 * TITLED_BAR_LONG times as long (a box with words is more often a thing than a rail).
 */
const RAIL_WIRES = 2;
const BAR_WIDTH = 40;
const BAR_LONG = 8;
const TITLED_BAR_WIDTH = 40;
const TITLED_BAR_LONG = 12;
/** A dot or little square this big at most, with no words, lying on a bar is a joint: where a wire joins the rail. */
const JOINT = 24;
/** At most this many of one kind are said one by one; the rest are counted in one line. */
export const MAX_OF_A_KIND = 8;
/** A text smaller than this (px) is too small to read. */
const SMALL_TEXT = 10;
/** A text box is taken this much smaller on every side before it is compared (text is measured roughly). */
const TEXT_SLACK = 2;
/** A text whose colour is this little apart from what is under it (contrast ratio) is hard to read. */
const LOW_CONTRAST = 3;
/** A filled shape less opaque than this (%) lets what is under it show: it may lie over things. */
const SEE_THROUGH = 50;
/** Ends on one side closer together than this (px) are crowded. */
const CROWDED = 10;
/** A drawing this many times wider than tall (or taller than wide), with at least MANY things, is very wide (tall). */
const LONG = 5;
const MANY = 6;
/** A thing this far (px) from everything else, and this many times the usual distance between neighbours, stands apart. */
const FAR = 300;
const FAR_TIMES = 3;
/** The middle of the things this far (a share of the drawing's width or height) off the drawing's middle is one-sided. */
const ONE_SIDED = 0.25;

/**
 * Whether the element has the form of a bar: a rectangle or ellipse much longer than wide (see BAR_WIDTH). A bar
 * that wires are tied to is a rail; a wire tied to a bar with no place said drops straight onto it (ops.ts).
 */
export function isBar(el: DrawElement): boolean {
  if (el.type !== 'rectangle' && el.type !== 'ellipse') return false;
  const titled = canHoldLabels(el) && !!el.labels, thin = Math.min(el.width, el.height), long = Math.max(el.width, el.height);
  return thin <= (titled ? TITLED_BAR_WIDTH : BAR_WIDTH) && long >= (titled ? TITLED_BAR_LONG : BAR_LONG) * thin;
}

const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
/** Whether a line, as it is drawn, runs through the box. */
export function runsOver(line: LinearElement, box: Box): boolean {
  const pts = lineOutline(line);
  return pts.some((p, i) => i > 0 && crosses(box, pts[i - 1], p));
}
/**
 * The joints of a drawing: each dot or little square (JOINT px at most, no words) that lies on a rail, with the
 * rail's id — a bar it lies on, else a line that runs through it (both the line's ends outside the dot, and not
 * tied to it: a wire that ends on a dot is no rail of it). A wire tied to a joint is tied to its rail.
 */
export function jointsOf(els: readonly DrawElement[]): Map<string, string> {
  const out = new Map<string, string>();
  const dots = els.filter((d) => (d.type === 'ellipse' || d.type === 'rectangle') && Math.max(d.width, d.height) <= JOINT && !(canHoldLabels(d) && d.labels));
  if (!dots.length) return out;
  const bars = els.filter((el) => isBindable(el) && isBar(el)).map((el) => ({ el, box: outerBounds(el) }));
  let lines: { el: LinearElement; pts: Point[] }[] | null = null;
  for (const d of dots) {
    const bd = outerBounds(d);
    const bar = bars.find((b) => b.el !== d && overlaps(bd, b.box));
    if (bar) { out.set(d.id, bar.el.id); continue; }
    lines ??= els.filter(isLinear).map((el) => ({ el, pts: lineOutline(el) }));
    const rail = lines.find(({ el, pts }) => el.startBinding?.elementId !== d.id && el.endBinding?.elementId !== d.id
      && !within(bd, pts[0]) && !within(bd, pts[pts.length - 1]) && pts.some((p, i) => i > 0 && crosses(bd, pts[i - 1], p)));
    if (rail) out.set(d.id, rail.el.id);
  }
  return out;
}

/** What is said of a drawing: what to mend, and what may be better mended. */
export interface Notes { warnings: string[]; hints: string[] }

const holds = (a: Box, b: Box): boolean => a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height;
/**
 * Where the words of a bar's texts are: as labelBoxes, but the middle text is taken as wide as its words (its
 * box there is the whole width it may wrap in, which on a long bar is the whole bar).
 */
function titleBoxes(el: LabeledElement, measure: MeasureFn): Box[] {
  const boxes = labelBoxes(el, measure);
  const at = LABEL_POSITIONS.filter((pos) => !!el.labels?.[pos]);
  return boxes.map((b, i) => {
    const words = at[i] === 'center' ? el.labels?.center : undefined;
    if (!words || el.angle) return b;
    const size = el.labelSize ?? DEFAULT_LABEL_SIZE, font = el.labelFont ?? DEFAULT_FONT;
    const w = Math.min(b.width, Math.max(...words.split('\n').map((l) => measure(l, size, font))));
    return { ...b, x: b.x + (b.width - w) / 2, width: w };
  });
}

const within = (b: Box, [x, y]: Point): boolean => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;
/** Whether the segment a–b runs through the box (Liang–Barsky). */
function crosses(b: Box, a: Point, c: Point): boolean {
  let t0 = 0, t1 = 1;
  const dx = c[0] - a[0], dy = c[1] - a[1];
  for (const [p, q] of [[-dx, a[0] - b.x], [dx, b.x + b.width - a[0]], [-dy, a[1] - b.y], [dy, b.y + b.height - a[1]]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r);
    if (t0 > t1) return false;
  }
  return true;
}
/** How an element is named in a warning: its id, and its first text when it has one. */
export function nameOf(el: DrawElement): string {
  const t = el.type === 'text' || el.type === 'note' ? el.text : canHoldLabels(el) ? Object.values(el.labels ?? {}).find((v) => !!v) : isLinear(el) ? el.label : undefined;
  const first = t?.split('\n').find((l) => l.trim() !== '');
  return first ? `${el.id} "${first.trim().slice(0, 30)}"` : el.id;
}



const shrunk = (b: Box, by: number): Box => ({ x: b.x + by, y: b.y + by, width: Math.max(0, b.width - 2 * by), height: Math.max(0, b.height - 2 * by) });
const cross = (a: Point, b: Point, c: Point): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
/** Whether two stretches cross at a point inside both. */
const segmentsCross = (p: Point, q: Point, r: Point, s: Point): boolean => {
  const d1 = cross(r, s, p), d2 = cross(r, s, q), d3 = cross(p, q, r), d4 = cross(p, q, s);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
};

/**
 * The pairs of lines that cross. Lines leaving or reaching one same thing meet there on purpose, and so does a
 * line tied to the other (a wire on a rail): those are no crossings.
 */
export function crossingPairs(lines: readonly LinearElement[]): [LinearElement, LinearElement][] {
  const shown = lines.map((l) => {
    const pts = lineOutline(l);
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    return { l, pts, ends: [l.startBinding?.elementId, l.endBinding?.elementId].filter((v): v is string => !!v), x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  });
  // From left to right, so each line is compared only with those that begin before it ends; told in the lines' own order.
  const order = new Map(lines.map((l, i) => [l, i]));
  const sorted = [...shown].sort((p, q) => p.x0 - q.x0);
  const out: [LinearElement, LinearElement][] = [];
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    for (let j = i + 1; j < sorted.length && sorted[j].x0 <= a.x1; j++) {
      const b = sorted[j];
      if (a.y1 < b.y0 || b.y1 < a.y0) continue;
      if (a.ends.some((id) => b.ends.includes(id)) || a.ends.includes(b.l.id) || b.ends.includes(a.l.id)) continue;
      if (!a.pts.some((p, k) => k > 0 && b.pts.some((r, m) => m > 0 && segmentsCross(a.pts[k - 1], p, b.pts[m - 1], r)))) continue;
      out.push((order.get(a.l) ?? 0) < (order.get(b.l) ?? 0) ? [a.l, b.l] : [b.l, a.l]);
    }
  }
  return out.sort((p, q) => (order.get(p[0]) ?? 0) - (order.get(q[0]) ?? 0) || (order.get(p[1]) ?? 0) - (order.get(q[1]) ?? 0));
}

/** The luminances worked out so far: a drawing has few colours, looked at over and over. */
const luminances = new Map<string, number | null>();
/** A colour's relative luminance (the usual formula for contrast), or null when it is not #rrggbb. */
function luminance(color: string): number | null {
  const known = luminances.get(color);
  if (known !== undefined) return known;
  if (luminances.size > 1000) luminances.clear();
  const l = luminanceOf(color);
  luminances.set(color, l);
  return l;
}
function luminanceOf(color: string): number | null {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (!m) return null;
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => {
    const v = parseInt(h, 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** The contrast ratio of two colours (1: the same; 21: black on white), or null when one is not #rrggbb. */
export function contrast(a: string, b: string): number | null {
  const la = luminance(a), lb = luminance(b);
  if (la === null || lb === null) return null;
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
/** A line colour that can be seen on `paper`: `color` itself, or the usual ink or white when it is as good as the paper, or no colour (なし). */
export function inkOn(paper: string, color: string): string {
  const seen = (c: string) => contrast(c, paper) ?? 21;
  if (color !== 'transparent' && seen(color) >= 1.8) return color;
  return seen(DEFAULT_STYLE.strokeColor) >= seen('#ffffff') ? DEFAULT_STYLE.strokeColor : '#ffffff';
}
/** Two #rrggbb colours half and half (a hatched fill seen from afar), or the first when one is not #rrggbb. */
function halfway(a: string, b: string): string {
  const pa = /^#([0-9a-f]{6})$/i.exec(a), pb = /^#([0-9a-f]{6})$/i.exec(b);
  if (!pa || !pb) return a;
  const mix = (i: number) => Math.round((parseInt(pa[1].slice(i, i + 2), 16) + parseInt(pb[1].slice(i, i + 2), 16)) / 2).toString(16).padStart(2, '0');
  return `#${mix(0)}${mix(2)}${mix(4)}`;
}
/** Two #rrggbb colours mixed, `share` of the first (a fill's lines over the paper), or the first when one is not #rrggbb. */
export function mixed(a: string, b: string, share: number): string {
  const pa = /^#([0-9a-f]{6})$/i.exec(a), pb = /^#([0-9a-f]{6})$/i.exec(b);
  if (!pa || !pb) return a;
  const mix = (i: number) => Math.round(parseInt(pa[1].slice(i, i + 2), 16) * share + parseInt(pb[1].slice(i, i + 2), 16) * (1 - share)).toString(16).padStart(2, '0');
  return `#${mix(0)}${mix(2)}${mix(4)}`;
}
/** What a text on this element is read against: its fill (hatched: half the paper), or the paper when it has none. */
const groundOf = (el: DrawElement, paper: string): string => (el.backgroundColor === 'transparent' ? paper : el.fillStyle === 'solid' || el.type === 'note' ? el.backgroundColor
  // A pencil fill: the fill mixed with the paper by how much of it the lines cover. (A hatch stays at half, as it was counted before.)
  : el.fillStyle === 'pencil' ? mixed(el.backgroundColor, paper, fillCoverage(el)) : halfway(el.backgroundColor, paper));

/** One kind's lines, at most MAX_OF_A_KIND of them and then how many more: what an answer says (a count takes them all). */
export function capped(lines: readonly string[]): string[] {
  const byKind = new Map<string, string[]>();
  const order: string[] = [];
  for (const line of lines) {
    const kind = line.slice(0, line.indexOf(':'));
    if (!byKind.has(kind)) { byKind.set(kind, []); order.push(kind); }
    byKind.get(kind)?.push(line);
  }
  return order.flatMap((kind) => {
    const list = byKind.get(kind) ?? [];
    return list.length <= MAX_OF_A_KIND ? list : [...list.slice(0, MAX_OF_A_KIND), `${kind}: … and ${list.length - MAX_OF_A_KIND} more`];
  });
}

/** How many of a kind a capped list says (the "… and N more" line counted in). */
export function countKind(lines: readonly string[], kind: string): number {
  let n = 0;
  for (const line of lines) {
    if (!line.startsWith(`${kind}:`)) continue;
    const more = /^[^:]+: … and (\d+) more$/.exec(line);
    n += more ? Number(more[1]) : 1;
  }
  return n;
}

/**
 * What may look wrong among the elements made or changed (not errors). Warnings: shapes partly on top of each
 * other (one holding the other is a frame, and fine; a thing half out of a frame is said so), a label bigger than
 * its shape, a line running across a shape it is not connected to, a line's loose end lying on a shape, little
 * boxes set on a shape's edge as its pins (said once per shape, in place of their overlaps), a frame's title
 * under what it holds, a line over a text, texts on each other, a text too small. Hints: lines that cross, a
 * loose end on a line, a crowded side, a text hard to read against what is under it — and, of the whole drawing,
 * very wide or tall, a thing far from the rest, everything on one side. `paper` is the canvas colour.
 */
export function notesFor(els: readonly DrawElement[], changed: ReadonlySet<DrawElement>, measure: MeasureFn, paper = '#ffffff'): Notes {
  const out: string[] = undrawnMermaid(changed), hints: string[] = [];
  const solid: BindableElement[] = els.filter(isBindable);
  const boxOf = new Map(solid.map((el) => [el, outerBounds(el)]));
  // The shapes by grid cell, so each check looks only at shapes near it.
  const grid = new Map<string, BindableElement[]>();
  const cells = (b: Box): string[] => {
    const keys: string[] = [];
    for (let i = Math.floor(b.x / CELL); i <= Math.floor((b.x + b.width) / CELL); i++) for (let j = Math.floor(b.y / CELL); j <= Math.floor((b.y + b.height) / CELL); j++) keys.push(`${i},${j}`);
    return keys;
  };
  // A shape covering very many cells (a huge frame) is kept apart and looked at every time instead.
  const wide: BindableElement[] = [];
  const many = (b: Box): boolean => (Math.floor((b.x + b.width) / CELL) - Math.floor(b.x / CELL) + 1) * (Math.floor((b.y + b.height) / CELL) - Math.floor(b.y / CELL) + 1) > MAX_CELLS;
  for (const [el, b] of boxOf) {
    if (many(b)) { wide.push(el); continue; }
    for (const k of cells(b)) {
      const list = grid.get(k);
      if (list) list.push(el); else grid.set(k, [el]);
    }
  }
  const near = (b: Box): Set<BindableElement> => new Set([...wide, ...(many(b) ? solid : cells(b).flatMap((k) => grid.get(k) ?? []))]);
  // Pictures are often put over shapes or each other on purpose (a database sign on a box), so not them.
  // An area coloured in to mark something — a filled shape with no line — lies under what it marks on purpose:
  // behind the other it is no overlap (in front of it, it is: it hides the other).
  const place = new Map<DrawElement, number>(els.map((el, i) => [el, i]));
  const isMark = (el: BindableElement): boolean => el.strokeColor === 'transparent' && el.backgroundColor !== 'transparent' && el.type !== 'image' && el.type !== 'note' && el.type !== 'table';
  const marks = (a: BindableElement, b: BindableElement): boolean => isMark(a) && (place.get(a) ?? 0) < (place.get(b) ?? 0);
  const overlapping = (a: BindableElement, b: BindableElement): boolean => {
    const ba = boxOf.get(a), bb = boxOf.get(b);
    return !!ba && !!bb && a.type !== 'image' && b.type !== 'image' && overlaps(ba, bb) && !holds(ba, bb) && !holds(bb, ba) && !marks(a, b) && !marks(b, a);
  };
  // A frame: a shape that holds another whole.
  const frames = new Map<BindableElement, BindableElement[]>();
  const heldBy = (el: BindableElement): BindableElement[] => {
    const had = frames.get(el);
    if (had) return had;
    const b = boxOf.get(el);
    const list = b && el.type !== 'image' ? [...near(b)].filter((o) => { const bo = boxOf.get(o); return o !== el && !!bo && holds(b, bo) && (bo.width < b.width || bo.height < b.height); }) : [];
    frames.set(el, list);
    return list;
  };
  // Rails: what two or more lines are tied to and wires may cross — a line, or a thin bar drawn for one (a box
  // much longer than wide; with a title, thinner and longer still). A joint has a dot; a crossing without one reads as not joined.
  // A dot drawn on a bar for a joint (small, no words) stands for the bar: a wire tied to it is tied to the bar.
  const jointOf = jointsOf(els);
  const tiedCount = new Map<string, number>();
  for (const l of els) {
    if (!isLinear(l)) continue;
    for (const b of [l.startBinding, l.endBinding]) {
      if (!b) continue;
      tiedCount.set(b.elementId, (tiedCount.get(b.elementId) ?? 0) + 1);
      const bar = jointOf.get(b.elementId);
      if (bar) tiedCount.set(bar, (tiedCount.get(bar) ?? 0) + 1);
    }
  }
  const rails = new Set<string>();
  for (const el of els) {
    if ((tiedCount.get(el.id) ?? 0) < RAIL_WIRES) continue;
    if (isLinear(el) || isBar(el)) rails.add(el.id);
  }
  /** A joint and the rail it lies on: laid on each other on purpose. */
  const isJoint = (a: BindableElement, b: BindableElement): boolean => (jointOf.get(a.id) === b.id && rails.has(b.id)) || (jointOf.get(b.id) === a.id && rails.has(a.id));
  const lines = els.filter(isLinear);
  let outlines: Point[][] | null = null;
  /** Whether any line of the drawing runs through the box. */
  const anyLineOver = (b: Box): boolean => (outlines ??= lines.map((l) => lineOutline(l))).some((pts) => pts.some((p, i) => i > 0 && crosses(b, pts[i - 1], p)));
  const named = (el: DrawElement): string => JSON.stringify(el.key ?? el.id);
  /**
   * How to mend a wire over a bar's name: the name moved to an end of the bar that no line runs over and that
   * holds it; with no such end, the name taken off (to be written beside the bar).
   */
  const titleElsewhere = (el: LabeledElement, crossed: (b: Box) => boolean): string => {
    const at = LABEL_POSITIONS.filter((pos) => !!el.labels?.[pos]);
    const boxes = titleBoxes(el, measure);
    const slot = at.find((_, i) => crossed(shrunk(boxes[i], TEXT_SLACK))) ?? at[0];
    const words = el.labels?.[slot] ?? '';
    const free = (el.width >= el.height ? ['left', 'right'] as const : ['top', 'bottom'] as const).find((pos) => {
      if (el.labels?.[pos]) return false;
      const moved: LabeledElement = { ...el, labels: { ...Object.fromEntries(Object.entries(el.labels ?? {}).filter(([k]) => k !== slot)), [pos]: words } };
      const b = titleBoxes(moved, measure)[LABEL_POSITIONS.filter((q) => !!moved.labels?.[q]).indexOf(pos)];
      return !!b && labelsFit(moved, measure) && !anyLineOver(shrunk(b, TEXT_SLACK));
    });
    return free ? `move the text to a free end of the bar: {"op":"update","id":${named(el)},"set":{"labels":{${JSON.stringify(slot)}:null,${JSON.stringify(free)}:${JSON.stringify(words)}}}}`
      : `write it beside the bar as a text, and take it off the bar: {"op":"update","id":${named(el)},"set":{"labels":{${JSON.stringify(slot)}:null}}}`;
  };
  /**
   * Where a text a line runs over can go: the nearest place — up, down, to a side, by its own size and a little,
   * up to three steps — that no line runs over, that lies on no other text, and that is in the same shapes (and
   * no others) as the text is now. As the operation that moves it there; null when there is none near.
   */
  let placesSaid = 0;
  const clearPlace = (t: DrawElement, texts: readonly { el: DrawElement; box: Box }[]): string | null => {
    if (placesSaid >= MAX_OF_A_KIND) return null;
    const b = outerBounds(t), stepX = b.width + 8, stepY = b.height + 8;
    const holders = (box: Box): string => [...near(box)].filter((o) => { const bo = boxOf.get(o); return !!bo && o.type !== 'image' && holds(bo, box); }).map((o) => o.id).sort().join();
    const home = holders(b);
    const tries: [number, number][] = [];
    for (let k = 1; k <= 3; k++) tries.push([0, -k * stepY], [0, k * stepY], [-k * stepX, 0], [k * stepX, 0], [-k * stepX, -stepY], [k * stepX, -stepY], [-k * stepX, stepY], [k * stepX, stepY]);
    tries.sort((p, q) => Math.hypot(p[0], p[1]) - Math.hypot(q[0], q[1]));
    for (const [dx, dy] of tries) {
      const box = { x: b.x + dx, y: b.y + dy, width: b.width, height: b.height };
      const roomy = { x: box.x - 4, y: box.y - 4, width: box.width + 8, height: box.height + 8 };
      if (anyLineOver(roomy)) continue;
      if (texts.some((o) => o.el !== t && overlaps(o.box, roomy))) continue;
      // On no shape it is not wholly in; in the shapes it was in, and no others; on no title of theirs.
      if ([...near(roomy)].some((o) => { const bo = boxOf.get(o); return !!bo && o.type !== 'image' && overlaps(bo, roomy) && !holds(bo, box); })) continue;
      if (holders(box) !== home) continue;
      if ([...near(roomy)].some((o) => canHoldLabels(o) && !!o.labels && labelBoxes(o, measure).some((l) => l.width > 0 && overlaps(l, roomy)))) continue;
      placesSaid++;
      return `{"op":"move","ids":[${named(t)}],"dx":${Math.round(dx)},"dy":${Math.round(dy)}}`;
    }
    return null;
  };
  // Pins drawn as boxes: the small boxes that sit on the edge of a shape that is not small, when there are several.
  const small = (el: BindableElement): boolean => { const b = boxOf.get(el); return !!b && Math.min(b.width, b.height) <= PIN_BOX; };
  const pins = new Map<BindableElement, BindableElement[]>();
  for (const part of solid) {
    const b = boxOf.get(part);
    if (!b || small(part)) continue;
    const on = [...near(b)].filter((el) => el !== part && small(el) && overlapping(part, el));
    if (on.length >= PIN_COUNT && (changed.has(part) || on.some((el) => changed.has(el)))) pins.set(part, on);
  }
  const isPin = (a: BindableElement, b: BindableElement): boolean => !!pins.get(a)?.includes(b) || !!pins.get(b)?.includes(a);
  for (const a of solid) {
    const on = pins.get(a);
    if (on) out.push(`pins drawn as boxes: ${on.length} small boxes sit on the edge of ${nameOf(a)} — give it ports instead: {"op":"update","id":"${a.key ?? a.id}","set":{"ports":{"left":["A","B"],"right":["C"]}}}, connect with fromPort / toPort, and delete the boxes`);
    const ba = boxOf.get(a);
    if (!ba) continue;
    // A frame's texts under what it holds (said when the frame or the thing changed).
    if (canHoldLabels(a) && a.labels && heldBy(a).length) {
      const titles = labelBoxes(a, measure).map((t) => shrunk(t, TEXT_SLACK));
      const under = heldBy(a).find((o) => { const bo = boxOf.get(o); return !!bo && o.type !== 'image' && (changed.has(a) || changed.has(o)) && titles.some((t) => t.width > 0 && overlaps(t, bo)); });
      if (under) out.push(`title covered: the text of ${nameOf(a)} is under ${nameOf(under)} — make room for it (a frame made with contains keeps a line free for its title), or move the text to another place of the frame`);
    }
    // A filled shape drawn over things it holds hides them (an area coloured in, or a frame, made after them):
    // said when it or one of them changed. See-through, it is let be.
    if (a.backgroundColor !== 'transparent' && a.type !== 'image' && a.type !== 'note' && a.type !== 'table' && a.opacity >= SEE_THROUGH && heldBy(a).length) {
      const under = heldBy(a).filter((o) => o.type !== 'image' && (place.get(o) ?? 0) < (place.get(a) ?? 0));
      if (under.length && (changed.has(a) || under.some((o) => changed.has(o)))) {
        out.push(`covered: ${nameOf(a)} is filled and drawn over ${under.length === 1 ? nameOf(under[0]) : `${under.length} things it holds`} — send it behind them: {"op":"reorder","ids":["${a.key ?? a.id}"],"to":"back"} (a frame made with contains goes behind by itself)`);
      }
    }
    if (!changed.has(a)) continue;
    for (const b of near(ba)) {
      if (b === a || (changed.has(b) && b.id < a.id) || isPin(a, b) || isJoint(a, b)) continue;
      if (!overlapping(a, b)) continue;
      // Half out of a frame is said as that: what to do is then plain.
      const [inner, frame] = heldBy(b).length && !heldBy(a).length ? [a, b] : heldBy(a).length && !heldBy(b).length ? [b, a] : [null, null];
      out.push(inner && frame ? `outside its frame: ${nameOf(inner)} sticks out of ${nameOf(frame)} — move it inside, or make the frame bigger` : `overlap: ${nameOf(a)} and ${nameOf(b)}${isMark(a) || isMark(b) ? ` — an area coloured in to mark things goes behind them: {"op":"reorder","ids":["${(isMark(a) ? a : b).key ?? (isMark(a) ? a : b).id}"],"to":"back"}` : ''}`);
    }
    if (canHoldLabels(a) && !labelsFit(a, measure)) {
      out.push(`label too big for its shape: ${nameOf(a)} — ${isBar(a)
        ? `a bar is too thin for a name: write it beside the bar as a text, and take it off the bar: {"op":"update","id":${named(a)},"set":{"labels":{${Object.keys(a.labels ?? {}).map((k) => `${JSON.stringify(k)}:null`).join(',')}}}}`
        : 'make the shape bigger, or the text shorter or smaller (labelSize)'}`);
    }
  }
  // The texts that stand by themselves: text elements and lines' labels, each with its box.
  const texts: { el: DrawElement; box: Box; words: string }[] = [];
  for (const el of els) {
    if (el.type === 'text') texts.push({ el, box: shrunk(outerBounds(el), TEXT_SLACK), words: el.text });
    else if (isLinear(el) && el.label) for (const b of labelBoxes(el, measure)) texts.push({ el, box: shrunk(b, TEXT_SLACK), words: el.label });
  }
  // Lanes: unfilled rectangles side by side that share a whole edge (the bands of a swimlane). A line crosses a
  // lane on its way from one lane to another, as it crosses a rail.
  const lanes = new Set<string>();
  const plain = solid.filter((el) => el.type === 'rectangle' && !el.shape && el.backgroundColor === 'transparent');
  // By its top edge (stacked) and by its left edge (side by side): looked up, not compared pair by pair.
  const tops = new Map<string, BindableElement>(), lefts = new Map<string, BindableElement>();
  const r = Math.round;
  for (const el of plain) {
    tops.set(`${r(el.x)}:${r(el.width)}:${r(el.y)}`, el);
    lefts.set(`${r(el.y)}:${r(el.height)}:${r(el.x)}`, el);
  }
  for (const a of plain) {
    const b = tops.get(`${r(a.x)}:${r(a.width)}:${r(a.y + a.height)}`) ?? lefts.get(`${r(a.y)}:${r(a.height)}:${r(a.x + a.width)}`);
    if (b && b !== a) { lanes.add(a.id); lanes.add(b.id); }
  }
  const quote = (t: string): string => `"${t.split('\n')[0].slice(0, 30)}"`;
  for (const line of lines) {
    const pts = lineOutline(line);
    // Tied to a joint, the line is tied to the joint's bar as well.
    const tied = new Set([line.startBinding, line.endBinding].flatMap((b) => (b ? [b.elementId, jointOf.get(b.elementId)] : [])));
    const ends = [pts[0], pts[pts.length - 1]];
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const span = { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
    const grownSpan = { ...span, width: span.width || 1, height: span.height || 1 };
    const over = (b: Box): boolean => b.width > 0 && b.height > 0 && overlaps({ ...span, width: span.width || 1, height: span.height || 1 }, b) && pts.some((p, i) => i > 0 && crosses(b, pts[i - 1], p));
    // A line over a text: a text element, another line's label, the texts of a frame it starts or ends in.
    for (const t of texts) {
      if (t.el === line || (!changed.has(line) && !changed.has(t.el)) || !overlaps(grownSpan, t.box)) continue;
      // A line that others are tied to (a lifeline, a bus) is crossed by the lines that pass it; the label of such a line may lie on it too.
      if ((tiedCount.get(line.id) ?? 0) >= 1 && isLinear(t.el)) continue;
      if (!over(t.box)) continue;
      const to = t.el.type === 'text' ? clearPlace(t.el, texts) : null;
      out.push(`line over text: ${nameOf(line)} runs over ${quote(t.words)}${t.el.type === 'text' ? ` (${t.el.id})` : ''} — ${to ? `move the text clear of it: ${to}` : 'move the text, or lead the line another way'}`);
    }
    for (const el of near(span)) {
      const b = boxOf.get(el);
      // A line made or changed is looked at against every shape; a line left as it was, against the shapes that changed (one moved into its way).
      if (!b || tied.has(el.id) || el.type === 'image' || lanes.has(el.id) || (!changed.has(line) && !changed.has(el))) continue;
      // A rail drawn as a line runs through its own joints.
      if (jointOf.get(el.id) === line.id && rails.has(line.id)) continue;
      // A rail is crossed by the wires that pass it — but not where its title is written.
      if (rails.has(el.id)) {
        if (canHoldLabels(el) && el.labels && titleBoxes(el, measure).some((t) => over(shrunk(t, TEXT_SLACK)))) out.push(`line over text: ${nameOf(line)} runs over the text of ${nameOf(el)} — ${titleElsewhere(el, over)}`);
        continue;
      }
      // A shape round either end (a frame the line starts or ends in) is crossed on purpose: but not its texts.
      if (ends.some((p) => within(b, p))) {
        if (canHoldLabels(el) && el.labels && labelBoxes(el, measure).some((t) => over(shrunk(t, TEXT_SLACK)))) out.push(`line over text: ${nameOf(line)} runs over the text of ${nameOf(el)} — lead the line another way, or move the text to another place of the frame`);
        continue;
      }
      if (pts.some((p, i) => i > 0 && crosses(b, pts[i - 1], p))) out.push(`line across a shape: ${nameOf(line)} runs over ${nameOf(el)}`);
    }
    if (!changed.has(line)) continue;
    // An end tied to nothing that lies where a person's line would have been tied: on a shape, or on a line.
    const drawn = endPoints(line);
    // A line from one side of a shape to another of the same shape divides it (a class box's compartments): left as it is.
    const onBoth = !line.startBinding && !line.endBinding ? bindableAt(els, drawn[0], BIND_TOLERANCE) : null;
    const divides = !!onBoth && onBoth === bindableAt(els, drawn[1], BIND_TOLERANCE);
    (['start', 'end'] as const).forEach((end, i) => {
      if (divides || (end === 'start' ? line.startBinding : line.endBinding)) return;
      const how = `{"op":"reconnect","id":"${line.key ?? line.id}","${end === 'start' ? 'from' : 'to'}":`;
      const at = bindableAt(els, drawn[i], BIND_TOLERANCE);
      // (In one group with it — a line from a box back to itself — it goes along as it is.)
      if (at && !tied.has(at.id) && !line.groupIds?.some((g) => at.groupIds?.includes(g))) {
        out.push(`loose end: ${nameOf(line)} ${end === 'start' ? 'starts' : 'ends'} on ${nameOf(at)} but is not tied to it — ${how}"${at.key ?? at.id}"} ties it (a line made with connect is tied from the start)`);
        return;
      }
      const on = at ? null : lineTargetAt(els, drawn[i], BIND_TOLERANCE / 2, line.id);
      if (on && !tied.has(on.id)) hints.push(`loose end on a line: ${nameOf(line)} ${end === 'start' ? 'starts' : 'ends'} on ${nameOf(on)} but is not tied to it — ${how}"${on.key ?? on.id}"} ties it, so it follows when either moves`);
    });
  }
  // Texts on each other.
  const byLeft = [...texts].sort((p, q) => p.box.x - q.box.x);
  for (let i = 0; i < byLeft.length; i++) {
    for (let j = i + 1; j < byLeft.length && byLeft[j].box.x < byLeft[i].box.x + byLeft[i].box.width; j++) {
      const [a, b] = texts.indexOf(byLeft[i]) < texts.indexOf(byLeft[j]) ? [byLeft[i], byLeft[j]] : [byLeft[j], byLeft[i]];
      if (a.el === b.el || (!changed.has(a.el) && !changed.has(b.el))) continue;
      if (a.box.width > 0 && b.box.width > 0 && overlaps(a.box, b.box)) out.push(`text over text: ${quote(a.words)} and ${quote(b.words)} (${a.el.id}, ${b.el.id}) — move one of them`);
    }
  }
  // A text too small to read; a text hard to read against what is under it.
  for (const el of els) {
    if (!changed.has(el)) continue;
    let size: number | null = null, ink: string | null = null, ground: string | null = null, words = '';
    if (el.type === 'text' || el.type === 'note') {
      [size, ink, words] = [el.fontSize, el.strokeColor, el.text];
      if (el.type === 'note') ground = groundOf(el, paper);
      else {
        // The smallest filled shape that holds it; else the paper.
        const b = outerBounds(el);
        const under = [...near(b)].filter((o) => { const bo = boxOf.get(o); return !!bo && o.type !== 'image' && o.backgroundColor !== 'transparent' && holds(bo, b); })
          .sort((p, q) => { const bp = boxOf.get(p), bq = boxOf.get(q); return (bp ? bp.width * bp.height : 0) - (bq ? bq.width * bq.height : 0); })[0];
        ground = under ? groundOf(under, paper) : paper;
      }
    } else if (canHoldLabels(el) && el.labels && el.type !== 'image') {
      const side = Object.keys(el.labels).some((k) => k !== 'center');
      size = (el.labelSize ?? DEFAULT_LABEL_SIZE) * (side ? 0.7 : 1);
      [ink, ground, words] = [labelColor(el), groundOf(el, paper), Object.values(el.labels).find((v) => !!v) ?? ''];
    } else if (isLinear(el) && el.label) {
      [size, ink, ground, words] = [el.labelSize ?? DEFAULT_LINE_LABEL_SIZE, labelColor(el), paper, el.label];
    } else if (el.type === 'table') {
      size = el.labelSize ?? 16;
    }
    if (size !== null && size < SMALL_TEXT - 1e-9) out.push(`text too small: ${nameOf(el)} (${Math.round(size * 10) / 10} px) — 12 px or more reads well (${el.type === 'text' || el.type === 'note' ? 'fontSize' : 'labelSize'})`);
    const ratio = ink !== null && ground !== null && words.trim() ? contrast(ink, ground) : null;
    if (ratio !== null && ratio < LOW_CONTRAST) hints.push(`hard to read: ${quote(words)} of ${el.id} is ${ink} on ${ground} (contrast ${Math.round(ratio * 10) / 10}) — a darker text or a lighter ground reads better`);
  }
  // Lines that cross (the pairs with a line made or changed).
  for (const [a, b] of crossingPairs(lines)) {
    // A wire across a rail cannot be helped when two rails run on one side, and reads as not joined: not said.
    if ((changed.has(a) || changed.has(b)) && !rails.has(a.id) && !rails.has(b.id)) hints.push(`lines cross: ${nameOf(a)} and ${nameOf(b)}`);
  }
  // A side with more ends than it has room for.
  const sides = new Map<string, { shape: BindableElement; side: Side; n: number; fresh: boolean }>();
  const byId = new Map(solid.map((el) => [el.id, el]));
  for (const line of lines) {
    for (const b of [line.startBinding, line.endBinding]) {
      const shape = b ? byId.get(b.elementId) : undefined;
      const side = !b || !shape ? undefined : b.port !== undefined && canHoldPorts(shape) ? portPlace(shape.ports, b.port)?.side : b.side;
      if (!b || !shape || !side || b.port !== undefined || b.at !== undefined || b.row !== undefined) continue;
      const k = `${shape.id}\n${side}`;
      const had = sides.get(k) ?? { shape, side, n: 0, fresh: false };
      sides.set(k, { ...had, n: had.n + 1, fresh: had.fresh || changed.has(line) });
    }
  }
  for (const { shape, side, n, fresh } of sides.values()) {
    const length = side === 'top' || side === 'bottom' ? shape.width : shape.height;
    if (fresh && n >= 2 && length / (n + 1) < CROWDED) hints.push(`crowded side: ${n} lines on the ${side} of ${nameOf(shape)} — make it bigger, or lead some to another side`);
  }
  // The whole drawing, said when something was made or changed.
  if (changed.size) hints.push(...sceneHints(els, solid, boxOf, (el) => heldBy(el).length > 0));
  return { warnings: out, hints };
}

/** What may be better of the drawing as a whole: very wide or tall, a thing far from all others, everything to one side. */
function sceneHints(els: readonly DrawElement[], solid: readonly BindableElement[], boxOf: ReadonlyMap<BindableElement, Box>, isFrame: (el: BindableElement) => boolean): string[] {
  const things = els.filter((el) => !isLinear(el) && el.type !== 'freedraw' && el.type !== 'highlight' && el.type !== 'effect' && el.type !== 'blur');
  const tiedTo = new Set(els.filter(isLinear).flatMap((l) => [l.startBinding?.elementId, l.endBinding?.elementId]));
  if (things.length < 2) return [];
  const boxes = things.map((el) => ({ el, b: isBindable(el) ? boxOf.get(el) ?? outerBounds(el) : outerBounds(el) }));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const { b } of boxes) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.width); y1 = Math.max(y1, b.y + b.height); }
  const width = x1 - x0, height = y1 - y0;
  const out: string[] = [];
  if (solid.length >= MANY && width > 0 && height > 0) {
    const size = `${Math.round(width)}×${Math.round(height)} px`;
    if (width / height > LONG) out.push(`very wide: the drawing is ${size} — a layout top to bottom (TB), or its boxes in two rows, fits a page better`);
    else if (height / width > LONG) out.push(`very tall: the drawing is ${size} — a layout left to right (LR), or its boxes in two columns, fits a page better`);
  }
  // How far each thing is from its nearest neighbour (0: they touch, or one holds the other). Not looked for in a
  // drawing of very many things: each is measured against every other.
  const gap = (a: Box, b: Box): number => Math.hypot(Math.max(0, a.x - (b.x + b.width), b.x - (a.x + a.width)), Math.max(0, a.y - (b.y + b.height), b.y - (a.y + a.height)));
  if (boxes.length >= 3 && boxes.length <= 400) {
    const nearest = boxes.map((p) => Math.min(...boxes.filter((q) => q !== p).map((q) => gap(p.b, q.b))));
    const sorted = [...nearest].sort((p, q) => p - q), usual = sorted[Math.floor(sorted.length / 2)];
    boxes.forEach((p, i) => {
      // A thing a line is tied to belongs to the drawing, however far it stands.
      if (nearest[i] >= FAR && nearest[i] >= FAR_TIMES * usual && !tiedTo.has(p.el.id)) out.push(`far apart: ${nameOf(p.el)} stands ${Math.round(nearest[i])} px from everything else — is its place meant?`);
    });
  }
  // The middle of the boxes that are not frames, against the middle of the drawing.
  const plain = solid.filter((el) => !isFrame(el));
  if (plain.length >= MANY && width > 0 && height > 0) {
    const mids = plain.map((el) => { const b = boxOf.get(el) ?? outerBounds(el); return [b.x + b.width / 2, b.y + b.height / 2]; });
    const mx = mids.reduce((t, m) => t + m[0], 0) / mids.length, my = mids.reduce((t, m) => t + m[1], 0) / mids.length;
    const dx = (mx - (x0 + x1) / 2) / width, dy = (my - (y0 + y1) / 2) / height;
    if (Math.abs(dx) > ONE_SIDED) out.push(`one-sided: most of the drawing is in its ${dx < 0 ? 'left' : 'right'} part — spread it out, or bring the far things nearer`);
    else if (Math.abs(dy) > ONE_SIDED) out.push(`one-sided: most of the drawing is in its ${dy < 0 ? 'upper' : 'lower'} part — spread it out, or bring the far things nearer`);
  }
  return out;
}

/** The warnings alone (see notesFor). */
export function warningsFor(els: readonly DrawElement[], changed: ReadonlySet<DrawElement>, measure: MeasureFn): string[] {
  return notesFor(els, changed, measure).warnings;
}

/**
 * The warnings and hints of a whole drawing, as if every element had just been made: what apply_ops would say of
 * it all at once (its own answers speak only of what that call made or changed). For counting a finished drawing.
 */
export function sceneNotes(els: readonly DrawElement[], measure: MeasureFn, paper = '#ffffff'): Notes {
  return notesFor(els, new Set(els), measure, paper);
}
export function sceneWarnings(els: readonly DrawElement[], measure: MeasureFn): string[] {
  return sceneNotes(els, measure).warnings;
}

/**
 * How many warnings a drawing has beyond those an answer says: `all` are the whole drawing's, `said` what the
 * answer lists (of what the call made or changed; capped, see `capped`). For telling an agent that something
 * elsewhere is still to mend.
 */
export function warningsLeft(all: readonly string[], said: readonly string[]): number {
  let count = 0;
  for (const line of said) {
    if (line.startsWith('mermaid:')) continue;
    const more = /^[^:]+: … and (\d+) more$/.exec(line);
    count += more ? Number(more[1]) : 1;
  }
  return Math.max(0, all.length - count);
}
