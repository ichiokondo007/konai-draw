import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyDiff, diffFlow, emptyDiff, flowOfText, sameFlow } from '../src/core/mermaidFlow.ts';
import type { FlowDiff, FlowEdge, FlowModel } from '../src/core/mermaidFlow.ts';
import { reconcileText } from '../src/core/mermaidPatch.ts';

const flow = (t: string): FlowModel => {
  const r = flowOfText(t);
  assert.ok(r.ok, r.ok ? '' : `${r.error}\n${t}`);
  return r.flow;
};
const edge = (from: string, to: string, more: Partial<FlowEdge> = {}): FlowEdge => ({ from, to, n: 1, label: '', line: false, dashed: false, thick: false, both: false, ...more });
/** The text after a change of its contents; it must say the changed contents and not have been written anew. */
function change(text: string, d: Partial<FlowDiff>): string {
  const target = applyDiff(flow(text), { ...emptyDiff(), ...d });
  const r = reconcileText(text, target);
  assert.ok(sameFlow(flow(r.text), target), `${r.text}\n${JSON.stringify(diffFlow(flow(r.text), target))}`);
  assert.equal(r.rewritten, false, r.text);
  return r.text;
}

const TEXT = `%% the shop, as of today
flowchart LR
  %% the front
  user([User]) -->|HTTPS| web[Web]

  web --> api[API] --> db[(Orders)]
  api -.-> cache[(Cache)]
  classDef hot fill:#f96
  class api,db hot
  style web fill:#eef
`;

test('nothing to change: the text is as it was, letter for letter', () => {
  assert.deepEqual(reconcileText(TEXT, flow(TEXT)), { text: TEXT, rewritten: false });
});

test('a box\'s text and shape: only its place in its line changes', () => {
  assert.equal(change(TEXT, { changedNodes: [{ key: 'api', label: 'Order API' }] }), TEXT.replace('api[API]', 'api[Order API]'));
  assert.equal(change(TEXT, { changedNodes: [{ key: 'db', shape: 'diamond' }] }), TEXT.replace('db[(Orders)]', 'db{Orders}'));
  assert.equal(change(TEXT, { changedNodes: [{ key: 'user', label: '利用者 (外)' }] }), TEXT.replace('user([User])', 'user(["利用者 (外)"])'));
  // A box named only bare gets its text where it is first named; its class stays.
  const t = 'flowchart TB\n  a:::big --> b\n  b --> c\n';
  assert.equal(change(t, { changedNodes: [{ key: 'a', label: 'Start' }] }), 'flowchart TB\n  a[Start]:::big --> b\n  b --> c\n');
  assert.equal(change(t, { changedNodes: [{ key: 'b', label: 'Mid' }] }), 'flowchart TB\n  a:::big --> b[Mid]\n  b --> c\n');
  // The text said last is the one changed.
  assert.equal(change('graph TD\n a[One]\n a[Two] --> b\n', { changedNodes: [{ key: 'a', label: 'Three' }] }), 'graph TD\n a[One]\n a[Three] --> b\n');
  // A round-cornered box stays one when its text changes.
  assert.equal(change('graph TD\n a(Soft)\n', { changedNodes: [{ key: 'a', label: 'Softer' }] }), 'graph TD\n a(Softer)\n');
});

test('a new box and a new line go to the end; a new end is written with its text', () => {
  const added = change(TEXT, { addedNodes: [{ key: 'q', label: 'Queue', shape: 'rectangle' }, { key: 'w', label: 'w', shape: 'rectangle' }], addedEdges: [edge('api', 'q', { label: 'jobs' }), edge('q', 'w', { dashed: true })] });
  assert.equal(added, `${TEXT.trimEnd()}\n  q[Queue]\n  w\n  api -->|jobs| q\n  q -.-> w\n`);
  const withNew = change(TEXT, { addedNodes: [{ key: 'm', label: 'Mail', shape: 'cloud' }], addedEdges: [edge('api', 'm', { line: true })] });
  assert.ok(withNew.endsWith('  m@{ shape: cloud, label: "Mail" }\n  api --- m\n'), withNew);
  // A text closed by a code fence: before the fence.
  const fenced = '```mermaid\nflowchart TB\n  a --> b\n```\n';
  assert.equal(change(fenced, { addedNodes: [{ key: 'c', label: 'c', shape: 'rectangle' }] }), '```mermaid\nflowchart TB\n  a --> b\n  c\n```\n');
});

