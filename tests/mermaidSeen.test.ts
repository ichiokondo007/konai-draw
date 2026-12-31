// Whatever theme a Mermaid text names, whatever the paper and the fill picked for the boxes: each word, line, head and box
// is seen on what is right under it (core/mermaidPaint.ts). Worked out here anew from what is painted, in the order it is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flattenCurve } from '../src/core/bezier.ts';
import { loadMermaid, renderMermaid } from '../src/core/mermaidEngine.ts';
import { createMermaidElement } from '../src/core/mermaidElement.ts';
import { newMermaid } from '../src/core/mermaidLook.ts';
import { paintMermaid, WORDS_MIDDLE } from '../src/core/mermaidPaint.ts';
import type { Painted, PaintedShape } from '../src/core/mermaidPaint.ts';
import { fillCoverage } from '../src/core/look.ts';
import { mermaidParts } from '../src/core/mermaidParts.ts';
import type { MermaidPart } from '../src/core/mermaidParts.ts';
import { pathStrokes } from '../src/core/svgPath.ts';
import type { Point, StylePatch } from '../src/core/types.ts';
import { tableMeasure } from '../src/core/textWidth.ts';
import { BUILTIN_THEMES } from '../src/core/theme.ts';
import { applyStyleTo } from '../src/core/clipboard.ts';
import { contrast, inkOn, mixed } from '../src/core/warnings.ts';

const LEAST = 1.8;
const TEXTS: Record<string, string> = {
  flowchart: 'flowchart LR\n subgraph G[Gg]\n a[A] -->|in| b{B}\n subgraph H[Hh]\n c((C))\n end\n end\n b ==>|out| d[(D)]\n c -.-> d\n d --o e\n d --x f',
  sequence: 'sequenceDiagram\n autonumber\n actor U\n participant A\n participant B\n U->>+A: go\n A->>+B: x\n B->>B: self\n alt yes\n B-->>-A: y\n else no\n B-xA: z\n end\n Note right of A: n\n rect rgb(20,20,60)\n A->>+B: r\n loop L\n B-->>-A: s\n end\n Note over A,B: m\n end\n A-->>-U: end',
  er: 'erDiagram\n A ||--o{ B : has\n B }|..|{ C : of\n A { int id PK "key"\n string name }\n B { int id }',
  mindmap: 'mindmap\n root((R))\n  a[A]\n   b(B)\n   c))C((\n  d{{D}}\n   e',
  state: 'stateDiagram-v2\n [*] --> a\n state S {\n [*] --> x\n x --> y : in\n state I {\n z\n }\n }\n a --> S : go\n state f <<fork>>\n S --> f\n f --> k\n f --> m\n m --> [*]\n note right of a : hi',
  class: 'classDiagram\n namespace N {\n class A {\n +int x\n +go() void\n }\n }\n A <|-- B : is\n A *-- C\n A o-- D\n A ..> E\n note for A "nt"',
};
const THEMES = ['', 'default', 'forest', 'neutral', 'dark', 'neo', 'neo-dark', 'base'];
const PAPERS: [string, string][] = [['#ffffff', '#1e1e1e'], ['#16161e', '#ffffff']], FILLS = ['transparent', '#212529', '#a5d8ff', '#ffec99'];

function pointsOf({ part: p, d }: PaintedShape): Point[] {
  const list: Point[] = p.form === 'rect' ? [[p.x, p.y], [p.x + p.width, p.y], [p.x + p.width, p.y + p.height], [p.x, p.y + p.height]]
    : p.form === 'ellipse' ? [[p.cx - p.width / 2, p.cy], [p.cx + p.width / 2, p.cy], [p.cx, p.cy - p.height / 2], [p.cx, p.cy + p.height / 2]]
      : p.form === 'line' ? [[p.x1, p.y1], [p.x2, p.y2]] : p.form === 'path' ? pathStrokes(d ?? p.d).flatMap((s) => flattenCurve(s.points, s.handles, s.closed)) : p.points;
  return list.map(([x, y]) => [x + p.dx, y + p.dy]);
}
const named = (p: MermaidPart): string => `${p.thing?.section ?? ''} ${p.thing?.id ?? ''} ${p.role}`.trim();

