// Canvas rendering with rough.js. Needs a 2D context; no application state.
import { TAG_FONT_SIZE, TAG_HEIGHT, TAG_PADDING } from './core/idTags.ts';
import { shapeParts } from './core/shapes.ts';
import type { IdTag } from './core/idTags.ts';
import { freeshapePath } from './core/freeshapeForm.ts';
import { centerOf, normalizeAngle } from './core/rotate.ts';
import type { RoughCanvas } from 'roughjs/bin/canvas';
import type { Drawable, Options } from 'roughjs/bin/core';
import { penPoints } from './core/pen.ts';
import type { TableElement, BlockArrowElement, Box, BraceElement, EffectElement, DrawElement, FreedrawElement, FreeshapeElement, HighlightElement, ImageElement, LinearElement, Point, ShapeElement, View } from './core/types.ts';
import { canHoldFills, fromRatio } from './core/fill.ts';
import type { FillOwner } from './core/fill.ts';
import { blockArrowPoints } from './core/blockArrow.ts';
import { bracePath } from './core/brace.ts';
import { FILLABLE_EFFECTS, effectParts, partPath } from './core/effects.ts';
import { linePath } from './core/route.ts';
import { arrowheadPoints, lineDots } from './core/arrowheads.ts';
import { canHoldLabels } from './core/labels.ts';
import type { ImageSource } from './imageStore.ts';
import { ACCENT, TracedPath, cache, drawFillBitmap, fillOptions, roundedRectPath } from './render/shared.ts';
import type { PencilBitmaps } from './render/shared.ts';
import { cornerRadiusOf, fillLayers, hasFill } from './core/look.ts';
import { drawCellRange, drawTable, drawTableTabs } from './render/table.ts';
import type { CellRange } from './core/table.ts';
import { drawMermaid } from './render/mermaid.ts';
import type { MermaidSource } from './mermaidStore.ts';
import { drawBlur, drawBlurOutlines, forgetBlurScratch } from './render/blur.ts';
import { drawLineLabel, drawNote, drawPorts, drawShapeLabels, drawText, fontFor } from './render/text.ts';
import { isBindable, jointDots } from './core/bindings.ts';
import { canHoldPorts } from './core/ports.ts';
import { drawBindTarget, drawGroupFrame, drawSelection } from './render/overlay.ts';
import type { EndHandle, SelectionFrame } from './render/overlay.ts';

export { ACCENT, fontFor, forgetBlurScratch };
export type { EndHandle, SelectionFrame };

/** What drawScene draws besides the elements. */
export interface SceneOptions {
  background?: string;
  selected?: readonly DrawElement[];
  selectionFrame?: SelectionFrame | null;
  /** A lone selected line or arrow: its two end dots, shown instead of the frame. */
  endHandles?: readonly EndHandle[] | null;
  /** A lone selected block arrow: its yellow handles (head length, shaft width), in scene coordinates. */
  shapeHandles?: readonly Point[] | null;
  /** A lone selected straight line: its turns and, faint, its sections' middles, in scene coordinates. */
  waypoints?: readonly { point: Point; virtual: boolean }[] | null;
  /** The chosen point of a lone selected curve: its handles, each from the point to its tip, in scene coordinates. */
  curveHandles?: readonly { tip: Point; from: Point }[] | null;
  /** That point itself: its dot is lit. */
  activePoint?: Point | null;
  /** The shape a line end being drawn or dragged would connect to: outlined. */
  bindTarget?: DrawElement | null;
  /** The connection point of `bindTarget` the end would be tied to (shown filled; its other ports as rings). */
  bindPort?: string | null;
  /** The anchor on `bindTarget` the end would be fixed on (Alt held): shares of its box, shown as a mark. */
  bindAnchor?: Point | null;
  /** The rubber band, in scene coordinates. */
  selectionBox?: Box | null;
  /** The box round the entered group: a light dashed frame, so it is plain the group is open. */
  groupFrame?: Box | null;
  dpr?: number;
  /** An element hidden while its text is edited. */
  skipId?: string | null;
  /** The lone selected table's row and column tabs, the chosen ones lit. */
  tableTabs?: { table: TableElement; chosen: CellRange | null } | null;
  /** The cells chosen in a table: a thick frame round them. */
  cellRange?: { table: TableElement; range: CellRange } | null;
  /** A note whose text is being typed: drawn without its text, which the text box shows. */
  bareId?: string | null;
  /** Show every blur's outline (the blur tool is picked); a selected blur's outline is shown anyway. */
  blurOutlines?: boolean;
  images?: ImageSource;
  /** What the Mermaid diagrams are drawn from; without it, their frames only. */
  mermaids?: MermaidSource;
  /**
   * The picture the fill tool searches: no fills, the rectangles, diamonds, ellipses, block arrows and freeshapes
   * without their backgrounds (outlines only), so a hatched shape fills whole, and every outline and pen stroke
   * solid (no dashes or dots), so their gaps do not leak. Everything else as usual.
   */
  plain?: boolean;
  /**
   * Where pencil fills are kept as bitmaps (see render/fillBitmaps.ts): the screen's, so that a frame puts them
   * down instead of drawing their lines again. Left out (an export, the tools' own pictures): every line is drawn.
   */
  fillBitmaps?: PencilBitmaps;
  /** Something is being dragged: what is slow to make again may wait until it is let go (a Mermaid diagram of another size: render/mermaid.ts). */
  held?: boolean;
}


