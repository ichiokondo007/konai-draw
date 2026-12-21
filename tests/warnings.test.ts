// The warnings and hints of core/warnings.ts beyond the first three (those are in tests/ops.test.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { capped, contrast, countKind, jointsOf, MAX_OF_A_KIND, sceneNotes } from '../src/core/warnings.ts';
import type { DrawElement } from '../src/core/types.ts';

let n = 0;
const measure: OpsContext['measure'] = (t, size) => t.length * size / 2;
const ctx = (background?: string): OpsContext => ({ measure, now: Date.UTC(2026, 11, 19), style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280), ...(background ? { background } : {}) });
const run = (ops: unknown[], els: readonly DrawElement[] = [], background?: string) => { const r = applyOps(els, ops, ctx(background)); if (!r.ok) throw new Error(`${r.index}: ${r.error}`); return r; };
const of = (list: readonly string[], kind: string) => list.filter((w) => w.startsWith(`${kind}:`));
const box = (ref: string, x: number, y: number, more: Record<string, unknown> = {}) => ({ op: 'create', ref, element: { type: 'rectangle', key: ref, x, y, width: 120, height: 60, ...more } });

test('half out of a frame is said as that, with what to do; two plain boxes on each other are an overlap', () => {
  const r = run([
    box('a', 0, 0), box('b', 200, 0),
    { op: 'create', ref: 'f', element: { type: 'rectangle', contains: ['a', 'b'], labels: { topLeft: 'ZONE' } } },
    box('c', 280, 20),
    box('d', 600, 0), box('e', 660, 30),
  ]);
  const out = of(r.warnings, 'outside its frame');
  assert.equal(out.length, 1, r.warnings.join('\n'));
  assert.match(out[0], new RegExp(`${r.refs.c}.*sticks out of ${r.refs.f}.*move it inside`));
  // c is on b too, and d on e: overlaps as before.
  assert.equal(of(r.warnings, 'overlap').length, 2);
});

test('a frame\'s title under what it holds', () => {
  const r = run([
    box('a', 0, 0),
    { op: 'create', ref: 'f', element: { type: 'rectangle', x: -20, y: -10, width: 300, height: 120, labels: { topLeft: 'ZONE' } } },
  ]);
  assert.equal(of(r.warnings, 'title covered').length, 1, r.warnings.join('\n'));
  // A frame made with contains keeps a line for its title.
  const good = run([box('a', 0, 0), { op: 'create', element: { type: 'rectangle', contains: ['a'], labels: { topLeft: 'ZONE' } } }]);
  assert.deepEqual(of(good.warnings, 'title covered'), []);
});

test('a line over a text, over another line\'s label, and texts on each other', () => {
  const r = run([
    box('a', 0, 0), box('b', 400, 0), box('c', 0, 200), box('d', 400, 200),
    { op: 'create', ref: 't', element: { type: 'text', x: 230, y: 20, text: 'note', fontSize: 16 } },
    { op: 'connect', ref: 'l', from: 'a', to: 'b' },
    { op: 'create', ref: 'u', element: { type: 'text', x: 232, y: 24, text: 'more', fontSize: 16 } },
    { op: 'create', ref: 'far', element: { type: 'text', x: 230, y: 120, text: 'fine', fontSize: 16 } },
  ]);
  const over = of(r.warnings, 'line over text');
  assert.equal(over.length, 2, r.warnings.join('\n'));
  assert.match(over[0], /"note"/);
  assert.equal(of(r.warnings, 'text over text').length, 1);
  // A line's own label is not what it runs over; nor a text clear of it.
  const own = run([box('a', 0, 0), box('b', 400, 0), { op: 'connect', from: 'a', to: 'b', label: 'calls' }]);
  assert.deepEqual(own.warnings, []);
});

