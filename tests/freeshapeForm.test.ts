import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from '../src/core/elements.ts';
import { orthogonalize, reform, straighten } from '../src/core/freeshapeForm.ts';
import type { FreeshapeElement, Point } from '../src/core/types.ts';

/** The corners traced round by hand: points about `step` apart, a little shaky, starting `shift` along the first side. */
function byHand(corners: readonly Point[], { step = 6, shake = 2, chamfer = 0 } = {}): Point[] {
  // A rounded hand corner: each corner cut by `chamfer`.
  const vs: Point[] = [];
  const n = corners.length;
  for (let i = 0; i < n; i++) {
    const p = corners[(i + n - 1) % n], c = corners[i], q = corners[(i + 1) % n];
    if (!chamfer) { vs.push(c); continue; }
    const toward = (a: Point, b: Point): Point => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]); return [a[0] + ((b[0] - a[0]) * chamfer) / d, a[1] + ((b[1] - a[1]) * chamfer) / d]; };
    vs.push(toward(c, p), toward(c, q));
  }
  const out: Point[] = [];
  let k = 0;
  for (let i = 0; i < vs.length; i++) {
    const a = vs[i], b = vs[(i + 1) % vs.length];
    const m = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let j = 0; j < m; j++, k++) {
      const t = j / m;
      out.push([a[0] + (b[0] - a[0]) * t + (((k * 13) % 5) - 2) * (shake / 2), a[1] + (b[1] - a[1]) * t + (((k * 7) % 5) - 2) * (shake / 2)]);
    }
  }
  // Start half way along the first side, as a hand rarely starts on a corner.
  const half = Math.floor(Math.hypot(vs[1][0] - vs[0][0], vs[1][1] - vs[0][1]) / step / 2);
  return [...out.slice(half), ...out.slice(0, half)];
}

/** Each expected corner has a vertex within `tol`, and there are as many vertices as corners. */
function sameCorners(got: readonly Point[] | null, want: readonly Point[], tol = 4): boolean {
  if (!got || got.length !== want.length) return false;
  return want.every(([x, y]) => got.some(([gx, gy]) => Math.abs(gx - x) <= tol && Math.abs(gy - y) <= tol));
}
const axisAligned = (pts: readonly Point[]): boolean =>
  pts.every((a, i) => { const b = pts[(i + 1) % pts.length]; return a[0] === b[0] || a[1] === b[1]; });

const RECT: Point[] = [[0, 0], [300, 0], [300, 200], [0, 200]];
const L: Point[] = [[0, 0], [100, 0], [100, 150], [250, 150], [250, 250], [0, 250]];
const U: Point[] = [[0, 0], [80, 0], [80, 150], [170, 150], [170, 0], [250, 0], [250, 250], [0, 250]];
const T: Point[] = [[0, 0], [300, 0], [300, 80], [200, 80], [200, 250], [100, 250], [100, 80], [0, 80]];
const STAIRS: Point[] = [[0, 0], [80, 0], [80, 60], [160, 60], [160, 120], [240, 120], [240, 180], [0, 180]];
const TRIANGLE: Point[] = [[0, 200], [150, 0], [300, 200]];

test('orthogonal: a shaky rectangle becomes four level and upright sides', () => {
  const got = orthogonalize(byHand(RECT));
  assert.ok(sameCorners(got, RECT), JSON.stringify(got));
  assert.ok(got && axisAligned(got));
  // Rounded hand corners too.
  const round = orthogonalize(byHand(RECT, { chamfer: 10, shake: 3 }));
  assert.ok(sameCorners(round, RECT, 5), JSON.stringify(round));
});

test('orthogonal: L, U, T and stairs keep their dents', () => {
  for (const [name, shape] of [['L', L], ['U', U], ['T', T], ['stairs', STAIRS]] as const) {
    const got = orthogonalize(byHand(shape, { chamfer: 6 }));
    assert.ok(sameCorners(got, shape, 5), `${name} ${JSON.stringify(got)}`);
    assert.ok(got && axisAligned(got), name);
  }
});

