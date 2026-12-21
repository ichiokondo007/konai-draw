// The kinds written line by line (the 型から作る window): the text read into an operation, and an operation's
// written form put back into text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kindText, parseKindText } from '../src/core/kindText.ts';
import { applyOps } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { approxMeasure } from '../src/mcp/measure.ts';
import type { KindRecord } from '../src/core/kinds.ts';

const op = (kind: Parameters<typeof parseKindText>[0], text: string, before?: unknown) => { const r = parseKindText(kind, text, before); assert.ok(r.ok, r.ok ? '' : r.error); return r.ok ? r.op : {}; };
const bad = (kind: Parameters<typeof parseKindText>[0], text: string): string => { const r = parseKindText(kind, text); assert.equal(r.ok, false); return r.ok ? '' : r.error; };
const ctx = (kinds?: readonly KindRecord[]) => ({ measure: approxMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', ...(kinds ? { kinds } : {}) });

test('sequence: one message a line — a call, a reply (-->), to itself; the actors in the order they come, or as a first line says', () => {
  assert.deepEqual(op('sequence', '利用者 -> Web: ログイン画面を開く\nWeb --> 利用者: 画面\n\nWeb -> Web: 確かめる\n'), { op: 'sequence',
    actors: [{ key: '利用者', label: '利用者' }, { key: 'Web', label: 'Web' }],
    messages: [{ from: '利用者', to: 'Web', label: 'ログイン画面を開く', kind: 'call' }, { from: 'Web', to: '利用者', label: '画面', kind: 'reply' }, { from: 'Web', to: 'Web', label: '確かめる', kind: 'call' }] });
  assert.deepEqual((op('sequence', 'actors: DB, API サーバー\nAPI サーバー -> DB') as { actors: unknown }).actors, [{ key: 'DB', label: 'DB' }, { key: 'API_サーバー', label: 'API サーバー' }]);
  assert.match(bad('sequence', '利用者 -> Web: a\nこれは何'), /2 行目.*A -> B: /);
  assert.match(bad('sequence', ''), /1 行に 1 つ/);
});

test('er: a table a line (name: columns, * the key), a relation a line (table.column > table.column)', () => {
  assert.deepEqual(op('er', '顧客: 顧客ID*, 名前\n注文: 注文ID*, 顧客ID, 注文日 date\n注文.顧客ID > 顧客.顧客ID'), { op: 'er',
    tables: [{ key: '顧客', name: '顧客', columns: [{ name: '顧客ID', pk: true }, { name: '名前' }] }, { key: '注文', name: '注文', columns: [{ name: '注文ID', pk: true }, { name: '顧客ID' }, { name: '注文日', type: 'date' }] }],
    relations: [{ from: '注文.顧客ID', to: '顧客.顧客ID', kind: 'n-1' }] });
  // A name alone: a table drawn by its name (an overview).
  assert.deepEqual(op('er', '顧客'), { op: 'er', tables: [{ key: '顧客', name: '顧客' }] });
});

test('swimlane: steps joined by > , each with its lane before a colon; a ? makes a decision; [words] on the arrow', () => {
  const made = op('swimlane', '営業: 見積を作る > 上長: 承認？ >[はい] 経理: 請求書を出す\n上長: 承認？ >[いいえ] 営業: 見積を直す > 上長: 承認？') as { lanes: { key: string; label: string }[]; steps: { key: string; lane: string; label: string; shape?: string }[]; edges: { from: string; to: string; label?: string }[] };
  assert.deepEqual(made.lanes.map((l) => l.label), ['営業', '上長', '経理']);
  assert.deepEqual(made.steps.map((s) => [s.label, s.lane, s.shape]), [['見積を作る', made.lanes[0].key, undefined], ['承認？', made.lanes[1].key, 'diamond'], ['請求書を出す', made.lanes[2].key, undefined], ['見積を直す', made.lanes[0].key, undefined]]);
  assert.deepEqual(made.edges.map((e) => e.label), [undefined, 'はい', 'いいえ', undefined]);
  assert.equal(made.edges[3].to, made.steps[1].key);
  assert.match(bad('swimlane', '見積を作る > 承認'), /担当: 手順/);
});

test('mindmap: an outline, two spaces a level; the first line is the root', () => {
  assert.deepEqual(op('mindmap', '新サービス\n  市場\n    競合\n  機能\n'), { op: 'mindmap', root: { label: '新サービス', children: [{ label: '市場', children: [{ label: '競合' }] }, { label: '機能' }] } });
  assert.match(bad('mindmap', '  a\nb'), /1 行目/);
  assert.match(bad('mindmap', 'a\n      b'), /2 行目.*字下げ/);
});

test('what was written comes back as text, and read again names the same elements', () => {
  for (const [kind, text] of [
    ['sequence', '利用者 -> Web: 開く\nWeb --> 利用者: 画面'], ['er', '顧客: 顧客ID*, 名前\n注文: 注文ID*, 顧客ID\n注文.顧客ID > 顧客.顧客ID'],
    ['swimlane', '営業: 見積を作る > 上長: 承認？ >[はい] 経理: 請求書を出す'], ['mindmap', '新サービス\n  市場\n    競合\n  機能'],
  ] as const) {
    const first = applyOps([], [op(kind, text)], ctx());
    assert.ok(first.ok, first.ok ? '' : first.error);
    if (!first.ok) continue;
    const record = (first.kinds ?? [])[0];
    const back = kindText(kind, record.spec);
    assert.equal(back.trim(), text, kind);
    // Read again against what the drawing holds: the same keys, so the same elements.
    const again = applyOps(first.elements, [op(kind, `${back}`, record.spec)], ctx(first.kinds));
    assert.ok(again.ok, again.ok ? '' : again.error);
    if (again.ok) assert.deepEqual(again.elements.map((e) => e.id).sort(), first.elements.map((e) => e.id).sort(), `${kind}: nothing made anew`);
  }
});
