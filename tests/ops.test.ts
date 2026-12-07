import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, describeScene, MAX_OPS } from '../src/core/ops.ts';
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
    [{ op: 'create', element: { type: 'image', x: 0, y: 0, width: 1, height: 1 } }, /type/],
    [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, width: -5, height: 10 } }, /width/],
    [{ op: 'create', element: { type: 'rectangle', x: Infinity, y: 0, width: 5, height: 10 } }, /x/],
    [{ op: 'update', id: 'a', set: { strokeColor: 'red' } }, /strokeColor/],
    [{ op: 'update', id: 'a', set: { fontFamily: 'konai-font' } }, /fontFamily/],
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
  assert.deepEqual(s.elements[0], { id: r.refs.a, type: 'rectangle', x: 0, y: 0, width: 100, height: 60, strokeColor: DEFAULT_STYLE.strokeColor, backgroundColor: DEFAULT_STYLE.backgroundColor, labels: { center: 'API' } });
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
