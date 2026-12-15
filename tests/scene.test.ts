import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, createImageElement, sizeFromDrag } from '../src/core/elements.ts';
import { serialize, parse, DEFAULT_APP_STATE } from '../src/core/scene.ts';
import type { ParseResult } from '../src/core/scene.ts';
import type { FreedrawElement, StylePatch } from '../src/core/types.ts';

// These tests read the result without checking `ok` first; the casts say which kind they expect.
type Ok = Extract<ParseResult, { ok: true }>;
type Failed = Extract<ParseResult, { ok: false }>;

test('serialize then parse round-trips', () => {
  const els = [sizeFromDrag(createElement('rectangle', 0, 0), 0, 0, 50, 40), sizeFromDrag(createElement('arrow', 0, 0), 5, 5, 60, 70), { ...createElement('text', 1, 2), text: 'あ\nb', width: 20, height: 50 }];
  const r = parse(serialize(els, DEFAULT_APP_STATE)); assert.ok(r.ok); assert.deepEqual(r.elements, els);
  const raw = JSON.parse(serialize(els, DEFAULT_APP_STATE));
  assert.equal(raw.type, 'konai-draw'); assert.equal(raw.version, 2);
});
test('parse rejects garbage and foreign files without throwing', () => {
  assert.equal(parse('not json').ok, false); assert.equal(parse('{"type":"other","elements":[]}').ok, false);
  assert.equal(parse('{"type":"konai-draw","elements":5}').ok, false); assert.equal(parse('null').ok, false);
  assert.equal(parse('').ok, false); assert.equal(parse('[1,2]').ok, false);
  assert.equal(typeof (parse('not json') as Failed).error, 'string');
});
test('parse drops bad elements and fills missing style', () => {
  const r = parse(JSON.stringify({ type: 'konai-draw', version: 1, elements: [{ id: 'a', type: 'rectangle', x: 1, y: 2, width: 3, height: 4 }, { type: 'alien', x: 0, y: 0 }, { type: 'ellipse', x: 'no', y: 0 }, null, 7] })) as Ok;
  assert.equal(r.elements.length, 1); assert.equal(r.elements[0].strokeColor, '#1e1e1e'); assert.deepEqual(r.appState, DEFAULT_APP_STATE);
  assert.ok(r.elements[0].seed > 0);
});
test('parse repairs linear and text elements with missing parts', () => {
  const r = parse(JSON.stringify({ type: 'konai-draw', elements: [{ type: 'line', x: 0, y: 0 }, { type: 'freedraw', x: 0, y: 0, points: [[0, 0], ['x', 1], [2, 3]] }, { type: 'text', x: 0, y: 0, text: 5 }, { type: 'rectangle', x: 0, y: 0, width: -5, height: null, opacity: 900, roughness: 'wild' }] }));
  assert.equal(r.ok, true);
  const byType = Object.fromEntries(r.elements.map((e) => [e.type, e]));
  assert.equal(byType.line, undefined);
  assert.deepEqual((byType.freedraw as FreedrawElement).points, [[0, 0], [2, 3]]);
  assert.equal(byType.text, undefined);
  assert.deepEqual([byType.rectangle.width, byType.rectangle.height, byType.rectangle.opacity, byType.rectangle.roughness], [5, 0, 100, 1]);
});
test('parse sanitizes appState', () => {
  const r = parse(JSON.stringify({ type: 'konai-draw', elements: [], appState: { zoom: 9999, scrollX: 'a', viewBackgroundColor: 42 } })) as Ok;
  assert.deepEqual(r.appState, { viewBackgroundColor: '#ffffff', zoom: 30, scrollX: 0, scrollY: 0 });
});
test('serialize writes version 2 and only referenced files', () => {
  const img = createImageElement('f1', 0, 0, 10, 10);
  const files = { f1: { mimeType: 'image/png', dataURL: 'data:image/png;base64,AA==' }, f2: { mimeType: 'image/png', dataURL: 'data:image/png;base64,AQ==' } };
  const raw = JSON.parse(serialize([img, { ...img, id: 'x' }], DEFAULT_APP_STATE, files));
  assert.equal(raw.version, 2); assert.deepEqual(Object.keys(raw.files), ['f1']);
  const r = parse(JSON.stringify(raw)) as Ok; assert.deepEqual(r.files, { f1: files.f1 }); assert.equal(r.elements.length, 2);
  assert.deepEqual(r.elements[0], img);
});
test('version 1 files without files still open', () => {
  const r = parse(JSON.stringify({ type: 'konai-draw', version: 1, elements: [] }));
  assert.ok(r.ok); assert.deepEqual(r.files, {});
  assert.deepEqual((parse(JSON.stringify({ type: 'konai-draw', elements: [], files: [1] })) as Ok).files, {});
});
test('parse drops bad file entries and bad image elements', () => {
  const r = parse(JSON.stringify({ type: 'konai-draw', version: 2,
    elements: [{ type: 'image', x: 0, y: 0, width: 10, height: 10, fileId: 'ok' }, { type: 'image', x: 0, y: 0, width: 10, height: 10 },
      { type: 'image', x: 0, y: 0, width: 0, height: 10, fileId: 'ok' }, { type: 'image', x: 0, y: 0, width: 10, height: 10, fileId: 'gone' }],
    files: { ok: { mimeType: 'image/png', dataURL: 'data:image/png;base64,AA==' }, bmp: { mimeType: 'image/bmp', dataURL: 'data:image/bmp;base64,AA==' },
      liar: { mimeType: 'image/png', dataURL: 'data:text/html;base64,AA==' }, notdata: { mimeType: 'image/png', dataURL: 'http://x/a.png' }, junk: 5,
      svg: { mimeType: 'image/svg+xml', dataURL: 'data:image/svg+xml,%3Csvg%3E' } } })) as Ok;
  assert.deepEqual(Object.keys(r.files), ['ok', 'svg']);
  assert.deepEqual(r.elements.map((e: { type: string; fileId?: string }) => e.fileId), ['ok', 'gone']);
});
test('parse keeps known fonts and repairs missing or unknown ones', () => {
  const t = (o: Record<string, unknown>) => ({ type: 'text', x: 0, y: 0, text: 'あ', ...o });
  const r = parse(JSON.stringify({ type: 'konai-draw', elements: [t({ fontFamily: 'zen-kurenaido' }), t({}), t({ fontFamily: 'Comic Sans' }), t({ fontFamily: 3 }), { type: 'rectangle', x: 0, y: 0, width: 5, height: 5, fontFamily: 'yomogi' }] })) as Ok;
  assert.deepEqual(r.elements.map((e: StylePatch) => e.fontFamily), ['zen-kurenaido', 'yusei-magic', 'yusei-magic', 'yusei-magic', undefined]);
});

