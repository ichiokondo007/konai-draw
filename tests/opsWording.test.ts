// What an LLM ordinarily writes to change a text, a style or a line's points (seen refused in the first
// evaluation round) is taken; what cannot be taken is refused with what to write instead.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyOps } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import type { DrawElement } from '../src/core/types.ts';

let n = 0;
const ctx = (): OpsContext => ({ measure: (t, size) => t.length * size / 2, now: Date.UTC(2026, 11, 19), style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280) });
function run(els: readonly DrawElement[], ops: unknown[]): DrawElement[] {
  const r = applyOps(els, ops, ctx());
  assert.ok(r.ok, r.ok ? '' : `${r.index}: ${r.error}`);
  return r.elements;
}
const refused = (els: readonly DrawElement[], ops: unknown[]): string => {
  const r = applyOps(els, ops, ctx());
  assert.ok(!r.ok, 'refused');
  return r.ok ? '' : r.error;
};
const by = (els: readonly DrawElement[], key: string): DrawElement => {
  const el = els.find((e) => e.key === key);
  assert.ok(el, `no ${key}`);
  return el;
};
const labels = (el: DrawElement): unknown => ('labels' in el ? el.labels : undefined);
const START = [
  { op: 'create', element: { type: 'rectangle', x: 0, y: 0, key: 'a', labels: { center: 'Worker', topLeft: 'v1' } } },
  { op: 'create', element: { type: 'cylinder', x: 400, y: 0, key: 'b', labels: { center: 'Store' } } },
  { op: 'connect', from: 'a', to: 'b', key: 'ab', label: 'push' },
  { op: 'create', element: { type: 'text', x: 0, y: 300, key: 't', text: 'title' } },
  { op: 'create', element: { type: 'note', x: 300, y: 300, key: 'n', text: 'memo' } },
  { op: 'create', element: { type: 'table', x: 0, y: 500, key: 'tb', rows: [['a', 'b']] } },
];

test('update: a shape\'s texts as describe shows them — labels by place, and text or label for the middle', () => {
  const start = run([], START);
  const set = (value: Record<string, unknown>) => labels(by(run(start, [{ op: 'update', id: 'a', set: value }]), 'a'));
  assert.deepEqual(set({ labels: { center: 'Worker（旧）' } }), { center: 'Worker（旧）', topLeft: 'v1' }, 'the places not written stay');
  assert.deepEqual(set({ labels: { center: 'W', bottom: 'x2', topLeft: null } }), { center: 'W', bottom: 'x2' });
  assert.deepEqual(set({ labels: { topLeft: '' } }), { center: 'Worker' });
  assert.deepEqual(set({ text: 'New' }), { center: 'New', topLeft: 'v1' });
  assert.deepEqual(set({ label: 'New' }), { center: 'New', topLeft: 'v1' });
  // With other fields in the same set, and on a shape that is not a plain rectangle.
  const both = by(run(start, [{ op: 'update', id: 'b', set: { labels: { center: 'Orders' }, strokeColor: '#e03131', backgroundColor: '#ffc9c9' } }]), 'b');
  assert.deepEqual([labels(both), both.strokeColor, both.backgroundColor], [{ center: 'Orders' }, '#e03131', '#ffc9c9']);
  // The same as the label operation gives.
  assert.deepEqual(by(run(start, [{ op: 'update', id: 'a', set: { labels: { center: 'X' } } }]), 'a'), by(run(start, [{ op: 'label', id: 'a', slot: 'center', text: 'X' }]), 'a'));
});

test('update: a line\'s label, a text\'s and a note\'s words', () => {
  const start = run([], START);
  const line = by(run(start, [{ op: 'update', id: 'ab', set: { label: 'pull' } }]), 'ab');
  assert.equal('label' in line && line.label, 'pull');
  const again = by(run(start, [{ op: 'update', id: 'ab', set: { text: 'send' } }]), 'ab');
  assert.equal('label' in again && again.label, 'send');
  const text = by(run(start, [{ op: 'update', id: 't', set: { text: 'a longer title' } }]), 't'), was = by(start, 't');
  assert.ok(text.type === 'text' && text.text === 'a longer title' && text.width > was.width, 'its box follows its words');
  const note = by(run(start, [{ op: 'update', id: 'n', set: { text: 'new memo' } }]), 'n');
  assert.ok(note.type === 'note' && note.text === 'new memo');
});

