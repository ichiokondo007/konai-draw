// An anchor: a line's end fixed on a point of its shape, as shares of the shape's width and height (see Binding.anchor).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, sizeFromDrag, DEFAULT_STYLE } from '../src/core/elements.ts';
import { anchorAt, anchorPoint, anchorTargetAt, remapBindings, unbindMissing, updateBoundArrows } from '../src/core/bindings.ts';
import { parse, serialize } from '../src/core/scene.ts';
import { applyOps, describeScene } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import type { DrawElement, LinearElement, Point, ShapeElement } from '../src/core/types.ts';

const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const box = (id: string, x: number, y: number, w: number, h: number, o: Partial<ShapeElement> = {}): ShapeElement => ({ ...sizeFromDrag(createElement('rectangle', 0, 0), x, y, x + w, y + h), id, ...o });
const line = (id: string, pts: Point[], o: Partial<LinearElement> = {}): LinearElement => {
  const [x0, y0] = pts[0];
  return { ...createElement('line', x0, y0), id, x: x0, y: y0, points: pts.map(([x, y]): Point => [x - x0, y - y0]), ...o };
};
const abs = (el: DrawElement | undefined): Point[] => {
  assert.ok(el && (el.type === 'arrow' || el.type === 'line'));
  return el.points.map(([px, py]): Point => [el.x + px, el.y + py]);
};

test('an anchor is a point of the shape by shares of its box: on the outline or inside; it follows a resize and a turn', () => {
  const a = box('a', 100, 100, 200, 100);
  assert.deepEqual(anchorPoint(a, [0.25, 0.5]), [150, 150]);
  assert.deepEqual(anchorPoint({ ...a, width: 400, height: 300 }, [0.25, 0.5]), [200, 250]);
  const turned = anchorPoint({ ...a, angle: Math.PI / 2 }, [0, 0.5]);
  // The left side's middle (100, 150), a quarter turn clockwise round the centre (200, 150).
  assert.ok(near(turned[0], 200) && near(turned[1], 50), String(turned));
  // Where a point lies on the shape: inside, on the edge, a little outside (brought in); further away, nowhere.
  assert.deepEqual(anchorAt(a, [150, 150], 8), [0.25, 0.5]);
  assert.deepEqual(anchorAt(a, [300, 130], 8), [1, 0.3]);
  assert.deepEqual(anchorAt(a, [305, 96], 8), [1, 0]);
  assert.equal(anchorAt(a, [320, 150], 8), null);
});

test('an end with an anchor sits on that very point, for every route, and stays there when its shape changes', () => {
  const a = box('a', 0, 0, 200, 100), b = box('b', 500, 0, 100, 100);
  for (const route of ['straight', 'elbow', 'curve'] as const) {
    const l = line('l', [[0, 0], [1, 1]], { route, startBinding: { elementId: 'a', anchor: [0.5, 0.2] }, endBinding: { elementId: 'b', anchor: [0, 0.75] } });
    const pts = abs(updateBoundArrows([a, b, l])[2]);
    assert.deepEqual(pts[0], [100, 20], route);
    assert.deepEqual(pts[pts.length - 1], [500, 75], route);
  }
  // Bigger: the same shares of the new size.
  const l = line('l', [[0, 0], [1, 1]], { startBinding: { elementId: 'a', anchor: [0.5, 0.2] }, endBinding: { elementId: 'b' } });
  const out = updateBoundArrows([{ ...a, width: 400, height: 200 }, b, l]);
  assert.deepEqual(abs(out[2])[0], [200, 40]);
  // Laid out again, the same object.
  assert.equal(updateBoundArrows(out)[2], out[2]);
  // An elbow from an anchor on an edge leaves that edge at right angles.
  const e = line('e', [[0, 0], [1, 1]], { route: 'elbow', startBinding: { elementId: 'a', anchor: [0.25, 1] }, endBinding: { elementId: 'b', side: 'bottom' } });
  const pts = abs(updateBoundArrows([a, b, e])[2]);
  assert.deepEqual(pts[0], [50, 100]);
  assert.ok(pts[1][0] === 50 && pts[1][1] > 100, JSON.stringify(pts));
});

test('an anchor on an edge is a fixed place: ends sharing that side keep clear of it', () => {
  const a = box('a', 0, 0, 100, 100), b = box('b', 300, 0, 100, 100), c = box('c', 300, 200, 100, 100);
  const fixed = line('f', [[0, 0], [1, 1]], { startBinding: { elementId: 'a', anchor: [1, 0.5] }, endBinding: { elementId: 'b' } });
  const free = line('g', [[0, 0], [1, 1]], { startBinding: { elementId: 'a', side: 'right' }, endBinding: { elementId: 'c' } });
  const out = updateBoundArrows([a, b, c, fixed, free]);
  assert.deepEqual(abs(out[3])[0], [100, 50]);
  assert.deepEqual(abs(out[4])[0], [104, 75]);
});

