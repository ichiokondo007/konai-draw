// Fonts through the operations: a font is found by its id, by the name the app shows for it (筆ペン) or by its
// family (Zen Kurenaido); what is not a font is refused with the fonts there are; the font of a shape's texts
// may be written fontFamily (or font), a text's labelFont.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { fontNamed, fontsSaid } from '../src/core/fonts.ts';
import type { DrawElement } from '../src/core/types.ts';

let n = 0;
const ctx = (theme?: string | null): OpsContext => ({ measure: (t, size) => t.length * size / 2, now: Date.UTC(2026, 11, 21), style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280), theme });
const run = (els: readonly DrawElement[], ops: unknown[], c: OpsContext = ctx()): DrawElement[] => { const r = applyOps(els, ops, c); if (!r.ok) throw new Error(`${r.index}: ${r.error}`); return r.elements; };
const refused = (els: readonly DrawElement[], ops: unknown[]): string => { const r = applyOps(els, ops, ctx()); assert.equal(r.ok, false, 'expected a refusal'); return r.ok ? '' : r.error; };
const key = (els: readonly DrawElement[], k: string): DrawElement => { const el = els.find((e) => e.key === k); assert.ok(el, k); return el; };
const sizeOf = (el: DrawElement): number | undefined => ('labelSize' in el ? el.labelSize : undefined);
const fontOf = (el: DrawElement): string | undefined => (el.type === 'text' || el.type === 'note' ? el.fontFamily : 'labelFont' in el ? el.labelFont : undefined);
const THERE_ARE = 'there are konai-font, klee-one (ペン字), yusei-magic (マーカー), yomogi (ペン), zen-kurenaido (筆ペン)';

test('a font is known by its id, by the name the app shows, and by its family — however it is spaced or cased', () => {
  assert.equal(fontNamed('zen-kurenaido'), 'zen-kurenaido');
  assert.equal(fontNamed('筆ペン'), 'zen-kurenaido');
  assert.equal(fontNamed('Zen Kurenaido'), 'zen-kurenaido');
  assert.equal(fontNamed('zen_kurenaido'), 'zen-kurenaido');
  assert.equal(fontNamed(' ZenKurenaido '), 'zen-kurenaido');
  assert.equal(fontNamed('ペン'), 'yomogi');
  assert.equal(fontNamed('ペン字'), 'klee-one');
  assert.equal(fontNamed('Klee One'), 'klee-one');
  assert.equal(fontNamed('マーカー'), 'yusei-magic');
  assert.equal(fontNamed('Yusei Magic'), 'yusei-magic');
  assert.equal(fontNamed('konai-font'), 'konai-font');
  assert.equal(fontNamed('Excalifont'), 'konai-font');
  for (const none of ['毛筆', 'Arial', '', 7, null, undefined, 'sans-serif']) assert.equal(fontNamed(none), null, String(none));
  assert.equal(`there are ${fontsSaid()}`, THERE_ARE);
});

test('a text or a note is made and changed in a font named as the app names it', () => {
  const els = run([], [{ op: 'create', element: { type: 'text', key: 't', x: 0, y: 0, text: '題名', fontFamily: '筆ペン' } }, { op: 'create', element: { type: 'note', key: 'n', x: 0, y: 100, text: 'メモ', fontFamily: 'Yusei Magic' } }]);
  assert.deepEqual([fontOf(key(els, 't')), fontOf(key(els, 'n'))], ['zen-kurenaido', 'yusei-magic']);
  const next = run(els, [{ op: 'update', id: 't', set: { fontFamily: 'ペン字' } }, { op: 'update', id: 'n', set: { labelFont: 'ペン' } }]);
  assert.deepEqual([fontOf(key(next, 't')), fontOf(key(next, 'n'))], ['klee-one', 'yomogi'], 'a text\'s font written as labelFont is its fontFamily');
});

