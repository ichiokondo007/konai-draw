import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_STYLE, createElement, sizeFromDrag } from '../src/core/elements.ts';
import { insidePolygon } from '../src/core/hit.ts';
import { applyOps, describeScene } from '../src/core/ops.ts';
import { parse, serialize } from '../src/core/scene.ts';
import { shapeOutline, shapeParts, shapeTextBox } from '../src/core/shapes.ts';
import { headedLine, isArrowhead, sketchedLine, sketchedTriangle, triangleFrom, withHead } from '../src/core/sketch.ts';
import type { BraceDirection, DrawElement, FreeshapeElement, Point } from '../src/core/types.ts';

/** The way through `corners` as a hand draws it: points about 6 apart, a little shaky; `closed` goes back to the start. */
function byHand(corners: readonly Point[], closed: boolean, shake = 2, step = 6): Point[] {
  const out: Point[] = [];
  const n = corners.length;
  let k = 0;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = corners[i], b = corners[(i + 1) % n];
    const m = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let j = 0; j < m; j++, k++) out.push([a[0] + ((b[0] - a[0]) * j) / m + (((k * 13) % 5) - 2) * (shake / 2), a[1] + ((b[1] - a[1]) * j) / m + (((k * 7) % 5) - 2) * (shake / 2)]);
  }
  if (!closed) out.push(corners[n - 1]);
  return out;
}

test('a closed stroke with three straight sides is a triangle, facing as drawn', () => {
  const cases: [Point[], BraceDirection][] = [
    [[[100, 20], [180, 150], [20, 150]], 'up'],
    [[[20, 20], [180, 26], [95, 150]], 'down'],
    [[[20, 90], [160, 20], [160, 150]], 'left'],
    [[[20, 20], [170, 80], [24, 150]], 'right'],
  ];
  for (const [corners, direction] of cases) {
    const found = sketchedTriangle(byHand(corners, true));
    assert.ok(found, direction);
    assert.equal(found.direction, direction);
    assert.ok(Math.abs(found.width - 160) < 25 && Math.abs(found.height - 130) < 25, `${direction}: ${found.width} × ${found.height}`);
  }
  // Started on a corner and let go a little short of it: still three corners.
  const short = byHand([[100, 20], [180, 150], [20, 150]], true).slice(0, -2);
  assert.equal(sketchedTriangle(short)?.direction, 'up');
});

/** An upward triangle (120, 20 over 20..220, 190), each corner cut off `c` along its sides: six corners. */
function cornersCut(c: number): Point[] {
  const T: Point[] = [[120, 20], [220, 190], [20, 190]];
  const toward = (a: Point, b: Point): Point => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]); return [a[0] + ((b[0] - a[0]) * c) / d, a[1] + ((b[1] - a[1]) * c) / d]; };
  return T.flatMap((q, i): Point[] => [toward(q, T[(i + 2) % 3]), toward(q, T[(i + 1) % 3])]);
}
/** The same triangle with its point alone cut off `c` down its sides: four corners. */
const pointCut = (c: number): Point[] => { const f = c / Math.hypot(100, 170); return [[120 - 100 * f, 20 + 170 * f], [120 + 100 * f, 20 + 170 * f], [220, 190], [20, 190]]; };
/** The same triangle (its base `half` to each side), its sides bowed out by `b` at their middles; in, when under 0. */
function bowed(b: number, half = 100): Point[] {
  const T: Point[] = [[120, 20], [120 + half, 190], [120 - half, 190]];
  return T.flatMap((p, i): Point[] => {
    const q = T[(i + 1) % 3], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return Array.from({ length: 30 }, (_, j): Point => { const t = j / 30, k = (b * Math.sin(t * Math.PI)) / L; return [p[0] + (q[0] - p[0]) * t + (q[1] - p[1]) * k, p[1] + (q[1] - p[1]) * t - (q[0] - p[0]) * k]; });
  });
}
/** A right-angled triangle with equal sides, its base 160 long from 40, 100 and turned `deg` from level. */
function turned(deg: number): Point[] {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  return [[40, 100], [40 + 160 * c, 100 + 160 * s], [40 + 80 * c + 80 * s, 100 + 80 * s - 80 * c]];
}

