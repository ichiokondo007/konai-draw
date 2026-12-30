// The pen: straight sections with Shift, and なめらか (src/core/pen.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STYLE_SECTIONS, createElement } from '../src/core/elements.ts';
import { DEFAULT_PEN_STYLE, penPoints, penWay, readPenStyle, smoothedPen, stepPen } from '../src/core/pen.ts';
import { parse, serialize } from '../src/core/scene.ts';
import { hitTest } from '../src/core/hit.ts';
import { applyStyleTo, pickStyle } from '../src/core/clipboard.ts';
import { applyOps, describeScene } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import type { FreedrawElement, Point } from '../src/core/types.ts';

const noRandom = (): number => 0;
const pen = (): FreedrawElement => createElement('freedraw', 100, 100, {}, noRandom);
/** The pen moved through [x, y, shift] (scene coordinates), as the pointer does it. */
function drawn(moves: readonly (readonly [number, number, boolean])[]): FreedrawElement {
  let el = pen(), anchor: number | null = null;
  for (const [x, y, shift] of moves) ({ el, anchor } = stepPen(el, x, y, shift, anchor));
  return el;
}
/** A stroke through `points` (relative to 100, 100), by hand. */
const stroke = (points: readonly Point[], o: Partial<FreedrawElement> = {}): FreedrawElement => ({ ...drawn(points.slice(1).map(([x, y]) => [100 + x, 100 + y, false] as const)), ...o });
/** A V: down to (100, 100) and up again, a point every 10. */
const V: Point[] = [...Array.from({ length: 11 }, (_, i): Point => [i * 10, i * 10]), ...Array.from({ length: 10 }, (_, i): Point => [110 + i * 10, 90 - i * 10])];

test('Shift held from the start: one straight line from the start to the pointer', () => {
  const el = drawn([[130, 108, true], [180, 95, true], [300, 160, true]]);
  assert.deepEqual(el.points, [[0, 0], [200, 60]]);
  assert.deepEqual([el.width, el.height], [200, 60]);
});

test('without Shift the pen adds every point, as it always did', () => {
  const el = drawn([[110, 105, false], [120, 100, false], [130, 110, false]]);
  assert.deepEqual(el.points, [[0, 0], [10, 5], [20, 0], [30, 10]]);
});

test('Shift in the middle: straight from where it went down; let go, by hand again; the section\'s ends are corners', () => {
  const el = drawn([[110, 105, false], [120, 100, false], [150, 130, true], [220, 100, true], [230, 110, false], [240, 105, false]]);
  // The anchor (20, 0) and the section's end (120, 0) are written twice: the curve through the points turns there.
  assert.deepEqual(el.points, [[0, 0], [10, 5], [20, 0], [20, 0], [120, 0], [120, 0], [130, 10], [140, 5]]);
  // Let go while Shift is held: the stroke ends with the straight section.
  const ended = drawn([[110, 105, false], [120, 100, false], [150, 130, true], [220, 100, true]]);
  assert.deepEqual(ended.points, [[0, 0], [10, 5], [20, 0], [20, 0], [120, 0]]);
});

test('a stroke that says nothing is drawn through its own points (files as they were)', () => {
  const el = stroke(V);
  assert.equal(penPoints(el), el.points);
  assert.equal(penWay(el), el.points);
  assert.equal(penPoints({ ...el, smooth: false }).length, V.length);
});

test('なめらか: the shake is taken out, the ends stay', () => {
  const shaky: Point[] = Array.from({ length: 41 }, (_, i): Point => [i * 10, i % 2 ? 1.5 : -1.5]);
  const pts = smoothedPen(shaky);
  assert.deepEqual([pts[0], pts.at(-1)], [shaky[0], shaky[40]]);
  assert.ok(pts.length <= 3, String(pts.length));
  // A stroke that goes on along its line and comes back keeps its turn.
  assert.ok(smoothedPen([[0, 0], [50, 0], [100, 0], [60, 0], [20, 0]]).some(([x, y]) => x === 100 && y === 0));
});

