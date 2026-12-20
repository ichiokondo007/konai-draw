import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_MERMAID_TEXT, parseMermaid } from '../src/core/mermaid.ts';

type Ok = Extract<ReturnType<typeof parseMermaid>, { ok: true }>;
const read = (text: string): Ok => {
  const r = parseMermaid(text);
  assert.ok(r.ok, r.ok ? '' : r.error);
  return r;
};
const refused = (text: string): string => {
  const r = parseMermaid(text);
  assert.ok(!r.ok, 'refused');
  return r.ok ? '' : r.error;
};
/** key → [shape, label] of every node. */
const nodes = (r: Ok) => Object.fromEntries(r.diagram.nodes.map((n) => [n.key, [n.shape ?? 'rectangle', n.label]]));
/** "from>to" (with its label after a colon) of every edge. */
const edges = (r: Ok) => r.diagram.edges.map((e) => `${String(e.from)}>${String(e.to)}${e.label ? `:${String(e.label)}` : ''}`);
const groups = (r: Ok) => Object.fromEntries(r.diagram.groups.map((g) => [g.key, g.members]));

test('the smallest flowcharts', () => {
  const r = read('graph TD; A-->B');
  assert.deepEqual(r.diagram, { nodes: [{ key: 'A', label: 'A' }, { key: 'B', label: 'B' }], edges: [{ from: 'A', to: 'B', key: 'A>B' }], groups: [], layout: 'TB' });
  assert.deepEqual(r.notes, []);
  for (const [head, layout] of [['flowchart LR', 'LR'], ['flowchart TB', 'TB'], ['graph BT', 'BT'], ['flowchart RL', 'RL'], ['flowchart', 'TB'], ['graph', 'TB'], ['flowchart TD', 'TB']] as const) {
    assert.equal(read(`${head}\n  a --> b`).diagram.layout, layout, head);
  }
  // One node and no link is a diagram too.
  assert.deepEqual(nodes(read('flowchart LR\n  only[Just this]')), { only: ['rectangle', 'Just this'] });
});

test('every shape Mermaid writes, as a konai-draw shape', () => {
  const r = read(`flowchart TD
    a[Rect]
    b(Rounded)
    c([Stadium])
    d[(Database)]
    e((Circle))
    f(((Double)))
    g{Decision}
    h{{Hexagon}}
    i[/Input/]
    j[\\Output\\]
    k[/Manual\\]
    l[\\Wide top/]
    m[[Subroutine]]
    n>Flag]
    o@{ shape: cyl, label: "Store" }
    p@{ shape: doc, label: "Report" }
    q@{ shape: cloud, label: "Internet" }
    r@{ shape: hex }
    s@{ shape: stadium, label: "Go" }
    t@{ shape: lean-r, label: "In" }
    u@{ shape: trap-b, label: "By hand" }
    v@{ shape: diam, label: "Ok?" }
    w@{ shape: circle, label: "Dot" }
    x@{ shape: rounded, label: "Event" }
    y@{ shape: bolt, label: "Zap" }
    z`);
  assert.deepEqual(nodes(r), {
    a: ['rectangle', 'Rect'], b: ['rectangle', 'Rounded'], c: ['pill', 'Stadium'], d: ['cylinder', 'Database'], e: ['ellipse', 'Circle'], f: ['ellipse', 'Double'],
    g: ['diamond', 'Decision'], h: ['hexagon', 'Hexagon'], i: ['parallelogram', 'Input'], j: ['parallelogram', 'Output'], k: ['trapezoid', 'Manual'], l: ['trapezoid', 'Wide top'],
    m: ['rectangle', 'Subroutine'], n: ['rectangle', 'Flag'], o: ['cylinder', 'Store'], p: ['document', 'Report'], q: ['cloud', 'Internet'], r: ['hexagon', 'r'], s: ['pill', 'Go'],
    t: ['parallelogram', 'In'], u: ['trapezoid', 'By hand'], v: ['diamond', 'Ok?'], w: ['ellipse', 'Dot'], x: ['rectangle', 'Event'], y: ['rectangle', 'Zap'], z: ['rectangle', 'z'],
  });
  // A rounded box says so in its style; a plain one says nothing.
  const byKey = Object.fromEntries(r.diagram.nodes.map((n) => [n.key, n]));
  assert.deepEqual(byKey.b.style, { rounded: true });
  assert.deepEqual(byKey.x.style, { rounded: true });
  assert.equal(byKey.a.style, undefined);
  assert.equal(byKey.a.shape, undefined);
  // The shapes with no counterpart are said to be boxes now.
  assert.deepEqual(r.notes.map((n) => n.replace(/^mermaid: line \d+: /, '')).sort(), ['shape bolt is drawn as a rectangle', 'the flag shape is drawn as a rectangle', 'the subroutine shape is drawn as a rectangle']);
  assert.ok(r.notes.every((n) => /^mermaid: line \d+: /.test(n)));
});