test('a text too small, by its kind', () => {
  const r = run([
    { op: 'create', ref: 't', element: { type: 'text', x: 0, y: 300, text: 'tiny', fontSize: 8 } },
    box('a', 0, 0, { labels: { center: 'A' }, labelSize: 9 }),
    box('b', 300, 0, { width: 200, height: 100, labels: { center: 'B', topLeft: 'side' }, labelSize: 13 }),
    box('c', 600, 0, { labels: { center: 'C' }, labelSize: 12 }),
  ]);
  const small = of(r.warnings, 'text too small');
  assert.equal(small.length, 3, r.warnings.join('\n'));
  assert.match(small[0], /8 px.*fontSize/);
  // A side text is 0.7 of the size: 13 gives 9.1.
  assert.match(small[2], /9\.1 px.*labelSize/);
});

test('hints: lines that cross, but not lines of one box nor a wire on a rail', () => {
  const r = run([
    box('a', 0, 0), box('b', 400, 300), box('c', 400, 0), box('d', 0, 300),
    { op: 'connect', ref: 'x', from: 'a', to: 'b' }, { op: 'connect', ref: 'y', from: 'c', to: 'd' },
    { op: 'connect', from: 'a', to: 'c' },
  ]);
  assert.deepEqual(r.warnings, []);
  const cross = of(r.hints, 'lines cross');
  assert.equal(cross.length, 1, r.hints.join('\n'));
  assert.match(cross[0], new RegExp(`${r.refs.x}.*${r.refs.y}`));
  const rail = run([
    box('a', 0, 0), box('b', 400, 0),
    { op: 'create', ref: 'gnd', element: { type: 'line', points: [[0, 200], [600, 200]] } },
    { op: 'connect', from: 'a', to: 'gnd', kind: 'line' }, { op: 'connect', from: 'b', to: 'gnd', kind: 'line' },
  ]);
  assert.deepEqual([rail.warnings, rail.hints], [[], []]);
});

test('hints: a loose end on a line; a crowded side', () => {
  // A line made on a line is tied to it; one moved onto it is loose there.
  const made = run([
    { op: 'create', ref: 'rail', element: { type: 'line', key: 'rail', points: [[0, 200], [600, 200]] } },
    { op: 'create', ref: 'w', element: { type: 'line', key: 'w', points: [[100, 300], [100, 499]] } },
  ]);
  const r = run([{ op: 'move', ids: ['w'], dx: 0, dy: -300 }], made.elements);
  const loose = of(r.hints, 'loose end on a line');
  assert.equal(loose.length, 1, r.hints.join('\n'));
  assert.match(loose[0], new RegExp(`${made.refs.w}.*${made.refs.rail}.*reconnect`));
  assert.deepEqual(r.warnings, []);
  const crowd = run([
    { op: 'create', ref: 'hub', element: { type: 'rectangle', x: 0, y: 0, width: 100, height: 40 } },
    ...[0, 1, 2, 3, 4].flatMap((i) => [box(`t${i}`, 300, i * 100 - 200), { op: 'connect', from: 'hub', to: `t${i}`, fromSide: 'right' }]),
  ]);
  assert.match(of(crowd.hints, 'crowded side')[0] ?? '', /5 lines on the right/);
});

test('hints: a text hard to read against its ground — a fill, a hatched fill, the paper', () => {
  assert.equal(contrast('#000000', '#ffffff'), 21);
  assert.equal(contrast('red', '#ffffff'), null);
  const r = run([
    box('a', 0, 0, { labels: { center: 'pale' }, style: { strokeColor: '#ffec99', backgroundColor: '#ffffff', fillStyle: 'solid' } }),
    box('b', 300, 0, { labels: { center: 'fine' }, style: { strokeColor: '#1e1e1e', backgroundColor: '#ffec99', fillStyle: 'solid' } }),
    { op: 'create', element: { type: 'text', x: 0, y: 200, text: 'ghost', style: { strokeColor: '#e9ecef' } } },
  ]);
  const hard = of(r.hints, 'hard to read');
  assert.equal(hard.length, 2, r.hints.join('\n'));
  assert.match(hard[0], /"pale".*contrast 1\.\d/);
  // On a dark canvas the pale text reads well, and dark text does not.
  const dark = run([{ op: 'create', element: { type: 'text', x: 0, y: 0, text: 'ghost', style: { strokeColor: '#e9ecef' } } }, { op: 'create', element: { type: 'text', x: 0, y: 100, text: 'ink' } }], [], '#1e1e1e');
  assert.equal(of(dark.hints, 'hard to read').length, 1);
  assert.match(dark.hints[0], /"ink"/);
});

