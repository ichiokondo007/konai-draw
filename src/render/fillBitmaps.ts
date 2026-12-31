// Pencil fills kept as bitmaps. A pencil fill is hundreds of see-through lines; drawing them again for every
// frame is what made a drawing with a few big ones slow. Here a fill is drawn once into small canvases (tiles,
// in the screen's own pixels) and those are put on the screen afterwards. Nothing here needs a page: the canvases
// come from the host, so the rules (when a fill is drawn again, what is kept) are tested without one.
//
// The picture is the one the lines themselves give:
// - a tile is drawn with the very transform the screen has (zoom, pixel ratio, the element's turn), so it is put
//   down pixel on pixel, never scaled or turned: nothing is blurred;
// - the element's opacity is in the tile (lines drawn one over the other see-through, then put down as they are,
//   give what drawing them straight on the screen gives);
// - the outline, the texts and everything else are drawn as before, over the fill.
import type { Box, DrawElement } from '../core/types.ts';

/** A tile's side at most, in screen pixels. */
export const TILE = 512;
/** The pixels kept at least, whatever the screen's size (4 bytes each: 96 MB). */
const LEAST_BUDGET = 24_000_000;
/** The pixels kept at most, as a multiple of the screen's. */
const BUDGET_SCREENS = 6;
/** A tile not used for this many frames is let go. */
const STALE_FRAMES = 240;

/** A canvas to draw a tile on, and what draws on it (`R`: the rough.js canvas of it). */
export interface TileSurface<R> {
  ctx: CanvasRenderingContext2D;
  rc: R;
  /** What was drawn, as a picture to keep: asked for once, when the tile is drawn. */
  finish(): TileImage;
}

/** A drawn tile. */
export interface TileImage {
  image: CanvasImageSource;
  /** Give its memory back. */
  release(): void;
}

export interface FillBitmapsHost<R> {
  /** A clear canvas of this size (screen pixels); null when none can be made. */
  createSurface(width: number, height: number): TileSurface<R> | null;
}

/** The transform a fill is drawn in: what a context's getTransform gives. */
export interface Matrix { a: number; b: number; c: number; d: number; e: number; f: number }

/** What the screen context is asked for (a CanvasRenderingContext2D has it all). */
export interface FillTarget {
  globalAlpha: number;
  getTransform(): Matrix;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  save(): void;
  restore(): void;
  drawImage(image: CanvasImageSource, x: number, y: number): void;
}

/** One fill to draw. */
export interface FillJob<R = unknown> {
  /** Whose fill it is. */
  id: string;
  /** What the fill looks like apart from where it is (see fillKey). */
  key: string;
  /** The element's corner (unturned scene coordinates): what the fill moves with. */
  anchor: readonly [number, number];
  /** Where it is in the scene, when the context is not in scene coordinates (the anchor is not, then). */
  place?: readonly [number, number];
  /** A box the fill's lines stay in (unturned scene coordinates; see drawablesBounds). */
  bounds: Box;
  /** Draws the fill, as it would be drawn on the screen, on the context given. */
  paint(ctx: CanvasRenderingContext2D, rc: R): void;
}

export interface FillBitmapStats { enabled: boolean; fills: number; tiles: number; pixels: number; budget: number; built: number; drawn: number; passed: number }

/** What a frame may make besides the usual (see beginFrame). */
export interface FrameWork {
  /** Fills put from tiles made where they were before get tiles made where they are. */
  remake?: boolean;
}

export interface FillBitmaps<R = unknown> {
  /** Off: draw says no to everything, so every fill is drawn line by line. */
  enabled: boolean;
  /**
   * Before a frame's fills: the screen canvas's size in its pixels, and what this frame may make. A fill that
   * has no tiles (it is new, or its look changed: a zoom, a turn, a size, a colour) is drawn line by line at
   * the first frame that shows it so, and gets its tiles at the next frame that shows it the same — so nothing
   * is made for a look that is gone the next moment (a zoom or a resize going on). The frame drawn once things
   * have held still (`remake`) also makes again the fills that were moved: while a fill moves, its tiles are put
   * where it now is; at rest it gets the tiles of its own place, which are, pixel for pixel, what its lines give
   * there (a moved fill's lines end a part of a pixel elsewhere).
   */
  beginFrame(width: number, height: number, work?: FrameWork): void;
  /**
   * Put the fill on `ctx` from its tiles, making the ones of it that come into sight. False when it was not
   * drawn — the caller then draws the lines itself: when the fill is not as the frame before showed it (see
   * beginFrame), or when there is no room left for its tiles.
   */
  draw(ctx: FillTarget, job: FillJob<R>): boolean;
  /** Whether a fill of the frame just drawn was drawn line by line for want of tiles the same frame, drawn again, would make. */
  readonly unmade: boolean;
  /** Whether a fill of the frame just drawn was put from tiles made where it was before (a `remake` frame makes its own). */
  readonly moved: boolean;
  /** Let every tile go. */
  clear(): void;
  stats(): FillBitmapStats;
}

