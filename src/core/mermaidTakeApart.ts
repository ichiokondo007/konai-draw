// A Mermaid diagram taken apart as it is seen: what Mermaid drew (mermaidParts.ts), as it is painted
// (mermaidPaint.ts) → konai's own boxes, frames, lines and texts, each where it stood, at the diagram's scale and
// turn, called by its name in the text (`key`; a line's "from>to") and tied to each other. For state and class
// diagrams, and for the texts of the other kinds that konai's own reading (mermaidShapes.ts) refuses. Pure, no DOM;
// Mermaid itself is not used.
// See docs/superpowers/specs/2026-12-31-mermaid-rebuild-design.md §7.
import { isLinear, shareOnLine, sidePoint, throughPoints, updateBoundArrows } from './bindings.ts';
import { LINE_HEIGHT, createElement, measureText, pointsExtent, randomId } from './elements.ts';
import type { MeasureFn, Rng } from './elements.ts';
import { DEFAULT_FONT } from './fonts.ts';
import { withoutClosingRepeats } from './freeshape.ts';
import { LABEL_PADDING, canHoldLabels, labelColor, lineLabelLayout } from './labels.ts';
import { MAX_PX_SCALE, cornerPatch, withCorner } from './look.ts';
import { WORDS_MIDDLE, inkForBoth, releasedFill, releasedWidth } from './mermaidPaint.ts';
import type { Painted, PaintedShape } from './mermaidPaint.ts';
import type { MermaidShapePart, MermaidTextPart, MermaidThing } from './mermaidParts.ts';
import { centerOf, normalizeAngle, rotateElements } from './rotate.ts';
import { SIDES, outward } from './route.ts';
import { isKey } from './scene.ts';
import { pathStrokes } from './svgPath.ts';
import type { PathStroke } from './svgPath.ts';
import type { Arrowhead, Binding, Box, DrawElement, ElementStyle, LinearElement, MermaidElement, Point, ShapeElement, TextElement } from './types.ts';

export interface TakenApart {
  elements: DrawElement[];
  /** What the picture had and the shapes have not: one line each. */
  notes: string[];
  /** Names of the text that could not be keys as they are, and what they became. */
  names: [string, string][];
}

/** A side's and a corner's label is this much its shape's labelSize (labels.ts). */
const EDGE_SCALE = 0.7;
/** A label may be written this much smaller to stay on its lines; else its words stand as texts of their own. */
const SHRINK = 0.75;
/** How far a line's end may lie from the box its text names, and from one it is only near, in the diagram's px. */
const NAMED_REACH = 40, NEAR = 10;
/** Said when words, or their shape's line, are in another colour than they were seen in. */
export const STYLED_WORDS = 'bold, slanted and underlined words';
/** Whether a line has words of a look that konai's texts do not have. (All of a mind map's root is bold in Mermaid's own themes.) */
export const styledWords = (t: MermaidTextPart): boolean => t.runs.length > 1 || (!t.role.includes('mindmap') && (t.bold || t.italic || t.underline));
export const ONE_COLOUR = 'words in another colour than the line of their shape (both are in one now)';
/** How many of each end of a relation: the ends' marks in words (konai's lines have no such marks). */
const CARDINALITY: Readonly<Record<string, string>> = { onlyOne: '1', zeroOrOne: '0..1', oneOrMore: '1..*', zeroOrMore: '0..*' };

const has = (classes: string, name: string): boolean => classes.split(' ').includes(name);
const union = (boxes: readonly Box[]): Box => {
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  return { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y };
};
const boxOfPoints = (points: readonly Point[]): Box => { const e = pointsExtent(points); return { x: e.minX, y: e.minY, width: e.maxX - e.minX, height: e.maxY - e.minY }; };
/** How far a point is outside a box (0 in it), and from its outline. */
const outside = (b: Box, [x, y]: Point): number => Math.hypot(Math.max(b.x - x, 0, x - b.x - b.width), Math.max(b.y - y, 0, y - b.y - b.height));
const offOutline = (b: Box, p: Point): number => outside(b, p) || Math.min(p[0] - b.x, b.x + b.width - p[0], p[1] - b.y, b.y + b.height - p[1]);
const overlap = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
/** Whether the way through `points` runs over a box (looked at every 2 px). */
export const runsOver = (points: readonly Point[], b: Box): boolean => points.slice(1).some((q, i) => {
  const p = points[i], n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 2) || 1;
  return Array.from({ length: n + 1 }, (_, k): Point => [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]).some((at) => outside(b, at) === 0);
});

