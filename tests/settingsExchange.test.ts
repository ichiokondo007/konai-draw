// Handing settings on (a file written out, a file taken in with a choice per item), a theme made from a drawing,
// a theme copied, the fonts in the user's order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptySettings, listedFonts, readSettings } from '../src/core/settings.ts';
import { applyImport, exportContent, importPlan } from '../src/core/settingsExchange.ts';
import { copyTheme, themeFromDrawing, themeNamed, allThemes } from '../src/core/theme.ts';
import { applyOps } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { approxMeasure } from '../src/mcp/measure.ts';

const mine = () => readSettings({
  defaults: { theme: 'team', direction: 'LR' },
  themes: [{ id: 'team', name: 'チーム', roles: { box: { strokeColor: '#112233' } } }, { id: 'mono2', name: '白黒', roles: {} }],
  libraries: [{ id: 'home', name: '手元', path: '/home/me/icons' }],
  fonts: { order: ['yomogi'], hidden: ['klee-one'] },
  mcp: { renderMaxSide: 800, iconFolders: ['aws'], instructions: 'ラベルは日本語で' },
});

test('what is written out is what was picked; libraries (folders of one machine) never', () => {
  const all = exportContent(mine(), { themes: ['team'], defaults: true, mcp: true, fonts: true });
  assert.deepEqual(all, {
    type: 'konai-draw-settings', version: 1,
    defaults: { theme: 'team', direction: 'LR' },
    themes: [{ id: 'team', name: 'チーム', roles: { box: { strokeColor: '#112233' } } }],
    fonts: { order: ['yomogi'], hidden: ['klee-one'] },
    mcp: { renderMaxSide: 800, iconFolders: ['aws'], instructions: 'ラベルは日本語で' },
  });
  assert.deepEqual(exportContent(mine(), { themes: [], defaults: false, mcp: false, fonts: false }), { type: 'konai-draw-settings', version: 1 });
  assert.equal('libraries' in all, false);
});

test('a file taken in: what it holds, and which of its themes are already there', () => {
  const incoming = { themes: [{ id: 'team', name: 'Team v2', roles: {} }, { id: 'fresh', name: '新しい', roles: {} }], defaults: { theme: 'fresh' }, mcp: { instructions: 'English labels' } };
  const plan = importPlan(mine(), incoming);
  assert.deepEqual(plan.themes.map((t) => [t.theme.id, t.exists]), [['team', true], ['fresh', false]]);
  assert.deepEqual([plan.defaults, plan.fonts, plan.renderMaxSide, plan.iconFolders, plan.instructions], [true, false, false, false, true]);
  // Defaults that say only a template are something to take in; defaults that say nothing are not.
  assert.equal(importPlan(mine(), { defaults: { template: 'three-tier' } }).defaults, true);
  assert.equal(importPlan(mine(), { defaults: {} }).defaults, false);
  // A built-in theme's id is taken as there too.
  assert.equal(importPlan(emptySettings(), { themes: [{ id: 'pop', name: 'x', roles: {} }] }).themes[0].exists, true);
});

