// What the Mermaid editor (editor/mermaidEditor.ts) starts from: the kinds by name, a short text of each, and the
// kind a text says it is. Pure, and free of Mermaid itself.
import type { MermaidKind } from './mermaidElement.ts';

export const MERMAID_NAMES: Readonly<Record<MermaidKind, string>> = {
  flowchart: 'フローチャート', sequence: 'シーケンス図', er: 'ER 図', mindmap: 'マインドマップ', state: 'ステート図', class: 'クラス図',
};

export const MERMAID_SAMPLES: Readonly<Record<MermaidKind, string>> = {
  flowchart: `flowchart LR
  a[注文を受ける] --> b{在庫はある？}
  b -->|はい| c[発送する]
  b -->|いいえ| d[取り寄せる]
  d --> c`,
  sequence: `sequenceDiagram
  actor u as 利用者
  participant w as Web
  participant d as DB
  u->>w: ログイン
  w->>d: 利用者を探す
  d-->>w: 見つかった
  w-->>u: ホーム画面`,
  er: `erDiagram
  顧客 ||--o{ 注文 : する
  注文 ||--|{ 明細 : 持つ
  顧客 {
    int id PK
    string 名前
  }
  注文 {
    int id PK
    int 顧客id FK
    date 注文日
  }`,
  mindmap: `mindmap
  root((新サービス))
    市場
      競合
      利用者
    機能
      検索
      通知
    日程`,
  state: `stateDiagram-v2
  [*] --> 下書き
  下書き --> 確認中: 提出
  確認中 --> 下書き: 差し戻し
  確認中 --> 公開: 承認
  公開 --> [*]`,
  class: `classDiagram
  class 図形 {
    +色
    +描く()
  }
  class 円 {
    +半径
  }
  class 四角 {
    +幅
    +高さ
  }
  図形 <|-- 円
  図形 <|-- 四角`,
};

/** Whether the text is one of the samples as it was put in: nobody wrote anything. */
export const isMermaidSample = (text: string): boolean => Object.values(MERMAID_SAMPLES).includes(text);

const HEADS: Readonly<Record<string, MermaidKind>> = {
  flowchart: 'flowchart', 'flowchart-v2': 'flowchart', 'flowchart-elk': 'flowchart', graph: 'flowchart', sequenceDiagram: 'sequence', erDiagram: 'er', mindmap: 'mindmap',
  stateDiagram: 'state', 'stateDiagram-v2': 'state', classDiagram: 'class', 'classDiagram-v2': 'class',
};

/** The kind the text's first word names, readable or not; null: none of the kinds that are drawn. */
export function mermaidKindOf(text: string): MermaidKind | null {
  let rest = text.replace(/^\s*---[ \t]*\n[\s\S]*?\n[ \t]*---[ \t]*(\n|$)/, '').trimStart();
  // (Comments and %%{init…}%% before it.)
  while (rest.startsWith('%%')) rest = (rest.startsWith('%%{') && rest.includes('}%%') ? rest.slice(rest.indexOf('}%%') + 3) : rest.replace(/^.*(\n|$)/, '')).trimStart();
  const head = /^[A-Za-z][\w-]*/.exec(rest)?.[0] ?? '';
  return Object.hasOwn(HEADS, head) ? HEADS[head] : null;
}
