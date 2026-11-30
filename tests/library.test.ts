import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LIBRARY_META_FILE, parseLibraryMeta, emptyLibraryMeta, itemMeta, updateLibraryItem, serializeLibraryMeta,
  normalizeRelPath, isPlainFileName, joinRelPath, libraryMime, cleanItemInput, filterLibraryImages, collectTags, parseTagText,
  LIBRARY_DRAWER_WIDTH, MIN_CARD_SIZE, MAX_CARD_SIZE, DEFAULT_CARD_SIZE, clampCardSize, readLibraryPrefs, libraryCrumbs, parentFolder,
  canvasArea, folderName, libraryTip, libraryErrorText,
} from '../src/core/library.ts';
import type { LibraryImage, LibraryMime } from '../src/core/library.ts';
import { IMAGE_MIME_TYPES } from '../src/core/images.ts';
import type { ImageMime } from '../src/core/images.ts';

test('the metadata file name', () => {
  assert.equal(LIBRARY_META_FILE, 'konai-library.json');
});

test('parseLibraryMeta reads items and keeps unknown fields', () => {
  const r = parseLibraryMeta('{"version":1,"generator":"mcp","items":{"ECS.png":{"description":"AWS ecs","tags":["aws","コンテナ"],"rating":5}}}');
  assert.ok(r.ok);
  assert.deepEqual(itemMeta(r.meta, 'ECS.png'), { description: 'AWS ecs', tags: ['aws', 'コンテナ'] });
  assert.equal(r.meta.generator, 'mcp');
  const out = JSON.parse(serializeLibraryMeta(r.meta));
  assert.equal(out.items['ECS.png'].rating, 5);
});

test('parseLibraryMeta refuses broken or wrongly shaped JSON', () => {
  for (const text of ['{', '', 'null', '[]', '"x"', '42', '{"items":[]}', '{"items":"x"}', '{"items":null}']) {
    const r = parseLibraryMeta(text);
    assert.equal(r.ok, false, text);
  }
});

test('parseLibraryMeta accepts a file without items', () => {
  const r = parseLibraryMeta('{"version":1}');
  assert.ok(r.ok);
  assert.deepEqual(itemMeta(r.meta, 'a.png'), { description: '', tags: [] });
});

test('itemMeta ignores odd shapes and inherited names', () => {
  const r = parseLibraryMeta('{"items":{"a.png":"text","b.png":{"description":3,"tags":["x",4,null,"y"]},"c.png":{"tags":"z"}}}');
  assert.ok(r.ok);
  assert.deepEqual(itemMeta(r.meta, 'a.png'), { description: '', tags: [] });
  assert.deepEqual(itemMeta(r.meta, 'b.png'), { description: '', tags: ['x', 'y'] });
  assert.deepEqual(itemMeta(r.meta, 'c.png'), { description: '', tags: [] });
  assert.deepEqual(itemMeta(r.meta, 'constructor'), { description: '', tags: [] });
  assert.deepEqual(itemMeta(r.meta, '__proto__'), { description: '', tags: [] });
});

test('updateLibraryItem changes only that item and keeps unknown fields', () => {
  const r = parseLibraryMeta('{"version":1,"x":1,"items":{"a.png":{"description":"old","rating":2},"b.png":{"tags":["b"]}}}');
  assert.ok(r.ok);
  const next = updateLibraryItem(r.meta, 'a.png', { description: 'new', tags: ['t1', 't2'] });
  const out = JSON.parse(serializeLibraryMeta(next));
  assert.deepEqual(out, { version: 1, x: 1, items: { 'a.png': { description: 'new', rating: 2, tags: ['t1', 't2'] }, 'b.png': { tags: ['b'] } } });
  // The input is left alone.
  assert.equal(itemMeta(r.meta, 'a.png').description, 'old');
});

test('updateLibraryItem drops empty fields and adds new items', () => {
  const next = updateLibraryItem(emptyLibraryMeta(), 'new.svg', { description: '', tags: [] });
  assert.deepEqual(JSON.parse(serializeLibraryMeta(next)), { version: 1, items: { 'new.svg': {} } });
  const r = parseLibraryMeta('{"items":{"a.png":{"description":"d","tags":["x"],"keep":true}}}');
  assert.ok(r.ok);
  assert.deepEqual(JSON.parse(serializeLibraryMeta(updateLibraryItem(r.meta, 'a.png', { description: '', tags: [] }))).items['a.png'], { keep: true });
});

test('updateLibraryItem stores a __proto__ name as an own item', () => {
  const next = updateLibraryItem(emptyLibraryMeta(), '__proto__', { description: 'd', tags: [] });
  assert.equal(itemMeta(next, '__proto__').description, 'd');
  assert.match(serializeLibraryMeta(next), /"__proto__"/);
});

