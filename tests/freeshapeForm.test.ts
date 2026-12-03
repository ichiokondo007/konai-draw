import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from '../src/core/elements.ts';
import { rotatePoint } from '../src/core/rotate.ts';
import { fitEllipse, formToast, freeshapePath, orthogonalize, readFreeshapeStyle, reform, straighten } from '../src/core/freeshapeForm.ts';
import type { FreeshapeElement, Point } from '../src/core/types.ts';

/** The corners traced round by hand: points about `step` apart, a little shaky, starting `shift` along the first side. */
function byHand(corners: readonly Point[], { step = 6, shake = 2, chamfer = 0, round = 0 } = {}): Point[] {
  if (round) return byHand(rounded(corners, round), { step, shake });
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

/** Each corner replaced by a curve of radius about `r` (a quadratic through the corner, ten points). */
function rounded(corners: readonly Point[], r: number): Point[] {
  const out: Point[] = [];
  const n = corners.length;
  const toward = (a: Point, b: Point): Point => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]); return [a[0] + ((b[0] - a[0]) * r) / d, a[1] + ((b[1] - a[1]) * r) / d]; };
  for (let i = 0; i < n; i++) {
    const c = corners[i], a = toward(c, corners[(i + n - 1) % n]), b = toward(c, corners[(i + 1) % n]);
    for (let k = 0; k <= 10; k++) {
      const t = k / 10;
      out.push([(1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1]]);
    }
  }
  return out;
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
    assert.deepEqual(readFreeshapeStyle({ form: 'orthogonal' }), { form: 'orthogonal', roundCorners: false });
  assert.deepEqual(readFreeshapeStyle({ form: 'round' }, { form: 'straight', roundCorners: false }), { form: 'straight', roundCorners: false });
  assert.equal(formToast('orthogonal', 'orthogonal'), null);
  assert.equal(formToast('orthogonal', 'straight'), '直交に整えられないため、直線にしました');
  assert.equal(formToast('straight', 'hand'), '形を整えられませんでした');
  assert.equal(formToast('orthogonal', 'hand'), '形を整えられませんでした');
});

test('orthogonal: generously rounded hand corners, every time', () => {
  for (const r of [30, 40, 50]) {
    for (let seed = 0; seed < 5; seed++) {
      const hand = byHand(RECT, { round: r, shake: 2 + (seed % 3) }).map(([x, y], i): Point => [x + Math.sin(i * (seed + 1)) * 1.5, y + Math.cos(i * (seed + 2)) * 1.5]);
      const got = orthogonalize(hand);
      assert.ok(sameCorners(got, RECT, 6), `r ${r} seed ${seed}: ${JSON.stringify(got)}`);
    }
  }
  assert.ok(sameCorners(orthogonalize(byHand(RECT, { chamfer: 40 })), RECT, 6));
  // An L with rounded corners keeps its dent.
  assert.ok(sameCorners(orthogonalize(byHand(L, { round: 25 })), L, 6), JSON.stringify(orthogonalize(byHand(L, { round: 25 }))));
});

test('straight: a stroke that overshoots its start is not drawn twice along the first side', () => {
  const over: Point[] = [...byHand(RECT, { shake: 0 }), [8, 0], [14, 0], [20, 0]].map(([x, y]): Point => [x, y]);
  // byHand starts half way along the top; the overshoot runs on along it past the start.
  const start = over[0];
  const tail: Point[] = [[start[0] + 8, start[1]], [start[0] + 16, start[1]], [start[0] + 20, start[1] + 1]];
  const got = straighten([...over.slice(0, -3), ...tail]);
  assert.ok(sameCorners(got, RECT, 6), JSON.stringify(got));
});

test('orthogonal makes a circle a square (asked for, level and upright is what it gets)', () => {
  const circle: Point[] = Array.from({ length: 80 }, (_, i): Point => [150 + 100 * Math.cos((i / 80) * 2 * Math.PI), 150 + 100 * Math.sin((i / 80) * 2 * Math.PI)]);
  const got = orthogonalize(circle);
  assert.ok(got && got.length === 4 && axisAligned(got), JSON.stringify(got));
});

