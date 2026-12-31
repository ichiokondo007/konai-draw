import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, createImageElement, sizeFromDrag } from '../src/core/elements.ts';
import {
  BIND_GAP, SMALL_TARGET, isBindable, bindableAt, edgePoint, updateBoundArrows, unbindMissing, remapBindings,
  endPoints, bindingOf, moveEnd, bindEnd, unbindUnmoved, sidePoint, turnedSide,
} from '../src/core/bindings.ts';
import { parse, serialize, DEFAULT_APP_STATE } from '../src/core/scene.ts';
import { createNote } from '../src/core/wrap.ts';
import type { DrawElement, LinearElement, Point, ShapeElement, ShapeType } from '../src/core/types.ts';

const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const nearPoint = (p: Point | null, q: Point, eps = 1e-6) => {
  assert.ok(p, `expected a point near ${q}`);
  assert.ok(near(p[0], q[0], eps) && near(p[1], q[1], eps), `${p} is not near ${q}`);
};
const shape = (type: ShapeType, id: string, x: number, y: number, w: number, h: number, o: Partial<ShapeElement> = {}): ShapeElement => (
  { ...sizeFromDrag(createElement(type, 0, 0), x, y, x + w, y + h), id, ...o }
);
const arrow = (id: string, pts: Point[], o: Partial<LinearElement> = {}): LinearElement => {
  const [x0, y0] = pts[0];
  return { ...createElement('arrow', x0, y0), id, x: x0, y: y0, points: pts.map(([x, y]): Point => [x - x0, y - y0]), ...o };
};
/** Absolute positions of a linear element's points (its angle is ignored: the tests check it is 0). */
const absPoints = (el: DrawElement): Point[] => {
  assert.ok(el.type === 'arrow' || el.type === 'line');
  return el.points.map(([px, py]): Point => [el.x + px, el.y + py]);
};
const bind = (elementId: string) => ({ elementId });

test('createElement gives lines and arrows two empty ends', () => {
  for (const type of ['line', 'arrow'] as const) {
    const el = createElement(type, 0, 0);
    assert.equal(el.startBinding, null);
    assert.equal(el.endBinding, null);
  }
});

test('isBindable: shapes, pictures, notes, tables and Mermaid diagrams, not lines, strokes or texts', () => {
  const kinds: DrawElement[] = [
    createElement('rectangle', 0, 0), createElement('diamond', 0, 0), createElement('ellipse', 0, 0), createImageElement('f', 0, 0, 1, 1),
    createNote(0, 0, {}, 0),
    createElement('line', 0, 0), createElement('arrow', 0, 0), createElement('freedraw', 0, 0), createElement('text', 0, 0),
  ];
  assert.deepEqual(kinds.map(isBindable), [true, true, true, true, true, false, false, false, false]);
});

test('notes bind like rectangles: anywhere inside a small one, near the outline of a bigger one, and arrows follow them', () => {
  const small = { ...createNote(0, 0, {}, 0), id: 'small', width: 150, height: 150, minHeight: 150 };
  assert.equal(bindableAt([small], [75, 75], 8), small);
  assert.equal(bindableAt([small], [155, 75], 8), small);
  // A default note (200 square) is above SMALL_TARGET: only near its outline.
  const n = { ...createNote(0, 0, {}, 0), id: 'n' };
  assert.ok(Math.min(n.width, n.height) > SMALL_TARGET);
  assert.equal(bindableAt([n], [100, 100], 8), null);
  assert.equal(bindableAt([n], [196, 100], 8), n);
  assert.equal(bindableAt([n], [205, 100], 8), n);
  nearPoint(edgePoint(n, [400, 100], BIND_GAP), [200 + BIND_GAP, 100]);
  // The note grows downward: an arrow bound to it follows.
  const a = arrow('a', [[100, 300], [100, 400]], { startBinding: bind('n') });
  const [, moved] = updateBoundArrows([{ ...n, height: 260 }, a]);
  nearPoint(absPoints(moved)[0], [100, 260 + BIND_GAP]);
});

