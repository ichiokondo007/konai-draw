// Mermaid texts of the diagram kinds: a sequenceDiagram, an erDiagram and a mindmap read into the kind's
// operation, and drawn by the kind (mermaidShapes.ts hands it on).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { parseMermaidKind } from '../src/core/mermaidKinds.ts';
import { mermaidShapes } from '../src/core/mermaidShapes.ts';
import { heldText, remakeKindOps } from '../src/core/kindRemake.ts';
import { approxMeasure } from '../src/mcp/measure.ts';

const ctx = (): OpsContext => ({ measure: approxMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font' });
const draw = (text: string, at = {}) => { const read = mermaidShapes(text); if (!read.ok) throw new Error(read.error); const r = applyOps([], [{ ...read.op, ...at }], ctx()); if (!r.ok) throw new Error(r.error); return r; };
const read = (text: string) => { const r = parseMermaidKind(text); assert.ok(r && r.ok, r && !r.ok ? r.error : 'not a kind'); return r; };

const SEQ = `sequenceDiagram
    autonumber
    actor U as 利用者
    participant W as Web
    U->>W: ログイン画面を開く
    W->>+API: 認証を依頼
    Note right of API: トークンを作る
    API-->>-W: 結果
    loop 毎分
      W-)U: 通知
    end
    W-->>U: ホーム画面`;

test('a sequenceDiagram: participants and actors in order, messages with their kinds; notes, loops and activations left out and said', () => {
  const r = read(SEQ);
  assert.deepEqual(r.op.actors, [{ key: 'U', label: '利用者', shape: 'person' }, { key: 'W', label: 'Web' }, { key: 'API', label: 'API' }]);
  assert.deepEqual(r.op.messages, [{ from: 'U', to: 'W', label: 'ログイン画面を開く' }, { from: 'W', to: 'API', label: '認証を依頼' }, { from: 'API', to: 'W', label: '結果', kind: 'reply' },
    { from: 'W', to: 'U', label: '通知', kind: 'async' }, { from: 'W', to: 'U', label: 'ホーム画面', kind: 'reply' }]);
  assert.match(r.notes[0], /left out: autonumber, activations, notes, frames \(loop, alt…\)/);
  const d = draw(SEQ);
  assert.equal(d.kinds?.[0]?.kind, 'sequence');
  assert.equal(d.elements.filter((e) => e.type === 'arrow').length, 5);
  assert.deepEqual(d.warnings, []);
  const bad = parseMermaidKind('sequenceDiagram\n  A->>B: hi\n  this is nothing');
  assert.ok(bad && !bad.ok && /^line 3: not a message/.test(bad.error));
});

const ER = `erDiagram
    CUSTOMER ||--o{ ORDER : places
    ORDER ||--|{ LINE-ITEM : contains
    CUSTOMER {
        string name
        int id PK "the key"
    }
    ORDER {
        int id PK
        int customer_id FK
    }`;

test('an erDiagram: tables with their columns and keys, relations with how many on each side', () => {
  const r = read(ER);
  const tables = r.op.tables as { key: string; columns: { name: string; type?: string; pk?: boolean }[] }[];
  assert.deepEqual(tables.map((t) => t.key), ['CUSTOMER', 'ORDER', 'LINE-ITEM']);
  assert.deepEqual(tables[0].columns, [{ name: 'name', type: 'string' }, { name: 'id', type: 'int', pk: true }]);
  assert.deepEqual(r.op.relations, [{ from: 'CUSTOMER', to: 'ORDER', kind: '1-n', label: 'places' }, { from: 'ORDER', to: 'LINE-ITEM', kind: '1-n', label: 'contains' }]);
  const d = draw(ER);
  assert.equal(d.kinds?.[0]?.kind, 'er');
  assert.equal(d.elements.filter((e) => e.type === 'table').length, 3);
  assert.deepEqual(d.warnings, []);
});

const MAP = `mindmap
  root((新サービス))
    市場
      競合
      ::icon(fa fa-book)
      利用者の声
    機能
      id1[検索]
      id2(通知)
    費用`;

test('a mindmap: the tree by its indents, the marks of shapes taken off; icons left out and said', () => {
  const r = read(MAP);
  const node = (key: string, label: string, ...children: unknown[]) => ({ key, label, ...(children.length ? { children } : {}) });
  assert.deepEqual(r.op.root, node('root', '新サービス', node('市場', '市場', node('競合', '競合'), node('利用者の声', '利用者の声')), node('機能', '機能', node('id1', '検索'), node('id2', '通知')), node('費用', '費用')));
  assert.match(r.notes[0], /icons and classes/);
  const d = draw(MAP);
  assert.equal(d.kinds?.[0]?.kind, 'mindmap');
  assert.deepEqual(d.warnings, []);
});

test('a flowchart is not one of the kinds; a kind given a place is drawn there', () => {
  assert.equal(parseMermaidKind('flowchart LR\n  A --> B'), null);
  assert.equal(parseMermaidKind('gantt\n  title x'), null);
  const r = draw('sequenceDiagram\n  A->>B: hi', { x: 500, y: 300 });
  assert.ok(Math.min(...r.elements.map((e) => e.x)) >= 500);
});

test('a diagram drawn from Mermaid (as one taken apart is) is made again from its own text: the same elements', () => {
  for (const text of [SEQ, ER, MAP]) {
    const d = draw(text), kinds = d.kinds ?? [], written = heldText(kinds[0], d.elements);
    const ops = remakeKindOps(kinds[0], written, d.elements, { ...ctx(), kinds });
    assert.ok(ops.ok, ops.ok ? '' : ops.error);
    const again = applyOps(d.elements, ops.ok ? ops.ops : [], { ...ctx(), kinds });
    assert.ok(again.ok && again.elements.map((e) => e.id).sort().join() === d.elements.map((e) => e.id).sort().join());
    assert.equal(again.ok && heldText((again.kinds ?? [])[0], again.elements), written);
  }
});
