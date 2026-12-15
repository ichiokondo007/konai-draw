import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from '../src/core/elements.ts';
import { TAG_HEIGHT, placeTags, tagSize, tagTable, tagTexts, taggedElements } from '../src/core/idTags.ts';
import type { IdTag } from '../src/core/idTags.ts';
import { parse } from '../src/core/scene.ts';
import { makeSample } from './fixtures/makeAllElements.ts';
import type { Box, DrawElement, LinearElement } from '../src/core/types.ts';

const measure = (t: string) => [...t].length * 7.2;
const rect = (id: string, x: number, y: number, w = 160, h = 80, o: Partial<DrawElement> = {}): DrawElement => ({ ...createElement('rectangle', x, y), id, width: w, height: h, ...o } as DrawElement);
const line = (id: string, x: number, y: number, dx: number, dy: number, o: Partial<LinearElement> = {}): LinearElement => ({ ...createElement('arrow', x, y), id, points: [[0, 0], [dx, dy]], width: Math.abs(dx), height: Math.abs(dy), ...o });
const VIEW = { origin: [0, 0] as [number, number], scale: 1, width: 2000, height: 2000 };
const place = (els: readonly DrawElement[], view = VIEW, avoid: readonly Box[] = []): IdTag[] => placeTags(els, tagTexts(els), view, measure, avoid);
const overlap = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const tagOf = (tags: readonly IdTag[], id: string): IdTag => {
  const t = tags.find((x) => x.id === id);
  assert.ok(t, `no tag for ${id}`);
  return t;
};

test('tag texts: the key, else the start of the id, long enough to be one element only', () => {
  const long = 'k'.repeat(30);
  const els = [rect('abcd1111aaaaaaaa', 0, 0), rect('abcd2222bbbbbbbb', 300, 0), rect('wxyz0000cccccccc', 600, 0), rect('qqqq0000dddddddd', 0, 300, 160, 80, { key: 'api' }), rect('rrrr0000eeeeeeee', 300, 300, 160, 80, { key: long }), rect('apiX0000ffffffff', 600, 300)];
  const t = tagTexts(els);
  assert.deepEqual(els.map((el) => t.get(el.id)), ['abcd1', 'abcd2', 'wxyz', 'api', `${'k'.repeat(23)}…`, 'apiX']);
  assert.deepEqual([...tagTexts(els)], [...t], 'the same every time');
  // An id that starts with another element's key, or is a key itself, is not shown as that key.
  const clashing = [rect('wxyz0000cccccccc', 0, 0), rect('other000dddddddd', 300, 0, 160, 80, { key: 'wxyz' }), rect('wxyz0000', 600, 0)];
  const clash = tagTexts(clashing);
  assert.deepEqual(clashing.map((el) => clash.get(el.id)), ['wxyz0000c', 'wxyz', 'wxyz0000']);
  assert.equal(new Set(clash.values()).size, 3);
  // A short id is shown whole.
  assert.equal(tagTexts([rect('ab', 0, 0)]).get('ab'), 'ab');
});

test('one tag for every kind of element', () => {
  const read = parse(makeSample());
  assert.ok(read.ok);
  if (!read.ok) return;
  const tags = place(read.elements, { origin: [-2000, -2000], scale: 1, width: 6000, height: 6000 });
  assert.equal(tags.length, read.elements.length);
  assert.deepEqual(tags.map((t) => t.id).sort(), read.elements.map((el) => el.id).sort());
  assert.equal(new Set(tags.map((t) => t.text)).size, tags.length, 'no two elements share a tag text');
  assert.ok(tags.some((t) => t.text === 'sample-key'));
  assert.equal(new Set(read.elements.map((el) => el.type)).size, 16, 'the sample has every kind');
});

test("a box's tag sits above its top-left corner; a line's beside its middle; the size does not follow the scale", () => {
  const els = [rect('boxA0000aaaaaaaa', 100, 100), line('lineB000bbbbbbbb', 100, 400, 300, 0), line('lineC000cccccccc', 600, 100, 0, 300)];
  const [a, b, c] = place(els);
  assert.deepEqual([a.text, a.x, a.y, a.width, a.height], ['boxA', 100, 100 - TAG_HEIGHT, 4 * 7.2 + 8, TAG_HEIGHT]);
  assert.deepEqual(a.at, [100, 100]);
  assert.deepEqual(b.at, [250, 400]);
  assert.ok(b.y + b.height <= 400 && b.x < 250 && b.x + b.width > 250, 'above a level line, centred on its middle');
  assert.deepEqual(c.at, [600, 250]);
  assert.ok(c.x >= 600 && c.y < 250 && c.y + c.height > 250, 'right of an upright line');
  const half = place(els, { ...VIEW, scale: 0.5 });
  assert.deepEqual([half[0].x, half[0].y, half[0].width, half[0].height], [50, 50 - TAG_HEIGHT, a.width, TAG_HEIGHT]);
  assert.deepEqual(half[1].at, [125, 200]);
  // A picture whose (0, 0) is another place of the scene.
  assert.deepEqual(place(els, { origin: [90, 60], scale: 2, width: 2000, height: 2000 })[0].at, [20, 80]);
  // A drawing small enough to be drawn at twice its size gets tags a quarter bigger; the rest 12 px text in 16 px.
  assert.deepEqual([tagSize(2), tagSize(1.5), tagSize(1.49), tagSize(1), tagSize(0.2)], [1.25, 1.25, 1, 1, 1]);
  const big = placeTags(els, tagTexts(els), { ...VIEW, scale: 2 }, (t) => measure(t) * 1.25, [], 1.25)[0];
  assert.deepEqual([big.x, big.y, big.width, big.height], [200, 200 - 20, (4 * 7.2 + 8) * 1.25, 20]);
  // A turned box: the corner of its outer box.
  const turned = place([rect('turn0000aaaaaaaa', 100, 100, 200, 100, { angle: Math.PI / 2 })])[0];
  assert.deepEqual(turned.at.map(Math.round), [150, 50]);
});

