// Builds the sample of the Mermaid elements, one of each kind: `node tests/fixtures/makeMermaidSix.ts` writes
// tests/fixtures/mermaid-six.konai (exactly as `serialize` returns it). Never edit the .konai by hand.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadMermaid, renderMermaid } from '../../src/core/mermaidEngine.ts';
import { createMermaidElement } from '../../src/core/mermaidElement.ts';
import type { MermaidKind } from '../../src/core/mermaidElement.ts';
import { serialize } from '../../src/core/scene.ts';

export const SIX_PATH = fileURLToPath(new URL('./mermaid-six.konai', import.meta.url));

const TEXTS: Record<MermaidKind, string> = {
  flowchart: 'flowchart LR\n  web[Web] --> api(API)\n  api -->|保存| db[(注文)]\n  api -.-> ok{OK?}\n  style web fill:#ffec99',
  sequence: 'sequenceDiagram\n  actor 客\n  participant 店\n  客->>店: 注文\n  店-->>客: 確認\n  Note over 客,店: 翌日に発送',
  er: 'erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  CUSTOMER {\n    string name\n    int id PK\n  }',
  mindmap: 'mindmap\n  root((計画))\n    調査\n      聞き取り\n    試作\n    公開',
  state: 'stateDiagram-v2\n  [*] --> 待機\n  待機 --> 実行 : 開始\n  実行 --> [*]',
  class: 'classDiagram\n  class Animal {\n    <<abstract>>\n    +String name\n    +eat()*\n    +count()$ int\n  }\n  Animal <|-- Dog',
};

/** The sample's text: the six in two rows, each at 1:1. */
export async function makeSix(): Promise<string> {
  await loadMermaid(Object.values(TEXTS));
  let x = 40, y = 40, tallest = 0;
  const elements = Object.entries(TEXTS).map(([key, code], i) => {
    const drawn = renderMermaid(code);
    if (!drawn.ok) throw new Error(`${key}: ${drawn.reason}`);
    if (i === 3) { x = 40; y += tallest + 40; tallest = 0; }
    const el = { ...createMermaidElement(code, drawn, x, y, () => 0), id: `mermaid-${key}`, seed: 201 + i, key };
    x += drawn.width + 40;
    tallest = Math.max(tallest, drawn.height);
    return el;
  });
  return serialize(elements, {});
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(SIX_PATH, await makeSix());
  console.log(`wrote ${SIX_PATH}`);
}
