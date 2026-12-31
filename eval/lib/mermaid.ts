// A Mermaid diagram counted as what it shows. The drawing holds it as one element, its text; for the count it stands
// open: its boxes, frames, lines and words as elements of their own, read from what Mermaid drew (the marks on its
// SVG: n: a box, p: a participant, s: a frame, e: a line, m: a message), each where it is seen. So a case expects the
// same of a drawing made of shapes and of a Mermaid text. Nothing is made up: a text that is not drawn shows nothing.
import { createElement } from '../../src/core/elements.ts';
import { parseMermaid } from '../../src/core/mermaid.ts';
import { mermaidSet } from '../../src/core/mermaidElement.ts';
import { loadMermaid, renderMermaid } from '../../src/core/mermaidEngine.ts';
import { readSvg } from '../../src/core/mermaidParts.ts';
import type { SvgNode } from '../../src/core/mermaidParts.ts';
import { createTable } from '../../src/core/table.ts';
import type { Box, BoxShape, DrawElement, MermaidElement, Point } from '../../src/core/types.ts';
import { tableMeasure } from '../../src/mcp/measure.ts';

/** What a class diagram's line has at its ends: the mark (`extension`, `composition`, `dependency`, …) and the count written there. */
export interface LineEnds { marks: [string | null, string | null]; counts: [string | null, string | null] }
/** An element a Mermaid diagram shows; a line of a class diagram with its ends; `odd`: a line that is no plain one (`dotted`, `thick`, a `cross` or `circle` for its head). */
export type Opened = DrawElement & { ends?: LineEnds; odd?: string };

/** Mermaid read, with what these diagrams ask for: before measureDrawing. */
export async function mermaidReady(elements: readonly DrawElement[]): Promise<void> {
  const texts = elements.flatMap((el) => (el.type === 'mermaid' ? [el.code] : []));
  if (texts.length) await loadMermaid(texts);
}

const num = (v: string | undefined): number => Number.parseFloat(v ?? '') || 0;
const shift = (el: SvgNode): Point => { const t = /translate\(\s*(-?[\d.e+-]+)(?:[\s,]+(-?[\d.e+-]+))?/.exec(el.attrs.transform ?? ''); return t ? [Number(t[1]), Number(t[2] ?? 0)] : [0, 0]; };

/** The points a path goes through (its corners and the ends of its curves). */
function pathPoints(d: string): Point[] {
  const out: Point[] = [];
  let at: Point = [0, 0];
  for (const [, command, rest] of d.matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/g)) {
    const n = (rest.match(/-?\d*\.?\d+(?:e[+-]?\d+)?/g) ?? []).map(Number);
    const size = { M: 2, L: 2, T: 2, H: 1, V: 1, S: 4, Q: 4, C: 6, A: 7, Z: 0 }[command] ?? 0;
    for (let i = 0; size && i + size <= n.length; i += size) {
      const end = n.slice(i, i + size);
      at = command === 'H' ? [end[0], at[1]] : command === 'V' ? [at[0], end[0]] : [end[size - 2], end[size - 1]];
      out.push(at);
    }
  }
  return out;
}

/** The points that say how far a part of the picture reaches. */
function reach(el: SvgNode, dx = 0, dy = 0): Point[] {
  const [tx, ty] = shift(el), x = dx + tx, y = dy + ty, a = el.attrs;
  const own: Point[] = el.tag === 'rect' ? [[num(a.x), num(a.y)], [num(a.x) + num(a.width), num(a.y) + num(a.height)]]
    : el.tag === 'circle' || el.tag === 'ellipse' ? [[num(a.cx) - num(a.r ?? a.rx), num(a.cy) - num(a.r ?? a.ry)], [num(a.cx) + num(a.r ?? a.rx), num(a.cy) + num(a.r ?? a.ry)]]
    : el.tag === 'line' ? [[num(a.x1), num(a.y1)], [num(a.x2), num(a.y2)]]
    : el.tag === 'polygon' || el.tag === 'polyline' ? [...(a.points ?? '').matchAll(/(-?[\d.]+)[\s,]+(-?[\d.]+)/g)].map((m): Point => [Number(m[1]), Number(m[2])])
    : el.tag === 'path' ? pathPoints(a.d ?? '') : [];
  return [...own.map(([px, py]): Point => [px + x, py + y]), ...el.children.flatMap((c) => reach(c, x, y))];
}
const boxOf = (points: readonly Point[]): Box => {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]), x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
};
const words = (el: SvgNode): string => (el.tag === '#text' ? el.text ?? '' : el.children.map(words).join(''));
const every = (el: SvgNode): string[] => (el.tag === 'text' ? [words(el).trim()] : el.children.flatMap(every)).filter(Boolean);
/** The texts of a part, each once (a participant is named at its top and its foot). */
const texts = (el: SvgNode): string[] => [...new Set(every(el))];
const gap = (b: Box, [x, y]: Point): number => Math.hypot(Math.max(0, b.x - x, x - b.x - b.width), Math.max(0, b.y - y, y - b.y - b.height));

