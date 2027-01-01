import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RENDER_SIDE, emptySettings, layeredSettings, mergedSettings, overruled, parseSettingsText, readSettings, settingsText } from '../src/core/settings.ts';
import { BUILTIN_THEMES, allThemes, readTheme, restyled, roleOf, roleStyle, themeNamed } from '../src/core/theme.ts';
import { changedPrefs, laidPrefs, olderPrefs } from '../src/core/prefs.ts';
import { changeSettingsFile, readSettingsFile } from '../src/main/settingsFile.ts';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { savedLibraryRoot } from '../src/main/libraryWalk.ts';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyOps } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';

test('settings read from a file: good items kept, bad ones fall back, each id once', () => {
  const s = readSettings({
    defaults: { theme: 'spec', direction: 'LR', template: 'three-tier' },
    themes: [{ id: 'team', name: 'チーム', roles: { box: { strokeColor: 'skyBlue.4', backgroundColor: '#ABCDEF', fillStyle: 'solid', strokeWidth: 99 }, line: { route: 'elbow' }, nope: {} }, font: 'klee-one', roughness: 0 },
      { id: 'team', name: 'twice' }, { id: 'Bad Id', name: 'x' }, { id: 'noname' }],
    libraries: [{ id: 'aws', name: ' AWS ', path: '/icons/aws' }, { id: 'aws', path: '/again' }, { id: 'x', path: '' }],
    fonts: { order: ['klee-one', 'no-such-font', 'klee-one'], hidden: ['yomogi'] },
    mcp: { renderMaxSide: 99999, iconFolders: ['aws', 7, ''], instructions: 'ラベルは日本語で' },
  });
  assert.deepEqual(s.defaults, { theme: 'spec', direction: 'LR', template: 'three-tier' });
  assert.deepEqual(s.themes, [{ id: 'team', name: 'チーム', font: 'klee-one', roughness: 0, roles: { box: { strokeColor: '#1153bf', backgroundColor: '#abcdef', fillStyle: 'solid' }, line: { route: 'elbow' } } }]);
  assert.deepEqual(s.libraries, [{ id: 'aws', name: 'AWS', path: '/icons/aws' }]);
  assert.deepEqual(s.fonts, { order: ['klee-one'], hidden: ['yomogi'] });
  assert.deepEqual(s.mcp, { renderMaxSide: RENDER_SIDE.max, iconFolders: ['aws'], instructions: 'ラベルは日本語で' });
  assert.deepEqual(readSettings(null), emptySettings());
  assert.deepEqual(readSettings({ defaults: { theme: 7, direction: 'up' }, mcp: 'x' }), emptySettings());
  assert.equal(parseSettingsText('{').ok, false);
  assert.equal(parseSettingsText('[]').ok, false);
  assert.equal(parseSettingsText('{"type":"something-else"}').ok, false);
  assert.equal(parseSettingsText('{"defaults":{}}').ok, true);
});

test('a folder\'s settings laid over the user\'s: its items win, themes and libraries of both, both instructions', () => {
  const user = readSettings({ defaults: { theme: 'mono', direction: 'LR' }, themes: [{ id: 'mine', name: 'M' }, { id: 'team', name: 'old' }], libraries: [{ id: 'home', path: '/h' }], mcp: { renderMaxSide: 800, instructions: 'user says' } });
  const project = readSettings({ defaults: { theme: 'team' }, themes: [{ id: 'team', name: 'Team' }], libraries: [{ id: 'repo', path: 'docs/icons' }], mcp: { instructions: 'repo says', iconFolders: ['repo'] } });
  const s = layeredSettings(user, project);
  assert.deepEqual(s.defaults, { theme: 'team', direction: 'LR', template: null });
  assert.deepEqual(s.themes.map((t) => [t.id, t.name]), [['team', 'Team'], ['mine', 'M']]);
  assert.deepEqual(s.libraries.map((l) => l.id), ['repo', 'home']);
  assert.deepEqual(s.mcp, { renderMaxSide: 800, iconFolders: ['repo'], instructions: 'repo says\nuser says' });
  assert.deepEqual(layeredSettings(user, null), user);
  assert.deepEqual(layeredSettings(null, null), emptySettings());
});

test('written back, a settings file keeps what this version does not know', () => {
  const raw = { type: 'konai-draw-settings', version: 1, templates: ['later'], mcp: { future: true, renderMaxSide: 1000 }, defaults: { someday: 1 } };
  const s = readSettings(raw);
  s.defaults.theme = 'pop';
  const back = JSON.parse(settingsText(raw, s));
  assert.deepEqual(back.templates, ['later']);
  assert.deepEqual(back.mcp, { future: true, renderMaxSide: 1000, iconFolders: [], instructions: '' });
  assert.deepEqual(back.defaults, { someday: 1, theme: 'pop' });
  assert.deepEqual(readSettings(back), s);
});

