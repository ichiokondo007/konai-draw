import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freePlace } from '../src/core/diagram.ts';
import { applyOps } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { outerBounds } from '../src/core/rotate.ts';
import type { Box, DrawElement, FlowDirection, LinearElement } from '../src/core/types.ts';

/** A library with pictures 100×50 named by their id; `none` is not there. */
const image: OpsContext['image'] = (icon) => (icon === 'none' ? 'no icon none' : { fileId: `file-${icon}`, entry: { mimeType: 'image/png', dataURL: 'data:image/png;base64,AA==' }, width: 100, height: 50 });
// One run of ids and seeds for the whole file, so an element made later never gets the id of one made before;
// `fresh` starts the run again (two lists that must come out the same, id for id).
let n = 0;
function ctx(direction: FlowDirection | null = null, fresh = false): OpsContext {
  if (fresh) n = 0;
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
  const made = service(ctx(null, true));
  const byHand = run([], [
    ...NODES.map((key) => ({ op: 'create', element: { type: 'rectangle', x: 0, y: 0, key, labels: { center: key } } })),
    { op: 'create', element: { type: 'rectangle', key: 'app', contains: ['ws1', 'ws2', 'ws3'], labels: { topLeft: 'APP' } } },
    ...EDGES.map(([from, to]) => ({ op: 'connect', from, to, key: `${from}>${to}` })),
    { op: 'layout', ids: [...NODES, 'app'], direction: 'TB', frames: { app: ['ws1', 'ws2', 'ws3'] } },
  ], ctx(null, true));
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

/** The top left corner of a drawing's keyed boxes. */
const corner = (els: readonly DrawElement[]): [number, number] => {
  const boxes = els.filter((el) => el.key !== undefined && el.type !== 'arrow' && el.type !== 'line').map((el) => outerBounds(el));
  return [Math.min(...boxes.map((b) => b.x)), Math.min(...boxes.map((b) => b.y))];
};

test('a diagram away from 0, 0 stays where it is when a later diagram adds a box without x and y', () => {
  const made = run([], [{ op: 'diagram', ...SERVICE, x: 900, y: 600 }]);
  assert.deepEqual(corner(made.elements), [900, 600]);
  const c = () => ctx(made.direction ?? null);
  // A box joined to what is there, a box joined to nothing, a box in a new frame: the whole stays at its corner.
  const added = run(made.elements, [{ op: 'diagram', nodes: [{ key: 'cache', label: 'cache' }], edges: [{ from: 'ws1', to: 'cache' }] }], c());
  assert.deepEqual(corner(added.elements), [900, 600]);
  assert.deepEqual(added.warnings, []);
  const alone = run(added.elements, [{ op: 'diagram', nodes: [{ key: 'log', label: 'log' }] }], c());
  assert.deepEqual(corner(alone.elements), [900, 600]);
  const framed = run(alone.elements, [{ op: 'diagram', nodes: [{ key: 'q1' }, { key: 'q2' }], edges: [{ from: 'lb', to: 'q1' }], groups: [{ key: 'queues', label: 'Queues', members: ['q1', 'q2'] }] }], c());
  assert.deepEqual(corner(framed.elements), [900, 600]);
  assert.deepEqual(framed.warnings, []);
  // A diagram to the left of and above 0, 0 stays too; and one that adds nothing still changes nothing.
  const far = run([], [{ op: 'diagram', ...SERVICE, x: -700, y: -400 }]);
  const more = run(far.elements, [{ op: 'diagram', nodes: [{ key: 'cache' }], edges: [{ from: 'ws1', to: 'cache' }] }], ctx(far.direction ?? null));
  assert.deepEqual(corner(more.elements), [-700, -400]);
  const again = run(made.elements, [{ op: 'diagram', ...SERVICE }], c());
  assert.ok(again.elements.every((el, i) => el === made.elements[i]));
  // x and y still place the whole.
  assert.deepEqual(corner(run(added.elements, [{ op: 'diagram', nodes: [{ key: 'z' }], x: 40, y: 50 }], c()).elements), [40, 50]);
});

test('keep, away from 0, 0: a new box goes by the box it is joined to, never to 0, 0', () => {
  const made = run([], [{ op: 'diagram', ...SERVICE, x: 900, y: 600 }]);
  const kept = run(made.elements, [{ op: 'diagram', layout: 'keep', nodes: [{ key: 'cache' }, { key: 'lonely' }], edges: [{ from: 'mongo', to: 'cache' }] }], ctx(made.direction ?? null));
  for (const key of NODES) assert.equal(by(kept.elements, key), by(made.elements, key), `${key} did not move`);
  const mongo = box(kept.elements, 'mongo'), cache = box(kept.elements, 'cache'), lonely = box(kept.elements, 'lonely');
  assert.ok(cache.y > mongo.y && Math.abs(cache.x - mongo.x) < 400 && cache.y - (mongo.y + mongo.height) < 200, JSON.stringify([mongo, cache]));
  assert.ok(lonely.x >= 900 && lonely.y > 600, JSON.stringify(lonely));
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
    [{ nodes: ab, paper: 'pop' }, /paper: not a field of a diagram/],
    [{ nodes: ab, theme: 'neon' }, /no theme neon/],
    [{ nodes: ab, restyle: true }, /restyle goes with theme/],
    [{ nodes: [{ key: 'a', colour: 'red' }] }, /nodes\[0\]\.colour: not a field of a node/],
    [{ nodes: ab, edges: [{ from: 'a', to: 'b', fromSide: 'left' }] }, /edges\[0\]\.fromSide: not a field of an edge/],
    [{ nodes: ab, groups: [{ key: 'g', members: ['a'], x: 1 }] }, /groups\[0\]\.x: not a field of a group/],
    [{ nodes: [{ label: 'no key' }] }, /nodes\[0\]: key must be/],
    [{ nodes: [{ key: 'a b' }] }, /nodes\[0\]: key must be/],
    [{ nodes: [{ key: 'a>b' }] }, /nodes\[0\]: key must be/],
    [{ nodes: [{ key: 'a' }, { key: 'a' }] }, /nodes\[1\]: key a is written twice/],
    [{ nodes: ab, groups: [{ key: 'a', members: ['b'] }] }, /groups\[0\]: key a is written twice/],
    [{ nodes: [{ key: 'a', shape: 'star' }] }, /nodes\[0\]\.shape must be one of rectangle, ellipse, diamond, cylinder/],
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

// ---- A second diagram: what is named is added or changed, the rest stays ----

const diagram = (els: readonly DrawElement[], d: Record<string, unknown>, c: OpsContext = ctx()) => run(els, [{ op: 'diagram', ...d }], c);
const same = (after: readonly DrawElement[], before: readonly DrawElement[], keys: readonly string[]) => {
  for (const key of keys) assert.equal(by(after, key), by(before, key), `${key} is the same object`);
};

test('the same diagram again changes nothing', () => {
  const made = service();
  const again = diagram(made.elements, SERVICE);
  assert.equal(again.elements.length, made.elements.length);
  again.elements.forEach((el, i) => assert.equal(el, made.elements[i], `${el.key ?? el.id} is the same object`));
  assert.deepEqual(again.ids, []);
  // With an icon, a style and a label written again too.
  const iconed = { nodes: [{ key: 'a', label: 'A', style: { preset: 'card', color: 'green' } }, { key: 'db', label: 'mongo', icon: 'db.png' }], edges: [{ from: 'a', to: 'db', label: 'x', style: { strokeStyle: 'dashed' }, route: 'elbow' }], groups: [{ key: 'g', label: 'G', members: ['db'], style: { strokeColor: 'red' } }] };
  const first = diagram([], iconed);
  diagram(first.elements, iconed).elements.forEach((el, i) => assert.equal(el, first.elements[i], `${el.key ?? el.type} is the same object`));
});

test('a node and a line are added; what was there keeps its id', () => {
  const made = service();
  const r = diagram(made.elements, { nodes: [{ key: 'cache', label: 'Redis' }], edges: [{ from: 'lb', to: 'cache' }] });
  assert.equal(r.elements.filter((el) => el.type === 'rectangle').length, 11);
  assert.equal(r.elements.filter((el) => el.type === 'arrow').length, 10);
  for (const key of [...NODES, 'app', 'user>proxy']) assert.equal(by(r.elements, key).id, by(made.elements, key).id, key);
  apart(r.elements, [...NODES.filter((k) => !k.startsWith('ws')), 'app', 'cache']);
  const app = box(r.elements, 'app');
  for (const ws of ['ws1', 'ws2', 'ws3']) assert.ok(holds(app, box(r.elements, ws)), `${ws} is still in the frame`);
  assert.ok(!holds(app, box(r.elements, 'cache')));
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(Object.keys(r.refs).sort(), ['cache', 'lb>cache']);
  assert.equal(r.ids.length, 2);
});

test('only what is written changes', () => {
  const made = service();
  const touched = run(made.elements, [{ op: 'update', id: 'user', set: { strokeColor: 'red' } }, { op: 'label', id: 'user', slot: 'topRight', text: 'v2' }]);
  const r = diagram(touched.elements, { nodes: [{ key: 'user', label: 'Visitor' }] });
  const user = by(r.elements, 'user');
  assert.ok(user.type === 'rectangle' && user.labels?.center === 'Visitor' && user.labels.topRight === 'v2');
  assert.equal(user.strokeColor, by(touched.elements, 'user').strokeColor);
  assert.equal(user.id, by(made.elements, 'user').id);
  const styled = diagram(r.elements, { nodes: [{ key: 'user', style: { backgroundColor: 'yellow' } }] });
  const u2 = by(styled.elements, 'user');
  assert.ok(u2.type === 'rectangle' && u2.labels?.center === 'Visitor' && u2.strokeColor === user.strokeColor && u2.backgroundColor !== user.backgroundColor);
  // A node named with nothing but its key is left as it is.
  same(diagram(styled.elements, { nodes: [{ key: 'user' }], layout: 'keep' }).elements, styled.elements, ['user', 'proxy', 'app']);
});

test('a shape changes kind in place', () => {
  const made = service();
  const r = diagram(made.elements, { nodes: [{ key: 'lb', shape: 'diamond' }], layout: 'keep' });
  const [was, now] = [by(made.elements, 'lb'), by(r.elements, 'lb')];
  assert.deepEqual({ ...now, type: 'rectangle' }, was);
  assert.equal(now.type, 'diamond');
  assert.equal(line(r.elements, 'proxy>lb').endBinding?.elementId, was.id);
});

test('an icon is given, replaced, and taken away', () => {
  const made = diagram([], { nodes: [{ key: 'a', label: 'A' }, { key: 'db', label: 'mongo' }], edges: [{ from: 'a', to: 'db' }] });
  const pics = (els: readonly DrawElement[]) => els.filter((el) => el.type === 'image');
  const given = diagram(made.elements, { nodes: [{ key: 'db', icon: 'db.png' }] });
  const db = by(given.elements, 'db');
  assert.equal(pics(given.elements).length, 1);
  const pic = pics(given.elements)[0];
  assert.ok(pic.type === 'image' && pic.fileId === 'file-db.png' && pic.groupIds?.[0] === db.groupIds?.[0] && db.groupIds?.length === 1);
  assert.ok(db.type === 'rectangle' && db.labels?.bottom === 'mongo' && db.labels.center === undefined, 'the text moved under the picture');
  assert.equal(db.id, by(made.elements, 'db').id);
  assert.ok(holds(outerBounds(db), outerBounds(pic)) && pic.x + pic.width / 2 === db.x + db.width / 2);
  assert.equal(line(given.elements, 'a>db').endBinding?.elementId, db.id);
  const replaced = diagram(given.elements, { nodes: [{ key: 'db', icon: 'other.png', label: 'Mongo 7' }] });
  assert.equal(pics(replaced.elements).length, 1);
  const p2 = pics(replaced.elements)[0], db2 = by(replaced.elements, 'db');
  assert.ok(p2.type === 'image' && p2.fileId === 'file-other.png' && p2.groupIds?.[0] === db2.groupIds?.[0]);
  assert.ok(db2.type === 'rectangle' && db2.labels?.bottom === 'Mongo 7' && db2.id === db.id);
  const none = diagram(replaced.elements, { nodes: [{ key: 'db', icon: null }] });
  const db3 = by(none.elements, 'db');
  assert.equal(pics(none.elements).length, 0);
  assert.ok(db3.type === 'rectangle' && db3.labels?.center === 'Mongo 7' && db3.labels.bottom === undefined && db3.groupIds === undefined);
  assert.match(refused(made.elements, { nodes: [{ key: 'db', icon: 'none' }] }), /nodes\[0\]\.icon: no icon none/);
  const round = diagram(made.elements, { nodes: [{ key: 'db', shape: 'ellipse' }], layout: 'keep' });
  assert.match(refused(round.elements, { nodes: [{ key: 'db', icon: 'db.png' }] }), /a node with an icon is a rectangle/);
});

test('a picture a person ungrouped or deleted is put back once, never twice', () => {
  const node = { nodes: [{ key: 'db', label: 'mongo', icon: 'db.png' }, { key: 'a' }] };
  const made = diagram([], node);
  const pics = (els: readonly DrawElement[]) => els.filter((el) => el.type === 'image');
  const group = by(made.elements, 'db').groupIds?.[0];
  const loose = run(made.elements, [{ op: 'ungroup', ids: [group] }]);
  const again = diagram(loose.elements, node);
  assert.equal(pics(again.elements).filter((p) => p.groupIds?.[0] !== undefined && p.groupIds[0] === by(again.elements, 'db').groupIds?.[0]).length, 1, 'one picture grouped with the box');
  const gone = run(made.elements, [{ op: 'delete', ids: [pics(made.elements)[0].id] }]);
  const back = diagram(gone.elements, node);
  assert.equal(pics(back.elements).length, 1);
  assert.equal(pics(back.elements)[0].groupIds?.[0], by(back.elements, 'db').groupIds?.[0]);
  const db = by(back.elements, 'db');
  assert.ok(db.type === 'rectangle' && db.labels?.bottom === 'mongo');
});

test('a line is connected elsewhere and keeps its id; one cut loose or deleted comes back', () => {
  const made = service();
  const r = diagram(made.elements, { edges: [{ from: 'ws1', to: 'minio', key: 'ws1>mongo', label: 'moved' }] });
  const l = line(r.elements, 'ws1>mongo');
  assert.equal(l.id, by(made.elements, 'ws1>mongo').id);
  assert.deepEqual([l.startBinding?.elementId, l.endBinding?.elementId, l.label], [by(r.elements, 'ws1').id, by(r.elements, 'minio').id, 'moved']);
  // Its box deleted (the end comes loose), then box and edge written again: the same line, connected again.
  const cut = run(made.elements, [{ op: 'delete', ids: ['mongo'] }]);
  assert.equal(line(cut.elements, 'ws1>mongo').endBinding, null);
  const mended = diagram(cut.elements, { nodes: [{ key: 'mongo', label: 'mongo' }], edges: [{ from: 'ws1', to: 'mongo' }] });
  assert.equal(line(mended.elements, 'ws1>mongo').id, by(made.elements, 'ws1>mongo').id);
  assert.equal(line(mended.elements, 'ws1>mongo').endBinding?.elementId, by(mended.elements, 'mongo').id);
  assert.deepEqual(mended.warnings, []);
  // The line itself deleted: the same edge makes a new one.
  const lost = run(made.elements, [{ op: 'delete', ids: ['ws1>mongo'] }]);
  const remade = diagram(lost.elements, { edges: [{ from: 'ws1', to: 'mongo' }] });
  assert.notEqual(line(remade.elements, 'ws1>mongo').id, by(made.elements, 'ws1>mongo').id);
  assert.equal(remade.elements.filter((el) => el.type === 'arrow').length, 9);
  // A line's look is changed in what is written; an arrow stays an arrow.
  const dashed = diagram(made.elements, { edges: [{ from: 'user', to: 'proxy', style: { strokeStyle: 'dashed' }, route: 'curve' }], layout: 'keep' });
  assert.deepEqual([line(dashed.elements, 'user>proxy').strokeStyle, line(dashed.elements, 'user>proxy').route], ['dashed', 'curve']);
  assert.match(refused(made.elements, { edges: [{ from: 'user', to: 'proxy', kind: 'line' }] }), /edges\[0\]\.kind/);
});

test("a group's members are what is written; an unnamed group's are read from where they stand", () => {
  const made = service();
  const two = diagram(made.elements, { groups: [{ key: 'app', label: 'App servers', members: ['ws1', 'ws2'] }] });
  const app = by(two.elements, 'app');
  assert.ok(holds(outerBounds(app), box(two.elements, 'ws1')) && holds(outerBounds(app), box(two.elements, 'ws2')) && !overlap(outerBounds(app), box(two.elements, 'ws3')));
  assert.ok(app.type === 'rectangle' && app.labels?.topLeft === 'App servers' && app.id === by(made.elements, 'app').id);
  assert.deepEqual(two.warnings, []);
  // A box a person dragged out of the frame stays out while the frame is not named, and comes back when it is.
  const dragged = run(made.elements, [{ op: 'move', ids: ['ws2'], dx: 0, dy: 600 }]);
  const out = diagram(dragged.elements, { nodes: [{ key: 'cache' }] });
  assert.ok(!overlap(box(out.elements, 'app'), box(out.elements, 'ws2')) && holds(box(out.elements, 'app'), box(out.elements, 'ws1')));
  const back = diagram(out.elements, { groups: [{ key: 'app', members: ['ws1', 'ws2', 'ws3'] }] });
  for (const ws of ['ws1', 'ws2', 'ws3']) assert.ok(holds(box(back.elements, 'app'), box(back.elements, ws)), ws);
  // A new frame round boxes that are there; a frame inside one that is there.
  const framed = diagram(made.elements, { groups: [{ key: 'stores', label: 'DB', members: ['mongo', 'minio', 'mysql'] }, { key: 'all', members: ['app', 'stores'] }] });
  for (const k of ['mongo', 'minio', 'mysql']) assert.ok(holds(box(framed.elements, 'stores'), box(framed.elements, k)));
  assert.ok(holds(box(framed.elements, 'all'), box(framed.elements, 'app')) && holds(box(framed.elements, 'all'), box(framed.elements, 'stores')));
  for (const ws of ['ws1', 'ws2', 'ws3']) assert.ok(holds(box(framed.elements, 'app'), box(framed.elements, ws)), `${ws}: the frame not named keeps what stands in it`);
});

test('things without a key, and keyed things not named, stay', () => {
  const made = service();
  const noted = run(made.elements, [{ op: 'create', ref: 'a note', element: { type: 'note', x: 900, y: 40, text: 'by hand' } }, { op: 'create', ref: 'free box', element: { type: 'rectangle', x: 1200, y: 40 } }]);
  const r = diagram(noted.elements, { nodes: [{ key: 'cache' }], edges: [{ from: 'lb', to: 'cache' }], layout: 'LR' });
  // (Refs with a space in them: no keys, so these two have none.)
  for (const ref of ['a note', 'free box']) {
    const [was, now] = [noted.elements.find((el) => el.id === noted.refs[ref]), r.elements.find((el) => el.id === noted.refs[ref])];
    assert.equal(now, was, `${ref} did not move`);
  }
  for (const key of [...NODES, 'app', ...EDGES.map(([a, b]) => `${a}>${b}`)]) assert.ok(by(r.elements, key));
  assert.ok(by(r.elements, 'user').x < by(r.elements, 'proxy').x, 'laid out again, left to right');
});

test('a key of the wrong kind, or of something that is no box, is refused', () => {
  const made = run(service().elements, [{ op: 'create', element: { type: 'table', x: 0, y: 1500, rows: [['a']], key: 't' } }, { op: 'create', element: { type: 'text', x: 0, y: 1700, text: 'words', key: 'words' } }]);
  assert.match(refused(made.elements, { nodes: [{ key: 'user>proxy' }] }), /key must be/);
  assert.match(refused(made.elements, { edges: [{ from: 'user', to: 'proxy', key: 'lb' }] }), /edges\[0\]: key lb names a rectangle, not a line/);
  assert.match(refused(made.elements, { nodes: [{ key: 't', label: 'T' }] }), /nodes\[0\]: t is a table/);
  assert.match(refused(made.elements, { groups: [{ key: 't', members: ['user'] }] }), /groups\[0\]: key t names a table that cannot be a frame/);
  // A keyed table is a box of the diagram: lines to it, its place laid out, its style set.
  const r = diagram(made.elements, { nodes: [{ key: 't', style: { strokeColor: 'red' } }], edges: [{ from: 'mysql', to: 't' }] });
  assert.ok(by(r.elements, 't').y > by(r.elements, 'mysql').y && line(r.elements, 'mysql>t').endBinding?.elementId === by(r.elements, 't').id);
  assert.deepEqual(r.warnings, []);
});

// ---- layout: 'keep' ----

test('keep: what is there does not move; a new box goes under the box it is joined to, clear of the others', () => {
  const made = service();
  const r = diagram(made.elements, { nodes: [{ key: 'cache', label: 'Redis' }], edges: [{ from: 'lb', to: 'cache' }], layout: 'keep' });
  made.elements.forEach((el) => assert.equal(r.elements.find((e) => e.id === el.id), el, `${el.key} is the same object`));
  assert.equal(r.direction, undefined);
  const [lb, cache] = [box(r.elements, 'lb'), box(r.elements, 'cache')];
  assert.equal(cache.y, lb.y + lb.height + 60);
  apart(r.elements, [...NODES.filter((k) => !k.startsWith('ws')), 'app', 'cache']);
  assert.ok(cache.x >= box(r.elements, 'app').x + box(r.elements, 'app').width, 'moved right past the frame under the load balancer');
  assert.equal(line(r.elements, 'lb>cache').endBinding?.elementId, by(r.elements, 'cache').id);
  assert.equal(line(r.elements, 'lb>cache').startBinding?.side, undefined);
});

test('keep: boxes joined to nothing go under everything, beside each other; an icon node moves whole', () => {
  const made = service();
  const r = diagram(made.elements, { nodes: [{ key: 'n1' }, { key: 'n2', label: 'pic', icon: 'p.png' }], layout: 'keep' });
  const bottom = Math.max(...made.elements.map((el) => outerBounds(el).y + outerBounds(el).height));
  assert.equal(box(r.elements, 'n1').y, bottom + 60);
  assert.equal(box(r.elements, 'n2').y, bottom + 60);
  apart(r.elements, ['n1', 'n2']);
  const pic = r.elements.find((el) => el.type === 'image');
  assert.ok(pic && holds(box(r.elements, 'n2'), outerBounds(pic)));
  // On an empty drawing: one beside another from 0, 0.
  const empty = diagram([], { nodes: [{ key: 'a' }, { key: 'b' }, { key: 'c' }], edges: [{ from: 'a', to: 'b' }], layout: 'keep' });
  apart(empty.elements, ['a', 'b', 'c']);
  assert.deepEqual([by(empty.elements, 'a').x, by(empty.elements, 'a').y], [0, 0]);
  // The saved direction is neither used nor changed.
  assert.equal(diagram([], { nodes: [{ key: 'a' }, { key: 'b' }], layout: 'keep' }, ctx('LR')).direction, undefined);
});

test('keep: a frame grows round a new member, and a new frame goes round boxes where they stand', () => {
  const made = service();
  const r = diagram(made.elements, { nodes: [{ key: 'ws4', label: 'ws 4' }], groups: [{ key: 'app', members: ['ws1', 'ws2', 'ws3', 'ws4'] }], edges: [{ from: 'lb', to: 'ws4' }], layout: 'keep' });
  same(r.elements, made.elements, ['ws1', 'ws2', 'ws3', 'lb', 'mongo']);
  const [app, ws4] = [box(r.elements, 'app'), box(r.elements, 'ws4')];
  assert.ok(holds({ x: app.x + 24, y: app.y + 24, width: app.width - 48, height: app.height - 48 }, ws4));
  for (const ws of ['ws1', 'ws2', 'ws3']) assert.ok(holds(app, box(r.elements, ws)));
  const framed = diagram(made.elements, { groups: [{ key: 'stores', label: 'DB', members: ['mongo', 'minio', 'mysql'] }], layout: 'keep' });
  same(framed.elements, made.elements, [...NODES, 'app']);
  for (const k of ['mongo', 'minio', 'mysql']) assert.ok(holds(box(framed.elements, 'stores'), box(framed.elements, k)));
});

test('freePlace: under a box, under everything, moved right past what is in the way', () => {
  const size = { width: 100, height: 50 };
  const b = (x: number, y: number, w = 100, h = 50) => ({ x, y, width: w, height: h });
  assert.deepEqual(freePlace(size, b(10, 20), b(0, 0, 500, 500), [], 60, 40), [10, 130]);
  assert.deepEqual(freePlace(size, null, b(0, 0, 500, 300), [], 60, 40), [0, 360]);
  assert.deepEqual(freePlace(size, null, null, [], 60, 40), [0, 0]);
  assert.deepEqual(freePlace(size, b(0, 0), null, [b(0, 110), b(140, 100)], 60, 40), [280, 110]);
});

// ---- the added box shapes ----

test('shapes: a diagram says roles by shape, with no warnings', () => {
  const arch = diagram([], { layout: 'LR', nodes: [
    { key: 'user', label: 'User', shape: 'person' }, { key: 'net', label: 'Internet', shape: 'cloud' }, { key: 'api', label: 'API' }, { key: 'db', label: 'orders', shape: 'cylinder' },
  ], edges: [{ from: 'user', to: 'net' }, { from: 'net', to: 'api', label: 'https' }, { from: 'api', to: 'db' }] });
  assert.deepEqual(arch.warnings, []);
  const shapes = (els: readonly DrawElement[], keys: string[]) => keys.map((k) => { const el = by(els, k); return el.type === 'rectangle' ? el.shape ?? 'rectangle' : el.type; });
  assert.deepEqual(shapes(arch.elements, ['user', 'net', 'api', 'db']), ['person', 'cloud', 'rectangle', 'cylinder']);
  assert.ok(by(arch.elements, 'user').x < by(arch.elements, 'net').x && by(arch.elements, 'net').x < by(arch.elements, 'api').x && by(arch.elements, 'api').x < by(arch.elements, 'db').x);
  apart(arch.elements, ['user', 'net', 'api', 'db']);
  const flow = diagram([], { nodes: [
    { key: 'start', label: 'Start', shape: 'pill' }, { key: 'in', label: 'Read order', shape: 'parallelogram' }, { key: 'ok', label: 'Valid?', shape: 'diamond' },
    { key: 'prep', label: 'Prepare', shape: 'hexagon' }, { key: 'hand', label: 'Check by hand', shape: 'trapezoid' }, { key: 'doc', label: 'Invoice', shape: 'document' }, { key: 'end', label: 'End', shape: 'pill' },
  ], edges: [{ from: 'start', to: 'in' }, { from: 'in', to: 'ok' }, { from: 'ok', to: 'prep', label: 'yes' }, { from: 'ok', to: 'hand', label: 'no' }, { from: 'prep', to: 'doc' }, { from: 'hand', to: 'doc' }, { from: 'doc', to: 'end' }] });
  assert.deepEqual(flow.warnings, []);
  assert.deepEqual(shapes(flow.elements, ['start', 'in', 'ok', 'prep', 'hand', 'doc', 'end']), ['pill', 'parallelogram', 'diamond', 'hexagon', 'trapezoid', 'document', 'pill']);
  // Every line's ends stand off their shapes: none inside a box's outline, each connected.
  for (const el of flow.elements) if (el.type === 'arrow') assert.ok(el.startBinding && el.endBinding);
});

test('shapes: a later diagram changes a shape in place; icons and frames need a plain rectangle', () => {
  const made = diagram([], { nodes: [{ key: 'a', label: 'A' }, { key: 'db', label: 'DB' }], edges: [{ from: 'a', to: 'db' }] });
  const r = diagram(made.elements, { nodes: [{ key: 'db', shape: 'cylinder' }], layout: 'keep' });
  const [was, now] = [by(made.elements, 'db'), by(r.elements, 'db')];
  assert.ok(now.type === 'rectangle' && now.shape === 'cylinder' && now.id === was.id && now.x === was.x && now.width === was.width);
  assert.equal(line(r.elements, 'a>db').endBinding?.elementId, was.id);
  diagram(r.elements, { nodes: [{ key: 'db', shape: 'cylinder' }], layout: 'keep' }).elements.forEach((el, i) => assert.equal(el, r.elements[i]));
  const back = diagram(r.elements, { nodes: [{ key: 'db', shape: 'rectangle' }], layout: 'keep' });
  assert.deepEqual(by(back.elements, 'db'), was);
  assert.match(refused([], { nodes: [{ key: 'x', shape: 'cylinder', icon: 'db.png' }] }), /a node with an icon is a rectangle/);
  assert.match(refused(r.elements, { nodes: [{ key: 'db', icon: 'db.png' }] }), /a node with an icon is a rectangle/);
  assert.match(refused(r.elements, { groups: [{ key: 'db', members: ['a'] }] }), /groups\[0\]: key db names a cylinder that cannot be a frame/);
  // A shape that happens to hold other keyed boxes is not their frame when frames are read from places.
  const big = run(made.elements, [{ op: 'create', element: { type: 'cloud', x: -200, y: -200, width: 900, height: 900, key: 'sky' } }]);
  const laid = diagram(big.elements, { nodes: [{ key: 'c' }] });
  assert.ok(by(laid.elements, 'sky').width === 900 && !overlap(box(laid.elements, 'sky'), box(laid.elements, 'a')), 'the cloud is laid out as a box beside the others');
});
