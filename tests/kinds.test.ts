// The diagram kinds: sequence and ER through the operations — what they make, how they are laid out, what
// giving them again changes, what the drawing remembers of them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { endPoints } from '../src/core/bindings.ts';
import { approxMeasure } from '../src/mcp/measure.ts';
import type { DrawElement, LinearElement, TableElement } from '../src/core/types.ts';
import type { KindRecord } from '../src/core/kinds.ts';

const ctx = (more: Partial<OpsContext> = {}): OpsContext => ({ measure: approxMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', ...more });
const run = (els: readonly DrawElement[], ops: unknown[], c: OpsContext = ctx()) => { const r = applyOps(els, ops, c); if (!r.ok) throw new Error(`${r.index}: ${r.error}`); return r; };
const refused = (els: readonly DrawElement[], ops: unknown[]): string => { const r = applyOps(els, ops, ctx()); assert.equal(r.ok, false); return r.ok ? '' : r.error; };
const key = (els: readonly DrawElement[], k: string): DrawElement => { const el = els.find((e) => e.key === k); assert.ok(el, `no ${k}`); return el; };
const line = (els: readonly DrawElement[], k: string): LinearElement => { const el = key(els, k); assert.ok(el.type === 'line' || el.type === 'arrow', k); return el as LinearElement; };
const table = (els: readonly DrawElement[], k: string): TableElement => { const el = key(els, k); assert.ok(el.type === 'table', k); return el as TableElement; };

const LOGIN = { op: 'sequence',
  actors: [{ key: 'user', label: '利用者', shape: 'person' }, { key: 'web', label: 'Web' }, { key: 'api', label: 'API' }, { key: 'db', label: 'DB', shape: 'cylinder' }],
  messages: [
    { from: 'user', to: 'web', label: 'ログイン画面を開く' }, { from: 'web', to: 'api', label: '認証を依頼' }, { from: 'api', to: 'db', label: '利用者を検索' },
    { from: 'db', to: 'api', label: '利用者の情報', kind: 'reply' }, { from: 'api', to: 'api', label: 'トークンを作る' }, { from: 'api', to: 'web', label: '結果', kind: 'reply', key: 'result' }] };

test('sequence: actors in a row, a lifeline under each, messages level and in order from the top; no warnings', () => {
  const r = run([], [LOGIN]);
  assert.deepEqual(r.warnings, []);
  const els = r.elements;
  const actors = ['user', 'web', 'api', 'db'].map((k) => key(els, k));
  assert.ok(actors.every((a, i) => i === 0 || a.x > actors[i - 1].x + actors[i - 1].width), 'left to right, apart');
  assert.deepEqual([actors[0].type, (actors[0] as { shape?: string }).shape, (actors[3] as { shape?: string }).shape], ['rectangle', 'person', 'cylinder']);
  for (const a of actors) {
    const life = line(els, `${a.key}.life`);
    assert.equal(life.strokeStyle, 'dashed');
    assert.equal(life.startBinding?.elementId, a.id, 'tied under its actor');
    const [top, bottom] = endPoints(life);
    assert.ok(Math.abs(top[0] - (a.x + a.width / 2)) < 1 && Math.abs(bottom[0] - top[0]) < 1 && bottom[1] > top[1] + 200, 'straight down');
  }
  const ys: number[] = [];
  for (const k of ['m1', 'm2', 'm3', 'm4', 'result']) {
    const m = line(els, k);
    const [a, b] = endPoints(m);
    assert.ok(Math.abs(a[1] - b[1]) < 0.5, `${k} is level`);
    assert.ok(m.startBinding && m.endBinding, `${k} is tied at both ends`);
    ys.push(a[1]);
  }
  // The message to itself takes its own turn between the fourth and the last.
  const self = line(els, 'm5');
  assert.ok(self.label === 'トークンを作る' && self.y > ys[3] && self.y < ys[4]);
  assert.ok(ys.every((y, i) => i === 0 || y > ys[i - 1] + 20), 'from the top in order');
  const m1 = line(els, 'm1'), m4 = line(els, 'm4');
  assert.deepEqual([m1.label, m1.strokeStyle, m1.endArrowhead, m4.strokeStyle], ['ログイン画面を開く', 'solid', 'triangle', 'dashed']);
  assert.equal(m1.startBinding?.elementId, key(els, 'user.life').id);
  assert.equal(m4.endBinding?.elementId, key(els, 'api.life').id);
  // The drawing is told what was made of it.
  const kinds = r.kinds as KindRecord[];
  assert.deepEqual(kinds.map((k) => [k.key, k.kind]), [['sequence', 'sequence']]);
  assert.deepEqual((kinds[0].spec as { actors: unknown[] }).actors.length, 4);
});

test('sequence given again: what is there stays the same element, a message put in the middle moves the later ones down, one taken out is gone', () => {
  const first = run([], [LOGIN]);
  const more = { ...LOGIN, actors: [...LOGIN.actors.slice(0, 3), { key: 'cache', label: 'キャッシュ' }, LOGIN.actors[3]],
    messages: [...LOGIN.messages.slice(0, 2), { from: 'api', to: 'cache', label: 'セッションを見る', key: 'peek' }, ...LOGIN.messages.slice(2)] };
  const second = run(first.elements, [more], ctx({ kinds: first.kinds }));
  assert.deepEqual(second.warnings, []);
  for (const k of ['user', 'web', 'api', 'db', 'user.life', 'result', 'm1', 'm2']) assert.equal(key(second.elements, k).id, key(first.elements, k).id, `${k} is the same element`);
  const y = (k: string) => endPoints(line(second.elements, k))[0][1];
  assert.ok(y('m2') < y('peek') && y('peek') < y('m3') && y('m3') < y('result'));
  assert.ok(key(second.elements, 'cache').x > key(second.elements, 'api').x && key(second.elements, 'db').x > key(second.elements, 'cache').x, 'the new actor stands where it was written');
  assert.equal(line(second.elements, 'm3').label, '利用者を検索');
  // Fewer messages: the numbered ones past the end are gone; the lifelines are shorter.
  const less = run(second.elements, [{ ...LOGIN, messages: LOGIN.messages.slice(0, 2) }], ctx({ kinds: second.kinds }));
  assert.equal(less.elements.some((e) => e.key === 'm3' || e.key === 'result' || e.key === 'peek'), false);
  assert.ok(endPoints(line(less.elements, 'user.life'))[1][1] < endPoints(line(second.elements, 'user.life'))[1][1]);
  assert.deepEqual(less.warnings, []);
  // A label changed, a message turned round: the same elements say and run so.
  const turned = run(first.elements, [{ ...LOGIN, messages: [{ from: 'web', to: 'user', label: '戻す' }, ...LOGIN.messages.slice(1)] }], ctx({ kinds: first.kinds }));
  const m1 = line(turned.elements, 'm1');
  assert.deepEqual([m1.id, m1.label, m1.startBinding?.elementId], [key(first.elements, 'm1').id, '戻す', key(first.elements, 'web.life').id]);
});

test('sequence: actors left out are taken from the messages; a key names it; two in one drawing stand apart', () => {
  const r = run([], [{ op: 'sequence', key: 'pay', messages: [{ from: '店', to: '決済', label: '請求' }, { from: '決済', to: '店', label: '結果', kind: 'reply' }] }]);
  assert.deepEqual(['店', '決済'].map((k) => (key(r.elements, k) as { labels?: { center?: string } }).labels?.center), ['店', '決済']);
  assert.ok(key(r.elements, 'pay.m1') && key(r.elements, 'pay.m2'));
  const two = run(r.elements, [{ op: 'sequence', key: 'ship', messages: [{ from: '倉庫', to: '配送', label: '出荷' }] }], ctx({ kinds: r.kinds }));
  assert.deepEqual((two.kinds as KindRecord[]).map((k) => k.key), ['pay', 'ship']);
  assert.ok(key(two.elements, '倉庫').x > key(two.elements, '決済').x + 100, 'beside the first, not on it');
  assert.deepEqual(two.warnings, []);
});

test('sequence: what cannot be is refused with what to write', () => {
  assert.match(refused([], [{ op: 'sequence', actors: [{ key: 'a', label: 'A' }], messages: [{ from: 'a', to: 'b', label: 'x' }] }]), /sequence: messages\[0\]\.to: no actor b \(the actors: a\)/);
  assert.match(refused([], [{ op: 'sequence', actors: [{ key: 'a', label: 'A' }] }]), /sequence needs messages.*\{op:"sequence", actors:\[/);
  assert.match(refused([], [{ op: 'sequence', messages: [{ from: 'a', to: 'b', text: 'x' }] }]), /messages\[0\]\.text: not a field of a message \(from, to, label, kind, key/);
  assert.match(refused([], [{ op: 'sequence', messages: [{ from: 'a', to: 'b', kind: 'loud' }] }]), /kind must be call, reply or async/);
  assert.match(refused([], [{ op: 'sequence', steps: [] }]), /steps: not a field of sequence/);
});

const SHOP = { op: 'er', layout: 'LR',
  tables: [
    { key: 'customer', name: '顧客', columns: [{ name: '顧客ID', pk: true }, { name: '名前' }, { name: 'メール' }] },
    { key: 'order', name: '注文', columns: [{ name: '注文ID', pk: true }, { name: '顧客ID', fk: 'customer.顧客ID' }, { name: '注文日' }] },
    { key: 'item', name: '注文明細', columns: [{ name: '明細ID', pk: true }, { name: '注文ID' }, { name: '商品ID' }, { name: '数量' }] },
    { key: 'product', name: '商品', columns: [{ name: '商品ID', pk: true }, { name: '商品名' }, { name: '価格' }] }],
  relations: [{ from: 'item.注文ID', to: 'order.注文ID', kind: 'n-1' }, { from: 'item.商品ID', to: 'product.商品ID', kind: 'n-1', label: '商品' }] };
/** The y of a table's row r (0: the name), in the middle of the row. */
const rowY = (t: TableElement, r: number): number => t.y + t.rowHeights.slice(0, r).reduce((a, b) => a + b, 0) + t.rowHeights[r] / 2;

test('er: each table a table element with its name and columns, laid out apart; relations tied at their columns\' rows; no warnings', () => {
  const r = run([], [SHOP]);
  assert.deepEqual(r.warnings, []);
  const els = r.elements;
  const customer = table(els, 'customer'), order = table(els, 'order'), item = table(els, 'item'), product = table(els, 'product');
  assert.deepEqual(order.cells.map((row) => row.map((c) => c.text)), [['注文'], ['注文ID'], ['顧客ID'], ['注文日']]);
  assert.deepEqual([order.header, order.cells[1][0].bold, order.cells[2][0].italic, order.cells[3][0].bold ?? false], [true, true, true, false]);
  const all = [customer, order, item, product];
  for (const a of all) for (const b of all) if (a !== b) assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, `${a.key} and ${b.key} do not overlap`);
  // The relation written by fk, and the two written out.
  const fk = line(els, 'order>customer'), a = line(els, 'item>order'), b = line(els, 'item>product');
  assert.deepEqual([fk.type, fk.label, a.label, b.label], ['line', '多 : 1', '多 : 1', '商品（多 : 1）']);
  assert.deepEqual([fk.startBinding?.elementId, fk.endBinding?.elementId], [order.id, customer.id]);
  const [s, e] = endPoints(fk);
  assert.ok(Math.abs(s[1] - rowY(order, 2)) < 1.5, `at the row of 顧客ID of 注文: ${s[1]} against ${rowY(order, 2)}`);
  assert.ok(Math.abs(e[1] - rowY(customer, 1)) < 1.5, 'at the row of 顧客ID of 顧客');
  assert.ok(Math.abs(s[0] - order.x) < 5 || Math.abs(s[0] - (order.x + order.width)) < 5, 'by a side edge');
  // Tied on the rows themselves: a row put in above by hand, and the end is still on its column.
  assert.deepEqual([fk.startBinding?.row, fk.endBinding?.row], [2, 1]);
  const more = run(els, [{ op: 'tableInsert', id: 'order', row: 1 }]).elements;
  assert.ok(Math.abs(endPoints(line(more, 'order>customer'))[0][1] - rowY(table(more, 'order'), 3)) < 1.5, 'follows its row');
  assert.deepEqual((r.kinds as KindRecord[]).map((k) => [k.key, k.kind]), [['er', 'er']]);
});

test('er overview: tables with no columns are their names alone, the relations from table to table; columns given later make it a detailed one', () => {
  const overview = { op: 'er', tables: [{ key: 'customer', name: '顧客' }, { key: 'order', name: '注文' }, { key: 'item', name: '注文明細', columns: [] }],
    relations: [{ from: 'customer', to: 'order', kind: '1-n', label: '注文する' }, { from: 'order', to: 'item', kind: '1-n' }] };
  const r = run([], [overview]);
  assert.deepEqual(r.warnings, []);
  const order = table(r.elements, 'order');
  assert.deepEqual(order.cells.map((row) => row.map((c) => c.text)), [['注文']]);
  const rel = line(r.elements, 'customer>order');
  // A table of its name alone has no rows to tell apart: the line is on its side (several there are spread along it).
  assert.deepEqual([rel.label, rel.startBinding, rel.endBinding], ['注文する（1 : 多）', { elementId: table(r.elements, 'customer').id, side: 'right' }, { elementId: order.id, side: 'left' }]);
  // The same tables with their columns: the same elements, now with rows, the relation on its column's row.
  const detailed = { op: 'er', tables: [{ key: 'customer', name: '顧客', columns: [{ name: '顧客ID', pk: true }, { name: '名前' }] }, { key: 'order', name: '注文', columns: [{ name: '注文ID', pk: true }, { name: '顧客ID', fk: 'customer.顧客ID' }] }, { key: 'item', name: '注文明細' }],
    relations: [{ from: 'order', to: 'item', kind: '1-n' }] };
  const second = run(r.elements, [detailed], ctx({ kinds: r.kinds }));
  assert.deepEqual(second.warnings, []);
  assert.equal(table(second.elements, 'order').id, order.id);
  assert.deepEqual(table(second.elements, 'order').cells.map((row) => row[0].text), ['注文', '注文ID', '顧客ID']);
  const fk = line(second.elements, 'order>customer');
  assert.deepEqual([fk.startBinding?.row, fk.endBinding?.row], [2, 1]);
  // A relation of a table that got its columns to one that has none: on the row at the one end, on the side at the other.
  const mixed = line(second.elements, 'order>item');
  assert.deepEqual([mixed.startBinding?.row, mixed.endBinding?.row], [1, undefined]);
});

test('er given again: a column added is a row more in the same table, and the relations are at their rows again; types make a second column', () => {
  const first = run([], [SHOP]);
  const tables = SHOP.tables.map((t) => (t.key === 'order' ? { ...t, columns: [t.columns[0], { name: '状態' }, ...t.columns.slice(1)] } : t));
  const second = run(first.elements, [{ ...SHOP, tables }], ctx({ kinds: first.kinds }));
  assert.deepEqual(second.warnings, []);
  const order = table(second.elements, 'order');
  assert.equal(order.id, table(first.elements, 'order').id);
  assert.deepEqual(order.cells.map((row) => row[0].text), ['注文', '注文ID', '状態', '顧客ID', '注文日']);
  assert.deepEqual([order.cells[2][0].italic ?? false, order.cells[3][0].italic], [false, true]);
  const fk = line(second.elements, 'order>customer');
  assert.equal(fk.id, line(first.elements, 'order>customer').id);
  assert.ok(Math.abs(endPoints(fk)[0][1] - rowY(order, 3)) < 1.5);
  // A relation no longer written is gone; a type on one column gives every table row two cells.
  const typed = run(second.elements, [{ op: 'er', layout: 'keep', tables: [{ key: 'product', name: '商品', columns: [{ name: '商品ID', pk: true, type: 'int' }, { name: '商品名', type: 'text' }] }], relations: [] }], ctx({ kinds: second.kinds }));
  assert.deepEqual(table(typed.elements, 'product').cells.map((row) => row.map((c) => c.text)), [['商品', ''], ['商品ID', 'int'], ['商品名', 'text']]);
  assert.equal(typed.elements.some((el) => el.key === 'item>product'), false);
  assert.ok(typed.elements.some((el) => el.key === 'customer'), 'tables not written stay');
});

test('er: what cannot be is refused with what there is', () => {
  assert.match(refused([], [{ op: 'er', tables: [{ key: 'a', name: 'A', columns: [{ name: 'id' }] }], relations: [{ from: 'a.id', to: 'b.id' }] }]), /er: relations\[0\]\.to: no table b \(the tables: a\)/);
  assert.match(refused([], [{ op: 'er', tables: [{ key: 'a', name: 'A', columns: [{ name: 'id' }] }, { key: 'b', name: 'B', columns: [{ name: 'id' }] }], relations: [{ from: 'a.x', to: 'b.id' }] }]), /no column x in a \(its columns: id\)/);
  assert.match(refused([], [{ op: 'er', tables: [{ key: 'a', name: 'A', columns: [{ name: 'id' }] }], relations: [{ from: 'x', to: 'a.id' }] }]), /write it as table\.column/);
  assert.match(refused([], [{ op: 'er', tables: [{ key: 'a', name: 'A', columns: [{ name: 'id' }] }], relations: [{ from: 'a', to: 'a.id' }] }]), /relations\[0\]: a relation of a table to itself is not drawn/);
  assert.match(refused([], [{ op: 'er' }]), /er needs tables.*\{op:"er", tables:\[/);
});

test('a drawing put together by hand that a kind draws gets a hint naming the kind; one made by the kind, or any other, does not', () => {
  const hand = run([], [
    { op: 'create', element: { type: 'rectangle', key: 'a', x: 0, y: 0, labels: { center: 'A' } } }, { op: 'create', element: { type: 'rectangle', key: 'b', x: 300, y: 0, labels: { center: 'B' } } },
    { op: 'create', element: { type: 'line', key: 'la', points: [[80, 84], [80, 400]] } }, { op: 'create', element: { type: 'line', key: 'lb', points: [[380, 84], [380, 400]] } },
    { op: 'connect', from: 'la', to: 'lb', fromAt: 0.3, toAt: 0.3, label: 'one' }, { op: 'connect', from: 'lb', to: 'la', fromAt: 0.6, toAt: 0.6, label: 'two' },
  ]);
  assert.equal(hand.hints.filter((h) => h.startsWith('kind:')).length, 1);
  assert.match(hand.hints.find((h) => h.startsWith('kind:')) ?? '', /\{op:"sequence"/);
  const tables = run([], [
    { op: 'create', element: { type: 'table', key: 't1', x: 0, y: 0, rows: [['A'], ['id']] } }, { op: 'create', element: { type: 'table', key: 't2', x: 400, y: 0, rows: [['B'], ['id']] } },
    { op: 'connect', from: 't1', to: 't2', kind: 'line' },
  ]);
  assert.match(tables.hints.find((h) => h.startsWith('kind:')) ?? '', /\{op:"er"/);
  assert.equal(run([], [LOGIN]).hints.some((h) => h.startsWith('kind:')), false);
  assert.equal(run([], [SHOP]).hints.some((h) => h.startsWith('kind:')), false);
  assert.equal(run([], [{ op: 'diagram', nodes: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }], edges: [{ from: 'a', to: 'b' }] }]).hints.some((h) => h.startsWith('kind:')), false);
});

test('sequence takes the words a model writes: participants, actors as plain names, style dashed and kind return for a reply', () => {
  const r = run([], [{ op: 'sequence', participants: ['利用者', 'API サーバー'], messages: [{ from: '利用者', to: 'API サーバー', label: '頼む' }, { from: 'API サーバー', to: '利用者', label: '返す', style: 'dashed' }, { from: 'API サーバー', to: '利用者', label: '知らせる', kind: 'return' }] }]);
  assert.deepEqual(r.warnings, []);
  const api = key(r.elements, 'API_サーバー');
  assert.equal((api as { labels?: { center?: string } }).labels?.center, 'API サーバー');
  assert.deepEqual([line(r.elements, 'm2').strokeStyle, line(r.elements, 'm3').strokeStyle, line(r.elements, 'm1').strokeStyle], ['dashed', 'dashed', 'solid']);
  assert.equal(line(r.elements, 'm1').endBinding?.elementId, key(r.elements, 'API_サーバー.life').id);
});

test('sequence: messages and actors put into the one that is there, by before and after — the rest is as it was written before', () => {
  const first = run([], [LOGIN]);
  const added = run(first.elements, [{ op: 'sequence', actors: [{ key: 'cache', label: 'キャッシュ', after: 'api' }],
    messages: [{ from: 'api', to: 'cache', label: 'セッションを確認', before: 'm3', key: 'peek' }, { from: 'cache', to: 'api', label: 'なし', style: 'dashed', before: 'm3' }] }], ctx({ kinds: first.kinds }));
  assert.deepEqual(added.warnings, []);
  for (const k of ['user', 'web', 'api', 'db', 'm1', 'm2', 'm3', 'result']) assert.equal(key(added.elements, k).id, key(first.elements, k).id, `${k} is the same element`);
  const y = (k: string) => endPoints(line(added.elements, k))[0][1];
  assert.ok(y('m2') < y('peek') && y('peek') < y('m6') && y('m6') < y('m3') && y('m3') < y('result'), 'the two new ones before m3, in the order written');
  assert.equal(line(added.elements, 'm6').label, 'なし');
  assert.ok(key(added.elements, 'cache').x > key(added.elements, 'api').x && key(added.elements, 'db').x > key(added.elements, 'cache').x);
  const spec = (added.kinds as KindRecord[])[0].spec as { actors: { key: string }[]; messages: { key: string }[] };
  assert.deepEqual(spec.actors.map((a) => a.key), ['user', 'web', 'api', 'cache', 'db']);
  assert.deepEqual(spec.messages.map((m) => m.key), ['m1', 'm2', 'peek', 'm6', 'm3', 'm4', 'm5', 'result']);
  // after, and a message changed by its key.
  const more = run(added.elements, [{ op: 'sequence', messages: [{ from: 'web', to: 'user', label: 'おわり', after: 'result' }, { key: 'm1', from: 'user', to: 'web', label: '開く', after: 'm2' }] }], ctx({ kinds: added.kinds }));
  assert.equal(line(more.elements, 'm1').label, '開く');
  assert.ok(endPoints(line(more.elements, 'm1'))[0][1] > endPoints(line(more.elements, 'm2'))[0][1]);
  assert.match(refused(first.elements, [{ op: 'sequence', messages: [{ from: 'api', to: 'db', label: 'x', before: 'm9' }] }]), /sequence: no sequence here to put messages into|no message m9/);
  const noSuch = applyOps(first.elements, [{ op: 'sequence', messages: [{ from: 'api', to: 'db', label: 'x', before: 'm9' }] }], ctx({ kinds: first.kinds }));
  assert.ok(!noSuch.ok && /messages\[0\]\.before: no message m9 \(the messages: m1, m2, m3, m4, m5, result\)/.test(noSuch.error), noSuch.ok ? '' : noSuch.error);
});

test('er takes the words a model writes: entities, key pk / fk, fk true or a table\'s name, relations from table to table with fromCard and toCard', () => {
  const r = run([], [{ op: 'er', entities: [
    { key: 'customer', name: '顧客', columns: [{ name: '顧客ID', key: 'pk' }, { name: '名前' }] },
    { key: 'order', name: '注文', columns: [{ name: '注文ID', key: 'pk' }, { name: '顧客ID', key: 'fk' }, { name: '注文日' }] },
    { key: 'item', name: '明細', columns: [{ name: '明細ID', pk: true }, { name: '注文ID', fk: 'order' }, { name: '数量' }] }],
    relations: [{ from: 'customer', to: 'order', fromCard: '1', toCard: 'N' }] }]);
  assert.deepEqual(r.warnings, []);
  const customer = table(r.elements, 'customer'), order = table(r.elements, 'order'), item = table(r.elements, 'item');
  assert.deepEqual([customer.cells[1][0].bold, order.cells[2][0].italic, item.cells[2][0].italic], [true, true, true]);
  // From table to table: tied at the row of the key they share (顧客ID in both).
  const rel = line(r.elements, 'customer>order');
  assert.equal(rel.label, '1 : 多');
  const [a, b] = endPoints(rel);
  assert.ok(Math.abs(a[1] - rowY(customer, 1)) < 1.5 && Math.abs(b[1] - rowY(order, 2)) < 1.5, `${a[1]} ${rowY(customer, 1)} ${b[1]} ${rowY(order, 2)}`);
  // fk naming a table: to that table's key.
  const fk = line(r.elements, 'item>order');
  assert.ok(Math.abs(endPoints(fk)[1][1] - rowY(order, 1)) < 1.5 && fk.label === '多 : 1');
  const more = run([], [{ op: 'er', tables: [{ key: 'a', name: 'A', columns: [{ name: 'id', pk: true }] }, { key: 'b', name: 'B', columns: [{ name: 'id', pk: true }, { name: 'a_id', fk: true }] }], relations: [{ from: 'b', to: 'a', kind: 'N:1' }, { from: 'a.id', to: 'b.id', kind: 'one-to-one', key: 'same' }] }]);
  assert.deepEqual([line(more.elements, 'b>a').label, line(more.elements, 'same').label], ['多 : 1', '1 : 1']);
});

test('er: a relation written from the key to the column that refers to it is not drawn a second time for that column\'s fk', () => {
  const r = run([], [{ op: 'er', tables: [
    { key: 'customer', name: '顧客', columns: [{ name: '顧客ID', pk: true }] },
    { key: 'order', name: '注文', columns: [{ name: '注文ID', pk: true }, { name: '顧客ID', fk: 'customer.顧客ID' }] }],
    relations: [{ from: 'customer.顧客ID', to: 'order.顧客ID', kind: '1-n' }] }]);
  assert.deepEqual(r.elements.filter((e) => e.type === 'line').map((e) => e.key), ['customer>order']);
});

// ---- swimlane, mindmap ----
const QUOTE = { op: 'swimlane',
  lanes: [{ key: 'sales', label: '営業' }, { key: 'boss', label: '上長' }, { key: 'acct', label: '経理' }],
  steps: [{ key: 'quote', lane: 'sales', label: '見積を作る' }, { key: 'ok', lane: 'boss', label: '承認？', shape: 'diamond' }, { key: 'bill', lane: 'acct', label: '請求書を出す' },
    { key: 'fix', lane: 'sales', label: '見積を直す' }, { key: 'send', lane: 'sales', label: '送る' }],
  edges: [{ from: 'quote', to: 'ok' }, { from: 'ok', to: 'bill', label: 'はい' }, { from: 'ok', to: 'fix', label: 'いいえ' }, { from: 'fix', to: 'ok' }, { from: 'bill', to: 'send' }] };
const inside = (a: DrawElement, b: DrawElement): boolean => a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height;

test('swimlane: each lane a band with its name, one under the other; each step in its lane, later steps further along; no warnings', () => {
  const r = run([], [QUOTE]);
  assert.deepEqual(r.warnings, []);
  const els = r.elements;
  const lanes = ['sales', 'boss', 'acct'].map((k) => key(els, k));
  assert.ok(lanes.every((l, i) => i === 0 || (Math.abs(l.y - (lanes[i - 1].y + lanes[i - 1].height)) < 1 && l.x === lanes[0].x && l.width === lanes[0].width)), 'bands of one width, touching');
  assert.deepEqual(lanes.map((l) => Object.values((l as { labels?: Record<string, string> }).labels ?? {})[0]), ['営業', '上長', '経理']);
  for (const [step, lane] of [['quote', 'sales'], ['ok', 'boss'], ['bill', 'acct'], ['fix', 'sales'], ['send', 'sales']]) assert.ok(inside(key(els, step), key(els, lane)), `${step} in ${lane}`);
  assert.ok(key(els, 'quote').x < key(els, 'ok').x && key(els, 'ok').x < key(els, 'bill').x && key(els, 'bill').x < key(els, 'send').x, 'along the flow');
  assert.equal((key(els, 'ok') as { type: string }).type, 'diamond');
  const yes = line(els, 'ok>bill');
  assert.deepEqual([yes.label, yes.startBinding?.elementId, yes.endBinding?.elementId], ['はい', key(els, 'ok').id, key(els, 'bill').id]);
  assert.deepEqual((r.kinds as KindRecord[]).map((k) => k.kind), ['swimlane']);
  // The lanes lie behind the steps.
  assert.ok(els.indexOf(lanes[0]) < els.indexOf(key(els, 'quote')));
});

test('swimlane: top to bottom turns it; given again, a step more goes into its lane and the same elements stay', () => {
  const tb = run([], [{ ...QUOTE, direction: 'TB' }]);
  assert.deepEqual(tb.warnings, []);
  assert.ok(key(tb.elements, 'boss').x > key(tb.elements, 'sales').x && key(tb.elements, 'ok').y > key(tb.elements, 'quote').y);
  const first = run([], [QUOTE]);
  const more = run(first.elements, [{ ...QUOTE, steps: [...QUOTE.steps, { key: 'paid', lane: 'acct', label: '入金を確認' }], edges: [...QUOTE.edges, { from: 'send', to: 'paid' }] }], ctx({ kinds: first.kinds }));
  assert.deepEqual(more.warnings, []);
  for (const k of ['sales', 'quote', 'ok', 'ok>bill']) assert.equal(key(more.elements, k).id, key(first.elements, k).id);
  assert.ok(inside(key(more.elements, 'paid'), key(more.elements, 'acct')) && key(more.elements, 'paid').x > key(more.elements, 'send').x);
  assert.match(refused([], [{ op: 'swimlane', lanes: [{ key: 'a', label: 'A' }], steps: [{ key: 's', lane: 'b', label: 'S' }] }]), /swimlane: steps\[0\]\.lane: no lane b \(the lanes: a\)/);
  assert.match(refused([], [{ op: 'swimlane' }]), /swimlane needs lanes and steps.*\{op:"swimlane"/);
});

const PLAN = { op: 'mindmap', key: 'plan', root: { label: '新サービス', children: [
  { label: '市場', children: [{ label: '競合' }, { label: '利用者の声' }] },
  { label: '機能', children: [{ label: '検索' }, { label: '通知' }, { label: '決済' }] },
  { key: 'cost', label: '費用', children: [{ label: '開発' }] }] } };

test('mindmap: the root in the middle, branches to both sides, children beyond their parents, nothing on anything else; no warnings', () => {
  const r = run([], [PLAN]);
  assert.deepEqual(r.warnings, []);
  const els = r.elements;
  const root = key(els, 'plan'), cx = root.x + root.width / 2;
  const sides = ['plan.1', 'plan.2', 'cost'].map((k) => Math.sign(key(els, k).x + key(els, k).width / 2 - cx));
  assert.ok(sides.includes(1) && sides.includes(-1), 'on both sides');
  // A child lies further out than its parent, on the same side.
  for (const [parent, child] of [['plan.1', 'plan.1.1'], ['plan.2', 'plan.2.3'], ['cost', 'cost.1']]) {
    const p = key(els, parent), c = key(els, child), side = Math.sign(p.x - root.x);
    assert.ok(side > 0 ? c.x > p.x + p.width : c.x + c.width < p.x, `${child} beyond ${parent}`);
    const l = line(els, `${parent}>${child}`);
    assert.deepEqual([l.startBinding?.elementId, l.endBinding?.elementId], [p.id, c.id]);
  }
  const boxes = els.filter((e) => e.type === 'rectangle');
  for (const a of boxes) for (const b of boxes) if (a !== b) assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, `${a.key} and ${b.key} apart`);
  assert.deepEqual((r.kinds as KindRecord[]).map((k) => [k.key, k.kind]), [['plan', 'mindmap']]);
});

test('mindmap: to the right only; given again with a branch more, the same nodes stay; a theme\'s colours tell the branches apart', () => {
  const right = run([], [{ ...PLAN, sides: 'right' }]);
  const root = key(right.elements, 'plan');
  assert.ok(['plan.1', 'plan.2', 'cost'].every((k) => key(right.elements, k).x > root.x + root.width));
  const first = run([], [PLAN]);
  const grown = { ...PLAN, root: { ...PLAN.root, children: [...PLAN.root.children, { label: '体制', children: [{ label: '3 人' }] }] } };
  const more = run(first.elements, [grown], ctx({ kinds: first.kinds }));
  assert.deepEqual(more.warnings, []);
  for (const k of ['plan', 'plan.1', 'plan.2.3', 'cost', 'plan>plan.1']) assert.equal(key(more.elements, k).id, key(first.elements, k).id);
  assert.ok(key(more.elements, 'plan.4.1'));
  // A branch taken out goes, with what hung on it.
  const less = run(more.elements, [PLAN], ctx({ kinds: more.kinds }));
  assert.equal(less.elements.some((e) => e.key === 'plan.4' || e.key === 'plan.4.1' || e.key === 'plan>plan.4'), false);
  const coloured = run([], [{ ...PLAN, theme: 'pop' }]);
  const fills = ['plan.1', 'plan.2', 'cost'].map((k) => key(coloured.elements, k).backgroundColor);
  assert.equal(new Set(fills).size, 3, JSON.stringify(fills));
  assert.match(refused([], [{ op: 'mindmap' }]), /mindmap needs a root.*\{op:"mindmap"/);
  assert.match(refused([], [{ op: 'mindmap', root: { label: 'a', children: [{ title: 'b' }] } }]), /root\.children\[0\]\.title: not a field of a node/);
});

test('more of the words a model writes: a table\'s label and attributes, PK / FK, a swimlane\'s nodes, a mind map\'s root written flat', () => {
  const er = run([], [{ op: 'er', entities: [{ key: 'customer', label: '顧客', attributes: [{ name: '顧客ID', key: 'PK' }, { name: '名前' }] }, { key: 'order', label: '注文', attributes: [{ name: '注文ID', key: 'PK' }, { name: '顧客ID', key: 'FK' }] }],
    relations: [{ from: 'customer', to: 'order', fromCard: '1', toCard: 'N' }] }]);
  assert.deepEqual(er.warnings, []);
  assert.equal(table(er.elements, 'customer').cells[0][0].text, '顧客');
  assert.equal(table(er.elements, 'order').cells.length, 3);
  const lanes = run([], [{ op: 'swimlane', lanes: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }], nodes: [{ key: 's1', lane: 'a', label: 'one' }, { key: 's2', lane: 'b', label: 'two' }], edges: [{ from: 's1', to: 's2' }] }]);
  assert.ok(key(lanes.elements, 's2'));
  const map = run([], [{ op: 'mindmap', root: '勉強会', children: [{ label: 'テーマ', children: [{ label: 'AI' }] }, { label: '準備' }] }]);
  assert.ok(key(map.elements, 'mindmap.1.1'));
  const flat = run([], [{ op: 'mindmap', label: '勉強会', children: [{ label: 'テーマ' }] }]);
  assert.ok(key(flat.elements, 'mindmap.1'));
});
