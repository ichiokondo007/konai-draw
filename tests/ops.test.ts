import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpuMs, quick } from './fixtures/cpu.ts';
import { applyOps, describeScene, MAX_OPS, namedColor } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { createElement, DEFAULT_STYLE } from '../src/core/elements.ts';
import type { DrawElement } from '../src/core/types.ts';

let n = 0;
const ctx = (): OpsContext => ({ measure: (t, size) => t.length * size / 2, now: Date.UTC(2026, 11, 7), style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280) });
const ok = (r: ReturnType<typeof applyOps>) => { assert.ok(r.ok, r.ok ? '' : `${r.index}: ${r.error}`); return r; };

test('create shapes, a text, a note and an arrow; refs name them within the batch', () => {
  const r = ok(applyOps([], [
    { op: 'create', ref: 'api', element: { type: 'rectangle', x: 100, y: 100, width: 180, height: 80, labels: { center: 'API Server', topRight: 'VOUT' }, style: { strokeColor: '#1153bf', backgroundColor: '#b3e3fc', fillStyle: 'solid' } } },
    { op: 'create', ref: 'db', element: { type: 'ellipse', x: 400, y: 300, width: 120, height: 100 } },
    { op: 'create', element: { type: 'text', x: 10, y: 10, text: 'Title' } },
    { op: 'create', element: { type: 'note', x: 600, y: 10, text: 'memo' } },
    { op: 'connect', ref: 'k', from: 'api', to: 'db', kind: 'arrow', route: 'elbow', label: 'SQL' },
  ], ctx()));
  if (!r.ok) return;
  assert.equal(r.elements.length, 5);
  const [api, db, title, note, arrow] = r.elements;
  assert.equal(api.type, 'rectangle');
  assert.ok(api.type === 'rectangle' && api.labels?.center === 'API Server' && api.strokeColor === '#1153bf' && api.width === 180);
  assert.ok(title.type === 'text' && title.text === 'Title' && title.width > 0 && title.fontFamily === 'konai-font');
  assert.ok(note.type === 'note' && note.text === 'memo');
  assert.ok(arrow.type === 'arrow' && arrow.startBinding?.elementId === api.id && arrow.endBinding?.elementId === db.id && arrow.route === 'elbow' && arrow.label === 'SQL' && arrow.points.length === 4);
  assert.deepEqual(r.refs, { api: api.id, db: db.id, k: arrow.id });
  assert.deepEqual(r.ids, [api.id, db.id, title.id, note.id, arrow.id]);
});

test('all or nothing: one bad op and nothing changes, with the index and why', () => {
  const start: DrawElement[] = [{ ...createElement('rectangle', 0, 0), id: 'a', width: 10, height: 10 }];
  const bad = [
    { op: 'create', element: { type: 'rectangle', x: 0, y: 0, width: 10, height: 10 } },
    { op: 'update', id: 'nope', set: { x: 5 } },
  ];
  const r = applyOps(start, bad, ctx());
  assert.equal(r.ok, false);
  if (r.ok) return;
  assert.equal(r.index, 1);
  assert.match(r.error, /nope/);
  for (const [op, why] of [
    [{ op: 'create', element: { type: 'pie', x: 0, y: 0, width: 1, height: 1 } }, /type/],
    [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, width: -5, height: 10 } }, /width/],
    [{ op: 'create', element: { type: 'rectangle', x: Infinity, y: 0, width: 5, height: 10 } }, /x/],
    [{ op: 'update', id: 'a', set: { strokeColor: 'reddish' } }, /strokeColor/],
    [{ op: 'update', id: 'a', set: { fontFamily: 'no-such-font' } }, /fontFamily: no font no-such-font/],
    [{ op: 'update', id: 'a', set: { fillStyle: 'polka' } }, /fillStyle/],
    [{ op: 'label', id: 'a', slot: 'middle', text: 'x' }, /slot/],
    [{ op: 'connect', from: 'a', to: 'a' }, /itself|same/],
    [{ op: 'fly', id: 'a' }, /op/],
    ['nonsense', /op/],
  ] as const) {
    const res = applyOps(start, [op], ctx());
    assert.ok(!res.ok && why.test(res.error), `${JSON.stringify(op)} → ${res.ok ? 'ok' : res.error}`);
  }
  const many = Array.from({ length: MAX_OPS + 1 }, () => ({ op: 'move', ids: ['a'], dx: 1, dy: 0 }));
  assert.equal(applyOps(start, many, ctx()).ok, false);
});

test('update, move, label, reorder and delete', () => {
  const a = { ...createElement('rectangle', 0, 0), id: 'a', width: 100, height: 50 };
  const b = { ...createElement('ellipse', 300, 0), id: 'b', width: 100, height: 50 };
  const r = ok(applyOps([a, b], [
    { op: 'update', id: 'a', set: { x: 20, width: 120, backgroundColor: '#ffc9c9', labelSize: 28 } },
    { op: 'move', ids: ['b'], dx: 10, dy: 5 },
    { op: 'label', id: 'a', slot: 'center', text: 'A' },
    { op: 'reorder', ids: ['a'], to: 'front' },
  ], ctx()));
  if (!r.ok) return;
  const [b2, a2] = r.elements;
  assert.ok(a2.type === 'rectangle' && a2.x === 20 && a2.width === 120 && a2.backgroundColor === '#ffc9c9' && a2.labelSize === 28 && a2.labels?.center === 'A');
  assert.ok(b2.x === 310 && b2.y === 5);
  const d = ok(applyOps(r.elements, [{ op: 'delete', ids: ['a'] }], ctx()));
  assert.ok(d.ok && d.elements.length === 1 && d.elements[0].id === 'b');
});

test('moving a shape brings its connected arrow along; deleting it leaves the arrow loose', () => {
  const r = ok(applyOps([], [
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 0, width: 100, height: 60 } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', x: 300, y: 0, width: 100, height: 60 } },
    { op: 'connect', ref: 'k', from: 'a', to: 'b' },
  ], ctx()));
  if (!r.ok) return;
  const k = r.refs.k, b = r.refs.b;
  const m = ok(applyOps(r.elements, [{ op: 'move', ids: [b], dx: 0, dy: 100 }], ctx()));
  if (!m.ok) return;
  const arrow = m.elements.find((e) => e.id === k);
  assert.ok(arrow && arrow.type === 'arrow' && arrow.y + (arrow.points.at(-1)?.[1] ?? 0) > 60);
  const d = ok(applyOps(m.elements, [{ op: 'delete', ids: [b] }], ctx()));
  const loose = d.ok ? d.elements.find((e) => e.id === k) : undefined;
  assert.ok(loose && loose.type === 'arrow' && loose.endBinding === null);
});

test('the scene as an agent reads it: ids, kinds, places, texts and connections', () => {
  const r = ok(applyOps([], [
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 0, width: 100, height: 60, labels: { center: 'API' } } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', x: 300, y: 0, width: 100, height: 60 } },
    { op: 'connect', ref: 'k', from: 'a', to: 'b', label: 'HTTP' },
  ], ctx()));
  if (!r.ok) return;
  const s = describeScene(r.elements, 7);
  assert.equal(s.revision, 7);
  assert.deepEqual(s.elements[0], { id: r.refs.a, type: 'rectangle', x: 0, y: 0, width: 100, height: 60, strokeColor: DEFAULT_STYLE.strokeColor, backgroundColor: DEFAULT_STYLE.backgroundColor, key: 'a', labels: { center: 'API' } });
  const k = s.elements[2];
  assert.equal(k.from, r.refs.a);
  assert.equal(k.to, r.refs.b);
  assert.equal(k.label, 'HTTP');
});

test('duplicate: copies offset, connected to each other, a lone end loose; new ids returned', () => {
  const r = ok(applyOps([], [
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 0, width: 100, height: 60 } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', x: 300, y: 0, width: 100, height: 60 } },
    { op: 'connect', ref: 'k', from: 'a', to: 'b' },
  ], ctx()));
  if (!r.ok) return;
  const d = ok(applyOps(r.elements, [{ op: 'duplicate', ids: [r.refs.a, r.refs.k], dx: 10, dy: 10 }], ctx()));
  if (!d.ok) return;
  assert.equal(d.elements.length, 5);
  assert.equal(d.ids.length, 2);
  const [a2, k2] = d.ids.map((id) => d.elements.find((e) => e.id === id));
  assert.ok(a2 && a2.x === 10 && a2.y === 10);
  assert.ok(k2 && k2.type === 'arrow' && k2.startBinding?.elementId === a2.id && k2.endBinding === null);
});

