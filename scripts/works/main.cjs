// The works check (scripts/works-check.mjs): one start of the real app per step. A step looks at what came back
// from what the runner put in its data folder (the autosave of an older konai-draw, a work as a start before left
// it), does its part, and ends: its window is closed as a person closes it, or the app is ended as the system
// ends it at a shutdown or a log-out (scripts/ending.cjs: where a step leaves a file's unsaved changes behind —
// a person closing that window is asked, the system asks nobody) — or it is killed. What lies in the data folder
// before and after is looked at by the runner.
//   old-blocked           the old autosave cannot be taken in (nothing can be written where the works go): the
//                         start has failed, the person is told, and the old autosave is left for the next start
// Nothing comes back by itself at a start: what there is to go on with is in the list the start shows (下書きの
// 一覧), and comes into the window when its card is chosen — that is how each step below gets "its" drawing.
//   old-untitled          the old autosave (a drawing with no file, with a picture) is in the list; chosen, it
//                         comes as it was: no file, unsaved, its picture with it
//   old-again             started again: the same drawing, and not a second one of it; then it is drawn in
//   old-back              an older konai-draw was used meanwhile and drew: what it drew is in the list beside the
//                         draft of the newer one, and each of the two can be chosen
//   old-saved             the old autosave of a saved file with nothing unsaved: nothing is offered — a new drawing
//                         (the file has it all)
//   old-unsaved           … of a file with unsaved changes: its card is in the list; chosen, it comes with its file,
//                         unsaved; saving writes the file unasked
//   old-changed           … of a saved file that changed meanwhile: nothing is offered, the file is as it is
//   old-changed-unsaved   … with unsaved changes too: chosen, the person's drawing comes with no file, and that is said
//   old-gone              … of a file that is gone: chosen, the drawing comes with no file, and that is said
//   old-emptied           … of a file whose drawing was emptied and not saved: chosen, it comes with its file, empty, unsaved
//   mismatch              a work whose meta speaks of another drawing (the app died between the two writes): chosen,
//                         the drawing comes with no file — the file is not believed, and not written
//   work-gone             the work of a file with unsaved changes, and the file is gone: chosen, the drawing comes
//                         with no file — and is kept as somebody's drawing from then on
//   work-gone-after       another drawing is the newest: both are in the list (the one before is not tidied away)
//   draw-kill             something is drawn; once it is kept (the autosave's second is over) the app is killed
//   after-kill            it is in the list, and comes when chosen. The page cannot write, read or take away a work
//                         by a name that is no id, nor one it does not hold
//   replace               a new drawing in place of a draft: nothing is asked, the draft stays in the list
//   pictures              a drawing with a picture is opened, then another drawing with the same picture
//   pictures-back         the second is in the list (changes not saved), and comes with its picture
//   switching             another drawing is opened while the pictures of the one before are still being written:
//                         nothing of the one is kept as the other's, and the new drawing has all its pictures
//   two-drafts            a first start shows no list; two drafts are drawn one after the other, nothing asked
//   choose                the list at the start, Esc, the list from the menu, a draft chosen, 捨てる (cancelled, then
//                         done), the open drawing's card, the name of the next draft
//   drop-all              both drafts are taken away from the list at the start
//   keys                  the list is shown over a drawing: keys (Delete, Ctrl+Z, Ctrl+A, a tool's letter, cut, paste) and
//                         the menu's commands that change or save do nothing to the drawing behind; Tab stays in the list
//   nothing               with nothing to choose from, the start shows no list
//   unsaved-kill          a file's unsaved changes, "do not save", and the app is killed before anything of the next
//                         drawing is kept
//   unsaved-kill-after    nothing of the changes given up is offered
//   switch-kill           a draft, 新規, and the app is killed before anything of the new drawing is kept
//   switch-kill-after     the draft is in the list, whole
//   early                 something is drawn while the start is held up: it is the drawing the window begins with, and is kept
//   early-after           … and once more, with a draft to go on with: the list is shown over it, and Esc leaves it
//   template              a new drawing that is the settings' template and nothing more is not kept; drawn in, it is.
//                         The drawing that was in a picture is kept as it comes
//   many                  a hundred drafts, one that cannot be read, one full of pictures, a file that does not answer
// Closing, and a file's changes that were not saved (docs/architecture.md §5.10.2):
//   close-ask             a file's drawing with unsaved changes, and the window is closed: asked (save, do not save,
//                         stay). While the question is there: a second × does nothing, no key, paste or command of the
//                         menu reaches the drawing, and the changes are kept by the app already. Cancelled: the window
//                         stays. "Save" that cannot be written: it stays, nothing lost. "Save": written, and closed
//   close-discard         … "do not save": the changes are taken away only after that answer, the window closes,
//                         the file is as it was
//   close-after           nothing of it is offered; the file is as saved. Then a drawing linked to its file
//                         (つながっています) is changed and closed at once: saved by itself once more, and not asked about
//   system-end            a file's drawing is changed; the window is closed, the question is on the screen — and the
//                         system ends the app: nobody is asked further, the app is gone, the changes are kept
//   cut                   a file's drawing is changed, and the system ends the app while the last write is between
//                         the drawing and its meta (the meta is never put in its place)
//   cut-after             … the file is in the list all the same, and is opened with those changes
//   slow                  a draft's window is closed while its meta is put in its place late (longer than the
//                         page is waited for): the window waits for that write, and the work is whole
//   restored              the file is opened (from the menu): with its changes, and a bar that stays says so. With the
//                         focus on the bar's button no key is the drawing's; Esc closes the bar. 保存済みの中身に戻す
//                         from the menu: asked first (cancelled: nothing changes); a file that is gone is not gone
//                         back to (the changes stay); then done: the file's content, the changes gone, the file untouched
//   bar                   the bar goes when something is drawn; and with its 閉じる
//   aside                 a file with changes that were not saved changed outside meanwhile: opened, it is the file
//                         as it is now — not written —, the changes are a draft from then on, and a bar says so;
//                         its button opens that draft
//   aside-after           … which is in the list of the next start
//   twins                 two works hold changes of one file: the file is opened with the newer ones, the older are
//                         a draft from then on; going back to what is saved leaves nothing of that file's behind
//   twins-card            … and the same when the newer one's card is chosen in the list
//   save-as               名前を付けて保存 under another name: the file before has no changes kept for it, and is
//                         opened as it was saved
//   close-saving          a file's drawing is being saved (a slow disk) and the window is closed: the save is waited
//                         for — as long as a closing window waits, then the person is asked —, and a drawing that
//                         is saved by then closes unasked
//                         (a second ×, 終了: not closed before the question; a save that fails, something drawn
//                         meanwhile: asked)
//   system-end-saving     … and the system ends the app while that save is waited for: nobody is asked, the changes are kept
//   system-end-late       … the write of the changes is not done in time: asked, and the window waits for the answer ("save")
//   system-end-fails      … that write fails: asked ("cancel": the app stays, and asks again as ever)
//   drop-pictures         "do not save" while the pictures of the work are being written, and 終了 is cancelled in
//                         another window: the work that is made anew has all the pictures
//   drop-twice            "do not save" while the work is being written, and × once more: nothing given up is kept
//   name-late             × while a new drawing's first save waits for its name: the window stays, its dialog comes
//   save-drawn            drawn on while a save is held up, and the app is killed right after the file is written
//   save-drawn-after      … what was drawn since is not taken for saved: it is in the list, whole
//   save-kill             a file's changes are saved, and the app is killed before the work says so
//   save-kill-after       … nothing unsaved is offered at the next start; the file is opened as it was saved
//   save-cut              … killed before the file is written (the work has noted the save already)
//   save-cut-after        … the changes are in the list, unsaved, and come whole with their file
//   thumbs                a draft that is left has its small picture beside it (thumb.png), and its card shows it; a
//                         picture that cannot be written, or never gets written, keeps nothing from being left or closed
//   thumbs-after          … and a draft whose window is closed has its picture too
//   rename                a draft is given a name on its card (Esc, an empty name: it keeps its own); named in
//                         another window's list, the window that has it open says so; the name at the top left,
//                         pressed, opens the list
//   draft-nameless        × on a new drawing whose work gets no name: asked; "do not save" closes, the disk still silent
//   draft-fails           × on a draft that cannot be written: asked; "save" writes the file, and closes
//   end-late              the system ends the app, no × pressed, and the write is not done: asked; "do not save" closes
//   end-fails             … and the write fails: asked; cancelled, drawn on, ended again: asked again; written: not asked
//   end-picture           … and only the picture cannot be written: asked
//   end-two               … two windows, one can be written: asked about the other alone
//   flush-fails           drawn on after the page said it may close, and the last write fails: asked
//   save-hangs            asked, "save", and the file never gets written: × asks anew, "do not save" closes
//   prefs-late            the preferences asked to be saved as the window closes are written before the app is gone
//   draw-on               drawn on and on, never a pause: kept all the same, again and again
//   md-…                  a text being written in the Mermaid editor (scripts/works/mermaidDraft.cjs)
//   connect…              設定 → AI とつなぐ in an AppImage: its lasting entry (scripts/works/connect.cjs)
//   recent, recent-after  最近使ったファイル (scripts/works/recent.cjs)
//   other-case            (Windows) the file named in letters of another case: it is the same file, opened with its changes
const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const step = process.env.KONAI_STEP, profile = process.env.KONAI_PROFILE, work = process.env.KONAI_WORKS_WORK;
if (!step || !profile || !work) throw new Error('KONAI_STEP, KONAI_PROFILE and KONAI_WORKS_WORK are required');
app.setPath('userData', profile);
// "Unsaved changes": answered with `answer` (2: cancelled), and counted. 捨てる in the list of drafts: answered
// with `drop` (0: 捨てる, 1: キャンセル). What each window said is kept (`boxes`).
// 保存済みの中身に戻す: answered with `revert` (0: 戻す, 1: キャンセル). `hold`: a question stays on the screen
// until this is over (a person who has not answered yet); `open`: how many are on the screen. What a window that
// only tells said is kept too (`errors`).
const stub = { nextSave: null, nextOpen: null, saveAsked: 0, asked: 0, answer: 2, drop: 1, revert: 1, boxes: [], errors: [], hold: null, open: 0 };
dialog.showMessageBox = async (...args) => {
  const box = args.at(-1) ?? {};
  stub.boxes.push({ message: box.message ?? '', detail: box.detail ?? '', buttons: (box.buttons ?? []).join('/'), at: Date.now(), after: gate.pending > 0 ? null : gate.answeredAt });
  stub.open++;
  try {
    if (stub.hold) await stub.hold;
  } finally {
    stub.open--;
  }
  if ((box.buttons ?? [])[0] === '捨てる') return { response: stub.drop };
  if ((box.buttons ?? [])[0] === '戻す') return { response: stub.revert };
  stub.asked++;
  return { response: typeof stub.answer === 'function' ? stub.answer(box) : stub.answer };
};
dialog.showOpenDialog = async () => { stub.openAsked = (stub.openAsked ?? 0) + 1; return stub.nextOpen ?? { canceled: true, filePaths: [] }; };
dialog.showSaveDialog = async () => { stub.saveAsked++; return stub.nextSave ?? { canceled: true }; };
dialog.showErrorBox = (title, text) => { stub.errors.push(`${title}: ${text}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A write of the state file that is begun once the app quits is never done — the process is gone first —, and
// leaves its temporary file in the data folder: each such write is kept here (`lateWrites`), and said at the end.
const quit = { begun: false, lateWrites: [] };
app.prependListener('will-quit', () => { quit.begun = true; });
const writeFileWas = fs.promises.writeFile;
fs.promises.writeFile = async (file, ...rest) => {
  if (quit.begun && /^live\.json\..*\.tmp$/.test(path.basename(String(file)))) quit.lateWrites.push(path.basename(String(file)));
  // (prefs-late: the preferences are written that late — a slow disk.)
  if (slowDisk.prefsLate && path.basename(String(file)) === 'prefs.json.tmp') await sleep(slowDisk.prefsLate);
  return writeFileWas(file, ...rest);
};
// What the page asks for about its works, in order, with the step's own marks (`calls`).
// switching: a picture's write is held until the step lets it go (`held`: how many wait).
// unsaved-kill, switch-kill: once the step says so (`deadly`), the app is gone — as one that is killed — in the
// moment the page asks for the first thing of the next drawing (a work for it): nothing of that is ever done.
// close-ask: once the step says so (`failSave`), a save to a file is answered as one that could not be written.
const gate = { held: 0, open: null, wait: null, calls: [], deadly: false, failSave: false, prefsAsked: 0, saveLate: 0, savesHeld: 0, saved: false, dieAtFile: false, workLate: 0, pending: 0, answeredAt: 0 };
// prefs-late: how often the page asked for its preferences to be saved.
if (step === 'prefs-late') {
  const handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, fn) => handle(channel, channel !== 'save-prefs' ? fn : (...args) => { gate.prefsAsked++; return fn(...args); });
}
if (step === 'close-ask') {
  const handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, fn) => handle(channel, channel !== 'save-file' ? fn : async (...args) => (gate.failSave ? null : fn(...args)));
}
// close-saving, save-drawn: a save to a file is answered that late (`saveLate`, ms) — a slow disk; `savesHeld`: how
// many were; `failSave`: … as one that could not be written. `workLate`: a write of the work is done that late (ms).
// `pending`, `answeredAt`: how many of these two the page waits for, and when the last one was answered.
// save-kill: once a save to a file is done (`saved`), the app is gone — as one that is killed — in the moment the
// page writes its work next (to say that it is saved). save-cut: … in the moment the file itself is to be put in
// its place (`dieAtFile`; see the rename below).
if (['close-saving', 'system-end-saving', 'save-kill', 'save-cut', 'save-drawn'].includes(step)) {
  const handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, fn) => handle(channel, async (...args) => {
    if (channel === 'work-write' && gate.saved) { console.log('END 0 failed'); process.kill(process.pid, 'SIGKILL'); await sleep(60000); }
    if (channel === 'work-write' && step === 'close-saving') {
      gate.pending++;
      try { if (gate.workLate) await sleep(gate.workLate); return await fn(...args); } finally { gate.pending--; gate.answeredAt = Date.now(); }
    }
    if (channel !== 'save-file') return fn(...args);
    gate.pending++;
    try { return await heldSave(fn, args); } finally { gate.pending--; gate.answeredAt = Date.now(); }
  });
  const heldSave = async (fn, args) => {
    if (gate.saveLate) { gate.savesHeld++; await sleep(gate.saveLate); }
    if (gate.failSave) return null;
    const got = await fn(...args);
    if ((step === 'save-kill' || step === 'save-drawn') && got) gate.saved = true;
    return got;
  };
}
// Held or refused by the step, with no time counted: `hold(channel, args)` — true: that call waits until `letGo()`
// (`heldNow`: how many wait); `refuse`: a write of the work is answered as one that failed.
const held = { hold: () => false, now: 0, go: [], refuse: false, letGo: () => { held.hold = () => false; for (const go of held.go.splice(0)) go(); } };
const UNKEPT = ['draft-nameless', 'draft-fails', 'end-late', 'end-fails', 'end-picture', 'end-two', 'flush-fails', 'save-hangs'];
if (['drop-pictures', 'name-late', 'system-end-late', 'system-end-fails', ...UNKEPT].includes(step) || step.startsWith('md-')) {
  const handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, fn) => handle(channel, async (...args) => {
    if (held.hold(channel, args)) { held.now++; await new Promise((go) => held.go.push(go)); held.now--; }
    return channel === 'work-write' && (typeof held.refuse === 'function' ? held.refuse(args) : held.refuse) ? false : fn(...args);
  });
}
if (['switching', 'unsaved-kill', 'switch-kill', 'many'].includes(step)) {
  gate.wait = step === 'switching' ? new Promise((r) => { gate.open = r; }) : null;
  const handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, fn) => handle(channel, !channel.startsWith('work') ? fn : async (...args) => {
    if (gate.deadly && channel === 'work-new') { console.log('END 0 failed'); process.kill(process.pid, 'SIGKILL'); await sleep(60000); }
    gate.calls.push(`${channel} ${typeof args[1] === 'string' ? args[1] : ''} ${channel === 'work-image' ? args[2] : ''}`.trim());
    if (channel === 'work-image' && gate.wait) { gate.held++; await gate.wait; }
    const got = await fn(...args);
    gate.calls.push(`done ${channel} ${typeof args[1] === 'string' ? args[1] : ''}`.trim());
    return got;
  });
}
// early: the start is held up before it knows what there is (the preferences, the first thing it asks for, come late).
if (step === 'early' || step === 'early-after') {
  const handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, fn) => handle(channel, channel === 'load-prefs' ? async (...args) => { await sleep(4000); return fn(...args); } : fn);
}
// slow: once the step says so (`metaLate`, ms), a work's meta is put in its place that late — a slow disk.
// cut: once it says so (`metaKills`), the app is gone in the moment the meta is to be put there. end-picture: no picture can be written (`noPictures`).
// thumbs: a work's small picture is not put in its place — 'fails': the disk says no; 'hangs': it never answers.
const slowDisk = { metaLate: 0, thumb: '', thumbTried: 0, prefsLate: 0, metaAt: 0, metaHold: null, metaHeld: 0, metaKills: false, noPictures: false, picturesTried: 0 };
const renameWas = fs.promises.rename;
fs.promises.rename = async (from, to) => {
  if (slowDisk.thumb && path.basename(String(to)) === 'thumb.png') {
    slowDisk.thumbTried++;
    if (slowDisk.thumb === 'hangs') await new Promise(() => undefined);
    throw Object.assign(new Error('EIO: the picture cannot be written'), { code: 'EIO' });
  }
  // (By its name: the file is written where it really is — a path with its links followed, its short names written out.)
  if (gate.dieAtFile && path.basename(String(to)) === 'f.konai') { console.log('END 0 failed'); process.kill(process.pid, 'SIGKILL'); await sleep(60000); }
  if (slowDisk.noPictures && path.basename(path.dirname(String(to))) === 'images') {
    slowDisk.picturesTried++;
    throw Object.assign(new Error('EIO: the picture cannot be written'), { code: 'EIO' });
  }
  if (slowDisk.metaKills && path.basename(String(to)) === 'meta.json') { console.log('END 0 failed'); process.kill(process.pid, 'SIGKILL'); await sleep(60000); }
  if (slowDisk.metaHold && path.basename(String(to)) === 'meta.json') { slowDisk.metaHeld++; await slowDisk.metaHold; }
  if (slowDisk.metaLate && path.basename(String(to)) === 'meta.json') await (slowDisk.metaLate === Infinity ? new Promise(() => undefined) : sleep(slowDisk.metaLate));
  await renameWas(from, to);
  if (path.basename(String(to)) === 'meta.json') slowDisk.metaAt = Date.now();
};
const kept = require('../noted.cjs');
const { endBySystem } = require('../ending.cjs');
const before = { works: kept.works(profile).length };
/** Gone as an app that is killed: nothing is written, nothing is tidied (what was said is let out first). */
const die = async () => { await sleep(500); process.kill(process.pid, 'SIGKILL'); await sleep(5000); app.exit(1); };
require('../../out/main.cjs');

const failures = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures.push(name);
};
const F = path.join(work, 'f.konai'), G = path.join(work, 'g.konai'), P1 = path.join(work, 'p1.konai'), P2 = path.join(work, 'p2.konai'), P3 = path.join(work, 'p3.konai'), P4 = path.join(work, 'p4.konai');
const texts = (text) => JSON.parse(text).elements.map((el) => el.labels?.center).filter(Boolean).sort().join(',');
const onDisk = (file) => texts(fs.readFileSync(file, 'utf8'));
/** Waits until `is` holds (20 s at most): what the app writes by itself is waited for, not slept through. */
const waitFor = async (is, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (is()) return true; await sleep(100); } return is(); };

app.whenReady().then(async () => {
  await sleep(1500);
  for (let i = 0; i < 300 && !BrowserWindow.getAllWindows()[0]; i++) await sleep(100);
  const win = BrowserWindow.getAllWindows()[0];
  /** How the step ends: 'person' — its window is closed; 'system' — the system ends the app (a file's unsaved changes are left: nobody is asked). And what is looked at once the window is gone. */
  let ending = 'person', afterClose = null;
  /** What closes the window at the step's end in place of a press on × (the answer to a question that is on the screen); null: ×. */
  let closeBy = null;
  const wc = win.webContents;
  const problems = [];
  wc.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') problems.push(`${e.level}: ${e.message}`); });
  const js = (code) => wc.executeJavaScript(code);
  const until = async (code, ms = 10000) => { const end = Date.now() + ms; for (;;) { if (await js(code).catch(() => false)) return true; if (Date.now() > end) return false; await sleep(80); } };
  let early = null;
  if (step === 'early' || step === 'early-after') {
    // Drawn while the start is held up.
    await until('!!window.__konaiDebug', 30000);
    await js(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: 240, y: 300, width: 160, height: 80, labels: { center: 'early' } } }])`);
    early = { started: await js('window.__konaiDebug.started()'), works: kept.works(profile).length };
  }
  // The start is over (a new drawing, or the list to choose from), and the title is set as the drawing is.
  await until(`window.__konaiDebug?.started() && document.title.endsWith(' — konai-draw') && document.title.startsWith('● ') === window.__konaiDebug.state.dirty`, 60000);
  await until(require('../startList.cjs'), 60000);
  await js(require('../pngChoice.cjs'));
  await sleep(300);
  const now = () => js(`(() => { const d = window.__konaiDebug, s = d.state; return { file: s.filePath, dirty: s.dirty, title: document.title, texts: s.elements.map((el) => el.labels?.center).filter(Boolean).sort().join(','), pictures: Object.keys(d.images.files()).sort().join(','), work: d.workId(), name: d.workName(), count: s.elements.length, toast: document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent, bar: document.getElementById('notice-bar').hidden ? '' : document.getElementById('notice-words').textContent, barKind: document.getElementById('notice-bar').hidden ? '' : document.getElementById('notice-bar').dataset.kind, barButtons: document.getElementById('notice-bar').hidden ? '' : [...document.querySelectorAll('#notice-bar button')].map((b) => b.textContent).join('/') }; })()`);
  const draw = async (word, x) => { await js(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: ${x}, y: 300, width: 160, height: 80, labels: { center: ${JSON.stringify(word)} } } }])`); await sleep(150); };
  /**
   * From here on the page sees no pause of a second: the autosave's timer for one never runs, as while changes come
   * faster than that. (`__soon`: ms, in place of the 3 s it is due after at the latest; `__due`: how often it was.)
   */
  const noPause = () => js(`(() => { const st = window.setTimeout; window.__due = 0; window.setTimeout = (f, ms, ...a) => (ms === 1000 ? 0 : ms === 3000 ? st(() => { window.__due++; f(); }, window.__soon ?? ms) : st(f, ms, ...a)); })()`);
  /** A menu command, waited for until it has run to its end. */
  const menu = async (name) => { const done = await js('window.__konaiDebug.menuDone()'); wc.send('menu', name); await until(`window.__konaiDebug.menuDone() > ${done}`, 20000); await sleep(150); };
  /**
   * 新規, and the new drawing's name waited for: the name is given a moment after the command has run to its end
   * (with the work that is made for the drawing), and what is looked at right after is looked at once it is there.
   */
  const newNamed = async (name) => { await menu('new'); await until(`document.title === ${JSON.stringify(`${name} — konai-draw`)}`, 10000); };
  /** What the page asked of the works so far is done (the last write of a drawing that was left, a work taken away). */
  const settled = () => js('window.__konaiDebug.flushWork().then(() => true)');
  /**
   * The drawing the app keeps by itself, once it holds `word` (the autosave's second is waited for) — and once its
   * meta speaks of that drawing: a work's drawing is written before its meta (its name, its file), and what is
   * read between the two — from the disk, or in the list of the works — is a work with no name yet.
   */
  const keptWith = (word) => waitFor(() => { const w = kept.latest(profile); return !!w && w.meta !== null && texts(w.text).split(',').includes(word); });
  const count = () => kept.works(profile).length;
  const onDiskNames = () => kept.works(profile).map((w) => `${w.meta?.file ? path.basename(w.meta.file.path) : w.meta?.name ?? '?'}=${texts(w.text)}`).sort().join(' / ');

  // ---- the list of drafts (下書きの一覧), as a person sees and uses it ----
  /** Its cards, in their order — null: the list is not shown. */
  const cards = () => js(`(() => { const w = document.getElementById('works-window'); if (w.hidden) return null; return [...w.querySelectorAll('.wk-card')].map((c) => ({ id: c.dataset.work, kind: c.dataset.kind, open: c.dataset.open === 'yes', name: c.querySelector('.wk-name').textContent, path: c.querySelector('.wk-path')?.textContent.replace('\u200e', '') ?? null, mark: c.querySelector('.wk-mark')?.textContent ?? '', drops: !c.querySelector('.wk-drop').disabled, part: c.parentElement.id })); })()`);
  const said = (list) => (list === null ? 'not shown' : list.map((c) => `${c.kind}:${c.name}${c.open ? '(open)' : ''}`).join(' | '));
  /** The card of work `id` is pressed: the drawing in the window is that work's then (false: it is not). */
  const pick = async (id) => {
    await js(`document.querySelector('[data-work-pick="${id}"]').click()`);
    const ok = await until(`document.getElementById('works-window').hidden && window.__konaiDebug.workId() === ${JSON.stringify(id)}`, 30000);
    await sleep(400);
    return ok;
  };
  /** 捨てる of the card of work `id` is pressed, and what comes of it waited for (the question is answered by the stub). */
  const drop = async (id) => {
    const boxes = stub.boxes.length;
    await js(`document.querySelector('[data-work-drop="${id}"]').click()`);
    await waitFor(() => stub.boxes.length > boxes, 10000);
    await sleep(600);
  };
  /** ファイル → 下書きの一覧…: the list is shown. */
  const openList = async () => { wc.send('menu', 'works'); return until(`!document.getElementById('works-window').hidden`, 10000); };
  const esc = async () => { wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await until(`document.getElementById('works-window').hidden`, 10000); await sleep(400); };
  /**
   * The list at this start is to be `expected` (as `said` says it) — the one way a drawing of a time before comes
   * back: its first card is chosen, and what is in the window then is given. (Not as expected: said, and the
   * window as it is.)
   */
  const chosen = async (expected, what) => {
    const list = await cards();
    check(`${what}: it is in the list the start shows`, said(list) === expected, said(list));
    if (list?.length) check('… and comes into the window when its card is chosen', await pick(list[0].id), JSON.stringify(await now()));
    return now();
  };
  const first = await cards();
  const s0 = await now();

  if (step === 'old-blocked') {
    const s = s0;
    check('the old autosave cannot be taken in: the person is told so — where to look, that the drawing is not lost, that this time\'s work is not kept by itself — and is not promised that it comes back at the next start', first === null && s.texts === '' && s.toast.includes('前回の図を取り込めませんでした') && s.toast.includes('設定フォルダの空きと権限') && s.toast.includes('消えていません') && s.toast.includes('自動では保存されません') && !s.toast.includes('次の起動で戻ります'), JSON.stringify(s));
    await draw('lost', 640);
    await sleep(1500);
    check('nothing is kept by itself in such a start', count() === 0 && (await now()).work === null, `${count()} ${(await now()).work}`);
    // A drawing that is not kept would be lost by 新規: asked about, as it always was.
    await menu('new');
    check('… so a new drawing in its place is asked about first (cancelled: it stays)', stub.asked === 1 && stub.boxes[0].detail.includes('下書きとして残せませんでした') && (await now()).texts === 'lost', JSON.stringify([stub.boxes, await now()]));
    // … nor is it lost by ×.
    win.close();
    check('… and so is ×: asked, the window stays (cancelled)', await waitFor(() => stub.asked === 2 && stub.open === 0, 10000) && stub.boxes[1].detail.includes('下書きとして残せませんでした') && !win.isDestroyed(), JSON.stringify(stub.boxes));
    await until('!window.__konaiDebug.asking()');
    stub.answer = 1;
  } else if (step === 'old-untitled') {
    const s = await chosen('draft:無題 1', 'the old autosave of a drawing with no file');
    check('it comes as it was: no file, unsaved, by its name', s.file === null && s.dirty === true && s.texts === 'one,two' && s.title === '● 無題 1 — konai-draw' && s.toast === '', JSON.stringify(s));
    check('… with its picture', s.pictures === 'pic', s.pictures);
    check('it is kept as a work (one, with the picture beside it)', count() === 1 && fs.readdirSync(path.join(kept.latest(profile).dir, 'images')).length === 1 && !kept.latest(profile).text.includes('base64,'), String(count()));
  } else if (step === 'old-again') {
    const s = await chosen('draft:無題 1', 'started again, the same drawing');
    check('it comes as it was', s.file === null && s.dirty === true && s.texts === 'one,two' && s.pictures === 'pic', JSON.stringify(s));
    check('… and the old autosave is not taken in a second time', before.works === 1 && count() === 1, `${before.works} ${count()}`);
    await draw('three', 640);
    check('what is drawn from here on is kept in the work', await keptWith('three'), texts(kept.latest(profile)?.text ?? '{"elements":[]}'));
  } else if (step === 'old-back') {
    // (Taken in just now, it is the one changed last: first in the list.)
    check('what an older konai-draw drew meanwhile is in the list the start shows, beside the draft of the newer one', said(first) === 'draft:無題 2 | draft:無題 1', said(first));
    const elder = first?.[0]?.id, newer = first?.[1]?.id;
    check('chosen, it comes: a drawing with no file', !!elder && await pick(elder), JSON.stringify(await now()));
    let s = await now();
    check('… as the older konai-draw left it', s.file === null && s.dirty === true && s.texts === 'elder' && s.title === '● 無題 2 — konai-draw' && s.toast === '', JSON.stringify(s));
    const all = kept.works(profile).map((w) => texts(w.text)).sort();
    check('… as a work of its own: the drawing of the newer konai-draw is still kept', all.length === 2 && all.join(' / ') === 'elder / one,three,two', all.join(' / '));
    // Each of the two can be chosen, one after the other: nothing is asked, and neither is lost by it.
    check('the list from the menu shows both, the one in the window as open', await openList() && said(await cards()) === 'draft:無題 2(open) | draft:無題 1', said(await cards()));
    check('the other is chosen in its turn', !!newer && await pick(newer));
    s = await now();
    check('… and comes whole, with its picture; nothing was asked', s.texts === 'one,three,two' && s.pictures === 'pic' && s.title === '● 無題 1 — konai-draw' && stub.asked === 0, JSON.stringify(s));
    await settled();
    check('both are kept still', kept.works(profile).map((w) => texts(w.text)).sort().join(' / ') === 'elder / one,three,two', onDiskNames());
  } else if (step === 'old-saved') {
    const s = s0;
    check('the old autosave of a saved file, nothing unsaved: nothing is offered — the start is a new drawing', first === null && s.file === null && s.dirty === false && s.texts === '' && s.title === '無題 1 — konai-draw' && s.toast === '', `${said(first)} ${JSON.stringify(s)}`);
    check('… the file has it all, and is as it was; nothing is in the list', onDisk(F) === 'one' && (await js('window.konai.worksList()')).length === 0, onDisk(F));
  } else if (step === 'old-unsaved') {
    const s = await chosen('file:f.konai', 'the old autosave of a file with unsaved changes');
    check('its card names the file and its folder, under the files with changes that were not saved', first?.[0]?.path === path.dirname(F) && first[0].part === 'works-files' && first[0].mark === '保存されなかった変更', JSON.stringify(first));
    check('it comes with its file, unsaved', s.file === F && s.dirty === true && s.texts === 'one,two' && s.title === '● f.konai — konai-draw' && s.toast === '' && onDisk(F) === 'one', JSON.stringify(s));
    wc.send('menu', 'save');
    await until(`window.__konaiDebug.state.dirty === false`, 15000);
    check('… and saving writes that file without asking where', stub.saveAsked === 0 && onDisk(F) === 'one,two', `${stub.saveAsked} ${onDisk(F)}`);
    await settled();
    check('saved, it is in the list no more', (await js('window.konai.worksList()')).length === 0, JSON.stringify(await js('window.konai.worksList()')));
  } else if (step === 'old-changed') {
    const s = s0;
    check('the old autosave of a saved file that changed meanwhile: nothing is offered — the start is a new drawing', first === null && s.file === null && s.dirty === false && s.texts === '' && s.toast === '', `${said(first)} ${JSON.stringify(s)}`);
    check('… and the file is as the other program left it', onDisk(F) === 'one,outside', onDisk(F));
  } else if (step === 'old-changed-unsaved') {
    const s = await chosen('file:f.konai', 'the old autosave of a file with unsaved changes, changed outside meanwhile');
    check('the person\'s drawing comes with no file, unsaved, and that is said', s.file === null && s.dirty === true && s.texts === 'one,two' && s.title === '● f（保存されなかった変更） — konai-draw' && s.bar.includes('f.konai') && s.bar.includes('下書きとして開きました') && s.barButtons === '閉じる' && s.toast === '', JSON.stringify(s));
    check('the file is as the other program left it', onDisk(F) === 'one,outside', onDisk(F));
    await settled();
    const listed = await js('window.konai.worksList()');
    check('it is a draft from here on, named after its file', listed.length === 1 && listed[0].file === null && listed[0].name === 'f（保存されなかった変更）' && listed[0].open === true, JSON.stringify(listed));
  } else if (step === 'old-gone') {
    const s = await chosen('file:f.konai', 'the old autosave of a file that is gone');
    check('the drawing comes with no file, unsaved, and that is said', s.file === null && s.dirty === true && s.texts === 'one,two' && s.bar.includes('f.konai') && s.bar.includes('見つからない'), JSON.stringify(s));
  } else if (step === 'old-emptied') {
    const s = await chosen('file:f.konai', 'the old autosave of a file whose drawing was emptied and not saved');
    check('it comes with its file, empty, unsaved — the file is as it was', s.file === F && s.dirty === true && s.count === 0 && s.title === '● f.konai — konai-draw' && onDisk(F) === 'one', JSON.stringify(s));
    ending = 'system';
  } else if (step === 'mismatch') {
    const s = await chosen('draft:無題', 'a work whose meta speaks of another drawing');
    check('the drawing comes, with no file (the file is not believed)', s.file === null && s.dirty === true && s.texts === 'one,torn,two' && s.title === '● 無題 — konai-draw', JSON.stringify(s));
    // Saving asks where: the file the meta named is not written.
    wc.send('menu', 'save');
    await waitFor(() => stub.saveAsked > 0, 10000);
    check('saving asks where, and the file the meta named is as it was', stub.saveAsked === 1 && onDisk(F) === 'one,two', `${stub.saveAsked} ${onDisk(F)}`);
    check('its path is not one the page may write or follow', await js(`window.konai.liveWatch(${JSON.stringify(F)}, 'x')`) === false);
  } else if (step === 'work-gone') {
    const s = await chosen('file:f.konai', 'the work of a file with unsaved changes, and the file is gone');
    check('the drawing comes with no file, unsaved, and that is said', s.file === null && s.dirty === true && s.texts === 'one' && s.title === '● f（保存されなかった変更） — konai-draw' && s.bar.includes('f.konai') && s.bar.includes('見つからない'), JSON.stringify(s));
    // It is in the app alone now: written as a drawing somebody has, though nothing was changed in it here.
    check('… and is kept as that: a drawing with no file, which is somebody\'s', await waitFor(() => { const m = kept.latest(profile)?.meta; return !!m && m.file === null && m.touched === true; }), JSON.stringify(kept.latest(profile)?.meta));
  } else if (step === 'work-gone-after') {
    const s = await chosen('draft:無題 9 | draft:f（保存されなかった変更）', 'the newest drawing, and under it the one that came with no file');
    check('the newest comes', s.file === null && s.texts === 'newer', JSON.stringify(s));
  } else if (step === 'draw-kill') {
    const s = s0;
    check('a first start shows no list: an empty drawing with no file, by the first name', first === null && s.file === null && s.dirty === false && s.texts === '' && s.title === '無題 1 — konai-draw', `${said(first)} ${JSON.stringify(s)}`);
    await draw('kept', 240);
    check('what is drawn is kept by itself, a moment later', await keptWith('kept'), texts(kept.latest(profile)?.text ?? '{"elements":[]}'));
    console.log(`END ${failures.length} failed`);
    // Gone at once, as an app that is killed: nothing is written at closing.
    return die();
  } else if (step === 'after-kill') {
    const s = await chosen('draft:無題 1', 'after the app was killed, what was drawn');
    check('it comes as it was drawn', s.file === null && s.dirty === true && s.texts === 'kept' && s.title === '● 無題 1 — konai-draw', JSON.stringify(s));
    // The page names works by their ids: a name that is no id reaches no file, and a work it does not hold is not its to write.
    const text = await js('window.__konaiDebug.sceneText()');
    const said2 = `{ file: null, dirty: true, seen: null, touched: true, changed: true }`;
    const stranger = '01JGQ2X4ABCDEFGHJKMNPQRSTV';
    const outside = fs.readdirSync(profile).sort().join(' '), inside = fs.readdirSync(path.join(profile, 'works')).sort().join(' ');
    const tried = [];
    for (const name of ['..', '../evil', '../../evil', `../works/${s.work}`, `${s.work}/../evil`, s.work.toLowerCase(), `${s.work} `, '', stranger]) {
      tried.push(await js(`window.konai.workWrite(${JSON.stringify(name)}, ${JSON.stringify(text)}, ${said2})`));
      await js(`window.konai.workImage(${JSON.stringify(name)}, 'pic', { mimeType: 'image/png', dataURL: 'data:image/png;base64,AAAA' })`);
      tried.push(await js(`window.konai.workRead(${JSON.stringify(name)})`) !== null);
      tried.push(await js(`window.konai.workPeek(${JSON.stringify(name)})`) !== null);
      tried.push(await js(`window.konai.workDiscard(${JSON.stringify(name)})`));
      tried.push(await js(`window.konai.workLeave(${JSON.stringify(name)})`));
      tried.push(await js(`window.konai.workThrowAway(${JSON.stringify(name)})`));
    }
    check('a name that is no id, and a work the window does not hold, are not written, read, let go of or taken away — and nobody is asked about them', tried.every((t) => t === false) && stub.boxes.length === 0 && fs.readdirSync(profile).sort().join(' ') === outside && fs.readdirSync(path.join(profile, 'works')).sort().join(' ') === inside, `${JSON.stringify(tried)} ${fs.readdirSync(path.join(profile, 'works')).join(' ')}`);
    check('the work the window holds is written by its id — and is not taken away from the list while it is open (nobody is asked)', await js(`window.konai.workWrite(${JSON.stringify(s.work)}, ${JSON.stringify(text)}, ${said2})`) === true && await js(`window.konai.workThrowAway(${JSON.stringify(s.work)})`) === false && stub.boxes.length === 0 && count() === 1);
    const listed = await js('window.konai.worksList()');
    check('the list of the works names it, as open', listed.length === 1 && listed[0].id === s.work && listed[0].open === true && listed[0].file === null && listed[0].elements === 1 && listed[0].name === '無題 1', JSON.stringify(listed));
  } else if (step === 'replace') {
    const s = await chosen('draft:無題 1', 'the draft');
    check('it comes once more', s.texts === 'kept' && s.dirty === true && count() === 1, JSON.stringify(s));
    const was = s.work;
    // 新規 over a draft: nothing is asked — the draft is kept, and is in the list.
    await newNamed('無題 2');
    check('a new drawing in place of a draft asks nothing', stub.asked === 0 && stub.boxes.length === 0 && (await now()).texts === '' && (await now()).title === '無題 2 — konai-draw', JSON.stringify([stub.boxes, await now()]));
    await draw('fresh', 240);
    check('the new drawing is kept as a work of its own', await keptWith('fresh') && (await now()).work !== was && kept.latest(profile).id === (await now()).work, JSON.stringify([was, (await now()).work]));
    // (The list is read once the names are on the disk: see `keptWith`.)
    const both = await waitFor(() => onDiskNames() === '無題 1=kept / 無題 2=fresh', 10000);
    const listed = await js('window.konai.worksList()');
    check('… and the draft before is kept as it was, open no more: both are in the list, the new one first', both && count() === 2 && listed.map((w) => `${w.name}${w.open ? '(open)' : ''}`).join(' | ') === '無題 2(open) | 無題 1' && onDiskNames() === '無題 1=kept / 無題 2=fresh', `${JSON.stringify(listed)} ${onDiskNames()}`);
  } else if (step === 'pictures') {
    const picturesOf = () => { const w = kept.latest(profile); try { return fs.readdirSync(path.join(w.dir, 'images')).length; } catch { return 0; } };
    check('the list the start shows has both drafts', said(first) === 'draft:無題 2 | draft:無題 1', said(first));
    await esc();
    check('closed with Esc: a new drawing', (await now()).texts === '' && (await now()).title === '無題 3 — konai-draw', JSON.stringify(await now()));
    stub.nextOpen = { canceled: false, filePaths: [P1] };
    await menu('open');
    const one = await now();
    check('a drawing with a picture is opened', one.file === P1 && one.texts === 'p1' && one.pictures === 'pic', JSON.stringify(one));
    check('its picture is kept beside it', await keptWith('p1') && await waitFor(() => picturesOf() === 1), String(picturesOf()));
    const firstWork = (await now()).work;
    stub.nextOpen = { canceled: false, filePaths: [P2] };
    await menu('open');
    const second = await now();
    check('another drawing with the same picture is opened', second.file === P2 && second.texts === 'p2' && second.pictures === 'pic', JSON.stringify(second));
    // The picture was handed over for the drawing before: this drawing's work gets it anew.
    check('the picture is kept beside this drawing too — a work of its own', await keptWith('p2') && await waitFor(() => picturesOf() === 1) && !!firstWork && (await now()).work !== firstWork && kept.latest(profile).id === (await now()).work, `${picturesOf()} ${firstWork} ${(await now()).work}`);
    // (Taken away once what was still to be written of it is written: waited for.)
    check('… and the work of the file before, which had nothing unsaved, is not kept', await waitFor(() => !fs.existsSync(path.join(profile, 'works', firstWork)), 10000) && stub.asked === 0, fs.readdirSync(path.join(profile, 'works')).join(' '));
    await draw('more', 640);
    check('a change after that is unsaved', (await now()).dirty === true && await keptWith('more'));
    ending = 'system';
  } else if (step === 'pictures-back') {
    check('the list the start shows: the drafts, and under them the file with changes that were not saved', said(first) === 'draft:無題 2 | draft:無題 1 | file:p2.konai' && first[2].part === 'works-files', said(first));
    check('its card is chosen', !!first?.[2] && await pick(first[2].id));
    const s = await now();
    check('the drawing comes with its file, its unsaved change — and its picture', s.file === P2 && s.dirty === true && s.texts === 'more,p2' && s.pictures === 'pic', JSON.stringify(s));
    ending = 'system';
  } else if (step === 'switching') {
    const picturesOf = (w) => { try { return fs.readdirSync(path.join(w.dir, 'images')).length; } catch { return 0; } };
    stub.answer = 1;
    check('the file with changes that were not saved is chosen from the list', !!first?.[2] && await pick(first[2].id), said(first));
    const s = await now();
    // The picture of the drawing that came is on its way to its work (held here) …
    check('a picture is being written to the work of the drawing that is open', await waitFor(() => gate.held === 1), String(gate.held));
    gate.calls.push('>P3');
    stub.nextOpen = { canceled: false, filePaths: [P3] };
    await menu('open');
    check('a drawing with two pictures is opened (the changes of the one before: asked about, and not saved)', stub.asked === 1 && (await now()).texts === 'p3' && (await now()).pictures === 'pic,pic2', JSON.stringify(await now()));
    // … and another, with the same pictures, takes its place in turn.
    gate.calls.push('>P4');
    stub.nextOpen = { canceled: false, filePaths: [P4] };
    await menu('open');
    check('another drawing with the same pictures is opened meanwhile', (await now()).texts === 'p4' && (await now()).file === P4, JSON.stringify(await now()));
    gate.calls.push('>GATE');
    gate.open();
    check('the new drawing is kept', await keptWith('p4'), kept.works(profile).map((w) => texts(w.text)).join(' / '));
    check('… with both its pictures: what was handed over for the drawing before does not count for this one', await waitFor(() => picturesOf(kept.latest(profile)) === 2), String(picturesOf(kept.latest(profile))));
    check('… and nothing of the drawings before is kept, nor one\'s drawing under the other\'s name: the two drafts and this file\'s work are all there is', await waitFor(() => count() === 3 && fs.readdirSync(path.join(profile, 'works')).filter((n) => n !== 'imported.json').length === 3) && kept.noted(profile)?.file === P4 && onDiskNames() === 'p4.konai=p4 / 無題 1=kept / 無題 2=fresh', `${fs.readdirSync(path.join(profile, 'works')).join(' ')} ${onDiskNames()}`);
    // (The same end is reached when the drawing is first written to the work before and that work then taken
    // away: what is written where is looked at, not only what is left.)
    const after = gate.calls.slice(gate.calls.indexOf('>P3') + 1).filter((c) => !c.startsWith('done ') && c.includes(s.work) && !c.startsWith('work-discard'));
    check('… and nothing was written to the work of the drawing before once another drawing had come', s.work !== null && after.length === 0, `${s.work}: ${after.join(' | ')}`);
  } else if (step === 'two-drafts') {
    check('a first start shows no list', first === null && s0.title === '無題 1 — konai-draw', said(first));
    await draw('a', 240);
    await newNamed('無題 2');
    let s = await now();
    check('新規 over a draft that was drawn in a moment ago: nothing is asked, and the new drawing has the next name', stub.boxes.length === 0 && s.texts === '' && s.title === '無題 2 — konai-draw', JSON.stringify([stub.boxes, s]));
    // (Not waited for: the draft was written before the new drawing took its place.)
    check('… the draft is kept already, whole', onDiskNames() === '無題 1=a', onDiskNames());
    await draw('b', 240);
    await newNamed('無題 3');
    s = await now();
    check('and once more: the third name', stub.boxes.length === 0 && s.texts === '' && s.title === '無題 3 — konai-draw', JSON.stringify(s));
    await settled();
    check('both drafts are kept; the new drawing nobody drew in is not', onDiskNames() === '無題 1=a / 無題 2=b', onDiskNames());
  } else if (step === 'choose') {
    check('a start with drafts shows the list: the one changed last first, none of them open, each with 捨てる', said(first) === 'draft:無題 2 | draft:無題 1' && first.every((c) => c.drops && c.part === 'works-drafts'), JSON.stringify(first));
    check('its title, its buttons, and what Esc does there', await js(`document.getElementById('works-window').querySelector('h2, .tw-title, #works-title')?.textContent ?? ''`) === '下書きの一覧' && await js(`document.getElementById('works-new').textContent + '/' + document.getElementById('works-open').textContent`) === '新規作成/ファイルを開く…' && (await js(`document.getElementById('works-keys').textContent`)).includes('Esc 新規作成'), await js(`document.getElementById('works-window').textContent.slice(0, 200)`));
    const [two, one] = first.map((c) => c.id);
    await esc();
    let s = await now();
    check('Esc at the start: a new drawing, by the next name — the drafts are left as they are', s.texts === '' && s.file === null && s.title === '無題 3 — konai-draw' && onDiskNames() === '無題 1=a / 無題 2=b', `${JSON.stringify(s)} ${onDiskNames()}`);
    check('ファイル → 下書きの一覧… shows the list again (the new drawing nobody drew in is not in it)', await openList() && said(await cards()) === 'draft:無題 2 | draft:無題 1' && (await js(`document.getElementById('works-keys').textContent`)).includes('閉じる'), said(await cards()));
    check('a draft is chosen', await pick(one));
    s = await now();
    check('it comes as it was left; nothing was asked', s.texts === 'a' && s.file === null && s.dirty === true && s.title === '● 無題 1 — konai-draw' && stub.boxes.length === 0, JSON.stringify([s, stub.boxes]));
    await openList();
    let list = await cards();
    check('in the list, the drawing in the window is marked as open, and has no 捨てる to press', said(list) === 'draft:無題 2 | draft:無題 1(open)' && list[1].drops === false && list[0].drops === true, JSON.stringify(list));
    // 捨てる: asked first; cancelled, the draft stays.
    await drop(two);
    list = await cards();
    check('… and the focus is on that card\'s 捨てる again (the list was made anew: not lost to the page behind)', await until(`document.activeElement?.dataset?.workDrop === ${JSON.stringify(two)}`, 5000), await js(`document.activeElement.tagName + ' ' + (document.activeElement.dataset.workDrop ?? '')`));
    check('捨てる asks first, naming the draft; cancelled, the draft stays', stub.boxes.length === 1 && stub.boxes[0].message === 'この下書きを捨てますか？' && stub.boxes[0].detail.includes('無題 2') && stub.boxes[0].detail.includes('元に戻せません') && stub.boxes[0].buttons === '捨てる/キャンセル' && said(list) === 'draft:無題 2 | draft:無題 1(open)' && fs.existsSync(path.join(profile, 'works', two)), JSON.stringify([stub.boxes, said(list)]));
    stub.drop = 0;
    await drop(two);
    list = await cards();
    check('answered 捨てる: the draft is gone from the list and from the data folder; the list stays, the drawing in the window is as it was', stub.boxes.length === 2 && said(list) === 'draft:無題 1(open)' && !fs.existsSync(path.join(profile, 'works', two)) && (await now()).texts === 'a', JSON.stringify([said(list), fs.readdirSync(path.join(profile, 'works')), await now()]));
    await js(`document.querySelector('[data-work-pick="${one}"]').click()`);
    await until(`document.getElementById('works-window').hidden`, 5000);
    check('the card of the open drawing closes the list, and nothing else', await cards() === null && (await now()).texts === 'a' && (await now()).work === one, JSON.stringify(await now()));
    await openList();
    await esc();
    check('Esc, when the list came from the menu: the drawing stays', (await now()).texts === 'a' && (await now()).work === one, JSON.stringify(await now()));
    await newNamed('無題 2');
    s = await now();
    check('a new drawing gets the first name that is free — the one of the draft that was taken away', s.title === '無題 2 — konai-draw' && stub.asked === 0, JSON.stringify(s));
    await draw('c', 240);
    check('… and is kept by it', await keptWith('c') && await waitFor(() => onDiskNames() === '無題 1=a / 無題 2=c', 10000), onDiskNames());
    // The first that is free, not the one after the last: with 無題 1 and 無題 3 there, the next is 無題 2.
    await menu('new');
    await draw('d', 240);
    check('one more draft: 無題 3', await keptWith('d') && await waitFor(() => onDiskNames() === '無題 1=a / 無題 2=c / 無題 3=d', 10000), onDiskNames());
    await openList();
    stub.drop = 0;
    const second = (await cards()).find((c) => c.name === '無題 2').id;
    await drop(second);
    await esc();
    await newNamed('無題 2');
    s = await now();
    check('無題 2 taken away, with 無題 1 and 無題 3 left: the next new drawing is 無題 2 — the first number that is free', s.title === '無題 2 — konai-draw' && onDiskNames() === '無題 1=a / 無題 3=d', `${JSON.stringify(s)} ${onDiskNames()}`);
  } else if (step === 'keys') {
    // The list of drafts lies over the drawing: while it is shown, no key and no command of the menu is the
    // drawing's. (Delete on a card is what a person presses to be rid of the draft: it must not take away what
    // is chosen in the drawing behind.)
    const key = async (keyCode, modifiers = []) => { wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); await sleep(120); };
    const behind = () => js(`(() => { const d = window.__konaiDebug, s = d.state; return { texts: s.elements.map((el) => el.labels?.center).filter(Boolean).sort().join(','), n: s.elements.length, chosen: s.selectedIds.size, tool: s.tool, dirty: s.dirty, edits: s.edits }; })()`);
    const inList = () => js(`document.getElementById('works-window').contains(document.activeElement)`);
    await draw('c', 240);
    await draw('d', 480);
    await js(`(() => { const d = window.__konaiDebug; d.select([d.state.elements.find((el) => el.labels?.center === 'c').id]); })()`);
    await js(`document.getElementById('canvas').focus()`);
    wc.copy();
    await sleep(300);
    await settled();
    const before = await behind();
    check('a drawing of two shapes, one of them chosen (and copied)', before.texts === 'c,d' && before.chosen === 1 && before.tool === 'selection', JSON.stringify(before));
    check('the list from the menu: the focus is on a card', await openList() && await inList() && await js(`document.activeElement.classList.contains('wk-pick')`));
    const same = async () => JSON.stringify(await behind()) === JSON.stringify(before);
    await key('Delete');
    check('Delete on a card: nothing of the drawing behind is taken away', await same(), JSON.stringify(await behind()));
    await key('Backspace');
    await key('z', ['control']);
    check('Backspace and Ctrl+Z: the drawing behind is as it was', await same(), JSON.stringify(await behind()));
    await key('a', ['control']);
    await key('Delete');
    check('Ctrl+A and Delete: nothing more is chosen, nothing is taken away', await same(), JSON.stringify(await behind()));
    await key('r');
    await key('d', ['control']);
    await key('y', ['control']);
    check('a tool\'s letter, Ctrl+D, Ctrl+Y: the tool is the same, nothing is made twice', await same(), JSON.stringify(await behind()));
    wc.cut();
    await sleep(300);
    wc.paste();
    await sleep(500);
    check('cut and paste: nothing is cut out of the drawing behind, nothing pasted into it', await same(), JSON.stringify(await behind()));
    for (const name of ['undo', 'redo', 'save', 'saveAs', 'insertImage', 'exportPng', 'exportSvg']) await menu(name);
    check('the menu\'s 元に戻す, やり直し, 保存, 名前を付けて保存, 画像を挿入 and the two exports: the drawing behind is as it was, and no window asks where to save or what to open', await same() && stub.saveAsked === 0 && (stub.openAsked ?? 0) === 0 && stub.boxes.length === 0, `${JSON.stringify(await behind())} ${stub.saveAsked} ${stub.openAsked} ${stub.boxes.length}`);
    check('the list is still there', (await cards()) !== null);
    // Tab goes round inside the list, both ways: never out to the drawing behind.
    const stops = await js(`[...document.getElementById('works-window').querySelectorAll('button')].filter((b) => !b.disabled).length`);
    let out = 0; const seen = new Set();
    for (let i = 0; i < stops * 2 + 2; i++) { await key('Tab'); if (!(await inList())) out++; seen.add(await js(`document.activeElement.id || document.activeElement.className`)); }
    check('Tab, more often than there are buttons: the focus never leaves the list, and comes to each of them', out === 0 && seen.size === stops, `${out} out; ${[...seen].join(' ')} of ${stops}`);
    out = 0;
    for (let i = 0; i < stops * 2 + 2; i++) { await key('Tab', ['shift']); if (!(await inList())) out++; }
    check('… and Shift+Tab the other way round', out === 0, `${out} out`);
    // The focus put outside (a press beside a button can do that): keys are still not the drawing's, and Tab comes back.
    await js(`document.getElementById('canvas').focus()`);
    await key('Delete');
    check('with the focus on the canvas behind, Delete is not the drawing\'s either', await same() && !(await inList()), JSON.stringify(await behind()));
    await key('Tab');
    check('… and Tab brings the focus back into the list', await inList());
    await key('Delete');
    check('nothing was asked, nothing taken away', await same() && stub.boxes.length === 0, JSON.stringify(await behind()));
    // The list closed: the keys are the drawing's again (what was not done above could have been).
    await esc();
    wc.paste();
    await until(`window.__konaiDebug.state.elements.length === 3`, 5000);
    check('the list closed: a paste makes the copy', (await behind()).n === 3, JSON.stringify(await behind()));
    // (Waited for until it is so, not for a time: the keys are the drawing's again, however slow the machine.)
    await key('z', ['control']);
    check('… Ctrl+Z takes it back', await until(`window.__konaiDebug.state.elements.length === 2`, 5000), JSON.stringify(await behind()));
    await js(`(() => { const d = window.__konaiDebug; d.select([d.state.elements.find((el) => el.labels?.center === 'c').id]); })()`);
    await key('Delete');
    check('… and Delete takes away what is chosen', await until(`window.__konaiDebug.state.elements.map((el) => el.labels?.center).join(',') === 'd'`, 5000), JSON.stringify(await behind()));
    await menu('save');
    check('… and 保存 asks where', stub.saveAsked === 1, String(stub.saveAsked));
    await settled();
  } else if (step === 'drop-all') {
    check('the list at the start', said(first) === 'draft:無題 3 | draft:無題 1', said(first));
    stub.drop = 0;
    for (const c of first ?? []) await drop(c.id);
    check('both are taken away, one after the other (each asked about): the list says that there are none', stub.boxes.length === 2 && said(await cards()) === '' && await js(`!!document.getElementById('works-none')`) && count() === 0, `${said(await cards())} ${count()}`);
    await js(`document.getElementById('works-new').click()`);
    await until(`document.getElementById('works-window').hidden`, 5000);
    await sleep(300);
    check('新規作成 there: a new drawing, by the first name', (await now()).title === '無題 1 — konai-draw' && (await now()).texts === '', JSON.stringify(await now()));
  } else if (step === 'nothing') {
    check('with nothing to choose from, the start shows no list: a new drawing', first === null && s0.texts === '' && s0.file === null && s0.title === '無題 1 — konai-draw' && count() === 0, `${said(first)} ${JSON.stringify(s0)}`);
  } else if (step === 'unsaved-kill') {
    stub.nextOpen = { canceled: false, filePaths: [F] };
    await menu('open');
    await draw('mine', 640);
    check('a file is opened and changed; the change is kept by the app, not saved to the file', await keptWith('mine') && await waitFor(() => kept.noted(profile)?.file === F && kept.noted(profile).dirty === true, 10000) && onDisk(F) === 'one', JSON.stringify(kept.noted(profile)));
    const mine = (await now()).work;
    // Another file in its place, the changes not saved — and the app is gone before anything of the next drawing is kept.
    stub.answer = 1;
    stub.nextOpen = { canceled: false, filePaths: [G] };
    gate.calls.push('>G');
    gate.deadly = true;
    wc.send('menu', 'open');
    // (The app dies at the first thing the page asks for the next drawing — its work, with the autosave's second.
    // By then the changes given up must be gone already: looked at by the next start.)
    await waitFor(() => gate.calls.includes(`done work-discard ${mine}`), 15000);
    check('asked about once, the work of the changes given up is taken away before anything of the next drawing is kept', stub.asked === 1 && gate.calls.includes(`done work-discard ${mine}`) && !fs.existsSync(path.join(profile, 'works', mine)), gate.calls.slice(gate.calls.indexOf('>G')).join(' | '));
    await sleep(8000);
    check('the app was to be gone by now (the next drawing asks for its work with the autosave\'s second)', false);
  } else if (step === 'unsaved-kill-after') {
    check('after the app died there: nothing of the changes the person gave up is offered — no list, a new drawing', first === null && s0.texts === '' && s0.file === null && count() === 0 && onDisk(F) === 'one', `${said(first)} ${JSON.stringify(s0)} ${onDiskNames()}`);
  } else if (step === 'switch-kill') {
    await draw('d1', 240);
    // 新規 at once (the autosave's second is not over) — and the app is gone in the moment the new drawing asks for its work.
    gate.deadly = true;
    wc.send('menu', 'new');
    await sleep(15000);
    check('the app was to be gone by now (the new drawing asks for its work as it comes)', false);
  } else if (step === 'switch-kill-after') {
    const s = await chosen('draft:無題 1', 'after the app died in the middle of 新規, the draft that was left');
    check('it comes whole', s.texts === 'd1' && s.file === null && s.dirty === true, JSON.stringify(s));
  } else if (step === 'early') {
    check('something is drawn while the start is held up (nothing is kept by itself yet)', early.started === false && early.works === 0, JSON.stringify(early));
    check('the start over, that drawing is the one in the window — no new drawing in its place —, a draft by the first name', first === null && s0.texts === 'early' && s0.file === null && s0.dirty === true && s0.title === '● 無題 1 — konai-draw', `${said(first)} ${JSON.stringify(s0)}`);
    check('… and is kept as a draft', await keptWith('early') && await waitFor(() => onDiskNames() === '無題 1=early', 10000), onDiskNames());
  } else if (step === 'early-after') {
    // Drawn again while this start is held up — which then finds the draft of the start before.
    check('something is drawn while the start is held up once more', early.started === false && s0.texts === 'early', JSON.stringify([early, s0]));
    // (The list comes once the drawing that was begun is written — a moment after the start is over: waited for.)
    await until(`!document.getElementById('works-window').hidden`, 10000);
    const shown = await cards();
    check('the start over, the list is shown over that drawing (there is a draft to go on with), which is in it as the open one; closed with Esc, the drawing stays', said(shown) === 'draft:無題 2(open) | draft:無題 1' && (await esc(), (await now()).texts === 'early') && (await now()).title === '● 無題 2 — konai-draw', `${said(shown)} ${JSON.stringify(await now())}`);
    await settled();
    check('both are kept: the draft of the start before, and this one', await keptWith('early') && await waitFor(() => onDiskNames() === '無題 1=early / 無題 2=early', 10000), onDiskNames());
  } else if (step === 'template') {
    check('a new drawing that is the settings\' template: something is in it, and nobody drew in it', first === null && s0.count > 0 && s0.dirty === false && s0.file === null, JSON.stringify(s0));
    await sleep(1500);
    await settled();
    check('it is not kept', count() === 0, onDiskNames());
    await menu('new');
    await settled();
    check('新規 over it: nothing is asked, nothing is kept — there is nothing of anybody\'s in it; and no name is used up by it (the new drawing is 無題 1 again)', stub.boxes.length === 0 && count() === 0 && (await now()).count === s0.count && s0.title === '無題 1 — konai-draw' && (await now()).title === '無題 1 — konai-draw', `${count()} ${JSON.stringify(await now())}`);
    await draw('mine', 2400);
    await menu('new');
    await settled();
    let listed = await js('window.konai.worksList()');
    check('drawn in, and 新規: nothing is asked, and it is kept as a draft — the template\'s shapes and what was drawn', stub.boxes.length === 0 && listed.length === 1 && listed[0].elements === s0.count + 1 && listed[0].open === false && texts(kept.works(profile).find((w) => w.id === listed[0].id).text).split(',').includes('mine'), JSON.stringify(listed));
    // The drawing that is in a picture (a PNG this app wrote): opened, it is a draft — somebody's, as it comes.
    const png = path.join(work, '図の絵.png');
    await draw('carried', 2400);
    stub.nextSave = { canceled: false, filePath: png };
    await menu('exportPng');
    check('a picture of a drawing is written', await waitFor(() => fs.existsSync(png), 15000));
    await menu('new');
    stub.nextOpen = { canceled: false, filePaths: [png] };
    await menu('open');
    // (Its name is given a moment after the command has run to its end, as a new drawing's: see newNamed.)
    await until(`document.title.includes('図の絵')`, 10000);
    let s = await now();
    check('the picture is opened: the drawing that was in it, with no file, named after the picture', s.file === null && s.texts.split(',').includes('carried') && s.title.includes('図の絵') && s.toast.includes('図の絵.png'), JSON.stringify(s));
    await menu('new');
    await settled();
    listed = await js('window.konai.worksList()');
    check('新規 over it, nothing changed in it: it is kept as a draft all the same', stub.boxes.length === 0 && listed.some((w) => w.name === '図の絵' && texts(kept.works(profile).find((k) => k.id === w.id).text).split(',').includes('carried')), JSON.stringify(listed));
  } else if (step === 'many') {
    const ids = JSON.parse(fs.readFileSync(path.join(work, 'many.json'), 'utf8'));
    const drafts = (first ?? []).filter((c) => c.kind === 'draft'), files = (first ?? []).filter((c) => c.kind === 'file');
    check('the list the start shows has every draft — a hundred, one that cannot be read, one full of pictures — and the file with changes (where one that does not answer can be made)', drafts.length === 102 && files.length === (ids.slow ? 1 : 0) && drafts[0].name === '無題 100' && drafts[99].name === '無題 1', `${drafts.length} ${files.length} ${drafts[0]?.name}`);
    // The small pictures are made for the cards in sight, one after another — not for the whole list.
    const made = () => js(`[...document.querySelectorAll('#works-body img.wk-thumb')].filter((i) => i.dataset.made).length`);
    check('the small pictures of the cards in sight are made', await until(`document.querySelector('#works-body img.wk-thumb').dataset.made === 'yes'`, 20000));
    await sleep(1500);
    const peeks = () => gate.calls.filter((c) => c.startsWith('work-peek')).length;
    check('… and only those: the drawings further down are not read until their cards come into sight', (await made()) < 40 && peeks() < 40, `${await made()} made, ${peeks()} read`);
    await js(`(() => { const b = document.getElementById('works-body'); b.scrollTop = b.scrollHeight; })()`);
    check('scrolled to its end, the last cards get theirs', await until(`(() => { const all = document.querySelectorAll('#works-drafts img.wk-thumb'); return all[all.length - 1].dataset.made === 'yes'; })()`, 20000) && (await made()) < 80, `${await made()} made`);
    // A drawing that cannot be read: its card is there, with no picture; chosen, that is said, and the list stays.
    await js(`document.querySelector('[data-work-pick="${ids.broken}"]').scrollIntoView()`);
    check('the card of a drawing that cannot be read has no picture', await until(`document.querySelector('img.wk-thumb[data-work="${ids.broken}"]').dataset.made === 'none'`, 20000));
    await js(`document.querySelector('[data-work-pick="${ids.broken}"]').click()`);
    check('chosen, the person is told that it cannot be opened, and the list is still there', await until(`!document.getElementById('toast').hidden && document.getElementById('toast').textContent.includes('開けませんでした')`, 10000) && await until(`!document.getElementById('works-window').hidden`, 20000) && (await cards()).some((c) => c.id === ids.broken), JSON.stringify(await now()));
    // The drawing full of pictures: its small picture is made from a part of them; chosen, it comes with all of them.
    const peeked = await js(`window.konai.workPeek(${JSON.stringify(ids.heavy)}).then((t) => t.length)`);
    check('the drawing full of pictures is looked at with a part of its pictures only (12 MB of 30 MB)', peeked > 1024 * 1024 && peeked < 14 * 1024 * 1024, `${peeked} bytes`);
    await js(`document.querySelector('[data-work-pick="${ids.heavy}"]').scrollIntoView()`);
    check('its card gets a picture', await until(`document.querySelector('img.wk-thumb[data-work="${ids.heavy}"]').dataset.made === 'yes'`, 30000));
    check('chosen, it comes', await pick(ids.heavy));
    check('… with all its pictures', (await now()).pictures.split(',').length === 30, (await now()).pictures);
    if (ids.slow) {
      // The file of this work does not answer (a pipe nobody writes to): the list did not wait for it — it is
      // looked at only now, and given up after a moment.
      await openList();
      check('the work of a file that does not answer is chosen: the list never waited for the file', await pick(ids.slow), JSON.stringify(await now()));
      const s = await now();
      check('… its drawing comes with no file, unsaved, and that is said — the file is not waited for longer than a moment', s.file === null && s.dirty === true && s.texts === 'slow' && s.bar.includes('slow.konai'), JSON.stringify(s));
    }
  } else if (['close-ask', 'close-discard', 'close-after', 'system-end', 'deaf', 'late', 'cut', 'cut-after', 'slow', 'quit-cancel', 'restored', 'bar', 'aside', 'aside-after', 'twins', 'twins-card', 'save-as', 'other-case', 'close-saving', 'system-end-saving', 'system-end-late', 'system-end-fails', ...UNKEPT, 'drop-pictures', 'drop-twice', 'name-late', 'save-kill', 'save-kill-after', 'save-cut', 'save-cut-after', 'save-drawn', 'save-drawn-after'].includes(step)) {
    // ---- closing, and a file's changes that were not saved ----
    const key = async (keyCode, modifiers = []) => { wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); await sleep(120); };
    const behind = () => js(`(() => { const d = window.__konaiDebug, s = d.state; return { texts: s.elements.map((el) => el.labels?.center).filter(Boolean).sort().join(','), n: s.elements.length, chosen: s.selectedIds.size, tool: s.tool, dirty: s.dirty, edits: s.edits, file: s.filePath }; })()`);
    const choose = (word) => js(`(() => { const d = window.__konaiDebug; d.select([d.state.elements.find((el) => el.labels?.center === ${JSON.stringify(word)}).id]); document.getElementById('canvas').focus(); })()`);
    /** 開く from the menu, the person choosing `file` (`as`: the path the drawing is to have then). */
    const open = async (file, as = file) => { stub.nextOpen = { canceled: false, filePaths: [file] }; await menu('open'); stub.nextOpen = null; await until(`window.__konaiDebug.state.filePath === ${JSON.stringify(as)}`, 15000); await sleep(300); };
    /** The autosave's timers (1 s, 3 s) kept from running: what is kept then is written by a question, a save or an ending alone. */
    const noTimer = () => js(`(() => { const st = window.setTimeout; window.setTimeout = (f, ms, ...a) => (ms === 1000 || ms === 3000 ? 0 : st(f, ms, ...a)); })()`);
    /** A question stays on the screen from here on, until `answer()` — the person has not answered yet. */
    const hold = () => { let answer; stub.hold = new Promise((r) => { answer = r; }); return () => { stub.hold = null; answer(); }; };
    const noQuestion = () => until(`!window.__konaiDebug.asking()`, 10000);
    const revertItem = () => require('electron').Menu.getApplicationMenu().getMenuItemById('revert').enabled;
    /** The works the list would show, as kind:name, the open one marked. */
    const listed = async () => (await js('window.konai.worksList()')).map((w) => `${w.file ? `file:${path.basename(w.file)}` : `draft:${w.name}`}${w.open ? '(open)' : ''}`).join(' | ');
    /** The works on the disk that hold unsaved changes of a file. */
    const leftOver = () => kept.works(profile).filter((w) => w.meta?.file && w.meta.dirty).map((w) => `${path.basename(w.meta.file.path)}=${texts(w.text)}`).join(' / ');
    const CLOSE_BOX = { message: '「f.konai」に、保存していない変更があります', buttons: '保存する/保存しない/キャンセル' };
    const isCloseBox = (box) => !!box && box.message === CLOSE_BOX.message && box.buttons === CLOSE_BOX.buttons && box.detail.includes('失われます');

    /** The system says that it ends the session, as scripts/ending.cjs does: here the app may stay. */
    const systemEnds = () => {
      if (process.platform === 'win32') { win.emit('query-session-end', { reasons: ['shutdown'], preventDefault() {} }); app.quit(); } else if (process.platform === 'darwin') { require('electron').powerMonitor.emit('shutdown', { preventDefault() {} }); app.quit(); } else process.kill(process.pid, 'SIGTERM');
    };
    if (step === 'close-saving') {
      // ---- the window is closed while a save is being written ----
      await open(F);
      await draw('mine', 640);
      check('a file is opened and changed; the change is kept by the app, not saved', await keptWith('mine') && await waitFor(() => kept.noted(profile)?.dirty === true, 10000) && onDisk(F) === 'one', JSON.stringify(kept.noted(profile)));
      /** A save is begun that is answered after `ms` (`fails`: as one that could not be written), and is under way. */
      let saves = 0;
      const saving = async (ms, fails = false) => { gate.saveLate = ms; gate.failSave = fails; wc.send('menu', 'save'); await waitFor(() => gate.savesHeld === saves + 1, 10000); saves++; };
      /**
       * The question about unsaved changes is the `n`th on the screen, `from` ms after `at` or later, and the window is
       * there. It comes when the save and the write of the work are over — or, when they are not, 2 s after `at`: a
       * disk that is slow just then (the CI's) moves the one, never past the other. (900 ms for a busy machine.)
       */
      const askedAt = async (n, at, from) => {
        const came = await waitFor(() => stub.boxes.length >= n, 10000), box = stub.boxes[n - 1];
        const due = Math.min(box?.after ?? Infinity, at + 2000);
        return [came && stub.boxes.length === n && isCloseBox(box) && box.at - at >= from && box.at - due < 900 && !win.isDestroyed(), `${(box?.at ?? 0) - at} ms, due at ${due - at} ms, ${stub.boxes.length} asked`];
      };
      // A save that takes longer than a closing window waits for one: the person is asked, as before — after that wait.
      // A second × while the save is waited for does nothing: the window is not closed before the question.
      await saving(4500);
      let at = Date.now();
      win.close();
      await sleep(400);
      win.close();
      let [ok, how] = await askedAt(1, at, 1800);
      check('closed while a save is being written that takes long — and × once more a moment later: asked about the unsaved changes once the save was waited for as long as a closing window waits (2 s), no longer', ok && onDisk(F) === 'one', how);
      await sleep(Math.max(0, at + 3600 - Date.now()));
      check('… the second × did not close the window: it is there, asked once', !win.isDestroyed() && stub.boxes.length === 1, String(stub.boxes.length));
      // (Answered "cancel": the window stays, and the save goes on to its end.)
      check('… cancelled: the window stays, and the save is done', await until(`window.__konaiDebug.state.dirty === false`, 15000) && !win.isDestroyed() && onDisk(F) === 'mine,one', onDisk(F));
      await noQuestion();
      // A save that ends within that time, and could not be written: asked.
      await draw('b', 840);
      await keptWith('b');
      await saving(800, true);
      at = Date.now();
      win.close();
      [ok, how] = await askedAt(2, at, 600);
      await noQuestion();
      await sleep(500);
      check('closed while a save is being written that fails a moment later: asked (cancelled: the window stays, the changes are in the drawing and kept by the app, the file is as it was)', ok && !win.isDestroyed() && (await now()).dirty === true && leftOver() === 'f.konai=b,mine,one' && onDisk(F) === 'mine,one', `${how} ${JSON.stringify(await now())} [${leftOver()}]`);
      // A save that is done within that time — and something is drawn while it is written: that is not in the file, and is asked about.
      await saving(1200);
      at = Date.now();
      win.close();
      await draw('c', 1040);
      [ok, how] = await askedAt(3, at, 900);
      await noQuestion();
      await waitFor(() => onDisk(F) === 'b,mine,one' && gate.pending === 0, 10000);
      await sleep(500);
      check('closed while a save is being written, and drawn on meanwhile: the save is done, and what was drawn since is asked about (cancelled: the window stays)', ok && !win.isDestroyed() && (await now()).dirty === true && (await now()).texts === 'b,c,mine,one' && onDisk(F) === 'b,mine,one', `${how} ${JSON.stringify(await now())} ${onDisk(F)}`);
      // 終了 while a save is being written that takes long, and 終了 and × once more: the same — asked after the wait, not closed before.
      await saving(4500);
      at = Date.now();
      app.quit();
      await sleep(400);
      app.quit();
      win.close();
      [ok, how] = await askedAt(4, at, 1800);
      await sleep(Math.max(0, at + 3600 - Date.now()));
      check('終了 while a save is being written that takes long — 終了 and × once more a moment later: asked after the wait, and the window is not closed before (cancelled: the app stays)', ok && !win.isDestroyed() && stub.boxes.length === 4, `${how} ${stub.boxes.length}`);
      check('… and the save is done', await until(`window.__konaiDebug.state.dirty === false`, 15000) && onDisk(F) === 'b,c,mine,one', onDisk(F));
      await noQuestion();
      // The disk is slow for the app's own write of the work, too (it comes before the question): the question comes all the same, 2 s after ×.
      await draw('d', 240);
      await keptWith('d');
      await saving(1200);
      gate.workLate = 4000;
      at = Date.now();
      win.close();
      await draw('e', 240);
      [ok, how] = await askedAt(5, at, 1800);
      gate.workLate = 0;
      check('closed while a save is being written, and the write of the work after it takes long: asked 2 s after ×, not later', ok, how);
      await noQuestion();
      await waitFor(() => gate.pending === 0, 15000);
      check('… cancelled: what was drawn is there, and kept by the app when that write is done', await keptWith('e') && (await now()).texts === 'b,c,d,e,mine,one' && onDisk(F) === 'b,c,d,mine,one', `${JSON.stringify(await now())} ${onDisk(F)}`);
      // Asked, "save" — and drawn on while that is written: the window stays, and says why.
      stub.answer = 0;
      gate.saveLate = 1200;
      win.close();
      await waitFor(() => gate.savesHeld === saves + 1, 10000);
      saves++;
      await draw('g', 240);
      const why = await until(`!document.getElementById('toast').hidden && document.getElementById('toast').textContent.startsWith('操作の途中だったので、閉じるのをやめました')`, 10000);
      check('closed, "save", and drawn on while it is written: the window stays with what was drawn, and the person is told why', why && !win.isDestroyed() && stub.boxes.length === 6 && onDisk(F) === 'b,c,d,e,mine,one' && (await now()).dirty === true, `${stub.boxes.length} ${JSON.stringify(await now())} ${onDisk(F)}`);
      stub.answer = 2;
      // A save that is done within that time: the window closes once it is written, and nobody is asked.
      await draw('more', 440);
      await keptWith('more');
      await saving(1200);
      check('changed again, and a save is being written (the drawing still counts as unsaved)', (await now()).dirty === true && onDisk(F) === 'b,c,d,e,mine,one', JSON.stringify(await now()));
      at = Date.now();
      afterClose = () => check('closed while that save is being written: not asked — the window closes once the file is written, with nothing left unsaved', stub.boxes.length === 6 && onDisk(F) === 'b,c,d,e,g,mine,more,one' && leftOver() === '' && Date.now() - at >= 1000, `${stub.boxes.length} ${onDisk(F)} [${leftOver()}] ${Date.now() - at} ms`);
    } else if (step === 'system-end-saving') {
      // ---- the system ends the app while a closing window waits for a save ----
      await open(F);
      await draw('mine', 640);
      check('a file is opened and changed; the change is kept by the app, not saved', await keptWith('mine') && onDisk(F) === 'one', onDisk(F));
      // (Longer than the step: the save is never over.)
      gate.saveLate = 60000;
      wc.send('menu', 'save');
      await waitFor(() => gate.savesHeld === 1, 10000);
      const at = Date.now();
      win.close();
      await sleep(400);
      if (process.platform === 'win32') {
        // (Windows ends the process at some moment after it said so; until then the window is there. The page's wait is over by then.)
        win.emit('query-session-end', { reasons: ['shutdown'], preventDefault() {} });
        await sleep(3500);
        check('the system says that it ends the session while the save is waited for: nobody is asked', stub.boxes.length === 0, JSON.stringify(stub.boxes));
      }
      ending = 'system';
      afterClose = () => check('the system ends the app while a closing window waits for a save: nobody is asked, the changes are kept by the app, the file is as it was', stub.boxes.length === 0 && leftOver() === 'f.konai=mine,one' && onDisk(F) === 'one', `${stub.boxes.length} asked [${leftOver()}] ${onDisk(F)} ${Date.now() - at} ms`);
    } else if (step === 'system-end-late' || step === 'system-end-fails') {
      // ---- the system ends the app while a closing window waits, and the changes are not kept ----
      await open(F);
      await draw('mine', 640);
      check('a file is opened and changed; the change is kept by the app', await keptWith('mine'), leftOver());
      await noTimer();
      if (step === 'system-end-late') held.hold = (channel) => channel === 'work-write';
      else {
        // (The save is held, so that the window waits; the write of the work fails.)
        held.hold = (channel) => channel === 'save-file';
        held.refuse = true;
      }
      await draw('last', 840);
      if (step === 'system-end-fails') { wc.send('menu', 'save'); await waitFor(() => held.now === 1, 10000); }
      const answer = hold();
      win.close();
      await until(`window.__konaiDebug.action() === null`, 5000);
      await sleep(300);
      check('closed: the window waits, and has not asked yet', stub.boxes.length === 0 && held.now === 1, `${stub.boxes.length} ${held.now}`);
      systemEnds();
      check('the system ends the session, and the last change is not known to be kept: the person is asked about it', await waitFor(() => stub.boxes.length === 1 && stub.open === 1, 10000) && isCloseBox(stub.boxes[0]), JSON.stringify(stub.boxes));
      await sleep(3500);
      check('… and the window waits for the answer', !win.isDestroyed() && stub.open === 1);
      if (step === 'system-end-late') {
        closeBy = () => { stub.answer = 0; held.letGo(); answer(); };
        afterClose = () => check('"save": the file has the last change, and the app is gone', stub.boxes.length === 1 && onDisk(F) === 'last,mine,one' && leftOver() === '', `${stub.boxes.length} ${onDisk(F)} [${leftOver()}]`);
      } else {
        stub.answer = 2;
        answer();
        await noQuestion();
        await sleep(500);
        check('"cancel": the app stays, the change is in the drawing', !win.isDestroyed() && (await now()).texts === 'last,mine,one' && (await now()).dirty === true, JSON.stringify(await now()));
        win.close();
        check('closed again: asked again, as ever', await waitFor(() => stub.boxes.length === 2, 10000), JSON.stringify(stub.boxes));
        await noQuestion();
        await draw('since', 1040);
        systemEnds();
        check('cancelled, drawn on, and the session ends again, the write failing still: asked again, not gone', await waitFor(() => stub.boxes.length === 3 && stub.open === 0, 15000) && !win.isDestroyed(), JSON.stringify(stub.boxes));
        await noQuestion();
        held.refuse = false;
        ending = 'system';
      }
    } else if (UNKEPT.includes(step)) {
      // ---- closed, or ended by the system, with a drawing the app could not keep ----
      const isDraftBox = (box) => box?.buttons === '保存する/保存しない/キャンセル' && box.detail.includes('下書きとして残せませんでした');
      /** The `n`th question is on the screen (it stays there until answered), and the window is there. */
      const asked = async (n) => await waitFor(() => stub.boxes.length === n && stub.open === 1, 15000) && !win.isDestroyed();
      let answer = hold();
      const say = async (what) => { stub.answer = what; answer(); await noQuestion(); answer = hold(); await sleep(300); };
      if (step === 'draft-nameless') {
        held.hold = (channel) => channel === 'work-new';
        wc.send('menu', 'new');
        await waitFor(() => held.now === 1, 10000);
        await draw('mine', 640);
        win.close();
        check('× on a new drawing whose work gets no name: the person is asked', await asked(1) && isDraftBox(stub.boxes[0]), JSON.stringify(stub.boxes));
        await say(2);
        check('"cancel": the window stays, with the drawing', !win.isDestroyed() && (await now()).texts === 'mine');
        win.close();
        check('× again: asked again', await asked(2), String(stub.boxes.length));
        closeBy = () => { stub.answer = 1; answer(); };
        afterClose = () => check('"do not save": the window closes, the disk silent still; nothing is kept', stub.boxes.length === 2 && held.now > 0 && kept.works(profile).length === 0, `${stub.boxes.length} ${held.now} ${onDiskNames()}`);
      } else if (step === 'draft-fails') {
        held.refuse = true;
        await draw('mine', 640);
        win.close();
        check('× on a draft that cannot be written: the person is asked', await asked(1) && isDraftBox(stub.boxes[0]), JSON.stringify(stub.boxes));
        const to = path.join(work, 'draft-saved.konai');
        stub.nextSave = { canceled: false, filePath: to };
        closeBy = () => { stub.answer = 0; answer(); };
        afterClose = () => check('"save": the drawing is in the file chosen, and the window closes', stub.boxes.length === 1 && stub.saveAsked === 1 && onDisk(to) === 'mine', `${stub.boxes.length} ${stub.saveAsked}`);
      } else if (step === 'end-late') {
        await noTimer();
        held.hold = (channel) => channel === 'work-write';
        await draw('mine', 640);
        systemEnds();
        check('the system ends the session just after a stroke, and the write is not done: the person is asked', await asked(1) && isDraftBox(stub.boxes[0]) && held.now === 1, `${JSON.stringify(stub.boxes)} ${held.now}`);
        closeBy = () => { stub.answer = 1; answer(); };
        afterClose = () => check('"do not save": the app ends, the disk silent still; nothing is kept', stub.boxes.length === 1 && held.now === 1 && kept.works(profile).length === 0, `${stub.boxes.length} ${held.now} ${onDiskNames()}`);
      } else if (step === 'end-fails') {
        await open(F);
        await noTimer();
        held.refuse = true;
        await draw('mine', 640);
        systemEnds();
        check('the system ends the session just after a stroke, and the write fails: the person is asked', await asked(1) && isCloseBox(stub.boxes[0]), JSON.stringify(stub.boxes));
        await say(2);
        // (Closed once by the person too: × — the end of the session — "cancel" — drawn on — the end again.)
        win.close();
        await asked(2);
        systemEnds();
        await sleep(500);
        check('×, and the session ends while its question is there: one question', stub.boxes.length === 2 && stub.open === 1 && !win.isDestroyed(), String(stub.boxes.length));
        await say(2);
        await draw('more', 840);
        systemEnds();
        check('cancelled, drawn on, and the session ends again: asked again', await asked(3) && (await now()).texts === 'mine,more,one', String(stub.boxes.length));
        await say(2);
        held.refuse = false;
        ending = 'system';
        afterClose = () => check('… and once it can be written: the changes are kept, whole', leftOver() === 'f.konai=mine,more,one' && onDisk(F) === 'one', `[${leftOver()}] ${onDisk(F)}`);
      } else if (step === 'end-picture') {
        slowDisk.noPictures = true;
        await open(F);
        await draw('mine', 640);
        check('a drawing with a picture is changed; the drawing is written, its picture cannot be', await keptWith('mine') && slowDisk.picturesTried > 0, String(slowDisk.picturesTried));
        await settled();
        systemEnds();
        check('the system ends the session: the person is asked', await asked(1) && isCloseBox(stub.boxes[0]), JSON.stringify(stub.boxes));
        await say(2);
        slowDisk.noPictures = false;
        ending = 'system';
        afterClose = () => { const w = kept.latest(profile); check('… and once it can be written: kept with its picture', texts(w.text) === 'mine,one' && fs.readdirSync(path.join(w.dir, 'images')).length === 1, leftOver()); };
      } else if (step === 'end-two') {
        await open(F);
        await noTimer();
        await draw('mine', 640);
        require('electron').Menu.getApplicationMenu().items[0].submenu.items.find((i) => i.label === '新しいウィンドウ').click();
        await waitFor(() => BrowserWindow.getAllWindows().length === 2, 15000);
        const win2 = BrowserWindow.getAllWindows().find((w) => w !== win), wc2 = win2.webContents;
        const until2 = async (code) => { for (const end = Date.now() + 20000; Date.now() < end; await sleep(80)) if (await wc2.executeJavaScript(code).catch(() => false)) return true; return false; };
        await until2('window.__konaiDebug?.started()');
        stub.nextOpen = { canceled: false, filePaths: [G] };
        wc2.send('menu', 'open');
        await until2(`window.__konaiDebug.state.filePath === ${JSON.stringify(G)}`);
        stub.nextOpen = null;
        await wc2.executeJavaScript(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: 240, y: 300, width: 160, height: 80, labels: { center: 'g2' } } }])`);
        // (The second window's write is done only once the first one's question is there.)
        held.refuse = (args) => args[0].sender === wc;
        held.hold = (channel, args) => channel === 'work-write' && args[0].sender === wc2;
        win.close();
        win2.close();
        await waitFor(() => held.now === 1, 10000);
        systemEnds();
        const first = await asked(1);
        held.letGo();
        check('the session ends with two windows, one of which cannot be written: that one is asked about', first && stub.boxes[0].message.includes('f.konai'), JSON.stringify(stub.boxes));
        check('… the other goes, and nothing is asked about it: its changes are kept', await waitFor(() => win2.isDestroyed(), 10000) && stub.boxes.length === 1 && leftOver().includes('g.konai=g1,g2'), `${JSON.stringify(stub.boxes)} [${leftOver()}]`);
        closeBy = () => { stub.answer = 1; answer(); };
        afterClose = () => check('"do not save": the app ends; the other\'s changes are kept still', stub.boxes.length === 1 && leftOver() === 'g.konai=g1,g2', `${stub.boxes.length} [${leftOver()}]`);
      } else if (step === 'flush-fails') {
        await draw('mine', 640);
        check('a draft is drawn in, and kept', await keptWith('mine'));
        await settled();
        // (Drawn between the page's word that it may close and its last write, which fails.)
        const send = wc.send.bind(wc);
        let last = 0;
        wc.send = (channel, ...args) => {
          if (channel !== 'flush' || last++ > 0) return send(channel, ...args);
          held.refuse = true;
          void draw('late', 840).then(() => send(channel, ...args));
        };
        win.close();
        check('drawn on as the window closes, and the last write fails: the person is asked, the window is there', await asked(1) && isDraftBox(stub.boxes[0]) && last === 1, `${JSON.stringify(stub.boxes)} ${last}`);
        await say(2);
        check('"cancel": the window stays, with the drawing', !win.isDestroyed() && (await now()).texts === 'late,mine');
        held.refuse = false;
        afterClose = () => check('… and once it can be written: closed unasked, kept', stub.boxes.length === 1 && onDiskNames().endsWith('=late,mine'), `${stub.boxes.length} ${onDiskNames()}`);
      } else {
        await open(F);
        await noTimer();
        held.refuse = true;
        held.hold = (channel) => channel === 'save-file';
        await draw('mine', 640);
        win.close();
        check('× on changes that cannot be kept: asked', await asked(1) && isCloseBox(stub.boxes[0]), JSON.stringify(stub.boxes));
        await say(0);
        check('"save", and the file does not get written: the window waits', await waitFor(() => held.now === 1, 10000) && !win.isDestroyed());
        for (let i = 0; i < 100 && stub.boxes.length < 2 && !win.isDestroyed(); i++) { win.close(); await sleep(200); }
        check('× again and again: asked anew, not closed', await asked(2), String(stub.boxes.length));
        closeBy = () => { stub.answer = 1; answer(); };
        afterClose = () => check('"do not save": the window closes, the file as it was, nothing kept', stub.boxes.length === 2 && onDisk(F) === 'one' && leftOver() === '', `${stub.boxes.length} ${onDisk(F)} [${leftOver()}]`);
      }
    } else if (step === 'drop-pictures') {
      // ---- "do not save" in one window, "cancel" in the next, while the first one's pictures are being written ----
      const pictures = () => { const w = kept.works(profile).find((k) => k.meta?.file && path.basename(k.meta.file.path) === 'f.konai' && texts(k.text).includes('after')); try { return w ? fs.readdirSync(path.join(w.dir, 'images')).length : -1; } catch { return 0; } };
      let sent = 0;
      // (The second of the three pictures waits.)
      held.hold = (channel, args) => channel === 'work-image' && args[0].sender === wc && ++sent === 2;
      await open(F);
      await draw('first', 640);
      require('electron').Menu.getApplicationMenu().items[0].submenu.items.find((i) => i.label === '新しいウィンドウ').click();
      await waitFor(() => BrowserWindow.getAllWindows().length === 2, 15000);
      const win2 = BrowserWindow.getAllWindows().find((w) => w !== win), wc2 = win2.webContents;
      const until2 = async (code) => { for (const end = Date.now() + 20000; Date.now() < end; await sleep(80)) if (await wc2.executeJavaScript(code).catch(() => false)) return true; return false; };
      await until2(`window.__konaiDebug?.started()`);
      stub.nextOpen = { canceled: false, filePaths: [G] };
      wc2.send('menu', 'open');
      await until2(`window.__konaiDebug.state.filePath === ${JSON.stringify(G)}`);
      stub.nextOpen = null;
      await wc2.executeJavaScript(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: 240, y: 300, width: 160, height: 80, labels: { center: 'g2' } } }])`);
      check('two windows with changes; the first one\'s pictures are being written: one is written, the second waits', await waitFor(() => held.now === 1, 10000) && sent === 2, `${sent} ${held.now}`);
      stub.answer = (box) => (box.message.includes('f.konai') ? 1 : 2);
      app.quit();
      await waitFor(() => stub.boxes.length === 1 && stub.open === 0, 15000);
      await noQuestion();
      // (Given up — and only then the write of the second picture is over.)
      await sleep(300);
      held.letGo();
      check('終了: "do not save" in the first window, "cancel" in the second', await waitFor(() => stub.boxes.length === 2 && stub.open === 0, 15000) && stub.boxes[0].message.includes('f.konai') && stub.boxes[1].message.includes('g.konai'), JSON.stringify(stub.boxes));
      await until2(`!window.__konaiDebug.asking()`);
      await sleep(300);
      await draw('after', 840);
      check('drawn on in the first window: its work is made anew, with all three pictures', await waitFor(() => pictures() === 3, 10000), String(pictures()));
      check('… and the one that was given up is gone', kept.works(profile).filter((w) => w.meta?.file && path.basename(w.meta.file.path) === 'f.konai').length === 1, leftOver());
      stub.answer = 1;
      win2.destroy();
      afterClose = () => check('closed, "do not save": nothing of it is kept', !leftOver().includes('f.konai'), leftOver());
    } else if (step === 'drop-twice') {
      await open(F);
      await draw('mine', 640);
      check('a file is opened and changed; the change is kept by the app', await keptWith('mine'), leftOver());
      await noTimer();
      await draw('last', 840);
      let go = () => undefined;
      slowDisk.metaHold = new Promise((r) => { go = r; });
      stub.answer = 1;
      win.close();
      check('closed while the disk is slow for the app\'s own write: asked all the same', await waitFor(() => stub.boxes.length === 1 && stub.open === 0, 10000) && slowDisk.metaHeld === 1, `${stub.boxes.length} ${slowDisk.metaHeld}`);
      await noQuestion();
      // × once more. The write is over only after the page was given up waiting for (2 s), and while the app still waits for writes (3 s more).
      closeBy = () => { win.close(); setTimeout(() => { slowDisk.metaHold = null; go(); }, 2700); };
      afterClose = () => check('"do not save", and × once more before that write is over: nothing of what was given up is kept, the file is as it was', stub.boxes.length === 1 && leftOver() === '' && kept.works(profile).length === 0 && onDisk(F) === 'one', `${stub.boxes.length} [${leftOver()}] ${kept.works(profile).length} ${onDisk(F)}`);
    } else if (step === 'name-late') {
      held.hold = (channel) => channel === 'work-new';
      wc.send('menu', 'new');
      await waitFor(() => held.now === 1, 10000);
      await draw('mine', 640);
      wc.send('menu', 'save');
      await sleep(200);
      check('a new drawing whose name does not come is drawn in and saved: no dialog yet', stub.saveAsked === 0 && (await now()).name === '', `${stub.saveAsked}`);
      win.close();
      check('closed just then: the dialog comes, the window is there', await waitFor(() => stub.saveAsked === 1, 10000) && !win.isDestroyed(), String(stub.saveAsked));
      await sleep(3000);
      check('… and stays, with the drawing', !win.isDestroyed() && (await now()).texts === 'mine', JSON.stringify(await now()));
      held.letGo();
      check('the name came: the drawing is kept as a draft', await keptWith('mine') && (await now()).name !== '', onDiskNames());
      afterClose = () => check('closed then: not asked, the draft is kept', stub.boxes.length === 0 && onDiskNames().endsWith('=mine'), onDiskNames());
    } else if (step === 'save-drawn') {
      // ---- drawn on while a save is being written, and the app is killed right after the file is written ----
      await open(F);
      await draw('mine', 640);
      check('a file is opened and changed; the change is kept by the app, not saved to the file', await keptWith('mine') && await waitFor(() => kept.noted(profile)?.dirty === true, 10000) && onDisk(F) === 'one', JSON.stringify(kept.noted(profile)));
      // The save is held up (a slow disk); meanwhile more is drawn, and kept by the app — in the same work.
      gate.saveLate = 3000;
      wc.send('menu', 'save');
      await waitFor(() => gate.savesHeld === 1, 10000);
      await draw('late', 440);
      check('drawn on while the save is held up: kept by the app before the file is written', await keptWith('late') && onDisk(F) === 'one', onDisk(F));
      // (The file is written with what the save took — and the app is gone as the page writes its work next.)
      await sleep(15000);
      check('the app was to be gone by now', false);
    } else if (step === 'save-drawn-after') {
      const s = await chosen('file:f.konai', 'drawn on while a save was written, and the app killed right after the file: what was drawn since');
      check('it is not taken for saved: it comes whole, unsaved (with no file: the file changed since the work was in step with it), and the file is as it was saved', s.dirty === true && s.texts === 'late,mine,one' && onDisk(F) === 'mine,one', `${JSON.stringify(s)} ${onDisk(F)}`);
    } else if (step === 'save-kill' || step === 'save-cut') {
      // ---- the app is killed right after a save (or in the middle of one) ----
      const word = step === 'save-kill' ? 'mine' : 'more', was = step === 'save-kill' ? 'one' : 'mine,one';
      await open(F);
      await draw(word, step === 'save-kill' ? 640 : 440);
      check('a file is opened and changed; the change is kept by the app, not saved to the file', await keptWith(word) && await waitFor(() => kept.noted(profile)?.file === F && kept.noted(profile).dirty === true, 10000) && onDisk(F) === was, JSON.stringify(kept.noted(profile)));
      // Saved — and the app is gone: before its work says that it is saved (save-kill), before the file is written (save-cut).
      if (step === 'save-cut') gate.dieAtFile = true;
      wc.send('menu', 'save');
      await sleep(15000);
      check('the app was to be gone by now', false);
    } else if (step === 'save-kill-after') {
      check('saved, and the app was killed before its work said so: the next start offers no unsaved changes — no list, a new drawing', first === null && s0.texts === '' && s0.file === null && (await listed()) === '' && leftOver() === '', `${said(first)} ${JSON.stringify(s0)} [${leftOver()}]`);
      await open(F);
      const s = await now();
      check('the file is opened as it was saved: nothing unsaved, no bar, no draft of "changes that were not saved"', s.file === F && s.dirty === false && s.texts === 'mine,one' && s.bar === '' && (await listed()) === '', `${JSON.stringify(s)} ${await listed()}`);
    } else if (step === 'save-cut-after') {
      const s = await chosen('file:f.konai', 'the app was killed before the file was written: the changes that were to be saved');
      check('they come whole with their file, unsaved; the file is as it was', s.file === F && s.dirty === true && s.texts === 'mine,more,one' && onDisk(F) === 'mine,one', `${JSON.stringify(s)} ${onDisk(F)}`);
      ending = 'system';
    } else if (step === 'close-ask') {
      check('a first start: nothing to choose from', first === null && s0.texts === '', said(first));
      await open(F);
      await draw('mine', 640);
      check('a file is opened and changed; the change is kept by the app, not saved', await keptWith('mine') && await waitFor(() => kept.noted(profile)?.dirty === true, 10000) && onDisk(F) === 'one', JSON.stringify(kept.noted(profile)));
      await choose('mine');
      wc.copy();
      await sleep(300);
      const before = await behind();
      const same = async () => JSON.stringify(await behind()) === JSON.stringify(before);
      // The window is closed: asked — and the person has not answered yet.
      let answer = hold();
      win.close();
      check('the window is closed with unsaved changes of a file: the person is asked — save, do not save, or stay', await waitFor(() => stub.boxes.length === 1 && stub.open === 1, 10000) && isCloseBox(stub.boxes[0]) && !win.isDestroyed(), JSON.stringify(stub.boxes));
      check('… and the changes are kept by the app while the question is there (an app ended now loses nothing)', leftOver() === 'f.konai=mine,one', leftOver());
      win.close();
      await sleep(500);
      check('a second × while the question is there does nothing: one question, the window is there', stub.boxes.length === 1 && !win.isDestroyed() && (await same()), JSON.stringify(stub.boxes));
      await key('Delete');
      await key('z', ['control']);
      await key('a', ['control']);
      await key('r');
      check('Delete, Ctrl+Z, Ctrl+A, a tool\'s letter while the question is there: the drawing is as it was', await same(), JSON.stringify(await behind()));
      wc.cut();
      await sleep(300);
      wc.paste();
      await sleep(500);
      check('cut and paste: nothing is cut out of the drawing, nothing pasted into it', await same(), JSON.stringify(await behind()));
      for (const name of ['undo', 'redo', 'save', 'saveAs', 'new', 'open', 'works', 'revert', 'insertImage', 'exportPng']) await menu(name);
      check('the commands of the menu do nothing meanwhile: no second question, no window that asks where to save or what to open, no list', await same() && stub.boxes.length === 1 && stub.saveAsked === 0 && (stub.openAsked ?? 0) === 1 && (await cards()) === null, `${JSON.stringify(await behind())} ${stub.boxes.length} ${stub.saveAsked} ${stub.openAsked}`);
      answer();
      await noQuestion();
      await sleep(300);
      check('cancelled: the window stays, the drawing is as it was, its changes still kept', !win.isDestroyed() && (await same()) && leftOver() === 'f.konai=mine,one' && onDisk(F) === 'one', `${JSON.stringify(await behind())} ${leftOver()}`);
      await key('r');
      check('… and the keys are the drawing\'s again', await until(`window.__konaiDebug.state.tool === 'rectangle'`, 5000), JSON.stringify(await behind()));
      await key('v');
      await until(`window.__konaiDebug.state.tool === 'selection'`, 5000);
      // Closed again, "save" — and the file cannot be written.
      stub.answer = 0;
      gate.failSave = true;
      win.close();
      await waitFor(() => stub.boxes.length === 2, 10000);
      await noQuestion();
      await sleep(500);
      check('"save", and the file cannot be written: the window stays, the drawing is unsaved as it was, nothing is lost', stub.boxes.length === 2 && !win.isDestroyed() && (await behind()).dirty === true && (await behind()).texts === 'mine,one' && leftOver() === 'f.konai=mine,one' && onDisk(F) === 'one', `${JSON.stringify(await behind())} ${leftOver()}`);
      gate.failSave = false;
      // Closed once more, "save": written, and the window goes (the end of the step).
      afterClose = () => check('"save": the file is written, and the window closes — asked once more, three times in all', stub.boxes.length === 3 && isCloseBox(stub.boxes[2]) && onDisk(F) === 'mine,one' && leftOver() === '', `${stub.boxes.length} ${onDisk(F)} ${leftOver()}`);
    } else if (step === 'close-discard') {
      check('saved at closing: nothing is offered', first === null && s0.texts === '', said(first));
      await open(F);
      await draw('gone', 840);
      check('the file is changed again; the change is kept by the app', await keptWith('gone') && await waitFor(() => kept.noted(profile)?.dirty === true, 10000), JSON.stringify(kept.noted(profile)));
      stub.answer = 1;
      const answer = hold();
      win.close();
      await waitFor(() => stub.boxes.length === 1 && stub.open === 1, 10000);
      await sleep(300);
      check('asked at closing; until the answer nothing is taken away', isCloseBox(stub.boxes[0]) && leftOver() === 'f.konai=gone,mine,one' && !win.isDestroyed(), `${JSON.stringify(stub.boxes)} ${leftOver()}`);
      afterClose = () => check('"do not save": the window closes, the changes are gone — nothing of them is kept —, and the file is as it was', stub.boxes.length === 1 && leftOver() === '' && kept.works(profile).length === 0 && onDisk(F) === 'mine,one', `${stub.boxes.length} [${leftOver()}] ${kept.works(profile).length} ${onDisk(F)}`);
      // (The window closes by that answer: given at the step's end.)
      closeBy = answer;
    } else if (step === 'close-after') {
      check('given up at closing: nothing is offered', first === null && s0.texts === '' && (await listed()) === '', `${said(first)} ${await listed()}`);
      await open(F);
      let s = await now();
      check('the file is as it was saved, and no bar speaks of changes', s.file === F && s.dirty === false && s.texts === 'mine,one' && s.bar === '', JSON.stringify(s));
      // Another program changes the file: taken in, and the drawing is linked to its file from then on.
      const d = JSON.parse(fs.readFileSync(F, 'utf8'));
      d.elements.push({ ...d.elements[0], id: 'outside-box', y: 600, labels: { center: 'outside' } });
      fs.writeFileSync(F, JSON.stringify(d));
      check('the file is changed outside: taken in, and the drawing is linked to its file (its changes are saved by themselves)', await until(`window.__konaiDebug.state.elements.some((el) => el.labels?.center === 'outside') && window.__konaiDebug.state.live?.linked === true && window.__konaiDebug.state.live.autosave === true`, 15000), JSON.stringify(await now()));
      // (The save by itself that comes a moment after a change is kept from running: only the closing can save.)
      await js(`window.__konaiDebug.state.live.saving = true`);
      await draw('auto', 1040);
      check('it is changed, and not saved yet', (await now()).dirty === true && !onDisk(F).includes('auto'), onDisk(F));
      afterClose = () => check('closed at once: the linked drawing is saved by itself once more, and nobody is asked', stub.boxes.length === 0 && onDisk(F) === 'auto,mine,one,outside' && leftOver() === '', `${stub.boxes.length} ${onDisk(F)} [${leftOver()}]`);
    } else if (step === 'system-end') {
      await open(F);
      await noTimer();
      await draw('sys', 1240);
      check('the file is changed (the autosave\'s second is kept from running: nothing of the change is kept yet)', (await now()).dirty === true && leftOver() === '', leftOver());
      // The window is closed, the question is on the screen …
      hold();
      win.close();
      check('the window is closed: asked — and the change is kept by the app before the question is put', await waitFor(() => stub.boxes.length === 1 && stub.open === 1, 10000) && await waitFor(() => leftOver() === 'f.konai=auto,mine,one,outside,sys', 5000) && onDisk(F) === 'auto,mine,one,outside', `${stub.boxes.length} [${leftOver()}]`);
      // … and the system ends the app.
      ending = 'system';
      afterClose = () => check('the system ends the app while the question is there: nobody is asked further, the app is gone, the file is as it was', stub.boxes.length === 1 && onDisk(F) === 'auto,mine,one,outside', `${stub.boxes.length} ${onDisk(F)}`);
    } else if (step === 'deaf') {
      await open(F);
      await draw('quiet', 1240);
      check('the file is changed', (await now()).dirty === true);
      // The page never hears that the window is to be closed (one that hangs, or failed to load, hears nothing):
      // the window is not kept for an answer that will not come.
      const send = win.webContents.send.bind(win.webContents);
      win.webContents.send = (channel, ...args) => { if (channel !== 'close-asked') send(channel, ...args); };
      const boxes = stub.boxes.length, at = Date.now();
      afterClose = () => check('the page does not hear that the window is closed: the window closes all the same, soon, and nobody is asked', stub.boxes.length === boxes && Date.now() - at < 9000, `${stub.boxes.length - boxes} asked, ${Date.now() - at} ms`);
    } else if (step === 'late') {
      await open(F);
      await draw('late', 1240);
      check('the file is changed, and the change is kept by the app', await keptWith('late') && await waitFor(() => kept.noted(profile)?.dirty === true, 10000));
      // The page is busy for longer than it is waited for when the window is closed: it hears that the window is
      // to close only once the window closes unasked — and asks nothing then (no question on a window that goes).
      const boxes = stub.boxes.length;
      closeBy = () => {
        void js(`(() => { const t = Date.now(); while (Date.now() - t < 3500); })()`).catch(() => undefined);
        // (Closed once the page is busy: what it is told then waits behind that.)
        setTimeout(() => win.close(), 400);
      };
      afterClose = () => check('the page hears late that the window is closed: the window closes unasked, and no question is put', stub.boxes.length === boxes, JSON.stringify(stub.boxes.slice(boxes)));
    } else if (step === 'cut') {
      await open(F);
      await draw('mine', 640);
      check('the file is changed, and the change is kept by the app', await keptWith('mine') && leftOver() === 'f.konai=mine,one', leftOver());
      await noTimer();
      await draw('last', 1040);
      // The last write gets as far as the drawing: the app is gone before its meta is put in its place.
      slowDisk.metaKills = true;
      ending = 'system';
    } else if (step === 'cut-after') {
      check('the list the start shows: the file with changes that were not saved', said(first) === 'file:f.konai', said(first));
      await esc();
      await open(F);
      const s = await now();
      check('the file is opened with its changes, the last ones too, and the bar says so', s.file === F && s.dirty === true && s.texts === 'last,mine,one' && s.barKind === 'restored', JSON.stringify(s));
      await settled();
      check('… and the file was not written', onDisk(F) === 'one' && leftOver() === 'f.konai=last,mine,one', `${onDisk(F)} [${leftOver()}]`);
      ending = 'system';
    } else if (step === 'slow') {
      await draw('a', 640);
      check('a draft is drawn in, and kept by the app', await keptWith('a'));
      const name = kept.latest(profile).meta.name;
      await draw('b', 1040);
      await keptWith('b');
      await settled();
      await noTimer();
      // The window is closed with the drawing kept, and only the view moved since: not asked; the last write takes longer than the page is waited for (2 s).
      await js('window.__konaiDebug.state.view.scrollX += 40');
      slowDisk.metaLate = 2500;
      afterClose = () => {
        const w = kept.latest(profile);
        check('the window waited for the write that was under way: nobody is asked, the work is whole — the drawing, and its meta in its place', stub.boxes.length === 0 && !!w && JSON.parse(w.text).appState.scrollX !== 0 && texts(w.text) === 'a,b' && w.meta?.name === name && name !== '' && !fs.existsSync(path.join(w.dir, 'meta.next.json')), w ? `${texts(w.text)} ${JSON.stringify(w.meta)} ${fs.readdirSync(w.dir).join(' ')}` : 'no work');
      };
    } else if (step === 'quit-cancel') {
      const liveLines = () => { try { return JSON.parse(fs.readFileSync(path.join(profile, 'live.json'), 'utf8')).drawings.map((d) => path.basename(d.file)).join(','); } catch { return '?'; } };
      await open(F);
      await draw('stay', 1240);
      check('the file is changed; the app says in its state file which drawing it has open', await keptWith('stay') && await waitFor(() => liveLines() === 'f.konai', 10000), liveLines());
      // 終了 (the menu, Ctrl+Q), and "cancel": the app stays — whole, with what a quit tidies away still there.
      stub.answer = 2;
      app.quit();
      check('終了 with unsaved changes of a file: asked', await waitFor(() => stub.boxes.length === 1, 10000) && isCloseBox(stub.boxes[0]), JSON.stringify(stub.boxes));
      await noQuestion();
      await sleep(1500);
      check('cancelled: the window stays, and the app\'s line of the state file is there as before', !win.isDestroyed() && liveLines() === 'f.konai' && (await now()).texts === 'one,stay', `${liveLines()} ${JSON.stringify(await now())}`);
      // 終了 again, "do not save": the app quits as ever — its line is taken away (the runner looks once it is gone).
      stub.answer = 1;
      closeBy = () => app.quit();
      afterClose = () => check('終了, "do not save": asked once more, and the app quits', stub.boxes.length === 2 && leftOver() === '', `${stub.boxes.length} [${leftOver()}]`);
    } else if (step === 'restored') {
      check('the list the start shows: the file with changes that were not saved', said(first) === 'file:f.konai', said(first));
      await esc();
      check('the menu\'s 保存済みの中身に戻す cannot be pressed for a drawing with no file', revertItem() === false);
      const saved = fs.readFileSync(F, 'utf8');
      await open(F);
      let s = await now();
      check('the file is opened from the menu: it comes with its changes, unsaved', s.file === F && s.dirty === true && s.texts === 'auto,mine,one,outside,sys' && s.title === '● f.konai — konai-draw', JSON.stringify(s));
      check('… and a bar says so, with 保存済みの中身に戻す and 閉じる; no message that goes by itself', s.barKind === 'restored' && s.bar === '前回、保存されなかった変更を戻しました' && s.barButtons === '保存済みの中身に戻す/閉じる' && s.toast === '', JSON.stringify(s));
      await sleep(5000);
      check('… which stays (five seconds later it is there)', (await now()).bar === '前回、保存されなかった変更を戻しました');
      check('the menu\'s 保存済みの中身に戻す can be pressed now', await waitFor(() => revertItem() === true, 5000));
      // With the focus on the bar's button, no key is the drawing's.
      await choose('sys');
      wc.copy();
      await sleep(300);
      const before = await behind();
      const same = async () => JSON.stringify(await behind()) === JSON.stringify(before);
      await js(`document.querySelector('#notice-bar [data-notice="revert"]').focus()`);
      await key('Delete');
      await key('Backspace');
      await key('z', ['control']);
      await key('a', ['control']);
      await key('r');
      wc.cut();
      await sleep(300);
      wc.paste();
      await sleep(500);
      check('with the focus on the bar\'s button: Delete, Backspace, Ctrl+Z, Ctrl+A, a tool\'s letter, cut and paste do nothing to the drawing; nobody is asked; the bar is there', await same() && stub.boxes.length === 0 && (await now()).bar !== '', JSON.stringify(await behind()));
      await key('Escape');
      check('Esc there closes the bar, and the focus is on the drawing', await until(`document.getElementById('notice-bar').hidden && document.activeElement === document.getElementById('canvas')`, 5000) && (await same()), JSON.stringify(await now()));
      // 保存済みの中身に戻す, from the menu (the bar is closed): asked first. The window closed while that question
      // is on the screen: the question stays the only one (nothing is asked over it), and the window stays.
      {
        const answer = hold();
        wc.send('menu', 'revert');
        const asked = await waitFor(() => stub.boxes.length === 1 && stub.open === 1, 10000);
        win.close();
        await sleep(1500);
        check('the window is closed while 保存済みの中身に戻す asks: that question is the only one, the window stays', asked && stub.boxes.length === 1 && stub.open === 1 && !win.isDestroyed() && (await same()), JSON.stringify([stub.boxes, stub.open]));
        answer();
        await waitFor(() => stub.open === 0, 5000);
        await sleep(300);
        stub.boxes.length = 0;
      }
      await menu('revert');
      check('保存済みの中身に戻す asks first; cancelled, nothing changes', stub.boxes.length === 1 && stub.boxes[0].message === '保存されなかった変更を捨てて、保存済みの中身に戻しますか？' && stub.boxes[0].buttons === '戻す/キャンセル' && stub.boxes[0].detail.includes('f.konai') && (await same()) && leftOver() === 'f.konai=auto,mine,one,outside,sys', JSON.stringify([stub.boxes, await behind(), leftOver()]));
      // The file is gone: not gone back to — the changes stay.
      stub.revert = 0;
      fs.renameSync(F, `${F}.away`);
      await until(`!window.__konaiDebug.state.live?.linked && document.getElementById('live-notice').textContent.includes('見つかりません')`, 10000);
      await menu('revert');
      s = await now();
      check('the file is gone: it is not gone back to — that is said, the drawing stays with its changes, and they are still kept', stub.boxes.length === 2 && stub.errors.length === 1 && stub.errors[0].includes('戻せませんでした') && stub.errors[0].includes('そのまま残っています') && s.texts === 'auto,mine,one,outside,sys' && s.dirty === true && s.file === F && leftOver() === 'f.konai=auto,mine,one,outside,sys', JSON.stringify([stub.errors, s, leftOver()]));
      fs.renameSync(`${F}.away`, F);
      await menu('revert');
      await settled();
      s = await now();
      check('answered 戻す: the drawing is the file\'s content again, saved, and that is said', stub.boxes.length === 3 && s.file === F && s.dirty === false && s.texts === 'auto,mine,one,outside' && s.title === 'f.konai — konai-draw' && s.toast === '保存済みの中身に戻しました' && s.bar === '', JSON.stringify(s));
      check('… the changes are gone from what the app keeps, the file was not written, and the menu\'s item cannot be pressed any more', leftOver() === '' && fs.readFileSync(F, 'utf8') === saved && await waitFor(() => revertItem() === false, 5000), `[${leftOver()}] ${revertItem()}`);
      await key('z', ['control']);
      check('… and there is no way back by 元に戻す (the changes were given up)', (await now()).texts === 'auto,mine,one,outside', JSON.stringify(await now()));
      await draw('again', 1440);
      check('the file is followed again: a change after that is unsaved, and the menu\'s item can be pressed', (await now()).dirty === true && await waitFor(() => revertItem() === true, 5000));
      wc.send('menu', 'save');
      await until(`window.__konaiDebug.state.dirty === false`, 15000);
    } else if (step === 'bar') {
      check('the list the start shows: the two files with changes that were not saved', said(first) === 'file:g.konai | file:f.konai', said(first));
      await esc();
      await open(F);
      let s = await now();
      check('f.konai is opened with its changes, and the bar says so', s.file === F && s.dirty === true && s.texts === 'one,two' && s.barKind === 'restored', JSON.stringify(s));
      await draw('more', 840);
      s = await now();
      check('something is drawn: the bar goes (the drawing is the person\'s as any other); the drawing is as it is', s.bar === '' && s.dirty === true && s.texts === 'more,one,two', JSON.stringify(s));
      // The next file, the changes of this one not saved.
      stub.answer = 1;
      await open(G);
      s = await now();
      check('g.konai is opened with its changes, and the bar says so', stub.asked === 1 && s.file === G && s.dirty === true && s.texts === 'gee,two' && s.barKind === 'restored', JSON.stringify(s));
      // The bar's 保存済みの中身に戻す pressed, and "cancel": nothing changes — and the keys are the drawing's again
      // (the focus is not left on the bar's button, where no key reaches the drawing).
      stub.revert = 1;
      stub.boxes.length = 0;
      await js(`(() => { const b = document.querySelector('#notice-actions button'); b.focus(); b.click(); })()`);
      await waitFor(() => stub.boxes.length === 1, 10000);
      await noQuestion();
      s = await now();
      check('the bar\'s 保存済みの中身に戻す, cancelled: the drawing and the bar are as they were, and the focus is on the drawing', stub.boxes.length === 1 && s.dirty === true && s.texts === 'gee,two' && s.barKind === 'restored' && await js(`document.activeElement === document.getElementById('canvas')`), `${JSON.stringify(s)} ${await js('document.activeElement && (document.activeElement.id || document.activeElement.tagName)')}`);
      await js(`document.getElementById('notice-close').click()`);
      s = await now();
      check('閉じる: the bar goes, and nothing else — the drawing has its changes, and the menu can still take them back', s.bar === '' && s.dirty === true && s.texts === 'gee,two' && revertItem() === true, JSON.stringify(s));
      // (Another drawing in its place: what the bar said was about the drawing before.)
      await open(F);
      s = await now();
      check('f.konai once more (its changes were given up when g.konai took its place): as saved, and no bar', stub.asked === 2 && s.file === F && s.dirty === false && s.texts === 'one' && s.bar === '', JSON.stringify(s));
    } else if (step === 'aside') {
      check('the list the start shows: the file with changes that were not saved', said(first) === 'file:f.konai', said(first));
      await esc();
      const outside = fs.readFileSync(F, 'utf8');
      await open(F);
      let s = await now();
      check('a file that changed while the app was closed is opened as it is now, saved', s.file === F && s.dirty === false && s.texts === 'one,outside' && s.title === 'f.konai — konai-draw', JSON.stringify(s));
      check('… and a bar says where the changes of the time before are: in a draft, named after the file — with a button that opens it', s.barKind === 'aside' && s.bar === 'f.konai は、閉じている間に変わっていました。前回保存されなかった変更は、下書き「f（保存されなかった変更）」に残しました' && s.barButtons === 'その下書きを開く/閉じる' && s.toast === '', JSON.stringify(s));
      await settled();
      check('they are a draft from here on, in the list — and the file\'s no more', (await listed()) === 'draft:f（保存されなかった変更）' && leftOver() === '' && await js(`window.konai.workOfFile(${JSON.stringify(F)})`) === null, `${await listed()} [${leftOver()}]`);
      check('the file was not written', fs.readFileSync(F, 'utf8') === outside);
      await draw('here', 1040);
      check('the bar stays while the file is drawn in (it says where the other changes are)', (await now()).barKind === 'aside');
      wc.send('menu', 'save');
      await until(`window.__konaiDebug.state.dirty === false`, 15000);
      await js(`document.querySelector('#notice-bar [data-notice="open-draft"]').click()`);
      check('その下書きを開く: the draft comes into the window', await until(`window.__konaiDebug.state.filePath === null && window.__konaiDebug.state.elements.some((el) => el.labels?.center === 'two')`, 15000), JSON.stringify(await now()));
      await sleep(300);
      s = await now();
      check('… the changes of the time before, with no file, unsaved, named after the file; the bar is gone; nobody was asked', s.file === null && s.dirty === true && s.texts === 'one,two' && s.title === '● f（保存されなかった変更） — konai-draw' && s.bar === '' && stub.boxes.length === 0, JSON.stringify(s));
      check('the file is as it was saved here', onDisk(F) === 'here,one,outside', onDisk(F));
    } else if (step === 'aside-after') {
      const s = await chosen('draft:f（保存されなかった変更）', 'the changes that were set aside, at the next start');
      check('they come as the draft they are', s.file === null && s.dirty === true && s.texts === 'one,two', JSON.stringify(s));
    } else if (step === 'twins' || step === 'twins-card') {
      check('the list the start shows: two works with changes of one file, the newer first', said(first) === 'file:f.konai | file:f.konai', said(first));
      if (step === 'twins') {
        await esc();
        await open(F);
      } else check('the newer one\'s card is chosen', await pick(first[0].id));
      let s = await now();
      check('the file comes with the newer changes, unsaved', s.file === F && s.dirty === true && s.texts === 'new,one' && s.title === '● f.konai — konai-draw', JSON.stringify(s));
      check('… and the bar says that the older ones are in the list of drafts', s.barKind === 'restored' && s.bar === '前回、保存されなかった変更を戻しました（それより前の変更は、下書きの一覧に残しました）' && s.barButtons === '保存済みの中身に戻す/閉じる', JSON.stringify(s));
      await settled();
      check('the older changes are a draft from here on, whole; the file has one work', (await listed()) === 'file:f.konai(open) | draft:f（保存されなかった変更）' && leftOver() === 'f.konai=new,one' && kept.works(profile).some((w) => w.meta?.file === null && w.meta.origin === 'f.konai' && texts(w.text) === 'old,one'), `${await listed()} [${leftOver()}]`);
      stub.revert = 0;
      await js(`document.querySelector('#notice-bar [data-notice="revert"]').click()`);
      check('保存済みの中身に戻す, from the bar: asked, and the drawing is the file\'s content', await until(`window.__konaiDebug.state.dirty === false && window.__konaiDebug.state.elements.length === 1`, 15000) && stub.boxes.length === 1 && (await now()).texts === 'one', JSON.stringify([stub.boxes, await now()]));
      await settled();
      check('nothing of that file\'s is left behind: the draft with the older changes is all there is', (await listed()) === 'draft:f（保存されなかった変更）' && leftOver() === '' && await js(`window.konai.workOfFile(${JSON.stringify(F)})`) === null && onDisk(F) === 'one', `${await listed()} [${leftOver()}]`);
    } else if (step === 'save-as') {
      await open(F);
      await draw('x', 640);
      check('a file is opened and changed; the change is kept by the app as that file\'s', await keptWith('x') && await waitFor(() => kept.noted(profile)?.file === F && kept.noted(profile).dirty === true, 10000), JSON.stringify(kept.noted(profile)));
      stub.nextSave = { canceled: false, filePath: G };
      wc.send('menu', 'saveAs');
      check('名前を付けて保存 under another name: the drawing is that file\'s, saved', await until(`window.__konaiDebug.state.filePath === ${JSON.stringify(G)} && window.__konaiDebug.state.dirty === false`, 15000) && onDisk(G) === 'one,x' && onDisk(F) === 'one', `${onDisk(F)} / ${fs.existsSync(G) ? onDisk(G) : 'no g'}`);
      await settled();
      check('no changes are kept for the file before', leftOver() === '' && (await listed()) === '' && await js(`window.konai.workOfFile(${JSON.stringify(F)})`) === null, `[${leftOver()}] ${await listed()}`);
      await open(F);
      const s = await now();
      check('opened, the file before is as it was saved — no changes come with it, no bar', s.file === F && s.dirty === false && s.texts === 'one' && s.bar === '' && stub.boxes.length === 0, JSON.stringify(s));
    } else if (step === 'other-case') {
      // Windows: a path in letters of another case names the same file.
      const other = path.join(path.dirname(F).toUpperCase(), 'F.KONAI');
      check('the path in other letters is another text, and the same file', other !== F && fs.existsSync(other), other);
      await esc();
      stub.nextOpen = { canceled: false, filePaths: [other] };
      await menu('open');
      stub.nextOpen = null;
      await until(`window.__konaiDebug.state.filePath !== null`, 15000);
      await sleep(300);
      const s = await now();
      check('opened by that path, the file comes with its changes that were not saved, and the bar says so', s.file !== null && s.file.toLowerCase() === F.toLowerCase() && s.dirty === true && s.texts === 'one,two' && s.barKind === 'restored', JSON.stringify(s));
      wc.send('menu', 'save');
      await until(`window.__konaiDebug.state.dirty === false`, 15000);
      check('saved: the file has them', onDisk(F) === 'one,two', onDisk(F));
    }
  } else if (step === 'thumbs') {
    // ---- a draft's small picture (thumb.png): put beside it when it is left; its card shows it ----
    const PNG = 'data:image/png;base64,';
    const thumbOf = (id) => { try { return fs.readFileSync(path.join(profile, 'works', id, 'thumb.png')); } catch { return null; } };
    const isPng = (data) => !!data && data.length > 8 && data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
    const inFolder = (id) => fs.readdirSync(path.join(profile, 'works', id)).sort().join(' ');
    check('a first start: nothing to choose from', first === null && s0.texts === '', said(first));
    await draw('a', 240);
    check('a draft is drawn in, and kept — with no small picture while it is open', await keptWith('a') && thumbOf(kept.latest(profile).id) === null, inFolder(kept.latest(profile).id));
    const one = (await now()).work;
    await newNamed('無題 2');
    await settled();
    // (The picture comes a moment after the draft is let go of: nothing waits for it.)
    check('新規: the draft that was left has its small picture beside it (thumb.png, a PNG)', await waitFor(() => isPng(thumbOf(one)), 10000) && onDiskNames() === '無題 1=a', inFolder(one));
    // The next one's picture cannot be put in its place: the draft is left all the same, whole, and nothing waits.
    await draw('b', 240);
    await keptWith('b');
    const two = (await now()).work;
    slowDisk.thumb = 'fails';
    await newNamed('無題 3');
    await settled();
    const tried = await waitFor(() => slowDisk.thumbTried > 0, 10000);
    slowDisk.thumb = '';
    check('a picture that cannot be written: the draft is left and kept as ever, with no picture and nothing left beside it; the new drawing is there', tried && onDiskNames() === '無題 1=a / 無題 2=b' && await waitFor(() => inFolder(two) === 'drawing.konai meta.json', 5000) && (await now()).title === '無題 3 — konai-draw', `${onDiskNames()} [${inFolder(two)}] ${(await now()).title}`);
    // The card shows the picture that is kept (another PNG is put in its place here: what the card shows is the file, not a drawing made anew) …
    const other = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    fs.writeFileSync(path.join(profile, 'works', one, 'thumb.png'), other);
    await openList();
    const shown = (id) => js(`(() => { const i = document.querySelector('.wk-card[data-work="${id}"] img.wk-thumb'); return i ? { made: i.dataset.made ?? '', src: i.getAttribute('src') ?? '' } : null; })()`);
    check('the list: the card of a draft with a small picture shows that picture', await until(`document.querySelector('.wk-card[data-work="${one}"] img.wk-thumb')?.dataset.made === 'yes'`, 15000) && (await shown(one)).src === PNG + other.toString('base64'), JSON.stringify(await shown(one)).slice(0, 200));
    // … and one with none is drawn from its drawing, as before.
    check('… and the card of a draft with none is drawn from its drawing', await until(`document.querySelector('.wk-card[data-work="${two}"] img.wk-thumb')?.dataset.made === 'yes'`, 15000) && (await shown(two)).src.startsWith(PNG) && (await shown(two)).src !== (await shown(one)).src, JSON.stringify(await shown(two)).slice(0, 200));
    check('the draft with no picture is chosen', await pick(two) && (await now()).texts === 'b', JSON.stringify(await now()));
    // Drawn on, the picture of the draft as it was is gone with the next write (there was none here: one is put, as a window that closed left it).
    fs.writeFileSync(path.join(profile, 'works', two, 'thumb.png'), other);
    await draw('c', 640);
    check('drawn on: the picture of the drawing as it was is taken away with the write of the new one', await keptWith('c') && await waitFor(() => thumbOf(two) === null, 10000), inFolder(two));
    // The window is closed, and its picture never gets to its place (a disk that does not answer): the window goes
    // as soon as the draft is kept, and the draft is whole.
    await draw('d', 1040);
    slowDisk.thumb = 'hangs';
    let at = 0, goneAt = 0;
    win.on('closed', () => { goneAt = Date.now(); });
    closeBy = () => { at = Date.now(); win.close(); };
    afterClose = () => {
      const w = kept.works(profile).find((k) => k.id === two);
      check('closed while the picture cannot be written: the window goes within the time it always had, and the draft is kept whole', Date.now() - at < 7000 && !!w && texts(w.text) === 'b,c,d' && w.meta?.name === '無題 2', `${Date.now() - at} ms ${w ? `${texts(w.text)} ${JSON.stringify(w.meta)}` : 'no work'}`);
      // (Counted from when the drawing is kept: that is waited for.)
      check('… at once when the draft is kept: the picture is not waited for', goneAt > 0 && goneAt - slowDisk.metaAt < 1300, `${goneAt - slowDisk.metaAt} ms after the draft was kept, ${goneAt - at} ms after ×`);
    };
  } else if (step === 'thumbs-after') {
    // ---- … and when its window closes ----
    check('the list at the start: both drafts', said(first) === 'draft:無題 2 | draft:無題 1', said(first));
    const two = first?.[0]?.id;
    check('the draft whose picture was never written is chosen', !!two && await pick(two) && (await now()).texts === 'b,c,d', JSON.stringify(await now()));
    afterClose = () => {
      let png = null;
      try { png = fs.readFileSync(path.join(profile, 'works', two, 'thumb.png')); } catch { /* said below */ }
      check('the window is closed: the draft has its small picture beside it', !!png && png.subarray(0, 8).toString('hex') === '89504e470d0a1a0a', fs.readdirSync(path.join(profile, 'works', two)).join(' '));
    };
  } else if (step === 'rename') {
    // ---- a draft is given a name in the list; the window that has it open says so; the name at the top left opens the list ----
    check('the list at the start: both drafts', said(first) === 'draft:無題 2 | draft:無題 1', said(first));
    const [two, one] = (first ?? []).map((c) => c.id);
    const metaName = (id) => kept.works(profile).find((w) => w.id === id)?.meta?.name;
    /** 名前を変える of the card of `id` in the page `run` reaches: `name` is typed, and `how` ends it ('Enter', 'Escape'). */
    const nameIt = async (run, id, name, how) => {
      await run(`document.querySelector('[data-work-rename="${id}"]').click()`);
      await run(`(() => { const i = document.querySelector('[data-work-name="${id}"]'); i.value = ${JSON.stringify(name)}; i.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(how)}, bubbles: true, cancelable: true })); })()`);
    };
    const cardName = (run, id) => run(`document.querySelector('.wk-card[data-work="${id}"] .wk-name')?.textContent ?? null`);
    const named = (run, id, name) => (async () => { for (const end = Date.now() + 10000; ;) { if (await run(`!document.querySelector('[data-work-name="${id}"]')`).catch(() => false) && await cardName(run, id) === name) return true; if (Date.now() > end) return false; await sleep(80); } })();
    check('a draft\'s card has 名前を変える; pressed, its name is there to be typed over', await js(`(() => { document.querySelector('[data-work-rename="${one}"]').click(); const i = document.querySelector('[data-work-name="${one}"]'); const ok = !!i && i.value === '無題 1' && document.activeElement === i; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return ok; })()`));
    check('Esc there leaves the name — and the list, which stays', await named(js, one, '無題 1') && (await cards()) !== null && metaName(one) === '無題 1', `${await cardName(js, one)} ${said(await cards())}`);
    await nameIt(js, one, '構成図', 'Enter');
    check('a name is typed, Enter: the card bears it, and so does the draft where the app keeps it', await named(js, one, '構成図') && await waitFor(() => metaName(one) === '構成図', 5000) && said(await cards()) === 'draft:無題 2 | draft:構成図', `${said(await cards())} ${metaName(one)}`);
    await nameIt(js, one, '   ', 'Enter');
    check('an empty name: the draft keeps the one it has', await named(js, one, '構成図') && metaName(one) === '構成図', `${await cardName(js, one)} ${metaName(one)}`);
    await nameIt(js, one, '\u200b\u3000\u200d', 'Enter');
    check('a name of nothing that can be seen (blanks, letters of no width): the draft keeps the one it has', await named(js, one, '構成図') && metaName(one) === '構成図', `${JSON.stringify(await cardName(js, one))} ${JSON.stringify(metaName(one))}`);
    check('chosen, the draft comes under its name: the title and the top left', await pick(one) && (await now()).title === '● 構成図 — konai-draw' && await js(`document.getElementById('doc-name-text').textContent`) === '構成図', JSON.stringify(await now()));
    // Another window's list gives the open draft another name: the window that has it open says so at once.
    require('electron').Menu.getApplicationMenu().items[0].submenu.items.find((i) => i.label === '新しいウィンドウ').click();
    await waitFor(() => BrowserWindow.getAllWindows().length === 2, 15000);
    const win2 = BrowserWindow.getAllWindows().find((w) => w !== win), wc2 = win2.webContents;
    wc2.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') problems.push(`window 2 ${e.level}: ${e.message}`); });
    const js2 = (code) => wc2.executeJavaScript(code);
    const until2 = async (code, ms = 10000) => { const end = Date.now() + ms; for (;;) { if (await js2(code).catch(() => false)) return true; if (Date.now() > end) return false; await sleep(80); } };
    check('a second window: its list has the draft the first has open', await until2(`!document.getElementById('works-window').hidden && !!document.querySelector('.wk-card[data-work="${one}"][data-open]')`, 30000), await js2('document.title').catch(() => '?'));
    await nameIt(js2, one, '全体図', 'Enter');
    check('named there: the window that has it open says so — its title and its top left —, and its drawing is as it was', await named(js2, one, '全体図') && await until(`document.title === '● 全体図 — konai-draw' && document.getElementById('doc-name-text').textContent === '全体図'`, 10000) && (await now()).texts === 'a' && (await now()).name === '全体図', JSON.stringify(await now()));
    check('a file\'s name is not this list\'s to change: no card of a file\'s work has 名前を変える, and such a work is not renamed', await js2(`window.konai.workRename('01JGQ2X4ABCDEFGHJKMNPQRSTV', 'x')`) === null && await js2(`document.querySelectorAll('.wk-card[data-kind="file"] [data-work-rename]').length`) === 0);
    await draw('more', 640);
    check('drawn on in the window that has it open: it is kept by its new name', await keptWith('more') && await waitFor(() => metaName(one) === '全体図', 10000), String(metaName(one)));
    win2.close();
    await waitFor(() => BrowserWindow.getAllWindows().length === 1, 15000);
    // The name at the top left, pressed: the list of drafts.
    const key = async (keyCode) => { wc.sendInputEvent({ type: 'keyDown', keyCode }); if (keyCode.length === 1) wc.sendInputEvent({ type: 'char', keyCode }); wc.sendInputEvent({ type: 'keyUp', keyCode }); await sleep(150); };
    const press = async (x, y, to = null) => {
      const ev = (type, px, py) => wc.sendInputEvent({ type, x: Math.round(px), y: Math.round(py), button: 'left', clickCount: 1 });
      ev('mouseMove', x, y);
      ev('mouseDown', x, y);
      if (to) for (let i = 1; i <= 4; i++) { wc.sendInputEvent({ type: 'mouseMove', x: Math.round(x + (to[0] - x) * i / 4), y: Math.round(y + (to[1] - y) * i / 4), button: 'left', modifiers: ['leftButtonDown'] }); await sleep(40); }
      ev('mouseUp', ...(to ?? [x, y]));
    };
    const listShown = () => js(`!document.getElementById('works-window').hidden`);
    // (The name is shown only where the row has room for it: a window on a small screen — a runner's — has none, and there is nothing to press.)
    if (await js(`document.getElementById('doc-name').hidden`)) { win.setContentSize(1400, 800); await until(`!document.getElementById('doc-name').hidden`, 3000); }
    if (await js(`document.getElementById('doc-name').hidden`)) console.log(`     (the name has no room in this window — ${win.getContentSize().join('x')}: its press is not looked at here)`);
    else {
      const [nx, ny] = await js(`(() => { const r = document.getElementById('doc-name-text').getBoundingClientRect(); return [(r.left + r.right) / 2, (r.top + r.bottom) / 2]; })()`);
      const tip = await js(`document.getElementById('doc-name').dataset.tip`);
      // (With something chosen, and a tool that draws: the press is the name's all the same.)
      await js(`document.getElementById('canvas').focus()`);
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'r' });
      wc.sendInputEvent({ type: 'char', keyCode: 'r' });
      wc.sendInputEvent({ type: 'keyUp', keyCode: 'r' });
      await until(`window.__konaiDebug.state.tool === 'rectangle'`, 5000);
      await js(`(() => { const d = window.__konaiDebug; d.select([d.state.elements[0].id]); })()`);
      await press(nx, ny);
      check('the name at the top left is pressed — a box chosen, a tool that draws in hand: the list of drafts, with the open drawing in it; the drawing and what is chosen are as they were, the tooltip too', await until(`!document.getElementById('works-window').hidden`, 10000) && said(await cards()) === 'draft:全体図(open) | draft:無題 2' && await js(`window.__konaiDebug.state.selectedIds.size`) === 1 && (await now()).count === 2 && await js(`document.getElementById('doc-name').dataset.tip`) === tip && tip.includes('全体図'), `${said(await cards())} ${JSON.stringify(await now())}`);
      await esc();
      check('Esc: the drawing is as it was', (await now()).texts === 'a,more' && (await now()).work === one, JSON.stringify(await now()));
      // A double click on the name: the second press falls on the list that the first one opened, and does not close it.
      const down = (clickCount) => { for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x: Math.round(nx), y: Math.round(ny), button: 'left', clickCount }); };
      wc.sendInputEvent({ type: 'mouseMove', x: Math.round(nx), y: Math.round(ny) });
      down(1);
      const opened = await until(`!document.getElementById('works-window').hidden`, 10000);
      down(2);
      await sleep(600);
      check('the name is double-clicked: the list of drafts is shown, and stays', opened && await listShown() && (await now()).work === one, String(await listShown()));
      // (A press beside the list — a click of its own — closes it, as before.)
      await press(nx, ny);
      check('… a single press beside the list closes it', await until(`document.getElementById('works-window').hidden`, 5000));
      // By the keyboard: Tab from the drawing reaches the name, Enter presses it.
      await js(`document.getElementById('canvas').focus()`);
      await key('Tab');
      const reached = await js(`document.activeElement?.id`);
      await key('Enter');
      check('Tab from the drawing reaches the name, and Enter there shows the list of drafts — the drawing is as it was (the key was not the drawing\'s)', reached === 'doc-name-text' && await until(`!document.getElementById('works-window').hidden`, 10000) && (await now()).count === 2 && await js(`document.getElementById('text-editor').hidden`), `${reached} ${await listShown()} ${JSON.stringify(await now())}`);
      await esc();
    }
  } else if (step === 'prefs-late') {
    // ---- the preferences asked to be saved as the window closes are written before the app is gone ----
    await draw('a', 240);
    const asked = gate.prefsAsked;
    const onDiskLocked = () => { try { return JSON.parse(fs.readFileSync(path.join(profile, 'prefs.json'), 'utf8')).toolLocked; } catch { return undefined; } };
    slowDisk.prefsLate = 1500;
    await js(`(() => { const d = window.__konaiDebug; d.state.toolLocked = true; void d.savePrefs(); })()`);
    check('the page asks for its preferences to be saved (the disk is slow: they are not written yet)', await waitFor(() => gate.prefsAsked > asked, 10000) && onDiskLocked() !== true, String(gate.prefsAsked - asked));
    afterClose = () => {
      let prefs = null;
      try { prefs = JSON.parse(fs.readFileSync(path.join(profile, 'prefs.json'), 'utf8')); } catch { /* said below */ }
      check('the window is closed at once: it waits for that write, and the preferences are there when the app is gone', prefs?.toolLocked === true && !fs.existsSync(path.join(profile, 'prefs.json.tmp')), JSON.stringify(prefs && { toolLocked: prefs.toolLocked }));
    };
  } else if (step === 'recent' || step === 'recent-after') {
    await require('./recent.cjs')({ step, win, js, until, waitFor, check, profile, stub, sleep, draw, menu, first, now, esc, openList, onDisk, work });
  } else if (step.startsWith('md-')) {
    await require('./mermaidDraft.cjs')({
      step, win, js, until, waitFor, check, kept, profile, stub, held, slowDisk, sleep, noPause, draw, menu, first, said, pick, drop, now, esc, onDisk, F, work,
      end: (how) => { ending = how.ending ?? ending; closeBy = how.closeBy ?? null; afterClose = how.afterClose ?? null; },
      // Killed: what was checked is said first.
      gone: async () => { console.log(`END ${failures.length} failed`); await die(); },
    });
  } else if (step.startsWith('connect')) {
    await require('./connect.cjs')({ step, win, js, until, waitFor, check, profile, sleep });
  } else if (step === 'settings') {
    await require('./settings.cjs')({ win, js, until, waitFor, check, profile, sleep, problems });
  } else if (step === 'windows') {
    // ---- two windows: each has its drawing and its work; a work is open in one window ----
    check('a first start: nothing to choose from', first === null && s0.texts === '', said(first));
    await draw('one', 240);
    check('something is drawn in the first window: kept as a draft', await keptWith('one') && (await now()).title === '● 無題 1 — konai-draw', onDiskNames());
    const one = await js('window.__konaiDebug.workId()');
    require('electron').Menu.getApplicationMenu().items[0].submenu.items.find((i) => i.label === '新しいウィンドウ').click();
    await waitFor(() => BrowserWindow.getAllWindows().length === 2, 15000);
    const win2 = BrowserWindow.getAllWindows().find((w) => w !== win);
    check('ファイル → 新しいウィンドウ: a second window', !!win2, String(BrowserWindow.getAllWindows().length));
    const wc2 = win2.webContents;
    wc2.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') problems.push(`window 2 ${e.level}: ${e.message}`); });
    const js2 = (code) => wc2.executeJavaScript(code);
    const until2 = async (code, ms = 10000) => { const end = Date.now() + ms; for (;;) { if (await js2(code).catch(() => false)) return true; if (Date.now() > end) return false; await sleep(80); } };
    const cards2 = () => js2(`(() => { const w = document.getElementById('works-window'); if (w.hidden) return null; return [...w.querySelectorAll('.wk-card')].map((c) => ({ id: c.dataset.work, kind: c.dataset.kind, open: c.dataset.open === 'yes', name: c.querySelector('.wk-name').textContent, dropOff: c.querySelector('.wk-drop').disabled })); })()`);
    check('its start is over: a new drawing, 無題 2 — the draft open in the first window is not offered (no list)', await until2(`window.__konaiDebug?.started() && document.title === '無題 2 — konai-draw'`, 30000) && (await cards2()) === null, `${await js2('document.title').catch(() => '?')} ${said(await cards2())}`);
    wc2.send('menu', 'works');
    await until2(`!document.getElementById('works-window').hidden`, 10000);
    let list2 = await cards2();
    check('its list of drafts: the first window\'s draft, marked as open — and not to be thrown away', said(list2) === 'draft:無題 1(open)' && list2[0].dropOff === true, JSON.stringify(list2));
    const tried = await js2(`Promise.all([window.konai.workRead(${JSON.stringify(one)}), window.konai.workWrite(${JSON.stringify(one)}, '{}', { file: null, dirty: true, seen: null, touched: true, changed: true }), window.konai.workDiscard(${JSON.stringify(one)}), window.konai.workThrowAway(${JSON.stringify(one)})])`);
    check('the second window can neither read, write nor take away the work the first has open; nobody is asked', JSON.stringify(tried) === '[null,false,false,false]' && stub.boxes.length === 0 && (await now()).texts === 'one' && onDiskNames() === '無題 1=one', `${JSON.stringify(tried)} ${onDiskNames()}`);
    // Nor give it a small picture (work-thumb-put): that is the holder's — which can.
    const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    const thumb = () => fs.existsSync(path.join(profile, 'works', one, 'thumb.png'));
    const put2 = await js2(`window.konai.workThumbPut(${JSON.stringify(one)}, ${JSON.stringify(PNG)})`);
    check('the second window cannot put a small picture beside the work the first has open', put2 === false && !thumb(), `${put2} ${thumb()}`);
    const put1 = await js(`window.konai.workThumbPut(${JSON.stringify(one)}, ${JSON.stringify(PNG)})`);
    check('… the window that has it open can (the same picture)', put1 === true && thumb(), `${put1} ${thumb()}`);
    wc2.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    wc2.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    await until2(`document.getElementById('works-window').hidden`, 10000);
    await js2(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: 240, y: 300, width: 160, height: 80, labels: { center: 'two' } } }])`);
    check('something is drawn in the second window: a draft of its own, 無題 2 — the first window\'s is as it was', await waitFor(() => onDiskNames() === '無題 1=one / 無題 2=two', 15000) && (await now()).texts === 'one', onDiskNames());
    await draw('more', 640);
    check('drawn on in the first window: each window writes its own work', await waitFor(() => onDiskNames() === '無題 1=more,one / 無題 2=two', 15000), onDiskNames());
    const two = await js2('window.__konaiDebug.workId()');
    win2.close();
    check('the second window is closed: nobody is asked, the app stays with the first', await waitFor(() => BrowserWindow.getAllWindows().length === 1, 15000) && stub.boxes.length === 0 && !win.isDestroyed(), String(BrowserWindow.getAllWindows().length));
    check('its draft is kept', onDiskNames() === '無題 1=more,one / 無題 2=two', onDiskNames());
    await openList();
    check('the first window\'s list: its own draft as the open one, and the other window\'s — open no more', said(await cards()).split(' | ').sort().join(' | ') === 'draft:無題 1(open) | draft:無題 2', said(await cards()));
    check('chosen, the draft of the window that was closed comes into this one', await pick(two) && (await now()).texts === 'two', JSON.stringify(await now()));
    await settled();
    check('both drafts are as they were left', onDiskNames() === '無題 1=more,one / 無題 2=two', onDiskNames());
    // A third window, on a slow disk: its new draft's first write is still under way when the window is gone (the meta
    // is held; × asks — "cancel" —, then the window dies). What was written is a draft, kept — not taken away with the window.
    require('electron').Menu.getApplicationMenu().items[0].submenu.items.find((i) => i.label === '新しいウィンドウ').click();
    await waitFor(() => BrowserWindow.getAllWindows().length === 2, 15000);
    const win3 = BrowserWindow.getAllWindows().find((w) => w !== win), wc3 = win3.webContents;
    const until3 = async (code, ms = 10000) => { const end = Date.now() + ms; for (;;) { if (await wc3.executeJavaScript(code).catch(() => false)) return true; if (Date.now() > end) return false; await sleep(80); } };
    await until3(`!document.getElementById('works-window').hidden`, 30000);
    await wc3.executeJavaScript(`document.getElementById('works-new').click()`);
    check('a third window, a new drawing chosen in its list: 無題 3', await until3(`window.__konaiDebug?.started() && document.title === '無題 3 — konai-draw'`, 30000), await wc3.executeJavaScript('document.title'));
    let go = () => undefined;
    slowDisk.metaHold = new Promise((r) => { go = r; });
    await wc3.executeJavaScript(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: 240, y: 300, width: 160, height: 80, labels: { center: 'three' } } }])`);
    await waitFor(() => onDiskNames().includes('=three'), 15000);
    win3.close();
    check('× while its first write is under way: asked, and cancelled, the window stays', await waitFor(() => stub.boxes.length === 1 && stub.open === 0, 15000) && !win3.isDestroyed(), JSON.stringify(stub.boxes));
    win3.destroy();
    check('the window is gone without the write', await waitFor(() => BrowserWindow.getAllWindows().length === 1, 15000) && !onDiskNames().includes('無題 3=three'), onDiskNames());
    slowDisk.metaHold = null;
    go();
    check('the draft it wrote is kept, with its name, once the write is over', await waitFor(() => onDiskNames() === '無題 1=more,one / 無題 2=two / 無題 3=three', 15000), onDiskNames());
    await sleep(1000);
    check('and stays', onDiskNames() === '無題 1=more,one / 無題 2=two / 無題 3=three', onDiskNames());
  } else if (step === 'draw-on') {
    await noPause();
    await js(`(() => { let n = 0; window.__drawing = setInterval(() => window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: 240 + (n % 8) * 20, y: 300, width: 160, height: 80, labels: { center: 'n' + n++ } } }]), 200); })()`);
    const drawn = () => (kept.latest(profile)?.meta ? JSON.parse(kept.latest(profile).text).elements.length : 0);
    check('drawn on and on without a pause: the drawing is kept all the same', await waitFor(() => drawn() > 0), String(drawn()));
    const before = drawn();
    check('… and again, while the drawing goes on', await waitFor(() => drawn() > before), `${before} ${drawn()}`);
    await js(`clearInterval(window.__drawing)`);
  } else if (step === 'elsewhere') {
    // ---- a file's changes the app kept (its work, in the list), and that file open in another window: the work is not read into this one ----
    const ONE = '01JGQ2X4ABCDEFGHJKMNPQRSTV';
    check('the start offers the changes the app kept of f.konai', said(first).includes('f.konai'), said(first));
    await esc();
    await until(`document.getElementById('works-window').hidden`, 5000);
    require('electron').Menu.getApplicationMenu().items[0].submenu.items.find((i) => i.label === '新しいウィンドウ').click();
    await waitFor(() => BrowserWindow.getAllWindows().length === 2, 15000);
    const win2 = BrowserWindow.getAllWindows().find((w) => w !== win), wc2 = win2.webContents;
    const until2 = async (code, ms = 10000) => { const end = Date.now() + ms; for (;;) { if (await wc2.executeJavaScript(code).catch(() => false)) return true; if (Date.now() > end) return false; await sleep(80); } };
    await until2(`!document.getElementById('works-window').hidden`, 30000);
    await wc2.executeJavaScript(`document.getElementById('works-new').click()`);
    await until2(`window.__konaiDebug?.started() && document.getElementById('works-window').hidden`, 30000);
    // The second window's own drawing is saved to f.konai — the file is that window's now, with a work of its own.
    await wc2.executeJavaScript(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: 240, y: 300, width: 160, height: 80, labels: { center: 'other' } } }])`);
    stub.nextSave = { canceled: false, filePath: F };
    wc2.send('menu', 'saveAs');
    const there = await until2(`window.__konaiDebug.state.filePath === ${JSON.stringify(F)} && !window.__konaiDebug.state.dirty`, 15000);
    stub.nextSave = null;
    check('f.konai is the second window\'s drawing, saved', there && texts(fs.readFileSync(F, 'utf8')) === 'other', await wc2.executeJavaScript('document.title'));
    const held = await wc2.executeJavaScript('window.__konaiDebug.workId()');
    // (The changes the app kept of the file as it was are in the list still, nobody's: not read into a window while the file is open in another.)
    const got = await js(`Promise.all([window.konai.workRead(${JSON.stringify(ONE)})])`);
    check('its kept changes are not read into the first window (the file is open in the other one), which stays as it is', JSON.stringify(got) === '[null]' && held !== ONE && (await now()).file === null && (await now()).texts === '', `${JSON.stringify(got?.map((g) => g && { ...g, text: undefined }))?.slice(0, 500)} second holds ${held} ${JSON.stringify(await now())}`);
    win2.close();
    await waitFor(() => BrowserWindow.getAllWindows().length === 1, 15000);
  } else check(`a step named ${step}`, false);

  // (old-blocked: the failed start is written to the console, and nothing else.)
  const unexpected = step === 'old-blocked' ? problems.filter((p) => !p.includes('the start failed')) : problems;
  check('the page reported no errors or warnings', unexpected.length === 0, unexpected.join(' | '));
  if (unexpected.length) console.log(`PROBLEMS ${unexpected.join(' | ')}`);
  // The end. A person closing the window: where a file's drawing has unsaved changes they are asked (the step
  // says what they answer); else the page writes its work, the window goes and the app quits. The system ending
  // the app: nobody is asked; the page writes, the app is gone, the changes are kept.
  const boxes = stub.boxes.length;
  const atEnd = () => {
    try {
      afterClose?.();
      if (ending === 'system') check('the system ends the app: nobody is asked', stub.boxes.length === boxes, JSON.stringify(stub.boxes.slice(boxes)));
      if (quit.begun) check('the app quits: no write of the state file is begun then (it would leave its temporary file behind)', quit.lateWrites.length === 0, quit.lateWrites.join(' '));
    } catch (err) {
      check('what the step looks at once the window is gone', false, String(err && err.stack || err));
    }
    console.log(`END ${failures.length} failed`);
    app.exit(failures.length ? 1 : 0);
  };
  // (Looked at a turn later: a write the quit asked for would have begun by then.)
  app.on('will-quit', (e) => { e.preventDefault(); setImmediate(atEnd); });
  if (ending === 'system') endBySystem(win, atEnd);
  else if (closeBy) closeBy();
  else win.close();
  await sleep(15000);
  console.log('FAIL the window did not close');
  app.exit(1);
}).catch((err) => {
  console.log(`FAIL the works check crashed — ${err && err.stack ? err.stack.split('\n').slice(0, 3).join(' ') : err}`);
  app.exit(1);
});
