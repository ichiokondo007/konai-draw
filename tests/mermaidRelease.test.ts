// A Mermaid diagram released: its one element as konai's own boxes, lines and texts, called by the text's names.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { arrowheadPoints } from '../src/core/arrowheads.ts';
import { bindEndTo, endPoints, insertWaypoint, isLinear, moveEnd } from '../src/core/bindings.ts';
import { DEFAULT_STYLE, bounds } from '../src/core/elements.ts';
import { loadMermaid, renderMermaid } from '../src/core/mermaidEngine.ts';
import { lineWords } from '../src/core/mermaidElement.ts';
import { labelBoxes, labelsFit, readLineLabelFields, withLabel } from '../src/core/labels.ts';
import { releasedWords, unreleasedWords } from '../src/core/mermaidNotes.ts';
import { mermaidParts } from '../src/core/mermaidParts.ts';
import { centerOf, outerBounds, rotatePoint, unionOuterBounds } from '../src/core/rotate.ts';
import { withRoute } from '../src/core/route.ts';
import { DEFAULT_APP_STATE, parse, serialize } from '../src/core/scene.ts';
import { pathStrokes } from '../src/core/svgPath.ts';
import type { Box, DrawElement, LinearElement, MermaidElement } from '../src/core/types.ts';
import { tableMeasure } from '../src/mcp/measure.ts';

before(async () => { await loadMermaid(); });
let n = 0;
const ctx = (over: Partial<OpsContext> = {}): OpsContext => ({ measure: tableMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280), ...over });
const run = (els: readonly DrawElement[], ops: unknown[], over: Partial<OpsContext> = {}) => { const r = applyOps(els, ops, ctx(over)); assert.ok(r.ok, r.ok ? '' : `${r.index}: ${r.error}`); return r; };
const RELEASE = { op: 'mermaid', key: 'plan', release: true };
const placed = (text: string, over: Record<string, unknown> = {}) => run([], [{ op: 'mermaid', key: 'plan', text, ...over }]).elements;
const release = (text: string) => run(placed(text), [RELEASE]);
const by = (els: readonly DrawElement[], key: string): DrawElement => { const el = els.find((e) => e.key === key); assert.ok(el, `${key} is there: ${els.map((e) => e.key).join(' ')}`); return el; };
const lineBy = (els: readonly DrawElement[], key: string): LinearElement => { const el = by(els, key); assert.ok(isLinear(el)); return el; };
const wordsOf = (els: readonly DrawElement[]): string => els.flatMap((e) => [
  ...('text' in e ? [e.text] : []), ...('label' in e && e.label ? [e.label] : []), ...('labels' in e ? Object.values(e.labels ?? {}) : []), ...('cells' in e ? e.cells.flat().map((c) => c.text) : []),
]).join('\n').replace(/[^\S\n]+/g, '');

const SIX: Record<string, { text: string; keys: string[]; line: string; ends: [string, string]; moved: string; also: string[] }> = {
  flowchart: {
    text: 'flowchart LR\n  web[Web] -->|ask| api{Ok?}\n  subgraph back [Backend]\n    api --> db[(Orders)]\n  end',
    keys: ['web', 'api', 'db', 'back', 'web>api', 'api>db'], line: 'web>api', ends: ['web', 'api'], moved: 'web', also: [],
  },
  sequence: {
    text: 'sequenceDiagram\n  participant u as User\n  participant a as API\n  u->>a: log in\n  a-->>u: token',
    keys: ['u', 'a', 'u.life', 'a.life', 'm1', 'm2'], line: 'm1', ends: ['u.life', 'a.life'], moved: 'u', also: ['u.life'],
  },
  er: {
    text: 'erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  CUSTOMER {\n    int id PK\n    string name\n  }\n  ORDER["Order"] {\n    int id PK\n  }',
    keys: ['CUSTOMER', 'ORDER', 'CUSTOMER>ORDER'], line: 'CUSTOMER>ORDER', ends: ['CUSTOMER', 'ORDER'], moved: 'CUSTOMER', also: [],
  },
  mindmap: {
    text: 'mindmap\n  root((Plan))\n    m[Market]\n      Rivals\n    Cost',
    keys: ['root', 'm', 'Rivals', 'Cost', 'root>m', 'm>Rivals'], line: 'root>m', ends: ['root', 'm'], moved: 'm', also: [],
  },
  state: {
    text: 'stateDiagram-v2\n  [*] --> Idle\n  Idle --> Busy : go\n  state Busy {\n    Warm --> Hot : heat\n  }\n  Busy --> pick\n  state pick <<choice>>\n  pick --> [*] : done\n  note right of Idle : a note',
    keys: ['[*]start', '[*]end', 'Idle', 'Busy', 'Warm', 'Hot', 'pick', '[*]start>Idle', 'Idle>Busy', 'Warm>Hot', 'pick>[*]end'], line: 'Warm>Hot', ends: ['Warm', 'Hot'], moved: 'Warm', also: [],
  },
  class: {
    text: 'classDiagram\n  class Animal {\n    <<abstract>>\n    +String name\n    +speak() void\n  }\n  Animal <|-- Dog : extends\n  Dog "1" --> "4" Leg : has\n  namespace Home {\n    class Bed\n  }\n  Dog ..> Bed',
    keys: ['Animal', 'Dog', 'Leg', 'Bed', 'Home', 'Animal>Dog', 'Dog>Leg', 'Dog>Bed', 'Animal#title', 'Animal#1', 'Animal#2'], line: 'Animal>Dog', ends: ['Animal', 'Dog'], moved: 'Animal', also: [],
  },
};

