// A Mermaid text drawn by Mermaid 13 (core/mermaidEngine.ts) and its SVG read into shapes and texts
// (core/mermaidParts.ts): the six kinds — their sizes, their marks, a failure's line, the same twice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMermaid, mermaidLoaded, renderMermaid } from '../src/core/mermaidEngine.ts';
import type { MermaidDrawn } from '../src/core/mermaidEngine.ts';
import { MERMAID_KINDS } from '../src/core/mermaidElement.ts';
import type { MermaidKind } from '../src/core/mermaidElement.ts';
import { PAPER, mermaidParts } from '../src/core/mermaidParts.ts';
import { tableMeasure } from '../src/core/textWidth.ts';

/** One text of each kind: its size at 1:1 (it changes only with Mermaid's version or konai's widths), marks it carries, and the same text broken. */
const SAMPLES: Record<MermaidKind, { text: string; size: [number, number]; marks: string[]; broken: string; line: number }> = {
  flowchart: {
    text: 'flowchart LR\n  web[Web] --> db[(注文)]\n  db -->|ok| done{Done?}', size: [612, 184], marks: ['n:web', 'n:db', 'n:done', 'e:web>db', 'e:db>done'],
    broken: 'flowchart LR\n  a --> b\n  c -->\n', line: 3,
  },
  sequence: {
    text: 'sequenceDiagram\n  Alice->>Bob: Hello\n  Bob-->>Alice: Hi\n  Note over Alice,Bob: 挨拶', size: [450, 356], marks: ['p:Alice', 'p:Bob', 'm:Alice>Bob', 'm:Bob>Alice', 'note:1'],
    broken: 'sequenceDiagram\n  Alice->>Bob: Hello\n  Alice->>\n', line: 3,
  },
  er: {
    text: 'erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  CUSTOMER {\n    string name\n    int id PK\n  }', size: [221, 336], marks: ['n:CUSTOMER', 'n:ORDER', 'e:CUSTOMER>ORDER', 'a:CUSTOMER.name'],
    broken: 'erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  CUSTOMER ||--\n', line: 3,
  },
  mindmap: {
    text: 'mindmap\n  root((計画))\n    A\n      A1\n    B', size: [331, 86], marks: ['n:root', 'n:A', 'n:A1', 'n:B'],
    broken: 'mindmap\n  root((計画))\n    A[\n', line: 3,
  },
  state: {
    text: 'stateDiagram-v2\n  [*] --> Idle\n  Idle --> Run : start\n  Run --> [*]', size: [152, 287], marks: ['n:Idle', 'n:Run', 'e:Idle>Run'],
    broken: 'stateDiagram-v2\n  [*] --> Idle\n  Idle -->\n', line: 3,
  },
  class: {
    text: 'classDiagram\n  class Animal {\n    +String name\n    +eat()\n  }\n  Animal <|-- Dog', size: [127, 268], marks: ['n:Animal', 'n:Dog', 'e:Animal>Dog', 'm:Animal#1'],
    broken: 'classDiagram\n  class Animal {\n    +String name\n', line: 2,
  },
};

const drawn = (text: string): MermaidDrawn => {
  const r = renderMermaid(text);
  assert.ok(r.ok, r.ok ? '' : `${r.code}: ${r.reason}`);
  return r;
};

test('nothing is drawn before Mermaid is loaded: the caller loads first, then draws synchronously', async () => {
  assert.equal(mermaidLoaded(), false);
  assert.deepEqual(renderMermaid(SAMPLES.flowchart.text), { ok: false, code: 'not-loaded', reason: 'Mermaid is not loaded yet' });
  await loadMermaid();
  assert.equal(mermaidLoaded(), true);
  assert.equal(renderMermaid(SAMPLES.flowchart.text).ok, true);
});

