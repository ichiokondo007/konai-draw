// Which colours of a Mermaid diagram its text writes (core/mermaidEngine.ts draws it in three themes, core/mermaidParts.ts
// tells what is the same in all of them), and which are Mermaid's own.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { loadMermaid, renderMermaid } from '../src/core/mermaidEngine.ts';
import { MERMAID_KINDS } from '../src/core/mermaidElement.ts';
import type { MermaidKind } from '../src/core/mermaidElement.ts';
import { mermaidParts } from '../src/core/mermaidParts.ts';
import type { MermaidPart } from '../src/core/mermaidParts.ts';

const partsOf = async (text: string): Promise<MermaidPart[]> => {
  await loadMermaid([text]);
  const drawn = renderMermaid(text);
  assert.ok(drawn.ok, drawn.ok ? '' : `${drawn.reason}\n${text}`);
  return mermaidParts(drawn).parts;
};
/** What the text writes: "n:a fill #ff0000", each once. */
const said = async (text: string): Promise<string[]> => {
  const out = new Set<string>();
  for (const p of await partsOf(text)) {
    const of = p.mark ?? p.thing?.id ?? p.thing?.section ?? p.role;
    if (p.type === 'text') { if (p.said) out.add(`${of} words ${p.said}`); continue; }
    if (p.stroke?.said) out.add(`${of} stroke ${p.stroke.value}`);
    if (p.fill?.said) out.add(`${of} fill ${p.fill.value}`);
    if (p.strokeWidth.said) out.add(`${of} width ${p.strokeWidth.value}`);
  }
  return [...out].sort();
};
before(async () => { await loadMermaid(); });

/** Much of what each kind can say, no colour in it. */
const PLAIN: Record<MermaidKind, string> = {
  flowchart: 'flowchart TB\n subgraph G[Group]\n a["`**b** *i* x`"] -.->|t| b{D}\n end\n b ==> c((C))\n c --o d>f]\n d --x e[[s]]\n e <--> f[/p/]\n f --- g[\\q\\]\n g-->h{{h}}\n h-->i([st])\n i-->j[(db)]\n j-->k(((dc)))\n k-->l["`*all italic*`"]',
  sequence: 'sequenceDiagram\n autonumber\n title T\n actor A\n participant B\n box Grp\n participant C\n end\n create participant D\n A->>D: mk\n destroy D\n D-xA: x\n A->>+B: h\n B-->>-A: r\n loop L\n A-)B: as\n end\n alt a\n A->B: q\n else b\n A-->B: q\n end\n par p\n A->>C: m\n and z\n A->>C: n\n end\n Note right of A: n\n A->>A: self',
  er: 'erDiagram\n A ||--o{ B : has\n A }|..|{ C : u\n A { string n PK "cm"\n int x FK\n int y }',
  mindmap: 'mindmap\n  root((R))\n    A[a]\n      A1(b)\n    B))c((\n    C)d(\n    D{{e}}\n      ::icon(fa fa-book)\n    E',
  state: 'stateDiagram-v2\n [*] --> S\n state S {\n  [*] --> x\n  x --> [*]\n  --\n  y --> z\n }\n state f <<fork>>\n S --> f\n f --> c\n state c <<choice>>\n c --> j\n state j <<join>>\n j-->[*]\n note right of x : hi\n T : desc\n T: more',
  class: 'classDiagram\n namespace N {\n class A\n }\n class A {\n <<abstract>>\n +int x$\n +foo()* int\n +bar()$ void\n plain()\n }\n A <|-- B\n A *-- C : has\n A o-- D\n A ..> E\n A ..|> F\n A "1" --> "n" G\n A -- H\n A ()-- I\n note for A "nt"',
};

test('a text that writes no colour has none: the six kinds, with much of what each can say', async () => {
  for (const kind of MERMAID_KINDS) assert.deepEqual(await said(PLAIN[kind]), [], kind);
});