test('bindableAt: inside a transparent shape, and a little outside its edge', () => {
  const r = shape('rectangle', 'r', 0, 0, 100, 50);
  assert.equal(r.backgroundColor, 'transparent');
  assert.equal(bindableAt([r], [50, 25], 8), r);
  assert.equal(bindableAt([r], [106, 25], 8), r);
  assert.equal(bindableAt([r], [110, 25], 8), null);
  // A corner is measured by distance, not as a square.
  assert.equal(bindableAt([r], [105, 55], 8), r);
  assert.equal(bindableAt([r], [107, 57], 8), null);
});

test('bindableAt: the outlines of diamonds and ellipses, not their boxes', () => {
  const d = shape('diamond', 'd', 0, 0, 100, 100);
  const e = shape('ellipse', 'e', 200, 0, 100, 100);
  assert.equal(bindableAt([d, e], [10, 10], 4), null);
  assert.equal(bindableAt([d, e], [50, 50], 4), d);
  assert.equal(bindableAt([d, e], [205, 5], 4), null);
  assert.equal(bindableAt([d, e], [250, 50], 4), e);
  assert.equal(bindableAt([d, e], [250, -5], 8), e);
});

test('bindableAt: a turned rectangle in its own frame', () => {
  const r = shape('rectangle', 'r', 0, 40, 100, 20, { angle: Math.PI / 2 }); // stands upright round (50, 50)
  assert.equal(bindableAt([r], [50, 5], 4), r);
  assert.equal(bindableAt([r], [5, 50], 4), null);
});

test('bindableAt: never lines, arrows, pen strokes or text', () => {
  const els: DrawElement[] = [
    sizeFromDrag(createElement('line', 0, 0), 0, 0, 100, 100), { ...createElement('text', 0, 0), text: 'a', width: 100, height: 100 },
  ];
  assert.equal(bindableAt(els, [50, 50], 8), null);
});

test('bindableAt: the smallest shape under the point wins, nested or not', () => {
  const frame = shape('rectangle', 'frame', 0, 0, 400, 300);
  const device = shape('ellipse', 'device', 50, 50, 60, 40);
  assert.equal(bindableAt([frame, device], [80, 70], 8), device);
  // Even when the big one is drawn on top.
  assert.equal(bindableAt([device, frame], [80, 70], 8), device);
  // A big frame binds only near its outline (owner's rule, 2026-11-29): its middle is free for labels.
  assert.equal(bindableAt([frame, device], [300, 200], 8), null);
  assert.equal(bindableAt([frame, device], [300, 295], 8), frame);
});

test('bindableAt: a big target binds only near its outline, a small one anywhere inside', () => {
  // A screenshot: arrows pointing at something inside it must not snap to its edge.
  const shot = createImageElement('f', 0, 0, 1000, 600);
  assert.equal(bindableAt([shot], [500, 300], 8), null);
  assert.equal(bindableAt([shot], [994, 300], 8), shot);
  assert.equal(bindableAt([shot], [1006, 300], 8), shot);
  assert.equal(bindableAt([shot], [500, 5], 8), shot);
  // Big diamonds and ellipses: inside, but near the outline.
  const d = shape('diamond', 'd', 0, 0, 400, 400);
  assert.equal(bindableAt([d], [200, 200], 8), null);
  assert.equal(bindableAt([d], [200, 8], 8), d);
  const e = shape('ellipse', 'e', 0, 0, 400, 400);
  assert.equal(bindableAt([e], [200, 200], 8), null);
  assert.equal(bindableAt([e], [200, 6], 8), e);
  // Icon-sized targets (shorter side up to SMALL_TARGET) bind anywhere inside.
  const icon = createImageElement('g', 0, 0, SMALL_TARGET, 600);
  assert.equal(bindableAt([icon], [SMALL_TARGET / 2, 300], 8), icon);
  const wide = createImageElement('h', 0, 0, SMALL_TARGET + 1, 600);
  assert.equal(bindableAt([wide], [(SMALL_TARGET + 1) / 2, 300], 8), null);
});

