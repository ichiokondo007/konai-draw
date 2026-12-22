import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { flowOfDrawing, flowOfText, sameFlow } from '../src/core/mermaidFlow.ts';
import { startFlow, syncFlow, writeBack } from '../src/core/mermaidSync.ts';
import type { SyncBase, SyncOutcome } from '../src/core/mermaidSync.ts';
import type { DrawElement, FlowDirection } from '../src/core/types.ts';

let n = 0;
/** A drawing with a pane beside it: the text, the base, and the two ways a person changes things. */
class Bench {
  els: DrawElement[] = [];
  text = '';
  base: SyncBase;
  direction: FlowDirection | null = null;
  names = new Map<string, string>();
  steps = 0;
  last: Extract<SyncOutcome, { ok: true }> | null = null;
  constructor(els: DrawElement[] = []) {
    this.els = els;
    const start = startFlow(this.read());
    this.text = start.text;
    this.base = start.base;
  }
  ctx(): OpsContext {
    return { measure: (t, size) => t.length * size / 2, now: Date.UTC(2026, 11, 22), style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280), direction: this.direction };
  }
  read() { return flowOfDrawing(this.els, { names: this.names, direction: this.direction }); }
  /** The person changes the drawing by hand. */
  draw(ops: unknown[]): void {
    const r = applyOps(this.els, ops, this.ctx());
    assert.ok(r.ok, r.ok ? '' : r.error);
    this.els = r.elements;
  }
  sync(relayout = false, arrange = false): SyncOutcome {
    const r = syncFlow(this.base, this.text, () => this.read(), (ops) => {
      const done = applyOps(this.els, ops, this.ctx());
      if (!done.ok) return done.error;
      this.els = done.elements;
      if (done.direction) this.direction = done.direction;
      this.steps++;
      return null;
    }, { relayout, arrange });
    if (r.ok) { this.text = r.text; this.base = r.base; this.last = r; }
    return r;
  }
  /** The person writes the text; it is taken into the drawing. */
  write(text: string, arrange = false): Extract<SyncOutcome, { ok: true }> {
    this.text = text;
    const r = this.sync(false, arrange);
    assert.ok(r.ok, r.ok ? '' : r.error);
    return r;
  }
  settle(): Extract<SyncOutcome, { ok: true }> {
    const r = this.sync();
    assert.ok(r.ok, r.ok ? '' : r.error);
    return r;
  }
  el(key: string): DrawElement {
    const el = this.els.find((e) => e.key === key);
    assert.ok(el, `no ${key} among ${this.els.map((e) => e.key).join()}`);
    return el;
  }
  keys(): string[] { return this.els.map((e) => e.key ?? '?').sort(); }
  /** The two say the same, and another step changes nothing. */
  alike(): void {
    const steps = this.steps, text = this.text;
    const r = this.settle();
    assert.equal(this.steps, steps, 'nothing more goes to the drawing');
    assert.equal(r.text, text, 'nothing more goes into the text');
    const t = flowOfText(this.text);
    assert.ok(t.ok);
    const d = this.read().flow;
    const named = new Set([...t.flow.nodes.map((x) => x.key), ...t.flow.groups.map((g) => g.key)]);
    assert.deepEqual(d.nodes.filter((x) => named.has(x.key)).map((x) => `${x.key}:${x.label}`).sort(), t.flow.nodes.map((x) => `${x.key}:${x.label}`).sort());
  }
}
const label = (el: DrawElement): string | undefined => ('labels' in el ? el.labels?.center : undefined);

test('written from nothing: the text becomes the drawing, step by step', () => {
  const b = new Bench();
  assert.equal(b.text, '');
  let r = b.write('flowchart LR\n  web[Web] --> api[API]');
  assert.deepEqual([r.added, r.changed, r.applied, r.wrote], [3, 0, true, false]);
  assert.deepEqual(b.keys(), ['api', 'web', 'web>api']);
  assert.ok(b.el('web').x < b.el('api').x, 'laid out left to right');
  b.alike();
  r = b.write('flowchart LR\n  web[Web] --> api[Order API]\n  api --> db[(Orders)]');
  assert.deepEqual([r.added, r.changed], [2, 1]);
  assert.equal(label(b.el('api')), 'Order API');
  const db = b.el('db');
  assert.equal(db.type === 'rectangle' && db.shape, 'cylinder');
  assert.equal(b.steps, 2);
  b.alike();
});