test('reform keeps a turned freeshape where it is: there and back lands on the same spot', () => {
  const el = { ...shapeOf(byHand(RECT, { round: 30 })), angle: 1.2 };
  const o = reform(el, 'orthogonal').el;
  // Where the hand points are seen (turned round the centre of the shape's box): the same before and after.
  const seen = (e: FreeshapeElement, pts: readonly Point[]): Point[] => {
    const xs = e.points.map((p) => p[0]), ys = e.points.map((p) => p[1]);
    const c: Point = [e.x + (Math.min(...xs) + Math.max(...xs)) / 2, e.y + (Math.min(...ys) + Math.max(...ys)) / 2];
    return pts.map(([px, py]): Point => rotatePoint([e.x + px, e.y + py], c, e.angle));
  };
  const before = seen(el, el.points), after = seen(o, o.handPoints ?? []);
  assert.ok(before.every((p, i) => Math.hypot(p[0] - after[i][0], p[1] - after[i][1]) < 1e-6), JSON.stringify([before[0], after[0]]));
  const back = reform(o, 'hand').el;
  assert.ok(Math.abs(back.x - el.x) < 1e-9 && Math.abs(back.y - el.y) < 1e-9, JSON.stringify([back.x - el.x, back.y - el.y]));
  assert.deepEqual(back.points, el.points);
  // Unturned, it does not move at all.
  assert.equal(reform(shapeOf(byHand(RECT, { round: 30 })), 'orthogonal').el.x, 10);
});

/** An ellipse (centre, half axes, tilt) traced by hand: `n` points, shaky by `shake`, starting at `phase`. */
function ellipseByHand(cx: number, cy: number, a: number, b: number, tilt = 0, { n = 90, shake = 2, phase = 0.7 } = {}): Point[] {
  const c = Math.cos(tilt), s = Math.sin(tilt);
  return Array.from({ length: n }, (_, i): Point => {
    const t = phase + (i / n) * 2 * Math.PI;
    const u = a * Math.cos(t), v = b * Math.sin(t);
    return [cx + u * c - v * s + Math.sin(i * 2.3) * shake, cy + u * s + v * c + Math.cos(i * 1.7) * shake];
  });
}
/** Centre, half axes (long first) and the long axis's tilt (radians, −π/2..π/2) of the fitted points. */
function measure(pts: readonly Point[]) {
  const cx = pts.reduce((t, p) => t + p[0], 0) / pts.length, cy = pts.reduce((t, p) => t + p[1], 0) / pts.length;
  const r = pts.map(([x, y]) => Math.hypot(x - cx, y - cy));
  const far = pts[r.indexOf(Math.max(...r))];
  return { cx, cy, a: Math.max(...r), b: Math.min(...r), tilt: Math.atan((far[1] - cy) / (far[0] - cx || 1e-9)) };
}

test('ellipse: a shaky circle becomes a true circle, a shaky ellipse an ellipse', () => {
  const circle = fitEllipse(ellipseByHand(200, 150, 100, 95));
  assert.ok(circle && circle.length === 64);
  const m = measure(circle);
  assert.ok(Math.abs(m.cx - 200) < 3 && Math.abs(m.cy - 150) < 3, JSON.stringify(m));
  assert.ok(Math.abs(m.a - m.b) < 1e-6 && Math.abs(m.a - 97.5) < 4, JSON.stringify(m));
  const oval = fitEllipse(ellipseByHand(0, 0, 150, 75));
  assert.ok(oval);
  const o = measure(oval);
  assert.ok(Math.abs(o.a - 150) < 6 && Math.abs(o.b - 75) < 6 && Math.abs(o.tilt) < 1e-6, JSON.stringify(o));
});

test('ellipse: a tilted ellipse keeps its tilt; a slight tilt is made level', () => {
  const t = measure(fitEllipse(ellipseByHand(0, 0, 150, 70, Math.PI / 6)) ?? []);
  assert.ok(Math.abs(t.tilt - Math.PI / 6) < 0.05 && Math.abs(t.a - 150) < 6, JSON.stringify(t));
  const level = fitEllipse(ellipseByHand(0, 0, 150, 70, (5 * Math.PI) / 180));
  assert.ok(level && Math.abs(measure(level).tilt) < 1e-6);
});

