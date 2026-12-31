// What each part of a Mermaid diagram is drawn with (core/mermaidPaint.ts): the text's colour, else the element's, else konai's.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { loadMermaid, renderMermaid } from '../src/core/mermaidEngine.ts';
import { createMermaidElement, mermaidSet } from '../src/core/mermaidElement.ts';
import { paintMermaid } from '../src/core/mermaidPaint.ts';
import type { Painted, PaintedShape, PaintedText } from '../src/core/mermaidPaint.ts';
import { mermaidParts } from '../src/core/mermaidParts.ts';
import type { MermaidElement } from '../src/core/types.ts';
import { contrast } from '../src/core/warnings.ts';

const PAPER = '#ffffff', INK = '#1e1e1e';
before(async () => { await loadMermaid(); });

async function painted(text: string, look: Partial<MermaidElement> = {}, paper = PAPER, scale = 1): Promise<Painted[]> {
  await loadMermaid([text]);
  const drawn = renderMermaid(text, mermaidSet(look));
  assert.ok(drawn.ok, drawn.ok ? '' : drawn.reason);
  return paintMermaid(mermaidParts(drawn).parts, { ...createMermaidElement(text, drawn, 0, 0), ...look }, paper, scale);
}
const shapes = (list: Painted[], of: (p: PaintedShape) => boolean = () => true): PaintedShape[] => list.filter((p): p is PaintedShape => p.type === 'shape' && of(p));
const words = (list: Painted[], text?: string): PaintedText[] => list.filter((p): p is PaintedText => p.type === 'text' && (text === undefined || p.part.text === text));
const ofThing = (id: string) => (p: PaintedShape): boolean => p.part.mark === id || p.part.thing?.id === id;
const inRole = (name: string) => (p: PaintedShape): boolean => new RegExp(`(^| )${name}( |$)`).test(p.part.role);
const one = <T>(list: T[]): T => { assert.ok(list.length > 0, 'there is one'); return list[0]; };

const LOOK: MermaidElement['look'] = {
  box: { strokeColor: '#0000aa', backgroundColor: '#ddeeff', fillStyle: 'hachure', strokeWidth: 3, fillDensity: 4, strokeStyle: 'dashed' },
  frame: { strokeColor: '#00aa00', backgroundColor: 'transparent', strokeStyle: 'dashed', strokeWidth: 1 },
  line: { strokeColor: '#aa0000', strokeWidth: 4, strokeStyle: 'dotted' }, text: { strokeColor: '#aa00aa' }, note: { strokeColor: '#663300', backgroundColor: '#ffeeaa' },
};
const FLOW = 'flowchart LR\n subgraph G[Tt]\n a[A] -->|w| b[B]\n end';

test('nothing written, nothing picked: lines and words in the usual ink, boxes of paper, notes yellow', async () => {
  for (const text of [FLOW, 'sequenceDiagram\n A->>B: x\n activate B\n loop L\n B-->>A: y\n end', 'erDiagram\n A ||--o{ B : has\n A { int x PK }', 'mindmap\n root\n  a\n  b', 'stateDiagram-v2\n [*] --> a\n a --> [*]', 'classDiagram\n class A {\n +int x\n }\n A <|-- B']) {
    const all = await painted(text);
    for (const p of shapes(all)) {
      assert.ok(p.stroke === null || p.stroke === INK, `${text}: ${p.stroke}`);
      assert.ok(p.fill === null || p.fill === PAPER || p.fill === INK, `${text}: ${p.fill}`);
    }
    for (const t of words(all)) assert.equal(t.color, INK);
  }
  const note = one(shapes(await painted('sequenceDiagram\n A->>B: x\n Note over A: n'), ofThing('note:1')));
  assert.equal(note.fill, '#fff5ad');
  assert.equal(note.stroke, INK);
});