/** Which end of a line (0: the first point, 1: the last) a point is nearer to. */
const endAt = (points: readonly Point[], [x, y]: Point): 0 | 1 => {
  const far = (p: Point): number => Math.hypot(p[0] - x, p[1] - y);
  return points.length && far(points[0]) < far(points[points.length - 1]) ? 0 : 1;
};

function open(el: MermaidElement): Opened[] {
  const drawn = renderMermaid(el.code, mermaidSet(el));
  const root = drawn.ok ? readSvg(drawn.svg) : undefined;
  if (!drawn.ok || !root) return [];
  const [left, top] = (root.attrs.viewBox ?? '0 0').split(/[\s,]+/).map(Number);
  const scale = el.width / drawn.width;
  const place = ([x, y]: Point): Point => [el.x + (x - left) * scale, el.y + (y - top) * scale];
  /** A flowchart's box shapes by their ids, as konai names them. */
  const shapes = new Map<unknown, unknown>();
  const flow = drawn.kind === 'flowchart' ? parseMermaid(el.code) : null;
  if (flow?.ok) for (const n of flow.diagram.nodes) shapes.set(n.key, n.shape);

  const boxes: DrawElement[] = [], lines: { from: string | null; to: string; heads: number; points: Point[]; id: string; odd?: string; marks?: LineEnds['marks'] }[] = [], loose: DrawElement[] = [];
  const labels = new Map<string, string>();
  /** The words at the ends of a class diagram's lines, by the line's id. */
  const terminals = new Map<string, { text: string; at: Point }[]>();
  const solid = (kind: string, name: string, node: SvgNode, dx: number, dy: number): void => {
    const b = boxOf(reach(node, dx, dy).map(place)), said = texts(node), id = `${el.id}/${name}`;
    if (drawn.kind === 'er' && kind === 'n') { boxes.push({ ...createTable(b.x, b.y, said.map((t) => [t]), true, {}, tableMeasure), id, width: b.width, height: b.height }); return; }
    const shape = shapes.get(name);
    // A class: its name apart from its attributes and operations.
    const title = drawn.kind === 'class' && kind === 'n' ? node.children.find((c) => c.attrs.class === 'title') : undefined;
    const className = title ? words(title).trim() : '', members = every(node).filter((t) => t !== className);
    const labelsOf = title ? { ...(className ? { top: className } : {}), ...(members.length ? { center: members.join('\n') } : {}) } : said.length ? { center: said.join('\n') } : null;
    const type = shape === 'ellipse' || shape === 'diamond' ? shape : 'rectangle';
    boxes.push({ ...createElement(type, b.x, b.y, {}), id, width: b.width, height: b.height, ...(labelsOf ? { labels: labelsOf } : {}), ...(type === 'rectangle' && typeof shape === 'string' && shape !== 'rectangle' ? { shape: shape as BoxShape } : {}) } as DrawElement);
  };
  const walk = (node: SvgNode, dx: number, dy: number): void => {
    const [tx, ty] = shift(node), mark = /^([a-z]):(.*)$/s.exec(node.attrs['data-ast'] ?? ''), dataId = node.attrs['data-id'] ?? '';
    if (mark && (mark[1] === 'n' || mark[1] === 'p' || mark[1] === 's')) return solid(mark[1], mark[2], node, dx, dy);
    const joins = mark && (mark[1] === 'e' || mark[1] === 'm') ? /^(.+?)>(.+?)(?:#\d+)?$/s.exec(mark[2]) : null;
    if (joins) {
      const line = node.children.find((c) => c.tag === 'line' || (c.tag === 'path' && !c.attrs.class?.includes('marker')));
      const headed = node.children.filter((c) => /\b(marker|arrowhead)\b/.test(c.attrs.class ?? '')), heads = headed.length;
      const odd = /\bedge-(?:pattern-(dotted|dashed)|thickness-(thick|invisible))/.exec(node.attrs.class ?? '')?.slice(1).find(Boolean)
        ?? (drawn.kind === 'flowchart' ? (headed.some((c) => c.tag === 'circle') ? 'circle' : headed.some((c) => (c.attrs.d?.match(/M/g)?.length ?? 0) > 1) ? 'cross' : undefined) : undefined);
      const id = `${el.id}/${mark?.[0] ?? ''}/${lines.length}`;
      if (mark?.[1] === 'm') labels.set(id, texts(node).join('\n'));
      const points = line ? reach(line, dx + tx, dy + ty).map(place) : [];
      const marks: LineEnds['marks'] = [null, null];
      if (drawn.kind === 'class') {
        for (const c of node.children) {
          const kind = /\bmarker (\w+)/.exec(c.attrs.class ?? '')?.[1];
          if (!kind) continue;
          const b = boxOf(reach(c, dx + tx, dy + ty).map(place));
          marks[endAt(points, [b.x + b.width / 2, b.y + b.height / 2])] = kind;
        }
      }
      lines.push({ from: joins[1], to: joins[2], heads, points, id: mark?.[1] === 'm' ? id : dataId, ...(odd ? { odd } : {}), ...(drawn.kind === 'class' ? { marks } : {}) });
      return;
    }
    // A mind map's branch says the node it leads to; it comes from the node it starts at.
    if (node.tag === 'path' && dataId.startsWith('edge:n:')) { lines.push({ from: null, to: dataId.slice(7), heads: 0, points: reach(node, dx, dy).map(place), id: dataId }); return; }
    if (/\bedgeLabel\b/.test(node.attrs.class ?? '') && dataId) { labels.set(dataId, texts(node).join('\n')); return; }
    if (/\bedgeTerminals\b/.test(node.attrs.class ?? '') && dataId) terminals.set(dataId, node.children.filter((c) => c.tag === 'text').map((c) => ({ text: words(c).trim(), at: place([num(c.attrs.x) + dx + tx, num(c.attrs.y) + dy + ty]) })));
    if (node.tag === 'text') {
      const [x, y] = place([num(node.attrs.x) + dx, num(node.attrs.y) + dy]);
      loose.push({ ...createElement('text', x, y, {}), id: `${el.id}/text/${loose.length}`, text: words(node).trim() } as DrawElement);
      return;
    }
    for (const c of node.children) walk(c, dx + tx, dy + ty);
  };
  for (const c of root.children) walk(c, 0, 0);

  return [...boxes, ...loose, ...lines.flatMap((l, i): Opened[] => {
    const start = l.points[0];
    if (!start) return [];
    const to = `${el.id}/${l.to}`;
    const from = l.from !== null ? `${el.id}/${l.from}` : boxes.filter((b) => b.id !== to).sort((a, b) => gap(a, start) - gap(b, start))[0]?.id;
    if (from === undefined || !boxes.some((b) => b.id === from) || !boxes.some((b) => b.id === to)) return [];
    const label = labels.get(l.id);
    // A class diagram's line: an arrow to where its triangle or open head is, wherever the text begins; a diamond is no direction.
    const headed = l.marks?.map((m) => m !== null && m !== 'composition' && m !== 'aggregation');
    const heads = headed ? { type: headed[0] || headed[1] ? 'arrow' as const : 'line' as const, more: { startArrowhead: headed[0] ? 'arrow' : null, ...(headed[0] && !headed[1] ? { endArrowhead: null } : {}) } }
      : { type: l.heads ? 'arrow' as const : 'line' as const, more: l.heads > 1 ? { startArrowhead: 'arrow' } : {} };
    const counts: LineEnds['counts'] = [null, null];
    for (const t of terminals.get(l.id) ?? []) counts[endAt(l.points, t.at)] = t.text;
    // (A line with no head says no direction; one with two, both.)
    return [{ ...createElement(heads.type, start[0], start[1], {}), id: `${el.id}/line/${i}`, points: l.points.map(([x, y]): Point => [x - start[0], y - start[1]]),
      startBinding: { elementId: from }, endBinding: { elementId: to }, ...heads.more, ...(label ? { label } : {}), ...(l.odd ? { odd: l.odd } : {}), ...(l.marks ? { ends: { marks: l.marks, counts } } : {}) } as Opened];
  })];
}

/** The elements, each Mermaid diagram replaced by what it shows. */
export const opened = (elements: readonly DrawElement[]): Opened[] => (elements.some((el) => el.type === 'mermaid') ? elements.flatMap((el) => (el.type === 'mermaid' ? open(el) : [el])) : [...elements]);