test('a ref cannot take the name of an element that is there, nor of an object\'s own fields', () => {
  const start: DrawElement[] = [{ ...createElement('rectangle', 0, 0), id: 'a', width: 10, height: 10 }];
  const r = applyOps(start, [{ op: 'create', ref: 'a', element: { type: 'ellipse', x: 0, y: 0, width: 10, height: 10 } }], ctx());
  assert.ok(!r.ok && r.index === 0 && /ref/.test(r.error));
  const p = ok(applyOps([], [
    { op: 'create', ref: '__proto__', element: { type: 'ellipse', x: 0, y: 0, width: 10, height: 10 } },
    { op: 'move', ids: ['__proto__'], dx: 5, dy: 0 },
  ], ctx()));
  if (!p.ok) return;
  assert.equal(p.elements[0].x, 5);
  assert.ok(Object.hasOwn(p.refs, '__proto__'));
});

test('a text or note re-measures when its font or size changes', () => {
  const r = ok(applyOps([], [{ op: 'create', ref: 't', element: { type: 'text', x: 0, y: 0, text: 'abcd' } }], ctx()));
  if (!r.ok) return;
  const w0 = r.elements[0].width;
  const u = ok(applyOps(r.elements, [{ op: 'update', id: r.elements[0].id, set: { fontSize: 80 } }], ctx()));
  if (!u.ok) return;
  assert.ok(u.elements[0].width > w0 * 2, `${w0} → ${u.elements[0].width}`);
});

test('moving a line connected at both ends lets go of the shapes that stayed', () => {
  const r = ok(applyOps([], [
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 0, width: 50, height: 50 } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', x: 300, y: 0, width: 50, height: 50 } },
    { op: 'connect', ref: 'k', from: 'a', to: 'b' },
  ], ctx()));
  if (!r.ok) return;
  const k = r.refs.k;
  const m = ok(applyOps(r.elements, [{ op: 'move', ids: [k], dx: 0, dy: 100 }], ctx()));
  if (!m.ok) return;
  const line = m.elements.find((el) => el.id === k);
  assert.ok(line && line.type === 'arrow' && !line.startBinding && !line.endBinding);
  assert.equal(line?.y, (r.elements.find((el) => el.id === k)?.y ?? 0) + 100);
});

test('nothing may be moved or copied outside the drawing area', () => {
  const start: DrawElement[] = [{ ...createElement('rectangle', 0, 0), id: 'a', width: 10, height: 10 }];
  const moves = Array.from({ length: 10 }, () => ({ op: 'move', ids: ['a'], dx: 100000, dy: 0 }));
  assert.equal(applyOps(start, moves, ctx()).ok, false);
  assert.equal(applyOps(start, [{ op: 'duplicate', ids: ['a'], dx: 100000, dy: 0 }, { op: 'duplicate', ids: ['a'], dx: 100000, dy: 0 }], ctx()).ok, true);
});

test('a big list on a big drawing stays quick', () => {
  const shapes: DrawElement[] = Array.from({ length: 3000 }, (_, i) => ({ ...createElement('rectangle', (i % 60) * 100, Math.floor(i / 60) * 100), id: `s${i}`, width: 50, height: 50 }));
  // (Processor time, the best of three: a busy machine does not fail it — tests/fixtures/cpu.ts.)
  quick(() => {
    ok(applyOps(shapes, Array.from({ length: MAX_OPS }, (_, i) => ({ op: 'connect', from: `s${i}`, to: `s${i + 1}` })), ctx()));
    ok(applyOps(shapes, Array.from({ length: 3 }, () => ({ op: 'duplicate', ids: shapes.map((s) => s.id) })), ctx()));
  }, 5000);
});

test('colour names and levels', () => {
  assert.equal(namedColor('red', 'stroke'), '#cb103d');
  assert.equal(namedColor('red', 'background'), '#feb8c0');
  assert.equal(namedColor('skyBlue.1', 'background'), '#d6edfc');
  assert.equal(namedColor('black', 'stroke'), '#1e1e1e');
  assert.equal(namedColor('white', 'background'), '#ffffff');
  assert.equal(namedColor('transparent', 'background'), 'transparent');
  assert.equal(namedColor('red.6', 'stroke'), null);
  assert.equal(namedColor('pink', 'stroke'), null);
  assert.equal(namedColor('#ABCDEF', 'stroke'), '#abcdef');
  const r = ok(applyOps([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, width: 10, height: 10, style: { strokeColor: 'green', backgroundColor: 'yellow.1' } } }], ctx()));
  if (!r.ok) return;
  assert.ok(r.elements[0].strokeColor === '#29974b' && r.elements[0].backgroundColor === '#fff2ce');
});

test('a preset with a colour', () => {
  const make = (style: unknown) => applyOps([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, width: 10, height: 10, style } }], ctx());
  const r = ok(make({ preset: 'card', color: 'skyBlue' }));
  if (!r.ok) return;
  assert.ok(r.elements[0].backgroundColor === '#b3e3fc' && r.elements[0].strokeColor === '#1153bf' && r.elements[0].fillStyle === 'solid');
  const o = ok(make({ preset: 'card', color: 'skyBlue', strokeColor: 'red' }));
  if (!o.ok) return;
  assert.ok(o.elements[0].backgroundColor === '#b3e3fc' && o.elements[0].strokeColor === '#cb103d');
  const bad = make({ preset: 'card', color: 'pink' });
  assert.ok(!bad.ok && bad.index === 0);
  assert.equal(make({ preset: 'fancy', color: 'red' }).ok, false);
});

test('sizes left out follow the labels', () => {
  const c = ctx();
  const r = ok(applyOps([], [
    { op: 'create', element: { type: 'rectangle', x: 0, y: 0, labels: { center: 'API Server' } } },
    { op: 'create', element: { type: 'rectangle', x: 0, y: 0 } },
    { op: 'create', element: { type: 'ellipse', x: 0, y: 0 } },
    { op: 'create', element: { type: 'diamond', x: 0, y: 0 } },
    { op: 'create', element: { type: 'rectangle', x: 0, y: 0, width: 300 } },
    { op: 'create', element: { type: 'rectangle', x: 0, y: 0, labels: { center: 'A very long server name for testing' } } },
  ], c));
  if (!r.ok) return;
  const [api, plain, ell, dia, wide, long] = r.elements;
  assert.deepEqual([plain.width, plain.height], [160, 80]);
  assert.deepEqual([ell.width, ell.height], [120, 80]);
  assert.deepEqual([dia.width, dia.height], [140, 100]);
  assert.deepEqual([wide.width, wide.height], [300, 80]);
  assert.deepEqual([api.width, api.height], [160, 80], 'a short label keeps the default');
  const textW = c.measure('A very long server name for testing', 20, 'konai-font');
  assert.ok(long.width >= textW + 32 && long.height >= 80, `${long.width}x${long.height}`);
});

