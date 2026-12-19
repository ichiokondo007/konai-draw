// Pencil fills and a fill's density (and direction): the lines a fill is made of, the file, the operations, the
// preset, themes, what the warnings make of them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fillCoverage, fillLayers, readFillAngle, readFillDensity } from '../src/core/look.ts';
import { createElement, newElement, DEFAULT_STYLE } from '../src/core/elements.ts';
import { parse, serialize } from '../src/core/scene.ts';
import { applyOps, describeScene } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { paletteStyle } from '../src/core/palette.ts';
import { BUILTIN_THEMES, allThemes, readTheme, themeNamed } from '../src/core/theme.ts';
import type { DrawElement, ElementStyle } from '../src/core/types.ts';

const ctx = (more: Partial<OpsContext> = {}): OpsContext => ({ measure: (t, size) => t.length * size / 2, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', ...more });
const run = (els: readonly DrawElement[], ops: unknown[], c: OpsContext = ctx()) => { const r = applyOps(els, ops, c); if (!r.ok) throw new Error(`${r.index}: ${r.error}`); return r; };
const refused = (els: readonly DrawElement[], ops: unknown[]): string => { const r = applyOps(els, ops, ctx()); assert.equal(r.ok, false); return r.ok ? '' : r.error; };
const key = (els: readonly DrawElement[], k: string): DrawElement => { const el = els.find((e) => e.key === k); assert.ok(el, k); return el; };
const look = (more: Partial<ElementStyle>) => ({ ...DEFAULT_STYLE, ...more, width: 160, height: 80 });

test('a hatched fill with nothing more written is made of the lines it always was', () => {
  assert.deepEqual(fillLayers(look({ fillStyle: 'hachure', strokeWidth: 2 })), [{ fillStyle: 'hachure', fillWeight: 1, hachureGap: 8, alpha: 1, seedShift: 0 }]);
  assert.deepEqual(fillLayers(look({ fillStyle: 'cross-hatch', strokeWidth: 4 })), [{ fillStyle: 'cross-hatch', fillWeight: 2, hachureGap: 16, alpha: 1, seedShift: 0 }]);
  assert.deepEqual(fillLayers(look({ fillStyle: 'hachure', strokeWidth: 0.5 }))[0].fillWeight, 0.5);
  assert.deepEqual(fillLayers(look({ fillStyle: 'solid' })), []);
});

test('a density written sets how close the lines lie, whatever the line; 2 is the look there was', () => {
  const gap = (d: number) => fillLayers(look({ fillStyle: 'hachure', strokeWidth: 2, fillDensity: d as 1 }))[0].hachureGap;
  assert.deepEqual([1, 2, 3, 4, 5].map(gap), [16, 8, 5.2, 3.6, 2.4]);
  assert.equal(fillLayers(look({ fillStyle: 'hachure', strokeWidth: 2, fillDensity: 2 }))[0].fillWeight, 1);
  // The direction, where one is written.
  // A direction is the way the lines run: 0 level, 90 upright, 45 rising to the right (the library counts from upright).
  assert.deepEqual([45, -45, 0, 90].map((a) => fillLayers(look({ fillStyle: 'hachure', fillAngle: a }))[0].hachureAngle), [-45, 45, 90, 0]);
  assert.equal('hachureAngle' in fillLayers(look({ fillStyle: 'hachure' }))[0], false);
});

test('a pencil fill: two see-through layers of thin close lines, as thick whatever the outline; a big area is drawn with a thicker lead', () => {
  const thin = fillLayers(look({ fillStyle: 'pencil', strokeWidth: 1 })), thick = fillLayers(look({ fillStyle: 'pencil', strokeWidth: 4 }));
  assert.equal(thin.length, 2);
  assert.deepEqual(thin, thick);
  assert.deepEqual(thin.map((l) => [l.fillStyle, l.fillWeight, l.hachureGap, l.hachureAngle, l.single]), [['hachure', 1.4, 2.6, -41, true], ['hachure', 1.4, 2.6, -33, true]]);
  assert.ok(thin.every((l) => l.alpha > 0.4 && l.alpha < 1 && (l.roughness ?? 0) > 1) && thin[0].seedShift !== thin[1].seedShift);
  const gaps = [1, 2, 3, 4, 5].map((d) => fillLayers(look({ fillStyle: 'pencil', fillDensity: d as 1 }))[0].hachureGap);
  assert.deepEqual(gaps, [5, 3.6, 2.6, 1.9, 1.4]);
  assert.deepEqual(fillLayers(look({ fillStyle: 'pencil', fillAngle: 0 })).map((l) => l.hachureAngle), [90, -82]);
  // No more than 600 lines a layer: a big area has its lines further apart and thicker, by the same share.
  const big = fillLayers({ ...look({ fillStyle: 'pencil', fillDensity: 5 }), width: 2000, height: 1500 })[0];
  assert.ok(Math.hypot(2000, 1500) / big.hachureGap <= 600.5 && Math.abs(big.fillWeight / big.hachureGap - 1) < 1e-9, JSON.stringify(big));
});

test('how much of the paper a fill covers: all of it when solid, a share when hatched, more when denser', () => {
  assert.equal(fillCoverage(look({ fillStyle: 'solid' })), 1);
  assert.equal(fillCoverage(look({ fillStyle: 'hachure', strokeWidth: 2 })), 0.125);
  assert.ok(fillCoverage(look({ fillStyle: 'cross-hatch', strokeWidth: 2 })) > 0.2 && fillCoverage(look({ fillStyle: 'cross-hatch', strokeWidth: 2 })) < 0.25);
  const pencil = [1, 3, 5].map((d) => fillCoverage(look({ fillStyle: 'pencil', fillDensity: d as 1 })));
  assert.ok(pencil[0] < pencil[1] && pencil[1] < pencil[2] && pencil[1] > 0.4 && pencil[2] < 1, JSON.stringify(pencil));
});

test('density and direction are read from a file; an older file has neither; an unknown fill is solid', () => {
  assert.deepEqual([readFillDensity(1), readFillDensity(5), readFillDensity(3.2), readFillDensity(0), readFillDensity(6), readFillDensity('3')], [1, 5, undefined, undefined, undefined, undefined]);
  assert.deepEqual([readFillAngle(45), readFillAngle(-90), readFillAngle(90), readFillAngle(91), readFillAngle(12.4), readFillAngle(null)], [45, -90, 90, undefined, 12, undefined]);
  const a = { ...createElement('rectangle', 0, 0), width: 100, height: 60, backgroundColor: '#78c5ed', fillStyle: 'pencil' as const, fillDensity: 4 as const, fillAngle: 45 };
  const old = { ...createElement('rectangle', 0, 100), width: 100, height: 60, backgroundColor: '#78c5ed', fillStyle: 'hachure' as const };
  const line = { ...createElement('arrow', 0, 200), points: [[0, 0], [50, 0]] as [number, number][], fillDensity: 4, fillAngle: 45 };
  // What a file may hold that the types do not allow: an unknown fill, a density out of range, fill fields on a line.
  const odd = [line, { ...old, id: 'x', fillStyle: 'sparkles', fillDensity: 9 }] as unknown as DrawElement[];
  const r = parse(serialize([a, old, ...odd], {}));
  assert.ok(r.ok);
  assert.deepEqual(r.elements.map((e) => [e.fillStyle, e.fillDensity, e.fillAngle]), [['pencil', 4, 45], ['hachure', undefined, undefined], ['solid', undefined, undefined], ['solid', undefined, undefined]]);
  assert.equal('fillDensity' in r.elements[1], false);
  assert.equal('fillDensity' in newElement('arrow', 0, 0, { fillDensity: 4, fillAngle: 30 }, Math.random), false);
  assert.equal(newElement('ellipse', 0, 0, { fillDensity: 4, fillAngle: 30 }, Math.random).fillAngle, 30);
});

test('operations: fillStyle pencil, fillDensity, fillAngle; describe says a fill that is not solid', () => {
  const r = run([], [
    { op: 'create', element: { type: 'rectangle', key: 'a', x: 0, y: 0, style: { backgroundColor: 'skyBlue', fillStyle: 'pencil' } } },
    { op: 'create', element: { type: 'ellipse', key: 'b', x: 300, y: 0, style: { backgroundColor: 'green', fillStyle: 'hachure', fillDensity: 4, fillAngle: 45 } } },
    { op: 'create', element: { type: 'rectangle', key: 'c', x: 600, y: 0, style: { backgroundColor: 'red' } } },
    { op: 'diagram', nodes: [{ key: 'n', label: 'N', style: { backgroundColor: 'yellow', fillStyle: 'pencil', fillDensity: 5 } }] },
  ]);
  assert.deepEqual(['a', 'b', 'c', 'n'].map((k) => { const e = key(r.elements, k); return [e.fillStyle, e.fillDensity, e.fillAngle]; }), [['pencil', undefined, undefined], ['hachure', 4, 45], ['solid', undefined, undefined], ['pencil', 5, undefined]]);
  const scene = describeScene(r.elements, 0).elements;
  const said = (k: string) => { const e = scene.find((x) => x.key === k); return [e?.fillStyle, e?.fillDensity, e?.fillAngle]; };
  assert.deepEqual([said('a'), said('b'), said('c')], [['pencil', undefined, undefined], ['hachure', 4, 45], [undefined, undefined, undefined]]);
  const u = run(r.elements, [{ op: 'update', id: 'c', set: { fillStyle: 'pencil', fillDensity: 2 } }, { op: 'update', id: 'b', set: { fillDensity: null, fillAngle: null } }]);
  assert.deepEqual([key(u.elements, 'c').fillStyle, key(u.elements, 'c').fillDensity], ['pencil', 2]);
  assert.equal('fillDensity' in key(u.elements, 'b') || 'fillAngle' in key(u.elements, 'b'), false);
  assert.match(refused([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, style: { fillDensity: 9 } } }]), /fillDensity must be a whole number from 1 \(light\) to 5 \(dense\)/);
  assert.match(refused([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, style: { fillStyle: 'crayon' } } }]), /fillStyle.*pencil/);
  assert.match(refused([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, style: { fillAngle: 200 } } }]), /fillAngle must be a number of degrees from -90 to 90/);
  assert.match(refused(r.elements, [{ op: 'update', id: 'c', set: { fillDensity: 0 } }]), /fillDensity must be/);
});

