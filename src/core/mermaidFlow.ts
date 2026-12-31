// A flowchart's contents — boxes, lines, frames and the direction — as the Mermaid text says them and as a
// drawing holds them, so that the two can be compared and kept alike (the Mermaid で編集 pane, and describe's
// mermaid): read from a text, read from a drawing's elements, written as a text, and the difference of two.
// Only what a flowchart text can say is here: places, sizes and colours of the drawing are not. Pure, no DOM.
// See docs/superpowers/specs/2026-12-22-mermaid-editor-design.md.
import { isLinear } from './bindings.ts';
import { canHoldLabels } from './labels.ts';
import { parseMermaid } from './mermaid.ts';
import type { SourceLine } from './mermaid.ts';
import { normalizeAngle, outerBounds } from './rotate.ts';
import { boxShapeOf, shapeOf } from './shapes.ts';
import type { Box, DrawElement, FlowDirection, LinearElement } from './types.ts';

/** The shapes a flowchart text says: a box's shape, `rounded` for the round-cornered rectangle the text writes as (text). */
export type FlowShape = 'rectangle' | 'rounded' | 'pill' | 'cylinder' | 'ellipse' | 'diamond' | 'hexagon' | 'parallelogram' | 'trapezoid' | 'document' | 'cloud';
export interface FlowNode { key: string; label: string; shape: FlowShape; fill?: string; stroke?: string }
/** A line from one box (or frame) to another: the `n`th between the two (1 the first). */
export interface FlowEdge { from: string; to: string; n: number; label: string; line: boolean; dashed: boolean; thick: boolean; both: boolean }
/** A frame and what stands directly in it (boxes and frames). */
export interface FlowGroup { key: string; label: string; members: string[] }
export interface FlowModel { direction: FlowDirection; nodes: FlowNode[]; edges: FlowEdge[]; groups: FlowGroup[] }

export const edgeName = (e: Pick<FlowEdge, 'from' | 'to' | 'n'>): string => `${e.from}>${e.to}${e.n > 1 ? `#${e.n}` : ''}`;
export const emptyFlow = (direction: FlowDirection = 'TB'): FlowModel => ({ direction, nodes: [], edges: [], groups: [] });

// ---- From a text ----

export type FlowText =
  | { ok: true; flow: FlowModel; source: SourceLine[]; notes: string[] }
  | { ok: false; error: string; line: number };

const SHAPES: readonly FlowShape[] = ['rectangle', 'rounded', 'pill', 'cylinder', 'ellipse', 'diamond', 'hexagon', 'parallelogram', 'trapezoid', 'document', 'cloud'];
const isFields = (v: unknown): v is Readonly<Record<string, unknown>> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** A flowchart text's contents, with the map of its lines; or why it cannot be read, and at which line (0: the whole). */
export function flowOfText(text: string): FlowText {
  const source: SourceLine[] = [];
  const got = parseMermaid(text, source);
  if (!got.ok) return { ok: false, error: got.error.replace(/^line \d+: /, ''), line: Number(/^line (\d+): /.exec(got.error)?.[1] ?? 0) };
  const count = new Map<string, number>();
  const flow: FlowModel = {
    direction: got.diagram.layout,
    nodes: got.diagram.nodes.map((n) => {
      const style = isFields(n.style) ? n.style : {};
      const shape = SHAPES.find((s) => s === n.shape) ?? (style.rounded === true ? 'rounded' : 'rectangle');
      const fill = str(style.backgroundColor), stroke = str(style.strokeColor);
      return { key: str(n.key), label: str(n.label), shape, ...(fill ? { fill } : {}), ...(stroke ? { stroke } : {}) };
    }),
    edges: got.diagram.edges.map((e) => {
      const style = isFields(e.style) ? e.style : {};
      const pair = `${str(e.from)}>${str(e.to)}`, n = (count.get(pair) ?? 0) + 1;
      count.set(pair, n);
      return { from: str(e.from), to: str(e.to), n, label: str(e.label), line: e.kind === 'line', dashed: style.strokeStyle === 'dashed', thick: style.strokeWidth === 4, both: e.startArrowhead === 'arrow' };
    }),
    groups: got.diagram.groups.map((g) => ({ key: str(g.key), label: str(g.label), members: Array.isArray(g.members) ? g.members.map(str) : [] })),
  };
  return { ok: true, flow, source, notes: got.notes };
}

