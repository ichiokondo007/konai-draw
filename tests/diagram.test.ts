import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { outerBounds } from '../src/core/rotate.ts';
import type { Box, DrawElement, FlowDirection, LinearElement } from '../src/core/types.ts';

/** A library with pictures 100×50 named by their id; `none` is not there. */
const image: OpsContext['image'] = (icon) => (icon === 'none' ? 'no icon none' : { fileId: `file-${icon}`, entry: { mimeType: 'image/png', dataURL: 'data:image/png;base64,AA==' }, width: 100, height: 50 });
function ctx(direction: FlowDirection | null = null): OpsContext {
  let n = 0;
  return { measure: (t, size) => t.length * size / 2, now: Date.UTC(2026, 11, 15), style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280), image, direction };
}
type Done = Extract<ReturnType<typeof applyOps>, { ok: true }>;
function run(elements: readonly DrawElement[], ops: unknown[], c: OpsContext = ctx()): Done {
  const r = applyOps(elements, ops, c);
  assert.ok(r.ok, r.ok ? '' : `${r.index}: ${r.error}`);
  return r;
}
const refused = (elements: readonly DrawElement[], diagram: Record<string, unknown>): string => {
  const r = applyOps(elements, [{ op: 'create', element: { type: 'text', x: 0, y: 0, text: 'before' } }, { op: 'diagram', ...diagram }], ctx());
  assert.ok(!r.ok, 'refused');
  assert.equal(!r.ok && r.index, 1);
  return r.ok ? '' : r.error;
};
const by = (els: readonly DrawElement[], key: string): DrawElement => {
  const el = els.find((e) => e.key === key);
  assert.ok(el, `no ${key}`);
  return el;
};
const line = (els: readonly DrawElement[], key: string): LinearElement => {
  const el = by(els, key);
  assert.ok(el.type === 'arrow' || el.type === 'line');
  return el;
};
const box = (els: readonly DrawElement[], key: string): Box => outerBounds(by(els, key));
const overlap = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const holds = (a: Box, b: Box): boolean => a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height;
function apart(els: readonly DrawElement[], keys: readonly string[]): void {
  for (const a of keys) for (const b of keys) if (a < b) assert.ok(!overlap(box(els, a), box(els, b)), `${a} and ${b} overlap`);
}

const NODES = ['user', 'proxy', 'lb', 'ws1', 'ws2', 'ws3', 'mongo', 'minio', 'mysql'];
const EDGES: [string, string][] = [['user', 'proxy'], ['proxy', 'lb'], ['lb', 'ws1'], ['lb', 'ws2'], ['lb', 'ws3'], ['ws1', 'mongo'], ['ws2', 'minio'], ['ws3', 'mysql'], ['user', 'lb']];
/** The auto layout spec's finished scene, as one diagram. */
const SERVICE = {
  nodes: NODES.map((key) => ({ key, label: key })),
  edges: EDGES.map(([from, to]) => ({ from, to })),
  groups: [{ key: 'app', label: 'APP', members: ['ws1', 'ws2', 'ws3'] }],
};
const service = (c: OpsContext = ctx()) => run([], [{ op: 'diagram', ...SERVICE }], c);

test('one diagram makes the finished scene with no warnings', () => {
  const r = service();
  assert.deepEqual(r.warnings, []);
  assert.equal(r.elements.filter((el) => el.type === 'rectangle').length, 10);
  assert.equal(r.elements.filter((el) => el.type === 'arrow').length, 9);
  for (const key of [...NODES, 'app', ...EDGES.map(([a, b]) => `${a}>${b}`)]) assert.equal(r.refs[key], by(r.elements, key).id, key);
  const y = (key: string) => by(r.elements, key).y;
  assert.ok(y('user') < y('proxy') && y('proxy') < y('lb') && y('lb') < y('app') && y('app') < y('ws1') && y('ws1') < y('mongo'));
  const app = box(r.elements, 'app');
  for (const ws of ['ws1', 'ws2', 'ws3']) assert.ok(holds({ x: app.x + 24, y: app.y + 24, width: app.width - 48, height: app.height - 48 }, box(r.elements, ws)), ws);
  const order = (keys: string[]) => [...keys].sort((p, q) => by(r.elements, p).x - by(r.elements, q).x).map((k) => keys.indexOf(k)).join();
  assert.equal(order(['mongo', 'minio', 'mysql']), order(['ws1', 'ws2', 'ws3']));
  const app2 = by(r.elements, 'app');
  assert.ok(app2.type === 'rectangle' && app2.labels?.topLeft === 'APP' && app2.strokeStyle === 'dashed');
  const user = by(r.elements, 'user');
  assert.ok(user.type === 'rectangle' && user.labels?.center === 'user');
  assert.ok(line(r.elements, 'user>lb').points.length > 2, 'the line over two ranks is led round the proxy');
  assert.equal(r.direction, 'TB');
});

