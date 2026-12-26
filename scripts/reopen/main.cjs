// The reopen check (scripts/reopen-check.mjs): one start of the real app per step, all over one profile. A step
// looks at what came back from the start before, does its part, and closes the window as a person does (the
// page writes its autosave then); what "another program" does to the file while the app is closed is done by the runner, between the starts.
//   save      a drawing is saved to a.konai
//   saved     it comes back as a.konai, saved; then it is changed and not saved
//   unsaved   it comes back as a.konai with the change, unsaved; saving writes a.konai without asking where.
//             Then a.konai is changed outside
//   outside   nothing was unsaved: the file's new content is what comes back, as a.konai, saved. Then a.konai
//             is changed outside while the app is open (taken in), and the drawing is changed and not saved
//   taken     it comes back as a.konai with the change, unsaved. Then a.konai is changed outside again
//   both      unsaved changes and a file changed outside: the person's drawing comes back, with no file (so
//             that nothing is written over); it is saved as b.konai, and b.konai is taken away
//   gone      the file is no more: the drawing comes back with no file, unsaved. Then a new drawing, not saved
//   untitled  a drawing that never had a file comes back with none
const { app, BrowserWindow, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const step = process.env.KONAI_STEP, profile = process.env.KONAI_PROFILE, work = process.env.KONAI_REOPEN_WORK;
if (!step || !profile || !work) throw new Error('KONAI_STEP, KONAI_PROFILE and KONAI_REOPEN_WORK are required');
app.setPath('userData', profile);
const stub = { nextSave: null, saveAsked: 0, asked: 0 };
// "Unsaved changes": cancelled, and counted.
dialog.showMessageBox = async () => { stub.asked++; return { response: 2 }; };
dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
dialog.showSaveDialog = async () => { stub.saveAsked++; return stub.nextSave ?? { canceled: true }; };
dialog.showErrorBox = () => undefined;
require('../../out/main.cjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures.push(name);
};
const A = path.join(work, 'a.konai'), B = path.join(work, 'b.konai');
const texts = (file) => JSON.parse(fs.readFileSync(file, 'utf8')).elements.map((el) => el.labels?.center).filter(Boolean).sort().join(',');
app.whenReady().then(async () => {
  await sleep(1500);
  const win = BrowserWindow.getAllWindows()[0];
  const wc = win.webContents;
  const problems = [];
  wc.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') problems.push(`${e.level}: ${e.message}`); });
  const js = (code) => wc.executeJavaScript(code);
  for (let i = 0; i < 120 && !(await js('!!window.__konaiDebug').catch(() => false)); i++) await sleep(250);
  const until = async (code, ms = 10000) => { const end = Date.now() + ms; for (;;) { if (await js(code).catch(() => false)) return true; if (Date.now() > end) return false; await sleep(80); } };
  // The start is over when the title is set as the drawing is (the last thing it does but for the focus): a
  // slow machine (the CI's) is waited for, not slept through.
  await until(`document.title.endsWith(' — konai-draw') && document.title.startsWith('● ') === window.__konaiDebug.state.dirty`, 30000);
  await sleep(500);
  const now = () => js(`(() => { const s = window.__konaiDebug.state; return { file: s.filePath, dirty: s.dirty, title: document.title, texts: s.elements.map((el) => el.labels?.center).filter(Boolean).sort().join(','), toast: document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent }; })()`);
  const draw = async (word, x) => { await js(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: ${x}, y: 300, width: 160, height: 80, labels: { center: ${JSON.stringify(word)} } } }])`); await sleep(150); };
  const menu = async (name) => { wc.send('menu', name); await sleep(1000); };
  /** 保存 from the menu, waited for until the drawing is saved (or 15 s are over). */
  const save = async () => { wc.send('menu', 'save'); await until(`window.__konaiDebug.state.dirty === false && document.title.startsWith('● ') === false`, 15000); await sleep(200); };
  const s = await now(), said = JSON.stringify(s);

  if (step === 'save') {
    check('a first start has an empty drawing with no file', s.file === null && s.dirty === false && s.texts === '', said);
    await draw('one', 240);
    stub.nextSave = { canceled: false, filePath: A };
    await save();
    const t = await now();
    check('the drawing is saved to a.konai', t.file === A && t.dirty === false && fs.existsSync(A) && texts(A) === 'one', JSON.stringify(t));
    // Not only at closing: an app that is killed must find its saved drawing saved too.
    const note = path.join(profile, 'autosave-file.json');
    const noted = () => { try { return JSON.parse(fs.readFileSync(note, 'utf8')); } catch { return null; } };
    for (let i = 0; i < 60 && noted()?.dirty !== false; i++) await sleep(100);
    check('the autosave notes the file and that the drawing is saved there, soon after saving', noted()?.file === A && noted()?.dirty === false, JSON.stringify(noted()));
  } else if (step === 'saved') {
    check('a saved drawing comes back with its file, as saved', s.file === A && s.dirty === false && s.texts === 'one' && s.title === 'a.konai — konai-draw', said);
    await menu('open');
    check('opening another drawing then does not ask about unsaved changes', stub.asked === 0, String(stub.asked));
    await draw('two', 440);
    check('a change after that is unsaved', (await now()).dirty === true);
  } else if (step === 'unsaved') {
    check('unsaved changes come back with the file, as unsaved', s.file === A && s.dirty === true && s.texts === 'one,two' && s.title === '● a.konai — konai-draw' && texts(A) === 'one', said);
    await save();
    const t = await now();
    check('saving writes the file without asking where', stub.saveAsked === 0 && t.dirty === false && texts(A) === 'one,two', JSON.stringify([stub.saveAsked, t]));
  } else if (step === 'outside') {
    check('a file changed outside while the app was closed (nothing unsaved): its new content comes back, as saved', s.file === A && s.dirty === false && s.texts === 'one,three,two', said);
    // The file is followed again: a change to it now comes into the drawing.
    const d = JSON.parse(fs.readFileSync(A, 'utf8'));
    d.elements.push({ ...d.elements.find((el) => el.labels?.center === 'one'), id: 'outside-four', y: 500, labels: { center: 'four' } });
    fs.writeFileSync(A, JSON.stringify(d));
    check('the file is followed again after the start', await until(`window.__konaiDebug.state.elements.some((el) => el.labels?.center === 'four')`, 8000));
    await js(`window.__konaiDebug.state.live.autosave = false`);
    await draw('five', 240);
    check('a change after that is unsaved', (await now()).dirty === true && texts(A) === 'four,one,three,two');
  } else if (step === 'taken') {
    check('a change taken in from the file while the app was open is no change from outside: the file and the unsaved change come back', s.file === A && s.dirty === true && s.texts === 'five,four,one,three,two' && s.toast === '' && texts(A) === 'four,one,three,two', said);
  } else if (step === 'both') {
    check('unsaved changes and a file changed outside: the person\'s drawing comes back with no file, unsaved', s.file === null && s.dirty === true && s.texts === 'five,four,one,three,two' && s.title === '● 無題 — konai-draw', said);
    check('that is said, with the file\'s name', s.toast.includes('a.konai'), s.toast);
    check('the file is as the other program left it', texts(A) === 'four,one,six,three,two', texts(A));
    stub.nextSave = { canceled: false, filePath: B };
    await save();
    const t = await now();
    check('saving asks where, and writes there', stub.saveAsked === 1 && t.file === B && t.dirty === false && texts(B) === 'five,four,one,three,two' && texts(A) === 'four,one,six,three,two', JSON.stringify([stub.saveAsked, t]));
  } else if (step === 'gone') {
    check('a file that is gone: the drawing comes back with no file, unsaved, and that is said', s.file === null && s.dirty === true && s.texts === 'five,four,one,three,two' && s.toast.includes('b.konai'), said);
    stub.nextSave = { canceled: false, filePath: B };
    await save();
    check('it can be saved again', (await now()).file === B && texts(B) === 'five,four,one,three,two');
    await menu('new');
    await until(`window.__konaiDebug.state.elements.length === 0`, 10000);
    await draw('alone', 240);
    const t = await now();
    check('a new drawing has no file', t.file === null && t.dirty === true && t.texts === 'alone', JSON.stringify(t));
  } else if (step === 'untitled') {
    check('a drawing that had no file comes back with none, unsaved', s.file === null && s.dirty === true && s.texts === 'alone' && s.title === '● 無題 — konai-draw' && s.toast === '', said);
    check('the file saved before it is untouched', texts(B) === 'five,four,one,three,two');
  } else check(`a step named ${step}`, false);

  check('the page reported no errors or warnings', problems.length === 0, problems.join(' | '));
  if (problems.length) console.log(`PROBLEMS ${problems.join(' | ')}`);
  console.log(`END ${failures.length} failed`);
  // Closed as a person closes it: the page writes its autosave, then the window goes and the app quits.
  app.on('will-quit', (e) => { e.preventDefault(); app.exit(failures.length ? 1 : 0); });
  win.close();
  await sleep(8000);
  console.log('FAIL the window did not close');
  app.exit(1);
}).catch((err) => {
  console.log(`FAIL the reopen check crashed — ${err && err.stack ? err.stack.split('\n').slice(0, 3).join(' ') : err}`);
  app.exit(1);
});
