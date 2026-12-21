// A drawing context that writes down what is drawn on it as SVG: the part of a canvas's 2D context that the
// drawing code (render.ts, rough.js) uses. The export to SVG hands it over in the canvas's place, so a drawing
// is drawn one way only. Pure, no DOM: what measures text comes from outside.
//
// What it does not do, and why that is enough here: a path is written in the coordinates it was made in and
// turned by the transform in force when it is filled or stroked (the drawing code never changes the transform
// between the two); `filter` (a blur reads pixels) is not recorded: a drawing with a blur is not exported.

/** The first line inside every SVG konai-draw exports: by it the MCP server knows a file it may write over. */
export const SVG_MARK = '<!-- konai-draw export -->';
/** Whether `text` is an SVG konai-draw exported. */
export const isSvgOfOurs = (text: string): boolean => text.slice(0, 600).includes(SVG_MARK);

/** A text's width, and how far below the line it is placed by (a canvas's textBaseline) its writing line lies, in px. */
export interface TextSize { width: number; drop: number }
/** Measures `text` in a canvas font string, placed by `baseline`. */
export type TextMeasurer = (text: string, font: string, baseline: string) => TextSize;

type Matrix = [number, number, number, number, number, number];
/** What is drawn is cut to this: a path, in the transform it was set in; inside the clip before it, when there was one. */
interface Clip { d: string; m: Matrix; rule: string | undefined; within: Clip | null }
interface State {
  m: Matrix; alpha: number; composite: string; fill: string; stroke: string; lineWidth: number; cap: string; join: string;
  dash: number[]; dashOffset: number; font: string; align: string; baseline: string; clip: Clip | null;
  shadowColor: string; shadowBlur: number; shadowOffsetX: number; shadowOffsetY: number;
}

/** A number as SVG writes it: two decimals, no trailing zeros. */
const n = (v: number): string => {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? '0' : String(r);
};
/** Text as XML holds it (the characters XML has no way to write are left out). */
// eslint-disable-next-line no-control-regex
const esc = (s: string): string => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const mul = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
];
/** The transform that undoes `m` (the identity when it cannot be undone). */
const inverse = (m: Matrix): Matrix => {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!det) return [1, 0, 0, 1, 0, 0];
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
};
const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9;
const transformAttr = (m: Matrix): string => (near(m[0], 1) && near(m[1], 0) && near(m[2], 0) && near(m[3], 1) && near(m[4], 0) && near(m[5], 0) ? '' : ` transform="matrix(${m.map((v) => String(Math.round(v * 10000) / 10000)).join(' ')})"`);

/** A canvas colour as SVG's: the colour and how see-through it is (rgba() is not read everywhere). Null: nothing to paint. */
function paint(color: string): { color: string; opacity: number } | null {
  const c = color.trim();
  if (!c || c === 'none' || c === 'transparent') return null;
  const m = /^rgba\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/i.exec(c);
  if (!m) return { color: c, opacity: 1 };
  const a = Number(m[4]);
  return a <= 0 ? null : { color: `rgb(${m[1]},${m[2]},${m[3]})`, opacity: Math.min(1, a) };
}

/** Whether a canvas would take `v` as a colour (it keeps the one it has otherwise). */
const isColor = (v: unknown): v is string => typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(.+\)|hsla?\(.+\)|[a-z]+)$/i.test(v.trim());

/** A canvas font string's parts. */
function fontParts(font: string): { style: string; weight: string; size: number; family: string } {
  const m = /^\s*((?:italic|oblique)\s+)?((?:bold|[1-9]00)\s+)?([\d.]+)px\s+(.+)$/.exec(font);
  return m ? { style: m[1] ? 'italic' : '', weight: m[2] ? m[2].trim() : '', size: Number(m[3]), family: m[4].trim() } : { style: '', weight: '', size: 10, family: 'sans-serif' };
}

/** A path made apart from the context (the canvas's Path2D): one whose `d` is known can be recorded. */
interface WithPath { svgPath?: string }

export interface SvgContext {
  /** The SVG so far, `width` × `height` px. */
  svg(width: number, height: number): string;
}

/**
 * The recording context. Typed loosely on purpose: it stands where a CanvasRenderingContext2D is expected (cast
 * at the place it is handed over), and has exactly the members the drawing code calls.
 */