test('the element\'s own colours: its fill on the boxes only', async () => {
  const all = await painted(FLOW, { strokeColor: '#0000ff', backgroundColor: '#ffdddd', fillStyle: 'cross-hatch', fillDensity: 3, strokeWidth: 4 });
  const box = one(shapes(all, ofThing('n:a')));
  assert.deepEqual([box.stroke, box.fill, box.fillStyle, box.fillDensity, box.width], ['#0000ff', '#ffdddd', 'cross-hatch', 3, 4]);
  assert.equal(one(shapes(all, (p) => p.part.thing?.section === 'clusters')).fill, PAPER);
  assert.equal(one(shapes(all, (p) => p.part.thing?.section === 'edgePaths')).stroke, '#0000ff');
  assert.equal(one(words(all, 'w')).color, '#0000ff');
});

test('a theme\'s role goes before the element\'s own, the text before both', async () => {
  const text = `${FLOW}\n style b fill:#ff8800,stroke:#008800,color:#000088,stroke-width:5px\n linkStyle 0 stroke:#8800ff`;
  const all = await painted(text, { look: LOOK, strokeColor: '#777777', backgroundColor: '#eeeeee' });
  const a = one(shapes(all, ofThing('n:a'))), b = one(shapes(all, ofThing('n:b'))), g = one(shapes(all, (p) => p.part.thing?.section === 'clusters'));
  assert.deepEqual([a.stroke, a.fill, a.fillStyle, a.fillDensity, a.width, a.dash], ['#0000aa', '#ddeeff', 'hachure', 4, 3, 'dashed']);
  // (How it is filled is the element's, in the text's colour.)
  assert.deepEqual([b.stroke, b.fill, b.fillStyle, b.width], ['#008800', '#ff8800', 'hachure', 5]);
  assert.deepEqual([g.stroke, g.fill, g.dash, g.width], ['#00aa00', PAPER, 'dashed', 1]);
  assert.equal(one(words(all, 'Tt')).color, '#00aa00');
  assert.equal(one(words(all, 'A')).color, '#0000aa');
  assert.equal(one(words(all, 'B')).color, '#000088');
  // The line's own colour is its head's and its words'; a theme does not say how it is dashed.
  const line = shapes(all, (p) => p.part.thing?.section === 'edgePaths');
  assert.deepEqual([line[0].stroke, line[0].dash, line[0].width], ['#8800ff', 'solid', 4]);
  assert.equal(line[1].fill, '#8800ff');
  assert.equal(one(words(all, 'w')).color, '#8800ff');
});

test('the roles: a note, a title, what a state begins and ends with, a tie to a note, a class of the name note', async () => {
  const state = await painted('---\ntitle: Tt\n---\nstateDiagram-v2\n [*] --> a\n state f <<fork>>\n a --> f\n f --> [*]\n note right of a : hi', { look: LOOK });
  assert.deepEqual([one(shapes(state, ofThing('note:1'))).fill, one(shapes(state, ofThing('note:1'))).stroke, one(words(state, 'hi')).color], ['#ffeeaa', '#663300', '#663300']);
  for (const [klass, fill] of [['state-start', '#aa0000'], ['end-state-inner', '#aa0000'], ['fork-join', '#aa0000'], ['state-end', PAPER]]) assert.equal(one(shapes(state, inRole(klass))).fill, fill, klass);
  assert.equal(one(shapes(state, (p) => /note-edge/.test(p.part.thing?.kind ?? ''))).stroke, '#aa0000');
  assert.equal(one(words(state, 'Tt')).color, '#aa00aa');
  const seq = await painted('sequenceDiagram\n title: Tt\n A->>B: x\n Note over A: n', { look: LOOK });
  assert.equal(one(shapes(seq, inRole('actor-line'))).stroke, '#aa0000');
  assert.equal(one(words(seq, 'x')).color, '#aa0000');
  const flow = await painted('flowchart LR\n a:::note\n classDef note stroke-width:3px', { look: LOOK });
  assert.equal(one(shapes(flow, ofThing('n:a'))).fill, '#ddeeff');
});

