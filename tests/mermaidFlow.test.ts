import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { applyDiff, diffFlow, edgeName, flowLabel, flowOfDrawing, flowOfText, isEmptyDiff, isFlowId, linkToken, nodeToken, renamed, sameFlow, writeFlow } from '../src/core/mermaidFlow.ts';
import type { FlowModel } from '../src/core/mermaidFlow.ts';
import type { DrawElement } from '../src/core/types.ts';

let n = 0;
const ctx = (): OpsContext => ({ measure: (t, size) => t.length * size / 2, now: Date.UTC(2026, 11, 22), style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280) });
function run(elements: readonly DrawElement[], ops: unknown[]): DrawElement[] {
  const r = applyOps(elements, ops, ctx());
  assert.ok(r.ok, r.ok ? '' : `${r.index}: ${r.error}`);
  return r.elements;
}
const text = (t: string): FlowModel => {
  const r = flowOfText(t);
  assert.ok(r.ok, r.ok ? '' : r.error);
  return r.flow;
};

const WEB = `flowchart LR
  user([User]) -->|HTTPS| lb[Load balancer]
  subgraph app [Application]
    lb --> web1[Web 1]
    lb --> web2[Web 2]
  end
  web1 & web2 --> db[(PostgreSQL)]
  web1 -.-> cache[(Redis)]
  web1 --- web2
  lb ==> db
  db <--> cache`;

test('a text\'s contents: boxes with their shapes, lines with their kinds, frames', () => {
  const f = text(WEB);
  assert.equal(f.direction, 'LR');
  assert.deepEqual(f.nodes.map((x) => `${x.key}:${x.shape}:${x.label}`), ['user:pill:User', 'lb:rectangle:Load balancer', 'web1:rectangle:Web 1', 'web2:rectangle:Web 2', 'db:cylinder:PostgreSQL', 'cache:cylinder:Redis']);
  assert.deepEqual(f.groups, [{ key: 'app', label: 'Application', members: ['lb', 'web1', 'web2'] }]);
  const edge = (name: string) => f.edges.find((e) => edgeName(e) === name);
  assert.deepEqual(edge('user>lb'), { from: 'user', to: 'lb', n: 1, label: 'HTTPS', line: false, dashed: false, thick: false, both: false });
  assert.equal(edge('web1>cache')?.dashed, true);
  assert.equal(edge('web1>web2')?.line, true);
  assert.equal(edge('lb>db')?.thick, true);
  assert.equal(edge('db>cache')?.both, true);
  // A round-cornered box is told apart; colours are read.
  const c = text('flowchart TB\n  a(Soft) --> b\n  a --> b\n  style a fill:#ff0000,stroke:#00f');
  assert.deepEqual(c.nodes[0], { key: 'a', label: 'Soft', shape: 'rounded', fill: '#ff0000', stroke: '#0000ff' });
  assert.deepEqual(c.edges.map(edgeName), ['a>b', 'a>b#2']);
});

test('a text that cannot be read says its line', () => {
  const r = flowOfText('flowchart LR\n  a --> b\n  a ->> c');
  assert.ok(!r.ok);
  assert.equal(r.line, 3);
  assert.match(r.error, /^cannot read/);
  const whole = flowOfText('gantt\n title x');
  assert.ok(!whole.ok && whole.line === 0);
});

test('a drawing made from a text holds the same contents', () => {
  const els = run([], [{ op: 'mermaid', text: WEB }]);
  const d = flowOfDrawing(els, { direction: 'LR' });
  assert.ok(sameFlow(d.flow, text(WEB)), JSON.stringify(diffFlow(text(WEB), d.flow)));
  assert.equal(d.unkeyed.size, 0);
  assert.equal(d.ids.get('db'), els.find((e) => e.key === 'db')?.id);
  assert.equal(d.lines.get('web1>cache'), els.find((e) => e.key === 'web1>cache')?.id);
});