for (const kind of MERMAID_KINDS) {
  const sample = SAMPLES[kind];
  test(`${kind}: its kind and size, the marks of what the text names, and the same SVG and parts when drawn again`, async () => {
    await loadMermaid();
    const first = drawn(sample.text);
    assert.equal(first.kind, kind);
    assert.deepEqual([first.width, first.height], sample.size);
    const marks = new Set([...first.svg.matchAll(/data-ast="([^"]*)"/g)].map((m) => m[1].replace(/&gt;/g, '>')));
    for (const mark of sample.marks) assert.ok(marks.has(mark), `${mark} is not among ${[...marks].join(' ')}`);

    const parts = mermaidParts(first.svg, { seed: 5 });
    assert.deepEqual([parts.width, parts.height], sample.size);
    assert.deepEqual(parts.warnings, []);
    const partMarks = new Set(parts.parts.map((p) => p.mark));
    for (const mark of sample.marks) assert.ok(partMarks.has(mark), `no part is marked ${mark}`);
    assert.ok(parts.parts.some((p) => p.type === 'shape') && parts.parts.some((p) => p.type === 'text'));
    for (const p of parts.parts) {
      if (p.type === 'text') assert.ok(p.text.trim() !== '' && p.size > 0 && p.x >= 0 && p.x <= parts.width && p.y >= 0 && p.y <= parts.height, JSON.stringify(p));
      else assert.ok((p.stroke !== null || p.fill !== null) && Number.isInteger(p.seed) && p.seed > 0, JSON.stringify(p));
    }

    const second = drawn(sample.text);
    assert.equal(second.svg, first.svg);
    assert.deepEqual(mermaidParts(second.svg, { seed: 5 }), parts);
    // Each shape wobbles its own way.
    const seeds = parts.parts.flatMap((p) => (p.type === 'shape' ? [p.seed] : []));
    assert.equal(new Set(seeds).size, seeds.length);
    // Another element's seed: the same shapes, drawn by another hand.
    const other = mermaidParts(first.svg, { seed: 6 });
    assert.deepEqual(other.parts.map((p) => ({ ...p, seed: 0 })), parts.parts.map((p) => ({ ...p, seed: 0 })));
    assert.notDeepEqual(other, parts);
  });

  test(`${kind}: a text that cannot be read is refused with its line`, async () => {
    await loadMermaid();
    const r = renderMermaid(sample.broken);
    assert.ok(!r.ok);
    assert.equal(r.code, 'syntax');
    assert.equal(r.line, sample.line);
    assert.ok(Number.isInteger(r.column) && r.column! >= 1);
    assert.ok(r.reason !== '' && !r.reason.includes('\n') && !r.reason.startsWith('Error at'), r.reason);
  });
}

test('a kind that is not drawn is refused by its name; a text of no kind without one', async () => {
  await loadMermaid();
  const gantt = renderMermaid('gantt\n  title Plan');
  assert.deepEqual([gantt.ok, !gantt.ok && gantt.code, !gantt.ok && gantt.type], [false, 'unsupported', 'gantt']);
  const none = renderMermaid('hello');
  assert.deepEqual([none.ok, !none.ok && none.code, !none.ok && none.type], [false, 'unsupported', undefined]);
});

test('a line of a failure counts from the top of the text, front matter included', async () => {
  await loadMermaid();
  const r = renderMermaid('---\ntitle: x\n---\nflowchart LR\n  a -->');
  assert.deepEqual([r.ok, !r.ok && r.line], [false, 5]);
});

test('what a text asks for besides its kind (a theme) is loaded with it', async () => {
  const text = '%%{init: {"theme":"dark"}}%%\nflowchart LR\n  a --> b';
  await loadMermaid();
  const before = renderMermaid(text);
  assert.deepEqual([before.ok, !before.ok && before.code], [false, 'not-loaded']);
  await loadMermaid([text, 'not a diagram']);
  assert.equal(drawn(text).kind, 'flowchart');
});

test('text is measured by konai\'s table of widths (core/textWidth.ts), in konai-font', async () => {
  await loadMermaid();
  const box = (label: string): [number, number] => { const r = drawn(`flowchart LR\n  a["${label}"]`); return [r.width, r.height]; };
  // A word is as wide as the table says: ten more letters, ten letters' width more.
  const more = tableMeasure('W'.repeat(30), 14, 'konai-font') - tableMeasure('W'.repeat(20), 14, 'konai-font');
  assert.ok(Math.abs(box('W'.repeat(30))[0] - box('W'.repeat(20))[0] - more) < 1);
  // Japanese is a whole size a character: eight fit a label's line, the ninth starts a second.
  assert.ok(box('認'.repeat(8))[1] < box('認'.repeat(9))[1]);
  assert.deepEqual(box('認'.repeat(8)), box('認'));
});

test('the parts: konai\'s ink and paper, a light ground kept, arrowheads filled, lines of text one part each', async () => {
  await loadMermaid();
  const flow = mermaidParts(drawn('flowchart LR\n  a["`**bold** and plain\nsecond`"] -.-> b\n  style b fill:#ffec99,stroke:#ff0000').svg);
  const texts = flow.parts.filter((p) => p.type === 'text');
  assert.deepEqual(texts.map((p) => [p.text, p.bold, p.anchor, p.color]), [['bold and plain', false, 'middle', '#1e1e1e'], ['second', false, 'middle', '#1e1e1e'], ['b', false, 'middle', '#1e1e1e']]);
  assert.ok(texts[0].y < texts[1].y && texts[0].x === texts[1].x);
  const shapes = flow.parts.filter((p) => p.type === 'shape');
  const b = shapes.find((p) => p.mark === 'n:b');
  assert.deepEqual([b?.form, b?.fill, b?.stroke, b?.strokeWidth], ['rect', '#ffec99', '#1e1e1e', 2]);
  const [line, head] = shapes.filter((p) => p.mark === 'e:a>b');
  assert.deepEqual([line.form, line.fill, line.stroke, line.dash !== null, line.roughness], ['path', null, '#1e1e1e', true, 1]);
  assert.deepEqual([head.fill, head.stroke, head.roughness], ['#1e1e1e', null, 0.4]);
  // A dark theme's grounds are paper, so ink stays readable.
  const dark = '%%{init: {"theme":"dark"}}%%\nflowchart LR\n  a --> b';
  await loadMermaid([dark]);
  for (const p of mermaidParts(drawn(dark).svg).parts) if (p.type === 'shape' && p.form === 'rect') assert.equal(p.fill, PAPER);
});

test('the parts: what the SVG holds that is not known is left out and said', () => {
  const svg = '<svg viewBox="10 20 100 50"><title>t</title><g transform="translate(30,40)" data-ast="n:a"><rect x="0" y="0" width="20" height="10" stroke="#000"/>'
    + '<image href="x.png"/><g transform="rotate(45)"><circle r="3" fill="#000"/></g></g><text x="15" y="30">a &amp; b</text></svg>';
  const r = mermaidParts(svg);
  assert.deepEqual([r.width, r.height], [100, 50]);
  assert.deepEqual(r.warnings, ['<image> is not drawn', 'a transform is not applied: rotate(45)']);
  assert.deepEqual(r.parts.map((p) => (p.type === 'text' ? [p.text, p.x, p.y, p.mark] : [p.form, p.dx, p.dy, p.mark])), [['rect', 20, 20, 'n:a'], ['ellipse', 20, 20, 'n:a'], ['a & b', 5, 10, null]]);
  assert.deepEqual(mermaidParts('not an svg'), { width: 0, height: 0, parts: [], warnings: ['the SVG could not be read'] });
});

/** A text of each kind with as much of what the kind can say as fits: what the lists below are checked against. */
const RICH: Record<MermaidKind, string> = {
  flowchart: 'flowchart TB\n subgraph G[Group]\n a["`**b** *i* x`"] -.->|t| b{D}\n end\n b ==> c((C))\n c --o d>f]\n d --x e[[s]]\n e <--> f[/p/]\n f --- g[\\q\\]\n g-->h{{h}}\n h-->i([st])\n i-->j[(db)]\n j-->k(((dc)))\n'
    + ' k-->l["`*all italic*`"]\n style b fill:#fee,stroke:#f00,color:red,stroke-width:4px,stroke-dasharray:5 5\n classDef q fill:lightyellow,font-weight:bold\n class c q\n click a "https://example.com" "tip"\n linkStyle 0 stroke:#f00',
  sequence: 'sequenceDiagram\n autonumber\n title T\n actor A\n participant B\n box lightblue Grp\n participant C\n end\n create participant D\n A->>D: mk\n destroy D\n D-xA: x\n A->>+B: h\n B-->>-A: r\n loop L\n A-)B: as\n end\n'
    + ' alt a\n A->B: q\n else b\n A-->B: q\n end\n par p\n A->>C: m\n and z\n A->>C: n\n end\n rect rgb(200,255,200)\n Note right of A: n\n end\n A->>A: self',
  er: 'erDiagram\n A ||--o{ B : has\n A }|..|{ C : u\n A { string n PK "cm"\n int x FK }\n style A fill:#eee',
  mindmap: 'mindmap\n  root((R))\n    A[a]\n      A1(b)\n    B))c((\n    C)d(\n    D{{e}}\n      ::icon(fa fa-book)\n    E',
  state: 'stateDiagram-v2\n [*] --> S\n state S {\n  [*] --> x\n  x --> [*]\n  --\n  y --> z\n }\n state f <<fork>>\n S --> f\n f --> c\n state c <<choice>>\n c --> j\n state j <<join>>\n j-->[*]\n note right of x : hi\n T : desc\n T: more\n classDef k fill:#f00\n class T k',
  class: 'classDiagram\n namespace N {\n class A\n }\n class A {\n <<abstract>>\n +int x$\n +foo()* int\n +bar()$ void\n plain()\n }\n A <|-- B\n A *-- C : has\n A o-- D\n A ..> E\n A ..|> F\n A "1" --> "n" G\n A -- H\n note for A "nt"\n style B fill:#def',
};
/** The attributes mermaidParts reads, and those it passes over on purpose (names, accessibility, shadows, the ends and turns of lines, the font). */
const READ = ['cx', 'cy', 'd', 'data-ast', 'data-id', 'class', 'fill', 'font-size', 'font-style', 'font-weight', 'height', 'points', 'r', 'rx', 'ry', 'stroke', 'stroke-dasharray', 'stroke-width', 'style',
  'text-anchor', 'text-decoration', 'transform', 'viewBox', 'width', 'x', 'x1', 'x2', 'xml:space', 'y', 'y1', 'y2'];
const PASSED_OVER = ['aria-roledescription', 'cursor', 'data-color-id', 'data-mermaid-version', 'filter', 'font-family', 'href', 'role', 'stroke-linecap', 'stroke-linejoin', 'xmlns'];

for (const kind of MERMAID_KINDS) {
  test(`${kind}: the SVG has no attribute and no element that is not known (a new version of Mermaid may bring one that changes the look)`, async () => {
    await loadMermaid([RICH[kind]]);
    const { svg } = drawn(RICH[kind]);
    const known = new Set([...READ, ...PASSED_OVER]);
    const found = new Set([...svg.matchAll(/<[\w:-]+((?:\s+[\w:-]+="[^"]*")*)\s*\/?>/g)].flatMap((m) => [...m[1].matchAll(/([\w:-]+)="/g)].map((a) => a[1])));
    assert.ok(found.size > 15);
    assert.deepEqual([...found].filter((name) => !known.has(name)), []);
    // (What a style holds is not read but for the root's, which has the theme's colours.)
    assert.equal([...svg.matchAll(/\sstyle="/g)].length, 1);
    assert.deepEqual(mermaidParts(svg).warnings, []);
  });
}

test('the parts: an abstract method is italic, a static one underlined; a line is so only when all of it is', async () => {
  await loadMermaid();
  const said = (text: string) => mermaidParts(drawn(text).svg).parts.flatMap((p) => (p.type === 'text' ? [[p.text, p.bold, p.italic, p.underline]] : []));
  const rows = said(RICH.class);
  assert.deepEqual(rows.filter(([, , italic, underline]) => italic || underline), [['+int x', false, false, true], ['+foo() : int', false, true, false], ['+bar() : void', false, false, true]]);
  assert.deepEqual(said('flowchart LR\n  a["`*one two*`"] --> b["`*one* two`"]\n  b --> c["`**one** **two**`"]').map((r) => r.slice(1)), [[false, true, false], [false, false, false], [true, false, false]]);
});

test('the parts: dashes, a polyline and what is in a link are read', async () => {
  const svg = '<svg viewBox="0 0 100 50"><a href="https://example.com" data-ast="n:a"><polyline points="1,2 30,4 50,20" stroke="#000" stroke-dasharray="2, 3"/></a>'
    + '<path d="M0,0L9,9" stroke="#000" fill="none" stroke-dasharray="5"/><path d="M0,0L9,9" stroke="#000" fill="none" stroke-dasharray="none"/></svg>';
  const [poly, five, none] = mermaidParts(svg).parts;
  assert.ok(poly.type === 'shape' && poly.form === 'polyline' && five.type === 'shape' && none.type === 'shape');
  assert.deepEqual([poly.points, poly.fill, poly.mark, poly.dash], [[[1, 2], [30, 4], [50, 20]], null, 'n:a', [4, 6]]);
  assert.deepEqual([five.dash, none.dash], [[10], null]);
  // As Mermaid writes them: a dotted link, and the cross at a lost message's end.
  await loadMermaid();
  const dotted = mermaidParts(drawn('flowchart LR\n  a -.-> b').svg).parts.find((p) => p.type === 'shape' && p.mark === 'e:a>b');
  assert.deepEqual(dotted?.type === 'shape' && dotted.dash, [4]);
  assert.ok(mermaidParts(drawn('sequenceDiagram\n  A-xB: go').svg).parts.some((p) => p.type === 'shape' && p.form === 'polyline' && p.points.length >= 2));
});

test('the parts: a light ground is kept however its colour is written; the theme\'s white is the paper', async () => {
  const fillOf = async (fill: string) => {
    const text = `classDiagram\n  class A\n  style A fill:${fill}`;
    await loadMermaid([text]);
    const box = mermaidParts(drawn(text).svg).parts.find((p) => p.type === 'shape' && p.mark === 'n:A');
    return box?.type === 'shape' ? box.fill : undefined;
  };
  assert.deepEqual([await fillOf('#fec'), await fillOf('#ffeecc'), await fillOf('lightyellow'), await fillOf('#fff')], ['#ffeecc', '#ffeecc', '#ffffe0', '#ffffff']);
  assert.deepEqual([await fillOf('#f00'), await fillOf('navy')], [PAPER, PAPER]);
  const rect = (fill: string, root = '') => { const [p] = mermaidParts(`<svg viewBox="0 0 9 9" style="${root}"><rect width="9" height="9" stroke="#000" fill="${fill}"/></svg>`).parts; return p.type === 'shape' ? p.fill : undefined; };
  assert.deepEqual([rect('rgb(200,255,200)'), rect('hsl(60, 100%, 90%)'), rect('transparent'), rect('var(--b)', '--b:#ffffff'), rect('var(--b)', '--b:color(from red srgb r g b)')], ['#c8ffc8', '#ffffcc', null, PAPER, PAPER]);
});

test('a text longer than Mermaid texts may be is not drawn', () => {
  const r = renderMermaid(`flowchart LR\n  a[${'x'.repeat(20000)}]`);
  assert.deepEqual([r.ok, !r.ok && r.code, !r.ok && r.reason], [false, 'other', 'the text is at most 20000 characters']);
});