for (const [kind, c] of Object.entries(SIX)) {
  test(`${kind}: the ids are keys, no word is missing, a line follows its box, and the shapes are changed by key`, () => {
    const start = placed(c.text), r = run(start, [RELEASE]), els = r.elements;
    assert.ok(!els.some((e) => e.type === 'mermaid'));
    for (const key of c.keys) { assert.equal(by(els, key).id, r.refs[key], key); }
    assert.deepEqual(new Set(r.ids), new Set(els.map((e) => e.id)));
    const drawn = renderMermaid(c.text);
    assert.ok(drawn.ok);
    // (An ER key's PK is the row in bold.)
    for (const p of mermaidParts(drawn.svg).parts) if (p.type === 'text' && p.text !== 'PK') assert.ok(wordsOf(els).includes(p.text.replace(/\s+/g, '')), `${p.text} is there`);
    assert.ok(!r.warnings.some((w) => /left out/.test(w)), r.warnings.join('\n'));
    const line = lineBy(els, c.line);
    assert.deepEqual([line.startBinding?.elementId, line.endBinding?.elementId], c.ends.map((k) => by(els, k).id));
    const box = by(els, c.moved), units = els.filter((e) => e === box || e.groupIds?.some((g) => box.groupIds?.includes(g))).map((e) => e.id);
    const after = run(els, [{ op: 'move', ids: units, dx: -70, dy: -40 }]).elements;
    const [was, now] = [endPoints(line), endPoints(lineBy(after, c.line))], end = line.startBinding?.elementId === box.id || c.also.length ? 0 : 1;
    assert.ok(Math.hypot(now[end][0] - was[end][0], now[end][1] - was[end][1]) > 20, `${c.line} follows ${c.moved}`);
    // Every line between two of the things is tied at both ends.
    for (const e of els) if (isLinear(e) && e.key?.includes('>')) assert.ok(e.startBinding && e.endBinding, `${e.key} is tied`);
    // Its top left is where the diagram's was.
    const at = unionOuterBounds(els), from = outerBounds(start[0]);
    assert.ok(at && Math.abs(at.x - from.x) < 40 && Math.abs(at.y - from.y) < 40);
  });
}

test('later operations go on by key: diagram and update, on a flowchart and on a state diagram', () => {
  for (const [text, a, b] of [[SIX.flowchart.text, 'web', 'db'], [SIX.state.text, 'Idle', 'Hot']] as const) {
    const els = release(text).elements;
    const next = run(els, [{ op: 'diagram', layout: 'keep', nodes: [{ key: 'log', label: 'Log' }, { key: a, label: 'Start' }], edges: [{ from: b, to: 'log' }] }, { op: 'update', id: b, set: { strokeColor: '#e03131' } }]).elements;
    assert.equal(next.length, els.length + 2);
    assert.deepEqual([by(next, a).id, by(next, b).strokeColor, lineBy(next, `${b}>log`).startBinding?.elementId], [by(els, a).id, '#e03131', by(els, b).id]);
    assert.ok(wordsOf(next).includes('Start'));
  }
  // A kind goes on as that kind.
  const seq = release(SIX.sequence.text);
  assert.deepEqual(seq.kinds?.map((k) => k.kind), ['sequence']);
  const more = run(seq.elements, [{ op: 'sequence', messages: [{ from: 'u', to: 'a', label: 'bye', after: 'm2' }] }], { kinds: seq.kinds }).elements;
  assert.ok(more.length === seq.elements.length + 1 && wordsOf(more).includes('bye'));
});

test('keys the drawing already has: a number is put to the new ones, said; the others are as they were', () => {
  const there = run([], ['web', 'Idle', 'u', 'CUSTOMER', 'Cost', 'Dog', 'm1'].map((key, i) => ({ op: 'create', element: { type: 'rectangle', key, x: -400, y: i * 120 } }))).elements;
  const expected: Record<string, string[]> = {
    flowchart: ['web-2', 'web-2>api'], sequence: ['u-2', 'u-2.life', 'sequence-2.m1'], er: ['CUSTOMER-2', 'CUSTOMER-2>ORDER'], mindmap: ['Cost-2', 'root>Cost-2'],
    state: ['Idle-2', '[*]start>Idle-2'], class: ['Dog-2', 'Animal>Dog-2', 'Dog-2#title'],
  };
  for (const [kind, c] of Object.entries(SIX)) {
    const r = run(run(there, [{ op: 'mermaid', key: 'plan', text: c.text }]).elements, [RELEASE]);
    for (const key of expected[kind]) by(r.elements, key);
    assert.match(r.warnings.join('\n'), /^mermaid: released: names changed to be keys: \S+ → \S+-2$/m, kind);
    for (const el of there) assert.equal(by(r.elements, el.key ?? ''), el);
  }
  // The same diagram released twice; one of its things called as the diagram itself was.
  const twice = run(release(SIX.er.text).elements, [{ op: 'mermaid', key: 'plan', text: SIX.er.text }, RELEASE], { kinds: release(SIX.er.text).kinds });
  assert.deepEqual(twice.kinds?.map((k) => k.key), ['er', 'er-2']);
  assert.equal(by(run(run([], [{ op: 'mermaid', key: 'plan', text: 'flowchart LR\n plan --> b' }]).elements, [RELEASE]).elements, 'plan').type, 'rectangle');
});

