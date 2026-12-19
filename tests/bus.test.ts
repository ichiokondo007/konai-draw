// A line tied to a line: a wire dropped on a shared rail (a wiring sketch's common ground), a message on a lifeline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, sizeFromDrag } from '../src/core/elements.ts';
import { jointDots, lineTargetAt, remapBindings, shareOnLine, unbindMissing, updateBoundArrows, wouldLoop } from '../src/core/bindings.ts';
import { parse, serialize } from '../src/core/scene.ts';
import { applyOps, describeScene } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import type { DrawElement, LinearElement, Point, ShapeElement } from '../src/core/types.ts';

const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const box = (id: string, x: number, y: number, w: number, h: number, o: Partial<ShapeElement> = {}): ShapeElement => ({ ...sizeFromDrag(createElement('rectangle', 0, 0), x, y, x + w, y + h), id, ...o });
const line = (id: string, pts: Point[], o: Partial<LinearElement> = {}): LinearElement => {
  const [x0, y0] = pts[0];
  return { ...createElement('line', x0, y0), id, x: x0, y: y0, width: Math.abs(pts[pts.length - 1][0] - x0), height: Math.abs(pts[pts.length - 1][1] - y0), points: pts.map(([x, y]): Point => [x - x0, y - y0]), ...o };
};
const abs = (el: DrawElement | undefined): Point[] => {
  assert.ok(el && (el.type === 'arrow' || el.type === 'line'));
  return el.points.map(([px, py]): Point => [el.x + px, el.y + py]);
};
const by = (els: readonly DrawElement[], id: string) => els.find((el) => el.id === id);
const rail = () => line('rail', [[0, 200], [400, 200]]);

test('an end tied to a line with no place drops straight onto it, and follows its shape and the line', () => {
  const s = box('s', 0, 0, 100, 60);
  const l = line('l', [[0, 0], [1, 1]], { startBinding: { elementId: 's' }, endBinding: { elementId: 'rail' } });
  const out = updateBoundArrows([s, rail(), l]);
  assert.deepEqual(abs(by(out, 'l')), [[50, 64], [50, 200]]);
  // The shape moved: the drop is under it again.
  assert.deepEqual(abs(by(updateBoundArrows([{ ...s, x: 200 }, rail(), by(out, 'l') ?? l]), 'l')), [[250, 64], [250, 200]]);
  // The rail moved down: the end goes with it.
  assert.deepEqual(abs(by(updateBoundArrows([s, line('rail', [[0, 300], [400, 300]]), by(out, 'l') ?? l]), 'l')), [[50, 64], [50, 300]]);
  // Past the rail's end, the drop stops at the end.
  assert.deepEqual(abs(by(updateBoundArrows([{ ...s, x: 500 }, rail(), l]), 'l'))[1], [400, 200]);
  // Laid out again, the same objects.
  assert.equal(by(updateBoundArrows(out), 'l'), by(out, 'l'));
});

test('an end with a place sits at that share of the way along the line, bends counted', () => {
  const bent = line('rail', [[0, 0], [100, 0], [100, 100]]);
  const l = line('l', [[300, 300], [1, 1]], { endBinding: { elementId: 'rail', at: 0.75 } });
  assert.deepEqual(abs(by(updateBoundArrows([bent, l]), 'l'))[1], [100, 50]);
  assert.ok(near(shareOnLine(bent, [103, 50]), 0.75));
  assert.equal(shareOnLine(bent, [-50, 0]), 0);
});

test('an elbow from a port to a rail: a short way out of the port, then straight onto the rail', () => {
  const s = box('s', 0, 0, 100, 100, { ports: [{ id: 'gnd', side: 'right' }, { id: 'b', side: 'bottom' }] });
  const l = line('l', [[0, 0], [1, 1]], { route: 'elbow', startBinding: { elementId: 's', port: 'gnd' }, endBinding: { elementId: 'rail' } });
  assert.deepEqual(abs(by(updateBoundArrows([s, rail(), l]), 'l')), [[100, 50], [120, 50], [120, 200]]);
  // Out of the bottom: straight down.
  const m = line('m', [[0, 0], [1, 1]], { route: 'elbow', startBinding: { elementId: 's', port: 'b' }, endBinding: { elementId: 'rail' } });
  assert.deepEqual(abs(by(updateBoundArrows([s, rail(), m]), 'm')), [[50, 100], [50, 200]]);
});

