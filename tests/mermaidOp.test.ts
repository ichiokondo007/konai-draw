import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { parseMermaid } from '../src/core/mermaid.ts';
import { outerBounds } from '../src/core/rotate.ts';
import type { DrawElement, FlowDirection } from '../src/core/types.ts';

// One run of ids for the whole file; `fresh` starts it again (two lists that must come out the same, id for id).
let n = 0;
function ctx(direction: FlowDirection | null = null, fresh = false): OpsContext {
  if (fresh) n = 0;
  return { measure: (t, size) => t.length * size / 2, now: Date.UTC(2026, 11, 16), style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280), direction };
}
type Done = Extract<ReturnType<typeof applyOps>, { ok: true }>;
function run(elements: readonly DrawElement[], ops: unknown[], c: OpsContext = ctx()): Done {
  const r = applyOps(elements, ops, c);
  assert.ok(r.ok, r.ok ? '' : `${r.index}: ${r.error}`);
  return r;
}
const by = (els: readonly DrawElement[], key: string): DrawElement => {
  const el = els.find((e) => e.key === key);
  assert.ok(el, `no ${key}`);
  return el;
};

const WEB = `flowchart LR
    user([User]) -->|HTTPS| lb[Load balancer]
    subgraph app [Application]
        lb --> web1[Web 1]
        lb --> web2[Web 2]
    end
    web1 & web2 --> db[(PostgreSQL)]
    web1 -.-> cache[(Redis)]`;
const APPROVAL = `graph TD
    A([Start]) --> B[/Enter order/]
    B --> C{Amount > 1000?}
    C -- Yes --> D[Manager approves]
    C -- No --> E[Auto approve]
    D --> F{Approved?}
    F -->|No| G[Reject]
    F -->|Yes| E
    E --> H[(Save)]
    H --> I([End])
    G --> I`;
const CI = `flowchart LR
    push[Push] --> build
    subgraph ci [CI]
        build[Build] --> test[Test] --> scan{Scan ok?}
    end
    scan -->|yes| deploy[Deploy]
    scan -->|no| fail[Notify team]
    deploy --> prod((Prod))
    classDef bad fill:#fdd,stroke:#c00
    class fail bad`;

test('a flowchart text makes the drawing the same diagram written out makes, element for element', () => {
  const read = parseMermaid(WEB);
  assert.ok(read.ok);
  const fromText = run([], [{ op: 'mermaid', text: WEB }], ctx(null, true));
  const written = run([], [{ op: 'diagram', ...read.diagram }], ctx(null, true));
  assert.deepEqual(fromText.elements, written.elements);
  assert.equal(fromText.direction, 'LR');
  // Every Mermaid id is a key, and comes back among the names with its element's id.
  for (const key of ['user', 'lb', 'web1', 'web2', 'db', 'cache', 'app', 'user>lb', 'web1>cache']) assert.equal(fromText.refs[key], by(fromText.elements, key).id, key);
  const db = by(fromText.elements, 'db');
  assert.equal(db.type === 'rectangle' && db.shape, 'cylinder');
});

test('the three flowcharts LLMs write come out with no warnings', () => {
  for (const [name, text] of [['web', WEB], ['approval', APPROVAL], ['ci', CI]] as const) {
    assert.deepEqual(run([], [{ op: 'mermaid', text }]).warnings, [], name);
  }
});

test('what is left out is said first among the warnings', () => {
  const r = run([], [{ op: 'mermaid', text: 'flowchart TB\n  a[[Sub]] --> b\n  click a href "https://example.com"' }]);
  assert.deepEqual(r.warnings, ['mermaid: line 2: the subroutine shape is drawn as a rectangle', 'mermaid: line 3: click is left out']);
});