test('lines from outside stay where they are seen, tied to nothing, and are named', () => {
  for (const [c, route] of [[SIX.flowchart, 'straight'], [SIX.state, 'elbow'], [SIX.class, 'curve']] as const) {
    const start = run([], [{ op: 'create', element: { type: 'rectangle', key: 'box', x: -500, y: 10 } }, { op: 'mermaid', key: 'plan', text: c.text, x: 0, y: 0 }, { op: 'connect', key: 'tie', from: 'box', to: 'plan', route }]).elements;
    const r = run(start, [RELEASE]), was = lineBy(start, 'tie'), now = lineBy(r.elements, 'tie');
    assert.deepEqual([now.startBinding, now.endBinding, now.x, now.y, now.points], [was.startBinding, null, was.x, was.y, was.points], route);
    assert.match(r.warnings.join('\n'), /^mermaid: released: lines tied to the diagram now end where they are, tied to nothing \(reconnect them\): tie$/m);
  }
  // (One that starts at the diagram, too.)
  const start = run([], [{ op: 'create', element: { type: 'rectangle', key: 'box', x: -500, y: 10 } }, { op: 'mermaid', key: 'plan', text: SIX.state.text, x: 0, y: 0 }, { op: 'connect', key: 'tie', from: 'plan', to: 'box' }]).elements;
  const was = lineBy(start, 'tie'), now = lineBy(run(start, [RELEASE]).elements, 'tie');
  assert.ok(was.startBinding);
  assert.deepEqual([now.startBinding, now.endBinding, now.points], [null, was.endBinding, was.points]);
});

test('its place in the order, its groups, opacity and colour; the scale and turn of what is taken apart', () => {
  const at = (kind: string) => {
    const start = run([], [
      { op: 'create', element: { type: 'rectangle', key: 'under', x: 0, y: 0 } }, { op: 'mermaid', key: 'plan', text: SIX[kind].text, x: 100, y: 50 }, { op: 'create', element: { type: 'rectangle', key: 'over', x: 0, y: 200 } },
      { op: 'update', id: 'plan', set: { strokeColor: '#1971c2', opacity: 40 } }, { op: 'group', ids: ['plan', 'over'] },
    ]).elements;
    return { start, els: run(start, [RELEASE]).elements, group: by(start, 'over').groupIds?.[0] };
  };
  for (const kind of Object.keys(SIX)) {
    const { els, group } = at(kind), mine = els.filter((e) => e.key !== 'under' && e.key !== 'over');
    assert.deepEqual([els[0].key, els.at(-1)?.key], ['under', 'over']);
    assert.ok(mine.every((e) => e.opacity === 40 && e.groupIds?.at(-1) === group), kind);
    assert.ok(mine.some((e) => e.strokeColor === '#1971c2') && !mine.some((e) => e.strokeColor === DEFAULT_STYLE.strokeColor), kind);
  }
  // Half as big and turned a quarter: every box where the picture has it.
  const [el] = placed(SIX.state.text) as [MermaidElement], small = { ...el, width: el.width / 2, height: el.height / 2, angle: Math.PI / 2 };
  const whole = run([el], [RELEASE]).elements, half = run([small], [RELEASE]).elements;
  for (const key of ['Idle', 'Busy', 'pick', 'Hot']) {
    const [a, b] = [by(whole, key), by(half, key)], [cx, cy] = centerOf(a), c = centerOf(small);
    const want = rotatePoint([small.x + (cx - el.x) / 2, small.y + (cy - el.y) / 2], c, Math.PI / 2), got = centerOf(b);
    assert.ok(Math.hypot(want[0] - got[0], want[1] - got[1]) < 0.5, key);
    assert.ok(Math.abs(bounds(b).width - bounds(a).width / 2) < 0.5, key);
  }
});

test('refused, nothing changed: a text that cannot be drawn, a kind not known, no diagram, other fields', () => {
  const refused = (els: readonly DrawElement[], op: Record<string, unknown>): string => { const r = applyOps(els, [{ op: 'mermaid', ...op }], ctx()); assert.ok(!r.ok); return r.error; };
  const [el] = placed(SIX.flowchart.text) as [MermaidElement];
  assert.match(refused([{ ...el, code: 'flowchart LR\n  a ->> b' }], RELEASE), /^mermaid: release: plan is left as it is: line 2, column 5: /);
  assert.match(refused([{ ...el, code: 'gantt\n  title x' }], RELEASE), /left as it is: gantt is not drawn yet/);
  assert.match(refused([el], { key: 'nope', release: true }), /no element nope/);
  assert.match(refused([el], { release: true }), /key must name a Mermaid diagram/);
  assert.match(refused(release(SIX.flowchart.text).elements, { key: 'web', release: true }), /web is a rectangle, not a Mermaid diagram/);
  for (const op of [{ release: false }, { release: true, text: 'flowchart LR\n a' }, { release: true, x: 5 }]) assert.match(refused([el], { key: 'plan', ...op }), /release goes with key alone/);
});

test('what is not kept is said', () => {
  const said = (text: string): string => release(text).warnings.join('\n');
  assert.match(said('flowchart LR\n a --> b\n click a "https://x"'), /released: line 3: click is left out/);
  assert.match(said('sequenceDiagram\n A->>B: x\n B--x A: y'), /left out: lines with no head or a cross/);
  const er = said('erDiagram\n A |o..|{ B : x\n A {\n int id PK\n }');
  assert.match(er, /may be none/);
  assert.doesNotMatch(er, /dashes/);
  assert.match(said('mindmap\n  root((Plan))\n    a'), /shapes of the nodes are not kept/);
  assert.match(said('classDiagram\n A <|-- B\n class A {\n  +x()$\n  +y()*\n }'), /static members; the slant of abstract members; the open triangles and the diamonds/);
  for (const c of [SIX.flowchart, SIX.sequence, SIX.er, SIX.state]) assert.deepEqual(release(c.text).warnings, []);
});

