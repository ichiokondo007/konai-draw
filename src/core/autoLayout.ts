// Auto layout: boxes placed in ranks from the lines that connect them, worked out by Dagre (the only file that
// uses it). A frame holding other boxes is laid out innermost first — its insides as a graph of their own, the
// frame fitted round them — and then stands as one box outside. Only places change: sizes, angles and styles
// stay, but for a frame fitted round its insides. Pure, no DOM; the same input gives the same result.
// See docs/superpowers/specs/2026-12-14-auto-layout-design.md.
import { Graph, layout } from '@dagrejs/dagre';
import { isLinear } from './bindings.ts';
import { LINE_HEIGHT } from './elements.ts';
import type { MeasureFn } from './elements.ts';
import { move } from './hit.ts';
import { DEFAULT_LABEL_SIZE, LABEL_PADDING, canHoldLabels } from './labels.ts';
import type { LayoutTarget } from './layout.ts';
import { normalizeAngle, outerBounds } from './rotate.ts';
import type { Box, DrawElement, LinearElement, Point } from './types.ts';

/** The way the ranks run: top to bottom, left to right, bottom to top, right to left. */
export type LayoutDirection = 'TB' | 'LR' | 'BT' | 'RL';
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

/** One level laid out: each box's top-left (whole numbers, from 0, 0) with its size, and what is inside a frame. */
interface Level {
  items: { node: LayoutNode; at: Point; width: number; height: number; inner: Level | null }[];
  width: number;
  height: number;
}

/**
 * The elements with `roots` laid out, or why not (too many boxes or relations, an edge naming something not
 * laid out, Dagre failed). Unchanged elements are the same objects.
 */
