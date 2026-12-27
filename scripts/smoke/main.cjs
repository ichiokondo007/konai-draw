// Smoke test: starts the real app with a throwaway profile, drives it with synthetic input
// and checks the result. Run both steps with `npm run smoke`.
//   KONAI_STEP=draw     draw one of everything, then close right after the last edit
//   KONAI_STEP=restore  check the drawing came back, then exercise editing
//   KONAI_STEP=curves   curves shaped by their points: a line's, and a freeshape's outline
//   KONAI_STEP=mermaid  the Mermaid で編集 pane: a flowchart's text and the drawing, each following the other
//   KONAI_STEP=view     a diagram just taken in, made from a template or opened is in sight (no toolbar or panel over it)
// The steps live in draw.cjs, restore.cjs, curves.cjs, mermaid.cjs and view.cjs; both get the helpers below as one object.
const { app, BrowserWindow, Menu, clipboard, dialog, nativeImage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const step = process.env.KONAI_STEP || 'draw';
const profile = process.env.KONAI_PROFILE;
if (!profile) throw new Error('KONAI_PROFILE is required');
app.setPath('userData', profile);
// Dialog and link stubs; the steps read and set them as stub.asked, stub.nextOpen and so on.
const stub = { asked: 0, msgResponse: 2, lastBox: null, openedUrl: null, nextOpen: null, nextSave: null, lastSaveOptions: null };
// Answer the "unsaved changes" question with Cancel so the test never blocks on a dialog.
dialog.showMessageBox = async (...args) => { stub.asked++; stub.lastBox = args.at(-1); return { response: stub.msgResponse }; };
// Links the app opens go nowhere in a test; the last one is kept for checks.
const { shell } = require('electron');
shell.openExternal = async (url) => { stub.openedUrl = url; };
// Open and save dialogs answer with whatever the test set up last, or Cancel.
// The last save dialog's options are kept so a check can see the name it offered.
dialog.showOpenDialog = async () => stub.nextOpen ?? { canceled: true, filePaths: [] };
dialog.showErrorBox = (title, content) => { stub.lastErrorBox = `${title} ${content}`; };
dialog.showSaveDialog = async (...args) => { stub.lastSaveOptions = args.at(-1); return stub.nextSave ?? { canceled: true }; };
require('../../out/main.cjs');
const root = path.join(__dirname, '..', '..');

// KONAI_PACE=0.25 runs every fixed wait of the steps at a quarter of its length: the checks that then fail are the
// ones that lean on a wait being long enough (they would fail on a machine four times as busy). A way to find
// them, not a way to run the test: left out, every wait is as long as written.
const pace = Number(process.env.KONAI_PACE) > 0 ? Number(process.env.KONAI_PACE) : 1;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms * pace));
const failures = [];
const focusLog = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures.push(name);
};

