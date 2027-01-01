import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createScratchpadList } from '../src/core/scratchpadList.ts';
import type { ScratchpadCard, ScratchpadStore } from '../src/core/scratchpadList.ts';

/** A store in memory whose reading of the list can be held back (as a slow disk's), answering with what it held when it was asked. */
function slowStore(count: number) {
  let kept: ScratchpadCard[] = Array.from({ length: count }, (_v, i) => ({ id: `item${String(i).padStart(2, '0')}`, thumb: `thumb${i}` }));
  let n = count, lists = 0;
  const held: (() => void)[] = [];
  let holding = false;
  const store: ScratchpadStore = {
    async list() {
      lists++;
      const answer = [...kept];
      if (holding) await new Promise<void>((go) => held.push(go));
      return answer;
    },
    async add(_text, thumb) {
      const id = `item${String(n++).padStart(2, '0')}`;
      kept = [...kept, { id, thumb }];
      return { ok: true, id };
    },
    async remove(id) {
      kept = kept.filter((c) => c.id !== id);
      return { ok: true };
    },
  };
  return { store, hold: () => { holding = true; }, go: () => { holding = false; for (const g of held.splice(0)) g(); }, kept: () => kept.map((c) => c.id), lists: () => lists };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test('the list is what the store holds, in its order', async () => {
  const s = slowStore(32);
  let changes = 0;
  const list = createScratchpadList(s.store, () => { changes++; });
  await list.load();
  assert.deepEqual(list.cards().map((c) => c.id), s.kept());
  assert.equal(list.cards()[3].thumb, 'thumb3');
  assert.ok(changes >= 1);
});

test('an item kept while the list is being read is the last of the whole list: none is missing', async () => {
  const s = slowStore(32);
  const list = createScratchpadList(s.store, () => {});
  s.hold();
  const reading = list.load();
  await tick();
  const keeping = list.add('text', 'new');
  await tick();
  s.go();
  const [, res] = await Promise.all([reading, keeping]);
  assert.ok(res.ok);
  assert.equal(list.cards().length, 33);
  assert.deepEqual(list.cards().map((c) => c.id), s.kept());
  assert.deepEqual(list.cards().at(-1), { id: res.id, thumb: 'new' });
});

test('an item taken away while the list is being read is gone, and the others are all there', async () => {
  const s = slowStore(32);
  const list = createScratchpadList(s.store, () => {});
  await list.load();
  s.hold();
  const reading = list.load();
  await tick();
  const removing = list.remove('item05');
  await tick();
  s.go();
  await Promise.all([reading, removing]);
  assert.equal(list.cards().length, 31);
  assert.deepEqual(list.cards().map((c) => c.id), s.kept());
});

test('the list read twice at once, with an item kept between: the list is whole', async () => {
  const s = slowStore(3);
  const list = createScratchpadList(s.store, () => {});
  s.hold();
  const a = list.load(), b = list.load();
  await tick();
  const keeping = list.add('text', null);
  s.go();
  await Promise.all([a, b, keeping]);
  assert.deepEqual(list.cards().map((c) => c.id), s.kept());
  assert.equal(list.cards().length, 4);
});

test('a store that fails leaves the list as it was, and says why', async () => {
  const s = slowStore(2);
  const list = createScratchpadList({ ...s.store, list: async () => { throw new Error('no disk'); }, add: async () => ({ ok: false, error: 'full' }), remove: async () => { throw new Error('held'); } }, () => {});
  const ok = createScratchpadList(s.store, () => {});
  await ok.load();
  await list.load();
  assert.deepEqual(list.cards(), []);
  assert.deepEqual(await list.add('text', null), { ok: false, error: 'full' });
  assert.deepEqual(await list.remove('item00'), { ok: false, error: 'held' });
  assert.equal(ok.cards().length, 2);
});

test('a card gets its picture, or is taken off the list alone', async () => {
  const s = slowStore(3);
  let changes = 0;
  const list = createScratchpadList(s.store, () => { changes++; });
  await list.load();
  changes = 0;
  list.setThumb('item01', 'made');
  list.setThumb('item01', 'made');
  list.setThumb('nobody', 'made');
  assert.equal(list.cards()[1].thumb, 'made');
  assert.equal(changes, 1);
  list.drop('item02');
  list.drop('item02');
  assert.deepEqual(list.cards().map((c) => c.id), ['item00', 'item01']);
  assert.equal(changes, 2);
  assert.equal(s.kept().length, 3);
});
