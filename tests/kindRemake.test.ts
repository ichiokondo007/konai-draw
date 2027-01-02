// A kind made again from what the drawing shows of it: words, colours and lines changed by hand stay, any number of
// diagrams of one kind stand side by side, a copy is a diagram of its own, and a diagram stays where it is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KIND_NAMES } from '../src/core/kinds.ts';
import type { KindName, KindRecord } from '../src/core/kinds.ts';
import { KIND_TEXTS, kindText, parseKindText } from '../src/core/kindText.ts';
import { heldText, makeKindOps, remakeKindOps } from '../src/core/kindRemake.ts';
import { heldKind, kindOf, membersOf, unwrapped } from '../src/core/kindHeld.ts';
import { copiedKinds, kindsWithin } from '../src/core/kindCopies.ts';
import { applyOps } from '../src/core/ops.ts';
import { makeClipboard, readClipboard } from '../src/core/clipboard.ts';
import { readScratchpadItem, scratchpadText } from '../src/core/scratchpad.ts';
import { readTemplate, slotWords, templateText } from '../src/core/templates.ts';
import { unionOuterBounds } from '../src/core/rotate.ts';
import { isLinear } from '../src/core/bindings.ts';
import { parse, serialize } from '../src/core/scene.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { approxMeasure } from '../src/mcp/measure.ts';
import type { DrawElement } from '../src/core/types.ts';