test('a line taken away: its statement alone changes, a chain falls into its parts', () => {
  assert.equal(change(TEXT, { removedEdges: [edge('api', 'cache')] }), TEXT.replace('  api -.-> cache[(Cache)]\n', '  cache[(Cache)]\n'));
  assert.equal(change(TEXT, { removedEdges: [edge('api', 'db')] }), TEXT.replace('  web --> api[API] --> db[(Orders)]', '  web --> api[API]\n  db[(Orders)]'));
  assert.equal(change(TEXT, { removedEdges: [edge('web', 'api')] }), TEXT.replace('  web --> api[API] --> db[(Orders)]', '  api[API] --> db[(Orders)]'));
  // Several boxes on a side: the other lines of the link are written one by one.
  const amp = 'flowchart TB\n  a & b --> c & d\n';
  assert.equal(change(amp, { removedEdges: [edge('a', 'c')] }), 'flowchart TB\n  a --> d\n  b --> c\n  b --> d\n');
  // The second of two lines between the same boxes.
  const twice = 'flowchart TB\n  a --> b\n  a -->|again| b\n';
  assert.equal(change(twice, { removedEdges: [edge('a', 'b', { n: 2 })] }), 'flowchart TB\n  a --> b\n');
  assert.equal(change(twice, { removedEdges: [edge('a', 'b', { n: 2 }), edge('a', 'b')], addedEdges: [edge('a', 'b', { label: 'again' })] }), 'flowchart TB\n  a -->|again| b\n');
  // A box that stands nowhere else stays, by its name.
  assert.equal(change('flowchart TB\n  a --> b\n', { removedEdges: [edge('a', 'b')] }), 'flowchart TB\n  a\n  b\n');
});

test('a line changed: its link is written anew where it stands', () => {
  assert.equal(change(TEXT, { changedEdges: [edge('user', 'web', { label: 'TLS' })] }), TEXT.replace('-->|HTTPS|', '-->|TLS|'));
  assert.equal(change(TEXT, { changedEdges: [edge('api', 'db', { dashed: true })] }), TEXT.replace('api[API] --> db', 'api[API] -.-> db'));
  assert.equal(change(TEXT, { changedEdges: [edge('api', 'cache', { both: true, label: 'sync' })] }), TEXT.replace('api -.-> cache', 'api <-->|sync| cache'));
  assert.equal(change('flowchart TB\n  a & b --> c\n', { changedEdges: [edge('b', 'c', { thick: true })] }), 'flowchart TB\n  a --> c\n  b ==> c\n');
  assert.equal(change('graph LR\n  a -- yes --> b\n', { changedEdges: [edge('a', 'b', { label: 'no' })] }), 'graph LR\n  a -->|no| b\n');
});

test('a box taken away: out of every line that names it, and out of the lines about looks', () => {
  const got = change(TEXT, { removedNodes: ['api'] });
  assert.equal(got, TEXT.replace('  web --> api[API] --> db[(Orders)]\n', '  db[(Orders)]\n').replace('  api -.-> cache[(Cache)]\n', '  cache[(Cache)]\n').replace('class api,db hot', 'class db hot'));
  assert.equal(change(TEXT, { removedNodes: ['web'] }), TEXT.replace('user([User]) -->|HTTPS| web[Web]', 'user([User])').replace('  web --> api[API] --> db[(Orders)]', '  api[API] --> db[(Orders)]').replace('  style web fill:#eef\n', ''));
  // In the middle of a chain: the chain is cut there.
  assert.equal(change('flowchart TB\n  a --> b --> c --> d\n', { removedNodes: ['b'] }), 'flowchart TB\n  a\n  c --> d\n');
  assert.equal(change('flowchart TB\n  a & b --> c\n  click b "x"\n', { removedNodes: ['b'] }), 'flowchart TB\n  a --> c\n');
});

test('statements parted by ; : the line is written one statement a line only when one of them changes', () => {
  const one = 'graph TD; A-->B; B-->C\n';
  assert.equal(change(one, { changedNodes: [{ key: 'B', label: 'Bee' }] }), 'graph TD\nA-->B[Bee]\nB-->C\n'.replace('A-->B[Bee]', 'A --> B[Bee]'));
  assert.equal(reconcileText(one, flow(one)).text, one);
});

const FRAMES = `flowchart TB
  u[User]
  subgraph app [Application]
    web[Web] --> api[API]
    %% the worker
    w[Worker]
  end
  subgraph data
    db[(DB)]
  end
  u --> web
  api --> db
`;