app.whenReady().then(async () => {
  await sleep(1500);
  const win = BrowserWindow.getAllWindows()[0];
  const wc = win.webContents;
  // The page is 1280 × 772 whatever the system puts round a window: the checks are written for that size (a
  // window of 1280 × 800 with a menu bar of 28 px, as on the machine they were written on). Elsewhere the
  // menu bar may be away or lower (775, 800 high); on Windows the frame takes 16 × 65 (1264 × 735).
  const sizeWas = win.getContentSize();
  win.setContentSize(1280, 772);
  await sleep(300);
  console.log(`ok   the page is 1280 × 772 — was ${sizeWas.join(' × ')}, is ${win.getContentSize().join(' × ')}`);
  const problems = [];
  // When the window lost and got the focus (ms from here), kept for focusState.
  const focusFrom = Date.now();
  win.on('blur', () => { if (focusLog.length < 20) focusLog.push([Date.now() - focusFrom, 'lost']); });
  win.on('focus', () => { if (focusLog.length < 20) focusLog.push([Date.now() - focusFrom, 'got']); });
  wc.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') problems.push(`${e.level}: ${e.message} @ ${String(e.sourceId ?? '').split('/').pop()}:${e.lineNumber ?? '?'}`); });
  const js = (code) => wc.executeJavaScript(code);
  // A slow machine (the CI's) may not have the page up after the wait above: waited for until it is there.
  for (let i = 0; i < 120 && !(await js('!!window.__konaiDebug').catch(() => false)); i++) await sleep(250);
  await sleep(500);
  // What the page was told of the keys and the pointer, counted by the page itself (from the first use on): how
  // many keys and buttons it saw let go, and where it was last told the pointer is (in the coordinates the events
  // are sent in: the page's own times its zoom).
  const inputSeen = () => js(`(window.__smokeInput ??= (() => { const seen = { keyup: 0, pointerup: 0, at: null }; window.addEventListener('keyup', () => { seen.keyup++; }, true); window.addEventListener('pointerup', () => { seen.pointerup++; }, true); window.addEventListener('pointermove', (e) => { seen.at = [e.clientX, e.clientY]; }, true); return seen; })())`);
  // A key or a click is sent, and the page handles it when it gets to it: a moment later, or — the machine busy —
  // a second later. The pause written after each (60 ms after a key, 300 ms after a click) was all the time the
  // page had, and what was looked at after it was not there yet. So the pause begins once the page has seen the
  // key or the button let go (its handlers have run by then). One it does not see within two seconds is said in
  // the log and the step goes on as it did before: the checks after it tell whether that mattered.
  const handled = async (what, count, before) => {
    for (const from = Date.now(); ; await sleep(2)) {
      if ((await inputSeen())[count] > before) return;
      if (Date.now() - from > 2000) { console.log(`ok   (not seen by the page within 2 s: ${what})`); return; }
    }
  };
  const key = async (k, modifiers = []) => {
    const before = (await inputSeen()).keyup;
    wc.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers });
    if (!modifiers.length && k.length === 1) wc.sendInputEvent({ type: 'char', keyCode: k });
    wc.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers });
    await handled(`the key ${[...modifiers, k].join('+')}`, 'keyup', before);
    await sleep(60);
  };
  const mouse = (type, x, y) => wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
  const drag = async (points, modifiers = []) => {
    const at = (type, x, y) => wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, modifiers });
    const before = (await inputSeen()).pointerup;
    at('mouseMove', ...points[0]);
    at('mouseDown', ...points[0]);
    // Real drags report the held button on every move; the app relies on that.
    // Each move is waited for: the page is told where the pointer is once a frame at most and folds the moves sent
    // meanwhile into the last, so on a busy machine a stroke sent at a fixed pace lost points (a pen line came out
    // another shape, an eraser missed its line). A point where the pointer already is makes no move to wait for.
    const zoom = wc.getZoomFactor();
    let [lx, ly] = points[0].map(Math.round);
    for (const [x, y] of points.slice(1)) {
      const [rx, ry] = [Math.round(x), Math.round(y)];
      wc.sendInputEvent({ type: 'mouseMove', x: rx, y: ry, button: 'left', modifiers: ['leftButtonDown', ...modifiers] });
      if (rx === lx && ry === ly) { await sleep(15); continue; }
      [lx, ly] = [rx, ry];
      for (const from = Date.now(); ; await sleep(2)) {
        const seen = (await inputSeen()).at;
        if (seen && Math.abs(seen[0] * zoom - rx) <= 1 && Math.abs(seen[1] * zoom - ry) <= 1) break;
        if (Date.now() - from > 5000) throw new Error(`the page was not told of a move to ${rx},${ry} within 5 s (a drag of ${points.length} points; last told ${JSON.stringify(seen)}, zoom ${zoom}) — ${await focusState()}`);
      }
    }
    at('mouseUp', ...points[points.length - 1]);
    await handled(`the end of a drag at ${points[points.length - 1].map(Math.round).join()}`, 'pointerup', before);
    await sleep(120);
  };
  const clickAt = async (x, y) => {
    const before = (await inputSeen()).pointerup;
    mouse('mouseDown', x, y); mouse('mouseUp', x, y);
    await handled(`a click at ${Math.round(x)},${Math.round(y)}`, 'pointerup', before);
    await sleep(300);
  };
  const click = (selector) => js(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const els = () => js(`JSON.parse(JSON.stringify(window.__konaiDebug.state.elements))`);
  const view = () => js(`JSON.parse(JSON.stringify(window.__konaiDebug.state.view))`);
  // What the window and the page had of the focus, for a check that fails: a text box closes when the window
  // loses it (on Windows the window is a real one, and anything on the screen may take the focus).
  const focusState = async () => JSON.stringify({
    window: { focused: win.isFocused(), lost: focusLog },
    page: await js(`(() => { const a = document.activeElement; return { hasFocus: document.hasFocus(), active: a ? a.id || a.tagName : null, tool: window.__konaiDebug.state.tool, textBoxHidden: document.getElementById('text-editor').hidden }; })()`).catch((err) => String(err)),
  });
  /** Waited for, not slept through: a slow machine (the CI's) may hold the page up longer than any wait written here. */
  const until = async (what, code, ms = 20000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) if (await js(code)) return;
    throw new Error(`${what} — ${await focusState()}`);
  };
  const TEXT_BOX_OPEN = `(() => { const t = document.getElementById('text-editor'); return !t.hidden && document.activeElement === t && !t.classList.contains('standby'); })()`;
  // The page opens the text box a moment after the click (in a task of its own): the text is typed once the box
  // is there. Typed before that (a page held up for half a second did it, the waits being 450 ms), the text
  // went nowhere and the box opened empty after it — no text was made, and every check after that failed.
  const typeText = async (x, y, text) => {
    await key('t');
    await clickAt(x, y);
    // Within five seconds (measured on the CI's Windows: 0.2 s at most, after a click that itself takes 0.3 s): a
    // page that takes longer to open it fails here; one that takes over a second is told in the log.
    const from = Date.now();
    await until('the text box did not open within 5 s of a click with the text tool', TEXT_BOX_OPEN, 5000);
    if (Date.now() - from > 1000) console.log(`ok   (slow: the text box opened ${Date.now() - from} ms after the click was done, for ${JSON.stringify(text)})`);
    const typed = await js(`(() => { const t = document.getElementById('text-editor'); if (t.hidden || document.activeElement !== t) return false; t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input')); return true; })()`);
    if (!typed) throw new Error(`the text box closed before ${JSON.stringify(text)} was typed — ${await focusState()}`);
    await key('Escape');
    await until('the text box did not close at Escape', `document.getElementById('text-editor').hidden`);
  };

  // A pasted or dropped image, made in the page: a w×h PNG, or raw bytes with a given type.
  const pngFile = (w, h, name = 'shot.png') => `await new Promise((ok) => { const c = document.createElement('canvas'); c.width = ${w}; c.height = ${h}; const g = c.getContext('2d'); g.fillStyle = '#1971c2'; g.fillRect(0, 0, ${w}, ${h}); c.toBlob((b) => ok(new File([b], ${JSON.stringify(name)}, { type: 'image/png' }))); })`;
  const paste = (fileExpr) => js(`(async () => { const dt = new DataTransfer(); dt.items.add(${fileExpr}); (document.activeElement || document).dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); })()`);
  const sceneFile = () => js(`JSON.parse(window.__konaiDebug.sceneText())`);

  const ctx = { app, Menu, clipboard, dialog, nativeImage, fs, path, root, profile, stub, sleep, check, failures, win, wc, problems, js, key, mouse, drag, clickAt, click, els, view, typeText, pngFile, paste, sceneFile };
  // The draw step ends by closing the window; it reports from the quit itself (see draw.cjs).
  if (step === 'draw') return require('./draw.cjs')(ctx);
  await require(step === 'curves' ? './curves.cjs' : step === 'mermaid' ? './mermaid.cjs' : step === 'view' ? './view.cjs' : './restore.cjs')(ctx);
  if (process.env.KONAI_SHOT) fs.writeFileSync(process.env.KONAI_SHOT, (await wc.capturePage()).toPNG());
  app.exit(failures.length ? 1 : 0);
}).catch((err) => {
  // A check that throws must fail the run, not leave it to time out (a killed Electron exits 0).
  console.log(`FAIL smoke script crashed — ${err && err.stack ? err.stack.split('\n').slice(0, 4).map((l) => l.trim()).join(' | ') : err}`);
  app.exit(1);
});