/** A name of Mermaid's as a key: its spaces and > closed up; undefined when nothing is left of it. */
function keyOf(name: string): string | undefined {
  const key = name.trim().replace(/[\s>]+/g, '_').slice(0, 64);
  return isKey(key) ? key : undefined;
}
/** What a mark names: n:Idle, s:Running, p:user, i:bar → the id; anything else (note:1, f:loop#1) as it is, but for a member's m: and a:. */
const nameOf = (mark: string): string => mark.replace(/^[nspimaf]:/, '');
/** The two ends a line's mark names. */
function endsOf(mark: string | null): [string, string] | null {
  const m = /^[em]:(.+?)>(.+?)(?:#\d+)?$/.exec(mark ?? '');
  return m ? [m[1], m[2]] : null;
}

/** A shape's figure in the drawing (at the element's place and scale, unturned). */
type Figure = { form: 'rect'; box: Box; radius: number } | { form: 'ellipse'; box: Box } | { form: 'strokes'; strokes: PathStroke[]; box: Box };
/** A part with what it is drawn with. */
type Shape = MermaidShapePart & { paint: PaintedShape };
type Text = MermaidTextPart & { color: string; on: readonly string[] };
/** Consecutive lines of one text. */
interface Words { text: string; size: number; color: string; anchor: MermaidTextPart['anchor']; x: number; /** The middle of the block, across. */ y: number; first: Text; mark: string | null }
/** What lines are tied to: a box, a frame, a lifeline — by the name the text gives it. */
interface Holder { name: string; el: DrawElement; frame: boolean }

/** `el` as the shapes it shows. `drawn`: its text drawn, as it is painted on `paper` (the drawing's ground). */
export function takeApart(drawn: { width: number; height: number; painted: readonly Painted[] }, el: MermaidElement, options: { paper: string; measure: MeasureFn; rng: Rng }): TakenApart {
  const { paper, measure, rng } = options, font = el.labelFont ?? DEFAULT_FONT;
  const parts = { width: drawn.width, height: drawn.height, parts: drawn.painted.map((q): Shape | Text => (q.type === 'text' ? { ...q.part, color: q.color, on: q.on } : { ...q.part, ...(q.d !== undefined && q.part.form === 'path' ? { d: q.d } : {}), paint: q } as Shape)) };
  const scale = Math.min(el.width / parts.width, el.height / parts.height);
  // (The fixed px of konai's shapes, as much bigger or smaller; exactly 1:1 they are as they are.)
  const px = Math.abs(scale - 1) < 1e-6 ? 1 : Math.min(MAX_PX_SCALE, scale), padding = LABEL_PADDING * px, own = px === 1 ? {} : { pxScale: px };
  const left = el.x + (el.width - parts.width * scale) / 2, top = el.y + (el.height - parts.height * scale) / 2;
  const at = ([x, y]: Point, dx = 0, dy = 0): Point => [left + (x + dx) * scale, top + (y + dy) * scale];
  const placed = (b: Box, dx: number, dy: number): Box => { const [x, y] = at([b.x, b.y], dx, dy); return { x, y, width: b.width * scale, height: b.height * scale }; };

  const out: DrawElement[] = [];
  const notes = new Set<string>();
  const keys = new Set<string>();
  const holders: Holder[] = [], lifelines: Holder[] = [];
  const changed: [string, string][] = [];
  /** A second node of a name in a mind map is name@2 in Mermaid's marks: name-2, as konai's reading has it. */
  const second = parts.parts.some((p) => p.thing?.section === 'mindmap-nodes') ? /@(\d+)$/ : null;
  const named = <T extends DrawElement>(made: T, name: string | undefined): T => {
    const plain = name === undefined ? undefined : keyOf(second ? name.replace(second, '-$1') : name);
    if (name === undefined || plain === undefined) return made;
    let key = plain;
    for (let n = 2; keys.has(key); n++) key = `${plain.slice(0, 60)}-${n}`;
    keys.add(key);
    // (What is called after a thing — its title, its lifeline — goes with its name.)
    if (key !== name && !/#|\.(life|end)$/.test(name)) changed.push([second ? name.replace(second, '') : name, key]);
    return { ...made, key };
  };
  const inGroup = <T extends DrawElement>(made: T, group: string | null): T => (group === null ? made : { ...made, groupIds: [group] });

  // ---- Colours ----

  const styleOf = ({ paint: q }: Shape): Partial<ElementStyle> => ({
    strokeColor: q.stroke ?? 'transparent', backgroundColor: q.fill ?? 'transparent', fillStyle: q.fillStyle,
    ...(q.fillDensity === undefined ? {} : { fillDensity: q.fillDensity }), ...(q.fillAngle === undefined ? {} : { fillAngle: q.fillAngle }),
    opacity: el.opacity, roughness: el.roughness, rounded: false, strokeStyle: q.dash, strokeWidth: releasedWidth(q) || Math.max(0.5, el.strokeWidth * Math.min(1, scale)),
  });
  /** The colour of a shape that has these words as its own, in its line's colour; null: they are to stand by themselves. */
  const inkWith = (p: Shape, words: readonly Words[], on?: readonly string[]): string | null => {
    const ink = inkForBoth(p.paint, words.map((w) => ({ color: w.color, on: w.first.on, part: w.first })), on);
    if (ink !== null && (ink !== (p.paint.stroke ?? 'transparent') || words.some((w) => w.color !== labelColor({ strokeColor: ink })))) notes.add(ONE_COLOUR);
    return ink;
  };

  // ---- Shapes and words, one by one ----

  function figure(p: Shape): Figure | null {
    const strokes = (list: PathStroke[]): Figure | null => {
      const set = list.map((s): PathStroke => ({ points: s.points.map((q) => at(q, p.dx, p.dy)), closed: s.closed, ...(s.handles ? { handles: s.handles.map((h) => h && [h[0] * scale, h[1] * scale, h[2] * scale, h[3] * scale] as const).map((h) => h && [...h]) } : {}) }));
      return set.length ? { form: 'strokes', strokes: set, box: boxOfPoints(set.flatMap((s) => s.points)) } : null;
    };
    switch (p.form) {
      case 'rect': return { form: 'rect', box: placed(p, p.dx, p.dy), radius: p.radius * scale };
      case 'ellipse': return { form: 'ellipse', box: placed({ x: p.cx - p.width / 2, y: p.cy - p.height / 2, width: p.width, height: p.height }, p.dx, p.dy) };
      case 'line': return strokes([{ points: [[p.x1, p.y1], [p.x2, p.y2]], closed: false }]);
      case 'polygon': case 'polyline': return p.points.length > 1 ? strokes([{ points: withoutClosingRepeats(p.points), closed: p.form === 'polygon' }]) : null;
      case 'path': return strokes(pathStrokes(p.d));
    }
  }
  const closed = (f: Figure): boolean => f.form !== 'strokes' || f.strokes[0].closed;

  function boxShape(type: ShapeElement['type'], b: Box, p: Shape, radius = 0): ShapeElement {
    const made = { ...createElement(type, b.x, b.y, styleOf(p), rng), width: b.width, height: b.height, seed: p.seed, ...own };
    return radius > 0.5 * px && type === 'rectangle' ? withCorner(made, cornerPatch(Math.min(200, radius))) : made;
  }
  /** A line through these points (scene), its curves kept. */
  function lineThrough(type: 'line' | 'arrow', s: PathStroke, style: Partial<ElementStyle>, seed: number): LinearElement {
    const points = s.closed ? [...s.points, s.points[0]] : s.points;
    const line = { ...createElement(type, points[0][0], points[0][1], { ...style, backgroundColor: 'transparent' }, rng), seed, ...own };
    const made = throughPoints(line, points);
    if (!s.handles) return { ...made, corners: points.length > 2 ? 'round' : 'sharp' };
    return { ...made, route: 'curve', handles: [...s.handles, ...(s.closed ? [null] : [])] };
  }
  /** A closed outline: a diamond when it is one, else a freeshape. */
  function outlined(s: PathStroke, b: Box, p: Shape): DrawElement {
    const area = Math.abs(s.points.reduce((sum, [x, y], i) => { const [nx, ny] = s.points[(i + 1) % s.points.length]; return sum + x * ny - nx * y; }, 0)) / 2;
    const near = (x: number, y: number): boolean => s.points.some((q) => Math.hypot(q[0] - x, q[1] - y) < Math.min(b.width, b.height) * 0.1);
    if (Math.abs(area / (b.width * b.height) - 0.5) < 0.06 && near(b.x + b.width / 2, b.y) && near(b.x, b.y + b.height / 2)) return boxShape('diamond', b, p);
    const [ox, oy] = s.points[0], points = s.points.map(([x, y]): Point => [x - ox, y - oy]);
    const shape = { ...createElement('freeshape', ox, oy, styleOf(p), rng), points, width: b.width, height: b.height, seed: p.seed, ...own };
    return s.handles ? { ...shape, form: 'curve', handles: [...s.handles] } : { ...shape, form: 'straight', handPoints: points.map((q): Point => [...q]) };
  }
  /** A shape as elements: usually one; a path of several strokes, one each. */
  function shapes(p: Shape, f: Figure): DrawElement[] {
    if (f.form !== 'strokes') return [boxShape(f.form === 'rect' ? 'rectangle' : 'ellipse', f.box, p, f.form === 'rect' ? f.radius : 0)];
    return f.strokes.filter((s) => s.points.length > 1).map((s) => (s.closed && s.points.length > 2 ? outlined(s, boxOfPoints(s.points), p) : lineThrough('line', s, styleOf(p), p.seed)));
  }

  /** The lines of words put together where one text goes on over several. */
  function wordsOf(texts: readonly Text[]): Words[] {
    const blocks: Text[][] = [];
    for (const t of texts) {
      const last = blocks.at(-1)?.at(-1);
      const goes = last && last.mark === t.mark && last.color === t.color && last.role === t.role && last.anchor === t.anchor && last.size === t.size && Math.abs(last.x - t.x) < 0.5 && Math.abs(t.y - last.y - t.size * LINE_HEIGHT) < 1;
      if (goes) blocks.at(-1)?.push(t); else blocks.push([t]);
    }
    return blocks.map((b): Words => {
      const [x, y] = at([b[0].x, (b[0].y + b[b.length - 1].y) / 2 - b[0].size * WORDS_MIDDLE]);
      return { text: b.map((t) => t.text).join('\n'), size: b[0].size * scale, color: b[0].color, anchor: b[0].anchor, x, y, first: b[0], mark: b[0].mark };
    });
  }
  
  function textElement(w: Words): TextElement {
    const t: TextElement = { ...createElement('text', 0, 0, { strokeColor: w.color, opacity: el.opacity }, rng), text: w.text, fontSize: w.size, fontFamily: font, textAlign: w.anchor === 'middle' ? 'center' : w.anchor === 'end' ? 'right' : 'left' };
    const size = measureText(t, measure);
    return { ...t, ...size, x: w.x - (w.anchor === 'middle' ? size.width / 2 : w.anchor === 'end' ? size.width : 0), y: w.y - size.height / 2 };
  }
  /** What the words' looks said, that konai's texts do not have. */
  function looks(texts: readonly MermaidTextPart[]): void {
    for (const t of texts) {
      if (has(t.role, 'member') && t.runs.length === 1) {
        if (t.underline) notes.add('the line under static members');
        if (t.italic) notes.add('the slant of abstract members');
      } else if (styledWords(t) && (t.runs.length > 1 || !has(t.role, 'title'))) notes.add(STYLED_WORDS);
    }
  }

  // ---- The things of the diagram ----

  interface Thing { thing: MermaidThing | null; shapes: Shape[]; texts: Text[] }
  const things: Thing[] = [];
  const byThing = new Map<MermaidThing, Thing>();
  for (const p of parts.parts) {
    let t = p.thing ? byThing.get(p.thing) : undefined;
    if (!t) {
      things.push(t = { thing: p.thing, shapes: [], texts: [] });
      if (p.thing) byThing.set(p.thing, t);
    }
    if (p.type === 'text') t.texts.push(p); else t.shapes.push(p);
  }
  const sectionOf = (t: Thing): string => t.thing?.section ?? '';
  const isEdge = (t: Thing): boolean => /\b(edgePaths|mindmap-edges|messages)\b/.test(sectionOf(t));
  const isEdgeWords = (t: Thing): boolean => has(sectionOf(t), 'edgeLabels');

  /** A box: its outline with its words in it, or — a class, a table — an outline with its lines and words, one group. */
  function putBox(t: Thing, name: string | undefined, group: string | null = null): Holder | null {
    looks(t.texts);
    const figures = t.shapes.flatMap((p) => { const f = figure(p); if (!f) notes.add('a shape that could not be read'); return f ? [{ p, f }] : []; });
    const words = wordsOf(t.texts);
    const areaOf = ({ f }: { f: Figure }): number => (closed(f) ? f.box.width * f.box.height : 0);
    // (Of two as big — a table's outline, drawn again with its rows' lines — the first: the ground, under the rest.)
    const main = figures.reduce<(typeof figures)[number] | null>((best, x) => (areaOf(x) > (best ? areaOf(best) * 1.01 : 0) ? x : best), null);
    const rest = figures.flatMap((x): DrawElement[] => {
      if (!main || x === main) return [];
      const same = (b: Box): boolean => Math.abs(b.x - main.f.box.x) + Math.abs(b.y - main.f.box.y) + Math.abs(b.width - main.f.box.width) + Math.abs(b.height - main.f.box.height) < px;
      // The outline drawn once more adds nothing.
      const f: Figure = x.f.form === 'strokes' ? { ...x.f, strokes: x.f.strokes.filter((s) => !(s.closed && same(boxOfPoints(s.points)))) } : x.f;
      return shapes(x.p, f);
    });
    const [body = null] = main ? shapes(main.p, main.f) : [];
    const lines = main ? rest : figures.flatMap(({ p, f }) => shapes(p, f));
    if (!body) {
      // No outline: its words (and lines) alone.
      const all: DrawElement[] = [...lines, ...words.map((w) => textElement(w))];
      const g = group ?? (all.length > 1 ? randomId(rng) : null);
      out.push(...all.map((e, i) => inGroup(i ? e : named(e, name), g)));
      return null;
    }
    const b = main!.f.box;
    // One text in the middle is the shape's label, if it stays on its lines there.
    const [only] = words, widest = only ? Math.max(...only.text.split('\n').map((l) => measure(l, only.size, font))) : 0;
    const room = (b.width - 2 * padding - 0.5 * px) / (widest || 1);
    const centred = words.length === 1 && only.anchor === 'middle' && Math.abs(only.x - b.x - b.width / 2) < 2 * scale && Math.abs(only.y - b.y - b.height / 2) < 2 * scale;
    const ink = centred && room >= SHRINK && canHoldLabels(body) ? inkWith(main!.p, words) : null, labelled = ink !== null;
    let box: DrawElement = body;
    if (ink !== null) lines.forEach((e, i) => { if (e.strokeColor === body.strokeColor) lines[i] = { ...e, strokeColor: ink }; });
    if (ink !== null && canHoldLabels(body)) box = { ...body, strokeColor: ink, labels: { center: only.text }, labelSize: Math.min(only.size, only.size * room), labelFont: font };
    box = named(box, name);
    const texts = labelled ? [] : words.map((w) => {
      const row = w.first.role.includes('attribute-');
      const mine = row ? (w.first.role.includes('attribute-name') && name !== undefined ? `${name}#${w.text}` : undefined) : w.mark !== (t.thing?.mark ?? null) && w.mark !== null ? nameOf(w.mark) : has(w.first.role, 'title') && name !== undefined ? `${name}#title` : undefined;
      return named(textElement(w), mine);
    });
    const g = group ?? (lines.length + texts.length ? randomId(rng) : null);
    out.push(...[box, ...lines, ...texts].map((e) => inGroup(e, g)));
    const holder: Holder = { name: name ?? '', el: out[out.length - 1 - lines.length - texts.length], frame: false };
    holders.push(holder);
    return holder;
  }

  /** A state with states in it, a namespace, a box round actors: a frame, its title at its top left. */
  function putFrame(t: Thing, name: string | undefined): void {
    looks(t.texts);
    const all = t.shapes.flatMap((p) => { const f = figure(p); return f ? [{ p, f }] : []; });
    const figures = all.filter(({ f }) => closed(f));
    if (!figures.length) return;
    const b = union(figures.map(({ f }) => f.box)), [outer] = figures, ground = figures.findLast(({ p }) => p.paint.fill !== null)?.p ?? outer.p;
    const words = wordsOf(t.texts), ink = inkWith(outer.p, words), title = ink !== null ? words.map((w) => w.text).join('\n') : '';
    const frame = boxShape('rectangle', b, { ...outer.p, paint: { ...ground.paint, stroke: outer.p.paint.stroke, width: outer.p.paint.width, dash: outer.p.paint.dash } }, outer.f.form === 'rect' ? outer.f.radius : 0);
    const made = named({ ...frame, ...(ink === null ? {} : { strokeColor: ink }), backgroundColor: releasedFill(outer.p.paint, ground.paint.fill, ground.paint.paper), ...(title ? { labels: { topLeft: title }, labelSize: words[0].size / EDGE_SCALE, labelFont: font } : {}) }, name);
    // (The lines between the parts of a state that run side by side.)
    const lines: DrawElement[] = [...all.filter(({ f }) => !closed(f)).flatMap(({ p, f }) => shapes(p, f)), ...(title ? [] : words.map((w) => named(textElement(w), name === undefined ? undefined : `${name}#title`)))], group = lines.length ? randomId(rng) : null;
    out.push(...[made, ...lines].map((e) => inGroup(e, group)));
    holders.push({ name: name ?? '', el: made, frame: true });
  }

  /** An actor of a sequence: its box at the top, its lifeline under it, its box at the bottom — one group. */
  function putActor(t: Thing, name: string): void {
    const group = randomId(rng);
    const of = (which: string): Thing => ({ thing: t.thing, shapes: t.shapes.filter((p) => has(p.role, which)), texts: t.texts.filter((p) => has(p.role, which)) });
    const box = (which: string, key: string): DrawElement | null => {
      const mine = of(which);
      if (!mine.shapes.length) return null;
      if (!mine.shapes.some((p) => has(p.role, 'actor-man'))) return putBox(mine, key, group)?.el ?? null;
      // A figure of lines: konai's person, its name under it.
      const words = wordsOf(mine.texts), b = union(mine.shapes.flatMap((p) => { const f = figure(p); return f ? [f.box] : []; }));
      const size = words[0]?.size ?? 14 * scale, wide = Math.max(b.width, 48 * scale, ...words.flatMap((w) => w.text.split('\n').map((l) => measure(l, w.size, font) + 2 * padding + px)));
      const tall = Math.max(b.height, ...words.map((w) => w.y + (w.text.split('\n').length * size * LINE_HEIGHT) / 2 - b.y));
      const body = mine.shapes.find((p) => p.form === 'ellipse') ?? mine.shapes[0], own = inkWith(body, words, body.paint.fill === null || body.paint.paper ? undefined : [body.paint.ground ?? body.paint.fill]);
      const person: ShapeElement = { ...boxShape('rectangle', { x: b.x + b.width / 2 - wide / 2, y: b.y, width: wide, height: tall }, body), ...(own === null ? {} : { strokeColor: own }), shape: 'person', ...(words.length && own !== null ? { labels: { center: words.map((w) => w.text).join('\n') }, labelSize: size, labelFont: font } : {}) };
      const made = inGroup(named(person, key), group);
      out.push(made, ...(own !== null ? [] : words.map((w) => inGroup(textElement(w), group))));
      holders.push({ name: key, el: made, frame: false });
      return made;
    };
    const first = box('actor-top', name);
    const life = t.shapes.find((p) => has(p.role, 'actor-line')), f = life ? figure(life) : null;
    if (life && f?.form === 'strokes') {
      const line = inGroup(named(lineThrough('line', f.strokes[0], styleOf(life), life.seed), `${name}.life`), group);
      const tied: LinearElement = first ? { ...line, startBinding: { elementId: first.id, side: 'bottom', at: 0.5 } } : line;
      const led = updateBoundArrows(first ? [first, tied] : [tied]).at(-1) ?? tied;
      out.push(led);
      lifelines.push({ name, el: led, frame: false });
    }
    box('actor-bottom', `${name}.end`);
  }

  // Boxes, frames and lifelines first (the lines are tied to them), each thing in its own place in the order.
  /** Where the labels of lines were seen. */
  const seen = new Map<string, Point>();
  const slots: DrawElement[][] = things.map((t) => {
    const from = out.length, name = t.thing?.mark ? nameOf(t.thing.mark) : undefined, section = sectionOf(t);
    if (isEdge(t) || isEdgeWords(t)) return [];
    if (!t.thing) {
      for (const p of t.shapes) { const f = figure(p); if (f) out.push(...shapes(p, f)); else notes.add('a shape that could not be read'); }
      looks(t.texts);
      out.push(...wordsOf(t.texts).map((w) => textElement(w)));
    } else if (has(section, 'clusters') || has(section, 'boxes')) putFrame(t, name);
    else if (has(section, 'participants')) putActor(t, name ?? t.thing.id);
    else if (has(section, 'fragments')) {
      // A loop, an alternative: its four sides one frame.
      const sides = t.shapes.filter((p) => p.role === 'loopLine'), boxes = sides.flatMap((p) => { const f = figure(p); return f ? [f.box] : []; });
      const group = randomId(rng);
      if (boxes.length) out.push(inGroup(named({ ...boxShape('rectangle', union(boxes), { ...sides[0], paint: { ...sides[0].paint, fill: null } }) }, name), group));
      putBox({ ...t, shapes: t.shapes.filter((p) => p.role !== 'loopLine') }, boxes.length ? undefined : name, group);
    } else putBox(t, name);
    return out.splice(from);
  });

  // ---- Lines ----

  /** The group a box is in, made when it has none: a line from it to itself goes with it. */
  const groupOf = (holder: Holder): string => {
    const now = slots.flat().find((e) => e.id === holder.el.id), had = now?.groupIds?.[0];
    if (had) return had;
    const group = randomId(rng);
    for (const s of slots) s.forEach((e, i) => { if (e.id === holder.el.id) s[i] = inGroup(e, group); });
    return group;
  };
  /** The holder a line's end is on: the one its text names, near enough (of several, the nearest); else one whose outline it touches. */
  function holderAt(p: Point, name: string | undefined, line: boolean): Holder | null {
    const pool = line && lifelines.length ? lifelines : holders;
    const far = (h: Holder): number => (isLinear(h.el) ? Math.abs(p[0] - h.el.x) : outside(h.el, p));
    const nearest = (list: readonly Holder[], by: (h: Holder) => number, reach: number): Holder | null => {
      let best: Holder | null = null, least = reach * scale;
      for (const h of list) { const d = by(h); if (d < least || (d === least && best?.frame)) { best = h; least = d; } }
      return best;
    };
    return (name === undefined ? null : nearest(pool.filter((h) => h.name === name || h.name.startsWith(`${name}@`)), far, NAMED_REACH))
      ?? nearest(pool, (h) => (isLinear(h.el) ? far(h) : offOutline(h.el, p)), NEAR);
  }
  /** The end at `p`, coming from `next`, tied to the holder there. */
  function tie(h: Holder, p: Point, next: Point): Binding {
    if (isLinear(h.el)) return { elementId: h.el.id, at: shareOnLine(h.el, p) };
    const b = h.el, length = Math.hypot(next[0] - p[0], next[1] - p[1]) || 1;
    let best: { side: (typeof SIDES)[number]; at: number } = { side: 'top', at: 0.5 }, least = Infinity;
    for (const side of SIDES) {
      const upright = side === 'top' || side === 'bottom';
      const share = Math.round(Math.min(1, Math.max(0, upright ? (p[0] - b.x) / (b.width || 1) : (p[1] - b.y) / (b.height || 1))) * 1000) / 1000;
      const q = sidePoint(b as Parameters<typeof sidePoint>[0], side, share, 0), [ox, oy] = outward(side);
      // Where two sides are as near (a corner, a diamond's edge), the one the line leaves by.
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]) - scale * ((next[0] - p[0]) * ox + (next[1] - p[1]) * oy) / length;
      if (d < least) { best = { side, at: share }; least = d; }
    }
    return { elementId: b.id, ...best };
  }

  /** The ways of the lines, and the counts set beside their ends so far: what the next count is not to lie on. */
  const ways = things.filter(isEdge).flatMap((t) => { const f = t.shapes.length ? figure(t.shapes[0]) : null; return f?.form === 'strokes' ? [f.strokes[0].points] : []; });
  const counted: Box[] = [];
  things.forEach((t, i) => {
    if (!isEdge(t) || !t.thing || !t.shapes.length) return;
    const isHead = (p: Shape): boolean => /\b(marker|arrowhead)\b/.test(p.role), numbered = (p: { role: string }): boolean => p.role.includes('sequenceNumber');
    const way = t.shapes.find((p) => !isHead(p) && !numbered(p)), f = way ? figure(way) : null;
    if (!way || f?.form !== 'strokes') return;
    const [stroke] = f.strokes, first = stroke.points[0], last = stroke.points[stroke.points.length - 1];
    const heads: Record<'start' | 'end', Arrowhead | null> = { start: null, end: null }, many: { end: 'start' | 'end'; text: string }[] = [];
    let ring: { end: 'start' | 'end'; p: Shape; f: Figure } | null = null;
    for (const p of t.shapes.filter(isHead)) {
      const g = figure(p);
      if (!g) continue;
      const [cx, cy] = [g.box.x + g.box.width / 2, g.box.y + g.box.height / 2];
      const end = Math.hypot(cx - first[0], cy - first[1]) < Math.hypot(cx - last[0], cy - last[1]) ? 'start' : 'end';
      const card = Object.keys(CARDINALITY).find((k) => has(p.role, k));
      if (card) {
        if (!many.some((m) => m.end === end)) many.push({ end, text: CARDINALITY[card] });
        continue;
      }
      if (has(p.role, 'lollipop')) { ring = { end, p, f: g }; continue; }
      const kind = ['extension', 'composition', 'aggregation'].find((k) => has(p.role, k));
      if (kind) notes.add('the open triangles and the diamonds of the line ends (drawn as filled triangles)');
      const solid = g.form === 'strokes' && g.strokes[0].closed && p.paint.fill !== null && !p.paint.paper, corners = g.form === 'strokes' ? g.strokes[0].points.length : 0;
      if (!kind && !solid) notes.add('the round and crossed line ends (drawn as arrows)');
      heads[end] = kind || (solid && corners === 3) ? 'triangle' : 'arrow';
    }

    const said = endsOf(t.thing.mark), child = /^edge:n:(.+)$/.exec(t.thing.id)?.[1];
    const isMessage = has(sectionOf(t), 'messages');
    const loose = ring as { end: 'start' | 'end' } | null;
    const from = loose?.end === 'start' ? null : holderAt(first, said?.[0], isMessage), to = loose?.end === 'end' ? null : holderAt(last, said?.[1] ?? child, isMessage);
    // A line's label, the counts at its ends, its number.
    const own = things.filter((x) => isEdgeWords(x) && x.thing?.id === t.thing?.id && !has(x.thing?.kind ?? '', 'edgeTerminals'));
    const label = wordsOf([...own.flatMap((x) => x.texts), ...t.texts.filter((p) => !numbered(p))]), number = t.texts.find(numbered);
    looks([...own.flatMap((x) => x.texts), ...t.texts]);
    const words = `${number ? `${number.text}. ` : ''}${label.map((w) => w.text).join('\n')}`.trim();

    const type = heads.start || heads.end || said && isMessage ? 'arrow' : 'line';
    const self = !!from && from.el.id === to?.el.id;
    let line: LinearElement = lineThrough(type, stroke, styleOf(way), way.seed);
    // (A line's label is in its colour: words in another stand by themselves.)
    const ink = words && !self ? inkWith(way, label) : null, mine = ink !== null;
    line = { ...line, ...(ink === null ? {} : { strokeColor: ink }), startArrowhead: heads.start, endArrowhead: heads.end, arrowheadSize: 'small',
      ...(words && !self && mine ? { label: words, labelSide: isMessage ? 'beside' : 'on', labelSize: (label[0]?.size ?? 14 * scale), labelFont: font } : {}) };
    if (words && !self && mine && !isMessage && label.length) seen.set(line.id, [label[0].x, label[0].y]);
    if (self && from) line = inGroup(line, groupOf(from));
    else {
      line = { ...line, startBinding: from ? tie(from, first, stroke.points[1]) : null, endBinding: to ? tie(to, last, stroke.points[stroke.points.length - 2]) : null };
    }
    const key = t.thing.mark ? nameOf(t.thing.mark.replace(/^e:/, '')) : from?.name && to?.name ? `${from.name}>${to.name}` : undefined;
    line = lineNamed(line, key);
    slots[i] = [line];
    if (ring) {
      // An interface: its ring an ellipse by its name, which the line is tied to, its words with it.
      const { end, p, f: g } = ring, name = said?.[end === 'start' ? 0 : 1] ?? '';
      const at1 = things.findIndex((x) => x.thing?.mark === `i:${name}`), held = at1 >= 0 ? slots[at1] : [], group = held.length ? randomId(rng) : null;
      if (at1 >= 0) slots[at1] = held.map(({ key: was, ...e }) => { if (was !== undefined) keys.delete(was); return inGroup(e as DrawElement, group); });
      const circle = inGroup(named(boxShape('ellipse', g.box, p), name), group);
      const holder: Holder = { name, el: circle, frame: false };
      const bound = tie(holder, end === 'start' ? first : last, end === 'start' ? stroke.points[1] : stroke.points[stroke.points.length - 2]);
      slots[i] = [circle, end === 'start' ? { ...line, startBinding: bound } : { ...line, endBinding: bound }];
    }
    const lineInk = labelColor(line);
    const apart = (end: string): string | undefined => (key === undefined ? undefined : `${key.replace('>', '-')}#${end}`);
    if (words && !self && !mine) {
      const group = line.groupIds?.[0] ?? randomId(rng), text = textElement({ ...label[0], text: words });
      const under = boxShape('rectangle', { x: text.x - 2 * scale, y: text.y, width: text.width + 4 * scale, height: text.height }, way);
      const paperUnder: DrawElement = { ...under, strokeColor: 'transparent', backgroundColor: paper, fillStyle: 'solid', strokeStyle: 'solid' };
      slots[i] = slots[i].map((e) => (e.id === line.id ? inGroup(e, group) : e));
      slots[i].push(...(isMessage ? [] : [inGroup(paperUnder, group)]), inGroup(named(text, apart('label')), group));
    }
    // The words of a line back to its own box: where they stand, going with the box.
    if (words && self && from) slots[i].push(inGroup(named(textElement(label.length ? { ...label[0], text: words } : { text: words, size: 14 * scale, color: lineInk, anchor: 'start', x: first[0], y: first[1] - 14 * scale, first: t.texts[0], mark: null }), apart('label')), groupOf(from)));
    // How many of each end: a text beside it, going with the box the end is on (as the end itself does).
    const count = (w: Words, start: boolean): void => {
      const box = start ? from : to;
      slots[i].push(inGroup(named(textElement(w), apart(start ? 'from' : 'to')), box && groupOf(box)));
    };
    for (const { end, text } of many) {
      const start = end === 'start', way = start ? stroke.points : [...stroke.points].reverse(), [p, q, r = q] = way, size = 12 * scale;
      // Close to the box, on the side the line does not turn to; on the other when lines or words are there.
      const level = Math.abs(q[0] - p[0]) > Math.abs(q[1] - p[1]), out1 = Math.sign(level ? q[0] - p[0] : q[1] - p[1]) || 1, away = (level ? r[1] > p[1] + 1 : r[0] > p[0] + 1) ? -1 : 1;
      const put = (side: number): Words => (level
        ? { text, size, color: lineInk, anchor: out1 > 0 ? 'start' : 'end', x: p[0] + out1 * size * 0.4, y: p[1] + side * size * 0.85, first: t.texts[0], mark: null }
        : { text, size, color: lineInk, anchor: side > 0 ? 'start' : 'end', x: p[0] + side * size * 0.45, y: p[1] + out1 * size * 0.85, first: t.texts[0], mark: null });
      const boxOf = (w: Words): Box => { const { x, y, width, height } = textElement(w); return { x, y, width, height }; };
      const busy = (b: Box): number => ways.filter((points) => runsOver(points, b)).length + counted.filter((o) => overlap(o, b)).length;
      const usual = put(away), other = put(-away), best = busy(boxOf(other)) < busy(boxOf(usual)) ? other : usual;
      counted.push(boxOf(best));
      count(best, start);
    }
    for (const x of things.filter((o) => isEdgeWords(o) && o.thing?.id === t.thing?.id && has(o.thing?.kind ?? '', 'edgeTerminals'))) {
      for (const w of wordsOf(x.texts)) {
        count(w, Math.hypot(w.x - first[0], w.y - first[1]) < Math.hypot(w.x - last[0], w.y - last[1]));
      }
    }
  });
  /** A line's key keeps its one >. */
  function lineNamed(line: LinearElement, name: string | undefined): LinearElement {
    if (name === undefined) return line;
    const [a, b] = name.split(/>(.*)/s).map((s) => (second ? s.replace(second, '-$1') : s));
    const whole = b === undefined ? keyOf(a) : `${keyOf(a) ?? ''}>${keyOf(b) ?? ''}`, plain = whole?.slice(0, 64);
    if (plain === undefined || !isKey(plain)) return line;
    let key = plain;
    for (let n = 2; keys.has(key); n++) key = `${plain.slice(0, 60)}-${n}`;
    keys.add(key);
    if (whole !== undefined && key !== whole) changed.push([whole, key]);
    return { ...line, key };
  }
  // Words of a line that is not drawn: texts where they stand.
  things.forEach((t, i) => {
    if (isEdgeWords(t) && !things.some((x, j) => isEdge(x) && x.thing?.id === t.thing?.id && slots[j].length)) slots[i] = wordsOf(t.texts).map((w) => textElement(w));
  });
  // The bars on a lifeline go with their actor.
  things.forEach((t, i) => {
    if (!has(sectionOf(t), 'activations')) return;
    slots[i] = slots[i].map((e) => { const [x] = centerOf(e), life = lifelines.find((l) => Math.abs(l.el.x - x) < NEAR * scale); return inGroup(e, life?.el.groupIds?.[0] ?? null); });
  });

  // A label is where Mermaid had it along its line, where that is not the line's middle.
  const made = updateBoundArrows(slots.flat()).map((e) => {
    const p = seen.get(e.id);
    if (!p || !isLinear(e)) return e;
    const share = shareOnLine(e, p), put = lineLabelLayout({ ...e, labelAt: share }, measure), usual = lineLabelLayout(e, measure);
    return put && usual && Math.hypot(put.x - usual.x, put.y - usual.y) > 3 * scale ? { ...e, labelAt: share } : e;
  });
  const angle = normalizeAngle(el.angle);
  return { elements: angle ? updateBoundArrows(rotateElements(made, new Set(made.map((e) => e.id)), centerOf(el), angle)) : made, notes: [...notes], names: changed };
}