test('groups are kept in the file, as each element\'s last field; none is not written', () => {
  const a = { ...createElement('rectangle', 0, 0), id: 'a', groupIds: ['g1', 'g2'] };
  const b = { ...createElement('rectangle', 0, 0), id: 'b', groupIds: [] };
  const text = serialize([a, b], DEFAULT_APP_STATE);
  const r = parse(text);
  assert.ok(r.ok);
  assert.deepEqual(r.elements[0].groupIds, ['g1', 'g2']);
  assert.equal(Object.keys(r.elements[0]).at(-1), 'groupIds');
  assert.equal('groupIds' in r.elements[1], false);
  const bad = parse(text.replace(/"groupIds": \[[^\]]*\]/, '"groupIds": "x"'));
  assert.ok(bad.ok && !('groupIds' in bad.elements[0]));
});

// ---- key (a lasting name) and the diagram's direction ----

const keyed = (keys: unknown[]) => JSON.stringify({ type: 'konai-draw', version: 2, elements: keys.map((key, i) => ({ id: `e${i}`, type: 'rectangle', x: i, y: 0, width: 10, height: 10, seed: i + 1, key })) });

test('key: kept when valid, dropped when not', () => {
  const r = parse(keyed(['api', 'データベース', 'a b', 'a>b', '', 'x'.repeat(65), 42, 'x'.repeat(64), 'tab\there'])) as Ok;
  assert.deepEqual(r.elements.map((el) => el.key), ['api', 'データベース', undefined, 'a>b', undefined, undefined, undefined, 'x'.repeat(64), undefined]);
  assert.ok(!('key' in r.elements[2]), 'a dropped key leaves no field');
});
test('key: the first of a repeated key keeps it', () => {
  const r = parse(keyed(['api', 'api', 'db', 'api'])) as Ok;
  assert.deepEqual(r.elements.map((el) => el.key), ['api', undefined, 'db', undefined]);
});
test('key: a file with a repeated or bad key saves as it was read; one without keys reads as before', () => {
  const first = parse(keyed(['api', 'api', 'a b', 'db'])) as Ok;
  const again = parse(serialize(first.elements, first.appState)) as Ok;
  assert.deepEqual(again.elements, first.elements);
  const plain = parse(keyed([undefined, undefined])) as Ok;
  assert.ok(plain.elements.every((el) => !('key' in el)));
  // A key is the element's last field, after its groups.
  const grouped = parse(JSON.stringify({ type: 'konai-draw', elements: [{ id: 'a', type: 'rectangle', x: 0, y: 0, width: 1, height: 1, key: 'k', groupIds: ['g'] }] })) as Ok;
  assert.deepEqual(Object.keys(grouped.elements[0]).slice(-2), ['groupIds', 'key']);
});
test('diagramDirection: kept when one of the four, left out otherwise; written back as read', () => {
  const read = (appState: unknown) => (parse(JSON.stringify({ type: 'konai-draw', elements: [], appState })) as Ok).appState;
  for (const d of ['TB', 'LR', 'BT', 'RL']) assert.equal(read({ diagramDirection: d }).diagramDirection, d);
  for (const bad of ['down', '', 3, null]) assert.ok(!('diagramDirection' in read({ diagramDirection: bad })), String(bad));
  assert.deepEqual(read({}), DEFAULT_APP_STATE, 'an old file has none');
  const text = serialize([], { ...DEFAULT_APP_STATE, diagramDirection: 'LR' });
  assert.equal(JSON.parse(text).appState.diagramDirection, 'LR');
  assert.equal((parse(text) as Ok).appState.diagramDirection, 'LR');
  assert.ok(!('diagramDirection' in JSON.parse(serialize([], DEFAULT_APP_STATE)).appState));
});

