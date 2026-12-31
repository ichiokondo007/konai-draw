// A Mermaid diagram released looks as it did: each part's colour, fill, width, dashes and font, before (as it is painted:
// core/mermaidPaint.ts) and after (the shapes), in the six kinds and five looks.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../src/core/ops.ts';
import { isLinear } from '../src/core/bindings.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { labelColor } from '../src/core/labels.ts';
import { loadMermaid, renderMermaid } from '../src/core/mermaidEngine.ts';
import { MERMAID_KINDS, createMermaidElement, mermaidSet } from '../src/core/mermaidElement.ts';
import type { MermaidKind } from '../src/core/mermaidElement.ts';
import { paintMermaid } from '../src/core/mermaidPaint.ts';
import type { Painted, PaintedShape } from '../src/core/mermaidPaint.ts';
import { mermaidParts } from '../src/core/mermaidParts.ts';
import type { DrawElement, MermaidElement } from '../src/core/types.ts';
import { tableMeasure } from '../src/mcp/measure.ts';

/** Each kind, and the same with colours written in it. */
const TEXTS: Record<MermaidKind, [string, string]> = {
  flowchart: ['flowchart LR\n subgraph G[Group]\n a[Aa] -->|ww| b{Bb}\n end\n b ==> c[(Cc)]\n a -.-> c', '\n style a fill:#ff8787,stroke:#c92a2a,color:#0b7285,stroke-width:4px\n style c fill:#1c1c40\n linkStyle 0 stroke:#0000ff,color:#00aa00'],
  sequence: ['sequenceDiagram\n A->>+B: xx\n Note over A: nn\n loop Ll\n B-->>-A: yy\n end', '\n rect rgb(20,20,60)\n A->>B: zz\n end'],
  er: ['erDiagram\n A ||--o{ B : has\n A {\n int id PK\n string nn\n }', '\n style A fill:#ffd8a8,stroke:#e8590c\n style B fill:#202050'],
  mindmap: ['mindmap\n root((Rr))\n  a[Aa]\n   b(Bb)\n  c', ''],
  state: ['stateDiagram-v2\n [*] --> Aa\n state Bb {\n  Cc --> Dd : ww\n }\n Aa --> Bb\n Bb --> [*]\n note right of Aa : nn', '\n style Aa fill:#ff8787,stroke:#c92a2a\n classDef k fill:#202050\n class Cc k'],
  class: ['classDiagram\n class A {\n +int id\n +run()\n }\n A <|-- B : has\n A ..> C\n note for A "nn"', '\n style A fill:#ff8787,stroke:#c92a2a\n style B fill:#202050'],
};
const THEMED: Partial<MermaidElement> = {
  look: {
    box: { strokeColor: '#1864ab', backgroundColor: '#d0ebff', fillStyle: 'hachure', fillDensity: 4, strokeWidth: 3 }, frame: { strokeColor: '#495057', strokeStyle: 'dashed', strokeWidth: 1 },
    line: { strokeColor: '#c92a2a', strokeWidth: 4 }, text: { strokeColor: '#5f3dc4' }, note: { strokeColor: '#663300', backgroundColor: '#ffe066' },
  },
  roughness: 0, labelFont: 'klee-one',
};
const LOOKS: { name: string; written?: true; theme?: string; over: Partial<MermaidElement>; paper?: string; scale?: number }[] = [
  { name: 'the usual', over: { strokeColor: '#364fc7' } },
  { name: 'a theme\'s', over: THEMED },
  { name: 'picked in the panel', over: { strokeColor: '#2b8a3e', backgroundColor: '#1b3a2b', fillStyle: 'pencil', fillDensity: 5, fillAngle: 20, strokeWidth: 4, roughness: 2, labelSize: 20 } },
  { name: 'colours in the text', written: true, over: {} },
  { name: 'a theme of the text\'s, on dark paper, half as big', theme: 'forest', over: { strokeColor: '#ffffff', fillStyle: 'cross-hatch' }, paper: '#101020', scale: 0.5 },
];