test('what is in doubt is no triangle — each by one rule alone (the same shape just inside the rule is one)', () => {
  const circle = Array.from({ length: 60 }, (_, i): Point => [100 + 70 * Math.cos((i / 60) * 2 * Math.PI), 100 + 70 * Math.sin((i / 60) * 2 * Math.PI)]);
  const pairs: [string, Point[], Point[]][] = [
    // The base more than 15° from level and upright (its other sides 23° from them).
    ['base turned 22°', byHand(turned(22), true, 0), byHand(turned(10), true, 0)],
    // A corner under 25° (20° at its point; 31° is one).
    ['a sliver', byHand([[100, 20], [130, 190], [70, 190]], true), byHand([[100, 20], [147, 190], [53, 190]], true)],
    // Its point not over the middle of its base.
    ['a right triangle', byHand([[20, 20], [20, 150], [180, 150]], true), byHand([[80, 20], [20, 150], [180, 150]], true)],
    // A fourth side over a fifth of the longest (its point cut off: 45 of 200; 39 is the point drawn round).
    ['its point cut off', byHand(pointCut(44), true, 0), byHand(pointCut(38), true, 0)],
    // Corners made one that take too much of what the line holds (all three cut 20 back; 12 is a triangle).
    ['three corners cut', byHand(cornersCut(20), true, 0), byHand(cornersCut(12), true, 0)],
    // A side with a corner of its own (bowed 12 out; 8 is within the hand's shake).
    ['bowed sides', bowed(12), bowed(8)],
    // Three corners that hold over 1.25 times what the line holds (its sides bowed in by 7: 1.27; by 6: 1.22).
    ['sides bowed in', bowed(-7, 60), bowed(-6, 60)],
    // Under 12 high.
    ['too small', byHand([[15, 0], [30, 10], [0, 10]], true, 0, 2), byHand([[18, 0], [36, 12], [0, 12]], true, 0, 2)],
  ];
  for (const [name, none, one] of pairs) {
    assert.equal(sketchedTriangle(none), null, name);
    assert.ok(sketchedTriangle(one), `${name}: just inside the rule`);
  }
  assert.equal(sketchedTriangle(byHand([[20, 20], [180, 20], [180, 120], [20, 120]], true)), null, 'a box');
  assert.equal(sketchedTriangle(byHand([[100, 20], [180, 90], [100, 160], [20, 90]], true)), null, 'a diamond');
  assert.equal(sketchedTriangle(circle), null, 'a circle');
});

test('triangleFrom: the freeshape as a rectangle drawn as a triangle, with its id and style', () => {
  const hand = byHand([[20, 20], [180, 26], [95, 150]], true);
  const [ox, oy] = hand[0];
  const el: FreeshapeElement = { ...createElement('freeshape', 300 + ox, 200 + oy, { strokeColor: '#e03131', backgroundColor: '#ffc9c9' }), points: hand.map(([x, y]): Point => [x - ox, y - oy]) };
  const made = triangleFrom(el);
  assert.ok(made);
  assert.deepEqual([made.type, made.shape, made.direction, made.id, made.strokeColor, made.backgroundColor], ['rectangle', 'triangle', 'down', el.id, '#e03131', '#ffc9c9']);
  assert.ok(Math.abs(made.x - 320) < 6 && Math.abs(made.y - 220) < 8, `${made.x}, ${made.y}`);
  assert.ok(!('points' in made) && !('form' in made));
  // Facing up is the field left out.
  const up = triangleFrom({ ...el, points: byHand([[100, 20], [180, 150], [20, 150]], true).map(([x, y]): Point => [x - ox, y - oy]) });
  assert.ok(up && up.shape === 'triangle' && !('direction' in up));
  assert.equal(triangleFrom({ ...el, points: byHand([[0, 0], [160, 0], [160, 100], [0, 100]], true) }), null);
});

