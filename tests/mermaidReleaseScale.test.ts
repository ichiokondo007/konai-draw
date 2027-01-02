// A Mermaid diagram that was made bigger or smaller, released: as big as it was seen, where it was seen.
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { arrowheadLength, arrowheadPoints } from '../src/core/arrowheads.ts';
import { isLinear } from '../src/core/bindings.ts';
import { applyStyleTo } from '../src/core/clipboard.ts';
import { DEFAULT_STYLE, bounds } from '../src/core/elements.ts';
import { labelBoxes } from '../src/core/labels.ts';
import { loadMermaid, renderMermaid } from '../src/core/mermaidEngine.ts';
import { mermaidSet } from '../src/core/mermaidElement.ts';
import { mermaidParts } from '../src/core/mermaidParts.ts';
import { applyOps } from '../src/core/ops.ts';
import { outerBounds, unionOuterBounds } from '../src/core/rotate.ts';
import { DEFAULT_APP_STATE, parse, serialize } from '../src/core/scene.ts';
import { cellLines, fitTable, scaleTable, setColumnWidth } from '../src/core/table.ts';
import type { DrawElement, MermaidElement } from '../src/core/types.ts';
import { tableMeasure } from '../src/mcp/measure.ts';

before(async () => { await loadMermaid(); });

/** Every kind laid out anew, and every kind taken apart as it is seen. */
const TEXTS: Record<string, string> = {
  flowchart: 'flowchart TB\n subgraph G["受付 Desk"]\n a["注文を受け付ける"] --> b{"在庫はある?"}\n subgraph H[内側]\n c[(台帳)]\n end\n end\n b --> c\n b -.-> d((終わり))\n d -->|もどる back| e[次]',
  'there and back': 'flowchart LR\n a[Client] -->|request| b[Server]\n b -->|response| a',
  sequence: 'sequenceDiagram\n actor U as お客さま\n participant A as API\n U->>A: log in\n A->>A: 確かめる\n A-->>U: token',
  er: 'erDiagram\n CUSTOMER ||--o{ ORDER : places\n CUSTOMER {\n int id PK\n string 名前\n }\n ORDER["Order"] {\n int id PK\n }',
  mindmap: 'mindmap\n root((Plan))\n  m[Market]\n   Rivals\n  Cost\n   見積もり',
  'flowchart as seen': 'flowchart LR\n a[Start] -->|again| a\n a --> b{{Six}}\n b ==> c([Pill])\n c --o d[/Lean/]',
  'sequence as seen': 'sequenceDiagram\n autonumber\n actor U\n U->>+a: log in\n alt ok\n a-->>-U: token\n else bad\n a--xU: refused\n end\n Note over U,a: careful',
  'er as seen': 'erDiagram\n A ||--o{ B : "first relation"\n A {\n int id UK\n string name "the name"\n }\n B {\n int id PK\n }',
  'mindmap as seen': 'mindmap\n root\n  a\n  ::icon(fa fa-book)\n  b',
  state: 'stateDiagram-v2\n [*] --> Idle\n Idle --> Busy : go\n state Busy {\n Warm --> Hot : heat\n }\n Busy --> pick\n state pick <<choice>>\n pick --> [*] : done\n note right of Idle : a note',
  class: 'classDiagram\n class Animal {\n <<abstract>>\n +String name\n +speak() void\n }\n Animal <|-- Dog : extends\n Dog "1" --> "4" Leg : has\n namespace Home {\n class Bed\n }\n Dog ..> Bed\n Dog --> Dog : self\n bar ()-- Dog',
};
const SCALES = [0.25, 0.5, 0.77, 1.3, 2, 4];

/** The same ids and seeds each time. */
const ops = (els: readonly DrawElement[], list: unknown[]) => {
  let n = 7;
  const r = applyOps(els, list, { measure: tableMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280) });
  assert.ok(r.ok, r.ok ? '' : r.error);
  return r;
};
const placed = (text: string, set: Record<string, unknown> = {}): MermaidElement => {
  const [el] = ops([], [{ op: 'mermaid', key: 'plan', text, x: 300, y: 200 }, ...(Object.keys(set).length ? [{ op: 'update', id: 'plan', set }] : [])]).elements;
  assert.ok(el.type === 'mermaid');
  return el;
};
const release = (el: MermaidElement) => ops([el], [{ op: 'mermaid', key: 'plan', release: true }]);
const sized = (el: MermaidElement, k: number, j = k): MermaidElement => ({ ...el, width: el.width * k, height: el.height * j });
const wordSize = (e: DrawElement): number | null => (e.type === 'text' ? e.fontSize : e.type === 'table' ? e.labelSize ?? 16 : isLinear(e) ? (e.label ? e.labelSize ?? 14 : null) : 'labels' in e && e.labels ? e.labelSize ?? 20 : null);
const linesIn = (e: DrawElement): number => (e.type === 'table' ? e.cells.reduce((n, row, r) => n + row.reduce((m, _, c) => m + cellLines(e, r, c, tableMeasure).length, 0), 0) : labelBoxes(e, tableMeasure).reduce((n, b) => n + Math.round(b.height / (wordSize(e) ?? 1) / (isLinear(e) || ('labels' in e && e.labels?.center) ? 1.25 : 0.875)), 0));

