// The kinds of strokes counted in sketchArrows.test.ts: those that should be arrows, and those that must not be.
import { barbEnd, shaft, type Rand } from './strokes.ts';
import type { Point } from '../src/core/types.ts';

/** A stroke before the hand and the turn: its corners, and how far they are rounded when not as usual. */
export type Kind = (r: Rand) => { corners: Point[]; round?: number };

const barbOf = (long: number, r: Rand, lo = 0.12, hi = 0.4): number => Math.max(16, long * r(lo, hi));
const oneSided = (long: number, r: Rand, barb: number, bow = r(-0.03, 0.03)): Point[] => [...shaft(long, bow), barbEnd(long, barb, r(25, 55))];
const twoSided = (long: number, r: Rand, barb: number, bow = r(-0.03, 0.03)): Point[] => {
  const [x, y] = barbEnd(long, barb * r(0.85, 1.15), r(25, 55));
  return [...shaft(long, bow), barbEnd(long, barb, r(25, 55)), [long + r(-2, 2), r(-2, 2)], [x, -y]];
};

export const ARROWS: Record<string, Kind> = {
  '片側': (r) => { const l = r(120, 400); return { corners: oneSided(l, r, barbOf(l, r)) }; },
  '片側・短い線': (r) => { const l = r(50, 120); return { corners: oneSided(l, r, Math.max(16, l * r(0.2, 0.4))) }; },
  '片側・長い線': (r) => { const l = r(400, 900); return { corners: oneSided(l, r, l * r(0.08, 0.3)) }; },
  '片側・曲がった線': (r) => { const l = r(120, 400); return { corners: oneSided(l, r, barbOf(l, r), r(0.03, 0.08) * (r(0, 1) < 0.5 ? 1 : -1)) }; },
  '片側・小さい矢じり': (r) => { const l = r(120, 300); return { corners: oneSided(l, r, Math.max(15, l * 0.08)), round: r(0, 2) }; },
  '片側・大きい矢じり': (r) => { const l = r(120, 400); return { corners: oneSided(l, r, l * r(0.36, 0.42)) }; },
  '片側・丸い角': (r) => { const l = r(150, 400), b = Math.max(30, l * r(0.15, 0.4)); return { corners: oneSided(l, r, b), round: b * r(0.2, 0.35) }; },
  '両側': (r) => { const l = r(120, 400); return { corners: twoSided(l, r, barbOf(l, r)) }; },
  '両側・短い線': (r) => { const l = r(50, 120); return { corners: twoSided(l, r, Math.max(16, l * r(0.2, 0.4))) }; },
  '両側・曲がった線': (r) => { const l = r(120, 400); return { corners: twoSided(l, r, barbOf(l, r), r(0.03, 0.08) * (r(0, 1) < 0.5 ? 1 : -1)) }; },
  '両側・小さい矢じり': (r) => { const l = r(120, 300); return { corners: twoSided(l, r, Math.max(15, l * 0.08)), round: r(0, 2) }; },
  '両側・横切る': (r) => { const l = r(120, 400), b = barbOf(l, r), a = r(25, 50), [x, y] = barbEnd(l, b, a); return { corners: [...shaft(l, r(-0.03, 0.03)), [x, y], [x + r(-4, 4), -y]] }; },
};

/** The points of a round hook: down the shaft and round by `deg` with radius `rad`, then on for `on`. */
function hook(long: number, rad: number, deg: number, on: number): Point[] {
  const out: Point[] = [[0, 0], [long, 0]];
  const a = (deg * Math.PI) / 180;
  for (let i = 1; i <= 12; i++) { const t = (a * i) / 12; out.push([long + rad * Math.sin(t), rad - rad * Math.cos(t)]); }
  const [x, y] = out[out.length - 1];
  return [...out, [x + on * Math.cos(a), y + on * Math.sin(a)]];
}

export const OTHERS: Record<string, Kind> = {
  '線': (r) => ({ corners: shaft(r(50, 700), r(-0.03, 0.03)) }),
  '線・終わりが小さくはねる': (r) => { const l = r(80, 700); return { corners: [...shaft(l, r(-0.02, 0.02)), barbEnd(l, r(3, 8), r(20, 90))], round: 0 }; },
  '曲がった線・弧': (r) => ({ corners: shaft(r(100, 400), r(0.12, 0.6)) }),
  'L 字': (r) => { const l = r(80, 400); return { corners: [...shaft(l), barbEnd(l, l * r(0.15, 1), r(78, 102))] }; },
  'レ点': (r) => { const l = r(20, 80); return { corners: [[0, 0], [l, 0], barbEnd(l, l * r(1.5, 3.5), r(50, 100))] }; },
  'カタカナのレ・く・へ・7': (r) => { const l = r(60, 250); return { corners: [[0, 0], [l, 0], barbEnd(l, l * r(0.6, 1.6), r(30, 90))] }; },
  '往復': (r) => { const l = r(80, 300); return { corners: [[0, 0], [l, 0], [l * r(0.05, 0.9), r(0, 5)]] }; },
  'ジグザグ': (r) => { const w = r(20, 60), h = r(25, 90), n = Math.round(r(3, 8)); return { corners: Array.from({ length: n + 1 }, (_, i): Point => [i * w, i % 2 ? h : 0]) }; },
  '低いジグザグ': (r) => { const w = r(15, 40), h = r(8, 20), n = Math.round(r(5, 14)); return { corners: Array.from({ length: n + 1 }, (_, i): Point => [i * w, i % 2 ? h : 0]) }; },
  '閉じかけの三角形': (r) => { const w = r(80, 300), h = r(60, 250); return { corners: [[0, 0], [w, r(-10, 10)], [w * r(0.3, 0.7), h], [w * r(0.12, 0.2), h * r(0.3, 0.45)]] }; },
  '閉じかけの四角': (r) => { const w = r(80, 300), h = r(60, 200); return { corners: [[0, 0], [w, 0], [w, h], [0, h], [0, h * r(0.3, 0.6)]] }; },
  'コの字': (r) => { const w = r(60, 250), h = r(40, 200); return { corners: [[0, 0], [w, 0], [w, h], [w * r(0, 0.4), h]] }; },
  'し・J・U': (r) => { const l = r(60, 250), rad = l * r(0.1, 0.35); return { corners: hook(l, rad, r(120, 185), l * r(0, 0.5)), round: 0 }; },
  'Z・N': (r) => { const w = r(50, 200), h = r(50, 200); return { corners: [[0, 0], [w, 0], [0, h], [w, h]] }; },
  '2・S': (r) => { const w = r(40, 120); return { corners: Array.from({ length: 25 }, (_, i): Point => { const t = i / 24; return [w * Math.sin(t * 2 * Math.PI * r(0.98, 1.02)), t * w * 2.2]; }) }; },
  'W・M': (r) => { const w = r(20, 60), h = r(40, 120); return { corners: [[0, 0], [w * 0.5, h], [w, h * 0.3], [w * 1.5, h], [w * 2, 0]] }; },
  '波線': (r) => { const w = r(100, 400), h = r(10, 30), n = Math.round(r(2, 5)); return { corners: Array.from({ length: 60 }, (_, i): Point => [(w * i) / 59, h * Math.sin((i / 59) * n * Math.PI * 2)]) }; },
  'うず・輪': (r) => { const s = r(20, 80); return { corners: Array.from({ length: 50 }, (_, i): Point => { const t = (i / 49) * r(2.5, 2.52) * Math.PI; return [s * (1 + i / 60) * Math.cos(t), s * (1 + i / 60) * Math.sin(t)]; }) }; },
};