export function autoLayout(elements: readonly DrawElement[], roots: readonly LayoutNode[], edges: LayoutEdges, opts: AutoLayoutOptions, _measure: MeasureFn): DrawElement[] | string {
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
  const relate = (from: string, to: string, name: string, line?: LinearElement): boolean => {
    const pa = pathOf.get(from), pb = pathOf.get(to);
    if (!pa || !pb) return false;
    let i = 0;
    while (i < pa.length && i < pb.length && pa[i] === pb[i]) i++;
    // In the same box, or one end a frame and the other inside it: no relation between boxes.
    if (i >= pa.length || i >= pb.length) return true;
    const parent = i ? pa[i - 1] : null;
    const list = relations.get(parent);
    const relation = { a: pa[i], b: pb[i], name, line };
    if (list) list.push(relation); else relations.set(parent, [relation]);
    relationCount++;
    return true;
  };
  if (edges) {
    for (let i = 0; i < edges.length; i++) {
      const [from, to] = edges[i];
      if (!relate(from, to, `edge ${i}`)) return `edges[${i}]: ${pathOf.has(from) ? to : from} is not among the things laid out`;
    }
  } else {
    for (const el of elements) if (isLinear(el) && el.startBinding && el.endBinding) relate(el.startBinding.elementId, el.endBinding.elementId, el.id, el);
  }
  if (relationCount > MAX_LAYOUT_EDGES) return `at most ${MAX_LAYOUT_EDGES} relations can be laid out at once`;

  const byId = new Map(elements.map((el) => [el.id, el]));
  /** The room a frame's top label takes, as whole px (so what it holds stays on whole px). */
  const titleOf = (node: LayoutNode): { exact: number; whole: number } => {
    const el = node.frame === undefined ? undefined : byId.get(node.frame);
    const exact = el ? frameTitleRoom(el) : 0;
    return { exact, whole: Math.ceil(exact) };
  };

  /** One level's boxes placed by Dagre; frames among them are laid out inside first. */
  const levelOf = (nodes: readonly LayoutNode[], parent: LayoutNode | null): Level => {
    const g = new Graph({ multigraph: true });
    g.setGraph({ rankdir: opts.direction, nodesep: opts.nodesep, ranksep: opts.ranksep });
    const sized = nodes.map((node) => {
      if (!isFrame(node)) return { node, width: node.box.width, height: node.box.height, inner: null };
      const inner = levelOf(node.children, node);
      return { node, width: inner.width + 2 * FRAME_PADDING, height: inner.height + 2 * FRAME_PADDING + titleOf(node).whole, inner };
    });
    const key = new Map(nodes.map((node, i) => [node, String(i)]));
    sized.forEach((s, i) => g.setNode(String(i), { width: s.width, height: s.height }));
    for (const r of relations.get(parent) ?? []) {
      const a = key.get(r.a), b = key.get(r.b);
      if (a !== undefined && b !== undefined) g.setEdge(a, b, {}, r.name);
    }
    layout(g);
    const lefts = sized.map((s, i) => (g.node(String(i)).x ?? 0) - s.width / 2), tops = sized.map((s, i) => (g.node(String(i)).y ?? 0) - s.height / 2);
    const minX = Math.min(...lefts), minY = Math.min(...tops);
    const items = sized.map((s, i) => ({ ...s, at: [Math.round(lefts[i] - minX), Math.round(tops[i] - minY)] satisfies Point }));
    return { items, width: Math.max(...items.map((it) => it.at[0] + it.width)), height: Math.max(...items.map((it) => it.at[1] + it.height)) };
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
  const place = (level: Level, origin: Point): void => {
    for (const { node, at, width, height, inner } of level.items) {
      const x = origin[0] + at[0], y = origin[1] + at[1];
      const frame = node.frame === undefined ? undefined : byId.get(node.frame);
      if (!inner || !frame) {
        for (const id of node.ids) moves.set(id, [x - node.box.x, y - node.box.y]);
        continue;
      }
      const title = titleOf(node), spare = title.whole - title.exact;
      frames.set(frame.id, { x, y: y + spare, width, height: height - spare });
      // What rides with the frame without being laid out inside it moves as the frame does.
      for (const id of node.ids) if (id !== frame.id) moves.set(id, [x - frame.x, y + spare - frame.y]);
      place(inner, [x + FRAME_PADDING, y + FRAME_PADDING + title.whole]);
    }
  };
  // A frame's box as a level has it: its top a whole px above what it holds (see titleOf).
  const startOf = (node: LayoutNode): Point => (isFrame(node) ? [node.box.x, node.box.y - (titleOf(node).whole - titleOf(node).exact)] : [node.box.x, node.box.y]);
  place(top, opts.origin ?? [Math.min(...roots.map((n) => startOf(n)[0])), Math.min(...roots.map((n) => startOf(n)[1]))]);

  return elements.map((el) => {
    const box = frames.get(el.id);
    if (box) {
      const same = Math.abs(box.x - el.x) < SAME && Math.abs(box.y - el.y) < SAME && Math.abs(box.width - el.width) < SAME && Math.abs(box.height - el.height) < SAME;
      return same ? el : { ...el, ...box };
    }
    const d = moves.get(el.id);
    return d && (Math.abs(d[0]) >= SAME || Math.abs(d[1]) >= SAME) ? move(el, d[0], d[1]) : el;
  });
}

/** A frame to lay out inside: it names its frame element and has children. */
function isFrame(node: LayoutNode): node is LayoutNode & { frame: string; children: LayoutNode[] } {
  return node.frame !== undefined && !!node.children?.length;
}

/**
 * The height a frame's top label takes above what it holds: one line of the smaller side text and its padding
 * when a label sits on its top (top, topLeft, topRight), else 0. `labelSize` is the middle text's size.
 */
export function titleRoom(labelPositions: readonly string[], labelSize: number | undefined): number {
  if (!labelPositions.some((k) => k.startsWith('top'))) return 0;
  return (labelSize !== undefined && labelSize > 0 ? labelSize : DEFAULT_LABEL_SIZE) * 0.7 * LINE_HEIGHT + LABEL_PADDING;
}

/** The height a frame's top label takes above what it holds (0 without one). */
export function frameTitleRoom(el: DrawElement): number {
  return canHoldLabels(el) ? titleRoom(Object.keys(el.labels ?? {}), el.labelSize) : 0;
}

const holds = (a: Box, b: Box): boolean => a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height;
const area = (b: Box): number => b.width * b.height;

/**
 * The boxes to lay out as a tree. A target that is one unturned rectangle or ellipse whose box holds another
 * target's box whole is a frame (`frame` = its id, `children` = the targets it holds directly; each child's
 * parent is the smallest frame holding it). Elements not in any target that lie whole inside a target's box
 * (lines connected to a shape apart: they follow their shapes) join the smallest such target's `ids`.
 */
export function layoutTree(elements: readonly DrawElement[], targets: readonly LayoutTarget[]): LayoutNode[] {
  const byId = new Map(elements.map((el) => [el.id, el]));
  const canFrame = targets.map((t) => {
    const el = t.ids.length === 1 ? byId.get(t.ids[0]) : undefined;
    return !!el && (el.type === 'rectangle' || el.type === 'ellipse') && !normalizeAngle(el.angle);
  });
  /** The smallest of the targets `can` allows whose box holds `box` whole (and is not the same box), or -1. */
  const holderOf = (box: Box, can: (i: number) => boolean): number => {
    let best = -1;
    targets.forEach((t, i) => {
      if (!can(i) || !holds(t.box, box) || holds(box, t.box)) return;
      if (best < 0 || area(t.box) < area(targets[best].box)) best = i;
    });
    return best;
  };
  const nodes = targets.map((t): LayoutNode => ({ ids: [...t.ids], box: t.box }));
  const roots: LayoutNode[] = [];
  targets.forEach((t, i) => {
    const parent = holderOf(t.box, (j) => j !== i && canFrame[j]);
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