export function createSvgContext(measure: TextMeasurer): SvgContext & Record<string, unknown> {
  let s: State = {
    m: [1, 0, 0, 1, 0, 0], alpha: 1, composite: 'source-over', fill: '#000000', stroke: '#000000', lineWidth: 1, cap: 'butt', join: 'miter',
    dash: [], dashOffset: 0, font: '10px sans-serif', align: 'start', baseline: 'alphabetic', clip: null,
    shadowColor: 'rgba(0, 0, 0, 0)', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
  };
  const stack: State[] = [];
  let path: string[] = [];
  let body: string[] = [];
  const defs: string[] = [];
  let ids = 0;
  const nextId = (kind: string): string => `kd-${kind}${++ids}`;

  /**
   * The clip in force, for a thing drawn in the transform `m`: SVG reads a clip's path in the coordinates of the
   * thing it cuts (its transform included), a canvas in those the clip was set in — so the path is given the
   * transform that takes the one to the other. One clipPath for each clip and each transform it is used in.
   */
  const clipIds = new Map<Clip, Map<string, string>>();
  function clipAttr(m: Matrix, clip: Clip | null = s.clip): string {
    if (!clip) return '';
    const rel = mul(inverse(m), clip.m);
    const key = rel.map((v) => Math.round(v * 10000)).join(' ');
    const known = clipIds.get(clip) ?? new Map<string, string>();
    clipIds.set(clip, known);
    let id = known.get(key);
    if (!id) {
      id = nextId('clip');
      known.set(key, id);
      defs.push(`<clipPath id="${id}"${clipAttr(m, clip.within)}><path d="${clip.d}"${transformAttr(rel)}${clip.rule === 'evenodd' ? ' clip-rule="evenodd"' : ''}/></clipPath>`);
    }
    return ` clip-path="url(#${id})"`;
  }
  /** What every drawn thing carries: its transform, opacity, blend and clip. */
  const common = (m: Matrix = s.m): string => `${transformAttr(m)}${s.alpha < 1 ? ` opacity="${n(s.alpha)}"` : ''}`
    + `${s.composite === 'multiply' ? ' style="mix-blend-mode:multiply"' : ''}${clipAttr(m)}`;
  const fillAttrs = (rule?: string): string | null => {
    const p = paint(s.fill);
    return p ? ` fill="${esc(p.color)}"${p.opacity < 1 ? ` fill-opacity="${n(p.opacity)}"` : ''}${rule === 'evenodd' ? ' fill-rule="evenodd"' : ''}` : null;
  };
  const strokeAttrs = (): string | null => {
    const p = paint(s.stroke);
    if (!p || !(s.lineWidth > 0)) return null;
    return ` fill="none" stroke="${esc(p.color)}"${p.opacity < 1 ? ` stroke-opacity="${n(p.opacity)}"` : ''} stroke-width="${n(s.lineWidth)}"`
      + `${s.cap !== 'butt' ? ` stroke-linecap="${s.cap}"` : ''}${s.join !== 'miter' ? ` stroke-linejoin="${s.join}"` : ''}`
      + `${s.dash.length ? ` stroke-dasharray="${s.dash.map(n).join(' ')}"${s.dashOffset ? ` stroke-dashoffset="${n(s.dashOffset)}"` : ''}` : ''}`;
  };
  const dOf = (given: unknown): string => (given && typeof given === 'object' ? (given as WithPath).svgPath ?? '' : path.join(' '));
  const isPath = (v: unknown): boolean => !!v && typeof v === 'object';

  /** The soft shadow under what is filled, when one is set (a note's): the same shape, moved and blurred. */
  function shadow(d: string): void {
    const p = paint(s.shadowColor);
    if (!p || !(s.shadowBlur > 0 || s.shadowOffsetX || s.shadowOffsetY)) return;
    // A canvas's shadow is in the picture's pixels whatever the transform: moved after it, blurred in its units.
    const k = Math.hypot(s.m[0], s.m[1]) || 1;
    const id = nextId('shadow');
    const dev = s.shadowBlur / 2 / k;
    defs.push(`<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${n(dev)}"/></filter>`);
    const moved = mul([1, 0, 0, 1, s.shadowOffsetX, s.shadowOffsetY], s.m);
    body.push(`<path d="${d}"${transformAttr(moved)} fill="${esc(p.color)}" fill-opacity="${n(p.opacity * s.alpha)}" filter="url(#${id})"${clipAttr(moved)}/>`);
  }

  /** What was drawn so far is taken away inside `d` (a canvas's destination-out): all of it goes under a mask. */
  function cutOut(d: string): void {
    const id = nextId('cut');
    defs.push(`<mask id="${id}" maskUnits="userSpaceOnUse" x="-100000" y="-100000" width="200000" height="200000"><rect x="-100000" y="-100000" width="200000" height="200000" fill="#fff"/><path d="${d}"${transformAttr(s.m)} fill="#000"/></mask>`);
    body = [`<g mask="url(#${id})">`, ...body, '</g>'];
  }

  function fillPath(d: string, rule?: string): void {
    if (!d) return;
    if (s.composite === 'destination-out') return cutOut(d);
    const attrs = fillAttrs(rule);
    if (!attrs) return;
    shadow(d);
    body.push(`<path d="${d}"${attrs}${common()}/>`);
  }
  function strokePath(d: string): void {
    const attrs = strokeAttrs();
    if (d && attrs) body.push(`<path d="${d}"${attrs}${common()}/>`);
  }
  const rectPath = (x: number, y: number, w: number, h: number): string => `M${n(x)} ${n(y)}H${n(x + w)}V${n(y + h)}H${n(x)}Z`;

  const ctx: SvgContext & Record<string, unknown> = {
    save() { stack.push({ ...s, m: [...s.m], dash: [...s.dash] }); },
    restore() { const top = stack.pop(); if (top) s = top; },
    translate(x: number, y: number) { s.m = mul(s.m, [1, 0, 0, 1, x, y]); },
    rotate(a: number) { const c = Math.cos(a), si = Math.sin(a); s.m = mul(s.m, [c, si, -si, c, 0, 0]); },
    scale(x: number, y: number) { s.m = mul(s.m, [x, 0, 0, y, 0, 0]); },
    transform(a: number, b: number, c: number, d: number, e: number, f: number) { s.m = mul(s.m, [a, b, c, d, e, f]); },
    setTransform(a: number, b: number, c: number, d: number, e: number, f: number) { s.m = [a, b, c, d, e, f]; },
    getTransform() { return { a: s.m[0], b: s.m[1], c: s.m[2], d: s.m[3], e: s.m[4], f: s.m[5] }; },

    beginPath() { path = []; },
    moveTo(x: number, y: number) { path.push(`M${n(x)} ${n(y)}`); },
    lineTo(x: number, y: number) { path.push(`${path.length ? 'L' : 'M'}${n(x)} ${n(y)}`); },
    bezierCurveTo(a: number, b: number, c: number, d: number, x: number, y: number) { path.push(`C${n(a)} ${n(b)} ${n(c)} ${n(d)} ${n(x)} ${n(y)}`); },
    quadraticCurveTo(a: number, b: number, x: number, y: number) { path.push(`Q${n(a)} ${n(b)} ${n(x)} ${n(y)}`); },
    closePath() { path.push('Z'); },
    rect(x: number, y: number, w: number, h: number) { path.push(rectPath(x, y, w, h)); },
    roundRect(x: number, y: number, w: number, h: number, radius: number | number[] = 0) {
      const r = Math.max(0, Math.min(Array.isArray(radius) ? radius[0] ?? 0 : radius, Math.abs(w) / 2, Math.abs(h) / 2));
      if (!r) { path.push(rectPath(x, y, w, h)); return; }
      path.push(`M${n(x + r)} ${n(y)}H${n(x + w - r)}A${n(r)} ${n(r)} 0 0 1 ${n(x + w)} ${n(y + r)}V${n(y + h - r)}A${n(r)} ${n(r)} 0 0 1 ${n(x + w - r)} ${n(y + h)}`
        + `H${n(x + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x)} ${n(y + h - r)}V${n(y + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x + r)} ${n(y)}Z`);
    },
    /** A circle's arc from `a0` to `a1` (radians, clockwise unless `ccw`); a whole turn is two halves. */
    arc(x: number, y: number, r: number, a0: number, a1: number, ccw = false) {
      const at = (a: number): string => `${n(x + r * Math.cos(a))} ${n(y + r * Math.sin(a))}`;
      const start = `${path.length ? 'L' : 'M'}${at(a0)}`;
      if (Math.abs(a1 - a0) >= Math.PI * 2 - 1e-9) {
        path.push(`${start}A${n(r)} ${n(r)} 0 1 ${ccw ? 0 : 1} ${at(a0 + Math.PI)}A${n(r)} ${n(r)} 0 1 ${ccw ? 0 : 1} ${at(a0)}Z`);
        return;
      }
      let sweep = ccw ? a0 - a1 : a1 - a0;
      sweep = ((sweep % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      path.push(`${start}A${n(r)} ${n(r)} 0 ${sweep > Math.PI ? 1 : 0} ${ccw ? 0 : 1} ${at(a1)}`);
    },
    ellipse(x: number, y: number, rx: number, ry: number) {
      path.push(`M${n(x - rx)} ${n(y)}A${n(rx)} ${n(ry)} 0 1 1 ${n(x + rx)} ${n(y)}A${n(rx)} ${n(ry)} 0 1 1 ${n(x - rx)} ${n(y)}Z`);
    },

    fill(a?: unknown, b?: unknown) { fillPath(dOf(a), typeof a === 'string' ? a : typeof b === 'string' ? b : undefined); },
    stroke(a?: unknown) { strokePath(dOf(a)); },
    clip(a?: unknown, b?: unknown) {
      s.clip = { d: dOf(a), m: [...s.m], rule: typeof a === 'string' ? a : typeof b === 'string' ? b : undefined, within: s.clip };
    },
    fillRect(x: number, y: number, w: number, h: number) { fillPath(rectPath(x, y, w, h)); },
    strokeRect(x: number, y: number, w: number, h: number) { strokePath(rectPath(x, y, w, h)); },
    clearRect() { /* nothing is under a picture being written */ },

    measureText(text: string) { return { width: measure(text, s.font, s.baseline).width }; },
    /** A line of text: its place on the writing line worked out here (not every reader knows the other baselines), its width held to the one measured. */
    fillText(text: string, x: number, y: number) {
      const p = paint(s.fill);
      if (!text || !p) return;
      const f = fontParts(s.font);
      const size = measure(text, s.font, s.baseline);
      const base = y + size.drop;
      const anchor = s.align === 'center' ? ' text-anchor="middle"' : s.align === 'right' || s.align === 'end' ? ' text-anchor="end"' : '';
      // The width is the one it has here: with another font where it is shown, the words still fit their box.
      const held = size.width > 0 && [...text].length > 1 ? ` textLength="${n(size.width)}" lengthAdjust="spacingAndGlyphs"` : '';
      body.push(`<text x="${n(x)}" y="${n(base)}" font-family="${esc(f.family)}" font-size="${n(f.size)}"${f.weight ? ` font-weight="${f.weight}"` : ''}${f.style ? ` font-style="${f.style}"` : ''}`
        + ` fill="${esc(p.color)}"${p.opacity < 1 ? ` fill-opacity="${n(p.opacity)}"` : ''}${anchor}${held} xml:space="preserve"${common()}>${esc(text)}</text>`);
    },
    /** A picture, by its address (a data URL here): stretched to the box, as a canvas does. */
    drawImage(img: { src?: string }, x: number, y: number, w: number, h: number) {
      if (!img.src) return;
      body.push(`<image href="${esc(img.src)}" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" preserveAspectRatio="none"${common()}/>`);
    },
    setLineDash(d: number[]) { s.dash = d.every((v) => Number.isFinite(v) && v >= 0) ? [...d] : s.dash; },
    getLineDash() { return [...s.dash]; },

    svg(width: number, height: number): string {
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(width)}" height="${n(height)}" viewBox="0 0 ${n(width)} ${n(height)}">\n${SVG_MARK}\n`
        + `${defs.length ? `<defs>${defs.join('')}</defs>\n` : ''}${body.join('\n')}\n</svg>\n`;
    },
  };
  // The values a canvas keeps: a colour it cannot read leaves the one it had.
  const prop = (name: string, get: () => unknown, set: (v: never) => void) => Object.defineProperty(ctx, name, { get, set, enumerable: true });
  prop('fillStyle', () => s.fill, (v: string) => { if (isColor(v)) s.fill = v; });
  prop('strokeStyle', () => s.stroke, (v: string) => { if (isColor(v)) s.stroke = v; });
  prop('lineWidth', () => s.lineWidth, (v: number) => { if (Number.isFinite(v) && v > 0) s.lineWidth = v; });
  prop('lineCap', () => s.cap, (v: string) => { s.cap = v; });
  prop('lineJoin', () => s.join, (v: string) => { s.join = v; });
  prop('lineDashOffset', () => s.dashOffset, (v: number) => { if (Number.isFinite(v)) s.dashOffset = v; });
  prop('globalAlpha', () => s.alpha, (v: number) => { if (Number.isFinite(v) && v >= 0 && v <= 1) s.alpha = v; });
  prop('globalCompositeOperation', () => s.composite, (v: string) => { s.composite = v; });
  prop('font', () => s.font, (v: string) => { s.font = v; });
  prop('textAlign', () => s.align, (v: string) => { s.align = v; });
  prop('textBaseline', () => s.baseline, (v: string) => { s.baseline = v; });
  prop('shadowColor', () => s.shadowColor, (v: string) => { if (isColor(v)) s.shadowColor = v; });
  prop('shadowBlur', () => s.shadowBlur, (v: number) => { if (Number.isFinite(v) && v >= 0) s.shadowBlur = v; });
  prop('shadowOffsetX', () => s.shadowOffsetX, (v: number) => { if (Number.isFinite(v)) s.shadowOffsetX = v; });
  prop('shadowOffsetY', () => s.shadowOffsetY, (v: number) => { if (Number.isFinite(v)) s.shadowOffsetY = v; });
  prop('filter', () => 'none', () => undefined);
  return ctx;
}
