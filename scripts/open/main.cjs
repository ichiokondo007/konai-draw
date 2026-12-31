// The open check (scripts/open-check.mjs): the real app, started as another app starts it — `konai-draw <drawing>` —
// and started again with no drawing while it runs (docs/architecture.md §5.31). Run by Electron in place of the app's own main script, as the reopen check's.
// A start that hands its drawing to a konai-draw that runs — or, given none, brings that one to the front — is
// gone before it has a window: it says nothing.
// One that becomes the app says READY, and then does what the runner asks, one request a file
// (<control>/ask-<n>.json, answered in <control>/answer-<n>.json): standard input cannot be read by an app with
// windows on Windows.
// The app has a window for each drawing: a request names its window with `w` — the windows are counted in the
// order they were made, from 0 (the first, when none is named), and a window that was closed keeps its number.
//   state            what is open in the window: its file, whether it is unsaved, its words; the list of drafts when it is
//                    shown (`list`: its cards, as kind:name, the open one marked; null: not shown); how often the
//                    person was asked about unsaved work, how often the window was brought to the front, what
//                    could not be opened; the bar that stays (`bar`: its words, then its buttons; '' when there is none);
//                    how many windows there are (`windows`) and how many were made so far (`made`); the work the
//                    drawing is kept as (`work`: its id, null: none). `gone: true`: that window is closed.
//   diagrams         the Mermaid diagrams of the window: the words each is drawn with (or why it is not), and how many
//                    dark pixels its place on the canvas has (its edge left out)
//   select <key>     the element with that key is selected in the window
//   answers <list>   what the person answers to the next questions, one after another (then as `answer` says)
//   new-window       ファイル → 新しいウィンドウ from the menu
//   save-as <path>   名前を付けて保存 from the menu, the person choosing that file
//   quit             終了 (the app is told to quit)
//   draw <word>      one more box in the drawing (a change that is not saved)
//   answer <n>       what the person answers from here on when asked about unsaved work: 0 save, 1 do not, 2 cancel
//   menu <name>      a command of the menu (new, save)
//   open <path>      開く from the menu, the person choosing that file
//   works            ファイル → 下書きの一覧… from the menu (not waited for: the list stays until something is chosen)
//   pick <n>         the n-th card of the list is pressed
//   esc              Esc is pressed
//   minimized        the window counts as minimized from here on, until the app restores it (`restores` in its state)
//   close            the window is closed, as a person closes it (a file's drawing with unsaved changes is asked
//                    about then: answered as `answer` says)
//   end              the app is ended as the system ends it — a shutdown, a log-out (scripts/ending.cjs): nobody is asked
//   hold             from here on a question to the person stays on the screen (it says BOX, and is not answered)
//                    until `release`
//   release <n>      the question that is on the screen is answered: 0, 1, 2 as `answer`; questions are answered
//                    at once again
// KONAI_OPEN_DOOR_LATE=<ms>: this app's door (main/door.ts) is opened that much later than it asks for it — an
// app that is slow to start, made so on purpose: a start that is given a drawing meanwhile must wait for it.
// KONAI_OPEN_DOOR_SILENT=1: this app's door lets every knock in and never answers — an app that hangs. How many
// knocks came is in its state (`knocks`).
// KONAI_OPEN_DOOR_OLD=1: this app's door answers as konai-draw 0.9.6 answered every knock it could read — "that
// drawing is not open here" —, whatever is asked: an app that knows no way to be brought to the front.
// KONAI_OPEN_WINDOW_HELD=1: the app is not ready — it makes no window — until the runner says so (the file
// <control>/go): an app that is slow to start, held there for as long as the check needs.
// KONAI_OPEN_CLOSE_HELD=1: once its window is closed (`close`), the app stays in the middle of closing it — the page
// has saved, the window is not gone yet — until the runner says so (the file <control>/go). It says CLOSING then.
// Every knock at this app's door is said on standard output: KNOCK when it comes in, ANSWERED when whoever knocked
// has gone again (with the answer, or without one). So is every time another start asks at this app's mark
// whether it is still there (main/instance.ts): CLAIMED.
// A window that tells the person something (dialog.showMessageBox) is said on standard output too: BOX <its words>.
// A start that neither ends nor has a window in two minutes ends with status 3 (never 1: that is the app's own failure).
const { app, BrowserWindow, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.KONAI_PROFILE, control = process.env.KONAI_OPEN_CONTROL;
if (!profile || !control) throw new Error('KONAI_PROFILE and KONAI_OPEN_CONTROL are required');
app.setPath('userData', profile);
const stub = { asked: 0, answer: 2, answers: [], fronts: new Map(), errors: [], nextOpen: null, nextSave: null, knocks: 0, minimized: false, restores: 0, hold: false, release: null };
const { endBySystem } = require('../ending.cjs');
dialog.showMessageBox = async (...args) => {
  const box = args.at(-1) ?? {};
  // The notice that a drawing could not be opened: said (`errors`), and never answered — the person leaves it on
  // the screen. The app must go on all the same, and whoever handed the drawing over must have its answer.
  if (box.type === 'error') { stub.errors.push(`${box.message}: ${box.detail}`); return new Promise(() => undefined); }
  stub.asked++;
  console.log(`BOX ${JSON.stringify(`${box.message ?? ''} ${box.detail ?? ''}`)}`);
  // (An answer 'hold' in the list: that question stays on the screen until `release`.)
  const next = stub.answers.length ? stub.answers.shift() : stub.answer;
  if (stub.hold || next === 'hold') return { response: await new Promise((answered) => { stub.release = answered; }) };
  return { response: next };
};
dialog.showOpenDialog = async () => stub.nextOpen ?? { canceled: true, filePaths: [] };
dialog.showSaveDialog = async () => stub.nextSave ?? { canceled: true };
dialog.showErrorBox = (title, text) => { stub.errors.push(`${title}: ${text}`); };
// The app shows no window of its own where there is no screen (it is started headless here): its window that says a
// drawing could not be opened is shown all the same — to the stub above, which says what was in it.
const switchValue = app.commandLine.getSwitchValue.bind(app.commandLine);
app.commandLine.getSwitchValue = (name) => (name === 'ozone-platform' ? '' : switchValue(name));
// "To the front" is what the app asks of its window: counted (a headless window has no front to be seen at).
const focus = BrowserWindow.prototype.focus;
BrowserWindow.prototype.focus = function counted() { stub.fronts.set(this.id, (stub.fronts.get(this.id) ?? 0) + 1); return focus.call(this); };
// Minimized, as the runner says (a headless window is not): the app is to restore it before it is brought to the front.
const isMinimized = BrowserWindow.prototype.isMinimized, restore = BrowserWindow.prototype.restore;
BrowserWindow.prototype.isMinimized = function asSaid() { return stub.minimized || isMinimized.call(this); };
BrowserWindow.prototype.restore = function counted() { stub.restores++; stub.minimized = false; return restore.call(this); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const late = Number(process.env.KONAI_OPEN_DOOR_LATE) || 0, silent = process.env.KONAI_OPEN_DOOR_SILENT === '1', old = process.env.KONAI_OPEN_DOOR_OLD === '1';
{
  const net = require('node:net');
  const listen = net.Server.prototype.listen;
  // (A door's socket file is door.<id>.sock, its pipe on Windows konai-draw-door-<folder>-<id>; the first app's mark is instance.<id>.sock, its pipe konai-draw-instance-<folder>.)
  net.Server.prototype.listen = function lateDoor(...args) {
    if (typeof args[0] === 'string' && /(instance\.[0-9a-f]{12}\.sock|konai-draw-instance-[0-9a-f]+)$/.test(args[0])) {
      this.on('connection', () => console.log('CLAIMED'));
      return listen.apply(this, args);
    }
    if (typeof args[0] !== 'string' || !/(door\.[0-9a-f]{12}\.sock|konai-draw-door-[0-9a-f-]+)$/.test(args[0])) return listen.apply(this, args);
    this.on('connection', (socket) => { console.log('KNOCK'); socket.on('close', () => console.log('ANSWERED')); });
    if (silent) {
      // Whoever knocks is let in and kept there, with no answer.
      const waiting = new Set();
      this.removeAllListeners('connection');
      this.on('connection', (socket) => { console.log('KNOCK'); stub.knocks++; waiting.add(socket); socket.on('error', () => undefined); socket.on('close', () => waiting.delete(socket)); });
    }
    if (old) {
      // Whoever knocks is answered as 0.9.6 answered: one line in, one line out — and nothing is done.
      this.removeAllListeners('connection');
      this.on('connection', (socket) => {
        console.log('KNOCK');
        socket.on('close', () => console.log('ANSWERED'));
        stub.knocks++;
        let got = '';
        socket.setEncoding('utf8');
        socket.on('error', () => undefined);
        socket.on('data', (chunk) => { got += chunk; if (got.includes('\n')) socket.end(`${JSON.stringify({ has: false, first: true, taken: false })}\n`); });
      });
    }
    if (!late) return listen.apply(this, args);
    setTimeout(() => listen.apply(this, args), late);
    return this;
  };
}
if (process.env.KONAI_OPEN_WINDOW_HELD === '1') {
  const ready = app.whenReady.bind(app);
  app.whenReady = () => ready().then(async () => { while (!fs.existsSync(path.join(control, 'go'))) await sleep(50); });
}
if (process.env.KONAI_OPEN_CLOSE_HELD === '1') {
  // The first close is the person's: the app has the page save. The next is the app's own, which takes the window
  // away: held back until the runner says so.
  const close = BrowserWindow.prototype.close;
  let closes = 0;
  BrowserWindow.prototype.close = function held() {
    if (++closes === 1) return close.call(this);
    console.log('CLOSING');
    const go = () => { if (fs.existsSync(path.join(control, 'go'))) { if (!this.isDestroyed()) close.call(this); } else setTimeout(go, 50); };
    go();
  };
}
require('../../out/main.cjs');
// (The app's own script has run: it has asked for the data folder's mark.)
console.log('LOADED');

// The windows in the order they were made (a closed one keeps its place), each with what its page complained of.
const made = [];
app.on('browser-window-created', (_e, win) => {
  const problems = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') problems.push(`${e.level}: ${e.message}`); });
  made.push({ win, id: win.id, problems });
});

app.whenReady().then(async () => {
  // (A start that hands its drawing over ends here, with no window.)
  for (let i = 0; i < 1200 && !made.length; i++) await sleep(100);
  if (!made.length) { console.log('FAIL no window, and the start did not end'); app.exit(3); return; }
  const live = () => made.filter((m) => !m.win.isDestroyed()).length;
  /** The page of window `w` once its start is over (null: no such window, or it is closed). */
  const pageOf = async (w) => {
    for (let i = 0; i < 100 && !made[w]; i++) await sleep(100);
    const m = made[w];
    if (!m || m.win.isDestroyed()) return null;
    const js = (code) => m.win.webContents.executeJavaScript(code);
    for (let i = 0; i < 240 && !m.win.isDestroyed() && !(await js('!!window.__konaiDebug && window.__konaiDebug.started()').catch(() => false)); i++) await sleep(250);
    return m.win.isDestroyed() ? null : { ...m, wc: m.win.webContents, js };
  };
  const overall = () => ({ asked: stub.asked, restores: stub.restores, errors: stub.errors, windows: live(), made: made.length, knocks: stub.knocks });
  const state = async (w) => {
    const p = await pageOf(w);
    if (!p) return { gone: true, file: null, dirty: false, texts: '', list: null, fronts: 0, problems: [], ...overall() };
    return {
      ...(await p.js(`(() => { const s = window.__konaiDebug.state; return { file: s.filePath, dirty: s.dirty, title: document.title, name: (document.getElementById('doc-name-mark').hidden ? '' : '● ') + document.getElementById('doc-name-text').textContent, texts: s.elements.map((el) => el.labels?.center).filter(Boolean).sort().join(','), list: document.getElementById('works-window').hidden ? null : [...document.querySelectorAll('#works-window .wk-card')].map((c) => c.dataset.kind + ':' + c.querySelector('.wk-name').textContent + (c.dataset.open === 'yes' ? '(open)' : '')).join(' | '), toast: document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent, bar: document.getElementById('notice-bar').hidden ? '' : [document.getElementById('notice-words').textContent, ...[...document.querySelectorAll('#notice-bar button')].map((b) => '[' + (b.textContent.trim() || b.getAttribute('aria-label') || '') + ']')].join(' '), work: window.__konaiDebug.workId() }; })()`)),
      fronts: stub.fronts.get(p.id) ?? 0, problems: p.problems, ...overall(),
    };
  };
  await pageOf(0);
  console.log('READY');
  for (let n = 1; ; n++) {
    const file = path.join(control, `ask-${n}.json`);
    while (!fs.existsSync(file)) await sleep(50);
    // (Written beside and put in place by the runner: never read half.)
    const ask = JSON.parse(fs.readFileSync(file, 'utf8'));
    let answer = { ok: true };
    try {
      const w = Number(ask.w) || 0;
      /** The window the request names: what is asked of a window that is closed fails. */
      const page = async () => { const p = await pageOf(w); if (!p) throw new Error(`window ${w} is closed`); return p; };
      if (ask.cmd === 'state') answer = await state(w);
      else if (ask.cmd === 'diagrams') answer = { diagrams: await (await page()).js(`(() => { const d = window.__konaiDebug, s = d.state, c = document.getElementById('canvas'), g = c.getContext('2d'), k = s.view.zoom * (window.devicePixelRatio || 1); return s.elements.filter((e) => e.type === 'mermaid').map((e) => {
        const r = d.mermaids.get(e), words = r === 'loading' ? r : r.ok ? r.parts.filter((p) => p.type === 'text').map((p) => p.text).join(',') : r.reason;
        const px = g.getImageData((e.x + s.view.scrollX + 3) * k, (e.y + s.view.scrollY + 3) * k, Math.max(1, (e.width - 6) * k), Math.max(1, (e.height - 6) * k)).data; let dark = 0; for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 128 && px[i] + px[i + 1] + px[i + 2] < 200) dark++;
        return { words, dark }; }); })()`) };
      else if (ask.cmd === 'draw') await (await page()).js(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: 240, y: 520, width: 160, height: 80, labels: { center: ${JSON.stringify(ask.word)} } } }])`);
      else if (ask.cmd === 'answer') stub.answer = ask.n;
      else if (ask.cmd === 'answers') stub.answers = [...ask.list];
      else if (ask.cmd === 'menu') (await page()).wc.send('menu', ask.name);
      else if (ask.cmd === 'open') { stub.nextOpen = { canceled: false, filePaths: [ask.path] }; (await page()).wc.send('menu', 'open'); }
      else if (ask.cmd === 'save-as') { stub.nextSave = { canceled: false, filePath: ask.path }; (await page()).wc.send('menu', 'saveAs'); }
      else if (ask.cmd === 'select') await (await page()).js(`(() => { const d = window.__konaiDebug; d.select(d.state.elements.filter((el) => el.key === ${JSON.stringify(ask.key)}).map((el) => el.id)); })()`);
      else if (ask.cmd === 'new-window') require('electron').Menu.getApplicationMenu().items[0].submenu.items.find((i) => i.label === '新しいウィンドウ').click();
      else if (ask.cmd === 'works') (await page()).wc.send('menu', 'works');
      else if (ask.cmd === 'pick') await (await page()).js(`document.querySelectorAll('#works-window .wk-pick')[${Number(ask.n) || 0}].click()`);
      else if (ask.cmd === 'esc') { const { wc } = await page(); wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); }
      else if (ask.cmd === 'minimized') stub.minimized = true;
      else if (ask.cmd === 'close') { const { win } = await page(); setTimeout(() => win.close(), 100); }
      else if (ask.cmd === 'quit') setTimeout(() => app.quit(), 100);
      else if (ask.cmd === 'end') { const { win } = await page(); setTimeout(() => endBySystem(win, () => app.exit(0)), 100); }
      else if (ask.cmd === 'hold') stub.hold = true;
      else if (ask.cmd === 'release') { stub.hold = false; const answered = stub.release; stub.release = null; if (answered) answered(ask.n); else answer = { error: 'no question is on the screen' }; }
      else answer = { error: `unknown: ${ask.cmd}` };
    } catch (err) {
      answer = { error: String(err && err.message || err) };
    }
    fs.writeFileSync(path.join(control, `answer-${n}.json.tmp`), JSON.stringify(answer));
    fs.renameSync(path.join(control, `answer-${n}.json.tmp`), path.join(control, `answer-${n}.json`));
    if (ask.cmd === 'end') return;
  }
});