/** The outline-only shapes of the fill tool's picture, cached like the drawables (render/shared.ts). */
const plainCache = new WeakMap<DrawElement, Drawable[]>();
/** A freeshape's smooth outline in scene coordinates, cached like the drawables. */
const outlineCache = new WeakMap<DrawElement, Path2D>();
/** Each fill of an owner as a path in the owner's unturned scene coordinates, cached like the drawables. */
const fillCache = new WeakMap<DrawElement, { color: string; path: Path2D }[]>();
/** How many of an element's cached drawables, from the first, are its pencil fill (the rest: its outline). */
const pencilCounts = new WeakMap<DrawElement, number>();

function roughOptions(el: DrawElement): Options {
  // A hatched fill's lines (their width, gap and direction): as written, else as they always were (see fillLayers).
  // A pencil fill is drawn apart, in layers (see buildDrawables): here its shape gets its outline only.
  const lines = el.fillStyle === 'pencil' ? undefined : fillLayers(el)[0];
  const opts: Options = {
    seed: el.seed,
    roughness: el.roughness,
    stroke: el.strokeColor,
    strokeWidth: el.strokeWidth,
    fillStyle: el.fillStyle === 'pencil' ? 'solid' : el.fillStyle,
    fillWeight: lines?.fillWeight ?? Math.max(0.5, el.strokeWidth / 2),
    hachureGap: lines?.hachureGap ?? el.strokeWidth * 4,
    ...(lines?.hachureAngle === undefined ? {} : { hachureAngle: lines.hachureAngle }),
    // Keep corners where the user put them, even when the line wobbles.
    preserveVertices: true,
  };
  if (el.backgroundColor && el.backgroundColor !== 'transparent' && el.fillStyle !== 'pencil') opts.fill = el.backgroundColor;
  if (el.strokeStyle === 'dashed') opts.strokeLineDash = [8, 8];
  if (el.strokeStyle === 'dotted') opts.strokeLineDash = [1.5, 6];
  return opts;
}

/** Whether an element is coloured in with pencil lines (it has a background, and its kind is filled). */
const pencilled = (el: DrawElement): boolean => el.fillStyle === 'pencil' && !!el.backgroundColor && el.backgroundColor !== 'transparent' && hasFill(el.type);

/**
 * The fill tool's picture of an outline: no background, solid, and dark even with no line (なし), so the fill
 * stops at a shape's edge however it is drawn.
 */