test('edgePoint: rectangle edge toward the other point, gap outward', () => {
  const r = shape('rectangle', 'r', 0, 0, 100, 50);
  nearPoint(edgePoint(r, [300, 25], 0), [100, 25]);
  nearPoint(edgePoint(r, [300, 25], 4), [104, 25]);
  nearPoint(edgePoint(r, [50, -100], 0), [50, 0]);
  // Diagonal: the ray from (50, 25) toward (150, 125) leaves through the bottom side at y = 50.
  nearPoint(edgePoint(r, [150, 125], 0), [75, 50]);
});

test('edgePoint: diamond edge', () => {
  const d = shape('diamond', 'd', 0, 0, 100, 100);
  nearPoint(edgePoint(d, [300, 50], 0), [100, 50]);
  // Toward the corner direction (1, 1): |dx|/50 + |dy|/50 = 1 at dx = dy = 25.
  nearPoint(edgePoint(d, [200, 200], 0), [75, 75]);
});

test('edgePoint: ellipse edge', () => {
  const e = shape('ellipse', 'e', 0, 0, 200, 100);
  nearPoint(edgePoint(e, [100, 300], 0), [100, 100]);
  nearPoint(edgePoint(e, [-50, 50], 2), [-2, 50]);
  const k = 1 / Math.SQRT2; // direction (1, 1) on rx 100, ry 50: t = 1 / hypot(1/100, 1/50)
  const t = 1 / Math.hypot(1 / 100, 1 / 50);
  nearPoint(edgePoint(e, [100 + 500, 50 + 500], 0), [100 + t, 50 + t]);
  nearPoint(edgePoint(e, [100 + 500, 50 + 500], 3), [100 + t + 3 * k, 50 + t + 3 * k]);
});

test('edgePoint: a picture is a rectangle', () => {
  const img = { ...createImageElement('f', 0, 0, 80, 40), id: 'img' };
  nearPoint(edgePoint(img, [40, 500], 0), [40, 40]);
});

test('edgePoint: a turned rectangle meets its turned edge', () => {
  // 100 x 20 round (50, 50), turned a quarter: on screen it spans x 40..60, y 0..100.
  const r = shape('rectangle', 'r', 0, 40, 100, 20, { angle: Math.PI / 2 });
  nearPoint(edgePoint(r, [50, 300], 0), [50, 100]);
  nearPoint(edgePoint(r, [300, 50], 0), [60, 50]);
  nearPoint(edgePoint(r, [300, 50], 5), [65, 50]);
});

test('edgePoint: null when the point to aim from is inside the target', () => {
  const r = shape('rectangle', 'r', 0, 0, 100, 50);
  assert.equal(edgePoint(r, [50, 25], 4), null);
  assert.equal(edgePoint(r, [90, 10], 4), null);
  const e = shape('ellipse', 'e', 0, 0, 100, 100);
  assert.notEqual(edgePoint(e, [95, 95], 4), null); // inside the box, outside the ellipse
});

test('updateBoundArrows: both ends aim at each other\'s centre', () => {
  const a = shape('rectangle', 'a', 0, 0, 100, 100);
  const b = shape('ellipse', 'b', 300, 0, 100, 100);
  const arr = arrow('arr', [[10, 80], [320, 20]], { startBinding: bind('a'), endBinding: bind('b') });
  const out = updateBoundArrows([a, b, arr]);
  assert.equal(out[0], a);
  assert.equal(out[1], b);
  const pts = absPoints(out[2]);
  nearPoint(pts[0], [100 + BIND_GAP, 50]);
  nearPoint(pts[1], [300 - BIND_GAP, 50]);
  const moved = out[2];
  assert.ok(moved.type === 'arrow');
  assert.deepEqual(moved.points[0], [0, 0]);
  assert.ok(near(moved.width, 200 - 2 * BIND_GAP) && near(moved.height, 0));
  assert.deepEqual([moved.startBinding, moved.endBinding], [bind('a'), bind('b')]);
});

test('updateBoundArrows: one end aims at the other, free end stays', () => {
  const a = shape('rectangle', 'a', 0, 0, 100, 100);
  const arr = arrow('arr', [[50, 50], [300, 50]], { startBinding: bind('a'), endBinding: null });
  const pts = absPoints(updateBoundArrows([a, arr])[1]);
  nearPoint(pts[0], [100 + BIND_GAP, 50]);
  nearPoint(pts[1], [300, 50]);
  const back = arrow('back', [[300, 50], [50, 50]], { startBinding: null, endBinding: bind('a') });
  const bpts = absPoints(updateBoundArrows([a, back])[1]);
  nearPoint(bpts[0], [300, 50]);
  nearPoint(bpts[1], [100 + BIND_GAP, 50]);
});