/** One element's fill as it is kept: its look, where it was when its tiles were made, and its box in screen pixels. */
interface Entry {
  id: string;
  /** Its look with the zoom, the turn and the opacity (see draw). */
  look: string;
  /** The element's corner when the tiles were made. */
  placeX: number;
  placeY: number;
  /** Where in a pixel the corner was then: its tiles are drawn with it there. */
  phaseX: number;
  phaseY: number;
  /** The fill's box in screen pixels, from the corner's pixel. */
  left: number;
  top: number;
  width: number;
  height: number;
  /** Its tiles' names (see `tiles`). */
  names: Set<string>;
  used: number;
}

interface Tile {
  entry: Entry;
  image: TileImage;
  pixels: number;
  used: number;
}

/** A number as it is told apart in a key: a zoom or a turn that differs by less changes no pixel. */
const q = (v: number): number => Math.round(v * 1e6) / 1e6;

export function createFillBitmaps<R>(host: FillBitmapsHost<R>): FillBitmaps<R> {
  /** Each element's fill, by the element's id: one at most. */
  const entries = new Map<string, Entry>();
  /** Every tile, the one used longest ago first. */
  const tiles = new Map<string, Tile>();
  let frame = 0, pixels = 0, budget = LEAST_BUDGET, screenW = 0, screenH = 0;
  /** Each fill's look at the frame before, and at this one. */
  let before = new Map<string, string>();
  let now = new Map<string, string>();
  let remake = false, unmade = false, moved = false;
  let built = 0, drawn = 0, passed = 0;

  const drop = (name: string, tile: Tile) => {
    tiles.delete(name);
    tile.entry.names.delete(name);
    pixels -= tile.pixels;
    tile.image.release();
  };
  const forget = (entry: Entry) => {
    for (const name of [...entry.names]) {
      const tile = tiles.get(name);
      if (tile) drop(name, tile);
    }
    entries.delete(entry.id);
  };

  /**
   * Room for `more` pixels: the tiles used longest ago go, never one used this frame or the one before — when
   * what is in sight needs more than there is room for, the fills that have their tiles keep them and the others
   * are drawn line by line, instead of each taking the other's tiles frame after frame.
   */
  const makeRoom = (more: number): boolean => {
    if (pixels + more <= budget) return true;
    for (const [name, tile] of tiles) {
      if (tile.used >= frame - 1) break;
      drop(name, tile);
      if (pixels + more <= budget) return true;
    }
    return pixels + more <= budget;
  };

  const self: FillBitmaps<R> = {
    enabled: true,
    get unmade() { return unmade; },
    get moved() { return moved; },
    beginFrame(width, height, work = {}) {
      frame++;
      screenW = width;
      screenH = height;
      budget = Math.max(LEAST_BUDGET, BUDGET_SCREENS * width * height);
      remake = work.remake ?? false;
      before = now;
      now = new Map();
      unmade = false;
      moved = false;
      for (const [name, tile] of tiles) {
        if (tile.used > frame - STALE_FRAMES && pixels <= budget) break;
        drop(name, tile);
      }
      // The fills of elements that are gone (or long out of the drawing shown).
      if (frame % STALE_FRAMES === 0) for (const entry of [...entries.values()]) if (entry.used <= frame - STALE_FRAMES) forget(entry);
    },
    draw(ctx, job) {
      if (!self.enabled) return false;
      const m = ctx.getTransform();
      const alpha = ctx.globalAlpha;
      if (![m.a, m.b, m.c, m.d, m.e, m.f, alpha].every(Number.isFinite)) return false;
      const look = `${job.key}|${q(m.a)},${q(m.b)},${q(m.c)},${q(m.d)}|${q(alpha)}`;
      const [ax, ay] = job.anchor, [placeX, placeY] = job.place ?? job.anchor;
      now.set(job.id, look);
      let entry = entries.get(job.id);
      // Another look: its tiles are of no use.
      if (entry && entry.look !== look) { forget(entry); entry = undefined; }
      let again = false;
      if (entry && (entry.placeX !== placeX || entry.placeY !== placeY)) {
        if (remake) { forget(entry); entry = undefined; again = true; } else moved = true;
      }
      // The anchor on the screen.
      const px = m.a * ax + m.c * ay + m.e, py = m.b * ax + m.d * ay + m.f;
      if (!entry) {
        if (!again && before.get(job.id) !== look) { unmade = true; passed++; return false; }
        const phaseX = px - Math.floor(px), phaseY = py - Math.floor(py);
        const { x, y, width, height } = job.bounds;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const [sx, sy] of [[x, y], [x + width, y], [x, y + height], [x + width, y + height]]) {
          const dx = m.a * sx + m.c * sy + m.e - px, dy = m.b * sx + m.d * sy + m.f - py;
          minX = Math.min(minX, dx); maxX = Math.max(maxX, dx); minY = Math.min(minY, dy); maxY = Math.max(maxY, dy);
        }
        if (![minX, minY, maxX, maxY].every(Number.isFinite)) return false;
        // A pixel more on every side: a line's soft edge.
        const left = Math.floor(phaseX + minX) - 1, top = Math.floor(phaseY + minY) - 1;
        entry = {
          id: job.id, look, placeX, placeY, phaseX, phaseY, left, top,
          width: Math.ceil(phaseX + maxX) + 1 - left, height: Math.ceil(phaseY + maxY) + 1 - top, names: new Set(), used: frame,
        };
        // Kept even with nothing of it in sight: when it comes into sight (a pan), its tiles are made then.
        entries.set(job.id, entry);
      }
      entry.used = frame;
      // The pixel the anchor's pixel is on now: a fill moved by a part of a pixel is put on the nearest whole one.
      const baseX = Math.round(px - entry.phaseX), baseY = Math.round(py - entry.phaseY);
      const x0 = baseX + entry.left, y0 = baseY + entry.top;
      // The tiles in sight.
      const i0 = Math.max(0, Math.floor(-x0 / TILE)), i1 = Math.min(Math.ceil(entry.width / TILE), Math.ceil((screenW - x0) / TILE)) - 1;
      const j0 = Math.max(0, Math.floor(-y0 / TILE)), j1 = Math.min(Math.ceil(entry.height / TILE), Math.ceil((screenH - y0) / TILE)) - 1;
      if (i1 < i0 || j1 < j0) return true;
      const put: { tile: Tile; x: number; y: number }[] = [];
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const name = `${job.id}|${i},${j}`;
          let tile = tiles.get(name);
          if (tile) {
            tiles.delete(name);
          } else {
            const w = Math.min(TILE, entry.width - i * TILE), h = Math.min(TILE, entry.height - j * TILE);
            const surface = makeRoom(w * h) ? host.createSurface(w, h) : null;
            if (!surface) { passed++; return false; }
            // The screen's transform, moved so that the anchor is where it was when the first tile was drawn.
            surface.ctx.setTransform(m.a, m.b, m.c, m.d, m.e - px + entry.phaseX - entry.left - i * TILE, m.f - py + entry.phaseY - entry.top - j * TILE);
            surface.ctx.globalAlpha = alpha;
            job.paint(surface.ctx, surface.rc);
            tile = { entry, image: surface.finish(), pixels: w * h, used: frame };
            entry.names.add(name);
            pixels += tile.pixels;
            built++;
          }
          tile.used = frame;
          tiles.set(name, tile);
          put.push({ tile, x: x0 + i * TILE, y: y0 + j * TILE });
        }
      }
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      for (const p of put) ctx.drawImage(p.tile.image.image, p.x, p.y);
      ctx.restore();
      drawn++;
      return true;
    },
    clear() {
      for (const entry of [...entries.values()]) forget(entry);
      before = new Map();
      now = new Map();
    },
    stats: () => ({ enabled: self.enabled, fills: entries.size, tiles: tiles.size, pixels, budget, built, drawn, passed }),
  };
  return self;
}

