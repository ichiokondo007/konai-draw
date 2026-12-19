// The corner's radius: what an element's corners are drawn with, the file, the operations, themes, ports.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CORNER_LIMITS, cornerRadiusOf, cornerPatch, readCornerRadius } from '../src/core/look.ts';
import { createElement, newElement, DEFAULT_STYLE } from '../src/core/elements.ts';
import { parse, serialize } from '../src/core/scene.ts';
import { applyOps, describeScene } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { sidePoint } from '../src/core/bindings.ts';
import { allThemes, readTheme } from '../src/core/theme.ts';
import type { DrawElement } from '../src/core/types.ts';

const ctx = (more: Partial<OpsContext> = {}): OpsContext => ({ measure: (t, size) => t.length * size / 2, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', ...more });
const run = (els: readonly DrawElement[], ops: unknown[], c: OpsContext = ctx()) => { const r = applyOps(els, ops, c); if (!r.ok) throw new Error(`${r.index}: ${r.error}`); return r; };
const refused = (els: readonly DrawElement[], ops: unknown[]): string => { const r = applyOps(els, ops, ctx()); assert.equal(r.ok, false); return r.ok ? '' : r.error; };
const key = (els: readonly DrawElement[], k: string): DrawElement => { const el = els.find((e) => e.key === k); assert.ok(el, k); return el; };
const box = (type: 'rectangle' | 'note' | 'table', width: number, height: number, rounded = true, cornerRadius?: number) => ({ type, width, height, rounded, ...(cornerRadius === undefined ? {} : { cornerRadius }) });

test('with no radius written the corners are as they always were', () => {
  assert.equal(cornerRadiusOf(box('rectangle', 160, 80)), 20);
  assert.equal(cornerRadiusOf(box('rectangle', 400, 300)), 32);
  assert.equal(cornerRadiusOf(box('note', 200, 200)), 10);
  assert.equal(cornerRadiusOf(box('note', 30, 200)), 6);
  assert.equal(cornerRadiusOf(box('table', 300, 100)), 12);
  assert.equal(cornerRadiusOf(box('rectangle', 160, 80, false)), 0);
});

test('a radius written is the radius, up to half the shorter side; notes and tables up to their most', () => {
  assert.equal(cornerRadiusOf(box('rectangle', 160, 80, true, 16)), 16);
  assert.equal(cornerRadiusOf(box('rectangle', 400, 300, true, 64)), 64);
  assert.equal(cornerRadiusOf(box('rectangle', 160, 80, true, 64)), 40);
  assert.equal(cornerRadiusOf(box('note', 200, 200, true, 64)), CORNER_LIMITS.note);
  assert.equal(cornerRadiusOf(box('table', 300, 100, true, 64)), CORNER_LIMITS.table);
  // Not round: no radius, whatever is written.
  assert.equal(cornerRadiusOf(box('rectangle', 160, 80, false, 16)), 0);
});

test('a radius is read as a number from just over 0 to 200, by halves; anything else is none', () => {
  assert.deepEqual([readCornerRadius(16), readCornerRadius(16.26), readCornerRadius(200), readCornerRadius(0.5)], [16, 16.5, 200, 0.5]);
  for (const bad of [0, -3, 201, '16', null, undefined, NaN, Infinity]) assert.equal(readCornerRadius(bad), undefined);
  // What a slider or an operation sets: 0 is a sharp corner; a number is round with that radius; none is round as it always was.
  assert.deepEqual(cornerPatch(0), { rounded: false, cornerRadius: undefined });
  assert.deepEqual(cornerPatch(24), { rounded: true, cornerRadius: 24 });
  assert.deepEqual(cornerPatch(undefined), { rounded: true, cornerRadius: undefined });
});

test('the file keeps the radius of a round thing; an older file has none and reads as before', () => {
  const rect = { ...createElement('rectangle', 0, 0), width: 100, height: 60, cornerRadius: 24 };
  const sharp = { ...createElement('rectangle', 0, 100), width: 100, height: 60, rounded: false, cornerRadius: 24 };
  const round = { ...createElement('ellipse', 0, 200), width: 100, height: 60, cornerRadius: 24 };
  const old = { ...createElement('rectangle', 0, 300), width: 100, height: 60 };
  const bad = { ...createElement('rectangle', 0, 400), width: 100, height: 60, cornerRadius: 999 };
  const r = parse(serialize([rect, sharp, round, old, bad], {}));
  assert.ok(r.ok);
  assert.deepEqual(r.elements.map((e) => e.cornerRadius), [24, undefined, undefined, undefined, undefined]);
  assert.equal('cornerRadius' in r.elements[3], false);
  assert.equal(r.elements[4].rounded, true);
});

test('a new element carries a radius only when it has corners to round', () => {
  assert.equal(newElement('rectangle', 0, 0, { cornerRadius: 12 }, Math.random).cornerRadius, 12);
  assert.equal('cornerRadius' in newElement('ellipse', 0, 0, { cornerRadius: 12 }, Math.random), false);
  assert.equal('cornerRadius' in newElement('arrow', 0, 0, { cornerRadius: 12 }, Math.random), false);
  assert.equal('cornerRadius' in newElement('rectangle', 0, 0, { rounded: false, cornerRadius: 12 }, Math.random), false);
});

test('operations: cornerRadius in a style, a number for rounded, 0 for sharp; describe says it', () => {
  const r = run([], [
    { op: 'create', element: { type: 'rectangle', key: 'a', x: 0, y: 0, style: { cornerRadius: 16 } } },
    { op: 'create', element: { type: 'rectangle', key: 'b', x: 300, y: 0, style: { rounded: 8 } } },
    { op: 'create', element: { type: 'rectangle', key: 'c', x: 600, y: 0, style: { cornerRadius: 0 } } },
    { op: 'create', element: { type: 'rectangle', key: 'd', x: 900, y: 0 } },
    { op: 'create', element: { type: 'ellipse', key: 'e', x: 1200, y: 0, style: { cornerRadius: 16 } } },
    { op: 'create', element: { type: 'note', key: 'n', x: 0, y: 300, text: 'memo', style: { cornerRadius: 20 } } },
    { op: 'diagram', nodes: [{ key: 'n1', label: 'One', style: { cornerRadius: 4 } }], groups: [{ key: 'g', members: ['n1'], style: { cornerRadius: 30 } }] },
  ]);
  const of = (k: string) => { const el = key(r.elements, k); return [el.rounded, el.cornerRadius]; };
  assert.deepEqual([of('a'), of('b'), of('c'), of('d'), of('n'), of('n1'), of('g')], [[true, 16], [true, 8], [false, undefined], [true, undefined], [true, 20], [true, 4], [true, 30]]);
  assert.equal('cornerRadius' in key(r.elements, 'e'), false);
  const scene = describeScene(r.elements, 0).elements;
  assert.equal(scene.find((e) => e.key === 'a')?.cornerRadius, 16);
  assert.equal('cornerRadius' in (scene.find((e) => e.key === 'd') ?? {}), false);
  // update: a number, sharp, and round as it always was.
  const u = run(r.elements, [{ op: 'update', id: 'a', set: { cornerRadius: 40 } }, { op: 'update', id: 'b', set: { rounded: false } }, { op: 'update', id: 'c', set: { style: { cornerRadius: 12 } } }, { op: 'update', id: 'n1', set: { rounded: true } }]);
  const after = (k: string) => { const el = key(u.elements, k); return [el.rounded, el.cornerRadius]; };
  assert.deepEqual([after('a'), after('b'), after('c'), after('n1')], [[true, 40], [false, undefined], [true, 12], [true, undefined]]);
  assert.match(refused([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, style: { cornerRadius: 500 } } }]), /cornerRadius must be a number from 0 to 200/);
  assert.match(refused([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, style: { cornerRadius: 'big' } } }]), /cornerRadius must be a number from 0 to 200/);
  assert.match(refused(r.elements, [{ op: 'update', id: 'e', set: { cornerRadius: 8 } }]), /cornerRadius: not a field of ellipse/);
});