test('updateBoundArrows: follows a moved and a turned target', () => {
  const a = shape('rectangle', 'a', 0, 0, 100, 100);
  const arr = arrow('arr', [[300, 50], [100 + BIND_GAP, 50]], { endBinding: bind('a'), startBinding: null });
  // Moved down to y 200..300: the ray from its centre (50, 250) toward (300, 50) leaves the right side at (100, 210).
  const moved = { ...a, y: 200 };
  const k = BIND_GAP / Math.hypot(250, 200);
  nearPoint(absPoints(updateBoundArrows([moved, arr])[1])[1], [100 + 250 * k, 210 - 200 * k]);
  const turned = shape('rectangle', 't', 0, 40, 100, 20, { angle: Math.PI / 2 });
  const toT = arrow('toT', [[300, 50], [200, 50]], { endBinding: bind('t'), startBinding: null });
  nearPoint(absPoints(updateBoundArrows([turned, toT])[1])[1], [60 + BIND_GAP, 50]);
});

test('updateBoundArrows: an end whose aim is inside its target stays where it is', () => {
  const a = shape('rectangle', 'a', 0, 0, 100, 100);
  const b = shape('rectangle', 'b', 40, 40, 100, 100); // b's centre (90, 90) is inside a, and a's centre inside b
  const arr = arrow('arr', [[-20, 10], [170, 160]], { startBinding: bind('a'), endBinding: bind('b') });
  const out = updateBoundArrows([a, b, arr]);
  assert.equal(out[2], arr);
});

test('updateBoundArrows: a three-point line moves only its ends, each aiming at its neighbour', () => {
  const a = shape('rectangle', 'a', 0, 0, 100, 100);
  const b = shape('rectangle', 'b', 300, 0, 100, 100);
  const arr = arrow('arr', [[50, 50], [200, 300], [350, 50]], { startBinding: bind('a'), endBinding: bind('b') });
  const pts = absPoints(updateBoundArrows([a, b, arr])[2]);
  nearPoint(pts[1], [200, 300]);
  // From (200, 300) toward (50, 50) the ray meets a's bottom side y = 100 at x = 50 + 150 * (50 / 250).
  const k = BIND_GAP / Math.hypot(150, 250);
  nearPoint(pts[0], [80 + 150 * k, 100 + 250 * k]);
  nearPoint(pts[2], [320 - 150 * k, 100 + 250 * k]);
});

test('updateBoundArrows: a bound arrow\'s angle is folded into its points', () => {
  const a = shape('rectangle', 'a', 0, 0, 100, 100);
  // Drawn from (200, 0) to (200, 100) and turned a quarter round (200, 50): it lies from (250, 50) to (150, 50).
  const arr = arrow('arr', [[200, 0], [200, 100]], { angle: Math.PI / 2, endBinding: bind('a'), startBinding: null });
  const out = updateBoundArrows([a, arr])[1];
  assert.equal(out.angle, 0);
  const pts = absPoints(out);
  nearPoint(pts[0], [250, 50]);
  nearPoint(pts[1], [100 + BIND_GAP, 50]);
});

test('updateBoundArrows: unchanged elements are the same objects', () => {
  const a = shape('rectangle', 'a', 0, 0, 100, 100);
  const free = arrow('free', [[0, 200], [100, 200]]);
  const turnedFree = arrow('tf', [[0, 300], [100, 300]], { angle: 1 });
  const missing = arrow('m', [[0, 400], [100, 400]], { startBinding: bind('gone'), endBinding: null });
  const bound = arrow('b', [[300, 50], [200, 50]], { endBinding: bind('a'), startBinding: null });
  const once = updateBoundArrows([a, free, turnedFree, missing, bound]);
  assert.equal(once[1], free);
  assert.equal(once[2], turnedFree);
  assert.equal(once[3], missing);
  assert.notEqual(once[4], bound);
  const twice = updateBoundArrows(once);
  twice.forEach((el, i) => assert.equal(el, once[i]));
});