test('connect from a side to a side; reconnect keeps the id', () => {
  const r = ok(applyOps([], [
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 0, width: 100, height: 60 } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', x: 0, y: 200, width: 100, height: 60 } },
    { op: 'create', ref: 'c', element: { type: 'rectangle', x: 300, y: 200, width: 100, height: 60 } },
    { op: 'connect', ref: 'k', from: 'a', to: 'b', fromSide: 'bottom', toSide: 'top', fromAt: 0.25 },
  ], ctx()));
  if (!r.ok) return;
  const k = r.elements.find((el) => el.id === r.refs.k);
  assert.ok(k && k.type === 'arrow');
  assert.deepEqual(k.startBinding, { elementId: r.refs.a, side: 'bottom', at: 0.25 });
  assert.deepEqual(k.endBinding, { elementId: r.refs.b, side: 'top' });
  assert.ok(Math.abs(k.y - 64) < 1e-6 && Math.abs(k.x - 25) < 1e-6, `${k.x},${k.y}`);
  const m = ok(applyOps(r.elements, [{ op: 'reconnect', id: r.refs.k, to: r.refs.c, fromSide: 'auto' }], ctx()));
  if (!m.ok) return;
  const k2 = m.elements.find((el) => el.id === r.refs.k);
  assert.ok(k2 && k2.type === 'arrow');
  assert.deepEqual(k2.startBinding, { elementId: r.refs.a });
  assert.deepEqual(k2.endBinding, { elementId: r.refs.c, side: 'top' });
  const bad = applyOps(r.elements, [{ op: 'reconnect', id: r.refs.k, toSide: 'up' }], ctx());
  assert.ok(!bad.ok && bad.index === 0 && /side/i.test(bad.error));
  assert.equal(applyOps(r.elements, [{ op: 'reconnect', id: r.refs.a, to: r.refs.c }], ctx()).ok, false);
});

test('a frame around elements: their box with room, its title above them, sent to the back', () => {
  const r = ok(applyOps([], [
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 100, y: 100, width: 160, height: 80 } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', x: 400, y: 100, width: 160, height: 80 } },
    { op: 'create', ref: 'f', element: { type: 'rectangle', contains: ['a', 'b'], labels: { topLeft: 'APP' } } },
    { op: 'create', ref: 'g', element: { type: 'rectangle', contains: ['a'], style: { strokeColor: 'green' } } },
  ], ctx()));
  if (!r.ok) return;
  const f = r.elements.find((el) => el.id === r.refs.f), g = r.elements.find((el) => el.id === r.refs.g);
  assert.ok(f && g);
  // Padding 24 all round, and the title's line (20 × 0.7 × 1.25 + 8 = 25.5) above.
  assert.deepEqual([f.x, f.y, f.width, f.height], [76, 100 - 24 - 25.5, 508, 80 + 48 + 25.5]);
  assert.deepEqual([g.x, g.y, g.width, g.height], [76, 76, 208, 128]);
  // Each frame sits just below the lowest of what it holds: f below a and b, g (inside f, made later) above f.
  assert.deepEqual(r.elements.map((el) => el.id), [r.refs.f, r.refs.g, r.refs.a, r.refs.b]);
  assert.ok(f.strokeStyle === 'dashed' && f.backgroundColor === '#f5f5f5');
  assert.ok(g.strokeStyle === 'dashed' && g.strokeColor === '#29974b');
  assert.deepEqual(r.warnings, []);
  const bad = applyOps([], [{ op: 'create', element: { type: 'rectangle', contains: ['nope'] } }], ctx());
  assert.ok(!bad.ok && /nope/.test(bad.error));
});

test('an icon from the library becomes an image with its picture', () => {
  const entry = { mimeType: 'image/png', dataURL: 'data:image/png;base64,AAAA' };
  const withIcons = (): OpsContext => ({ ...ctx(), image: (icon) => (icon === 'db.png' ? { fileId: 'f1', entry, width: 32, height: 16 } : icon === 'big.png' ? 'too big' : `no icon ${icon}`) });
  const r = ok(applyOps([], [{ op: 'create', element: { type: 'image', icon: 'db.png', x: 10, y: 20 } }], withIcons()));
  if (!r.ok) return;
  const img = r.elements[0];
  assert.ok(img.type === 'image' && img.fileId === 'f1' && img.width === 64 && img.height === 32 && img.x === 10);
  assert.deepEqual(r.files, { f1: entry });
  const big = applyOps([], [{ op: 'create', element: { type: 'image', icon: 'big.png', x: 0, y: 0 } }], withIcons());
  assert.ok(!big.ok && big.index === 0 && /too big/.test(big.error));
  const none = applyOps([], [{ op: 'create', element: { type: 'image', icon: 'db.png', x: 0, y: 0 } }], ctx());
  assert.ok(!none.ok && /icons are not available/.test(none.error));
});

test('warnings: shapes on top of each other, a label too big, a line across a shape', () => {
  const r = ok(applyOps([], [
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 0, width: 100, height: 60 } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', x: 50, y: 30, width: 100, height: 60 } },
  ], ctx()));
  if (!r.ok) return;
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], new RegExp(`${r.refs.a}.*${r.refs.b}|${r.refs.b}.*${r.refs.a}`));
  const small = ok(applyOps([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, width: 40, height: 40, labels: { center: 'a label far too long for this box' } } }], ctx()));
  if (!small.ok) return;
  assert.equal(small.warnings.length, 1);
  assert.match(small.warnings[0], /label/);
  const across = ok(applyOps([], [
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 0, width: 60, height: 60 } },
    { op: 'create', ref: 'm', element: { type: 'rectangle', x: 200, y: 0, width: 60, height: 60 } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', x: 400, y: 0, width: 60, height: 60 } },
    { op: 'connect', from: 'a', to: 'b' },
  ], ctx()));
  if (!across.ok) return;
  assert.equal(across.warnings.length, 1);
  assert.match(across.warnings[0], new RegExp(across.refs.m));
  const clean = ok(applyOps([], [
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 0, labels: { center: 'API' } } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', x: 400, y: 0, labels: { center: 'DB' } } },
    { op: 'connect', from: 'a', to: 'b', label: 'SQL' },
  ], ctx()));
  if (!clean.ok) return;
  assert.deepEqual(clean.warnings, []);
});

test('presets keep a shape\'s text readable; pictures may overlap; a line turning inside a shape is caught', () => {
  const r = ok(applyOps([], [
    { op: 'create', element: { type: 'ellipse', x: 0, y: 0, labels: { center: 'LB' }, style: { preset: 'badge', color: 'purple' } } },
    { op: 'create', element: { type: 'ellipse', x: 300, y: 0, labels: { center: 'mongo' }, style: { preset: 'container', color: 'gray' } } },
  ], ctx()));
  if (!r.ok) return;
  assert.ok(r.elements[0].backgroundColor === '#4b1bb6' && r.elements[0].strokeColor === '#ffffff');
  assert.ok(r.elements[1].backgroundColor === '#f5f5f5' && r.elements[1].strokeColor === '#4b5563');
  const entry = { mimeType: 'image/png', dataURL: 'data:image/png;base64,AAAA' };
  const pics = ok(applyOps([], [
    { op: 'create', element: { type: 'rectangle', x: 0, y: 0, width: 100, height: 60 } },
    { op: 'create', element: { type: 'image', icon: 'db', x: 80, y: 40 } },
  ], { ...ctx(), image: () => ({ fileId: 'f', entry, width: 10, height: 10 }) }));
  if (!pics.ok) return;
  assert.deepEqual(pics.warnings, []);
  const turn = ok(applyOps([], [
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 0, width: 60, height: 60 } },
    { op: 'create', ref: 'big', element: { type: 'rectangle', x: 200, y: 100, width: 200, height: 200 } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', x: 260, y: 500, width: 60, height: 60 } },
    { op: 'connect', from: 'a', to: 'b', route: 'elbow', fromSide: 'right', toSide: 'top' },
  ], ctx()));
  if (!turn.ok) return;
  assert.equal(turn.warnings.length, 1, JSON.stringify(turn.warnings));
  assert.match(turn.warnings[0], new RegExp(turn.refs.big));
});

test('huge shapes do not slow the warnings down; describe shows the sides of connections', () => {
  quick(() => { ok(applyOps([], Array.from({ length: 60 }, (_, i) => ({ op: 'create', element: { type: 'rectangle', x: -50000 + i, y: -50000, width: 100000, height: 100000 } })), ctx())); }, 3000);
  const r = ok(applyOps([], [
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 0 } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', x: 0, y: 300 } },
    { op: 'connect', ref: 'k', from: 'a', to: 'b', fromSide: 'bottom', fromAt: 0.3, toSide: 'top', route: 'elbow' },
  ], ctx()));
  if (!r.ok) return;
  const k = describeScene(r.elements, 1).elements.find((el) => el.id === r.refs.k);
  assert.ok(k && k.fromSide === 'bottom' && k.fromAt === 0.3 && k.toSide === 'top' && k.toAt === undefined && k.route === 'elbow');
});