function probeOptions(el: DrawElement): Options {
  const o = roughOptions(el);
  return { ...o, fill: undefined, strokeLineDash: undefined, stroke: el.strokeColor === 'transparent' ? PROBE_EDGE : o.stroke };
}
const PROBE_EDGE = '#1e1e1e';


type Built = ShapeElement | BlockArrowElement | BraceElement | LinearElement | EffectElement;
function buildDrawables(rc: RoughCanvas, el: Built, outlineOnly = false): Drawable[] {
  // The fill tool's picture: outlines only, and solid, so a dashed or dotted outline still closes its inside.
  if (outlineOnly) return shapeDrawables(rc, el, probeOptions(el), true);
  const outline = shapeDrawables(rc, el, roughOptions(el), false);
  // A pencil fill: the shape coloured in layer by layer (no outline), then its outline over them.
  if (!pencilled(el)) return outline;
  const fill = fillOptions(el, el.backgroundColor).flatMap((o) => shapeDrawables(rc, el, o, false, true));
  pencilCounts.set(el, fill.length);
  return [...fill, ...outline];
}

/** The element's shape drawn with `o`. `fillOnly`: a pass that only colours in (parts that close nothing, and the marks drawn in the line's colour, are left out). */
function shapeDrawables(rc: RoughCanvas, el: Built, o: Options, outlineOnly: boolean, fillOnly = false): Drawable[] {
  const g = rc.generator;
  const { x, y, width: w, height: h } = el;
  switch (el.type) {
    case 'rectangle':
      // Drawn as another shape (see core/shapes.ts): its parts as paths; a part that closes nothing takes no background.
      if (el.shape) return shapeParts(el.shape, { x, y, width: w, height: h }, el.direction).filter((part) => part.fill || !fillOnly).map((part) => g.path(part.d, part.fill ? o : { ...o, fill: undefined }));
      return [cornerRadiusOf(el) > 0 ? g.path(roundedRectPath(x, y, w, h, cornerRadiusOf(el)), o) : g.rectangle(x, y, w, h, o)];
    case 'diamond':
      return [g.polygon([[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]], o)];
    case 'ellipse':
      return [g.ellipse(x + w / 2, y + h / 2, w, h, o)];
    case 'blockArrow': {
      // Always sharp corners. A damaged one with no size has fewer than three points and draws nothing.
      const pts = blockArrowPoints(el);
      return pts.length >= 3 ? [g.polygon(pts, o)] : [];
    }
    case 'effect':
      // Each mark: closed ones take the background (if the kind has one), open ones none; the !! dots are
      // filled with the line's colour.
      return effectParts(el).filter((part) => !fillOnly || (!part.ink && part.closed && FILLABLE_EFFECTS.has(el.kind))).map((part) => {
        // The dots are small: drawn with little wobble, or they turn to scribbles.
        const ink = outlineOnly ? PROBE_EDGE : el.strokeColor === 'transparent' ? undefined : el.strokeColor;
        const fill = part.ink ? { fill: ink, fillStyle: 'solid', strokeLineDash: undefined, roughness: Math.min(el.roughness, 0.4) }
          : part.closed && FILLABLE_EFFECTS.has(el.kind) ? {} : { fill: undefined };
        return g.path(partPath(part), { ...o, ...fill });
      });
    case 'brace':
      // A line only: never a background.
      return [g.path(bracePath(el), { ...o, fill: undefined })];
    case 'line':
    case 'arrow': {
      const lineOpts = { ...o, fill: undefined };
      // Round elbows and curves are paths; anything else a line through its points.
      const d = linePath(el);
      const list = [d ? g.path(d, lineOpts) : g.linearPath(el.points.map(([px, py]): Point => [x + px, y + py]), lineOpts)];
      const headOpts = { ...lineOpts, strokeLineDash: undefined };
      const ends: readonly ('start' | 'end')[] = ['start', 'end'];
      for (const end of ends) {
        const kind = end === 'start' ? el.startArrowhead : el.endArrowhead;
        const head = kind && kind !== 'dot' ? arrowheadPoints(el, end) : null;
        if (!head) continue;
        const [tip, a, b] = head;
        // ＜: two strokes back from the tip; ▲: a triangle filled with the line's colour.
        if (kind === 'triangle') list.push(g.polygon([tip, a, b], { ...headOpts, fill: el.strokeColor, fillStyle: 'solid' }));
        else for (const [px, py] of [a, b]) list.push(g.line(tip[0], tip[1], px, py, headOpts));
      }
      // ●: filled with the line's colour, its outline inside its radius; with little wobble, as it is small.
      for (const { center: [cx, cy], radius } of lineDots(el)) {
        list.push(g.circle(cx, cy, Math.max(1, 2 * radius - el.strokeWidth), { ...headOpts, roughness: Math.min(el.roughness, 0.4), fill: el.strokeColor, fillStyle: 'solid' }));
      }
      return list;
    }
    default:
      return [];
  }
}