test('text: quotes, line breaks, other alphabets, brackets inside quotes, markup dropped', () => {
  const r = read(`flowchart LR
    a["Text with (brackets) and [more]"]
    b[First line<br>second<br/>third<br />fourth]
    c[日本語のラベル]
    d("\`**Bold** and _plain_\`")
    e["A &amp; B #quot;said#quot;"]
    f[<b>Strong</b> words<script>alert(1)</script>]
    g["fa:fa-user User"]
    h{"Is it > 3?"}
    i["Two lines
      as written"] --> a %% a comment after a statement
    j["100%% sure"]`);
  assert.deepEqual(nodes(r), {
    a: ['rectangle', 'Text with (brackets) and [more]'], b: ['rectangle', 'First line\nsecond\nthird\nfourth'], c: ['rectangle', '日本語のラベル'], d: ['rectangle', 'Bold and plain'],
    e: ['rectangle', 'A & B "said"'], f: ['rectangle', 'Strong wordsalert(1)'], g: ['rectangle', 'User'], h: ['diamond', 'Is it > 3?'],
    i: ['rectangle', 'Two lines\nas written'], j: ['rectangle', '100%% sure'],
  });
});

test('every link, and its text written each way', () => {
  const r = read(`flowchart LR
    a --> b
    a --- c
    a -.-> d
    a ==> e
    a <--> f
    a ----> g
    a -.- h
    a === i
    a --o j
    a --x k
    a ~~~ l
    b -->|yes| c
    b -- no --> d
    b -. maybe .-> e
    b == surely ==> f
    b -->|"with (brackets)"| g
    b ---|plain| h`);
  const by = Object.fromEntries(r.diagram.edges.map((e) => [e.key, e]));
  assert.deepEqual(by['a>b'], { from: 'a', to: 'b', key: 'a>b' });
  assert.deepEqual(by['a>c'], { from: 'a', to: 'c', key: 'a>c', kind: 'line' });
  assert.deepEqual(by['a>d'], { from: 'a', to: 'd', key: 'a>d', style: { strokeStyle: 'dashed' } });
  assert.deepEqual(by['a>e'], { from: 'a', to: 'e', key: 'a>e', style: { strokeWidth: 4 } });
  assert.deepEqual(by['a>f'], { from: 'a', to: 'f', key: 'a>f', startArrowhead: 'arrow' });
  assert.deepEqual(by['a>g'], { from: 'a', to: 'g', key: 'a>g' });
  assert.deepEqual(by['a>h'], { from: 'a', to: 'h', key: 'a>h', kind: 'line', style: { strokeStyle: 'dashed' } });
  assert.deepEqual(by['a>i'], { from: 'a', to: 'i', key: 'a>i', kind: 'line', style: { strokeWidth: 4 } });
  // Round and crossed ends are arrows here; an unseen link is no line at all, but its ends are boxes.
  assert.deepEqual([by['a>j'], by['a>k'], by['a>l']], [{ from: 'a', to: 'j', key: 'a>j' }, { from: 'a', to: 'k', key: 'a>k' }, undefined]);
  assert.ok(r.diagram.nodes.some((n) => n.key === 'l'));
  assert.deepEqual([by['b>c'].label, by['b>d'].label, by['b>e'].label, by['b>f'].label, by['b>g'].label, by['b>h'].label], ['yes', 'no', 'maybe', 'surely', 'with (brackets)', 'plain']);
  assert.deepEqual([by['b>e'].style, by['b>f'].style, by['b>h'].kind], [{ strokeStyle: 'dashed' }, { strokeWidth: 4 }, 'line']);
  assert.equal(r.notes.length, 3, 'the two end marks and the unseen link');
  // A link from a box to itself has no line here: left out and said, the rest is read.
  const loop = read('flowchart LR\n  a --> b\n  b -->|retry| b');
  assert.deepEqual([edges(loop), loop.notes], [['a>b'], ['mermaid: line 3: a link from b to itself is left out']]);
});