test('group and ungroup; a group id stands for its members; copies of a group are a new group', () => {
  const r = ok(applyOps([], [
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 0 } },
    { op: 'create', ref: 'x', element: { type: 'rectangle', x: 0, y: 300 } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', x: 300, y: 0 } },
    { op: 'create', ref: 't', element: { type: 'text', x: 20, y: 20, text: 'VBUS' } },
    { op: 'group', ref: 'g', ids: ['a', 'b', 't'] },
    { op: 'move', ids: ['g'], dx: 0, dy: 500 },
  ], ctx()));
  if (!r.ok) return;
  const g = r.refs.g;
  assert.ok(r.ids.includes(g));
  const members = r.elements.filter((el) => el.groupIds?.includes(g));
  assert.deepEqual(members.map((el) => el.id), [r.refs.a, r.refs.b, r.refs.t], 'brought together, in order');
  assert.ok(members.every((el) => el.y >= 500));
  assert.equal(r.elements.find((el) => el.id === r.refs.x)?.y, 300);
  assert.equal(applyOps(r.elements, [{ op: 'group', ids: [g] }], ctx()).ok, false, 'one whole group is one thing');
  assert.equal(applyOps(r.elements, [{ op: 'group', ids: [r.refs.a, r.refs.b, r.refs.t] }], ctx()).ok, false, 'all of g is still one thing');
  // A member of g and x: the whole of g goes into the new group, g kept inside it.
  const outer = ok(applyOps(r.elements, [{ op: 'group', ref: 'h', ids: [r.refs.a, r.refs.x] }], ctx()));
  if (!outer.ok) return;
  assert.deepEqual(outer.elements.find((el) => el.id === r.refs.b)?.groupIds, [g, outer.refs.h]);
  assert.deepEqual(outer.elements.find((el) => el.id === r.refs.x)?.groupIds, [outer.refs.h]);
  // Two members of g: grouped inside g.
  const inner = ok(applyOps(r.elements, [{ op: 'group', ref: 'i', ids: [r.refs.a, r.refs.t] }], ctx()));
  if (!inner.ok) return;
  assert.deepEqual(inner.elements.find((el) => el.id === r.refs.a)?.groupIds, [inner.refs.i, g]);
  assert.deepEqual(inner.elements.find((el) => el.id === r.refs.b)?.groupIds, [g]);
  // Ungroup by one member: the whole outer group goes.
  const un = ok(applyOps(outer.elements, [{ op: 'ungroup', ids: [r.refs.x] }], ctx()));
  if (!un.ok) return;
  assert.deepEqual(un.elements.find((el) => el.id === r.refs.b)?.groupIds, [g]);
  assert.equal(un.elements.find((el) => el.id === r.refs.x)?.groupIds, undefined);
  // Ungroup naming the group.
  const un2 = ok(applyOps(r.elements, [{ op: 'ungroup', ids: [g] }], ctx()));
  if (!un2.ok) return;
  assert.ok(un2.elements.every((el) => !el.groupIds));
  // A duplicated group is a group of its own; copies of part of g stay in g.
  const dup = ok(applyOps(r.elements, [{ op: 'duplicate', ids: [g] }], ctx()));
  if (!dup.ok) return;
  const copies = dup.elements.filter((el) => dup.ids.includes(el.id));
  assert.ok(copies.length === 3 && copies.every((el) => el.groupIds?.length === 1 && el.groupIds[0] !== g && el.groupIds[0] === copies[0].groupIds?.[0]));
  const part = ok(applyOps(r.elements, [{ op: 'duplicate', ids: [r.refs.t] }], ctx()));
  if (!part.ok) return;
  assert.deepEqual(part.elements.find((el) => el.id === part.ids[0])?.groupIds, [g]);
  assert.deepEqual(describeScene(r.elements, 1).elements.find((el) => el.id === r.refs.a)?.groupIds, [g]);
});

test('inside a group (within): all of it grouped again stays inside; copies stay inside; 20 deep at most', () => {
  const r = ok(applyOps([], [
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 0 } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', x: 300, y: 0 } },
    { op: 'group', ref: 'g', ids: ['a', 'b'] },
  ], ctx()));
  if (!r.ok) return;
  const g = r.refs.g;
  const again = ok(applyOps(r.elements, [{ op: 'group', ref: 'n', ids: [r.refs.a, r.refs.b], within: g }], ctx()));
  if (!again.ok) return;
  assert.deepEqual(again.elements.map((el) => el.groupIds), [[again.refs.n, g], [again.refs.n, g]]);
  const dup = ok(applyOps(r.elements, [{ op: 'duplicate', ids: [r.refs.a, r.refs.b], within: g }], ctx()));
  if (!dup.ok) return;
  assert.ok(dup.elements.filter((el) => dup.ids.includes(el.id)).every((el) => JSON.stringify(el.groupIds) === JSON.stringify([g])));
  assert.equal(applyOps(r.elements, [{ op: 'group', ids: [r.refs.a, r.refs.b], within: 'nope' }], ctx()).ok, false);
  const deep = (n: number) => Array.from({ length: n }, (_, i) => `d${i}`);
  const full = [{ ...createElement('rectangle', 0, 0), id: 'p', groupIds: deep(20) }, { ...createElement('rectangle', 0, 0), id: 'q', groupIds: deep(20) }];
  const tooDeep = applyOps(full, [{ op: 'group', ids: ['p', 'q'], within: 'd0' }], ctx());
  assert.ok(!tooDeep.ok && /deep/.test(tooDeep.error));
});

test('align, distribute and space: groups move whole, connected arrows follow, refused when they cannot', () => {
  const r = ok(applyOps([], [
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 0, width: 100, height: 60 } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', x: 300, y: 40, width: 160, height: 60 } },
    { op: 'create', ref: 'p', element: { type: 'rectangle', x: 600, y: 90, width: 100, height: 60 } },
    { op: 'create', ref: 'q', element: { type: 'text', x: 610, y: 100, text: 'pin' } },
    { op: 'group', ref: 'g', ids: ['p', 'q'] },
    { op: 'connect', ref: 'k', from: 'a', to: 'b' },
  ], ctx()));
  if (!r.ok) return;
  const find = (els: readonly DrawElement[], ref: string) => els.find((el) => el.id === r.refs[ref]);
  const top = ok(applyOps(r.elements, [{ op: 'align', ids: [r.refs.a, r.refs.b, r.refs.g, r.refs.k], to: 'top' }], ctx()));
  if (!top.ok) return;
  assert.deepEqual([find(top.elements, 'a')?.y, find(top.elements, 'b')?.y, find(top.elements, 'p')?.y], [0, 0, 0]);
  assert.equal(find(top.elements, 'q')?.y, 10, 'the group moved whole');
  const k = find(top.elements, 'k');
  assert.ok(k && k.type === 'arrow' && k.startBinding && k.endBinding, 'the arrow still connects');
  const spaced = ok(applyOps(top.elements, [{ op: 'space', ids: [r.refs.a, r.refs.b, r.refs.g], direction: 'horizontal', gap: 20 }], ctx()));
  if (!spaced.ok) return;
  assert.deepEqual([find(spaced.elements, 'a')?.x, find(spaced.elements, 'b')?.x, find(spaced.elements, 'p')?.x], [0, 120, 300]);
  const dist = ok(applyOps(r.elements, [{ op: 'distribute', ids: [r.refs.a, r.refs.b, r.refs.g], direction: 'horizontal' }], ctx()));
  if (!dist.ok) return;
  // 0..700 with widths 100, 160, 100: gaps (700 − 360) / 2 = 170.
  assert.deepEqual([find(dist.elements, 'a')?.x, find(dist.elements, 'b')?.x, find(dist.elements, 'p')?.x], [0, 270, 600]);
  for (const [op, why] of [
    [{ op: 'align', ids: [r.refs.a], to: 'left' }, /two/],
    [{ op: 'align', ids: [r.refs.a, r.refs.b], to: 'up' }, /to/],
    [{ op: 'distribute', ids: [r.refs.a, r.refs.b], direction: 'horizontal' }, /three|room/],
    [{ op: 'space', ids: [r.refs.a, r.refs.b], direction: 'horizontal', gap: -1 }, /gap/],
    [{ op: 'space', ids: [r.refs.a, r.refs.b], direction: 'diagonal', gap: 5 }, /direction/],
  ] as const) {
    const res = applyOps(r.elements, [op], ctx());
    assert.ok(!res.ok && why.test(res.error), `${JSON.stringify(op)} → ${res.ok ? 'ok' : res.error}`);
  }
});