test('a text konai does not read, or reads as other boxes, is taken apart as it is seen, its lines tied', () => {
  const cases: [string, string, [string, string], RegExp?][] = [
    ['flowchart LR\n a e1@--> b\n b --> b', 'a>b', ['a', 'b']],
    ['sequenceDiagram\n u<<->>d: both\n d->>u: x', 'u>d', ['u.life', 'd.life']],
    ['erDiagram\n A one or more to one B : z\n A {\n int id PK "note"\n }', 'A>B', ['A', 'B'], /^z$/],
  ];
  for (const [text, key, ends, label] of cases) {
    const r = release(text), line = lineBy(r.elements, key);
    assert.deepEqual([line.startBinding?.elementId, line.endBinding?.elementId], ends.map((k) => by(r.elements, k).id), text);
    if (label) assert.match(line.label ?? '', label);
    assert.equal(r.kinds, undefined);
    assert.deepEqual([r.warnings, r.hints], [[], []]);
  }
  // A line back to its own box is tied to nothing: it goes with the box, in one group.
  const els = release(cases[0][0]).elements, loop = lineBy(els, 'b>b');
  assert.deepEqual([loop.startBinding, loop.endBinding, loop.groupIds?.length], [null, null, 1]);
  assert.deepEqual(loop.groupIds, by(els, 'b').groupIds);
});

/** How much two boxes overlap, across and down (0: not). */
const lap = (a: Box, b: Box): number => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
/** What is seen of the text's picture and is not in the shapes, line by line (or the other way: `extra`). */
const wordsOff = (text: string, els: readonly DrawElement[]): { missing: string[]; extra: string[] } => {
  const drawn = renderMermaid(text);
  assert.ok(drawn.ok);
  const plain = (s: string): string => s.replace(/\s+/g, '');
  const picture = mermaidParts(drawn.svg).parts.flatMap((p) => (p.type === 'text' ? [plain(p.text)] : [])), shapes = wordsOf(els).split('\n').map(plain).filter(Boolean);
  return { missing: picture.filter((w) => !shapes.includes(w)), extra: shapes.filter((w) => !picture.includes(w)) };
};

test('a mind map with ids in any script: its words are those of the picture, neither more nor fewer', () => {
  const text = 'mindmap\n  計画((中心))\n    費用[見積り]\n      a b(内訳)\n    市場調査\n    x1{{六角}}';
  const r = release(text);
  assert.deepEqual(wordsOff(text, r.elements), { missing: [], extra: [] });
  for (const key of ['計画', '費用', 'a_b', '市場調査', 'x1', '計画>費用']) by(r.elements, key);
  assert.deepEqual(r.kinds?.map((k) => k.kind), ['mindmap']);
  assert.match(r.warnings.join('\n'), /names changed to be keys: a b → a_b$/m);
});

test('a text of which konai would lose or change words or lines is taken apart: all of them are there', () => {
  const lines = (text: string): number => { const d = renderMermaid(text); assert.ok(d.ok); return new Set(mermaidParts(d.svg).parts.filter((p) => /edgePaths|mindmap-edges|messages/.test(p.thing?.section ?? '')).map((p) => p.thing)).size; };
  const cases: Record<string, string> = {
    ring: 'flowchart LR\n a --> b\n b --> b', loop: 'flowchart LR\n a[Start] -->|again| a\n a --> b',
    alt: 'sequenceDiagram\n u->>a: log in\n alt ok\n a-->>u: token\n else bad\n a-->>u: refused\n end',
    note: 'sequenceDiagram\n u->>a: x\n Note over u,a: careful', title: 'sequenceDiagram\n title Login\n u->>a: x',
    bar: 'sequenceDiagram\n u->>+a: x\n a-->>-u: y', ground: 'sequenceDiagram\n rect rgb(230,240,255)\n u->>a: x\n end',
    unique: 'erDiagram\n A ||--o{ B : x\n A {\n int id UK\n }', comment: 'erDiagram\n A ||--o{ B : x\n A {\n int id PK "the id"\n }',
    icon: 'mindmap\n  root\n    a\n    ::icon(fa fa-book)',
  };
  for (const [name, text] of Object.entries(cases)) {
    const r = release(text);
    assert.equal(r.kinds, undefined, name);
    assert.deepEqual(wordsOff(text, r.elements).missing, [], name);
    assert.equal(r.elements.filter((e) => isLinear(e) && e.key?.includes('>')).length, lines(text), name);
    assert.ok(!r.warnings.some((w) => /left out/.test(w)), r.warnings.join('\n'));
  }
  // (Taken apart: the loop is where Mermaid drew it; the bar stands on its actor's lifeline, in one group with it.)
  const els = release(cases.bar).elements, life = by(els, 'a.life');
  assert.ok(els.some((e) => e.type === 'rectangle' && e.key === undefined && e.groupIds?.[0] === life.groupIds?.[0] && bounds(e).width < 20));
  // Numbers are written before the words.
  assert.ok(wordsOf(release('sequenceDiagram\n autonumber\n u->>a: x').elements).includes('1.x'));
  // A foreign key is a slanted column: nothing is lost, and it stays an ER diagram.
  const er = release('erDiagram\n A ||--o{ B : x\n B {\n int id PK\n int a_id FK\n }');
  assert.deepEqual([er.kinds?.map((k) => k.kind), er.warnings], [['er'], []]);
  const table = by(er.elements, 'B');
  assert.ok(table.type === 'table' && table.cells[2][0].italic);
});

test('how many of each end: texts where they are seen, that go with the box their end is on', () => {
  for (const [text, from, to] of [['classDiagram\n Dog "1" --> "0..*" Leg : has', 'Dog', 'Leg'], ['erDiagram\n Dog ||--o{ Leg : "has them"\n Dog {\n int id UK\n }', 'Dog', 'Leg']]) {
    const els = release(text).elements, line = lineBy(els, `${from}>${to}`), ends = endPoints(line);
    ([[from, 'from', '1', 0], [to, 'to', '0..*', 1]] as const).forEach(([box, end, words, i]) => {
      const count = by(els, `${from}-${to}#${end}`), group = by(els, box).groupIds?.[0];
      assert.ok(count.type === 'text' && count.text === words && group && count.groupIds?.[0] === group, `${words} goes with ${box}`);
      assert.ok(Math.hypot(centerOf(count)[0] - ends[i][0], centerOf(count)[1] - ends[i][1]) < 45, `${words} is at its end`);
      const moved = run(els, [{ op: 'move', ids: [group], dx: 90, dy: i ? 40 : -40 }]).elements, now = endPoints(lineBy(moved, `${from}>${to}`))[i], c = centerOf(by(moved, `${from}-${to}#${end}`));
      assert.ok(Math.hypot(c[0] - now[0] - (centerOf(count)[0] - ends[i][0]), c[1] - now[1] - (centerOf(count)[1] - ends[i][1])) < 3, `${words} stays at its end`);
    });
  }
});

