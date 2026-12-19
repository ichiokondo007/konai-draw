// Themes through the operations: named on a diagram or by the theme operation, laid on what is made after, kept with the drawing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { BUILTIN_THEMES, allThemes, readTheme } from '../src/core/theme.ts';
import type { Theme } from '../src/core/theme.ts';
import type { DrawElement } from '../src/core/types.ts';

let n = 0;
const ctx = (theme?: string | null, themes: Theme[] = allThemes()): OpsContext => ({ measure: (t, size) => t.length * size / 2, now: Date.UTC(2026, 11, 20), style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280), themes, ...(theme === undefined ? {} : { theme }) });
const run = (els: readonly DrawElement[], ops: unknown[], c: OpsContext = ctx()) => { const r = applyOps(els, ops, c); if (!r.ok) throw new Error(`${r.index}: ${r.error}`); return r; };
const refused = (els: readonly DrawElement[], ops: unknown[], c: OpsContext = ctx()): string => { const r = applyOps(els, ops, c); assert.equal(r.ok, false, 'expected a refusal'); return r.ok ? '' : r.error; };
const DIAGRAM = { op: 'diagram', nodes: [{ key: 'web', label: 'Web' }, { key: 'api', label: 'API' }, { key: 'db', label: 'DB', shape: 'cylinder' }], edges: [{ from: 'web', to: 'api', label: 'HTTP' }, { from: 'api', to: 'db' }], groups: [{ key: 'app', label: 'APP', members: ['web', 'api'] }] };
const key = (els: readonly DrawElement[], k: string): DrawElement => { const el = els.find((e) => e.key === k); assert.ok(el, k); return el; };

test('with no theme, or standard, a drawing is as it was before themes', () => {
  const plain = run([], [DIAGRAM], { ...ctx(), themes: undefined });
  n = 0;
  const before = JSON.stringify(run([], [DIAGRAM], { ...ctx(), themes: undefined }).elements.map(({ id: _i, seed: _s, ...rest }) => rest));
  n = 0;
  const standard = run([], [{ ...DIAGRAM, theme: 'standard' }]);
  assert.equal(JSON.stringify(standard.elements.map(({ id: _i, seed: _s, ...rest }) => rest)), before);
  assert.equal(plain.theme, undefined);
  assert.equal(standard.theme, 'standard');
});

test('a diagram with a theme: boxes, frames, lines and their texts take their roles\' styles; the theme is told back', () => {
  const r = run([], [{ ...DIAGRAM, theme: '仕様書向け' }]);
  assert.equal(r.theme, 'spec');
  const web = key(r.elements, 'web'), app = key(r.elements, 'app'), edge = key(r.elements, 'web>api'), db = key(r.elements, 'db');
  assert.ok(web.backgroundColor === '#f5f5f5' && web.strokeWidth === 1 && web.roughness === 0 && web.type === 'rectangle' && web.labelFont === 'klee-one');
  assert.ok(db.backgroundColor === '#f5f5f5');
  assert.ok(app.strokeColor === '#9ca3af' && app.strokeStyle === 'dashed' && app.backgroundColor === 'transparent');
  assert.ok(edge.type === 'arrow' && edge.strokeColor === '#4b5563' && edge.route === 'elbow' && edge.arrowheadSize === 'small' && edge.labelFont === 'klee-one');
  // What is written goes over the theme.
  const own = run([], [{ ...DIAGRAM, theme: 'spec', nodes: [{ key: 'web', label: 'Web', style: { backgroundColor: 'red.2' } }, { key: 'api', label: 'API' }, { key: 'db' }], edges: [{ from: 'web', to: 'api', route: 'straight' }] }]);
  assert.equal(key(own.elements, 'web').backgroundColor, '#feb8c0');
  const e = key(own.elements, 'web>api');
  assert.ok(e.type === 'arrow' && e.route === 'straight');
});