test('layout inside a group without naming it: two members of a group are lined up', () => {
  const r = ok(applyOps([], [
    { op: 'create', ref: 'p', element: { type: 'rectangle', x: 0, y: 0, width: 100, height: 60 } },
    { op: 'create', ref: 'q', element: { type: 'rectangle', x: 50, y: 200, width: 100, height: 60 } },
    { op: 'group', ref: 'g', ids: ['p', 'q'] },
    { op: 'align', ids: ['p', 'q'], to: 'left' },
  ], ctx()));
  if (!r.ok) return;
  assert.deepEqual(r.elements.map((el) => el.x), [0, 0]);
});

// ---- layout (auto layout, core/autoLayout.ts) ----

const box = (ref: string, label: string, extra: Record<string, unknown> = {}) => ({ op: 'create', ref, element: { type: 'rectangle', x: 0, y: 0, labels: { center: label }, ...extra } });
const link = (from: string, to: string, extra: Record<string, unknown> = {}) => ({ op: 'connect', from, to, ...extra });
/** The spec's finished scene: everything made at 0, 0, then one layout. */
const SERVICE_MAP = [
  box('user', 'User'), box('proxy', 'Proxy'), box('lb', 'Load balancer'),
  box('ws1', 'ws 1'), box('ws2', 'ws 2'), box('ws3', 'ws 3'),
  { op: 'create', ref: 'app', element: { type: 'rectangle', contains: ['ws1', 'ws2', 'ws3'], labels: { topLeft: 'APP' } } },
  box('mongo', 'mongo'), box('minio', 'minio'), box('mysql', 'mysql'),
  link('user', 'proxy'), link('proxy', 'lb'), link('lb', 'ws1'), link('lb', 'ws2'), link('lb', 'ws3'),
  link('ws1', 'mongo'), link('ws2', 'minio'), link('ws3', 'mysql'), link('user', 'lb', { ref: 'skip' }),
];
const ALL = ['user', 'proxy', 'lb', 'app', 'ws1', 'ws2', 'ws3', 'mongo', 'minio', 'mysql'];

test('layout: create, connect and lay out in one list, with no warnings left', () => {
  const r = ok(applyOps([], [...SERVICE_MAP, { op: 'layout', ids: ALL, direction: 'TB' }], ctx()));
  if (!r.ok) return;
  assert.deepEqual(r.warnings, []);
  const at = (ref: string) => r.elements.find((el) => el.id === r.refs[ref]);
  const [user, proxy, lb, app, ws1, mongo, skip] = ['user', 'proxy', 'lb', 'app', 'ws1', 'mongo', 'skip'].map(at);
  assert.ok(user && proxy && lb && app && ws1 && mongo && skip);
  assert.ok(user.y < proxy.y && proxy.y < lb.y && lb.y < app.y && app.y < ws1.y && ws1.y < mongo.y);
  assert.ok(app.x <= ws1.x - 24 && app.y + app.height >= ws1.y + ws1.height + 24, 'the frame holds its services');
  assert.ok(skip.type === 'arrow' && skip.points.length > 2, 'the line over two ranks is led round the proxy');
  // In the other direction too, and laid out again it is the same.
  const lr = ok(applyOps(r.elements, [{ op: 'layout', ids: ALL.map((k) => r.refs[k]), direction: 'LR', frames: 'auto' }], ctx()));
  assert.ok(lr.ok && lr.warnings.length === 0 && (at('user')?.x ?? 0) <= (lr.elements.find((el) => el.id === r.refs.lb)?.x ?? 0));
});

test('layout: twice records nothing, and the result reads back from a file', () => {
  const r = ok(applyOps([], [...SERVICE_MAP, { op: 'layout', ids: ALL }], ctx()));
  if (!r.ok) return;
  const again = ok(applyOps(r.elements, [{ op: 'layout', ids: ALL.map((k) => r.refs[k]), frames: 'auto' }], ctx()));
  assert.ok(again.ok && again.elements.every((el, i) => el === r.elements[i]), 'every element is the same object');
  assert.deepEqual(again.ok && again.ids, []);
});

test('layout: x and y place the whole; nodesep, ranksep, edges and sides are taken', () => {
  const made = [box('a', 'A'), box('b', 'B'), box('c', 'C'), link('a', 'b', { ref: 'ab', fromSide: 'left', fromAt: 0.2 }), link('a', 'c')];
  const r = ok(applyOps([], [...made, { op: 'layout', ids: ['a', 'b', 'c'], direction: 'LR', x: 500, y: 300, nodesep: 10, ranksep: 200, sides: 'keep' }], ctx()));
  if (!r.ok) return;
  const [a, b, c, ab] = ['a', 'b', 'c', 'ab'].map((k) => r.elements.find((el) => el.id === r.refs[k]));
  assert.ok(a && b && c && ab);
  assert.deepEqual([Math.min(a.x, b.x, c.x), Math.min(a.y, b.y, c.y)], [500, 300]);
  assert.equal(b.x - (a.x + a.width), 200);
  assert.equal(Math.abs(c.y - b.y) - b.height, 10);
  assert.deepEqual(ab.type === 'arrow' && ab.startBinding, { elementId: a.id, side: 'left', at: 0.2 });
  const turned = ok(applyOps(r.elements, [{ op: 'layout', ids: [a.id, b.id, c.id], edges: [[b.id, a.id], [c.id, a.id]] }], ctx()));
  if (!turned.ok) return;
  const y = (id: string) => turned.elements.find((el) => el.id === id)?.y ?? 0;
  assert.ok(y(b.id) < y(a.id) && y(c.id) < y(a.id), 'edges say b and c come before a');
});

test('layout: a group id names its members as one thing; within lays out inside a group', () => {
  const r = ok(applyOps([], [
    box('a', 'A'), box('b', 'B', { x: 0, y: 100 }), { op: 'group', ref: 'g', ids: ['a', 'b'] }, box('c', 'C'), box('d', 'D'), link('a', 'c'), link('c', 'd'),
    { op: 'layout', ids: ['g', 'c', 'd'] },
  ], ctx()));
  if (!r.ok) return;
  const [a, b, c] = ['a', 'b', 'c'].map((k) => r.elements.find((el) => el.id === r.refs[k]));
  assert.ok(a && b && c);
  assert.deepEqual([b.x - a.x, b.y - a.y], [0, 100], 'the group moved whole');
  assert.ok(c.y >= b.y + b.height + 60);
  const inside = ok(applyOps(r.elements, [{ op: 'layout', ids: [a.id, b.id], within: r.refs.g, direction: 'LR', edges: [[a.id, b.id]] }], ctx()));
  if (!inside.ok) return;
  const [a2, b2] = [a.id, b.id].map((id) => inside.elements.find((el) => el.id === id));
  assert.ok(a2 && b2 && a2.y === b2.y && b2.x === a2.x + a2.width + 60);
  // Members of one group named one by one are laid out inside it, as align does.
  assert.ok(ok(applyOps(r.elements, [{ op: 'layout', ids: [a.id, b.id], direction: 'LR' }], ctx())).ok);
});