/**
 * The smoothed path through the points (scene coordinates), added to `path`: a curve through the midpoints
 * between them, the points themselves its control points. Open, it runs from the first point to the last;
 * closed, it goes round through the midpoint between the last and the first too. The pen, the highlighter
 * and the freeshape all draw with it, so a freeshape's outline is a pen line joined up. `toEnd` (an open one of
 * few points, a なめらか pen stroke): the last curve runs on to the last point, as a line's smooth corners do.
 */
function smoothPoints(path: CanvasPath, pts: readonly Point[], closed: boolean, toEnd = false) {
  const n = pts.length;
  const mid = (i: number): Point => {
    const a = pts[i], b = pts[(i + 1) % n];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  if (closed && n >= 3) {
    const start = mid(n - 1);
    path.moveTo(start[0], start[1]);
    for (let i = 0; i < n; i++) {
      const m = mid(i);
      path.quadraticCurveTo(pts[i][0], pts[i][1], m[0], m[1]);
    }
    path.closePath();
    return;
  }
  path.moveTo(pts[0][0], pts[0][1]);
  if (n === 2) {
    path.lineTo(pts[1][0], pts[1][1]);
  } else {
    const last = pts[n - 1];
    for (let i = 1; i < n - 1; i++) {
      const m = toEnd && i === n - 2 ? last : mid(i);
      path.quadraticCurveTo(pts[i][0], pts[i][1], m[0], m[1]);
    }
    if (!toEnd) path.lineTo(last[0], last[1]);
  }
}

/** The points a pen, highlighter or freeshape stroke is drawn through, in the scene (a なめらか pen stroke's: see pen.ts). */
const scenePoints = (el: FreedrawElement | HighlightElement | FreeshapeElement): Point[] => (el.type === 'freedraw' ? penPoints(el) : el.points).map(([px, py]): Point => [el.x + px, el.y + py]);

/** The path through the points of a pen or highlighter stroke, smoothed: one path, so one stroke() draws it whole. */
function smoothPath(ctx: CanvasRenderingContext2D, el: FreedrawElement | HighlightElement) {
  ctx.beginPath();
  smoothPoints(ctx, scenePoints(el), false, el.type === 'freedraw' && el.smooth === true);
}

/** A pen's line: its colour, width, round ends and (unless `solid`) its dashes or dots. `solid` (the fill tool's
 * picture) draws a freeshape with no line (なし) dark, so the fill stops at its edge. */
function penLine(ctx: CanvasRenderingContext2D, el: FreedrawElement | FreeshapeElement, solid: boolean) {
  ctx.strokeStyle = solid && el.strokeColor === 'transparent' ? PROBE_EDGE : el.strokeColor;
  ctx.lineWidth = el.strokeWidth * 1.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (!solid && el.strokeStyle === 'dashed') ctx.setLineDash([8, 8]);
  if (!solid && el.strokeStyle === 'dotted') ctx.setLineDash([1.5, 6]);
}

/** A pen stroke; `solid` (the fill tool's picture) draws a dashed or dotted one without its gaps. */
function drawFreedraw(ctx: CanvasRenderingContext2D, el: FreedrawElement, solid = false) {
  ctx.save();
  penLine(ctx, el, solid);
  smoothPath(ctx, el);
  ctx.stroke();
  ctx.restore();
}

/**
 * A freeshape: its background inside the closed outline (even-odd, so a figure eight's two lobes are both
 * inside), then the outline as a pen draws its line. A solid background fills the outline; hatching is drawn
 * by rough.js (with the shape's roughness) over the points and clipped to the outline, so it never strays
 * outside, a dent or a crossing included. `plain` (the fill tool's picture): the outline alone, solid.
 */
function drawFreeshape(ctx: CanvasRenderingContext2D, rc: RoughCanvas, el: FreeshapeElement, plain: boolean, bitmaps?: PencilBitmaps) {
  // A damaged one with fewer than three points has no inside and draws nothing (files never keep one).
  if (el.points.length < 3) return;
  if (el.form !== 'hand') {
    // Not by hand: drawn as a block arrow is, by rough.js, its line wobbling.
    const store = plain ? plainCache : cache;
    let drawables = store.get(el);
    if (!drawables) {
      const o = plain ? probeOptions(el) : roughOptions(el);
      // An ellipse, or round corners: a path; sharp corners: a polygon.
      const d = freeshapePath(el);
      const drawn = (with_: Options): Drawable => (d ? rc.generator.path(d, with_) : rc.generator.polygon(scenePoints(el), with_));
      // A pencil fill: coloured in layer by layer, then its outline over them (as the box shapes are).
      drawables = !plain && pencilled(el) ? [...fillOptions(el, el.backgroundColor).map(drawn), drawn(o)] : [drawn(o)];
      store.set(el, drawables);
      if (drawables.length > 1) pencilCounts.set(el, drawables.length - 1);
    }
    drawWithFill(ctx, rc, el, drawables, plain, bitmaps);
    return;
  }
  let outline = outlineCache.get(el);
  if (!outline) {
    outline = new TracedPath();
    smoothPoints(outline, scenePoints(el), true);
    outlineCache.set(el, outline);
  }
  ctx.save();
  if (!plain && el.backgroundColor && el.backgroundColor !== 'transparent') {
    if (el.fillStyle === 'solid') {
      ctx.fillStyle = el.backgroundColor;
      ctx.fill(outline, 'evenodd');
    } else {
      let drawables = cache.get(el);
      if (!drawables) {
        // Hatched, cross-hatched or pencil: the lines (a pencil's in layers), cut to the outline below.
        drawables = el.fillStyle === 'pencil' ? fillOptions(el, el.backgroundColor).map((o) => rc.generator.polygon(scenePoints(el), o))
          : [rc.generator.polygon(scenePoints(el), { ...roughOptions(el), stroke: 'none', strokeLineDash: undefined })];
        cache.set(el, drawables);
      }
      const inside = (c: CanvasRenderingContext2D) => c.clip(outline, 'evenodd');
      if (!(el.fillStyle === 'pencil' && drawFillBitmap(bitmaps, ctx, el, drawables, inside))) {
        ctx.save();
        inside(ctx);
        for (const d of drawables) rc.draw(d);
        ctx.restore();
      }
    }
  }
  penLine(ctx, el, plain);
  ctx.stroke(outline);
  ctx.restore();
}

/**
 * An element's cached drawables: its pencil fill (the first of them, when it has one) from its bitmap where there
 * is one, else line by line; then the rest (its outline), always line by line.
 */
function drawWithFill(ctx: CanvasRenderingContext2D, rc: RoughCanvas, el: DrawElement, drawables: readonly Drawable[], plain: boolean, bitmaps: PencilBitmaps | undefined) {
  const fill = plain || !bitmaps ? 0 : pencilCounts.get(el) ?? 0;
  const from = fill && drawFillBitmap(bitmaps, ctx, el, drawables.slice(0, fill)) ? fill : 0;
  for (let i = from; i < drawables.length; i++) rc.draw(drawables[i]);
}

/**
 * A highlighter stroke: one smooth path stroked once, multiplied with what is under it, so dark text under it
 * stays dark, paper takes its colour, and the stroke is no darker where it crosses itself (two strokes that
 * overlap do darken, as real ink does). Square ends, round corners, no wobble; the opacity is the globalAlpha
 * drawElement set. Everything set here is put back by restore, so nothing after it is multiplied.
 */
function drawHighlight(ctx: CanvasRenderingContext2D, el: HighlightElement) {
  if (el.points.length < 2) return;
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.strokeStyle = el.strokeColor;
  ctx.lineWidth = el.strokeWidth;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);
  smoothPath(ctx, el);
  ctx.stroke();
  ctx.restore();
}

