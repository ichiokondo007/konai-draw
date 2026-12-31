// Pencil fills kept as bitmaps (src/render/fillBitmaps.ts): when a fill is drawn again and when its tiles are
// used as they are, which tiles are made, what is let go — and that a fill moved is the same fill, so its tiles
// may be used where it now is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TILE, createFillBitmaps, drawablesBounds, fillKey } from '../src/render/fillBitmaps.ts';
import type { FillBitmaps, FillJob, FillTarget, LineDrawing, Matrix } from '../src/render/fillBitmaps.ts';
import { createElement } from '../src/core/elements.ts';
import { createTable, updateCells } from '../src/core/table.ts';
import { hasFill } from '../src/core/look.ts';
import { parse } from '../src/core/scene.ts';
import type { DrawElement, TableElement } from '../src/core/types.ts';

/** A stand-in for the screen's context: its transform and opacity, and what was put on it. */
function screen(m: Partial<Matrix> = {}, alpha = 1) {
  const put: { image: unknown; x: number; y: number; alpha: number; matrix: Matrix }[] = [];
  const saved: { matrix: Matrix; alpha: number }[] = [];
  const s = {
    matrix: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, ...m } as Matrix,
    globalAlpha: alpha,
    put,
    getTransform() { return { ...s.matrix }; },
    setTransform(a: number, b: number, c: number, d: number, e: number, f: number) { s.matrix = { a, b, c, d, e, f }; },
    save() { saved.push({ matrix: { ...s.matrix }, alpha: s.globalAlpha }); },
    restore() { const top = saved.pop(); assert.ok(top, 'restore without save'); s.matrix = top.matrix; s.globalAlpha = top.alpha; },
    drawImage(image: unknown, x: number, y: number) { put.push({ image, x, y, alpha: s.globalAlpha, matrix: { ...s.matrix } }); },
  };
  return s;
}

/** A stand-in for the page: counts the tiles made, keeps how each was drawn, says which were let go. */
function page() {
  const made: { width: number; height: number; matrix: Matrix | null; alpha: number; painted: number; released: boolean }[] = [];
  const bitmaps = createFillBitmaps({
    createSurface(width, height) {
      const tile = { width, height, matrix: null as Matrix | null, alpha: 1, painted: 0, released: false };
      made.push(tile);
      const ctx = {
        globalAlpha: 1,
        setTransform(a: number, b: number, c: number, d: number, e: number, f: number) { tile.matrix = { a, b, c, d, e, f }; },
        paint() { tile.painted++; tile.alpha = ctx.globalAlpha; },
      };
      return { ctx: ctx as unknown as CanvasRenderingContext2D, rc: null, finish: () => ({ image: tile as unknown as CanvasImageSource, release: () => { tile.released = true; } }) };
    },
  });
  return { bitmaps, made };
}

const job = (more: Partial<FillJob> = {}): FillJob => ({
  id: 'a', key: 'look', anchor: [100, 50], bounds: { x: 100, y: 50, width: 200, height: 100 },
  paint: (ctx) => (ctx as unknown as { paint(): void }).paint(),
  ...more,
});
type Work = { remake?: boolean };
/** One frame of a 1000 × 800 screen with these fills; what each draw said. */
function frame(bitmaps: FillBitmaps, ctx: FillTarget, jobs: FillJob[] = [job()], work: Work = {}, size: [number, number] = [1000, 800]): boolean[] {
  bitmaps.beginFrame(size[0], size[1], work);
  return jobs.map((j) => bitmaps.draw(ctx, j));
}
/** The frame drawn once things have held still: it makes again what was moved. */
const still: Work = { remake: true };
/** Two frames alike: the first shows the fills line by line, the second makes their tiles. */
const twice = (bitmaps: FillBitmaps, ctx: FillTarget, jobs: FillJob[] = [job()], size?: [number, number]): boolean[] => { frame(bitmaps, ctx, jobs, {}, size); return frame(bitmaps, ctx, jobs, {}, size); };
const at = (x: number, y: number, more: Partial<FillJob> = {}): FillJob => job({ anchor: [x, y], bounds: { x, y, width: 200, height: 100 }, ...more });