test('hints of the whole drawing: very wide, far apart, one-sided', () => {
  const row = run(Array.from({ length: 8 }, (_, i) => box(`n${i}`, i * 200, 0)));
  assert.equal(of(row.hints, 'very wide').length, 1, row.hints.join('\n'));
  assert.match(row.hints[0], /1520×60 px/);
  const stray = run([...Array.from({ length: 6 }, (_, i) => box(`n${i}`, (i % 3) * 160, Math.floor(i / 3) * 100)), box('lost', 2000, 1500)]);
  assert.equal(of(stray.hints, 'far apart').length, 1, stray.hints.join('\n'));
  assert.match(stray.hints.join('\n'), new RegExp(`far apart: ${stray.refs.lost}`));
  assert.equal(of(stray.hints, 'one-sided').length, 1);
  // Joined by a line, it is part of the drawing: far, but not lost.
  const joined = run([{ op: 'connect', from: 'n0', to: 'lost' }], stray.elements);
  assert.deepEqual(of(joined.hints, 'far apart'), []);
  // A tidy grid says nothing.
  const grid = run(Array.from({ length: 9 }, (_, i) => box(`n${i}`, (i % 3) * 200, Math.floor(i / 3) * 120)));
  assert.deepEqual([grid.warnings, grid.hints], [[], []]);
});

test('at most eight of a kind are said one by one; a count takes them all', () => {
  const many = Array.from({ length: 11 }, (_, i) => `overlap: a${i} and b${i}`);
  const said = capped([...many, 'label too big for its shape: x']);
  assert.equal(said.length, MAX_OF_A_KIND + 2);
  assert.equal(said[MAX_OF_A_KIND], 'overlap: … and 3 more');
  assert.equal(countKind(said, 'overlap'), 11);
  assert.equal(countKind(said, 'label too big for its shape'), 1);
  // Through apply_ops: twelve small texts, eight said and the rest counted; the whole drawing's count has all twelve.
  const r = run(Array.from({ length: 12 }, (_, i) => ({ op: 'create', element: { type: 'text', x: 0, y: i * 40, text: `t${i}`, fontSize: 8 } })));
  assert.equal(of(r.warnings, 'text too small').length, MAX_OF_A_KIND + 1);
  assert.equal(of(sceneNotes(r.elements, measure).warnings, 'text too small').length, 12);
});

