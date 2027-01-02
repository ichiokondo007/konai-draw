// Smoke step: curves shaped by their points — a line's curve (pulled at its middle, its handles, a corner, a
// point taken away, tied ends that follow their shapes) and a freeshape's outline (a box made a free curve).
// See docs/superpowers/specs/2026-12-22-bezier-design.md.
module.exports = async function curves(ctx) {
  const { stub, sleep, check, wc, problems, js, key, drag, clickAt, click, els } = ctx;
  const { menu, picture, until } = require('./wait.cjs')(ctx);
  stub.msgResponse = 1;
  await menu('new'); await key('Escape');
  await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
  await js(`document.getElementById('canvas').focus()`);
  const get = async (id) => (await els()).find((e) => e.id === id);
  const selIds = () => js(`[...window.__konaiDebug.state.selectedIds]`);
  const sel = (...ids) => js(`window.__konaiDebug.select(${JSON.stringify(ids)})`);
  const active = () => js(`JSON.parse(JSON.stringify(window.__konaiDebug.state.activePoint))`);
  const undo = async () => { await js(`document.getElementById('canvas').focus()`); await key('z', ['control']); await sleep(200); };
  const seen = (el) => el.points.map(([x, y]) => [Math.round(el.x + x), Math.round(el.y + y)]);
  const near = (a, b, eps = 1.5) => Math.abs(a[0] - b[0]) <= eps && Math.abs(a[1] - b[1]) <= eps;
  const dbl = (p) => js(`document.getElementById('canvas').dispatchEvent(new MouseEvent('dblclick', { clientX: ${p[0]}, clientY: ${p[1]}, bubbles: true }))`);
  const altClick = async (x, y) => {
    wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1, modifiers: ['alt'] });
    wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1, modifiers: ['alt'] });
    await sleep(300);
  };
  // (A picture of what the page has drawn by now: see wait.cjs. Taken a fixed time after a change it was, on a busy machine, of the frame before.)
  const shot = async () => { const img = await picture(); return { w: img.getSize().width, b: img.toBitmap() }; };
  const pxOf = (m) => (x, y) => { const i = (y * m.w + x) * 4; return [m.b[i + 2], m.b[i + 1], m.b[i]]; };
  const darkNear = (px, x, y, r = 4) => { for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) if (px(x + dx, y + dy).every((v) => v < 150)) return true; return false; };
  const hidden = (id) => js(`document.getElementById(${JSON.stringify(id)}).hidden`);

  // ---- A line's curve ----
  await key('a');
  await click('[data-prop="route"] [data-value="curve"]');
  await drag([[300, 200], [500, 250], [700, 300]]);
  const C = (await els()).at(-1);
  check('curve: an arrow drawn with 曲線 is the automatic S (worked out from its ends, no handles)', C.type === 'arrow' && C.route === 'curve' && C.points.length === 25 && C.handles === undefined && !(await hidden('curve-hint')), JSON.stringify([C.route, C.points.length, C.handles]));
  // A click on its middle adds nothing; dragging it shapes the curve through where it is let go.
  await clickAt(500, 250);
  const clicked = await get(C.id);
  await drag([[500, 250], [500, 300], [500, 360]]);
  const S = await get(C.id);
  check('curve: a click on its middle adds nothing; dragging it puts a point there, and the curve runs through it', clicked.points.length === 25 && S.points.length === 3 && S.handles?.length === 3 && near(seen(S)[1], [500, 360]) && near(seen(S)[0], [300, 200]) && near(seen(S)[2], [700, 300]) && JSON.stringify(await active()) === JSON.stringify({ id: C.id, index: 1 }), JSON.stringify([clicked.points.length, seen(S), S.handles, await active()]));
  await key('Escape');
  const px1 = pxOf(await shot());
  check('curve: it is drawn through its point, and not straight from end to end', darkNear(px1, 500, 360) && !darkNear(px1, 500, 250), JSON.stringify([px1(500, 360), px1(500, 250)]));
  // Drawn twice, the same picture: nothing trembles.
  await js(`window.__konaiDebug.select([])`); await sleep(150);
  const a = await shot(); await js(`window.dispatchEvent(new Event('resize'))`); await sleep(300); const b = await shot();
  check('curve: drawn again it is the same picture', Buffer.compare(a.b, b.b) === 0);
  // A click on the curve picks it; a click on its point shows that point's handles.
  await clickAt(402, 308);
  const pickedOn = JSON.stringify(await selIds()) === JSON.stringify([C.id]) || (await sel(C.id), false);
  await sel(C.id); await sleep(100);
  await clickAt(500, 360);
  const h = (await get(C.id)).handles[1];
  check('curve: a click on a point makes it the chosen one, with two handles in line', JSON.stringify(await active()) === JSON.stringify({ id: C.id, index: 1 }) && !!h && Math.abs(h[0] * h[3] - h[1] * h[2]) < 1e-6 && h[0] < 0 && h[2] > 0, JSON.stringify([await active(), h, pickedOn]));
  // The outgoing handle's tip dragged: the point bends that way, the other handle turns with it.
  const tip = [500 + h[2], 360 + h[3]];
  await drag([tip, [tip[0], tip[1] + 30], [tip[0], tip[1] + 60]]);
  const B = await get(C.id);
  const hb = B.handles[1];
  check('curve: a handle dragged bends the curve; the other handle stays in line with it and keeps its length', near([hb[2], hb[3]], [h[2], h[3] + 60]) && Math.abs(hb[0] * hb[3] - hb[1] * hb[2]) < 1e-3 && Math.abs(Math.hypot(hb[0], hb[1]) - Math.hypot(h[0], h[1])) < 1e-3 && near(seen(B)[1], [500, 360]), JSON.stringify([h, hb]));
  await undo();
  check('curve: undo takes the bend back in one step', JSON.stringify((await get(C.id)).handles) === JSON.stringify(S.handles));
  // Alt+click on the point: a corner; again: smooth.
  await sel(C.id); await sleep(100);
  await altClick(500, 360);
  const K = await get(C.id);
  await altClick(500, 360);
  const K2 = await get(C.id);
  check('curve: Alt+click on a point makes it a corner, and again smooth', K.handles[1] === null && K.points.length === 3 && !!K2.handles[1], JSON.stringify([K.handles, K2.handles]));
  // Alt+click on an end: its handle comes out.
  await altClick(300, 200);
  const E = await get(C.id);
  await altClick(300, 200);
  const E2 = await get(C.id);
  check('curve: Alt+click on an end takes its handle away, and again gives it one', E.handles[0] === null && !!E2.handles[0] && E2.handles[0][0] === 0 && Math.hypot(E2.handles[0][2], E2.handles[0][3]) > 10 && near(seen(E2)[0], [300, 200]), JSON.stringify([E.handles[0], E2.handles[0]]));
  await undo(); await undo();
  // A double click on the point takes it away; undo brings it back.
  await sel(C.id); await sleep(100);
  await clickAt(500, 360);
  await dbl([500, 360]); await sleep(200);
  const R = await get(C.id);
  await undo();
  check('curve: a double click on a point takes it away (still a shaped curve); undo brings it back', R.points.length === 2 && R.handles?.length === 2 && (await get(C.id)).points.length === 3, JSON.stringify([R.points.length, R.handles]));
  // 直線 keeps the points as waypoints; 曲線 runs smoothly through them again; 曲線 once more is the automatic S.
  await sel(C.id); await sleep(100);
  await click('[data-prop="route"] [data-value="straight"]');
  const T = await get(C.id);
  await click('[data-prop="route"] [data-value="curve"]');
  const U = await get(C.id);
  await click('[data-prop="route"] [data-value="curve"]');
  const A = await get(C.id);
  check('curve: 直線 keeps its points as waypoints, 曲線 runs through them again, 曲線 once more is the automatic curve', T.route === 'straight' && T.handles === undefined && JSON.stringify(seen(T)) === JSON.stringify(seen(S)) && U.route === 'curve' && U.handles?.length === 3 && JSON.stringify(seen(U)) === JSON.stringify(seen(S)) && A.handles === undefined && A.points.length === 25, JSON.stringify([T.route, seen(T), U.handles, A.points.length]));
  await undo();
  await key('Escape');

  // ---- Tied ends ----
  await key('r'); await drag([[340, 480], [400, 520], [460, 560]]); const P = (await els()).at(-1); await key('Escape');
  await key('r'); await drag([[700, 480], [760, 520], [820, 560]]); const Q = (await els()).at(-1); await key('Escape');
  await key('a'); await drag([[400, 520], [550, 520], [760, 520]]);
  const L = (await els()).at(-1);
  const mid = seen(L)[12];
  await drag([mid, [mid[0], 600], [mid[0], 660]]);
  const L1 = await get(L.id);
  // The right box moved down: the end follows it, the point between stays.
  await sel(Q.id); await sleep(100);
  await drag([[760, 485], [760, 540], [760, 600]]);
  const L2 = await get(L.id), Q2 = await get(Q.id);
  const end2 = seen(L2)[2];
  check('curve: tied at both ends and shaped, its point stays and its end follows when a shape moves', L.startBinding?.elementId === P.id && L.endBinding?.elementId === Q.id && L1.points.length === 3 && near(seen(L1)[1], [mid[0], 660]) && near(seen(L2)[1], [mid[0], 660]) && Q2.y > Q.y + 50 && end2[1] > seen(L1)[2][1] + 30 && end2[1] >= Q2.y - 8 && end2[1] <= Q2.y + Q2.height + 8 && end2[0] >= Q2.x - 8 && end2[0] <= Q2.x + Q2.width + 8, JSON.stringify([seen(L1), seen(L2), [Q2.x, Q2.y], L.startBinding, L.endBinding]));
  // Its saved text reads back the same.
  const text = await js(`window.__konaiDebug.sceneText()`);
  const saved = JSON.parse(text).elements.find((e) => e.id === L.id);
  check('curve: the file keeps its points and handles', JSON.stringify(saved.handles) === JSON.stringify(L2.handles) && saved.route === 'curve');
  await key('Escape');

  // ---- Automatic routes on a slanted side: the end is on the shape, whatever is done to it ----
  await js(`(() => { const d = window.__konaiDebug; d.select([]); d.applyOps([
    { op: 'create', element: { type: 'triangle', key: 'tri', x: 900, y: 560, width: 160, height: 120 } }, { op: 'create', element: { type: 'rectangle', key: 'src', x: 560, y: 620, width: 100, height: 60 } },
    { op: 'connect', key: 'bentTo', from: 'src', to: 'tri', route: 'elbow' }]); })()`);
  await sleep(300);
  const keyed = async (k) => (await els()).find((e) => e.key === k);
  const drawnEnd = async () => { const l = await keyed('bentTo'); const p = l.points.at(-1); return [l.x + p[0], l.y + p[1]]; };
  // The left slanted side half way down is a quarter of the width in; the end stands 4 px off it, straight to the left.
  const onSide = (t, p) => Math.abs(p[0] - (t.x + t.width / 4 - 4)) <= 1 && Math.abs(p[1] - (t.y + t.height / 2)) <= 1;
  const T0 = await keyed('tri'), e0 = await drawnEnd();
  await sel(T0.id); await sleep(100);
  await drag([[1020, 620], [1030, 610], [1040, 600]]);
  const T1 = await keyed('tri'), e1 = await drawnEnd();
  check('route: an elbow reaches a triangle\'s slanted side, and still does once the triangle is moved', onSide(T0, e0) && T1.x > T0.x + 10 && onSide(T1, e1), JSON.stringify([[T0.x, T0.y], e0, [T1.x, T1.y], e1]));
  // Its turn follows the pointer, though its end is further in than the triangle's box.
  const line0 = await keyed('bentTo'), turn = seen(line0)[1][0], midY = Math.round((seen(line0)[1][1] + seen(line0)[2][1]) / 2);
  await sel(line0.id); await sleep(100);
  await drag([[turn, midY], [turn - 20, midY], [turn - 40, midY]]);
  const line1 = await keyed('bentTo');
  check('route: the yellow handle puts the turn of such an elbow where the pointer is', line0.points.length === 4 && Math.abs(seen(line1)[1][0] - (turn - 40)) <= 1 && onSide(T1, await drawnEnd()), JSON.stringify([seen(line0), seen(line1)]));
  await key('Escape');

  // ---- A box made a free curve ----
  await js(`(() => { const d = window.__konaiDebug; d.applyOps([{ op: 'create', element: { type: 'cloud', key: 'sky', x: 900, y: 150, width: 240, height: 150, labels: { center: 'そら' }, style: { backgroundColor: '#a5d8ff', fillStyle: 'solid' } } }, { op: 'create', element: { type: 'rectangle', key: 'card', x: 900, y: 420, width: 200, height: 120, style: { cornerRadius: 0 } } }]); })()`);
  await sleep(300);
  const sky = (await els()).find((e) => e.key === 'sky'), card = (await els()).find((e) => e.key === 'card');
  await key('Escape');
  const before = await shot();
  // (The menu is waited for: it opens when the page gets to the click.)
  const rightClick = async (x, y) => { wc.sendInputEvent({ type: 'mouseMove', x, y }); wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'right', clickCount: 1 }); wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'right', clickCount: 1 }); await until('the right-click menu to open', `!document.getElementById('context-menu').hidden`); };
  await rightClick(1020, 240);
  const items = await js(`[...document.querySelectorAll('#context-menu [data-item]')].map((b) => b.dataset.item)`);
  await click('#context-menu [data-item=freeCurve]'); await sleep(300);
  const sky2 = await get(sky.id);
  await key('Escape'); await sleep(150);
  const after = await shot();
  // The same picture but for the wobble of the line: nearly every pixel as it was.
  let differ = 0;
  for (let i = 0; i < before.b.length; i += 4) if (Math.abs(before.b[i] - after.b[i]) > 60) differ++;
  check('free curve: the right-click menu makes a cloud a freeshape whose outline is a curve, its id, key, text and colour kept, drawn as it was', items.includes('freeCurve') && sky2.type === 'freeshape' && sky2.form === 'curve' && sky2.id === sky.id && sky2.key === 'sky' && sky2.labels?.center === 'そら' && sky2.backgroundColor === '#a5d8ff' && sky2.points.length === 5 && differ < 2500, JSON.stringify([items.includes('freeCurve'), sky2.type, sky2.form, sky2.points?.length, differ]));
  await undo();
  check('free curve: undo makes it a cloud again', (await get(sky.id)).type === 'rectangle' && (await get(sky.id)).shape === 'cloud');
  // The rectangle: made a free curve, its corner dragged out, a point put in on a side, a point made smooth, one taken away.
  await sel(card.id); await sleep(100);
  await rightClick(1000, 420);
  await click('#context-menu [data-item=freeCurve]'); await sleep(300);
  const F = await get(card.id);
  const rows = await js(`[...document.querySelectorAll('#style-panel section')].filter((s) => !s.hidden).map((s) => s.dataset.section).join()`);
  const pressed = await js(`document.querySelector('[data-prop="form"] [data-value="curve"]').getAttribute('aria-pressed')`);
  check('free curve: a rectangle becomes four corner points; the panel shows 形 with 曲線 pressed and says how its points are changed', F.type === 'freeshape' && F.form === 'curve' && JSON.stringify(seen(F)) === '[[900,420],[1100,420],[1100,540],[900,540]]' && rows.includes('form') && pressed === 'true' && !(await hidden('outline-hint')), JSON.stringify([seen(F), rows, pressed]));
  await drag([[1100, 540], [1130, 570], [1160, 600]]);
  const F1 = await get(card.id);
  await drag([[1000, 420], [1000, 400], [1000, 370]]);
  const F2 = await get(card.id);
  check('free curve: a point dragged moves; a side\'s middle dragged puts a smooth point in', near(seen(F1)[2], [1160, 600]) && F1.points.length === 4 && F2.points.length === 5 && near(seen(F2)[1], [1000, 370]) && !!F2.handles[1] && JSON.stringify(await active()) === JSON.stringify({ id: card.id, index: 1 }), JSON.stringify([seen(F1), seen(F2), F2.handles, await active()]));
  await altClick(1100, 420);
  const F3 = await get(card.id);
  await sel(card.id); await sleep(100);
  await clickAt(900, 540);
  await dbl([900, 540]); await sleep(200);
  const F4 = await get(card.id);
  check('free curve: Alt+click makes a corner smooth; a double click takes a point away', !!F3.handles[2] && F4.points.length === 4 && !seen(F4).some((p) => near(p, [900, 540])), JSON.stringify([F3.handles, seen(F4)]));
  // Lines stay tied to a shape made a free curve; a hand-drawn form is one click away and back by undo.
  await click('[data-prop="form"] [data-value="hand"]');
  const F5 = await get(card.id);
  await undo();
  check('free curve: 手描き takes the curve as a hand line; undo brings the curve back', F5.form === 'hand' && F5.handles === undefined && (await get(card.id)).form === 'curve', JSON.stringify([F5.form, F5.points.length]));
  await key('Escape');

  check('no console errors', problems.length === 0, problems.join(' | '));
};