test('frames: a title, a new box inside, a frame taken away (what was in it stays)', () => {
  assert.equal(change(FRAMES, { changedGroups: [{ key: 'app', label: 'The app' }] }), FRAMES.replace('subgraph app [Application]', 'subgraph app [The app]'));
  assert.equal(change(FRAMES, { changedGroups: [{ key: 'data', label: 'Data stores' }] }), FRAMES.replace('subgraph data\n', 'subgraph data [Data stores]\n'));
  const inside = change(FRAMES, { addedNodes: [{ key: 'q', label: 'Queue', shape: 'rectangle' }], changedGroups: [{ key: 'app', members: ['web', 'api', 'w', 'q'] }] });
  assert.equal(inside, FRAMES.replace('    w[Worker]\n  end', '    w[Worker]\n    q[Queue]\n  end'));
  const open = change(FRAMES, { removedGroups: ['data'] });
  assert.equal(open, FRAMES.replace('  subgraph data\n    db[(DB)]\n  end\n', '    db[(DB)]\n'));
});

test('frames: a box moved in, out, and from one to another', () => {
  const into = change(FRAMES, { changedGroups: [{ key: 'data', members: ['db', 'u'] }] });
  assert.equal(into, FRAMES.replace('    db[(DB)]\n  end', '    db[(DB)]\n    u\n  end'));
  const out = change(FRAMES, { changedGroups: [{ key: 'app', members: ['web', 'api'] }] });
  assert.equal(out, FRAMES.replace('    w[Worker]\n', '').replace('  api --> db\n', '  api --> db\n  w[Worker]\n'));
  const across = change(FRAMES, { changedGroups: [{ key: 'app', members: ['web', 'api'] }, { key: 'data', members: ['db', 'w'] }] });
  assert.equal(across, FRAMES.replace('    w[Worker]\n', '').replace('    db[(DB)]\n  end', '    db[(DB)]\n    w[Worker]\n  end'));
  // A box named in a line with a link: the line goes out, the other box keeps its place by a line of its own.
  const linked = change(FRAMES, { changedGroups: [{ key: 'app', members: ['api', 'w'] }] });
  assert.equal(linked, FRAMES.replace('    web[Web] --> api[API]\n', '').replace('    w[Worker]\n  end', '    w[Worker]\n    api\n  end').replace('  api --> db\n', '  api --> db\n  web[Web] --> api[API]\n'));
});

test('frames: a new frame round boxes, a frame in a frame, a frame emptied is a box', () => {
  const made = change(FRAMES, { addedGroups: [{ key: 'edge', label: 'Edge', members: ['u'] }] });
  assert.equal(made, `${FRAMES}  subgraph edge [Edge]\n    u\n  end\n`.replace('\n\n', '\n'));
  const nested = change(FRAMES, { addedGroups: [{ key: 'all', label: 'all', members: ['app', 'data'] }] });
  assert.ok(nested.includes('  subgraph all\n  subgraph app [Application]') && nested.trimEnd().endsWith('  end\n  end'), nested);
  const emptied = applyDiff(flow(FRAMES), { ...emptyDiff(), changedGroups: [{ key: 'data', members: [] }] });
  assert.deepEqual(emptied.nodes.at(-1), { key: 'data', label: 'data', shape: 'rectangle' });
  const r = reconcileText(FRAMES, emptied);
  assert.ok(!r.rewritten && sameFlow(flow(r.text), emptied), `${r.text}${JSON.stringify(diffFlow(flow(r.text), emptied))}`);
  assert.equal(r.text, FRAMES.replace('  subgraph data\n    db[(DB)]\n  end\n', '    db[(DB)]\n').replace('  api --> db\n', '  api --> db\n  data\n'));
});

test('the direction: the first line alone', () => {
  assert.equal(change(TEXT, { direction: 'TB' }), TEXT.replace('flowchart LR', 'flowchart TB'));
  assert.equal(change('graph\n a --> b\n', { direction: 'RL' }), 'graph RL\n a --> b\n');
});

test('a text that cannot be brought to the contents line by line is written anew', () => {
  // A subgraph named by its title alone cannot be given another name's box inside it by a move of a frame that is not there.
  const target = flow('flowchart TB\n  subgraph g\n    subgraph h\n      a\n    end\n  end\n');
  const r = reconcileText('this is no flowchart', target);
  assert.equal(r.rewritten, true);
  assert.ok(sameFlow(flow(r.text), target));
});