test('the same drawing as the operations written out', () => {
  const made = service();
  const byHand = run([], [
    ...NODES.map((key) => ({ op: 'create', element: { type: 'rectangle', x: 0, y: 0, key, labels: { center: key } } })),
    { op: 'create', element: { type: 'rectangle', key: 'app', contains: ['ws1', 'ws2', 'ws3'], labels: { topLeft: 'APP' } } },
    ...EDGES.map(([from, to]) => ({ op: 'connect', from, to, key: `${from}>${to}` })),
    { op: 'layout', ids: [...NODES, 'app'], direction: 'TB', frames: { app: ['ws1', 'ws2', 'ws3'] } },
  ]);
  // Ids and seeds are made in the same order by the same generator, so the two are the same element for element.
  assert.deepEqual(made.elements, byHand.elements);
});

test('the direction is handed back, and one left out is the saved one', () => {
  const lr = run([], [{ op: 'diagram', ...SERVICE, layout: 'LR' }]);
  assert.equal(lr.direction, 'LR');
  assert.ok(by(lr.elements, 'user').x < by(lr.elements, 'proxy').x && by(lr.elements, 'proxy').x < by(lr.elements, 'lb').x);
  assert.deepEqual(lr.warnings, []);
  const saved = service(ctx('RL'));
  assert.equal(saved.direction, 'RL');
  assert.ok(by(saved.elements, 'user').x > by(saved.elements, 'proxy').x);
  assert.equal(service(ctx(null)).direction, 'TB');
  const bt = run([], [{ op: 'diagram', ...SERVICE, layout: 'BT' }], ctx('LR'));
  assert.ok(bt.direction === 'BT' && by(bt.elements, 'user').y > by(bt.elements, 'proxy').y, 'one written wins over the saved one');
  // Other operations do not hand a direction back.
  assert.equal(run([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0 } }]).direction, undefined);
});

test('nodesep, ranksep, x and y are passed on', () => {
  const r = run([], [{ op: 'diagram', nodes: [{ key: 'a' }, { key: 'b' }, { key: 'c' }], edges: [{ from: 'a', to: 'b' }, { from: 'a', to: 'c' }], x: 500, y: 300, nodesep: 100, ranksep: 120 }]);
  const [a, b, c] = ['a', 'b', 'c'].map((k) => by(r.elements, k));
  assert.deepEqual([Math.min(a.x, b.x, c.x), Math.min(a.y, b.y, c.y)], [500, 300]);
  assert.equal(b.y - (a.y + a.height), 120);
  assert.equal(Math.abs(c.x - b.x) - b.width, 100);
});

test('shapes, sizes and styles', () => {
  const r = run([], [{ op: 'diagram', nodes: [
    { key: 'r', label: 'R' }, { key: 'e', label: 'E', shape: 'ellipse' }, { key: 'd', label: 'D', shape: 'diamond', width: 200, height: 120 },
    { key: 's', label: 'S', style: { preset: 'card', color: 'skyBlue', strokeStyle: 'dotted' } }, { key: 'bare' },
  ] }]);
  assert.deepEqual(['r', 'e', 'd', 's', 'bare'].map((k) => by(r.elements, k).type), ['rectangle', 'ellipse', 'diamond', 'rectangle', 'rectangle']);
  assert.deepEqual([by(r.elements, 'd').width, by(r.elements, 'd').height], [200, 120]);
  const s = by(r.elements, 's');
  assert.ok(s.strokeStyle === 'dotted' && s.backgroundColor !== DEFAULT_STYLE.backgroundColor);
  const bare = by(r.elements, 'bare');
  assert.ok(bare.type === 'rectangle' && bare.labels === undefined);
  apart(r.elements, ['r', 'e', 'd', 's', 'bare']);
});