test('notes, bars and heads are filled solid, whatever the fill', async () => {
  const all = await painted('sequenceDiagram\n A->>+B: x\n Note over A: n\n B-->>-A: y', { backgroundColor: '#ffcccc', fillStyle: 'hachure' });
  assert.equal(one(shapes(all, inRole('actor'))).fillStyle, 'hachure');
  assert.equal(one(shapes(all, ofThing('note:1'))).fillStyle, 'solid');
  const bar = one(shapes(all, (p) => p.part.thing?.section === 'activations'));
  assert.deepEqual([bar.fill, bar.fillStyle], ['#ffcccc', 'solid']);
  assert.equal(one(shapes(all, inRole('arrowhead'))).fillStyle, 'solid');
});

test('a table\'s rows are not filled again, its outline not drawn again, its lines are thinner', async () => {
  const text = 'erDiagram\n A { int x PK\n int y }', all = shapes(await painted(text, { backgroundColor: '#ffcccc', fillStyle: 'hachure', strokeWidth: 4 }));
  assert.equal(all.filter((p) => p.fill !== null).length, 1);
  assert.equal(all.some((p) => inRole('row-rect-odd')(p)), false);
  assert.equal(one(all.filter(inRole('divider'))).width, 2.4);
  assert.equal(one(shapes(await painted(text, { strokeWidth: 1 }), inRole('divider'))).width, 1);
  assert.doesNotMatch(one(all.filter(inRole('divider'))).d ?? '', /z/i);
  // Rows of colours of their own are filled.
  const striped = shapes(await painted(`%%{init: {"theme":"forest","themeVariables":{"rowOdd":"#ffeecc"}}}%%\n${text}`));
  assert.deepEqual(striped.filter((p) => p.fill !== null).map((p) => p.fill).slice(0, 2), ['#cde498', '#ffeecc']);
});

test('an actor\'s two boxes are both filled', async () => {
  const all = shapes(await painted('sequenceDiagram\n A->>B: x', { backgroundColor: '#ffcccc' }), inRole('actor'));
  assert.deepEqual(all.map((p) => p.fill), ['#ffcccc', '#ffcccc', '#ffcccc', '#ffcccc']);
});

test('a frame in a frame of the same colour is filled once', async () => {
  const all = shapes(await painted('stateDiagram-v2\n state a {\n b --> c\n }', { look: { frame: { backgroundColor: '#eeffee' } }, fillStyle: 'hachure' }), (p) => p.part.thing?.section === 'clusters');
  assert.deepEqual(all.map((p) => p.fill), ['#eeffee', null]);
});

test('thick links are up to twice as thick; a width written is as written', async () => {
  const width = async (text: string, strokeWidth: number): Promise<number> => one(shapes(await painted(text, { strokeWidth }), (p) => /edge/i.test(p.part.thing?.section ?? ''))).width;
  assert.equal(await width('flowchart LR\n a --> b', 3), 3);
  assert.equal(await width('flowchart LR\n a ==> b', 2), 3.5);
  assert.equal(await width('mindmap\n root\n  a', 2), 4);
  assert.equal(await width('%%{init: {"theme":"default"}}%%\nmindmap\n root\n  a', 2), 4);
  assert.equal(await width('flowchart LR\n a --> b\n linkStyle 0 stroke-width:7px', 3), 7);
  assert.equal(one(shapes(await painted('flowchart LR\n a\n style a stroke-width:0'), ofThing('n:a'))).stroke, null);
});

test('made smaller, its lines are thinner; made bigger, they are not thicker', async () => {
  const width = async (scale: number): Promise<number> => one(shapes(await painted(FLOW, { strokeWidth: 4 }, PAPER, scale), ofThing('n:a'))).width;
  assert.deepEqual([await width(0.5), await width(1), await width(3)], [2, 4, 4]);
});

test('dashes are konai\'s, dotted or dashed as the text says', async () => {
  const dash = async (text: string, section: string): Promise<string> => one(shapes(await painted(text), (p) => p.part.thing?.section === section && !/marker|arrowhead/.test(p.part.role))).dash;
  assert.equal(await dash('flowchart LR\n a -.-> b', 'edgePaths'), 'dotted');
  assert.equal(await dash('classDiagram\n A ..> B', 'edgePaths'), 'dashed');
  assert.equal(await dash('sequenceDiagram\n A-->>B: x', 'messages'), 'dashed');
  assert.equal(await dash('sequenceDiagram\n loop L\n A->>B: x\n end', 'fragments'), 'dotted');
});