test('serializeLibraryMeta: 2-space indent, sorted keys at every level, trailing newline', () => {
  const r = parseLibraryMeta('{"version":1,"items":{"b.png":{"tags":["z","a"],"description":"x"},"a.png":{"z":{"b":1,"a":2}}},"aaa":0}');
  assert.ok(r.ok);
  const text = serializeLibraryMeta(r.meta);
  assert.equal(text, [
    '{',
    '  "aaa": 0,',
    '  "items": {',
    '    "a.png": {',
    '      "z": {',
    '        "a": 2,',
    '        "b": 1',
    '      }',
    '    },',
    '    "b.png": {',
    '      "description": "x",',
    '      "tags": [',
    '        "z",',
    '        "a"',
    '      ]',
    '    }',
    '  },',
    '  "version": 1',
    '}',
    '',
  ].join('\n'));
});

test('normalizeRelPath accepts relative paths and normalises separators', () => {
  assert.equal(normalizeRelPath(''), '');
  assert.equal(normalizeRelPath('a'), 'a');
  assert.equal(normalizeRelPath('a/b/c.png'), 'a/b/c.png');
  assert.equal(normalizeRelPath('a\\b\\c.png'), 'a/b/c.png');
  assert.equal(normalizeRelPath('イラスト/ECS.png'), 'イラスト/ECS.png');
  assert.equal(normalizeRelPath('a..b/c'), 'a..b/c');
});

test('normalizeRelPath refuses .., absolute paths, empty segments and non-strings', () => {
  for (const bad of ['..', '../x', 'a/../b', 'a/..', '.', './a', 'a/./b', '/etc/passwd', '\\x', 'C:\\x', 'c:x', 'a//b', 'a/', '/', 'a\\\\b', 'a\0b', '\\\\server\\share']) {
    assert.equal(normalizeRelPath(bad), null, JSON.stringify(bad));
  }
  for (const bad of [null, undefined, 1, {}, ['a'], true]) assert.equal(normalizeRelPath(bad), null);
  assert.equal(normalizeRelPath('a/'.repeat(300) + 'b'), null);
});

test('isPlainFileName and joinRelPath', () => {
  assert.ok(isPlainFileName('ECS.png'));
  for (const bad of ['', '.', '..', 'a/b', 'a\\b', 'C:x', 'a\0', 3]) assert.ok(!isPlainFileName(bad), JSON.stringify(bad));
  assert.equal(joinRelPath('', 'a.png'), 'a.png');
  assert.equal(joinRelPath('x/y', 'a.png'), 'x/y/a.png');
});

test('libraryMime: the five image types by extension, case-insensitive', () => {
  assert.equal(libraryMime('a.PNG'), 'image/png');
  assert.equal(libraryMime('a.jpg'), 'image/jpeg');
  assert.equal(libraryMime('a.jpeg'), 'image/jpeg');
  assert.equal(libraryMime('a.svg'), 'image/svg+xml');
  assert.equal(libraryMime('a.gif'), 'image/gif');
  assert.equal(libraryMime('a.webp'), 'image/webp');
  for (const n of ['a.bmp', 'a', 'konai-library.json', 'a.constructor', 'a.toString', '.png']) assert.equal(libraryMime(n), null, n);
});

test('the library shows exactly the image types the editor takes in', () => {
  const fromLibrary: LibraryMime[] = ['png', 'jpg', 'svg', 'gif', 'webp'].map((e) => libraryMime(`a.${e}`)).filter((m): m is LibraryMime => m !== null);
  assert.deepEqual([...new Set(fromLibrary)].sort(), [...IMAGE_MIME_TYPES].sort());
  // Each type assigns to the other both ways.
  const a: ImageMime = fromLibrary[0];
  const b: LibraryMime = a;
  assert.ok(b);
});

test('cleanItemInput checks the shape and tidies tags', () => {
  assert.deepEqual(cleanItemInput({ description: '  d  ', tags: [' a ', '', 'b', 'a', 'B'] }), { description: 'd', tags: ['a', 'b', 'B'] });
  assert.deepEqual(cleanItemInput({}), { description: '', tags: [] });
  for (const bad of [null, 'x', [], { description: 3 }, { tags: 'a' }, { tags: [1] }, { description: 'x'.repeat(5001) }, { tags: Array(201).fill('t').map((t, i) => t + i) }]) {
    assert.equal(cleanItemInput(bad), null, JSON.stringify(bad).slice(0, 40));
  }
});

test('parseTagText splits on commas (both widths) and drops blanks', () => {
  assert.deepEqual(parseTagText('aws, コンテナ，,  x '), ['aws', 'コンテナ', 'x']);
  assert.deepEqual(parseTagText(''), []);
});

const img = (name: string, folder: string, description: string, tags: string[]): LibraryImage =>
  ({ name, folder, path: folder ? `${folder}/${name}` : name, mimeType: 'image/png', size: 1, description, tags });
const IMAGES: LibraryImage[] = [
  img('ECS.png', '', 'AWS ecs用のアイコン', ['aws', 'コンテナ']),
  img('Cloud.svg', 'net', '雲', ['Network']),
  img('cat.png', 'animals', 'ねこ', []),
];