test('a node with an icon is a box and a picture in one group', () => {
  const r = run([], [{ op: 'diagram', nodes: [{ key: 'api', label: 'API' }, { key: 'db', label: 'mongo', icon: 'db.png' }, { key: 'plain', icon: 'p.png' }], edges: [{ from: 'api', to: 'db' }, { from: 'db', to: 'plain' }] }]);
  const db = by(r.elements, 'db');
  const pictures = r.elements.filter((el) => el.type === 'image');
  assert.equal(pictures.length, 2);
  const pic = pictures.find((el) => el.groupIds?.[0] === db.groupIds?.[0]);
  assert.ok(pic && pic.type === 'image' && db.type === 'rectangle' && db.groupIds?.length === 1);
  assert.equal(pic.fileId, 'file-db.png');
  assert.deepEqual([pic.width, pic.height], [48, 24]);
  assert.equal(pic.x + pic.width / 2, db.x + db.width / 2);
  assert.equal(pic.y, db.y + 12);
  assert.ok(db.labels?.bottom === 'mongo' && db.labels.center === undefined);
  assert.ok(db.width >= 72 && db.y + db.height >= pic.y + pic.height + 12);
  assert.equal(pic.key, undefined);
  assert.equal(line(r.elements, 'api>db').endBinding?.elementId, db.id);
  apart(r.elements, ['api', 'db', 'plain']);
  assert.ok(holds(box(r.elements, 'db'), outerBounds(pic)));
  assert.deepEqual(r.warnings, []);
  assert.ok(r.files['file-db.png']);
});

test('nested groups and a line to a group', () => {
  const r = run([], [{ op: 'diagram',
    nodes: [{ key: 'a' }, { key: 'b' }, { key: 'c' }, { key: 'x' }],
    // The outer group is written first: groups are made innermost first whatever their order.
    groups: [{ key: 'outer', label: 'Outer', members: ['inner', 'c'], style: { strokeColor: 'green' } }, { key: 'inner', members: ['a', 'b'] }],
    edges: [{ from: 'x', to: 'outer' }, { from: 'a', to: 'b' }],
  }]);
  const [outer, inner] = [box(r.elements, 'outer'), box(r.elements, 'inner')];
  assert.ok(holds(outer, inner) && holds(outer, box(r.elements, 'c')) && holds(inner, box(r.elements, 'a')) && holds(inner, box(r.elements, 'b')));
  assert.ok(box(r.elements, 'x').y + box(r.elements, 'x').height <= outer.y);
  assert.equal(line(r.elements, 'x>outer').endBinding?.elementId, by(r.elements, 'outer').id);
  assert.notEqual(by(r.elements, 'outer').strokeColor, by(r.elements, 'inner').strokeColor);
  assert.deepEqual(r.warnings, []);
});

test('edges: kind, route, label, style and arrowheads go to the line; two lines between a pair need a key', () => {
  const r = run([], [{ op: 'diagram', nodes: [{ key: 'a' }, { key: 'b' }], edges: [
    { from: 'a', to: 'b', label: 'https', kind: 'line', route: 'elbow', style: { strokeStyle: 'dashed', strokeColor: 'red' }, startArrowhead: 'triangle', endArrowhead: 'arrow' },
    { from: 'a', to: 'b', key: 'second' }, { from: 'b', to: 'a' },
  ] }]);
  const l = line(r.elements, 'a>b');
  assert.deepEqual([l.type, l.label, l.route, l.strokeStyle, l.startArrowhead, l.endArrowhead], ['line', 'https', 'elbow', 'dashed', 'triangle', 'arrow']);
  assert.ok(line(r.elements, 'second').type === 'arrow' && line(r.elements, 'b>a').startBinding?.elementId === by(r.elements, 'b').id);
  assert.match(refused([], { nodes: [{ key: 'a' }, { key: 'b' }], edges: [{ from: 'a', to: 'b' }, { from: 'a', to: 'b' }] }), /edges\[1\]: a second line from a to b needs its own key/);
});

test('a diagram among other operations: later ones name its nodes by key', () => {
  const r = run([], [
    { op: 'create', element: { type: 'text', x: 0, y: -200, text: 'Title' } },
    { op: 'diagram', nodes: [{ key: 'api' }, { key: 'db' }], edges: [{ from: 'api', to: 'db' }] },
    { op: 'update', id: 'api', set: { strokeColor: 'red' } },
    { op: 'label', id: 'api>db', slot: 'line', text: 'SQL' },
  ]);
  assert.notEqual(by(r.elements, 'api').strokeColor, by(r.elements, 'db').strokeColor);
  assert.equal(line(r.elements, 'api>db').label, 'SQL');
});