test('tags keep clear of each other, of labels and of other boxes', () => {
  const crowd: DrawElement[] = [];
  for (let i = 0; i < 12; i++) crowd.push(rect(`n${String(i).padStart(3, '0')}xxxxyyyyzzzz`, (i % 4) * 70, Math.floor(i / 4) * 60 + 40, 60, 40));
  const tags = place(crowd);
  for (const p of tags) for (const q of tags) if (p.id < q.id) assert.ok(!overlap(p, q), `${p.text} and ${q.text} overlap`);
  // A box right above another: the lower one's tag does not lie on the upper box.
  const stacked = place([rect('up000000aaaaaaaa', 100, 100, 160, 80), rect('down0000bbbbbbbb', 100, 185, 160, 80)]);
  assert.ok(!overlap(tagOf(stacked, 'down0000bbbbbbbb'), { x: 100, y: 100, width: 160, height: 80 }));
  // A label's box is kept free.
  const label = { x: 220, y: 380, width: 60, height: 18 };
  const beside = place([line('lineB000bbbbbbbb', 100, 400, 300, 0)], VIEW, [label])[0];
  assert.ok(!overlap(beside, label));
  // A frame holding a box: the box's tag may lie in the frame (it is the frame's inside), not on the frame's tag.
  const framed = place([rect('frame000aaaaaaaa', 0, 100, 400, 300), rect('inner000bbbbbbbb', 24, 124, 160, 80)]);
  assert.ok(!overlap(framed[0], framed[1]));
  assert.deepEqual([tagOf(framed, 'inner000bbbbbbbb').x, tagOf(framed, 'inner000bbbbbbbb').y], [24, 124 - TAG_HEIGHT]);
});

test('tags stay inside the picture', () => {
  const els = [rect('edge0000aaaaaaaa', 0, 0, 100, 50), rect('far00000bbbbbbbb', 380, 270, 20, 30, { key: 'a-rather-long-key-name' }), line('lineB000bbbbbbbb', 0, 299, 400, 0)];
  for (const t of place(els, { origin: [0, 0], scale: 1, width: 400, height: 300 })) {
    assert.ok(t.x >= 0 && t.y >= 0 && t.x + t.width <= 400 && t.y + t.height <= 300, `${t.text}: ${t.x}, ${t.y}`);
  }
});

test('region: only what meets it is tagged', () => {
  const els = [rect('in000000aaaaaaaa', 0, 0), rect('edge0000bbbbbbbb', 450, 0), rect('out00000cccccccc', 900, 0), line('lineB000bbbbbbbb', 100, 600, 100, 0)];
  assert.deepEqual(taggedElements(els, { x: 0, y: 0, width: 500, height: 300 }).map((el) => el.id), ['in000000aaaaaaaa', 'edge0000bbbbbbbb']);
  assert.equal(taggedElements(els, null).length, 4);
});

test('the table: what to write in operations for each tag', () => {
  const els: DrawElement[] = [
    rect('k3Jd9aLmQ2xPz7Yw', 0, 0, 160, 80, { key: 'api', labels: { center: 'API\nserver' }, groupIds: ['inner', 'outer'] } as Partial<DrawElement>),
    { ...createElement('text', 0, 200), id: '0KZTBWbgAKf9xeuw', text: `${'t'.repeat(40)}`, width: 10, height: 10 },
    line('a81LmQ2xPz7Ywk3J', 0, 400, 100, 0, { key: 'ws1>mongo', label: 'reads' }),
    rect('plain000aaaaaaaa', 300, 0),
  ];
  const rows = tagTable(els, tagTexts(els)).split('\n').map((r) => r.split('\t'));
  assert.deepEqual(rows[0], ['tag', 'use', 'type', 'text', 'group']);
  assert.deepEqual(rows[1], ['api', 'api', 'rectangle', 'API', 'outer']);
  assert.deepEqual(rows[2], ['0KZT', '0KZTBWbgAKf9xeuw', 'text', 't'.repeat(30), '']);
  assert.deepEqual(rows[3], ['ws1>mongo', 'ws1>mongo', 'arrow', 'reads', '']);
  assert.deepEqual(rows[4], ['plai', 'plain000aaaaaaaa', 'rectangle', '', '']);
  assert.equal(rows.length, 5);
});