test('a table taken apart: its ground is under its lines and words; an ER diagram that stays one has room for the words of its relations', () => {
  const els = release('erDiagram\n A ||--o{ B : "a rather long name of a relation"\n A {\n int id PK\n }\n B {\n int id PK\n int a_id UK\n }').elements;
  for (const key of ['A', 'B']) {
    const ground = by(els, key), over = els.slice(els.indexOf(ground) + 1).filter((e) => e.groupIds?.[0] === ground.groupIds?.[0]);
    assert.ok(over.length > 5 && !over.some((e) => !isLinear(e) && e.type !== 'text' && e.backgroundColor !== 'transparent' && bounds(e).height > bounds(ground).height * 0.95), key);
  }
  const er = release('erDiagram\n A ||--o{ B : "a rather long name of a relation"\n A {\n int id PK\n }\n B {\n int id PK\n }');
  assert.deepEqual(er.kinds?.map((k) => k.kind), ['er']);
  const [label] = labelBoxes(by(er.elements, 'A>B'), tableMeasure);
  for (const key of ['A', 'B']) assert.equal(lap(label, bounds(by(er.elements, key))), 0);
});

test('labels of lines are where they are seen, over nothing', () => {
  // (The second is drawn anew, with how many of each side in the words.)
  const cases = ['erDiagram\n A ||--o{ B : "first relation"\n A }o..|| B : "second relation"\n A {\n int id UK\n }', 'erDiagram\n A ||--o{ B : "first relation"\n A }o..|| B : "second relation"', 'classDiagram\n Dog --> Dog : knows itself\n Dog --> Leg : has\n Dog "1" --> "2" Eye : a\n Dog --> Eye : b', 'flowchart LR\n a[Start] -->|again and again| a\n a -->|x| b'];
  for (const text of cases) {
    const r = release(text), d = renderMermaid(text, { size: 20 });
    assert.ok(d.ok);
    const spots = r.elements.flatMap((e): { words: string; box: Box; el: DrawElement }[] => (e.type === 'text' ? [{ words: e.text, box: bounds(e), el: e }] : isLinear(e) && e.label ? labelBoxes(e, tableMeasure).map((box) => ({ words: e.label ?? '', box, el: e })) : []));
    for (const p of mermaidParts(d.svg).parts) {
      if (r.kinds?.length || p.type !== 'text' || p.thing?.section !== 'edgeLabels') continue;
      const mine = spots.filter((s) => s.words === p.text), off = Math.min(...mine.map(({ box }) => Math.hypot(box.x + box.width / 2 - p.x, box.y + box.height / 2 - (p.y - p.size * 0.256))));
      assert.ok(off < 6, `${p.text} is ${off} off in ${text}`);
    }
    for (const a of spots) for (const b of spots) if (a !== b) assert.ok(lap(a.box, b.box) < 4, `${a.words} and ${b.words}`);
    for (const a of spots) if (a.el.key?.endsWith('#label') || isLinear(a.el)) for (const e of r.elements) if (e.type === 'rectangle') assert.equal(lap(a.box, bounds(e)), 0, `${a.words} on ${e.key}`);
  }
  // The words of a line back to its own box go with the box.
  const loop = release(cases[3]).elements;
  assert.deepEqual(by(loop, 'a-a#label').groupIds, by(loop, 'a').groupIds);
  // One that is not at the middle of its line says where it is.
  const els = release(cases[2]).elements, line = lineBy(els, 'Dog>Eye#2');
  assert.ok(line.labelAt !== undefined && line.labelAt !== 0.5);
});

test('words that lie on each other in what is taken apart are a warning', () => {
  const [el] = placed('classDiagram\n A --> B : one\n A --> B : two') as [MermaidElement];
  const r = run([el, { ...by(run([], [{ op: 'create', element: { type: 'text', key: 't', x: 0, y: 0, text: 'something long enough' } }]).elements, 't'), x: el.x, y: el.y + el.height / 2 - 10 }], [RELEASE]);
  assert.match(r.warnings.join('\n'), /^text over text: /m);
});

test('names that had to change to be keys are said, all of the ways', () => {
  const said = (text: string): string => release(text).warnings.join('\n');
  const long = 'x'.repeat(70);
  assert.match(said('sequenceDiagram\n User A->>b: x'), /names changed to be keys: User A → User_A$/m);
  assert.match(said(`sequenceDiagram\n ${long}->>b: x`), new RegExp(`names changed to be keys: ${long} → x{64}(,|$)`, 'm'));
  assert.match(said(`classDiagram\n ${long} --> B`), new RegExp(`keys: ${long} → x{64}`));
  assert.match(said('mindmap\n  root\n    費用\n    費用'), /費用 → 費用-2$/m);
  // Two names that would be one key stay two boxes.
  const two = release('sequenceDiagram\n A B->>c: x\n A_B->>c: y');
  assert.deepEqual(['A_B', 'A_B-2'].map((k) => by(two.elements, k).type), ['rectangle', 'rectangle']);
});

