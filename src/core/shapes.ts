// The box shapes: the three older ones (rectangle, ellipse, diamond — each an element type of its own) and the
// nine added since (cylinder, cloud, person, document, hexagon, parallelogram, trapezoid, pill, triangle), which
// are rectangles carrying a `shape`. Everything about a shape is here and nowhere else: its name, what a person
// reads, what it means in a diagram, what is drawn for it in a box, the outline lines connect to, and where its
// text goes. The drawing code, the connectors, the labels, the style panel's row and the agents' instructions
// all read this file, so a shape is added (or the screen that offers them rebuilt) without touching the others.
// Pure, no DOM. See docs/superpowers/specs/2026-12-15-more-shapes-design.md.
import type { Box, BoxShape, BraceDirection, DrawElement, Point, ShapeType } from './types.ts';

/** A box shape as an agent names it: an older shape's type, or a rectangle's `shape`. */
export type ShapeName = ShapeType | BoxShape;

/**
 * One entry per shape, in the order they are offered: its name, what a person reads, what it stands for in a
 * diagram (for agents: the shape says the role), and its size when none is given.
 */
export const SHAPE_CATALOG: readonly { name: ShapeName; label: string; meaning: string; size: readonly [number, number] }[] = [
  { name: 'rectangle', label: '四角', meaning: 'the default: a component, a step', size: [160, 80] },
  { name: 'ellipse', label: '楕円', meaning: 'a state, a soft node', size: [120, 80] },
  { name: 'diamond', label: 'ひし形', meaning: 'a decision', size: [140, 100] },
  { name: 'cylinder', label: '円柱', meaning: 'a database or store', size: [140, 100] },
  { name: 'cloud', label: '雲', meaning: 'the internet or an outside service', size: [180, 110] },
  { name: 'person', label: '人', meaning: 'a user or role; its label goes under the figure', size: [100, 130] },
  { name: 'document', label: '書類', meaning: 'a file or report', size: [150, 100] },
  { name: 'hexagon', label: '六角形', meaning: 'a preparation step', size: [170, 80] },
  { name: 'parallelogram', label: '平行四辺形', meaning: 'input or output', size: [170, 80] },
  { name: 'trapezoid', label: '台形', meaning: 'a manual step', size: [170, 80] },
  { name: 'pill', label: 'カプセル', meaning: 'start or end', size: [160, 64] },
  { name: 'triangle', label: '三角形', meaning: 'a merge, a warning', size: [140, 120] },
];

export const SHAPE_NAMES: readonly ShapeName[] = SHAPE_CATALOG.map((s) => s.name);
const OLDER: readonly ShapeName[] = ['rectangle', 'ellipse', 'diamond'];
export const BOX_SHAPES: readonly BoxShape[] = SHAPE_NAMES.filter((n): n is BoxShape => !OLDER.includes(n));
export const isBoxShape = (v: unknown): v is BoxShape => BOX_SHAPES.some((s) => s === v);
export const isShapeName = (v: unknown): v is ShapeName => SHAPE_NAMES.some((s) => s === v);

/** The shapes and what each stands for, as one text for agents. */
export const SHAPE_HELP = `shape: ${SHAPE_CATALOG.map((s) => `${s.name} (${s.meaning})`).join(', ')}.`;

/**
 * The box a shape's small picture is drawn in (with shapeParts), inside a 24 × 24 view: wherever shapes are
 * offered to pick from. Most lie as boxes usually do; a person stands taller than wide; a pill is long and low,
 * so its straight top and bottom show and it is not taken for an ellipse.
 */
export function shapeIconBox(shape: ShapeName): Box {
  if (shape === 'person') return { x: 6, y: 2, width: 12, height: 20 };
  if (shape === 'pill') return { x: 1.5, y: 8.5, width: 21, height: 7 };
  return { x: 3, y: 5, width: 18, height: 14 };
}

/** The shape an element is, as an agent names it; null for what is no box shape. */
export function shapeOf(el: DrawElement): ShapeName | null {
  if (el.type === 'rectangle') return el.shape ?? 'rectangle';
  return el.type === 'ellipse' || el.type === 'diamond' ? el.type : null;
}

/** The rectangle's shape when it has one: what the drawing code, connectors and labels ask before treating it as a plain box. */
export function boxShapeOf(el: DrawElement): BoxShape | null {
  return el.type === 'rectangle' && el.shape ? el.shape : null;
}

const n = (v: number): string => String(Math.round(v * 100) / 100);
/** A closed path through points. */
const polygon = (points: readonly Point[]): string => `${points.map(([x, y], i) => `${i ? 'L' : 'M'} ${n(x)} ${n(y)}`).join(' ')} Z`;

/** How far a hexagon's, parallelogram's or trapezoid's slanted sides lean in: a share of the width. */
const LEAN = 0.15;
/** A cylinder's lid: half its height, a share of the box's height, at most this many px. */
const lid = (b: Box): number => Math.min(b.height * 0.12, 24);
/** A pill's round ends: half its shorter side. */
const cap = (b: Box): number => Math.min(b.width, b.height) / 2;