interface Drawing { els: DrawElement[]; kinds: KindRecord[] }
const EMPTY: Drawing = { els: [], kinds: [] };
const ctx = (d: Drawing) => ({ measure: approxMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', kinds: d.kinds });
function run(d: Drawing, ops: unknown[]): Drawing {
  const r = applyOps(d.els, ops, ctx(d));
  assert.ok(r.ok, r.ok ? '' : r.error);
  return r.ok ? { els: r.elements, kinds: r.kinds ?? d.kinds } : d;
}
function make(kind: KindName, text: string, d: Drawing = EMPTY): Drawing {
  const r = makeKindOps(kind, text, d.els, ctx(d));
  assert.ok(r.ok, r.ok ? '' : r.error);
  return r.ok ? run(d, r.ops) : d;
}
function remake(d: Drawing, record: KindRecord, text = heldText(record, d.els)): Drawing {
  const r = remakeKindOps(record, text, d.els, ctx(d));
  assert.ok(r.ok, r.ok ? '' : `${record.kind}: ${r.error}\n${text}`);
  return r.ok ? run(d, r.ops) : d;
}
const el = (d: Drawing, key: string): DrawElement => { const found = d.els.find((e) => e.key === key); assert.ok(found, `no ${key}: ${d.els.map((e) => e.key).join(' ')}`); return found as DrawElement; };
const said = (e: DrawElement): string => (e.type === 'text' ? e.text : isLinear(e) ? e.label ?? '' : 'labels' in e ? Object.values(e.labels ?? {}).join('/') : '');
const withWords = (d: Drawing, words: string): DrawElement => { const found = d.els.find((e) => said(e) === words); assert.ok(found, `nothing says ${words}`); return found as DrawElement; };
const ids = (d: Drawing): string[] => d.els.map((e) => e.id).sort();
const of = (d: Drawing, k: KindRecord): DrawElement[] => { const m = membersOf(k); return d.els.filter((e) => e.key !== undefined && m.has(e.key)); };
const corner = (els: readonly DrawElement[]): [number, number] => { const b = unionOuterBounds(els); return [Math.round(b?.x ?? 0), Math.round(b?.y ?? 0)]; };
const near = (a: [number, number], b: [number, number]): void => assert.ok(Math.abs(a[0] - b[0]) <= 1 && Math.abs(a[1] - b[1]) <= 1, `${a.join()} is not ${b.join()}`);
const RED = '#e03131';

test('every kind: made, coloured all over, made again from its own text — the same elements, colours, words and places', () => {
  for (const kind of KIND_NAMES) {
    let d = make(kind, KIND_TEXTS[kind].sample);
    assert.equal(heldText(d.kinds[0], d.els), kindText(kind, parsed(kind)), kind);
    d = { ...d, els: d.els.map((e) => ({ ...e, strokeColor: RED })) };
    const again = remake(d, d.kinds[0]);
    assert.deepEqual(ids(again), ids(d), kind);
    assert.ok(again.els.every((e) => e.strokeColor === RED), kind);
    for (const e of d.els) { const now = again.els.find((x) => x.id === e.id)!; assert.ok(Math.abs(now.x - e.x) <= 1 && Math.abs(now.y - e.y) <= 1 && said(now) === said(e), `${kind}: ${e.key} ${e.x},${e.y} → ${now.x},${now.y}`); assert.equal(now.key, e.key); }
  }
});
const parsed = (kind: KindName): unknown => { const r = parseKindText(kind, KIND_TEXTS[kind].sample); return r.ok ? run(EMPTY, [r.op]).kinds[0].spec : {}; };

test('every kind: a second one is another diagram, right of the first; making it again does not touch the first', () => {
  for (const kind of KIND_NAMES) {
    const one = run(make(kind, KIND_TEXTS[kind].sample), [{ op: 'create', element: { type: 'rectangle', x: -300, y: -40, width: 20, height: 20 } }]);
    const two = make(kind, KIND_TEXTS[kind].sample, one), [first, second] = two.kinds;
    assert.equal(two.kinds.length, 2, kind);
    assert.equal(second.key, `${kind}-2`);
    assert.deepEqual(one.els.map((e) => two.els.find((x) => x.id === e.id)), one.els, `${kind}: the first is as it was`);
    const box = unionOuterBounds(one.els)!;
    near(corner(of(two, second)), [Math.round(box.x + box.width + 160), Math.round(box.y)]);
    assert.equal(heldText(second, two.els), heldText(first, two.els), kind);
    // Moved, then made again: it stays with its corner where it is, and the first is not touched.
    const moved = run(two, [{ op: 'move', ids: of(two, second).map((e) => e.id), dx: 37, dy: 911 }]);
    const again = remake(moved, second);
    near(corner(of(again, again.kinds.find((k) => k.key === second.key)!)), corner(of(moved, second)));
    assert.deepEqual(ids(again), ids(moved), kind);
    assert.deepEqual(one.els.map((e) => again.els.find((x) => x.id === e.id)), one.els, `${kind}: the first is as it was`);
    // And the first made again leaves the second.
    const other = remake(moved, first);
    assert.deepEqual(of(moved, second).map((e) => other.els.find((x) => x.id === e.id)), of(moved, second), kind);
    // Kept in the file, and read again.
    const file = parse(serialize(again.els, { kinds: again.kinds }));
    assert.ok(file.ok && JSON.stringify(file.appState.kinds) === JSON.stringify(again.kinds), kind);
  }
});

test('taken out of the text what stood at the edge, the diagram keeps its top left', () => {
  const edges: [KindName, string][] = [['mindmap', '  機能'], ['fishbone', '  方法'], ['json', '"id": 1024,'], ['manual', '経費を申請する']];
  for (const [kind, line] of edges) {
    const made = make(kind, KIND_TEXTS[kind].sample), d = run(made, [{ op: 'move', ids: made.els.map((e) => e.id), dx: 37, dy: 911 }]);
    const text = heldText(d.kinds[0], d.els), less = text.split('\n').filter((l) => l !== line && l.trim() !== line).join('\n');
    assert.notEqual(less, text, kind);
    near(corner(remake(d, d.kinds[0], less).els), corner(d.els));
  }
});

test('every kind: a copy of the whole is a diagram of its own; of a part, only shapes', () => {
  for (const kind of KIND_NAMES) {
    const one = make(kind, KIND_TEXTS[kind].sample), d = run(one, [{ op: 'duplicate', ids: one.els.map((e) => e.id), dx: 0, dy: 2000 }]);
    assert.deepEqual(d.kinds.map((k) => k.key), [kind, `${kind}-2`], kind);
    const copy = d.kinds[1];
    assert.equal(of(d, copy).length, one.els.length, `${kind}: every element of the copy is its own`);
    assert.equal(heldText(copy, d.els), heldText(d.kinds[0], d.els), kind);
    const again = remake(d, copy);
    assert.deepEqual(ids(again), ids(d), kind);
    assert.deepEqual(one.els.map((e) => again.els.find((x) => x.id === e.id)), one.els, `${kind}: the original is as it was`);
    near(corner(of(again, again.kinds.find((k) => k.key === copy.key)!)), corner(of(d, copy)));
    // A third, of the copy.
    const three = run(d, [{ op: 'duplicate', ids: of(d, copy).map((e) => e.id), dx: 0, dy: 2000 }]);
    assert.equal(three.kinds.length, 3, kind);
    remake(three, three.kinds[2]);
    const part = run(one, [{ op: 'duplicate', ids: [one.els[0].id] }]);
    assert.equal(part.kinds.length, 1);
    assert.equal(part.els.at(-1)?.key, undefined);
  }
});

test('pasted into another drawing a whole diagram keeps its names; into its own, it takes others', () => {
  const one = make('mindmap', KIND_TEXTS.mindmap.sample), held = kindsWithin(one.els, one.els, one.kinds);
  assert.equal(held.length, 1);
  const copies = one.els.map(({ key: _key, ...e }, i) => ({ ...e, id: `c${i}` }) as DrawElement);
  const away = copiedKinds(one.els, copies, held, [], []);
  assert.deepEqual(away.copies.map((c) => c.key), one.els.map((e) => e.key));
  assert.equal(away.kinds[0].key, 'mindmap');
  const here = copiedKinds(one.els, copies, held, one.els, one.kinds);
  assert.ok(here.copies.every((c) => c.key?.startsWith('mindmap-2')));
  assert.equal(kindsWithin(one.els.slice(1), one.els, one.kinds).length, 0);
});

test('words changed on the drawing are in the text, and stay', () => {
  const cases: [KindName, string, string, string][] = [
    ['sequence', 'Web', 'ウェブ画面', '利用者 -> ウェブ画面: ログイン画面を開く'], ['sequence', '認証を依頼', '認証を頼む', 'ウェブ?Web -> API: 認証を頼む'],
    ['swimlane', '見積を作る', '見積書を作る', '営業: 見積書を作る > 上長'], ['swimlane', '上長', '部長', '> 部長: 承認する？'], ['swimlane', 'はい', 'OK', '>[OK] 経理'],
    ['mindmap', '競合', '競合他社', '    競合他社'], ['mindmap', '新サービス', '新しいサービス', '新しいサービス\n  市場'],
    ['fishbone', '経験不足', '経験が足りない', '    経験が足りない'], ['fishbone', '納期が遅れる', '納期遅れ', '納期遅れ\n  人'], ['fishbone', '道具', '道具など', '  道具など'],
    ['wireframe', 'メールアドレス', 'メール', '入力: メール\n'], ['wireframe', 'ログイン', 'はじめる', '# ログイン (phone)\n見出し: はじめる'],
    ['manual', '申請画面を開く', '申請の画面を開く', '1. 申請の画面を開く'], ['manual', '経費を申請する', '経費の申請', '経費の申請\n1.'],
  ];
  for (const [kind, was, now, has] of cases) {
    let d = make(kind, KIND_TEXTS[kind].sample);
    const t = kind === 'wireframe' && was === 'ログイン' ? d.els.filter((e) => said(e) === was)[1] : withWords(d, was);
    d = run(d, [{ op: 'update', id: t.id, set: isLinear(t) ? { label: now } : t.type === 'text' ? { text: now } : { labels: Object.fromEntries(Object.keys('labels' in t ? t.labels ?? {} : {}).map((k) => [k, now])) } }, { op: 'update', id: t.id, set: { style: { strokeColor: RED } } }]);
    const text = heldText(d.kinds[0], d.els);
    assert.ok(text.includes(has.replace(/^.*\?/, '')), `${kind}: ${text}`);
    const again = remake(d, d.kinds[0]), kept = again.els.find((e) => e.id === t.id)!;
    assert.equal(said(kept), now, kind);
    assert.equal(kept.strokeColor, RED);
    assert.deepEqual(ids(again), ids(d), kind);
    assert.equal(heldText(again.kinds[0], again.els), text, kind);
  }
});

test('a caution and a note: the words without their lead; lines broken to fit are not lines of the text', () => {
  let d = make('manual', KIND_TEXTS.manual.sample);
  const caution = el(d, 'manual.2.caution');
  d = run(d, [{ op: 'update', id: caution.id, set: { text: said(caution).replace('差し戻されます', '戻されます') } }]);
  assert.match(heldText(d.kinds[0], d.els), /\n {3}注意: 金額が読めない写真は戻されます。\n/);
  assert.equal(unwrapped('a long line of words', 'a long\nline of\nwords'), 'a long line of words');
  assert.equal(unwrapped('a long line of words', 'a long\nline of two\nwords'), 'a long line of two words');
  assert.equal(unwrapped('一行目。\n二行目です。', '一行目。\n二行\n目でした。'), '一行目。\n二行目でした。');
});

test('er: cells, rows put in and taken out, a column of a person\'s own, colours of cells and a relation\'s words', () => {
  let d = make('er', KIND_TEXTS.er.sample);
  const t = el(d, '顧客');
  d = run(d, [
    { op: 'update', id: t.id, set: { cells: [{ row: 2, col: 0, text: '氏名', fill: RED }, { row: 0, col: 0, text: 'お客様' }] } },
    { op: 'tableInsert', id: t.id, row: 2 }, { op: 'update', id: t.id, set: { cells: [{ row: 2, col: 0, text: '電話' }] } },
    { op: 'tableInsert', id: el(d, '注文').id, col: 2 }, { op: 'update', id: el(d, '注文').id, set: { cells: [{ row: 1, col: 2, text: 'メモ' }] } },
    { op: 'label', id: d.els.find(isLinear)!.id, text: '所属（多 : 1）' },
  ]);
  const text = heldText(d.kinds[0], d.els);
  assert.equal(text, 'お客様: 顧客ID*, 電話, 氏名, メール\n注文: 注文ID*, 顧客ID, 注文日 date\n注文.顧客ID >[n-1 所属] お客様.顧客ID');
  // A row written in above leaves the colour on the cell it was given.
  const again = remake(d, d.kinds[0], text.replace('電話, ', '電話, 住所, ')), now = el(again, '顧客');
  assert.ok(now.type === 'table');
  assert.deepEqual(now.type === 'table' && now.cells.map((r) => r[0].text), ['お客様', '顧客ID', '電話', '住所', '氏名', 'メール']);
  assert.equal(now.type === 'table' && now.cells[4][0].fill, RED);
  const order = el(again, '注文');
  assert.equal(order.type === 'table' && order.cells[1][2]?.text, 'メモ');
  assert.equal(again.els.find(isLinear)?.label, '所属（多 : 1）');
  // A table the text has no more goes, with its relation.
  const fewer = remake(d, d.kinds[0], 'お客様: 顧客ID*');
  assert.deepEqual(fewer.els.map((e) => e.key), ['顧客']);
});

test('what was taken away by hand goes from the text; what hung under it goes up', () => {
  let d = make('mindmap', KIND_TEXTS.mindmap.sample);
  d = run(d, [{ op: 'update', id: withWords(d, '競合').id, set: { style: { strokeColor: RED } } }, { op: 'delete', ids: [withWords(d, '市場').id] }]);
  assert.equal(heldText(d.kinds[0], d.els), '新サービス\n  競合\n  利用者の声\n  機能\n    検索\n    通知\n  費用');
  const again = remake(d, d.kinds[0]);
  assert.equal(withWords(again, '競合').strokeColor, RED);
  assert.equal(again.els.filter(isLinear).length, 6);
  let s = make('sequence', KIND_TEXTS.sequence.sample);
  s = run(s, [{ op: 'delete', ids: ['m2'] }]);
  assert.equal(heldText(s.kinds[0], s.els).split('\n').length, 3);
  assert.ok(!remake(s, s.kinds[0]).els.some((e) => e.key === 'm2'));
});

test('a line led elsewhere by hand leads there; one led out of the diagram is let go and stays; what was added stays', () => {
  let d = make('swimlane', KIND_TEXTS.swimlane.sample);
  const key = (w: string): string => withWords(d, w).key ?? '';
  const line = el(d, `${key('見積を直す')}>${key('承認する？')}`);
  d = run(d, [{ op: 'reconnect', id: line.id, to: key('請求書を出す') }, { op: 'update', id: line.id, set: { style: { strokeColor: RED } } }]);
  assert.match(heldText(d.kinds[0], d.els), /見積を直す > 経理: 請求書を出す/);
  let again = remake(d, d.kinds[0]);
  assert.deepEqual(ids(again), ids(d));
  assert.equal(el(again, `${key('見積を直す')}>${key('請求書を出す')}`).id, line.id);
  assert.equal(again.els.find((e) => e.id === line.id)?.strokeColor, RED);
  // Out of the diagram, to a box added by hand.
  d = run(d, [{ op: 'create', element: { type: 'rectangle', key: 'mine', x: 0, y: 900, labels: { center: 'メモ' } } }]);
  d = run(d, [{ op: 'reconnect', id: line.id, to: 'mine' }]);
  assert.doesNotMatch(heldText(d.kinds[0], d.els), /見積を直す >/);
  again = remake(d, d.kinds[0]);
  const loose = again.els.find((e) => e.id === line.id);
  assert.ok(loose && isLinear(loose) && loose.endBinding?.elementId === el(again, 'mine').id && loose.key === undefined);
  assert.deepEqual(el(again, 'mine'), el(d, 'mine'));
  // A mind map's line led from another node: what hangs on it hangs there.
  let m = make('mindmap', KIND_TEXTS.mindmap.sample);
  const a = withWords(m, '競合').key!, from = withWords(m, '機能').key!, link = m.els.find((e) => e.key?.endsWith(`>${a}`))!;
  m = run(m, [{ op: 'reconnect', id: link.id, from }]);
  assert.equal(heldText(m.kinds[0], m.els), '新サービス\n  市場\n    利用者の声\n  機能\n    検索\n    通知\n    競合\n  費用');
  const after = remake(m, m.kinds[0]);
  assert.deepEqual(ids(after), ids(m));
});

test('json: a value, a name and a row changed in its tables; a property renamed in the text keeps its table', () => {
  let d = make('json', KIND_TEXTS.json.sample);
  d = run(d, [{ op: 'update', id: 'json', set: { cells: [{ row: 1, col: 1, text: '2048' }] } }, { op: 'update', id: 'json.customer', set: { cells: [{ row: 1, col: 1, text: '鈴木' }, { row: 2, col: 0, text: '会員' }], style: { strokeColor: RED } } },
    { op: 'tableInsert', id: 'json.customer', row: 3 }, { op: 'update', id: 'json.customer', set: { cells: [{ row: 3, col: 0, text: 'age' }, { row: 3, col: 1, text: '30' }] } }]);
  const text = heldText(d.kinds[0], d.els);
  assert.deepEqual(JSON.parse(text.replace(/^title.*\n/, '')), { id: 2048, customer: { name: '鈴木', 会員: true, age: 30 }, items: [{ sku: 'A-1', qty: 2 }], tags: ['急ぎ', '贈答'] });
  const again = remake(d, d.kinds[0], text.replace('"customer"', '"client"')), was = el(d, 'json.customer');
  assert.equal(el(again, 'json.client').id, was.id);
  assert.equal(el(again, 'json.client').strokeColor, RED);
  assert.deepEqual(ids(again), ids(d));
  // A long text is shown cut short: what is not shown is kept.
  let long = make('json', '{"a": "一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十"}');
  const cell = el(long, 'json');
  long = run(long, [{ op: 'update', id: 'json', set: { cells: [{ row: 1, col: 1, text: (cell.type === 'table' ? cell.cells[1][1].text : '').replace('一二三', '123') }] } }]);
  assert.match(heldText(long.kinds[0], long.els), /"123四五六七八九十一二三四五六七八九十一二三四五六七八九十"/);
});

test('renamed in the text, a thing is still itself; a new one is new', () => {
  const change: [KindName, (t: string) => string, string, string][] = [
    ['sequence', (t) => t.replaceAll('API', 'サーバー'), 'API', 'サーバー'], ['er', (t) => t.replaceAll('顧客:', '会員:').replace('> 顧客.', '> 会員.'), '顧客', '会員'],
    ['swimlane', (t) => t.replace('見積を作る', '見積もる'), '見積を作る', '見積もる'], ['mindmap', (t) => t.replace('市場', '市場調査'), '市場', '市場調査'],
    ['fishbone', (t) => t.replace('引き継ぎがない', '引き継ぎ不足'), '引き継ぎがない', '引き継ぎ不足'], ['wireframe', (t) => t.replace('入力: パスワード', '入力: 合言葉'), 'パスワード', '合言葉'],
    ['manual', (t) => t.replace('領収書を付ける', '写真を付ける'), '領収書を付ける', '写真を付ける'],
  ];
  for (const [kind, by, was, now] of change) {
    const d = make(kind, KIND_TEXTS[kind].sample), again = remake(d, d.kinds[0], by(heldText(d.kinds[0], d.els)));
    assert.deepEqual(ids(again), ids(d), kind);
    if (kind !== 'er') assert.equal(said(again.els.find((e) => e.id === withWords(d, was).id)!), now, kind);
  }
  // A branch put in above the others: theirs are theirs.
  const d = make('mindmap', KIND_TEXTS.mindmap.sample), again = remake(d, d.kinds[0], heldText(d.kinds[0], d.els).replace('  市場', '  目的\n  市場'));
  for (const w of ['市場', '競合', '機能', '費用']) assert.equal(withWords(again, w).id, withWords(d, w).id, w);
  assert.equal(again.els.length, d.els.length + 2);
});

test('words that look like the writing itself come back as they are', () => {
  const odd = ['a: b > c', '- x, y', '1. 一\n二', 'A -> B: [c] | d', '表: 1 / 2', '#見出し', '\\n', '画像', '注意: z', '注文 (仮)'];
  const specs: Record<string, unknown>[] = [
    { op: 'sequence', actors: odd.map((label, i) => ({ key: `a${i}`, label })), messages: odd.map((label, i) => ({ from: `a${i}`, to: `a${(i + 1) % odd.length}`, label })) },
    { op: 'er', tables: [...odd.map((name, i) => ({ key: `t${i}`, name, columns: odd.map((n) => ({ name: n.replace('\n', ' '), type: 'int' })) })), { key: 'x1', name: '同じ' }, { key: 'x2', name: '同じ' }], relations: [{ from: 'x1', to: 'x2', kind: '1-n', label: 'a > b: [c]' }, { from: 't1', to: 't2' }] },
    { op: 'swimlane', lanes: [...odd.map((label, i) => ({ key: `l${i}`, label })), { key: 'none', label: '空' }], steps: odd.flatMap((label, i) => [{ key: `s${i}`, lane: `l${i}`, label }, { key: `r${i}`, lane: 'l0', label: '同じ' }]), edges: odd.slice(1).map((label, i) => ({ from: `s${i}`, to: `s${i + 1}`, label })) },
    { op: 'mindmap', root: { label: odd[1], children: odd.map((label) => ({ label, children: odd.map((l) => ({ label: l })) })) } },
    { op: 'fishbone', effect: odd[2], causes: odd.map((label) => ({ label, causes: odd.slice(0, 3) })) },
    { op: 'wireframe', screens: [{ key: 'a', title: odd[0], parts: [...odd.map((label) => ({ type: 'text', label })), ...odd.map((label) => ({ type: 'button', label })), { type: 'list', items: odd.map((x) => x.replace('\n', ' ')) }, { type: 'table', columns: ['a', 'b'], rows: [['', ''], ['1, 2 / 3', '']] }, { type: 'row', parts: [{ type: 'button', label: 'x', key: 'x' }, { type: 'card', label: 'c', parts: [{ type: 'text', label: '中' }] }] }, { type: 'space', height: 30 }, { type: 'card', parts: [{ type: 'card', parts: [{ type: 'text', label: 'in' }] }, { type: 'text', label: 'out' }] }] }, { key: 'b', title: '同じ', parts: ['b'] }, { key: 'c', title: '同じ', parts: ['c'] }], links: [{ from: 'a.x', to: 'b', label: odd[3] }, { from: 'a.x', to: 'c' }, { from: 'b', to: 'c' }] },
    { op: 'manual', title: odd[2], steps: odd.map((title) => ({ title, text: odd.join('\n'), note: 'a\nb' })) },
  ];
  for (const op of specs) {
    const d = run(EMPTY, [op]), again = remake(d, d.kinds[0]);
    assert.deepEqual(ids(again), ids(d), String(op.op));
    for (const e of d.els) assert.equal(said(again.els.find((x) => x.id === e.id)!).replace(/\s/g, ''), said(e).replace(/\s/g, ''), `${String(op.op)} ${e.key}`);
    assert.deepEqual(heldKind(again.kinds[0], again.els).spec, heldKind(d.kinds[0], d.els).spec, String(op.op));
  }
});

test('which diagram a choice belongs to: one, or none', () => {
  const d = make('mindmap', KIND_TEXTS.mindmap.sample, make('er', KIND_TEXTS.er.sample)), [er, mind] = d.kinds;
  const loose = run(d, [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0 } }]);
  assert.equal(kindOf([el(d, '顧客')], d.els, d.kinds), er);
  assert.equal(kindOf([withWords(d, '市場'), loose.els.at(-1)!], loose.els, d.kinds), mind);
  assert.equal(kindOf([el(d, '顧客'), withWords(d, '市場')], d.els, d.kinds), null);
  assert.equal(kindOf([loose.els.at(-1)!], loose.els, d.kinds), null);
});