test('a text that cannot be read changes nothing and says its line', () => {
  const b = new Bench();
  b.write('flowchart LR\n  a --> b');
  b.text = 'flowchart LR\n  a --> b\n  b ->';
  const r = b.sync();
  assert.ok(!r.ok && r.why === 'unreadable' && r.line === 3);
  assert.equal(b.steps, 1);
  // Readable again: taken.
  b.write('flowchart LR\n  a --> b\n  b --> c');
  assert.deepEqual(b.keys(), ['a', 'a>b', 'b', 'b>c', 'c']);
});

test('what the text no longer names stays in the drawing and is listed; written again, it is the same element', () => {
  const b = new Bench();
  b.write('flowchart TB\n  a --> b\n  b --> c');
  const c = b.el('c').id;
  const r = b.write('flowchart TB\n  a --> b');
  assert.deepEqual(b.keys(), ['a', 'a>b', 'b', 'b>c', 'c']);
  assert.deepEqual(r.leftovers.map((l) => `${l.kind}:${l.name}`), ['node:c']);
  assert.equal(r.applied, false);
  // The line b>c is listed once both its ends are named again.
  const back = b.write('flowchart TB\n  a --> b\n  c');
  assert.equal(b.el('c').id, c);
  assert.deepEqual(back.leftovers.map((l) => `${l.kind}:${l.name}`), ['edge:b>c']);
  assert.deepEqual([back.added, back.changed, back.applied], [0, 0, false]);
  // Written back from the list.
  b.text = writeBack(b.text, b.read(), back.leftovers[0]);
  assert.equal(b.text, 'flowchart TB\n  a --> b\n  c\n  b --> c');
  assert.deepEqual(b.settle().leftovers, []);
  assert.equal(b.keys().length, 5);
  b.alike();
});

test('looks given by hand stay: a colour is laid on only when the text changes it', () => {
  const b = new Bench();
  b.write('flowchart TB\n  a[A] --> b[B]\n  style a fill:#ff0000');
  assert.equal(b.el('a').backgroundColor, '#ff0000');
  b.draw([{ op: 'update', id: 'a', set: { backgroundColor: '#00ff00' } }, { op: 'move', ids: ['b'], dx: 300, dy: 40 }]);
  const at = [b.el('b').x, b.el('b').y];
  b.write('flowchart TB\n  a[A] --> b[Bee]\n  style a fill:#ff0000\n  b --> c');
  assert.equal(b.el('a').backgroundColor, '#00ff00', 'the colour by hand stays');
  assert.deepEqual([b.el('b').x, b.el('b').y], at, 'the place by hand stays');
  assert.equal(label(b.el('b')), 'Bee');
  b.write('flowchart TB\n  a[A] --> b[Bee]\n  style a fill:#0000ff\n  b --> c');
  assert.equal(b.el('a').backgroundColor, '#0000ff', 'a colour the text changes is laid on');
});

test('the drawing changed by hand: the text follows, only where it must', () => {
  const b = new Bench();
  const TEXT = '%% mine\nflowchart LR\n  web[Web] --> api[API]\n  %% stores\n  api --> db[(DB)]\n';
  b.write(TEXT);
  // A box's words.
  b.draw([{ op: 'label', id: 'api', slot: 'center', text: 'Gateway' }]);
  let r = b.settle();
  assert.equal(r.text, TEXT.replace('api[API]', 'api[Gateway]'));
  assert.deepEqual([r.applied, r.wrote], [false, true]);
  // A new box and a line to it, drawn by hand (no key).
  b.draw([{ op: 'create', element: { type: 'ellipse', x: 900, y: 0, labels: { center: 'Mail' } } }]);
  const mail = b.els.at(-1);
  assert.ok(mail && mail.key === undefined);
  b.draw([{ op: 'connect', from: 'api', to: mail.id, label: 'sends' }]);
  r = b.settle();
  assert.equal(r.text, `${TEXT.replace('api[API]', 'api[Gateway]')}  mail((Mail))\n  api -->|sends| mail\n`);
  assert.equal(r.applied, false, 'the drawing is not touched by the text following it');
  assert.equal(b.els.at(-1)?.key, undefined);
  // A line deleted, a box deleted.
  b.draw([{ op: 'delete', ids: ['web>api'] }]);
  assert.equal(b.settle().text, `%% mine\nflowchart LR\n  web[Web]\n  api[Gateway]\n  %% stores\n  api --> db[(DB)]\n  mail((Mail))\n  api -->|sends| mail\n`);
  b.draw([{ op: 'delete', ids: ['db'] }]);
  assert.equal(b.settle().text, `%% mine\nflowchart LR\n  web[Web]\n  api[Gateway]\n  %% stores\n  mail((Mail))\n  api -->|sends| mail\n`);
  // A line's kind and words.
  b.draw([{ op: 'update', id: b.els.find((e) => e.type === 'arrow' && e.key === undefined)?.id, set: { strokeStyle: 'dashed', label: 'mails' } }]);
  { const got = b.settle().text; assert.ok(got.includes('api -.->|mails| mail'), got); }
  b.alike();
});