test('a branch of a branch is laid out after what it hangs on, whatever the order of the elements', () => {
  const s = box('s', 0, 0, 100, 60);
  const branch = line('branch', [[0, 0], [1, 1]], { startBinding: { elementId: 's' }, endBinding: { elementId: 'rail' } });
  const twig = line('twig', [[300, 130], [1, 1]], { endBinding: { elementId: 'branch' } });
  for (const els of [[s, rail(), branch, twig], [twig, branch, rail(), s]]) {
    const out = updateBoundArrows(els);
    assert.deepEqual(abs(by(out, 'branch')), [[50, 64], [50, 200]]);
    assert.deepEqual(abs(by(out, 'twig')), [[300, 130], [50, 130]]);
  }
});

test('what cannot stand comes loose: a line tied to itself, a ring, a line that is gone; a side on a line is dropped', () => {
  const a = line('a', [[0, 0], [100, 0]], { endBinding: { elementId: 'b' } });
  const b = line('b', [[0, 50], [100, 50]], { endBinding: { elementId: 'a' } });
  const self = line('c', [[0, 90], [100, 90]], { endBinding: { elementId: 'c' } });
  const gone = line('d', [[0, 120], [100, 120]], { startBinding: { elementId: 'nope' }, endBinding: { elementId: 'rail', side: 'top', at: 0.5 } });
  const out = unbindMissing([a, b, self, gone, rail()]);
  const ring = [by(out, 'a'), by(out, 'b')].map((el) => (el && el.type === 'line' ? el.endBinding : undefined));
  assert.equal(ring.filter((x) => x).length, 1, 'one of the two ends that close the ring is let go');
  const c = by(out, 'c'), d = by(out, 'd');
  assert.ok(c?.type === 'line' && c.endBinding === null);
  assert.ok(d?.type === 'line' && d.startBinding === null);
  assert.deepEqual(d.endBinding, { elementId: 'rail', at: 0.5 });
  assert.equal(wouldLoop([a, rail()], 'a', 'rail'), false);
  assert.equal(wouldLoop([a, line('b', [[0, 0], [1, 1]])], 'b', 'a'), true, 'a hangs on b: b cannot hang on a');
  assert.equal(wouldLoop([a], 'a', 'a'), true);
});

test('a file keeps a line tied to a line; copies are tied to the copy', () => {
  const s = box('s', 0, 0, 100, 60);
  const l = line('l', [[0, 0], [1, 1]], { startBinding: { elementId: 's' }, endBinding: { elementId: 'rail', at: 0.5 } });
  const read = parse(serialize(updateBoundArrows([s, rail(), l]), {}));
  assert.ok(read.ok);
  if (!read.ok) return;
  const back = by(read.elements, 'l');
  assert.ok(back?.type === 'line');
  assert.deepEqual(back.endBinding, { elementId: 'rail', at: 0.5 });
  const [copy] = remapBindings([l], new Map([['s', 's2'], ['rail', 'rail2']]));
  assert.ok(copy.type === 'line');
  assert.deepEqual(copy.endBinding, { elementId: 'rail2', at: 0.5 });
});

test('the joint of a line on a line is a dot; an arrowhead there, or the very end of the rail, has none', () => {
  const s = box('s', 0, 0, 100, 60);
  const l = line('l', [[0, 0], [1, 1]], { startBinding: { elementId: 's' }, endBinding: { elementId: 'rail' } });
  const arrow: LinearElement = { ...line('k', [[300, 0], [1, 1]], { endBinding: { elementId: 'rail' } }), type: 'arrow', endArrowhead: 'arrow' };
  const corner = line('m', [[400, 0], [1, 1]], { endBinding: { elementId: 'rail', at: 1 } });
  const dots = jointDots(updateBoundArrows([s, rail(), l, arrow, corner]));
  assert.equal(dots.length, 1);
  assert.deepEqual(dots[0].point, [50, 200]);
  assert.ok(dots[0].radius >= 3);
});

test('the line an end would be tied to where it is let go: the nearest within reach, never itself or what hangs on it', () => {
  const l = line('l', [[50, 0], [50, 100]]);
  const hanging = line('h', [[300, 100], [300, 198]], { endBinding: { elementId: 'rail' } });
  const els = [rail(), l, hanging];
  assert.equal(lineTargetAt(els, [50, 195], 8, 'l')?.id, 'rail');
  assert.equal(lineTargetAt(els, [50, 150], 8, 'l'), null);
  assert.equal(lineTargetAt(els, [50, 50], 8, 'l'), null, 'not itself');
  assert.equal(lineTargetAt(els, [300, 150], 8, 'rail'), null, 'h hangs on the rail: the rail cannot hang on h');
});

