// A Mermaid text drawn by Mermaid 13 (core/mermaidEngine.ts) and its SVG read into shapes and texts
// (core/mermaidParts.ts): the six kinds — their sizes, their marks, a failure's line, the same twice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MERMAID_KINDS, loadMermaid, mermaidLoaded, renderMermaid } from '../src/core/mermaidEngine.ts';
import type { MermaidDrawn, MermaidKind } from '../src/core/mermaidEngine.ts';
import { mermaidParts } from '../src/core/mermaidParts.ts';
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
  for (const p of mermaidParts(drawn(dark).svg, { look: { paper: '#fffdf5' } }).parts) if (p.type === 'shape' && p.form === 'rect') assert.equal(p.fill, '#fffdf5');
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
