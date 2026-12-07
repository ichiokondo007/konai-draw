import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from '../src/core/elements.ts';
import { alignMoves, distributeMoves, layoutTargets, readLayoutPrefs, spaceMoves } from '../src/core/layout.ts';
import type { LayoutTarget } from '../src/core/layout.ts';
import type { DrawElement, LinearElement, Point } from '../src/core/types.ts';

const rect = (id: string, x: number, y: number, w: number, h: number, o: { groupIds?: string[]; angle?: number } = {}): DrawElement => ({ ...createElement('rectangle', x, y), id, width: w, height: h, ...o });
const t = (id: string, x: number, y: number, w: number, h: number): LayoutTarget => ({ ids: [id], box: { x, y, width: w, height: h } });
// Three of different widths and heights (the spec's vertical sample).
const V = [t('A', 42, 25, 300, 64), t('B', 140, 139, 350, 80), t('C', 90, 273, 260, 48)];
const moved = (ts: readonly LayoutTarget[], ms: readonly Point[]) => ts.map((x, i) => ({ x: x.box.x + ms[i][0], y: x.box.y + ms[i][1], r: x.box.x + ms[i][0] + x.box.width, b: x.box.y + ms[i][1] + x.box.height, w: x.box.width, h: x.box.height }));

test('align: left, centre and right edges meet; Y untouched', () => {
  const l = moved(V, alignMoves(V, 'left'));
  assert.ok(l.every((b) => b.x === 42) && l.map((b) => b.y).join() === '25,139,273');
  const c = moved(V, alignMoves(V, 'center'));
  assert.ok(c.every((b) => b.x + b.w / 2 === (42 + 490) / 2));
  const r = moved(V, alignMoves(V, 'right'));
  assert.ok(r.every((b) => b.r === 490));
});

test('align: top, middle and bottom; X untouched', () => {
  const tp = moved(V, alignMoves(V, 'top'));
  assert.ok(tp.every((b) => b.y === 25) && tp.map((b) => b.x).join() === '42,140,90');
  const m = moved(V, alignMoves(V, 'middle'));
  assert.ok(m.every((b) => b.y + b.h / 2 === (25 + 321) / 2));
  const bt = moved(V, alignMoves(V, 'bottom'));
  assert.ok(bt.every((b) => b.b === 321));
});

test('distribute: equal gaps between outer edges, ends kept; 40, 60, 50 in 190 gives 20', () => {
  const ts = [t('A', 0, 0, 10, 40), t('B', 0, 50, 10, 60), t('C', 0, 140, 10, 50)];
  const out = moved(ts, distributeMoves(ts, 'vertical') ?? []);
  assert.deepEqual(out.map((b) => b.y), [0, 60, 140]);
  assert.equal(distributeMoves(ts.slice(0, 2), 'vertical'), null, 'three or more');
  const crowded = [t('A', 0, 0, 100, 10), t('B', 50, 0, 100, 10), t('C', 120, 0, 50, 10)];
  assert.equal(distributeMoves(crowded, 'horizontal'), null, 'no room');
  // Sorted by where they start, not by the order given.
  const shuffled = [t('C', 0, 140, 10, 50), t('A', 0, 0, 10, 40), t('B', 0, 50, 10, 60)];
  assert.deepEqual(moved(shuffled, distributeMoves(shuffled, 'vertical') ?? []).map((b) => b.y), [140, 0, 60]);
});

test('fixed spacing: 5 px apart from the first; 0 px touching; sizes kept', () => {
  const s5 = moved(V, spaceMoves(V, 'vertical', 5));
  assert.deepEqual(s5.map((b) => b.y), [25, 94, 179]);
  const h = [t('A', 28, 64, 105, 142), t('B', 232, 105, 128, 110), t('C', 500, 40, 105, 174)];
  const s0 = moved(h, spaceMoves(h, 'horizontal', 0));
  assert.deepEqual(s0.map((b) => b.x), [28, 133, 261]);
  assert.deepEqual(s0.map((b) => b.y), [64, 105, 40]);
});

test('targets: a group is one, a turned shape by its outer box, connected lines left out', () => {
  const els: DrawElement[] = [
    rect('a', 0, 0, 100, 50, { groupIds: ['g'] }), rect('b', 200, 0, 100, 50, { groupIds: ['g'] }),
    rect('c', 0, 200, 100, 50, { angle: Math.PI / 2 }),
    { ...createElement('arrow', 0, 0), id: 'k', points: [[0, 0], [10, 10]], startBinding: { elementId: 'a' }, endBinding: null } satisfies LinearElement,
    { ...createElement('line', 500, 500), id: 'free', points: [[0, 0], [10, 10]], width: 10, height: 10 } satisfies LinearElement,
  ];
  const ts = layoutTargets(els, ['a', 'c', 'k', 'free'], null);
  assert.deepEqual(ts.map((x) => x.ids), [['a', 'b'], ['c'], ['free']]);
  assert.deepEqual(ts[0].box, { x: 0, y: 0, width: 300, height: 50 });
  assert.deepEqual(ts[1].box, { x: 25, y: 175, width: 50, height: 100 });
  assert.deepEqual(layoutTargets(els, ['a', 'b'], 'g').map((x) => x.ids), [['a'], ['b']]);
});

test('running the same layout twice changes nothing the second time', () => {
  const once = V.map((x, i) => ({ ...x, box: { ...x.box, x: x.box.x + alignMoves(V, 'left')[i][0] } }));
  assert.ok(alignMoves(once, 'left').every(([dx, dy]) => dx === 0 && dy === 0));
  const spaced = V.map((x, i) => ({ ...x, box: { ...x.box, y: x.box.y + spaceMoves(V, 'vertical', 5)[i][1] } }));
  assert.ok(spaceMoves(spaced, 'vertical', 5).every(([dx, dy]) => dx === 0 && dy === 0));
});

test('the spacing remembered: 20 px vertical unless saved', () => {
  assert.deepEqual(readLayoutPrefs({}), { layoutGap: 20, layoutDirection: 'vertical' });
  assert.deepEqual(readLayoutPrefs({ layoutGap: 5, layoutDirection: 'horizontal' }), { layoutGap: 5, layoutDirection: 'horizontal' });
  assert.deepEqual(readLayoutPrefs({ layoutGap: -3, layoutDirection: 'up' }), { layoutGap: 20, layoutDirection: 'vertical' });
});

test('a group moves all its members, its lines too; a line alone that follows a shape is left out', () => {
  const els: DrawElement[] = [
    rect('s', 0, 0, 100, 50, { groupIds: ['g'] }),
    { ...createElement('arrow', 100, 25), id: 'k', points: [[0, 0], [300, 0]], width: 300, height: 0, startBinding: { elementId: 's' }, endBinding: null, groupIds: ['g'] } satisfies LinearElement,
    rect('o', 0, 200, 100, 50),
  ];
  const ts = layoutTargets(els, ['s', 'o'], null);
  assert.deepEqual(ts.map((x) => x.ids), [['s', 'k'], ['o']]);
  assert.deepEqual(ts[0].box, { x: 0, y: 0, width: 100, height: 50 }, 'the box is the shapes\' only');
});