test('a template with a diagram in it, placed twice: each is its own, made again on its own, with what was changed by hand', () => {
  let d = make('mindmap', KIND_TEXTS.mindmap.sample);
  d = run(d, [{ op: 'update', id: withWords(d, '費用').id, set: { text: 'お金' } }]);
  const text = templateText(d.els, { kinds: d.kinds }, {}, { name: 'x', description: '', tags: [], slots: [{ key: 'mindmap.1', hint: '' }, { key: 'mindmap.3', hint: '' }] });
  const t = readTemplate(text, 'x', 'user');
  assert.ok(t);
  if (!t) return;
  assert.equal(slotWords(t, 'mindmap.3'), 'お金');
  const put = (on: Drawing, op: Record<string, unknown>): Drawing => {
    const r = applyOps(on.els, [{ op: 'template', id: 'x', ...op }], { ...ctx(on), template: () => t });
    assert.ok(r.ok, r.ok ? '' : r.error);
    return r.ok ? { els: r.elements, kinds: r.kinds ?? on.kinds } : on;
  };
  const one = put(EMPTY, {}), two = put(one, { prefix: 't2', fill: { 'mindmap.1': '市場の大きさ' } });
  assert.deepEqual(two.kinds.map((k) => k.key), ['mindmap', 't2.mindmap']);
  assert.equal(heldText(two.kinds[1], two.els).split('\n').slice(0, 2).join(), '新サービス,  市場の大きさ');
  assert.match(heldText(two.kinds[1], two.els), /\n {2}お金$/);
  assert.ok(two.els.some((e) => e.key === 't2.mindmap>t2.mindmap.1'));
  const again = remake(two, two.kinds[1], heldText(two.kinds[1], two.els).replace('お金', '予算'));
  assert.deepEqual(ids(again), ids(two));
  assert.deepEqual(one.els.map((e) => again.els.find((x) => x.id === e.id)), one.els);
});