/** The points joined by points at most 6 apart, shaken by up to 1.2 as a hand does. */
const byHand = (vs: readonly Point[]): Point[] => {
  const out: Point[] = [vs[0]];
  for (let i = 1; i < vs.length; i++) {
    const [ax, ay] = vs[i - 1], [bx, by] = vs[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 6));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  return out.map(([x, y], i): Point => (i === 0 || i === out.length - 1 ? [x, y] : [x + Math.sin(i * 1.7) * 1.2, y + Math.cos(i * 2.3) * 1.2]));
};
/** How far the なめらか stroke through `raw` passes from the point `p` (both relative to the stroke's start). */
const passes = (raw: readonly Point[], p: Point): number => {
  const way = penWay(stroke(raw, { smooth: true }));
  let best = Infinity;
  for (let i = 1; i < way.length; i++) {
    const [ax, ay] = way[i - 1], [bx, by] = way[i], l2 = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = l2 ? Math.min(1, Math.max(0, ((p[0] - ax) * (bx - ax) + (p[1] - ay) * (by - ay)) / l2)) : 0;
    best = Math.min(best, Math.hypot(p[0] - ax - t * (bx - ax), p[1] - ay - t * (by - ay)));
  }
  return best;
};

test('なめらか keeps the shape drawn: a corner, a turn back and a zigzag\'s peaks stay within 5 of where they were drawn', () => {
  for (const hand of [(v: readonly Point[]) => byHand(v), (v: readonly Point[]) => byHand(v).map(([x, y]): Point => [Math.round(x), Math.round(y)])]) {
    // A V of 200 × 100: its tip.
    assert.ok(passes(hand([[0, 0], [100, 100], [200, 0]]), [100, 100]) <= 5);
    // A square of 200: its corners.
    const square = hand([[0, 0], [200, 0], [200, 200], [0, 200], [0, 10]]);
    for (const c of [[200, 0], [200, 200], [0, 200]] as const) assert.ok(passes(square, [c[0], c[1]]) <= 5, String(c));
    // A line of 200 that comes back: its far end.
    assert.ok(passes(hand([[0, 0], [200, 0], [0, 4]]), [200, 0]) <= 5);
    // A zigzag 60 high: its peaks.
    const zigzag = hand([[0, 60], [40, 0], [80, 60], [120, 0], [160, 60], [200, 0]]);
    for (const c of [[40, 0], [80, 60], [120, 0], [160, 60]] as const) assert.ok(passes(zigzag, [c[0], c[1]]) <= 5, String(c));
  }
});

test('なめらか: a round shape stays round and near where it was drawn, through far fewer points', () => {
  const circle = byHand(Array.from({ length: 80 }, (_, i): Point => [100 * Math.cos((i / 79) * 6.1) - 100, 100 * Math.sin((i / 79) * 6.1)]));
  const el = stroke(circle, { smooth: true });
  assert.ok(penPoints(el).length < circle.length / 3, String(penPoints(el).length));
  const way = penWay(el);
  // Within 3 of the circle everywhere, and no turn between two steps of the curve sharper than 25°.
  assert.ok(way.every(([x, y]) => Math.abs(Math.hypot(x + 100, y) - 100) <= 3));
  const turns = way.slice(2).map((c, i) => { const a = way[i], b = way[i + 1]; return Math.abs(Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]))); });
  assert.ok(Math.max(...turns) < (25 * Math.PI) / 180, String(Math.max(...turns)));
});

test('なめらか: while a long stroke is drawn, what was drawn before its last 64 points stays where it is', () => {
  let el: FreedrawElement = { ...pen(), smooth: true };
  let before: readonly Point[] = [];
  for (let i = 1; i <= 1500; i++) {
    const a = i / 20, r = 20 + i / 5;
    el = stepPen(el, 100 + r * Math.cos(a), 100 + r * Math.sin(a), false, null).el;
    const now = penPoints(el);
    // (The measure no longer grows once the stroke is 250 across.)
    if (i > 900) {
      const settled = before.filter((p) => el.points.indexOf(p) >= 0 && el.points.indexOf(p) < i - 128);
      assert.ok(settled.every((p) => now.includes(p)), String(i));
    }
    before = now;
  }
});

test('なめらか: a section drawn straight with Shift stays straight (its ends stay corners)', () => {
  const el = { ...drawn([[110, 101, false], [120, 99, false], [130, 101, false], [140, 100, false], [200, 300, true], [210, 301, false], [220, 299, false], [230, 300, false]]), smooth: true };
  const pts = penPoints(el);
  // The section's two ends, each twice, with nothing between them.
  const at = pts.findIndex((p) => p[0] === 40 && p[1] === 0);
  assert.deepEqual(pts.slice(at, at + 4), [[40, 0], [40, 0], [100, 200], [100, 200]]);
  assert.deepEqual([pts[0], pts.at(-1)], [[0, 0], [130, 200]]);
  // On the straight section, and nowhere beside it.
  assert.ok(hitTest(el, 170, 200, 3));
  assert.ok(!hitTest(el, 185, 200, 3));
});

