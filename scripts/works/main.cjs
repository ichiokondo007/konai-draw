// The works check (scripts/works-check.mjs): one start of the real app per step. A step looks at what came back
// from what the runner put in its data folder (the autosave of an older konai-draw, a work as a start before left
// it), does its part, and closes the window as a person does — or is killed. What lies in the data folder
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
const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const step = process.env.KONAI_STEP, profile = process.env.KONAI_PROFILE, work = process.env.KONAI_WORKS_WORK;
if (!step || !profile || !work) throw new Error('KONAI_STEP, KONAI_PROFILE and KONAI_WORKS_WORK are required');
app.setPath('userData', profile);
// "Unsaved changes": answered with `answer` (2: cancelled), and counted. 捨てる in the list of drafts: answered
// with `drop` (0: 捨てる, 1: キャンセル). What each window said is kept (`boxes`).
const stub = { nextSave: null, nextOpen: null, saveAsked: 0, asked: 0, answer: 2, drop: 1, boxes: [] };
dialog.showMessageBox = async (...args) => {
  const box = args.at(-1) ?? {};
  stub.boxes.push({ message: box.message ?? '', detail: box.detail ?? '', buttons: (box.buttons ?? []).join('/') });
  if ((box.buttons ?? [])[0] === '捨てる') return { response: stub.drop };
  stub.asked++;
  return { response: stub.answer };
};
dialog.showOpenDialog = async () => { stub.openAsked = (stub.openAsked ?? 0) + 1; return stub.nextOpen ?? { canceled: true, filePaths: [] }; };
dialog.showSaveDialog = async () => { stub.saveAsked++; return stub.nextSave ?? { canceled: true }; };
dialog.showErrorBox = () => undefined;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// What the page asks for about its works, in order, with the step's own marks (`calls`).
// switching: a picture's write is held until the step lets it go (`held`: how many wait).
// unsaved-kill, switch-kill: once the step says so (`deadly`), the app is gone — as one that is killed — in the
// moment the page asks for the first thing of the next drawing (a work for it): nothing of that is ever done.
const gate = { held: 0, open: null, wait: null, calls: [], deadly: false };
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
const kept = require('../noted.cjs');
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
  await sleep(300);
  const now = () => js(`(() => { const d = window.__konaiDebug, s = d.state; return { file: s.filePath, dirty: s.dirty, title: document.title, texts: s.elements.map((el) => el.labels?.center).filter(Boolean).sort().join(','), pictures: Object.keys(d.images.files()).sort().join(','), work: d.workId(), name: d.workName(), count: s.elements.length, toast: document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent }; })()`);
  const draw = async (word, x) => { await js(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: ${x}, y: 300, width: 160, height: 80, labels: { center: ${JSON.stringify(word)} } } }])`); await sleep(150); };
  /** A menu command, waited for until it has run to its end. */
  const menu = async (name) => { const done = await js('window.__konaiDebug.menuDone()'); wc.send('menu', name); await until(`window.__konaiDebug.menuDone() > ${done}`, 20000); await sleep(150); };
  /** What the page asked of the works so far is done (the last write of a drawing that was left, a work taken away). */
  const settled = () => js('window.__konaiDebug.flushWork().then(() => true)');
  /** The drawing the app keeps by itself, once it holds `word` (the autosave's second is waited for). */
  const keptWith = (word) => waitFor(() => { const w = kept.latest(profile); return !!w && texts(w.text).split(',').includes(word); });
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
    check('the person\'s drawing comes with no file, unsaved, and that is said', s.file === null && s.dirty === true && s.texts === 'one,two' && s.title === '● f（保存されなかった変更） — konai-draw' && s.toast.includes('f.konai') && s.toast.includes('無題の図として戻しました'), JSON.stringify(s));
    check('the file is as the other program left it', onDisk(F) === 'one,outside', onDisk(F));
    await settled();
    const listed = await js('window.konai.worksList()');
    check('it is a draft from here on, named after its file', listed.length === 1 && listed[0].file === null && listed[0].name === 'f（保存されなかった変更）' && listed[0].open === true, JSON.stringify(listed));
  } else if (step === 'old-gone') {
    const s = await chosen('file:f.konai', 'the old autosave of a file that is gone');
    check('the drawing comes with no file, unsaved, and that is said', s.file === null && s.dirty === true && s.texts === 'one,two' && s.toast.includes('f.konai') && s.toast.includes('見つからない'), JSON.stringify(s));
  } else if (step === 'old-emptied') {
    const s = await chosen('file:f.konai', 'the old autosave of a file whose drawing was emptied and not saved');
    check('it comes with its file, empty, unsaved — the file is as it was', s.file === F && s.dirty === true && s.count === 0 && s.title === '● f.konai — konai-draw' && onDisk(F) === 'one', JSON.stringify(s));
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
    check('the drawing comes with no file, unsaved, and that is said', s.file === null && s.dirty === true && s.texts === 'one' && s.title === '● f（保存されなかった変更） — konai-draw' && s.toast.includes('f.konai') && s.toast.includes('見つからない'), JSON.stringify(s));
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
    await menu('new');
    check('a new drawing in place of a draft asks nothing', stub.asked === 0 && stub.boxes.length === 0 && (await now()).texts === '' && (await now()).title === '無題 2 — konai-draw', JSON.stringify([stub.boxes, await now()]));
    await draw('fresh', 240);
    check('the new drawing is kept as a work of its own', await keptWith('fresh') && (await now()).work !== was && kept.latest(profile).id === (await now()).work, JSON.stringify([was, (await now()).work]));
    const listed = await js('window.konai.worksList()');
    check('… and the draft before is kept as it was, open no more: both are in the list, the new one first', count() === 2 && listed.map((w) => `${w.name}${w.open ? '(open)' : ''}`).join(' | ') === '無題 2(open) | 無題 1' && onDiskNames() === '無題 1=kept / 無題 2=fresh', `${JSON.stringify(listed)} ${onDiskNames()}`);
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
    check('… and the work of the file before, which had nothing unsaved, is not kept', !fs.existsSync(path.join(profile, 'works', firstWork)) && stub.asked === 0, fs.readdirSync(path.join(profile, 'works')).join(' '));
    await draw('more', 640);
    check('a change after that is unsaved', (await now()).dirty === true && await keptWith('more'));
  } else if (step === 'pictures-back') {
    check('the list the start shows: the drafts, and under them the file with changes that were not saved', said(first) === 'draft:無題 2 | draft:無題 1 | file:p2.konai' && first[2].part === 'works-files', said(first));
    check('its card is chosen', !!first?.[2] && await pick(first[2].id));
    const s = await now();
    check('the drawing comes with its file, its unsaved change — and its picture', s.file === P2 && s.dirty === true && s.texts === 'more,p2' && s.pictures === 'pic', JSON.stringify(s));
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
    await menu('new');
    let s = await now();
    check('新規 over a draft that was drawn in a moment ago: nothing is asked, and the new drawing has the next name', stub.boxes.length === 0 && s.texts === '' && s.title === '無題 2 — konai-draw', JSON.stringify([stub.boxes, s]));
    // (Not waited for: the draft was written before the new drawing took its place.)
    check('… the draft is kept already, whole', onDiskNames() === '無題 1=a', onDiskNames());
    await draw('b', 240);
    await menu('new');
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
    await menu('new');
    s = await now();
    check('a new drawing gets the first name that is free — the one of the draft that was taken away', s.title === '無題 2 — konai-draw' && stub.asked === 0, JSON.stringify(s));
    await draw('c', 240);
    check('… and is kept by it', await keptWith('c') && onDiskNames() === '無題 1=a / 無題 2=c', onDiskNames());
    // The first that is free, not the one after the last: with 無題 1 and 無題 3 there, the next is 無題 2.
    await menu('new');
    await draw('d', 240);
    check('one more draft: 無題 3', await keptWith('d') && onDiskNames() === '無題 1=a / 無題 2=c / 無題 3=d', onDiskNames());
    await openList();
    stub.drop = 0;
    const second = (await cards()).find((c) => c.name === '無題 2').id;
    await drop(second);
    await esc();
    await menu('new');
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
    await key('z', ['control']);
    check('… Ctrl+Z takes it back', (await behind()).n === 2, JSON.stringify(await behind()));
    await js(`(() => { const d = window.__konaiDebug; d.select([d.state.elements.find((el) => el.labels?.center === 'c').id]); })()`);
    await key('Delete');
    check('… and Delete takes away what is chosen', (await behind()).texts === 'd', JSON.stringify(await behind()));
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
    check('a file is opened and changed; the change is kept by the app, not saved to the file', await keptWith('mine') && kept.noted(profile)?.file === F && kept.noted(profile).dirty === true && onDisk(F) === 'one', JSON.stringify(kept.noted(profile)));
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
    check('… and is kept as a draft', await keptWith('early') && onDiskNames() === '無題 1=early', onDiskNames());
  } else if (step === 'early-after') {
    // Drawn again while this start is held up — which then finds the draft of the start before.
    check('something is drawn while the start is held up once more', early.started === false && s0.texts === 'early', JSON.stringify([early, s0]));
    check('the start over, the list is shown over that drawing (there is a draft to go on with), which is in it as the open one; closed with Esc, the drawing stays', said(first) === 'draft:無題 2(open) | draft:無題 1' && (await esc(), (await now()).texts === 'early') && (await now()).title === '● 無題 2 — konai-draw', `${said(first)} ${JSON.stringify(await now())}`);
    await settled();
    check('both are kept: the draft of the start before, and this one', await keptWith('early') && onDiskNames() === '無題 1=early / 無題 2=early', onDiskNames());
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
      check('… its drawing comes with no file, unsaved, and that is said — the file is not waited for longer than a moment', s.file === null && s.dirty === true && s.texts === 'slow' && s.toast.includes('slow.konai'), JSON.stringify(s));
    }
  } else check(`a step named ${step}`, false);

  // (old-blocked: the failed start is written to the console, and nothing else.)
  const unexpected = step === 'old-blocked' ? problems.filter((p) => !p.includes('the start failed')) : problems;
  check('the page reported no errors or warnings', unexpected.length === 0, unexpected.join(' | '));
  if (unexpected.length) console.log(`PROBLEMS ${unexpected.join(' | ')}`);
  console.log(`END ${failures.length} failed`);
  // Closed as a person closes it: the page writes its work, then the window goes and the app quits.
  app.on('will-quit', (e) => { e.preventDefault(); app.exit(failures.length ? 1 : 0); });
  win.close();
  await sleep(8000);
  console.log('FAIL the window did not close');
  app.exit(1);
}).catch((err) => {
  console.log(`FAIL the works check crashed — ${err && err.stack ? err.stack.split('\n').slice(0, 3).join(' ') : err}`);
  app.exit(1);
});
