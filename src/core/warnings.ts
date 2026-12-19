// What may look wrong in a drawing, said in words an agent can act on: not errors, the drawing is made all the
// same. apply_ops says them of what a call made or changed; the evaluation counts them for a whole drawing.
// Each begins with its kind ("overlap:", "loose end:"…), which is what is counted. Pure, no DOM.
import { BIND_TOLERANCE, bindableAt, endPoints, isBindable, isLinear } from './bindings.ts';
import type { BindableElement } from './bindings.ts';
import type { MeasureFn } from './elements.ts';
import { canHoldLabels, labelsFit } from './labels.ts';
import { outerBounds } from './rotate.ts';
import { lineOutline } from './route.ts';
import type { Box, DrawElement, Point } from './types.ts';

/** The grid cell size for finding shapes near each other. */
const CELL = 200;
/** A box over more cells than this is not put in the grid (see warningsFor). */
const MAX_CELLS = 1000;
/** A box whose shorter side is at most this may be a pin drawn on a part's edge. */
const PIN_BOX = 40;
/** This many small boxes on one shape's edge are taken for its pins. */
const PIN_COUNT = 3;

const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const holds = (a: Box, b: Box): boolean => a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height;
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
  return t ? `${el.id} "${t.split('\n')[0].slice(0, 30)}"` : el.id;
}


/**
 * What may look wrong among the elements made or changed (not errors): shapes partly on top of each other
 * (one holding the other is a frame, and fine), a label bigger than its shape, a line running across a shape
 * it is not connected to with both ends of that stretch outside it, a line's loose end lying on a shape, and
 * little boxes set on a shape's edge as its pins (said once per shape, in place of their overlaps).
 */
export function warningsFor(els: readonly DrawElement[], changed: ReadonlySet<DrawElement>, measure: MeasureFn): string[] {
  const out: string[] = [];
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
  const overlapping = (a: BindableElement, b: BindableElement): boolean => {
    const ba = boxOf.get(a), bb = boxOf.get(b);
    return !!ba && !!bb && a.type !== 'image' && b.type !== 'image' && overlaps(ba, bb) && !holds(ba, bb) && !holds(bb, ba);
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
    if (!changed.has(a)) continue;
    const ba = boxOf.get(a);
    if (!ba) continue;
    for (const b of near(ba)) {
      if (b === a || (changed.has(b) && b.id < a.id) || isPin(a, b)) continue;
      if (overlapping(a, b)) out.push(`overlap: ${nameOf(a)} and ${nameOf(b)}`);
    }
    if (canHoldLabels(a) && !labelsFit(a, measure)) out.push(`label too big for its shape: ${nameOf(a)}`);
  }
  for (const line of els) {
    if (!changed.has(line) || !isLinear(line)) continue;
    const pts = lineOutline(line);
    const tied = new Set([line.startBinding?.elementId, line.endBinding?.elementId]);
    // A shape round either end (a frame the line starts or ends in) is crossed on purpose.
    const ends = [pts[0], pts[pts.length - 1]];
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const span = { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
    for (const el of near(span)) {
      const b = boxOf.get(el);
      if (!b || tied.has(el.id) || el.type === 'image' || ends.some((p) => within(b, p))) continue;
      if (pts.some((p, i) => i > 0 && crosses(b, pts[i - 1], p))) out.push(`line across a shape: ${nameOf(line)} runs over ${nameOf(el)}`);
    }
    // An end tied to nothing that lies where a person's line would have been tied: on a shape.
    const drawn = endPoints(line);
    (['start', 'end'] as const).forEach((end, i) => {
      if (end === 'start' ? line.startBinding : line.endBinding) return;
      const at = bindableAt(els, drawn[i], BIND_TOLERANCE);
      if (!at || tied.has(at.id)) return;
      out.push(`loose end: ${nameOf(line)} ${end === 'start' ? 'starts' : 'ends'} on ${nameOf(at)} but is not tied to it — {"op":"reconnect","id":"${line.key ?? line.id}","${end === 'start' ? 'from' : 'to'}":"${at.key ?? at.id}"} ties it (a line made with connect is tied from the start)`);
    });
  }
  return out;
}

/**
 * The warnings of a whole drawing, as if every element had just been made: what apply_ops would say of it all at
 * once (its own answers speak only of what that call made or changed). For counting a finished drawing.
 */
export function sceneWarnings(els: readonly DrawElement[], measure: MeasureFn): string[] {
  return warningsFor(els, new Set(els), measure);
}
