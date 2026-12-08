// Effects (効果線): ten hand-drawn marks to point at what matters in a diagram — a !! bubble, sparkles, focus
// lines round a thing, little accent strokes and bars, a heart, a tick, a curling arrow, a scribbled ring and a
// puff. Each is a box (like the brace) whose marks stretch to fill it; rough.js draws them with the element's
// line, so colour, width, line kind and roughness work as for shapes. Pure, no DOM (drawing is in render.ts).
// See docs/superpowers/specs/2026-12-08-effects-design.md.
import { newElement } from './elements.ts';
import type { Rng } from './elements.ts';
import type { EffectElement, EffectKind, ElementStyle, Point } from './types.ts';

/** The kinds, in the order of the window's buttons. */
export const EFFECT_KINDS: readonly EffectKind[] = ['exclaim', 'sparkle', 'burst', 'accent', 'bars', 'heart', 'check', 'swoosh', 'scribble', 'puff'];
export const isEffectKind = (v: unknown): v is EffectKind => EFFECT_KINDS.some((k) => k === v);

/** The kinds with closed marks that take the background colour. */
export const FILLABLE_EFFECTS: ReadonlySet<EffectKind> = new Set<EffectKind>(['exclaim', 'sparkle', 'bars', 'heart', 'puff']);

/** What each kind is called (the window's buttons and tips). */
export const EFFECT_NAMES: Readonly<Record<EffectKind, string>> = {
  exclaim: 'びっくり吹き出し', sparkle: 'キラキラ', burst: '集中線', accent: 'ピッ線', bars: '強調バー',
  heart: 'ハート', check: 'チェック', swoosh: 'くるっと矢印', scribble: 'ぐるぐる囲み', puff: 'もくもく',
};

/** The size a click places (and whose proportions Shift keeps while dragging). */
export const EFFECT_SIZES: Readonly<Record<EffectKind, { width: number; height: number }>> = {
  exclaim: { width: 80, height: 64 }, sparkle: { width: 64, height: 64 }, burst: { width: 200, height: 140 },
  accent: { width: 56, height: 56 }, bars: { width: 64, height: 64 }, heart: { width: 64, height: 58 },
  check: { width: 64, height: 56 }, swoosh: { width: 80, height: 64 }, scribble: { width: 160, height: 100 },
  puff: { width: 80, height: 64 },
};

/** The next effect's kind when nothing was saved. */
export const DEFAULT_EFFECT: EffectKind = 'exclaim';

/** An effect of no size at x, y; sized by the drag that follows, or placed at its usual size by a click. */
export function createEffect(x: number, y: number, kind: EffectKind, style: Partial<ElementStyle> = {}, rng: Rng = Math.random): EffectElement {
  return { ...newElement('effect', x, y, style, rng), kind };
}

/** The effect at its kind's usual size, centred on cx, cy. */
export function placedEffect(el: EffectElement, cx: number, cy: number): EffectElement {
  const { width, height } = EFFECT_SIZES[el.kind];
  return { ...el, x: cx - width / 2, y: cy - height / 2, width, height };
}

/**
 * The effect sized by a drag from x0, y0 to x1, y1 as a rectangle is; with `keepRatio`, in its kind's usual
 * proportions (the larger way of the drag decides), still from the corner where it began.
 */
export function effectFromDrag(el: EffectElement, x0: number, y0: number, x1: number, y1: number, keepRatio: boolean): EffectElement {
  let w = Math.abs(x1 - x0), h = Math.abs(y1 - y0);
  if (keepRatio) {
    const { width, height } = EFFECT_SIZES[el.kind];
    const k = Math.max(w / width, h / height);
    w = width * k;
    h = height * k;
  }
  return { ...el, x: x1 < x0 ? x0 - w : x0, y: y1 < y0 ? y0 - h : y0, width: w, height: h };
}