test('heads and small rings are drawn calmly, open ones hold paper', async () => {
  const all = await painted('classDiagram\n A <|-- B\n A o-- C\n A *-- D\n A ()-- E', { roughness: 2 }, '#ffeecc');
  for (const [klass, fill] of [['extension', '#ffeecc'], ['aggregation', '#ffeecc'], ['composition', INK], ['lollipop', '#ffeecc']]) {
    const head = one(shapes(all, inRole(klass)));
    assert.deepEqual([head.fill, head.roughness, head.dash], [fill, 0.4, 'solid'], klass);
  }
  assert.equal(one(shapes(all, ofThing('n:A'))).roughness, 2);
  assert.equal(one(shapes(await painted('stateDiagram-v2\n a --> [*]', { roughness: 2 }), inRole('state-end'))).roughness, 0.4);
  assert.equal(one(shapes(await painted('erDiagram\n A ||--o{ B : x', {}, '#ffeecc'), (p) => p.part.form === 'ellipse')).fill, '#ffeecc');
});

test('the words of a line stand on paper, with no box round them', async () => {
  const pill = one(shapes(await painted(FLOW, { backgroundColor: '#ffcccc' }, '#ffeecc'), (p) => p.part.thing?.section === 'edgeLabels'));
  assert.deepEqual([pill.stroke, pill.fill, pill.fillStyle], [null, '#ffeecc', 'solid']);
});

test('on the paper a colour is as picked; on a fill, lines and words are made to be seen', async () => {
  // Light lines on white: as picked, like any shape's.
  const light = await painted('flowchart LR\n a -->|w| b', { strokeColor: '#eeeeee' });
  assert.ok(shapes(light).every((p) => p.stroke === null || p.stroke === '#eeeeee') && words(light).every((t) => t.color === '#eeeeee'));
  // A table filled with its lines' own colour.
  const table = await painted('classDiagram\n class A {\n +int x\n }', { strokeColor: '#222266', backgroundColor: '#222266' });
  assert.equal(one(shapes(table, inRole('divider'))).stroke, '#ffffff');
  assert.equal(one(shapes(table, inRole('outer-path'))).stroke, '#222266');
  assert.ok(words(table).every((t) => t.color === '#ffffff'));
  // Words below 3, a line below 1.8 only.
  const mid = await painted('classDiagram\n class A {\n +int x\n }', { strokeColor: '#8888ee', backgroundColor: '#ffffcc' });
  assert.ok((contrast('#8888ee', '#ffffcc') ?? 0) > 1.8 && (contrast('#8888ee', '#ffffcc') ?? 9) < 3.1);
  assert.equal(one(shapes(mid, inRole('divider'))).stroke, '#8888ee');
  // Hatched, most of what is under the words is paper.
  const hatched = await painted('flowchart LR\n a', { strokeColor: '#222266', backgroundColor: '#222266', fillStyle: 'hachure' });
  assert.equal(one(words(hatched)).color, '#222266');
  assert.equal(one(words(await painted('flowchart LR\n a', { strokeColor: '#222266', backgroundColor: '#222266' }))).color, '#ffffff');
});

test('a line over a dark band is seen there, one that runs over the paper as well on both', async () => {
  const text = 'sequenceDiagram\n A->>B: x\n rect rgb(20,20,40)\n A->>B: y\n end\n A->>B: z', all = await painted(text);
  const lines = shapes(all, inRole('messageLine0'));
  assert.deepEqual(lines.map((p) => p.stroke), [INK, '#ffffff', INK]);
  assert.deepEqual([one(words(all, 'y')).color, one(words(all, 'z')).color], ['#ffffff', INK]);
  // A lifeline crosses the band and the paper: white would be lost on the paper, ink on the band.
  assert.equal(one(shapes(all, inRole('actor-line'))).stroke, '#868e96');
});

