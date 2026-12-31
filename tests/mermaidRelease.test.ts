// A Mermaid diagram released: its one element as konai's own boxes, lines and texts, called by the text's names.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { endPoints, isLinear } from '../src/core/bindings.ts';
import { DEFAULT_STYLE, bounds } from '../src/core/elements.ts';
import { loadMermaid, renderMermaid } from '../src/core/mermaidEngine.ts';
import { mermaidParts } from '../src/core/mermaidParts.ts';
import { centerOf, outerBounds, rotatePoint, unionOuterBounds } from '../src/core/rotate.ts';
import { pathStrokes } from '../src/core/svgPath.ts';
import type { DrawElement, LinearElement, MermaidElement } from '../src/core/types.ts';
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
    assert.match(r.warnings.join('\n'), /^mermaid: released: keys the drawing already has: \S+ → \S+-2$/m, kind);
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
  const seq = said('sequenceDiagram\n title Login\n A->>+B: x\n Note over A,B: careful\n loop each\n B--x A: y\n end');
  for (const w of ['title', 'activations', 'notes', 'frames', 'a cross', '"careful"', '"Login"', '"\\[each\\]"']) assert.match(seq, new RegExp(w));
  const er = said('erDiagram\n A |o..|{ B : x\n A {\n int id UK "the id"\n }\n classDef hot fill:#fee\n class A hot');
  for (const w of ['UK marks', 'comments of columns', '"the id"', 'dashes', 'may be none', 'classDef', 'class']) assert.match(er, new RegExp(w));
  assert.match(said('mindmap\n  root((Plan))\n    a'), /shapes of the nodes are not kept/);
  assert.match(said('classDiagram\n A <|-- B\n class A {\n  +x()$\n  +y()*\n }'), /static members; the slant of abstract members; the open triangles and the diamonds/);
  for (const c of [SIX.flowchart, SIX.sequence, SIX.er, SIX.state]) assert.deepEqual(release(c.text).warnings, []);
});

test('a text konai does not read, or reads as other boxes, is taken apart as it is seen, its lines tied', () => {
  const cases: [string, string, [string, string], RegExp?][] = [
    ['flowchart LR\n a e1@--> b\n b --> b', 'a>b', ['a', 'b']],
    ['sequenceDiagram\n u<<->>d: both\n d->>u: x', 'u>d', ['u.life', 'd.life']],
    ['erDiagram\n A one or more to one B : z\n A {\n int id PK "note"\n }', 'A>B', ['A', 'B'], /^z（1\.\.\* : 1）$/],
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
