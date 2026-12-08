import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ARROWHEAD_SIZES, arrowheadLength } from '../src/core/arrowheads.ts';
import { createElement, DEFAULT_STYLE } from '../src/core/elements.ts';
import { applyStyleTo, pickStyle } from '../src/core/clipboard.ts';
import { serialize, parse, DEFAULT_APP_STATE } from '../src/core/scene.ts';
import { applyOps } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { readLineStyle } from '../src/core/route.ts';
import type { DrawElement, LinearElement, Point } from '../src/core/types.ts';

const arrow = (points: Point[], extra: Partial<LinearElement> = {}): LinearElement => ({ ...createElement('arrow', 0, 0), id: 'k', points, ...extra });
let n = 0;
const ctx = (): OpsContext => ({ measure: (t, size) => t.length * size / 2, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280) });

test('the three sizes; missing is medium; a short line takes at most half its length', () => {
  assert.deepEqual(ARROWHEAD_SIZES, { small: 15, medium: 30, large: 45 });
  const long: Point[] = [[0, 0], [200, 0]];
  assert.equal(arrowheadLength(arrow(long)), 30);
  assert.equal(arrowheadLength(arrow(long, { arrowheadSize: 'small' })), 15);
  assert.equal(arrowheadLength(arrow(long, { arrowheadSize: 'large' })), 45);
  assert.equal(arrowheadLength(arrow([[0, 0], [40, 0]], { arrowheadSize: 'large' })), 20);
  assert.equal(arrowheadLength(arrow([[0, 0], [30, 0], [30, 10]], { arrowheadSize: 'large' })), 20);
});

test('the file keeps triangles and sizes; unknown ones are dropped; an old file reads as before', () => {
  const k = arrow([[0, 0], [100, 0]], { startArrowhead: 'triangle', endArrowhead: 'triangle', arrowheadSize: 'large' });
  const r = parse(serialize([k], DEFAULT_APP_STATE));
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.elements, [k]);
  const raw = JSON.parse(serialize([k], DEFAULT_APP_STATE));
  raw.elements[0].startArrowhead = 'star';
  raw.elements[0].endArrowhead = 'star';
  raw.elements[0].arrowheadSize = 'huge';
  const bad = parse(JSON.stringify(raw));
  assert.ok(bad.ok);
  if (!bad.ok) return;
  const el = bad.elements[0];
  assert.ok(el.type === 'arrow' && el.startArrowhead === null && el.endArrowhead === 'arrow' && !('arrowheadSize' in el));
  const plain = arrow([[0, 0], [100, 0]]);
  const again = parse(serialize([plain], DEFAULT_APP_STATE));
  assert.ok(again.ok && again.elements[0].type === 'arrow' && again.elements[0].endArrowhead === 'arrow' && !('arrowheadSize' in again.elements[0]));
});

test('style: a size and a triangle go on a line; a rectangle takes neither; copied with the style', () => {
  const line = { ...createElement('line', 0, 0), points: [[0, 0], [100, 0]] satisfies Point[] };
  const big = applyStyleTo(line, { arrowheadSize: 'large', endArrowhead: 'triangle' });
  assert.ok(big.type === 'line' && big.arrowheadSize === 'large' && big.endArrowhead === 'triangle');
  const rect = createElement('rectangle', 0, 0);
  assert.equal(applyStyleTo(rect, { arrowheadSize: 'large' }), rect);
  assert.equal(pickStyle(big).arrowheadSize, 'large');
});

test('the next line style keeps a size; unknown is the fallback', () => {
  assert.equal(readLineStyle({ arrowheadSize: 'small' }).arrowheadSize, 'small');
  assert.equal(readLineStyle({ arrowheadSize: 'huge' }).arrowheadSize, 'medium');
  assert.equal(readLineStyle({}, { route: 'curve', corners: 'sharp', arrowheadSize: 'large' }).arrowheadSize, 'large');
});

test('ops: create, connect and update take kinds and sizes; bad values are refused', () => {
  const r = applyOps([], [
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 0, width: 50, height: 50 } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', x: 300, y: 0, width: 50, height: 50 } },
    { op: 'create', ref: 'l', element: { type: 'arrow', x: 0, y: 200, points: [[0, 0], [100, 0]], endArrowhead: 'triangle', arrowheadSize: 'small' } },
    { op: 'connect', ref: 'c', from: 'a', to: 'b', startArrowhead: 'triangle', arrowheadSize: 'large' },
  ], ctx());
  assert.ok(r.ok, r.ok ? '' : r.error);
  if (!r.ok) return;
  const [, , l, c] = r.elements;
  assert.ok(l.type === 'arrow' && l.endArrowhead === 'triangle' && l.arrowheadSize === 'small');
  assert.ok(c.type === 'arrow' && c.startArrowhead === 'triangle' && c.endArrowhead === 'arrow' && c.arrowheadSize === 'large');
  const els: DrawElement[] = r.elements;
  const up = applyOps(els, [{ op: 'update', id: l.id, set: { startArrowhead: 'arrow', arrowheadSize: 'medium' } }], ctx());
  assert.ok(up.ok && up.elements[2].type === 'arrow' && up.elements[2].startArrowhead === 'arrow' && up.elements[2].arrowheadSize === 'medium');
  for (const set of [{ endArrowhead: 'star' }, { arrowheadSize: 'huge' }, { startArrowhead: 3 }]) {
    const bad = applyOps(els, [{ op: 'update', id: l.id, set }], ctx());
    assert.equal(bad.ok, false, JSON.stringify(set));
  }
  const none = applyOps(els, [{ op: 'update', id: l.id, set: { endArrowhead: null } }], ctx());
  assert.ok(none.ok && none.elements[2].type === 'arrow' && none.elements[2].endArrowhead === null);
});

test('a head reaches past the line\'s points (for the export box); none without heads', async () => {
  const { arrowheadCorners } = await import('../src/core/arrowheads.ts');
  const k = { ...arrow([[0, 0], [200, 0]], { arrowheadSize: 'large', endArrowhead: 'triangle' }), x: 10, y: 50 };
  const corners = arrowheadCorners(k);
  assert.equal(corners.length, 3);
  assert.ok(Math.max(...corners.map((p) => p[1])) > 50 + 15 && Math.min(...corners.map((p) => p[1])) < 50 - 15, JSON.stringify(corners));
  assert.deepEqual(arrowheadCorners({ ...k, endArrowhead: null }), []);
});

test('describe shows arrowheads and sizes that differ from the kind\'s own; a line without a size copies medium', async () => {
  const { describeScene } = await import('../src/core/ops.ts');
  const plain = arrow([[0, 0], [100, 0]]);
  const odd = { ...arrow([[0, 0], [100, 0]], { startArrowhead: 'triangle', endArrowhead: null, arrowheadSize: 'small' }), id: 'k2' };
  const [a, b] = describeScene([plain, odd], 0).elements;
  assert.ok(!('startArrowhead' in a) && !('endArrowhead' in a) && !('arrowheadSize' in a));
  assert.equal(b.startArrowhead, 'triangle');
  assert.equal(b.endArrowhead, null);
  assert.equal(b.arrowheadSize, 'small');
  assert.equal(pickStyle(plain).arrowheadSize, 'medium');
});