test('colours the text writes: lines as written, words only where they cannot be seen', async () => {
  const all = await painted('flowchart LR\n a[A] --> b[B]\n style a fill:#ffff00,color:#ffff33,stroke:#ffff00\n style b fill:#ffffff,color:#999999', { strokeColor: '#ff0000' });
  assert.equal(one(shapes(all, ofThing('n:a'))).stroke, '#ffff00');
  assert.deepEqual([one(words(all, 'A')).color, one(words(all, 'A')).was], [INK, '#ffff33']);
  assert.deepEqual([one(words(all, 'B')).color, one(words(all, 'B')).was], ['#999999', null]);
});

test('no line colour (なし), the element\'s or a role\'s: lines and words are in the ink that is seen on the paper', async () => {
  const none = { strokeColor: 'transparent' }, roles = { box: none, frame: none, line: none, text: none, note: none };
  for (const [paper, ink] of [['#ffffff', INK], ['#1f2937', '#ffffff']]) for (const look of [none, { strokeColor: '#ff0000', look: roles }]) {
    for (const text of [`---\ntitle: T\n---\n${FLOW}`, 'sequenceDiagram\n A->>B: x\n loop L\n B-->>A: y\n end', 'erDiagram\n A ||--o{ B : has\n A { int x PK }']) {
      const all = await painted(text, look, paper);
      assert.deepEqual([...new Set([...shapes(all).flatMap((p) => p.stroke ?? []), ...words(all).map((t) => t.color)])], [ink], text);
      assert.ok(shapes(all, (p) => p.role === 'line' && p.stroke !== null).length && shapes(all, (p) => p.role === 'box' && p.stroke !== null).length);
    }
  }
});

test('a number of a message is seen on its dot', async () => {
  const all = await painted('sequenceDiagram\n autonumber\n A->>B: x');
  assert.equal(one(words(all, '1')).color, '#ffffff');
});

test('with a size of its own, the words of the lines are 14 to the boxes\' 20; with none all are 14', async () => {
  const sizes = async (look: Partial<MermaidElement>, text = FLOW): Promise<number[]> => { const all = await painted(text, look); return ['A', 'w'].map((w) => one(words(all, w)).part.size); };
  assert.deepEqual(await sizes({}), [14, 14]);
  assert.deepEqual(await sizes({ labelSize: 20 }), [20, 14]);
  assert.deepEqual(await sizes({ labelSize: 20 }, `%%{init: {"themeVariables":{"fontSize":"30px"}}}%%\n${FLOW}`), [30, 30]);
  // The same size as the element's: still the text's.
  assert.deepEqual(await sizes({ labelSize: 20 }, `%%{init: {"themeVariables":{"fontSize":"20px"}}}%%\n${FLOW}`), [20, 20]);
});

test('a table filled dark: every one of its lines is seen, whatever its columns', async () => {
  let seen = 0;
  for (let i = 0; i < 60; i++) {
    const cols = Array.from({ length: 1 + (i % 5) }, (_, k) => `  ${'abcdefghij'.slice(0, 1 + ((i * 3 + k) % 10))} col${'x'.repeat((i * 7 + k * 5) % 13)}`).join('\n');
    for (const p of shapes(await painted(`erDiagram\n T${i} {\n${cols}\n }\n style T${i} fill:#202050`), inRole('divider'))) {
      seen++;
      assert.ok(p.stroke && (contrast(p.stroke, '#202050') ?? 0) >= 1.8, `${i}: ${p.stroke}`);
    }
  }
  assert.equal(seen, 60);
});

