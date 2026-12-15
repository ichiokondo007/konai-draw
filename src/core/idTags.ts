// Id tags: for a picture made for an agent (the MCP render with showIds), a small tag at every element saying
// its key, or the start of its id, so the agent names the right element in its next operations; and the table
// that says what to write for each tag. A tag is never an element: it is only drawn over that picture.
// This file decides the texts and the places (in the picture's pixels); src/render.ts draws them. Pure, no DOM.
// See docs/superpowers/specs/2026-12-15-render-ids-design.md.
import { isLinear } from './bindings.ts';
import { canHoldLabels } from './labels.ts';
import { centerOf, normalizeAngle, outerBounds, rotatePoint } from './rotate.ts';
import { lineOutline } from './route.ts';
import { tableTexts } from './table.ts';
import type { Box, DrawElement, LinearElement, Point } from './types.ts';

/** A tag's text size, its height and the room left and right of its text, in the picture's pixels. */
export const TAG_FONT_SIZE = 12, TAG_HEIGHT = 16, TAG_PADDING = 4;
/** The room added round a whole drawing's picture so tags at its edges are not cut, in pixels. */
export const TAG_MARGIN = 20;
/** A key longer than this is cut (the table has it whole). */
const MAX_TAG_TEXT = 24;
/** An id is shown from its start, at least this many characters. */
const MIN_ID_START = 4;
/** How far a line's tag stands off its line, in pixels. */
const LINE_GAP = 3;

/**
 * How much bigger than TAG_FONT_SIZE the tags of a picture drawn at `scale` are: a small drawing is drawn up to
 * twice its size, and tags of 12 px would look tiny beside its doubled text, so there they are a quarter bigger.
 */
export const tagSize = (scale: number): number => (scale >= 1.5 ? 1.25 : 1);

/** One tag as drawn: its element, text, box in the picture's pixels, and the point on its element it belongs to. */
export interface IdTag {
  id: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  at: Point;
}

/**
 * Each element's tag text, by id: its key (a long one cut, with …), else the start of its id — four characters,
 * or as many more as it takes for no other id to start with them and no key or key's tag to be the same.
 */
export function tagTexts(elements: readonly DrawElement[]): Map<string, string> {
  const out = new Map<string, string>();
  const taken = new Set<string>();
  for (const el of elements) {
    if (el.key === undefined) continue;
    const text = [...el.key].length > MAX_TAG_TEXT ? `${[...el.key].slice(0, MAX_TAG_TEXT - 1).join('')}…` : el.key;
    out.set(el.id, text);
    taken.add(el.key);
    taken.add(text);
  }
  for (const el of elements) {
    if (el.key !== undefined) continue;
    let text = el.id;
    for (let n = Math.min(MIN_ID_START, el.id.length); n < el.id.length; n++) {
      const start = el.id.slice(0, n);
      if (taken.has(start) || elements.some((other) => other !== el && other.id.startsWith(start))) continue;
      text = start;
      break;
    }
    out.set(el.id, text);
  }
  return out;
}

const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const holds = (a: Box, b: Box): boolean => a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height;

/** The elements a picture of `region` (null: the whole drawing) tags: those whose outer box meets it. */
export function taggedElements(elements: readonly DrawElement[], region: Box | null): DrawElement[] {
  if (!region) return [...elements];
  return elements.filter((el) => {
    const b = outerBounds(el);
    // A level or upright line has a box with no width or height: it still meets what it runs through.
    return overlaps({ x: b.x - 0.5, y: b.y - 0.5, width: b.width + 1, height: b.height + 1 }, region);
  });
}

/** A line's points as drawn (its angle folded in). */
function drawnPoints(el: LinearElement): Point[] {
  const pts = lineOutline(el);
  const angle = normalizeAngle(el.angle);
  if (!angle) return pts;
  const c = centerOf(el);
  return pts.map((p) => rotatePoint(p, c, angle));
}

/** The point a share of the way along a path, and whether the stretch it is on is more level than upright. */
function along(points: readonly Point[], share: number): { point: Point; level: boolean } {
  const lengths = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
  let left = lengths.reduce((s, l) => s + l, 0) * share;
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i] || i === lengths.length - 1) {
      const [a, b] = [points[i], points[i + 1]];
      const t = lengths[i] ? Math.min(1, left / lengths[i]) : 0;
      return { point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], level: Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) };
    }
    left -= lengths[i];
  }
  return { point: points[0], level: true };
}

