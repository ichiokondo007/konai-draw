// What a drawing holds of a kind, written as that kind's Mermaid text: read again, it gives the same kind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { kindMermaid, mermaidKindOf } from '../src/core/mermaidKindText.ts';
import { parseMermaidKind } from '../src/core/mermaidKinds.ts';
import { approxMeasure } from '../src/mcp/measure.ts';

const ctx = (kinds: OpsContext['kinds'] = []): OpsContext => ({ measure: approxMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', kinds });
const held = (ops: unknown[]) => { const r = applyOps([], ops, ctx()); assert.ok(r.ok, r.ok ? '' : r.error); assert.ok(r.kinds?.length); return { record: r.kinds[0], elements: r.elements }; };
const read = (text: string) => { const r = parseMermaidKind(text); assert.ok(r && r.ok, r && !r.ok ? `${r.error}\n${text}` : `not a kind\n${text}`); return r.op; };

test('a sequence diagram as its Mermaid text; given again from the text, nothing changes', () => {
  const { record, elements } = held([{ op: 'sequence', actors: [{ key: 'user', label: '利用者', shape: 'person' }, { key: 'web', label: 'Web' }, { key: 'api' }],
    messages: [{ from: 'user', to: 'web', label: 'ログイン: 画面を開く' }, { from: 'web', to: 'api', label: '認証' }, { from: 'api', to: 'web', label: '結果', kind: 'reply' }, { from: 'web', to: 'user', label: '通知', kind: 'async' }] }]);
  const got = kindMermaid('sequence', record.spec);
  assert.ok(got);
  assert.equal(got.text, 'sequenceDiagram\n  actor user as 利用者\n  participant web as Web\n  participant api\n  user->>web: ログイン: 画面を開く\n  web->>api: 認証\n  api-->>web: 結果\n  web-)user: 通知\n');
  assert.deepEqual(got.lost, []);
  const again = applyOps(elements, [read(got.text)], ctx([record]));
  assert.ok(again.ok, again.ok ? '' : again.error);
  assert.deepEqual(again.elements, elements);
  assert.equal(mermaidKindOf(got.text), 'sequence');
});

test('an ER diagram as its Mermaid text: tables with and without types, relations by their kind', () => {
  const { record } = held([{ op: 'er', tables: [
    { key: 'customer', name: 'customer', columns: [{ name: 'id', type: 'int', pk: true }, { name: 'name' }] },
    { key: 'order', name: 'order', columns: [{ name: 'id', pk: true }, { name: 'customer_id', type: 'int' }] },
    { key: 'note', name: 'note' },
  ], relations: [{ from: 'customer', to: 'order', kind: '1-n', label: 'places' }, { from: 'order', to: 'note', kind: 'n-n' }] }]);
  const got = kindMermaid('er', record.spec);
  assert.ok(got);
  assert.equal(got.text, 'erDiagram\n  customer {\n    int id PK\n    name\n  }\n  order {\n    id PK\n    int customer_id\n  }\n  note\n  customer ||--o{ order : places\n  order }o--o{ note\n');
  const op = read(got.text);
  assert.deepEqual(op.tables, [
    { key: 'customer', name: 'customer', columns: [{ name: 'id', type: 'int', pk: true }, { name: 'name' }] },
    { key: 'order', name: 'order', columns: [{ name: 'id', pk: true }, { name: 'customer_id', type: 'int' }] },
    { key: 'note', name: 'note', columns: [] },
  ]);
  assert.deepEqual(op.relations, [{ from: 'customer', to: 'order', kind: '1-n', label: 'places' }, { from: 'order', to: 'note', kind: 'n-n' }]);
  // A column that names what it refers to is said to be lost, and written as a line between the tables.
  const fk = kindMermaid('er', { tables: [{ key: 'a', name: 'a', columns: [{ name: 'b_id', fk: 'b.id' }] }, { key: 'b', name: 'b', columns: [{ name: 'id', pk: true }] }] });
  assert.ok(fk && fk.lost.length === 1 && fk.text.includes('  a }o--|| b\n'));
});

test('a mind map as its Mermaid text: words with brackets go in a box of their own', () => {
  const { record } = held([{ op: 'mindmap', root: { label: '新サービス', children: [{ label: '市場 (国内)', children: [{ label: '競合' }] }, { label: '機能' }] } }]);
  const got = kindMermaid('mindmap', record.spec);
  assert.ok(got);
  assert.equal(got.text, 'mindmap\n  新サービス\n    n2["市場 (国内)"]\n      競合\n    機能\n');
  assert.deepEqual(read(got.text).root, { label: '新サービス', children: [{ label: '市場 (国内)', children: [{ label: '競合' }] }, { label: '機能' }] });
  assert.equal(kindMermaid('swimlane', {}), null);
  assert.equal(mermaidKindOf('%% x\n\nflowchart LR\n a'), 'flow');
  assert.equal(mermaidKindOf(''), 'flow');
});