test('an open straight stroke is a line; one that bends or doubles back is none', () => {
  const line = sketchedLine(byHand([[20, 30], [220, 90]], false));
  assert.ok(line && !line.arrow && Math.hypot(line.from[0] - 20, line.from[1] - 30) < 4 && Math.hypot(line.to[0] - 220, line.to[1] - 90) < 4);
  const bowed: Point[] = Array.from({ length: 36 }, (_, i): Point => [20 + i * 6, 100 + 9 * Math.sin((i / 35) * Math.PI)]);
  assert.ok(sketchedLine(bowed), 'a little bowed');
  // Bowed by over 6% of its length (25 of 210; it is hardly longer for it), or shaking all the way along it (twice as long, never 9 off): none.
  assert.equal(sketchedLine(bowed.map(([x, y]): Point => [x, 100 + (y - 100) * (25 / 9)])), null, 'bowed');
  assert.equal(sketchedLine(byHand([[20, 30], [220, 90]], false, 6)), null, 'shaking');
  assert.equal(sketchedLine(byHand([[20, 30], [120, 30], [120, 130]], false)), null, 'an L');
  assert.equal(sketchedLine(byHand([[20, 30], [220, 30], [60, 31]], false)), null, 'back along itself');
  const arc = Array.from({ length: 40 }, (_, i): Point => [100 + 80 * Math.cos((i / 40) * Math.PI), 100 - 80 * Math.sin((i / 40) * Math.PI)]);
  assert.equal(sketchedLine(arc), null, 'an arc');
});

test('a line with its head drawn in the same stroke is an arrow to the head’s point', () => {
  // Out to one side, back to the point, out to the other.
  const there = sketchedLine(byHand([[20, 100], [220, 100], [195, 80], [220, 100], [195, 120]], false));
  assert.ok(there?.arrow);
  assert.ok(Math.hypot(there.to[0] - 220, there.to[1] - 100) < 5 && Math.hypot(there.from[0] - 20, there.from[1] - 100) < 4);
  // Out to one side and straight across to the other; drawn upward.
  const across = sketchedLine(byHand([[100, 220], [100, 40], [82, 66], [118, 66]], false));
  assert.ok(across?.arrow && Math.hypot(across.to[0] - 100, across.to[1] - 40) < 5);
  // To one side only (issue #74).
  const one = sketchedLine(byHand([[20, 100], [220, 100], [195, 80]], false));
  assert.ok(one?.arrow && Math.hypot(one.to[0] - 220, one.to[1] - 100) < 5 && Math.hypot(one.from[0] - 20, one.from[1] - 100) < 4);
  // With Shift the stroke is only its corners.
  assert.ok(sketchedLine([[20, 100], [220, 100], [195, 80]])?.arrow);
  // A head pointing forward, a head as long as the line: none.
  assert.equal(sketchedLine(byHand([[20, 100], [220, 100], [245, 80], [220, 100], [245, 120]], false)), null, 'forward');
  assert.equal(sketchedLine(byHand([[20, 100], [120, 100], [40, 60], [120, 100], [40, 140]], false)), null, 'too long');
  // A head gone over again and again (seven corners) is a scribble; over once more (six) it is a head.
  const again: Point[] = [[20, 100], [220, 100], [195, 80], [220, 100], [195, 120], [220, 100], [195, 80]];
  assert.equal(sketchedLine(byHand(again, false, 0)), null, 'a scribble');
  assert.ok(sketchedLine(byHand(again.slice(0, 6), false, 0))?.arrow, 'gone over once');
  // A head under 6 long is the hand's shake at the end of a line, not a head.
  const tiny = (d: number): Point[] => byHand([[20, 100], [90, 100], [90 - d, 100 - d], [90, 100], [90 - d, 100 + d]], false, 0, 1);
  assert.equal(sketchedLine(tiny(3.8)), null, 'a head 5 long');
  assert.ok(sketchedLine(tiny(6))?.arrow, 'a head 8 long');
});

