// Auto layout: boxes placed in ranks from the lines that connect them, worked out by Dagre (the only file that
// uses it). A frame holding other boxes is laid out innermost first — its insides as a graph of their own, the
// frame fitted round them — and then stands as one box outside. Only places change: sizes, angles and styles
// stay, but for a frame fitted round its insides. Pure, no DOM; the same input gives the same result.
// See docs/superpowers/specs/2026-12-14-auto-layout-design.md.
import { CLOUD_ROOM, cloudAround, cloudRoomOf, withOutline } from './curveShape.ts';
import { Graph, layout } from '@dagrejs/dagre';
import { endPoints, isLinear, throughPoints, turnedSide, updateBoundArrows } from './bindings.ts';
import { LINE_HEIGHT } from './elements.ts';
import type { MeasureFn } from './elements.ts';
import { DEFAULT_FONT } from './fonts.ts';
import { fitToBox, move } from './hit.ts';
import { DEFAULT_LABEL_SIZE, DEFAULT_LINE_LABEL_SIZE, LABEL_PADDING, canHoldLabels, paddingOf } from './labels.ts';
import type { LayoutTarget } from './layout.ts';
import { centerOf, normalizeAngle, outerBounds } from './rotate.ts';
import { SIDES, unshaped } from './route.ts';
import { boxShapeOf } from './shapes.ts';
import type { Binding, Box, DrawElement, FlowDirection, LinearElement, Point, Side } from './types.ts';

/** The way the ranks run: top to bottom, left to right, bottom to top, right to left. */
export type LayoutDirection = FlowDirection;
export const LAYOUT_DIRECTIONS: readonly LayoutDirection[] = ['TB', 'LR', 'BT', 'RL'];
/** Room between boxes of one rank, and between ranks, when none is given (px). */
export const DEFAULT_NODESEP = 40, DEFAULT_RANKSEP = 60;
/** At most this many boxes and relations in one layout (500 boxes take about half a second). */
export const MAX_LAYOUT_BOXES = 500, MAX_LAYOUT_EDGES = 2000;
/** Room between a frame and what it holds. */
export const FRAME_PADDING = 24;

/** One box to place: the elements that move with it, its box, and (a frame) the frame's id and children. */
export interface LayoutNode {
  ids: string[];
  box: Box;
  frame?: string;
  children?: LayoutNode[];
}

export interface AutoLayoutOptions {
  direction: LayoutDirection;
  nodesep: number;
  ranksep: number;
  /** The top-left of everything laid out; null: where it was. */
  origin: Point | null;
  /** Lines leave and enter by the sides the flow gives them, or keep their sides and places. */
  sides: 'flow' | 'keep';
}

/** Relations as pairs of element ids; null: read from the lines connected at both ends. */
export type LayoutEdges = readonly (readonly [string, string])[] | null;

/** A move smaller than this is none (sums of halves and thirds leave such crumbs). */
const SAME = 1e-9;

/** One relation between two boxes of the same level: its name (a line's id) and the line it was read from. */
interface Relation {
  a: LayoutNode;
  b: LayoutNode;
  name: string;
  line?: LinearElement;
}

/**
 * One level laid out: each box's top-left (whole numbers, from 0, 0) with its size and what is inside a frame,
 * and the way round the boxes for each straight line that runs over several ranks (by the line's id).
 */
interface Level {
  items: { node: LayoutNode; at: Point; width: number; height: number; inner: Level | null }[];
  ways: Map<string, Point[]>;
  width: number;
  height: number;
}

/**
 * The elements with `roots` laid out, or why not (too many boxes or relations, an edge naming something not
 * laid out, Dagre failed). Unchanged elements are the same objects.
 */