test('orthogonal refuses a slanted shape; straight keeps its slants', () => {
  const hand = byHand(TRIANGLE);
  assert.equal(orthogonalize(hand), null);
  assert.ok(sameCorners(straighten(hand), TRIANGLE, 8), JSON.stringify(straighten(hand)));
  // Straight keeps an L's corners too, without making the sides exact.
  assert.equal(straighten(byHand(L))?.length, 6);
});

const shapeOf = (points: Point[]): FreeshapeElement => {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  return { ...createElement('freeshape', 10, 20), points, width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
};

test('reform: orthogonal, back to hand, and the fall back to straight', () => {
  const hand = byHand(RECT);
  const el = shapeOf(hand);
  assert.equal(el.form, 'hand');
  const o = reform(el, 'orthogonal');
  assert.equal(o.form, 'orthogonal');
  assert.equal(o.el.form, 'orthogonal');
  assert.equal(o.el.points.length, 4);
  assert.deepEqual(o.el.handPoints, hand);
  assert.equal(o.el.x, 10);
  assert.ok(Math.abs(o.el.width - 300) <= 4 && Math.abs(o.el.height - 200) <= 4);
  // Straight from orthogonal works on the hand points, not on the corners.
  assert.equal(reform(o.el, 'straight').el.handPoints, hand);
  const back = reform(o.el, 'hand');
  assert.equal(back.form, 'hand');
  assert.deepEqual(back.el.points, hand);
  assert.equal('handPoints' in back.el, false);
  assert.equal(back.el.width, el.width);
  // A triangle asked to be orthogonal becomes straight.
  const t = reform(shapeOf(byHand(TRIANGLE)), 'orthogonal');
  assert.equal(t.form, 'straight');
  assert.equal(t.el.form, 'straight');
  assert.equal(t.el.points.length, 3);
});

test('reform never throws on tiny or odd shapes, and stays by hand when nothing fits', () => {
  for (const pts of [[[0, 0], [1, 0], [0, 1]], [[0, 0], [0, 0], [0, 0]], [[0, 0], [5, 0], [10, 0], [5, 0]]] as Point[][]) {
    for (const form of ['straight', 'orthogonal'] as const) {
      const r = reform(shapeOf(pts), form);
      assert.ok(r.form === 'hand' || r.el.points.length >= 3);
      if (r.form === 'hand') assert.deepEqual(r.el.points, pts);
    }
  }
});

test('orthogonal: tilted sides and a slow wave, as a real hand draws', () => {
  // A quadrilateral about 6° off, its sides waving by 4 units every 90.
  const tilted: Point[] = [[0, 10], [300, -15], [310, 205], [-12, 190]];
  const wave = byHand(tilted, { chamfer: 8, shake: 2 }).map(([x, y], i): Point => [x + 4 * Math.sin(i / 15), y + 4 * Math.cos(i / 15)]);
  const got = orthogonalize(wave);
  assert.ok(got && got.length === 4 && axisAligned(got), JSON.stringify(got));
  // A small L, 60 across: the dent stays.
  const small: Point[] = L.map(([x, y]): Point => [x / 4, y / 4]);
  const s = orthogonalize(byHand(small, { step: 3, shake: 1 }));
  assert.ok(sameCorners(s, small, 3), JSON.stringify(s));
});

test('the next freeshape style and what to tell when a form did not fit', async () => {
  const { readFreeshapeStyle, formToast } = await import('../src/core/freeshapeForm.ts');
  assert.deepEqual(readFreeshapeStyle(undefined), { form: 'hand' });
  assert.deepEqual(readFreeshapeStyle({ form: 'orthogonal' }), { form: 'orthogonal' });
  assert.deepEqual(readFreeshapeStyle({ form: 'round' }, { form: 'straight' }), { form: 'straight' });
  assert.equal(formToast('orthogonal', 'orthogonal'), null);
  assert.equal(formToast('orthogonal', 'straight'), '直交に整えられないため、直線にしました');
  assert.equal(formToast('straight', 'hand'), '形を整えられませんでした');
  assert.equal(formToast('orthogonal', 'hand'), '形を整えられませんでした');
});
