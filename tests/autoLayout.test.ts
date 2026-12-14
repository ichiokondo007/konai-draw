import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_STYLE, createElement, createImageElement } from '../src/core/elements.ts';
import { autoLayout, frameTitleRoom, layoutTree } from '../src/core/autoLayout.ts';
import type { AutoLayoutOptions, LayoutEdges, LayoutNode } from '../src/core/autoLayout.ts';
import { layoutTargets } from '../src/core/layout.ts';
import { applyOps } from '../src/core/ops.ts';
import { outerBounds } from '../src/core/rotate.ts';
import { createTable } from '../src/core/table.ts';
import { createNote } from '../src/core/wrap.ts';
import { endPoints, updateBoundArrows } from '../src/core/bindings.ts';
import type { Box, DrawElement, LinearElement, Point } from '../src/core/types.ts';

const measure = (t: string, size: number) => t.length * size * 0.6;
const OPTS: AutoLayoutOptions = { direction: 'TB', nodesep: 40, ranksep: 60, origin: null, sides: 'flow' };

const rect = (id: string, x = 0, y = 0, w = 160, h = 80, o: Partial<DrawElement> = {}): DrawElement => ({ ...createElement('rectangle', x, y), id, width: w, height: h, ...o } as DrawElement);
const arrow = (id: string, from: string, to: string, o: Partial<LinearElement> = {}): LinearElement => ({
  ...createElement('arrow', 0, 0), id, points: [[0, 0], [10, 10]], width: 10, height: 10, startBinding: { elementId: from }, endBinding: { elementId: to }, ...o,
});
/** Each named thing as one box, as the operation makes them before it looks for frames. */
const nodes = (els: readonly DrawElement[], ids: readonly string[]): LayoutNode[] => layoutTargets(els, ids, null).map((t) => ({ ids: t.ids, box: t.box }));
const shapesOf = (els: readonly DrawElement[]) => els.filter((el) => el.type !== 'arrow' && el.type !== 'line').map((el) => el.id);
/** Lay out every shape of `els` (lines give the relations unless `edges` does). */
function run(els: readonly DrawElement[], opts: Partial<AutoLayoutOptions> = {}, edges: LayoutEdges = null, ids: readonly string[] = shapesOf(els)): DrawElement[] {
  const r = autoLayout(els, nodes(els, ids), edges, { ...OPTS, ...opts }, measure);
  assert.ok(typeof r !== 'string', String(r));
  return r;
}
const by = (els: readonly DrawElement[], id: string): DrawElement => {
  const el = els.find((e) => e.id === id);
  assert.ok(el, `no ${id}`);
  return el;
};
const box = (els: readonly DrawElement[], id: string): Box => outerBounds(by(els, id));
const overlap = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
function noOverlap(els: readonly DrawElement[], ids: readonly string[]): void {
  for (const a of ids) for (const b of ids) if (a < b) assert.ok(!overlap(box(els, a), box(els, b)), `${a} and ${b} overlap`);
}
const CHAIN = () => [rect('a'), rect('b'), rect('c'), arrow('ab', 'a', 'b'), arrow('bc', 'b', 'c')];

test('three boxes in a chain stand in three ranks', () => {
  const out = run(CHAIN());
  const [a, b, c] = ['a', 'b', 'c'].map((id) => by(out, id));
  assert.ok(a.y < b.y && b.y < c.y);
  assert.equal(b.y - (a.y + 80), 60);
  assert.equal(c.y - (b.y + 80), 60);
  assert.ok(a.x === b.x && b.x === c.x);
  noOverlap(out, ['a', 'b', 'c']);
  for (const el of [a, b, c]) assert.ok(Number.isInteger(el.x) && Number.isInteger(el.y));
  assert.deepEqual([a.width, a.height, a.angle], [160, 80, 0], 'only moved');
});

test('the whole keeps its top-left, or goes where origin says', () => {
  const els = [rect('a', 300, 200), rect('b', 900, 50), rect('c', 40, 700), arrow('ab', 'a', 'b'), arrow('bc', 'b', 'c')];
  const corner = (out: readonly DrawElement[]) => [Math.min(...['a', 'b', 'c'].map((id) => by(out, id).x)), Math.min(...['a', 'b', 'c'].map((id) => by(out, id).y))];
  assert.deepEqual(corner(run(els)), [40, 50]);
  assert.deepEqual(corner(run(els, { origin: [10, 20] })), [10, 20]);
});