test('the text given again, changed: only what changed changes, ids stay, nothing is deleted', () => {
  const first = run([], [{ op: 'mermaid', text: CI }]);
  // The same text again is nothing at all: every element is the object it was.
  const again = run(first.elements, [{ op: 'mermaid', text: CI }], ctx(first.direction ?? null));
  assert.ok(again.elements.length === first.elements.length && again.elements.every((el, i) => el === first.elements[i]));
  // A label changed, a box added, a box and its line no longer written.
  const edited = CI.replace('deploy[Deploy]', 'deploy[Deploy to staging]').replace('    deploy --> prod((Prod))\n', '    deploy --> smoke[Smoke test] --> prod((Prod))\n').replace('    scan -->|no| fail[Notify team]\n', '');
  const second = run(first.elements, [{ op: 'mermaid', text: edited }], ctx(first.direction ?? null));
  for (const key of ['push', 'build', 'test', 'scan', 'deploy', 'prod', 'ci', 'push>build', 'scan>deploy']) assert.equal(by(second.elements, key).id, by(first.elements, key).id, key);
  const deploy = by(second.elements, 'deploy');
  assert.equal(deploy.type === 'rectangle' && deploy.labels?.center, 'Deploy to staging');
  assert.ok(by(second.elements, 'smoke') && by(second.elements, 'deploy>smoke') && by(second.elements, 'smoke>prod'));
  // What the new text does not say stays: the box, its line, its colour, and the old line from deploy to prod.
  assert.equal(by(second.elements, 'fail').id, by(first.elements, 'fail').id);
  assert.equal(by(second.elements, 'fail').backgroundColor, '#ffdddd');
  assert.ok(by(second.elements, 'scan>fail') && by(second.elements, 'deploy>prod'));
  assert.deepEqual(second.warnings.filter((w) => w.startsWith('mermaid:')), []);
  // Deleting is delete, by key.
  const cleaned = run(second.elements, [{ op: 'delete', ids: ['fail', 'scan>fail', 'deploy>prod'] }]);
  assert.ok(!cleaned.elements.some((el) => el.key === 'fail' || el.key === 'deploy>prod' || el.key === 'scan>fail'));
});

test('layout, nodesep, ranksep, x and y go to the diagram; layout says the direction over the text', () => {
  const lr = run([], [{ op: 'mermaid', text: 'flowchart LR\n  a --> b' }]);
  assert.ok(outerBounds(by(lr.elements, 'a')).x < outerBounds(by(lr.elements, 'b')).x);
  const tb = run([], [{ op: 'mermaid', text: 'flowchart LR\n  a --> b', layout: 'TB', x: 500, y: 300, ranksep: 200 }]);
  const a = outerBounds(by(tb.elements, 'a')), b = outerBounds(by(tb.elements, 'b'));
  assert.equal(tb.direction, 'TB');
  assert.deepEqual([a.x, a.y], [500, 300]);
  assert.equal(b.y - (a.y + a.height), 200);
  // keep: what is there does not move.
  const kept = run(lr.elements, [{ op: 'mermaid', text: 'flowchart TB\n  a --> b --> c', layout: 'keep' }], ctx('LR'));
  assert.equal(by(kept.elements, 'a'), by(lr.elements, 'a'));
  assert.equal(by(kept.elements, 'b'), by(lr.elements, 'b'));
});

test('a flowchart away from 0, 0 stays where it is when the text is given again with a box more, without x and y', () => {
  const corner = (els: readonly DrawElement[]): [number, number] => {
    const boxes = els.filter((el) => el.key !== undefined && el.type !== 'arrow' && el.type !== 'line').map((el) => outerBounds(el));
    return [Math.min(...boxes.map((b) => b.x)), Math.min(...boxes.map((b) => b.y))];
  };
  const first = run([], [{ op: 'mermaid', text: CI, x: 800, y: 500 }]);
  assert.deepEqual(corner(first.elements), [800, 500]);
  const edited = CI.replace('    deploy --> prod((Prod))\n', '    deploy --> smoke[Smoke test] --> prod((Prod))\n    build --> lint[Lint]\n');
  const second = run(first.elements, [{ op: 'mermaid', text: edited }], ctx(first.direction ?? null));
  assert.ok(by(second.elements, 'smoke') && by(second.elements, 'lint'));
  assert.deepEqual(corner(second.elements), [800, 500]);
  // keep: nothing that was there moves, and the new box is put by the box it is joined to.
  const kept = run(first.elements, [{ op: 'mermaid', text: edited, layout: 'keep' }], ctx(first.direction ?? null));
  for (const key of ['push', 'build', 'test', 'scan', 'deploy', 'fail', 'prod']) assert.equal(by(kept.elements, key), by(first.elements, key), key);
  const smoke = outerBounds(by(kept.elements, 'smoke')), deploy = outerBounds(by(kept.elements, 'deploy'));
  assert.ok(smoke.x >= 800 && smoke.y > deploy.y && Math.abs(smoke.x - deploy.x) < 400, JSON.stringify([deploy, smoke]));
});

test('among other operations: later ones name what the text made by its ids', () => {
  const r = run([], [
    { op: 'mermaid', text: 'flowchart LR\n  api[API] --> db[(orders)]' },
    { op: 'update', id: 'api', set: { backgroundColor: 'yellow.2' } },
    { op: 'create', ref: 'note', element: { type: 'note', x: 0, y: 300, text: 'slow', key: 'memo' } },
    { op: 'connect', from: 'memo', to: 'db', key: 'why' },
  ]);
  assert.notEqual(by(r.elements, 'api').backgroundColor, 'transparent');
  assert.ok(by(r.elements, 'why'));
});