test('written as a text and read again, the contents are the same', () => {
  const tricky = `flowchart TB
    a["Say #quot;hi#quot; & #lt;go#gt;"] --> b{{Prep}}
    c[/In/] --> d[/Manual\\]
    e@{ shape: doc, label: "Report" } -.-> f@{ shape: cloud, label: "Net" }
    g((Round)) ==>|"a | b"| h{Why?}
    i["two<br>lines"] --- j(Soft)
    k -- the end --> a
    subgraph outer [Outer frame]
      subgraph inner
        x1
      end
      y1[Y]
    end
    x1 <-.-> y1
    x1 --> outer`;
  for (const src of [WEB, tricky]) {
    const f = text(src), written = writeFlow(f);
    assert.ok(sameFlow(text(written), f), `${written}\n${JSON.stringify(diffFlow(f, text(written)))}`);
    // Writing what was read from the writing changes nothing more.
    assert.equal(writeFlow(text(written)), written);
  }
  assert.equal(text(tricky).nodes.find((x) => x.key === 'a')?.label, 'Say "hi" & <go>');
  assert.equal(text(tricky).nodes.find((x) => x.key === 'i')?.label, 'two\nlines');
});

test('the tokens: a box by its shape, a link by its kind, a text quoted when it must be', () => {
  assert.equal(nodeToken({ key: 'a', label: 'a', shape: 'rectangle' }), 'a');
  assert.equal(nodeToken({ key: 'a', label: 'API', shape: 'rectangle' }), 'a[API]');
  assert.equal(nodeToken({ key: 'a', label: 'a', shape: 'diamond' }), 'a{a}');
  assert.equal(nodeToken({ key: 'db', label: '注文 (2026)', shape: 'cylinder' }), 'db[("注文 (2026)")]');
  assert.equal(nodeToken({ key: 'd', label: 'D', shape: 'document' }), 'd@{ shape: doc, label: "D" }');
  assert.equal(flowLabel('日本語 OK'), '日本語 OK');
  assert.equal(flowLabel('the end'), '"the end"');
  assert.equal(flowLabel('a;b'), '"a;b"');
  assert.equal(linkToken({ label: '', line: false, dashed: false, thick: false, both: false }), '-->');
  assert.equal(linkToken({ label: 'x', line: true, dashed: false, thick: false, both: false }), '---|x|');
  assert.equal(linkToken({ label: '', line: false, dashed: true, thick: false, both: true }), '<-.->');
  assert.equal(linkToken({ label: '', line: true, dashed: false, thick: true, both: false }), '===');
  assert.ok(isFlowId('api-server') && isFlowId('db.orders') && isFlowId('注文') && !isFlowId('a/b') && !isFlowId('end') && !isFlowId('-a') && !isFlowId('a>b'));
});

test('a drawing made by hand: names for what has no key, frames told by what stands in them', () => {
  let els = run([], [
    { op: 'create', ref: 'f', element: { type: 'rectangle', x: 0, y: 0, width: 500, height: 300, labels: { topLeft: 'Zone' } } },
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 40, y: 80, labels: { center: 'Web' } } },
    { op: 'create', ref: 'b', element: { type: 'cylinder', x: 280, y: 80, labels: { center: '注文DB' } } },
    { op: 'create', ref: 'c', element: { type: 'diamond', x: 700, y: 80 } },
    { op: 'create', ref: 'p', element: { type: 'person', x: 700, y: 400, labels: { bottom: 'User' } } },
    { op: 'create', ref: 't', element: { type: 'text', x: 0, y: 500, text: 'a note' } },
    { op: 'connect', ref: 'l1', from: 'a', to: 'b', label: 'reads' },
    { op: 'connect', ref: 'l2', from: 'b', to: 'c', kind: 'line', style: { strokeStyle: 'dashed' } },
    { op: 'connect', ref: 'l3', from: 'c', to: 'f' },
    { op: 'create', ref: 'loose', element: { type: 'arrow', x: 0, y: 600, points: [[0, 0], [50, 0]] } },
  ]);
  // refs became keys: take them off, as a drawing made by hand has none.
  els = els.map((el) => { const { key: _k, ...rest } = el; return rest as DrawElement; });
  const names = new Map<string, string>();
  const d = flowOfDrawing(els, { names });
  assert.deepEqual(d.flow.nodes.map((x) => `${x.key}:${x.shape}:${x.label}`), ['web:rectangle:Web', 'n1:cylinder:注文DB', 'n2:diamond:n2', 'user:rectangle:User']);
  assert.deepEqual(d.flow.groups, [{ key: 'zone', label: 'Zone', members: ['web', 'n1'] }]);
  assert.deepEqual(d.flow.edges.map((e) => `${edgeName(e)}:${e.label}:${e.line}:${e.dashed}`), ['web>n1:reads:false:false', 'n1>n2::true:true', 'n2>zone::false:false']);
  assert.equal(d.flow.direction, 'LR');
  assert.equal(d.unkeyed.size, 8);
  // The names stay from call to call, whatever comes before them.
  const again = flowOfDrawing([els[3], ...els.filter((_, i) => i !== 3)], { names });
  assert.deepEqual(again.flow.nodes.map((x) => x.key).sort(), ['n1', 'n2', 'user', 'web']);
  // For an agent: an element with no key is written by its id.
  const byId = flowOfDrawing(els, { byId: true });
  assert.equal(byId.flow.nodes[0].key, els[1].id);
  assert.ok(flowOfText(writeFlow(byId.flow)).ok);
});