export function autoLayout(elements: readonly DrawElement[], roots: readonly LayoutNode[], edges: LayoutEdges, opts: AutoLayoutOptions, measure: MeasureFn): DrawElement[] | string {
  if (!roots.length) return [...elements];
  // Each element's way down the tree: the boxes it is in, outermost first.
  const pathOf = new Map<string, LayoutNode[]>();
  let count = 0;
  const walk = (list: readonly LayoutNode[], path: LayoutNode[]): void => {
    for (const node of list) {
      count++;
      const here = [...path, node];
      for (const id of node.ids) pathOf.set(id, here);
      if (isFrame(node)) walk(node.children, here);
    }
  };
  walk(roots, []);
  if (count > MAX_LAYOUT_BOXES) return `at most ${MAX_LAYOUT_BOXES} things can be laid out at once`;

  // The relations, each at the level where its two ends are in different boxes side by side.
  const relations = new Map<LayoutNode | null, Relation[]>();
  let relationCount = 0;
  /** The two boxes side by side that hold the two elements, and the frame they are in (null: none); null when they are in one box, or one is a frame round the other. */
  const between = (from: string, to: string): { parent: LayoutNode | null; a: LayoutNode; b: LayoutNode } | null | undefined => {
    const pa = pathOf.get(from), pb = pathOf.get(to);
    if (!pa || !pb) return undefined;
    let i = 0;
    while (i < pa.length && i < pb.length && pa[i] === pb[i]) i++;
    return i >= pa.length || i >= pb.length ? null : { parent: i ? pa[i - 1] : null, a: pa[i], b: pb[i] };
  };
  const relate = (from: string, to: string, name: string, line?: LinearElement): boolean => {
    const found = between(from, to);
    if (!found) return found === null;
    const list = relations.get(found.parent);
    const relation = { a: found.a, b: found.b, name, line };
    if (list) list.push(relation); else relations.set(found.parent, [relation]);
    relationCount++;
    return true;
  };
  // The lines between boxes laid out: their sides and ways are set whatever gives the relations.
  const joining = new Set<string>();
  for (const el of elements) {
    if (!isLinear(el) || !el.startBinding || !el.endBinding || !between(el.startBinding.elementId, el.endBinding.elementId)) continue;
    joining.add(el.id);
    if (!edges) relate(el.startBinding.elementId, el.endBinding.elementId, el.id, el);
  }
  if (edges) {
    for (let i = 0; i < edges.length; i++) {
      const [from, to] = edges[i];
      if (!relate(from, to, `edge ${i}`)) return `edges[${i}]: ${pathOf.has(from) ? to : from} is not among the things laid out`;
    }
  }
  if (relationCount > MAX_LAYOUT_EDGES) return `at most ${MAX_LAYOUT_EDGES} relations can be laid out at once`;

  const byId = new Map(elements.map((el) => [el.id, el]));
  /** The room a frame's top label takes, as whole px (so what it holds stays on whole px). */
  const titleOf = (node: LayoutNode): { exact: number; whole: number } => {
    const el = node.frame === undefined ? undefined : byId.get(node.frame);
    const exact = el ? frameTitleRoom(el) : 0;
    return { exact, whole: Math.ceil(exact) };
  };

  /** The room between a frame and what it holds: a cloud's is wider (its bumps are part of it). */
  const padOf = (node: LayoutNode): number => (node.frame !== undefined && byId.get(node.frame)?.type === 'freeshape' ? CLOUD_ROOM : FRAME_PADDING);

  /** One level's boxes placed by Dagre; frames among them are laid out inside first. */
  const levelOf = (nodes: readonly LayoutNode[], parent: LayoutNode | null): Level => {
    const g = new Graph({ multigraph: true });
    g.setGraph({ rankdir: opts.direction, nodesep: opts.nodesep, ranksep: opts.ranksep });
    const sized = nodes.map((node) => {
      if (!isFrame(node)) return { node, width: node.box.width, height: node.box.height, inner: null };
      const inner = levelOf(node.children, node);
      return { node, width: inner.width + 2 * padOf(node), height: inner.height + 2 * padOf(node) + titleOf(node).whole, inner };
    });
    const key = new Map(nodes.map((node, i) => [node, String(i)]));
    sized.forEach((s, i) => g.setNode(String(i), { width: s.width, height: s.height }));
    const here = relations.get(parent) ?? [];
    for (const r of here) {
      const a = key.get(r.a), b = key.get(r.b);
      // A line's label takes room between the ranks.
      if (a !== undefined && b !== undefined) g.setEdge(a, b, r.line?.label ? { ...labelSize(r.line, measure), labelpos: 'c' } : {}, r.name);
    }
    layout(g);
    const lefts = sized.map((s, i) => (g.node(String(i)).x ?? 0) - s.width / 2), tops = sized.map((s, i) => (g.node(String(i)).y ?? 0) - s.height / 2);
    // A straight line over several ranks is led the way Dagre keeps free for it: its points but the two ends.
    const led = new Map<string, Point[]>();
    for (const r of here) {
      const a = key.get(r.a), b = key.get(r.b);
      if (r.line?.route !== 'straight' || a === undefined || b === undefined) continue;
      // Dagre's own types do not reach here (its declarations import without file endings), so the points are typed by hand.
      const points: readonly { x: number; y: number }[] = g.edge(a, b, r.name).points ?? [];
      if (points.length > 3) led.set(r.name, points.slice(1, -1).map((p): Point => [p.x, p.y]));
    }
    // Inside a frame the ways count as what the frame holds; outermost, the boxes alone say where the whole is.
    const all = parent ? [...led.values()].flat() : [];
    const minX = Math.min(...lefts, ...all.map((p) => p[0])), minY = Math.min(...tops, ...all.map((p) => p[1]));
    const items = sized.map((s, i) => ({ ...s, at: [Math.round(lefts[i] - minX), Math.round(tops[i] - minY)] satisfies Point }));
    const ways = new Map([...led].map(([name, pts]) => [name, straightened(pts.map((p): Point => [Math.round(p[0] - minX), Math.round(p[1] - minY)]))]));
    const reach = parent ? [...ways.values()].flat() : [];
    return {
      items, ways,
      width: Math.max(...items.map((it) => it.at[0] + it.width), ...reach.map((p) => p[0])),
      height: Math.max(...items.map((it) => it.at[1] + it.height), ...reach.map((p) => p[1])),
    };
  };

  let top: Level;
  try {
    top = levelOf(roots, null);
  } catch {
    return 'could not lay these out';
  }

  // Where each element goes: how far it moves, and a frame's new box.
  const moves = new Map<string, Point>();
  const frames = new Map<string, Box>();
  const ways = new Map<string, Point[]>();
  /** Level by level, outermost first: the boxes that are not frames laid out inside, where they were put. */
  const spots: { node: LayoutNode; x: number; y: number; width: number; height: number }[][] = [];
  const place = (level: Level, origin: Point): void => {
    for (const [name, pts] of level.ways) ways.set(name, pts.map((p): Point => [origin[0] + p[0], origin[1] + p[1]]));
    const here: (typeof spots)[number] = [];
    spots.push(here);
    for (const { node, at, width, height, inner } of level.items) {
      const x = origin[0] + at[0], y = origin[1] + at[1];
      const frame = node.frame === undefined ? undefined : byId.get(node.frame);
      if (!inner || !frame) {
        for (const id of node.ids) moves.set(id, [x - node.box.x, y - node.box.y]);
        here.push({ node, x, y, width, height });
        continue;
      }
      const title = titleOf(node), spare = title.whole - title.exact;
      frames.set(frame.id, { x, y: y + spare, width, height: height - spare });
      // What rides with the frame without being laid out inside it moves as the frame does.
      // (A cloud's x, y are its first point's: where it stands is its box.)
      const [fx, fy] = frame.type === 'freeshape' ? [node.box.x, node.box.y] : [frame.x, frame.y];
      for (const id of node.ids) if (id !== frame.id) moves.set(id, [x - fx, y + spare - fy]);
      place(inner, [x + padOf(node), y + padOf(node) + title.whole]);
    }
  };
  // A frame's box as a level has it: its top a whole px above what it holds (see titleOf).
  const startOf = (node: LayoutNode): Point => {
    if (!isFrame(node)) return [node.box.x, node.box.y];
    const title = titleOf(node);
    // A cloud's own box ends where its bumps end, a little inside the room kept for it: its room is told from what it holds.
    if (padOf(node) === CLOUD_ROOM) return [Math.min(...node.children.map((c) => startOf(c)[0])) - CLOUD_ROOM, Math.min(...node.children.map((c) => startOf(c)[1])) - CLOUD_ROOM - title.whole];
    return [node.box.x, node.box.y - (title.whole - title.exact)];
  };
  place(top, opts.origin ?? [Math.min(...roots.map((n) => startOf(n)[0])), Math.min(...roots.map((n) => startOf(n)[1]))]);
  const upright = opts.direction === 'TB' || opts.direction === 'BT';

  // Dagre sees a frame as one box, so boxes joined to different things inside it (or, inside it, to different
  // things outside) come in any order and their lines cross. Such boxes of one rank, when they are the same
  // size across the flow, change places among themselves into the order of what they are joined to.
  const joined = new Map<LayoutNode, { to: string[]; unseen: boolean }>();
  for (const el of elements) {
    if (!isLinear(el) || !joining.has(el.id) || !el.startBinding || !el.endBinding) continue;
    const ends = [el.startBinding.elementId, el.endBinding.elementId];
    const leaves = ends.map((id) => pathOf.get(id)?.at(-1)), found = between(ends[0], ends[1]);
    const unseen = !found || found.a !== leaves[0] || found.b !== leaves[1];
    leaves.forEach((leaf, i) => {
      if (!leaf) return;
      const known = joined.get(leaf) ?? { to: [], unseen: false };
      joined.set(leaf, { to: [...known.to, ends[1 - i]], unseen: known.unseen || unseen });
    });
  }
  /** Where an element's middle is across the flow, once placed. */
  const middleOf = (id: string): number => {
    const frame = frames.get(id), el = byId.get(id);
    if (frame) return upright ? frame.x + frame.width / 2 : frame.y + frame.height / 2;
    if (!el) return 0;
    return centerOf(el)[upright ? 0 : 1] + (moves.get(id)?.[upright ? 0 : 1] ?? 0);
  };
  for (const level of spots) {
    const ranks = new Map<number, typeof level>();
    for (const spot of level) {
      if (!joined.get(spot.node)?.unseen) continue;
      const rank = Math.round(upright ? spot.y + spot.height / 2 : spot.x + spot.width / 2);
      ranks.set(rank, [...(ranks.get(rank) ?? []), spot]);
    }
    for (const rank of ranks.values()) {
      const size = (spot: (typeof level)[number]): number => (upright ? spot.width : spot.height);
      const at = (spot: (typeof level)[number]): number => (upright ? spot.x : spot.y);
      if (rank.length < 2 || rank.some((spot) => Math.abs(size(spot) - size(rank[0])) >= SAME)) continue;
      const toward = new Map(rank.map((spot) => {
        const to = joined.get(spot.node)?.to ?? [];
        return [spot, to.reduce((sum, id) => sum + middleOf(id), 0) / (to.length || 1)];
      }));
      const places = rank.map(at).sort((p, q) => p - q);
      const order = [...rank].sort((p, q) => at(p) - at(q)).sort((p, q) => (toward.get(p) ?? 0) - (toward.get(q) ?? 0));
      order.forEach((spot, i) => {
        const by = places[i] - at(spot);
        if (Math.abs(by) < SAME) return;
        for (const id of spot.node.ids) {
          const d = moves.get(id) ?? [0, 0];
          moves.set(id, upright ? [d[0] + by, d[1]] : [d[0], d[1] + by]);
        }
        if (upright) spot.x += by; else spot.y += by;
      });
    }
  }

  const placed = elements.map((el) => {
    const box = frames.get(el.id);
    if (box && el.type === 'freeshape') {
      // An outline a person shaped keeps its shape: it is made to fill the room kept for it.
      if (!cloudRoomOf(el)) return fitToBox(el, outerBounds(el), box);
      // A cloud as it was made: drawn anew round the room it was given (its bumps reach into the room kept for them).
      const cloud = withOutline(el, cloudAround({ x: box.x + CLOUD_ROOM, y: box.y + CLOUD_ROOM, width: box.width - 2 * CLOUD_ROOM, height: box.height - 2 * CLOUD_ROOM }));
      return cloud.x === el.x && cloud.y === el.y && JSON.stringify([cloud.points, cloud.handles]) === JSON.stringify([el.points, el.handles]) ? el : cloud;
    }
    if (box) {
      const same = Math.abs(box.x - el.x) < SAME && Math.abs(box.y - el.y) < SAME && Math.abs(box.width - el.width) < SAME && Math.abs(box.height - el.height) < SAME;
      return same ? el : { ...el, ...box };
    }
    const d = moves.get(el.id);
    return d && (Math.abs(d[0]) >= SAME || Math.abs(d[1]) >= SAME) ? move(el, d[0], d[1]) : el;
  });

  // The lines between the boxes: old turns dropped, the way round boxes put in, sides as the flow goes.
  const now = new Map(placed.map((el) => [el.id, el]));
  const lined = placed.map((el) => {
    if (!isLinear(el) || !joining.has(el.id)) return el;
    const from = el.startBinding ? now.get(el.startBinding.elementId) : undefined, to = el.endBinding ? now.get(el.endBinding.elementId) : undefined;
    if (!from || !to || !el.startBinding || !el.endBinding) return el;
    // A curve shaped by hand is worked out from its ends again: its old shape says nothing once the boxes moved.
    let line = unshaped(el);
    if (line.route === 'straight') {
      const way = ways.get(line.id);
      // The ends are put on their shapes below; until then they stand at the shapes' middles.
      if (way?.length) line = throughPoints(line, [centerOf(from), ...way, centerOf(to)]);
      else if (line.points.length > 2) line = throughPoints(line, endPoints(line));
    }
    if (opts.sides === 'flow') {
      const [a, b] = [centerOf(from), centerOf(to)];
      const along = upright ? b[1] - a[1] : b[0] - a[0], across = upright ? b[0] - a[0] : b[1] - a[1];
      // Ahead along the flow: out of the side facing on, into the side facing back. Level with each other: the sides that face.
      const level = Math.abs(along) < 1;
      const ahead = (level ? across : along) >= 0;
      const lengthways = upright !== level;
      const out: Side = lengthways ? (ahead ? 'bottom' : 'top') : (ahead ? 'right' : 'left');
      const into: Side = lengthways ? (ahead ? 'top' : 'bottom') : (ahead ? 'left' : 'right');
      line = { ...line, startBinding: onSide(line.startBinding ?? el.startBinding, from, out), endBinding: onSide(line.endBinding ?? el.endBinding, to, into) };
    }
    return line;
  });
  // Ends on their shapes; a line that comes out as it was is the same object again.
  return updateBoundArrows(lined).map((el, i) => (el !== elements[i] && isLinear(el) && sameData(el, elements[i]) ? elements[i] : el));
}