test('the shape an anchor would be put on: the smallest whose box holds the point, a big one\'s inside too', () => {
  const big = box('big', 0, 0, 800, 600), small = box('small', 100, 100, 120, 60);
  assert.equal(anchorTargetAt([big, small], [400, 300], 8)?.id, 'big');
  assert.equal(anchorTargetAt([big, small], [150, 130], 8)?.id, 'small');
  assert.equal(anchorTargetAt([big, small], [900, 300], 8), null);
});

test('files, copies and what cannot stand: an anchor is kept on a shape, dropped on a line, mended when it is no pair of shares', () => {
  const a = box('a', 0, 0, 200, 100), b = box('b', 500, 0, 100, 100);
  const rail = line('rail', [[0, 300], [600, 300]]);
  const l = line('l', [[0, 0], [1, 1]], { startBinding: { elementId: 'a', anchor: [0.5, 0.2] }, endBinding: { elementId: 'rail', anchor: [0.5, 0.5] } });
  const kept = unbindMissing([a, b, rail, l])[3];
  assert.ok(kept.type === 'line');
  assert.deepEqual([kept.startBinding, kept.endBinding], [{ elementId: 'a', anchor: [0.5, 0.2] }, { elementId: 'rail' }]);
  const read = parse(serialize(updateBoundArrows([a, b, line('m', [[0, 0], [1, 1]], { startBinding: { elementId: 'a', anchor: [0.5, 0.2] }, endBinding: { elementId: 'b' } })]), {}));
  assert.ok(read.ok && read.elements[2].type === 'line');
  if (!read.ok || read.elements[2].type !== 'line') return;
  assert.deepEqual(read.elements[2].startBinding, { elementId: 'a', anchor: [0.5, 0.2] });
  const bad = JSON.parse(serialize([a, line('m', [[0, 0], [1, 1]], { startBinding: { elementId: 'a' } })], {}));
  bad.elements[1].startBinding = { elementId: 'a', anchor: [2, 'x'] };
  const mended = parse(JSON.stringify(bad));
  assert.ok(mended.ok && mended.elements[1].type === 'line');
  if (mended.ok && mended.elements[1].type === 'line') assert.deepEqual(mended.elements[1].startBinding, { elementId: 'a' });
  const [copy] = remapBindings([l], new Map([['a', 'a2']]));
  assert.ok(copy.type === 'line');
  assert.deepEqual(copy.startBinding, { elementId: 'a2', anchor: [0.5, 0.2] });
});

let n = 0;
const ctx = (): OpsContext => ({ measure: (t, size) => t.length * size / 2, now: Date.UTC(2026, 11, 19), style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280) });
const run = (els: readonly DrawElement[], ops: unknown[]) => { const r = applyOps(els, ops, ctx()); if (!r.ok) throw new Error(`${r.index}: ${r.error}`); return r; };
const refused = (els: readonly DrawElement[], ops: unknown[]): string => { const r = applyOps(els, ops, ctx()); assert.equal(r.ok, false, 'expected a refusal'); return r.ok ? '' : r.error; };

test('operations: fromAnchor / toAnchor in connect and reconnect; describe shows them; auto takes one away', () => {
  const base = [
    { op: 'create', element: { type: 'rectangle', key: 'shot', x: 0, y: 0, width: 400, height: 300 } },
    { op: 'create', element: { type: 'rectangle', key: 'note', x: 600, y: 0, width: 160, height: 80 } },
  ];
  const r = run([], [...base, { op: 'connect', key: 'k', from: 'note', to: 'shot', toAnchor: [0.75, 0.5] }]);
  const k = r.elements[2];
  assert.ok(k.type === 'arrow');
  assert.deepEqual(k.endBinding, { elementId: r.elements[0].id, anchor: [0.75, 0.5] });
  assert.deepEqual(abs(k)[1], [300, 150]);
  assert.deepEqual(describeScene(r.elements, 1).elements[2].toAnchor, [0.75, 0.5]);
  assert.deepEqual(r.warnings, [], 'an arrow into its own shape is no line across it');
  const moved = run(r.elements, [{ op: 'reconnect', id: 'k', fromAnchor: [0, 1] }]).elements[2];
  assert.ok(moved.type === 'arrow');
  assert.deepEqual([moved.startBinding?.anchor, moved.endBinding?.anchor], [[0, 1], [0.75, 0.5]]);
  const auto = run(r.elements, [{ op: 'reconnect', id: 'k', toSide: 'auto' }]).elements[2];
  assert.ok(auto.type === 'arrow');
  assert.deepEqual(auto.endBinding, { elementId: r.elements[0].id });
  assert.match(refused(r.elements, [{ op: 'connect', from: 'note', to: 'shot', toAnchor: [1.5, 0] }]), /toAnchor/);
  assert.match(refused(r.elements, [{ op: 'connect', from: 'note', to: 'shot', toAnchor: [0.5, 0.5], toSide: 'left' }]), /toAnchor/);
  assert.match(refused(r.elements, [{ op: 'connect', from: 'note', to: 'k', toAnchor: [0.5, 0.5] }]), /toAnchor/);
});