test('each direction', () => {
  const lr = run(CHAIN(), { direction: 'LR' });
  assert.ok(by(lr, 'a').x < by(lr, 'b').x && by(lr, 'b').x < by(lr, 'c').x);
  assert.equal(by(lr, 'a').y, by(lr, 'b').y);
  assert.equal(by(lr, 'b').x - (by(lr, 'a').x + 160), 60);
  const bt = run(CHAIN(), { direction: 'BT' });
  assert.ok(by(bt, 'a').y > by(bt, 'b').y && by(bt, 'b').y > by(bt, 'c').y);
  const rl = run(CHAIN(), { direction: 'RL' });
  assert.ok(by(rl, 'a').x > by(rl, 'b').x && by(rl, 'b').x > by(rl, 'c').x);
});

test('nodesep and ranksep', () => {
  const els = [rect('a'), rect('b'), rect('c'), arrow('ab', 'a', 'b'), arrow('ac', 'a', 'c')];
  const wide = run(els, { nodesep: 100 });
  assert.equal(by(wide, 'b').y, by(wide, 'c').y);
  assert.equal(Math.abs(by(wide, 'c').x - by(wide, 'b').x) - 160, 100);
  const tall = run(els, { ranksep: 120 });
  assert.equal(by(tall, 'b').y - (by(tall, 'a').y + 80), 120);
});

test('edges given are used instead of the lines', () => {
  const els = [rect('a'), rect('b'), arrow('ab', 'a', 'b')];
  const out = run(els, {}, [['b', 'a']]);
  assert.ok(by(out, 'b').y < by(out, 'a').y);
});

test('an edge naming something not laid out is refused, not thrown', () => {
  const els = [rect('a'), rect('b'), rect('z')];
  const r = autoLayout(els, nodes(els, ['a', 'b']), [['a', 'z']], OPTS, measure);
  assert.equal(typeof r, 'string');
});

test('a cycle and loose boxes are laid out', () => {
  const els = [rect('a'), rect('b'), rect('d'), arrow('ab', 'a', 'b'), arrow('ba', 'b', 'a')];
  const out = run(els);
  noOverlap(out, ['a', 'b', 'd']);
});

test('twice changes nothing', () => {
  const once = run(CHAIN());
  const twice = run(once);
  assert.equal(twice.length, once.length);
  twice.forEach((el, i) => assert.equal(el, once[i], `${el.id} is the same object`));
});

test('the same input gives the same result', () => {
  const big = () => {
    const els: DrawElement[] = [];
    for (let i = 0; i < 30; i++) els.push(rect(`n${i}`, i * 7, i * 3, 60 + (i % 5) * 30, 40 + (i % 3) * 25));
    for (let i = 1; i < 30; i++) els.push(arrow(`e${i}`, `n${Math.floor((i - 1) / 3)}`, `n${i}`));
    for (let i = 0; i < 30; i += 7) els.push(arrow(`x${i}`, `n${i}`, `n${(i * 13 + 5) % 30}`));
    return els;
  };
  const one = run(big()), two = run(big());
  const places = (els: readonly DrawElement[]) => els.map((el) => [el.id, el.x, el.y]);
  assert.deepEqual(places(one), places(two));
  noOverlap(one, shapesOf(one));
});

test('a turned shape is placed by its outer box and keeps its angle', () => {
  const els = [rect('a'), rect('b', 0, 0, 200, 60, { angle: Math.PI / 4 }), rect('c'), arrow('ab', 'a', 'b'), arrow('bc', 'b', 'c')];
  const out = run(els);
  assert.equal(by(out, 'b').angle, Math.PI / 4);
  assert.deepEqual([by(out, 'b').width, by(out, 'b').height], [200, 60]);
  noOverlap(out, ['a', 'b', 'c']);
  assert.ok(Math.abs(box(out, 'b').y - (box(out, 'a').y + 80) - 60) < 1e-6, 'the gap is to its outer box');
});

test('a table and a note keep their sizes', () => {
  const table = { ...createTable(0, 0, [['Name', 'Port'], ['web', '443']], true, {}, measure), id: 't' };
  const note = { ...createNote(0, 0, {}, 0), id: 'n' };
  const els: DrawElement[] = [table, note, rect('a'), arrow('ta', 't', 'a'), arrow('an', 'a', 'n')];
  const out = run(els);
  assert.deepEqual([by(out, 't').width, by(out, 't').height], [table.width, table.height]);
  assert.deepEqual([by(out, 'n').width, by(out, 'n').height], [note.width, note.height]);
  noOverlap(out, ['t', 'n', 'a']);
});

