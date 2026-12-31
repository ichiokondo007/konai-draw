// What a stroke drawn with the freeshape tool is taken for besides a closed outline: a triangle (closed, three
// straight sides, one of them level or upright), a line (open and straight), an arrow (a line with its head
// drawn at its end in the same stroke), or the head of a line already there (a ＜ drawn at its end). Anything
// in doubt is none of them: the stroke is then what it always was. Pure, no DOM.
import { drawnPoints, pointsExtent } from './elements.ts';
import { area, corners, distToSegment, simplifyClosed, toleranceFor, withoutOvershoot } from './freeshapeForm.ts';
import { centerOf, normalizeAngle, rotatePoint } from './rotate.ts';
import type { Box, BraceDirection, DrawElement, FreeshapeElement, LinearElement, Point, ShapeElement } from './types.ts';

const dist = (a: Point, b: Point): number => Math.hypot(b[0] - a[0], b[1] - a[1]);
const DEG = 180 / Math.PI;

/** Two corners closer than this share of the longest side are one (where the stroke's end met its start). */
const SAME_CORNER = 0.2;
/** A triangle's corners are at least this wide (degrees): a sliver is none. */
const MIN_CORNER = 25;
/** Its base lies within this many degrees of level or upright. */
const BASE_TILT = 15;
/** Its point stands over the middle part of its base: between these shares of it. */
const POINT_FROM = 0.3, POINT_TO = 0.7;
/** Its area is within these shares of the hand line's. */
const HELD_FROM = 0.8, HELD_TO = 1.25;
/** Its box is at least this long each way. */
const MIN_TRIANGLE = 12;

/** The corner at `b` between `a` and `c`, in degrees. */
function cornerAt(a: Point, b: Point, c: Point): number {
  const ux = a[0] - b[0], uy = a[1] - b[1], vx = c[0] - b[0], vy = c[1] - b[1];
  const l = Math.hypot(ux, uy) * Math.hypot(vx, vy);
  return l > 0 ? Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / l))) * DEG : 0;
}

/**
 * The triangle a closed hand outline is: its box and where its point faces; null when it is none — more or
 * fewer than three corners (sides that bulge have more), a sliver, no side level or upright, or its point far from over
 * the middle of its base (a right triangle stays as drawn).
 */
export function sketchedTriangle(hand: readonly Point[]): (Box & { direction: BraceDirection }) | null {
  const eps = toleranceFor(hand);
  const points = withoutOvershoot(hand, eps);
  let found = simplifyClosed(points, eps).map((i): Point => [points[i][0], points[i][1]]);
  while (found.length > 3) {
    const sides = found.map((p, i) => dist(p, found[(i + 1) % found.length]));
    const short = sides.indexOf(Math.min(...sides));
    if (sides[short] > SAME_CORNER * Math.max(...sides)) return null;
    const a = found[short], b = found[(short + 1) % found.length];
    const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    found = found.map((p, i) => (i === short ? mid : p)).filter((_, i) => i !== (short + 1) % found.length);
  }
  if (found.length !== 3) return null;
  const [p0, p1, p2] = found;
  if (Math.min(cornerAt(p2, p0, p1), cornerAt(p0, p1, p2), cornerAt(p1, p2, p0)) < MIN_CORNER) return null;
  // The three sides hold about what the hand line holds (corners made one above may have cut some off). The
  // line keeps to the sides already: a side that bulges has a corner of its own, and is no triangle's.
  const held = area(found) / area(points);
  if (!(held >= HELD_FROM && held <= HELD_TO)) return null;
  // The base: the side nearest level or upright.
  const tilt = (a: Point, b: Point): number => { const d = Math.atan2(Math.abs(b[1] - a[1]), Math.abs(b[0] - a[0])) * DEG; return Math.min(d, 90 - d); };
  const sides: [Point, Point, Point][] = [[p0, p1, p2], [p1, p2, p0], [p2, p0, p1]];
  const [a, b, top] = sides.reduce((best, s) => (tilt(s[0], s[1]) < tilt(best[0], best[1]) ? s : best));
  if (tilt(a, b) > BASE_TILT) return null;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const along = ((top[0] - a[0]) * dx + (top[1] - a[1]) * dy) / (dx * dx + dy * dy);
  if (along < POINT_FROM || along > POINT_TO) return null;
  const level = Math.abs(dx) >= Math.abs(dy);
  const direction: BraceDirection = level ? (top[1] < (a[1] + b[1]) / 2 ? 'up' : 'down') : top[0] < (a[0] + b[0]) / 2 ? 'left' : 'right';
  const e = pointsExtent(found);
  const box = { x: e.minX, y: e.minY, width: e.maxX - e.minX, height: e.maxY - e.minY };
  return box.width >= MIN_TRIANGLE && box.height >= MIN_TRIANGLE ? { ...box, direction } : null;
}