/** How far (scene units) a fill's outline is rounded at a corner between two long sides. */
const FILL_ROUNDING = 2;

/**
 * A ring as a smooth closed path: each corner cut by a curve that starts and ends on its two sides, at most
 * half a side or FILL_ROUNDING from the corner, so the pixel steps of a traced outline smooth out while the
 * corners of a large straight-sided region stay where they are.
 */
function addSmoothRing(path: Path2D, ring: readonly Point[]) {
  const n = ring.length;
  if (n < 3) return;
  const toward = (p: Point, q: Point): Point => {
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const t = d > 0 ? Math.min(0.5, FILL_ROUNDING / d) : 0;
    return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  };
  for (let i = 0; i < n; i++) {
    const prev = ring[(i + n - 1) % n], p = ring[i], next = ring[(i + 1) % n];
    const a = toward(p, prev), b = toward(p, next);
    if (i === 0) path.moveTo(a[0], a[1]);
    else path.lineTo(a[0], a[1]);
    path.quadraticCurveTo(p[0], p[1], b[0], b[1]);
  }
  path.closePath();
}

/**
 * The owner's fills, right after the owner, in the transform drawElement set (so turned with it) and at its
 * opacity: each one path (outer ring and holes, even-odd) multiplied with what is under it, so the owner's dark
 * lines stay dark and its white takes the colour. Never wobbly.
 */
