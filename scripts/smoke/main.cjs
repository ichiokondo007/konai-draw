// Smoke test: starts the real app with a throwaway profile, drives it with synthetic input
// and checks the result. Run both steps with `npm run smoke`.
//   KONAI_STEP=draw     draw one of everything, then close right after the last edit
//   KONAI_STEP=restore  check the drawing came back, then exercise editing
//                       (in four parts, KONAI_RESTORE_PARTS=2: restore.cjs; run side by side by scripts/run-smoke.mjs)
//   KONAI_STEP=curves   curves shaped by their points: a line's, and a freeshape's outline
//   KONAI_STEP=mermaid  the Mermaid editor: a diagram written, put on the canvas, opened again and changed
//   KONAI_STEP=mermaidElement  the Mermaid elements: a file with one of each kind opened, drawn, saved again and exported
//   KONAI_STEP=view     a diagram just taken in, made from a template or opened is in sight (no toolbar or panel over it)
//   KONAI_STEP=usability  small things of use: what a press picks (a box's side where an arrow arrives, a box's words), Ctrl+Enter in the template window
//   KONAI_STEP=saving   what happens while a save is being written: a change, another save, another drawing
//   KONAI_STEP=room     a small window with the style panel and a drawer open: what is worked on is in sight, and the tools can be used
// The steps live in draw.cjs, restore.cjs, curves.cjs, mermaid.cjs, mermaidElement.cjs, view.cjs, usability.cjs, saving.cjs and room.cjs; both get the helpers below as one object.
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
// (nextSave may be a function: asked each time the dialog is shown, with its options — for a dialog shown twice.)
dialog.showOpenDialog = async (...args) => { stub.lastOpenOptions = args.at(-1); return stub.nextOpen ?? { canceled: true, filePaths: [] }; };
dialog.showErrorBox = (title, content) => { stub.lastErrorBox = `${title} ${content}`; };
dialog.showSaveDialog = async (...args) => { stub.lastSaveOptions = args.at(-1); return (typeof stub.nextSave === 'function' ? stub.nextSave(args.at(-1)) : stub.nextSave) ?? { canceled: true }; };
// The saves of the preferences the app is at (its answers to 'save-prefs' not yet given): a check that reads
// prefs.json waits for them (prefsWritten below) — a fixed wait before the read was at times too short.
const prefsSaves = new Set();
{
  const { ipcMain } = require('electron');
  const handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, answer) => handle(channel, channel !== 'save-prefs' ? answer : (...args) => {
    const save = Promise.resolve(answer(...args));
    prefsSaves.add(save);
    const done = () => prefsSaves.delete(save);
    save.then(done, done);
    return save;
  });
}
require('../../out/main.cjs');
const root = path.join(__dirname, '..', '..');

// KONAI_PACE=0.25 runs every fixed wait of the steps at a quarter of its length: the checks that then fail are the
// ones that lean on a wait being long enough (they would fail on a machine four times as busy). A way to find
// them, not a way to run the test: left out, every wait is as long as written.
const pace = Number(process.env.KONAI_PACE) > 0 ? Number(process.env.KONAI_PACE) : 1;
const rest = (ms) => new Promise((r) => setTimeout(r, ms * pace));
const failures = [];
const focusLog = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures.push(name);
};