test('a theme\'s roles carry a radius: boxes and frames made in it are rounded so', () => {
  const theme = readTheme({ id: 'soft', name: 'やわらか', roles: { box: { cornerRadius: 24 }, frame: { cornerRadius: 40 }, line: { cornerRadius: 9 }, accent: { cornerRadius: 0 } } });
  assert.ok(theme);
  assert.deepEqual([theme.roles.box, theme.roles.frame, theme.roles.line, theme.roles.accent], [{ cornerRadius: 24 }, { cornerRadius: 40 }, undefined, { rounded: false }]);
  const r = run([], [{ op: 'diagram', theme: 'soft', nodes: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B', style: 'accent' }, { key: 'c', label: 'C', style: { cornerRadius: 2 } }], edges: [{ from: 'a', to: 'b' }], groups: [{ key: 'g', members: ['a', 'b'] }] }], ctx({ themes: [...allThemes(), theme] }));
  assert.deepEqual(['a', 'b', 'c', 'g'].map((k) => [key(r.elements, k).rounded, key(r.elements, k).cornerRadius]), [[true, 24], [false, undefined], [true, 2], [true, 40]]);
  assert.equal('cornerRadius' in key(r.elements, 'a>b'), false);
  // Laid on what is there.
  const plain = run([], [{ op: 'diagram', nodes: [{ key: 'a', label: 'A' }] }]);
  const laid = run(plain.elements, [{ op: 'theme', name: 'soft', restyle: true }], ctx({ themes: [...allThemes(), theme] }));
  assert.equal(key(laid.elements, 'a').cornerRadius, 24);
});

test('a place on a side with a radius written stays on the straight part of the side', () => {
  const el = { ...createElement('rectangle', 0, 0), width: 200, height: 100, cornerRadius: 40 };
  assert.deepEqual(sidePoint(el, 'top', 0, 0), [40, 0]);
  assert.deepEqual(sidePoint(el, 'top', 1, 0), [160, 0]);
  assert.deepEqual(sidePoint(el, 'top', 0.5, 0), [100, 0]);
  assert.deepEqual(sidePoint(el, 'left', 0, 0), [0, 40]);
  // With none written, places are where they always were.
  assert.deepEqual(sidePoint({ ...createElement('rectangle', 0, 0), width: 200, height: 100 }, 'top', 0, 0), [0, 0]);
});