test('a thin bar wires are tied to is a rail: a wire across it is no warning, and crossing a rail is no hint', () => {
  // Two rails as lines: the ground wires cross the 3V3 rail, which is said nowhere.
  const lines = run([
    box('a', 0, 0), box('b', 0, 200),
    { op: 'create', element: { type: 'line', key: 'v33', points: [[300, -40], [300, 400]] } },
    { op: 'create', element: { type: 'line', key: 'gnd', points: [[400, -40], [400, 400]] } },
    { op: 'connect', from: 'a', to: 'v33', kind: 'line', fromSide: 'right', fromAt: 0.3 }, { op: 'connect', from: 'b', to: 'v33', kind: 'line', fromSide: 'right', fromAt: 0.3 },
    { op: 'connect', from: 'a', to: 'gnd', kind: 'line', fromSide: 'right', fromAt: 0.7 }, { op: 'connect', from: 'b', to: 'gnd', kind: 'line', fromSide: 'right', fromAt: 0.7 },
  ]);
  assert.deepEqual([lines.warnings, lines.hints], [[], []]);
  // The same with the rails drawn as thin filled boxes.
  const bars = run([
    box('a', 0, 0), box('b', 0, 200),
    { op: 'create', element: { type: 'rectangle', key: 'v33', x: 292, y: -40, width: 16, height: 440, style: { backgroundColor: 'red', fillStyle: 'solid' } } },
    { op: 'create', element: { type: 'rectangle', key: 'gnd', x: 392, y: -40, width: 16, height: 440, style: { backgroundColor: 'gray', fillStyle: 'solid' } } },
    { op: 'connect', from: 'a', to: 'v33', kind: 'line', fromSide: 'right', fromAt: 0.3, toSide: 'left', toAt: 0.13 }, { op: 'connect', from: 'b', to: 'v33', kind: 'line', fromSide: 'right', fromAt: 0.3, toSide: 'left', toAt: 0.59 },
    { op: 'connect', from: 'a', to: 'gnd', kind: 'line', fromSide: 'right', fromAt: 0.7, toSide: 'left', toAt: 0.19 }, { op: 'connect', from: 'b', to: 'gnd', kind: 'line', fromSide: 'right', fromAt: 0.7, toSide: 'left', toAt: 0.64 },
  ]);
  assert.deepEqual([bars.warnings, bars.hints], [[], []]);
  // A thin box nothing is tied to, a box that is not thin, a bar with a text: a line across it is said as before.
  const plain = run([
    box('a', 0, 0), box('b', 600, 0),
    { op: 'create', element: { type: 'rectangle', key: 'bar', x: 292, y: -40, width: 16, height: 440 } },
    { op: 'connect', from: 'a', to: 'b' },
  ]);
  assert.equal(of(plain.warnings, 'line across a shape').length, 1);
  // A bar with its title (the rail's name) is a rail too, when it is thin and long enough: a wire across it is no
  // warning — but a wire over the title is said; a shorter box with words is a thing, as before.
  const titled = (bar: Record<string, unknown>, wireX: number) => run([
    box('a', 0, -200), box('b', 400, -200), box('c', wireX - 60, -200), box('d', wireX - 60, 300),
    { op: 'create', element: { type: 'rectangle', key: 'rail', x: 0, y: 100, ...bar } },
    { op: 'connect', from: 'a', to: 'rail', kind: 'line' }, { op: 'connect', from: 'b', to: 'rail', kind: 'line' },
    { op: 'connect', from: 'c', to: 'd', kind: 'line', fromSide: 'bottom', toSide: 'top' },
  ]);
  assert.deepEqual(titled({ width: 900, height: 16, labels: { left: 'GND 共通線' } }, 700).warnings, []);
  assert.deepEqual(titled({ width: 900, height: 32, labels: { center: '3V3 共通線' } }, 700).warnings, []);
  assert.deepEqual(titled({ width: 960, height: 36, labels: { center: 'GND 共通線' } }, 700).warnings, []);
  assert.equal(of(titled({ width: 900, height: 32, labels: { center: '3V3 共通線' } }, 450).warnings, 'line over text').length, 1);
  assert.equal(of(titled({ width: 300, height: 36, labels: { center: 'API' } }, 200).warnings, 'line across a shape').length, 1);
  assert.deepEqual(titled({ width: 720, height: 32 }, 620).warnings, []);
  // Two ordinary lines that cross are a hint as before.
  const cross = run([box('a', 0, 0), box('b', 400, 300), box('c', 400, 0), box('d', 0, 300), { op: 'connect', from: 'a', to: 'b' }, { op: 'connect', from: 'c', to: 'd' }]);
  assert.equal(of(cross.hints, 'lines cross').length, 1);
});