test('themes: five built in, found by id or name; a built-in is never replaced; standard says nothing', () => {
  assert.deepEqual(BUILTIN_THEMES.map((t) => t.id), ['standard', 'mono', 'spec', 'pop', 'pencil']);
  for (const t of BUILTIN_THEMES) assert.deepEqual(readTheme(JSON.parse(JSON.stringify(t))), t, `${t.id} reads back from a file as it is`);
  const own = readTheme({ id: 'team', name: 'チームの青', roles: { box: { backgroundColor: '#d6edfc' } } });
  assert.ok(own);
  const all = allThemes([own, { ...own, id: 'mono', name: 'not mine' }]);
  assert.deepEqual(all.map((t) => t.id), ['standard', 'mono', 'spec', 'pop', 'pencil', 'team']);
  assert.equal(themeNamed(all, 'mono')?.name, 'モノクロ');
  assert.equal(themeNamed(all, '仕様書向け')?.id, 'spec');
  assert.equal(themeNamed(all, 'ＭＯＮＯ')?.id, 'mono');
  assert.equal(themeNamed(all, 'チームの青')?.id, 'team');
  assert.equal(themeNamed(all, 'none'), null);
  assert.deepEqual(roleStyle(BUILTIN_THEMES[0], 'box'), {});
  assert.deepEqual(roleStyle(BUILTIN_THEMES[2], 'line'), { roughness: 0, strokeColor: '#4b5563', strokeWidth: 1 });
});

test('a drawing restyled: each element by its role, colours set by hand made the theme\'s, standard leaves all as it is', () => {
  let n = 0;
  const r = applyOps([], [
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 0, labels: { center: 'A' }, style: { backgroundColor: 'red', strokeColor: 'red' } } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', x: 300, y: 0 } },
    { op: 'create', ref: 'f', element: { type: 'rectangle', contains: ['a', 'b'] } },
    { op: 'connect', ref: 'k', from: 'a', to: 'b', label: 'calls' },
    { op: 'create', ref: 't', element: { type: 'text', x: 0, y: 300, text: 'title' } },
    { op: 'create', ref: 'n', element: { type: 'note', x: 600, y: 300, text: 'memo' } },
  ], { measure: (t, size) => t.length * size / 2, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280) });
  assert.ok(r.ok);
  if (!r.ok) return;
  const by = (ref: string) => r.elements.find((el) => el.id === r.refs[ref]);
  assert.deepEqual(['a', 'f', 'k', 't', 'n'].map((ref) => { const el = by(ref); return el ? roleOf(el, r.elements) : null; }), ['box', 'frame', 'line', 'text', 'note']);
  const spec = restyled(r.elements, BUILTIN_THEMES[2]);
  const of = (ref: string) => spec.find((el) => el.id === r.refs[ref]);
  const a = of('a'), f = of('f'), k = of('k'), t = of('t'), note = of('n');
  assert.ok(a?.type === 'rectangle' && a.backgroundColor === '#f5f5f5' && a.strokeColor === '#1c212d' && a.roughness === 0 && a.strokeWidth === 1 && a.labelFont === 'klee-one');
  assert.ok(f?.strokeStyle === 'dashed' && f.strokeColor === '#9ca3af');
  assert.ok(k?.type === 'arrow' && k.strokeColor === '#4b5563' && k.route === 'straight' && k.labelFont === 'klee-one', 'a line keeps its route');
  assert.ok(t?.type === 'text' && t.fontFamily === 'klee-one');
  assert.ok(note?.type === 'note' && note.backgroundColor === '#fff2ce' && note.fontFamily === 'klee-one');
  // b has no text: no font field is put on it.
  assert.ok(!('labelFont' in (of('b') ?? {})));
  const same = restyled(r.elements, BUILTIN_THEMES[0]);
  assert.ok(same.every((el, i) => el === r.elements[i]));
  assert.ok(restyled(spec, BUILTIN_THEMES[2]).every((el, i) => el === spec[i]), 'laid on again, nothing changes');
});

test('which of the user\'s items the folder\'s settings go over: those the folder says otherwise', () => {
  const user = readSettings({ defaults: { theme: 'pop', direction: 'LR' }, mcp: { renderMaxSide: 800, iconFolders: ['aws'] } });
  const project = readSettings({ defaults: { theme: 'spec', direction: 'LR' }, mcp: { iconFolders: ['icons'] } });
  const items = ['theme', 'direction', 'template', 'fonts', 'renderMaxSide', 'iconFolders'] as const;
  assert.deepEqual(overruled(user, layeredSettings(user, project), items), ['theme', 'iconFolders']);
  assert.deepEqual(overruled(user, layeredSettings(user, project), ['direction']), []);
  assert.deepEqual(overruled(user, layeredSettings(user, null), items), []);
});

