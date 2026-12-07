import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from '../src/core/elements.ts';
import {
  readGroupIds, unitOf, unitMembers, expandToUnits, unitsFullyIn, selectedUnits, groupElements, ungroupElements,
  editingChain, remapGroupIds, groupExists, wholeGroups,
} from '../src/core/groups.ts';
import type { DrawElement } from '../src/core/types.ts';

const el = (id: string, groupIds?: string[]): DrawElement => ({ ...createElement('rectangle', 0, 0), id, width: 10, height: 10, ...(groupIds ? { groupIds } : {}) });
// a, b in g1 inside g2; c in g2; d alone.
const els = [el('a', ['g1', 'g2']), el('b', ['g1', 'g2']), el('c', ['g2']), el('d')];
const ids = (list: readonly DrawElement[]) => list.map((e) => e.id);
const sorted = (s: Iterable<string>) => [...s].sort();

test('the unit of an element: its outermost group, or the group just inside the one entered', () => {
  assert.deepEqual(unitOf(els[0], null), { kind: 'group', id: 'g2' });
  assert.deepEqual(unitOf(els[0], 'g2'), { kind: 'group', id: 'g1' });
  assert.deepEqual(unitOf(els[0], 'g1'), { kind: 'element', id: 'a' });
  assert.deepEqual(unitOf(els[2], 'g2'), { kind: 'element', id: 'c' });
  assert.deepEqual(unitOf(els[3], 'g2'), { kind: 'element', id: 'd' });
  assert.deepEqual(ids(unitMembers(els, { kind: 'group', id: 'g1' })), ['a', 'b']);
});

test('ids widened to whole units; group ids name their members', () => {
  assert.deepEqual(sorted(expandToUnits(els, ['a'], null)), ['a', 'b', 'c']);
  assert.deepEqual(sorted(expandToUnits(els, ['a'], 'g2')), ['a', 'b']);
  assert.deepEqual(sorted(expandToUnits(els, ['g1'], null)), ['a', 'b']);
  assert.deepEqual(sorted(expandToUnits(els, ['d', 'nope'], null)), ['d']);
});

test('a box takes a unit only when all of it is inside', () => {
  assert.deepEqual(sorted(unitsFullyIn(els, new Set(['a', 'b']), null)), []);
  assert.deepEqual(sorted(unitsFullyIn(els, new Set(['a', 'b', 'c', 'd']), null)), ['a', 'b', 'c', 'd']);
  assert.deepEqual(sorted(unitsFullyIn(els, new Set(['a', 'b']), 'g2')), ['a', 'b']);
  assert.deepEqual(selectedUnits(els, new Set(['a', 'b', 'c', 'd']), null), [{ kind: 'group', id: 'g2' }, { kind: 'element', id: 'd' }]);
});

test('grouping: the new id outside, or just inside the entered group; members brought together', () => {
  const [x, y, z, w] = [el('x'), el('y'), el('z'), el('w')];
  const out = groupElements([x, y, z, w], new Set(['x', 'z']), null, 'n');
  assert.deepEqual(ids(out), ['y', 'x', 'z', 'w']);
  assert.deepEqual(out.map((e) => e.groupIds ?? []), [[], ['n'], ['n'], []]);
  const inner = groupElements([el('p', ['g']), el('q', ['g']), el('r', ['g'])], new Set(['p', 'q']), 'g', 'n');
  assert.deepEqual(inner.map((e) => e.groupIds), [['n', 'g'], ['n', 'g'], ['g']]);
});

test('ungrouping takes the selected units\' groups away', () => {
  const out = ungroupElements(els, new Set(['a', 'b', 'c']), null);
  assert.deepEqual(out.map((e) => e.groupIds ?? []), [['g1'], ['g1'], [], []]);
  const inner = ungroupElements(els, new Set(['a', 'b']), 'g2');
  assert.deepEqual(inner.map((e) => e.groupIds ?? []), [['g2'], ['g2'], ['g2'], []]);
  assert.ok(groupExists(els, 'g1') && !groupExists(out, 'g2'));
  assert.deepEqual(editingChain(els, 'g1'), ['g1', 'g2']);
  assert.deepEqual(editingChain(els, null), []);
});

test('copies: whole groups get new ids, partial ones are dropped, the entered chain is added', () => {
  let n = 0;
  const gen = () => `new${++n}`;
  const ab = new Set(['a', 'b']);
  assert.deepEqual(sorted(wholeGroups(els, ab)), ['g1']);
  const once = remapGroupIds([els[0], els[1]], wholeGroups(els, ab), [], gen);
  assert.deepEqual(once.map((e) => e.groupIds), [['new1'], ['new1']]);
  const twice = remapGroupIds([els[0], els[1]], wholeGroups(els, ab), [], gen);
  assert.deepEqual(twice.map((e) => e.groupIds), [['new2'], ['new2']]);
  const inside = remapGroupIds([els[0]], wholeGroups(els, new Set(['a'])), ['g1', 'g2'], gen);
  assert.deepEqual(inside.map((e) => e.groupIds), [['g1', 'g2']]);
  const whole = remapGroupIds(els.slice(0, 3), wholeGroups(els, new Set(['a', 'b', 'c'])), [], gen);
  assert.deepEqual(whole.map((e) => e.groupIds), [['new3', 'new4'], ['new3', 'new4'], ['new4']]);
  assert.equal(remapGroupIds([els[3]], new Set(), [], gen)[0].groupIds, undefined);
});

test('group ids read from a file: strings only, no repeats, at most 20', () => {
  assert.deepEqual(readGroupIds('x'), []);
  assert.deepEqual(readGroupIds(['a', '', 'a', 3, 'b']), ['a', 'b']);
  assert.equal(readGroupIds(Array.from({ length: 50 }, (_, i) => `g${i}`)).length, 20);
});

// Before groups were indexed this took seconds (each member looked up through the whole drawing); it takes
// milliseconds now, and a few hundred when every test file runs at once.
test('choosing in a big drawing stays quick, with or without groups', () => {
  const many = Array.from({ length: 10000 }, (_, i) => el(`e${i}`, i % 3 === 0 ? [`g${Math.floor(i / 30)}`] : undefined));
  const plain = Array.from({ length: 10000 }, (_, i) => el(`p${i}`));
  const t0 = performance.now();
  expandToUnits(many, many.map((e) => e.id), null);
  unitsFullyIn(many, new Set(many.map((e) => e.id)), null);
  expandToUnits(plain, plain.map((e) => e.id), null);
  unitsFullyIn(plain, new Set(plain.map((e) => e.id)), null);
  assert.ok(performance.now() - t0 < 2000, `${Math.round(performance.now() - t0)} ms`);
});