test('a group moves whole', () => {
  const els = [rect('a', 0, 0, 100, 50, { groupIds: ['g'] }), rect('b', 30, 70, 40, 40, { groupIds: ['g'] }), rect('c', 0, 0), rect('d', 5, 5), arrow('ac', 'a', 'c'), arrow('cd', 'c', 'd')];
  const out = run(els);
  assert.deepEqual([by(out, 'b').x - by(out, 'a').x, by(out, 'b').y - by(out, 'a').y], [30, 70]);
  assert.deepEqual(by(out, 'a').groupIds, ['g']);
  const g = { x: by(out, 'a').x, y: by(out, 'a').y, width: 100, height: 110 };
  assert.ok(!overlap(g, box(out, 'c')) && !overlap(g, box(out, 'd')) && !overlap(box(out, 'c'), box(out, 'd')));
  assert.ok(by(out, 'a').y < by(out, 'c').y && by(out, 'c').y < by(out, 'd').y);
});

test('too many boxes', () => {
  const els = Array.from({ length: 501 }, (_, i) => rect(`n${i}`));
  const r = autoLayout(els, nodes(els, els.map((el) => el.id)), null, OPTS, measure);
  assert.ok(typeof r === 'string' && r.includes('500'), String(r));
});

// ---- Frames ----

/** Lay out the named things, frames found among them as the operation does. */
function runTree(els: readonly DrawElement[], ids: readonly string[], opts: Partial<AutoLayoutOptions> = {}): DrawElement[] {
  const r = autoLayout(els, tree(els, ids), null, { ...OPTS, ...opts }, measure);
  assert.ok(typeof r !== 'string', String(r));
  return r;
}
/** The frames read from where things stand, or (`declared`) as named: frame id to what it holds. */
const tree = (els: readonly DrawElement[], ids: readonly string[], declared: Record<string, string[]> | null = null): LayoutNode[] => {
  const t = layoutTree(els, layoutTargets(els, ids, null), declared && new Map(Object.entries(declared).map(([k, v]) => [k, new Set(v)])));
  assert.ok(typeof t !== 'string', String(t));
  return t;
};
const holds = (a: Box, b: Box): boolean => a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height;
const union = (els: readonly DrawElement[], ids: readonly string[]): Box => {
  const bs = ids.map((id) => box(els, id));
  const x = Math.min(...bs.map((b) => b.x)), y = Math.min(...bs.map((b) => b.y));
  return { x, y, width: Math.max(...bs.map((b) => b.x + b.width)) - x, height: Math.max(...bs.map((b) => b.y + b.height)) - y };
};
/** A frame F round a and b, and x outside it. */
const FRAMED = (o: Partial<DrawElement> = {}) => [rect('F', 0, 0, 600, 400, o), rect('a', 30, 30), rect('b', 300, 200), rect('x', 700, 0), arrow('ab', 'a', 'b')];

test('layoutTree finds frames', () => {
  const roots = tree(FRAMED(), ['F', 'a', 'b', 'x']);
  assert.deepEqual(roots.map((n) => n.ids), [['F'], ['x']]);
  assert.equal(roots[0].frame, 'F');
  assert.deepEqual(roots[0].children?.map((n) => n.ids), [['a'], ['b']]);
  assert.equal(roots[1].frame, undefined);
  // A frame inside a frame.
  const nested = [rect('G', -50, -50, 900, 600), ...FRAMED().filter((el) => el.id !== 'x'), rect('c', 650, 300, 100, 60)];
  const g = tree(nested, ['G', 'F', 'a', 'b', 'c']);
  assert.deepEqual(g.map((n) => n.ids), [['G']]);
  assert.deepEqual(g[0].children?.map((n) => n.ids), [['F'], ['c']]);
  assert.deepEqual(g[0].children?.[0].children?.map((n) => n.ids), [['a'], ['b']]);
  // An ellipse can be a frame; a turned rectangle and a diamond cannot.
  assert.equal(tree([{ ...createElement('ellipse', 0, 0), id: 'F', width: 600, height: 400 }, rect('a', 200, 150)], ['F', 'a'])[0].frame, 'F');
  assert.deepEqual(tree(FRAMED({ angle: Math.PI }), ['F', 'a', 'b', 'x']).map((n) => n.ids), [['F'], ['a'], ['b'], ['x']]);
  const diamond = [{ ...createElement('diamond', 0, 0), id: 'F', width: 600, height: 400 }, rect('a', 250, 180, 60, 30)];
  assert.deepEqual(tree(diamond, ['F', 'a']).map((n) => n.ids), [['F'], ['a']]);
});