// A rail drawn as a bar with dots where the wires join it (2026-12-21, wiring-bus).
const BUS = [
  box('a', 0, -200), box('b', 400, -200), box('c', 0, 300), box('d', 400, 300),
  { op: 'create', element: { type: 'rectangle', key: 'v33', x: -100, y: 100, width: 800, height: 10 } },
  { op: 'create', element: { type: 'rectangle', key: 'gnd', x: -100, y: 150, width: 800, height: 10 } },
];
// A dot sits on its bar a little proud of it (wholly inside, the bar would hold it as a frame holds a thing).
const dot = (key: string, x: number, bar: 'v33' | 'gnd', more: Record<string, unknown> = {}) => ({ op: 'create', element: { type: 'ellipse', key, x: x - 5, y: bar === 'v33' ? 97 : 147, width: 10, height: 10, ...more } });
const wire = (from: string, at: number, to: string) => ({ op: 'connect', from, to, kind: 'line', fromSide: from === 'a' || from === 'b' ? 'bottom' : 'top', fromAt: at });
const JOINED = [
  wire('a', 0.5, 'j1'), wire('b', 0.5, 'j2'), wire('c', 0.5, 'j3'), wire('d', 0.5, 'j4'),
  // Across the other bar on the way: the ground of a, the 3V3 of c.
  wire('a', 0.8, 'j5'), wire('c', 0.2, 'j6'),
];
const dots = (more: Record<string, unknown> = {}) => [dot('j1', 60, 'v33', more), dot('j2', 460, 'v33', more), dot('j3', 60, 'gnd', more), dot('j4', 460, 'gnd', more), dot('j5', 96, 'gnd', more), dot('j6', 24, 'v33', more)];

test('a dot on a bar is a joint: a wire tied to it is tied to the bar, which is then a rail', () => {
  assert.deepEqual(run([...BUS, ...dots(), ...JOINED]).warnings, []);
  // Little squares for dots: the same.
  assert.deepEqual(run([...BUS, ...dots({ type: 'rectangle' }), ...JOINED]).warnings, []);
  // The whole drawing counted again: the same.
  assert.deepEqual(sceneNotes(run([...BUS, ...dots(), ...JOINED]).elements, measure).warnings, []);
});

test('a joint is small and has no words; a bar with one wire is no rail; a wire over a joint it is not tied to is said', () => {
  // 25 px: a thing of its own, on the bar.
  const big = run([...BUS, ...dots({ width: 25, height: 25 }), ...JOINED]);
  assert.ok(of(big.warnings, 'overlap').length > 0 && of(big.warnings, 'line across a shape').length > 0, big.warnings.join('\n'));
  const worded = run([...BUS, ...dots({ labels: { center: 'x' }, labelSize: 4 }), ...JOINED]);
  assert.ok(of(worded.warnings, 'overlap').length > 0, worded.warnings.join('\n'));
  // One wire on each bar: not rails, so the dot lies on a box and the wire of c runs across one.
  const one = run([...BUS, dot('j1', 60, 'v33'), dot('j6', 24, 'v33'), dot('j3', 60, 'gnd'), wire('a', 0.5, 'j1'), wire('c', 0.2, 'j6'), wire('c', 0.5, 'j3')]);
  assert.deepEqual(of(one.warnings, 'line across a shape').length, 1, one.warnings.join('\n'));
  assert.equal(of(one.warnings, 'overlap').length, 1, one.warnings.join('\n'));
  // A wire that runs over a joint of another wire reads as joined there: said.
  const over = run([...BUS, ...dots(), ...JOINED, box('e', 200, -200), box('f', 200, 300), dot('j9', 260, 'v33'), { op: 'connect', from: 'e', to: 'f', kind: 'line', fromSide: 'bottom', toSide: 'top' }]);
  const across = of(over.warnings, 'line across a shape');
  assert.equal(across.length, 1, over.warnings.join('\n'));
  assert.match(across[0], new RegExp(`runs over ${over.elements.find((el) => el.key === 'j9')?.id}`));
});

