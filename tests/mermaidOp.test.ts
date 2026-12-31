// The mermaid operation: a Mermaid text kept as one element, drawn by Mermaid; its text anew by its key.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, describeScene, sceneNotes } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { loadMermaid, renderMermaid } from '../src/core/mermaidEngine.ts';
import { undrawnMermaid } from '../src/core/mermaidNotes.ts';
import { MERMAID_KINDS } from '../src/core/mermaidElement.ts';
import type { DrawElement, MermaidElement } from '../src/core/types.ts';
import { tableMeasure } from '../src/mcp/measure.ts';

let n = 0;
const ctx = (over: Partial<OpsContext> = {}): OpsContext => ({ measure: tableMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280), ...over });
const run = (els: readonly DrawElement[], ops: unknown[], over: Partial<OpsContext> = {}) => { const r = applyOps(els, ops, ctx(over)); assert.ok(r.ok, r.ok ? '' : `${r.index}: ${r.error}`); return r; };
const refused = (op: Record<string, unknown>, els: readonly DrawElement[] = []): string => {
  const r = applyOps(els, [{ op: 'create', element: { type: 'text', x: 0, y: 0, text: 'before' } }, { op: 'mermaid', ...op }], ctx());
  assert.ok(!r.ok && r.index === 1, 'refused');
  return r.error;
};
const diagram = (els: readonly DrawElement[], key: string): MermaidElement => { const el = els.find((e) => e.key === key); assert.ok(el?.type === 'mermaid', key); return el; };
const FLOW = 'flowchart LR\n  a[A] --> b[(B)]', LONGER = 'flowchart TB\n  a[A] --> b[(B)] --> c{C}';

test('until Mermaid is read the operation says so, and nothing is made', () => {
  assert.equal(refused({ text: FLOW }), 'mermaid: Mermaid is not loaded yet');
});

test('a text makes one element, as big as it is drawn; its key comes back; the six kinds', async () => {
  await loadMermaid();
  const r = run([], [{ op: 'mermaid', key: 'plan', text: FLOW }]);
  const el = diagram(r.elements, 'plan'), drawn = renderMermaid(FLOW);
  assert.ok(drawn.ok && r.elements.length === 1);
  assert.deepEqual([el.code, el.kind, el.x, el.y, el.width, el.height, el.naturalWidth], [FLOW, 'flowchart', 0, 0, drawn.width, drawn.height, drawn.width]);
  assert.deepEqual([r.ids, r.refs, r.warnings, r.direction, r.kinds], [[el.id], { plan: el.id }, [], undefined, undefined]);
  const six = ['flowchart LR\n a', 'sequenceDiagram\n A->>B: x', 'erDiagram\n A ||--o{ B : x', 'mindmap\n  root', 'stateDiagram-v2\n [*] --> A', 'classDiagram\n A <|-- B'];
  assert.deepEqual(six.map((text) => run([], [{ op: 'mermaid', text }]).elements.map((e) => e.type === 'mermaid' && e.kind)), MERMAID_KINDS.map((k) => [k]));
});

test('its place: x and y, else beside what is there; a line made after it is tied to it', () => {
  const box = { op: 'create', element: { type: 'rectangle', key: 'box', x: 100, y: 50, width: 160, height: 80 } };
  const r = run([], [box, { op: 'mermaid', key: 'plan', text: FLOW }, { op: 'mermaid', key: 'far', text: FLOW, x: -900, y: 700 }, { op: 'connect', key: 'tie', from: 'box', to: 'plan' }]);
  assert.deepEqual([diagram(r.elements, 'plan').x, diagram(r.elements, 'plan').y], [380, 50]);
  assert.deepEqual([diagram(r.elements, 'far').x, diagram(r.elements, 'far').y], [-900, 700]);
  const tie = r.elements.find((e) => e.key === 'tie');
  assert.ok(tie?.type === 'arrow' && tie.endBinding?.elementId === diagram(r.elements, 'plan').id);
  assert.deepEqual(r.warnings, []);
});