test('a subgraph linked to, one inside another, and an empty one', () => {
  const r = run([], [{ op: 'mermaid', text: 'flowchart TB\n  subgraph outer [Outer]\n    subgraph inner [Inner]\n      a\n    end\n    b\n  end\n  subgraph none [Nothing]\n  end\n  c --> outer\n  c --> none' }]);
  const outer = outerBounds(by(r.elements, 'outer')), inner = outerBounds(by(r.elements, 'inner')), a = outerBounds(by(r.elements, 'a'));
  assert.ok(outer.x <= inner.x && inner.x <= a.x && outer.y <= inner.y && inner.y <= a.y);
  assert.ok(by(r.elements, 'c>outer') && by(r.elements, 'c>none'));
  const none = by(r.elements, 'none');
  assert.equal(none.type === 'rectangle' && none.labels?.center, 'Nothing');
  assert.deepEqual(r.warnings, []);
});

test('refused whole, with why: nothing is made', () => {
  const refused = (op: Record<string, unknown>): string => {
    const r = applyOps([], [{ op: 'create', element: { type: 'text', x: 0, y: 0, text: 'before' } }, { op: 'mermaid', ...op }], ctx());
    assert.ok(!r.ok, 'refused');
    assert.equal(!r.ok && r.index, 1);
    return r.ok ? '' : r.error;
  };
  assert.equal(refused({ text: 'classDiagram\n  A <|-- B' }), 'mermaid: only flowchart / graph, sequenceDiagram, erDiagram and mindmap are read (this is a classDiagram)');
  assert.match(refused({ text: 'flowchart LR\n  a --> b\n  a ->> c' }), /^mermaid: line 3: cannot read/);
  assert.match(refused({}), /^mermaid: text must be/);
  assert.match(refused({ text: 5 }), /^mermaid: text must be/);
  assert.match(refused({ text: 'flowchart LR\n a', nodes: [] }), /^mermaid: nodes: not a field of mermaid/);
  assert.match(refused({ text: 'flowchart LR\n a', layout: 'XX' }), /^mermaid: layout must be/);
  assert.match(refused({ text: `flowchart LR\n  a[${'x'.repeat(20000)}]` }), /^mermaid: the text is at most 20000 characters/);
  // An id that is the key of a table in the drawing is refused as the diagram refuses it, said as mermaid's.
  const tabled = run([], [{ op: 'create', element: { type: 'table', x: 0, y: 0, rows: [['a']], key: 't' } }]);
  const clash = applyOps(tabled.elements, [{ op: 'mermaid', text: 'flowchart LR\n  t[Table] --> c' }], ctx());
  assert.ok(!clash.ok && /^mermaid: nodes\[0\]: t is a table/.test(clash.error), JSON.stringify(clash.ok ? clash.warnings : clash.error));
});

test('a text taken out of a drawing and given again names what is there: an id becomes a key, a line already there is that line', () => {
  let els = run([], [
    { op: 'create', ref: 'r1', element: { type: 'rectangle', x: 0, y: 0, labels: { center: 'Web' } } },
    { op: 'create', ref: 'r2', element: { type: 'rectangle', x: 300, y: 0, labels: { center: 'API' } } },
    { op: 'connect', ref: 'r3', from: 'r1', to: 'r2' },
    { op: 'connect', key: 'sync', from: 'r2', to: 'r1', label: 'back' },
  ]).elements.map((el) => (el.key === 'sync' ? el : (() => { const { key: _k, ...rest } = el; return rest as DrawElement; })()));
  const [web, api, line] = els;
  const text = `flowchart LR\n  ${web.id}[Web]\n  ${api.id}[Gateway]\n  ${web.id} -->|calls| ${api.id}\n  ${api.id} -->|back| ${web.id}\n  ${api.id} --> db[(DB)]`;
  els = run(els, [{ op: 'mermaid', text, layout: 'keep' }]).elements;
  assert.equal(els.length, 6, 'only the new box and its line are made');
  const at = (id: string) => els.find((e) => e.id === id);
  assert.equal(at(web.id)?.key, web.id);
  assert.equal(at(api.id)?.key, api.id);
  const gateway = at(api.id);
  assert.equal(gateway && 'labels' in gateway && gateway.labels?.center, 'Gateway');
  const first = at(line.id);
  assert.ok(first && first.type === 'arrow' && first.label === 'calls' && first.key === `${web.id}>${api.id}`);
  assert.equal(by(els, 'sync').type, 'arrow');
  // Given again, nothing more is made.
  assert.equal(run(els, [{ op: 'mermaid', text, layout: 'keep' }]).elements.length, 6);
  // A second link between the same two is a second line.
  assert.equal(run(els, [{ op: 'mermaid', text: `${text}\n  ${web.id} --> ${api.id}`, layout: 'keep' }]).elements.length, 7);
});