/** What is not seen, but for the colours the text writes itself. */
function unseen(all: readonly Painted[], paper: string): string[] {
  const out: string[] = [], grounds: { l: number; t: number; r: number; b: number; color: string }[] = [];
  // (A line at the edge of a box, by a hair in it or out: either colour does.)
  const near = ([x, y]: Point): string[] => [-1.5, 1.5].map((by) => grounds.findLast((g) => x >= g.l - by && x <= g.r + by && y >= g.t - by && y <= g.b + by)?.color ?? paper);
  const seen = (color: string, at: readonly Point[]): boolean => at.every((q) => near(q).some((g) => (contrast(color, g) ?? 21) >= LEAST));
  for (const q of all) {
    if (q.type === 'text') {
      const { x, y, size, anchor } = q.part, wide = tableMeasure(q.part.text, size, 'konai-font'), left = x - (anchor === 'start' ? 0 : anchor === 'end' ? wide : wide / 2);
      if (!seen(q.color, [0.05, 0.2, 0.35, 0.5, 0.65, 0.8, 0.95].map((k): Point => [left + wide * k, y - size * WORDS_MIDDLE]))) out.push(`words ${q.part.text} ${q.color} (${named(q.part)})`);
      continue;
    }
    const points = pointsOf(q), xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
    if (!points.length) continue;
    const box = { l: Math.min(...xs), t: Math.min(...ys), r: Math.max(...xs), b: Math.max(...ys) }, middle: Point = [(box.l + box.r) / 2, (box.t + box.b) / 2];
    const direct = q.part.stroke?.said && !q.part.stroke.theme, isLine = q.fill === null && (q.part.form === 'line' || q.part.form === 'path' || q.part.form === 'polyline');
    if (isLine && q.stroke && !direct) {
      const along = points.slice(1).flatMap((b, i): Point[] => [0.1, 0.3, 0.5, 0.7, 0.9].map((k) => [points[i][0] + (b[0] - points[i][0]) * k, points[i][1] + (b[1] - points[i][1]) * k]));
      if (!seen(q.stroke, along)) out.push(`line ${q.stroke} (${named(q.part)})`);
    } else if (!isLine && !direct && !(q.paper && !q.stroke) && !(q.part.stroke === null && (q.role === 'box' || q.role === 'frame'))) {
      // (A box Mermaid gives no line — a table's row, a mind map's in some themes — has none to be seen by.)
      const at = /marker|arrowhead|sequenceNumber|state-|fork-join/.test(q.part.role) ? [middle] : points;
      if (!(q.stroke && seen(q.stroke, at)) && !(q.fill && seen(q.fill, at))) out.push(`shape ${q.stroke} ${q.fill} (${named(q.part)})`);
    }
    // (A fill of lines lets the paper through.)
    if (q.fill) grounds.push({ ...box, color: q.fillStyle === 'solid' ? q.fill : mixed(q.fill, paper, fillCoverage({ ...q, roughness: 1, strokeWidth: q.width, width: box.r - box.l, height: box.b - box.t })) });
  }
  return out;
}

for (const [kind, text] of Object.entries(TEXTS)) test(`${kind}: every word, line and box is seen, in each theme, on light and dark paper, whatever fill is picked`, async () => {
  const found: string[] = [];
  for (const theme of THEMES) {
    const code = theme ? `%%{init: {"theme":"${theme}"}}%%\n${text}` : text;
    await loadMermaid([code]);
    const drawn = renderMermaid(code);
    assert.ok(drawn.ok);
    const { parts } = mermaidParts(drawn), el = createMermaidElement(code, drawn, 0, 0);
    for (const [paper, strokeColor] of PAPERS) for (const backgroundColor of FILLS) {
      for (const what of new Set(unseen(paintMermaid(parts, { ...el, strokeColor, backgroundColor }, paper), paper))) found.push(`${theme || 'no theme'}, ${backgroundColor} on ${paper}: ${what}`);
    }
  }
  assert.deepEqual(found, []);
});

/** What a person picks in the panel over a theme. */
const PICKS: StylePatch[] = [{}, { strokeColor: '#e03131' }, { strokeColor: '#1e1e1e', backgroundColor: '#212529' }, { backgroundColor: '#ffec99', fillStyle: 'solid', strokeWidth: 4 }, { backgroundColor: '#a5d8ff', fillStyle: 'pencil', fillDensity: 1, strokeWidth: 1 }, { backgroundColor: 'transparent' }];
for (const [kind, text] of Object.entries(TEXTS)) test(`${kind}: seen in each theme of konai's, with what is picked in the panel over it, on light and dark paper`, async () => {
  const found: string[] = [];
  for (const own of ['', 'default', 'dark']) {
    const code = own ? `%%{init: {"theme":"${own}"}}%%\n${text}` : text;
    await loadMermaid([code]);
    const drawn = renderMermaid(code);
    assert.ok(drawn.ok);
    const { parts } = mermaidParts(drawn), el = createMermaidElement(code, drawn, 0, 0);
    for (const theme of BUILTIN_THEMES) for (const [paper] of PAPERS) for (const pick of PICKS) {
      // (A line colour that is not seen on the paper stays as picked, as a shape's does.)
      if (pick.strokeColor && inkOn(paper, pick.strokeColor) !== pick.strokeColor) continue;
      const styled = applyStyleTo(newMermaid(el, theme, (c) => inkOn(paper, c)), pick);
      for (const what of new Set(unseen(paintMermaid(parts, styled, paper), paper))) found.push(`${own || 'no theme'}, ${theme.id}, ${JSON.stringify(pick)} on ${paper}: ${what}`);
    }
  }
  assert.deepEqual(found.slice(0, 20), [], `${found.length}`);
});