let n = 0;
const ctx = (): OpsContext => ({ measure: (t, size) => t.length * size / 2, now: Date.UTC(2026, 11, 19), style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280) });
const ok = (r: ReturnType<typeof applyOps>) => { if (!r.ok) throw new Error(`${r.index}: ${r.error}`); return r; };
const refused = (els: readonly DrawElement[], ops: unknown[], why: RegExp) => {
  const r = applyOps(els, ops, ctx());
  assert.equal(r.ok, false, 'expected a refusal');
  if (!r.ok) assert.match(r.error, why);
};
const RAIL = [
  { op: 'create', ref: 'a', element: { type: 'rectangle', key: 'a', x: 0, y: 0, width: 100, height: 60, ports: { bottom: ['GND'] } } },
  { op: 'create', ref: 'b', element: { type: 'rectangle', key: 'b', x: 300, y: 0, width: 100, height: 60 } },
  { op: 'create', ref: 'gnd', element: { type: 'line', key: 'gnd', points: [[0, 200], [500, 200]], label: 'GND' } },
];

test('connect to a line: from a shape or a port onto the rail; describe says so', () => {
  const r = ok(applyOps([], [...RAIL,
    { op: 'connect', key: 'w1', from: 'a', fromPort: 'GND', to: 'gnd', kind: 'line' },
    { op: 'connect', key: 'w2', from: 'b', to: 'gnd', toAt: 0.9, kind: 'line', route: 'elbow' },
  ], ctx()));
  assert.deepEqual(abs(by(r.elements, r.refs.w1 ?? r.ids[3])), [[50, 60], [50, 200]]);
  const w2 = abs(r.elements[4]);
  assert.deepEqual(w2[w2.length - 1], [450, 200]);
  const d = describeScene(r.elements, 1).elements;
  assert.deepEqual([d[3].from, d[3].fromPort, d[3].to, d[3].toAt], [r.elements[0].id, 'GND', r.elements[2].id, undefined]);
  assert.equal(d[4].toAt, 0.9);
  // No loose end is said of a wire on the rail, and the rail is no line across a shape.
  assert.deepEqual(r.warnings, []);
});

test('connect to a line refused: a side or a port on it, itself, a ring', () => {
  const base = ok(applyOps([], [...RAIL, { op: 'connect', key: 'w', from: 'a', to: 'gnd', kind: 'line' }], ctx())).elements;
  refused(base, [{ op: 'connect', from: 'b', to: 'gnd', toSide: 'top' }], /line has no sides.*toAt/);
  refused(base, [{ op: 'connect', from: 'b', to: 'gnd', toPort: 'x' }], /toPort/);
  refused(base, [{ op: 'reconnect', id: 'gnd', to: 'gnd' }], /itself/);
  refused(base, [{ op: 'reconnect', id: 'gnd', to: 'w' }], /ring/);
  // A rail deleted: what hung on it is loose again.
  const gone = ok(applyOps(base, [{ op: 'delete', ids: ['gnd'] }], ctx())).elements;
  const w = gone.find((el) => el.key === 'w');
  assert.ok(w?.type === 'line' && w.endBinding === null && w.startBinding?.elementId === base[0].id);
});

test('reconnect ties a loose line to a rail, and a rail moved takes its wires along', () => {
  const base = ok(applyOps([], [...RAIL, { op: 'create', element: { type: 'line', key: 'w', points: [[350, 64], [350, 150]] } }], ctx())).elements;
  const tied = ok(applyOps(base, [{ op: 'reconnect', id: 'w', from: 'b', to: 'gnd' }], ctx())).elements;
  assert.deepEqual(abs(tied.find((el) => el.key === 'w')), [[350, 64], [350, 200]]);
  const moved = ok(applyOps(tied, [{ op: 'move', ids: ['gnd'], dx: 0, dy: 50 }], ctx())).elements;
  assert.deepEqual(abs(moved.find((el) => el.key === 'w')), [[350, 64], [350, 250]]);
  // Laid out: the wire is no relation between boxes, and still hangs on the rail.
  const laid = ok(applyOps(tied, [{ op: 'connect', from: 'a', to: 'b' }, { op: 'layout', ids: ['a', 'b'], direction: 'LR' }], ctx())).elements;
  const w = laid.find((el) => el.key === 'w');
  assert.ok(w?.type === 'line' && w.endBinding?.elementId === base[2].id);
});