function drawFills(ctx: CanvasRenderingContext2D, el: FillOwner) {
  const fills = el.fills;
  if (!fills?.length) return;
  let paths = fillCache.get(el);
  if (!paths) {
    paths = fills.map((f) => {
      const path = new TracedPath();
      for (const ring of fromRatio(el, f.rings, false)) addSmoothRing(path, ring);
      return { color: f.color, path };
    });
    fillCache.set(el, paths);
  }
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  for (const { color, path } of paths) {
    ctx.fillStyle = color;
    ctx.fill(path, 'evenodd');
  }
  ctx.restore();
}

function drawImage(ctx: CanvasRenderingContext2D, el: ImageElement, images: ImageSource | undefined) {
  const img = images ? images.get(el.fileId) : 'missing';
  if (img === 'loading') return;
  if (img !== 'missing') {
    ctx.drawImage(img, el.x, el.y, el.width, el.height);
    return;
  }
  // The picture's data is gone: show where it was so it can still be selected and deleted.
  ctx.strokeStyle = '#868e96';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.strokeRect(el.x, el.y, el.width, el.height);
  ctx.setLineDash([]);
  ctx.fillStyle = '#868e96';
  ctx.font = '12px system-ui, "Noto Sans CJK JP", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('画像が見つかりません', el.x + el.width / 2, el.y + el.height / 2, el.width);
}

/**
 * `images` resolves an image element's fileId: { get(fileId) → HTMLImageElement | 'loading' | 'missing' }.
 * `hideText`: a note is drawn without its text (it is being typed). `plain`: as for the fill tool's picture
 * (no fills, shapes without their backgrounds, outlines solid; see SceneOptions.plain). `bitmaps`: where pencil
 * fills are kept as bitmaps (see SceneOptions.fillBitmaps); without it every line is drawn. `mermaids`: what the
 * Mermaid diagrams are drawn from. `held`: see SceneOptions.held.
 */