/** Under this many screen pixels both ways a drag was a click (a hand moving a little while clicking). */
const CLICK_SIZE = 6;

/** True when the effect drawn at `zoom` was only a click: it is placed at its usual size instead. */
export const effectIsClick = (el: EffectElement, zoom: number): boolean => el.width * zoom < CLICK_SIZE && el.height * zoom < CLICK_SIZE;

/** One step of a mark: move, line, quadratic or cubic curve, to scene points. */
export type Cmd = ['M', Point] | ['L', Point] | ['Q', Point, Point] | ['C', Point, Point, Point];
/** One mark: open or closed; `ink` marks are filled with the line's colour (the dots of !!). */
export interface EffectPart {
  cmds: Cmd[];
  closed: boolean;
  ink?: boolean;
}

const TAU = Math.PI * 2;

/** The marks of the effect, in scene coordinates (unturned). */
export function effectParts(el: EffectElement): EffectPart[] {
  const { x, y, width: w, height: h } = el;
  /** A point by its share of the box. */
  const p = (u: number, v: number): Point => [x + u * w, y + v * h];
  const open = (cmds: Cmd[]): EffectPart => ({ cmds, closed: false });
  const shut = (cmds: Cmd[]): EffectPart => ({ cmds, closed: true });
  /** An ellipse round (cu, cv) with radii (ru, rv), as shares of the box. */
  const oval = (cu: number, cv: number, ru: number, rv: number): Cmd[] => {
    const k = 0.5523;
    return [
      ['M', p(cu + ru, cv)],
      ['C', p(cu + ru, cv + k * rv), p(cu + k * ru, cv + rv), p(cu, cv + rv)],
      ['C', p(cu - k * ru, cv + rv), p(cu - ru, cv + k * rv), p(cu - ru, cv)],
      ['C', p(cu - ru, cv - k * rv), p(cu - k * ru, cv - rv), p(cu, cv - rv)],
      ['C', p(cu + k * ru, cv - rv), p(cu + ru, cv - k * rv), p(cu + ru, cv)],
    ];
  };
  /** A four-pointed star with sides drawn in, round (cu, cv), reaching ru, rv. */
  const star = (cu: number, cv: number, ru: number, rv: number): Cmd[] => {
    const pull = 0.12;
    return [
      ['M', p(cu, cv - rv)],
      ['Q', p(cu + ru * pull, cv - rv * pull), p(cu + ru, cv)],
      ['Q', p(cu + ru * pull, cv + rv * pull), p(cu, cv + rv)],
      ['Q', p(cu - ru * pull, cv + rv * pull), p(cu - ru, cv)],
      ['Q', p(cu - ru * pull, cv - rv * pull), p(cu, cv - rv)],
    ];
  };
  /** Three strokes or bars fanning out from the lower left corner, at these angles (degrees above level). */
  const fan = (from: number, to: number): [Point, Point, number][] => [80, 45, 10].map((deg) => {
    const a = (deg * Math.PI) / 180;
    return [p(0.04 + Math.cos(a) * from, 0.96 - Math.sin(a) * from), p(0.04 + Math.cos(a) * to, 0.96 - Math.sin(a) * to), a];
  });
  switch (el.kind) {
    case 'exclaim': {
      // A round-cornered bubble with a tail at the lower left, and !! inside.
      const bubble = shut([
        ['M', p(0.22, 0.04)], ['L', p(0.78, 0.04)], ['Q', p(0.97, 0.04), p(0.97, 0.24)], ['L', p(0.97, 0.58)],
        ['Q', p(0.97, 0.78), p(0.78, 0.78)], ['L', p(0.42, 0.78)], ['L', p(0.2, 0.97)], ['L', p(0.27, 0.78)],
        ['L', p(0.22, 0.78)], ['Q', p(0.03, 0.78), p(0.03, 0.58)], ['L', p(0.03, 0.24)], ['Q', p(0.03, 0.04), p(0.22, 0.04)],
      ]);
      const bar = (u: number) => open([['M', p(u, 0.17)], ['L', p(u - 0.01, 0.5)]]);
      const dot = (u: number): EffectPart => ({ cmds: oval(u - 0.012, 0.63, 0.035, 0.04), closed: true, ink: true });
      return [bubble, bar(0.43), bar(0.59), dot(0.43), dot(0.59)];
    }
    case 'sparkle':
      return [shut(star(0.4, 0.46, 0.36, 0.42)), shut(star(0.82, 0.17, 0.13, 0.15)), shut(star(0.84, 0.8, 0.1, 0.12))];
    case 'burst': {
      // Short strokes pointing in, round the edge of the box: alternately longer and shorter, the middle left empty.
      const n = 22;
      const marks: EffectPart[] = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + 0.07;
        const inner = i % 2 ? 0.8 : 0.68;
        const c = Math.cos(a) / 2, s = Math.sin(a) / 2;
        marks.push(open([['M', p(0.5 + c, 0.5 + s)], ['L', p(0.5 + c * inner, 0.5 + s * inner)]]));
      }
      return marks;
    }
    case 'accent':
      return fan(0.42, 0.92).map(([a, b]) => open([['M', a], ['L', b]]));
    case 'bars':
      // Thin bars along the same fan, each as wide as a tenth of the box's smaller side.
      return fan(0.4, 0.92).map(([a, b]) => {
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const half = Math.min(w, h) * 0.06;
        const nx = (-(b[1] - a[1]) / len) * half, ny = ((b[0] - a[0]) / len) * half;
        return shut([['M', [a[0] + nx, a[1] + ny]], ['L', [b[0] + nx, b[1] + ny]], ['L', [b[0] - nx, b[1] - ny]], ['L', [a[0] - nx, a[1] - ny]], ['L', [a[0] + nx, a[1] + ny]]]);
      });
    case 'heart':
      return [shut([
        ['M', p(0.5, 0.27)], ['C', p(0.5, 0.04), p(0.04, 0.0), p(0.04, 0.33)], ['C', p(0.04, 0.6), p(0.36, 0.76), p(0.5, 0.96)],
        ['C', p(0.64, 0.76), p(0.96, 0.6), p(0.96, 0.33)], ['C', p(0.96, 0.0), p(0.5, 0.04), p(0.5, 0.27)],
      ])];
    case 'check':
      return [open([['M', p(0.06, 0.55)], ['Q', p(0.22, 0.68), p(0.36, 0.94)], ['Q', p(0.56, 0.4), p(0.95, 0.06)]])];
    case 'swoosh': {
      // A curl from the lower left over to the right, with an open head where it ends (sized by the box, not stretched).
      const s = p(0.06, 0.9), c1 = p(0.04, 0.22), c2 = p(0.6, 0.02), e = p(0.94, 0.42);
      const a = Math.atan2(e[1] - c2[1], e[0] - c2[0]);
      const len = Math.min(w, h) * 0.28;
      const back = (d: number): Point => [e[0] - Math.cos(a + d) * len, e[1] - Math.sin(a + d) * len];
      return [open([['M', s], ['C', c1, c2, e]]), open([['M', back(0.45)], ['L', e], ['L', back(-0.45)]])];
    }
    case 'scribble': {
      // Two loops a little apart, as a ring drawn quickly round something.
      const pts: Point[] = [];
      const steps = 56;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const a = -0.6 + t * TAU * 1.9;
        const r = 0.47 - 0.07 * t;
        pts.push(p(0.5 + 0.05 * t + Math.cos(a) * r, 0.5 - 0.03 * t + Math.sin(a) * (r + 0.02)));
      }
      return [open([['M', pts[0]], ...pts.slice(1).map((q): Cmd => ['L', q])])];
    }
    case 'puff': {
      // Six bumps round an oval, and two short strokes behind it.
      const n = 6, cu = 0.6, cv = 0.52, ru = 0.36, rv = 0.38;
      const at = (a: number, k: number): Point => p(cu + Math.cos(a) * ru * k, cv + Math.sin(a) * rv * k);
      const cmds: Cmd[] = [['M', at(0, 0.9)]];
      for (let i = 1; i <= n; i++) {
        const a = (i / n) * TAU, mid = ((i - 0.5) / n) * TAU;
        cmds.push(['Q', at(mid, 1.3), at(a, 0.9)]);
      }
      return [shut(cmds), open([['M', p(0.03, 0.42)], ['L', p(0.16, 0.42)]]), open([['M', p(0.06, 0.6)], ['L', p(0.18, 0.6)]])];
    }
  }
}