test('chains, &, nodes defined on the way, and more lines between the same two', () => {
  assert.deepEqual(edges(read('flowchart LR\n  A --> B --> C')), ['A>B', 'B>C']);
  assert.deepEqual(edges(read('flowchart LR\n  A -- one --> B -- two --> C')), ['A>B:one', 'B>C:two']);
  assert.deepEqual(edges(read('flowchart TB\n  A & B --> C & D')), ['A>C', 'A>D', 'B>C', 'B>D']);
  assert.deepEqual(edges(read('flowchart TB\n  a --> b & c --> d')), ['a>b', 'a>c', 'b>d', 'c>d']);
  const mixed = read('flowchart LR\n  api[API] -->|reads| db[(orders)]\n  api --> cache{{Cache}}\n  db');
  assert.deepEqual(nodes(mixed), { api: ['rectangle', 'API'], db: ['cylinder', 'orders'], cache: ['hexagon', 'Cache'] });
  assert.deepEqual(edges(mixed), ['api>db:reads', 'api>cache']);
  // No spaces at all; a later definition of a node already named gives it its text and shape.
  assert.deepEqual(edges(read('graph LR;A-->B;B-->C;A-->|x|C')), ['A>B', 'B>C', 'A>C:x']);
  assert.deepEqual(nodes(read('flowchart LR\n  a --> b\n  b{Late}')), { a: ['rectangle', 'a'], b: ['diamond', 'Late'] });
  // A second and third line between the same two get keys of their own.
  assert.deepEqual(read('flowchart LR\n  a --> b\n  a -.-> b\n  b --> a\n  a ==> b').diagram.edges.map((e) => e.key), ['a>b', 'a>b#2', 'b>a', 'a>b#3']);
  // Ids with dashes and dots inside; an id is not cut by the link after it.
  assert.deepEqual(edges(read('flowchart LR\n  web-app --> api.v2 --> db_1')), ['web-app>api.v2', 'api.v2>db_1']);
});

test('subgraphs are frames: titled, with ids, nested, linked to, used before they are written', () => {
  const r = read(`flowchart TB
    user --> api
    subgraph APP
      api[API] --> worker
      subgraph inner [Inner part]
        worker
      end
    end
    subgraph data["Data layer"]
      db[(orders)]
    end
    subgraph Outside World
      net
    end
    worker --> db
    api --> data
    net --> user`);
  assert.deepEqual(groups(r), { inner: ['worker'], APP: ['api', 'inner'], data: ['db'], Outside_World: ['net'] });
  assert.deepEqual(Object.fromEntries(r.diagram.groups.map((g) => [g.key, g.label])), { inner: 'Inner part', APP: 'APP', data: 'Data layer', Outside_World: 'Outside World' });
  // user is named in no subgraph and stays outside; worker, named in two, is in the one that ends first; a link
  // to a subgraph is a link to the frame.
  assert.ok(!Object.values(groups(r)).flat().includes('user'));
  assert.ok(edges(r).includes('api>data') && !r.diagram.nodes.some((n) => n.key === 'data'));
  assert.deepEqual(r.diagram.nodes.map((n) => n.key).sort(), ['api', 'db', 'net', 'user', 'worker']);
  // A subgraph linked to before it is written; one with nothing in it is a plain box; a direction inside is left out.
  const late = read('flowchart LR\n  a --> box\n  subgraph box [The box]\n    direction TB\n    b\n  end\n  subgraph empty [Nothing here]\n  end\n  a --> empty');
  assert.deepEqual(groups(late), { box: ['b'] });
  assert.deepEqual(nodes(late), { a: ['rectangle', 'a'], b: ['rectangle', 'b'], empty: ['rectangle', 'Nothing here'] });
  assert.deepEqual(edges(late), ['a>box', 'a>empty']);
  assert.equal(late.notes.length, 1);
  assert.match(late.notes[0], /^mermaid: line 4: direction inside a subgraph is left out/);
  // A node named inside a subgraph belongs to it, whether it is linked from outside after or before.
  assert.deepEqual(groups(read('flowchart LR\n  subgraph g\n    x\n  end\n  y --> x')), { g: ['x'] });
  assert.deepEqual(groups(read('flowchart LR\n  y --> x\n  subgraph g\n    x\n  end')), { g: ['x'] });
});