export function drawElement(
  ctx: CanvasRenderingContext2D, rc: RoughCanvas, el: DrawElement, images?: ImageSource, hideText = false, plain = false, background = '#ffffff',
  bitmaps?: PencilBitmaps, mermaids?: MermaidSource, held = false,
) {
  ctx.save();
  // A blur is never see-through: the original would show through it.
  ctx.globalAlpha = el.type === 'blur' ? 1 : Math.max(0, Math.min(1, el.opacity / 100));
  const angle = normalizeAngle(el.angle);
  if (angle) {
    const [cx, cy] = centerOf(el);
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.translate(-cx, -cy);
  }
  if (el.type === 'image') {
    drawImage(ctx, el, images);
  } else if (el.type === 'freedraw') {
    drawFreedraw(ctx, el, plain);
  } else if (el.type === 'freeshape') {
    drawFreeshape(ctx, rc, el, plain, bitmaps);
  } else if (el.type === 'highlight') {
    drawHighlight(ctx, el);
  } else if (el.type === 'text') {
    drawText(ctx, el);
  } else if (el.type === 'note') {
    drawNote(ctx, rc, el, hideText);
  } else if (el.type === 'blur') {
    drawBlur(ctx, el);
  } else if (el.type === 'table') {
    drawTable(ctx, rc, el, plain, null, bitmaps);
  } else if (el.type === 'mermaid') {
    drawMermaid(ctx, rc, el, mermaids, background, bitmaps, held);
  } else {
    const store = plain ? plainCache : cache;
    let drawables = store.get(el);
    if (!drawables) {
      drawables = buildDrawables(rc, el, plain);
      store.set(el, drawables);
    }
    drawWithFill(ctx, rc, el, drawables, plain, bitmaps);
  }
  // A picture still loading shows nothing yet, nor do its fills.
  if (!plain && canHoldFills(el) && !(el.type === 'image' && images?.get(el.fileId) === 'loading')) drawFills(ctx, el);
  // A shape's texts, turned with it; never in the fill tool's picture (they are no edges).
  if (!plain && canHoldLabels(el)) drawShapeLabels(ctx, el);
  // Its connection points: a dot and a name each, turned with it.
  if (!plain && canHoldPorts(el) && isBindable(el) && el.ports?.length) drawPorts(ctx, el);
  ctx.restore();
  // A line's label stays level, at the line's middle as drawn (its angle is in where that is).
  if (!plain && (el.type === 'line' || el.type === 'arrow') && el.label) drawLineLabel(ctx, el, background);
}

/**
 * The joints of lines tied to lines (a wire on a rail), each a dot in its line's colour: drawn over the
 * elements, in the transform they were drawn in.
 */