test('filterLibraryImages matches name, description and tags, ignoring case', () => {
  const names = (q: string, tag?: string | null) => filterLibraryImages(IMAGES, q, tag).map((i) => i.name);
  assert.deepEqual(names(''), ['ECS.png', 'Cloud.svg', 'cat.png']);
  assert.deepEqual(names('ecs'), ['ECS.png']);
  assert.deepEqual(names('aws'), ['ECS.png']);
  assert.deepEqual(names('ねこ'), ['cat.png']);
  assert.deepEqual(names('network'), ['Cloud.svg']);
  assert.deepEqual(names('  CLOUD '), ['Cloud.svg']);
  assert.deepEqual(names('aws ecs'), ['ECS.png']);
  assert.deepEqual(names('aws ねこ'), []);
  assert.deepEqual(names('', 'aws'), ['ECS.png']);
  assert.deepEqual(names('ねこ', 'aws'), []);
  assert.deepEqual(names('', 'none'), []);
});

test('collectTags lists each tag once, sorted', () => {
  assert.deepEqual(collectTags(IMAGES), ['aws', 'Network', 'コンテナ'].sort());
  assert.deepEqual(collectTags([]), []);
});

// ---- the drawer's pure helpers ----

test('the drawer is 340px wide and cards are 70–200px', () => {
  assert.equal(LIBRARY_DRAWER_WIDTH, 340);
  assert.deepEqual([MIN_CARD_SIZE, MAX_CARD_SIZE], [70, 200]);
  assert.ok(DEFAULT_CARD_SIZE >= MIN_CARD_SIZE && DEFAULT_CARD_SIZE <= MAX_CARD_SIZE);
});

test('clampCardSize keeps the size in range and falls back for junk', () => {
  assert.equal(clampCardSize(120), 120);
  assert.equal(clampCardSize(10), 70);
  assert.equal(clampCardSize(999), 200);
  assert.equal(clampCardSize(101.6), 102);
  for (const junk of [undefined, null, '120', NaN, Infinity, {}]) assert.equal(clampCardSize(junk), DEFAULT_CARD_SIZE);
});

test('readLibraryPrefs reads the open state and card size, ignoring wrong types', () => {
  assert.deepEqual(readLibraryPrefs({ libraryOpen: true, libraryCardSize: 150 }), { libraryOpen: true, libraryCardSize: 150 });
  assert.deepEqual(readLibraryPrefs({}), { libraryOpen: false, libraryCardSize: DEFAULT_CARD_SIZE });
  assert.deepEqual(readLibraryPrefs({ libraryOpen: 'yes', libraryCardSize: 5 }), { libraryOpen: false, libraryCardSize: 70 });
});

test('libraryCrumbs: the root first, then each folder down to `path`; never above the root', () => {
  assert.deepEqual(libraryCrumbs(''), [{ name: '', path: '' }]);
  assert.deepEqual(libraryCrumbs('a/b'), [{ name: '', path: '' }, { name: 'a', path: 'a' }, { name: 'b', path: 'a/b' }]);
  assert.deepEqual(libraryCrumbs('a\\b'), [{ name: '', path: '' }, { name: 'a', path: 'a' }, { name: 'b', path: 'a/b' }]);
  for (const bad of ['..', '../x', 'a/../..', '/etc', 'C:/x']) assert.deepEqual(libraryCrumbs(bad), [{ name: '', path: '' }], bad);
});

test('parentFolder goes one folder up and stops at the root', () => {
  assert.equal(parentFolder('a/b'), 'a');
  assert.equal(parentFolder('a'), '');
  assert.equal(parentFolder(''), '');
  assert.equal(parentFolder('..'), '');
});

test('canvasArea is the window left of the open drawer', () => {
  assert.deepEqual(canvasArea({ width: 1280, height: 800 }, false), { width: 1280, height: 800 });
  assert.deepEqual(canvasArea({ width: 1280, height: 800 }, true), { width: 940, height: 800 });
  assert.deepEqual(canvasArea({ width: 300, height: 800 }, true), { width: 0, height: 800 });
});

test('folderName is the last name of a path, either separator', () => {
  assert.equal(folderName('/home/me/イラスト'), 'イラスト');
  assert.equal(folderName('C:\\Users\\me\\assets\\'), 'assets');
  assert.equal(folderName('/'), '/');
});

test('libraryTip: the name, then the description and the tags when there are any', () => {
  assert.equal(libraryTip(img('a.png', '', '', [])), 'a.png');
  assert.equal(libraryTip(img('ECS.png', '', 'AWS ecs用のアイコン', ['aws', 'コンテナ'])), 'ECS.png\nAWS ecs用のアイコン\nタグ: aws, コンテナ');
  assert.equal(libraryTip(img('b.svg', '', '', ['x'])), 'b.svg\nタグ: x');
});

test('libraryErrorText says each refusal in Japanese, naming the file when given', () => {
  for (const code of ['no-root', 'invalid', 'outside-root', 'not-found', 'too-large', 'broken-meta', 'failed']) {
    const text = libraryErrorText(code);
    assert.ok(text.length > 0 && /[ぁ-んァ-ン一-龯]/.test(text), code);
  }
  assert.match(libraryErrorText('too-large', 'big.png'), /20MB.*big\.png/);
  assert.equal(libraryErrorText('something-new'), libraryErrorText('failed'));
});
