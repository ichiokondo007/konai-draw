// The reopen check (scripts/reopen-check.mjs): one start of the real app per step, all over one profile. A step
// looks at what the start before left, does its part, and ends: its window closed as a person closes it (the
// page writes what it keeps by itself then) — or, where it leaves a file's drawing with changes that are not
// saved, ended as the system ends an app at a shutdown or a log-out (scripts/ending.cjs). A person who closes
// such a window is asked (save, do not save, stay), and no changes are left over; the system asks nobody, and
// the changes are kept. What "another program" does to the file while the app is closed is done by the runner,
// between the starts. Nothing comes back by itself: a file with changes that were not saved is in the list the
// start shows (下書きの一覧), and comes with its file when its card is chosen; a saved file is not offered — the
// step opens it as a person does.
//   save      a drawing is saved to a.konai
//   saved     nothing is offered (the file has it all): a new drawing. a.konai is opened; then it is changed and
//             not saved — and the system ends the app (as do the steps below that leave unsaved changes of a
//             file: outside, taken, both, resave): nobody is asked, the changes are kept
//   unsaved   its card is in the list; chosen, it comes as a.konai with the change, unsaved; saving writes a.konai
//             without asking where. Then a.konai is changed outside
//   outside   nothing was unsaved: nothing is offered. a.konai is opened: the file's new content. Then a.konai
//             is changed outside while the app is open (taken in), and the drawing is changed and not saved
//   taken     chosen from the list, it comes as a.konai with the change, unsaved. Then a.konai is changed outside again
//   both      unsaved changes and a file changed outside: chosen, the person's drawing comes with no file (so
//             that nothing is written over); it is saved as b.konai and changed again, and b.konai is taken away
//   gone      the file is no more: chosen, the drawing comes with no file, unsaved. Then a new drawing, not saved
//   untitled  a drawing that never had a file is in the list as a draft, and comes with none; a path not opened or
//             saved in this start is not noted as the autosave's file, whatever the page says
//   resave    saved as c.konai, then as d.konai: the autosave notes it at once (not a second later); then a
//             change, not saved
//   held      a start that is held up before it knows what there is to go on with (the preferences come 6 s
//             late): what is drawn and the closing of the window meanwhile write no autosave — what the start
//             before left is kept
//   broken    a start that fails on the way (the preferences cannot be had): the person is told that this
//             time's work is not kept by itself; nothing is autosaved — what the start before left is kept
//   stuck     (not on Windows) d.konai does not answer — it is a pipe nobody writes to, as a folder on a network
//             that is away: the start does not wait for it (the list does not look at files); chosen, the
//             person's drawing comes within seconds, with no file
//   late      (not on Windows) the same once more, but the file stops answering only after it was looked at: it
//             is really read, and given up after the time allowed. And when the window is closed the app ends
//             (the runner sees to that: a read left behind would keep it)
//   crash     saved to d.konai and the app is killed at once: nothing is written at closing, and its mark of
//             being the first konai-draw is left. (The runner then names a running program in the mark an older
//             konai-draw wrote: the killed app's process id, given to another program meanwhile)
//   crashed   nothing is offered (the drawing is saved) — the mark left behind is not another konai-draw. d.konai
//             is opened. A second konai-draw started meanwhile does not become an app: it is gone by itself,
//             with no window (there is one app over a data folder; the first keeps its drawing and its file)
//   killed    d.konai is opened and changed, and the app is killed: its mark is left for the two that follow
//   twin      (two started together by the runner, as "twins", over the mark left) one of the two becomes the
//             app: it says what it began with — the list, over a new drawing — and stays until the runner lets it
//             go (the file <work>/twins-go). The other is gone by itself, with no window and nothing said of a
//             drawing. Then d.konai is made into something that is no drawing
//   junk      chosen from the list, the drawing comes with no file; the path is not one the page may write
//   secondary (started by crashed) is gone by itself; were it to get a window after all, it says what it began with
const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const step = process.env.KONAI_STEP, profile = process.env.KONAI_PROFILE, work = process.env.KONAI_REOPEN_WORK;
if (!step || !profile || !work) throw new Error('KONAI_STEP, KONAI_PROFILE and KONAI_REOPEN_WORK are required');
app.setPath('userData', profile);
const stub = { nextSave: null, nextOpen: null, saveAsked: 0, asked: 0, answer: 2 };
// "Unsaved changes": answered with `answer` (2: cancelled), and counted.
dialog.showMessageBox = async () => { stub.asked++; return { response: stub.answer }; };
dialog.showOpenDialog = async () => stub.nextOpen ?? { canceled: true, filePaths: [] };
dialog.showSaveDialog = async () => { stub.saveAsked++; return stub.nextSave ?? { canceled: true }; };
dialog.showErrorBox = () => undefined;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// held: the start is held up before the drawing is back — the preferences, the first thing it asks for, come late.
const HELD_MS = 6000;
const handle = ipcMain.handle.bind(ipcMain);
if (step === 'held') ipcMain.handle = (channel, fn) => handle(channel, channel === 'load-prefs' ? async (...args) => { await sleep(HELD_MS); return fn(...args); } : fn);
// broken: the start fails on the way — the preferences, the first thing it asks for, cannot be had.
if (step === 'broken') ipcMain.handle = (channel, fn) => handle(channel, channel === 'load-prefs' ? async () => { throw new Error('no preferences (the reopen check)'); } : fn);
// twin: what came back is all that is asked of them (nothing is autosaved: the step after finds what the step before left).
if (step === 'twin') ipcMain.handle = (channel, fn) => handle(channel, channel === 'work-write' ? async () => false : fn);
// late: the pipe is taken for a plain file when it is looked at, so that it is read — in the program that reads
// the file for the app (stall.cjs, loaded into it), and in the app itself should it read the file there.
let reopenMs = null;
// unsaved: whether the app itself read the drawing's file while it asked for it (it is to be read by a program of
// its own, which can be stopped: main/reopen.ts).
const readHere = [];
if (step === 'unsaved') {
  let asking = false;
  const readFile = fs.promises.readFile;
  fs.promises.readFile = (file, ...rest) => { if (asking && typeof file === 'string' && path.basename(file) === 'a.konai') readHere.push(file); return readFile(file, ...rest); };
  ipcMain.handle = (channel, fn) => handle(channel, channel === 'work-read' ? async (...args) => { asking = true; try { return await fn(...args); } finally { asking = false; } } : fn);
}
if (step === 'late') {
  // (How long the app waited for the file is taken where it asks for it.)
  ipcMain.handle = (channel, fn) => handle(channel, channel === 'work-read' ? async (...args) => { const from = Date.now(); try { return await fn(...args); } finally { reopenMs = Date.now() - from; } } : fn);
  process.env.NODE_OPTIONS = `--require ${JSON.stringify(path.join(__dirname, 'stall.cjs'))}`;
  const stat = fs.promises.stat;
  fs.promises.stat = async (file, ...rest) => { const st = await stat(file, ...rest); return st.isFIFO() ? { isFile: () => true, size: 0 } : st; };
}
// What the app keeps of its drawing by itself (its work: src/main/works.ts), read from outside.
const kept = require('../noted.cjs');
const { endBySystem } = require('../ending.cjs');
// (works: everything the app keeps so, as the start before left it. marks: what says a konai-draw holds this profile, left there by one that was killed.)
const before = { works: kept.snapshot(profile), noted: kept.noted(profile), marks: fs.existsSync(profile) ? fs.readdirSync(profile).filter((name) => /^instance\./.test(name)) : [] };
/** Gone as an app that is killed: nothing is written, nothing is tidied (what was said is let out first). */
const die = async () => { await sleep(500); process.kill(process.pid, 'SIGKILL'); await sleep(5000); app.exit(1); };
require('../../out/main.cjs');