// A rail drawn as a line with dots where the wires join it (leftovers, 2026-12-22).
const LINE_BUS = [
  box('a', 0, -200), box('b', 400, -200), box('c', 0, 300), box('d', 400, 300),
  { op: 'create', element: { type: 'line', key: 'v33', points: [[-100, 102], [700, 102]] } },
  { op: 'create', element: { type: 'line', key: 'gnd', points: [[-100, 152], [700, 152]] } },
];
test('a dot on a rail drawn as a line is a joint too: a wire tied to it is tied to the line, and the line runs over its own joints', () => {
  const r = run([...LINE_BUS, ...dots(), ...JOINED]);
  assert.deepEqual([r.warnings, r.hints], [[], []]);
  assert.deepEqual(sceneNotes(r.elements, measure).warnings, []);
  // The dots made first and the rails after: the same.
  assert.deepEqual(run([...LINE_BUS.slice(0, 4), ...dots(), ...LINE_BUS.slice(4), ...JOINED]).warnings, []);
  // A wire that runs over a joint of another wire reads as joined there: said, as on a bar.
  const over = run([...LINE_BUS, ...dots(), ...JOINED, box('e', 200, -200), box('f', 200, 300), dot('j9', 260, 'v33'), { op: 'connect', from: 'e', to: 'f', kind: 'line', fromSide: 'bottom', toSide: 'top' }]);
  const across = of(over.warnings, 'line across a shape');
  assert.equal(across.length, 1, over.warnings.join('\n'));
  assert.match(across[0], new RegExp(`runs over ${over.elements.find((el) => el.key === 'j9')?.id}`));
  // A dot a line merely ends on is not that line's joint (a line drawn onto a shape is tied to it: a wire).
  const stops = run([box('a', 0, -200), dot('j1', 460, 'v33'), { op: 'create', element: { type: 'line', key: 'stub', points: [[260, 40], [460, 100]] } }, wire('a', 0.5, 'j1')]);
  assert.equal(jointsOf(stops.elements).size, 0);
  const id = (k: string) => r.elements.find((el) => el.key === k)?.id;
  assert.equal(jointsOf(r.elements).get(id('j1') ?? ''), id('v33'));
  assert.equal(jointsOf(r.elements).get(id('j5') ?? ''), id('gnd'));
  // A big dot, or one with words, is a thing of its own on the line.
  const big = run([...LINE_BUS, ...dots({ width: 25, height: 25 }), ...JOINED]);
  assert.ok(of(big.warnings, 'line across a shape').length > 0, big.warnings.join('\n'));
});

test('a line over a text says where the text can go, as an operation', () => {
  const r = run([
    box('a', 0, 0), box('b', 600, 0),
    { op: 'create', element: { type: 'text', key: 'note', x: 300, y: 20, text: 'GND 共通線' } },
    { op: 'connect', from: 'a', to: 'b', kind: 'line' },
  ]);
  const [said] = of(r.warnings, 'line over text');
  assert.match(said, /move the text clear of it: \{"op":"move","ids":\["note"\],"dx":-?\d+,"dy":-?\d+\}$/, said);
  const op = opIn(said);
  const after = run([op], r.elements);
  assert.deepEqual(after.warnings, [], after.warnings.join('\n'));
  assert.deepEqual(sceneNotes(after.elements, measure).warnings, []);
  // The nearest free place: straight up or down, not far.
  const { dx, dy } = op as { dx: number; dy: number };
  assert.ok(dx === 0 && Math.abs(dy) <= 60, JSON.stringify(op));
  // A place taken by a box or by another text is passed over.
  const tight = run([
    box('a', 0, 0), box('b', 600, 0), box('up', 280, -70, { width: 160, height: 60 }),
    { op: 'create', element: { type: 'text', key: 'note', x: 300, y: 20, text: 'GND 共通線' } },
    { op: 'connect', from: 'a', to: 'b', kind: 'line' },
  ]);
  const moved = run([opIn(of(tight.warnings, 'line over text')[0])], tight.elements);
  assert.deepEqual(moved.warnings, [], moved.warnings.join('\n'));
  assert.ok((opIn(of(tight.warnings, 'line over text')[0]) as { dy: number }).dy > 0, 'under the line: above stands a box');
  // The label of another line cannot be moved by an operation: the words as before.
  const labels = run([box('a', 0, 0), box('b', 600, 0), box('c', 300, -300), box('d', 300, 300), { op: 'connect', from: 'a', to: 'b', kind: 'line', label: 'data' }, { op: 'connect', from: 'c', to: 'd', kind: 'line' }]);
  assert.ok(of(labels.warnings, 'line over text').length >= 1, labels.warnings.join('\n'));
  for (const w of of(labels.warnings, 'line over text')) assert.match(w, / — move the text, or lead the line another way$/);
});