test('shape: kept on a rectangle when it is one of the eight, dropped otherwise; an old file has none', () => {
  const file = (els: unknown[]) => parse(JSON.stringify({ type: 'konai-draw', version: 2, elements: els })) as Ok;
  const el = (type: string, shape: unknown, id: string) => ({ id, type, x: 0, y: 0, width: 100, height: 60, seed: 1, shape });
  const r = file([el('rectangle', 'cylinder', 'a'), el('rectangle', 'star', 'b'), el('rectangle', 'rectangle', 'c'), el('rectangle', 7, 'd'), el('ellipse', 'cloud', 'e'), el('diamond', 'pill', 'f'), el('rectangle', undefined, 'g'), el('rectangle', 'pill', 'h')]);
  const shapes = r.elements.map((e) => ('shape' in e ? e.shape : undefined));
  assert.deepEqual(shapes, ['cylinder', undefined, undefined, undefined, undefined, undefined, undefined, 'pill']);
  assert.ok(r.elements.slice(1, 7).every((e) => !('shape' in e)), 'a dropped shape leaves no field');
  assert.deepEqual(r.elements.map((e) => e.type), ['rectangle', 'rectangle', 'rectangle', 'rectangle', 'ellipse', 'diamond', 'rectangle', 'rectangle']);
  const again = parse(serialize(r.elements, r.appState)) as Ok;
  assert.deepEqual(again.elements, r.elements);
});