test('a shape\'s, a line\'s and a table\'s texts take a font by name — written labelFont, fontFamily or font', () => {
  const els = run([], [
    { op: 'create', element: { type: 'rectangle', key: 'a', x: 0, y: 0, labels: { center: 'Web フォーム' }, labelFont: '筆ペン' } },
    { op: 'create', element: { type: 'rectangle', key: 'b', x: 300, y: 0, labels: { center: 'Validation API' }, fontFamily: 'Zen Kurenaido' } },
    { op: 'create', element: { type: 'cylinder', key: 'c', x: 600, y: 0, labels: { center: 'Order DB' }, font: 'zen-kurenaido' } },
    { op: 'connect', key: 'l', from: 'a', to: 'b', label: '送る', labelFont: 'マーカー' },
    { op: 'create', element: { type: 'table', key: 'tb', x: 0, y: 300, rows: [['a', 'b'], ['c', 'd']], labelFont: 'ペン字' } },
  ]);
  assert.deepEqual(['a', 'b', 'c', 'l', 'tb'].map((k) => fontOf(key(els, k))), ['zen-kurenaido', 'zen-kurenaido', 'zen-kurenaido', 'yusei-magic', 'klee-one']);
  const next = run(els, [{ op: 'update', id: 'a', set: { fontFamily: 'ペン' } }, { op: 'update', id: 'l', set: { font: 'ペン字' } }, { op: 'update', id: 'tb', set: { fontFamily: '筆ペン' } }]);
  assert.deepEqual(['a', 'l', 'tb'].map((k) => fontOf(key(next, k))), ['yomogi', 'klee-one', 'zen-kurenaido']);
});

test('a font named on a new shape stands against the theme\'s font, however it was written', () => {
  // 仕様書向け draws its texts in Klee One.
  const els = run([], [{ op: 'create', element: { type: 'rectangle', key: 'a', x: 0, y: 0, labels: { center: 'A' }, fontFamily: '筆ペン' } }, { op: 'create', element: { type: 'rectangle', key: 'b', x: 300, y: 0, labels: { center: 'B' } } }], ctx('spec'));
  assert.deepEqual([fontOf(key(els, 'a')), fontOf(key(els, 'b'))], ['zen-kurenaido', 'klee-one']);
});

test('what is no font is refused with the fonts there are', () => {
  const els = run([], [{ op: 'create', element: { type: 'text', key: 't', x: 0, y: 0, text: '題名' } }, { op: 'create', element: { type: 'rectangle', key: 'a', x: 0, y: 100, labels: { center: 'A' } } }]);
  assert.equal(refused(els, [{ op: 'update', id: 't', set: { fontFamily: '毛筆' } }]), `fontFamily: no font 毛筆: ${THERE_ARE}`);
  assert.equal(refused(els, [{ op: 'update', id: 'a', set: { labelFont: 'Arial' } }]), `labelFont: no font Arial: ${THERE_ARE}`);
  assert.equal(refused(els, [{ op: 'update', id: 'a', set: { fontFamily: 12 } }]), `fontFamily: no font 12: ${THERE_ARE}`);
  assert.equal(refused([], [{ op: 'create', element: { type: 'text', x: 0, y: 0, text: 'x', fontFamily: 'gothic' } }]), `fontFamily: no font gothic: ${THERE_ARE}`);
  assert.equal(refused([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, labels: { center: 'x' }, labelFont: 'gothic' } }]), `labelFont: no font gothic: ${THERE_ARE}`);
  assert.equal(refused([], [{ op: 'create', element: { type: 'table', x: 0, y: 0, rows: [['a']], labelFont: 'gothic' } }]), `labelFont: no font gothic: ${THERE_ARE}`);
});

// ---- leftovers (2026-12-22): a text's size by either word ----
test('fontSize on a shape, a line or a table is the size of its texts (labelSize); labelSize on a text or note is its fontSize', () => {
  const r = run([], [
    { op: 'create', element: { type: 'rectangle', key: 'box', x: 0, y: 0, labels: { center: 'API' }, fontSize: 28 } },
    { op: 'create', element: { type: 'text', key: 'title', x: 0, y: 200, text: 'Title', labelSize: 32 } },
    { op: 'create', element: { type: 'note', key: 'memo', x: 300, y: 200, text: 'memo', labelSize: 18 } },
    { op: 'create', element: { type: 'rectangle', key: 'b2', x: 400, y: 0 } },
    { op: 'connect', key: 'wire', from: 'box', to: 'b2', label: 'calls', fontSize: 12 },
    { op: 'create', element: { type: 'table', key: 'tbl', x: 0, y: 400, rows: [['a', 'b']], fontSize: 20 } },
  ]);
  const of = (k: string) => r.find((el) => el.key === k) as unknown as Record<string, unknown>;
  assert.deepEqual([of('box').labelSize, of('title').fontSize, of('memo').fontSize, of('wire').labelSize, of('tbl').labelSize], [28, 32, 18, 12, 20]);
  // update: the same; the element's own word wins when both are written.
  const u = run(r, [
    { op: 'update', id: 'box', set: { fontSize: 14 } },
    { op: 'update', id: 'title', set: { labelSize: 40 } },
    { op: 'update', id: 'wire', set: { fontSize: 10, labelSize: 16 } },
    { op: 'update', id: 'tbl', set: { style: { fontSize: 12 } } },
  ]);
  const now = (k: string) => u.find((el) => el.key === k) as unknown as Record<string, unknown>;
  assert.deepEqual([now('box').labelSize, now('title').fontSize, now('wire').labelSize, now('tbl').labelSize], [14, 40, 16, 12]);
  // In a diagram: on a node, or in its style.
  const d = run([], [{ op: 'diagram', nodes: [{ key: 'n1', label: 'One', fontSize: 30 }, { key: 'n2', label: 'Two', style: { fontSize: 26 } }], edges: [{ from: 'n1', to: 'n2', label: 'x', fontSize: 11 }] }]);
  const node = (k: string) => d.find((el) => el.key === k) as unknown as Record<string, unknown>;
  assert.deepEqual([node('n1').labelSize, node('n2').labelSize, node('n1>n2').labelSize], [30, 26, 11]);
});