/**
 * Where the tags go, in the picture's pixels. `origin` is the scene point at the picture's pixel (0, 0), `scale`
 * the pixels per scene unit, `width` and `height` the picture's size; `measure` gives a tag text's width in
 * pixels (at `size` times TAG_FONT_SIZE); `avoid` are boxes in the scene a tag should not lie on (labels).
 *
 * A box's tag goes above its top-left corner, else above its top-right, under its bottom-left, under its
 * bottom-right, or inside its top-left; a line's beside the middle of its path (above a level stretch, right of
 * an upright one), else on the other side, else a quarter or three quarters of the way. Taken in drawing order,
 * each tag gets the first of its places that lies on no tag before it, no `avoid` box and no other element's
 * box (a box holding this element whole does not count); failing that, the first on no tag and no `avoid` box;
 * failing that, the first. Every place is kept inside the picture.
 */
export function placeTags(
  elements: readonly DrawElement[], texts: ReadonlyMap<string, string>,
  view: { origin: Point; scale: number; width: number; height: number },
  measure: (text: string) => number, avoid: readonly Box[], size = 1,
): IdTag[] {
  const px = ([x, y]: Point): Point => [(x - view.origin[0]) * view.scale, (y - view.origin[1]) * view.scale];
  const pxBox = (b: Box): Box => ({ x: (b.x - view.origin[0]) * view.scale, y: (b.y - view.origin[1]) * view.scale, width: b.width * view.scale, height: b.height * view.scale });
  const boxes = new Map(elements.map((el) => [el.id, pxBox(outerBounds(el))]));
  const keepOff = avoid.map(pxBox);
  const placed: IdTag[] = [];
  for (const el of elements) {
    const text = texts.get(el.id);
    const own = boxes.get(el.id);
    if (text === undefined || !own) continue;
    const width = measure(text) + 2 * TAG_PADDING * size, height = TAG_HEIGHT * size;
    const places: { x: number; y: number; at: Point }[] = [];
    if (isLinear(el)) {
      const path = drawnPoints(el).map(px);
      for (const share of [0.5, 0.25, 0.75]) {
        const { point, level } = along(path, share);
        const sides: Point[] = level
          ? [[point[0] - width / 2, point[1] - height - LINE_GAP], [point[0] - width / 2, point[1] + LINE_GAP]]
          : [[point[0] + LINE_GAP + 1, point[1] - height / 2], [point[0] - width - LINE_GAP - 1, point[1] - height / 2]];
        for (const [x, y] of sides) places.push({ x, y, at: point });
      }
    } else {
      const right = own.x + own.width, bottom = own.y + own.height;
      places.push(
        { x: own.x, y: own.y - height, at: [own.x, own.y] },
        { x: right - width, y: own.y - height, at: [right, own.y] },
        { x: own.x, y: bottom, at: [own.x, bottom] },
        { x: right - width, y: bottom, at: [right, bottom] },
        { x: own.x + 2, y: own.y + 2, at: [own.x, own.y] },
      );
    }
    // The boxes of the other things drawn: not lines (their boxes span what they join), not what holds this one.
    const others = elements.filter((o) => o.id !== el.id && !isLinear(o)).map((o) => boxes.get(o.id)).filter((b): b is Box => !!b && !holds(b, own));
    const candidates = places.map((p) => {
      const x = Math.max(0, Math.min(p.x, view.width - width)), y = Math.max(0, Math.min(p.y, view.height - height));
      return { id: el.id, text, x, y, width, height, at: p.at };
    });
    const free = (t: IdTag): boolean => !placed.some((p) => overlaps(p, t)) && !keepOff.some((b) => overlaps(b, t));
    const tag = candidates.find((t) => free(t) && !others.some((b) => overlaps(b, t))) ?? candidates.find(free) ?? candidates[0];
    placed.push(tag);
  }
  return placed;
}

/** An element's first text, for telling it from others in the table: a label, its text, a table's first cell. */
function firstText(el: DrawElement): string {
  const whole = el.type === 'text' || el.type === 'note' ? el.text
    : el.type === 'table' ? tableTexts(el)[0]?.[0] ?? ''
    : isLinear(el) ? el.label ?? ''
    : canHoldLabels(el) ? el.labels?.center ?? Object.values(el.labels ?? {}).find((v) => !!v) ?? ''
    : '';
  return [...whole.split('\n')[0].replace(/\t/g, ' ')].slice(0, 30).join('');
}

/**
 * The table that goes with a tagged picture, tab-separated, one row for each element in drawing order:
 * `tag` (as in the picture), `use` (what to write in operations: its key, else its whole id), `type`, `text`
 * (its first text) and `group` (its outermost group's id, when it is in one).
 */
export function tagTable(elements: readonly DrawElement[], texts: ReadonlyMap<string, string>): string {
  const rows = [['tag', 'use', 'type', 'text', 'group']];
  for (const el of elements) rows.push([texts.get(el.id) ?? el.id, el.key ?? el.id, el.type, firstText(el), el.groupIds?.at(-1) ?? '']);
  return rows.map((r) => r.join('\t')).join('\n');
}
