// The pen: straight sections with Shift, and なめらか (src/core/pen.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STYLE_SECTIONS, bounds, createElement } from '../src/core/elements.ts';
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
  const shaky: Point[] = Array.from({ length: 41 }, (_, i): Point => [i * 10, i % 2 ? 2 : -2]);
  const pts = smoothedPen(shaky);
  assert.deepEqual([pts[0], pts.at(-1)], [shaky[0], shaky[40]]);
  assert.ok(pts.length <= 3, String(pts.length));
  // A stroke that goes on along its line and comes back keeps its turn.
  assert.deepEqual(smoothedPen([[0, 0], [50, 0], [100, 0], [60, 0], [20, 0]]), [[0, 0], [100, 0], [20, 0]]);
  // A turn larger than the shake stays.
  assert.deepEqual(penPoints(stroke(V, { smooth: true })), [[0, 0], [100, 100], [200, 0]]);
});

test('なめらか: a section drawn straight with Shift stays straight (its ends stay corners)', () => {
  const el = { ...drawn([[110, 101, false], [120, 99, false], [130, 101, false], [140, 100, false], [200, 300, true], [210, 301, false], [220, 299, false], [230, 300, false]]), smooth: true };
  assert.deepEqual(penPoints(el), [[0, 0], [40, 0], [40, 0], [100, 200], [100, 200], [130, 200]]);
  // On the straight section, and nowhere beside it.
  assert.ok(hitTest(el, 170, 200, 3));
  assert.ok(!hitTest(el, 185, 200, 3));
});

test('なめらか: hit along the curve it is drawn with, not at the corner it cuts', () => {
  const sharp = stroke(V), smooth = stroke(V, { smooth: true });
  assert.ok(hitTest(sharp, 200, 198, 4) && !hitTest(sharp, 200, 150, 4));
  assert.ok(!hitTest(smooth, 200, 198, 4) && hitTest(smooth, 200, 150, 4));
  // The curve stays inside the stroke's box, and starts and ends where the stroke does.
  const way = penWay(smooth), b = bounds(smooth);
  assert.deepEqual([way[0], way.at(-1)], [[0, 0], [200, 0]]);
  assert.ok(way.every(([x, y]) => x >= 0 && x <= b.width && y >= 0 && y <= b.height));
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
  const smooth = stroke(V, { smooth: true });
  assert.equal(pickStyle(smooth).smooth, true);
  assert.equal(applyStyleTo(stroke(V), pickStyle(smooth)).smooth, true);
  assert.equal(applyStyleTo(smooth, { smooth: false }).smooth, false);
  // A stroke as drawn passes that on: its style copied takes なめらか off.
  assert.equal(pickStyle(stroke(V)).smooth, false);
  assert.equal(applyStyleTo(smooth, pickStyle(stroke(V))).smooth, false);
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
  const bad = applyOps([el], [{ op: 'update', id: el.id, set: { smooth: 'yes' } }], ctx());
  assert.ok(!bad.ok && /smooth must be true or false/.test(bad.error), JSON.stringify(bad));
  const line = createElement('line', 0, 0, {}, noRandom);
  assert.ok(!applyOps([{ ...line, points: [[0, 0], [50, 0]], width: 50 }], [{ op: 'update', id: line.id, set: { smooth: true } }], ctx()).ok);
});