test('a diagram that cannot be is refused whole, with where and why', () => {
  const ab = [{ key: 'a' }, { key: 'b' }];
  const cases: [Record<string, unknown>, RegExp][] = [
    [{}, /a diagram needs nodes, edges or groups/],
    [{ nodes: [], edges: [], groups: [] }, /a diagram needs nodes, edges or groups/],
    [{ nodes: 'a' }, /nodes must be a list/],
    [{ nodes: ab, theme: 'pop' }, /theme: not a field of a diagram/],
    [{ nodes: [{ key: 'a', colour: 'red' }] }, /nodes\[0\]\.colour: not a field of a node/],
    [{ nodes: ab, edges: [{ from: 'a', to: 'b', fromSide: 'left' }] }, /edges\[0\]\.fromSide: not a field of an edge/],
    [{ nodes: ab, groups: [{ key: 'g', members: ['a'], x: 1 }] }, /groups\[0\]\.x: not a field of a group/],
    [{ nodes: [{ label: 'no key' }] }, /nodes\[0\]: key must be/],
    [{ nodes: [{ key: 'a b' }] }, /nodes\[0\]: key must be/],
    [{ nodes: [{ key: 'a>b' }] }, /nodes\[0\]: key must be/],
    [{ nodes: [{ key: 'a' }, { key: 'a' }] }, /nodes\[1\]: key a is written twice/],
    [{ nodes: ab, groups: [{ key: 'a', members: ['b'] }] }, /groups\[0\]: key a is written twice/],
    [{ nodes: [{ key: 'a', shape: 'star' }] }, /nodes\[0\]\.shape must be rectangle, ellipse or diamond/],
    [{ nodes: [{ key: 'a', label: 5 }] }, /nodes\[0\]\.label must be a text/],
    [{ nodes: [{ key: 'a', icon: 'i.png', shape: 'ellipse' }] }, /nodes\[0\]: a node with an icon is a rectangle/],
    [{ nodes: [{ key: 'a', icon: 'none' }] }, /nodes\[0\]\.icon: no icon none/],
    [{ nodes: [{ key: 'a', style: { strokeColor: 'nope' } }] }, /nodes\[0\]\.style: strokeColor must be/],
    [{ nodes: ab, edges: [{ from: 'a' }] }, /edges\[0\]: from and to must be keys/],
    [{ nodes: ab, edges: [{ from: 'a', to: 'zz' }] }, /edges\[0\]: no element zz/],
    [{ nodes: ab, edges: [{ from: 'a', to: 'a' }] }, /edges\[0\]: from and to must be two different/],
    [{ nodes: ab, edges: [{ from: 'a', to: 'b', key: 'x' }, { from: 'b', to: 'a', key: 'x' }] }, /edges\[1\]: key x is written twice/],
    [{ nodes: ab, edges: [{ from: 'a', to: 'b', kind: 'pipe' }] }, /edges\[0\]/],
    [{ nodes: ab, groups: [{ key: 'g' }] }, /groups\[0\]\.members must be a list of 1/],
    [{ nodes: ab, groups: [{ key: 'g', members: [] }] }, /groups\[0\]\.members must be a list of 1/],
    [{ nodes: ab, groups: [{ key: 'g', members: ['zz'] }] }, /groups\[0\]: no element zz/],
    [{ nodes: ab, groups: [{ key: 'g', members: ['a'] }, { key: 'h', members: ['a'] }] }, /groups\[1\]: a is already in g/],
    [{ nodes: ab, groups: [{ key: 'g', members: ['h'] }, { key: 'h', members: ['g'] }] }, /a group cannot be inside itself/],
    [{ nodes: ab, groups: [{ key: 'g', members: ['g'] }] }, /a group cannot be inside itself/],
    [{ nodes: ab, layout: 'down' }, /layout must be TB, LR, BT, RL or keep/],
    [{ nodes: ab, nodesep: -5 }, /nodesep/],
    [{ nodes: ab, x: 10 }, /both x and y/],
    [{ nodes: Array.from({ length: 501 }, (_, i) => ({ key: `n${i}` })) }, /at most 500/],
  ];
  for (const [diagram, why] of cases) assert.match(refused([], diagram), why, JSON.stringify(diagram).slice(0, 90));
  // Nothing of a refused list is kept: not the text made before the diagram, not half the diagram.
  const r = applyOps([], [{ op: 'diagram', nodes: [{ key: 'a' }, { key: 'b', style: { opacity: 500 } }] }], ctx());
  assert.ok(!r.ok && /nodes\[1\]\.style/.test(r.error));
});