const opIn = (warning: string): unknown => JSON.parse(/(\{"op".*\})$/.exec(warning)?.[1] ?? 'null');

test('label too big says how: off a bar and beside it, or a bigger shape', () => {
  const r = run([{ op: 'create', element: { type: 'rectangle', key: 'bus', x: 0, y: 0, width: 14, height: 560, labels: { top: '3V3' } } }]);
  const [said] = of(r.warnings, 'label too big for its shape');
  assert.match(said, /beside the bar as a text/);
  assert.deepEqual(opIn(said), { op: 'update', id: 'bus', set: { labels: { top: null } } });
  assert.deepEqual(run([opIn(said)], r.elements).warnings, []);
  const boxed = run([box('a', 0, 0, { width: 40, height: 30, labels: { center: 'a long name for a small box' } })]);
  assert.match(of(boxed.warnings, 'label too big for its shape')[0], / — make the shape bigger, or the text shorter or smaller \(labelSize\)$/);
});

test('a wire over a bar\'s name says the end of the bar that is free, and the operation that moves the name there', () => {
  const titled = (wires: number[], labels: Record<string, string> = { center: '3V3 共通線' }) => run([
    box('a', 0, -200), box('b', 760, -200),
    { op: 'create', element: { type: 'rectangle', key: 'rail', x: 0, y: 100, width: 900, height: 32, labels } },
    { op: 'connect', from: 'a', to: 'rail', kind: 'line', toSide: 'top', toAt: 0.3 }, { op: 'connect', from: 'b', to: 'rail', kind: 'line', toSide: 'top', toAt: 0.7 },
    ...wires.flatMap((x, i) => [box(`c${i}`, x - 60, -400), box(`d${i}`, x - 60, 300), { op: 'connect', from: `c${i}`, to: `d${i}`, kind: 'line', fromSide: 'bottom', toSide: 'top' }]),
  ]);
  const mid = titled([450]);
  const [said] = of(mid.warnings, 'line over text');
  assert.deepEqual(opIn(said), { op: 'update', id: 'rail', set: { labels: { center: null, left: '3V3 共通線' } } });
  assert.deepEqual(run([opIn(said)], mid.elements).warnings, []);
  assert.deepEqual(sceneNotes(run([opIn(said)], mid.elements).elements, measure).warnings, []);
  // A wire over the left end too: the right end.
  const left = titled([450, 30]);
  assert.deepEqual(opIn(of(left.warnings, 'line over text')[0]), { op: 'update', id: 'rail', set: { labels: { center: null, right: '3V3 共通線' } } });
  // An end that has a text of its own is not free.
  const taken = titled([450], { center: '3V3 共通線', left: '+' });
  assert.deepEqual(opIn(of(taken.warnings, 'line over text')[0]), { op: 'update', id: 'rail', set: { labels: { center: null, right: '3V3 共通線' } } });
  // No end free: the name goes beside the bar.
  const none = titled([450, 30, 870]);
  const [off] = of(none.warnings, 'line over text');
  assert.match(off, /beside the bar as a text/);
  assert.deepEqual(opIn(off), { op: 'update', id: 'rail', set: { labels: { center: null } } });
  assert.deepEqual(of(run([opIn(off)], none.elements).warnings, 'line over text'), []);
});