test('update: style: {…} is its fields written in set', () => {
  const start = run([], START);
  const nested = by(run(start, [{ op: 'update', id: 'a', set: { text: 'Worker（旧）', style: { strokeColor: '#e03131', backgroundColor: '#ffc9c9', strokeStyle: 'dashed' } } }]), 'a');
  const flat = by(run(start, [{ op: 'update', id: 'a', set: { text: 'Worker（旧）', strokeColor: '#e03131', backgroundColor: '#ffc9c9', strokeStyle: 'dashed' } }]), 'a');
  assert.deepEqual(nested, flat);
  assert.equal(nested.strokeStyle, 'dashed');
  // A field written beside style goes over the one in it; a word for the line's dashes is taken as create takes it; a style that is neither, or holds what is no field, is refused.
  assert.equal(by(run(start, [{ op: 'update', id: 'a', set: { style: { strokeColor: 'red' }, strokeColor: 'green' } }]), 'a').strokeColor, by(run(start, [{ op: 'update', id: 'a', set: { strokeColor: 'green' } }]), 'a').strokeColor);
  assert.equal(by(run(start, [{ op: 'update', id: 'a', set: { style: 'dashed' } }]), 'a').strokeStyle, 'dashed');
  assert.match(refused(start, [{ op: 'update', id: 'a', set: { style: 7 } }]), /style must be an object/);
  assert.match(refused(start, [{ op: 'update', id: 'a', set: { style: 'wobbly' } }]), /style must be a role of the theme/);
  assert.match(refused(start, [{ op: 'update', id: 'a', set: { style: { nope: 1 } } }]), /style\.nope: not a style field/);
});

