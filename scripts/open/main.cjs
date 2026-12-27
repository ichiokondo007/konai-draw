// The open check (scripts/open-check.mjs): the real app, started as another app starts it — `konai-draw <drawing>`
// (docs/architecture.md §5.31). Run by Electron in place of the app's own main script, as the reopen check's.
// A start that hands its drawing to a konai-draw that runs is gone before it has a window: it says nothing.
// One that becomes the app says READY, and then does what the runner asks, one request a file
// (<control>/ask-<n>.json, answered in <control>/answer-<n>.json): standard input cannot be read by an app with
// windows on Windows.
//   state            what is open: its file, whether it is unsaved, its words; how often the person was asked
//                    about unsaved work, how often the window was brought to the front, what could not be opened
//   draw <word>      one more box in the drawing (a change that is not saved)
//   answer <n>       what the person answers from here on when asked about unsaved work: 0 save, 1 do not, 2 cancel
//   menu <name>      a command of the menu (new, save)
//   close            the window is closed, as a person closes it
const { app, BrowserWindow, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.KONAI_PROFILE, control = process.env.KONAI_OPEN_CONTROL;
if (!profile || !control) throw new Error('KONAI_PROFILE and KONAI_OPEN_CONTROL are required');
app.setPath('userData', profile);
const stub = { asked: 0, answer: 2, fronts: 0, errors: [] };
dialog.showMessageBox = async () => { stub.asked++; return { response: stub.answer }; };
dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
dialog.showSaveDialog = async () => ({ canceled: true });
dialog.showErrorBox = (title, text) => { stub.errors.push(`${title}: ${text}`); };
// "To the front" is what the app asks of its window: counted (a headless window has no front to be seen at).
const focus = BrowserWindow.prototype.focus;
BrowserWindow.prototype.focus = function counted() { stub.fronts++; return focus.call(this); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
require('../../out/main.cjs');

app.whenReady().then(async () => {
  // (A start that hands its drawing over ends here, with no window.)
  let win = null;
  for (let i = 0; i < 300 && !(win = BrowserWindow.getAllWindows()[0]); i++) await sleep(100);
  if (!win) { console.log('FAIL no window, and the start did not end'); app.exit(1); return; }
  const wc = win.webContents;
  const problems = [];
  wc.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') problems.push(`${e.level}: ${e.message}`); });
  const js = (code) => wc.executeJavaScript(code);
  for (let i = 0; i < 240 && !(await js('!!window.__konaiDebug && window.__konaiDebug.started()').catch(() => false)); i++) await sleep(250);
  const state = async () => ({
    ...(await js(`(() => { const s = window.__konaiDebug.state; return { file: s.filePath, dirty: s.dirty, title: document.title, texts: s.elements.map((el) => el.labels?.center).filter(Boolean).sort().join(','), toast: document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent }; })()`)),
    asked: stub.asked, fronts: stub.fronts, errors: stub.errors, problems, windows: BrowserWindow.getAllWindows().length,
  });
  console.log('READY');
  for (let n = 1; ; n++) {
    const file = path.join(control, `ask-${n}.json`);
    while (!fs.existsSync(file)) await sleep(50);
    // (Written beside and put in place by the runner: never read half.)
    const ask = JSON.parse(fs.readFileSync(file, 'utf8'));
    let answer = { ok: true };
    try {
      if (ask.cmd === 'state') answer = await state();
      else if (ask.cmd === 'draw') await js(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: 240, y: 520, width: 160, height: 80, labels: { center: ${JSON.stringify(ask.word)} } } }])`);
      else if (ask.cmd === 'answer') stub.answer = ask.n;
      else if (ask.cmd === 'menu') wc.send('menu', ask.name);
      else if (ask.cmd === 'close') setTimeout(() => win.close(), 100);
      else answer = { error: `unknown: ${ask.cmd}` };
    } catch (err) {
      answer = { error: String(err && err.message || err) };
    }
    fs.writeFileSync(path.join(control, `answer-${n}.json.tmp`), JSON.stringify(answer));
    fs.renameSync(path.join(control, `answer-${n}.json.tmp`), path.join(control, `answer-${n}.json`));
    if (ask.cmd === 'close') return;
  }
});
