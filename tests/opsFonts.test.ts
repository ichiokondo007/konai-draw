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
  assert.equal(refused([], [{ op: 'create', element: { type: 'text', x: 0, y: 0, text: 'x', fontFamily: 'brush' } }]), `fontFamily: no font brush: ${THERE_ARE}`);
  assert.equal(refused([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, labels: { center: 'x' }, labelFont: 'brush' } }]), `labelFont: no font brush: ${THERE_ARE}`);
  assert.equal(refused([], [{ op: 'create', element: { type: 'table', x: 0, y: 0, rows: [['a']], labelFont: 'brush' } }]), `labelFont: no font brush: ${THERE_ARE}`);
});
