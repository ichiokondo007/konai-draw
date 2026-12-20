// Mermaid texts of the diagram kinds: a sequenceDiagram, an erDiagram and a mindmap read into the kind's
// operation, and drawn by the kind through the mermaid operation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { parseMermaidKind } from '../src/core/mermaidKinds.ts';
import { approxMeasure } from '../src/mcp/measure.ts';

const ctx = (): OpsContext => ({ measure: approxMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font' });
const draw = (text: string) => { const r = applyOps([], [{ op: 'mermaid', text }], ctx()); if (!r.ok) throw new Error(r.error); return r; };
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
  assert.match(r.notes[0], /left out: autonumber, notes, frames \(loop, alt…\)/);
  const d = draw(SEQ);
  assert.equal(d.kinds?.[0]?.kind, 'sequence');
  assert.equal(d.elements.filter((e) => e.type === 'arrow').length, 5);
  assert.deepEqual(d.warnings.filter((w) => !w.startsWith('mermaid: ')), []);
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
  assert.deepEqual(d.warnings.filter((w) => !w.startsWith('mermaid: ')), []);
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
  assert.deepEqual(r.op.root, { label: '新サービス', children: [{ label: '市場', children: [{ label: '競合' }, { label: '利用者の声' }] }, { label: '機能', children: [{ label: '検索' }, { label: '通知' }] }, { label: '費用' }] });
  assert.match(r.notes[0], /icons and classes/);
  const d = draw(MAP);
  assert.equal(d.kinds?.[0]?.kind, 'mindmap');
  assert.deepEqual(d.warnings.filter((w) => !w.startsWith('mermaid: ')), []);
});

test('a flowchart is not one of the kinds; a kind given a place is drawn there', () => {
  assert.equal(parseMermaidKind('flowchart LR\n  A --> B'), null);
  assert.equal(parseMermaidKind('gantt\n  title x'), null);
  const r = applyOps([], [{ op: 'mermaid', text: 'sequenceDiagram\n  A->>B: hi', x: 500, y: 300 }], ctx());
  assert.ok(r.ok && Math.min(...r.elements.map((e) => e.x)) >= 500);
});