test('a line out of a frame that neither ink nor white is seen on together with the paper is grey', async () => {
  const all = await painted('flowchart LR\n subgraph G\n a\n end\n a --> b\n style G fill:#eeffee', { strokeColor: '#ffffff' }, '#16161e');
  assert.equal(one(shapes(all, (p) => p.part.thing?.section === 'edgePaths')).stroke, '#868e96');
  const long = await painted('flowchart LR\n subgraph G\n a --> x\n end\n a -->|w| b\n style G fill:#eeffee', { strokeColor: '#ffffff' }, '#16161e');
  assert.deepEqual(['e:a>x', 'e:a>b'].map((id) => one(shapes(long, ofThing(id))).stroke), [INK, '#868e96']);
  const dark = await painted('flowchart LR\n subgraph G\n a\n end\n a --> b\n style G fill:#1b1b3a');
  assert.equal(one(shapes(dark, ofThing('e:a>b'))).stroke, '#868e96');
  // Where that grey is not seen either: what is seen best where it is seen worst. One the text writes stays as written.
  const three = await painted('flowchart LR\n subgraph G\n subgraph H\n a\n end\n end\n a --> b\n style G fill:#868e96\n style H fill:#101010', { strokeColor: '#123456' });
  const best = one(shapes(three, ofThing('e:a>b'))).stroke ?? '', least = (c: string) => Math.min(...['#868e96', '#101010', PAPER].map((g) => contrast(c, g) ?? 0));
  assert.ok(['#123456', INK, '#ffffff', '#868e96'].every((c) => least(best) > least(c)), best);
  const written = await painted('flowchart LR\n subgraph G\n a\n end\n a --> b\n style G fill:#1b1b3a\n linkStyle 0 stroke:#1e1e1e');
  assert.equal(one(shapes(written, ofThing('e:a>b'))).stroke, INK);
});

test('words in their line\'s colour are seen too, and said; the line stays as written', async () => {
  const all = await painted('flowchart LR\n a -->|w| b\n linkStyle 0 stroke:#ffffff');
  assert.equal(one(shapes(all, (p) => p.part.thing?.section === 'edgePaths')).stroke, '#ffffff');
  const w = one(words(all, 'w'));
  assert.deepEqual([w.color, w.was], [INK, '#ffffff']);
  // One that can be seen stays; one picked for the whole diagram stays as picked, as any shape's.
  assert.deepEqual(words(await painted('flowchart LR\n a -->|w| b\n linkStyle 0 stroke:#ff0000'), 'w').map((t) => [t.color, t.was]), [['#ff0000', null]]);
  assert.deepEqual(words(await painted('flowchart LR\n a -->|w| b', { strokeColor: '#ffffff' }), 'w').map((t) => [t.color, t.was]), [['#ffffff', null]]);
});

test('the lines of a theme the text names are seen on the paper; those it writes itself stay', async () => {
  const kinds = ['flowchart LR\n subgraph G\n a\n end\n a -->|w| b\n b --> c', 'sequenceDiagram\n A->>B: x\n loop L\n B-->>A: y\n end\n Note over A: n', 'erDiagram\n A ||--o{ B : has\n A { int x }', 'mindmap\n root\n  a\n   b', 'stateDiagram-v2\n [*] --> a\n state a {\n  x\n }\n a --> [*]', 'classDiagram\n class A {\n +int x\n }\n A <|-- B : r'];
  for (const [theme, paper] of [['dark', PAPER], ['forest', '#16161e'], ['neutral', '#16161e'], ['default', '#16161e']]) for (const text of kinds) {
    const all = await painted(`%%{init: {"theme":"${theme}"}}%%\n${text}`, {}, paper);
    for (const p of shapes(all, (q) => q.role === 'line' && q.stroke !== null)) {
      if (/marker|arrowhead|state-/.test(p.part.role) || p.fill !== null) continue;
      // (On the paper, or on a frame of the theme's.)
      assert.ok((contrast(p.stroke ?? '', paper) ?? 21) >= 1.8, `${theme} on ${paper}: ${text.split('\n')[0]} ${p.part.thing?.id} ${p.stroke}`);
    }
    for (const t of words(all)) if (t.part.thing?.section === 'edgeLabels') assert.ok((contrast(t.color, paper) ?? 21) >= 1.8, `${theme}: ${t.part.text}`);
  }
  const line = async (text: string): Promise<string | null> => one(shapes(await painted(text), (p) => p.part.thing?.section === 'edgePaths')).stroke;
  assert.equal(await line('%%{init: {"theme":"dark"}}%%\nflowchart LR\n a --> b\n linkStyle 0 stroke:#ffffee'), '#ffffee');
  assert.equal(await line('%%{init: {"theme":"dark","themeVariables":{"lineColor":"#ffffee"}}}%%\nflowchart LR\n a --> b'), '#ffffee');
  // A long line that leaves its frame near its end is seen on both.
  const out = await line('%%{init: {"theme":"dark"}}%%\nflowchart LR\n subgraph G\n a --> x\n end\n a -->|w| b');
  const crossing = one(shapes(await painted('%%{init: {"theme":"dark"}}%%\nflowchart LR\n subgraph G\n a --> x\n end\n a -->|w| b'), (p) => p.part.mark === 'e:a>b')).stroke ?? '';
  assert.deepEqual([(contrast(crossing, PAPER) ?? 0) >= 1.8, (contrast(crossing, '#1f1d2e') ?? 0) >= 1.8, out], [true, true, '#e8e9f7']);
  // Its head is in the line's colour.
  const heads = shapes(await painted('%%{init: {"theme":"dark"}}%%\nsequenceDiagram\n A->>B: x'), (p) => p.part.thing?.section === 'messages');
  assert.deepEqual([...new Set(heads.flatMap((p) => [p.stroke, p.fill]).filter(Boolean))], [INK]);
});

