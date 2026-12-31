// The works check, its steps recent…: 最近使ったファイル, in the menu ファイル and in the list of drafts
// (main/recent.ts, core/recent.ts).
//   recent                over a damaged recent.json: files saved and opened are listed, the newest first, each once,
//                         five at most, told apart by their folders; chosen: opened as 開く opens one (asked about
//                         unsaved changes; open in another window: that one comes to the front, nothing asked); gone:
//                         said, and off the list; a place that does not answer holds up neither the menu nor the
//                         list; a list that cannot be written fails no save
//   recent-after          the next start: the files are listed still, and show no list of drafts by themselves
const fs = require('node:fs');
const path = require('node:path');
const { BrowserWindow, Menu } = require('electron');

module.exports = async ({ step, win, js, until, waitFor, check, profile, stub, sleep, draw, menu, first, now, esc, openList, onDisk, work }) => {
  const at = (...names) => path.join(work, 'recent', ...names);
  const A = at('one', 'a.konai'), A2 = at('two', 'a.konai'), J = at('j.json');
  const [B, C, D, E] = ['b & c', 'c', 'd', `${'長い名前'.repeat(15)}`].map((n) => at(`${n}.konai`));
  const item = () => Menu.getApplicationMenu().items[0].submenu.items.find((i) => i.label === '最近使ったファイル');
  const labels = () => item().submenu.items.map((i) => i.label);
  const listed = (...want) => waitFor(() => JSON.stringify(labels()) === JSON.stringify(want), 10000);
  const press = async (label) => { const done = await js('window.__konaiDebug.menuDone()'); item().submenu.items.find((i) => i.label === label).click(undefined, win); await until(`window.__konaiDebug.menuDone() > ${done}`, 20000); await sleep(150); };
  const rows = () => js(`document.getElementById('works-window').hidden ? null : [...document.querySelectorAll('#works-recent .wk-recent')].map((r) => r.dataset.recent)`);
  /** The row of `file` in the list of drafts is pressed. */
  const pressRow = async (file) => js(`document.querySelectorAll('#works-recent .wk-recent')[${(await rows()).indexOf(file)}].click()`);
  const openIt = async (file) => { stub.nextOpen = { canceled: false, filePaths: [file] }; await menu('open'); stub.nextOpen = null; };
  const onRecord = () => { try { return JSON.parse(fs.readFileSync(path.join(profile, 'recent.json'), 'utf8')).files.map((f) => f.path); } catch { return null; } };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const long = `${'長い名前'.repeat(5)}…${'長い名前'.repeat(15).slice(-13)}.konai`;

  if (step === 'recent-after') {
    check('the next start with no draft: a new drawing, and no list — whatever files were used last', first === null && (await now()).file === null, JSON.stringify(first));
    check('… the files used last are in the menu', await listed('d.konai', long, 'b && c.konai', 'c.konai'), labels().join(' | '));
    check('… and in the list of drafts, under the word that there are no drafts', await openList() && same(await rows(), [D, E, B, C]) && await js(`!!document.getElementById('works-none')`), JSON.stringify(await rows()));
    await esc();
    return;
  }
  check('a damaged recent.json: the app starts, with none listed', labels().join() === 'まだありません' && item().submenu.items[0].enabled === false, labels().join(' | '));
  await draw('a', 240);
  stub.nextSave = { canceled: false, filePath: A };
  await menu('save');
  check('a drawing saved is listed', (await now()).file === A && await listed('a.konai'), labels().join(' | '));
  await openIt(J);
  check('a .json is opened, and not listed', (await now()).file === J && same(labels(), ['a.konai']), labels().join(' | '));
  await openIt(A2);
  check('a file opened is listed first; two of one name are told apart by their folders', await listed('a.konai — two', 'a.konai — one'), labels().join(' | '));
  for (const f of [B, C, D, E]) await openIt(f);
  check('five at most; & as it is written; a long name shortened', await listed(long, 'd.konai', 'c.konai', 'b && c.konai', 'a.konai'), labels().join(' | '));
  await press('b && c.konai');
  check('one is chosen in the menu: it is opened in this window, and first in the list — once', (await now()).file === B && await listed('b && c.konai', long, 'd.konai', 'c.konai', 'a.konai'), `${(await now()).file} ${labels().join(' | ')}`);

  // ---- what 開く asks, this asks ----
  await draw('more', 640);
  await press('c.konai');
  check('unsaved changes are asked about; cancelled, the drawing stays', stub.asked === 1 && (await now()).file === B && (await now()).dirty, JSON.stringify([stub.asked, await now()]));
  await press('b && c.konai');
  check('the drawing that is open is chosen: nothing is asked, nothing changes', stub.asked === 1 && (await now()).texts === 'b,more', JSON.stringify(await now()));

  // ---- open in another window ----
  Menu.getApplicationMenu().items[0].submenu.items.find((i) => i.label === '新しいウィンドウ').click();
  await waitFor(() => BrowserWindow.getAllWindows().length === 2, 15000);
  const win2 = BrowserWindow.getAllWindows().find((w) => w !== win), wc2 = win2.webContents;
  const js2 = (code) => wc2.executeJavaScript(code);
  const until2 = async (code) => { for (const end = Date.now() + 30000; Date.now() < end; await sleep(80)) if (await js2(code).catch(() => false)) return true; return false; };
  await until2(`window.__konaiDebug?.started()`);
  item().submenu.items.find((i) => i.label === 'c.konai').click(undefined, win2);
  check('another window: the file chosen there is opened there', await until2(`window.__konaiDebug.state.filePath === ${JSON.stringify(C)}`) && await listed('c.konai', 'b && c.konai', long, 'd.konai', 'a.konai'), labels().join(' | '));
  let fronts = 0;
  const focus = win2.focus.bind(win2);
  win2.focus = () => { fronts++; focus(); };
  await press('c.konai');
  check('… chosen in the first window: the other one comes to the front; nothing is asked of the unsaved changes here', fronts === 1 && stub.asked === 1 && (await now()).texts === 'b,more', `${fronts} ${stub.asked}`);
  check('… and the list says that it is open', await openList() && await js(`[...document.querySelectorAll('.wk-recent')].filter((r) => r.querySelector('.wk-open')).length`) === 2 && (await rows())[0] === C);
  await esc();
  // A link that leads elsewhere than when it was noted: what it leads to now is opened, not the old file's window brought up.
  if (process.platform !== 'win32') {
    const link = at('one', 'link.konai'), record = path.join(profile, 'recent.json'), was = fs.readFileSync(record, 'utf8');
    fs.symlinkSync(C, link);
    // (The record is read again with the next note. By its file `c.konai` is the link's too: another one is noted.)
    fs.writeFileSync(record, JSON.stringify({ version: 1, files: [{ path: link, key: fs.realpathSync(C) }] }));
    await press('b && c.konai');
    await waitFor(() => labels().includes('link.konai'), 10000);
    fs.rmSync(link);
    fs.symlinkSync(D, link);
    const seen = fronts, asked = stub.asked;
    await press('link.konai');
    check('a link that leads to another file now: that file is to be opened (asked about the changes here), the window of the old one is left', fronts === seen && stub.asked === asked + 1, `${fronts - seen} ${stub.asked - asked}`);
    fs.rmSync(link);
    // (All as it was.)
    stub.asked = asked;
    fs.writeFileSync(record, was);
    await press('b && c.konai');
    await waitFor(() => labels().length === 5, 10000);
  }
  // Both save at once.
  await js2(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: 640, y: 300, width: 160, height: 80, labels: { center: 'too' } } }])`);
  wc2.send('menu', 'save');
  await menu('save');
  await until2('!window.__konaiDebug.state.dirty');
  await waitFor(() => onDisk(C) === 'c,too', 10000);
  check('two windows save at once: both are listed, and the record is whole', await waitFor(() => same(onRecord()?.slice(0, 2).sort(), [B, C].sort()) && onRecord().length === 5, 10000), JSON.stringify(onRecord()));
  await js2(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: 840, y: 300, width: 160, height: 80, labels: { center: 'on' } } }])`);
  wc2.send('menu', 'save');
  const other = await waitFor(() => labels()[0] === 'c.konai' && onDisk(C) === 'c,on,too', 10000);
  await draw('last', 440);
  await menu('save');
  check('a file that is open and saved again is first in the list', other && await waitFor(() => labels()[0] === 'b && c.konai', 10000), labels().join(' | '));
  win2.close();
  await waitFor(() => BrowserWindow.getAllWindows().length === 1, 15000);

  // ---- gone ----
  fs.rmSync(A2);
  await draw('unsaved', 840);
  await press('a.konai');
  const gone = await now();
  check('a file that is gone: said, off the list, and nothing asked', gone.toast.includes('a.konai が見つからない') && stub.asked === 1 && gone.file === B && !labels().includes('a.konai') && labels().length === 4, `${gone.toast} ${labels().join(' | ')}`);
  await menu('save');

  // ---- a place that does not answer; a list that cannot be written ----
  const stat = fs.promises.stat, realpath = fs.promises.realpath, rename = fs.promises.rename;
  let looked = 0;
  const waiting = [];
  const hangs = (was) => (file, ...rest) => (String(file) === D ? (looked++, new Promise((go) => waiting.push(go)).then(() => was.call(fs.promises, file, ...rest))) : was.call(fs.promises, file, ...rest));
  fs.promises.stat = hangs(stat);
  fs.promises.realpath = hangs(realpath);
  check('the list is shown with a file in a place that does not answer: nobody looks at it', await openList() && (await rows()).includes(D) && looked === 0, `${looked}`);
  const [name, row] = await js(`['.wk-name', '.wk-recent'].map((q) => { const r = [...document.querySelectorAll('.wk-recent')].find((e) => e.dataset.recent.includes('長い')).closest('.wk-recent'), e = q === '.wk-recent' ? r : r.querySelector(q); return { text: e.textContent, height: e.offsetHeight, fits: e.getBoundingClientRect().right <= document.getElementById('works-body').getBoundingClientRect().right }; })`);
  check('… a long name stays on one line, in the window', name.text === path.basename(E) && name.fits && row.fits && row.height <= 32, JSON.stringify([name, row]));
  await pressRow(D);
  check('… chosen: after a while it is said; the file stays in the list, the drawing in the window', await until(`document.getElementById('toast').textContent.includes('応えない')`, 15000) && labels().includes('d.konai') && (await now()).file === B, `${(await now()).toast} ${labels().join(' | ')}`);
  fs.promises.stat = stat;
  fs.promises.realpath = realpath;
  for (const go of waiting) go();
  let refused = 0;
  fs.promises.rename = async (from, to) => { if (path.basename(String(to)) === 'recent.json') { refused++; throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }); } return rename(from, to); };
  await openIt(E);
  await draw('kept', 640);
  await menu('save');
  check('the record cannot be written: the drawing is saved all the same, and nothing is said', await waitFor(() => refused > 0) && onDisk(E).includes('kept') && !(await now()).dirty && stub.errors.length === 0, `${refused} ${stub.errors.join()}`);
  fs.promises.rename = rename;
  // From the list, once the place answers.
  await openList();
  await pressRow(D);
  check('one is chosen in the list of drafts: it is opened', await until(`window.__konaiDebug.state.filePath === ${JSON.stringify(D)} && document.getElementById('works-window').hidden`), JSON.stringify(await now()));
  check('… and the record is whole again', await waitFor(() => same(onRecord(), [D, E, B, C])), JSON.stringify(onRecord()));
};