// ---- From a drawing ----

/** A name a flowchart text can write for a box: letters, digits and _, with - and . inside; none of the text's own words. */
const ID = /^[\p{L}\p{N}_](?:[\p{L}\p{N}_]|[-.](?=[\p{L}\p{N}_]))*$/u;
const WORDS = new Set(['end', 'subgraph', 'graph', 'flowchart', 'style', 'class', 'classDef', 'click', 'direction', 'linkStyle', 'accTitle', 'accDescr', 'default']);
export const isFlowId = (v: string): boolean => v.length <= 64 && ID.test(v) && !WORDS.has(v);

const isCloudFrame = (el: DrawElement): boolean => el.type === 'freeshape' && el.form === 'curve' && !!el.handles;
const canFrame = (el: DrawElement): boolean => (((el.type === 'rectangle' || el.type === 'ellipse') && !boxShapeOf(el)) || isCloudFrame(el)) && !normalizeAngle(el.angle);
const holds = (a: Box, b: Box): boolean => a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height;
const LABEL_ORDER = ['center', 'bottom', 'top', 'topLeft'] as const;
/** A box's words: in its middle, else under its picture, else at its top. */
function wordsOf(el: DrawElement, frame: boolean): string {
  if (!canHoldLabels(el) || !el.labels) return '';
  const labels: Readonly<Record<string, string | undefined>> = el.labels;
  const order = frame ? ['topLeft', 'top', 'center', 'bottom'] : LABEL_ORDER;
  for (const slot of order) if (labels[slot]) return labels[slot];
  return Object.values(labels).find((t) => !!t) ?? '';
}

export interface DrawingFlow {
  flow: FlowModel;
  /** The element of each box and frame (by its name), and of each line (by edgeName). */
  ids: Map<string, string>;
  lines: Map<string, string>;
  /** The key each line is (or will be) called by, by edgeName; the frames that are clouds. */
  lineKeys: Map<string, string>;
  clouds: Set<string>;
  /** The names (of boxes, frames and lines) that are not yet the element's key: `names` has them by element id. */
  unkeyed: Map<string, string>;
  /** Boxes whose key a flowchart text cannot write: they are left out of the text. */
  unwritable: number;
  /** The direction was given (the drawing was laid out in it), not told from how the lines run. */
  told: boolean;
}

export interface DrawingFlowOptions {
  /** The keys of what the drawing's kinds made (a sequence diagram's boxes…): not the flowchart's. */
  made?: ReadonlySet<string>;
  /** The names given to elements with no key, by element id: kept from call to call, added to here. */
  names?: Map<string, string>;
  /** The direction the drawing was last laid out in; left out: told from how its lines run. */
  direction?: FlowDirection | null;
  /** With no key, an element is written by its own id (what an agent names it by) and `names` is not used. */
  byId?: boolean;
}

/**
 * The flowchart a drawing holds: its boxes (rectangles, ellipses, diamonds and the box shapes), the frames (a
 * plain rectangle, ellipse or cloud with boxes wholly inside it) and the lines tied to them at both ends.
 */