test('なめらか: hit along the curve it is drawn with, not along its points', () => {
  // A shake of 1.5 each way: as drawn the stroke is hit on a crest, なめらか on the line its ends lie on.
  const shaky: Point[] = Array.from({ length: 41 }, (_, i): Point => [i * 10, i % 2 ? 1.5 : -1.5]);
  const sharp = stroke(shaky), smooth = stroke(shaky, { smooth: true });
  assert.ok(hitTest(sharp, 310, 101.5, 0.5) && !hitTest(smooth, 310, 101.5, 0.5));
  assert.ok(hitTest(smooth, 305, 98.5, 0.5));
  // The curve stays inside the stroke's box, and starts and ends where the stroke does.
  const way = penWay(smooth), b = { width: 400, height: 1.5 };
  assert.deepEqual([way[0], way.at(-1)], [[0, 0], [400, -1.5]]);
  assert.ok(way.every(([x, y]) => x >= 0 && x <= b.width && Math.abs(y) <= b.height));
});

test('file: smooth is kept when true, and left out otherwise', () => {
  const state = { viewBackgroundColor: '#ffffff', zoom: 1, scrollX: 0, scrollY: 0 };
  const read = (el: object) => { const r = parse(serialize([el as FreedrawElement], state, {})); assert.ok(r.ok); return r.elements[0]; };
  const back = read(stroke(V, { smooth: true }));
  assert.ok(back.type === 'freedraw' && back.smooth === true);
  assert.deepEqual(back, stroke(V, { smooth: true }));
  // An old file's stroke: no field, read and written as it was.
  const old = stroke(V);
  assert.equal('smooth' in read(old), false);
  assert.equal(serialize([read(old)], state, {}), serialize([old], state, {}));
  assert.equal('smooth' in read({ ...old, smooth: 'yes' }), false);
  assert.equal('smooth' in read({ ...old, smooth: false }), false);
});

test('panel: なめらか is a pen stroke\'s row, copied to pen strokes only', () => {
  assert.deepEqual(STYLE_SECTIONS.freedraw, ['strokeColor', 'strokeWidth', 'strokeStyle', 'smooth', 'opacity']);
  const smooth = stroke(V, { smooth: true }), el0 = stroke(V);
  assert.equal(pickStyle(smooth).smooth, true);
  assert.equal(applyStyleTo(stroke(V), pickStyle(smooth)).smooth, true);
  // そのまま is the field left out, never smooth: false; on a stroke as drawn it changes nothing.
  assert.equal('smooth' in applyStyleTo(smooth, { smooth: false }), false);
  assert.deepEqual(applyStyleTo(smooth, { smooth: false }), stroke(V));
  assert.equal(applyStyleTo(el0, { smooth: false }), el0);
  // A stroke as drawn passes that on: its style copied takes なめらか off.
  assert.equal(pickStyle(stroke(V)).smooth, false);
  assert.equal('smooth' in applyStyleTo(smooth, pickStyle(stroke(V))), false);
  assert.equal('smooth' in applyStyleTo(createElement('line', 0, 0, {}, noRandom), pickStyle(smooth)), false);
});

test('the next pen stroke\'s style: read from the preferences, damaged ones fall back', () => {
  assert.deepEqual(readPenStyle(undefined), DEFAULT_PEN_STYLE);
  assert.deepEqual(DEFAULT_PEN_STYLE, { smooth: false });
  assert.deepEqual(readPenStyle({ smooth: true }), { smooth: true });
  assert.deepEqual(readPenStyle({ smooth: 'yes' }, { smooth: true }), { smooth: true });
});