test('things not named ride with what holds them', () => {
  const roots = tree(FRAMED(), ['F', 'x']);
  assert.deepEqual(roots.map((n) => [n.ids, n.frame, n.children]), [[['F', 'a', 'b'], undefined, undefined], [['x'], undefined, undefined]]);
  // A line connected to a shape follows its shape: it does not ride.
  assert.ok(!roots[0].ids.includes('ab'));
  const out = runTree(FRAMED(), ['F', 'x']);
  assert.deepEqual([by(out, 'a').x - by(out, 'F').x, by(out, 'a').y - by(out, 'F').y], [30, 30]);
  assert.deepEqual([by(out, 'b').x - by(out, 'F').x, by(out, 'b').y - by(out, 'F').y], [300, 200]);
  assert.deepEqual([by(out, 'F').width, by(out, 'F').height], [600, 400]);
  assert.ok(!overlap(box(out, 'F'), box(out, 'x')));
});

test("a frame's insides are laid out and the frame refitted", () => {
  const out = runTree(FRAMED(), ['F', 'a', 'b']);
  const u = union(out, ['a', 'b']);
  assert.ok(by(out, 'a').y < by(out, 'b').y, 'a above b');
  assert.deepEqual(box(out, 'F'), { x: u.x - 24, y: u.y - 24, width: u.width + 48, height: u.height + 48 });
  assert.deepEqual([by(out, 'F').x, by(out, 'F').y], [0, 0], 'the frame keeps its top-left');
  assert.deepEqual([by(out, 'x').x, by(out, 'x').y], [700, 0], 'what was not named stays');
});

test('a frame with a top label leaves room for it, as contains does', () => {
  const els = FRAMED({ labels: { topLeft: 'APP' } } as Partial<DrawElement>);
  const out = runTree(els, ['F', 'a', 'b']);
  const u = union(out, ['a', 'b']), f = by(out, 'F');
  assert.ok(frameTitleRoom(f) > 0);
  assert.equal(f.y, u.y - 24 - frameTitleRoom(f));
  assert.equal(f.height, u.height + 48 + frameTitleRoom(f));
  // The same box a frame made with contains round the same members gets.
  let n = 0;
  const made = applyOps(out.filter((el) => el.id !== 'F'), [{ op: 'create', element: { type: 'rectangle', contains: ['a', 'b'], labels: { topLeft: 'APP' } } }],
    { measure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280) });
  assert.ok(made.ok);
  if (!made.ok) return;
  const c = made.elements.find((el) => el.id === made.ids[0]);
  assert.deepEqual([c?.x, c?.y, c?.width, c?.height], [f.x, f.y, f.width, f.height]);
  assert.equal(frameTitleRoom(rect('p')), 0);
});

test('a frame stands as one box outside', () => {
  const els = [...FRAMED(), rect('y', 0, 900), arrow('xa', 'x', 'a'), arrow('Fy', 'F', 'y')];
  const out = runTree(els, ['F', 'a', 'b', 'x', 'y']);
  const f = box(out, 'F');
  assert.ok(box(out, 'x').y + 80 <= f.y && f.y + f.height <= box(out, 'y').y, 'x above the frame above y');
  assert.ok(holds(f, box(out, 'a')) && holds(f, box(out, 'b')));
  assert.ok(!overlap(f, box(out, 'x')) && !overlap(f, box(out, 'y')));
  assert.equal(by(out, 'a').x - f.x, 24);
});

test('nested frames', () => {
  const els = [rect('G', -50, -50, 900, 600), rect('F', 0, 0, 600, 400), rect('a', 30, 30), rect('b', 300, 200), rect('c', 650, 300, 100, 60), arrow('ab', 'a', 'b'), arrow('bc', 'b', 'c')];
  const out = runTree(els, ['G', 'F', 'a', 'b', 'c']);
  const g = box(out, 'G'), f = box(out, 'F');
  assert.ok(holds(g, f) && holds(g, box(out, 'c')) && holds(f, box(out, 'a')) && holds(f, box(out, 'b')));
  assert.ok(!overlap(f, box(out, 'c')) && !overlap(box(out, 'a'), box(out, 'b')));
  const inside = union(out, ['F', 'c']);
  assert.deepEqual(g, { x: inside.x - 24, y: inside.y - 24, width: inside.width + 48, height: inside.height + 48 });
});