test('a new fill is drawn line by line; the next frame that shows it the same makes its bitmap; then it is put from it', () => {
  const { bitmaps, made } = page();
  const s = screen();
  assert.deepEqual(frame(bitmaps, s), [false]);
  assert.equal(bitmaps.unmade, true);
  assert.equal(made.length, 0);
  assert.deepEqual(frame(bitmaps, s), [true]);
  assert.deepEqual([bitmaps.unmade, bitmaps.moved], [false, false]);
  assert.equal(made.length, 1);
  assert.equal(made[0].painted, 1);
  for (let i = 0; i < 5; i++) assert.deepEqual(frame(bitmaps, s), [true]);
  assert.equal(made.length, 1, 'the same tile every frame');
  assert.equal(s.put.length, 6);
  assert.ok(s.put.every((p) => p.image === made[0]));
  // Put down pixel on pixel and as it is: no transform, no opacity (the tile has the element's).
  assert.ok(s.put.every((p) => p.matrix.a === 1 && p.matrix.b === 0 && p.matrix.c === 0 && p.matrix.d === 1 && p.matrix.e === 0 && p.matrix.f === 0 && p.alpha === 1));
  // A pixel round the lines' box: 202 × 102 from (99, 49), drawn with the screen's transform moved there.
  assert.deepEqual([made[0].width, made[0].height, s.put[0].x, s.put[0].y], [202, 102, 99, 49]);
  assert.deepEqual(made[0].matrix, { a: 1, b: 0, c: 0, d: 1, e: -99, f: -49 });
  // The screen's own transform and opacity are as they were.
  assert.deepEqual(s.matrix, { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
  // Another still frame with nothing changed makes nothing.
  assert.deepEqual(frame(bitmaps, s, [job()], still), [true]);
  assert.equal(made.length, 1);
});

test('a pan makes nothing again: the tiles are put where the fill now is', () => {
  const { bitmaps, made } = page();
  const s = screen();
  twice(bitmaps, s);
  for (let i = 1; i <= 20; i++) {
    s.matrix = { ...s.matrix, e: 7 * i, f: -3 * i };
    assert.deepEqual(frame(bitmaps, s), [true]);
    assert.deepEqual([s.put.at(-1)?.x, s.put.at(-1)?.y], [99 + 7 * i, 49 - 3 * i]);
    assert.deepEqual([bitmaps.unmade, bitmaps.moved], [false, false]);
  }
  // Nor does the still frame after it: the fill is where its tiles were made.
  assert.deepEqual(frame(bitmaps, s, [job()], still), [true]);
  assert.equal(made.length, 1);
});

test('a drag makes nothing again while it goes on; at rest the fill gets the tiles of where it now is', () => {
  const { bitmaps, made } = page();
  const s = screen();
  twice(bitmaps, s);
  for (let i = 1; i <= 20; i++) {
    assert.deepEqual(frame(bitmaps, s, [at(100 + 3 * i, 50 + i)]), [true]);
    assert.deepEqual([s.put.at(-1)?.x, s.put.at(-1)?.y], [99 + 3 * i, 49 + i]);
    assert.equal(bitmaps.moved, true);
    assert.equal(bitmaps.unmade, false);
  }
  assert.equal(made.length, 1);
  // Things hold still while the button is down (a frame that may not make moved fills again): nothing made.
  assert.deepEqual(frame(bitmaps, s, [at(160, 70)]), [true]);
  assert.equal(made.length, 1);
  assert.equal(bitmaps.moved, true);
  // At rest: made again where it is, the old tile let go — and drawn from the new one, never line by line.
  assert.deepEqual(frame(bitmaps, s, [at(160, 70)], still), [true]);
  assert.equal(made.length, 2);
  assert.equal(made[0].released, true);
  assert.equal(bitmaps.moved, false);
  assert.equal(s.put.at(-1)?.image, made[1]);
  assert.deepEqual(frame(bitmaps, s, [at(160, 70)]), [true]);
  assert.deepEqual(frame(bitmaps, s, [at(160, 70)], still), [true]);
  assert.equal(made.length, 2);
});

test('a fill moved by a part of a pixel is put on the nearest whole pixel, never between two', () => {
  const { bitmaps, made } = page();
  const s = screen({ e: 0.25, f: 0.5 });
  twice(bitmaps, s);
  // Made with the fill a quarter and a half pixel into its pixel, as its lines are drawn there.
  assert.deepEqual([made[0].matrix?.e, made[0].matrix?.f], [-98.75, -48.5]);
  const panned = (e: number, f: number) => { s.matrix = { ...s.matrix, e, f }; assert.deepEqual(frame(bitmaps, s), [true]); const p = s.put.at(-1); return [p?.x, p?.y]; };
  assert.deepEqual(panned(0.25, 0.5), [99, 49]);
  assert.deepEqual(panned(0.65, 0.9), [99, 49]);
  assert.deepEqual(panned(0.85, 1.1), [100, 50]);
  assert.deepEqual(panned(-7.3, 300.49), [91, 349]);
  assert.ok(s.put.every((p) => Number.isInteger(p.x) && Number.isInteger(p.y)));
  assert.equal(made.length, 1);
});

test('the fill is made again when the zoom, the pixel ratio, the turn or the opacity is another — line by line first, a bitmap once it is the same for two frames', () => {
  const changes: [string, (s: ReturnType<typeof screen>) => void][] = [
    ['zoom', (s) => { s.matrix = { ...s.matrix, a: 1.5, d: 1.5 }; }],
    ['pixel ratio', (s) => { s.matrix = { ...s.matrix, a: 2, d: 2 }; }],
    ['turn', (s) => { const t = 0.3; s.matrix = { a: Math.cos(t), b: Math.sin(t), c: -Math.sin(t), d: Math.cos(t), e: 40, f: 10 }; }],
    ['opacity', (s) => { s.globalAlpha = 0.7; }],
  ];
  for (const [name, change] of changes) {
    const { bitmaps, made } = page();
    const s = screen();
    twice(bitmaps, s); frame(bitmaps, s);
    assert.equal(made.length, 1, name);
    change(s);
    assert.deepEqual(frame(bitmaps, s), [false], `${name}: line by line at the frame it changes`);
    assert.equal(bitmaps.unmade, true, name);
    assert.equal(made[0].released, true, `${name}: the old look's tile is let go`);
    assert.equal(made.length, 1, `${name}: nothing made yet`);
    assert.deepEqual(frame(bitmaps, s), [true], `${name}: a bitmap at the next frame that is the same`);
    assert.equal(made.length, 2, name);
    assert.equal(made[1].alpha, s.globalAlpha, name);
    assert.deepEqual([made[1].matrix?.a, made[1].matrix?.b, made[1].matrix?.c, made[1].matrix?.d], [s.matrix.a, s.matrix.b, s.matrix.c, s.matrix.d], name);
    assert.deepEqual(frame(bitmaps, s), [true], name);
    assert.equal(made.length, 2, name);
  }
});

test('while the zoom goes on changing nothing is made: every frame is drawn line by line', () => {
  const { bitmaps, made } = page();
  const s = screen();
  twice(bitmaps, s);
  for (let i = 1; i <= 30; i++) {
    s.matrix = { ...s.matrix, a: 1 + i / 100, d: 1 + i / 100 };
    assert.deepEqual(frame(bitmaps, s), [false]);
  }
  assert.equal(made.length, 1);
  assert.equal(bitmaps.stats().pixels, 0);
  assert.equal(bitmaps.unmade, true, 'a frame is asked for, to make them when the zoom stops');
});

test('the fill is made again when its look is another (its key): a new size, colour, fill or seed', () => {
  const { bitmaps, made } = page();
  const s = screen();
  twice(bitmaps, s);
  // A resize going on: another look at every frame, each drawn line by line, nothing made.
  for (let i = 1; i <= 10; i++) assert.deepEqual(frame(bitmaps, s, [job({ key: `look ${i}` })]), [false]);
  assert.equal(made.length, 1);
  assert.deepEqual(frame(bitmaps, s, [job({ key: 'look 10' })]), [true]);
  assert.equal(made.length, 2);
  // Another element with the same look has its own tiles (its lines end where its own place puts them).
  const twin = at(400, 300, { id: 'b', key: 'look 10' });
  assert.deepEqual(frame(bitmaps, s, [job({ key: 'look 10' }), twin]), [true, false]);
  assert.deepEqual(frame(bitmaps, s, [job({ key: 'look 10' }), twin]), [true, true]);
  assert.equal(made.length, 3);
  assert.deepEqual([s.put.at(-1)?.x, s.put.at(-1)?.y], [399, 299]);
});

test('a big fill is made in tiles, only those in sight; a pan makes the ones that come into sight, at once', () => {
  const { bitmaps, made } = page();
  const s = screen();
  const big = job({ anchor: [0, 0], bounds: { x: 0, y: 0, width: 3000, height: 2000 } });
  // Out of sight: nothing is made of it, but it is known.
  const far = job({ id: 'far', anchor: [5000, 0], bounds: { x: 5000, y: 0, width: 300, height: 300 } });
  assert.deepEqual(twice(bitmaps, s, [big, far]), [true, true]);
  // The screen is 1000 × 800: the fill starts a pixel before it.
  const across = Math.ceil(1001 / TILE), down = Math.ceil(801 / TILE);
  assert.equal(made.length, across * down);
  assert.ok(made.every((t) => t.width <= TILE && t.height <= TILE && t.painted === 1));
  assert.deepEqual(s.put.map((p) => [p.x, p.y]).slice(0, 2), [[-1, -1], [TILE - 1, -1]]);
  // Each tile is drawn with the screen's transform moved to its corner.
  assert.deepEqual([made[1].matrix?.e, made[1].matrix?.f], [1 - TILE, 1]);
  const before = made.length;
  s.matrix = { ...s.matrix, e: -TILE };
  assert.deepEqual(frame(bitmaps, s, [big, far]), [true, true]);
  assert.equal(made.length, before + down, 'one more column of tiles, in a usual frame');
  s.matrix = { ...s.matrix, e: 0 };
  assert.deepEqual(frame(bitmaps, s, [big, far]), [true, true]);
  assert.equal(made.length, before + down, 'back: the tiles are still there');
  // The far one comes into sight: its tile is made at once, not line by line.
  s.matrix = { ...s.matrix, e: -4500 };
  const puts = s.put.length;
  assert.deepEqual(frame(bitmaps, s, [big, far]), [true, true]);
  assert.equal(made.length, before + down + 1);
  assert.equal(s.put.length, puts + 1, 'and the big one, out of sight now, puts nothing');
  assert.equal(bitmaps.unmade, false);
});

test('no more is kept than there is room for: the tiles used longest ago go first, and a fill with no room is drawn line by line', () => {
  const { bitmaps, made } = page();
  const s = screen();
  // 24 million pixels at least are kept: fills of 4000 × 1000 on a screen as big, six of them.
  const fills = Array.from({ length: 8 }, (_, i) => job({ id: `f${i}`, key: `look ${i}`, anchor: [0, 0], bounds: { x: 1, y: 1, width: 3998, height: 998 } }));
  const size: [number, number] = [4000, 1000];
  assert.deepEqual(twice(bitmaps, s, fills.slice(0, 6), size), [true, true, true, true, true, true]);
  assert.equal(bitmaps.stats().pixels, 24_000_000);
  assert.equal(bitmaps.stats().budget, 24_000_000);
  // Two more in the same sight: no room, and the others' tiles are in use — line by line, and nothing let go.
  assert.deepEqual(twice(bitmaps, s, fills, size), [true, true, true, true, true, true, false, false]);
  assert.equal(bitmaps.unmade, false, 'no frame is asked for: it would make nothing');
  assert.deepEqual(frame(bitmaps, s, fills, {}, size), [true, true, true, true, true, true, false, false]);
  assert.ok(made.every((t) => !t.released));
  // The first two out of sight for a while: their tiles go to the two that had none.
  const later = fills.slice(2);
  frame(bitmaps, s, later, {}, size); frame(bitmaps, s, later, {}, size);
  assert.deepEqual(frame(bitmaps, s, later, {}, size), [true, true, true, true, true, true]);
  assert.equal(bitmaps.stats().pixels, 24_000_000);
  assert.ok(made.some((t) => t.released));
  // A bigger screen has more room (six of its own size).
  assert.deepEqual(frame(bitmaps, s, later, {}, [8000, 1000]), [true, true, true, true, true, true]);
  assert.equal(bitmaps.stats().budget, 48_000_000);
});

test('tiles not used for a long while are let go, and the fills of elements that are gone; clear lets all go; switched off, nothing is drawn from bitmaps', () => {
  const { bitmaps, made } = page();
  const s = screen();
  twice(bitmaps, s);
  const other = at(500, 500, { id: 'b', key: 'other' });
  twice(bitmaps, s, [other]);
  assert.equal(bitmaps.stats().fills, 2);
  for (let i = 0; i < 600; i++) frame(bitmaps, s, [other]);
  assert.equal(made[0].released, true);
  assert.deepEqual([bitmaps.stats().tiles, bitmaps.stats().fills], [1, 1]);
  bitmaps.clear();
  assert.deepEqual([bitmaps.stats().tiles, bitmaps.stats().pixels, bitmaps.stats().fills], [0, 0, 0]);
  assert.ok(made.every((t) => t.released));
  bitmaps.enabled = false;
  for (let i = 0; i < 3; i++) assert.deepEqual(frame(bitmaps, s, [other], still), [false]);
  assert.equal(bitmaps.unmade, false);
});

test('a transform that is no number is left to the lines', () => {
  const { bitmaps, made } = page();
  const s = screen({ a: NaN });
  for (let i = 0; i < 3; i++) assert.deepEqual(frame(bitmaps, s), [false]);
  assert.equal(made.length, 0);
});

// ---- the key: what a fill looks like, apart from where it is ----

test('a fill drawn in coordinates of its own (a part of a diagram): where it is, is said apart', () => {
  const { bitmaps, made } = page(), s = screen();
  /** The part at 5, 6 of a diagram that is at x, y. */
  const part = (x: number, y: number, work: Work = {}): boolean[] => {
    s.matrix = { ...s.matrix, e: x + 5, f: y + 6 };
    return frame(bitmaps, s, [job({ anchor: [-5, -6], place: [x, y], bounds: { x: 0, y: 0, width: 20, height: 10 } })], work);
  };
  part(100, 50);
  assert.deepEqual(part(100, 50), [true]);
  assert.deepEqual([part(100.4, 50), bitmaps.moved, made.length], [[true], true, 1]);
  assert.deepEqual([part(100.4, 50, still), bitmaps.moved, made.length], [[true], false, 2]);
});

const pencil = (more: Partial<DrawElement> = {}): DrawElement => ({ ...createElement('rectangle', 10, 20, { fillStyle: 'pencil', backgroundColor: '#ffeacc' }, () => 0.5), width: 300, height: 200, ...more } as DrawElement);
const measure = (text: string, size: number) => text.length * size * 0.6;
const table = (): TableElement => createTable(0, 0, [['a', 'b'], ['c', 'd'], ['e', 'f']], true, { fillStyle: 'pencil', backgroundColor: '#f5f5f5' }, measure, undefined, () => 0.5);

test('the key is the same when the element is only moved, named, grouped, given texts or connection points', () => {
  const el = pencil();
  const same: Partial<DrawElement>[] = [
    { x: 500, y: -300 }, { key: 'box' }, { groupIds: ['g1'] },
    { labels: { center: 'テキスト' }, labelSize: 28, labelFont: 'klee' } as Partial<DrawElement>,
    { ports: [{ id: 'p1', side: 'left' }] } as Partial<DrawElement>,
    { fills: [{ id: 'f', color: '#ff0000', rings: [[[0, 0], [1, 0], [1, 1]]] }] } as Partial<DrawElement>,
  ];
  for (const more of same) assert.equal(fillKey({ ...el, ...more } as DrawElement), fillKey(el), JSON.stringify(more));
});

test('the key is another when the shape, the size, the colour, the fill or the seed is another', () => {
  const el = pencil();
  const other: Partial<DrawElement>[] = [
    { width: 301 }, { height: 199 }, { backgroundColor: '#ffeacd' }, { seed: el.seed + 1 }, { roughness: 2 }, { fillStyle: 'hachure' },
    { fillDensity: 4 }, { fillAngle: 30 }, { rounded: !el.rounded }, { cornerRadius: 12 }, { type: 'ellipse' } as Partial<DrawElement>,
    { shape: 'hexagon' } as Partial<DrawElement>, { id: 'another' },
  ];
  const keys = new Set([fillKey(el), ...other.map((more) => fillKey({ ...el, ...more } as DrawElement))]);
  assert.equal(keys.size, other.length + 1);
  // A field not known here is taken for one that changes the fill.
  assert.notEqual(fillKey({ ...el, somethingNew: 1 } as unknown as DrawElement), fillKey(el));
});

test('a table\'s key: the same when a cell\'s text, weight or alignment or the texts\' size and colour change; another when a column, a row or a cell\'s colour does', () => {
  const t = table();
  const typed = updateCells(updateCells(t, { r0: 1, c0: 1, r1: 1, c1: 1 }, { text: '字' }, measure), { r0: 2, c0: 0, r1: 2, c1: 0 }, { bold: true, align: 'right' }, measure);
  assert.notEqual(typed, t);
  assert.deepEqual([typed.columnWidths, typed.rowHeights], [t.columnWidths, t.rowHeights]);
  assert.equal(fillKey(typed), fillKey(t));
  assert.equal(fillKey({ ...t, x: 40, y: 80, headerTextColor: '#ff0000', labelSize: 20, labelFont: 'klee' }), fillKey(t));
  const other: TableElement[] = [
    { ...t, columnWidths: [t.columnWidths[0] + 10, t.columnWidths[1]], width: t.width + 10 },
    { ...t, rowHeights: [t.rowHeights[0], t.rowHeights[1] + 24, t.rowHeights[2]], height: t.height + 24 },
    updateCells(t, { r0: 1, c0: 1, r1: 1, c1: 1 }, { fill: '#a5d8ff' }, measure),
    { ...t, header: false },
    { ...t, backgroundColor: '#eeeeee' },
    { ...t, fillDensity: 5 },
    { ...t, seed: t.seed + 1 },
  ];
  assert.equal(new Set([fillKey(t), ...other.map(fillKey)]).size, other.length + 1);
});

// ---- a fill moved: the same lines but for their ends ----

test('the lines\' box holds every point the drawables go through, with their lines\' width round it', () => {
  const d = (ops: { op: string; data: number[] }[], options: { strokeWidth: number; fillWeight: number }): LineDrawing => ({ options, sets: [{ ops }] });
  const box = drawablesBounds([
    d([{ op: 'move', data: [10, 20] }, { op: 'bcurveTo', data: [30, -5, 80, 60, 50, 40] }], { strokeWidth: 1, fillWeight: 1.4 }),
    d([{ op: 'move', data: [-3, 25] }, { op: 'lineTo', data: [12, 70] }], { strokeWidth: 2, fillWeight: 1 }),
  ]);
  assert.deepEqual(box, { x: -5, y: -7, width: 87, height: 79 });
  assert.deepEqual(drawablesBounds([]), { x: 0, y: 0, width: 0, height: 0 });
});

// Why a moved fill's tiles are made again at rest, and why they can be used while it moves: the drawing library
// rounds where each line of a fill ends, so a fill moved is made of the same lines, each ending under a pixel
// elsewhere along its own way.
test('every kind of pencil fill is drawn with the same lines wherever the element is, their ends under a pixel apart', async () => {
  // The drawing code needs a Path2D to be there (it draws nothing here).
  (globalThis as { Path2D?: unknown }).Path2D ??= class { moveTo() { /* a path nobody draws */ } lineTo() { /* nor this */ } quadraticCurveTo() { /* nor this */ } closePath() { /* nor this */ } };
  // (Named so that the type check of the tests, which knows no page, does not follow them.)
  const [roughName, renderName] = ['roughjs', '../src/render.ts'];
  const rough = (await import(roughName)).default;
  const { drawElement } = await import(renderName);
  const scene = parse(readFileSync(new URL('./fixtures/all-elements.konai', import.meta.url), 'utf8'));
  assert.ok(scene.ok);
  const filled = scene.elements.filter((el) => hasFill(el.type)).map((el) => ({ ...el, fillStyle: 'pencil', backgroundColor: '#ffd8a8' }) as DrawElement);
  assert.deepEqual([...new Set(filled.map((el) => el.type))].sort(), ['blockArrow', 'diamond', 'effect', 'ellipse', 'freeshape', 'rectangle', 'table']);
  // What draws: a context that does nothing, and a rough canvas that keeps what it is told to draw.
  const nothing = new Proxy({}, {
    get: (_t, name) => (name === 'measureText' ? (text: string) => ({ width: text.length * 8 }) : name === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : () => undefined),
    set: () => true,
  }) as CanvasRenderingContext2D;
  type Drawn = { sets: { type: string; ops: { op: string; data: number[] }[] }[] };
  const lines = (el: DrawElement): Drawn[] => {
    const drawn: Drawn[] = [];
    drawElement(nothing, { generator: rough.generator(), draw: (d: Drawn) => { drawn.push(d); } }, el);
    return drawn.filter((d) => d.sets.some((s) => s.type === 'fillSketch'));
  };
  const [dx, dy] = [137.5, -64.25];
  for (const el of filled) {
    const here = lines(el), there = lines({ ...el, x: el.x + dx, y: el.y + dy } as DrawElement);
    assert.ok(here.length >= 2, `${el.type}: a pencil fill's layers`);
    assert.equal(there.length, here.length, el.type);
    let far = 0, points = 0;
    const ops = (list: Drawn[]): { op: string; data: number[] }[][] => list.flatMap((d) => d.sets.map((set) => set.ops));
    const a = ops(here), b = ops(there);
    a.forEach((set, j) => {
      assert.equal(b[j].length, set.length, `${el.type}: as many lines`);
      set.forEach((op, k) => {
        assert.equal(b[j][k].op, op.op);
        op.data.forEach((v, n) => { far = Math.max(far, Math.abs(b[j][k].data[n] - (v + (n % 2 ? dy : dx)))); points++; });
      });
    });
    assert.ok(points > 100 && far < 1, `${el.type}${'shape' in el && el.shape ? ` (${el.shape})` : ''}: ${points} numbers, ${far} apart at most`);
  }
});