test('colours: style, classDef with class and :::, a default; only fill and stroke are read', () => {
  const r = read(`flowchart LR
    a[A]:::hot --> b[B] --> c[C]
    d:::cold
    classDef hot fill:#f96,stroke:#333,stroke-width:4px
    classDef cold fill:#bbf
    classDef default stroke:#090
    class b,c hot
    style c fill:#ffffff,stroke:blue,color:#fff,stroke-dasharray: 5 5
    subgraph g
      e
    end
    style g fill:#eee`);
  const style = Object.fromEntries(r.diagram.nodes.map((n) => [n.key, n.style]));
  assert.deepEqual(style.a, { backgroundColor: '#ff9966', fillStyle: 'solid', strokeColor: '#333333' });
  assert.deepEqual(style.b, style.a);
  assert.deepEqual(style.c, { backgroundColor: '#ffffff', fillStyle: 'solid', strokeColor: '#0000ff' }, 'style goes over the class');
  assert.deepEqual(style.d, { backgroundColor: '#bbbbff', fillStyle: 'solid', strokeColor: '#009900' }, 'the default class under its own');
  assert.deepEqual(style.e, { strokeColor: '#009900' });
  assert.deepEqual(r.diagram.groups[0].style, { backgroundColor: '#eeeeee', fillStyle: 'solid' });
  const left = r.notes.map((n) => n.replace(/^mermaid: line \d+: /, ''));
  assert.ok(left.includes('stroke-width is left out (only fill and stroke are read)') && left.some((n) => n.startsWith('color')) && left.some((n) => n.startsWith('stroke-dasharray')), left.join(' | '));
  // A colour that is no colour here is left out and said so; a class never defined is too.
  const odd = read('flowchart LR\n  a:::ghost\n  style a fill:url(#grad),stroke:#12');
  assert.equal(odd.diagram.nodes[0].style, undefined);
  assert.equal(odd.notes.length, 3);
});