export function flowOfDrawing(elements: readonly DrawElement[], options: DrawingFlowOptions = {}): DrawingFlow {
  const made = options.made ?? new Set<string>();
  const names = options.names ?? new Map<string, string>();
  const mine = (el: DrawElement): boolean => el.key === undefined || !made.has(el.key);
  let unwritable = 0;
  const boxes = elements.filter((el) => (shapeOf(el) !== null || isCloudFrame(el)) && mine(el)).filter((el) => {
    if (el.key === undefined || isFlowId(el.key)) return true;
    unwritable++;
    return false;
  });
  // Each box's frame: the smallest that holds it whole.
  const bounds = new Map(boxes.map((el) => [el.id, outerBounds(el)]));
  const area = (el: DrawElement): number => { const b = bounds.get(el.id); return b ? b.width * b.height : 0; };
  const frames = boxes.filter(canFrame);
  const parent = new Map<string, DrawElement>();
  for (const el of boxes) {
    const b = bounds.get(el.id);
    if (!b) continue;
    let best: DrawElement | undefined;
    for (const f of frames) {
      const fb = bounds.get(f.id);
      if (f.id === el.id || !fb || !holds(fb, b) || holds(b, fb)) continue;
      if (!best || area(f) < area(best)) best = f;
    }
    if (best) parent.set(el.id, best);
  }
  const framing = new Set([...parent.values()].map((f) => f.id));
  // A cloud drawn round nothing is no box of a flowchart.
  const kept = boxes.filter((el) => framing.has(el.id) || !isCloudFrame(el));

  // The names: a key, else the name given before, else a new one (the element's words when they can be a name).
  const taken = new Set<string>([...elements.map((el) => el.key).filter((k): k is string => k !== undefined), ...names.values()]);
  const unkeyed = new Map<string, string>();
  const nameOf = new Map<string, string>();
  let count = 0, frameCount = 0;
  for (const el of kept) {
    if (el.key !== undefined) { nameOf.set(el.id, el.key); continue; }
    let name = options.byId ? el.id : names.get(el.id);
    if (name === undefined) {
      const frame = framing.has(el.id);
      const words = wordsOf(el, frame).trim();
      const slug = /^[A-Za-z][A-Za-z0-9 _-]{0,23}$/.test(words) ? words.toLowerCase().replace(/[ -]+/g, '_') : '';
      if (slug && isFlowId(slug) && !taken.has(slug)) name = slug;
      else do { name = frame ? `g${++frameCount}` : `n${++count}`; } while (taken.has(name));
      taken.add(name);
      names.set(el.id, name);
    }
    nameOf.set(el.id, name);
    unkeyed.set(name, el.id);
  }

  const ids = new Map<string, string>();
  const flow = emptyFlow();
  for (const el of kept) {
    const key = nameOf.get(el.id);
    if (key === undefined) continue;
    ids.set(key, el.id);
    if (framing.has(el.id)) {
      const members = kept.filter((m) => parent.get(m.id)?.id === el.id).map((m) => nameOf.get(m.id) ?? '').filter(Boolean);
      flow.groups.push({ key, label: wordsOf(el, true) || key, members });
    } else {
      const said = shapeOf(el);
      const shape: FlowShape = said === 'person' || said === 'triangle' || said === null ? 'rectangle' : said;
      flow.nodes.push({ key, label: wordsOf(el, false) || key, shape });
    }
  }

  // Lines: tied at both ends to two different boxes of the flowchart.
  const lines = new Map<string, string>(), lineKeys = new Map<string, string>();
  const clouds = new Set(kept.filter((el) => isCloudFrame(el)).map((el) => nameOf.get(el.id) ?? ''));
  const count2 = new Map<string, number>();
  const tied: LinearElement[] = [];
  for (const el of elements) {
    if (!isLinear(el) || !mine(el)) continue;
    const from = el.startBinding ? nameOf.get(el.startBinding.elementId) : undefined, to = el.endBinding ? nameOf.get(el.endBinding.elementId) : undefined;
    if (from === undefined || to === undefined || from === to) continue;
    const pair = `${from}>${to}`, n = (count2.get(pair) ?? 0) + 1;
    count2.set(pair, n);
    const edge: FlowEdge = { from, to, n, label: el.label ?? '', line: el.type === 'line', dashed: el.strokeStyle !== 'solid', thick: el.strokeWidth >= 4, both: !!el.startArrowhead };
    flow.edges.push(edge);
    lines.set(edgeName(edge), el.id);
    tied.push(el);
    if (el.key === undefined) {
      let name = options.byId ? el.id : names.get(el.id);
      if (name === undefined) {
        name = edgeName(edge);
        for (let i = 2; taken.has(name); i++) name = `${pair}#${n}.${i}`;
        // Two long names together are too long for a key: a short one of its own.
        for (let i = 1; name.length > 64 || taken.has(name); i++) name = `e${i}`;
        taken.add(name);
        names.set(el.id, name);
      }
      unkeyed.set(name, el.id);
      lineKeys.set(edgeName(edge), name);
    } else lineKeys.set(edgeName(edge), el.key);
  }

  // The direction: the one given; else across when most lines run more across than down.
  let direction = options.direction ?? null;
  const told = direction !== null;
  if (!direction) {
    let across = 0, down = 0;
    for (const el of tied) {
      const last = el.points.at(-1) ?? [0, 0];
      if (Math.abs(last[0]) > Math.abs(last[1])) across++; else down++;
    }
    direction = across > down ? 'LR' : 'TB';
  }
  flow.direction = direction;
  return { flow, ids, lines, lineKeys, clouds, unkeyed, unwritable, told };
}

