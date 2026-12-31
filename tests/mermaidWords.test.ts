// The size and the font of a Mermaid diagram's words, and words that are bold or slanted in a part of a line only.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { flattenCurve } from '../src/core/bezier.ts';
import { applyStyleTo, pickStyle } from '../src/core/clipboard.ts';
import { DEFAULT_STYLE, createElement } from '../src/core/elements.ts';
import { FONTS } from '../src/core/fonts.ts';
import { loadMermaid, renderMermaid } from '../src/core/mermaidEngine.ts';
import { createMermaidElement, lineWords, mermaidSet } from '../src/core/mermaidElement.ts';
import { mermaidWrites } from '../src/core/mermaidLook.ts';
import { paintMermaid } from '../src/core/mermaidPaint.ts';
import type { PaintedShape } from '../src/core/mermaidPaint.ts';
import { mermaidParts } from '../src/core/mermaidParts.ts';
import type { MermaidTextPart } from '../src/core/mermaidParts.ts';
import { applyOps, describeScene } from '../src/core/ops.ts';
import type { OpsContext } from '../src/core/ops.ts';
import { parse } from '../src/core/scene.ts';
import { rotatePoint, centerOf } from '../src/core/rotate.ts';
import { pathStrokes } from '../src/core/svgPath.ts';
import type { DrawElement, MermaidElement, Point } from '../src/core/types.ts';
import { tableMeasure } from '../src/core/textWidth.ts';

const TEXTS: Record<string, string> = {
  flowchart: 'flowchart LR\n subgraph G[受付のグループ Reception]\n a["注文を受け付ける Order"] -->|保存 save| b{"在庫はある? OK"}\n subgraph H[内側]\n c((円 Circle))\n e([丸い箱 pill])\n f[[部品 sub]]\n end\n end\n b ==>|はい| d[("注文 DB orders")]\n c -.-> d\n g{{六角 hex}} --> h[/斜め para/]\n h --> i[\\逆 trap/]\n i --> j>旗 flag]\n j --> k(((二重 double)))\n a --> l["とても長い文章がここに入ると折り返されるはずです。Very long words are wrapped here, too."]',
  sequence: 'sequenceDiagram\n autonumber\n actor U as お客さま User\n participant A as とても長い名前の参加者サービス Service\n participant B\n U->>+A: 注文を送る send\n A->>+B: とても長いメッセージ very long message indeed\n B->>B: 自分 self\n alt 在庫がある yes\n B-->>-A: y\n else ない no\n B-xA: z\n end\n Note right of A: 注意書き note that is long\n loop 毎日くり返す\n B-->>A: s\n end\n Note over A,B: 両方にかかる m\n A-->>-U: end',
  er: 'erDiagram\n CUSTOMER ||--o{ ORDER : "注文する places"\n CUSTOMER {\n int id PK "主キー key"\n string 名前 "とても長い説明 long comment"\n }\n ORDER { int id }',
  mindmap: 'mindmap\n root((計画 Plan))\n  a[調査 Research]\n   b(聞き取り Interview)\n   c))爆発 Bang((\n  d{{六角 Hex}}\n   e\n  f)雲 Cloud(\n  とても長い文章がここに入ると折り返されるはずです long words wrap here',
  state: 'stateDiagram-v2\n [*] --> 待機\n state "実行している Running" as R {\n [*] --> x\n x --> y : 開始 start\n state 内側 {\n z\n }\n }\n 待機 --> R : go 進む\n R --> m\n m : 説明 description\n m --> [*]\n note right of 待機 : メモ memo long',
  class: 'classDiagram\n namespace 名前空間 {\n class Animal動物 {\n <<abstract>>\n +int x\n +とても長い名前のメソッド(string name) void\n }\n }\n Animal動物 <|-- Dog : is 継承\n Animal動物 "1" *-- "many" Leg\n note for Dog "メモ note"',
};
before(async () => { await loadMermaid(Object.values(TEXTS)); });

