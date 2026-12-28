// The works check (scripts/works-check.mjs): one start of the real app per step. A step looks at what came back
// from what the runner put in its data folder (the autosave of an older konai-draw, a work as a start before left
// it), does its part, and closes the window as a person does — or is killed. What lies in the data folder
// before and after is looked at by the runner.
//   old-blocked           the old autosave cannot be taken in (nothing can be written where the works go): the
//                         start has failed, the person is told, and the old autosave is left for the next start
//   old-untitled          the old autosave (a drawing with no file, with a picture) comes back as it did: no file,
//                         unsaved, its picture with it
//   old-again             started again: the same drawing, and not a second one of it; then it is drawn in
//   old-back              an older konai-draw was used meanwhile and drew: what it drew is what comes back
//   old-saved             the old autosave of a saved file comes back with its file, saved
//   old-unsaved           … of a file with unsaved changes: with its file, unsaved; saving writes the file unasked
//   old-changed           … of a saved file that changed meanwhile: the file as it is now, and that is said
//   old-changed-unsaved   … with unsaved changes too: the person's drawing with no file, and that is said
//   old-gone              … of a file that is gone: the drawing with no file, and that is said
//   mismatch              a work whose meta speaks of another drawing (the app died between the two writes): the
//                         drawing comes back with no file — the file is not believed, and not written
//   work-gone             the work of a file opened and not changed, and the file is gone: the drawing comes back
//                         with no file — and is kept as somebody's drawing from then on
//   work-gone-after       another drawing is the newest: that one comes back (the one before is not tidied away)
//   draw-kill             something is drawn; once it is kept (the autosave's second is over) the app is killed
//   after-kill            it comes back. The page cannot write, read or take away a work by a name that is no
//                         id, nor one it does not hold
//   replace               a new drawing in place of an unsaved one, not saved: the work of the one before is not kept
//   pictures              a drawing with a picture is opened, then another drawing with the same picture
//   pictures-back         the second comes back with its picture
//   switching             another drawing is opened while the pictures of the one before are still being written:
//                         nothing of the one is kept as the other's, and the new drawing has all its pictures
const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const step = process.env.KONAI_STEP, profile = process.env.KONAI_PROFILE, work = process.env.KONAI_WORKS_WORK;
if (!step || !profile || !work) throw new Error('KONAI_STEP, KONAI_PROFILE and KONAI_WORKS_WORK are required');
app.setPath('userData', profile);
// "Unsaved changes": answered with `answer` (2: cancelled), and counted.
const stub = { nextSave: null, nextOpen: null, saveAsked: 0, asked: 0, answer: 2 };
dialog.showMessageBox = async () => { stub.asked++; return { response: stub.answer }; };
dialog.showOpenDialog = async () => stub.nextOpen ?? { canceled: true, filePaths: [] };
dialog.showSaveDialog = async () => { stub.saveAsked++; return stub.nextSave ?? { canceled: true }; };
dialog.showErrorBox = () => undefined;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// switching: a picture's write is held until the step lets it go (`held`: how many wait; `calls`: what the page
// asked for about its works, in order, with the step's own marks).
const gate = { held: 0, open: null, wait: null, calls: [] };
if (step === 'switching') {
  gate.wait = new Promise((r) => { gate.open = r; });
  const handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, fn) => handle(channel, !channel.startsWith('work') ? fn : async (...args) => {
    gate.calls.push(`${channel} ${typeof args[1] === 'string' ? args[1] : ''} ${channel === 'work-image' ? args[2] : ''}`.trim());
    if (channel === 'work-image') { gate.held++; await gate.wait; }
    return fn(...args);
  });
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
const F = path.join(work, 'f.konai'), P1 = path.join(work, 'p1.konai'), P2 = path.join(work, 'p2.konai'), P3 = path.join(work, 'p3.konai'), P4 = path.join(work, 'p4.konai');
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
  // The start is over (the drawing of the time before is back), and the title is set as the drawing is.
  await until(`window.__konaiDebug?.started() && document.title.endsWith(' — konai-draw') && document.title.startsWith('● ') === window.__konaiDebug.state.dirty`, 60000);
  await sleep(300);
  const now = () => js(`(() => { const d = window.__konaiDebug, s = d.state; return { file: s.filePath, dirty: s.dirty, title: document.title, texts: s.elements.map((el) => el.labels?.center).filter(Boolean).sort().join(','), pictures: Object.keys(d.images.files()).sort().join(','), work: d.workId(), toast: document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent }; })()`);
  const draw = async (word, x) => { await js(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: ${x}, y: 300, width: 160, height: 80, labels: { center: ${JSON.stringify(word)} } } }])`); await sleep(150); };
  /** A menu command, waited for until it has run to its end. */
  const menu = async (name) => { const done = await js('window.__konaiDebug.menuDone()'); wc.send('menu', name); await until(`window.__konaiDebug.menuDone() > ${done}`, 20000); await sleep(150); };
  /** The drawing the app keeps by itself, once it holds `word` (the autosave's second is waited for). */
  const keptWith = (word) => waitFor(() => { const w = kept.latest(profile); return !!w && texts(w.text).split(',').includes(word); });
  const s = await now(), said = JSON.stringify(s);
  const count = () => kept.works(profile).length;

  if (step === 'old-blocked') {
    check('the old autosave cannot be taken in: the person is told so — where to look, that the drawing is not lost, that this time\'s work is not kept by itself — and is not promised that it comes back at the next start', s.texts === '' && s.toast.includes('前回の図を取り込めませんでした') && s.toast.includes('設定フォルダの空きと権限') && s.toast.includes('消えていません') && s.toast.includes('自動では保存されません') && !s.toast.includes('次の起動で戻ります'), said);
    await draw('lost', 640);
    await sleep(1500);
    check('nothing is kept by itself in such a start', count() === 0 && (await now()).work === null, `${count()} ${(await now()).work}`);
  } else if (step === 'old-untitled') {
    check('the old autosave of a drawing with no file comes back as it did: no file, unsaved', s.file === null && s.dirty === true && s.texts === 'one,two' && s.title === '● 無題 — konai-draw' && s.toast === '', said);
    check('… with its picture', s.pictures === 'pic', s.pictures);
    check('it is kept as a work from here on (one, with the picture beside it)', count() === 1 && fs.readdirSync(path.join(kept.latest(profile).dir, 'images')).length === 1 && !kept.latest(profile).text.includes('base64,'), String(count()));
  } else if (step === 'old-again') {
    check('started again, the same drawing comes back', s.file === null && s.dirty === true && s.texts === 'one,two' && s.pictures === 'pic', said);
    check('… and the old autosave is not taken in a second time', before.works === 1 && count() === 1, `${before.works} ${count()}`);
    await draw('three', 640);
    check('what is drawn from here on is kept in the work', await keptWith('three'), texts(kept.latest(profile)?.text ?? '{"elements":[]}'));
  } else if (step === 'old-back') {
    check('what an older konai-draw drew meanwhile is what comes back', s.file === null && s.dirty === true && s.texts === 'elder' && s.toast === '', said);
    const all = kept.works(profile).map((w) => texts(w.text)).sort();
    check('… as a work of its own: the drawing of the newer konai-draw is still kept', all.length === 2 && all.join(' / ') === 'elder / one,three,two', all.join(' / '));
  } else if (step === 'old-saved') {
    check('the old autosave of a saved file comes back with its file, as saved', s.file === F && s.dirty === false && s.texts === 'one' && s.title === 'f.konai — konai-draw' && s.toast === '', said);
    await draw('two', 440);
    wc.send('menu', 'save');
    await until(`window.__konaiDebug.state.dirty === false`, 15000);
    check('… and saving writes that file without asking where', stub.saveAsked === 0 && onDisk(F) === 'one,two', `${stub.saveAsked} ${onDisk(F)}`);
  } else if (step === 'old-unsaved') {
    check('the old autosave of a file with unsaved changes comes back with its file, unsaved', s.file === F && s.dirty === true && s.texts === 'one,two' && s.title === '● f.konai — konai-draw' && s.toast === '' && onDisk(F) === 'one', said);
    wc.send('menu', 'save');
    await until(`window.__konaiDebug.state.dirty === false`, 15000);
    check('… and saving writes that file without asking where', stub.saveAsked === 0 && onDisk(F) === 'one,two', `${stub.saveAsked} ${onDisk(F)}`);
  } else if (step === 'old-changed') {
    check('the old autosave of a saved file that changed meanwhile: the file as it is now comes back, saved, and that is said', s.file === F && s.dirty === false && s.texts === 'one,outside' && s.toast.includes('f.konai') && s.toast.includes('今のファイルを開きました'), said);
  } else if (step === 'old-changed-unsaved') {
    check('… with unsaved changes too: the person\'s drawing comes back with no file, unsaved, and that is said', s.file === null && s.dirty === true && s.texts === 'one,two' && s.title === '● 無題 — konai-draw' && s.toast.includes('f.konai') && s.toast.includes('無題の図として戻しました'), said);
    check('the file is as the other program left it', onDisk(F) === 'one,outside', onDisk(F));
  } else if (step === 'old-gone') {
    check('the old autosave of a file that is gone: the drawing comes back with no file, unsaved, and that is said', s.file === null && s.dirty === true && s.texts === 'one,two' && s.toast.includes('f.konai') && s.toast.includes('見つからない'), said);
  } else if (step === 'mismatch') {
    check('a work whose meta speaks of another drawing: the drawing comes back, with no file (the file is not believed)', s.file === null && s.dirty === true && s.texts === 'one,torn,two' && s.title === '● 無題 — konai-draw', said);
    // Saving asks where: the file the meta named is not written.
    wc.send('menu', 'save');
    await waitFor(() => stub.saveAsked > 0, 10000);
    check('saving asks where, and the file the meta named is as it was', stub.saveAsked === 1 && onDisk(F) === 'one,two', `${stub.saveAsked} ${onDisk(F)}`);
    check('its path is not one the page may write or follow', await js(`window.konai.liveWatch(${JSON.stringify(F)}, 'x')`) === false);
  } else if (step === 'work-gone') {
    check('the work of a file that is gone: the drawing comes back with no file, unsaved, and that is said', s.file === null && s.dirty === true && s.texts === 'one' && s.title === '● 無題 — konai-draw' && s.toast.includes('f.konai') && s.toast.includes('見つからない'), said);
    // It is in the app alone now: written as a drawing somebody has, though nothing was changed in it.
    check('… and is kept as that: a drawing with no file, which is somebody\'s', await waitFor(() => { const m = kept.latest(profile)?.meta; return !!m && m.file === null && m.touched === true; }), JSON.stringify(kept.latest(profile)?.meta));
  } else if (step === 'work-gone-after') {
    check('the newest drawing comes back', s.file === null && s.texts === 'newer', said);
  } else if (step === 'draw-kill') {
    check('a first start has an empty drawing with no file', s.file === null && s.dirty === false && s.texts === '', said);
    await draw('kept', 240);
    check('what is drawn is kept by itself, a moment later', await keptWith('kept'), texts(kept.latest(profile)?.text ?? '{"elements":[]}'));
    console.log(`END ${failures.length} failed`);
    // Gone at once, as an app that is killed: nothing is written at closing.
    return die();
  } else if (step === 'after-kill') {
    check('after the app was killed, what was drawn comes back', s.file === null && s.dirty === true && s.texts === 'kept' && s.title === '● 無題 — konai-draw', said);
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
      // (A work that is an id's, nobody's and not there is "gone" already: nothing is taken away.)
      if (name !== stranger) tried.push(await js(`window.konai.workDiscard(${JSON.stringify(name)})`));
      else await js(`window.konai.workDiscard(${JSON.stringify(name)})`);
    }
    check('a name that is no id, and a work the window does not hold, are not written, read or taken away', tried.every((t) => t === false) && fs.readdirSync(profile).sort().join(' ') === outside && fs.readdirSync(path.join(profile, 'works')).sort().join(' ') === inside, `${JSON.stringify(tried)} ${fs.readdirSync(path.join(profile, 'works')).join(' ')}`);
    check('the work the window holds is written by its id — and is not taken away while it is open', await js(`window.konai.workWrite(${JSON.stringify(s.work)}, ${JSON.stringify(text)}, ${said2})`) === true && await js(`window.konai.workDiscard(${JSON.stringify(s.work)})`) === false && count() === 1);
    const listed = await js('window.konai.worksList()');
    check('the list of the works names it, as open', listed.length === 1 && listed[0].id === s.work && listed[0].open === true && listed[0].file === null && listed[0].elements === 1 && listed[0].name === '無題 1', JSON.stringify(listed));
  } else if (step === 'replace') {
    check('the drawing comes back once more', s.texts === 'kept' && s.dirty === true && count() === 1, said);
    const was = s.work;
    // 新規, and the unsaved drawing is not saved: it is not kept, as it never was.
    stub.answer = 1;
    await menu('new');
    check('a new drawing in place of an unsaved one asks first', stub.asked === 1 && (await now()).texts === '', JSON.stringify(await now()));
    await draw('fresh', 240);
    check('the new drawing is kept as a work of its own', await keptWith('fresh') && (await now()).work !== was && kept.latest(profile).id === (await now()).work, JSON.stringify([was, (await now()).work]));
    check('… and the work of the drawing that was not saved is not kept', await waitFor(() => count() === 1 && !fs.existsSync(path.join(profile, 'works', was))), fs.readdirSync(path.join(profile, 'works')).join(' '));
  } else if (step === 'pictures') {
    const picturesOf = () => { const w = kept.latest(profile); try { return fs.readdirSync(path.join(w.dir, 'images')).length; } catch { return 0; } };
    // (Not asked about: this step's own drawing is given up.)
    stub.answer = 1;
    stub.nextOpen = { canceled: false, filePaths: [P1] };
    await menu('open');
    const first = await now();
    check('a drawing with a picture is opened', first.file === P1 && first.texts === 'p1' && first.pictures === 'pic', JSON.stringify(first));
    check('its picture is kept beside it', await keptWith('p1') && await waitFor(() => picturesOf() === 1), String(picturesOf()));
    const firstWork = (await now()).work;
    stub.nextOpen = { canceled: false, filePaths: [P2] };
    await menu('open');
    const second = await now();
    check('another drawing with the same picture is opened', second.file === P2 && second.texts === 'p2' && second.pictures === 'pic', JSON.stringify(second));
    // The picture was handed over for the drawing before: this drawing's work gets it anew.
    check('the picture is kept beside this drawing too — a work of its own', await keptWith('p2') && await waitFor(() => picturesOf() === 1) && !!firstWork && (await now()).work !== firstWork && kept.latest(profile).id === (await now()).work, `${picturesOf()} ${firstWork} ${(await now()).work}`);
    await draw('more', 640);
    check('a change after that is unsaved', (await now()).dirty === true && await keptWith('more'));
  } else if (step === 'pictures-back') {
    check('the second drawing comes back with its file, its unsaved change — and its picture', s.file === P2 && s.dirty === true && s.texts === 'more,p2' && s.pictures === 'pic', said);
  } else if (step === 'switching') {
    const picturesOf = (w) => { try { return fs.readdirSync(path.join(w.dir, 'images')).length; } catch { return 0; } };
    stub.answer = 1;
    // The picture of the drawing that came back is on its way to its work (held here) …
    check('a picture is being written to the work of the drawing that is open', await waitFor(() => gate.held === 1), String(gate.held));
    gate.calls.push('>P3');
    stub.nextOpen = { canceled: false, filePaths: [P3] };
    await menu('open');
    check('a drawing with two pictures is opened', (await now()).texts === 'p3' && (await now()).pictures === 'pic,pic2', JSON.stringify(await now()));
    // … and another, with the same pictures, takes its place in turn.
    gate.calls.push('>P4');
    stub.nextOpen = { canceled: false, filePaths: [P4] };
    await menu('open');
    check('another drawing with the same pictures is opened meanwhile', (await now()).texts === 'p4' && (await now()).file === P4, JSON.stringify(await now()));
    gate.calls.push('>GATE');
    gate.open();
    check('the new drawing is kept', await keptWith('p4'), kept.works(profile).map((w) => texts(w.text)).join(' / '));
    check('… with both its pictures: what was handed over for the drawing before does not count for this one', await waitFor(() => picturesOf(kept.latest(profile)) === 2), String(picturesOf(kept.latest(profile))));
    check('… and nothing of the drawing before is kept, nor its drawing under the other\'s name', await waitFor(() => count() === 1 && fs.readdirSync(path.join(profile, 'works')).length === 1) && kept.noted(profile)?.file === P4, `${fs.readdirSync(path.join(profile, 'works')).join(' ')} ${JSON.stringify(kept.noted(profile))}`);
    // (The same end is reached when the drawing is first written to the work before and that work then taken
    // away: what is written where is looked at, not only what is left.)
    const after = gate.calls.slice(gate.calls.indexOf('>P3') + 1).filter((c) => c.includes(s.work) && !c.startsWith('work-discard'));
    check('… and nothing was written to the work of the drawing before once another drawing had come', s.work !== null && after.length === 0, `${s.work}: ${after.join(' | ')}`);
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