test('a theme named in the text: its colours are the text\'s, in all six kinds', async () => {
  for (const kind of MERMAID_KINDS) for (const theme of ['default', 'forest', 'dark', 'neutral', 'base']) {
    const all = await partsOf(`%%{init: {"theme":"${theme}"}}%%\n${PLAIN[kind]}`);
    const fills = all.flatMap((p) => (p.type === 'shape' && p.fill?.value && !/edgeLabels/.test(p.thing?.section ?? '') ? [p.fill.said] : []));
    assert.ok(fills.length > 0 && fills.every(Boolean), `${kind} ${theme}: ${fills.filter(Boolean).length} of ${fills.length}`);
  }
  // Mermaid's own theme named: its colours too, though they are those of a text that names none.
  assert.ok((await said('---\nconfig:\n  theme: default\n---\nflowchart LR\n a')).some((s) => s === 'n:a fill #f0f1fe'));
});

test('only what is written of a theme\'s variables', async () => {
  const flow = 'flowchart LR\n a --> b';
  assert.deepEqual(await said(`%%{init: {"themeVariables":{"fontSize":"20px"}}}%%\n${flow}`), []);
  assert.deepEqual(await said(`%%{init: {"themeVariables":{"lineColor":"#ff0000"}}}%%\n${flow}`), ['e:a>b fill #ff0000', 'e:a>b stroke #ff0000']);
  assert.deepEqual((await said(`%%{init: {"themeVariables":{"strokeWidth":5}}}%%\n${flow}`)).filter((s) => !/ width /.test(s)), []);
  assert.ok((await said(`%%{init: {"themeVariables":{"strokeWidth":5}}}%%\n${flow}`)).includes('n:a width 5'));
});

test('a theme is found however the settings are written', async () => {
  const forest = '#cde498', has = async (text: string) => (await said(text)).includes(`n:a fill ${forest}`);
  const flow = 'flowchart LR\n a';
  assert.ok(await has(`---\nconfig: {theme: forest}\n---\n${flow}`));
  assert.ok(await has(`---\ntitle: T\nconfig:\n  flowchart:\n    curve: basis\n  theme: forest\n---\n${flow}`));
  assert.ok(await has(`%%{init: {"flowchart": {"curve":"basis"}, 'theme': 'forest'}}%%\n${flow}`));
  // (Front matter must come first: after a comment, what Mermaid makes of the lines is what counts.)
  const late = `%% a comment\n---\nconfig:\n  theme: forest\n---\n${flow}`;
  await loadMermaid([late]);
  const drawn = renderMermaid(late);
  if (drawn.ok) assert.equal(await has(late), drawn.svg.includes(forest));
});

test('a theme there is none of is as none written; what else the text writes stays', async () => {
  const flow = 'flowchart LR\n a --> b';
  for (const head of ['---\nconfig:\n  theme: nope\n---', '%%{init: {"theme":"nope"}}%%', "%%{init: {'theme' : 'no.pe (x)'}}%%", '---\nconfig: {theme: "nope"}\n---']) {
    assert.deepEqual(await said(`${head}\n${flow}`), [], head);
    assert.deepEqual(await said(`${head}\n${flow}\n style a fill:#f00`), ['n:a fill #ff0000'], head);
  }
});

test('words that look like colours or settings are words', async () => {
  for (const text of ['flowchart LR\n a["theme: dark"] --> b[fill: red]', 'flowchart LR\n %% style a fill:"#f00\n a --> b', 'flowchart LR\n x["style a fill:#f00"] --> b', 'sequenceDiagram\n A->>B: rect rgb(255,0,0)', 'mindmap\n  root\n    color: #1f2240']) assert.deepEqual(await said(text), [], text);
  assert.deepEqual(await said('flowchart LR\n %% say "hi\n a --> b\n style a fill:#f00'), ['n:a fill #ff0000']);
});

test('a colour that is one of Mermaid\'s own is the text\'s where it is written, and nowhere else', async () => {
  // What the first class is given by itself.
  const own = (await partsOf('classDiagram\n class A\n class B\n class C')).flatMap((p) => (p.type === 'shape' && p.role === 'outer-path' && p.fill?.value ? [[p.mark, p.fill.value]] : []));
  assert.equal(new Set(own.map(([, c]) => c)).size, 3);
  for (const [mark, colour] of own) for (const to of ['A', 'B']) {
    assert.deepEqual(await said(`classDiagram\n class A\n class B\n class C\n style ${to} fill:${colour}`), [`n:${to} fill ${colour}`], `${colour} (${mark}'s) on ${to}`);
  }
});

