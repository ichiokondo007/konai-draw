// Strokes as a hand draws them, made from a seed: for counting what the freeshape tool takes them for.
import type { Point } from '../src/core/types.ts';

/** Numbers in 0..1 from a seed (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const RAD = Math.PI / 180;
export type Rand = (lo: number, hi: number) => number;
export const ranged = (rng: () => number): Rand => (lo, hi) => lo + (hi - lo) * rng();

/** The way through `corners`, each rounded by about `round`, as points about 1 apart. */
function rounded(corners: readonly Point[], round: number): Point[] {
  const fine: Point[] = [];
  const to = (b: Point): void => {
    const a = fine[fine.length - 1], m = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1])));
    for (let j = 1; j <= m; j++) fine.push([a[0] + ((b[0] - a[0]) * j) / m, a[1] + ((b[1] - a[1]) * j) / m]);
  };
  fine.push(corners[0]);
  for (let i = 1; i < corners.length; i++) {
    const p = corners[i], next = corners[i + 1], before = corners[i - 1];
    if (!next || round < 1) { to(p); continue; }
    const cut = (q: Point): Point => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]), r = Math.min(round, d * 0.4) / (d || 1); return [p[0] + (q[0] - p[0]) * r, p[1] + (q[1] - p[1]) * r]; };
    const a = cut(before), b = cut(next);
    to(a);
    for (let j = 1; j <= 8; j++) { const t = j / 8, u = 1 - t; fine.push([u * u * a[0] + 2 * u * t * p[0] + t * t * b[0], u * u * a[1] + 2 * u * t * p[1] + t * t * b[1]]); }
  }
  return fine;
}

/** `corners` drawn by hand: rounded, wandering by `shake` (slowly) and trembling a little, a point every 3 to 14. */
export function drawn(corners: readonly Point[], r: Rand, { shake = r(0, 2.5), round = r(0, 5) } = {}): Point[] {
  const fine = rounded(corners, round);
  const waves = [0, 1, 2, 3].map(() => ({ k: (2 * Math.PI) / r(35, 160), p: r(0, 7), q: r(0, 7) }));
  const step = r(3, 14);
  const out: Point[] = [];
  let since = step, at = 0;
  fine.forEach((p, i) => {
    if (i) { const d = Math.hypot(p[0] - fine[i - 1][0], p[1] - fine[i - 1][1]); since += d; at += d; }
    if (since < step && i < fine.length - 1) return;
    since = 0;
    const wx = waves.reduce((t, w) => t + Math.sin(at * w.k + w.p), 0), wy = waves.reduce((t, w) => t + Math.sin(at * w.k + w.q), 0);
    out.push([p[0] + (wx * shake) / 2 + r(-0.5, 0.5), p[1] + (wy * shake) / 2 + r(-0.5, 0.5)]);
  });
  return out;
}

/** The points turned by `deg` about the origin, and mirrored when `flip`. */
export const turnedBy = (pts: readonly Point[], deg: number, flip = false): Point[] => {
  const c = Math.cos(deg * RAD), s = Math.sin(deg * RAD);
  return pts.map(([x, y]) => { const v = flip ? -y : y; return [x * c - v * s, x * s + v * c]; });
};

/** A shaft `long` from 0, 0 to the right, bowed by `bow` of its length: its points, its end at `long`, 0. */
export const shaft = (long: number, bow = 0): Point[] => Array.from({ length: 13 }, (_, i): Point => [(long * i) / 12, long * bow * Math.sin((i / 12) * Math.PI)]);
/** Where a head's stroke `barb` long ends, leaning `deg` off the shaft's way back. */
export const barbEnd = (long: number, barb: number, deg: number): Point => [long - barb * Math.cos(deg * RAD), barb * Math.sin(deg * RAD)];