test('the clipboard and the scratchpad carry the diagrams that lie whole in what is taken', () => {
  const d = make('er', KIND_TEXTS.er.sample);
  assert.equal(readClipboard(makeClipboard(d.els, {}, kindsWithin(d.els, d.els, d.kinds)))?.kinds?.[0].key, 'er');
  assert.equal(readClipboard(makeClipboard(d.els, {}))?.kinds, undefined);
  assert.equal(readScratchpadItem(scratchpadText(d.els, d.els, {}, d.kinds) ?? '', 'a')?.kinds?.[0].key, 'er');
  assert.equal(readScratchpadItem(scratchpadText(d.els.slice(1), d.els, {}, d.kinds) ?? '', 'a')?.kinds, undefined);
});

test('a message put into a sequence by an agent leaves what was changed by hand', () => {
  let d = run(EMPTY, [{ op: 'sequence', messages: [{ from: 'a', to: 'b', label: '頼む' }, { from: 'b', to: 'a', label: '返す', kind: 'reply' }] }]);
  d = run(d, [{ op: 'label', id: 'm1', text: 'お願いする' }, { op: 'update', id: 'a', set: { text: '人' } }]);
  d = run(d, [{ op: 'sequence', messages: [{ from: 'a', to: 'b', label: 'もう一度', after: 'm1' }] }]);
  assert.equal(heldText(d.kinds[0], d.els), '人 -> b: お願いする\n人 -> b: もう一度\nb --> 人: 返す');
  assert.equal(said(el(d, 'm1')), 'お願いする');
  assert.equal(said(el(d, 'a')), '人');
});