/** Boxes and frames neither whose fill nor whose line is seen on what is right under them. */
function lost(all: Painted[], paper: string): string[] {
  const grounds: { x: number; y: number; w: number; h: number; c: string }[] = [], out: string[] = [];
  for (const p of shapes(all, (q) => (q.role === 'box' || q.role === 'frame') && !inRole('divider')(q))) {
    if (p.part.form !== 'rect') continue;
    const x = p.part.x + p.part.dx, y = p.part.y + p.part.dy, w = p.part.width, h = p.part.height;
    const on = grounds.findLast((g) => x >= g.x && y >= g.y && x + w <= g.x + g.w && y + h <= g.y + g.h)?.c ?? paper;
    const seen = (c: string | null): boolean => c !== null && (contrast(c, on) ?? 21) >= 1.8;
    if (!seen(p.stroke) && !seen(p.fill)) out.push(`${p.part.thing?.id} ${p.part.role} ${p.stroke} ${p.fill} on ${on}`);
    if (p.fill) grounds.push({ x, y, w, h, c: p.fill });
  }
  return out;
}

test('a box in a filled frame of much the same colour has a line that is seen; one the text writes stays', async () => {
  const text = 'flowchart LR\n subgraph G\n a --> b\n subgraph H\n c\n end\n end\n style G fill:#1b1b3a\n style H fill:#202050\n style a fill:#202050\n style b fill:#1b1b3a\n style c fill:#1b1b3a';
  const all = await painted(text);
  assert.deepEqual(lost(all, PAPER), []);
  assert.deepEqual([one(shapes(all, ofThing('n:a'))).stroke, one(shapes(all, ofThing('n:a'))).fill], ['#ffffff', '#202050']);
  assert.equal(one(shapes(await painted(`${text}\n style a stroke:#1e1e1e`), ofThing('n:a'))).stroke, INK);
  // A box whose fill is seen keeps its line, and so does one on the paper.
  assert.equal(one(shapes(await painted(text.replace('style a fill:#202050', 'style a fill:#ffffff')), ofThing('n:a'))).stroke, INK);
  assert.equal(one(shapes(await painted('flowchart LR\n a\n style a fill:#fffffe', { strokeColor: '#fffffd' }), ofThing('n:a'))).stroke, '#fffffd');
});

test('no box of a theme the text names is lost in its frame or on the paper', async () => {
  const kinds = ['flowchart LR\n subgraph G\n a --> b\n subgraph H\n c\n end\n end\n b --> d', 'stateDiagram-v2\n state S {\n x --> y\n state T {\n z\n }\n }', 'classDiagram\n namespace N {\n class A {\n +int x\n }\n }\n A <|-- B'], found: string[] = [];
  for (const theme of ['neo', 'neo-dark', 'dark', 'default', 'forest', 'neutral']) for (const paper of [PAPER, '#16161e']) for (const text of kinds) {
    for (const l of lost(await painted(`%%{init: {"theme":"${theme}"}}%%\n${text}`, paper === PAPER ? {} : { strokeColor: '#ffffff' }, paper), paper)) found.push(`${theme} on ${paper}: ${text.split('\n')[0]}: ${l}`);
  }
  assert.deepEqual(found, []);
});

