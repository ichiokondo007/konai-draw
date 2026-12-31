import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_STYLE, createElement, sizeFromDrag } from '../src/core/elements.ts';
import { insidePolygon } from '../src/core/hit.ts';
import { applyOps, describeScene } from '../src/core/ops.ts';
import { parse, serialize } from '../src/core/scene.ts';
import { shapeOutline, shapeParts, shapeTextBox } from '../src/core/shapes.ts';
import { headedLine, isArrowhead, sketchedLine, sketchedTriangle, triangleFrom, withHead } from '../src/core/sketch.ts';
import type { BraceDirection, FreeshapeElement, Point } from '../src/core/types.ts';

/** The way through `corners` as a hand draws it: points about 6 apart, a little shaky; `closed` goes back to the start. */
function byHand(corners: readonly Point[], closed: boolean, shake = 2): Point[] {
  const out: Point[] = [];
  const n = corners.length;
  let k = 0;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = corners[i], b = corners[(i + 1) % n];
    const m = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 6));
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

test('what is in doubt is no triangle: a box, a circle, a right triangle, a tilted one, a sliver, bulging sides', () => {
  const circle = Array.from({ length: 60 }, (_, i): Point => [100 + 70 * Math.cos((i / 60) * 2 * Math.PI), 100 + 70 * Math.sin((i / 60) * 2 * Math.PI)]);
  const bulging = Array.from({ length: 60 }, (_, i): Point => { const t = (i / 60) * 2 * Math.PI, r = 70 + 12 * Math.cos(3 * t); return [100 + r * Math.sin(t), 100 - r * Math.cos(t)]; });
  const none: [string, Point[]][] = [
    ['box', byHand([[20, 20], [180, 20], [180, 120], [20, 120]], true)],
    ['diamond', byHand([[100, 20], [180, 90], [100, 160], [20, 90]], true)],
    ['circle', circle],
    ['right triangle', byHand([[20, 20], [20, 150], [180, 150]], true)],
    ['tilted', byHand([[20, 60], [156, 123], [60, 170]], true)],
    ['sliver', byHand([[20, 100], [200, 92], [200, 108]], true)],
    ['bulging sides', bulging],
  ];
  for (const [name, points] of none) assert.equal(sketchedTriangle(points), null, name);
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
  assert.equal(triangleFrom({ ...el, points: byHand([[0, 0], [160, 0], [160, 100], [0, 100]], true) }), null);
});

test('an open straight stroke is a line; one that bends or doubles back is none', () => {
  const line = sketchedLine(byHand([[20, 30], [220, 90]], false));
  assert.ok(line && !line.arrow && Math.hypot(line.from[0] - 20, line.from[1] - 30) < 4 && Math.hypot(line.to[0] - 220, line.to[1] - 90) < 4);
  const bowed = Array.from({ length: 36 }, (_, i): Point => [20 + i * 6, 100 + 9 * Math.sin((i / 35) * Math.PI)]);
  assert.ok(sketchedLine(bowed), 'a little bowed');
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
  // One side only (a tick), a head pointing forward, a head as long as the line: none.
  assert.equal(sketchedLine(byHand([[20, 100], [220, 100], [195, 80]], false)), null, 'one side');
  assert.equal(sketchedLine(byHand([[20, 100], [220, 100], [245, 80], [220, 100], [245, 120]], false)), null, 'forward');
  assert.equal(sketchedLine(byHand([[20, 100], [120, 100], [40, 60], [120, 100], [40, 140]], false)), null, 'too long');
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
});

test('headedLine: the line whose bare end the ＜ is on becomes an arrow; a headed end, an elbow or a far line is left', () => {
  const line = { ...sizeFromDrag(createElement('line', 20, 100), 20, 100, 220, 100), id: 'l' };
  const head = byHand([[196, 82], [221, 101], [197, 119]], false, 1);
  assert.deepEqual(headedLine([line], head, 16), { id: 'l', end: 'end' });
  const tail = byHand([[44, 82], [19, 99], [45, 119]], false, 1);
  assert.deepEqual(headedLine([line], tail, 16), { id: 'l', end: 'start' });
  const arrow = withHead(line, 'end');
  assert.deepEqual([arrow.type, arrow.endArrowhead, arrow.startArrowhead], ['arrow', 'arrow', null]);
  assert.equal(headedLine([arrow], head, 16), null, 'it has a head there');
  assert.equal(headedLine([{ ...line, route: 'elbow' }], head, 16), null);
  assert.equal(headedLine([{ ...line, y: 160 }], head, 16), null);
  assert.equal(headedLine([createElement('rectangle', 200, 80)], head, 16), null);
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
  const odd = parse(JSON.stringify({ type: 'konai-draw', version: 2, elements: [{ ...el, shape: 'hexagon' }], appState: {}, files: {} }));
  assert.ok(odd.ok && !('direction' in odd.elements[0]));
});