const fmt = (v: number) => String(Math.round(v * 100) / 100);
const pt = ([px, py]: Point) => `${fmt(px)} ${fmt(py)}`;

/** The mark as an SVG path (scene coordinates). */
export function partPath(part: EffectPart): string {
  const d = part.cmds.map((c) => (c[0] === 'M' ? `M ${pt(c[1])}` : c[0] === 'L' ? `L ${pt(c[1])}` : c[0] === 'Q' ? `Q ${pt(c[1])} ${pt(c[2])}` : `C ${pt(c[1])} ${pt(c[2])} ${pt(c[3])}`));
  return part.closed ? `${d.join(' ')} Z` : d.join(' ');
}

/** The mark as a polyline (curves cut into short steps), for clicks. Closed marks end back at their start. */
export function partOutline(part: EffectPart): Point[] {
  const out: Point[] = [];
  let at: Point = [0, 0];
  const STEPS = 8;
  for (const c of part.cmds) {
    if (c[0] === 'M' || c[0] === 'L') {
      at = c[1];
      out.push(at);
    } else if (c[0] === 'Q') {
      const [, q, e] = c;
      for (let i = 1; i <= STEPS; i++) {
        const t = i / STEPS, u = 1 - t;
        out.push([u * u * at[0] + 2 * u * t * q[0] + t * t * e[0], u * u * at[1] + 2 * u * t * q[1] + t * t * e[1]]);
      }
      at = e;
    } else {
      const [, c1, c2, e] = c;
      for (let i = 1; i <= STEPS; i++) {
        const t = i / STEPS, u = 1 - t;
        const bx = u * u * u * at[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * e[0];
        const by = u * u * u * at[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * e[1];
        out.push([bx, by]);
      }
      at = e;
    }
  }
  if (part.closed && out.length) out.push(out[0]);
  return out;
}

function distToSegment(x: number, y: number, [ax, ay]: Point, [bx, by]: Point): number {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
}

function inside(x: number, y: number, pts: readonly Point[]): boolean {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/**
 * Whether x, y (unturned scene point) is on the effect: near one of its marks, or inside a closed one (filled or
 * not, so a heart is easy to pick up). Open marks only near their lines (the middle of focus lines is not it).
 */
export function hitsEffect(el: EffectElement, x: number, y: number, tolerance: number): boolean {
  const reach = tolerance + el.strokeWidth / 2;
  for (const part of effectParts(el)) {
    const line = partOutline(part);
    if (part.closed && line.length >= 3 && inside(x, y, line)) return true;
    for (let i = 1; i < line.length; i++) if (distToSegment(x, y, line[i - 1], line[i]) <= reach) return true;
  }
  return false;
}

/** The 効果線 window's saved state: open or not, and the next effect's kind (missing or damaged: closed, the first). */
export function readEffectPrefs(prefs: Readonly<Record<string, unknown>>): { effectsOpen: boolean; currentEffectKind: EffectKind } {
  return { effectsOpen: prefs.effectsOpen === true, currentEffectKind: isEffectKind(prefs.currentEffectKind) ? prefs.currentEffectKind : DEFAULT_EFFECT };
}