/** The freeshape just drawn as a triangle (a rectangle drawn as one, with its style and id), or null when it is none. */
export function triangleFrom(el: FreeshapeElement): ShapeElement | null {
  const found = sketchedTriangle((el.handPoints ?? el.points).map(([px, py]): Point => [el.x + px, el.y + py]));
  if (!found) return null;
  const { points: _points, form: _form, roundCorners: _round, handPoints: _hand, handles: _handles, ...base } = el;
  const { direction, ...box } = found;
  return { ...base, ...box, type: 'rectangle', shape: 'triangle', ...(direction === 'up' ? {} : { direction }) };
}

/** A straight stroke strays from the way between its ends by at most this share of it (4 to 20 px). */
const STRAY = 0.06, STRAY_MIN = 4, STRAY_MAX = 20;
/** A head drawn alone: its two strokes may bend by this share of its size (4 to 12 px). */
const HEAD_BEND = 0.12, HEAD_BEND_MIN = 4, HEAD_BEND_MAX = 12;
/** A straight stroke is no longer than this times the way between its ends (it does not double back). */
const STRAIGHT_SLACK = 1.15;
/** A head's strokes: at least this long (px, and 1.5 times the stroke's tolerance), at most this share of the shaft. */
const MIN_BARB = 6;
const MAX_BARB = 0.5;
/** A head's stroke leans back along the shaft and away from it by at least this share of its length. */
const BARB_LEAN = 0.2;

/** The stroke's corners (Ramer–Douglas–Peucker), its two ends included. */
function turns(points: readonly Point[], eps: number): Point[] {
  const n = points.length;
  return [0, ...corners(points, 0, n - 1, eps).sort((a, b) => a - b), n - 1].map((i) => points[i]);
}

/**
 * Whether the points `tips` are a head on the end `tip` of a shaft coming from `back`: none too short or too
 * long, each leaning back along the shaft, and some on each side of it.
 */
function isHead(tips: readonly Point[], tip: Point, back: Point, least: number): boolean {
  const shaft = dist(tip, back);
  if (!(shaft > 0) || !tips.length) return false;
  const ux = (back[0] - tip[0]) / shaft, uy = (back[1] - tip[1]) / shaft;
  let left = false, right = false;
  for (const p of tips) {
    const vx = p[0] - tip[0], vy = p[1] - tip[1], d = Math.hypot(vx, vy);
    if (d < least || d > shaft * MAX_BARB) return false;
    const backward = vx * ux + vy * uy, aside = ux * vy - uy * vx;
    if (backward < d * BARB_LEAN || Math.abs(aside) < d * BARB_LEAN) return false;
    if (aside > 0) left = true; else right = true;
  }
  return left && right;
}

/**
 * The line an open stroke is: from its start to its end when it runs straight; with `arrow`, from its start to
 * the corner where a head was drawn in the same stroke (out to one side, back, out to the other; or out to one
 * side and across). Null for anything else.
 */