test('operations: smooth is set on a pen stroke, read back, and kept by other operations', () => {
  let n = 1;
  const ctx = (): OpsContext => ({ measure: (t, size) => t.length * size / 2, now: Date.UTC(2026, 11, 30), style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280) });
  const el = stroke(V);
  const set = applyOps([el], [{ op: 'update', id: el.id, set: { smooth: true } }], ctx());
  assert.ok(set.ok, set.ok ? '' : set.error);
  const made = set.elements[0];
  assert.ok(made.type === 'freedraw' && made.smooth === true);
  assert.equal(describeScene(set.elements, 1).elements[0].smooth, true);
  assert.equal('smooth' in describeScene([el], 1).elements[0], false);
  // Another operation leaves it.
  const moved = applyOps(set.elements, [{ op: 'update', id: el.id, set: { x: 5, strokeColor: '#e03131' } }], ctx());
  assert.ok(moved.ok && moved.elements[0].type === 'freedraw' && moved.elements[0].smooth === true);
  // smooth: false takes it off (the field is gone), on a stroke that has none too; the stroke then takes every
  // other operation as before.
  const off = applyOps(set.elements, [{ op: 'update', id: el.id, set: { smooth: false } }], ctx());
  assert.ok(off.ok, off.ok ? '' : off.error);
  assert.equal('smooth' in off.elements[0], false);
  assert.ok(applyOps([el], [{ op: 'update', id: el.id, set: { smooth: false } }], ctx()).ok);
  const after = applyOps(off.elements, [{ op: 'update', id: el.id, set: { x: 7, strokeColor: '#2f9e44' } }, { op: 'duplicate', ids: [el.id] }], ctx());
  assert.ok(after.ok, after.ok ? '' : after.error);
  assert.ok(after.elements.length === 2 && after.elements.every((e) => !('smooth' in e)));
  // As the panel does it: なめらか and back, then operations.
  const viaPanel = applyStyleTo(applyStyleTo(el, { smooth: true }), { smooth: false });
  const then = applyOps([viaPanel], [{ op: 'update', id: el.id, set: { strokeColor: '#2f9e44' } }, { op: 'duplicate', ids: [el.id] }], ctx());
  assert.ok(then.ok, then.ok ? '' : then.error);
  const bad = applyOps([el], [{ op: 'update', id: el.id, set: { smooth: 'yes' } }], ctx());
  assert.ok(!bad.ok && /smooth must be true or false/.test(bad.error), JSON.stringify(bad));
  const line = createElement('line', 0, 0, {}, noRandom);
  assert.ok(!applyOps([{ ...line, points: [[0, 0], [50, 0]], width: 50 }], [{ op: 'update', id: line.id, set: { smooth: true } }], ctx()).ok);
});

test('なめらか: a stroke drawn point by point comes out as the same points worked out afresh (the pieces kept from the move before are the stroke\'s own)', async () => {
  // (A second copy of the module: it has pieces of its own, and is handed new points each time — nothing is kept there.)
  const copy: string = '../src/core/pen.ts?afresh';
  const fresh: typeof import('../src/core/pen.ts') = await import(copy);
  const afresh = (points: readonly Point[]): Point[] => fresh.smoothedPen(points.map(([x, y]): Point => [x, y]));
  let el: FreedrawElement = { ...pen(), smooth: true }, anchor: number | null = null;
  const move = (x: number, y: number, shift: boolean, at: string): void => {
    ({ el, anchor } = stepPen(el, x, y, shift, anchor));
    assert.deepEqual(smoothedPen(el.points), afresh(el.points), at);
  };
  // By hand, shaking, growing (the measure of the shake grows with the stroke) — past several pieces.
  for (let i = 1; i <= 220; i++) move(100 + i * 2, 100 + 30 * Math.sin(i / 9) + (i % 2 ? 1.2 : -1.2), false, `hand ${i}`);
  // Shift: the section's end moves about (the points after the anchor are put anew with every move), then is let go.
  for (let i = 1; i <= 30; i++) move(540 + i * 3, 100 - i * 4, true, `shift ${i}`);
  // By hand again, back over the stroke and far out to the other side.
  for (let i = 1; i <= 200; i++) move(630 - i * 4, -20 + 25 * Math.cos(i / 7) + (i % 3 ? 0.9 : -1.4), false, `back ${i}`);
  // Another stroke with the same beginning (as one begun again at the same place): nothing of the one before is taken for it.
  const first = el.points[0];
  let next: FreedrawElement = { ...pen(), smooth: true, points: [first] };
  for (let i = 1; i <= 150; i++) {
    next = stepPen(next, 100 - i * 2, 100 + 20 * Math.sin(i / 5), false, null).el;
    assert.deepEqual(smoothedPen(next.points), afresh(next.points), `again ${i}`);
  }
});