test('an icon on a card: grouped it stays as it is; not grouped the card is refitted round the icon', () => {
  const icon = (o: Partial<DrawElement> = {}): DrawElement => ({ ...createImageElement('file', 8, 8, 32, 32), id: 'icon', ...o } as DrawElement);
  const grouped = [rect('card', 0, 0, 160, 80, { groupIds: ['g'] }), icon({ groupIds: ['g'] }), rect('o', 0, 0), arrow('co', 'card', 'o')];
  assert.deepEqual(tree(grouped, ['card', 'icon', 'o']).map((n) => [n.ids, n.frame]), [[['card', 'icon'], undefined], [['o'], undefined]]);
  const kept = runTree(grouped, ['card', 'icon', 'o']);
  assert.deepEqual([by(kept, 'icon').x - by(kept, 'card').x, by(kept, 'icon').y - by(kept, 'card').y, by(kept, 'card').width, by(kept, 'card').height], [8, 8, 160, 80]);
  // The documented limit: named one by one, the card is a frame round the icon.
  const loose = runTree([rect('card', 0, 0, 160, 80), icon(), rect('o', 300, 0)], ['card', 'icon', 'o']);
  assert.deepEqual([by(loose, 'card').width, by(loose, 'card').height], [32 + 48, 32 + 48]);
});

test('a line connected to the frame itself, and one from a child to its own frame, are laid out', () => {
  const els = [...FRAMED(), arrow('xF', 'x', 'F'), arrow('aF', 'a', 'F')];
  const out = runTree(els, ['F', 'a', 'b', 'x']);
  const f = box(out, 'F');
  assert.ok(box(out, 'x').y + 80 <= f.y, 'x above the frame');
  assert.ok(holds(f, box(out, 'a')) && holds(f, box(out, 'b')) && by(out, 'a').y < by(out, 'b').y);
});

test('twice changes nothing, with frames', () => {
  const els = [...FRAMED({ labels: { topLeft: 'APP' } } as Partial<DrawElement>), rect('y', 0, 900), arrow('xa', 'x', 'a'), arrow('Fy', 'F', 'y')];
  const ids = ['F', 'a', 'b', 'x', 'y'];
  const once = runTree(els, ids);
  runTree(once, ids).forEach((el, i) => assert.equal(el, once[i], `${el.id} is the same object`));
});

// ---- Lines ----

const line = (els: readonly DrawElement[], id: string): LinearElement => {
  const el = by(els, id);
  assert.ok(el.type === 'arrow' || el.type === 'line');
  return el;
};
/** The line's points where they are drawn (lines laid out are unturned). */
const drawn = (l: LinearElement): Point[] => l.points.map(([x, y]): Point => [l.x + x, l.y + y]);
/** Whether the stretch a–c runs through the box (Liang–Barsky). */
function crosses(b: Box, a: Point, c: Point): boolean {
  let t0 = 0, t1 = 1;
  const dx = c[0] - a[0], dy = c[1] - a[1];
  for (const [p, q] of [[-dx, a[0] - b.x], [dx, b.x + b.width - a[0]], [-dy, a[1] - b.y], [dy, b.y + b.height - a[1]]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r);
    if (t0 > t1) return false;
  }
  return true;
}
const sidesOf = (l: LinearElement) => [l.startBinding?.side, l.endBinding?.side];

test('a line keeps its route, label, arrowheads and ends', () => {
  const els = [rect('a'), rect('b'), arrow('ab', 'a', 'b', { route: 'elbow', label: 'https', startArrowhead: 'triangle', endArrowhead: 'arrow', corners: 'round', strokeStyle: 'dashed' })];
  const l = line(run(els), 'ab');
  assert.deepEqual([l.route, l.label, l.startArrowhead, l.endArrowhead, l.corners, l.strokeStyle], ['elbow', 'https', 'triangle', 'arrow', 'round', 'dashed']);
  assert.deepEqual([l.startBinding?.elementId, l.endBinding?.elementId], ['a', 'b']);
});

