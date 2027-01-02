import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../src/core/ops.ts';
import { DEFAULT_STYLE } from '../src/core/elements.ts';
import { toScene, toScreen } from '../src/core/view.ts';
import {
  FIT_INSETS, besideView, freeAcross, boxInRoom, boxInSight, boxInView, centredView, draggedView, fitView, frameOnMap, fromMap, mapBox, mapShapes, mapTransform,
  readNavigatorPrefs, revealView, sceneBounds, toMap, viewBox,
} from '../src/core/navigation.ts';
import type { Box, DrawElement, View } from '../src/core/types.ts';

const measure = (t: string, size: number): number => t.length * size / 2;
let n = 0;
function scene(ops: unknown[]): DrawElement[] {
  const r = applyOps([], ops, { measure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font', rng: () => ((n = (n * 9301 + 49297) % 233280) / 233280) });
  assert.ok(r.ok, r.ok ? '' : r.error);
  return r.elements;
}
const rect = (x: number, y: number, width = 100, height = 60, extra: Record<string, unknown> = {}) => ({ op: 'create', element: { type: 'rectangle', x, y, width, height, ...extra } });
const EVEN = { top: 48, right: 48, bottom: 48, left: 48 };
const near = (a: number, b: number, eps = 1e-6): boolean => Math.abs(a - b) <= eps;
/** The box as the view shows it, in screen px. */
const onScreen = (view: View, b: Box): Box => {
  const [x, y] = toScreen(view, b.x, b.y);
  return { x, y, width: b.width * view.zoom, height: b.height * view.zoom };
};

test('sceneBounds: everything drawn, at positive and negative places; none for an empty drawing', () => {
  assert.equal(sceneBounds([], measure), null);
  assert.deepEqual(sceneBounds(scene([rect(-500, -300), rect(1400, 640)]), measure), { x: -500, y: -300, width: 2000, height: 1000 });
});

test('sceneBounds covers a turned shape, an arrowhead, a label outside its shape, a text, and the members of a group', () => {
  // A wide box turned a quarter stands tall: its box is the turned one.
  const turned = scene([{ op: 'create', ref: 'r', element: { type: 'rectangle', x: 0, y: 0, width: 200, height: 20 } }, { op: 'update', id: 'r', set: { angle: Math.PI / 2 } }]);
  const t = sceneBounds(turned, measure);
  assert.ok(t && near(t.x, 90) && near(t.y, -90) && near(t.width, 20) && near(t.height, 200), JSON.stringify(t));
  // An arrow's head reaches past its line; a label at a corner lies outside its shape.
  const arrow = scene([{ op: 'create', element: { type: 'arrow', x: 0, y: 0, points: [[0, 0], [300, 0]] } }]);
  const a = sceneBounds(arrow, measure);
  assert.ok(a && a.height > 4 && a.y < 0 && a.x <= 0 && a.x + a.width >= 300, JSON.stringify(a));
  const labelled = scene([rect(0, 0, 100, 60, { labels: { top: 'wider than its box' } })]);
  const l = sceneBounds(labelled, measure);
  assert.ok(l && l.x < 0 && l.x + l.width > 100 && l.height >= 60, JSON.stringify(l));
  const words = scene([{ op: 'create', element: { type: 'text', x: -50, y: -70, text: 'hello there' } }]);
  const w = sceneBounds(words, measure);
  assert.ok(w && w.x === -50 && w.y === -70 && w.width > 0 && w.height > 0);
  // Grouped elements are counted once each, where they are.
  const grouped = scene([{ op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 0, width: 50, height: 50 } }, { op: 'create', ref: 'b', element: { type: 'ellipse', x: 400, y: 300, width: 100, height: 100 } }, { op: 'group', ids: ['a', 'b'] }]);
  assert.deepEqual(sceneBounds(grouped, measure), { x: 0, y: 0, width: 500, height: 400 });
});

test('fitView: the owner\'s worked example — the whole drawing inside the insets, centred', () => {
  const box = { x: -500, y: -300, width: 2000, height: 1000 };
  const r = fitView(box, { width: 1200, height: 800 }, EVEN);
  assert.ok(r && r.fits);
  assert.ok(near(r.view.zoom, 0.552));
  // The drawing's middle (500, 200) is the middle of the screen.
  const [mx, my] = toScene(r.view, 600, 400);
  assert.ok(near(mx, 500) && near(my, 200));
  const s = onScreen(r.view, box);
  assert.ok(s.x >= 48 - 1e-6 && s.y >= 48 - 1e-6 && s.x + s.width <= 1200 - 48 + 1e-6 && s.y + s.height <= 800 - 48 + 1e-6);
});

test('fitView: tall and wide drawings keep their proportions inside the usual insets, centred in the room left', () => {
  const size = { width: 1280, height: 772 };
  for (const box of [{ x: 0, y: 0, width: 4000, height: 300 }, { x: -3000, y: 50, width: 200, height: 5000 }, { x: 10, y: 10, width: 2000, height: 1300 }]) {
    const r = fitView(box, size);
    assert.ok(r && r.fits, JSON.stringify(box));
    const s = onScreen(r.view, box);
    assert.ok(s.x >= FIT_INSETS.left - 1e-6 && s.y >= FIT_INSETS.top - 1e-6 && s.x + s.width <= size.width - FIT_INSETS.right + 1e-6 && s.y + s.height <= size.height - FIT_INSETS.bottom + 1e-6, JSON.stringify(s));
    assert.ok(near(s.width / s.height, box.width / box.height, 1e-9));
    // Its middle is the middle of the room between the insets (the top one is bigger, for the toolbar).
    assert.ok(near(s.x + s.width / 2, (FIT_INSETS.left + size.width - FIT_INSETS.right) / 2) && near(s.y + s.height / 2, (FIT_INSETS.top + size.height - FIT_INSETS.bottom) / 2));
    // One of the two directions is filled.
    assert.ok(near(s.width, size.width - 96) || near(s.height, size.height - 148));
  }
  assert.deepEqual(FIT_INSETS, { top: 84, right: 48, bottom: 64, left: 48 });
});

test('boxInSight: near an edge is in sight; under the toolbar, behind a panel or off the canvas is not', () => {
  const size = { width: 1280, height: 772 }, start: View = { zoom: 1, scrollX: 0, scrollY: 0 };
  const bar = { top: 70, right: 0, bottom: 0, left: 0 };
  // A drawing made from the origin (a file written outside the app) is on the canvas, and under the toolbar.
  const fromOrigin = { x: 0, y: 0, width: 800, height: 100 };
  assert.ok(boxInView(fromOrigin, start, size) && !boxInSight(fromOrigin, start, size, bar));
  // Taken in 80 px from the corner: under the toolbar's lower edge, inside the margin a drawing shown whole gets — in sight, not in the room.
  const takenIn = { x: 80, y: 80, width: 800, height: 100 };
  assert.ok(boxInSight(takenIn, start, size, bar) && !boxInRoom(takenIn, start, size, FIT_INSETS, bar));
  // To the pixel, at every side.
  assert.ok(boxInSight({ x: 0, y: 70, width: 1280, height: 702 }, start, size, bar));
  for (const out of [{ x: -1, y: 70, width: 10, height: 10 }, { x: 0, y: 69, width: 10, height: 10 }, { x: 1271, y: 70, width: 10, height: 10 }, { x: 0, y: 763, width: 10, height: 10 }]) assert.ok(!boxInSight(out, start, size, bar), JSON.stringify(out));
  // A panel open at the right (its left edge at 886): what reaches under it is hidden.
  const pane = { ...bar, right: 394 };
  assert.ok(boxInSight(takenIn, start, size, pane) && !boxInSight({ ...takenIn, width: 807 }, start, size, pane));
  // Bad numbers: not in sight.
  assert.ok(!boxInSight(takenIn, { zoom: NaN, scrollX: 0, scrollY: 0 }, size, bar) && !boxInSight({ ...takenIn, width: NaN }, start, size, bar) && !boxInSight(takenIn, start, { width: 0, height: 772 }, bar) && !boxInSight(takenIn, start, size, { ...bar, top: NaN }));
});

test('fitView and boxInRoom with what lies over the canvas: beside the panel, under the toolbar however high it is', () => {
  const size = { width: 1280, height: 772 };
  const box = { x: 0, y: 0, width: 800, height: 100 };
  // The usual toolbar (70 px) gives the usual room: nothing changes.
  assert.deepEqual(fitView(box, size, FIT_INSETS, { top: 70, right: 0, bottom: 0, left: 0 }), fitView(box, size));
  // A drawer 340 px wide: the room ends 48 px left of it, as on a canvas that much narrower.
  assert.deepEqual(fitView(box, size, FIT_INSETS, { top: 70, right: 340, bottom: 0, left: 0 }), fitView(box, { width: 940, height: 772 }));
  // A wider one (from x = 886): all of the drawing is left of it, made smaller to fit.
  const pane = { top: 70, right: 394, bottom: 0, left: 0 };
  const beside = fitView(box, size, FIT_INSETS, pane);
  assert.ok(beside && beside.fits && beside.view.zoom < 1 && boxInRoom(box, beside.view, size, FIT_INSETS, pane) && boxInSight(box, beside.view, size, pane));
  const s = onScreen(beside.view, box);
  assert.ok(near(s.x, 48) && near(s.x + s.width, 886 - 48));
  // A toolbar on two lines (130 px): the drawing starts 14 px under it.
  const high = { top: 130, right: 0, bottom: 0, left: 0 };
  const tall = { x: 0, y: 0, width: 100, height: 3000 };
  const under = fitView(tall, size, FIT_INSETS, high);
  assert.ok(under && near(onScreen(under.view, tall).y, 144));
  // What lies over nearly all of the canvas is not counted: there is no room beside it.
  assert.deepEqual(fitView(box, size, FIT_INSETS, { top: 70, right: 1100, bottom: 0, left: 0 }), fitView(box, size));
  assert.equal(fitView(box, size, FIT_INSETS, { top: NaN, right: 0, bottom: 0, left: 0 }), null);
});

test('boxInRoom: the room a drawing shown whole is put in, to the pixel', () => {
  const size = { width: 1280, height: 772 }, start: View = { zoom: 1, scrollX: 0, scrollY: 0 };
  assert.ok(boxInRoom({ x: 48, y: 84, width: 1184, height: 624 }, start, size));
  for (const out of [{ x: 47, y: 84, width: 10, height: 10 }, { x: 48, y: 83, width: 10, height: 10 }, { x: 1223, y: 84, width: 10, height: 10 }, { x: 48, y: 699, width: 10, height: 10 }]) assert.ok(!boxInRoom(out, start, size), JSON.stringify(out));
  for (const box of [{ x: 0, y: 0, width: 800, height: 100 }, { x: -3000, y: 50, width: 200, height: 5000 }, { x: 5, y: 7, width: 0, height: 0 }]) {
    const fit = fitView(box, size);
    assert.ok(fit && boxInRoom(box, fit.view, size), JSON.stringify(box));
  }
});

test('revealView: what is in sight leaves the view alone; else the least move at the same zoom; zoomed out only when too big', () => {
  const size = { width: 1280, height: 772 };
  const bar = { top: 70, right: 0, bottom: 0, left: 0 };
  const view: View = { zoom: 2, scrollX: -500, scrollY: -300 };
  // Clear of the toolbar, on the canvas: the very same view — also right at the edges, inside the room's margins.
  for (const seen of [{ x: 600, y: 400, width: 100, height: 50 }, { x: 500, y: 335, width: 100, height: 50 }, { x: 1090, y: 661, width: 50, height: 25 }]) assert.equal(revealView(seen, view, size, bar)?.view, view, JSON.stringify(seen));
  // Under the toolbar: down by just what brings its top into the room; nothing sideways (though it is left of the room's margin); the zoom kept.
  const under = { x: 505, y: 310, width: 100, height: 50 };
  const down = revealView(under, view, size, bar);
  assert.ok(down && down.fits && down.view.zoom === 2 && down.view.scrollX === view.scrollX);
  assert.ok(near(onScreen(down.view, under).y, FIT_INSETS.top));
  // Off to the right and below: its far edges onto the room's.
  const off = { x: 1200, y: 700, width: 100, height: 50 };
  const over = revealView(off, view, size, bar);
  assert.ok(over && over.view.zoom === 2 && boxInRoom(off, over.view, size));
  const s = onScreen(over.view, off);
  assert.ok(near(s.x + s.width, size.width - FIT_INSETS.right) && near(s.y + s.height, size.height - FIT_INSETS.bottom));
  // Behind a panel at the right: left by just what brings it beside the panel.
  const pane = { ...bar, right: 394 };
  const behind = { x: 900, y: 400, width: 100, height: 50 };
  const beside = revealView(behind, view, size, pane);
  assert.ok(beside && beside.view.zoom === 2 && beside.view.scrollY === view.scrollY && near(onScreen(beside.view, behind).x + 200, 886 - 48));
  // Too big for the room at this zoom: shown whole as fitView does (never over 100 %).
  const big = { x: 0, y: 0, width: 900, height: 300 };
  assert.deepEqual(revealView(big, view, size, bar), fitView(big, size));
  // Too big for 10 %: said not to fit, as Shift+1 says it.
  const huge = revealView({ x: 0, y: 0, width: 80000, height: 500 }, view, size, bar);
  assert.ok(huge && !huge.fits && huge.view.zoom === 0.1);
  // Nothing to show, bad numbers: null (the caller keeps its view).
  const seen = { x: 600, y: 400, width: 100, height: 50 };
  assert.equal(revealView(null, view, size, bar), null);
  assert.equal(revealView(seen, { zoom: 0, scrollX: 0, scrollY: 0 }, size, bar), null);
  assert.equal(revealView({ ...seen, x: NaN }, view, size, bar), null);
  assert.equal(revealView(seen, view, { width: 0, height: 5 }, bar), null);
  assert.equal(revealView(seen, view, size, { ...bar, top: NaN }), null);
});

test('fitView: a small drawing is not blown up past 100 %; a point and flat lines give no NaN', () => {
  const small = fitView({ x: 100, y: 100, width: 40, height: 20 }, { width: 1200, height: 800 }, EVEN);
  assert.ok(small && small.fits && small.view.zoom === 1);
  assert.deepEqual(toScene(small.view, 600, 400), [120, 110]);
  for (const box of [{ x: 5, y: 7, width: 0, height: 0 }, { x: -200, y: 30, width: 900, height: 0 }, { x: 0, y: -400, width: 0, height: 3000 }]) {
    const r = fitView(box, { width: 1200, height: 800 }, EVEN);
    assert.ok(r && r.fits && [r.view.zoom, r.view.scrollX, r.view.scrollY].every(Number.isFinite), JSON.stringify(box));
    const [mx, my] = toScene(r.view, 600, 400);
    assert.ok(near(mx, box.x + box.width / 2) && near(my, box.y + box.height / 2));
  }
});

test('fitView: a drawing too big for 10 % is centred at 10 % and said not to fit', () => {
  const box = { x: -40000, y: 0, width: 80000, height: 500 };
  const r = fitView(box, { width: 1200, height: 800 }, EVEN);
  assert.ok(r && !r.fits && r.view.zoom === 0.1);
  const [mx, my] = toScene(r.view, 600, 400);
  assert.ok(near(mx, 0) && near(my, 250));
});

test('fitView: narrow windows shrink the insets; nothing to fit, bad boxes and bad sizes give null', () => {
  const tiny = fitView({ x: 0, y: 0, width: 1000, height: 1000 }, { width: 120, height: 100 });
  // 120 × 100: each inset is at most a quarter of the size, so 60 × 50 is left; 1000 px would need 5 %.
  assert.ok(tiny && !tiny.fits && tiny.view.zoom === 0.1);
  const roomy = fitView({ x: 0, y: 0, width: 300, height: 250 }, { width: 120, height: 100 });
  assert.ok(roomy && roomy.fits && near(roomy.view.zoom, 0.2));
  const size = { width: 1200, height: 800 };
  assert.equal(fitView(null, size), null);
  for (const bad of [{ x: NaN, y: 0, width: 1, height: 1 }, { x: 0, y: 0, width: Infinity, height: 1 }, { x: 0, y: 0, width: -5, height: 1 }, { x: 0, y: -Infinity, width: 5, height: 1 }]) assert.equal(fitView(bad, size), null, JSON.stringify(bad));
  for (const none of [{ width: 0, height: 800 }, { width: 1200, height: 0 }, { width: -1, height: 5 }, { width: NaN, height: 5 }, { width: Infinity, height: 5 }]) assert.equal(fitView({ x: 0, y: 0, width: 10, height: 10 }, none), null, JSON.stringify(none));
});

test('viewBox and boxInView: what the view shows, and whether a box is all inside it', () => {
  const view = { zoom: 2, scrollX: -100, scrollY: 50 };
  assert.deepEqual(viewBox(view, { width: 800, height: 600 }), { x: 100, y: -50, width: 400, height: 300 });
  assert.equal(viewBox({ zoom: 0, scrollX: 0, scrollY: 0 }, { width: 800, height: 600 }), null);
  assert.equal(viewBox(view, { width: 0, height: 600 }), null);
  assert.equal(viewBox({ zoom: 1, scrollX: NaN, scrollY: 0 }, { width: 800, height: 600 }), null);
  const size = { width: 800, height: 600 };
  assert.ok(boxInView({ x: 100, y: -50, width: 400, height: 300 }, view, size));
  assert.ok(!boxInView({ x: 99, y: -50, width: 10, height: 10 }, view, size));
  assert.ok(!boxInView({ x: 300, y: 100, width: 300, height: 10 }, view, size));
  assert.ok(!boxInView({ x: 300, y: 100, width: 10, height: 10 }, { zoom: NaN, scrollX: 0, scrollY: 0 }, size));
});

test('the map: scene to map and back, negative places too; the whole box inside the padding, centred', () => {
  const box = { x: -1200, y: -300, width: 3000, height: 900 };
  const t = mapTransform(box, { width: 240, height: 160 });
  assert.ok(t);
  for (const [x, y] of [[-1200, -300], [1800, 600], [0, 0], [-7.5, 333.25]] as const) {
    const [mx, my] = toMap(t, x, y);
    const [bx, by] = fromMap(t, mx, my);
    assert.ok(near(bx, x, 1e-9) && near(by, y, 1e-9));
  }
  const [l, top] = toMap(t, -1200, -300), [r, bottom] = toMap(t, 1800, 600);
  assert.ok(near(l, 10) && near(r, 230), 'the wide box fills the width inside the padding');
  assert.ok(near((top + bottom) / 2, 80) && top > 10);
  assert.ok(near(t.scale, 220 / 3000));
  // A point and a flat box still give a transform; bad boxes and sizes give none.
  assert.ok(mapTransform({ x: 5, y: 5, width: 0, height: 0 }, { width: 240, height: 160 }));
  for (const bad of [{ x: NaN, y: 0, width: 1, height: 1 }, { x: 0, y: 0, width: -1, height: 1 }, { x: 0, y: 0, width: Infinity, height: 1 }]) assert.equal(mapTransform(bad, { width: 240, height: 160 }), null);
  assert.equal(mapTransform(box, { width: 0, height: 160 }), null);
  assert.equal(mapTransform(box, { width: 240, height: NaN }), null);
});

test('screen to scene to screen round-trips with negative places (the one camera)', () => {
  const view = { zoom: 0.37, scrollX: 812.5, scrollY: -4096 };
  for (const [x, y] of [[-5000, -3000], [0, 0], [123.5, -0.25]] as const) {
    const [sx, sy] = toScreen(view, x, y);
    const [bx, by] = toScene(view, sx, sy);
    assert.ok(near(bx, x, 1e-9) && near(by, y, 1e-9));
  }
});

test('the map shows the drawing and the view together, however far the view is', () => {
  const drawing = { x: 0, y: 0, width: 500, height: 300 };
  const seen = viewBox({ zoom: 1, scrollX: 9000, scrollY: 7000 }, { width: 1200, height: 800 });
  assert.ok(seen);
  assert.deepEqual(mapBox(drawing, seen), { x: -9000, y: -7000, width: 9500, height: 7300 });
  // With nothing drawn, the map is the view.
  assert.deepEqual(mapBox(null, seen), seen);
  const t = mapTransform(mapBox(drawing, seen), { width: 240, height: 160 });
  assert.ok(t);
  const frame = frameOnMap(t, seen);
  assert.ok(frame.x >= 0 && frame.y >= 0 && frame.x + frame.width <= 240 && frame.y + frame.height <= 160);
});

test('a click on the map puts that place in the middle of the screen, at the same zoom', () => {
  const size = { width: 1200, height: 800 }, view = { zoom: 1.5, scrollX: 300, scrollY: -200 };
  const t = mapTransform({ x: -1000, y: -1000, width: 4000, height: 3000 }, { width: 240, height: 160 });
  assert.ok(t);
  const [x, y] = fromMap(t, 200, 40);
  const next = centredView(view, size, x, y);
  assert.equal(next.zoom, 1.5);
  const [cx, cy] = toScene(next, 600, 400);
  assert.ok(near(cx, x, 1e-9) && near(cy, y, 1e-9));
});

test('dragging the frame moves the view by the drag over the scale at the press, however far it goes', () => {
  const size = { width: 1200, height: 800 }, start = { zoom: 0.8, scrollX: 100, scrollY: 50 };
  const seen = viewBox(start, size);
  assert.ok(seen);
  const t = mapTransform(mapBox({ x: 0, y: 0, width: 3000, height: 2000 }, seen), { width: 240, height: 160 });
  assert.ok(t);
  const moved = draggedView(start, t, 30, -12);
  assert.equal(moved.zoom, 0.8);
  const now = viewBox(moved, size);
  assert.ok(now && near(now.x - seen.x, 30 / t.scale, 1e-9) && near(now.y - seen.y, -12 / t.scale, 1e-9));
  // The frame on the same (fixed) transform has moved by exactly the drag.
  const before = frameOnMap(t, seen), after = frameOnMap(t, now);
  assert.ok(near(after.x - before.x, 30, 1e-9) && near(after.y - before.y, -12, 1e-9));
  // Far outside the map, still the same rule: no jump, no turn back.
  const far = viewBox(draggedView(start, t, 5000, 5000), size);
  assert.ok(far && near(far.x - seen.x, 5000 / t.scale, 1e-6));
  assert.deepEqual(draggedView(start, t, 0, 0), start);
});

test('the frame on the map is never too small to see', () => {
  const t = mapTransform({ x: 0, y: 0, width: 100000, height: 60000 }, { width: 240, height: 160 });
  assert.ok(t);
  const seen = { x: 50000, y: 30000, width: 40, height: 30 };
  const frame = frameOnMap(t, seen, 6);
  assert.ok(frame.width === 6 && frame.height === 6);
  const [mx, my] = toMap(t, 50020, 30015);
  assert.ok(near(frame.x + 3, mx) && near(frame.y + 3, my), 'round the same middle');
});

test('mapShapes: boxes, ellipses, diamonds and lines, simply; a long stroke is thinned', () => {
  const els = scene([
    rect(0, 0), { op: 'create', element: { type: 'ellipse', x: 200, y: 0, width: 80, height: 40 } }, { op: 'create', element: { type: 'diamond', x: 400, y: 0, width: 80, height: 40 } },
    { op: 'create', element: { type: 'cylinder', x: 600, y: 0, width: 80, height: 90 } },
    { op: 'create', element: { type: 'text', x: 0, y: 200, text: 'words' } }, { op: 'create', element: { type: 'table', x: 0, y: 300, rows: [['a', 'b']] } },
    { op: 'create', element: { type: 'arrow', x: 0, y: 0, points: [[10, 500], [110, 500], [110, 580]] } },
  ]);
  const shapes = mapShapes(els);
  assert.deepEqual(shapes.map((s) => s.kind), ['box', 'ellipse', 'diamond', 'box', 'box', 'box', 'line']);
  assert.deepEqual(shapes[0], { kind: 'box', box: { x: 0, y: 0, width: 100, height: 60 } });
  assert.deepEqual(shapes[6], { kind: 'line', points: [[10, 500], [110, 500], [110, 580]] });
  // A turned box is shown by the box round it.
  const turned = scene([{ op: 'create', ref: 'r', element: { type: 'diamond', x: 0, y: 0, width: 200, height: 20 } }, { op: 'update', id: 'r', set: { angle: Math.PI / 2 } }]);
  const [t] = mapShapes(turned);
  assert.ok(t.kind === 'box' && near(t.box.width, 20) && near(t.box.height, 200));
  const stroke: DrawElement = { ...els[6], type: 'line', points: Array.from({ length: 1000 }, (_, i): [number, number] => [i, Math.sin(i / 20) * 50]) } as DrawElement;
  const [thin] = mapShapes([stroke]);
  assert.ok(thin.kind === 'line' && thin.points.length <= 33 && thin.points.length >= 16);
  assert.deepEqual(thin.kind === 'line' && thin.points.at(-1), [els[6].x + 999, els[6].y + Math.sin(999 / 20) * 50]);
  assert.deepEqual(mapShapes([]), []);
});

test('the preference: the map is closed unless it was left open', () => {
  assert.deepEqual(readNavigatorPrefs({}), { minimapOpen: false });
  assert.deepEqual(readNavigatorPrefs({ minimapOpen: true }), { minimapOpen: true });
  assert.deepEqual(readNavigatorPrefs({ minimapOpen: 'yes' }), { minimapOpen: false });
});

test('fitView between panels: a smaller gap where they leave little; not counted when that is too little too', () => {
  const box = { x: 0, y: 0, width: 670, height: 140 }, at = (width: number, left: number, right: number) => {
    const { view } = fitView(box, { width, height: 620 }, FIT_INSETS, { top: 70, right, bottom: 0, left })!;
    return [view.scrollX * view.zoom, (view.scrollX + box.width) * view.zoom].map(Math.round);
  };
  assert.deepEqual(at(640, 250, 0), [298, 592]);
  assert.deepEqual(at(1280, 250, 510), [298, 722]);
  // 270 px between the two: 16 px at each side, not 48.
  assert.deepEqual(at(1030, 250, 510), [266, 504]);
  assert.deepEqual(at(640, 250, 340), at(640, 0, 0));
});

test('freeAcross: the widest part beside the panels; the last of them is given up while less than asked is free', () => {
  assert.deepEqual(freeAcross(1280, [], 80), [0, 1280]);
  assert.deepEqual(freeAcross(1280, [[770, 1280], [14, 250]], 80), [250, 770]);
  assert.deepEqual(freeAcross(1280, [[14, 250], [258, 494], [506, 768]], 192), [768, 1280]);
  // 900 px with a drawer: 140 px are enough for a thing chosen, not for the whole drawing.
  assert.deepEqual(freeAcross(900, [[390, 900], [14, 250]], 80), [250, 390]);
  assert.deepEqual(freeAcross(900, [[390, 900], [14, 250]], 192), [0, 390]);
  assert.deepEqual(freeAcross(640, [[300, 640], [14, 250]], 80), [0, 300]);
  assert.deepEqual(freeAcross(640, [[0, 640]], 80), [0, 640]);
});

test('besideView: a thing under a panel is brought beside it, across only and no further; one in sight stays', () => {
  const view = { zoom: 1, scrollX: 0, scrollY: 0 }, panel = { x: 14, y: 76, width: 236, height: 300 }, drawer = { x: 770, y: 0, width: 510, height: 772 };
  const free: [number, number] = [250, 770], go = (x: number, y: number, width: number, v = view) => besideView({ x, y, width, height: 80 }, v, [panel, drawer], free);
  // In sight, near the panel, under its lower edge, off the window: the very same view.
  for (const [x, y] of [[300, 100], [250, 100], [50, 400], [300, -500]]) assert.equal(go(x, y, 150), view);
  assert.deepEqual(go(50, 100, 150), { zoom: 1, scrollX: 212, scrollY: 0 });
  assert.deepEqual(go(700, 100, 150), { zoom: 1, scrollX: 758 - 850, scrollY: 0 });
  assert.deepEqual(go(50, 100, 150, { zoom: 2, scrollX: 0, scrollY: 0 }), { zoom: 2, scrollX: 81, scrollY: 0 });
  // Little room to spare: the gap is what there is. Wider than the room: whole without the panel; or filling the room.
  assert.equal(go(50, 100, 510)!.scrollX, 205);
  assert.equal(go(50, 100, 600)!.scrollX, 120);
  assert.equal(go(100, 100, 900), view);
  assert.equal(go(300, 100, 900)!.scrollX, -50);
  assert.equal(besideView(null, view, [panel], free), null);
  assert.equal(go(NaN, 100, 150), null);
});