test('the ways of writing a colour, wherever each kind takes one', async () => {
  const ways: [string, string][] = [['#abc', '#aabbcc'], ['#aabbcc', '#aabbcc'], ['orange', '#ffa500']];
  const more: [string, string][] = [['rgb(1,2,3)', '#010203'], ['hsl(120,100%,50%)', '#00ff00']];
  for (const [c, hex] of ways) {
    assert.deepEqual(await said(`flowchart LR\n a -->|t| b\n style a fill:${c},stroke:${c},color:${c}\n classDef k fill:${c}\n class b k\n linkStyle 0 stroke:${c},color:${c}`),
      [`L_a_b_0 stroke ${hex}`, `L_a_b_0 words ${hex}`, `e:a>b fill ${hex}`, `e:a>b stroke ${hex}`, `n:a fill ${hex}`, `n:a stroke ${hex}`, `n:a words ${hex}`, `n:b fill ${hex}`].sort());
    assert.ok((await said(`erDiagram\n A ||--o{ B : x\n style A fill:${c},stroke:${c}\n classDef k fill:${c}\n class B k`)).filter((s) => s.endsWith(hex)).length >= 3);
  }
  for (const [c, hex] of [...ways, ...more]) {
    assert.deepEqual((await said(`classDiagram\n class A\n class B\n style A fill:${c},stroke:${c}\n classDef k fill:${c}\n cssClass "B" k`)), [`n:A fill ${hex}`, `n:A stroke ${hex}`, `n:B fill ${hex}`], c);
    assert.deepEqual(await said(`stateDiagram-v2\n a --> b\n style a fill:${c},stroke:${c}\n classDef k fill:${c}\n class b k`), [`n:a fill ${hex}`, `n:a stroke ${hex}`, `n:b fill ${hex}`], c);
    // (A # begins a comment in a sequence diagram: Mermaid sees no colour there.)
    if (c.startsWith('#')) continue;
    assert.ok((await said(`sequenceDiagram\n rect ${c}\n A->>B: x\n end`)).some((s) => s.endsWith(`fill ${hex}`)), c);
    assert.ok((await said(`sequenceDiagram\n box ${c} G\n participant A\n end\n A->>B: x`)).some((s) => s.endsWith(`fill ${hex}`)), c);
  }
});

test('capital letters, and settings of one kind', async () => {
  assert.ok((await said('sequenceDiagram\n RECT rgb(255,0,0)\n A->>B: x\n END')).some((s) => s.endsWith('fill #ff0000')));
  assert.ok((await said('sequenceDiagram\n BOX red G\n participant A\n END\n A->>B: x')).some((s) => s.endsWith('fill #ff0000')));
  assert.ok((await said('erDiagram\n A ||--o{ B : x\n CLASSDEF k fill:#f00\n CLASS A k')).includes('n:A fill #ff0000'));
});

test('a width is the text\'s where it writes one', async () => {
  assert.deepEqual((await said('flowchart LR\n a ==> b --> c\n style a stroke-width:4px\n linkStyle 1 stroke-width:6px')), ['e:b>c width 6', 'n:a width 4']);
  assert.deepEqual(await said('flowchart LR\n a ==> b\n linkStyle 0 stroke-width:1px'), ['e:a>b width 1']);
  // As wide as Mermaid's own thick line.
  assert.deepEqual(await said('flowchart LR\n a ==> b\n b ==> c\n linkStyle 0 stroke-width:3.5px'), ['e:a>b width 3.5']);
});

test('a theme there is none of, its name in a label too: drawn, the label as it is', async () => {
  const flow = 'flowchart LR\n a[theme: corp を使う] --> b';
  for (const head of ['---\nconfig:\n  theme: corp\n---', '%%{init: {"theme":"corp"}}%%']) {
    assert.deepEqual(await said(`${head}\n${flow}`), [], head);
    assert.deepEqual(await said(`${head}\n${flow}\n style b fill:#f00`), ['n:b fill #ff0000'], head);
    assert.ok((await partsOf(`${head}\n${flow}`)).some((p) => p.type === 'text' && p.text.startsWith('theme: corp')));
  }
});