test('the preset pencil: no line, a pencil fill in the colour — an area to mark something with', () => {
  assert.deepEqual(paletteStyle('pencil', 'yellow', 3, true), { backgroundColor: '#fbb005', strokeColor: 'transparent', fillStyle: 'pencil', fillDensity: 3 });
  assert.deepEqual(paletteStyle('pencil', 'yellow', 3, false), { strokeColor: '#b77908' });
  const r = run([], [
    { op: 'diagram', nodes: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }], edges: [{ from: 'a', to: 'b' }] },
    { op: 'create', element: { type: 'rectangle', key: 'mark', contains: ['a', 'b'], style: { preset: 'pencil', color: 'yellow' } } },
    { op: 'create', element: { type: 'arrow', key: 'line', points: [[0, 500], [200, 500]], style: { preset: 'pencil', color: 'red' } } },
  ]);
  const mark = key(r.elements, 'mark');
  assert.deepEqual([mark.strokeColor, mark.backgroundColor, mark.fillStyle, mark.fillDensity], ['transparent', '#fde8a6', 'pencil', 3]);
  assert.ok(r.elements.indexOf(mark) < r.elements.indexOf(key(r.elements, 'a')), 'behind what it marks');
  assert.equal(key(r.elements, 'line').strokeColor, '#cb103d');
  assert.deepEqual(r.warnings, []);
});