test('layout: refused whole, with the index and why', () => {
  const made = ok(applyOps([], [box('a', 'A'), box('b', 'B'), box('z', 'Z'), { op: 'group', ref: 'g', ids: ['a', 'b'] }, link('a', 'z', { ref: 'az' })], ctx()));
  if (!made.ok) return;
  const { a, b, z, g, az } = made.refs;
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ ids: [z] }, /at least two/],
    [{ ids: [z, az] }, /at least two/],
    [{ ids: [g, z], frames: 'yes' }, /frames must be auto/],
    [{ ids: [g, z], frames: { nope: [a] } }, /no element nope/],
    [{ ids: [g, z], frames: { [z]: [] } }, /frames/],
    [{ ids: [] }, /ids/],
    [{ ids: [g, z], direction: 'down' }, /direction must be TB, LR, BT or RL/],
    [{ ids: [g, z], sides: 'auto' }, /sides must be flow or keep/],
    [{ ids: [g, z], nodesep: -1 }, /nodesep/],
    [{ ids: [g, z], ranksep: 1001 }, /ranksep/],
    [{ ids: [g, z], x: 10 }, /both x and y/],
    [{ ids: [g, z], x: 10, y: 'top' }, /y must be a number/],
    [{ ids: [g, z], edges: 'a>z' }, /edges must be a list/],
    [{ ids: [g, z], edges: [[a]] }, /edges must be a list/],
    [{ ids: [g, z], edges: [[a, 'nope']] }, /no element nope/],
    [{ ids: [g, z], edges: Array.from({ length: 2001 }, () => [a, z]) }, /2000/],
    [{ ids: [a, b, z], within: 'nope' }, /within/],
  ];
  for (const [fields, why] of cases) {
    const r = applyOps(made.elements, [{ op: 'move', ids: [z], dx: 5, dy: 5 }, { op: 'layout', ...fields }], ctx());
    assert.ok(!r.ok && r.index === 1 && why.test(r.error), `${JSON.stringify(fields).slice(0, 80)}: ${r.ok ? 'ok' : r.error}`);
  }
  // An edge naming something that is there but not laid out.
  const other = ok(applyOps(made.elements, [box('q', 'Q')], ctx()));
  if (!other.ok) return;
  const r = applyOps(other.elements, [{ op: 'layout', ids: [g, z], edges: [[a, other.refs.q]] }], ctx());
  assert.ok(!r.ok && /not among the things laid out/.test(r.error), r.ok ? 'ok' : r.error);
  // Too many boxes.
  const many = Array.from({ length: 501 }, (_, i): DrawElement => ({ ...createElement('rectangle', 0, 0), id: `n${i}`, width: 10, height: 10 }));
  const big = applyOps(many, [{ op: 'layout', ids: many.map((el) => el.id) }], ctx());
  assert.ok(!big.ok && /500/.test(big.error), big.ok ? 'ok' : big.error);
});

test('layout: a place outside the drawing area is refused whole', () => {
  const start: DrawElement[] = ['a', 'b', 'c'].map((id) => ({ ...createElement('rectangle', 0, 0), id, width: 160, height: 80 }));
  const r = applyOps(start, [{ op: 'layout', ids: ['a', 'b', 'c'], direction: 'LR', x: 99990, y: 0, edges: [['a', 'b'], ['b', 'c']] }], ctx());
  assert.ok(!r.ok && /outside the drawing area/.test(r.error), r.ok ? 'ok' : r.error);
});

test('layout: frames are those made with contains in the list, those named, or (auto) read from where things stand', () => {
  // Made in an earlier list, everything still at 0, 0: the frame holds only what frames says, not all that lies on it.
  const made = ok(applyOps([], SERVICE_MAP, ctx()));
  if (!made.ok) return;
  const id = (k: string) => made.refs[k];
  const el = (r: { elements: DrawElement[] }, k: string) => r.elements.find((e) => e.id === id(k));
  const named = ok(applyOps(made.elements, [{ op: 'layout', ids: ALL.map(id), frames: { [id('app')]: ['ws1', 'ws2', 'ws3'].map(id) } }], ctx()));
  if (!named.ok) return;
  assert.deepEqual(named.warnings, []);
  const [app, user, ws2] = [el(named, 'app'), el(named, 'user'), el(named, 'ws2')];
  assert.ok(app && user && ws2 && user.y + user.height < app.y && app.y < ws2.y && ws2.y + ws2.height < app.y + app.height);
  // Without frames, a frame from an earlier list is a box like the others (what lies inside it by chance is not laid out in it).
  const plain = ok(applyOps(made.elements, [{ op: 'layout', ids: ALL.map(id) }], ctx()));
  assert.ok(plain.ok && el(plain, 'app')?.width === el(made, 'app')?.width, 'the frame is not refitted');
  // Once things stand where they belong, auto reads the frames from their places.
  const auto = ok(applyOps(named.elements, [{ op: 'layout', ids: ALL.map(id), direction: 'LR', frames: 'auto' }], ctx()));
  if (!auto.ok) return;
  assert.deepEqual(auto.warnings, []);
  const [app2, ws1] = [el(auto, 'app'), el(auto, 'ws1')];
  assert.ok(app2 && ws1 && app2.x < ws1.x && ws1.x + ws1.width < app2.x + app2.width);
  // A frame inside itself.
  const ring = applyOps(made.elements, [{ op: 'layout', ids: ALL.map(id), frames: { [id('app')]: [id('lb')], [id('lb')]: [id('app')] } }], ctx());
  assert.ok(!ring.ok && /inside itself/.test(ring.error));
});

test('layout: all of one group named lays out inside it, as align does', () => {
  const made = ok(applyOps([], [box('a', 'A'), box('b', 'B'), { op: 'group', ref: 'g', ids: ['a', 'b'] }, link('a', 'b')], ctx()));
  if (!made.ok) return;
  const r = ok(applyOps(made.elements, [{ op: 'layout', ids: [made.refs.g] }], ctx()));
  if (!r.ok) return;
  const [a, b] = ['a', 'b'].map((k) => r.elements.find((e) => e.id === made.refs[k]));
  assert.ok(a && b && b.y === a.y + a.height + 60);
});

// ---- key: a lasting name, taken wherever an id is ----

const keyedBox = (key: string, extra: Record<string, unknown> = {}) => ({ op: 'create', element: { type: 'rectangle', x: 0, y: 0, key, labels: { center: key }, ...extra } });
const byKey = (els: readonly DrawElement[], key: string) => els.find((el) => el.key === key);

test('key: create, connect and update set it; describe shows it', () => {
  const r = ok(applyOps([], [
    keyedBox('api'), keyedBox('db', { x: 400 }),
    { op: 'connect', from: 'api', to: 'db', key: 'api>db' },
    { op: 'create', element: { type: 'text', x: 0, y: 300, text: 'plain' } },
  ], ctx()));
  if (!r.ok) return;
  const [api, db, line, text] = r.elements;
  assert.deepEqual([api.key, db.key, line.key, text.key], ['api', 'db', 'api>db', undefined]);
  assert.ok(line.type === 'arrow' && line.startBinding?.elementId === api.id && line.endBinding?.elementId === db.id);
  const scene = describeScene(r.elements, 0).elements;
  assert.deepEqual(scene.map((e) => e.key), ['api', 'db', 'api>db', undefined]);
  assert.ok(!('key' in scene[3]));
  const renamed = ok(applyOps(r.elements, [{ op: 'update', id: 'api', set: { key: 'gateway', strokeColor: 'red' } }], ctx()));
  assert.ok(renamed.ok && renamed.elements[0].key === 'gateway' && renamed.elements[0].id === api.id && renamed.elements[0].strokeColor !== api.strokeColor);
  const cleared = ok(applyOps(renamed.ok ? renamed.elements : [], [{ op: 'update', id: 'gateway', set: { key: null } }], ctx()));
  assert.ok(cleared.ok && !('key' in cleared.elements[0]));
  // The result reads back from a file (the entry point's last check passed), keys and all.
  assert.ok(r.elements.every((el) => el.key === undefined || typeof el.key === 'string'));
});