test('names of a theme that are none, however odd, are as none written', async () => {
  for (const name of ['null', '5', '""', '"a\\"b"', '"no\\u0041"', '"n.o (x)"']) assert.deepEqual(await said(`%%{init: {"theme":${name}}}%%\nflowchart LR\n a --> b\n style a fill:#f00`), ['n:a fill #ff0000'], name);
});

test('which colours are of the theme the text names, and which it writes itself', async () => {
  const strokes = async (theme: string, more = ''): Promise<(boolean | undefined)[]> => (await partsOf(`%%{init: {"theme":"${theme}"${more}}}%%\nflowchart LR\n a --> b --> c\n linkStyle 0 stroke:#ff0000`))
    .flatMap((p) => (p.type === 'shape' && p.thing?.section === 'edgePaths' && p.stroke ? [p.stroke.theme] : []));
  for (const theme of ['default', 'forest', 'dark', 'neutral']) {
    assert.deepEqual(await strokes(theme), [false, true], theme);
    assert.deepEqual(await strokes(theme, ',"themeVariables":{"lineColor":"#00ff00"}'), [false, false], theme);
  }
});

test('when the text cannot be drawn in the other themes no colour is taken for its own, and it is drawn', async () => {
  const drawn = renderMermaid('flowchart LR\n a\n style a fill:#f00');
  assert.ok(drawn.ok);
  const { parts } = mermaidParts({ svg: drawn.svg, others: () => null });
  assert.ok(parts.length > 0 && parts.every((p) => (p.type === 'text' ? p.said === null : !p.fill?.said && !p.stroke?.said && !p.strokeWidth.said)));
});

test('a theme left empty in the settings at the top is as none written', async () => {
  for (const theme of ['theme:', 'theme: ""', "theme: ''", 'theme: null', 'theme: ~', 'theme: 7']) assert.deepEqual(await said(`---\nconfig:\n  ${theme}\n---\nflowchart LR\n a --> b`), [], theme);
});

test('a theme the text names is its own, whatever its words and comments say of an empty one', async () => {
  const forest = 'n:a fill #cde498';
  for (const text of ['%%{init: {"theme":"forest"}}%%\nflowchart LR\n a["theme: \'\'"]', '%%{init: {"theme":"forest"}}%%\nflowchart LR\n %% theme: ""\n a', '---\nconfig:\n  theme: forest\n---\nflowchart LR\n %% {theme: ""}\n a', '---\ntitle: "x theme: \'\'"\nconfig:\n  theme: forest\n---\nflowchart LR\n a']) assert.ok((await said(text)).includes(forest), text);
  assert.deepEqual(await said('---\nconfig: {theme: ""}\n---\nflowchart LR\n a'), []);
});

test('two settings, one with the theme left empty: the last one counts', async () => {
  const init = (theme: string) => `%%{init: {"theme":"${theme}"}}%%\n`, flow = 'flowchart LR\n a';
  for (const head of [init('') + init('dark'), `---\nconfig:\n  theme: ""\n---\n${init('dark')}`]) assert.ok((await said(head + flow)).includes('n:a fill #23254a'), head);
  assert.deepEqual(await said(init('dark') + init('') + flow), []);
});

test('the colours the text gives the branches of a mind map: their boxes\' fills and lines alike', async () => {
  const all = await said('%%{init: {"themeVariables":{"cScale1":"#ff0000","cScale2":"#0000ff"}}}%%\nmindmap\n  root\n    a\n      a2\n    b\n    c');
  assert.deepEqual(all.filter((s) => / (fill|stroke) /.test(s)).sort(), ['n:a fill #ff0000', 'n:a stroke #ff0000', 'n:a2 fill #ff0000', 'n:a2 stroke #ff0000', 'n:b fill #0000ff', 'n:b stroke #0000ff']);
});
