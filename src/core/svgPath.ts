// An SVG path (the d of what Mermaid draws) read into strokes of points: straight stretches as their ends, a turn
// rounded by a small arc or bend as its one corner, curves as cubic pieces. Pure, no DOM.
import type { CurveHandle, Point } from './types.ts';

export interface PathStroke {
  points: Point[];
  closed: boolean;
  /** Where the stroke has curves: each point's handles (as CurveHandle; null: none). */
  handles?: (CurveHandle | null)[];
}

/** An arc no wider than this is the rounding of a turn, not a shape. */
const TURN = 12;
/** The steps a half turn of an arc is cut into. */
const ARC_STEPS = 12;

type Piece = { to: Point; /** A curve's two control points; `bend`: the one it was written with, a quadratic's. */ curve?: [Point, Point]; bend?: Point; arc?: { rx: number; ry: number; large: boolean; sweep: boolean } };

/** How many numbers each command takes. */
const COUNT: Readonly<Record<string, number>> = { M: 2, L: 2, C: 6, Q: 4, A: 7, Z: 0 };

function read(d: string): { from: Point; pieces: Piece[]; closed: boolean }[] | null {
  const out: { from: Point; pieces: Piece[]; closed: boolean }[] = [];
  let at: Point = [0, 0];
  for (const [, command, rest] of d.matchAll(/([a-df-z])([^a-df-z]*)/gi)) {
    if (!Object.hasOwn(COUNT, command)) return null;
    const n = (rest.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) ?? []).map(Number), size = COUNT[command];
    if (command === 'Z') {
      const stroke = out.at(-1);
      if (stroke) { stroke.closed = true; at = stroke.from; }
      continue;
    }
    for (let i = 0; i + size <= n.length; i += size) {
      const point = (k: number): Point => [n[i + k], n[i + k + 1]], to = point(size - 2);
      if (command === 'M' && i === 0) { out.push({ from: to, pieces: [], closed: false }); at = to; continue; }
      let stroke = out.at(-1);
      if (!stroke || stroke.closed) out.push(stroke = { from: at, pieces: [], closed: false });
      /** A quadratic's one control point as a cubic's: two thirds of the way to it. */
      const toward = (p: Point): Point => [p[0] + (n[i] - p[0]) * 2 / 3, p[1] + (n[i + 1] - p[1]) * 2 / 3];
      stroke.pieces.push({ to, ...(command === 'C' ? { curve: [point(0), point(2)] as [Point, Point] } : command === 'Q' ? { curve: [toward(at), toward(to)] as [Point, Point], bend: point(0) }
        : command === 'A' ? { arc: { rx: Math.abs(n[i]), ry: Math.abs(n[i + 1]), large: n[i + 3] !== 0, sweep: n[i + 4] !== 0 } } : {}) });
      at = to;
    }
  }
  return out;
}

/** The points of an arc after its start, its end the last (an arc turned about its middle is taken as unturned: none is drawn). */
function arcPoints(from: Point, to: Point, { rx, ry, large, sweep }: NonNullable<Piece['arc']>): Point[] {
  if (!(rx > 0) || !(ry > 0) || (from[0] === to[0] && from[1] === to[1])) return [to];
  // Worked out on the unit circle; radii too small for the ends grow until they reach.
  const [ax, ay, bx, by] = [from[0] / rx, from[1] / ry, to[0] / rx, to[1] / ry];
  const half = Math.hypot(bx - ax, by - ay) / 2, grow = Math.max(1, half);
  const off = Math.sqrt(Math.max(0, grow * grow - half * half)) * (large === sweep ? -1 : 1);
  const cx = (ax + bx) / 2 - ((by - ay) / 2 / half) * off, cy = (ay + by) / 2 + ((bx - ax) / 2 / half) * off;
  const start = Math.atan2(ay - cy, ax - cx);
  let turn = Math.atan2(by - cy, bx - cx) - start;
  if (sweep && turn < 0) turn += 2 * Math.PI;
  if (!sweep && turn > 0) turn -= 2 * Math.PI;
  const steps = Math.max(2, Math.ceil(Math.abs(turn) / Math.PI * ARC_STEPS));
  return Array.from({ length: steps }, (_, i): Point => (i === steps - 1 ? to : [(cx + grow * Math.cos(start + turn * (i + 1) / steps)) * rx, (cy + grow * Math.sin(start + turn * (i + 1) / steps)) * ry]));
}

/** Where the lines a→b and c→d, made longer, meet; null: they run alike. */
function meet(a: Point, b: Point, c: Point, d: Point): Point | null {
  const [ux, uy, vx, vy] = [b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]];
  const across = ux * vy - uy * vx;
  if (Math.abs(across) < 1e-6 * Math.hypot(ux, uy) * Math.hypot(vx, vy) || !across) return null;
  const t = ((c[0] - a[0]) * vy - (c[1] - a[1]) * vx) / across;
  return [a[0] + ux * t, a[1] + uy * t];
}

/** The path's strokes; empty when it has a command Mermaid does not write (M, L, C, Q, A and Z are read, absolute). */
export function pathStrokes(d: string): PathStroke[] {
  return (read(d) ?? []).filter((s) => s.pieces.length).map(({ from, pieces, closed }): PathStroke => {
    const points: Point[] = [from], handles: (CurveHandle | null)[] = [null];
    const put = (p: Point): void => {
      const last = points[points.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 1e-3) return;
      points.push(p);
      handles.push(null);
    };
    const end = pieces[pieces.length - 1].to;
    /** Whether a piece is straight; the one that is not there, before the first and after the last: when the path closes by one. */
    const straight = (piece: Piece | undefined): boolean => (piece ? !piece.arc && !piece.curve : closed && Math.hypot(end[0] - from[0], end[1] - from[1]) > 1e-3);
    pieces.forEach((piece, i) => {
      const at = i ? pieces[i - 1].to : from, turns = straight(pieces[i - 1]) && straight(pieces[i + 1]);
      if (piece.bend && turns && Math.hypot(piece.bend[0] - at[0], piece.bend[1] - at[1]) <= TURN) {
        points.pop();
        handles.pop();
        points.push(piece.bend);
        handles.push(null);
      } else if (piece.curve) {
        const [c1, c2] = piece.curve, k = points.length - 1, was = handles[k];
        handles[k] = [was?.[0] ?? 0, was?.[1] ?? 0, c1[0] - at[0], c1[1] - at[1]];
        points.push(piece.to);
        handles.push([c2[0] - piece.to[0], c2[1] - piece.to[1], 0, 0]);
      } else if (piece.arc) {
        const before = i ? pieces[i - 1] : null, after = pieces[i + 1];
        // The rounding of a turn between two straight stretches: the corner they would meet in.
        const corner = turns && before && after && Math.max(piece.arc.rx, piece.arc.ry) <= TURN ? meet(i > 1 ? pieces[i - 2].to : from, at, piece.to, after.to) : null;
        if (corner && Math.hypot(corner[0] - at[0], corner[1] - at[1]) <= 2 * TURN) {
          if (points.length > 1) { points.pop(); handles.pop(); }
          put(corner);
        } else for (const p of arcPoints(at, piece.to, piece.arc)) put(p);
      } else put(piece.to);
    });
    const [first, last] = [points[0], points[points.length - 1]];
    if (closed && points.length > 1 && Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-3) {
      const back = handles.pop();
      points.pop();
      if (back) handles[0] = [back[0], back[1], handles[0]?.[2] ?? 0, handles[0]?.[3] ?? 0];
    }
    return { points, closed, ...(handles.some(Boolean) ? { handles } : {}) };
  });
}