/** The connection put on the side of `shape` that faces `screen` as it is drawn (a turned shape's own side), its place dropped. */
function onSide(binding: Binding, shape: DrawElement, screen: Side): Binding {
  // An end on a connection point stays on it: where a part's pin is does not follow the flow.
  if (binding.port !== undefined || binding.anchor !== undefined) return binding;
  const side = SIDES.find((s) => turnedSide(s, shape.angle) === screen) ?? screen;
  // An end on a table's row stays on its row: it takes the left or right side the flow says, and no other.
  if (binding.row !== undefined) return side === binding.side || (side !== 'left' && side !== 'right') ? binding : { ...binding, side };
  return binding.side === side && binding.at === undefined ? binding : { elementId: binding.elementId, side };
}

/** The room a line's label takes: its widest line and its lines' height. */
function labelSize(line: LinearElement, measure: MeasureFn): { width: number; height: number } {
  const size = line.labelSize ?? DEFAULT_LINE_LABEL_SIZE, font = line.labelFont ?? DEFAULT_FONT;
  const rows = (line.label ?? '').split('\n');
  return { width: Math.max(...rows.map((row) => measure(row, size, font))), height: rows.length * size * LINE_HEIGHT };
}

/** The points with each repeat and each point in line with both its neighbours left out. */
function straightened(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
  }
  for (let i = out.length - 2; i >= 1; i--) {
    const [a, b, c] = [out[i - 1], out[i], out[i + 1]];
    if ((b[0] - a[0]) * (c[1] - b[1]) === (b[1] - a[1]) * (c[0] - b[0])) out.splice(i, 1);
  }
  return out;
}