test('two windows change the settings: only what each changed is written over what the file holds by then', () => {
  const was = readSettings({ defaults: { theme: 'mono' }, themes: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], libraries: [{ id: 'old', path: '/old' }], fonts: { order: [], hidden: ['yomogi'] }, mcp: { instructions: 'w' } });
  // The other window meanwhile: a template, a direction, a theme changed, one made, a font hidden and one shown, the picture's size, a library.
  const now = readSettings({ defaults: { theme: 'mono', template: 'three-tier', direction: 'LR' }, themes: [{ id: 'a', name: 'A2' }, { id: 'b', name: 'B' }, { id: 'pop-2', name: 'theirs' }], libraries: [{ id: 'new', path: '/new' }], fonts: { order: ['klee-one'], hidden: ['klee-one'] }, mcp: { renderMaxSide: 1000, instructions: 'w' } });
  assert.deepEqual(mergedSettings(was, was, now), now, 'nothing changed here: the file as it is');
  const mine = { ...was, defaults: { ...was.defaults, theme: 'pop-2' }, themes: [...was.themes.filter((t) => t.id !== 'b'), ...readSettings({ themes: [{ id: 'pop-2', name: 'mine' }] }).themes], fonts: { order: [], hidden: ['yomogi', 'yusei-magic'] }, mcp: { ...was.mcp, iconFolders: ['aws'] } };
  const s = mergedSettings(was, mine, now);
  assert.deepEqual(s.themes.map((t) => `${t.id}=${t.name}`), ['a=A2', 'pop-2=theirs', 'pop-3=mine'], 'both new themes are kept, mine under a free id; the one taken away is gone');
  assert.deepEqual(s.defaults, { theme: 'pop-3', template: 'three-tier', direction: 'LR' });
  assert.deepEqual(s.fonts, { order: ['klee-one'], hidden: ['klee-one', 'yusei-magic'] });
  assert.deepEqual(s.mcp, { renderMaxSide: 1000, iconFolders: ['aws'], instructions: 'w' });
  assert.deepEqual(s.libraries, now.libraries);
  // A theme the other window made the new drawings', taken away here: they have none.
  assert.equal(mergedSettings(was, { ...was, themes: was.themes.slice(1) }, { ...was, defaults: { ...was.defaults, theme: 'a' } }).defaults.theme, null);
  // And one taken away by the other window, chosen here: not chosen.
  assert.equal(mergedSettings(was, { ...was, defaults: { ...was.defaults, theme: 'a' } }, { ...was, themes: was.themes.slice(1) }).defaults.theme, 'mono');
});

test('the settings file is changed by one after another, and left alone when it cannot be read', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'konai-settings-')), file = join(dir, 'settings.json');
  try {
    await Promise.all([1, 2, 3, 4, 5].map((n) => changeSettingsFile(file, (now) => ({ ...now, mcp: { ...now.mcp, iconFolders: [...now.mcp.iconFolders, `f${n}`] } }))));
    assert.deepEqual((await readSettingsFile(file)).settings.mcp.iconFolders, ['f1', 'f2', 'f3', 'f4', 'f5']);
    writeFileSync(file, '{ broken');
    await assert.rejects(changeSettingsFile(file, (now) => now), /読めない/);
    assert.equal(readFileSync(file, 'utf8'), '{ broken');
    // There, and not to be read at all: as one that is broken, not as none. (A folder in its place cannot be read on any system.)
    const folder = join(dir, 'folder.json');
    mkdirSync(folder);
    assert.ok((await readSettingsFile(folder)).error);
    await assert.rejects(changeSettingsFile(folder, (now) => now), /読めない/);
    assert.equal((await readSettingsFile(join(dir, 'none.json'))).error, null);
    if (process.platform !== 'win32' && process.getuid?.() !== 0) {
      writeFileSync(file, JSON.stringify({ defaults: { theme: 'pop' } }));
      chmodSync(file, 0);
      await assert.rejects(changeSettingsFile(file, (now) => ({ ...now, fonts: { order: [], hidden: ['yomogi'] } })), /読めない/);
      const root = join(dir, 'library.json');
      writeFileSync(root, JSON.stringify({ root: '/mine' }));
      chmodSync(root, 0);
      await assert.rejects(savedLibraryRoot(root, true), 'the list of libraries is not made anew without it');
      chmodSync(file, 0o600); chmodSync(root, 0o600);
      assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { defaults: { theme: 'pop' } });
      assert.equal(await savedLibraryRoot(root, true), '/mine');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the preferences of two windows: what this one changed over what the file holds', () => {
  const was = { toolLocked: false, minimapOpen: false, live: { motion: 'auto', reveal: true, follow: false } };
  const now = { toolLocked: true, minimapOpen: false, live: { motion: 'off', reveal: true, follow: false }, later: 1 };
  const changed = changedPrefs(was, { ...was, minimapOpen: true, live: { ...was.live, follow: true } });
  assert.deepEqual(laidPrefs(now, changed), { toolLocked: true, minimapOpen: true, live: { motion: 'off', reveal: true, follow: true }, later: 1 });
  assert.deepEqual(changedPrefs(null, was), was, 'not known how they were: all of them');
  assert.equal(olderPrefs({}), false);
  assert.equal(olderPrefs({ toolLocked: true }), true);
  assert.equal(olderPrefs({ konaiFont: true, libraryNarrow: true }), false);
});