test('the theme operation: for what is made after it; kept by the caller, it goes on in the next call', () => {
  const r = run([], [
    { op: 'create', element: { type: 'rectangle', key: 'before', x: 0, y: 0 } },
    { op: 'theme', name: 'mono' },
    { op: 'create', element: { type: 'rectangle', key: 'after', x: 300, y: 0 } },
    { op: 'create', element: { type: 'text', key: 't', x: 0, y: 200, text: 'title' } },
    { op: 'create', element: { type: 'note', key: 'n', x: 0, y: 300, text: 'memo' } },
    { op: 'connect', key: 'k', from: 'before', to: 'after' },
  ]);
  assert.equal(r.theme, 'mono');
  assert.equal(key(r.elements, 'before').backgroundColor, 'transparent');
  assert.ok(key(r.elements, 'after').backgroundColor === '#ffffff' && key(r.elements, 'after').strokeColor === '#1c212d');
  assert.equal(key(r.elements, 'n').backgroundColor, '#e5e7eb');
  // The next call, told the drawing's theme by the caller.
  const next = run(r.elements, [{ op: 'create', element: { type: 'rectangle', key: 'later', x: 600, y: 0 } }], ctx('mono'));
  assert.equal(key(next.elements, 'later').backgroundColor, '#ffffff');
  assert.equal(next.theme, undefined, 'nothing new to keep');
});

test('a role as a style: accent, and the other roles by name', () => {
  const r = run([], [
    { op: 'theme', name: 'spec' },
    { op: 'create', element: { type: 'rectangle', key: 'hot', x: 0, y: 0, style: 'accent' } },
    { op: 'create', element: { type: 'rectangle', key: 'both', x: 300, y: 0, style: { role: 'accent', strokeStyle: 'dashed' } } },
  ]);
  assert.ok(key(r.elements, 'hot').strokeColor === '#cb103d' && key(r.elements, 'hot').backgroundColor === '#fddce0');
  assert.ok(key(r.elements, 'both').strokeColor === '#cb103d' && key(r.elements, 'both').strokeStyle === 'dashed');
  // With no theme, or one that says nothing of stress (standard), a stressed thing is still stressed: a thick red line. The other roles say nothing.
  const plain = run([], [{ op: 'create', element: { type: 'rectangle', key: 'hot', x: 0, y: 0, style: 'accent' } }, { op: 'create', element: { type: 'rectangle', key: 'calm', x: 300, y: 0, style: 'box' } }]);
  assert.deepEqual([key(plain.elements, 'hot').strokeColor, key(plain.elements, 'hot').strokeWidth, key(plain.elements, 'hot').backgroundColor], ['#cb103d', 4, 'transparent']);
  assert.equal(key(plain.elements, 'calm').strokeColor, DEFAULT_STYLE.strokeColor);
  assert.match(refused([], [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, style: { role: 'loud' } } }]), /role must be one of box, frame, line, text, note, accent/);
});

test('stress is asked for in the words a person uses, and on a thing that is there', () => {
  const made = run([], [{ ...DIAGRAM, theme: 'spec' }]);
  // update: set.style as a word, set.role, style.role — the element takes the stress of its drawing's theme.
  for (const set of [{ style: 'accent' }, { style: 'emphasis' }, { role: 'accent' }, { style: { role: 'highlight' } }, { style: '強調' }]) {
    const r = run(made.elements, [{ op: 'update', id: 'db', set }], ctx('spec'));
    assert.deepEqual([key(r.elements, 'db').strokeColor, key(r.elements, 'db').backgroundColor], ['#cb103d', '#fddce0'], JSON.stringify(set));
  }
  // A line stressed: only what a line has.
  const line = run(made.elements, [{ op: 'update', id: 'web>api', set: { style: 'accent' } }], ctx('spec'));
  assert.equal(key(line.elements, 'web>api').strokeColor, '#cb103d');
  // A diagram that names a known node with a style word changes it in place.
  const again = run(made.elements, [{ op: 'diagram', layout: 'keep', nodes: [{ key: 'api', style: 'emphasize' }] }], ctx('spec'));
  assert.equal(key(again.elements, 'api').backgroundColor, '#fddce0');
  // A style that is no style says how stress is written.
  assert.match(refused(made.elements, [{ op: 'update', id: 'db', set: { style: { emphasis: true } } }], ctx('spec')), /to stress a thing write style: "accent"/);
  assert.match(refused(made.elements, [{ op: 'update', id: 'db', set: { style: 'loud' } }], ctx('spec')), /accent/);
});