test('flow sides in each direction; a place given before is gone', () => {
  const els = () => [rect('a'), rect('b'), arrow('ab', 'a', 'b', { startBinding: { elementId: 'a', side: 'left', at: 0.2 } })];
  assert.deepEqual(sidesOf(line(run(els()), 'ab')), ['bottom', 'top']);
  assert.deepEqual(sidesOf(line(run(els(), { direction: 'LR' }), 'ab')), ['right', 'left']);
  assert.deepEqual(sidesOf(line(run(els(), { direction: 'BT' }), 'ab')), ['top', 'bottom']);
  assert.deepEqual(sidesOf(line(run(els(), { direction: 'RL' }), 'ab')), ['left', 'right']);
  assert.equal(line(run(els()), 'ab').startBinding?.at, undefined);
  // The ends sit on those sides.
  const out = run(els());
  const [s, e] = endPoints(line(out, 'ab'));
  assert.ok(s[1] > by(out, 'a').y + 80 && e[1] < by(out, 'b').y && s[0] === e[0]);
});

test('a line against the flow leaves by the back and enters by the front', () => {
  const out = run([...CHAIN(), arrow('ca', 'c', 'a')]);
  assert.deepEqual(sidesOf(line(out, 'ca')), ['top', 'bottom']);
  assert.deepEqual(sidesOf(line(out, 'ab')), ['bottom', 'top']);
});

test('boxes side by side in one rank are joined by the sides that face', () => {
  const els = [rect('a'), rect('b'), rect('c'), arrow('ab', 'a', 'b'), arrow('ac', 'a', 'c'), arrow('bc', 'b', 'c')];
  const out = run(els, {}, [['a', 'b'], ['a', 'c']]);
  assert.equal(by(out, 'b').y, by(out, 'c').y);
  assert.deepEqual(sidesOf(line(out, 'bc')), by(out, 'b').x < by(out, 'c').x ? ['right', 'left'] : ['left', 'right']);
});

test('a turned shape gets its own side', () => {
  const els = [rect('a'), rect('b', 0, 0, 160, 80, { angle: Math.PI / 2 }), arrow('ab', 'a', 'b')];
  const out = run(els);
  assert.equal(line(out, 'ab').endBinding?.side, 'left', 'its left faces up');
  const [, e] = endPoints(line(out, 'ab'));
  assert.ok(e[1] < box(out, 'b').y, 'the end is above its outer box');
});

test('keep leaves sides and places alone', () => {
  const els = [rect('a'), rect('b'), arrow('ab', 'a', 'b', { startBinding: { elementId: 'a', side: 'right', at: 0.25 } })];
  const l = line(run(els, { sides: 'keep' }), 'ab');
  assert.deepEqual([l.startBinding, l.endBinding], [{ elementId: 'a', side: 'right', at: 0.25 }, { elementId: 'b' }]);
});

test('old waypoints are dropped', () => {
  const bent = arrow('ab', 'a', 'b', { points: [[0, 0], [200, 0], [200, 300], [10, 300]], width: 200, height: 300 });
  assert.equal(line(run([rect('a'), rect('b'), bent]), 'ab').points.length, 2);
  assert.equal(line(run([rect('a'), rect('b'), bent], { sides: 'keep' }), 'ab').points.length, 2);
});

test('a line over two ranks goes round the box between', () => {
  for (const direction of ['TB', 'LR', 'BT', 'RL'] as const) {
    const out = run([...CHAIN(), arrow('ac', 'a', 'c')], { direction });
    const ac = drawn(line(out, 'ac'));
    assert.ok(ac.length > 2, `${direction}: has waypoints`);
    assert.ok(!ac.some((p, i) => i > 0 && crosses(box(out, 'b'), ac[i - 1], p)), `${direction}: clear of b`);
    assert.equal(line(out, 'ab').points.length, 2);
    assert.equal(line(out, 'bc').points.length, 2);
    for (const p of ac.slice(1, -1)) assert.ok(Number.isInteger(p[0]) && Number.isInteger(p[1]));
  }
});

test('an elbow or a curve over two ranks keeps its computed route', () => {
  for (const route of ['elbow', 'curve'] as const) {
    const out = run([...CHAIN(), arrow('ac', 'a', 'c', { route })]);
    const ac = line(out, 'ac');
    assert.equal(ac.route, route);
    assert.equal(updateBoundArrows(out).find((el) => el.id === 'ac'), ac, 'as the connectors lay it out');
    // Its two ends stand one above the other, so the elbow is one upright stretch; the curve is an S of 25 points.
    assert.equal(ac.points.length, route === 'elbow' ? 2 : 25);
  }
});