test('unbindMissing: drops ends whose target is gone or cannot be bound', () => {
  const a = shape('rectangle', 'a', 0, 0, 100, 100);
  const t = { ...createElement('text', 0, 0), id: 't', text: 'x' };
  const keep = arrow('keep', [[0, 0], [1, 1]], { startBinding: bind('a'), endBinding: null });
  const gone = arrow('gone', [[0, 0], [1, 1]], { startBinding: bind('nope'), endBinding: bind('a') });
  const toText = arrow('toText', [[0, 0], [1, 1]], { startBinding: bind('t'), endBinding: bind('keep') });
  const same = arrow('same', [[0, 0], [1, 1]], { startBinding: bind('a'), endBinding: bind('a') });
  const out = unbindMissing([a, t, keep, gone, toText, same]);
  assert.equal(out[0], a);
  assert.equal(out[2], keep);
  const ends = out.slice(3).map((el) => (el.type === 'arrow' ? [el.startBinding, el.endBinding] : []));
  // A text takes no end; another line does (a wire on a rail, see tests/bus.test.ts).
  assert.deepEqual(ends, [[null, bind('a')], [null, bind('keep')], [bind('a'), null]]);
});

test('remapBindings: copies bind to the copied targets, other ends come loose', () => {
  const a = shape('rectangle', 'a2', 0, 0, 100, 100);
  const arr = arrow('arr2', [[0, 0], [1, 1]], { startBinding: bind('a'), endBinding: bind('b') });
  const plain = shape('ellipse', 'e2', 0, 0, 10, 10);
  const out = remapBindings([a, arr, plain], new Map([['a', 'a2'], ['arr', 'arr2'], ['e', 'e2']]));
  assert.equal(out[0], a);
  assert.equal(out[2], plain);
  const moved = out[1];
  assert.ok(moved.type === 'arrow');
  assert.deepEqual([moved.startBinding, moved.endBinding], [bind('a2'), null]);
  const loose = remapBindings([arr], new Map())[0];
  assert.ok(loose.type === 'arrow');
  assert.deepEqual([loose.startBinding, loose.endBinding], [null, null]);
});

test('parse keeps only bindings to bindable targets in the same file', () => {
  const a = shape('rectangle', 'a', 0, 0, 100, 100);
  const b = shape('diamond', 'b', 300, 0, 100, 100);
  const good = arrow('good', [[100, 50], [300, 50]], { startBinding: bind('a'), endBinding: bind('b') });
  const raw = JSON.parse(serialize([a, b, good], DEFAULT_APP_STATE));
  const r = parse(JSON.stringify(raw));
  assert.ok(r.ok);
  assert.deepEqual(r.elements[2], good);
  const ends = (els: readonly unknown[]) => {
    const r2 = parse(JSON.stringify({ ...raw, elements: [a, b, { type: 'text', id: 't', x: 0, y: 0, text: 'x' }, ...els] }));
    assert.ok(r2.ok);
    return r2.elements.slice(3).map((el) => (el.type === 'arrow' || el.type === 'line' ? [el.startBinding, el.endBinding] : el.type));
  };
  const base = { type: 'arrow', x: 0, y: 0, points: [[0, 0], [10, 0]] };
  assert.deepEqual(ends([
    { ...base, startBinding: { elementId: 5 }, endBinding: 'a' },
    { ...base, startBinding: { elementId: 'missing' }, endBinding: { elementId: 't' } },
    { ...base, startBinding: { elementId: 'a', extra: 1 }, endBinding: { elementId: 'a' } },
    { ...base, type: 'line' },
    { ...base, type: 'line', endBinding: { elementId: 'b' } },
  ]), [[null, null], [null, null], [bind('a'), null], [null, null], [null, bind('b')]]);
});

test('endPoints: where the ends are drawn, turned or not', () => {
  const a = arrow('a', [[0, 0], [100, 0]]);
  const [s0, e0] = endPoints(a);
  nearPoint(s0, [0, 0]);
  nearPoint(e0, [100, 0]);
  const [s1, e1] = endPoints({ ...a, angle: Math.PI / 2 });
  nearPoint(s1, [50, -50]);
  nearPoint(e1, [50, 50]);
});