const ctx = (over: Partial<OpsContext> = {}): OpsContext => ({ measure: tableMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', ...over });
const run = (els: readonly DrawElement[], ops: unknown[], over: Partial<OpsContext> = {}) => { const r = applyOps(els, ops, ctx(over)); assert.ok(r.ok, r.ok ? '' : r.error); return r; };
const isDiagram = (e: DrawElement | undefined): MermaidElement => { assert.ok(e?.type === 'mermaid'); return e; };
const place = (text: string, over: Partial<OpsContext> = {}): MermaidElement => isDiagram(run([], [{ op: 'mermaid', key: 'plan', text }], over).elements[0]);
const drawnOf = (el: MermaidElement) => { const r = renderMermaid(el.code, mermaidSet(el)); assert.ok(r.ok, r.ok ? '' : r.reason); return r; };
const near = (a: number, b: number, by = 1e-6): boolean => Math.abs(a - b) <= by;
const FLOW = 'flowchart LR\n a[Aa] -->|ww| b[Bb]';

// ---- The size and the font ----

test('a new diagram\'s words are 20, those of its lines 14, in the theme\'s font', () => {
  const el = place(FLOW);
  assert.deepEqual([el.labelSize, el.labelFont, el.naturalWidth], [20, undefined, drawnOf(el).width]);
  const sizes = paintMermaid(mermaidParts(drawnOf(el)).parts, el, '#ffffff').flatMap((q) => (q.type === 'text' ? [q.part.size] : []));
  assert.deepEqual([...new Set(sizes)].sort(), [14, 20]);
  const spec = place(FLOW, { theme: 'spec' });
  assert.deepEqual([spec.labelSize, spec.labelFont, spec.width], [20, 'klee-one', renderFlow(20, 'klee-one').width]);
});
const renderFlow = (size: number, font: string) => { const r = renderMermaid(FLOW, { size, font }); assert.ok(r.ok); return r; };

test('another size or font: laid out again, its top left corner and its scale as they were', () => {
  const made = place(FLOW);
  for (const [scale, angle] of [[1, 0], [0.5, 0], [2, 0.6]] as const) {
    const el: MermaidElement = { ...made, x: 30, y: 40, width: made.width * scale, height: made.height * scale, angle };
    const corner = (e: MermaidElement): Point => rotatePoint([e.x, e.y], centerOf(e), e.angle ?? 0);
    for (const patch of [{ labelSize: 32 }, { fontFamily: 'yomogi' }, { labelSize: 9, fontFamily: 'klee-one' }]) {
      const next = isDiagram(applyStyleTo(el, patch)), drawn = drawnOf(next);
      assert.deepEqual([next.labelSize, next.labelFont], [patch.labelSize ?? 20, patch.fontFamily]);
      assert.deepEqual([next.naturalWidth, next.naturalHeight], [drawn.width, drawn.height]);
      assert.ok(near(next.width, drawn.width * scale) && near(next.height, drawn.height * scale));
      corner(next).forEach((v, i) => assert.ok(near(v, corner(el)[i]), `${scale} ${angle} ${JSON.stringify(patch)}`));
      assert.equal(applyStyleTo(next, patch), next);
      // And back: the very same size.
      assert.ok(near(isDiagram(applyStyleTo(next, { labelSize: 20, fontFamily: 'konai-font' })).width, el.width));
    }
  }
});

test('a diagram of before shows 14: picking that changes nothing; the font alone leaves its words all 14', () => {
  const drawn = renderMermaid(FLOW);
  assert.ok(drawn.ok);
  const old = createMermaidElement(FLOW, drawn, 0, 0);
  assert.equal(old.labelSize, undefined);
  assert.equal(applyStyleTo(old, { labelSize: 14, fontFamily: 'konai-font' }), old);
  const klee = isDiagram(applyStyleTo(old, { fontFamily: 'klee-one' }));
  assert.deepEqual([klee.labelSize, klee.labelFont], [undefined, 'klee-one']);
  assert.deepEqual([pickStyle(old).labelSize, pickStyle(old).fontFamily], [14, 'konai-font']);
});

test('a file of 0.9.10 read and drawn: no diagram is laid out again, nor gets a size', () => {
  const r = parse(readFileSync(new URL('./fixtures/mermaid-0.9.10.konai', import.meta.url), 'utf8'));
  assert.ok(r.ok);
  for (const el of r.elements) {
    if (el.type !== 'mermaid') continue;
    const drawn = drawnOf(el), sizes = paintMermaid(mermaidParts(drawn).parts, el, '#ffffff').flatMap((q) => (q.type === 'text' ? [q.part.size] : []));
    assert.deepEqual([el.labelSize, el.labelFont, drawn.width, drawn.height], [undefined, undefined, el.naturalWidth, el.naturalHeight], el.code);
    assert.deepEqual([...new Set(sizes)], [14], el.code);
    // Its text written anew leaves its words as big as they were.
    const [next] = run([{ ...el, key: 'plan' }], [{ op: 'mermaid', key: 'plan', text: el.code }]).elements;
    assert.deepEqual([isDiagram(next).labelSize, isDiagram(next).width], [undefined, el.width], el.code);
  }
});

test('a line tied from outside goes with it', () => {
  const els = run([], [{ op: 'mermaid', key: 'plan', text: FLOW, x: 0, y: 0 }, { op: 'create', element: { type: 'rectangle', key: 'r', x: 900, y: 20, width: 100, height: 60 } }, { op: 'connect', key: 'l', from: 'plan', to: 'r' }]).elements;
  const next = run(els, [{ op: 'update', id: 'plan', set: { labelSize: 40 } }]).elements, line = next.find((e) => e.key === 'l'), plan = isDiagram(next.find((e) => e.key === 'plan'));
  assert.ok(line?.type === 'arrow' && line.startBinding?.elementId === plan.id);
  assert.ok(near(line.x, plan.x + plan.width, 12), `${line.x} ${plan.x + plan.width}`);
});

test('update: labelSize, labelFont and their other words; a width written beside is of the new arrangement', () => {
  const el = place(FLOW);
  const set = (what: Record<string, unknown>) => isDiagram(run([el], [{ op: 'update', id: 'plan', set: what }]).elements[0]);
  assert.deepEqual([set({ labelSize: 30 }).labelSize, set({ style: { fontSize: 30 } }).labelSize, set({ font: 'klee-one' }).labelFont, set({ style: { fontFamily: 'yomogi' } }).labelFont], [30, 30, 'klee-one', 'yomogi']);
  const both = set({ width: 500, labelSize: 30, x: 7 });
  assert.ok(near(both.width, 500) && near(both.height / both.width, both.naturalHeight / both.naturalWidth) && both.x === 7);
  for (const bad of [{ labelSize: 1 }, { labelSize: 'big' }, { labelFont: 'nope' }]) assert.ok(!applyOps([el], [{ op: 'update', id: 'plan', set: bad }], ctx()).ok, JSON.stringify(bad));
  assert.deepEqual([describeScene([both], 0).elements[0].labelSize, describeScene([set({ font: 'yomogi' })], 0).elements[0].labelFont], [30, 'yomogi']);
});

test('a text of one\'s own size: it stays, and is told', () => {
  const sized = `%%{init: {"themeVariables":{"fontSize":"30px"}}}%%\n${FLOW}`, el = place(sized), next = isDiagram(applyStyleTo(el, { labelSize: 50 }));
  assert.deepEqual([next.width, next.labelSize], [el.width, 50]);
  assert.deepEqual([mermaidWrites(mermaidParts(drawnOf(el))).size, mermaidWrites(mermaidParts(drawnOf(place(FLOW)))).size], [true, false]);
});

test('a theme\'s font is laid on; a style copied takes the size and the font along', () => {
  const el = place(FLOW), [klee] = run([el], [{ op: 'theme', name: 'spec', restyle: true }]).elements.map(isDiagram);
  assert.deepEqual([klee.labelFont, klee.labelSize, klee.naturalWidth], ['klee-one', 20, renderFlow(20, 'klee-one').width]);
  const from = isDiagram(applyStyleTo(el, { labelSize: 40, fontFamily: 'yomogi' })), to = isDiagram(applyStyleTo(klee, pickStyle(from), 'mermaid'));
  assert.deepEqual([to.labelSize, to.labelFont, to.naturalWidth], [40, 'yomogi', from.naturalWidth]);
  // One of before gives its 14 and its line words back.
  const drawn = renderMermaid(FLOW);
  assert.ok(drawn.ok);
  const back = isDiagram(applyStyleTo(from, pickStyle(createMermaidElement(FLOW, drawn, 0, 0)), 'mermaid'));
  assert.ok(!('labelSize' in back) && !('labelFont' in back) && back.naturalWidth === drawn.width);
  const box = applyStyleTo({ ...createElement('rectangle', 0, 0), labels: { center: 'x' } }, pickStyle(from), 'mermaid');
  assert.equal('labelSize' in box && box.labelSize, 40);
});

const linesOf = (text: string, size?: number): string[] => { const r = renderMermaid(text, size === undefined ? {} : { size }); assert.ok(r.ok, r.ok ? '' : r.reason); return mermaidParts(r).parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])); };