test('update: what still cannot be set is refused with what to write', () => {
  const start = run([], START);
  assert.match(refused(start, [{ op: 'update', id: 'a', set: { 'labels.center': 'X' } }]), /labels\.center: not a field of rectangle that can be set \(a shape's text: labels: \{"center": "…"\}\)/);
  assert.match(refused(start, [{ op: 'update', id: 'a', set: { labels: 'X' } }]), /labels must be an object of positions/);
  assert.match(refused(start, [{ op: 'update', id: 'a', set: { labels: { middle: 'X' } } }]), /slot must be one of center, top/);
  assert.match(refused(start, [{ op: 'update', id: 'ab', set: { labels: { center: 'X' } } }]), /labels: not a field of arrow that can be set \(a line's text: label: "…"\)/);
  assert.match(refused(start, [{ op: 'update', id: 'tb', set: { text: 'X' } }]), /text: not a field of table that can be set \(a table's texts: cells: \[\{row, col, text\}\]\)/);
  assert.match(refused(start, [{ op: 'update', id: 't', set: { labels: { center: 'X' } } }]), /labels: not a field of text that can be set \(its words: text: "…"\)/);
  assert.match(refused(start, [{ op: 'update', id: 'a', set: { text: 5 } }]), /text must be/);
  // Nothing changed by a refused list.
  assert.match(refused(start, [{ op: 'update', id: 'a', set: { colour: 'red' } }]), /^colour: not a field of rectangle that can be set$/);
});

test('label: the slot may be left out — the middle of a shape, a line\'s own', () => {
  const start = run([], START);
  assert.deepEqual(labels(by(run(start, [{ op: 'label', id: 'a', text: 'Middle' }]), 'a')), { center: 'Middle', topLeft: 'v1' });
  const line = by(run(start, [{ op: 'label', id: 'ab', text: 'pull' }]), 'ab');
  assert.equal('label' in line && line.label, 'pull');
  assert.match(refused(start, [{ op: 'label', id: 'a', slot: 'middle', text: 'X' }]), /slot must be one of/);
  assert.match(refused(start, [{ op: 'label', id: 't', text: 'X' }]), /text has no center text/);
});

test('style as one word: solid, dashed or dotted, wherever a style is read; another word is refused with an example', () => {
  const made = run([], [
    { op: 'create', element: { type: 'rectangle', x: 0, y: 0, key: 'a', style: 'dashed' } }, { op: 'create', element: { type: 'rectangle', x: 400, y: 0, key: 'b' } },
    { op: 'connect', from: 'a', to: 'b', key: 'ab', style: 'dotted' },
    { op: 'diagram', layout: 'keep', nodes: [{ key: 'c', style: 'dotted' }, { key: 'd' }], edges: [{ from: 'c', to: 'd', style: 'dashed' }, { from: 'd', to: 'c', key: 'back', style: 'solid' }], groups: [{ key: 'g', members: ['c', 'd'], style: 'dotted' }] },
  ]);
  assert.deepEqual(['a', 'ab', 'c', 'c>d', 'back', 'g'].map((k) => by(made, k).strokeStyle), ['dashed', 'dotted', 'dotted', 'dashed', 'solid', 'dotted']);
  // The same as the object says.
  const word = run([], [{ op: 'create', element: { type: 'ellipse', x: 0, y: 0, key: 'e', style: 'dashed' } }]), object = run([], [{ op: 'create', element: { type: 'ellipse', x: 0, y: 0, key: 'e', style: { strokeStyle: 'dashed' } } }]);
  assert.equal(by(word, 'e').strokeStyle, by(object, 'e').strokeStyle);
  // A later diagram changes an edge's style by the word too.
  assert.equal(by(run(made, [{ op: 'diagram', layout: 'keep', edges: [{ from: 'c', to: 'd', style: 'dotted' }] }]), 'c>d').strokeStyle, 'dotted');
  for (const bad of ['red', 'bold', '']) assert.match(refused([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, style: bad } }]), /style must be an object such as \{"strokeStyle": "dashed", "strokeColor": "red"\}, one of the words solid, dashed, dotted, or a role of the theme/);
  assert.match(refused([], [{ op: 'diagram', nodes: [{ key: 'a' }, { key: 'b' }], edges: [{ from: 'a', to: 'b', style: 'thick' }] }]), /^edges\[0\]: style must be an object such as/);
  assert.match(refused([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, style: 5 } }]), /style must be an object such as/);
});

test('update: a line\'s or arrow\'s points anew — its ends let go, the rest of it stays', () => {
  const start = run([], START);
  const moved = by(run(start, [{ op: 'update', id: 'ab', set: { points: [[100, 200], [250, 200], [250, 260]] } }]), 'ab'), was = by(start, 'ab');
  assert.ok(moved.type === 'arrow' && was.type === 'arrow');
  assert.deepEqual([moved.x, moved.y, moved.points], [100, 200, [[0, 0], [150, 0], [150, 60]]]);
  assert.deepEqual([moved.startBinding, moved.endBinding, moved.route], [null, null, 'straight']);
  assert.deepEqual([moved.id, moved.label, moved.strokeColor, moved.endArrowhead, moved.key], [was.id, 'push', was.strokeColor, was.endArrowhead, 'ab']);
  // A loose arrow: the same as one created with those points.
  const loose = run([], [{ op: 'create', element: { type: 'arrow', x: 0, y: 0, key: 'w', points: [[0, 0], [50, 0]] } }]);
  const set = by(run(loose, [{ op: 'update', id: 'w', set: { points: [[10, 20], [110, 20]] } }]), 'w');
  const fresh = by(run([], [{ op: 'create', element: { type: 'arrow', x: 0, y: 0, key: 'w', points: [[10, 20], [110, 20]] } }]), 'w');
  assert.deepEqual([set.x, set.y, 'points' in set && set.points], [fresh.x, fresh.y, 'points' in fresh && fresh.points]);
  // The shapes it was tied to no longer carry it: moving one leaves the line where its points put it.
  const after = run(run(start, [{ op: 'update', id: 'ab', set: { points: [[100, 200], [300, 200]] } }]), [{ op: 'move', ids: ['a'], dx: 500, dy: 500 }]);
  assert.deepEqual([by(after, 'ab').x, by(after, 'ab').y], [100, 200]);
  // An end put on a shape is tied to it there, as when a person lets it go there (here: the note's left edge).
  const onNote = by(run(start, [{ op: 'update', id: 'ab', set: { points: [[100, 200], [300, 400]] } }]), 'ab');
  assert.ok(onNote.type === 'arrow' && onNote.startBinding === null && onNote.endBinding?.elementId === by(start, 'n').id && onNote.endBinding.side === 'left');
  assert.match(refused(start, [{ op: 'update', id: 'ab', set: { points: [[0, 0]] } }]), /points must be 2 to 100 points/);
  assert.match(refused(start, [{ op: 'update', id: 'ab', set: { points: [[0, 0], [1, 'x']] } }]), /points\[1\]/);
  assert.match(refused(start, [{ op: 'update', id: 'a', set: { points: [[0, 0], [1, 1]] } }]), /points: not a field of rectangle that can be set/);
});

test('the refusal of an unknown operation names every operation there is', () => {
  const said = refused([], [{ op: 'setLabel', id: 'x' }]);
  const source = readFileSync(new URL('../src/core/ops.ts', import.meta.url), 'utf8');
  const body = source.slice(source.indexOf('const runOp = '));
  const cases = [...body.matchAll(/^ {8}case '([A-Za-z]+)':/gm)].map((m) => m[1]);
  assert.ok(cases.length >= 19 && cases.includes('mermaid') && cases.includes('create'), cases.join());
  for (const name of cases) assert.ok(new RegExp(`\\b${name}\\b`).test(said), `${name} is not in: ${said}`);
  assert.match(said, /not setLabel$/);
});
