import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, sizeFromDrag } from '../src/core/elements.js';
import { serialize, parse, DEFAULT_APP_STATE } from '../src/core/scene.js';

test('serialize then parse round-trips', () => {
  const els = [sizeFromDrag(createElement('rectangle', 0, 0), 0, 0, 50, 40), sizeFromDrag(createElement('arrow', 0, 0), 5, 5, 60, 70), { ...createElement('text', 1, 2), text: 'あ\nb', width: 20, height: 50 }];
  const r = parse(serialize(els, DEFAULT_APP_STATE)); assert.ok(r.ok); assert.deepEqual(r.elements, els);
  const raw = JSON.parse(serialize(els, DEFAULT_APP_STATE));
  assert.equal(raw.type, 'konai-draw'); assert.equal(raw.version, 1);
});
test('parse rejects garbage and foreign files without throwing', () => {
  assert.equal(parse('not json').ok, false); assert.equal(parse('{"type":"other","elements":[]}').ok, false);
  assert.equal(parse('{"type":"konai-draw","elements":5}').ok, false); assert.equal(parse('null').ok, false);
  assert.equal(parse('').ok, false); assert.equal(parse('[1,2]').ok, false);
  assert.equal(typeof parse('not json').error, 'string');
});
test('parse drops bad elements and fills missing style', () => {
  const r = parse(JSON.stringify({ type: 'konai-draw', version: 1, elements: [{ id: 'a', type: 'rectangle', x: 1, y: 2, width: 3, height: 4 }, { type: 'alien', x: 0, y: 0 }, { type: 'ellipse', x: 'no', y: 0 }, null, 7] }));
  assert.equal(r.elements.length, 1); assert.equal(r.elements[0].strokeColor, '#1e1e1e'); assert.deepEqual(r.appState, DEFAULT_APP_STATE);
  assert.ok(r.elements[0].seed > 0);
});
test('parse repairs linear and text elements with missing parts', () => {
  const r = parse(JSON.stringify({ type: 'konai-draw', elements: [{ type: 'line', x: 0, y: 0 }, { type: 'freedraw', x: 0, y: 0, points: [[0, 0], ['x', 1], [2, 3]] }, { type: 'text', x: 0, y: 0, text: 5 }, { type: 'rectangle', x: 0, y: 0, width: -5, height: null, opacity: 900, roughness: 'wild' }] }));
  assert.equal(r.ok, true);
  const byType = Object.fromEntries(r.elements.map((e) => [e.type, e]));
  assert.equal(byType.line, undefined);
  assert.deepEqual(byType.freedraw.points, [[0, 0], [2, 3]]);
  assert.equal(byType.text, undefined);
  assert.deepEqual([byType.rectangle.width, byType.rectangle.height, byType.rectangle.opacity, byType.rectangle.roughness], [5, 0, 100, 1]);
});
test('parse sanitizes appState', () => {
  const r = parse(JSON.stringify({ type: 'konai-draw', elements: [], appState: { zoom: 9999, scrollX: 'a', viewBackgroundColor: 42 } }));
  assert.deepEqual(r.appState, { viewBackgroundColor: '#ffffff', zoom: 30, scrollX: 0, scrollY: 0 });
});
