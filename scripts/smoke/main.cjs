// Smoke test: starts the real app with a throwaway profile, drives it with synthetic input
// and checks the result. Run both steps with `npm run smoke`.
//   KONAI_STEP=draw     draw one of everything, then close right after the last edit
//   KONAI_STEP=restore  check the drawing came back, then exercise editing
// The steps live in draw.cjs and restore.cjs; both get the helpers below as one object.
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
  // The page is 1280 × 772 whatever the system puts round a window: the checks are written for that size (a
  // window of 1280 × 800 with a menu bar of 28 px, as on the machine they were written on). Elsewhere the
  // menu bar may be away or lower (775, 800 high). Not on Windows: there the test does not run to its end yet
  // either way, and went less far with the page set (see the Windows design, §8.5).
  const sizeWas = win.getContentSize();
  const winPage = process.env.KONAI_WIN_PAGE || '';
  if (process.platform !== 'win32' || winPage.includes('set')) win.setContentSize(1280, 772);
  if (winPage.includes('focus')) { win.show(); win.focus(); wc.focus(); }
  await sleep(300);
  console.log(`ok   the page is 1280 × 772 — was ${sizeWas.join(' × ')}, is ${win.getContentSize().join(' × ')}`);
  const problems = [];
  wc.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') problems.push(`${e.level}: ${e.message} @ ${String(e.sourceId ?? '').split('/').pop()}:${e.lineNumber ?? '?'}`); });
  const js = (code) => wc.executeJavaScript(code);
  // A slow machine (the CI's) may not have the page up after the wait above: waited for until it is there.
  for (let i = 0; i < 120 && !(await js('!!window.__konaiDebug').catch(() => false)); i++) await sleep(250);
  await sleep(500);
  const key = async (k, modifiers = []) => {
    wc.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers });
    if (!modifiers.length && k.length === 1) wc.sendInputEvent({ type: 'char', keyCode: k });
    wc.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers });
    await sleep(60);
  };
  const mouse = (type, x, y) => wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
  const drag = async (points, modifiers = []) => {
    const at = (type, x, y) => wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, modifiers });
    at('mouseMove', ...points[0]);
    at('mouseDown', ...points[0]);
    // Real drags report the held button on every move; the app relies on that.
    for (const [x, y] of points.slice(1)) { wc.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y), button: 'left', modifiers: ['leftButtonDown', ...modifiers] }); await sleep(15); }
    at('mouseUp', ...points[points.length - 1]);
    await sleep(120);
  };
  const clickAt = async (x, y) => { mouse('mouseDown', x, y); mouse('mouseUp', x, y); await sleep(300); };
  const click = (selector) => js(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const els = () => js(`JSON.parse(JSON.stringify(window.__konaiDebug.state.elements))`);
  const view = () => js(`JSON.parse(JSON.stringify(window.__konaiDebug.state.view))`);
  const typeText = async (x, y, text) => {
    await key('t');
    if (process.env.KONAI_PROBE) await js(`(() => { const t = document.getElementById('text-editor'); if (t && !t.__probe) { t.__probe = []; for (const n of ['focus', 'blur']) t.addEventListener(n, () => t.__probe.push([n, document.hasFocus(), Math.round(performance.now())])); window.addEventListener('resize', () => t.__probe.push(['resize', innerWidth, innerHeight, Math.round(performance.now())])); window.addEventListener('blur', () => t.__probe.push(['winblur', Math.round(performance.now())])); } })()`);
    await clickAt(x, y);
    await sleep(150);
    if (process.env.KONAI_PROBE) console.log(`ok   probe: ${JSON.stringify({ focused: win.isFocused(), visible: win.isVisible(), bounds: win.getBounds(), content: win.getContentSize() })} ${await js(`(() => { const t = document.getElementById('text-editor'); const r = t ? t.getBoundingClientRect() : null; return JSON.stringify({ hasFocus: document.hasFocus(), active: document.activeElement && (document.activeElement.id || document.activeElement.tagName), tool: window.__konaiDebug.state.tool, inner: [innerWidth, innerHeight], dpr: devicePixelRatio, editor: r && [t.hidden, Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], events: t && t.__probe, now: Math.round(performance.now()), n: window.__konaiDebug.state.elements.length }); })()`)}`);
    await js(`(() => { const t = document.getElementById('text-editor'); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input')); })()`);
    await key('Escape');
  };

  // A pasted or dropped image, made in the page: a w×h PNG, or raw bytes with a given type.
  const pngFile = (w, h, name = 'shot.png') => `await new Promise((ok) => { const c = document.createElement('canvas'); c.width = ${w}; c.height = ${h}; const g = c.getContext('2d'); g.fillStyle = '#1971c2'; g.fillRect(0, 0, ${w}, ${h}); c.toBlob((b) => ok(new File([b], ${JSON.stringify(name)}, { type: 'image/png' }))); })`;
  const paste = (fileExpr) => js(`(async () => { const dt = new DataTransfer(); dt.items.add(${fileExpr}); (document.activeElement || document).dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); })()`);
  const sceneFile = () => js(`JSON.parse(window.__konaiDebug.sceneText())`);

  const ctx = { app, Menu, clipboard, dialog, nativeImage, fs, path, root, profile, stub, sleep, check, failures, win, wc, problems, js, key, mouse, drag, clickAt, click, els, view, typeText, pngFile, paste, sceneFile };
  // The draw step ends by closing the window; it reports from the quit itself (see draw.cjs).
  if (step === 'draw') return require('./draw.cjs')(ctx);
  await require('./restore.cjs')(ctx);
  if (process.env.KONAI_SHOT) fs.writeFileSync(process.env.KONAI_SHOT, (await wc.capturePage()).toPNG());
  app.exit(failures.length ? 1 : 0);
}).catch((err) => {
  // A check that throws must fail the run, not leave it to time out (a killed Electron exits 0).
  console.log(`FAIL smoke script crashed — ${err && err.stack ? err.stack.split('\n').slice(0, 4).map((l) => l.trim()).join(' | ') : err}`);
  app.exit(1);
});
