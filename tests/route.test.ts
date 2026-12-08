import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bendAt, bendHandle, linePath, readLineStyle, routePoints } from '../src/core/route.ts';
import { createElement } from '../src/core/elements.ts';
import type { LinearElement, Point } from '../src/core/types.ts';

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const close = (a: readonly Point[], b: readonly Point[]) => a.length === b.length && a.every((p, i) => Math.abs(p[0] - b[i][0]) < 1e-6 && Math.abs(p[1] - b[i][1]) < 1e-6);

test('elbow between two boxes side by side: out of the facing sides\' middles, two right angles, the bend half way', () => {
  const pts = routePoints('elbow', { point: [0, 0], box: box(0, 0, 100, 60) }, { point: [0, 0], box: box(300, 200, 100, 60) }, 0.5, 4);
  assert.ok(close(pts, [[104, 30], [200, 30], [200, 230], [296, 230]]), JSON.stringify(pts));
  const left = routePoints('elbow', { point: [0, 0], box: box(0, 0, 100, 60) }, { point: [0, 0], box: box(300, 200, 100, 60) }, 0.25, 4);
  assert.equal(left[1][0], 104 + 0.25 * 192);
});

test('elbow between boxes one above the other runs up and down; level ends give a straight line', () => {
  const pts = routePoints('elbow', { point: [0, 0], box: box(0, 0, 100, 60) }, { point: [0, 0], box: box(150, 300, 100, 60) }, 0.5, 4);
  assert.ok(close(pts, [[50, 64], [50, 180], [200, 180], [200, 296]]), JSON.stringify(pts));
  const level = routePoints('elbow', { point: [0, 0], box: box(0, 0, 100, 60) }, { point: [0, 0], box: box(300, 0, 100, 60) }, 0.5, 4);
  assert.ok(close(level, [[104, 30], [296, 30]]), JSON.stringify(level));
});

test('elbow from a free point to a box, and between free points', () => {
  const toBox = routePoints('elbow', { point: [0, 0], box: null }, { point: [0, 0], box: box(300, 100, 100, 60) }, 0.5, 4);
  assert.ok(close(toBox, [[0, 0], [148, 0], [148, 130], [296, 130]]), JSON.stringify(toBox));
  const free = routePoints('elbow', { point: [0, 0], box: null }, { point: [100, 300], box: null }, 0.5, 4);
  assert.ok(close(free, [[0, 0], [0, 150], [100, 150], [100, 300]]), JSON.stringify(free));
  // Both ends at one point: one point twice at most, never NaN.
  const same = routePoints('elbow', { point: [5, 5], box: null }, { point: [5, 5], box: null }, 0.5, 4);
  assert.ok(same.length >= 1 && same.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])));
});

test('a fan from one side to three boxes in a column shares its first section', () => {
  const from = { point: [0, 0] as Point, box: box(0, 100, 100, 60) };
  const ends = [0, 130, 260].map((y) => routePoints('elbow', from, { point: [0, 0], box: box(300, y, 60, 40) }, 0.5, 4));
  for (const pts of ends) assert.deepEqual(pts[0], [104, 130]);
  assert.ok(ends.every((pts) => pts[1][0] === ends[0][1][0]), JSON.stringify(ends.map((p) => p[1])));
});

test('curve: an S leaving and entering level, through both ends', () => {
  const pts = routePoints('curve', { point: [0, 0], box: box(0, 0, 100, 60) }, { point: [0, 0], box: box(300, 200, 100, 60) }, 0.5, 4);
  assert.equal(pts.length, 25);
  assert.ok(close([pts[0], pts[24]], [[104, 30], [296, 230]]));
  // Leaves level and enters level: the first and last steps run along x.
  assert.ok(Math.abs(pts[1][1] - pts[0][1]) < Math.abs(pts[1][0] - pts[0][0]));
  assert.ok(Math.abs(pts[24][1] - pts[23][1]) < Math.abs(pts[24][0] - pts[23][0]));
});

const line = (points: Point[], extra: Partial<LinearElement> = {}): LinearElement => ({ ...createElement('arrow', 10, 20), points, ...extra });

test('the bend handle sits on the middle section; dragging it gives the share along the line', () => {
  const el = line([[0, 0], [100, 0], [100, 200], [200, 200]], { route: 'elbow' });
  assert.deepEqual(bendHandle(el), [110, 120]);
  assert.equal(bendAt(el, [60, 999]), 0.25);
  // Never right at an end: the first and last sections always leave and enter their sides (and the handle stays).
  assert.equal(bendAt(el, [-500, 0]), 0.05);
  assert.equal(bendAt(el, [900, 0]), 0.95);
  assert.equal(bendHandle(line([[0, 0], [100, 0]], { route: 'elbow' })), null);
  assert.equal(bendHandle(line([[0, 0], [100, 0], [100, 200], [200, 200]], { route: 'straight' })), null);
});