test('what LLMs write: three real flowcharts read as the diagrams they mean', () => {
  const web = read(`\`\`\`mermaid
flowchart LR
    user([User]) -->|HTTPS| lb[Load balancer]
    subgraph app [Application]
        lb --> web1[Web 1]
        lb --> web2[Web 2]
    end
    web1 & web2 --> db[(PostgreSQL)]
    web1 -.-> cache[(Redis)]
\`\`\``);
  assert.deepEqual(web.diagram, {
    nodes: [
      { key: 'user', label: 'User', shape: 'pill' }, { key: 'lb', label: 'Load balancer' }, { key: 'web1', label: 'Web 1' }, { key: 'web2', label: 'Web 2' },
      { key: 'db', label: 'PostgreSQL', shape: 'cylinder' }, { key: 'cache', label: 'Redis', shape: 'cylinder' },
    ],
    edges: [
      { from: 'user', to: 'lb', key: 'user>lb', label: 'HTTPS' }, { from: 'lb', to: 'web1', key: 'lb>web1' }, { from: 'lb', to: 'web2', key: 'lb>web2' },
      { from: 'web1', to: 'db', key: 'web1>db' }, { from: 'web2', to: 'db', key: 'web2>db' }, { from: 'web1', to: 'cache', key: 'web1>cache', style: { strokeStyle: 'dashed' } },
    ],
    // The load balancer is named in the subgraph too, so it is in it (where it was first named does not matter).
    groups: [{ key: 'app', label: 'Application', members: ['lb', 'web1', 'web2'] }],
    layout: 'LR',
  });
  assert.deepEqual(web.notes, []);
  const approval = read(`graph TD
    A([Start]) --> B[/Enter order/]
    B --> C{Amount > 1000?}
    C -- Yes --> D[Manager approves]
    C -- No --> E[Auto approve]
    D --> F{Approved?}
    F -->|No| G[Reject]
    F -->|Yes| E
    E --> H[(Save)]
    H --> I([End])
    G --> I`);
  assert.deepEqual(nodes(approval), { A: ['pill', 'Start'], B: ['parallelogram', 'Enter order'], C: ['diamond', 'Amount > 1000?'], D: ['rectangle', 'Manager approves'], E: ['rectangle', 'Auto approve'], F: ['diamond', 'Approved?'], G: ['rectangle', 'Reject'], H: ['cylinder', 'Save'], I: ['pill', 'End'] });
  assert.deepEqual(edges(approval), ['A>B', 'B>C', 'C>D:Yes', 'C>E:No', 'D>F', 'F>G:No', 'F>E:Yes', 'E>H', 'H>I', 'G>I']);
  const ci = read(`---
title: CI pipeline
---
%%{init: {'theme': 'neutral'}}%%
flowchart LR
    %% stages
    push[Push] --> build
    subgraph ci [CI]
        build[Build] --> test[Test] --> scan{Scan ok?}
    end
    scan -->|yes| deploy[Deploy]
    scan -->|no| fail[Notify team];
    deploy --> prod((Prod))
    classDef bad fill:#fdd,stroke:#c00
    class fail bad
    click deploy href "https://example.com" "Open"
    linkStyle 0 stroke:#333`);
  assert.deepEqual(Object.keys(nodes(ci)), ['push', 'build', 'test', 'scan', 'deploy', 'fail', 'prod']);
  assert.deepEqual(groups(ci), { ci: ['build', 'test', 'scan'] });
  assert.deepEqual(edges(ci), ['push>build', 'build>test', 'test>scan', 'scan>deploy:yes', 'scan>fail:no', 'deploy>prod']);
  assert.deepEqual(ci.diagram.nodes.find((n) => n.key === 'fail')?.style, { backgroundColor: '#ffdddd', fillStyle: 'solid', strokeColor: '#cc0000' });
  assert.deepEqual(ci.notes, ['mermaid: line 16: click is left out', 'mermaid: line 17: linkStyle is left out']);
});

test('what cannot be read is refused, with the line', () => {
  assert.match(refused('classDiagram\n  Alice <|-- Bob'), /^only flowchart \/ graph, sequenceDiagram, erDiagram and mindmap are read \(this is a classDiagram\)/);
  for (const kind of ['classDiagram', 'stateDiagram-v2', 'gantt', 'pie title Pets', 'journey', 'gitGraph', 'timeline']) {
    assert.match(refused(`${kind}\n  x`), /^only flowchart \/ graph, sequenceDiagram, erDiagram and mindmap are read/, kind);
  }
  assert.match(refused('A --> B'), /^line 1: a flowchart starts with "flowchart" or "graph"/);
  assert.match(refused(''), /nothing to read/);
  assert.match(refused('flowchart LR'), /nothing to read|no boxes/);
  assert.match(refused('flowchart LR\n  A --> B[unclosed'), /^line 2: cannot read "\[unclosed"/);
  assert.match(refused('flowchart LR\n  A --> B\n  A ->> C'), /^line 3: cannot read/);
  assert.match(refused('flowchart LR\n  A -->'), /^line 2: a link needs a box after it/);
  assert.match(refused('flowchart XY\n  A --> B'), /^line 1: /);
  assert.match(refused('flowchart LR\n  subgraph one\n    a'), /^line 2: subgraph one has no end/);
  assert.match(refused('flowchart LR\n  a\n  end'), /^line 3: end without a subgraph/);
  assert.match(refused(`flowchart LR\n  ${'x'.repeat(65)} --> b`), /^line 2: .*too long/);
  assert.match(refused(`flowchart LR\n  a[${'x'.repeat(MAX_MERMAID_TEXT)}]`), /at most 20000 characters/);
  // A node and a subgraph inside itself.
  assert.match(refused('flowchart LR\n  subgraph a\n    a\n  end'), /^line 3: a is a subgraph and cannot be inside itself/);
});