/** `els` is `one` all `k` times as big about the top left of their diagrams; its lines thinner when smaller, no thicker when bigger. */
function alike(els: readonly DrawElement[], one: readonly DrawElement[], k: number, [x, y]: readonly number[], name: string): void {
  assert.deepEqual(els.map((e) => [e.key, e.type]), one.map((e) => [e.key, e.type]), name);
  els.forEach((e, i) => {
    const a = one[i], what = `${name}: ${a.key ?? a.type}`, near = (got: number, want: number, of: string): void => assert.ok(Math.abs(got - want) < 0.02 * Math.max(1, k), `${what}: ${of} ${got}, not ${want}`);
    const [b, c] = [bounds(e), bounds(a)];
    near(b.x - x, (c.x - 300) * k, 'x'); near(b.y - y, (c.y - 200) * k, 'y'); near(b.width, c.width * k, 'width'); near(b.height, c.height * k, 'height');
    const size = wordSize(a);
    if (size !== null) near(wordSize(e) ?? 0, size * k, 'words');
    assert.equal(linesIn(e), linesIn(a), `${what}: its words are on as many lines`);
    if (e.type !== 'text') near(e.strokeWidth, a.strokeWidth * Math.min(1, k), 'line width');
    if (isLinear(e) && isLinear(a)) {
      near(arrowheadLength(e), arrowheadLength(a) * k, 'head');
      for (const end of ['start', 'end'] as const) arrowheadPoints(a, end)?.forEach((p, j) => { const q = arrowheadPoints(e, end)?.[j]; assert.ok(q); near(q[0] - x, (p[0] - 300) * k, 'head x'); near(q[1] - y, (p[1] - 200) * k, 'head y'); });
      labelBoxes(a, tableMeasure).forEach((p, j) => { const q = labelBoxes(e, tableMeasure)[j]; near(q.x - x, (p.x - 300) * k, 'label x'); near(q.y - y, (p.y - 200) * k, 'label y'); });
    }
  });
}

for (const [kind, text] of Object.entries(TEXTS)) {
  test(`${kind}: made bigger or smaller, it is released as big as it was seen: boxes, words, lines, heads`, () => {
    for (const set of [{}, { labelSize: 12, strokeWidth: 4 }]) {
      const el = placed(text, set), one = release(el);
      assert.equal(one.elements.some((e) => 'pxScale' in e), false, '1:1 nothing of it is another size');
      for (const k of SCALES) {
        const r = release(sized(el, k));
        alike(r.elements, one.elements, k, [300, 200], `${kind} × ${k}`);
        assert.deepEqual([r.kinds?.map((v) => v.kind), r.direction], [one.kinds?.map((v) => v.kind), one.direction]);
      }
    }
  });
}

test('words are as big as they were seen: 20 at half and twice the size are 10 and 40; at a size of the text\'s own too', () => {
  for (const [kind, text] of Object.entries(TEXTS)) for (const k of [0.5, 2]) {
    const el = placed(text), drawn = renderMermaid(text, mermaidSet(el));
    assert.ok(drawn.ok);
    const seen = Math.max(...mermaidParts(drawn.svg).parts.flatMap((p) => (p.type === 'text' ? [p.size * k] : [])));
    // (A frame's title is smaller than its labelSize: labels.ts.)
    const got = Math.max(...release(sized(el, k)).elements.map((e) => ('labels' in e && e.labels && !e.labels.center ? 0 : wordSize(e) ?? 0)));
    assert.ok(Math.abs(got - seen) < 0.02, `${kind} × ${k}: ${got}, seen ${seen}`);
  }
});

test('in a box of other proportions a diagram is released where it is seen: as big as fits, in the middle', () => {
  for (const [kind, text] of Object.entries(TEXTS)) {
    const el = placed(text), one = release(el).elements;
    for (const [w, h, k] of [[3, 2, 2], [0.5, 1.5, 0.5], [2, 1, 1]]) alike(release(sized(el, w, h)).elements, one, k, [300 + (el.width * (w - k)) / 2, 200 + (el.height * (h - k)) / 2], `${kind} ${w}:${h}`);
  }
});