test('a frame\'s lines are all in one colour, whatever they run over', async () => {
  const text = 'sequenceDiagram\n A->>+B: x\n alt yes\n B->>B: y\n else no\n B-->>-A: z\n end';
  for (const backgroundColor of ['transparent', '#212529']) {
    const lines = shapes(await painted(text, { backgroundColor }), (p) => p.role === 'frame' && p.part.form === 'line').map((p) => p.stroke);
    assert.ok(lines.length >= 5);
    assert.deepEqual([...new Set(lines)], [backgroundColor === 'transparent' ? INK : '#868e96'], backgroundColor);
  }
});

test('a frame filled by a theme: its lines are still in one colour, whatever its own heading covers', async () => {
  const text = 'sequenceDiagram\n A->>+B: x\n alt yes\n B-->>A: y\n else no\n B->>A: z\n end';
  for (const backgroundColor of ['#212529', '#1b4332', '#ffec99']) for (const paper of [PAPER, '#16161e']) {
    const all = await painted(text, { strokeColor: paper === PAPER ? INK : '#ffffff', look: { frame: { backgroundColor, fillStyle: 'solid' } } }, paper);
    const lines = shapes(all, (p) => p.role === 'frame' && p.part.form === 'line').map((p) => p.stroke);
    assert.ok(lines.length >= 5);
    assert.equal(new Set(lines).size, 1, `${backgroundColor} on ${paper}: ${lines.join()}`);
  }
});

test('words half a letter over a bar are seen there too, as long as they are', async () => {
  const text = (words: string) => `sequenceDiagram\n A->>+B: go\n B->>B: ${words}\n B-->>-A: y`;
  for (const words of ['selfself', 'to itself, with more to say of it', '自分の中で確かめる']) {
    const all = await painted(text(words), { strokeColor: '#ffffff', backgroundColor: '#ffec99' }, '#16161e');
    const { color } = one(all.filter((p): p is PaintedText => p.type === 'text' && p.part.text === words));
    for (const on of ['#ffec99', '#16161e']) assert.ok((contrast(color, on) ?? 0) >= 1.8, `${words}: ${color} on ${on}`);
  }
});

test('a frame\'s line over a dark box, a light one and a middling one is seen on each as well as can be', async () => {
  const text = 'sequenceDiagram\n box rgb(16,16,32) d\n participant A\n end\n box rgb(240,240,240) l\n participant B\n end\n box rgb(25,113,194) m\n participant C\n end\n loop x\n A->>B: 1\n B->>C: 2\n end';
  for (const [strokeColor, paper] of [[INK, PAPER], ['#ffffff', '#16161e']]) {
    const lines = new Set(shapes(await painted(text, { strokeColor }, paper), (p) => p.role === 'frame' && p.part.form === 'line').map((p) => p.stroke ?? ''));
    assert.equal(lines.size, 1);
    for (const g of ['#101020', '#f0f0f0', '#1971c2']) assert.ok((contrast([...lines][0], g) ?? 0) >= 1.5, `${[...lines]} on ${g}`);
  }
});

test('words in the line colour that was picked stay, as a shape\'s do, down to where they are not seen; on a fill the text writes they are mended sooner', async () => {
  const word = async (over: object, more = '') => one(words(await painted(`flowchart LR\n a[Aa]${more}`, over), 'Aa')).color;
  assert.equal(await word({ strokeColor: '#2f9e44', backgroundColor: '#b2f2bb' }), '#2f9e44');
  assert.equal(await word({ strokeColor: '#ffec99', backgroundColor: '#b2f2bb' }), INK);
  assert.equal(await word({ strokeColor: '#2f9e44' }, '\n style a fill:#b2f2bb'), INK);
});