/** Equal as data, whatever the order of an object's keys. */
function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => sameData(v, b[i]));
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) || Array.isArray(b)) return false;
  const ea = Object.entries(a).filter(([, v]) => v !== undefined), eb = new Map(Object.entries(b).filter(([, v]) => v !== undefined));
  return ea.length === eb.size && ea.every(([k, v]) => eb.has(k) && sameData(v, eb.get(k)));
}

/** A freeshape whose outline is a curve (a cloud drawn round things): a frame too, put round what it holds as a cloud. */
export const isCloud = (el: DrawElement): boolean => el.type === 'freeshape' && el.form === 'curve' && !!el.handles;

/** A frame to lay out inside: it names its frame element and has children. */
function isFrame(node: LayoutNode): node is LayoutNode & { frame: string; children: LayoutNode[] } {
  return node.frame !== undefined && !!node.children?.length;
}

/**
 * The height a frame's top label takes above what it holds: one line of the smaller side text and its padding
 * when a label sits on its top (top, topLeft, topRight), else 0. `labelSize` is the middle text's size.
 */
export function titleRoom(labelPositions: readonly string[], labelSize: number | undefined, padding = LABEL_PADDING): number {
  if (!labelPositions.some((k) => k.startsWith('top'))) return 0;
  return (labelSize !== undefined && labelSize > 0 ? labelSize : DEFAULT_LABEL_SIZE) * 0.7 * LINE_HEIGHT + padding;
}