test('what is said to a person: in their words, by name', () => {
  const said = (text: string, outside: string[] = []): string => releasedWords(release(text).warnings, outside);
  assert.equal(said(SIX.flowchart.text), '図形にしました');
  assert.equal(said('classDiagram\n A <|-- B\n class A {\n  +x()$\n }'), '図形にしました（引き継げないもの: 白抜きの三角とひし形（塗った三角になりました）、static の下線）');
  assert.equal(said('flowchart LR\n a --> b\n click a "https://x"', ['「倉庫」との線']), '図形にしました（引き継げないもの: クリックの動き。外からの線の結びが外れました: 「倉庫」との線）');
  assert.match(said('flowchart LR\n a --> b', ['', '「x」の線']), /外れました: 2 本）$/);
  const w = (s: string): string => `mermaid: released: ${s}`;
  assert.equal(releasedWords([w('words left out: "a", "b", "c", "d", "e" and 3 more'), w('lines left out: 1')]), '図形にしました（落ちた文字: 「a」「b」「c」「d」「e」ほか 3 件。落ちた線: 1 本）');
  // Nothing konai says of a text is without words for a person, nor in English.
  for (const text of ['flowchart LR\n a --o b\n b ~~~ c\n c@{shape: bolt}\n style a color:red\n classDef k stroke:none\n linkStyle 0 stroke:red', 'erDiagram\n direction LR\n A |o..|{ B : x\n style A fill:#fee', 'mindmap\n  r((x))\n    a:::k', 'sequenceDiagram\n A->B: x\n B-xA: y'])
    assert.doesNotMatch(said(text), /ほかの書き方|left|drawn|mermaid/, said(text));
});

test('a released diagram: a choice is a diamond, the parts of a state are divided, a state in it has its frame', () => {
  const els = release('stateDiagram-v2\n state P {\n  x --> y\n  --\n  z --> w\n }\n state c <<choice>>\n P --> c').elements;
  assert.equal(by(els, 'c').type, 'diamond');
  const frame = by(els, 'P');
  assert.ok(els.some((e) => e.type === 'line' && e.strokeStyle === 'dashed' && e.groupIds?.[0] === frame.groupIds?.[0]));
  assert.equal(lineBy(els, 'P>c').startBinding?.elementId, frame.id);
});

test('an SVG path as strokes: corners for small arcs and bends, curves with handles, big arcs as points, several strokes', () => {
  assert.deepEqual(pathStrokes('M0,0L10,0L10,20Z'), [{ points: [[0, 0], [10, 0], [10, 20]], closed: true }]);
  assert.deepEqual(pathStrokes('M0,0L95,0A5,5 0 0 1 100,5L100,50')[0].points.map((p) => p.map(Math.round)), [[0, 0], [100, 0], [100, 50]]);
  assert.deepEqual(pathStrokes('M0,0L95,0Q100,0 100,5L100,50')[0], { points: [[0, 0], [100, 0], [100, 50]], closed: false });
  assert.deepEqual(pathStrokes('M0,0C10,0 20,10 30,30')[0].handles, [[0, 0, 10, 0], [-10, -20, 0, 0]]);
  const half = pathStrokes('M0,0A50,50 0 0 1 100,0')[0].points;
  assert.ok(half.length > 6 && half.every(([x, y]) => Math.abs(Math.hypot(x - 50, y) - 50) < 0.01) && half.some(([, y]) => y < -49));
  assert.equal(pathStrokes('M0,0L1,1M5,5L6,6').length, 2);
  assert.deepEqual(pathStrokes('M0,0H10'), []);
});