test('paths: round elbows and curves are paths; straight and sharp elbows are not', () => {
  const el = line([[0, 0], [100, 0], [100, 200], [200, 200]], { route: 'elbow', corners: 'round' });
  const d = linePath(el);
  assert.ok(d && d.startsWith('M 10 20') && (d.match(/Q/g) ?? []).length === 2 && d.endsWith('L 210 220'), d ?? '');
  assert.equal(linePath({ ...el, corners: 'sharp' }), null);
  assert.equal(linePath(line([[0, 0], [100, 50]])), null);
  const c = linePath(line([[0, 0], [50, 10], [100, 50], [150, 60]], { route: 'curve' }));
  assert.ok(c && c.startsWith('M 10 20') && c.includes('Q') && c.endsWith('L 160 80'), c ?? '');
});

test('the next line style: straight and sharp by default', () => {
  const m = { arrowheadSize: 'medium' };
  assert.deepEqual(readLineStyle(undefined), { route: 'straight', corners: 'sharp', ...m });
  assert.deepEqual(readLineStyle({ route: 'elbow', corners: 'smooth' }), { route: 'elbow', corners: 'smooth', ...m });
  assert.deepEqual(readLineStyle({ route: 'zigzag' }, { route: 'curve', corners: 'round', arrowheadSize: 'large' }), { route: 'curve', corners: 'round', arrowheadSize: 'large' });
  // Saved by 0.6.0: round elbows stay round.
  assert.deepEqual(readLineStyle({ route: 'elbow', roundElbows: true }), { route: 'elbow', corners: 'round', ...m });
});