test('the first change from the pane gives what was drawn by hand its names as keys, in the same step', () => {
  const b0 = new Bench();
  b0.draw([
    { op: 'create', ref: 'r1', element: { type: 'rectangle', x: 0, y: 0, labels: { center: 'Web' } } },
    { op: 'create', ref: 'r2', element: { type: 'rectangle', x: 300, y: 0, labels: { center: '注文' } } },
    { op: 'connect', ref: 'r3', from: 'r1', to: 'r2' },
  ]);
  const b = new Bench(b0.els.map((el) => { const { key: _k, ...rest } = el; return rest as DrawElement; }));
  assert.equal(b.text, 'flowchart LR\n  web[Web]\n  n1[注文]\n  web --> n1\n');
  assert.deepEqual(b.keys(), ['?', '?', '?']);
  b.alike();
  assert.deepEqual(b.keys(), ['?', '?', '?'], 'opening the pane changes nothing');
  const r = b.write('flowchart LR\n  web[Web]\n  n1[注文一覧]\n  web --> n1\n');
  assert.deepEqual(b.keys(), ['n1', 'web', 'web>n1']);
  assert.equal(label(b.el('n1')), '注文一覧');
  assert.deepEqual([r.added, r.changed, b.steps], [0, 1, 1]);
  assert.equal(b.els.length, 3, 'no second line is made');
  b.alike();
});

test('a name typed again is the same element under a new key', () => {
  const b = new Bench();
  b.write('flowchart LR\n  web --> d');
  const id = b.el('d').id;
  b.draw([{ op: 'update', id: 'd', set: { backgroundColor: '#ffee00' } }]);
  const r = b.write('flowchart LR\n  web --> db');
  assert.equal(b.el('db').id, id);
  assert.equal(b.el('db').backgroundColor, '#ffee00');
  assert.equal(label(b.el('db')), 'db', 'its words were its name: they follow');
  assert.equal(b.els.length, 3);
  assert.deepEqual(r.leftovers, []);
  b.alike();
  // With its own words, they stay.
  b.write('flowchart LR\n  web --> db[(Orders)]');
  b.write('flowchart LR\n  web --> orders[(Orders)]');
  assert.equal(b.el('orders').id, id);
  assert.equal(label(b.el('orders')), 'Orders');
  // Another box in its place with other lines is not a new name: the old one is left over.
  const other = b.write('flowchart LR\n  web --> x\n  x --> y');
  assert.deepEqual(other.leftovers.map((l) => l.name), ['orders']);
});

test('a line: its words, dashes and heads changed; an arrow made a line is a new element', () => {
  const b = new Bench();
  b.write('flowchart LR\n  a --> b\n  b --> c');
  const ab = b.el('a>b').id;
  b.write('flowchart LR\n  a -.->|maybe| b\n  b <--> c');
  const line = b.el('a>b');
  assert.ok(line.id === ab && line.type === 'arrow' && line.strokeStyle === 'dashed' && line.label === 'maybe');
  const bc = b.el('b>c');
  assert.ok(bc.type === 'arrow' && bc.startArrowhead === 'arrow');
  b.write('flowchart LR\n  a -->|maybe| b\n  b --> c');
  const plain = b.el('a>b'), one = b.el('b>c');
  assert.ok(plain.type === 'arrow' && plain.strokeStyle === 'solid' && one.type === 'arrow' && !one.startArrowhead);
  const r = b.write('flowchart LR\n  a ---|maybe| b\n  b --> c');
  assert.equal(b.el('a>b').type, 'line');
  assert.notEqual(b.el('a>b').id, ab);
  assert.equal(b.els.length, 5);
  assert.deepEqual([r.added, r.changed], [0, 1]);
  // A second line between the same two.
  b.write('flowchart LR\n  a ---|maybe| b\n  b --> c\n  b -->|again| c');
  assert.equal(b.els.length, 6);
  b.alike();
});

