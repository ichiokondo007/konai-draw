// The look of a Mermaid diagram changed: a style picked (the panel, an agent's update), a style copied, a theme laid on it.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { applyStyleTo, pickStyle } from '../src/core/clipboard.ts';
import { DEFAULT_STYLE, createElement } from '../src/core/elements.ts';
import { loadMermaid, renderMermaid } from '../src/core/mermaidEngine.ts';
import { mermaidWrites, newMermaid, shownMermaid } from '../src/core/mermaidLook.ts';
import { mermaidParts } from '../src/core/mermaidParts.ts';
import { applyOps, describeScene } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { DEFAULT_APP_STATE, parse, serialize } from '../src/core/scene.ts';
import { BUILTIN_THEMES } from '../src/core/theme.ts';
import { createUndrawnMermaid } from '../src/core/mermaidElement.ts';
import type { DrawElement, MermaidElement } from '../src/core/types.ts';
import { tableMeasure } from '../src/mcp/measure.ts';

before(async () => { await loadMermaid(); });
const ctx = (over: Partial<OpsContext> = {}): OpsContext => ({ measure: tableMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', ...over });
const run = (els: readonly DrawElement[], ops: unknown[], over: Partial<OpsContext> = {}) => { const r = applyOps(els, ops, ctx(over)); assert.ok(r.ok, r.ok ? '' : r.error); return r; };
const FLOW = 'flowchart LR\n subgraph G\n a --> b\n end';
const place = (over: Partial<OpsContext> = {}): MermaidElement => { const el = run([], [{ op: 'mermaid', key: 'plan', text: FLOW }], over).elements[0]; assert.ok(el.type === 'mermaid'); return el; };
const themeOf = (id: string) => { const t = BUILTIN_THEMES.find((x) => x.id === id); assert.ok(t); return t; };
const reread = (el: DrawElement): DrawElement => { const r = parse(serialize([el], DEFAULT_APP_STATE)); assert.ok(r.ok); return r.elements[0]; };

test('placed, it has the look of the drawing\'s theme: of its roles what a diagram shows', () => {
  assert.equal(place().look, undefined);
  assert.equal(place({ theme: 'standard' }).look, undefined);
  const { look, roughness } = place({ theme: 'pop' }), { roles } = themeOf('pop');
  assert.equal(roughness, 2);
  assert.deepEqual(look?.box, roles.box);
  assert.deepEqual(look?.frame, roles.frame);
  assert.deepEqual(look?.line, roles.line);
  assert.deepEqual([look?.text, look?.note], [roles.text, roles.note]);
  // Its corners and how lines run are not a diagram's to take; its font is.
  assert.deepEqual(place({ theme: 'spec' }).look?.line, { strokeColor: '#4b5563', strokeWidth: 1 });
  assert.equal(place({ theme: 'spec' }).labelFont, 'klee-one');
  assert.equal(place({ theme: 'pencil' }).look?.box?.cornerRadius, undefined);
  // On a paper its lines are not seen on: lines that are.
  assert.deepEqual([place({ theme: 'mono', background: '#101010' }).look?.line?.strokeColor, place({ theme: 'mono', background: '#101010' }).look?.box?.strokeColor], ['#ffffff', '#1c212d']);
});

test('a style picked goes before the theme\'s, in the roles it is for', () => {
  const el = place({ theme: 'pop' }), roles = themeOf('pop').roles;
  const red = applyStyleTo(el, { strokeColor: '#e03131' });
  assert.equal(red.strokeColor, '#e03131');
  for (const role of ['box', 'frame', 'line', 'text', 'note'] as const) assert.equal(red.look?.[role]?.strokeColor, undefined, role);
  assert.equal(red.look?.box?.backgroundColor, roles.box?.backgroundColor);
  const wide = applyStyleTo(el, { strokeWidth: 4 });
  assert.deepEqual([wide.strokeWidth, wide.look?.box?.strokeWidth, wide.look?.line?.strokeWidth], [4, undefined, undefined]);
  // The fill's colour is the boxes', its way the frames' too.
  const pink = applyStyleTo(el, { backgroundColor: '#ffc9c9' });
  assert.deepEqual([pink.backgroundColor, pink.look?.box?.backgroundColor, pink.look?.frame?.backgroundColor, pink.look?.note?.backgroundColor], ['#ffc9c9', undefined, roles.frame?.backgroundColor, roles.note?.backgroundColor]);
  const hatched = applyStyleTo(el, { fillStyle: 'hachure', fillDensity: 5, fillAngle: 0 });
  assert.deepEqual([hatched.fillStyle, hatched.fillDensity, hatched.fillAngle, hatched.look?.box?.fillStyle, hatched.look?.frame?.fillStyle], ['hachure', 5, 0, undefined, undefined]);
  // What the element had already, under the theme's: picked all the same.
  const same = applyStyleTo(el, { strokeColor: el.strokeColor });
  assert.notEqual(same, el);
  assert.equal(shownMermaid(same).strokeColor, el.strokeColor);
  assert.equal(applyStyleTo(same, { strokeColor: el.strokeColor }), same);
  // Not a diagram's: no line colour, the kind of line, corners.
  assert.equal(applyStyleTo(el, { strokeColor: 'transparent' }), el);
  assert.equal(applyStyleTo(el, { strokeStyle: 'dashed', rounded: false }), el);
});

test('all roles picked over: no empty look is left', () => {
  const el = { ...place(), look: { line: { strokeColor: '#e03131' } } };
  assert.ok(!('look' in applyStyleTo(el, { strokeColor: '#1971c2' })));
});

test('a density under a theme\'s pencil is kept in the file', () => {
  const el = applyStyleTo(place({ theme: 'pencil' }), { fillDensity: 5, fillAngle: 20 }), read = reread(el);
  assert.ok(read.type === 'mermaid');
  assert.deepEqual([read.fillDensity, read.fillAngle, read.look?.box?.fillStyle, read.look?.box?.fillDensity], [5, 20, 'pencil', undefined]);
});

test('the panel shows its boxes\' look', () => {
  const el = place({ theme: 'pencil' }), s = shownMermaid(el);
  assert.deepEqual([s.strokeColor, s.backgroundColor, s.fillStyle, s.fillDensity, s.strokeWidth], ['#4b5563', '#78c5ed', 'pencil', 3, 2]);
  assert.equal(shownMermaid(place()).backgroundColor, 'transparent');
});

test('a style copied: to a diagram all of it, to a shape what the panel shows, from a shape as if picked', () => {
  const from = { ...applyStyleTo(place({ theme: 'pop' }), { strokeWidth: 1 }), opacity: 50 }, style = pickStyle(from);
  const other = applyStyleTo(place({ theme: 'pencil' }), { fillDensity: 5 }), dressed = applyStyleTo(other, style, 'mermaid');
  assert.ok(dressed.type === 'mermaid');
  assert.deepEqual(dressed.look, from.look);
  for (const k of ['strokeColor', 'backgroundColor', 'fillStyle', 'fillDensity', 'strokeWidth', 'roughness', 'opacity'] as const) assert.equal(dressed[k], from[k], k);
  assert.equal(dressed.code, other.code);
  assert.equal(applyStyleTo(dressed, style, 'mermaid'), dressed);
  const box = applyStyleTo(createElement('rectangle', 0, 0), style, 'mermaid');
  assert.deepEqual([box.strokeColor, box.backgroundColor, box.fillStyle, box.strokeWidth, box.roughness, box.opacity], ['#1153bf', '#b3e3fc', 'solid', 1, 2, 50]);
  assert.ok(!('mermaid' in box) && !('look' in box));
  const rect = createElement('rectangle', 0, 0, { strokeColor: '#e03131', backgroundColor: '#ffc9c9', fillStyle: 'hachure', strokeWidth: 4, strokeStyle: 'dashed' });
  const as = applyStyleTo(place({ theme: 'pop' }), pickStyle(rect), 'rectangle');
  assert.deepEqual([shownMermaid(as).strokeColor, shownMermaid(as).backgroundColor, shownMermaid(as).fillStyle, shownMermaid(as).strokeWidth, as.strokeStyle], ['#e03131', '#ffc9c9', 'hachure', 4, 'solid']);
  assert.equal(as.look?.line?.strokeColor, undefined);
  // A highlight's width is a shape's on a diagram too; a line of no colour is not taken.
  assert.equal(applyStyleTo(place(), { strokeWidth: 28 }, 'highlight').strokeWidth, 4);
  assert.equal(applyStyleTo(place(), { strokeColor: 'transparent', backgroundColor: '#ffc9c9' }, 'rectangle').strokeColor, '#1e1e1e');
});

test('a theme laid on again: the roles it says, over what was picked; standard changes nothing', () => {
  const el = applyStyleTo(place({ theme: 'pop' }), { strokeColor: '#e03131', backgroundColor: '#ffc9c9', strokeWidth: 4 });
  const [mono] = run([el], [{ op: 'theme', name: 'mono', restyle: true }]).elements;
  assert.ok(mono.type === 'mermaid');
  assert.deepEqual([mono.look?.box?.strokeColor, mono.look?.box?.backgroundColor, mono.look?.line?.strokeColor, mono.roughness], ['#1c212d', '#ffffff', '#1c212d', 1]);
  assert.equal(shownMermaid(mono).strokeWidth, 4);
  assert.equal(run([el], [{ op: 'theme', name: 'standard', restyle: true }]).elements[0], el);
  assert.equal(run([mono], [{ op: 'theme', name: 'mono', restyle: true }]).elements[0], mono);
  assert.equal(run([el], [{ op: 'theme', name: 'mono' }]).elements[0], el);
  // With a theme on a diagram operation too, and in a copy read from a file.
  const [again] = run([el], [{ op: 'diagram', theme: 'spec', restyle: true, nodes: [{ key: 'x' }], edges: [] }]).elements;
  assert.ok(again.type === 'mermaid' && again.look?.box?.strokeWidth === 1);
  assert.deepEqual(reread(mono), parse(serialize([mono], DEFAULT_APP_STATE)).ok ? reread(reread(mono)) : null);
});

test('update: the style fields the panel has, with their words; describe says what is seen', () => {
  const el = place({ theme: 'pop' });
  const set = (what: Record<string, unknown>) => { const [e] = run([el], [{ op: 'update', id: 'plan', set: what }]).elements; assert.ok(e.type === 'mermaid'); return e; };
  const all = set({ style: { strokeColor: 'red', backgroundColor: 'yellow', fillStyle: 'pencil', fillDensity: 4, fillAngle: 10, strokeWidth: 3 }, roughness: 0, opacity: 80 }), shown = shownMermaid(all);
  assert.deepEqual([shown.strokeColor, shown.backgroundColor, shown.fillStyle, shown.fillDensity, shown.fillAngle, shown.strokeWidth, all.roughness, all.opacity], ['#cb103d', '#fde8a6', 'pencil', 4, 10, 3, 0, 80]);
  assert.equal(set({ fill: '#ffffff' }).backgroundColor, '#ffffff');
  const said = describeScene([all], 0).elements[0];
  assert.deepEqual([said.strokeColor, said.backgroundColor, said.fillStyle, said.fillDensity, said.fillAngle], ['#cb103d', '#fde8a6', 'pencil', 4, 10]);
  assert.deepEqual([describeScene([el], 0).elements[0].strokeColor, describeScene([el], 0).elements[0].fillStyle], ['#1153bf', undefined]);
  const [bare] = run([all], [{ op: 'update', id: 'plan', set: { fillDensity: null, fillAngle: null } }]).elements;
  assert.ok(!('fillDensity' in bare) && !('fillAngle' in bare));
  assert.equal(shownMermaid(set({ style: 'accent' })).strokeColor, '#cb103d');
  for (const [what, why] of [[{ strokeStyle: 'dashed' }, /strokeStyle/], [{ fillStyle: 'dots' }, /fillStyle must be/], [{ fillDensity: 9 }, /fillDensity must be/], [{ strokeColor: 'transparent' }, /mermaid cannot take/], [{ cornerRadius: 4 }, /cornerRadius/]] as const) {
    const r = applyOps([el], [{ op: 'update', id: 'plan', set: what }], ctx());
    assert.ok(!r.ok && why.test(r.error), r.ok ? JSON.stringify(what) : r.error);
  }
});

test('changed together with a shape', () => {
  const els = run([], [{ op: 'create', element: { type: 'rectangle', key: 'r', x: 0, y: 0 } }, { op: 'mermaid', key: 'plan', text: FLOW }], { theme: 'pencil' }).elements;
  const next = els.map((e) => applyStyleTo(e, { backgroundColor: '#b2f2bb' })).map((e) => (e.type === 'mermaid' ? shownMermaid(e) : e));
  assert.deepEqual(next.map((e) => [e.backgroundColor, e.fillStyle]), [['#b2f2bb', 'pencil'], ['#b2f2bb', 'pencil']]);
});

test('a new one of the Mermaid editor: the theme\'s, and the line colour that was picked for what is drawn next', () => {
  const made = (theme: string | null, picked: string) => newMermaid(createUndrawnMermaid('', 0, 0), theme === null ? null : themeOf(theme), (c) => c, picked);
  assert.equal(made(null, '#e03131').strokeColor, '#e03131');
  assert.equal(made(null, 'transparent').strokeColor, '#1e1e1e');
  const pop = made('pop', themeOf('pop').roles.box?.strokeColor ?? '');
  assert.deepEqual(pop.look, place({ theme: 'pop' }).look);
  const red = made('pop', '#e03131');
  assert.equal(shownMermaid(red).strokeColor, '#e03131');
  assert.equal(red.look?.line?.strokeColor, undefined);
  assert.equal(shownMermaid(red).backgroundColor, shownMermaid(pop).backgroundColor);
});

test('whether a text writes colours itself: what the panel says so by', () => {
  const says = (more: string) => { const r = renderMermaid(FLOW + more); assert.ok(r.ok); return mermaidWrites(mermaidParts(r)); };
  assert.deepEqual(says(''), { colour: false, fill: false, size: false });
  assert.deepEqual(says('\n style a fill:#fff3bf'), { colour: true, fill: true, size: false });
  assert.deepEqual(says('\n style a color:#e03131'), { colour: true, fill: false, size: false });
  assert.deepEqual(says('\n linkStyle 0 stroke:#e03131'), { colour: true, fill: false, size: false });
  assert.deepEqual(says('\n style a stroke-width:4px'), { colour: false, fill: false, size: false });
});