test('a person is told why a diagram is not released, and what did not come along, without how it is written for an agent', () => {
  const box = { op: 'create', element: { type: 'rectangle', key: 'box', x: 0, y: 0 } };
  const refused = (els: readonly DrawElement[], op: Record<string, unknown>): string => { const r = applyOps(els, [op], ctx()); assert.ok(!r.ok); return r.error; };
  const drawn = placed('flowchart LR\n a --> b'), broken = drawn.map((e) => (e.type === 'mermaid' ? { ...e, code: 'flowchart LR\n a --> [' } : e));
  const extra = refused(drawn, { ...RELEASE, x: 1 });
  assert.match(extra, /\{op:/, 'an agent is told the form');
  const failures = ['flowchart LR\n a --> [', 'gantt\n title x'].map((code) => { const r = renderMermaid(code); assert.ok(!r.ok); return r; });
  const told = [
    ...[extra, refused(run([], [box]).elements, { ...RELEASE, key: 'box' }), refused(drawn, { ...RELEASE, key: 'none' }), refused(broken, RELEASE), 'mermaid: no\nThe form: {op:"mermaid", key, release:true}'].map(unreleasedWords),
    ...failures.map(unreleasedWords),
    ...['flowchart LR\n a --x b\n click a "https://example.com"', 'sequenceDiagram\n A->>A: self\n Note over A: n'].map((t) => releasedWords(release(t).warnings, ['「API」との線'])),
  ];
  for (const t of told) assert.ok(/^(解除できません|図形にしました)/.test(t) && t.length > 8 && !/\{op:|The form|release:true/.test(t), t);
  assert.equal(unreleasedWords(extra), '解除できませんでした: mermaid: release goes with key alone');
});

test('a label put at a place of its line is at the middle again once the line runs another way', () => {
  const made = release('classDiagram\n Animal <|-- Dog : 継承する\n Animal --> Leg : has').elements, key = made.find((e) => isLinear(e) && e.label === '継承する')?.key ?? '';
  const els = made.map((e) => (isLinear(e) ? { ...e, labelAt: 0.2 } : e)), line = lineBy(els, key);
  const at = (ops: unknown[]): number | undefined => lineBy(run(els, ops).elements, key).labelAt;
  // The box moved, or the line looks another way: as it was.
  assert.equal(at([{ op: 'move', ids: ['Dog'], dx: 40, dy: 10 }]), 0.2);
  assert.equal(at([{ op: 'update', id: key, set: { strokeColor: '#ff0000', label: '継ぐ' } }]), 0.2);
  // Laid out anew, by either operation; another route, another end, other points; its words taken away.
  const changes: unknown[][] = [
    [{ op: 'diagram', layout: 'TB', nodes: [{ key: 'new', label: 'New' }], edges: [{ from: 'Dog', to: 'new' }] }], [{ op: 'layout', ids: ['Animal', 'Dog', 'Leg'], direction: 'LR' }],
    [{ op: 'update', id: key, set: { route: line.route === 'elbow' ? 'curve' : 'elbow' } }], [{ op: 'reconnect', id: key, to: 'Leg' }], [{ op: 'reconnect', id: key, via: [[5, 5]] }],
    [{ op: 'update', id: key, set: { points: [[0, 0], [90, 90]] } }], [{ op: 'label', id: key, text: '' }, { op: 'label', id: key, text: 'again' }],
  ];
  for (const ops of changes) assert.equal(at(ops), undefined, JSON.stringify(ops));
  // The same by hand, on the screen.
  const byHand = [withRoute(line, 'elbow'), bindEndTo(line, 'end', null), moveEnd(line, 'start', [0, 0]), insertWaypoint({ ...line, route: 'straight' }, 1, [9, 9]), insertWaypoint({ ...line, route: 'curve' }, 1, [9, 9]), withLabel(line, 'line', '')];
  for (const l of byHand) assert.equal(l.labelAt, undefined);
  // The words are clear of the heads: none was hidden.
  const again = run(els, changes[0]).elements, [box] = labelBoxes(lineBy(again, key), tableMeasure);
  for (const e of again.filter(isLinear)) for (const end of ['start', 'end'] as const) for (const [x, y] of (end === 'start' ? e.startArrowhead : e.endArrowhead) ? arrowheadPoints(e, end) ?? [] : []) {
    assert.ok(x < box.x || x > box.x + box.width || y < box.y || y > box.y + box.height, `the head of ${e.key}`);
  }
});

test('a label is read at a place on its line alone: a share from 0 to 1', () => {
  const read = (labelAt: unknown): number | undefined => readLineLabelFields({ label: 'x', labelAt }).labelAt;
  for (const ok of [0, 0.4, 1]) assert.equal(read(ok), ok);
  for (const bad of [-0.01, 1.01, 40, NaN, Infinity, '0.4', null]) assert.equal(read(bad), undefined, String(bad));
});

test('many lines between the same two boxes: their words are over no other line nor its head, and there and back stays laid out anew', () => {
  const many = (dir: string, words: readonly string[]): string => `flowchart ${dir}\n${words.map((w) => ` a -->|${w}| b`).join('\n')}`;
  const isAnew = (els: readonly DrawElement[]): boolean => els.filter(isLinear).every((e) => e.labelSide !== 'on');
  const cases: [string, boolean][] = [
    [many('LR', ['first way', 'second way', 'third way']), false], [many('TD', ['first way', 'second way', 'third way']), false], [many('LR', ['get', 'put', 'post', 'patch', 'delete']), false],
    ['flowchart TD\n a -->|read it| b\n a -->|write it| b\n b -->|answer| a', false],
    ['flowchart LR\n a[Client] -->|request| b[Server]\n b -->|response| a', true], ['flowchart LR\n idle -->|start| run\n run -->|pause| wait\n wait -->|resume| run\n run -->|stop| idle', true],
    ['flowchart TD\n a[入力] --> b{正しい?}\n b -->|No| a\n b -->|Yes| c[保存]', true], ['flowchart LR\n a[Web] -->|HTTPS| b[API] -->|SQL| c[(DB)]', true],
  ];
  // (Here a line may run clear of the words and its head not.)
  cases.push(['flowchart TD\n a -->|write| d\n d -->|write| c\n d -->|長い説明| b\n d -->|updates| c', false]);
  // (Which of two lines is above hangs on their ids: some drawings of each.)
  for (const [text, anew] of cases) for (let i = 0; i < 12; i++) {
    const els = release(text).elements, lines = els.filter(isLinear);
    assert.equal(isAnew(els), anew, text);
    for (const e of lines) for (const box of labelBoxes(e, tableMeasure)) for (const o of lines) {
      if (o === e) continue;
      const heads = (['start', 'end'] as const).flatMap((end) => ((end === 'start' ? o.startArrowhead : o.endArrowhead) ? arrowheadPoints(o, end) ?? [] : []));
      const inBox = heads.some(([x, y]) => x > box.x && x < box.x + box.width && y > box.y + 3 && y < box.y + box.height - 3);
      assert.ok(!inBox, `the head of ${o.key} in ${e.label}: ${text}`);
    }
  }
  // A message's words over the lifeline of one between its two are as usual.
  assert.deepEqual(release('sequenceDiagram\n A->>B: x\n B->>C: y\n A->>C: the long way round').kinds?.map((k) => k.kind), ['sequence']);
});

test('a diagram kept with no line colour (0.9.10) is read with one that is seen on its paper; released, its boxes have their outlines', () => {
  const made = placed('flowchart LR\n  a[One] --> b{Two}');
  const kept = (paper: string) => parse(serialize(made.map((e) => ({ ...e, strokeColor: 'transparent' })), { ...DEFAULT_APP_STATE, viewBackgroundColor: paper }));
  for (const [paper, ink] of [['#ffffff', '#1e1e1e'], ['#1f2937', '#ffffff']]) {
    const read = kept(paper);
    assert.ok(read.ok);
    assert.equal(read.elements[0].strokeColor, ink);
    const out = run(read.elements, [RELEASE], { background: paper }).elements;
    assert.ok(['a', 'b', 'a>b'].every((k) => by(out, k).strokeColor === ink), out.map((e) => e.strokeColor).join());
  }
});
test('no line colour is refused for a diagram: update by an agent, a theme laid on it', () => {
  const made = placed('flowchart LR\n  a --> b');
  const r = applyOps(made, [{ op: 'update', id: 'plan', set: { strokeColor: 'transparent' } }], ctx());
  assert.ok(!r.ok && /mermaid cannot take/.test(r.error));
  const theme = { id: 'bare', name: 'bare', roles: Object.fromEntries(['box', 'frame', 'line', 'text', 'note', 'accent'].map((k) => [k, { strokeColor: 'transparent' }])) };
  const themes = [theme];
  assert.equal(run(made, [{ op: 'theme', name: 'bare', restyle: true }], { themes }).elements[0].strokeColor, '#1e1e1e');
  assert.equal(run([], [{ op: 'theme', name: 'bare' }, { op: 'mermaid', text: 'flowchart LR\n  a --> b' }], { themes }).elements[0].strokeColor, '#1e1e1e');
});

test('released, the words are as big and in the font they were, in one shape or line each: any size, any font, the four simple kinds', () => {
  const simple: Record<string, string> = {
    diagram: 'flowchart TB\n subgraph G["受付 Desk"]\n a["注文を受け付ける"] --> b{"在庫はある?"}\n subgraph H[内側]\n c[(台帳)]\n end\n end\n b --> c\n b -.-> d((終わり))\n d -->|もどる back| e[次]',
    sequence: 'sequenceDiagram\n actor U as お客さま\n participant A as 注文サービス Order\n U->>A: 注文を送る send\n A->>A: 確かめる\n A-->>U: 受け付けました',
    er: 'erDiagram\n CUSTOMER ||--o{ ORDER : "注文する places"\n CUSTOMER {\n int id PK\n string 名前\n }\n ORDER {\n int id PK\n }',
    mindmap: 'mindmap\n  計画 Plan\n    調査 Research\n      聞き取り Interview\n    費用\n      見積もり',
  };
  const sizesOf = (e: DrawElement): number[] => (e.type === 'table' ? [e.labelSize ?? 16] : isLinear(e) ? (e.label ? [e.labelSize ?? 14] : []) : 'labels' in e && e.labels ? [e.labels.center ? e.labelSize ?? 20 : (e.labelSize ?? 20) * 0.7] : []);
  for (const [kind, text] of Object.entries(simple)) for (const font of ['konai-font', 'klee-one', 'yusei-magic', 'yomogi', 'zen-kurenaido']) for (const size of [20, 8, 10, 12, 14, 18, 28, 48, 72]) {
    const name = `${kind} ${font} ${size}`, set = { op: 'update', id: 'plan', set: { labelSize: size, labelFont: font } }, r = run(placed(text), [set, RELEASE]);
    assert.ok(kind === 'diagram' ? r.direction : r.kinds?.[0]?.kind === kind, `${name}: drawn anew`);
    assert.deepEqual(r.warnings.filter((w) => /not kept|left out/.test(w)), [], name);
    for (const e of r.elements) {
      for (const s of sizesOf(e)) assert.ok(Math.abs(s - (isLinear(e) ? lineWords(size) : size)) < 0.02, `${name}: ${e.key} ${s}`);
      if (sizesOf(e).length) assert.equal(('labelFont' in e && e.labelFont) || 'konai-font', font, `${name}: ${e.key}`);
      assert.ok(labelsFit(e, tableMeasure), `${name}: the words of ${e.key} are in it`);
    }
    // Lines end at their boxes, nothing lies over another.
    const boxes = r.elements.filter((e) => !isLinear(e) && !['G', 'H'].includes(e.key ?? ''));
    for (const a of boxes) for (const b of boxes) if (a !== b) assert.equal(lap(bounds(a), bounds(b)), 0, `${name}: ${a.key} ${b.key}`);
    if (kind === 'diagram') for (const [g, k] of [['G', 'a'], ['G', 'b'], ['G', 'H'], ['H', 'c']]) { const o = bounds(by(r.elements, g)), i = bounds(by(r.elements, k)); assert.ok(o.x < i.x && o.y < i.y && o.x + o.width > i.x + i.width && o.y + o.height > i.y + i.height, `${name}: ${k} in ${g}`); }
  }
});

test('released small, a line\'s head is no further over its words than at 20', () => {
  const [usual, small] = [20, 9].map((size) => {
    const r = run(placed('flowchart LR\n a[Aa] -->|もどる back| b[Bb]'), [{ op: 'update', id: 'plan', set: { labelSize: size } }, RELEASE]), line = lineBy(r.elements, 'a>b'), [words] = labelBoxes(line, tableMeasure);
    return words.x + words.width - Math.min(...(arrowheadPoints(line, 'end') ?? []).map(([x]) => x));
  });
  assert.ok(small <= Math.max(0, usual) + 1, `${small} ${usual}`);
});

test('of a diagram that says no size, released, the words are konai\'s own; one of its text\'s size is taken apart; bold in a line is said', () => {
  const text = 'flowchart LR\n a[Aa] -->|w| b[Bb]', old = placed(text).map((e) => { const { labelSize: _s, ...rest } = e as MermaidElement; return rest; });
  const r = run(old, [RELEASE]);
  assert.ok(r.direction && r.elements.every((e) => !('labelSize' in e)));
  assert.ok(!release(`%%{init: {"themeVariables":{"fontSize":"30px"}}}%%\n${text}`).direction);
  const said = (t: string): string => releasedWords(release(t).warnings);
  assert.match(said('flowchart LR\n a["`x **y** z`"] --> b'), /太字・斜体・下線/);
  assert.match(said('mindmap\n root\n  a["`x **y** z`"]'), /太字・斜体・下線/);
  assert.equal(said(text), '図形にしました');
});