export function sketchedLine(points: readonly Point[]): { from: Point; to: Point; arrow: boolean } | null {
  if (points.length < 2) return null;
  const from = points[0], last = points[points.length - 1];
  const way = dist(from, last);
  let drawn = 0;
  for (let i = 1; i < points.length; i++) drawn += dist(points[i - 1], points[i]);
  // Straight: no point far from the way between its ends, and no doubling back.
  const stray = Math.min(STRAY_MAX, Math.max(STRAY_MIN, way * STRAY));
  if (way > 0 && drawn <= way * STRAIGHT_SLACK && points.every((p) => distToSegment(p, from, last) <= stray)) return { from, to: last, arrow: false };
  const eps = toleranceFor(points);
  const found = turns(points, eps);
  if (found.length < 3 || found.length > 6) return null;
  const to = found[1];
  const least = Math.max(MIN_BARB, eps * 1.5);
  // After the shaft's end: the head's points; where the stroke came back to the end is none of them.
  const tips = found.slice(2).filter((p) => dist(p, to) > least);
  return isHead(tips, to, from, least) ? { from, to, arrow: true } : null;
}

/**
 * Whether the stroke is a head (＜) drawn on the end `tip` of a line coming from `back`: two strokes meeting
 * within `reach` of the end, one leaning back on each side of the line.
 */
export function isArrowhead(points: readonly Point[], tip: Point, back: Point, reach: number): boolean {
  if (points.length < 3) return false;
  const e = pointsExtent(points);
  const eps = Math.min(HEAD_BEND_MAX, Math.max(HEAD_BEND_MIN, Math.hypot(e.maxX - e.minX, e.maxY - e.minY) * HEAD_BEND));
  const found = turns(points, eps);
  if (found.length !== 3 || dist(found[1], tip) > reach) return false;
  return isHead([found[0], found[2]], tip, back, MIN_BARB);
}

/** How far back along a curve or an elbow is where it comes from to its end (a curve's steps are short). */
const SHAFT_BACK = 60;
/** Where a line comes from to its end `way[0]`: its first point more than `far` away, else its other end. */
const behind = (way: readonly Point[], far: number): Point => way.find((p) => dist(p, way[0]) > far) ?? way[way.length - 1];

/**
 * The line whose end the stroke draws a head on, and at which end: the topmost line with an end within `reach`
 * of where the stroke's two halves meet, one that can take the head before one that cannot. `there`: nothing is
 * to be added — that end has a head already, or the line is no straight one (an elbow, a curve). Null when the
 * stroke is a head on no line.
 */
export function headedLine(elements: readonly DrawElement[], points: readonly Point[], reach: number): { id: string; end: 'start' | 'end'; there: boolean } | null {
  let there: { id: string; end: 'start' | 'end'; there: boolean } | null = null;
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i];
    if (el.type !== 'line' && el.type !== 'arrow') continue;
    const angle = normalizeAngle(el.angle), c = centerOf(el);
    const way = drawnPoints(el).map(([px, py]): Point => (angle ? rotatePoint([el.x + px, el.y + py], c, angle) : [el.x + px, el.y + py]));
    if (way.length < 2) continue;
    const plain = el.route === 'straight';
    // A straight line comes from the point next to its end, however near: past it is round a corner.
    const far = plain ? 0 : SHAFT_BACK;
    for (const end of ['end', 'start'] as const) {
      const from = end === 'end' ? [...way].reverse() : way;
      if (!isArrowhead(points, from[0], behind(from, far), reach)) continue;
      if (plain && !(end === 'end' ? el.endArrowhead : el.startArrowhead)) return { id: el.id, end, there: false };
      there ??= { id: el.id, end, there: true };
    }
  }
  return there;
}

/** The line with a head at that end: an arrow. */
export function withHead(el: LinearElement, end: 'start' | 'end'): LinearElement {
  return { ...el, type: 'arrow', ...(end === 'end' ? { endArrowhead: 'arrow' } : { startArrowhead: 'arrow' }) };
}