test('a text made with the words of a label; a line made with a centre label', () => {
  const r = run([], [
    { op: 'create', element: { type: 'text', key: 't', x: 0, y: 0, labels: { center: '共通線' } } },
    { op: 'create', element: { type: 'text', key: 'u', x: 0, y: 100, label: '題' } },
    { op: 'create', element: { type: 'note', key: 'n', x: 0, y: 200, labels: { center: 'メモ' } } },
    { op: 'create', element: { type: 'arrow', key: 'a', points: [[0, 400], [300, 400]], labels: { center: '開く' } } },
  ]);
  const t = key(r.elements, 't'), u = key(r.elements, 'u'), nn = key(r.elements, 'n'), a = key(r.elements, 'a');
  assert.ok(t.type === 'text' && t.text === '共通線' && u.type === 'text' && u.text === '題' && nn.type === 'note' && nn.text === 'メモ');
  assert.ok(a.type === 'arrow' && a.label === '開く');
  // A text with no words at all is still refused, and so is a label a line has no place for.
  assert.match(refused([], [{ op: 'create', element: { type: 'text', x: 0, y: 0 } }]), /text must be/);
  assert.match(refused([], [{ op: 'create', element: { type: 'arrow', points: [[0, 0], [9, 9]], labels: { top: 'x' } } }]), /top/);
});

test('restyle: the theme laid on what is already there, one operation', () => {
  const made = run([], [DIAGRAM]);
  const r = run(made.elements, [{ op: 'theme', name: 'pop', restyle: true }]);
  assert.equal(r.theme, 'pop');
  assert.ok(key(r.elements, 'web').backgroundColor === '#b3e3fc' && key(r.elements, 'app').backgroundColor === '#e8e1fd' && key(r.elements, 'web>api').strokeColor === '#19396c');
  assert.deepEqual(r.elements.map((el) => el.id), made.elements.map((el) => el.id));
  // The same on a diagram that is given again: the theme and restyle together.
  const again = run(made.elements, [{ op: 'diagram', theme: 'mono', restyle: true, layout: 'keep', nodes: [{ key: 'cache', label: 'Cache' }] }]);
  assert.ok(key(again.elements, 'web').backgroundColor === '#ffffff' && key(again.elements, 'cache').backgroundColor === '#ffffff');
});

test('a theme that is not there is refused with the names of those that are; a user\'s own theme is used like any', () => {
  assert.match(refused([], [{ op: 'theme', name: 'neon' }]), /no theme neon.*standard \(標準\), mono \(モノクロ\), spec \(仕様書向け\), pop \(ポップ\)/);
  assert.match(refused([], [{ ...DIAGRAM, theme: 7 }]), /theme/);
  const team = readTheme({ id: 'team', name: 'チームの青', roles: { box: { backgroundColor: '#d6edfc', fillStyle: 'solid' } } });
  assert.ok(team);
  const r = run([], [{ ...DIAGRAM, theme: 'チームの青' }], ctx(undefined, allThemes([team])));
  assert.equal(r.theme, 'team');
  assert.equal(key(r.elements, 'web').backgroundColor, '#d6edfc');
  // The drawing's theme is gone from the settings: drawn as standard, and no error.
  const gone = run([], [DIAGRAM], ctx('team', [...BUILTIN_THEMES]));
  assert.equal(key(gone.elements, 'web').backgroundColor, 'transparent');
});