/** The corners of the slanted shapes, clockwise from the top-left. */
function corners(shape: 'hexagon' | 'parallelogram' | 'trapezoid', { x, y, width: w, height: h }: Box): Point[] {
  const d = w * LEAN;
  if (shape === 'hexagon') return [[x + d, y], [x + w - d, y], [x + w, y + h / 2], [x + w - d, y + h], [x + d, y + h], [x, y + h / 2]];
  if (shape === 'parallelogram') return [[x + d, y], [x + w, y], [x + w - d, y + h], [x, y + h]];
  return [[x + d, y], [x + w - d, y], [x + w, y + h], [x, y + h]];
}

/** A triangle's corners, clockwise from its point, which faces `direction` (up when left out). */
function triangle({ x, y, width: w, height: h }: Box, direction: BraceDirection = 'up'): Point[] {
  if (direction === 'down') return [[x + w / 2, y + h], [x, y], [x + w, y]];
  if (direction === 'left') return [[x, y + h / 2], [x + w, y], [x + w, y + h]];
  if (direction === 'right') return [[x + w, y + h / 2], [x, y + h], [x, y]];
  return [[x + w / 2, y], [x + w, y + h], [x, y + h]];
}

/** Where an element's point faces when it is a triangle that says so. */
export const directionOf = (el: DrawElement): BraceDirection | undefined => (el.type === 'rectangle' ? el.direction : undefined);

export const TRIANGLE_DIRECTIONS: readonly BraceDirection[] = ['up', 'down', 'left', 'right'];
/** A triangle's direction as a file or an agent wrote it, or undefined for anything else. */
export const triangleDirection = (v: unknown): BraceDirection | undefined => TRIANGLE_DIRECTIONS.find((d) => d === v);
/** The element as a triangle facing `direction`: up is the field left out. Any other element is as it was. */
export function withTriangleDirection<T extends DrawElement>(el: T, direction: BraceDirection): T {
  if (el.type !== 'rectangle' || el.shape !== 'triangle') return el;
  const { direction: _was, ...rest } = el;
  return (direction === 'up' ? rest : { ...rest, direction }) as T;
}

/**
 * What to draw for a shape in a box: SVG path data in the scene's coordinates, the body first. `fill` is false
 * for a stroke that closes nothing (a cylinder's lid edge): it takes no background.
 */
export function shapeParts(shape: ShapeName, box: Box, direction?: BraceDirection): { d: string; fill: boolean }[] {
  const { x, y, width: w, height: h } = box;
  const at = (fx: number, fy: number): string => `${n(x + w * fx)} ${n(y + h * fy)}`;
  switch (shape) {
    case 'rectangle':
      return [{ d: polygon([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]), fill: true }];
    case 'ellipse':
      return [{ d: `M ${at(0, 0.5)} A ${n(w / 2)} ${n(h / 2)} 0 1 0 ${at(1, 0.5)} A ${n(w / 2)} ${n(h / 2)} 0 1 0 ${at(0, 0.5)} Z`, fill: true }];
    case 'diamond':
      return [{ d: polygon([[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]]), fill: true }];
    case 'hexagon':
    case 'parallelogram':
    case 'trapezoid':
      return [{ d: polygon(corners(shape, box)), fill: true }];
    case 'triangle':
      return [{ d: polygon(triangle(box, direction)), fill: true }];
    case 'cylinder': {
      // The body from the lid's far edge round the bottom, then the lid's near edge across it.
      const r = lid(box), arc = `A ${n(w / 2)} ${n(r)} 0 0`;
      return [
        { d: `M ${n(x)} ${n(y + r)} ${arc} 1 ${n(x + w)} ${n(y + r)} L ${n(x + w)} ${n(y + h - r)} ${arc} 1 ${n(x)} ${n(y + h - r)} Z`, fill: true },
        { d: `M ${n(x)} ${n(y + r)} ${arc} 0 ${n(x + w)} ${n(y + r)}`, fill: false },
      ];
    }
    case 'document':
      // A sheet whose bottom edge waves: up on the right, down on the left.
      return [{ d: `M ${at(0, 0)} L ${at(1, 0)} L ${at(1, 0.85)} Q ${at(0.75, 0.7)} ${at(0.5, 0.85)} Q ${at(0.25, 1)} ${at(0, 0.85)} Z`, fill: true }];
    case 'cloud':
      // A flat bottom and four bumps: right, top right, top left, left.
      return [{ d: `M ${at(0.25, 0.86)} L ${at(0.75, 0.86)} C ${at(0.96, 0.86)} ${at(1, 0.52)} ${at(0.82, 0.46)} C ${at(0.88, 0.2)} ${at(0.62, 0.06)} ${at(0.52, 0.24)} C ${at(0.45, 0.02)} ${at(0.2, 0.06)} ${at(0.22, 0.38)} C ${at(0.02, 0.38)} ${at(0, 0.86)} ${at(0.25, 0.86)} Z`, fill: true }];
    case 'person': {
      // Shoulders (a dome) and a round head above them, in the upper part; the text goes below.
      const r = Math.min(h * 0.15, w * 0.3), cx = x + w / 2, cy = y + h * 0.17;
      return [
        { d: `M ${at(0.1, 0.7)} C ${at(0.1, 0.36)} ${at(0.9, 0.36)} ${at(0.9, 0.7)} Z`, fill: true },
        { d: `M ${n(cx - r)} ${n(cy)} A ${n(r)} ${n(r)} 0 1 0 ${n(cx + r)} ${n(cy)} A ${n(r)} ${n(r)} 0 1 0 ${n(cx - r)} ${n(cy)} Z`, fill: true },
      ];
    }
    case 'pill': {
      const r = cap(box), arc = `A ${n(r)} ${n(r)} 0 0 1`;
      // Round ends left and right; a pill taller than wide has them top and bottom.
      if (w >= h) return [{ d: `M ${n(x + r)} ${n(y)} L ${n(x + w - r)} ${n(y)} ${arc} ${n(x + w - r)} ${n(y + h)} L ${n(x + r)} ${n(y + h)} ${arc} ${n(x + r)} ${n(y)} Z`, fill: true }];
      return [{ d: `M ${n(x + w)} ${n(y + r)} L ${n(x + w)} ${n(y + h - r)} ${arc} ${n(x)} ${n(y + h - r)} L ${n(x)} ${n(y + r)} ${arc} ${n(x + w)} ${n(y + r)} Z`, fill: true }];
    }
  }
}