test('what a flowchart text cannot name, and what a kind made, is left out', () => {
  let els = run([], [{ op: 'diagram', nodes: [{ key: 'a/b', label: 'X' }, { key: 'ok', label: 'Y' }], edges: [{ from: 'a/b', to: 'ok' }] }]);
  const d = flowOfDrawing(els);
  assert.deepEqual(d.flow.nodes.map((x) => x.key), ['ok']);
  assert.equal(d.unwritable, 1);
  assert.equal(d.flow.edges.length, 0);
  const r = applyOps(els, [{ op: 'sequence', messages: [{ from: 'user', to: 'api', label: 'hi' }] }], ctx());
  assert.ok(r.ok);
  els = r.elements;
  const made = new Set((r.kinds ?? []).flatMap((k) => k.made));
  assert.deepEqual(flowOfDrawing(els, { made }).flow.nodes.map((x) => x.key), ['ok']);
});

test('the difference of two contents, and laid on the first it gives the second', () => {
  const a = text(WEB);
  const b = text(`flowchart TB
  user([Customer]) -->|HTTPS| lb{Load balancer}
  subgraph app [App]
    lb --> web1[Web 1]
  end
  lb --> web2[Web 2]
  web1 & web2 --> db[(PostgreSQL)]
  web1 -->|cached| cache[(Redis)]
  lb ==> db
  lb ==> db
  db <--> cache
  subgraph data
    db
    cache
    q[Queue]
  end
  web2 --> q`);
  const d = diffFlow(a, b);
  assert.equal(d.direction, 'TB');
  assert.deepEqual(d.addedNodes.map((x) => x.key), ['q']);
  assert.deepEqual(d.changedNodes, [{ key: 'user', label: 'Customer' }, { key: 'lb', shape: 'diamond' }]);
  assert.deepEqual(d.changedEdges.map(edgeName), ['web1>cache']);
  assert.deepEqual(d.removedEdges.map(edgeName), ['web1>web2']);
  assert.deepEqual(d.addedEdges.map(edgeName), ['lb>db#2', 'web2>q']);
  assert.deepEqual(d.addedGroups.map((g) => g.key), ['data']);
  assert.deepEqual(d.changedGroups, [{ key: 'app', label: 'App', members: ['lb', 'web1'] }]);
  assert.ok(sameFlow(applyDiff(a, d), b), JSON.stringify(diffFlow(applyDiff(a, d), b)));
  assert.ok(isEmptyDiff(diffFlow(a, a)));
  // And back.
  assert.ok(sameFlow(applyDiff(b, diffFlow(b, a)), a));
  // Colours count only when asked.
  const plain = text('flowchart TB\n a'), red = text('flowchart TB\n a\n style a fill:#f00');
  assert.ok(isEmptyDiff(diffFlow(plain, red)));
  assert.deepEqual(diffFlow(plain, red, true).changedNodes, [{ key: 'a', fill: '#ff0000' }]);
});

test('a difference laid on contents that lack what it changes passes it over; a frame left empty is a box', () => {
  const a = text('flowchart TB\n subgraph g [G]\n  x\n end\n x --> y');
  const gone = applyDiff(a, { ...diffFlow(a, a), removedNodes: ['x'], changedNodes: [{ key: 'nope', label: 'Z' }] });
  assert.deepEqual(gone.nodes.map((n) => `${n.key}:${n.label}`), ['y:y', 'g:G']);
  assert.deepEqual(gone.groups, []);
  assert.deepEqual(gone.edges, []);
  assert.deepEqual(renamed(a, 'x', 'z').edges.map(edgeName), ['z>y']);
  assert.deepEqual(renamed(a, 'x', 'z').groups[0].members, ['z']);
  assert.equal(renamed(a, 'x', 'z').nodes[0].label, 'z');
});
