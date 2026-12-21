// The kinds for what varies in number — fishbone, json, wireframe, manual — through the operations: what they
// make, that nothing in it looks wrong, what giving them again changes, and their writing line by line.
// See docs/superpowers/specs/2026-12-22-examples-design.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { endPoints } from '../src/core/bindings.ts';
import { outerBounds } from '../src/core/rotate.ts';
import { KIND_TEXTS, kindText, parseKindText } from '../src/core/kindText.ts';
import { KIND_NAMES } from '../src/core/kinds.ts';
import type { KindRecord } from '../src/core/kinds.ts';
import { approxMeasure } from '../src/mcp/measure.ts';
import type { DrawElement, LinearElement, TableElement } from '../src/core/types.ts';
import { readTemplateMeta, templateListing } from '../src/core/templates.ts';
import type { Template } from '../src/core/templates.ts';
import { DEFAULT_APP_STATE } from '../src/core/scene.ts';
import { builtinTemplates } from '../src/core/builtinTemplates.ts';

const ctx = (more: Partial<OpsContext> = {}): OpsContext => ({ measure: approxMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', ...more });
const run = (els: readonly DrawElement[], ops: unknown[], c: OpsContext = ctx()) => { const r = applyOps(els, ops, c); if (!r.ok) throw new Error(`${r.index}: ${r.error}`); return r; };
const refused = (els: readonly DrawElement[], ops: unknown[]): string => { const r = applyOps(els, ops, ctx()); assert.equal(r.ok, false); return r.ok ? '' : r.error; };
const key = (els: readonly DrawElement[], k: string): DrawElement => { const el = els.find((e) => e.key === k); assert.ok(el, `no ${k}`); return el; };
const line = (els: readonly DrawElement[], k: string): LinearElement => { const el = key(els, k); assert.ok(el.type === 'line' || el.type === 'arrow', k); return el as LinearElement; };
const table = (els: readonly DrawElement[], k: string): TableElement => { const el = key(els, k); assert.ok(el.type === 'table', k); return el as TableElement; };
const idOf = (els: readonly DrawElement[], k: string): string => key(els, k).id;
const holds = (a: DrawElement, b: DrawElement): boolean => { const p = outerBounds(a), q = outerBounds(b); return p.x <= q.x && p.y <= q.y && p.x + p.width >= q.x + q.width && p.y + p.height >= q.y + q.height; };

const LATE = { op: 'fishbone', effect: '納期が遅れる', causes: [
  { label: '人', causes: ['経験不足', { label: '引き継ぎがない', causes: ['手順書がない'] }, '担当が 1 人'] },
  { label: '方法', causes: ['レビューが遅い', '見積が甘い'] },
  { label: '道具', key: 'tools', causes: [{ key: 'env', label: 'テスト環境が 1 つ' }] },
  { label: '環境' }] };

test('fishbone: the effect on the right, a spine tied to it, big bones up and down by turns tied to the spine, causes tied to their bones; no warnings', () => {
  const r = run([], [LATE]);
  assert.deepEqual(r.warnings, []);
  const els = r.elements;
  const head = key(els, 'fishbone.effect'), spine = line(els, 'fishbone.spine');
  assert.equal(spine.endBinding?.elementId, head.id);
  const y = endPoints(spine)[0][1];
  const kinds = ['fishbone.1', 'fishbone.2', 'tools', 'fishbone.4'].map((k) => key(els, k));
  assert.deepEqual(kinds.map((k) => k.y + k.height / 2 < y), [true, false, true, false], 'up, down, up, down');
  assert.ok(kinds.every((k) => k.x + k.width < head.x), 'left of the effect');
  for (const k of ['fishbone.1', 'tools']) {
    const bone = line(els, `${k}.bone`);
    assert.deepEqual([bone.startBinding?.elementId, bone.endBinding?.elementId], [idOf(els, k), spine.id]);
    assert.ok(Math.abs(endPoints(bone)[1][1] - y) < 1, 'meets the spine');
  }
  // A cause: its words, a level little bone to its kind's bone.
  const twig = line(els, 'fishbone.1.1.line');
  assert.deepEqual([twig.startBinding?.elementId, twig.endBinding?.elementId], [idOf(els, 'fishbone.1.1'), idOf(els, 'fishbone.1.bone')]);
  const [a, b] = endPoints(twig);
  assert.ok(Math.abs(a[1] - b[1]) < 1.5, `level: ${a[1]} ${b[1]}`);
  // What hangs under a cause is written under it; a key written is the element's.
  const under = key(els, 'fishbone.1.2');
  assert.equal(under.type === 'rectangle' ? under.labels?.center : '', '引き継ぎがない\n– 手順書がない');
  assert.equal(key(els, 'env').type, 'rectangle');
  assert.deepEqual((r.kinds as KindRecord[]).map((k) => [k.key, k.kind]), [['fishbone', 'fishbone']]);
});

test('fishbone given again changes only what differs: a cause more is made, the others are the same elements; one left out is gone', () => {
  const first = run([], [LATE]);
  const more = { ...LATE, causes: [{ label: '人', causes: ['経験不足', '担当が 1 人'] }, ...LATE.causes.slice(1, 3), { label: '環境', causes: ['割り込みが多い'] }] };
  const second = run(first.elements, [more], ctx({ kinds: first.kinds }));
  assert.deepEqual(second.warnings, []);
  for (const k of ['fishbone.effect', 'fishbone.spine', 'fishbone.1', 'fishbone.1.1', 'tools', 'env', 'fishbone.2.bone']) assert.equal(idOf(second.elements, k), idOf(first.elements, k), k);
  assert.ok(second.elements.some((e) => e.key === 'fishbone.4.1'));
  assert.ok(!second.elements.some((e) => e.key === 'fishbone.1.3' || e.key === 'fishbone.1.3.line'), 'the third cause of the first kind is gone');
  // The same again: nothing moves.
  const third = run(second.elements, [more], ctx({ kinds: second.kinds }));
  assert.deepEqual(third.elements.map((e) => [e.id, e.x, e.y]), second.elements.map((e) => [e.id, e.x, e.y]));
});

test('fishbone: other words are read, and what cannot be is refused with an example', () => {
  const r = run([], [{ op: 'fishbone', problem: 'Late', categories: [{ name: 'People', children: ['Too few'] }, 'Method'] }]);
  assert.deepEqual(r.warnings, []);
  assert.ok(r.elements.some((e) => e.type === 'rectangle' && e.labels?.center === 'Too few'));
  assert.match(refused([], [{ op: 'fishbone', causes: [] }]), /fishbone needs an effect and causes: \{op:"fishbone"/);
  assert.match(refused([], [{ op: 'fishbone', effect: 'x', causes: [{ label: 'a', colour: 'red' }] }]), /causes\[0\]\.colour: not a field of a cause/);
  assert.match(refused([], [{ op: 'fishbone', effect: 'x', causes: [{ label: 'a', key: 'k' }, { label: 'b', key: 'k' }] }]), /written twice/);
});

const ORDER = { op: 'json', title: '注文', value: { id: 1024, status: 'shipped', customer: { name: '佐藤 花子', vip: true, address: { zip: '100-0001' } }, items: [{ sku: 'A-1', qty: 2 }, { sku: 'B-7', qty: 1 }], tags: ['急ぎ', '贈答'], note: null, empty: {} } };

test('json: each object a table of key and value; a row that holds an object has a line from that row to its table; no warnings', () => {
  const r = run([], [ORDER]);
  assert.deepEqual(r.warnings, []);
  const els = r.elements;
  const root = table(els, 'json');
  assert.deepEqual(root.cells.map((row) => row.map((c) => c.text)), [['注文', '{ }'], ['id', '1024'], ['status', '"shipped"'], ['customer', '{ }'], ['items', '[ 2 ]'], ['tags', '["急ぎ", "贈答"]'], ['note', 'null'], ['empty', '{ }']]);
  const customer = table(els, 'json.customer'), address = table(els, 'json.customer.address');
  assert.deepEqual(customer.cells[0].map((c) => c.text), ['customer', '{ }']);
  assert.ok(customer.x > root.x + root.width && address.x > customer.x + customer.width, 'to the right, level by level');
  const link = line(els, 'json.customer.in');
  assert.deepEqual([link.startBinding, link.endBinding], [{ elementId: root.id, side: 'right', row: 3 }, { elementId: customer.id, side: 'left', row: 0 }]);
  // A list of objects: each a table named by its place, all from the list's row.
  assert.deepEqual([table(els, 'json.items').cells[0][0].text, table(els, 'json.items.1').cells[0][0].text], ['items[0]', 'items[1]']);
  assert.equal(line(els, 'json.items.1.in').startBinding?.row, 4);
  const tables = els.filter((e) => e.type === 'table');
  for (const a of tables) for (const b of tables) if (a !== b) assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, `${a.key} and ${b.key} apart`);
});

test('json: the text of a JSON is read; a list at the top is a table of its places; long lists of objects show the first few; depth stops it', () => {
  const r = run([], [{ op: 'json', text: '[{"a":1},{"a":2},{"a":3},{"a":4},{"a":5}]', items: 2 }]);
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(table(r.elements, 'json').cells.map((row) => row[1].text), ['[ 5 ]', '{ }', '{ }', '{ }', '{ }', '{ }']);
  assert.equal(r.elements.filter((e) => e.type === 'table').length, 6);
  const shallow = run([], [{ op: 'json', value: { a: { b: { c: 1 } }, list: [{ x: 1 }] }, depth: 1 }]);
  assert.deepEqual(table(shallow.elements, 'json').cells.map((row) => row[1].text), ['{ }', '{ … }', '[ 1 … ]']);
  assert.equal(shallow.elements.length, 1);
  // A long text is cut; a long list of plain values has a table of its own.
  const long = run([], [{ op: 'json', value: { words: 'あ'.repeat(40), many: ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta'] } }]);
  assert.equal(table(long.elements, 'json').cells[1][1].text, `"${'あ'.repeat(24)}…"`);
  assert.deepEqual(table(long.elements, 'json.many').cells.map((row) => row[0].text), ['many', '0', '1', '2', '3', '4', '5']);
});

test('json given again: the same tables, a key more a row more, what is no longer there gone; what cannot be is refused', () => {
  const first = run([], [ORDER]);
  const second = run(first.elements, [{ ...ORDER, value: { ...ORDER.value, total: 3380, customer: { name: '佐藤 花子' } } }], ctx({ kinds: first.kinds }));
  assert.deepEqual(second.warnings, []);
  assert.equal(idOf(second.elements, 'json'), idOf(first.elements, 'json'));
  assert.equal(idOf(second.elements, 'json.customer'), idOf(first.elements, 'json.customer'));
  assert.equal(table(second.elements, 'json').cells.length, 9);
  assert.ok(!second.elements.some((e) => e.key === 'json.customer.address' || e.key === 'json.customer.address.in'));
  assert.match(refused([], [{ op: 'json', text: '{"a": }' }]), /text is not JSON/);
  assert.match(refused([], [{ op: 'json', value: 3 }]), /draws an object or a list/);
  assert.match(refused([], [{ op: 'json' }]), /json needs the value itself/);
  assert.match(refused([], [{ op: 'json', value: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`k${i}`, Object.fromEntries(Array.from({ length: 8 }, (_, j) => [`m${j}`, { a: 1 }]))])) }]), /more than 60 tables/);
});

const SHOP = { op: 'wireframe', screens: [
  { key: 'login', title: 'ログイン', device: 'phone', parts: [
    { type: 'heading', label: 'ログイン' }, { type: 'input', label: 'メールアドレス', placeholder: 'you@example.com' }, { type: 'input', label: 'パスワード' },
    { type: 'checkbox', label: 'ログインしたままにする', checked: true }, { type: 'button', key: 'submit', label: 'ログイン', primary: true }, { type: 'link', label: 'パスワードを忘れた' }] },
  { key: 'home', title: 'ホーム', device: 'phone', parts: [
    { type: 'nav', label: 'ニュース', items: ['検索', '設定'] }, { type: 'tabs', items: ['新着', 'お気に入り'] }, { type: 'image', label: '今日の特集', height: 90 }, { type: 'list', items: ['記事 1', '記事 2'] },
    { type: 'row', parts: [{ type: 'button', label: '前へ' }, { type: 'button', key: 'next', label: '次へ' }] }] },
  { key: 'detail', title: '記事', parts: [
    { type: 'heading', label: '記事の題' }, '本文がここに入ります。長い文は幅に合わせて折り返されます。',
    { type: 'card', label: 'コメント', parts: [{ type: 'textarea', placeholder: 'コメントを書く' }, { type: 'select', label: '公開範囲', value: '全員' }, { type: 'divider' }, { type: 'button', label: '送信', align: 'right' }] },
    { type: 'table', columns: ['日付', '名前'], rows: [['12/1', '佐藤']] }] }],
  links: [{ from: 'login.submit', to: 'home', label: '成功' }, { from: 'home.next', to: 'detail' }, { from: 'detail', to: 'login', label: 'ログアウト' }, { from: 'login', to: 'detail' }] };

test('wireframe: each screen a frame that holds its parts, top to bottom, side by side in a row; arrows from a part to the next screen; no warnings', () => {
  const r = run([], [SHOP]);
  assert.deepEqual(r.warnings, []);
  const els = r.elements;
  const [login, home, detail] = ['login', 'home', 'detail'].map((k) => key(els, k));
  assert.ok(login.x + login.width < home.x && home.x + home.width < detail.x && login.y === home.y, 'side by side, their tops level');
  assert.deepEqual([login.width, detail.width], [300, 640]);
  // Every part of a screen is inside its frame and in its group.
  for (const [frame, name] of [[login, 'login'], [home, 'home'], [detail, 'detail']] as const) {
    const mine = els.filter((e) => e.key?.startsWith(`${name}.`) && !e.key.includes('>'));
    assert.ok(mine.length >= 5 && mine.every((e) => holds(frame, e)), `${name}: its parts inside`);
    assert.ok(mine.every((e) => e.groupIds?.[0] === frame.groupIds?.[0]) && frame.groupIds?.length === 1, `${name}: one group`);
  }
  const submit = key(els, 'login.submit'), heading = key(els, 'login.p1');
  assert.deepEqual([submit.type === 'rectangle' ? submit.labels?.center : '', heading.type === 'text' ? heading.text : ''], ['ログイン', 'ログイン']);
  assert.ok(heading.y < key(els, 'login.p2').y && key(els, 'login.p2').y < submit.y, 'top to bottom as written');
  const [prev, next] = [key(els, 'home.p5'), key(els, 'home.next')];
  assert.ok(prev.y === next.y && prev.x + prev.width < next.x, 'a row: side by side');
  // The arrows.
  const go = line(els, 'login>home');
  assert.deepEqual([go.type, go.label, go.startBinding?.elementId, go.endBinding?.elementId], ['arrow', '成功', submit.id, home.id]);
  assert.equal(line(els, 'home>detail').startBinding?.elementId, next.id);
  const back = line(els, 'detail>login');
  assert.ok(Math.max(...back.points.map((p) => back.y + p[1])) > Math.max(login.y + login.height, home.y + home.height, detail.y + detail.height), 'back under the screens');
  const over = line(els, 'login>detail');
  assert.ok(Math.min(...over.points.map((p) => over.y + p[1])) < login.y, 'past a screen over the top');
});

test('wireframe given again: the same elements, a part changed in place, a part taken out gone; one screen may be written flat', () => {
  const first = run([], [SHOP]);
  const login = { ...SHOP.screens[0], parts: [...SHOP.screens[0].parts.slice(0, 3), { type: 'button', key: 'submit', label: 'サインイン', primary: true }] };
  const second = run(first.elements, [{ ...SHOP, screens: [login, ...SHOP.screens.slice(1)] }], ctx({ kinds: first.kinds }));
  assert.deepEqual(second.warnings, []);
  for (const k of ['login', 'login.p1', 'login.p2', 'login.submit', 'home', 'home.next', 'detail']) assert.equal(idOf(second.elements, k), idOf(first.elements, k), k);
  const submit = key(second.elements, 'login.submit');
  assert.equal(submit.type === 'rectangle' ? submit.labels?.center : '', 'サインイン');
  assert.ok(!second.elements.some((e) => e.key === 'login.p4' || e.key === 'login.p4.label' || e.key === 'login.p5'), 'the checkbox and the link are gone');
  // Screens of one device are as tall as the tallest of them.
  assert.deepEqual([key(second.elements, 'login').height, key(first.elements, 'login').height], [key(second.elements, 'home').height, key(first.elements, 'home').height]);
  assert.notEqual(key(second.elements, 'detail').height, key(second.elements, 'home').height);
  // The arrows are the same elements too (leftovers, 2026-12-22), led as a drawing made at once leads them.
  const atOnce = run([], [{ ...SHOP, screens: [login, ...SHOP.screens.slice(1)] }]);
  for (const k of ['login>home', 'home>detail', 'detail>login', 'login>detail']) {
    assert.equal(idOf(second.elements, k), idOf(first.elements, k), k);
    const now = line(second.elements, k), fresh = line(atOnce.elements, k);
    assert.deepEqual(now.points.map(([x, y]) => [Math.round(now.x + x), Math.round(now.y + y)]), fresh.points.map(([x, y]) => [Math.round(fresh.x + x), Math.round(fresh.y + y)]), k);
  }
  // An arrow keeps the look it was given.
  const red = run(second.elements, [{ op: 'update', id: 'login>home', set: { strokeColor: '#e03131', strokeStyle: 'dashed' } }], ctx({ kinds: second.kinds }));
  const third = run(red.elements, [SHOP], ctx({ kinds: red.kinds ?? second.kinds }));
  const arrow = line(third.elements, 'login>home');
  assert.deepEqual([arrow.strokeColor, arrow.strokeStyle, arrow.label, arrow.type], ['#e03131', 'dashed', '成功', 'arrow']);
  const flat = run([], [{ op: 'wireframe', title: '設定', parts: [{ type: 'heading', label: '設定' }, { type: 'toggle', label: '通知' }, { type: 'btn', label: '保存' }] }]);
  assert.deepEqual(flat.warnings, []);
  assert.ok(flat.elements.some((e) => e.key === 'screen') && flat.elements.some((e) => e.type === 'rectangle' && e.labels?.center === '保存'));
});

test('wireframe: what cannot be is refused, saying what there is', () => {
  assert.match(refused([], [{ op: 'wireframe' }]), /wireframe needs screens: \{op:"wireframe"/);
  assert.match(refused([], [{ op: 'wireframe', screens: [{ key: 'a', parts: [{ type: 'slider', label: 'x' }] }] }]), /screens\[0\]\.parts\[0\]\.type: no part "slider" \(the parts: heading, text, input/);
  assert.match(refused([], [{ op: 'wireframe', screens: [{ key: 'a', parts: ['x'] }, { key: 'b', parts: ['y'] }], links: [{ from: 'a.save', to: 'b' }] }]), /links\[0\]\.from: no screen or part a\.save/);
  assert.match(refused([], [{ op: 'wireframe', screens: [{ key: 'a', parts: ['x'] }], links: [{ from: 'a', to: 'c' }] }]), /links\[0\]\.to: no screen c \(the screens: a\)/);
  assert.match(refused([], [{ op: 'wireframe', screens: [{ key: 'a', device: 'watch', parts: ['x'] }] }]), /device must be desktop, tablet or phone/);
});

const EXPENSE = { op: 'manual', title: '経費を申請する', steps: [
  { title: '申請画面を開く', text: 'メニューの「経費」から「新規申請」を押します。', screen: { title: 'メニュー', parts: [{ type: 'nav', items: ['ホーム', '経費'] }, { type: 'button', label: '新規申請', accent: true }] } },
  { title: '領収書を付ける', text: '写真を選びます。', caution: '金額が読めない写真は差し戻されます。' },
  { title: '申請する', note: '承認は 3 営業日以内です。' },
  '結果のメールを待つ'] };

test('manual: a title, the steps numbered from the top with their words, a caution and a note in boxes, a screen beside its step, arrows from number to number; no warnings', () => {
  const r = run([], [EXPENSE]);
  assert.deepEqual(r.warnings, []);
  const els = r.elements;
  const title = key(els, 'manual.title');
  assert.equal(title.type === 'text' ? title.text : '', '経費を申請する');
  const numbers = [1, 2, 3, 4].map((n) => key(els, `manual.${n}`));
  assert.deepEqual(numbers.map((n) => (n.type === 'rectangle' ? n.labels?.center : '')), ['1', '2', '3', '4']);
  assert.ok(numbers.every((n, i) => (i ? n.y > numbers[i - 1].y + numbers[i - 1].height : n.y > title.y + title.height)), 'from the top down');
  const words = (k: string): string => { const el = key(els, k); return el.type === 'text' ? el.text : el.type === 'rectangle' ? el.labels?.center ?? '' : ''; };
  assert.deepEqual([words('manual.1.title'), words('manual.2.text'), words('manual.2.caution'), words('manual.3.note'), words('manual.4.title')], ['申請画面を開く', '写真を選びます。', '注意：金額が読めない写\n真は差し戻されます。', '補足：承認は 3 営業日以内です。', '結果のメールを待つ']);
  assert.ok(key(els, 'manual.1.title').x > numbers[0].x + numbers[0].width && Math.abs(key(els, 'manual.1.title').y - numbers[0].y) < 20, 'the words beside the number');
  // The screen of the first step: beside its words, its parts inside.
  const screen = key(els, 'manual.1.screen');
  assert.ok(screen.x > key(els, 'manual.1.text').x + key(els, 'manual.1.text').width && screen.y === numbers[0].y);
  assert.ok(els.filter((e) => e.key?.startsWith('manual.1.screen.')).every((e) => holds(screen, e)));
  assert.ok(numbers[1].y >= screen.y + screen.height, 'the next step under the screen');
  const arrow = line(els, 'manual.1>manual.2');
  assert.deepEqual([arrow.type, arrow.startBinding?.elementId, arrow.endBinding?.elementId], ['arrow', numbers[0].id, numbers[1].id]);
});

test('manual given again: the same elements, a step put in between; in English the words are English; what cannot be is refused', () => {
  const first = run([], [EXPENSE]);
  const steps = [EXPENSE.steps[0], { title: '金額を入れる', key: 'amount' }, ...EXPENSE.steps.slice(1)];
  const second = run(first.elements, [{ ...EXPENSE, steps }], ctx({ kinds: first.kinds }));
  assert.deepEqual(second.warnings, []);
  for (const k of ['manual.title', 'manual.1', 'manual.1.title', 'manual.1.screen', 'manual.3']) assert.equal(idOf(second.elements, k), idOf(first.elements, k), k);
  assert.ok(second.elements.some((e) => e.key === 'amount>manual.3') && !second.elements.some((e) => e.key === 'manual.1>manual.2'));
  const en = run([], [{ op: 'manual', steps: [{ title: 'Open', warning: 'Slow on Mondays.', tip: 'Use the shortcut.' }] }]);
  assert.ok(en.elements.some((e) => e.type === 'rectangle' && e.labels?.center === 'Caution: Slow on Mondays.') && en.elements.some((e) => e.type === 'rectangle' && e.labels?.center === 'Note: Use the shortcut.'));
  assert.match(refused([], [{ op: 'manual', title: 'x' }]), /manual needs steps: \{op:"manual"/);
  assert.match(refused([], [{ op: 'manual', steps: [{ title: 'a', when: 'now' }] }]), /steps\[0\]\.when: not a field of a step/);
  assert.match(refused([], [{ op: 'manual', steps: [{ text: 'no title' }] }]), /steps\[0\]\.title must be a text/);
});

test('every kind has its writing line by line: the sample is read, drawn without warnings, and written back to a text that reads the same', () => {
  for (const kind of KIND_NAMES) {
    const read = parseKindText(kind, KIND_TEXTS[kind].sample);
    assert.ok(read.ok, `${kind}: ${read.ok ? '' : read.error}`);
    if (!read.ok) continue;
    const r = run([], [read.op]);
    assert.deepEqual(r.warnings, [], kind);
    const record = (r.kinds as KindRecord[])[0];
    assert.equal(record.kind, kind);
    const back = kindText(kind, record.spec);
    const again = parseKindText(kind, back, record.spec);
    assert.ok(again.ok, `${kind} written back: ${again.ok ? '' : again.error}\n${back}`);
    if (!again.ok) continue;
    // Drawn again from the text written back: the same elements where they were.
    const second = run(r.elements, [again.op], ctx({ kinds: r.kinds }));
    assert.deepEqual(second.warnings, [], `${kind} again`);
    assert.deepEqual(second.elements.map((e) => [e.key, Math.round(e.x), Math.round(e.y)]).sort(), r.elements.map((e) => [e.key, Math.round(e.x), Math.round(e.y)]).sort(), `${kind}: nothing moves\n${back}`);
  }
});

test('the writing line by line of the new kinds: what is read, and what cannot be', () => {
  const fish = parseKindText('fishbone', '遅れる\n  人\n    経験不足\n      研修がない\n  方法');
  assert.deepEqual(fish.ok && fish.op, { op: 'fishbone', effect: '遅れる', causes: [{ label: '人', causes: [{ label: '経験不足', causes: [{ label: '研修がない' }] }] }, { label: '方法' }] });
  assert.equal(parseKindText('fishbone', '遅れる').ok, false);
  const json = parseKindText('json', 'title: 設定\n{"a": [1, 2]}');
  assert.deepEqual(json.ok && json.op, { op: 'json', title: '設定', value: { a: [1, 2] } });
  const bad = parseKindText('json', '{a: 1}');
  assert.ok(!bad.ok && /JSON として読めません/.test(bad.error));
  const wire = parseKindText('wireframe', '# 一覧\nメニュー: ホーム, 設定\nカード: 絞り込み\n  入力: 名前\n  ボタン: 戻る | 主ボタン: 検索 -> 結果\n# 結果 (スマホ)\n表: 名前, 日付\nただの文');
  assert.deepEqual(wire.ok && wire.op, { op: 'wireframe', screens: [
    { key: '一覧', title: '一覧', parts: [{ type: 'nav', items: ['ホーム', '設定'] }, { type: 'card', label: '絞り込み', parts: [{ type: 'input', label: '名前' }, { type: 'row', parts: [{ type: 'button', label: '戻る' }, { type: 'button', label: '検索', primary: true, key: 'k1' }] }] }] },
    { key: '結果', title: '結果', device: 'phone', parts: [{ type: 'table', columns: ['名前', '日付'] }, { type: 'text', label: 'ただの文' }] }],
    links: [{ from: '一覧.k1', to: '結果' }] });
  const lost = parseKindText('wireframe', '# 一覧\nボタン: 次 -> どこか');
  assert.ok(!lost.ok && /2 行目/.test(lost.error));
  const manual = parseKindText('manual', '使い方\n1. 開く\n   メニューから開きます。\n   2 行目の説明\n   注意: 遅いです\n   画面(入口): ボタン: 開く | 入力: 名前\n2. 閉じる\n   補足: いつでも');
  assert.deepEqual(manual.ok && manual.op, { op: 'manual', title: '使い方', steps: [
    { title: '開く', text: 'メニューから開きます。\n2 行目の説明', caution: '遅いです', screen: { parts: [{ type: 'button', label: '開く' }, { type: 'input', label: '名前' }], title: '入口' } },
    { title: '閉じる', note: 'いつでも' }] });
  assert.equal(parseKindText('manual', '題だけ').ok, false);
});

// ---- a picture changed for another (update set.icon), and a template's slot for a picture ----

/** A library of pictures named by their id: wide.png 200×100, tall.png 50×100, any other 64×64; `none` is not there. */
const pictures: OpsContext['image'] = (icon) => (icon === 'none' ? 'no icon none'
  : { fileId: `file-${icon}`, entry: { mimeType: 'image/png', dataURL: 'data:image/png;base64,AA==' }, width: icon === 'wide.png' ? 200 : icon === 'tall.png' ? 50 : 64, height: icon === 'wide.png' || icon === 'tall.png' ? 100 : 64 });

test('update set.icon: a picture is changed for another where it stood — the same middle, the same long side, its own proportions', () => {
  const c = ctx({ image: pictures });
  const first = run([], [{ op: 'create', element: { type: 'image', key: 'logo', icon: 'wide.png', x: 100, y: 100, width: 120 } }], c);
  const was = key(first.elements, 'logo');
  assert.deepEqual([was.width, was.height], [120, 60]);
  const second = run(first.elements, [{ op: 'update', id: 'logo', set: { icon: 'tall.png' } }], c);
  const now = key(second.elements, 'logo');
  assert.deepEqual([now.id, now.type === 'image' && now.fileId, now.width, now.height], [was.id, 'file-tall.png', 60, 120]);
  assert.deepEqual([now.x + now.width / 2, now.y + now.height / 2], [was.x + was.width / 2, was.y + was.height / 2]);
  assert.ok(second.files['file-tall.png'], 'the new picture is kept with the drawing');
  assert.match(refused(first.elements, [{ op: 'update', id: 'logo', set: { icon: 'x.png' } }]), /icons are not available here/);
  const none = applyOps(first.elements, [{ op: 'update', id: 'logo', set: { icon: 'none' } }], c);
  assert.ok(!none.ok && /icon: no icon none/.test(none.error));
});

test('update set.icon on a box that holds a picture changes the box\'s picture; a thing that takes none says so', () => {
  const c = ctx({ image: pictures });
  const first = run([], [{ op: 'diagram', nodes: [{ key: 'db', label: 'DB', icon: 'a.png' }, { key: 'api', label: 'API' }], edges: [{ from: 'api', to: 'db' }] }, { op: 'create', element: { type: 'ellipse', key: 'round', x: 600, y: 0 } }, { op: 'create', ref: 'bare', element: { type: 'rectangle', x: 900, y: 0 } }], c);
  const second = run(first.elements, [{ op: 'update', id: 'db', set: { icon: 'b.png' } }, { op: 'update', id: 'api', set: { icon: 'a.png' } }], c);
  const db = key(second.elements, 'db'), api = key(second.elements, 'api');
  const inGroup = (box: DrawElement) => second.elements.filter((e) => e.type === 'image' && e.groupIds?.[0] === box.groupIds?.[0]).map((e) => (e.type === 'image' ? e.fileId : ''));
  assert.deepEqual([inGroup(db), inGroup(api)], [['file-b.png'], ['file-a.png']]);
  assert.equal(db.id, idOf(first.elements, 'db'));
  assert.equal(api.type === 'rectangle' ? api.labels?.bottom : '', 'API', 'its words go under the picture');
  assert.deepEqual(second.warnings, []);
  const round = applyOps(first.elements, [{ op: 'update', id: 'round', set: { icon: 'a.png' } }], c);
  assert.ok(!round.ok && /only a picture \(an image\) or a rectangle with a key takes a picture/.test(round.error));
  // A box drawn by hand has no key.
  const byHand = first.elements.map((e) => { if (e.key !== 'bare') return e; const { key: _key, ...plain } = e; return plain as DrawElement; });
  const bare = applyOps(byHand, [{ op: 'update', id: idOf(first.elements, 'bare'), set: { icon: 'a.png' } }], c);
  assert.ok(!bare.ok && /give the box a key first/.test(bare.error), bare.ok ? '' : bare.error);
});

test('a template\'s slot for a picture: fill names another picture; a box with words and a picture takes both', () => {
  const c = ctx({ image: pictures });
  const made = run([], [{ op: 'create', element: { type: 'image', key: 'logo', icon: 'wide.png', x: 0, y: 0 } }, { op: 'diagram', layout: 'keep', nodes: [{ key: 'db', label: 'DB', icon: 'a.png' }] }], c);
  const meta = readTemplateMeta({ name: 'with pictures', slots: [{ key: 'logo', hint: 'the logo', what: 'icon' }, { key: 'db', hint: 'the store' }, { key: 'gone', what: 'icon' }] }, 't', made.elements);
  assert.deepEqual(meta.slots, [{ key: 'logo', hint: 'the logo', what: 'icon' }, { key: 'db', hint: 'the store' }]);
  const t: Template = { id: 't', source: 'project', ...meta, elements: made.elements, appState: { ...DEFAULT_APP_STATE }, files: made.files };
  assert.deepEqual((templateListing(t).slots as unknown[])[0], { key: 'logo', hint: 'the logo', what: 'icon', now: '' });
  const withT = ctx({ image: pictures, template: () => t });
  const r = run([], [{ op: 'template', id: 't', fill: { logo: 'tall.png', db: { label: 'MySQL', icon: 'b.png' } } }], withT);
  const logo = key(r.elements, 'logo'), db = key(r.elements, 'db');
  assert.equal(logo.type === 'image' && logo.fileId, 'file-tall.png');
  assert.equal(db.type === 'rectangle' ? db.labels?.bottom : '', 'MySQL');
  assert.ok(r.elements.some((e) => e.type === 'image' && e.fileId === 'file-b.png' && e.groupIds?.[0] === db.groupIds?.[0]));
  assert.ok(r.files['file-tall.png'] && r.files['file-b.png']);
  const bad = applyOps([], [{ op: 'template', id: 't', fill: { logo: { cells: [] } } }], withT);
  assert.ok(!bad.ok && /fill\.logo/.test(bad.error));
  const none = applyOps([], [{ op: 'template', id: 't', fill: { logo: 'none' } }], withT);
  assert.ok(!none.ok && /fill\.logo: icon: no icon none/.test(none.error), none.ok ? '' : none.error);
});

test('an example placed, shown as its text and given back as it is: nothing changes (no element made, moved, or taken away, no words lost)', () => {
  const all = builtinTemplates();
  for (const t of all) {
    const record = t.appState.kinds?.[0];
    if (!record) continue;
    const placed = run([], [{ op: 'template', id: t.id }], ctx({ template: () => t }));
    const shown = kindText(record.kind, record.spec);
    const read = parseKindText(record.kind, shown, record.spec);
    assert.ok(read.ok, `${t.id}: ${read.ok ? '' : read.error}\n${shown}`);
    if (!read.ok) continue;
    // (Measured here as these tests measure: the kind given once more as it was told is what to compare with.)
    const told = run(placed.elements, [{ ...record.spec, op: record.kind, key: record.key }], ctx({ kinds: placed.kinds }));
    const again = run(told.elements, [{ ...read.op, key: record.key }], ctx({ kinds: told.kinds }));
    const face = (els: readonly DrawElement[]) => els.map((e) => JSON.stringify([e.key?.includes('>') ? '' : e.id, e.key, e.type, Math.round(e.x), Math.round(e.y), Math.round(e.width), Math.round(e.height), 'labels' in e ? e.labels : '', e.type === 'text' ? e.text : '', e.type === 'table' ? e.cells.map((r) => r.map((c) => c.text)) : '', e.type === 'line' || e.type === 'arrow' ? e.label : ''])).sort();
    assert.deepEqual(face(again.elements), face(told.elements), `${t.id}\n${shown}`);
    assert.deepEqual(again.warnings, [], t.id);
  }
});

test('the writing line by line keeps what a kind was told: an er of names alone and the kind of a relation, a menu\'s name, a table\'s rows, an arrow\'s words, what a line does not say', () => {
  const er = parseKindText('er', '顧客\n店\n注文: id*, 顧客ID\n店 >[1-n] 注文\n注文.顧客ID > 顧客');
  assert.deepEqual(er.ok && er.op, { op: 'er', tables: [{ key: '顧客', name: '顧客' }, { key: '店', name: '店' }, { key: '注文', name: '注文', columns: [{ name: 'id', pk: true }, { name: '顧客ID' }] }], relations: [{ from: '店', to: '注文', kind: '1-n' }, { from: '注文.顧客ID', to: '顧客', kind: 'n-1' }] });
  assert.deepEqual(run([], [er.ok ? er.op : {}]).warnings, []);
  const before = { screens: [{ key: 'a', title: 'A', parts: [{ type: 'input', label: '名前', placeholder: '山田' }, { type: 'checkbox', label: '同意する', checked: true, key: 'agree' }, { type: 'button', label: '次へ', key: 'next' }] }, { key: 'b', title: 'B', parts: ['x'] }], links: [{ from: 'a.next', to: 'b', label: '進む' }] };
  const shown = kindText('wireframe', before);
  assert.equal(shown, '# A\n入力: 名前\nチェック: 同意する\nボタン: 次へ ->[進む] B\n# B\nx');
  const back = parseKindText('wireframe', `${shown}\nメニュー(店): 買う, 売る\n表(在庫): 品, 数 / りんご, 2 / みかん, 1`, before);
  assert.deepEqual(back.ok && back.op, { op: 'wireframe', screens: [
    { key: 'a', title: 'A', parts: [{ type: 'input', label: '名前', placeholder: '山田' }, { type: 'checkbox', label: '同意する', checked: true, key: 'agree' }, { type: 'button', label: '次へ', key: 'next' }] },
    { key: 'b', title: 'B', parts: [{ type: 'text', label: 'x' }, { type: 'nav', label: '店', items: ['買う', '売る'] }, { type: 'table', label: '在庫', columns: ['品', '数'], rows: [['りんご', '2'], ['みかん', '1']] }] }],
    links: [{ from: 'a.next', to: 'b', label: '進む' }] });
});

test('what is to be changed may be said another way: key for id, keys for ids; a column by its name alone; a JSON\'s name for its title; a line\'s end is changed with reconnect', () => {
  const first = run([], [{ op: 'diagram', nodes: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }, { key: 'c', label: 'C' }], edges: [{ from: 'a', to: 'b' }] }]);
  const second = run(first.elements, [{ op: 'update', key: 'a', set: { label: 'Alpha' } }, { op: 'delete', keys: ['c'] }, { op: 'move', key: 'b', dx: 10, dy: 0 }, { op: 'reconnect', key: 'a>b', toSide: 'top' }]);
  const a = key(second.elements, 'a');
  assert.deepEqual([a.type === 'rectangle' && a.labels?.center, second.elements.some((e) => e.key === 'c'), key(second.elements, 'b').x - key(first.elements, 'b').x, line(second.elements, 'a>b').endBinding?.side], ['Alpha', false, 10, 'top']);
  assert.match(refused(first.elements, [{ op: 'update', id: 'a>b', set: { toSide: 'top' } }]), /toSide: not a field of arrow that can be set \(a line's ends are changed with reconnect: \{op:"reconnect", id, toSide: …\}\)/);
  const er = run([], [{ op: 'er', nodesep: 80, ranksep: 140, tables: [{ key: 'customer', name: '顧客', columns: ['顧客ID', '名前'] }, { key: 'order', name: '注文', columns: ['注文ID', '顧客ID'] }], relations: [{ from: 'customer', to: 'order', kind: '1-n' }] }]);
  assert.deepEqual(er.warnings, []);
  assert.deepEqual(table(er.elements, 'order').cells.map((r) => r[0].text), ['注文', '注文ID', '顧客ID']);
  assert.equal(key(er.elements, 'order').x - (key(er.elements, 'customer').x + key(er.elements, 'customer').width), 140);
  const json = run([], [{ op: 'json', name: '注文', value: { id: 1 } }]);
  assert.equal(table(json.elements, 'json').cells[0][0].text, '注文');
});

test('er overview from the top down: the relations leave by the bottom and arrive at the top', () => {
  const r = run([], [{ op: 'er', layout: 'TB', tables: [{ key: 'a', name: '部署' }, { key: 'b', name: '社員' }, { key: 'c', name: '作業' }], relations: [{ from: 'a', to: 'b', kind: '1-n' }, { from: 'b', to: 'c', kind: '1-n' }] }]);
  assert.deepEqual(r.warnings, []);
  assert.deepEqual([line(r.elements, 'a>b').startBinding?.side, line(r.elements, 'a>b').endBinding?.side], ['bottom', 'top']);
  assert.ok(key(r.elements, 'a').y < key(r.elements, 'b').y && key(r.elements, 'b').y < key(r.elements, 'c').y);
});

test('er overview from the top down: a relation that skips a rank goes round the table between, not over it', () => {
  const company = { op: 'er', layout: 'TB', tables: [{ key: 'staff', name: '社員' }, { key: 'dept', name: '部署' }, { key: 'project', name: 'プロジェクト' }, { key: 'task', name: '作業' }, { key: 'customer', name: '顧客' }, { key: 'invoice', name: '請求' }],
    relations: [{ from: 'dept', to: 'staff', kind: '1-n' }, { from: 'staff', to: 'task', kind: '1-n' }, { from: 'project', to: 'task', kind: '1-n' }, { from: 'customer', to: 'project', kind: '1-n' }, { from: 'customer', to: 'invoice', kind: '1-n' }, { from: 'project', to: 'invoice', kind: '1-n' }] };
  const r = run([], [company]);
  assert.deepEqual(r.warnings, []);
  const skip = line(r.elements, 'customer>invoice');
  assert.deepEqual([skip.startBinding?.side, skip.endBinding?.side], ['left', 'left'], 'round the outside');
  // The others as before: bottom to top.
  assert.deepEqual([line(r.elements, 'customer>project').startBinding?.side, line(r.elements, 'customer>project').endBinding?.side], ['bottom', 'top']);
  // Given again: the same lines, the same way.
  const again = run(r.elements, [company], ctx({ kinds: r.kinds }));
  assert.deepEqual(again.warnings, []);
  assert.equal(idOf(again.elements, 'customer>invoice'), idOf(r.elements, 'customer>invoice'));
  assert.deepEqual([line(again.elements, 'customer>invoice').startBinding?.side, line(again.elements, 'customer>invoice').endBinding?.side], ['left', 'left']);
});

// ---- leftovers (2026-12-22): a line led another way, keeping its id ----
test('reconnect takes via: the line is led through the points, tied at both ends all the same; via: [] takes them away', () => {
  const first = run([], [
    { op: 'create', element: { type: 'rectangle', key: 'a', x: 0, y: 0, width: 120, height: 60 } }, { op: 'create', element: { type: 'rectangle', key: 'b', x: 400, y: 0, width: 120, height: 60 } },
    { op: 'connect', key: 'w', from: 'a', to: 'b', label: 'data' },
  ]);
  const led = run(first.elements, [{ op: 'reconnect', id: 'w', via: [[200, -100], [320, -100]] }]);
  const w = line(led.elements, 'w'), was = line(first.elements, 'w');
  assert.deepEqual([w.id, w.label, w.startBinding?.elementId, w.endBinding?.elementId], [was.id, 'data', idOf(led.elements, 'a'), idOf(led.elements, 'b')]);
  assert.deepEqual(w.points.slice(1, -1).map(([x, y]) => [Math.round(w.x + x), Math.round(w.y + y)]), [[200, -100], [320, -100]]);
  // With another end in the same operation.
  const more = run(led.elements, [{ op: 'create', element: { type: 'rectangle', key: 'c', x: 400, y: 300, width: 120, height: 60 } }, { op: 'reconnect', id: 'w', to: 'c', via: [[60, 330]] }]);
  const w2 = line(more.elements, 'w');
  assert.deepEqual([w2.id, w2.endBinding?.elementId, w2.points.length], [was.id, idOf(more.elements, 'c'), 3]);
  const plain = run(more.elements, [{ op: 'reconnect', id: 'w', via: [] }]);
  assert.equal(line(plain.elements, 'w').points.length, 2);
  assert.match(refused(first.elements, [{ op: 'reconnect', id: 'w', via: 'up' }]), /via must be/);
});