test('whatever their size, the words of a box are broken where those of 14 are, unless the text says how wide', () => {
  const long = '注文を受け付けると返事をするとても長い文です and long words here too';
  for (const text of [`flowchart LR\n a["${long}"] --> b{"${long}"}\n b --> c[注文を受け付ける]`, `stateDiagram-v2\n state "${long}" as x`, `erDiagram\n A["${long}"]\n A ||--o{ B : x`, `mindmap\n root["${long}"]\n  (${long})\n   ((${long}))`]) {
    const was = linesOf(text);
    assert.ok(was.length > 3, text);
    for (const size of [10, 12, 14, 16, 20, 28, 72]) assert.deepEqual(linesOf(text, size), was, `${size}: ${text}`);
  }
  assert.ok(linesOf('flowchart LR\n c[注文を受け付ける]', 20).includes('注文を受け付ける'));
  assert.equal(linesOf(`%%{init: {"flowchart": {"wrappingWidth": 5000}}}%%\nflowchart LR\n a["${long}"]`, 40).length, 1);
});

test('a sequence diagram that asks for its words to be broken: the same; one that does not keeps the room between its people', () => {
  const long = '注文を受け付けると返事をするとても長い文です', text = `sequenceDiagram\n participant A as wrap:${long}\n A->>B: wrap:${long}\n Note over A,B: wrap:${long}`;
  assert.ok(linesOf(text).length > 8);
  for (const size of [10, 20, 28, 72]) assert.deepEqual(linesOf(text, size), linesOf(text), `${size}`);
  const [old, now] = [14, 20].map((size) => { const r = renderMermaid('sequenceDiagram\n A->>B: x', { size }); assert.ok(r.ok); return r.width; });
  assert.equal(now, old);
});

