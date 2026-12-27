// Works on one file one after another: an older save never ends up over a newer one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTurns } from '../src/main/turns.ts';

/** A work that ends when it is told to. */
function gate<T>(value: T) {
  let open: (v: T) => void = () => undefined, fail: (err: Error) => void = () => undefined;
  const ended = new Promise<T>((ok, no) => { open = ok; fail = no; });
  return { ended, open: () => open(value), fail: () => fail(new Error('no')) };
}
const settle = () => new Promise((r) => setTimeout(r, 5));

test('two works on one name: the second begins when the first is over', async () => {
  const turns = createTurns(), log: string[] = [], a = gate('a');
  const first = turns.take('f', async () => { log.push('a begins'); const v = await a.ended; log.push('a ends'); return v; });
  const second = turns.take('f', async () => { log.push('b begins'); return 'b'; });
  await settle();
  assert.deepEqual(log, ['a begins']);
  a.open();
  assert.deepEqual([await first, await second], ['a', 'b']);
  assert.deepEqual(log, ['a begins', 'a ends', 'b begins']);
});

test('a work that fails does not hold up the next; another name waits for nothing', async () => {
  const turns = createTurns(), a = gate('a');
  const first = turns.take('f', () => a.ended);
  const second = turns.take('f', async () => 'b');
  assert.equal(await turns.take('g', async () => 'other'), 'other');
  a.fail();
  await assert.rejects(first);
  assert.equal(await second, 'b');
});

test('over: waits for the works asked for so far, and for none when there is none', async () => {
  const turns = createTurns(), a = gate('a');
  await turns.over('f');
  void turns.take('f', () => a.ended);
  let over = false;
  const waited = turns.over('f').then(() => { over = true; });
  await settle();
  assert.equal(over, false);
  a.open();
  await waited;
  assert.equal(over, true);
});