test('a filled shape with no line that lies behind another is not an overlap; in front of it, or with a line, it is', () => {
  const boxes = [{ op: 'create', element: { type: 'rectangle', key: 'a', x: 0, y: 0, width: 200, height: 100, labels: { center: 'A' } } }, { op: 'create', element: { type: 'rectangle', key: 'b', x: 300, y: 0, width: 200, height: 100, labels: { center: 'B' } } }];
  const area = (style: object, more: object = {}) => ({ op: 'create', element: { type: 'rectangle', key: 'mark', x: 100, y: -30, width: 300, height: 160, style, ...more } });
  // Half over both boxes, made first: behind them.
  const behind = run([], [area({ preset: 'pencil', color: 'yellow' }), ...boxes]);
  assert.deepEqual(behind.warnings, []);
  // Made after them it lies in front: said, with what to do.
  const front = run([], [...boxes, area({ preset: 'pencil', color: 'yellow' })]);
  assert.equal(front.warnings.filter((w) => w.startsWith('overlap:')).length, 2);
  assert.match(front.warnings[0], /reorder.*back/);
  const sent = run(front.elements, [{ op: 'reorder', ids: ['mark'], to: 'back' }]);
  assert.deepEqual(sent.warnings, []);
  // With a line of its own it is a shape like any other.
  const lined = run([], [area({ backgroundColor: 'yellow', fillStyle: 'pencil' }), ...boxes]);
  assert.equal(lined.warnings.filter((w) => w.startsWith('overlap:')).length, 2);
});

test('a text on a pencil or hatched fill is read against the fill mixed with the paper by how much it covers', () => {
  const on = (style: object) => run([], [{ op: 'create', element: { type: 'rectangle', key: 'a', x: 0, y: 0, labels: { center: 'label' }, style: { strokeColor: '#4b5563', ...style } } }]).hints;
  // A dark fill: solid hides the text; a light pencil fill of it does not; a dense one does.
  assert.equal(on({ backgroundColor: '#1c212d', fillStyle: 'solid' }).filter((h) => h.startsWith('hard to read')).length, 1);
  assert.equal(on({ backgroundColor: '#1c212d', fillStyle: 'pencil', fillDensity: 1 }).filter((h) => h.startsWith('hard to read')).length, 0);
  assert.equal(on({ backgroundColor: '#1c212d', fillStyle: 'pencil', fillDensity: 5 }).filter((h) => h.startsWith('hard to read')).length, 1);
  assert.equal(on({ backgroundColor: '#78c5ed', fillStyle: 'pencil' }).filter((h) => h.startsWith('hard to read')).length, 0);
});

