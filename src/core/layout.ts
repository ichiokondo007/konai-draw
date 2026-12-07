// Layout tools: align, distribute and fixed spacing of the chosen units (a group is one; see groups.ts).
// Each works on the units' outer boxes (a turned shape's box as drawn) and returns how far to move each unit;
// sizes and angles never change. Pure, no DOM. See docs/superpowers/specs/2026-12-08-layout-tools-design.md.
import { isLinear } from './bindings.ts';
import { selectedUnits, unitMembers } from './groups.ts';
import { outerBounds } from './rotate.ts';
import type { Box, DrawElement, Point } from './types.ts';

export type AlignTo = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';
export type Direction = 'horizontal' | 'vertical';
export const ALIGN_TO: readonly AlignTo[] = ['left', 'center', 'right', 'top', 'middle', 'bottom'];
export const DIRECTIONS: readonly Direction[] = ['horizontal', 'vertical'];

/** One thing laid out: its members' ids and their box together. */
export interface LayoutTarget {
  ids: string[];
  box: Box;
}

/** A line or arrow with an end connected to a shape follows that shape; it is not laid out itself. */
const follows = (el: DrawElement): boolean => isLinear(el) && (!!el.startBinding || !!el.endBinding);

/** The box round several boxes. */
function union(boxes: readonly Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  return { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y };
}

/**
 * The units of `ids` (whole groups, or inside the entered group `editing` its inner units), in the drawing's
 * order, each with its box. A line that follows a shape is left out when it is a unit on its own; in a group it
 * moves with the group but does not count in the group's box.
 */
export function layoutTargets(elements: readonly DrawElement[], ids: Iterable<string>, editing: string | null): LayoutTarget[] {
  const chosen = new Set(ids);
  const out: LayoutTarget[] = [];
  for (const unit of selectedUnits(elements, chosen, editing)) {
    const members = unitMembers(elements, unit);
    const placed = members.filter((el) => !follows(el));
    if (placed.length) out.push({ ids: members.map((el) => el.id), box: union(placed.map((el) => outerBounds(el))) });
  }
  return out;
}

/** Moves that line the targets up on one edge or middle of the box round them all. */
export function alignMoves(targets: readonly LayoutTarget[], to: AlignTo): Point[] {
  const all = union(targets.map((t) => t.box));
  const left = all.x, right = all.x + all.width, top = all.y, bottom = all.y + all.height;
  return targets.map(({ box: b }): Point => {
    if (to === 'left') return [left - b.x, 0];
    if (to === 'center') return [(left + right) / 2 - b.width / 2 - b.x, 0];
    if (to === 'right') return [right - b.width - b.x, 0];
    if (to === 'top') return [0, top - b.y];
    if (to === 'middle') return [0, (top + bottom) / 2 - b.height / 2 - b.y];
    return [0, bottom - b.height - b.y];
  });
}

/** The targets' indexes in order of where they start along `dir` (ties: as given). */
function order(targets: readonly LayoutTarget[], dir: Direction): number[] {
  const start = (t: LayoutTarget) => (dir === 'horizontal' ? t.box.x : t.box.y);
  return targets.map((_, i) => i).sort((a, b) => start(targets[a]) - start(targets[b]) || a - b);
}

/** Each target placed one after another along `dir` from the first's start, `gap` apart; as moves. */
function lineUp(targets: readonly LayoutTarget[], dir: Direction, gap: number): Point[] {
  const moves: Point[] = targets.map((): Point => [0, 0]);
  const idx = order(targets, dir);
  const first = targets[idx[0]].box;
  let cursor = dir === 'horizontal' ? first.x : first.y;
  for (const i of idx) {
    const b = targets[i].box;
    moves[i] = dir === 'horizontal' ? [cursor - b.x, 0] : [0, cursor - b.y];
    cursor += (dir === 'horizontal' ? b.width : b.height) + gap;
  }
  return moves;
}

/**
 * Equal gaps between the targets' outer edges along `dir`, the span of them all kept (the first to start stays;
 * the far end of the span stays where it was, though which target ends there may change). Null for
 * fewer than three, or when the gaps would be negative (they would overlap).
 */
export function distributeMoves(targets: readonly LayoutTarget[], dir: Direction): Point[] | null {
  if (targets.length < 3) return null;
  const all = union(targets.map((t) => t.box));
  const span = dir === 'horizontal' ? all.width : all.height;
  const total = targets.reduce((s, t) => s + (dir === 'horizontal' ? t.box.width : t.box.height), 0);
  const gap = (span - total) / (targets.length - 1);
  if (gap < -1e-9) return null;
  return lineUp(targets, dir, Math.max(0, gap));
}

/** The targets one after another along `dir`, `gap` apart, the first kept where it is. */
export function spaceMoves(targets: readonly LayoutTarget[], dir: Direction, gap: number): Point[] {
  return lineUp(targets, dir, gap);
}

/** The fixed spacing's gap when nothing is saved (px). */
export const DEFAULT_LAYOUT_GAP = 20;
/** The largest gap the fixed spacing takes (px). */
export const MAX_LAYOUT_GAP = 1000;

/** The fixed spacing's gap and direction from the preferences (missing or bad: 20 px, vertical). */
export function readLayoutPrefs(prefs: Readonly<Record<string, unknown>>): { layoutGap: number; layoutDirection: Direction } {
  const g = prefs.layoutGap;
  const layoutGap = typeof g === 'number' && Number.isFinite(g) && g >= 0 && g <= MAX_LAYOUT_GAP ? g : DEFAULT_LAYOUT_GAP;
  return { layoutGap, layoutDirection: DIRECTIONS.find((d) => d === prefs.layoutDirection) ?? 'vertical' };
}