test('the same key: the text anew where it is, at its scale; x and y move it; the same text again is nothing; its id does as well', () => {
  const made = run([], [{ op: 'mermaid', key: 'plan', text: FLOW, x: 300, y: 200 }]);
  const was = diagram(made.elements, 'plan');
  const small = run(made.elements, [{ op: 'update', id: 'plan', set: { width: was.width / 2, strokeColor: '#e03131' } }]).elements;
  const next = run(small, [{ op: 'mermaid', key: 'plan', text: LONGER }]);
  const now = diagram(next.elements, 'plan'), drawn = renderMermaid(LONGER);
  assert.ok(drawn.ok && next.elements.length === 1);
  assert.deepEqual([now.id, now.seed, now.strokeColor, now.code, now.x, now.y, next.ids, next.refs], [was.id, was.seed, '#e03131', LONGER, 300, 200, [], { plan: was.id }]);
  assert.ok(Math.abs(now.width - drawn.width / 2) < 1e-6 && Math.abs(now.height - drawn.height / 2) < 1e-6);
  assert.deepEqual((({ x, y }) => [x, y])(diagram(run(small, [{ op: 'mermaid', key: 'plan', text: LONGER, x: 0 }]).elements, 'plan')), [0, 200]);
  assert.equal(run(next.elements, [{ op: 'mermaid', key: 'plan', text: LONGER }]).elements[0], next.elements[0]);
  const { key: _key, ...bare } = now;
  const byId = run([bare], [{ op: 'mermaid', key: bare.id, text: FLOW }]).elements;
  assert.ok(byId.length === 1 && byId[0].type === 'mermaid' && byId[0].id === bare.id && byId[0].code === FLOW && byId[0].key === undefined);
});

test('refused, nothing made: the line and column, a kind that is not drawn, a field it does not take, a key of another thing', () => {
  assert.match(refused({ text: 'flowchart LR\n  a --> b\n  a ->> c' }), /^mermaid: line 3, column 5: Expected /);
  assert.equal(refused({ text: 'gantt\n  title x' }), 'mermaid: gantt is not drawn yet (flowchart, sequenceDiagram, erDiagram, mindmap, stateDiagram, classDiagram are)');
  assert.match(refused({ text: 'hello' }), /^mermaid: the text begins with none of flowchart, /);
  assert.equal(refused({ text: 'flowchart LR' }), 'mermaid: the text says nothing to draw');
  for (const op of [{}, { text: 5 }, { text: '  ' }]) assert.match(refused(op), /^mermaid: text must be /);
  assert.match(refused({ text: `flowchart LR\n  a[${'x'.repeat(20000)}]` }), /^mermaid: the text is at most 20000 characters/);
  for (const name of ['layout', 'theme', 'nodesep', 'ranksep', 'restyle', 'nodes']) assert.match(refused({ text: FLOW, [name]: 'LR' }), new RegExp(`^mermaid: ${name}: not a field of mermaid`));
  assert.match(refused({ text: FLOW, key: 'a b' }), /key must be/);
  const table = run([], [{ op: 'create', element: { type: 'table', key: 't', x: 0, y: 0, rows: [['a']] } }]).elements;
  assert.match(refused({ text: FLOW, key: 't' }, table), /^mermaid: key t is a table, not a Mermaid diagram/);
  const line = run([], [{ op: 'create', element: { type: 'arrow', key: 'l', x: 0, y: 0, points: [[0, 0], [90, 0]] } }]).elements;
  assert.match(refused({ text: FLOW, key: 'l' }, line), /^mermaid: key l is an arrow, not a Mermaid diagram/);
});

test('only the first and the last ``` or ~~~ line are not the text\'s: one in a label stays', () => {
  const label = 'flowchart LR\n  a["one\n```\ntwo\n~~~\nthree"] --> b', code = (text: string) => diagram(run([], [{ op: 'mermaid', key: 'plan', text }]).elements, 'plan').code;
  for (const text of [label, `\`\`\`mermaid\n${label}\n\`\`\``, `~~~mermaid\n${label}\n~~~\n`, `\n  ~~~~\r\n${label}\n  ~~~~`, `\`\`\`\n${label}`]) assert.equal(code(text), label, JSON.stringify(text));
  assert.match(refused({ text: '~~~mermaid\nflowchart LR\n  a ->> c\n~~~' }), /^mermaid: line 3, /);
});

test('the ``` lines round a copied text are left out, the line numbers as written', () => {
  assert.equal(diagram(run([], [{ op: 'mermaid', key: 'plan', text: `\`\`\`mermaid\n${FLOW}\n\`\`\`\n` }]).elements, 'plan').code, FLOW);
  assert.match(refused({ text: '```mermaid\nflowchart LR\n  a ->> c\n```' }), /^mermaid: line 3, /);
  // Blank lines before the fence, and before the diagram in it; a list's indent; Windows' line ends.
  for (const [text, line] of [['\n\n```mermaid\nflowchart LR\n  a ->> c\n```', 5], ['\n```mermaid\n\n\nflowchart LR\n  a ->> c\n```', 6], ['\n  ```mermaid\n  flowchart LR\n  a ->> c\n  ```', 4], ['\n\nflowchart LR\n  a ->> c', 4]] as const) {
    for (const t of [text, text.replace(/\n/g, '\r\n')]) assert.match(refused({ text: t }), new RegExp(`^mermaid: line ${line}, `), JSON.stringify(t));
  }
});