test('a labelled line widens the ranks', () => {
  const label = 'a long label here';
  const out = run([rect('a'), rect('b'), arrow('ab', 'a', 'b', { label })], { direction: 'LR' });
  const gap = by(out, 'b').x - (by(out, 'a').x + 160);
  assert.ok(gap > 60 && gap >= measure(label, 14), `gap ${gap}`);
  const plain = run([rect('a'), rect('b'), arrow('ab', 'a', 'b')], { direction: 'LR' });
  assert.equal(by(plain, 'b').x - (by(plain, 'a').x + 160), 60);
});

test('two lines between the same pair, and one each way', () => {
  const out = run([rect('a'), rect('b'), arrow('ab1', 'a', 'b'), arrow('ab2', 'a', 'b'), arrow('ba', 'b', 'a')]);
  const onA = [endPoints(line(out, 'ab1'))[0], endPoints(line(out, 'ab2'))[0], endPoints(line(out, 'ba'))[1]];
  for (const id of ['ab1', 'ab2', 'ba']) assert.ok(line(out, id).startBinding && line(out, id).endBinding, `${id} is still connected`);
  assert.equal(new Set(onA.map((p) => p[0])).size, 3, 'three places on a');
  assert.ok(onA.every((p) => p[1] === onA[0][1] && p[1] > by(out, 'a').y + 80), "all on a's bottom side");
});

test('a line inside one group, and one to a shape not laid out, are left as they are', () => {
  const inner = arrow('ab', 'a', 'b', { startBinding: { elementId: 'a', side: 'left', at: 0.3 }, groupIds: ['g'] });
  const els = [rect('a', 0, 0, 100, 50, { groupIds: ['g'] }), rect('b', 200, 0, 100, 50, { groupIds: ['g'] }), inner, rect('c'), rect('z', 2000, 2000), arrow('ac', 'a', 'c'), arrow('cz', 'c', 'z', { endBinding: { elementId: 'z', side: 'right' } })];
  const out = run(els, {}, null, ['a', 'b', 'ab', 'c']);
  assert.deepEqual(line(out, 'ab').startBinding, { elementId: 'a', side: 'left', at: 0.3 });
  assert.deepEqual(line(out, 'cz').endBinding, { elementId: 'z', side: 'right' });
  assert.equal(line(out, 'cz').startBinding?.side, undefined);
});

test('twice changes nothing, with lines, sides and waypoints', () => {
  const els = [...CHAIN(), arrow('ac', 'a', 'c'), arrow('ca', 'c', 'a', { route: 'elbow' }), arrow('ab2', 'a', 'b', { route: 'curve', label: 'x' })];
  const once = run(els);
  run(once).forEach((el, i) => assert.equal(el, once[i], `${el.id} is the same object`));
  const lr = run(els, { direction: 'LR' });
  run(lr, { direction: 'LR' }).forEach((el, i) => assert.equal(el, lr[i], `${el.id} is the same object`));
});

// ---- Frames declared (things made on top of each other, not yet laid out) ----

test('declared frames: only what a frame is said to hold is inside it, wherever things stand', () => {
  // Everything made at 0, 0, the frame put round a and b there; a wide box that would hold the others by its place.
  const els = [rect('wide', 0, 0, 260, 80), rect('a'), rect('b'), rect('x'), rect('F', -24, -24, 208, 128), arrow('xa', 'x', 'a'), arrow('ab', 'a', 'b'), arrow('bw', 'b', 'wide')];
  const ids = ['wide', 'a', 'b', 'x', 'F'];
  const roots = tree(els, ids, { F: ['a', 'b'] });
  assert.deepEqual(roots.map((n) => [n.ids, n.frame]), [[['wide'], undefined], [['x'], undefined], [['F'], 'F']]);
  assert.deepEqual(roots[2].children?.map((n) => n.ids), [['a'], ['b']]);
  // By place, the same things come out wrong: that is why a layout does not read places unless told to.
  assert.notDeepEqual(tree(els, ids).map((n) => n.ids), roots.map((n) => n.ids));
  const laid = autoLayout(els, roots, null, OPTS, measure);
  assert.ok(typeof laid !== 'string');
  if (typeof laid === 'string') return;
  noOverlap(laid, ['wide', 'x', 'F']);
  assert.ok(holds(box(laid, 'F'), box(laid, 'a')) && holds(box(laid, 'F'), box(laid, 'b')) && !overlap(box(laid, 'a'), box(laid, 'b')));
  assert.ok(box(laid, 'x').y < box(laid, 'F').y && box(laid, 'F').y < box(laid, 'wide').y);
});