test('elbows and curves are worked out again whenever the elements change; unchanged ones stay the same object', async () => {
  const { updateBoundArrows } = await import('../src/core/bindings.ts');
  const { move } = await import('../src/core/hit.ts');
  const a = { ...createElement('rectangle', 0, 0), id: 'a', width: 100, height: 60 };
  const b = { ...createElement('rectangle', 300, 200), id: 'b', width: 100, height: 60 };
  const arrow: LinearElement = { ...line([[0, 0], [10, 10]]), id: 'k', route: 'elbow', startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' } };
  const [, , k1] = updateBoundArrows([a, b, arrow]);
  assert.ok(k1.type === 'arrow');
  const seen = (el: LinearElement) => el.points.map(([x, y]): Point => [el.x + x, el.y + y]);
  assert.ok(k1.type === 'arrow' && close(seen(k1), [[104, 30], [200, 30], [200, 230], [296, 230]]), JSON.stringify(k1.type === 'arrow' && seen(k1)));
  // Nothing moved: the same objects.
  const again = updateBoundArrows([a, b, k1]);
  assert.equal(again[2], k1);
  // The end shape moved right: worked out again, still turning half way.
  const [, , k2] = updateBoundArrows([a, move(b, 100, 0), k1]);
  assert.ok(k2.type === 'arrow' && close(seen(k2), [[104, 30], [250, 30], [250, 230], [396, 230]]));
  // Moved far down: now further apart up and down, so it runs out of the bottom and into the top.
  const [, , k3] = updateBoundArrows([a, move(b, 0, 300), k1]);
  assert.ok(k3.type === 'arrow' && close(seen(k3).slice(0, 1), [[50, 64]]) && close(seen(k3).slice(-1), [[350, 496]]), JSON.stringify(k3.type === 'arrow' && seen(k3)));
  // A free elbow drawn as two points gets its turns; turned, it is laid out level again at angle 0.
  const [free] = updateBoundArrows([{ ...line([[0, 0], [200, 100]]), route: 'elbow', angle: 0.5 }]);
  assert.ok(free.type === 'arrow' && free.angle === 0 && free.points.length === 4, JSON.stringify(free));
  // A straight line is left as it was.
  const plain = line([[0, 0], [200, 100]]);
  assert.equal(updateBoundArrows([plain])[0], plain);
});

test('made straight again, an elbow keeps only its ends; a pasted or picked route goes through the same', async () => {
  const { withRoute } = await import('../src/core/route.ts');
  const { applyStyleTo } = await import('../src/core/clipboard.ts');
  const el = line([[0, 0], [100, 0], [100, 200], [200, 200]], { route: 'elbow' });
  const s = withRoute(el, 'straight');
  assert.deepEqual(s.points, [[0, 0], [200, 200]]);
  assert.equal(s.route, 'straight');
  assert.equal(withRoute(el, 'elbow'), el);
  assert.deepEqual(applyStyleTo(el, { route: 'straight' }).points, [[0, 0], [200, 200]]);
  assert.equal(applyStyleTo(el, { startArrowhead: 'arrow' }).startArrowhead, 'arrow');
  // A rectangle takes no route nor arrowheads.
  const rect = createElement('rectangle', 0, 0);
  assert.equal(applyStyleTo(rect, { route: 'elbow', startArrowhead: 'arrow' }), rect);
});

test('an elbow that comes loose keeps the way it ran', async () => {
  const { updateBoundArrows, unbindMissing } = await import('../src/core/bindings.ts');
  const a = { ...createElement('rectangle', 0, 0), id: 'a', width: 100, height: 400 };
  const b = { ...createElement('rectangle', 300, 0), id: 'b', width: 100, height: 10 };
  const k: LinearElement = { ...line([[0, 0], [10, 10]]), id: 'k', route: 'elbow', startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' } };
  const [, , bound] = updateBoundArrows([a, b, k]);
  assert.ok(bound.type === 'arrow' && bound.points[0][1] === bound.points[1][1], 'runs level out of the side');
  // Both shapes gone: the ends are free, and it still runs level.
  const [loose] = updateBoundArrows(unbindMissing([bound]));
  assert.ok(loose.type === 'arrow' && loose.points.length === 4 && loose.points[0][1] === loose.points[1][1], JSON.stringify(loose.type === 'arrow' && loose.points));
  // One shape gone: still level.
  const [, half] = updateBoundArrows(unbindMissing([a, bound]));
  assert.ok(half.type === 'arrow' && half.points[0][1] === half.points[1][1], JSON.stringify(half.type === 'arrow' && half.points));
});

test('corners on a straight line with waypoints: round turns, or smooth curves pulled toward each point', async () => {
  const { lineOutline } = await import('../src/core/route.ts');
  const v = line([[0, 0], [100, 100], [200, 0]]);
  assert.equal(linePath(v), null);
  const round = linePath({ ...v, corners: 'round' });
  assert.ok(round && (round.match(/Q/g) ?? []).length === 1, round ?? '');
  // One waypoint, smooth: one curve from start to end with the waypoint as its pull.
  assert.equal(linePath({ ...v, corners: 'smooth' }), 'M 10 20 Q 110 120 210 20');
  // Two waypoints: to the middle of the section between them, then on to the end.
  assert.equal(linePath({ ...line([[0, 0], [100, 0], [100, 100], [200, 100]]), corners: 'smooth' }), 'M 10 20 Q 110 20 110 70 Q 110 120 210 120');
  // Two points only: a plain line whatever the corners.
  assert.equal(linePath({ ...line([[0, 0], [100, 0]]), corners: 'smooth' }), null);
  // The outline of a smooth line follows the curve: its lowest point is half way down, not at the waypoint.
  const out = lineOutline({ ...v, corners: 'smooth' });
  const low = Math.max(...out.map((p) => p[1]));
  assert.ok(Math.abs(low - 70) < 1, String(low));
  assert.deepEqual(lineOutline(v), [[10, 20], [110, 120], [210, 20]]);
});

test('clicks on a smooth line follow its curve', async () => {
  const { hitTest } = await import('../src/core/hit.ts');
  const v = { ...line([[0, 0], [100, 100], [200, 0]]), corners: 'smooth' as const };
  assert.ok(hitTest(v, 110, 70));
  assert.equal(hitTest(v, 110, 118), false);
  assert.ok(hitTest({ ...v, corners: 'sharp' }, 110, 118));
});

test('a file from 0.6.0 with round elbows reads round; unknown corners are sharp', async () => {
  const { parse, serialize } = await import('../src/core/scene.ts');
  const el = line([[0, 0], [100, 0], [100, 200], [200, 200]], { route: 'elbow', corners: 'smooth' });
  const r = parse(serialize([el], {}));
  assert.ok(r.ok);
  assert.deepEqual(r.elements, [el]);
  const raw = JSON.parse(serialize([el], {}));
  delete raw.elements[0].corners;
  raw.elements[0].roundElbows = true;
  const old = parse(JSON.stringify(raw));
  assert.ok(old.ok && old.elements[0].type === 'arrow' && old.elements[0].corners === 'round');
  raw.elements[0].roundElbows = false;
  raw.elements[0].corners = 'wavy';
  const odd = parse(JSON.stringify(raw));
  assert.ok(odd.ok && odd.elements[0].type === 'arrow' && odd.elements[0].corners === 'sharp');
});

test('waypoints of a straight line: dots on its turns, faint dots on its sections\' middles', async () => {
  const { waypointHandles } = await import('../src/core/bindings.ts');
  const el = line([[0, 0], [100, 0], [100, 10]]);
  // The short last section (10) gets no faint dot at a minimum of 24.
  assert.deepEqual(waypointHandles(el, 24), [{ point: [60, 20], index: 1, virtual: true }, { point: [110, 20], index: 1, virtual: false }]);
  assert.deepEqual(waypointHandles({ ...el, route: 'elbow' }, 24), []);
});

test('adding, moving and taking away a waypoint; a turned line keeps its other points where they are drawn', async () => {
  const { insertWaypoint, moveWaypoint, removeWaypoint, endPoints } = await import('../src/core/bindings.ts');
  const el = line([[0, 0], [200, 0]]);
  const v = insertWaypoint(el, 1, [110, 120]);
  assert.deepEqual(v.points.map(([x, y]) => [v.x + x, v.y + y]), [[10, 20], [110, 120], [210, 20]]);
  const m = moveWaypoint(v, 1, [110, 220]);
  assert.deepEqual(m.points.map(([x, y]) => [m.x + x, m.y + y]), [[10, 20], [110, 220], [210, 20]]);
  const r = removeWaypoint(m, 1);
  assert.deepEqual(r.points.map(([x, y]) => [r.x + x, r.y + y]), [[10, 20], [210, 20]]);
  // Ends can't be taken away.
  assert.equal(removeWaypoint(r, 0), r);
  const turned = { ...el, angle: Math.PI / 2 };
  const [s0, e0] = endPoints(turned);
  const t = insertWaypoint(turned, 1, [0, 0]);
  const [s1, e1] = endPoints(t);
  assert.equal(t.angle, 0);
  assert.ok(Math.hypot(s1[0] - s0[0], s1[1] - s0[1]) < 1e-9 && Math.hypot(e1[0] - e0[0], e1[1] - e0[1]) < 1e-9);
});

test('a bound line\'s ends aim at the waypoint next to them: an L from a side into a top', async () => {
  const { insertWaypoint, updateBoundArrows } = await import('../src/core/bindings.ts');
  const a = { ...createElement('rectangle', 0, 0), id: 'a', width: 80, height: 80 };
  const b = { ...createElement('rectangle', 150, 160), id: 'b', width: 80, height: 80 };
  const k: LinearElement = { ...line([[0, 0], [10, 10]]), id: 'k', startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' } };
  const [, , straight] = updateBoundArrows([a, b, k]);
  assert.ok(straight.type === 'arrow');
  const bent = insertWaypoint(straight, 1, [190, 40]);
  const [, , l] = updateBoundArrows([a, b, bent]);
  assert.ok(l.type === 'arrow');
  const seen = l.points.map(([x, y]): Point => [Math.round(l.x + x), Math.round(l.y + y)]);
  // Out of a's right side at its middle, across to the turn, down into b's top at its middle.
  assert.deepEqual(seen, [[84, 40], [190, 40], [190, 156]]);
});

test('an elbow from a bottom side to a top side leaves downward and enters from above', () => {
  const pts = routePoints('elbow', { point: [0, 0], box: box(0, 0, 100, 60), side: 'bottom', port: [50, 64] }, { point: [0, 0], box: box(300, 0, 100, 60), side: 'top', port: [350, -4] }, 0.5, 4);
  assert.ok(pts.length >= 4, JSON.stringify(pts));
  const [p0, p1] = pts, [q1, q0] = pts.slice(-2);
  assert.ok(Math.abs(p0[0] - p1[0]) < 1e-6 && p1[1] > p0[1], 'leaves downward ' + JSON.stringify(pts));
  assert.ok(Math.abs(q0[0] - q1[0]) < 1e-6 && q1[1] < q0[1], 'enters from above ' + JSON.stringify(pts));
  assert.ok(pts.slice(1).every((p, i) => Math.abs(p[0] - pts[i][0]) < 1e-6 || Math.abs(p[1] - pts[i][1]) < 1e-6), 'right angles ' + JSON.stringify(pts));
});

test('an elbow from a right side to a top side turns once', () => {
  const pts = routePoints('elbow', { point: [0, 0], box: box(0, 0, 100, 60), side: 'right', port: [104, 30] }, { point: [0, 0], box: box(300, 200, 100, 60), side: 'top', port: [350, 196] }, 0.5, 4);
  assert.ok(close(pts, [[104, 30], [350, 30], [350, 196]]), JSON.stringify(pts));
});