test('a turned diagram: taken apart it stays turned; laid out anew it stands straight, as big as it was seen, its top left where that of the turned one was', () => {
  for (const kind of ['flowchart', 'state']) {
    const el = placed(TEXTS[kind]), half = { ...sized(el, 0.5), angle: 0.5 }, els = release(half).elements, all = unionOuterBounds(els), from = outerBounds(half);
    assert.ok(all);
    if (kind === 'flowchart') {
      const straight = unionOuterBounds(release(sized(el, 0.5)).elements);
      assert.ok(straight && els.every((e) => !e.angle) && Math.abs(all.width - straight.width) < 0.01 && Math.abs(all.height - straight.height) < 0.01);
      assert.ok(Math.abs(all.x - from.x) < 0.01 && Math.abs(all.y - from.y) < 0.01);
    } else assert.ok(els.filter((e) => e.type === 'rectangle').every((e) => Math.abs(e.angle - 0.5) < 1e-9));
  }
});

test('read from a file again, and with its tables and lines worked out anew, it is the same', () => {
  for (const [kind, text] of Object.entries(TEXTS)) for (const k of [0.25, 2]) {
    const els = release(sized(placed(text), k)).elements, read = parse(serialize(els, { ...DEFAULT_APP_STATE }));
    assert.ok(read.ok);
    assert.deepEqual(read.elements, els.map((e) => ({ ...e })), `${kind} × ${k}`);
    for (const e of els) if (e.type === 'table') assert.ok(Math.abs(fitTable(e, tableMeasure).height - e.height) < 0.01, `${kind}: its rows are as high`);
    // (A box moved and back: its lines are where they were.)
    const box = els.find((e) => !isLinear(e) && e.key && els.some((l) => isLinear(l) && l.startBinding?.elementId === e.id));
    if (!box) continue;
    const back = ops(els, [{ op: 'move', ids: [box.id], dx: 40, dy: 30 }, { op: 'move', ids: [box.id], dx: -40, dy: -30 }]).elements;
    back.forEach((e, i) => { const [a, b] = [bounds(e), bounds(els[i])]; assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 0.01, `${kind} × ${k}: ${e.key}`); });
  }
});

test('pxScale: a size picked for the heads is that size; a bad one in a file is left out', () => {
  const line = release(sized(placed(TEXTS.flowchart), 0.5)).elements.find((e) => e.type === 'arrow');
  assert.ok(line?.type === 'arrow' && line.pxScale === 0.5);
  const picked = applyStyleTo(line, { arrowheadSize: 'large' });
  assert.ok(!('pxScale' in picked) && picked.arrowheadSize === 'large');
  // The size it has already, picked again: that size too. A style pasted that says the same changes nothing.
  const big = release(sized(placed(TEXTS.state), 3)).elements.find((e) => e.type === 'arrow' && e.arrowheadSize === 'small');
  assert.ok(big?.type === 'arrow' && arrowheadLength(big) === 45);
  const again = applyStyleTo(big, { arrowheadSize: 'small' });
  assert.ok(!('pxScale' in again) && arrowheadLength(again) === 15);
  assert.equal(applyStyleTo(big, { arrowheadSize: 'small' }, 'arrow'), big);
  for (const bad of [0, -1, '2', null, Infinity, 1e5, 1e308]) {
    const read = parse(serialize([{ ...line, pxScale: bad as number }], { ...DEFAULT_APP_STATE }));
    assert.ok(read.ok && !('pxScale' in read.elements[0]), String(bad));
  }
});

test('a diagram made more than a hundred times as big is released still, and is the same read from a file', () => {
  for (const kind of ['flowchart LR\n a --> b', 'stateDiagram-v2\n a --> b']) {
    const els = release(sized(placed(kind), 150)).elements, read = parse(serialize(els, { ...DEFAULT_APP_STATE }));
    assert.ok(read.ok && els.some((e) => e.pxScale === 100));
    assert.deepEqual(read.elements, els.map((e) => ({ ...e })), kind);
  }
});

test('a table released small, made a little wider: its columns are a little wider, its words on their lines', () => {
  const table = release(sized(placed(TEXTS.er), 0.25)).elements.find((e) => e.type === 'table');
  assert.ok(table?.type === 'table' && table.columnWidths.some((w) => w < 24));
  const wide = scaleTable(table, table.width * 1.01, table.height * 1.01, tableMeasure);
  wide.columnWidths.forEach((w, i) => assert.ok(Math.abs(w - table.columnWidths[i] * 1.01) < 0.01, `${w} for ${table.columnWidths[i]}`));
  assert.equal(linesIn(wide), linesIn(table));
  const [first] = table.columnWidths;
  assert.ok(Math.abs(setColumnWidth(table, 0, first + 0.5, tableMeasure).columnWidths[0] - first - 0.5) < 0.01);
  assert.equal(setColumnWidth(table, 0, 1, tableMeasure).columnWidths[0], 6);
  // One of the usual size is as it was: whole px, 24 at least.
  const { pxScale: _k, ...usual } = table;
  assert.deepEqual([30.4, 1].map((w) => setColumnWidth(usual, 0, w, tableMeasure).columnWidths[0]), [30, 24]);
});