test('the keys an agent gave stay its keys after the text made the diagram again, and its operation goes on from there', () => {
  let d = run(EMPTY, [{ op: 'swimlane', key: 'flow', lanes: [{ key: 's', label: '営業' }, { key: 'b', label: '上長' }], steps: [{ key: 'q', lane: 's', label: '見積' }, { key: 'ok', lane: 'b', label: '承認' }], edges: [{ from: 'q', to: 'ok', key: 'go' }] }]);
  const was = d;
  d = remake(d, d.kinds[0], '営業: 見積書 > 上長: 承認 > 営業: 送る');
  assert.deepEqual(d.kinds.map((k) => k.key), ['flow']);
  for (const k of ['s', 'b', 'q', 'ok', 'go']) assert.equal(el(d, k).id, el(was, k).id, k);
  d = run(d, [{ op: 'swimlane', key: 'flow', lanes: [{ key: 's', label: '営業' }], steps: [{ key: 'q', lane: 's', label: '見積' }], edges: [] }]);
  assert.deepEqual(d.els.map((e) => e.key).sort(), ['q', 's']);
});

test('diagrams 0.9.14 made open with their text, and are made again in place from it', () => {
  for (const kind of ['sequence', 'er', 'mindmap', 'wireframe'] as const) {
    const file = parse(readFileSync(new URL(`./fixtures/kinds-0.9.14/${kind}.konai`, import.meta.url), 'utf8'));
    assert.ok(file.ok);
    if (!file.ok) continue;
    const d: Drawing = { els: file.elements, kinds: file.appState.kinds ?? [] };
    assert.equal(heldText(d.kinds[0], d.els), KIND_TEXTS[kind].sample, kind);
    const again = remake(d, d.kinds[0]);
    assert.deepEqual(ids(again), ids(d), kind);
    for (const e of d.els) { const n = again.els.find((x) => x.id === e.id)!; assert.ok(Math.abs(n.x - e.x) <= 1 && Math.abs(n.y - e.y) <= 1, `${kind} ${e.key}`); }
  }
});