const failures = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures.push(name);
};
const A = path.join(work, 'a.konai'), B = path.join(work, 'b.konai'), C = path.join(work, 'c.konai'), D = path.join(work, 'd.konai');
/** The file the open drawing's work notes ({ file, dirty, revision }), or null: it notes none. */
const noted = () => kept.noted(profile);
/** Nothing of what the app keeps by itself was written, made or taken away since the start. */
const nothingWritten = () => kept.snapshot(profile) === before.works && before.noted !== null;
const texts = (file) => JSON.parse(fs.readFileSync(file, 'utf8')).elements.map((el) => el.labels?.center).filter(Boolean).sort().join(',');
/** secondary: how far the start got, for the step that started it to say when nothing comes back. */
const mark = (what) => { if (step === 'secondary' || step === 'twin') console.log(`SECOND:${what}`); };
app.whenReady().then(async () => {
  mark('ready');
  await sleep(1500);
  // (A second konai-draw beside one that runs gets no window: it is gone by itself, here or before. Waited for
  // as long as that takes — it may wait for the other to open its door.)
  if (step === 'secondary' || step === 'twin') for (let i = 0; i < 900 && !BrowserWindow.getAllWindows()[0]; i++) await sleep(100);
  const win = BrowserWindow.getAllWindows()[0];
  mark(`windows ${BrowserWindow.getAllWindows().length}`);
  const wc = win.webContents;
  wc.on('did-finish-load', () => mark('loaded'));
  wc.on('did-fail-load', (_e, code, desc) => mark(`load failed ${code} ${desc}`));
  wc.on('render-process-gone', (_e, d) => mark(`renderer gone ${d.reason}`));
  const problems = [];
  wc.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') problems.push(`${e.level}: ${e.message}`); });
  const js = (code) => wc.executeJavaScript(code);
  for (let i = 0; i < 120 && !(await js('!!window.__konaiDebug').catch(() => false)); i++) await sleep(250);
  mark(`page ${await js('!!window.__konaiDebug').catch((e) => String(e))} title ${await js('document.title').catch((e) => String(e))}`);
  const until = async (code, ms = 10000) => { const end = Date.now() + ms; for (;;) { if (await js(code).catch(() => false)) return true; if (Date.now() > end) return false; await sleep(80); } };
  // The start is over when the title is set as the drawing is (the last thing it does but for the focus): a
  // slow machine (the CI's) is waited for, not slept through. (held: the start is not over while the step runs.)
  const started = Date.now();
  if (step !== 'held') await until(`document.title.endsWith(' — konai-draw') && document.title.startsWith('● ') === window.__konaiDebug.state.dirty`, 30000);
  const startMs = Date.now() - started;
  // (held: the start is not over; broken: it failed. Neither shows a list.)
  if (step !== 'held' && step !== 'broken') await until(require('../startList.cjs'), 30000);
  await sleep(500);
  /** The autosave's timers (1 s, 3 s) kept from running: what is written then is written by a save or a closing alone. */
  const noTimer = () => js(`(() => { const st = window.setTimeout; window.__st = st; window.setTimeout = (f, ms, ...a) => (ms === 1000 || ms === 3000 ? 0 : st(f, ms, ...a)); })()`);
  const now = () => js(`(() => { const s = window.__konaiDebug.state; return { file: s.filePath, dirty: s.dirty, title: document.title, draft: window.__konaiDebug.workName(), list: document.getElementById('works-window').hidden ? null : [...document.querySelectorAll('#works-window .wk-card')].map((c) => c.dataset.kind + ':' + c.querySelector('.wk-name').textContent).join(' | '), name: (document.getElementById('doc-name-mark').hidden ? '' : '● ') + document.getElementById('doc-name-text').textContent, texts: s.elements.map((el) => el.labels?.center).filter(Boolean).sort().join(','), toast: document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent, bar: document.getElementById('notice-bar').hidden ? '' : document.getElementById('notice-words').textContent, barButtons: document.getElementById('notice-bar').hidden ? '' : [...document.querySelectorAll('#notice-bar button')].map((b) => b.textContent).join('/') }; })()`);
  const draw = async (word, x) => { await js(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: ${x}, y: 300, width: 160, height: 80, labels: { center: ${JSON.stringify(word)} } } }])`); await sleep(150); };
  /** A menu command, waited for until it has run to its end. */
  const menu = async (name) => { const done = await js('window.__konaiDebug.menuDone()'); wc.send('menu', name); await until(`window.__konaiDebug.menuDone() > ${done}`, 20000); await sleep(150); };
  /** 保存 from the menu, waited for until the drawing is saved (or 15 s are over). */
  const save = async () => { wc.send('menu', 'save'); await until(`window.__konaiDebug.state.dirty === false && document.title.startsWith('● ') === false`, 15000); await sleep(200); };
  /** 開く from the menu, the person choosing `file`. */
  const open = async (file) => { stub.nextOpen = { canceled: false, filePaths: [file] }; wc.send('menu', 'open'); await until(`window.__konaiDebug.state.filePath === ${JSON.stringify(file)}`, 15000); stub.nextOpen = null; await sleep(500); };
  // What the start begins with: a new drawing — and over it, when there is anything to go on with, the list.
  const s0 = await now(), said0 = JSON.stringify(s0);
  // The name at the top left of the page is the drawing's: its file's name, or the name it has as a draft (無題
  // when it has none), ● when unsaved — what the window's title says.
  const named = (t) => t.name === `${t.dirty ? '● ' : ''}${t.file ? path.basename(t.file) : t.draft || '無題'}` && `${t.name} — konai-draw` === t.title;
  // (held, broken: the start is not over — there is nothing to be named.)
  if (step !== 'held' && step !== 'broken') check('the top left names the drawing the start begins with (a new one: its name as a draft)', named(s0) && s0.file === null && s0.texts === '', said0);
  /** The list this start shows is to be `expected`; its first card is chosen, and what is in the window then is given. */
  const chosen = async (expected) => {
    check(`the list the start shows: ${expected}`, s0.list === expected, String(s0.list));
    if (s0.list) {
      const id = await js(`document.querySelector('#works-window .wk-card').dataset.work`);
      await js(`document.querySelector('#works-window .wk-pick').click()`);
      check('its card is chosen: the drawing comes into the window', await until(`document.getElementById('works-window').hidden && window.__konaiDebug.workId() === ${JSON.stringify(id)}`, 30000));
      await sleep(500);
    }
    const t = await now();
    check('the top left names the drawing as it came (the file\'s name or the draft\'s, ● when unsaved)', named(t), JSON.stringify(t));
    return t;
  };
  /** Nothing is offered: a new drawing, and no list. */
  const nothingOffered = (what) => check(`${what}: nothing is offered — the start is a new drawing, with no list`, s0.list === null && s0.file === null && s0.dirty === false && s0.texts === '' && s0.toast === '', said0);
  let s = s0, said = said0;
  /** How the step ends: 'person' — its window is closed; 'system' — the system ends the app (a file's unsaved changes are left: nobody is asked). */
  let ending = 'person';

  if (step === 'save') {
    check('a first start has an empty drawing with no file', s.file === null && s.dirty === false && s.texts === '', said);
    await draw('one', 240);
    stub.nextSave = { canceled: false, filePath: A };
    await save();
    const t = await now();
    check('the drawing is saved to a.konai', t.file === A && t.dirty === false && fs.existsSync(A) && texts(A) === 'one', JSON.stringify(t));
    // Not only at closing: an app that is killed must find its saved drawing saved too.
    for (let i = 0; i < 60 && noted()?.dirty !== false; i++) await sleep(100);
    check('the autosave notes the file and that the drawing is saved there, soon after saving', noted()?.file === A && noted()?.dirty === false, JSON.stringify(noted()));
  } else if (step === 'saved') {
    nothingOffered('a saved drawing');
    await open(A);
    s = await now();
    check('opened, it is a.konai, as saved', s.file === A && s.dirty === false && s.texts === 'one' && s.title === 'a.konai — konai-draw', JSON.stringify(s));
    await menu('open');
    check('opening another drawing then does not ask about unsaved changes', stub.asked === 0, String(stub.asked));
    // The file, made into something that is no drawing for a moment, is opened again: it is refused, and is not
    // what the drawing is in step with — put back as it was, it comes back as it is here (the next step).
    const good = fs.readFileSync(A, 'utf8');
    fs.writeFileSync(A, 'no drawing');
    stub.nextOpen = { canceled: false, filePaths: [A] };
    await menu('open');
    stub.nextOpen = null;
    const refused = await now();
    check('a file that is no drawing is not opened; the drawing stays', refused.file === A && refused.texts === 'one' && refused.toast.includes('開けませんでした'), JSON.stringify(refused));
    fs.writeFileSync(A, good);
    await sleep(1500);
    await draw('two', 440);
    check('a change after that is unsaved', (await now()).dirty === true);
    ending = 'system';
  } else if (step === 'unsaved') {
    s = await chosen('file:a.konai'); said = JSON.stringify(s);
    check('the file was read outside the app (by a program that can be stopped), not in it', readHere.length === 0, readHere.join(' '));
    check('unsaved changes come with the file, as unsaved', s.file === A && s.dirty === true && s.texts === 'one,two' && s.title === '● a.konai — konai-draw' && texts(A) === 'one', said);
    check('… and a bar that stays says so, with a way back to what is saved', s.bar === '前回、保存されなかった変更を戻しました' && s.barButtons === '保存済みの中身に戻す/閉じる' && s.toast === '', said);
    await save();
    const t = await now();
    check('saving writes the file without asking where', stub.saveAsked === 0 && t.dirty === false && texts(A) === 'one,two', JSON.stringify([stub.saveAsked, t]));
    check('… and the bar is gone: the drawing is saved', t.bar === '', JSON.stringify(t));
  } else if (step === 'outside') {
    nothingOffered('a file changed outside while the app was closed, nothing unsaved');
    await open(A);
    s = await now(); said = JSON.stringify(s);
    check('opened, it is the file\'s new content, as saved', s.file === A && s.dirty === false && s.texts === 'one,three,two', said);
    // The file holds no view of its own (it was saved at 100 % from the origin) and now has a box at the top, where
    // the toolbar is: it is shown as a file opened is — all of it in sight — and that is no change to be saved.
    const seen = await js(`(() => { const d = window.__konaiDebug, v = d.state.view; const ys = d.state.elements.map((el) => [(el.y + v.scrollY) * v.zoom, (el.y + el.height + v.scrollY) * v.zoom]); const xs = d.state.elements.map((el) => [(el.x + v.scrollX) * v.zoom, (el.x + el.width + v.scrollX) * v.zoom]);
      return { top: Math.round(Math.min(...ys.map((y) => y[0]))), bottom: Math.round(Math.max(...ys.map((y) => y[1]))), left: Math.round(Math.min(...xs.map((x) => x[0]))), right: Math.round(Math.max(...xs.map((x) => x[1]))), bar: Math.round(document.getElementById('topbar').getBoundingClientRect().bottom), width: window.innerWidth, height: window.innerHeight, zoom: v.zoom, under: d.state.elements.some((el) => el.id === 'outside-under') }; })()`);
    check('… and, the file having no view of its own, all of it is in sight: under no toolbar, in the window, not made bigger', seen.under && seen.top >= seen.bar && seen.bottom <= seen.height && seen.left >= 0 && seen.right <= seen.width && seen.zoom <= 1, JSON.stringify(seen));
    check('… which marks nothing unsaved', s.dirty === false && s.title === 'a.konai — konai-draw' && (await now()).dirty === false, JSON.stringify(await now()));
    // The file is followed again: a change to it now comes into the drawing.
    const d = JSON.parse(fs.readFileSync(A, 'utf8'));
    d.elements.push({ ...d.elements.find((el) => el.labels?.center === 'one'), id: 'outside-four', y: 500, labels: { center: 'four' } });
    fs.writeFileSync(A, JSON.stringify(d));
    check('the file is followed again after the start', await until(`window.__konaiDebug.state.elements.some((el) => el.labels?.center === 'four')`, 8000));
    await js(`window.__konaiDebug.state.live.autosave = false`);
    await draw('five', 240);
    check('a change after that is unsaved', (await now()).dirty === true && texts(A) === 'four,one,three,two');
    ending = 'system';
  } else if (step === 'taken') {
    s = await chosen('file:a.konai'); said = JSON.stringify(s);
    check('a change taken in from the file while the app was open is no change from outside: the file and the unsaved change come', s.file === A && s.dirty === true && s.texts === 'five,four,one,three,two' && s.toast === '' && s.bar === '前回、保存されなかった変更を戻しました' && texts(A) === 'four,one,three,two', said);
    ending = 'system';
  } else if (step === 'both') {
    s = await chosen('file:a.konai'); said = JSON.stringify(s);
    check('unsaved changes and a file changed outside: the person\'s drawing comes with no file, unsaved, named after the file it was', s.file === null && s.dirty === true && s.texts === 'five,four,one,three,two' && s.title === '● a（保存されなかった変更） — konai-draw', said);
    check('that is said, with the file\'s name — in a bar that stays, with nothing to go back to', s.bar.includes('a.konai') && s.bar.includes('下書きとして開きました') && s.barButtons === '閉じる' && s.toast === '', JSON.stringify([s.bar, s.barButtons, s.toast]));
    check('the file is as the other program left it', texts(A) === 'four,one,six,three,two', texts(A));
    stub.nextSave = { canceled: false, filePath: B };
    await save();
    const t = await now();
    check('saving asks where, and writes there', stub.saveAsked === 1 && t.file === B && t.dirty === false && texts(B) === 'five,four,one,three,two' && texts(A) === 'four,one,six,three,two', JSON.stringify([stub.saveAsked, t]));
    // (Changed once more and not saved: the step after finds b.konai's changes — and b.konai gone.)
    await draw('seven', 840);
    check('a change after that is unsaved', (await now()).dirty === true && texts(B) === 'five,four,one,three,two');
    ending = 'system';
  } else if (step === 'gone') {
    s = await chosen('file:b.konai'); said = JSON.stringify(s);
    check('a file that is gone: the drawing comes with no file, unsaved, and that is said', s.file === null && s.dirty === true && s.texts === 'five,four,one,seven,three,two' && s.bar.includes('b.konai') && s.bar.includes('見つからない'), said);
    stub.nextSave = { canceled: false, filePath: B };
    await save();
    check('it can be saved again', (await now()).file === B && texts(B) === 'five,four,one,seven,three,two');
    await menu('new');
    await until(`window.__konaiDebug.state.elements.length === 0`, 10000);
    await draw('alone', 240);
    const t = await now();
    check('a new drawing has no file', t.file === null && t.dirty === true && t.texts === 'alone', JSON.stringify(t));
  } else if (step === 'untitled') {
    s = await chosen('draft:無題 1'); said = JSON.stringify(s);
    check('a drawing that had no file comes with none, unsaved, by its name', s.file === null && s.dirty === true && s.texts === 'alone' && s.title === '● 無題 1 — konai-draw' && s.toast === '', said);
    check('the file saved before it is untouched', texts(B) === 'five,four,one,seven,three,two');
    // A path the user neither opened nor saved in this start is not noted, whatever the page says of it.
    const wrote = await js(`window.konai.workWrite(window.__konaiDebug.workId(), window.__konaiDebug.sceneText(), { file: ${JSON.stringify(B)}, dirty: false, seen: null, touched: true, changed: true })`);
    check('the autosave notes no file the user did not open or save in this start', wrote === true && noted() === null && kept.latest(profile) !== null, JSON.stringify([wrote, noted()]));
  } else if (step === 'resave') {
    s = await chosen('draft:無題 1');
    await noTimer();
    stub.nextSave = { canceled: false, filePath: C };
    await save();
    for (let i = 0; i < 100 && noted()?.file !== C; i++) await sleep(100);
    check('saving notes the file with the autosave at once (the autosave\'s timer is off)', noted()?.file === C && noted()?.dirty === false, JSON.stringify(noted()));
    stub.nextSave = { canceled: false, filePath: D };
    wc.send('menu', 'saveAs');
    for (let i = 0; i < 100 && noted()?.file !== D; i++) await sleep(100);
    const t = await now();
    check('saved under another name: the new file is noted at once', noted()?.file === D && noted()?.dirty === false && t.file === D && texts(D) === 'alone', JSON.stringify([noted(), t]));
    await js(`(() => { window.setTimeout = window.__st; })()`);
    await draw('more', 440);
    check('a change after that is unsaved', (await now()).dirty === true && texts(D) === 'alone');
    ending = 'system';
  } else if (step === 'held') {
    // The start waits for its preferences: what is drawn meanwhile, and the closing of the window, write nothing.
    await draw('early', 640);
    await sleep(1600);
    check('the start is still held up: it does not know yet what there is to go on with', Date.now() - started < HELD_MS - 1500 && (await now()).texts === 'early', String(Date.now() - started));
    check('nothing is autosaved before the start knows what there is', nothingWritten());
  } else if (step === 'broken') {
    // The start failed before the drawing of the start before was back: the person is told, and goes on drawing.
    check('a start that fails on the way: the person is told that this time\'s work is not kept by itself', s.toast.includes('自動では保存されません') && s.toast.includes('保存'), said);
    await draw('lost', 640);
    await sleep(5000);
    const t = await now();
    check('what is told stays (it does not go by itself), and the app can be drawn in', t.toast.includes('自動では保存されません') && t.texts === 'lost' && t.title === '● 無題 — konai-draw', JSON.stringify(t));
    check('nothing is autosaved: what the start before left is kept', nothingWritten());
  } else if (step === 'stuck' || step === 'late') {
    check('a file that does not answer: the start does not wait for it', startMs < 10000, `${startMs} ms`);
    const from = Date.now();
    s = await chosen('file:d.konai'); said = JSON.stringify(s);
    check('chosen, the drawing comes within seconds', Date.now() - from < 12000, `${Date.now() - from} ms`);
    // late: the file was read, and given up only after the time allowed (2.5 s).
    if (step === 'late') check('the file was waited for as long as is allowed (2.5 s), not turned away at once and not for ever', reopenMs >= 2400 && reopenMs < 6000, `${reopenMs} ms`);
    check('the person\'s drawing comes with no file, unsaved, and that is said', s.file === null && s.dirty === true && s.texts === 'alone,more' && s.title === '● d（保存されなかった変更） — konai-draw' && s.bar.includes('d.konai') && s.bar.includes('読めない'), said);
  } else if (step === 'crash') {
    // Whatever there is (d.konai's changes on Windows, where the steps before are left out; the draft that came of them elsewhere): saved to d.konai.
    s = await chosen(process.platform === 'win32' ? 'file:d.konai' : 'draft:d（保存されなかった変更）');
    await noTimer();
    stub.nextSave = { canceled: false, filePath: D };
    await save();
    for (let i = 0; i < 100 && !(noted()?.file === D && noted()?.dirty === false); i++) await sleep(100);
    check('saved to d.konai, and noted', noted()?.file === D && noted()?.dirty === false && texts(D) === 'alone,more', JSON.stringify(noted()));
    console.log(`END ${failures.length} failed`);
    // Gone at once, as an app that is killed: nothing is written at closing, and its mark is left.
    return die();
  } else if (step === 'crashed') {
    // (Windows: the mark is gone with the app that held it; only the older konai-draw's file is there, written by the runner.)
    check('the mark of the app that was killed is still there', before.marks.length > 0, before.marks.join(' '));
    nothingOffered('after a save and a crash (the drawing is saved)');
    await open(D);
    s = await now(); said = JSON.stringify(s);
    check('opened, d.konai is as it was saved', s.file === D && s.dirty === false && s.texts === 'alone,more' && s.toast === '', said);
    // A second konai-draw over the same data, while this one runs.
    const second = await new Promise((done) => {
      const child = spawn(process.execPath, ['--ozone-platform=headless', '--ozone-override-screen-size=1920,1200', __filename], { env: { ...process.env, KONAI_STEP: 'secondary' } });
      let out = '', err = '';
      child.stdout.on('data', (d) => { out += d; });
      child.stderr.on('data', (d) => { err += d; });
      const timer = setTimeout(() => child.kill(), 60000);
      // When it says nothing of what came back: how far it got, and what it complained of.
      child.on('exit', (code, signal) => { clearTimeout(timer); done({ code, window: out.includes('SECOND:windows 1') || out.includes('SECOND {'), said: `${out.split('\n').filter((l) => l.startsWith('SECOND')).join(' / ')} — exit ${code ?? signal}; ${err.trim().split('\n').slice(-4).join(' | ').slice(-600)}` }); });
    });
    check('a second konai-draw started meanwhile does not become an app: it is gone by itself with status 0, and never had a window', second.code === 0 && !second.window, second.said);
    // What the second start asked for (no drawing): one more window in the app that runs. It is closed here, unasked.
    const asked0 = stub.asked;
    const others = () => BrowserWindow.getAllWindows().filter((w) => w !== win);
    for (let i = 0; i < 100 && others().length !== 1; i++) await sleep(100);
    check('the second start gave the running app one more window', others().length === 1, String(others().length));
    for (const w of others()) w.close();
    for (let i = 0; i < 100 && others().length; i++) await sleep(100);
    check('that window closes, and nobody is asked', others().length === 0 && stub.asked === asked0, String(stub.asked - asked0));
    const after = await now();
    check('the first still has its drawing and its file, as they were', after.file === D && after.dirty === false && after.texts === 'alone,more', JSON.stringify(after));
  } else if (step === 'killed') {
    nothingOffered('once more');
    await open(D);
    await draw('last', 640);
    for (let i = 0; i < 100 && !(noted()?.file === D && noted()?.dirty === true); i++) await sleep(100);
    check('d.konai is opened and changed; the change is kept by the app, not saved', noted()?.file === D && noted()?.dirty === true && texts(D) === 'alone,more', JSON.stringify(noted()));
    console.log(`END ${failures.length} failed`);
    return die();
  } else if (step === 'secondary' || step === 'twin') {
    console.log(`SECOND ${said0}`);
    // twin: it stays the app until the runner lets it go — the other twin is gone by then (or is an app too, which fails the step).
    if (step === 'twin') for (let i = 0; i < 1200 && !fs.existsSync(path.join(work, 'twins-go')); i++) await sleep(100);
    app.exit(0);
    return;
  } else if (step === 'junk') {
    s = await chosen('file:d.konai'); said = JSON.stringify(s);
    check('a file that is no drawing any more: the drawing comes with no file, unsaved, and that is said', s.file === null && s.dirty === true && s.texts === 'alone,last,more' && s.bar.includes('d.konai') && s.bar.includes('図として読めない'), said);
    check('its path is not one the page may write or follow', await js(`window.konai.liveWatch(${JSON.stringify(D)}, 'x')`) === false && fs.readFileSync(D, 'utf8') === 'no drawing');
  } else check(`a step named ${step}`, false);

  // (broken: the failed start is written to the console, and nothing else.)
  const unexpected = step === 'broken' ? problems.filter((p) => !p.includes('the start failed')) : problems;
  check('the page reported no errors or warnings', unexpected.length === 0, unexpected.join(' | '));
  if (unexpected.length) console.log(`PROBLEMS ${unexpected.join(' | ')}`);
  // The end. A person closing the window: nothing is unsaved in a file here, so nobody is asked — the page writes
  // what it keeps by itself, then the window goes and the app quits. (held, broken: what was drawn is kept nowhere —
  // asked about, and given up.) The system ending the app: nobody is asked
  // though a file's drawing has unsaved changes; the page writes, the app is gone, the changes are kept.
  const asked = stub.asked, unkept = step === 'held' || step === 'broken';
  if (unkept) stub.answer = 1;
  const atEnd = () => {
    // held: the closing wrote nothing either.
    if ((step === 'held' || step === 'broken') && !nothingWritten()) { console.log('FAIL closing the window before the start is over writes no autosave'); failures.push('held'); }
    else if (step === 'held' || step === 'broken') console.log('ok   closing the window before the start is over writes no autosave');
    if (ending === 'system') check('the system ends the app with unsaved changes of a file: nobody is asked, and the changes are kept by the app (not written to the file)', stub.asked === asked && noted()?.dirty === true, JSON.stringify([stub.asked - asked, noted()]));
    else if (unkept) check('closing the window asked about the drawing that is kept nowhere, once', stub.asked === asked + 1, String(stub.asked - asked));
    else check('closing the window asked nothing (nothing of a file was unsaved)', stub.asked === asked, String(stub.asked - asked));
    console.log(`END ${failures.length} failed`);
    app.exit(failures.length ? 1 : 0);
  };
  app.on('will-quit', (e) => { e.preventDefault(); atEnd(); });
  if (ending === 'system') endBySystem(win, atEnd);
  else win.close();
  await sleep(12000);
  console.log('FAIL the window did not close');
  app.exit(1);
}).catch((err) => {
  console.log(`FAIL the reopen check crashed — ${err && err.stack ? err.stack.split('\n').slice(0, 3).join(' ') : err}`);
  app.exit(1);
});