test('a new diagram is no bigger than its words are: shown whole in a window, they are not smaller than those of 14 were', () => {
  const long = '注文を受け付けると返事をするとても長い文です and long words here too';
  const full = { boxes: `flowchart LR\n a["${long}"] --> b{"${long}"}\n b --> c[注文を受け付ける]`, map: `mindmap\n root["${long}"]\n  (${long})\n   ((${long}))`, talk: `sequenceDiagram\n A->>B: wrap:${long}\n Note over A: wrap:${long}` };
  for (const [kind, text] of Object.entries({ ...TEXTS, ...full })) {
    const [old, now] = [14, 20].map((size) => { const r = renderMermaid(text, { size }); assert.ok(r.ok); return r; });
    assert.ok(Math.max(now.width / old.width, now.height / old.height) <= 20 / 14 + 0.01, `${kind} ${now.width / old.width} ${now.height / old.height}`);
  }
});

test('the words of a line: 0.7 of the boxes\', not below 14, nor above theirs; 14 picked is as none picked', () => {
  assert.deepEqual([10, 14, 18, 20, 36].map(lineWords), [10, 14, 14, 14, 25.2]);
  const old = place(FLOW), { labelSize: _was, ...none } = old, before = isDiagram(run([{ ...none, ...(({ width, height }) => ({ width, height, naturalWidth: width, naturalHeight: height }))(renderFlow(14, 'konai-font')) } as MermaidElement], [{ op: 'update', id: 'plan', set: { strokeWidth: 2 } }]).elements[0]);
  const shown = (el: MermaidElement) => paintMermaid(mermaidParts(drawnOf(el)).parts, el, '#ffffff');
  let el = before;
  for (const size of [18, 14]) el = isDiagram(run([el], [{ op: 'update', id: 'plan', set: { labelSize: size } }]).elements[0]);
  assert.equal(el.width, before.width);
  assert.deepEqual(shown(el), shown(before));
});