test('leftovers: a font is also known by the English of the name the app shows (筆ペン: brush pen, マーカー: marker, ペン: pen, ペン字: penmanship)', () => {
  assert.equal(fontNamed('brushpen'), 'zen-kurenaido');
  assert.equal(fontNamed('Brush Pen'), 'zen-kurenaido');
  assert.equal(fontNamed('brush'), 'zen-kurenaido');
  assert.equal(fontNamed('marker'), 'yusei-magic');
  assert.equal(fontNamed('pen'), 'yomogi');
  assert.equal(fontNamed('penmanship'), 'klee-one');
  assert.equal(fontNamed('pencil'), null);
});

test('leftovers: update names its element by id; key or target is taken for it when id is not written', () => {
  const els = run([], [{ op: 'create', element: { type: 'rectangle', key: 'db', x: 0, y: 0, labels: { center: 'DB' } } }]);
  assert.equal(sizeOf(key(run(els, [{ op: 'update', target: 'db', set: { labelSize: 14 } }]), 'db')), 14);
  assert.equal(sizeOf(key(run(els, [{ op: 'update', key: 'db', set: { labelSize: 15 } }]), 'db')), 15);
  assert.equal(sizeOf(key(run(els, [{ op: 'update', id: 'db', set: { labelSize: 16 } }]), 'db')), 16);
  assert.match(refused(els, [{ op: 'update', set: { labelSize: 16 } }]), /id must be an id/);
  assert.match(refused(els, [{ op: 'update', target: 'nobody', set: { labelSize: 16 } }]), /nobody/);
});

test('leftovers: a diagram\'s node or edge says its font beside its fields or in its style — font, fontFamily or labelFont; a later diagram changes it', () => {
  const d = run([], [{ op: 'diagram', nodes: [{ key: 'n1', label: 'One', style: { font: '筆ペン' } }, { key: 'n2', label: 'Two', fontFamily: 'klee-one' }, { key: 'n3', label: 'Three' }],
    edges: [{ from: 'n1', to: 'n2', label: 'x', style: { labelFont: 'yomogi', strokeStyle: 'dashed' } }] }]);
  assert.equal(fontOf(key(d, 'n1')), 'zen-kurenaido');
  assert.equal(fontOf(key(d, 'n2')), 'klee-one');
  assert.equal(fontOf(key(d, 'n1>n2')), 'yomogi');
  assert.equal(key(d, 'n1>n2').strokeStyle, 'dashed');
  const again = run(d, [{ op: 'diagram', layout: 'keep', nodes: [{ key: 'n3', font: 'marker' }] }]);
  assert.equal(fontOf(key(again, 'n3')), 'yusei-magic');
  assert.match(refused([], [{ op: 'diagram', nodes: [{ key: 'a', label: 'A', style: { font: 'gothic' } }] }]), /no font gothic/);
});

test('leftovers: an update that writes its fields beside op (no set) is taken as if they were in set', () => {
  const els = run([], [{ op: 'create', element: { type: 'rectangle', key: 'db', x: 0, y: 0, labels: { center: 'DB' } } }]);
  const out = key(run(els, [{ op: 'update', key: 'db', labels: { center: 'PostgreSQL' }, labelSize: 14 }]), 'db');
  assert.equal('labels' in out ? out.labels?.center : '', 'PostgreSQL');
  assert.equal(sizeOf(out), 14);
  assert.match(refused(els, [{ op: 'update', id: 'db' }]), /set must be an object/);
  assert.match(refused(els, [{ op: 'update', id: 'db', set: 3 }]), /set must be an object/);
});