/**
 * What an element's pencil fill looks like, apart from where the element is. Everything of the element is in it
 * but what is known not to touch the fill — its place, its texts, its connection points, its bucket fills, its
 * groups and name — so a field added later is taken for one that does (the fill is then drawn again when it
 * changes, at worst for nothing). A table's cells are in it with their colours only. The zoom, the turn and the
 * opacity come from the context (see draw).
 */
export function fillKey(el: DrawElement): string {
  const { x: _x, y: _y, groupIds: _g, key: _k, ...rest } = el;
  const o: Record<string, unknown> = rest;
  for (const k of ['labels', 'labelSize', 'labelFont', 'ports', 'fills']) delete o[k];
  if (el.type === 'table') {
    delete o.headerTextColor;
    o.cells = el.cells.map((row) => row.map((cell) => cell.fill ?? 0));
  }
  return JSON.stringify(o);
}

/** What is read of a rough.js drawable: its lines' widths and the points they go through. */
export interface LineDrawing {
  options: { strokeWidth: number; fillWeight: number };
  sets: readonly { ops: readonly { data: readonly number[] }[] }[];
}

/**
 * A box the drawables' lines stay in: every point they are drawn through (a curve stays inside its control
 * points), and their lines' width round it.
 */
export function drawablesBounds(drawables: readonly LineDrawing[]): Box {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, pad = 0;
  for (const d of drawables) {
    pad = Math.max(pad, d.options.strokeWidth, d.options.fillWeight);
    for (const set of d.sets) {
      for (const op of set.ops) {
        for (let i = 0; i + 1 < op.data.length; i += 2) {
          const x = op.data[i], y = op.data[i + 1];
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
  }
  if (minX > maxX || minY > maxY) return { x: 0, y: 0, width: 0, height: 0 };
  return { x: minX - pad, y: minY - pad, width: maxX - minX + pad * 2, height: maxY - minY + pad * 2 };
}