before(async () => { await loadMermaid(Object.values(TEXTS).map(([t]) => `%%{init: {"theme":"forest"}}%%\n${t}`)); });
let n = 0;
const rng = (): number => ((n = (n * 9301 + 49297) % 233280) / 233280);
const plain = (s: string): string => s.replace(/\s+/g, '');
/** The colours each word is written in. */
function wordsIn(elements: readonly DrawElement[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const add = (text: string, color: string): void => { for (const line of text.split('\n')) out.set(plain(line), new Set([...(out.get(plain(line)) ?? []), color])); };
  for (const e of elements) {
    if (e.type === 'text') add(e.text, e.strokeColor);
    else if (isLinear(e)) add(e.label ?? '', labelColor(e));
    else if (e.type === 'table') for (const c of e.cells.flat()) add(c.text, labelColor(e));
    else if ('labels' in e) for (const l of Object.values(e.labels ?? {})) add(l, labelColor(e));
  }
  return out;
}
const isEdge = (p: PaintedShape): boolean => /\b(edgePaths|mindmap-edges|messages)\b/.test(p.part.thing?.section ?? '') && !/marker|arrowhead/.test(p.part.role);
const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.02;

for (const kind of MERMAID_KINDS) for (const look of LOOKS) {
  test(`${kind}, ${look.name}: released, it looks the same`, () => {
    const [text, written] = TEXTS[kind], code = `${look.theme ? `%%{init: {"theme":"${look.theme}"}}%%\n` : ''}${text}${look.written ? written : ''}`;
    const drawn = renderMermaid(code, mermaidSet(look.over)), scale = look.scale ?? 1, paper = look.paper ?? '#ffffff';
    assert.ok(drawn.ok, drawn.ok ? '' : drawn.reason);
    const made = createMermaidElement(code, drawn, 0, 0, rng), el: MermaidElement = { ...made, ...look.over, key: 'plan', width: made.width * scale, height: made.height * scale };
    const painted: Painted[] = paintMermaid(mermaidParts(drawn).parts, el, paper, scale);
    const r = applyOps([el], [{ op: 'mermaid', key: 'plan', release: true }], { measure: tableMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', background: paper, rng });
    assert.ok(r.ok, r.ok ? '' : r.error);
    const ground = (c: string): string => (c === 'transparent' ? paper : c);

    // The boxes: each thing's first filled shape is the shape called as the text calls it.
    const seen = new Set<unknown>();
    for (const q of painted) {
      if (q.type !== 'shape' || q.role !== 'box' || q.fill === null || !q.part.thing || seen.has(q.part.thing)) continue;
      const name = /^[nsp]:(.+)$/.exec(q.part.thing.mark ?? '')?.[1];
      seen.add(q.part.thing);
      if (!name) continue;
      const e: DrawElement | undefined = r.elements.find((x) => x.key === name.replace(/\s/g, '_'));
      assert.ok(e, `${name} is there`);
      assert.deepEqual([e.strokeColor, ground(e.backgroundColor)], [q.stroke ?? 'transparent', q.fill], name);
      if (!q.paper) assert.deepEqual([e.fillStyle, e.fillDensity, e.fillAngle], [q.fillStyle, q.fillDensity, q.fillAngle], name);
      if (q.stroke) assert.ok(near(e.strokeWidth, q.width), `${name}: ${e.strokeWidth} for ${q.width}`);
      assert.equal(e.roughness, el.roughness);
    }
    // The lines: as many of each colour, width and dash.
    const lines = (list: [string, number, string][]): string[] => list.map(([c, w, d]) => `${c} ${Math.round(w * 10) / 10} ${d}`).sort();
    const before = lines(painted.flatMap((q) => (q.type === 'shape' && isEdge(q) && q.stroke ? [[q.stroke, q.width, q.dash]] : [])));
    const after = lines(r.elements.flatMap((e) => (isLinear(e) && (kind === 'sequence' ? e.type === 'arrow' : !!e.startBinding && !!e.endBinding) ? [[e.strokeColor, e.strokeWidth, e.strokeStyle]] : [])));
    assert.deepEqual(after, before);
    // The words.
    const words = wordsIn(r.elements);
    for (const q of painted) if (q.type === 'text' && words.has(plain(q.part.text))) assert.ok(words.get(plain(q.part.text))?.has(q.color), `${q.part.text}: ${[...(words.get(plain(q.part.text)) ?? [])]} for ${q.color}`);
    for (const w of ['Aa', 'Bb', 'ww', 'has', 'nn', 'xx']) if (code.includes(w)) assert.ok(words.has(w) || [...words.keys()].some((k) => k.includes(w)), `${w} is there`);
    for (const e of r.elements) if (look.over.labelFont) assert.equal(e.type === 'text' ? e.fontFamily : 'labels' in e && e.labels || 'label' in e && e.label ? (e as { labelFont?: string }).labelFont : look.over.labelFont, look.over.labelFont);
  });
}

test('words in another colour than their shape\'s line are texts of their own, that go with it', () => {
  const code = 'flowchart LR\n a[Aa] -->|ww| b[Bb]\n style a color:#0000ff\n linkStyle 0 color:#00aa00', drawn = renderMermaid(code);
  assert.ok(drawn.ok);
  const r = applyOps([{ ...createMermaidElement(code, drawn, 0, 0, rng), key: 'plan' }], [{ op: 'mermaid', key: 'plan', release: true }], { measure: tableMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', rng });
  assert.ok(r.ok);
  const text = (w: string) => { const e = r.elements.find((x) => x.type === 'text' && x.text === w); assert.ok(e, w); return e; };
  const of = (key: string) => { const e = r.elements.find((x) => x.key === key); assert.ok(e, key); return e; };
  assert.deepEqual([text('Aa').strokeColor, text('ww').strokeColor], ['#0000ff', '#00aa00']);
  assert.ok(text('Aa').groupIds?.length && text('Aa').groupIds?.[0] === of('a').groupIds?.[0]);
  assert.ok(text('ww').groupIds?.length && text('ww').groupIds?.[0] === of('a>b').groupIds?.[0]);
  assert.equal(of('b').groupIds, undefined);
});

test('drawn anew konai\'s way, a simple diagram has its colours, fills, widths and dashes', () => {
  const simple: Record<string, string> = {
    flowchart: 'flowchart LR\n a[Aa] -->|ww| b{Bb}\n b ==> c([Cc])\n a -.-> c', sequence: 'sequenceDiagram\n actor A as Aa\n A->>B: xx\n B-->>A: yy',
    er: 'erDiagram\n A ||--o{ B : has\n A {\n int id PK\n string nn\n }\n B {\n int no PK\n }', mindmap: 'mindmap\n  Rr\n    Aa\n      Bb\n    Cc',
  };
  const written = [
    '\n style a stroke-dasharray:5 5,stroke-width:4px\n linkStyle 0 stroke:#0000ff,stroke-width:3px', '\n style b stroke:none,fill:#ffd8a8\n classDef k fill:#d0ebff\n class a k', '\n subgraph G[Gg]\n a\n end\n style G fill:#fff3bf',
  ];
  const pictures: [string, string, Partial<MermaidElement>][] = [
    ...Object.entries(simple).flatMap(([kind, text]) => [{}, { strokeColor: '#2b8a3e', backgroundColor: '#d3f9d8', fillStyle: 'pencil', fillDensity: 5, strokeWidth: 4, roughness: 2 }, { ...THEMED, labelFont: undefined }].map((over): [string, string, Partial<MermaidElement>] => [kind, text, over as Partial<MermaidElement>])),
    ...written.map((more): [string, string, Partial<MermaidElement>] => ['flowchart', simple.flowchart + more, {}]),
    ['er', `${simple.er}\n style A fill:#ffd8a8,stroke-width:3px`, {}],
  ];
  for (const [kind, code, over] of pictures) {
    const paper = '#ffffff';
    const drawn = renderMermaid(code), said = `${code} ${JSON.stringify(over)}`;
    assert.ok(drawn.ok);
    const el: MermaidElement = { ...createMermaidElement(code, drawn, 0, 0, rng), ...over, key: 'plan' };
    const r = applyOps([el], [{ op: 'mermaid', key: 'plan', release: true }], { measure: tableMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', background: paper, rng });
    assert.ok(r.ok);
    assert.ok(kind === 'flowchart' ? r.direction : r.kinds?.length, `drawn anew: ${said}`);
    assert.deepEqual(r.warnings.filter((w) => /style|class|stroke|dash/i.test(w)), [], said);
    const painted = paintMermaid(mermaidParts(drawn).parts, el, paper);
    for (const [key, id] of [['a', 'n:a'], ['b', 'n:b'], ['G', 's:G'], ['A', 'p:A'], ['A', 'n:A'], ['B', 'n:B'], ['Aa', 'n:Aa'], ['Bb', 'n:Bb'], ['Rr', 'n:Rr']]) {
      const q = painted.find((p): p is PaintedShape => p.type === 'shape' && p.fill !== null && p.part.thing?.mark === id);
      if (!q) continue;
      const e: DrawElement | undefined = r.elements.find((x) => x.key === key);
      assert.ok(e, `${key}: ${said}`);
      assert.deepEqual([e.strokeColor, e.strokeStyle, e.strokeWidth, e.backgroundColor], [q.stroke ?? 'transparent', q.dash, q.stroke ? q.width : e.strokeWidth, q.paper ? 'transparent' : q.fill], `${key}: ${said}`);
      if (!q.paper) assert.deepEqual([e.fillStyle, e.fillDensity], [q.fillStyle, q.fillDensity], `${key}: ${said}`);
    }
    const lines = (list: [string, number, string][]): string[] => list.map((l) => l.join(' ')).sort();
    assert.deepEqual(lines(r.elements.flatMap((e) => (isLinear(e) && !e.key?.endsWith('.life') ? [[e.strokeColor, e.strokeWidth, e.strokeStyle]] : []))), lines(painted.flatMap((q) => (q.type === 'shape' && isEdge(q) && q.stroke ? [[q.stroke, q.width, q.dash]] : []))), said);
  }
});

test('what no one shape of konai can have is taken apart as it is seen: words in another colour than their line', () => {
  for (const more of ['\n style a stroke:#1864ab', '\n style a color:#0000ff', '\n linkStyle 0 color:#00aa00', '\n style a stroke:none,color:#c92a2a']) {
    const code = `flowchart LR\n a[Aa] -->|ww| b[Bb]${more}`, drawn = renderMermaid(code);
    assert.ok(drawn.ok);
    const r = applyOps([{ ...createMermaidElement(code, drawn, 0, 0, rng), key: 'plan' }], [{ op: 'mermaid', key: 'plan', release: true }], { measure: tableMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', rng });
    assert.ok(r.ok && r.direction === undefined, more);
  }
});