/** The height a frame's top label takes above what it holds (0 without one). */
export function frameTitleRoom(el: DrawElement): number {
  return canHoldLabels(el) ? titleRoom(Object.keys(el.labels ?? {}), el.labelSize, paddingOf(el)) : 0;
}

const holds = (a: Box, b: Box): boolean => a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height;
const area = (b: Box): number => b.width * b.height;

/** Which things each frame holds, by the frame's id (frames made with `contains`, or named by the caller). */
export type DeclaredFrames = ReadonlyMap<string, ReadonlySet<string>>;

/**
 * The boxes to lay out as a tree: a frame has `frame` (its id) and `children` (the targets it holds directly).
 * A frame is one unturned rectangle or ellipse that is a target itself.
 * - With `declared`, the frames are those it names and each holds the targets it lists (one listed by several
 *   frames goes to the smallest); nothing is read from where things stand, so things made on top of each other
 *   and not yet laid out are told apart. A frame inside itself is refused (a text is returned).
 * - Without it (null), a frame is a target whose box holds another target's box whole, each held target going to
 *   the smallest frame that holds it: for a drawing whose things already stand where they belong.
 * Elements not in any target that lie whole inside a target's box (lines connected to a shape apart: they
 * follow their shapes) join the smallest such target's `ids` and move with it.
 */