test('a ＜ drawn on a line’s end is its head; elsewhere, or facing away, it is none', () => {
  const tip: Point = [220, 100], back: Point = [20, 100];
  const head = byHand([[196, 82], [221, 101], [197, 119]], false, 1);
  assert.equal(isArrowhead(head, tip, back, 16), true);
  assert.equal(isArrowhead(byHand([[196, 82], [221, 101], [197, 119]], false, 4), tip, back, 16), true, 'a shaky hand');
  assert.equal(isArrowhead(head, back, tip, 16), false, 'the other end is far');
  assert.equal(isArrowhead(head.map(([x, y]): Point => [x - 40, y]), tip, back, 16), false, 'away from the end');
  assert.equal(isArrowhead(byHand([[244, 82], [221, 101], [245, 119]], false, 1), tip, back, 16), false, 'opening forward');
  assert.equal(isArrowhead(byHand([[196, 82], [221, 101]], false, 1), tip, back, 16), false, 'one stroke');
  assert.equal(isArrowhead(byHand([[196, 82], [221, 101], [197, 86]], false, 1), tip, back, 16), false, 'both on one side');
  assert.equal(isArrowhead(byHand([[196, 82], [221, 101], [197, 119], [221, 101], [196, 82]], false, 1), tip, back, 16), false, 'gone over again: a scribble');
  // Its two strokes are 6 long at least.
  const small = (d: number): Point[] => byHand([[220 - d, 100 - d * 0.4], [220, 100], [220 - d, 100 + d * 0.4]], false, 0, 1);
  assert.equal(isArrowhead(small(5.2), tip, back, 16), false, 'strokes 5.6 long');
  assert.equal(isArrowhead(small(7), tip, back, 16), true, 'strokes 7.5 long');
  // Within reach of the end: 16 away is, 17 is not.
  const away = (d: number): Point[] => head.map(([x, y]): Point => [x, y + d]);
  assert.deepEqual([isArrowhead(away(12), tip, back, 16), isArrowhead(away(19), tip, back, 16)], [true, false]);
});

test('headedLine: the line whose bare end the ＜ is on; an end with its head, an elbow or a curve takes none; a far line is no one’s', () => {
  const line = { ...sizeFromDrag(createElement('line', 20, 100), 20, 100, 220, 100), id: 'l' };
  const head = byHand([[196, 82], [221, 101], [197, 119]], false, 1);
  const tail = byHand([[44, 82], [19, 99], [45, 119]], false, 1);
  assert.deepEqual(headedLine([line], head, 16), { id: 'l', end: 'end', there: false });
  assert.deepEqual(headedLine([line], tail, 16), { id: 'l', end: 'start', there: false });
  const arrow = withHead(line, 'end');
  assert.deepEqual([arrow.type, arrow.endArrowhead, arrow.startArrowhead], ['arrow', 'triangle', null]);
  const both = withHead(arrow, 'start');
  assert.deepEqual([both.type, both.endArrowhead, both.startArrowhead], ['arrow', 'triangle', 'triangle']);
  // An end that has its head: the stroke is that line's, and nothing is to be added. Each end by itself.
  assert.deepEqual(headedLine([arrow], head, 16), { id: 'l', end: 'end', there: true });
  assert.deepEqual(headedLine([arrow], tail, 16), { id: 'l', end: 'start', there: false });
  const back = withHead(line, 'start');
  assert.deepEqual(headedLine([back], tail, 16), { id: 'l', end: 'start', there: true });
  assert.deepEqual(headedLine([back], head, 16), { id: 'l', end: 'end', there: false });
  // A ● at an end is that end's own: it stays when the other end gets its head, and takes no head itself.
  const dotted = { ...line, startArrowhead: 'dot' as const, arrowheadSize: 'large' as const };
  assert.deepEqual(headedLine([dotted], tail, 16), { id: 'l', end: 'start', there: true });
  assert.deepEqual(headedLine([dotted], head, 16), { id: 'l', end: 'end', there: false });
  assert.deepEqual(withHead(dotted, 'end'), { ...dotted, type: 'arrow', endArrowhead: 'triangle' });
  // An elbow, and a curve shaped by its points: theirs too, and nothing to add.
  assert.deepEqual(headedLine([{ ...line, route: 'elbow' }], head, 16), { id: 'l', end: 'end', there: true });
  assert.deepEqual(headedLine([{ ...line, route: 'curve', handles: [[0, 0, 40, 0], [-40, 0, 0, 0]] }], head, 16), { id: 'l', end: 'end', there: true });
  // The topmost line with that end; a line elsewhere, or a box, is none.
  assert.equal(headedLine([{ ...line, id: 'under' }, line], head, 16)?.id, 'l');
  assert.equal(headedLine([{ ...line, y: 160 }], head, 16), null);
  assert.equal(headedLine([createElement('rectangle', 200, 80)], head, 16), null);
  // A turned line: its end is where it is seen (turned a quarter round its middle, 120, 100: its end at 120, 200).
  const upright = { ...line, angle: Math.PI / 2 };
  const below = byHand([[102, 176], [121, 201], [139, 177]], false, 1);
  assert.deepEqual(headedLine([upright], below, 16), { id: 'l', end: 'end', there: false });
  assert.equal(headedLine([upright], head, 16), null, 'not where it would be unturned');
  assert.equal(headedLine([line], below, 16), null);
});

