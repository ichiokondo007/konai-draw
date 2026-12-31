// Built tests/fixtures/mermaid-0.9.10.konai with the code of 0.9.10 itself. Not to be built again with newer code:
//   git archive v0.9.10 src package.json | tar x -C <folder>; ln -s "$PWD/node_modules" <folder>/node_modules
//   node tests/fixtures/makeMermaid0910.mjs <folder>
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const from = (file) => import(pathToFileURL(resolve(process.argv[2], 'src', file)).href);
const { applyOps } = await from('core/ops.ts'), { DEFAULT_STYLE } = await from('core/elements.ts'), { loadMermaid } = await from('core/mermaidEngine.ts');
const { parse, serialize } = await from('core/scene.ts'), { tableMeasure } = await from('core/textWidth.ts');

const TEXTS = {
  flowchart: 'flowchart LR\n  subgraph G[受付]\n    web[Web] -->|保存| db[(注文)]\n  end\n  db ==> ok{OK?}\n  style web fill:#ffec99,stroke:#e8590c\n  style ok fill:#1b1b3a,color:#ffffff\n  linkStyle 1 stroke:#2b8a3e',
  sequence: 'sequenceDiagram\n  actor 客\n  participant 店\n  客->>+店: 注文\n  店-->>-客: 確認\n  Note over 客,店: 翌日に発送\n  loop 毎日\n  客->>店: 問い合わせ\n  end',
  er: 'erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  CUSTOMER {\n    string name\n    int id PK\n  }\n  style ORDER fill:#d3f9d8',
  mindmap: 'mindmap\n  root((計画))\n    調査\n      聞き取り\n    試作[試作]',
  state: 'stateDiagram-v2\n  [*] --> 待機\n  state 実行 {\n    a --> b\n  }\n  待機 --> 実行 : 開始\n  実行 --> [*]\n  note right of 待機 : メモ\n  classDef hot fill:#ffc9c9\n  class a hot',
  class: 'classDiagram\n  class Animal {\n    <<abstract>>\n    +String name\n    +eat()*\n  }\n  Animal <|-- Dog\n  Animal o-- Leg\n  style Dog fill:#a5d8ff',
};
await loadMermaid(Object.values(TEXTS));
let n = 1;
const rng = () => ((n = (n * 9301 + 49297) % 233280) / 233280), ctx = { measure: tableMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', rng };
const ops = [
  ...Object.entries(TEXTS).map(([key, text], i) => ({ op: 'mermaid', key, text, x: 40 + (i % 3) * 700, y: 40 + Math.floor(i / 3) * 700 })),
  { op: 'mermaid', key: 'themed', text: '%%{init: {"theme":"default","themeVariables":{"lineColor":"#c92a2a"}}}%%\nflowchart TB\n  a --> b', x: 2140, y: 40 },
  { op: 'update', id: 'sequence', set: { strokeColor: '#1864ab', opacity: 80 } },
  { op: 'update', id: 'er', set: { angle: 0.3 } },
  { op: 'group', ids: ['state', 'class'] },
];
const r = applyOps([], ops, ctx);
if (!r.ok) throw new Error(`${r.index}: ${r.error}`);
// (Enlarged and made smaller, as by the corners in the app.)
const scaled = r.elements.map((el) => { const by = { flowchart: 1.5, class: 0.6 }[el.key] ?? 1; return { ...el, width: el.width * by, height: el.height * by }; });
// Opened and saved once, as the app writes it.
const opened = parse(serialize(scaled, {}));
writeFileSync(new URL('./mermaid-0.9.10.konai', import.meta.url), serialize(opened.elements, opened.appState, opened.files));
