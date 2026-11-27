// Smoke test: starts the real app with a throwaway profile, drives it with synthetic input
// and checks the result. Run both steps with `npm run smoke`.
//   KONAI_STEP=draw     draw one of everything, then close right after the last edit
//   KONAI_STEP=restore  check the drawing came back, then exercise editing
const { app, BrowserWindow, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const step = process.env.KONAI_STEP || 'draw';
const profile = process.env.KONAI_PROFILE;
if (!profile) throw new Error('KONAI_PROFILE is required');
app.setPath('userData', profile);
// Answer the "unsaved changes" question with Cancel so the test never blocks on a dialog.
let asked = 0;
dialog.showMessageBox = async () => { asked++; return { response: 2 }; };
require('../main.cjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures.push(name);
};

app.whenReady().then(async () => {
  await sleep(1500);
  const win = BrowserWindow.getAllWindows()[0];
  const wc = win.webContents;
  const problems = [];
  wc.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') problems.push(`${e.level}: ${e.message}`); });
  const js = (code) => wc.executeJavaScript(code);
  const key = async (k, modifiers = []) => {
    wc.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers });
    if (!modifiers.length && k.length === 1) wc.sendInputEvent({ type: 'char', keyCode: k });
    wc.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers });
    await sleep(60);
  };
  const mouse = (type, x, y) => wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
  const drag = async (points) => {
    mouse('mouseMove', ...points[0]);
    mouse('mouseDown', ...points[0]);
    // Real drags report the held button on every move; the app relies on that.
    for (const [x, y] of points.slice(1)) { wc.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y), button: 'left', modifiers: ['leftButtonDown'] }); await sleep(15); }
    mouse('mouseUp', ...points[points.length - 1]);
    await sleep(120);
  };
  const clickAt = async (x, y) => { mouse('mouseDown', x, y); mouse('mouseUp', x, y); await sleep(300); };
  const click = (selector) => js(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const els = () => js(`JSON.parse(JSON.stringify(window.__konaiDebug.state.elements))`);
  const view = () => js(`JSON.parse(JSON.stringify(window.__konaiDebug.state.view))`);
  const typeText = async (x, y, text) => {
    await key('t');
    await clickAt(x, y);
    await sleep(150);
    await js(`(() => { const t = document.getElementById('text-editor'); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input')); })()`);
    await key('Escape');
  };

  if (step === 'draw') {
    await key('r'); await drag([[320, 180], [400, 220], [520, 300]]);
    await click('[data-prop="backgroundColor"] [data-value="#ffc9c9"]');
    check('fill section appears with a background colour', !(await js(`document.querySelector('[data-section=fillStyle]').hidden`)));
    await click('[data-prop="fillStyle"] [data-value="hachure"]');
    await key('o'); await drag([[640, 180], [700, 240], [820, 310]]);
    await key('a'); await drag([[530, 240], [580, 242], [630, 245]]);
    await key('d'); await drag([[330, 380], [400, 430], [480, 500]]);
    await key('l'); await drag([[540, 400], [600, 430], [700, 470]]);
    await key('p');
    const wave = []; for (let i = 0; i <= 40; i++) wave.push([760 + i * 5, 430 + Math.sin(i / 4) * 30]);
    await drag(wave);
    await typeText(330, 580, 'てがき test');
    let list = await els();
    check('seven elements drawn', list.length === 7, list.map((e) => e.type).join(','));
    check('style carries to the next shape', list[1].backgroundColor === '#ffc9c9' && list[1].fillStyle === 'hachure');
    check('reverse drag is normalized', await (async () => {
      await key('r'); await drag([[200, 700], [150, 670], [100, 650]]);
      list = await els(); const r = list[list.length - 1];
      return r.x === 100 && r.y === 650 && r.width === 100 && r.height === 50;
    })());
    await key('r'); await drag([[900, 700], [901, 701]]);
    check('a 1px drag creates nothing', (await els()).length === 8);
    await key('v');
    // New while there is unsaved work must ask first; the stub answers Cancel.
    wc.send('menu', 'new'); await sleep(300);
    check('New asks before discarding', asked === 1 && (await els()).length === 8, `asked=${asked}`);
    if (process.env.KONAI_SHOT) fs.writeFileSync(process.env.KONAI_SHOT, (await wc.capturePage()).toPNG());
    // Last edit, then close at once: the app must flush it before the window goes away.
    await key('o'); await drag([[900, 600], [930, 630], [960, 660]]);
    // Closing the last window quits the app, so report from the quit itself;
    // otherwise the process would end with status 0 whatever the checks said.
    app.once('will-quit', () => {
      console.log('PROBLEMS ' + JSON.stringify(problems));
      app.exit(failures.length || problems.length ? 1 : 0);
    });
    win.close();
    return;
  }

  // ---- restore ----
  let list = await els();
  check('drawing restored, including the edit made just before closing', list.length === 9, `${list.length} elements`);

  // Undo with no history does nothing.
  await key('z', ['control']);
  check('undo with no history is a no-op', (await els()).length === list.length);

  // A one-character text must still be movable with the mouse.
  await typeText(600, 620, 'a');
  list = await els(); let t = list[list.length - 1];
  check('small text created', t.type === 'text' && t.width < 30, `${Math.round(t.width)}x${t.height}`);
  await drag([[t.x + t.width / 2, t.y + t.height / 2], [t.x + 40, t.y + 30], [t.x + t.width / 2 + 100, t.y + t.height / 2 + 40]]);
  list = await els(); let t2 = list.find((e) => e.id === t.id);
  check('small text moves instead of resizing', t2.fontSize === 20 && Math.abs(t2.x - t.x - 100) < 1 && Math.abs(t2.y - t.y - 40) < 1, `x ${t.x}→${t2.x}, font ${t2.fontSize}`);

  // Holding an arrow key is one undo step.
  wc.sendInputEvent({ type: 'keyDown', keyCode: 'Right' });
  for (let i = 0; i < 5; i++) wc.sendInputEvent({ type: 'keyDown', keyCode: 'Right', modifiers: ['isAutoRepeat'] });
  wc.sendInputEvent({ type: 'keyUp', keyCode: 'Right' });
  await sleep(100);
  const t3 = (await els()).find((e) => e.id === t.id);
  check('arrow key nudges by 1px per press', t3.x === t2.x + 6, `${t2.x}→${t3.x}`);
  await key('z', ['control']);
  const t4 = (await els()).find((e) => e.id === t.id);
  check('held arrow key is a single undo step', t4.x === t2.x, `${t3.x}→${t4.x}`);

  // Keyboard still works after using the opacity slider.
  await js(`(() => { const s = document.getElementById('opacity'); s.focus(); s.value = '60'; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  check('focus returns to the canvas after the slider', await js(`document.activeElement === document.getElementById('canvas')`));
  check('slider applied opacity', (await els()).find((e) => e.id === t.id).opacity === 60);

  // Hit testing and resizing while zoomed.
  await key('Escape');
  for (let i = 0; i < 5; i++) await click('#zoom-in');
  const v = await view();
  check('zoom buttons step by 10%', Math.abs(v.zoom - 1.5) < 1e-9, String(v.zoom));
  const toScreen = (x, y) => [(x + v.scrollX) * v.zoom, (y + v.scrollY) * v.zoom];
  const ell = (await els()).find((e) => e.type === 'ellipse');
  await clickAt(...toScreen(ell.x, ell.y + ell.height / 2));
  check('zoomed click selects the ellipse by its edge', await js(`[...window.__konaiDebug.state.selectedIds][0]`) === ell.id);
  // Use the bottom-left handle: it stays inside the window whatever size the window manager gave us.
  const [hx, hy] = toScreen(ell.x, ell.y + ell.height);
  await drag([[hx, hy], [hx - 15, hy + 15], [hx - 30, hy + 30]]);
  const ell2 = (await els()).find((e) => e.id === ell.id);
  check('zoomed resize moves the corner by the scene distance', Math.abs(ell2.width - ell.width - 20) < 0.5 && Math.abs(ell2.height - ell.height - 20) < 0.5, `${ell.width}x${ell.height}→${ell2.width}x${ell2.height}`);
  await key('z', ['control']);
  check('undo restores the size', (await els()).find((e) => e.id === ell.id).width === ell.width);

  // Eraser.
  await click('#zoom-reset');
  const line = (await els()).find((e) => e.type === 'line');
  await key('e');
  await drag([[line.x + 60, line.y + 10], [line.x + 80, line.y + 35], [line.x + 100, line.y + 60]]);
  check('eraser removes the line', !(await els()).some((e) => e.type === 'line'));
  await key('v');

  check('no console errors', problems.length === 0, problems.join(' | '));
  if (process.env.KONAI_SHOT) fs.writeFileSync(process.env.KONAI_SHOT, (await wc.capturePage()).toPNG());
  app.exit(failures.length ? 1 : 0);
});