test('ellipse: a box, an L and a tiny loop are not ellipses', () => {
  assert.equal(fitEllipse(byHand(RECT)), null);
  assert.equal(fitEllipse(byHand(L)), null);
  assert.equal(fitEllipse([[0, 0], [1, 0], [0, 1]]), null);
  assert.equal(fitEllipse([[0, 0], [5, 0], [10, 0], [5, 0]]), null);
});

test('reform: 楕円 from the hand points; one that does not fit stays as it was', () => {
  const hand = ellipseByHand(100, 100, 90, 60);
  const el = shapeOf(hand);
  const e = reform(el, 'ellipse');
  assert.equal(e.form, 'ellipse');
  assert.equal(e.el.points.length, 64);
  assert.deepEqual(e.el.handPoints, hand);
  // From 楕円 to 直交: worked out from the hand points (a rounded box would not fit an ellipse's 64 points the same).
  const o = reform(reform(shapeOf(byHand(RECT, { round: 30 })), 'ellipse').el, 'orthogonal');
  assert.equal(o.form, 'orthogonal');
  // A box asked to be 楕円 stays orthogonal, as it was.
  const box = reform(shapeOf(byHand(RECT)), 'orthogonal').el;
  const kept = reform(box, 'ellipse');
  assert.equal(kept.form, 'orthogonal');
  assert.equal(kept.el, box);
  assert.equal(formToast('ellipse', 'orthogonal'), '楕円に整えられませんでした');
  assert.equal(formToast('ellipse', 'hand'), '楕円に整えられませんでした');
});

test('the next freeshape style has its corners too', () => {
  assert.deepEqual(readFreeshapeStyle(undefined), { form: 'hand', roundCorners: false });
  assert.deepEqual(readFreeshapeStyle({ form: 'ellipse', roundCorners: true }), { form: 'ellipse', roundCorners: true });
  assert.deepEqual(readFreeshapeStyle({ roundCorners: 'yes' }, { form: 'straight', roundCorners: true }), { form: 'straight', roundCorners: true });
});

test('paths: a rounded polygon and an ellipse are closed curves; sharp corners and by hand have none', () => {
  const box = { ...reform(shapeOf(byHand(RECT)), 'orthogonal').el, roundCorners: true };
  const d = freeshapePath(box);
  assert.ok(d && d.startsWith('M') && d.trim().endsWith('Z') && (d.match(/Q/g) ?? []).length === 4, d ?? '');
  // The corners are cut by at most 32 (a quarter of the 200 side is 50).
  const [mx, my] = (d ?? '').slice(1).trim().split(/\s+/).map(Number);
  assert.ok(Number.isFinite(mx) && Number.isFinite(my));
  assert.equal(freeshapePath({ ...box, roundCorners: false }), null);
  const oval = reform(shapeOf(ellipseByHand(100, 100, 90, 60)), 'ellipse').el;
  const e = freeshapePath(oval);
  assert.ok(e && (e.match(/Q/g) ?? []).length === 64 && e.trim().endsWith('Z'));
  // Corners of an ellipse are never rounded twice; by hand there is no path.
  assert.equal(freeshapePath({ ...oval, roundCorners: true }), e);
  assert.equal(freeshapePath(shapeOf(byHand(RECT))), null);
});

test('ellipse: small circles drawn past their start still fit', () => {
  for (const [r, over] of [[20, 10], [30, 10], [40, 15], [50, 19]]) {
    const step = 4;
    const n = Math.ceil((2 * Math.PI * r) / step);
    const extra = Math.ceil(over / step);
    const pts = Array.from({ length: n + extra }, (_, i): Point => [100 + r * Math.cos((i / n) * 2 * Math.PI), 100 + r * Math.sin((i / n) * 2 * Math.PI)]);
    assert.ok(fitEllipse(pts), `r ${r} overshoot ${over}`);
  }
});