app.whenReady().then(async () => {
  // The steps' wait. Once the page is up it begins when the page has seen the keys and buttons sent so far (below).
  let sleep = rest;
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
  // Up means started: the drawing of the time before is back (the start reads it from the main process, and a step
  // that began before it had come back had its own first drawing replaced by it).
  const startFrom = Date.now();
  let isUp = false;
  while (!(isUp = await js('!!window.__konaiDebug?.started()').catch(() => false)) && Date.now() - startFrom < 30000) await new Promise((r) => setTimeout(r, 250));
  // Not up after 30 s: said as a failure, not gone past in silence (the step then runs on a page that is not ready).
  if (!isUp) check('the app is started within 30 s', false, `not started ${Date.now() - startFrom} ms after it was looked for`);
  else if (Date.now() - startFrom > 1000) console.log(`ok   (slow: waited ${Date.now() - startFrom} ms for: the app to be started)`);
  for (const end = Date.now() + 30000; isUp && Date.now() < end && !(await js(require('../startList.cjs')).catch(() => false));) await sleep(100);
  await sleep(500);
  await js(require('../pngChoice.cjs'));
  // A start with no drawing shows the list of what there is to go on with (下書きの一覧: the drafts the steps before
  // left) over a new drawing. The restore step chooses from it (restore.cjs); every other step begins as a person
  // who wants a new drawing does: 新規作成 there.
  const startList = await js(`document.getElementById('works-window').hidden ? null : [...document.querySelectorAll('#works-window .wk-card')].map((c) => ({ id: c.dataset.work, kind: c.dataset.kind, name: c.querySelector('.wk-name').textContent }))`).catch(() => null);
  if (startList && step !== 'restore') {
    await js(`document.getElementById('works-new').click()`);
    for (let i = 0; i < 100 && !(await js(`document.getElementById('works-window').hidden`)); i++) await new Promise((r) => setTimeout(r, 100));
    await sleep(300);
  }
  // A key or a click is sent, and the page handles it when it gets to it: a moment later, or — the machine busy —
  // a second later. The wait written after it (60 ms after a key, 300 ms after a click) was all the time the page
  // had, and what was looked at after it was not there yet. So every wait of the steps begins once the page has
  // seen let go every key and button sent so far (its handlers have run by then). The keys and buttons sent are
  // counted here, whoever sends them; the ones seen are counted by the page (see allSeen in wait.cjs).
  const sent = wc.smokeSent = { keyup: 0, pointerup: 0 };
  const send = wc.sendInputEvent.bind(wc);
  wc.sendInputEvent = (event) => { if (event.type === 'keyUp') sent.keyup++; else if (event.type === 'mouseUp') sent.pointerup++; return send(event); };
  const { inputSeen, allSeen, pointerAt } = require('./wait.cjs')({ js, check, wc, app });
  await inputSeen();
  sleep = async (ms) => { await allSeen(); await rest(ms); };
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
    // Each move is waited for: the page is told where the pointer is once a frame at most and folds the moves sent
    // meanwhile into the last, so on a busy machine a stroke sent at a fixed pace lost points (a pen line came out
    // another shape, an eraser missed its line).
    for (const [x, y] of points.slice(1)) { wc.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y), button: 'left', modifiers: ['leftButtonDown', ...modifiers] }); await pointerAt(x, y, `a drag of ${points.length} points`); }
    at('mouseUp', ...points[points.length - 1]);
    await sleep(120);
  };
  const clickAt = async (x, y) => { mouse('mouseDown', x, y); mouse('mouseUp', x, y); await sleep(300); };
  // The element is waited for (it may be drawn a moment after what made it: a list filled by an answer from the
  // main process). A click on one not there yet threw, and the step ended there without a word of which.
  const click = async (selector) => {
    for (const from = Date.now(); ; await rest(20)) {
      if (await js(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return false; e.click(); return true; })()`)) return;
      if (Date.now() - from > 5000) throw new Error(`nothing to click at ${selector} within 5 s`);
    }
  };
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
  /**
   * prefs.json as it is once every save the page has asked for is written (10 s at most: then said as a failure).
   * Nothing is saved for it: a check that something "is saved" still fails when the app did not save it.
   */
  const prefsWritten = async () => {
    const end = Date.now() + 10000;
    // (The page is asked something first: a save it asked for before that has reached the main process by the answer.)
    for (await js('0'); prefsSaves.size && Date.now() < end; ) await Promise.race([Promise.allSettled([...prefsSaves]), new Promise((r) => setTimeout(r, end - Date.now()))]);
    if (prefsSaves.size) check('waited: the preferences are written', false, 'not within 10 s');
    return JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'prefs.json'), 'utf8'));
  };

  const ctx = { app, Menu, clipboard, dialog, nativeImage, fs, path, root, profile, stub, sleep, check, failures, win, wc, problems, js, key, mouse, drag, clickAt, click, els, view, typeText, pngFile, paste, sceneFile, prefsWritten, startList };
  // The draw step ends by closing the window; it reports from the quit itself (see draw.cjs).
  if (step === 'draw') return require('./draw.cjs')(ctx);
  await require(step === 'curves' ? './curves.cjs' : step === 'mermaid' ? './mermaid.cjs' : step === 'mermaidElement' ? './mermaidElement.cjs' : step === 'view' ? './view.cjs' : step === 'usability' ? './usability.cjs' : step === 'saving' ? './saving.cjs' : step === 'room' ? './room.cjs' : './restore.cjs')(ctx);
  if (process.env.KONAI_SHOT) fs.writeFileSync(process.env.KONAI_SHOT, (await wc.capturePage()).toPNG());
  // The step ends the app at once (app.exit), and the preferences are written a moment after the page asks: a step
  // that closed a drawer as its last act (view.cjs: the AI chat) left it open in prefs.json when the write lost to
  // the exit (seen on Windows), and the next step began with the drawer open — beside the bars, where the name and
  // the zoom's buttons have no room. So the preferences are saved once more and that write waited for: the writes
  // go one after another, so every one before it is done by then.
  {
    const saved = await Promise.race([js(`Promise.resolve(window.__konaiDebug.savePrefs()).then(() => { const s = window.__konaiDebug.state; return { libraryOpen: s.libraryOpen === true, chatOpen: s.chatOpen === true }; })`), new Promise((r) => setTimeout(r, 10000, null))]).catch((err) => String(err));
    let disk = null;
    try { disk = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'prefs.json'), 'utf8')); } catch { /* said below */ }
    const same = !!saved && typeof saved === 'object' && !!disk && (disk.libraryOpen === true) === saved.libraryOpen && (disk.chatOpen === true) === saved.chatOpen;
    if (!same) check('the preferences are written before the step ends (the drawers as the page has them)', false, `page ${JSON.stringify(saved)} (null: not within 10 s), file ${JSON.stringify(disk && { libraryOpen: disk.libraryOpen, chatOpen: disk.chatOpen })}`);
  }
  // (Came to its end: an app that ends before — its window closed by a check gone wrong — exits 0 too.)
  fs.writeFileSync(path.join(profile, 'step-done'), step);
  app.exit(failures.length ? 1 : 0);
}).catch((err) => {
  // A check that throws must fail the run, not leave it to time out (a killed Electron exits 0).
  console.log(`FAIL smoke script crashed — ${err && err.stack ? err.stack.split('\n').slice(0, 4).map((l) => l.trim()).join(' | ') : err}`);
  app.exit(1);
});