// ---- As a text ----

/** A text as the notation takes it between brackets or bars: as it is when plain, else quoted with its marks written as codes. */
export function flowLabel(text: string): string {
  if (/^[\p{L}\p{N} _.,:!?'+-]*$/u.test(text) && text.trim() === text && text !== '' && !/\b(?:fa[bsrl]?|mdi):/.test(text) && !/\bend\b/i.test(text)) return text;
  return `"${quoted(text)}"`;
}
const quoted = (text: string): string => text.replace(/#/g, '#35;').replace(/&/g, '#amp;').replace(/"/g, '#quot;').replace(/</g, '#lt;').replace(/>/g, '#gt;').replace(/\r?\n/g, '<br>');

const BRACKETS: Readonly<Record<Exclude<FlowShape, 'document' | 'cloud'>, readonly [string, string]>> = {
  rectangle: ['[', ']'], rounded: ['(', ')'], pill: ['([', '])'], cylinder: ['[(', ')]'], ellipse: ['((', '))'], diamond: ['{', '}'], hexagon: ['{{', '}}'],
  parallelogram: ['[/', '/]'], trapezoid: ['[/', '\\]'],
};
/** A box as a statement names it: `api[API]`, `db[(Orders)]`; its name alone when that is all it says. */
export function nodeToken(node: Pick<FlowNode, 'key' | 'label' | 'shape'>): string {
  if (node.shape === 'document' || node.shape === 'cloud') return `${node.key}@{ shape: ${node.shape === 'document' ? 'doc' : 'cloud'}, label: "${quoted(node.label)}" }`;
  if (node.shape === 'rectangle' && node.label === node.key) return node.key;
  const [open, close] = BRACKETS[node.shape];
  // A text that begins or ends with a mark of the brackets is quoted so that it is not read as one.
  const label = flowLabel(node.label);
  return `${node.key}${open}${label}${close}`;
}
/** A link as a statement writes it: `-->`, `-.->|text|`, `<==>`. */
export function linkToken(edge: Pick<FlowEdge, 'label' | 'line' | 'dashed' | 'thick' | 'both'>): string {
  const head = edge.line ? '' : '>';
  const body = edge.dashed ? `-.-${head}` : edge.thick ? `==${head || '='}` : `--${head || '-'}`;
  return `${edge.both && !edge.line ? '<' : ''}${body}${edge.label ? `|${flowLabel(edge.label)}|` : ''}`;
}
export const subgraphLine = (group: Pick<FlowGroup, 'key' | 'label'>): string => (group.label === group.key ? `subgraph ${group.key}` : `subgraph ${group.key} [${flowLabel(group.label)}]`);

/** What stands in what: each box's and frame's frame (none: at the top). */
export function parentsOf(flow: FlowModel): Map<string, string> {
  const out = new Map<string, string>();
  for (const g of flow.groups) for (const m of g.members) if (!out.has(m)) out.set(m, g.key);
  return out;
}

/** The contents as a flowchart text: the boxes (in their frames), then the lines. */
export function writeFlow(flow: FlowModel): string {
  const parents = parentsOf(flow);
  const groups = new Map(flow.groups.map((g) => [g.key, g]));
  const nodes = new Map(flow.nodes.map((n) => [n.key, n]));
  const out = [`flowchart ${flow.direction}`];
  const put = (key: string, indent: string, seen: Set<string>): void => {
    const g = groups.get(key), n = nodes.get(key);
    if (g && !seen.has(key)) {
      seen.add(key);
      out.push(`${indent}${subgraphLine(g)}`);
      for (const m of g.members) put(m, `${indent}  `, seen);
      out.push(`${indent}end`);
    } else if (n) out.push(`${indent}${nodeToken(n)}`);
  };
  const seen = new Set<string>();
  for (const n of flow.nodes) if (!parents.has(n.key)) put(n.key, '  ', seen);
  for (const g of flow.groups) if (!parents.has(g.key)) put(g.key, '  ', seen);
  for (const e of flow.edges) out.push(`  ${e.from} ${linkToken(e)} ${e.to}`);
  return `${out.join('\n')}\n`;
}

// ---- The difference of two ----

export interface NodeChange { key: string; label?: string; shape?: FlowShape; fill?: string; stroke?: string }
export interface GroupChange { key: string; label?: string; members?: string[] }
export interface FlowDiff {
  direction?: FlowDirection;
  addedNodes: FlowNode[]; removedNodes: string[]; changedNodes: NodeChange[];
  /** Lines: where two boxes have as many as before they are compared one by one; else all the old go and all the new come. */
  addedEdges: FlowEdge[]; removedEdges: FlowEdge[]; changedEdges: FlowEdge[];
  addedGroups: FlowGroup[]; removedGroups: string[]; changedGroups: GroupChange[];
}
export const emptyDiff = (): FlowDiff => ({ addedNodes: [], removedNodes: [], changedNodes: [], addedEdges: [], removedEdges: [], changedEdges: [], addedGroups: [], removedGroups: [], changedGroups: [] });
export const isEmptyDiff = (d: FlowDiff): boolean => d.direction === undefined && !d.addedNodes.length && !d.removedNodes.length && !d.changedNodes.length && !d.addedEdges.length && !d.removedEdges.length && !d.changedEdges.length && !d.addedGroups.length && !d.removedGroups.length && !d.changedGroups.length;

const sameSet = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x) => b.includes(x));
const sameEdge = (a: FlowEdge, b: FlowEdge): boolean => a.label === b.label && a.line === b.line && a.dashed === b.dashed && a.thick === b.thick && a.both === b.both;

/** What turns `a` into `b`. With `looks`, a box's colours count too (a text's style lines). */
export function diffFlow(a: FlowModel, b: FlowModel, looks = false): FlowDiff {
  const d = emptyDiff();
  if (a.direction !== b.direction) d.direction = b.direction;
  const an = new Map(a.nodes.map((n) => [n.key, n])), bn = new Map(b.nodes.map((n) => [n.key, n]));
  for (const n of b.nodes) {
    const was = an.get(n.key);
    if (!was) { d.addedNodes.push(n); continue; }
    const change: NodeChange = { key: n.key };
    if (was.label !== n.label) change.label = n.label;
    if (was.shape !== n.shape) change.shape = n.shape;
    if (looks && n.fill !== undefined && was.fill !== n.fill) change.fill = n.fill;
    if (looks && n.stroke !== undefined && was.stroke !== n.stroke) change.stroke = n.stroke;
    if (Object.keys(change).length > 1) d.changedNodes.push(change);
  }
  for (const n of a.nodes) if (!bn.has(n.key)) d.removedNodes.push(n.key);

  const pairs = (m: FlowModel): Map<string, FlowEdge[]> => {
    const out = new Map<string, FlowEdge[]>();
    for (const e of m.edges) { const k = `${e.from}>${e.to}`; out.set(k, [...(out.get(k) ?? []), e]); }
    return out;
  };
  const ap = pairs(a), bp = pairs(b);
  for (const [pair, now] of bp) {
    const was = ap.get(pair) ?? [];
    if (was.length === now.length) { for (const [i, e] of now.entries()) if (!sameEdge(was[i], e)) d.changedEdges.push(e); continue; }
    // More or fewer than before: the ones that stayed are found in their order; when that tells all, only the rest goes or comes.
    const short = was.length < now.length ? was : now, long = was.length < now.length ? now : was;
    const extra: FlowEdge[] = [];
    let at = 0;
    for (const e of long) { if (at < short.length && sameEdge(short[at], e)) at++; else extra.push(e); }
    if (at === short.length) {
      if (long === was) d.removedEdges.push(...extra.reverse());
      else d.addedEdges.push(...extra);
      continue;
    }
    d.removedEdges.push(...[...was].reverse());
    d.addedEdges.push(...now);
  }
  for (const [pair, was] of ap) if (!bp.has(pair)) d.removedEdges.push(...[...was].reverse());

  const ag = new Map(a.groups.map((g) => [g.key, g])), bg = new Map(b.groups.map((g) => [g.key, g]));
  for (const g of b.groups) {
    const was = ag.get(g.key);
    if (!was) { d.addedGroups.push(g); continue; }
    const change: GroupChange = { key: g.key };
    if (was.label !== g.label) change.label = g.label;
    if (!sameSet(was.members, g.members)) change.members = [...g.members];
    if (Object.keys(change).length > 1) d.changedGroups.push(change);
  }
  for (const g of a.groups) if (!bg.has(g.key)) d.removedGroups.push(g.key);
  return d;
}

/** `flow` with a difference laid on it. What the difference changes that is not there is passed over; what it adds that is there stays as it is. */
export function applyDiff(flow: FlowModel, d: FlowDiff): FlowModel {
  const gone = new Set(d.removedNodes), goneGroups = new Set(d.removedGroups);
  let nodes = flow.nodes.filter((n) => !gone.has(n.key)).map((n) => {
    const c = d.changedNodes.find((x) => x.key === n.key);
    return c ? { ...n, ...(c.label === undefined ? {} : { label: c.label }), ...(c.shape === undefined ? {} : { shape: n.shape === 'rounded' && c.shape === 'rectangle' ? n.shape : c.shape }) } : n;
  });
  let groups = flow.groups.filter((g) => !goneGroups.has(g.key)).map((g) => {
    const c = d.changedGroups.find((x) => x.key === g.key);
    return c ? { ...g, ...(c.label === undefined ? {} : { label: c.label }), ...(c.members === undefined ? {} : { members: [...c.members] }) } : g;
  });
  // A box that is now a frame (or a frame now a box) is the new one.
  const addedKeys = new Set([...d.addedNodes.map((n) => n.key), ...d.addedGroups.map((g) => g.key)]);
  nodes = nodes.filter((n) => !d.addedGroups.some((g) => g.key === n.key));
  groups = groups.filter((g) => !d.addedNodes.some((n) => n.key === g.key));
  for (const n of d.addedNodes) if (!nodes.some((x) => x.key === n.key)) nodes.push(n);
  for (const g of d.addedGroups) if (!groups.some((x) => x.key === g.key)) groups.push({ ...g, members: [...g.members] });
  const there = new Set([...nodes.map((n) => n.key), ...groups.map((g) => g.key)]);
  // A frame holds only what is there, each thing once (in the frame that was changed or added last); a frame left with nothing is a box.
  const claimed = new Map<string, string>();
  for (const g of groups) if (addedKeys.has(g.key) || d.changedGroups.some((c) => c.key === g.key && c.members)) for (const m of g.members) claimed.set(m, g.key);
  groups = groups.map((g) => ({ ...g, members: g.members.filter((m) => there.has(m) && m !== g.key && (claimed.get(m) ?? g.key) === g.key) }));
  for (const g of groups.filter((x) => !x.members.length)) if (!nodes.some((n) => n.key === g.key)) nodes.push({ key: g.key, label: g.label, shape: 'rectangle' });
  groups = groups.filter((g) => g.members.length);

  const same = (x: FlowEdge, y: FlowEdge): boolean => x.from === y.from && x.to === y.to && x.n === y.n;
  let edges = flow.edges.filter((e) => !d.removedEdges.some((r) => same(r, e))).map((e) => d.changedEdges.find((c) => same(c, e)) ?? e);
  for (const e of d.addedEdges) if (!edges.some((x) => same(x, e))) edges.push(e);
  const names = new Set([...nodes.map((n) => n.key), ...groups.map((g) => g.key)]);
  edges = edges.filter((e) => names.has(e.from) && names.has(e.to));
  // The lines between two boxes are counted from 1 again.
  const count = new Map<string, number>();
  edges = edges.map((e) => { const k = `${e.from}>${e.to}`, n = (count.get(k) ?? 0) + 1; count.set(k, n); return e.n === n ? e : { ...e, n }; });
  return { direction: d.direction ?? flow.direction, nodes, edges, groups };
}

/** Two contents that say the same (the order of things, and the colours, apart). */
export function sameFlow(a: FlowModel, b: FlowModel): boolean {
  return isEmptyDiff(diffFlow(a, b)) && isEmptyDiff(diffFlow(b, a));
}

/** `flow` with a box or frame called by another name everywhere. */
export function renamed(flow: FlowModel, from: string, to: string): FlowModel {
  const r = (k: string): string => (k === from ? to : k);
  return {
    direction: flow.direction,
    nodes: flow.nodes.map((n) => (n.key === from ? { ...n, key: to, label: n.label === from ? to : n.label } : n)),
    edges: flow.edges.map((e) => (e.from === from || e.to === from ? { ...e, from: r(e.from), to: r(e.to) } : e)),
    groups: flow.groups.map((g) => ({ ...g, key: r(g.key), label: g.key === from && g.label === from ? to : g.label, members: g.members.map(r) })),
  };
}