/** Words and boxes beyond the frame of a diagram (px); notes narrower than their words. */
function beyond(text: string, set: { size: number; font: string }): string[] {
  const drawn = renderMermaid(text, set);
  assert.ok(drawn.ok, drawn.ok ? '' : drawn.reason);
  const all = paintMermaid(mermaidParts(drawn).parts, createMermaidElement(text, drawn, 0, 0, Math.random, set), '#ffffff'), bad: string[] = [];
  for (const { type, part: p } of all) {
    if (type === 'shape' && p.form !== 'rect') continue;
    const wide = p.type === 'text' ? tableMeasure(p.text, p.size, set.font) : p.form === 'rect' ? p.width : 0;
    const x = p.type === 'text' ? p.x - (p.anchor === 'start' ? 0 : p.anchor === 'end' ? wide : wide / 2) : p.form === 'rect' ? p.x + p.dx : 0;
    const [top, bottom] = p.type === 'text' ? [p.y - p.size * 0.88, p.y + p.size * 0.37] : p.form === 'rect' ? [p.y + p.dy, p.y + p.dy + p.height] : [0, 0];
    if (x < -0.5 || top < -0.5 || x + wide > drawn.width + 0.5 || bottom > drawn.height + 0.5) bad.push(`out: ${p.type === 'text' ? p.text : p.role}`);
    if (p.type !== 'text' || p.thing?.section !== 'notes') continue;
    const [note] = all.flatMap((o) => (o.type === 'shape' && o.part.form === 'rect' && o.part.thing === p.thing ? [o.part] : []));
    if (!note || x < note.x + note.dx + 5 || x + wide > note.x + note.dx + note.width - 5) bad.push(`note: ${p.text}`);
  }
  return bad;
}

test('the notes of a sequence diagram hold their words, over one, two or three of its people or beside them', () => {
  const people = 'sequenceDiagram\n participant A as Alice\n participant B as Bob\n participant C as Carol\n A->>B: hi\n B->>C: x';
  for (const says of ['This talk is encrypted end to end', '在庫を確かめてから返事をする', '在庫を確かめてから返事をする、この文はとても長くて二人の間には収まりません']) for (const { id: font } of FONTS) for (const size of [18, 20, 36, 72]) {
    for (const where of ['over A,B', 'over C,B', 'over A,C', 'over B', 'left of A', 'right of C', 'right of A']) for (const text of [`${people}\n Note ${where}: ${says}`, `${people}\n loop 毎日\n Note ${where}: ${says}\n end`]) assert.deepEqual(beyond(text, { size, font }), [], `${font} ${size} ${where}`);
  }
  for (const said of ['%%{init: {"sequence": {"actorMargin": 60}}}%%\n', '---\nconfig:\n  sequence:\n    actorMargin: 60\n---\n']) assert.deepEqual(beyond(`${said}${people}\n Note over A,B: This talk is encrypted end to end`, { size: 20, font: 'konai-font' }), []);
  // What fits is not set further apart.
  const wide = (text: string): number => { const r = renderMermaid(text, { size: 20 }); assert.ok(r.ok); return r.width; };
  assert.equal(wide(`${people}\n Note over A,B: 短い`), wide(people));
});

test('long words of a line from a box to itself are in the frame', () => {
  const says = 'とても長い自分への矢印の言葉でおよそ三十字ほどあるものです。';
  for (const text of ['TD', 'LR', 'BT', 'RL'].map((d) => `flowchart ${d}\n a -->|${says}| a\n a --> b`).concat(`stateDiagram-v2\n a --> a : ${says}`, `stateDiagram-v2\n direction LR\n b --> a\n a --> a : ${says}`, `erDiagram\n A ||--o{ A : "${says}"`, `erDiagram\n direction LR\n B ||--o{ A : x\n A ||--o{ A : "${says}"`, `classDiagram\n A --> A : ${says}`, `classDiagram\n direction LR\n B --> A\n A "1" --> "many" A : ${says}`, `sequenceDiagram\n A->>B: x\n B->>B: ${says}`)) {
    for (const { id: font } of FONTS) for (const size of [18, 20, 36, 72]) assert.deepEqual(beyond(text, { size, font }), [], `${font} ${size} ${text}`);
  }
});

test('one that cannot be drawn keeps its box and takes the size for when it can', () => {
  const el: MermaidElement = { ...place(FLOW), code: 'flowchart LR\n a -->' }, next = isDiagram(applyStyleTo(el, { labelSize: 40 }));
  assert.deepEqual([next.labelSize, next.width, next.height, next.kind], [40, el.width, el.height, el.kind]);
});

// ---- Words in their boxes ----

const inside = (pts: readonly Point[], [x, y]: Point): boolean => {
  let is = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [a, b] = pts[i], [p, q] = pts[j]; if (b > y !== q > y && x < ((p - a) * (y - b)) / (q - b) + a) is = !is; }
  return is;
};
/** The closed outlines of a shape, in the diagram's px. */
function outlines({ part: p, d }: PaintedShape): Point[][] {
  const rings: Point[][] = p.form === 'rect' ? [[[p.x, p.y], [p.x + p.width, p.y], [p.x + p.width, p.y + p.height], [p.x, p.y + p.height]]]
    : p.form === 'ellipse' ? [Array.from({ length: 64 }, (_, i): Point => [p.cx + (p.width / 2) * Math.cos((i * Math.PI) / 32), p.cy + (p.height / 2) * Math.sin((i * Math.PI) / 32)])]
      : p.form === 'path' ? pathStrokes(d ?? p.d).filter((s) => s.closed).map((s) => flattenCurve(s.points, s.handles, true)) : p.form === 'polygon' ? [p.points] : [];
  return rings.map((s) => s.map(([x, y]): Point => [x + p.dx, y + p.dy]));
}