test('headedLine: a bent line’s short last part is what its head is on', () => {
  const bent = { ...createElement('line', 0, 0), id: 'b', width: 200, height: 40, points: [[0, 0], [200, 0], [200, 40]] as Point[] };
  const mirrored = { ...bent, points: [...bent.points].reverse() };
  for (const d of [9, 12]) { // 12 and 17 long
    const head = byHand([[200 - d, 40 - d], [200, 40], [200 + d, 40 - d]], false, 0, 1);
    assert.deepEqual(headedLine([bent], head, 16), { id: 'b', end: 'end', there: false }, `end, ${d}`);
    assert.deepEqual(headedLine([mirrored], head, 16), { id: 'b', end: 'start', there: false }, `start, ${d}`);
  }
});

test('headedLine: where two ends meet, the bare one takes the head, whichever line is on top', () => {
  const under = { ...sizeFromDrag(createElement('line', 20, 100), 20, 100, 220, 100), id: 'under' };
  const head = byHand([[196, 82], [221, 101], [197, 119]], false, 1);
  const top = { ...sizeFromDrag(createElement('line', 20, 80), 20, 80, 220, 100), id: 'top' };
  for (const over of [withHead(top, 'end'), { ...top, route: 'elbow' as const }]) {
    assert.deepEqual(headedLine([under, over], head, 16), { id: 'under', end: 'end', there: false });
  }
  // Both have theirs: the topmost's, and nothing to add.
  assert.deepEqual(headedLine([withHead(under, 'end'), withHead(top, 'end')], head, 16), { id: 'top', end: 'end', there: true });
});

test('the triangle shape: drawn, connected and labelled inside its box, whichever way it faces', () => {
  const box = { x: 100, y: 50, width: 140, height: 120 };
  const seen = new Set<string>();
  for (const direction of ['up', 'down', 'left', 'right'] as const) {
    const outline = shapeOutline('triangle', box, direction);
    assert.equal(outline.length, 3);
    for (const [x, y] of outline) assert.ok(x >= 100 && x <= 240 && y >= 50 && y <= 170);
    assert.ok(insidePolygon(170, 110, outline), `${direction}: the centre is inside`);
    const text = shapeTextBox('triangle', box, direction);
    for (const [x, y] of [[text.x, text.y], [text.x + text.width, text.y], [text.x + text.width, text.y + text.height], [text.x, text.y + text.height]]) {
      assert.ok(insidePolygon(x, y, outline) || outline.some((_, i) => Math.abs((outline[(i + 1) % 3][0] - outline[i][0]) * (y - outline[i][1]) - (outline[(i + 1) % 3][1] - outline[i][1]) * (x - outline[i][0])) < 1), `${direction}: text inside`);
    }
    seen.add(shapeParts('triangle', box, direction)[0].d);
  }
  assert.equal(seen.size, 4);
  assert.equal(shapeParts('triangle', box)[0].d, shapeParts('triangle', box, 'up')[0].d);
});