test('colours the text writes that are not drawn are one warning, said as written; light fills, a theme\'s own colours and the ink are not', async () => {
  const said = (text: string, over: Partial<OpsContext> = {}) => run([], [{ op: 'mermaid', key: 'plan', text }], over).warnings;
  const lost = (what: string) => [`mermaid: colours of the text not drawn: ${what} — of its colours only light fills are; update's strokeColor colours all its lines and words`];
  const link = 'flowchart LR\n  a -->|yes| b';
  assert.deepEqual(said(`${link}\n  style a fill:#c00,stroke:Red,color:#fff\n  linkStyle 0 stroke:#00f,color:green`), lost('lines #00f Red, words green #fff, fills #c00'));
  assert.deepEqual(said(`${link}\n  classDef x fill:#fee,stroke:#F00\n  class a x`), lost('lines #F00'));
  assert.deepEqual(said(`${link}; style a fill:#c00`), lost('fills #c00'));
  assert.deepEqual(said('sequenceDiagram\n  rect rgb(200,0,0)\n  A->>B: x\n  end'), lost('fills rgb(200,0,0)'));
  assert.deepEqual(said(link + [...'abcdef'].map((c) => `\n  ${c} --> z\n  style ${c} stroke:#${c}00`).join('')), lost('lines #a00 #b00 #c00 #d00 …'));
  for (const text of [link, `${link}\n  style a fill:#fee`, `${link}\n  style a stroke:#1e1e1e,color:#1e1e1e`, 'flowchart LR\n  a[color: red] --> b[fill: blue]',
    'flowchart LR\n  a["color: #1f2240"] -->|stroke: #1f2240| b["x\n  style b fill:#1f2240\n  box red"]', 'sequenceDiagram\n  A->>B: color: #1f2240', 'stateDiagram-v2\n  s1 : fill: #1f2240',
    'classDiagram\n  class A {\n    color: #1f2240\n  }', 'mindmap\n  root\n    color: #1f2240']) assert.deepEqual(said(text), [], text);
  const settings = ["%%{init: {'theme':'base','themeVariables':{'lineColor':'#00f'}}}%%\n", '---\nconfig:\n  theme: base\n  themeVariables:\n    lineColor: "#00f"\n---\n'].map((head) => head + link);
  const forest = `%%{init: {'theme':'forest'}}%%\n${link}`;
  await loadMermaid([...settings, forest]);
  for (const text of settings) assert.deepEqual(said(text), lost('lines #00f'));
  assert.deepEqual(said(forest), []);
  // The element's colour is the one the text writes: nothing is lost.
  const red = run(run([], [{ op: 'mermaid', key: 'plan', text: link }]).elements, [{ op: 'update', id: 'plan', set: { strokeColor: '#ff0000' } }]).elements;
  assert.deepEqual(run(red, [{ op: 'mermaid', key: 'plan', text: `${link}\n  style a stroke:red` }]).warnings, []);
});

test('its colour: the theme\'s for texts; one that is seen on the paper; what Mermaid says of the text is in the warnings', () => {
  const ink = (over: Partial<OpsContext>) => run([], [{ op: 'mermaid', text: FLOW }], over).elements[0].strokeColor;
  assert.deepEqual([ink({}), ink({ background: '#101010' }), ink({ theme: 'mono' })], ['#1e1e1e', '#ffffff', '#1c212d']);
  const r = run([], [{ op: 'mermaid', text: `%%{init: {"theme":"zzz"}}%%\n${FLOW}` }]);
  assert.match(r.warnings.join(), /^mermaid: .*zzz/);
});

test('describe: its kind and its text', () => {
  const [el] = describeScene(run([], [{ op: 'mermaid', key: 'plan', text: FLOW }]).elements, 0).elements;
  assert.deepEqual([el.type, el.key, el.kind, el.text], ['mermaid', 'plan', 'flowchart', FLOW]);
});

test('a diagram that cannot be drawn is a warning, of the drawing and of what changed; mended, it is gone', () => {
  const [el] = run([], [{ op: 'mermaid', key: 'plan', text: FLOW }]).elements;
  const broken = { ...(el as MermaidElement), code: 'flowchart LR\n  a ->> b' };
  assert.match(sceneNotes([broken], tableMeasure).warnings.join(), /^mermaid not drawn: plan: line 2, column 5: Expected .*\{op:"mermaid", key:"plan", text\}$/);
  assert.deepEqual([undrawnMermaid([broken]).length, undrawnMermaid([el]).length], [1, 0]);
  assert.match(run([broken], [{ op: 'move', ids: ['plan'], dx: 5, dy: 0 }]).warnings.join(), /^mermaid not drawn/);
  assert.deepEqual(run([broken], [{ op: 'mermaid', key: 'plan', text: FLOW }]).warnings, []);
});