test('moveEnd: moves one end, lets it go and folds the angle in', () => {
  const a = arrow('a', [[0, 0], [100, 0]], { angle: Math.PI / 2, startBinding: bind('r'), endBinding: bind('s') });
  const moved = moveEnd(a, 'end', [80, 90]);
  assert.equal(moved.angle, 0);
  assert.equal(moved.endBinding, null);
  assert.deepEqual(moved.startBinding, bind('r'));
  const [s, e] = endPoints(moved);
  nearPoint(s, [50, -50]);
  nearPoint(e, [80, 90]);
  assert.ok(near(moved.width, 30) && near(moved.height, 140));
  const start = moveEnd(arrow('b', [[0, 0], [100, 0]], { startBinding: bind('r') }), 'start', [10, 20]);
  assert.equal(start.startBinding, null);
  nearPoint(endPoints(start)[0], [10, 20]);
  nearPoint(endPoints(start)[1], [100, 0]);
});

test('bindEnd and bindingOf: one end at a time', () => {
  const a = arrow('a', [[0, 0], [100, 0]]);
  const b = bindEnd(a, 'start', 'r');
  assert.deepEqual(bindingOf(b, 'start'), bind('r'));
  assert.equal(bindingOf(b, 'end'), null);
  assert.equal(bindingOf(bindEnd(b, 'start', null), 'start'), null);
  assert.deepEqual(bindingOf(bindEnd(b, 'end', 's'), 'end'), bind('s'));
});

test('unbindUnmoved: changed lines let go of shapes not changed with them', () => {
  const r = shape('rectangle', 'r', 0, 0, 50, 50), s = shape('ellipse', 's', 200, 0, 50, 50);
  const a = arrow('a', [[54, 25], [196, 25]], { startBinding: bind('r'), endBinding: bind('s') });
  const other = arrow('o', [[54, 40], [196, 40]], { startBinding: bind('r'), endBinding: bind('s') });
  const out = unbindUnmoved([r, s, a, other], new Set(['a', 'r']));
  const a1 = out[2];
  assert.ok(a1.type === 'arrow');
  assert.deepEqual(a1.startBinding, bind('r'));
  assert.equal(a1.endBinding, null);
  // Not changed: the same objects.
  assert.equal(out[0], r);
  assert.equal(out[3], other);
  const both = unbindUnmoved([r, s, a], new Set(['a', 'r', 's']));
  assert.equal(both[2], a);
  const alone = unbindUnmoved([r, s, a], new Set(['a']))[2];
  assert.ok(alone.type === 'arrow' && alone.startBinding === null && alone.endBinding === null);
});

test('a side of a shape and a place on it: the box side, the outline of an ellipse, a turned shape', () => {
  const r = shape('rectangle', 'r', 0, 0, 100, 50);
  nearPoint(sidePoint(r, 'bottom', 0.5, 4), [50, 54]);
  nearPoint(sidePoint(r, 'top', 0.25, 4), [25, -4]);
  nearPoint(sidePoint(r, 'left', 0.5, 0), [0, 25]);
  nearPoint(sidePoint(r, 'right', 1, 0), [100, 50]);
  const e = shape('ellipse', 'e', 0, 0, 100, 50);
  // On the ellipse's outline straight below x = 25 (y = 25 + 25·√(1 − 0.25)).
  nearPoint(sidePoint(e, 'bottom', 0.25, 0), [25, 25 + 25 * Math.sqrt(0.75)]);
  const turned = shape('rectangle', 't', 0, 0, 100, 50, { angle: Math.PI / 2 });
  // Turned a quarter about (50, 25): its own top middle (50, 0) is drawn at (75, 25).
  nearPoint(sidePoint(turned, 'top', 0.5, 0), [75, 25]);
});

test('a straight arrow bound to sides starts and ends at their places', () => {
  const a = shape('rectangle', 'a', 0, 0, 100, 50), b = shape('rectangle', 'b', 300, 100, 100, 50);
  const k = arrow('k', [[50, 25], [350, 125]], { startBinding: { elementId: 'a', side: 'bottom' }, endBinding: { elementId: 'b', side: 'left', at: 0.2 } });
  const out = updateBoundArrows([a, b, k]).find((el) => el.id === 'k');
  assert.ok(out);
  const pts = absPoints(out);
  nearPoint(pts[0], [50, 54]);
  nearPoint(pts[pts.length - 1], [296, 110]);
});