test('every kind placed from a template under a prefix: its text is the template\'s, and it is made again in place', () => {
  for (const kind of KIND_NAMES) {
    const d = make(kind, KIND_TEXTS[kind].sample);
    const t = readTemplate(templateText(d.els, { kinds: d.kinds }, {}, { name: 'x', description: '', tags: [], slots: [] }), 'x', 'user')!;
    const put = (on: Drawing, prefix: string): Drawing => { const r = applyOps(on.els, [{ op: 'template', id: 'x', prefix }], { ...ctx(on), template: () => t }); assert.ok(r.ok, r.ok ? '' : r.error); return r.ok ? { els: r.elements, kinds: r.kinds ?? on.kinds } : on; };
    const two = put(d, 't2'), mine = two.kinds[1];
    assert.equal(heldText(mine, two.els), heldText(d.kinds[0], d.els), kind);
    const again = remake(two, mine);
    assert.deepEqual(ids(again), ids(two), kind);
    for (const e of two.els) assert.equal(again.els.find((x) => x.id === e.id)?.key, e.key, kind);
    near(corner(of(again, again.kinds.find((k) => k.key === mine.key)!)), corner(of(two, mine)));
    // And a copy of that one.
    const three = run(again, [{ op: 'duplicate', ids: of(two, mine).map((e) => e.id), dx: 0, dy: 3000 }]);
    assert.equal(three.kinds.length, 3, kind);
    assert.equal(heldText(three.kinds[2], three.els), heldText(mine, two.els), kind);
    assert.deepEqual(ids(remake(three, three.kinds[2])), ids(three), kind);
  }
});

test('a line a diagram hangs together by, led to a box of a person\'s own, stays there; the diagram draws its own anew', () => {
  for (const kind of ['mindmap', 'manual'] as const) {
    let d = make(kind, KIND_TEXTS[kind].sample);
    const line = d.els.find((e) => isLinear(e) && e.endBinding && e.key?.includes('>'))!;
    const text = heldText(d.kinds[0], d.els);
    d = run(d, [{ op: 'create', element: { type: 'rectangle', key: 'mine', x: 0, y: 1900 } }, { op: 'reconnect', id: line.id, from: 'mine' }]);
    assert.equal(heldText(d.kinds[0], d.els), text, kind);
    const again = remake(d, d.kinds[0]), loose = again.els.find((e) => e.id === line.id);
    assert.ok(loose && isLinear(loose) && loose.key === undefined && loose.startBinding?.elementId === el(again, 'mine').id, kind);
    assert.equal(again.els.length, d.els.length + 1, kind);
    assert.ok(again.els.some((e) => e.key === line.key), kind);
  }
});