/** The cloud's outline as shares of its box: a polygon just inside its bumps. */
const CLOUD: readonly Point[] = [[0.24, 0.1], [0.6, 0.08], [0.86, 0.28], [0.97, 0.6], [0.8, 0.86], [0.22, 0.86], [0.03, 0.62], [0.12, 0.34]];

/**
 * The polygon lines connect to and clicks are tested against, in the scene's coordinates, clockwise. The box's
 * centre is inside it, and every ray from the centre meets it once.
 */
export function shapeOutline(shape: BoxShape, box: Box, direction?: BraceDirection): Point[] {
  const { x, y, width: w, height: h } = box;
  switch (shape) {
    case 'hexagon':
    case 'parallelogram':
    case 'trapezoid':
      return corners(shape, box);
    case 'triangle':
      return triangle(box, direction);
    case 'cloud':
      return CLOUD.map(([fx, fy]): Point => [x + w * fx, y + h * fy]);
    case 'document':
      // Its box down to the middle of the wave.
      return [[x, y], [x + w, y], [x + w, y + h * 0.9], [x, y + h * 0.9]];
    case 'pill': {
      const r = cap(box);
      const round = (cx: number, cy: number, from: number): Point[] => [0, 1, 2, 3, 4].map((i): Point => {
        const a = from + (i * Math.PI) / 4;
        return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
      });
      // Each round end as five points; a pill taller than wide has its ends top and bottom.
      return w >= h ? [...round(x + w - r, y + r, -Math.PI / 2), ...round(x + r, y + r, Math.PI / 2)] : [...round(x + r, y + h - r, 0), ...round(x + r, y + r, Math.PI)];
    }
    case 'cylinder':
    case 'person':
      // Their boxes: a cylinder's round ends reach them, and a person's text fills the box's lower part.
      return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  }
}

/** Where a shape's centre text goes: the part of its box inside the shape that is free for it. */
export function shapeTextBox(shape: BoxShape, box: Box, direction?: BraceDirection): Box {
  const { x, y, width: w, height: h } = box;
  switch (shape) {
    case 'cylinder': {
      const r = lid(box);
      return { x, y: y + 2 * r, width: w, height: h - 2.4 * r };
    }
    case 'cloud':
      return { x: x + w * 0.15, y: y + h * 0.26, width: w * 0.7, height: h * 0.56 };
    case 'person':
      return { x, y: y + h * 0.72, width: w, height: h * 0.28 };
    case 'document':
      return { x, y, width: w, height: h * 0.8 };
    case 'hexagon':
    case 'parallelogram':
    case 'trapezoid':
      return { x: x + w * LEAN, y, width: w * (1 - 2 * LEAN), height: h };
    case 'triangle':
      // The half toward its base, where it is at least half as wide.
      if (direction === 'down') return { x: x + w * 0.25, y: y + h * 0.05, width: w * 0.5, height: h * 0.45 };
      if (direction === 'left') return { x: x + w * 0.5, y: y + h * 0.25, width: w * 0.45, height: h * 0.5 };
      if (direction === 'right') return { x: x + w * 0.05, y: y + h * 0.25, width: w * 0.45, height: h * 0.5 };
      return { x: x + w * 0.25, y: y + h * 0.5, width: w * 0.5, height: h * 0.45 };
    case 'pill': {
      const r = cap(box) * 0.6;
      return w >= h ? { x: x + r, y, width: w - 2 * r, height: h } : { x, y: y + r, width: w, height: h - 2 * r };
    }
  }
}