for (const [kind, text] of Object.entries(TEXTS)) {
  test(`${kind}: its words are in their boxes, whatever their size and font`, () => {
    for (const { id: font } of FONTS) for (const size of [undefined, 8, 14, 20, 28, 48, 72]) {
      const set = { ...(size === undefined ? {} : { size }), font }, drawn = renderMermaid(text, set), name = `${font} ${size}`;
      assert.ok(drawn.ok, drawn.ok ? '' : drawn.reason);
      const el = createMermaidElement(text, drawn, 0, 0, Math.random, set), all = paintMermaid(mermaidParts(drawn).parts, el, '#ffffff');
      let boxed = 0;
      for (const q of all) {
        if (q.type !== 'text') continue;
        const p = q.part, wide = tableMeasure(p.text, p.size, font), left = p.x - (p.anchor === 'start' ? 0 : p.anchor === 'end' ? wide : wide / 2);
        assert.ok(left > -0.5 && left + wide < drawn.width + 0.5 && p.y - p.size * 0.8 > -0.5 && p.y + p.size * 0.2 < drawn.height + 0.5, `${name}: ${p.text} is in the diagram`);
        if (/sequenceNumber/.test(p.role)) continue;
        const middle: Point = [left + wide / 2, p.y - p.size * 0.3];
        const boxes = all.filter((o): o is PaintedShape => o.type === 'shape' && o.part.thing === p.thing).flatMap(outlines).filter((ring) => inside(ring, middle));
        if (!boxes.length) continue;
        boxed++;
        // (A cartoon's "bang" has spikes: at the biggest its words' corners touch them.)
        const by = Math.max(0.5, wide * 0.04), corners: Point[] = [[left + by, p.y - p.size * 0.5], [left + wide - by, p.y - p.size * 0.5], [left + by, p.y - p.size * 0.1], [left + wide - by, p.y - p.size * 0.1]];
        assert.ok(boxes.some((ring) => corners.every((c) => inside(ring, c))), `${name}: ${p.text} is in its box`);
      }
      assert.ok(boxed >= 3, `${name}: ${boxed} words are in boxes`);
    }
  });
}

// ---- Bold and slanted in a part of a line ----

const words = (text: string): MermaidTextPart[] => { const r = renderMermaid(text, { size: 20 }); assert.ok(r.ok, r.ok ? '' : r.reason); return mermaidParts(r).parts.flatMap((p) => (p.type === 'text' ? [p] : [])); };
const look = (p: MermaidTextPart): string => p.runs.map((r) => `${r.bold ? 'b' : ''}${r.italic ? 'i' : ''}${r.underline ? 'u' : ''}[${r.text}]`).join('');

test('a line is told in runs: what is bold, slanted or underlined in it', () => {
  const flow = words('flowchart LR\n a["`は **b** と *s* だ`"] --> b["`**all** `"]\n b --> c[plain]');
  assert.deepEqual(flow.map(look), ['[は ]b[b][ と ]i[s][ だ]', 'b[all]', '[plain]']);
  assert.deepEqual(flow.map((p) => [p.text, p.bold, p.italic]), [['は b と s だ', false, false], ['all', true, false], ['plain', false, false]]);
  for (const p of flow) assert.equal(p.runs.map((r) => r.text).join(''), p.text);
  assert.ok(words('mindmap\n root\n  a["`one **two** six`"]').some((p) => look(p) === '[one ]b[two][ six]'));
  assert.ok(words('flowchart LR\n a["x <b>y</b> <u>z</u>"]').some((p) => look(p) === '[x ]b[y][ ]u[z]'));
  // A long one is broken: every line has its own.
  const long = words('flowchart LR\n a["`とても長い文章の中の **太い文字がずっと続いていく所** も折り返される`"]');
  assert.ok(long.length > 1 && long.some((p) => p.runs.length > 1));
  for (const p of long) assert.equal(p.runs.map((r) => r.text).join(''), p.text);
});