export function drawJoints(ctx: CanvasRenderingContext2D, elements: readonly DrawElement[], skipId: string | null = null) {
  for (const dot of jointDots(elements)) {
    if (dot.line.id === skipId || dot.line.strokeColor === 'transparent') continue;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, dot.line.opacity / 100));
    ctx.fillStyle = dot.line.strokeColor;
    ctx.beginPath();
    ctx.arc(dot.point[0], dot.point[1], dot.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

/**
 * Draw everything. `opts`: background, selected (elements), selectionFrame ({ box, angle }), endHandles (a lone
 * line's end dots), shapeHandles (a lone block arrow's yellow handles), bindTarget (the shape a line end would connect to), selectionBox
 * (rubber band, scene coordinates), dpr, skipId (element hidden while its text is edited), bareId (a note drawn
 * without its text while it is typed), blurOutlines (every blur's outline, else only the selected ones'), images.
 */
export function drawScene(ctx: CanvasRenderingContext2D, rc: RoughCanvas, elements: readonly DrawElement[], view: View, opts: SceneOptions = {}) {
  const dpr = opts.dpr ?? 1;
  const canvas = ctx.canvas;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = opts.background ?? '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const scale = view.zoom * dpr;
  ctx.setTransform(scale, 0, 0, scale, view.scrollX * scale, view.scrollY * scale);
  for (const el of elements) {
    if (el.id !== opts.skipId) drawElement(ctx, rc, el, opts.images, el.id === opts.bareId, opts.plain ?? false, opts.background ?? '#ffffff', opts.fillBitmaps, opts.mermaids, opts.held);
  }
  if (!opts.plain) drawJoints(ctx, elements, opts.skipId ?? null);

  const selectedIds = new Set((opts.selected ?? []).map((el) => el.id));
  drawBlurOutlines(ctx, view, elements, opts.blurOutlines ?? false, selectedIds, dpr);
  if (opts.bindTarget) drawBindTarget(ctx, view, opts.bindTarget, dpr, opts.bindPort ?? null, opts.bindAnchor ?? null);
  if (opts.groupFrame) drawGroupFrame(ctx, view, opts.groupFrame, dpr);
  // The tabs under the selection frame, so its rotation handle shows over them.
  if (opts.tableTabs) drawTableTabs(ctx, opts.tableTabs.table, opts.tableTabs.chosen, view, dpr);
  if (opts.selected?.length) drawSelection(ctx, view, opts.selected, opts.selectionFrame, opts.endHandles, opts.shapeHandles, dpr, opts.waypoints, opts.curveHandles, opts.activePoint);
  if (opts.cellRange) drawCellRange(ctx, opts.cellRange.table, opts.cellRange.range, view, dpr);

  if (opts.selectionBox) {
    const b = opts.selectionBox;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const x = (b.x + view.scrollX) * scale, y = (b.y + view.scrollY) * scale;
    ctx.fillStyle = 'rgba(15, 118, 110, 0.08)';
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = dpr;
    ctx.fillRect(x, y, b.width * scale, b.height * scale);
    ctx.strokeRect(x, y, b.width * scale, b.height * scale);
    ctx.restore();
  }
}

/** The font of id tags: the system's monospace (plain and narrow; not one of the drawing's hand-written fonts). */
const idTagFont = (size: number): string => `${TAG_FONT_SIZE * size}px ui-monospace, "DejaVu Sans Mono", Menlo, Consolas, monospace`;

/** A tag text's width in pixels, in the tags' font at `size` times its usual size. */
export function measureIdTag(ctx: CanvasRenderingContext2D, text: string, size = 1): number {
  ctx.save();
  ctx.font = idTagFont(size);
  const width = ctx.measureText(text).width;
  ctx.restore();
  return Math.ceil(width);
}

/**
 * Id tags drawn over a finished picture, in its pixels (see core/idTags.ts): for each, a dot on its element, a
 * thin line from there to the tag when they stand apart, and the tag — white text on a dark ground with a white
 * edge. Plain on purpose: it must be told from the drawing and read when small.
 */
export function drawIdTags(ctx: CanvasRenderingContext2D, tags: readonly IdTag[]): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  for (const t of tags) {
    // The tag's nearest point to where it belongs.
    const nx = Math.max(t.x, Math.min(t.at[0], t.x + t.width)), ny = Math.max(t.y, Math.min(t.at[1], t.y + t.height));
    if (Math.hypot(nx - t.at[0], ny - t.at[1]) > 1) {
      ctx.strokeStyle = '#1e1e1e';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(t.at[0], t.at[1]);
      ctx.lineTo(nx, ny);
      ctx.stroke();
    }
    ctx.fillStyle = '#1e1e1e';
    ctx.beginPath();
    ctx.arc(t.at[0], t.at[1], 2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  for (const t of tags) {
    ctx.beginPath();
    ctx.roundRect(t.x, t.y, t.width, t.height, 3);
    ctx.fillStyle = 'rgba(30, 30, 30, 0.85)';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;
    ctx.stroke();
    // The tag's height says how big it is (see tagSize in core/idTags.ts).
    ctx.font = idTagFont(t.height / TAG_HEIGHT);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(t.text, t.x + (TAG_PADDING * t.height) / TAG_HEIGHT, t.y + t.height / 2 + 0.5);
  }
  ctx.restore();
}