test('ends on the same side with no place given spread along it, in the order of their other ends', () => {
  const hub = shape('rectangle', 'h', 0, 0, 100, 120);
  const targets = [0, 1, 2].map((i) => shape('rectangle', `t${i}`, 300, 200 - i * 100, 60, 40));
  const lines = [0, 1, 2].map((i) => arrow(`k${i}`, [[50, 60], [330, 220 - i * 100]], { startBinding: { elementId: 'h', side: 'right' }, endBinding: { elementId: `t${i}` } }));
  const pinned = arrow('kp', [[50, 60], [330, 20]], { startBinding: { elementId: 'h', side: 'right', at: 0.9 } });
  const out = updateBoundArrows([hub, ...targets, ...lines, pinned]);
  const startY = (id: string) => { const el = out.find((e) => e.id === id); assert.ok(el); return absPoints(el)[0][1]; };
  // t2 is highest, so k2 leaves first; k0 (lowest target) last. They share out the stretch above the end with a
  // place of its own (0.9), so none comes to lie on it.
  assert.ok(near(startY('k2'), 27) && near(startY('k1'), 54) && near(startY('k0'), 81), [startY('k2'), startY('k1'), startY('k0')].join());
  assert.ok(near(startY('kp'), 108));
  // Without it, the quarters of the whole side.
  const plain = updateBoundArrows([hub, ...targets, ...lines]);
  assert.deepEqual(['k2', 'k1', 'k0'].map((id) => { const el = plain.find((e) => e.id === id); assert.ok(el); return Math.round(absPoints(el)[0][1]); }), [30, 60, 90]);
});

test('copies keep the side and place of their connections', () => {
  const k = arrow('k', [[0, 0], [10, 0]], { startBinding: { elementId: 'a', side: 'top', at: 0.3 }, endBinding: { elementId: 'b' } });
  const [copy] = remapBindings([k], new Map([['a', 'a2'], ['b', 'b2']]));
  assert.ok(copy.type === 'arrow');
  assert.deepEqual(copy.startBinding, { elementId: 'a2', side: 'top', at: 0.3 });
  assert.deepEqual(copy.endBinding, { elementId: 'b2' });
});

test('a side and place read back from a file; wrong ones are dropped', () => {
  const a = shape('rectangle', 'a', 0, 0, 100, 50), b = shape('rectangle', 'b', 300, 0, 100, 50);
  const good = arrow('k', [[100, 25], [300, 25]], { startBinding: { elementId: 'a', side: 'top', at: 0.25 }, endBinding: { elementId: 'b', side: 'left' } });
  const r = parse(serialize([a, b, good], DEFAULT_APP_STATE));
  assert.ok(r.ok);
  const k = r.elements.find((el) => el.id === 'k');
  assert.ok(k && k.type === 'arrow');
  assert.deepEqual(k.startBinding, { elementId: 'a', side: 'top', at: 0.25 });
  assert.deepEqual(k.endBinding, { elementId: 'b', side: 'left' });
  const text = serialize([a, b, good], DEFAULT_APP_STATE).replace(/"side":\s*"top"/, '"side": "up"').replace(/"at":\s*0.25/, '"at": 2');
  const bad = parse(text);
  assert.ok(bad.ok);
  const kb = bad.elements.find((el) => el.id === 'k');
  assert.ok(kb && kb.type === 'arrow');
  assert.deepEqual(kb.startBinding, { elementId: 'a' });
});

test('a side of a turned shape faces where it is drawn, to the nearest quarter turn', () => {
  assert.equal(turnedSide('top', 0), 'top');
  assert.equal(turnedSide('top', Math.PI / 2), 'right');
  assert.equal(turnedSide('left', Math.PI), 'right');
  assert.equal(turnedSide('bottom', -Math.PI / 2), 'right');
  assert.equal(turnedSide('top', 0.2), 'top');
});