const ctx = { measure: (t: string, size: number) => t.length * size * 0.6, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font' };

test('a triangle through operations and a file: made, turned, described, saved and read', () => {
  const made = applyOps([], [{ op: 'create', element: { type: 'triangle', key: 't', x: 0, y: 0, labels: { center: '注意' }, direction: 'down' } }], ctx);
  assert.ok(made.ok);
  const el = made.elements[0];
  assert.ok(el.type === 'rectangle' && el.shape === 'triangle' && el.direction === 'down' && el.labels?.center === '注意');
  assert.deepEqual(describeScene(made.elements, 0).elements.map((e) => [e.type, e.direction]), [['triangle', 'down']]);
  const read = parse(serialize(made.elements, {}));
  assert.ok(read.ok);
  assert.deepEqual(read.elements, made.elements);
  // Up is the field left out; an unknown direction is refused; another shape has none.
  const up = applyOps(made.elements, [{ op: 'update', id: 't', set: { direction: 'up' } }], ctx);
  assert.ok(up.ok && !('direction' in up.elements[0]));
  assert.equal(applyOps(made.elements, [{ op: 'update', id: 't', set: { direction: 'north' } }], ctx).ok, false);
  const box = applyOps(made.elements, [{ op: 'update', id: 't', set: { shape: 'rectangle' } }], ctx);
  assert.ok(box.ok && !('direction' in box.elements[0]) && !('shape' in box.elements[0]));
  // In a diagram, by its shape; a file's direction on another shape is dropped.
  const drawn = applyOps([], [{ op: 'diagram', nodes: [{ key: 'a', label: 'A', shape: 'triangle' }, { key: 'b', label: 'B' }], edges: [{ from: 'a', to: 'b' }] }], ctx);
  assert.ok(drawn.ok && drawn.elements.some((e) => e.type === 'rectangle' && e.shape === 'triangle'));
  // The shape and its direction in one set, on a box of another shape; and in a diagram's node, new or known.
  const boxed = applyOps([], [{ op: 'create', element: { type: 'rectangle', key: 'r', x: 0, y: 0 } }, { op: 'update', id: 'r', set: { shape: 'triangle', direction: 'left' } }], ctx);
  assert.ok(boxed.ok && boxed.elements[0].type === 'rectangle' && boxed.elements[0].shape === 'triangle' && boxed.elements[0].direction === 'left');
  assert.equal(applyOps([], [{ op: 'create', element: { type: 'rectangle', key: 'r', x: 0, y: 0 } }, { op: 'update', id: 'r', set: { shape: 'hexagon', direction: 'left' } }], ctx).ok, false, 'a hexagon has none');
  const facing = (els: readonly DrawElement[], key: string) => { const e = els.find((x) => x.key === key); return e?.type === 'rectangle' ? [e.shape, e.direction] : null; };
  const first = applyOps([], [{ op: 'diagram', nodes: [{ key: 'a', label: 'A', shape: 'triangle', direction: 'right' }, { key: 'b', label: 'B' }], edges: [{ from: 'a', to: 'b' }] }], ctx);
  assert.ok(first.ok);
  assert.deepEqual([facing(first.elements, 'a'), facing(first.elements, 'b')], [['triangle', 'right'], [undefined, undefined]]);
  const again = applyOps(first.elements, [{ op: 'diagram', layout: 'keep', nodes: [{ key: 'a', direction: 'down' }, { key: 'b', shape: 'triangle', direction: 'left' }] }], ctx);
  assert.ok(again.ok);
  assert.deepEqual([facing(again.elements, 'a'), facing(again.elements, 'b')], [['triangle', 'down'], ['triangle', 'left']]);
  assert.equal(applyOps(first.elements, [{ op: 'diagram', layout: 'keep', nodes: [{ key: 'b', direction: 'left' }] }], ctx).ok, false, 'a rectangle has none');
  const odd = parse(JSON.stringify({ type: 'konai-draw', version: 2, elements: [{ ...el, shape: 'hexagon' }], appState: {}, files: {} }));
  assert.ok(odd.ok && !('direction' in odd.elements[0]));
});
