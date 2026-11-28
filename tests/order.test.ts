import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bringToFront, sendToBack, bringForward, sendBackward, canRaise, canLower } from '../src/core/order.ts';

const ids = (s: string) => new Set(s.split(''));
const order = (els: readonly { id: string }[]) => els.map((e) => e.id).join('');
const els = 'abcde'.split('').map((id) => ({ id }));

test('bring to front keeps the picked ones in order', () => assert.equal(order(bringToFront(els, ids('bd'))), 'acebd'));
test('send to back keeps the picked ones in order', () => assert.equal(order(sendToBack(els, ids('bd'))), 'bdace'));
test('forward moves each picked one above its next neighbour', () => assert.equal(order(bringForward(els, ids('bd'))), 'acbed'));
test('forward leaves a block already on top alone', () => assert.equal(order(bringForward(els, ids('de'))), 'abcde'));
test('backward moves each picked one below its previous neighbour', () => assert.equal(order(sendBackward(els, ids('bd'))), 'badce'));
test('backward leaves a block already at the bottom alone', () => assert.equal(order(sendBackward(els, ids('ab'))), 'abcde'));
test('reordering does not touch the input array', () => {
  bringForward(els, ids('a')); sendToBack(els, ids('e'));
  assert.equal(order(els), 'abcde');
});
test('can raise / lower', () => {
  assert.equal(canRaise(els, ids('de')), false); assert.equal(canRaise(els, ids('ce')), true);
  assert.equal(canLower(els, ids('ab')), false); assert.equal(canLower(els, ids('ac')), true);
  assert.equal(canRaise(els, new Set()), false); assert.equal(canLower(els, new Set()), false);
});
test('nothing can move when everything is picked', () => {
  assert.equal(canRaise(els, ids('abcde')), false);
  assert.equal(canLower(els, ids('abcde')), false);
});