test('frames: written in the text, made in the drawing; changed by hand, written into the text', () => {
  const b = new Bench();
  b.write('flowchart TB\n  u --> web\n  subgraph app [App]\n    web --> api\n  end\n  api --> db');
  const frame = b.el('app');
  assert.equal('labels' in frame && frame.labels?.topLeft, 'App');
  assert.deepEqual(b.read().flow.groups, [{ key: 'app', label: 'App', members: ['web', 'api'] }]);
  // The title, in the text.
  b.write(b.text.replace('[App]', '[Application]'));
  const titled = b.el('app');
  assert.equal('labels' in titled && titled.labels?.topLeft, 'Application');
  // A box dragged out of the frame by hand: the text moves it out.
  const f = b.el('app');
  b.draw([{ op: 'update', id: 'api', set: { x: f.x + f.width + 200, y: f.y } }]);
  const r = b.settle();
  assert.deepEqual(flowOfText(r.text).ok && flowOfText(b.text), flowOfText(r.text));
  const t = flowOfText(r.text);
  assert.ok(t.ok);
  assert.deepEqual(t.flow.groups, [{ key: 'app', label: 'Application', members: ['web'] }]);
  assert.deepEqual(r.misplaced, []);
  b.alike();
  // A frame drawn by hand round two boxes.
  const u = b.el('u');
  b.draw([{ op: 'update', id: 'db', set: { x: u.x + 260, y: u.y } }]);
  const u2 = b.el('u'), db2 = b.el('db');
  b.draw([{ op: 'create', element: { type: 'rectangle', x: Math.min(u2.x, db2.x) - 30, y: Math.min(u2.y, db2.y) - 50, width: Math.abs(db2.x - u2.x) + db2.width + 60, height: Math.max(u2.height, db2.height) + 80, labels: { topLeft: 'Edge' }, style: { backgroundColor: 'transparent' } } }]);
  const drawn = b.settle();
  const t2 = flowOfText(drawn.text);
  assert.ok(t2.ok);
  assert.deepEqual(t2.flow.groups.find((g) => g.key === 'edge'), { key: 'edge', label: 'Edge', members: ['u', 'db'] });
  b.alike();
});

test('the direction written anew lays the drawing out again; else nothing moves unless asked', () => {
  const b = new Bench();
  b.write('flowchart LR\n  a --> b --> c');
  assert.ok(b.el('a').x < b.el('b').x && b.el('a').y === b.el('b').y);
  b.draw([{ op: 'move', ids: ['c'], dx: 0, dy: 300 }]);
  const cy = b.el('c').y;
  b.write('flowchart LR\n  a --> b --> c\n  c --> d');
  assert.equal(b.el('c').y, cy, 'nothing moved');
  b.write('flowchart TB\n  a --> b --> c\n  c --> d');
  assert.ok(b.el('a').y < b.el('b').y && b.el('b').y < b.el('c').y && b.el('c').y < b.el('d').y, 'laid out top to bottom');
  assert.equal(b.direction, 'TB');
  // Asked: laid out again though the text is the same.
  b.draw([{ op: 'move', ids: ['d'], dx: 500, dy: 0 }]);
  b.settle();
  const before = b.el('d').x;
  const r = b.sync(true);
  assert.ok(r.ok && r.applied && r.arranged);
  assert.notEqual(b.el('d').x, before);
  b.alike();
  // Laid out as it is written (the pane's 書くたびに並べ直す): only when the text changes something, never for a change of the drawing.
  b.draw([{ op: 'move', ids: ['d'], dx: 500, dy: 0 }]);
  const far = b.el('d').x;
  const quiet = b.sync(false, true);
  assert.ok(quiet.ok && !quiet.applied && b.el('d').x === far);
  const typed = b.write(`${b.text.trimEnd()}\n  d --> e\n`, true);
  assert.ok(typed.arranged && b.el('d').x !== far);
});