test('themes carry a fill and its density; the built-in 色鉛筆 draws boxes in pencil on cream paper', () => {
  const t = readTheme({ id: 'x', name: 'X', roles: { box: { backgroundColor: '#78c5ed', fillStyle: 'pencil', fillDensity: 4, fillAngle: 45 }, line: { fillDensity: 3 }, note: { fillStyle: 'pencil', fillDensity: 9 } } });
  assert.deepEqual([t?.roles.box, t?.roles.line, t?.roles.note], [{ backgroundColor: '#78c5ed', fillStyle: 'pencil', fillDensity: 4, fillAngle: 45 }, undefined, { fillStyle: 'pencil' }]);
  assert.deepEqual(BUILTIN_THEMES.map((b) => b.id), ['standard', 'mono', 'spec', 'pop', 'pencil']);
  const pencil = themeNamed(allThemes(), '色鉛筆');
  assert.ok(pencil && pencil.background === '#fbf6e9' && pencil.roles.box?.fillStyle === 'pencil');
  const r = run([], [{ op: 'diagram', theme: '色鉛筆', nodes: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B', style: 'accent' }], edges: [{ from: 'a', to: 'b' }], groups: [{ key: 'g', label: 'G', members: ['a', 'b'] }] }]);
  const a = key(r.elements, 'a'), b = key(r.elements, 'b'), g = key(r.elements, 'g');
  assert.deepEqual([a.fillStyle, a.cornerRadius, b.fillStyle, g.backgroundColor, g.cornerRadius, r.theme], ['pencil', 16, 'pencil', 'transparent', 24, 'pencil']);
  assert.notEqual(a.backgroundColor, b.backgroundColor);
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(r.hints, []);
});

test('other words for a fill, a line and a corner are taken: fill, stroke, roundness', () => {
  const r = run([], [
    { op: 'create', element: { type: 'rectangle', key: 'a', x: 0, y: 0, style: { fill: '#ffd9c2', stroke: '#d9a58a', roundness: 40 } } },
    { op: 'create', element: { type: 'rectangle', key: 'b', x: 300, y: 0, style: { radius: 8 } } },
  ]);
  const a = key(r.elements, 'a');
  assert.deepEqual([a.backgroundColor, a.strokeColor, a.cornerRadius, key(r.elements, 'b').cornerRadius], ['#ffd9c2', '#d9a58a', 40, 8]);
  const u = run(r.elements, [{ op: 'update', id: 'b', set: { roundness: 20, fill: 'yellow', stroke: 'red' } }]);
  const b = key(u.elements, 'b');
  assert.deepEqual([b.cornerRadius, b.backgroundColor, b.strokeColor], [20, '#fde8a6', '#cb103d']);
  // The word and the field together is one thing said twice: refused.
  assert.match(refused([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, style: { fill: 'red', backgroundColor: 'blue' } } }]), /fill and backgroundColor/);
});

test('a filled shape made over what it holds hides it: said, with how to send it behind; see-through or behind, it is fine', () => {
  const boxes = [{ op: 'create', element: { type: 'rectangle', key: 'a', x: 0, y: 0, width: 200, height: 100, labels: { center: 'A' } } }, { op: 'create', element: { type: 'rectangle', key: 'b', x: 300, y: 0, width: 200, height: 100, labels: { center: 'B' } } }];
  const area = (style: object) => ({ op: 'create', element: { type: 'rectangle', key: 'hl', x: -40, y: -40, width: 600, height: 180, style } });
  const over = run([], [...boxes, area({ backgroundColor: '#fff3b0', strokeColor: '#e0b400' })]);
  assert.equal(over.warnings.length, 1);
  assert.match(over.warnings[0], /^covered: .*"reorder","ids":\["hl"\],"to":"back"/);
  assert.deepEqual(run(over.elements, [{ op: 'reorder', ids: ['hl'], to: 'back' }]).warnings, []);
  // Made first (behind), see-through, or with no fill: nothing to say.
  assert.deepEqual(run([], [area({ backgroundColor: '#fff3b0' }), ...boxes]).warnings, []);
  assert.deepEqual(run([], [...boxes, area({ backgroundColor: '#fff3b0', opacity: 40 })]).warnings, []);
  assert.deepEqual(run([], [...boxes, area({})]).warnings, []);
  // A frame made with contains goes behind by itself.
  assert.deepEqual(run([], [...boxes, { op: 'create', element: { type: 'rectangle', key: 'f', contains: ['a', 'b'], style: { backgroundColor: '#fff3b0' } } }]).warnings, []);
});