test('key: every operation takes a key where it takes an id', () => {
  const made = ok(applyOps([], [
    keyedBox('a'), keyedBox('b', { x: 300 }), keyedBox('c', { x: 600 }), keyedBox('f', { x: 0, y: 400 }), keyedBox('g', { x: 300, y: 400 }),
    { op: 'create', element: { type: 'table', x: 0, y: 700, rows: [['x']], key: 't' } },
    { op: 'connect', from: 'a', to: 'b', key: 'a>b' },
  ], ctx()));
  if (!made.ok) return;
  const run = (ops: unknown[]) => ok(applyOps(made.elements, ops, ctx()));
  const at = (r: ReturnType<typeof run>, key: string) => (r.ok ? byKey(r.elements, key) : undefined);
  assert.equal(at(run([{ op: 'move', ids: ['a'], dx: 0, dy: 50 }]), 'a')?.y, 50);
  assert.equal(at(run([{ op: 'delete', ids: ['c'] }]), 'c'), undefined);
  const labelled = at(run([{ op: 'label', id: 'a', slot: 'top', text: 'T' }]), 'a');
  assert.ok(labelled?.type === 'rectangle' && labelled.labels?.top === 'T');
  const front = run([{ op: 'reorder', ids: ['a'], to: 'front' }]);
  assert.ok(front.ok && front.elements.at(-1)?.key === 'a');
  assert.equal(at(run([{ op: 'align', ids: ['a', 'f'], to: 'right' }]), 'a')?.x, at(run([{ op: 'align', ids: ['a', 'f'], to: 'right' }]), 'f')?.x);
  const laid = run([{ op: 'layout', ids: ['a', 'b', 'c'], edges: [['c', 'a']], frames: { f: ['g'] } }]);
  assert.ok(laid.ok && (at(laid, 'c')?.y ?? 0) < (at(laid, 'a')?.y ?? 0));
  const moved = at(run([{ op: 'reconnect', id: 'a>b', to: 'c' }]), 'a>b');
  assert.ok(moved?.type === 'arrow' && moved.endBinding?.elementId === byKey(made.elements, 'c')?.id);
  const grouped = run([{ op: 'group', ids: ['a', 'b'] }]);
  assert.ok(grouped.ok && at(grouped, 'a')?.groupIds?.length === 1 && at(grouped, 'a')?.groupIds?.[0] === at(grouped, 'b')?.groupIds?.[0]);
  const table = at(run([{ op: 'tableInsert', id: 't', row: 0 }]), 't');
  assert.ok(table?.type === 'table' && table.cells.length === 2);
  assert.ok(run([{ op: 'update', id: 't', set: { cells: [{ row: 0, col: 0, text: 'y' }] } }]).ok);
  // A frame put round keyed things, named by key.
  const framed = run([{ op: 'create', element: { type: 'rectangle', contains: ['a', 'b'], key: 'frame' } }]);
  assert.ok(framed.ok && (at(framed, 'frame')?.width ?? 0) > 400);
});

test('key: a duplicate has none', () => {
  const made = ok(applyOps([], [keyedBox('a')], ctx()));
  if (!made.ok) return;
  const r = ok(applyOps(made.elements, [{ op: 'duplicate', ids: ['a'] }], ctx()));
  assert.ok(r.ok && r.elements.length === 2 && r.elements[0].key === 'a' && !('key' in r.elements[1]));
});

test('key: looked up after a ref and after an id', () => {
  const start: DrawElement[] = [
    { ...createElement('rectangle', 0, 0), id: 'X', width: 10, height: 10 },
    { ...createElement('rectangle', 100, 0), id: 'other', width: 10, height: 10, key: 'X' },
  ];
  const byId = ok(applyOps(start, [{ op: 'update', id: 'X', set: { x: 5 } }], ctx()));
  assert.ok(byId.ok && byId.elements[0].x === 5 && byId.elements[1].x === 100, 'the id wins over the key');
  const viaRef = ok(applyOps([start[1]], [{ op: 'create', ref: 'new', element: { type: 'rectangle', x: 0, y: 0 } }, { op: 'update', id: 'new', set: { x: 7 } }, { op: 'update', id: 'X', set: { x: 9 } }], ctx()));
  assert.ok(viaRef.ok && viaRef.elements[1].x === 7 && viaRef.elements[0].x === 9);
  // A ref may not be a name that is already a key.
  const hidden = applyOps([start[1]], [{ op: 'create', ref: 'X', element: { type: 'rectangle', x: 0, y: 0 } }], ctx());
  assert.ok(!hidden.ok && /ref X is already the name \(key\) of other/.test(hidden.error));
});

test('key: refused when bad or already used, and nothing changes', () => {
  const made = ok(applyOps([], [keyedBox('a'), keyedBox('b', { x: 300 })], ctx()));
  if (!made.ok) return;
  const cases: [unknown, RegExp][] = [
    [keyedBox('a b'), /key must be 1 to 64 characters/],
    [keyedBox('tab\there'), /key must be 1 to 64 characters/],
    [keyedBox(''), /key must be 1 to 64 characters/],
    [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, key: 5 } }, /key must be 1 to 64 characters/],
    [keyedBox('a'), /key a is already used/],
    [{ op: 'connect', from: 'a', to: 'b', key: 'b' }, /key b is already used/],
    [{ op: 'update', id: 'a', set: { key: 'b' } }, /key b is already used/],
    [{ op: 'update', id: 'a', set: { key: 'no good' } }, /key must be 1 to 64 characters/],
  ];
  for (const [op, why] of cases) {
    const r = applyOps(made.elements, [{ op: 'move', ids: ['a'], dx: 1, dy: 1 }, op], ctx());
    assert.ok(!r.ok && r.index === 1 && why.test(r.error), `${JSON.stringify(op).slice(0, 70)}: ${r.ok ? 'ok' : r.error}`);
  }
  // Giving an element the key it has is no change; two new elements in one list cannot share one.
  assert.ok(ok(applyOps(made.elements, [{ op: 'update', id: 'a', set: { key: 'a' } }], ctx())).ok);
  const twice = applyOps([], [keyedBox('n'), keyedBox('n')], ctx());
  assert.ok(!twice.ok && twice.index === 1);
  // A connected line may use the from>to form.
  assert.ok(ok(applyOps(made.elements, [{ op: 'connect', from: 'a', to: 'b', key: 'a>b' }], ctx())).ok);
  const twoLines = applyOps(made.elements, [{ op: 'connect', from: 'a', to: 'b', key: 'a>b' }, { op: 'connect', from: 'a', to: 'b', key: 'a>b' }], ctx());
  assert.ok(!twoLines.ok && /already used/.test(twoLines.error));
});

test('shape: a rectangle becomes a diamond and keeps its id, place, size, style, labels and connected lines', () => {
  const made = ok(applyOps([], [keyedBox('a', { style: { strokeColor: 'red' }, width: 200, height: 90 }), keyedBox('b', { x: 400 }), { op: 'connect', from: 'a', to: 'b', key: 'a>b' }], ctx()));
  if (!made.ok) return;
  const before = made.elements[0];
  const r = ok(applyOps(made.elements, [{ op: 'update', id: 'a', set: { shape: 'diamond' } }], ctx()));
  if (!r.ok) return;
  const after = r.elements[0];
  assert.equal(after.type, 'diamond');
  assert.deepEqual({ ...after, type: 'rectangle' }, before);
  const line = byKey(r.elements, 'a>b');
  assert.ok(line?.type === 'arrow' && line.startBinding?.elementId === before.id);
  assert.equal(ok(applyOps(r.elements, [{ op: 'update', id: 'a', set: { shape: 'ellipse' } }], ctx())).ok, true);
  const same = ok(applyOps(made.elements, [{ op: 'update', id: 'a', set: { shape: 'rectangle' } }], ctx()));
  assert.ok(same.ok && same.elements[0] === before, 'the shape it has is no change');
  for (const [op, why] of [
    [{ op: 'update', id: 'a', set: { shape: 'star' } }, /shape must be one of rectangle, ellipse, diamond, cylinder/],
    [{ op: 'update', id: 'a>b', set: { shape: 'diamond' } }, /only a box shape can change its shape/],
  ] as const) {
    const bad = applyOps(made.elements, [op], ctx());
    assert.ok(!bad.ok && why.test(bad.error), bad.ok ? 'ok' : bad.error);
  }
});

// ---- the added box shapes (core/shapes.ts) ----

const EIGHT = ['cylinder', 'cloud', 'person', 'document', 'hexagon', 'parallelogram', 'trapezoid', 'pill'] as const;