test('both changed at once: each change goes to the other side; the same thing changed twice is the text\'s', () => {
  const b = new Bench();
  b.write('flowchart LR\n  a[A] --> b[B]\n  b --> c[C]\n');
  b.draw([{ op: 'label', id: 'a', slot: 'center', text: 'Alpha' }, { op: 'label', id: 'c', slot: 'center', text: 'by hand' }]);
  const r = b.write('flowchart LR\n  a[A] --> b[Beta]\n  b --> c[by text]\n');
  assert.equal(r.text, 'flowchart LR\n  a[Alpha] --> b[Beta]\n  b --> c[by text]\n');
  assert.equal(label(b.el('b')), 'Beta');
  assert.equal(label(b.el('c')), 'by text');
  b.alike();
  // The drawing changed while the text could not be read: taken when it can be read again.
  b.text = 'flowchart LR\n  a[Alpha] --> b[Beta]\n  b --> c[by text]\n  c --';
  b.draw([{ op: 'label', id: 'a', slot: 'center', text: 'Again' }]);
  assert.ok(!b.sync().ok);
  const late = b.write('flowchart LR\n  a[Alpha] --> b[Beta]\n  b --> c[by text]\n  c --> d\n');
  assert.equal(late.text, 'flowchart LR\n  a[Again] --> b[Beta]\n  b --> c[by text]\n  c --> d\n');
  b.alike();
});

test('undone in the drawing, the text goes back too', () => {
  const b = new Bench();
  b.write('flowchart LR\n  a --> b\n');
  const snapshot = b.els;
  b.write('flowchart LR\n  a --> b\n  b --> c\n');
  b.els = snapshot;
  assert.equal(b.settle().text, 'flowchart LR\n  a --> b\n');
  b.alike();
});

test('a text cleared whole leaves the drawing as it is; everything is listed', () => {
  const b = new Bench();
  b.write('flowchart LR\n  a --> b\n');
  const r = b.write('');
  assert.equal(b.els.length, 3);
  assert.deepEqual(r.leftovers.map((l) => l.name), ['a', 'b']);
  // Begun again from the list.
  b.text = writeBack(b.text, b.read(), r.leftovers[0]);
  assert.equal(b.text, 'flowchart LR\n  a\n');
});

test('a drawing that already has a flowchart: opened, the pane shows it; the two are alike', () => {
  const b0 = new Bench();
  b0.draw([{ op: 'mermaid', text: 'flowchart LR\n  user([User]) --> api[API]\n  subgraph data [Data]\n    db[(DB)]\n  end\n  api -->|reads| db\n  api -.-> data' }]);
  b0.direction = 'LR';
  const b = new Bench(b0.els);
  b.direction = 'LR';
  assert.equal(b.text, 'flowchart LR\n  user([User])\n  api[API]\n  subgraph data [Data]\n    db[(DB)]\n  end\n  user --> api\n  api -->|reads| db\n  api -.-> data\n');
  const t = flowOfText(b.text);
  assert.ok(t.ok && sameFlow(t.flow, b.read().flow));
  b.alike();
});

test('what the text did without, deleted from the drawing and brought back (an undo), is listed again, not written', () => {
  const b = new Bench();
  b.write('flowchart LR\n  a --> b\n  b --> c\n');
  const kept = b.els;
  const r = b.write('flowchart LR\n  a --> b\n');
  assert.deepEqual(r.leftovers.map((l) => l.name), ['c']);
  b.draw([{ op: 'delete', ids: ['c'] }]);
  assert.deepEqual(b.settle().leftovers, []);
  b.els = kept; // the undo
  const back = b.settle();
  assert.equal(back.text, 'flowchart LR\n  a --> b\n');
  assert.deepEqual(back.leftovers.map((l) => l.name), ['c']);
  // Written again in the text, it is the text's once more: deleted and brought back, it is written.
  b.write('flowchart LR\n  a --> b\n  b --> c\n');
  assert.deepEqual(b.last?.leftovers, []);
  const all = b.els;
  b.draw([{ op: 'delete', ids: ['c'] }]);
  assert.equal(b.settle().text, 'flowchart LR\n  a --> b\n');
  b.els = all;
  assert.ok(b.settle().text.includes('b --> c'));
});

test('the first line drawn by hand in a drawing never laid out gives the text its direction', () => {
  const b = new Bench();
  b.direction = null;
  b.draw([{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, key: 'a' } }, { op: 'create', element: { type: 'rectangle', x: 400, y: 0, key: 'b' } }]);
  assert.equal(b.settle().text, 'flowchart TB\n  a\n  b\n');
  b.draw([{ op: 'connect', from: 'a', to: 'b' }]);
  assert.equal(b.settle().text, 'flowchart LR\n  a\n  b\n  a --> b\n');
  b.alike();
});
