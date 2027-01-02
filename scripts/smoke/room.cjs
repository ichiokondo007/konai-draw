// Smoke step: in a small window, with the style panel and a drawer open, what is worked on can be seen and the
// tools used (issue #96): 全体を表示 leaves out what the panels cover; a thing chosen that a panel hides is brought
// beside it, and nothing else moves the view; the bars, the palette, the 効果線 window and a text typed beside a drawer.
const SIZES = [[640, 480], [900, 620], [1280, 772]];
module.exports = async ({ app, win, fs, path, stub, sleep, check, wc, js, els, view, drag, mouse, clickAt, key }) => {
  const { pointerAt } = require('./wait.cjs')({ js, check, wc, app });
  stub.msgResponse = 1;
  const until = async (what, code, ms = 20000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) if (await js(code)) return true;
    check(`waited: ${what}`, false, 'not within the time');
    return false;
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  /** Longer than the view waits before it moves for a thing chosen (navigator.ts: REVEAL_WAIT). */
  const settled = () => sleep(750);
  const size = async (w, h) => {
    win.setContentSize(w, h);
    await until(`the page is ${w} × ${h}`, `innerWidth === ${w} && innerHeight === ${h}`);
    await sleep(200);
  };
  const shot = async (name) => {
    if (!process.env.KONAI_SHOT_DIR) return;
    await js(`(async () => { document.getElementById('toast').hidden = true; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); })()`);
    fs.writeFileSync(path.join(process.env.KONAI_SHOT_DIR, name), (await wc.capturePage()).toPNG());
  };
  const isOpen = (id) => js(`!document.getElementById('${id}').hidden`);
  const drawer = async (id, open) => {
    if (await isOpen(id) !== open) await js(`document.getElementById('${id}-button').click()`);
    await until(`the ${id} is ${open ? 'open' : 'closed'}`, `document.getElementById('${id}').hidden === ${!open}`);
  };
  const box = (id) => js(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width }; })()`);
  /** Where the things with these keys are on the screen (all: every one). */
  const at = async (...keys) => {
    const v = await view(), some = (await els()).filter((el) => !keys.length || keys.includes(el.key) || keys.includes(el.id));
    const xs = some.flatMap((el) => (el.points ? el.points.map((p) => el.x + p[0]) : [el.x, el.x + el.width]));
    const ys = some.flatMap((el) => (el.points ? el.points.map((p) => el.y + p[1]) : [el.y, el.y + el.height]));
    return { left: (Math.min(...xs) + v.scrollX) * v.zoom, right: (Math.max(...xs) + v.scrollX) * v.zoom, top: (Math.min(...ys) + v.scrollY) * v.zoom, bottom: (Math.max(...ys) + v.scrollY) * v.zoom };
  };
  const mid = (b) => [(b.left + b.right) / 2, (b.top + b.bottom) / 2];
  const told = (b) => Object.values(b).map(Math.round).join();
  const deselect = async () => { await js(`document.getElementById('canvas').focus()`); await key('Escape'); await until('nothing is chosen', `window.__konaiDebug.state.selectedIds.size === 0`); };
  const START = { zoom: 1, scrollX: 0, scrollY: 0 };
  const setView = (v) => js(`(() => { const d = window.__konaiDebug; d.state.view = ${JSON.stringify(v)}; d.select(d.state.selectedIds); })()`);
  /** The issue's drawing: 申請 → 内容確認 → 完了, the middle one a little lower. */
  const three = async () => {
    wc.send('menu', 'new');
    await until('a new drawing is empty', `window.__konaiDebug.state.elements.length === 0`);
    await js(`window.__konaiDebug.applyOps([
      ...[['a', '申請', 100, 200], ['b', '内容確認', 360, 260], ['c', '完了', 620, 200]].map(([key, label, x, y]) => ({ op: 'create', element: { type: 'rectangle', key, x, y, width: 150, height: 80, labels: { center: label } } })),
      { op: 'connect', from: 'a', to: 'b' }, { op: 'connect', from: 'b', to: 'c' }])`);
    await until('the drawing is there', `window.__konaiDebug.state.elements.length === 5`);
    await setView(START);
    await deselect();
  };
  const fit = async () => { await js(`document.getElementById('fit-view').click()`); await sleep(150); };
  /** The part of the window nothing lies over: right of the style panel (when it is shown), left of a drawer. */
  const room = async () => {
    const style = await isOpen('style-panel') ? (await box('style-panel')).right : 0;
    const ends = [];
    for (const id of ['library', 'chat']) if (await isOpen(id)) ends.push((await box(id)).left);
    return [style, Math.min(await js('innerWidth'), ...ends)];
  };
  const inRoom = (b, [from, to]) => b.left >= from && b.right <= to;
  for (const id of ['library', 'chat']) await drawer(id, false);

  // ---- The issue's steps ----
  for (const [w, h] of SIZES) {
    await size(w, h);
    await three();
    await fit();
    const shown = await at();
    check(`room ${w}: the whole drawing is in the window`, inRoom(shown, await room()), told(shown));
    await clickAt(...mid(await at('a')));
    await settled();
    await shot(`${w}-1-left-box-chosen.png`);
    let b = await at('a');
    check(`room ${w}: the left box, chosen, is beside the style panel`, await isOpen('style-panel') && inRoom(b, await room()), `${told(b)} in ${await room()}`);
    await fit();
    await shot(`${w}-2-fit-with-panel.png`);
    b = await at();
    check(`room ${w}: 全体を表示 with the style panel open puts the drawing beside it`, inRoom(b, await room()), `${told(b)} in ${await room()}`);
    const v = await view();
    for (const k of ['c', 'b', 'a']) {
      await clickAt(...mid(await at(k)));
      await settled();
      check(`room ${w}: the box ${k}, chosen and in sight, does not move the view`, same(await view(), v) && await js(`window.__konaiDebug.state.selectedIds.size === 1`), JSON.stringify(await view()));
    }
    await deselect();
    await drawer('chat', true);
    await fit();
    await shot(`${w}-3-chat-fit.png`);
    b = await at();
    check(`room ${w}: 全体を表示 with the chat open puts the drawing left of it`, inRoom(b, await room()), `${told(b)} in ${await room()}`);
    await clickAt(...mid(await at('a')));
    await settled();
    await shot(`${w}-4-chat-left-box-chosen.png`);
    b = await at('a');
    // (At 640 px the two leave 50 px: the panel then lies over the drawing, and the chat does not.)
    check(`room ${w}: with the chat open too, the left box chosen is in the room left`, inRoom(b, w === 640 ? [0, (await room())[1]] : await room()), `${told(b)} in ${await room()}`);
    await deselect();
    await drawer('chat', false);
  }

  // ---- What does not move the view, and what stays as it was ----
  await size(900, 620);
  await three();
  {
    const was = await js(`({ text: window.__konaiDebug.sceneText(), undo: document.getElementById('undo').disabled, dirty: window.__konaiDebug.state.dirty })`);
    await clickAt(...mid(await at('a')));
    await settled();
    const now = await js(`({ text: window.__konaiDebug.sceneText(), undo: document.getElementById('undo').disabled, dirty: window.__konaiDebug.state.dirty })`);
    const moved = await view();
    check('room: brought beside the panel, only as far as it has to be, at its zoom', moved.zoom === 1 && moved.scrollY === 0 && moved.scrollX > 0 && moved.scrollX < 250, JSON.stringify(moved));
    check('room: and what would be saved, the undo step and the mark of changes are as they were', same(was, now), now.text === was.text ? `${was.dirty} ${now.dirty}` : 'the text differs');
    await wc.sendInputEvent({ type: 'mouseWheel', x: 600, y: 500, deltaX: 0, deltaY: -40 });
    await until('the wheel moves the view', `window.__konaiDebug.state.view.scrollY !== 0`);
    const scrolled = await view();
    await settled();
    check('room: a view the person moved stays, and is the one saved', same(await view(), scrolled) && await js(`JSON.parse(window.__konaiDebug.sceneText()).appState.scrollX === ${scrolled.scrollX}`), JSON.stringify(scrolled));
  }
  await three();
  {
    // A press held: nothing moves until it is let go. The box goes with the pointer, not with the view.
    const [x, y] = mid(await at('a'));
    mouse('mouseMove', x, y); mouse('mouseDown', x, y);
    await settled();
    check('room: while the button is held, the view stays', same(await view(), START), JSON.stringify(await view()));
    wc.sendInputEvent({ type: 'mouseMove', x: x + 10, y: y + 20, button: 'left', modifiers: ['leftButtonDown'] }); await pointerAt(x + 10, y + 20);
    await settled();
    check('room: while it is dragged, the view stays', same(await view(), START), JSON.stringify(await view()));
    mouse('mouseUp', x + 10, y + 20);
    await settled();
    const a = (await els()).find((el) => el.key === 'a'), b = await at('a');
    check('room: let go, it is where it was dragged to, and brought beside the panel', Math.round(a.x) === 110 && Math.round(a.y) === 220 && inRoom(b, await room()), `${a.x},${a.y}; ${told(b)}`);
  }
  await three();
  {
    // One more chosen with Shift: the view stays while things are being chosen.
    await setView({ zoom: 1, scrollX: -160, scrollY: 0 });
    await clickAt(...mid(await at('c')));
    await settled();
    // (The box b is partly under the panel.)
    const v = await view(), from = mid(await at('b'));
    for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x: Math.round(from[0]), y: Math.round(from[1]), button: 'left', clickCount: 1, modifiers: ['shift'] });
    await settled();
    check('room: one more chosen with Shift does not move the view', same(await view(), v) && await js(`window.__konaiDebug.state.selectedIds.size === 2`), JSON.stringify(await view()));
  }
  await three();
  {
    // A double click on a box the panel comes over: the second press is on it still, and nothing moves under the typing.
    await setView({ zoom: 1, scrollX: 120, scrollY: 0 });
    const b = await at('a'), x = Math.round(b.right) - 40, y = Math.round(b.top);
    let picked;
    for (const n of [1, 2]) { for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x, y, button: 'left', clickCount: n }); await sleep(200); picked ??= await js(`window.__konaiDebug.state.selectedIds.size === 1`); }
    await until('the label is typed in', `!document.getElementById('text-editor').hidden`, 3000);
    const v = await view();
    await settled();
    check('room: a double click opens the label, and the view stays while it is typed', picked && v.scrollX === 120 && same(await view(), v), JSON.stringify(await view()));
    await key('Escape');
  }

  // ---- The tools beside a drawer, 640 – 1030 px wide ----
  /** What of a window cannot be pressed: its buttons out of sight or under something. */
  const unpressed = (id) => js(`[...document.querySelectorAll('#${id} button')].filter((e) => { const r = e.getBoundingClientRect(), hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2); return !hit || !e.contains(hit); }).map((e) => e.ariaLabel || e.dataset.tip || e.textContent).slice(0, 4)`);
  const WINDOWS = [['palette', () => js(`document.getElementById('palette-button').click()`)], ['effects', async () => { await js(`document.getElementById('canvas').focus()`); await key('k'); }]];
  for (const w of [640, 760, 900, 1030]) {
    await size(w, 620);
    for (const id of w === 900 ? ['library', 'chat'] : ['chat']) {
      await three();
      await drawer(id, true);
      const left = (await box(id)).left;
      const bars = await box('topbar');
      check(`room ${w}, ${id}: both ends of the bars are in the window`, bars.left >= 0 && bars.right <= w, told(bars));
      await js(`window.__konaiDebug.select([window.__konaiDebug.state.elements[0].id])`);
      for (const [win1, toggle] of WINDOWS) {
        await toggle();
        await until(`the ${win1} window is open`, `!document.getElementById('${win1}').hidden`);
        await sleep(100);
        const p = await box(win1), not = await unpressed(win1);
        check(`room ${w}, ${id}: the ${win1} window is whole beside the drawer, every button pressed`, p.left >= 0 && p.right <= left && !not.length, `${told(p)} of ${left}; ${not.join(' / ')}`);
        if (win1 === 'palette') await shot(`${w}-5-${id}-palette.png`);
      }
      check(`room ${w}, ${id}: with both open, each can still be taken by its bar and closed`, !(await js(`['palette', 'effects'].filter((i) => { const e = document.querySelector('#' + i + ' .float-close'), r = e.getBoundingClientRect(); return !e.contains(document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2)); })`)).length);
      for (const [, toggle] of WINDOWS) await toggle();
      // A text typed just left of the drawer.
      await deselect();
      await key('t');
      await clickAt(left - 40, 420);
      await until('the text box is open', `!document.getElementById('text-editor').hidden`, 5000);
      const v = await view();
      await js(`(() => { const t = document.getElementById('text-editor'); t.value = 'ドロワーの左で打つ'; t.dispatchEvent(new Event('input')); })()`);
      await sleep(100);
      const t = await box('text-editor');
      const seen = await js(`[0.1, 0.5, 0.9].map((f) => { const r = document.getElementById('text-editor').getBoundingClientRect(); return document.elementFromPoint(Math.min(innerWidth - 2, r.left + r.width * f), (r.top + r.bottom) / 2)?.id; })`);
      await shot(`${w}-6-${id}-text.png`);
      check(`room ${w}, ${id}: a text typed beside the drawer is not hidden, and the view stays while it is typed`, t.right > left && seen.every((s) => s === 'text-editor') && same(await view(), v), `${told(t)} over ${left}: ${seen}`);
      await key('Escape');
      await settled();
      const made = (await els()).at(-1), b = await at(made.id);
      check(`room ${w}, ${id}: and, done, it is left of the drawer`, made.type === 'text' && b.right <= left && b.left >= 0, `${told(b)} of ${left}`);
      await drawer(id, false);
    }
  }
  await size(1280, 772);
};