export function layoutTree(elements: readonly DrawElement[], targets: readonly LayoutTarget[], declared: DeclaredFrames | null = null): LayoutNode[] | string {
  const byId = new Map(elements.map((el) => [el.id, el]));
  const canFrame = targets.map((t) => {
    const el = t.ids.length === 1 ? byId.get(t.ids[0]) : undefined;
    // Not a rectangle drawn as another shape (a cylinder, a cloud…): those are boxes, never frames.
    return !!el && (((el.type === 'rectangle' || el.type === 'ellipse') && !boxShapeOf(el)) || isCloud(el)) && !normalizeAngle(el.angle);
  });
  /** The smallest of the targets `can` allows, or -1. */
  const smallest = (can: (i: number) => boolean): number => {
    let best = -1;
    targets.forEach((t, i) => {
      if (can(i) && (best < 0 || area(t.box) < area(targets[best].box))) best = i;
    });
    return best;
  };
  /** The smallest target `can` allows whose box holds `box` whole (and is not the same box), or -1. */
  const holderOf = (box: Box, can: (i: number) => boolean): number => smallest((i) => can(i) && holds(targets[i].box, box) && !holds(box, targets[i].box));
  const members = targets.map((t, i) => (canFrame[i] ? declared?.get(t.ids[0]) : undefined));
  const parents = targets.map((t, i) => (declared
    ? smallest((j) => j !== i && !!members[j] && t.ids.some((id) => members[j]?.has(id)))
    : holderOf(t.box, (j) => j !== i && canFrame[j])));
  // Declared frames may name each other in a ring: following the parents from any target must come to an end.
  for (let i = 0; i < targets.length; i++) {
    for (let at = parents[i], steps = 0; at >= 0; at = parents[at]) if (++steps > targets.length) return 'frames: a frame cannot be inside itself';
  }
  const nodes = targets.map((t): LayoutNode => ({ ids: [...t.ids], box: t.box }));
  const roots: LayoutNode[] = [];
  targets.forEach((t, i) => {
    const parent = parents[i];
    if (parent < 0) {
      roots.push(nodes[i]);
      return;
    }
    nodes[parent].frame = targets[parent].ids[0];
    (nodes[parent].children ??= []).push(nodes[i]);
  });
  const named = new Set(targets.flatMap((t) => t.ids));
  for (const el of elements) {
    if (named.has(el.id) || (isLinear(el) && (el.startBinding || el.endBinding))) continue;
    const holder = holderOf(outerBounds(el), () => true);
    if (holder >= 0) nodes[holder].ids.push(el.id);
  }
  return roots;
}