test('taking in by choice: a theme replaced, added under another name, or passed over; items one by one', () => {
  const incoming = { themes: [{ id: 'team', name: 'Team v2', roles: {} }, { id: 'fresh', name: '新しい', roles: {} }, { id: 'mono2', name: 'x', roles: {} }],
    defaults: { theme: 'fresh', direction: 'TB' }, fonts: { order: ['klee-one'], hidden: [] }, mcp: { renderMaxSide: 1200, iconFolders: ['x'], instructions: 'English labels' } };
  const s = applyImport(mine(), incoming, { themes: { team: 'add', fresh: 'replace', mono2: 'skip' }, defaults: true, fonts: false, renderMaxSide: true, iconFolders: false, instructions: false });
  assert.deepEqual(s.themes.map((t) => [t.id, t.name]), [['team', 'チーム'], ['mono2', '白黒'], ['team-2', 'Team v2 (2)'], ['fresh', '新しい']]);
  assert.deepEqual(s.defaults, { theme: 'fresh', direction: 'TB', template: null });
  assert.deepEqual(s.fonts, { order: ['yomogi'], hidden: ['klee-one'] });
  assert.deepEqual(s.mcp, { renderMaxSide: 1200, iconFolders: ['aws'], instructions: 'ラベルは日本語で' });
  assert.deepEqual(s.libraries, mine().libraries);
  const replaced = applyImport(mine(), incoming, { themes: { team: 'replace' }, defaults: false, fonts: true, renderMaxSide: false, iconFolders: true, instructions: true });
  // A theme not named in the choices comes in when its id is free, and is passed over when it is not.
  assert.deepEqual(replaced.themes.map((t) => [t.id, t.name]), [['team', 'Team v2'], ['mono2', '白黒'], ['fresh', '新しい']]);
  assert.deepEqual(replaced.defaults, mine().defaults);
  assert.deepEqual(replaced.fonts, { order: ['klee-one'], hidden: [] });
  assert.deepEqual(replaced.mcp, { renderMaxSide: 800, iconFolders: ['x'], instructions: 'English labels' });
  // A built-in theme cannot be replaced: it comes in under another name.
  const builtin = applyImport(emptySettings(), { themes: [{ id: 'pop', name: 'My pop', roles: {} }] }, { themes: { pop: 'replace' }, defaults: false, fonts: false, renderMaxSide: false, iconFolders: false, instructions: false });
  assert.deepEqual(builtin.themes.map((t) => [t.id, t.name]), [['pop-2', 'My pop (2)']]);
});

test('a copy of a theme is the user\'s own, under a free id and a name that says so', () => {
  const pop = themeNamed(allThemes(), 'pop');
  assert.ok(pop);
  const copy = copyTheme(pop, allThemes());
  assert.deepEqual([copy.id, copy.name, copy.roles.box?.backgroundColor], ['pop-2', 'ポップ のコピー', '#b3e3fc']);
  assert.equal(copyTheme(pop, [...allThemes(), copy]).id, 'pop-3');
});

test('a theme made from a drawing: each role\'s most common look, the font most used', () => {
  const r = applyOps([], [
    { op: 'diagram', theme: 'pop', nodes: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }, { key: 'c', label: 'C', style: { backgroundColor: '#ff0000' } }], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }], groups: [{ key: 'g', label: 'G', members: ['a', 'b'] }] },
    { op: 'create', element: { type: 'text', x: 0, y: 500, text: 'title' } },
  ], { measure: approxMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font' });
  assert.ok(r.ok);
  const made = themeFromDrawing(r.elements, 'from-drawing', '図から', '#fafafa');
  assert.deepEqual(made.roles.box, { strokeColor: '#1153bf', backgroundColor: '#b3e3fc', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid' });
  assert.equal(made.roles.frame?.backgroundColor, '#e8e1fd');
  assert.equal(made.roles.line?.strokeColor, '#19396c');
  assert.equal(made.roles.text?.strokeColor, '#19396c');
  assert.deepEqual([made.id, made.name, made.font, made.roughness, made.background], ['from-drawing', '図から', 'yusei-magic', 2, '#fafafa']);
  // Nothing drawn: a theme that says nothing.
  assert.deepEqual(themeFromDrawing([], 'empty', '空', '#ffffff').roles, {});
});

test('the fonts as the user orders and hides them', () => {
  const s = emptySettings();
  assert.deepEqual(listedFonts(s).map((f) => f.id), ['konai-font', 'klee-one', 'yusei-magic', 'yomogi', 'zen-kurenaido']);
  s.fonts = { order: ['yomogi', 'klee-one'], hidden: ['yusei-magic'] };
  assert.deepEqual(listedFonts(s).map((f) => f.id), ['yomogi', 'klee-one', 'konai-font', 'zen-kurenaido']);
  // Everything hidden: the usual font is still there.
  s.fonts = { order: [], hidden: ['konai-font', 'klee-one', 'yusei-magic', 'yomogi', 'zen-kurenaido'] };
  assert.deepEqual(listedFonts(s).map((f) => f.id), ['konai-font']);
});