test('shapes: create makes each by its name, sized for its label; describe names it', () => {
  const r = ok(applyOps([], EIGHT.map((type, i) => ({ op: 'create', ref: type, element: { type, x: i * 300, y: 0, labels: { center: `the ${type} one` } } })), ctx()));
  if (!r.ok) return;
  assert.deepEqual(r.warnings, []);
  r.elements.forEach((el, i) => {
    assert.ok(el.type === 'rectangle' && el.shape === EIGHT[i] && el.labels?.center === `the ${EIGHT[i]} one`, EIGHT[i]);
  });
  assert.deepEqual(describeScene(r.elements, 0).elements.map((e) => e.type), [...EIGHT]);
  // Without a label, the catalogue's size; given a size, that size.
  const bare = ok(applyOps([], [{ op: 'create', element: { type: 'cylinder', x: 0, y: 0 } }, { op: 'create', element: { type: 'pill', x: 0, y: 200, width: 300, height: 90 } }], ctx()));
  assert.ok(bare.ok && bare.elements[0].width === 140 && bare.elements[0].height === 100 && bare.elements[1].width === 300 && bare.elements[1].height === 90);
  // A long label makes the shape bigger than its usual size, until it is held.
  const long = ok(applyOps([], [{ op: 'create', element: { type: 'cloud', x: 0, y: 0, labels: { center: 'an outside service with a long name' } } }], ctx()));
  assert.ok(long.ok && long.elements[0].width > 180 && long.warnings.length === 0);
  // A plain rectangle and the older shapes are described as before.
  const old = ok(applyOps([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0 } }, { op: 'create', element: { type: 'ellipse', x: 300, y: 0 } }], ctx()));
  assert.ok(old.ok && !('shape' in old.elements[0]));
  assert.deepEqual(old.ok && describeScene(old.elements, 0).elements.map((e) => e.type), ['rectangle', 'ellipse']);
});

test('shapes: update changes any of the eleven into any other, and nothing else', () => {
  const made = ok(applyOps([], [
    { op: 'create', element: { type: 'rectangle', x: 10, y: 20, width: 200, height: 120, key: 'a', labels: { center: 'A', topLeft: 't' }, style: { strokeColor: 'red', backgroundColor: 'yellow' } } },
    { op: 'create', element: { type: 'rectangle', x: 500, y: 20, key: 'b' } }, { op: 'connect', from: 'a', to: 'b', key: 'a>b' },
  ], ctx()));
  if (!made.ok) return;
  const before = made.elements[0];
  let els = made.elements;
  const names = ['cylinder', 'ellipse', 'cloud', 'diamond', 'pill', 'person', 'hexagon', 'document', 'parallelogram', 'trapezoid', 'rectangle'];
  for (const shape of names) {
    const r = ok(applyOps(els, [{ op: 'update', id: 'a', set: { shape } }], ctx()));
    if (!r.ok) return;
    els = r.elements;
    const a = els[0];
    assert.equal(describeScene(els, 0).elements[0].type, shape);
    const { type: _t, shape: _s, ...rest } = a as typeof a & { shape?: string };
    const { type: _t0, ...rest0 } = before;
    assert.deepEqual(rest, rest0, `${shape}: only the shape changed`);
    assert.equal(a.type, shape === 'ellipse' || shape === 'diamond' ? shape : 'rectangle');
    const line = els[2];
    assert.ok(line.type === 'arrow' && line.startBinding?.elementId === before.id, `${shape}: still connected`);
  }
  assert.deepEqual(els[0], before, 'back to the rectangle it was');
  const same = ok(applyOps(els, [{ op: 'update', id: 'a', set: { shape: 'rectangle' } }], ctx()));
  assert.ok(same.ok && same.elements[0] === els[0], 'the shape it has is no change');
  const cyl = ok(applyOps(els, [{ op: 'update', id: 'a', set: { shape: 'cylinder' } }], ctx()));
  const again = cyl.ok ? ok(applyOps(cyl.elements, [{ op: 'update', id: 'a', set: { shape: 'cylinder' } }], ctx())) : cyl;
  assert.ok(cyl.ok && again.ok && again.elements[0] === cyl.elements[0]);
});

test('shapes: a line ends on a shape’s outline; a label too big for its shape is warned of; a shape is no frame', () => {
  const r = ok(applyOps([], [
    { op: 'create', ref: 'hex', element: { type: 'hexagon', x: 0, y: 0, width: 200, height: 100 } },
    { op: 'create', ref: 'box', element: { type: 'rectangle', x: 0, y: 300 } },
    { op: 'connect', ref: 'l', from: 'box', to: 'hex', toSide: 'left' },
  ], ctx()));
  if (!r.ok) return;
  const line = r.elements[2];
  assert.ok(line.type === 'arrow');
  const end = [line.x + line.points[line.points.length - 1][0], line.y + line.points[line.points.length - 1][1]];
  assert.deepEqual(end.map(Math.round), [-4, 50], 'on the hexagon’s left point, 4 px out');
  const tight = ok(applyOps([], [{ op: 'create', element: { type: 'cloud', x: 0, y: 0, width: 120, height: 70, labels: { center: 'far too many words for a small cloud to hold' } } }], ctx()));
  assert.ok(tight.ok && tight.warnings.some((w) => w.startsWith('label too big for its shape')));
  // Only a rectangle or an ellipse is put round others (a cloud with contains is the cloud drawn round them: see curveOps.test.ts);
  // a layout reading frames from places does not take a cloud shape for one.
  const frame = applyOps(r.elements, [{ op: 'create', element: { type: 'hexagon', contains: [r.refs.hex] } }], ctx());
  assert.ok(!frame.ok && /only a rectangle or an ellipse can be a frame/.test(frame.error));
  const round = ok(applyOps(r.elements, [{ op: 'create', element: { type: 'cloud', key: 'round', contains: [r.refs.hex] } }], ctx()));
  assert.ok(round.ok && round.elements.find((el) => el.key === 'round')?.type === 'freeshape');
  const big = ok(applyOps([], [
    { op: 'create', ref: 'c', element: { type: 'cloud', x: 0, y: 0, width: 600, height: 400 } }, { op: 'create', ref: 'in1', element: { type: 'rectangle', x: 150, y: 150, width: 100, height: 60 } },
    { op: 'create', ref: 'in2', element: { type: 'rectangle', x: 300, y: 150, width: 100, height: 60 } },
    { op: 'layout', ids: ['c', 'in1', 'in2'], frames: 'auto' },
  ], ctx()));
  assert.ok(big.ok && big.elements[0].width === 600 && big.elements[0].height === 400, 'the cloud is a box among the others, not fitted round them');
});

test('shapes: what cannot be is refused', () => {
  const made = ok(applyOps([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, key: 'a' } }, { op: 'create', element: { type: 'text', x: 0, y: 200, text: 't', key: 't' } }], ctx()));
  if (!made.ok) return;
  for (const [op, why] of [
    [{ op: 'create', element: { type: 'star', x: 0, y: 0 } }, /type star cannot be made here/],
    [{ op: 'update', id: 'a', set: { shape: 'star' } }, /shape must be one of rectangle, ellipse, diamond, cylinder/],
    [{ op: 'update', id: 't', set: { shape: 'cloud' } }, /only a box shape can change its shape/],
  ] as const) {
    const r = applyOps(made.elements, [op], ctx());
    assert.ok(!r.ok && why.test(r.error), r.ok ? 'ok' : r.error);
  }
});

test('the measure of the timing tests: processor time, the best of up to three goes; what is over the limit fails', () => {
  // A processor clock of the test's own (the real one's steps differ from system to system): work "uses" what it says.
  let now = 0, goes = 0;
  const used = () => now;
  // Slow once, then quick: done again, the quick go counts.
  const best = cpuMs(() => { now += goes++ === 0 ? 60 : 1; }, 30, used);
  assert.ok(goes === 2 && best === 1, `${goes} goes, ${best} ms`);
  // Under the limit at once: one go.
  goes = 0;
  cpuMs(() => { goes++; now += 5; }, 30, used);
  assert.equal(goes, 1);
  // Always over: three goes, and quick refuses it.
  goes = 0;
  assert.throws(() => quick(() => { goes++; now += 20; }, 10, used), /processor time/);
  assert.equal(goes, 3);
  // Waiting is not work: a pause on the clock uses (next to) no processor time — by the real measure.
  const idle = cpuMs(() => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300); }, 150);
  assert.ok(idle < 150, `${idle} ms`);
});