test('declared frames: nested, a group as a member, and what cannot be a frame', () => {
  const els = [rect('G'), rect('F'), rect('a', 0, 0, 100, 50, { groupIds: ['g'] }), rect('b', 0, 60, 100, 50, { groupIds: ['g'] }), rect('c'), rect('d')];
  const roots = tree(els, ['G', 'F', 'a', 'b', 'c', 'd'], { G: ['F', 'd'], F: ['a', 'c'] });
  assert.deepEqual(roots.map((n) => n.ids), [['G']]);
  assert.deepEqual(roots[0].children?.map((n) => n.ids), [['F'], ['d']]);
  assert.deepEqual(roots[0].children?.[0].children?.map((n) => n.ids), [['a', 'b'], ['c']]);
  // No frames declared: none, though the boxes lie on each other.
  assert.deepEqual(tree(els, ['G', 'F', 'c', 'd'], {}).map((n) => n.frame), [undefined, undefined, undefined, undefined]);
  // A turned rectangle or a group is not a frame: what it was said to hold stands beside it.
  const turned = [rect('F', 0, 0, 160, 80, { angle: 1 }), rect('a')];
  assert.deepEqual(tree(turned, ['F', 'a'], { F: ['a'] }).map((n) => n.ids), [['F'], ['a']]);
  // A frame inside itself is refused.
  const ring = layoutTree(els, layoutTargets(els, ['G', 'F'], null), new Map([['G', new Set(['F'])], ['F', new Set(['G'])]]));
  assert.ok(typeof ring === 'string' && /inside itself/.test(ring));
});

// ---- Order across a frame's edge ----

test("boxes joined one to one with a frame's insides stand in their order, in every direction", () => {
  // Three services in a frame, each with its own store outside; Dagre sees only frame-to-store relations.
  const els = [rect('F', -24, -24, 208, 128), rect('s1'), rect('s2'), rect('s3'), rect('top'), rect('d1'), rect('d2'), rect('d3'),
    arrow('t1', 'top', 's1'), arrow('t2', 'top', 's2'), arrow('t3', 'top', 's3'), arrow('l1', 's1', 'd1'), arrow('l2', 's2', 'd2'), arrow('l3', 's3', 'd3')];
  const ids = ['F', 's1', 's2', 's3', 'top', 'd1', 'd2', 'd3'];
  for (const direction of ['TB', 'LR', 'BT', 'RL'] as const) {
    const laid = autoLayout(els, tree(els, ids, { F: ['s1', 's2', 's3'] }), null, { ...OPTS, direction }, measure);
    assert.ok(typeof laid !== 'string');
    if (typeof laid === 'string') return;
    const across = (id: string) => (direction === 'TB' || direction === 'BT' ? by(laid, id).x : by(laid, id).y);
    const order = (list: string[]) => [...list].sort((p, q) => across(p) - across(q)).map((id) => id.slice(1)).join();
    assert.equal(order(['d1', 'd2', 'd3']), order(['s1', 's2', 's3']), `${direction}: the stores stand as their services do`);
    noOverlap(laid, ['top', 'F', 'd1', 'd2', 'd3']);
    // Laid out again from there, nothing moves.
    const again = autoLayout(laid, tree(laid, ids, { F: ['s1', 's2', 's3'] }), null, { ...OPTS, direction }, measure);
    assert.ok(typeof again !== 'string' && again.every((el, i) => el === laid[i]), `${direction}: twice changes nothing`);
  }
});

test('the order Dagre gives boxes it sees whole is left alone', () => {
  // No frames: nothing is hidden from Dagre, so nothing is put in another order after it.
  const els = [rect('a'), rect('b'), rect('c'), rect('d'), arrow('ac', 'a', 'c'), arrow('ad', 'a', 'd'), arrow('bd', 'b', 'd'), arrow('bc', 'b', 'c')];
  const out = run(els);
  const again = run(els.map((el) => ({ ...el })));
  assert.deepEqual(out.map((el) => [el.id, el.x, el.y]), again.map((el) => [el.id, el.x, el.y]));
  noOverlap(out, ['a', 'b', 'c', 'd']);
});

test('nothing to lay out, or one box alone, changes nothing', () => {
  const els = [rect('a', 5, 7), rect('b', 300, 9)];
  const none = autoLayout(els, [], null, OPTS, measure);
  assert.ok(typeof none !== 'string' && none.every((el, i) => el === els[i]));
  const one = autoLayout(els, nodes(els, ['a']), null, OPTS, measure);
  assert.ok(typeof one !== 'string' && one.every((el, i) => el === els[i]));
});
