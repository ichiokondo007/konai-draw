// Smoke step: what happens while a save is being written. The file is written by the main process, and on a slow
// disk that takes a while: the drawing can be changed, saved again, saved elsewhere or replaced meanwhile. Here the
// writes to the drawings' files are held by the test and let go one by one, so that nothing depends on luck.
// - What was changed while the file was written is not in the file: the drawing stays unsaved.
// - An older content never ends up over a newer one, and nothing is written twice for one change.
// - The answer to a save of a drawing that is no longer open says nothing about the one that is.
// - What the app writes itself is never taken for a change from outside, however long the writing takes.
// - What is changed outside while the app writes is taken into the drawing, not written over and lost.
// - A write that fails once is tried again by itself; a theme given to the drawing is a change to save.
// - The first save of a new drawing waits a moment for the drawing's name.
// - A name given without its extension: the file the app then writes is asked about when it is there already.
// Every wait is for a condition (see `until`); the fixed ones are where something must NOT happen.
const fsp = require('node:fs/promises');
const crypto = require('node:crypto');
const { ipcMain } = require('electron');

module.exports = async function saving({ stub, sleep, check, wc, js, key, fs, path, profile }) {
  const dir = path.join(profile, 'saving');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir);
  const at = (name) => path.join(dir, name);

  // ---- the writes, held ----
  // The app's main process writes with fs/promises (this very module): a write to a file of this step waits here
  // when `holding`, until it is let go. `text`: what it was asked to write.
  const real = fsp.writeFile;
  // (A drawing is written to a file beside it, which is then put in its place: the write held is that file's —
  // `written` says that it was written, not that it is in its place yet: for that, look at the file itself.
  // That file is named by where the folder really is — on macOS the temporary folder is a link, on Windows it may
  // be written by its short name — so the folder is known here by both its names, whatever the case of the letters.)
  let holding = false, failing = false, failNext = 0;
  const held = [], written = [];
  const folder = (f) => (process.platform === 'linux' ? f : f.toLowerCase());
  const here = new Set([dir, fs.realpathSync.native(dir)].map(folder));
  fsp.writeFile = async (file, data, ...rest) => {
    if (!here.has(folder(path.dirname(String(file))))) return real.call(fsp, file, data, ...rest);
    if (holding) await new Promise((go) => held.push({ file: String(file), text: String(data), go }));
    if (failing || failNext-- > 0) throw new Error('no room on the disk (the test)');
    await real.call(fsp, file, data, ...rest);
    written.push({ file: String(file), text: String(data) });
  };
  // ---- the reads, held ----
  // Two things the main process reads can be made to take long: who wrote a change from outside (the MCP server's
  // note, read before the change is handed to the page), and the folder of the templates.
  const realRead = fsp.readFile, realDir = fsp.readdir;
  let holdingWho = false, holdingTemplates = false;
  /** The file whose reading is held, when one is. */
  let holdingRead = null;
  const heldReads = [];
  fsp.readFile = async (file, ...rest) => {
    if (holdingRead !== null && folder(String(file)) === folder(holdingRead)) await new Promise((go) => heldReads.push(go));
    if (holdingWho && String(file) === path.join(profile, 'live-agent.json')) await new Promise((go) => heldReads.push(go));
    return realRead.call(fsp, file, ...rest);
  };
  fsp.readdir = async (folder, ...rest) => {
    if (holdingTemplates && String(folder) === path.join(profile, 'templates')) await new Promise((go) => heldReads.push(go));
    if (holdingWorks && String(folder) === path.join(profile, 'works')) await new Promise((go) => heldReads.push(go));
    return realDir.call(fsp, folder, ...rest);
  };
  // ---- the works, held ----
  // A look through all the works (is there one of the file being opened?) can be made to take long, and what is to
  // happen as a work's drawing is written (it waits, or fails) is said by `onWorkWrite`.
  const realOpen = fsp.open;
  let holdingWorks = false, onWorkWrite = null;
  fsp.open = async (file, ...rest) => {
    if (onWorkWrite && path.basename(String(file)) === 'drawing.konai.tmp') await onWorkWrite();
    return realOpen.call(fsp, file, ...rest);
  };
  const readsGo = () => { holdingWho = holdingTemplates = holdingWorks = false; holdingRead = null; for (const go of heldReads.splice(0)) go(); };
  // The windows that tell of a failed save, counted.
  let boxes = 0;
  Object.defineProperty(stub, 'lastErrorBox', { configurable: true, get: () => null, set: (v) => { if (v) boxes++; } });
  const waitFor = async (what, cond, ms = 5000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(15)) if (await cond()) return true;
    check(`waited for: ${what}`, false, `not within ${ms} ms`);
    return false;
  };
  const until = (what, code, ms) => waitFor(what, () => js(code), ms);
  const heldIs = (n) => waitFor(`${n} write(s) held`, () => held.length === n);
  const letGo = () => held.shift().go();
  const D = (expr) => js(`(() => { const d = window.__konaiDebug, s = d.state, live = s.live; return ${expr}; })()`);
  const labels = (text) => JSON.parse(text).elements.map((e) => e.labels?.center).filter(Boolean).sort().join();
  const onDisk = (name) => labels(fs.readFileSync(at(name), 'utf8'));
  const shown = () => js(`window.__konaiDebug.state.elements.map((e) => e.labels?.center).filter(Boolean).sort().join()`);
  const title = () => js('document.title');
  let place = 0;
  const box = async (name) => {
    const r = await js(`(() => { const r = window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', key: ${JSON.stringify(name)}, x: 200, y: ${100 + 90 * (place++ % 6)}, width: 120, height: 60, labels: { center: ${JSON.stringify(name)} } } }]); return r.ok ? '' : r.error; })()`);
    if (r) throw new Error(`the box ${name} was refused: ${r}`);
  };
  const relabel = async (name, to) => {
    if (!await js(`window.__konaiDebug.applyOps([{ op: 'update', id: ${JSON.stringify(name)}, set: { label: ${JSON.stringify(to)} } }]).ok`)) throw new Error(`the box ${name} could not be renamed`);
  };
  const menu = (name) => wc.send('menu', name);
  const saveAsTo = (name) => { stub.nextSave = { canceled: false, filePath: at(name) }; menu('saveAs'); };
  /** The next open dialog is answered with the file `name`; what comes back waits until the app has that answer. */
  const picking = (name) => {
    let had = false;
    stub.nextOpen = { then: (answer) => { had = true; answer({ canceled: false, filePaths: [at(name)] }); } };
    return () => waitFor(`${name} is chosen in the open dialog`, () => had);
  };
  const idle = () => until('nothing is unsaved', `!window.__konaiDebug.state.dirty`);
  /** A new drawing with the box `first`, saved as `name`. */
  const drawingAt = async (name, first) => {
    holding = false;
    stub.msgResponse = 1; // "don't save" when asked about the drawing before
    menu('new');
    await until('a new drawing', `window.__konaiDebug.state.elements.length === 0 && window.__konaiDebug.state.filePath === null`);
    await box(first);
    saveAsTo(name);
    await until(`the drawing is saved as ${name}`, `window.__konaiDebug.state.filePath === ${JSON.stringify(at(name))} && !window.__konaiDebug.state.dirty`);
    stub.nextSave = null;
    // (The tests' question is answered with Cancel from here: whether it was asked is what is looked at.)
    stub.msgResponse = 2;
    await sleep(150);
    written.length = 0;
  };
  // (The file the open drawing's work notes — src/main/works.ts —, read from outside: { file, dirty, revision }.)
  const autosaveNote = () => require('../noted.cjs').noted(profile);

  /** One part of the step: what goes wrong in it is told, and the parts after it are looked at all the same. */
  const part = async (name, run) => {
    try { await run(); } catch (err) { check(`saving: the part "${name}" ran to its end`, false, String(err?.message ?? err)); }
    holding = false;
    failing = false;
    failNext = 0;
    onWorkWrite = null;
    for (const h of held.splice(0)) h.go();
    readsGo();
    if (await js(`!!window.__konaiDebug.action()`)) wc.sendInputEvent({ type: 'mouseUp', x: 5, y: 500, button: 'left', clickCount: 1 });
    stub.nextOpen = null;
    stub.nextSave = null;
  };

  try {
    // ---- the first save, before the drawing has its name ----
    await part('a name that is late', async () => {
      /** The dialogs shown: the name each offered, and when. */
      const offered = [];
      const empty = async () => { stub.msgResponse = 1; menu('new'); await until('a new drawing', `window.__konaiDebug.state.elements.length === 0 && window.__konaiDebug.state.filePath === null`); };
      /** A new drawing whose name does not come (the look for the names there are is held). */
      const nameless = async () => {
        await empty();
        await until('its name', `window.__konaiDebug.workName() !== ''`);
        holdingWorks = true;
        const was = heldReads.length;
        menu('new');
        await waitFor('the look for a name is held', () => heldReads.length > was);
        await until('no name yet', `window.__konaiDebug.workName() === ''`);
      };
      await nameless();
      await box('BEFORE');
      stub.nextSave = (options) => { offered.push({ name: options.defaultPath, at: Date.now() }); return { canceled: false, filePath: at('named-late.konai') }; };
      menu('save');
      menu('saveAs');
      await sleep(250);
      check('first save, the name not there yet: no dialog is shown at once', offered.length === 0, JSON.stringify(offered));
      await box('MEANWHILE');
      readsGo();
      await until('the drawing is saved as named-late.konai', `window.__konaiDebug.state.filePath === ${JSON.stringify(at('named-late.konai'))} && !window.__konaiDebug.state.dirty`);
      check('… the name came: one dialog, however often it was asked for, and it offers that name (無題 N.konai)', offered.length === 1 && /^無題 \d+\.konai$/.test(offered[0].name ?? ''), JSON.stringify(offered));
      check('… and what is saved is the drawing as it is then', onDisk('named-late.konai') === 'BEFORE,MEANWHILE', onDisk('named-late.konai'));

      // It never comes: the dialog after a second, with 無題.
      offered.length = 0;
      await nameless();
      await box('NEVER');
      stub.nextSave = (options) => { offered.push({ name: options.defaultPath, at: Date.now() }); return { canceled: true }; };
      const from = Date.now();
      menu('save');
      await waitFor('the save dialog without a name', () => offered.length === 1);
      check('first save, the name does not come: the dialog after a second, offering 無題.konai', offered[0]?.name === '無題.konai' && offered[0].at - from >= 900 && offered[0].at - from < 3000, `${offered[0]?.name} after ${offered[0]?.at - from} ms`);
      readsGo();
      await until('the name came after all', `window.__konaiDebug.workName() !== ''`);

      // Another drawing comes into the window meanwhile: the save is not gone on with.
      offered.length = 0;
      await nameless();
      const done = await js('window.__konaiDebug.menuDone()');
      menu('save');
      menu('new');
      await until('the save and the new drawing are over', `window.__konaiDebug.menuDone() >= ${done} + 2`);
      readsGo();
      await until('the new drawing has its name', `window.__konaiDebug.workName() !== ''`);
      await sleep(300);
      check('first save, and another drawing comes while the name is waited for: no dialog', offered.length === 0, JSON.stringify(offered));
    });

    // ---- 新規, "save", and drawn on while that is written ----
    await part('saved for another drawing, and drawn on', async () => {
      await drawingAt('asked.konai', 'A');
      await box('B');
      stub.msgResponse = 0; // "save"
      holding = true;
      menu('new');
      await heldIs(1);
      await js(`document.getElementById('toast').hidden = true`);
      await box('C');
      letGo();
      const told = await until('the person is told', `!document.getElementById('toast').hidden`);
      const said = await js(`document.getElementById('toast').textContent`);
      check('新規, "save", and a box drawn while it is written: the drawing stays, what was drawn is unsaved, and the person is told why', told && said.startsWith('操作の途中だったので、新しい図にするのをやめました') && await shown() === 'A,B,C' && await D('s.dirty') === true && onDisk('asked.konai') === 'A,B', `${said} [${await shown()}] ${onDisk('asked.konai')}`);
      holding = false;
      stub.msgResponse = 2;
    });

    // ---- a text opened and left as it was ----
    await part('a text opened and not changed', async () => {
      await drawingAt('texts.konai', 'A');
      const made = await js(`window.__konaiDebug.applyOps([
        { op: 'create', element: { type: 'text', key: 't', x: 500, y: 150, text: 'one\\ntwo' } },
        { op: 'create', element: { type: 'note', key: 'n', x: 700, y: 150, text: 'a note' } }]).ok`);
      // (As another program may have written them: with blanks at the end.)
      await js(`window.__konaiDebug.applyOps([{ op: 'update', id: 'n', set: { text: 'a note  ' } }]).ok`);
      menu('save');
      await idle();
      for (const [name, x, y] of [['a text', 'e.x + 6', 'e.y + 10'], ['a note', 'e.x + 40', 'e.y + 40']]) {
        const type = name === 'a text' ? 'text' : 'note';
        const look = () => js(`(() => { const d = window.__konaiDebug, s = d.state; return JSON.stringify([s.dirty, s.edits, s.revision, s.elements.find((e) => e.type === '${type}').text]); })()`);
        const spot = await js(`(() => { const s = window.__konaiDebug.state, e = s.elements.find((e) => e.type === '${type}'), r = document.getElementById('canvas').getBoundingClientRect(), v = s.view; return { x: Math.round(r.left + (${x} + v.scrollX) * v.zoom), y: Math.round(r.top + (${y} + v.scrollY) * v.zoom) }; })()`);
        const typing = async () => {
          for (const clickCount of [1, 2]) { wc.sendInputEvent({ type: 'mouseDown', ...spot, button: 'left', clickCount }); wc.sendInputEvent({ type: 'mouseUp', ...spot, button: 'left', clickCount }); }
          return until(`${name} is opened`, `document.activeElement === document.querySelector('textarea') && !document.querySelector('textarea').hidden && document.querySelector('textarea').value !== ''`);
        };
        const was = await look();
        const opened = made && await typing();
        await js(`document.getElementById('canvas').focus()`);
        await sleep(200);
        check(`${name} opened and left as it was: not a change to save, and no step to undo`, opened && await look() === was, `${was} → ${await look()}`);
        await typing();
        await js(`(() => { const t = document.activeElement; t.value = 'other'; t.dispatchEvent(new Event('input')); document.getElementById('canvas').focus(); })()`);
        await until(`${name} is changed`, `window.__konaiDebug.state.dirty`);
        check(`… changed, it is`, (await look()).includes('"other"') && await D('s.dirty') === true, await look());
        menu('save');
        await idle();
      }
    });

    // ---- ⌘S: a change while the file is written ----
    await part('a change meanwhile', async () => {
      let kept = 0;
      const rounds = 10;
      await drawingAt('one.konai', 'A');
      for (let i = 0; i < rounds; i++) {
        await box(`p${i}`);
        holding = true;
        menu('save');
        await heldIs(1);
        await box(`q${i}`);
        letGo();
        await waitFor('the write is done', () => written.length === i * 2 + 1);
        await sleep(200);
        if (await D('s.dirty') && !onDisk('one.konai').includes(`q${i}`)) kept++;
        holding = false;
        menu('save');
        await idle();
        await waitFor('the second save is written', () => onDisk('one.konai').includes(`q${i}`));
        // (Clean without a second write, when the first save called the drawing saved: said by `kept`.)
        while (written.length < i * 2 + 2) written.push(null);
      }
      check('saving: a change made while the file is written leaves the drawing unsaved', kept === rounds, `${kept} of ${rounds}`);

      await drawingAt('mark.konai', 'A');
      await box('B');
      holding = true;
      menu('save');
      await heldIs(1);
      await box('C');
      letGo();
      await waitFor('the file is written', () => onDisk('mark.konai') === 'A,B');
      await sleep(300);
      check('saving: then the title keeps its mark, and the file holds what was written', (await title()).startsWith('● ') && onDisk('mark.konai') === 'A,B' && await shown() === 'A,B,C', await title());
      const asked = stub.asked;
      menu('new');
      await waitFor('the question about unsaved changes', () => stub.asked > asked, 1500);
      check('saving: then a new drawing asks about the unsaved change first', stub.asked === asked + 1 && await shown() === 'A,B,C');
      await waitFor('the autosave note', () => autosaveNote()?.file === at('mark.konai') && autosaveNote().dirty === true, 3000);
      check('saving: then the autosave notes the drawing as unsaved (it comes back so)', autosaveNote()?.dirty === true);

      // No change meanwhile: saved, as ever. A change taken back by undo is a change (as when nothing is being written).
      holding = true;
      menu('save');
      await heldIs(1);
      check('saving: until it is written, the drawing is not called saved', await D('s.dirty') === true);
      await js(`(() => { const s = window.__konaiDebug.state; s.view = { ...s.view, scrollX: s.view.scrollX + 30 }; window.__konaiDebug.select([s.elements[0].id]); })()`);
      letGo();
      await idle();
      check('saving: with nothing changed but the view and the selection, the drawing is saved', onDisk('mark.konai') === 'A,B,C' && !(await title()).startsWith('● '));

      // The window closing (it asks the page to write the autosave first) while the file is written: the save is let end.
      await box('C2');
      holding = true;
      menu('save');
      await heldIs(1);
      let flushed = false;
      ipcMain.once('flushed', () => { flushed = true; });
      wc.send('flush');
      await sleep(400);
      const early = flushed;
      letGo();
      await waitFor('the page is ready to close', () => flushed);
      check('saving: a window closed while the file is written waits for it, and the autosave says the drawing is saved', !early && autosaveNote()?.dirty === false && autosaveNote().revision === crypto.createHash('sha256').update(fs.readFileSync(at('mark.konai'))).digest('hex').slice(0, 12), JSON.stringify([early, autosaveNote()]));

      // The paper is no element, and is a change all the same.
      await box('D');
      holding = true;
      menu('save');
      await heldIs(1);
      await js(`document.querySelector('#paper-colors button[aria-pressed="false"], #paper-colors button:last-child').click()`);
      letGo();
      await waitFor('the write is done', () => written.length === 4);
      await sleep(200);
      check('saving: the paper changed while the file is written leaves the drawing unsaved', await D('s.dirty') === true);
    });

    // ---- saves on top of each other ----
    await part('saves on top of each other', async () => {
      await drawingAt('twice.konai', 'A');
      await box('B');
      holding = true;
      menu('save');
      await heldIs(1);
      await box('C');
      menu('save');
      menu('save');
      await sleep(300);
      check('saving: a second save waits for the first to be written', held.length === 1, `${held.length} at once`);
      while (held.length > 1) held.pop().go(); // (Were they at once: the newer first, the older over it.)
      await sleep(100);
      letGo();
      await waitFor('the first is written', () => written.length >= 1);
      // (The second is asked for when the app is through with the first: waited for, not slept for.)
      if (await heldIs(1)) letGo();
      await idle();
      await sleep(300);
      check('saving: the newest drawing is what the file holds in the end', onDisk('twice.konai') === 'A,B,C', onDisk('twice.konai'));
      check('saving: three presses, two contents: two writes', written.length === 2 && held.length === 0, written.map((w) => labels(w.text)).join(' / '));
      await box('D');
      holding = true;
      menu('save');
      await heldIs(1);
      menu('save');
      letGo();
      await idle();
      await sleep(300);
      check('saving: pressed again with nothing new, the file is written once', written.length === 3 && held.length === 0, `${written.length}, ${held.length}`);
    });

    // ---- 名前を付けて保存 ----
    await part('saving as', async () => {
      await drawingAt('from.konai', 'A');
      await box('B');
      holding = true;
      saveAsTo('to.konai');
      await heldIs(1);
      await box('C');
      letGo();
      await until('the drawing is the new file\'s', `window.__konaiDebug.state.filePath === ${JSON.stringify(at('to.konai'))}`);
      await sleep(200);
      check('saving as: a change made meanwhile leaves the drawing unsaved, in its new file', await D('s.dirty') === true && onDisk('to.konai') === 'A,B' && onDisk('from.konai') === 'A');
      // A save that hangs (a folder on a network gone away) does not keep the drawing from being saved elsewhere;
      // its answer, when it comes after all, does not take the drawing back to the old file.
      menu('save');
      await heldIs(1);
      await box('D');
      saveAsTo('else.konai');
      await heldIs(2);
      held.pop().go();
      await until('the drawing is saved elsewhere', `window.__konaiDebug.state.filePath === ${JSON.stringify(at('else.konai'))}`);
      await idle();
      letGo();
      await waitFor('the old save is written', () => onDisk('to.konai') === 'A,B,C');
      await sleep(300);
      check('saving as: an older save that ends later changes nothing of it', await D('s.filePath') === at('else.konai') && await D('s.dirty') === false && onDisk('else.konai') === 'A,B,C,D', JSON.stringify([await D('s.filePath'), onDisk('else.konai')]));
      holding = false;
      await box('E');
      menu('save');
      await idle();
      check('saving as: and the next save goes to the new file', onDisk('else.konai') === 'A,B,C,D,E' && onDisk('to.konai') === 'A,B,C');
      // The save to the old file never ends: the new file is saved to all the same, by ⌘S too.
      await drawingAt('hangs.konai', 'A');
      await box('B');
      holding = true;
      menu('save');
      await heldIs(1);
      await box('C');
      saveAsTo('free.konai');
      await heldIs(2);
      held.pop().go();
      await until('the drawing is saved elsewhere', `window.__konaiDebug.state.filePath === ${JSON.stringify(at('free.konai'))} && !window.__konaiDebug.state.dirty`);
      stub.nextSave = null;
      await box('D');
      menu('save');
      await waitFor('the save to the new file is begun', () => held.length === 2, 3000);
      if (held.length === 2) held.pop().go();
      await waitFor('the new file is written', () => onDisk('free.konai') === 'A,B,C,D', 3000);
      check('saving as: a save to the old file that never ends does not hold up the saves to the new one', onDisk('free.konai') === 'A,B,C,D' && held.length === 1 && onDisk('hangs.konai') === 'A', `${onDisk('free.konai')}; ${held.length} held`);
    });

    // ---- another drawing meanwhile ----
    await part('another drawing meanwhile', async () => {
      await drawingAt('left.konai', 'A');
      await box('B');
      holding = true;
      menu('save');
      await heldIs(1);
      stub.msgResponse = 1;
      menu('new');
      await until('a new drawing', `window.__konaiDebug.state.elements.length === 0 && window.__konaiDebug.state.filePath === null`);
      await box('N');
      letGo();
      await waitFor('the file is written', () => onDisk('left.konai') === 'A,B');
      await sleep(400);
      check('saving: the answer about the drawing before does not name the new one\'s file, nor call it saved', await D('s.filePath') === null && await D('s.dirty') === true && await shown() === 'N' && onDisk('left.konai') === 'A,B', JSON.stringify([await D('s.filePath'), await D('s.dirty')]));

      await drawingAt('b.konai', 'Bee');
      await drawingAt('a.konai', 'A');
      await box('A2');
      holding = true;
      menu('save');
      await heldIs(1);
      stub.msgResponse = 1;
      stub.nextOpen = { canceled: false, filePaths: [at('b.konai')] };
      menu('open');
      await until('the other file is open', `window.__konaiDebug.state.filePath === ${JSON.stringify(at('b.konai'))}`);
      await box('Bee2');
      // The one that is open is saved while the other's write still hangs.
      menu('save');
      await heldIs(2);
      held.pop().go();
      await idle();
      await box('Bee3');
      letGo();
      await waitFor('both are written', () => written.length === 2 && onDisk('a.konai') === 'A,A2');
      await sleep(400);
      check('saving: a file opened meanwhile stays the drawing\'s file, and its own change unsaved', await D('s.filePath') === at('b.konai') && await D('s.dirty') === true && await shown() === 'Bee,Bee2,Bee3' && onDisk('b.konai') === 'Bee,Bee2' && onDisk('a.konai') === 'A,A2', JSON.stringify([await D('s.filePath'), await D('s.dirty'), onDisk('a.konai'), onDisk('b.konai')]));
      // The very file being written, opened again: what is read is what was written.
      await drawingAt('again.konai', 'A');
      await box('B');
      holding = true;
      menu('save');
      await heldIs(1);
      stub.msgResponse = 1;
      stub.nextOpen = { canceled: false, filePaths: [at('again.konai')] };
      menu('open');
      await sleep(400);
      letGo();
      await until('the file is open as written', `window.__konaiDebug.state.elements.length === 2 && !window.__konaiDebug.state.dirty`, 5000);
      await sleep(1500);
      check('saving: the file being written, opened again, is read once it is written (no change from outside is seen)', await shown() === 'A,B' && await D('live.linked') === false && await D('s.dirty') === false);
      stub.nextOpen = null;
      // The same, and something is drawn while the open waits for the file to be written. Each time: `name` is
      // being written, is opened again (the open waits for the write), and meanwhile a new drawing is begun with
      // NEW-WORK in it; then the write is let go.
      const beginWhileOpening = async (name) => {
        await drawingAt(name, 'A');
        await box('B');
        holding = true;
        menu('save');
        await heldIs(1);
        stub.msgResponse = 1;
        const picked = picking(name);
        const before = stub.asked;
        menu('open');
        await waitFor('the question before the file is opened', () => stub.asked > before);
        await picked(); // (The open now waits in the main process for the file to be written: nothing in the page says so.)
        menu('new');
        await until('a new drawing', `window.__konaiDebug.state.elements.length === 0 && window.__konaiDebug.state.filePath === null`);
        stub.nextOpen = null;
        await box('NEW-WORK');
        // (Only the write that hangs is held: what is saved from here on is written at once.)
        holding = false;
      };
      // In a drawing with no file — a draft: nothing is asked. It is kept, in the list of drafts, and the file is opened.
      {
        await beginWhileOpening('draft.konai');
        const before = stub.asked;
        letGo();
        await until('the file is open', `window.__konaiDebug.state.filePath === ${JSON.stringify(at('draft.konai'))} && !window.__konaiDebug.state.dirty`);
        // (The draft is written a last time and let go of after the file is in the window — on a slow disk a good while
        // after: until then the list says it is open. So it is waited for; one that is lost never comes.)
        const listed = () => js(`(async () => { const out = []; for (const w of await window.konai.worksList()) out.push({ name: w.name, file: w.file, open: w.open, isIt: ((await window.konai.workPeek(w.id)) ?? '').includes('NEW-WORK') }); return out; })()`);
        let list = [];
        const drafts = () => list.filter((w) => w.isIt && w.file === null && !w.open);
        await waitFor('the draft is in the list, let go of', async () => { list = await listed(); return drafts().length > 0; }, 10000);
        // (When it fails: what the list says, and what lies on the disk, tell a draft that is lost from one that is late.)
        const lying = () => require('../noted.cjs').works(profile).map((w) => [w.id, labels(w.text), w.meta && { name: w.meta.name, file: w.meta.file?.path ?? null, touched: w.meta.touched }]);
        check('saving: what was drawn while an open waited, in a drawing with no file, is a draft: nothing is asked, it is kept in the list of drafts, and the file is opened', stub.asked === before && drafts().length === 1 && await shown() === 'A,B' && await D('s.filePath') === at('draft.konai') && onDisk('draft.konai') === 'A,B', JSON.stringify([stub.asked - before, drafts().map((w) => w.name), await shown(), await D('s.filePath'), ...(drafts().length === 1 ? [] : [list, lying()])]));
      }
      // Drawn while the draft is being written, before another drawing takes its place: that is written too — and when
      // it cannot be, the draft is not replaced without a word.
      {
        await drawingAt('next.konai', 'Next');
        menu('new');
        await until('a new drawing', `window.__konaiDebug.state.elements.length === 0 && window.__konaiDebug.state.filePath === null`);
        await box('ONE');
        let go = null;
        onWorkWrite = () => new Promise((resolve) => { go = resolve; });
        stub.nextOpen = { canceled: false, filePaths: [at('next.konai')] };
        const before = stub.asked;
        menu('open');
        await waitFor('the draft is being written', () => go !== null);
        await box('TWO');
        onWorkWrite = async () => { throw new Error('no room on the disk (the test)'); };
        go();
        await waitFor('the question about the draft that cannot be kept, or the file is open', async () => stub.asked > before || await D('s.filePath') !== null);
        await sleep(400);
        check('saving: what was drawn while the draft was written, and cannot be written, is asked about, and stays when the answer is no', stub.asked - before === 1 && await shown() === 'ONE,TWO' && await D('s.filePath') === null, JSON.stringify([stub.asked - before, await shown(), await D('s.filePath')]));
        onWorkWrite = null;
        stub.nextOpen = null;
      }
      // Drawn in a file's drawing with nothing unsaved, while the open looks for changes kept of the file it opens
      // (many works, a slow disk): asked about, as anything unsaved is.
      {
        await drawingAt('later.konai', 'A');
        stub.nextOpen = { canceled: false, filePaths: [at('next.konai')] };
        const before = stub.asked;
        holdingWorks = true;
        menu('open');
        await waitFor('the works are looked through', () => heldReads.length > 0);
        await box('LATE');
        readsGo();
        await waitFor('the question about what was drawn meanwhile, or the file is open', async () => stub.asked > before || await D('s.filePath') !== at('later.konai'));
        await sleep(400);
        check('saving: what was drawn while the open looked for the file\'s kept changes is asked about, and stays when the answer is no', stub.asked - before === 1 && await shown() === 'A,LATE' && await D('s.filePath') === at('later.konai') && await D('s.dirty') === true, JSON.stringify([stub.asked - before, await shown(), await D('s.filePath'), await D('s.dirty')]));
        stub.nextOpen = null;
      }
      // A new drawing is begun and drawn in while the one before is still being written by itself: it is one work, not two
      // (a second one would stay in the list of drafts, open for ever, whatever becomes of the drawing).
      {
        await drawingAt('slow.konai', 'A');
        let go = null;
        onWorkWrite = () => (go ? Promise.resolve() : new Promise((resolve) => { go = resolve; }));
        await box('B');
        await waitFor('the drawing before is being written by itself', () => go !== null);
        stub.msgResponse = 1;
        menu('new');
        await until('a new drawing', `window.__konaiDebug.state.elements.length === 0 && window.__konaiDebug.state.filePath === null`);
        await box('ONCE');
        go();
        const those = () => js(`(async () => { const out = []; for (const w of await window.konai.worksList()) if (((await window.konai.workPeek(w.id)) ?? '').includes('ONCE')) out.push([w.name, w.open, w.id === window.__konaiDebug.workId()]); return out; })()`);
        await waitFor('the new drawing is written', async () => (await those()).length > 0);
        await sleep(1500); // (Longer than the autosave waits: a second work would be written by then.)
        await waitFor('the work of the new drawing is in the list', async () => (await those()).some((w) => w[2]));
        const got = await those();
        check('saving: a new drawing begun while the one before is being written is one draft, not two', got.length === 1 && got[0][2], JSON.stringify(got));
        onWorkWrite = null;
      }
      // The drawing that was in a picture comes while the one before is still being written by itself: its draft bears the picture's name.
      {
        await drawingAt('carrier.konai', 'CARRIED');
        stub.nextSave = { canceled: false, filePath: at('photo.png') };
        menu('exportPng');
        await waitFor('the picture is written', () => fs.existsSync(at('photo.png')), 15000);
        stub.nextSave = null;
        let go = null;
        onWorkWrite = () => (go ? Promise.resolve() : new Promise((resolve) => { go = resolve; }));
        await box('B');
        await waitFor('the drawing before is being written by itself', () => go !== null);
        stub.msgResponse = 1;
        stub.nextOpen = { canceled: false, filePaths: [at('photo.png')] };
        menu('open');
        await until('the drawing in the picture is open', `window.__konaiDebug.state.filePath === null && window.__konaiDebug.state.elements.length === 1`);
        go();
        const those = () => js(`(async () => { const out = []; for (const w of await window.konai.worksList()) if (w.file === null && ((await window.konai.workPeek(w.id)) ?? '').includes('CARRIED')) out.push(w.name); return out; })()`);
        await waitFor('the draft is written', async () => (await those()).length > 0);
        await sleep(1500);
        check('saving: a drawing from a picture, opened while the one before is being written, is one draft under the picture\'s name', (await those()).join() === 'photo' && await js(`window.__konaiDebug.workName()`) === 'photo', JSON.stringify([await those(), await js(`window.__konaiDebug.workName()`)]));
        onWorkWrite = null;
        stub.nextOpen = null;
      }
      // In a drawing saved to a file, with a change not saved: asked about, as anything unsaved in a file is. The
      // question is answered with `answer` (0 save, 1 do not save, 2 cancel).
      const drawnWhileOpening = async (name, answer) => {
        await beginWhileOpening(name);
        stub.nextSave = { canceled: false, filePath: at(`meanwhile-${name}`) };
        menu('save');
        await until('what was drawn meanwhile is saved to a file of its own', `window.__konaiDebug.state.filePath === ${JSON.stringify(at(`meanwhile-${name}`))} && !window.__konaiDebug.state.dirty`);
        stub.nextSave = null;
        await box('MORE');
        stub.msgResponse = answer;
        const before = stub.asked;
        letGo();
        await waitFor('the question about what was drawn meanwhile', () => stub.asked > before, 5000);
        return () => stub.asked - before;
      };
      // Cancelled: the drawing stays as it is, and the file is not opened.
      {
        const asked = await drawnWhileOpening('same.konai', 2);
        await sleep(400);
        check('saving: a change made while an open waited for its file is asked about, and stays when the answer is no', asked() === 1 && await shown() === 'MORE,NEW-WORK' && await D('s.filePath') === at('meanwhile-same.konai') && await D('s.dirty') === true && onDisk('meanwhile-same.konai') === 'NEW-WORK', JSON.stringify([asked(), await shown(), await D('s.filePath')]));
      }
      // "Do not save": the file is opened, the change made meanwhile is given up — as the person said.
      {
        const asked = await drawnWhileOpening('discard.konai', 1);
        await until('the file is open', `window.__konaiDebug.state.filePath === ${JSON.stringify(at('discard.konai'))} && !window.__konaiDebug.state.dirty`);
        await sleep(400);
        check('saving: a change made while an open waited is asked about; "do not save" opens the file, as it was written', asked() === 1 && await shown() === 'A,B' && await D('s.filePath') === at('discard.konai') && await D('s.dirty') === false && onDisk('discard.konai') === 'A,B' && onDisk('meanwhile-discard.konai') === 'NEW-WORK', JSON.stringify([asked(), await shown(), await D('s.filePath'), await D('s.dirty')]));
      }
      // "Save": the change made meanwhile is in its file, and the file asked for is opened.
      {
        const asked = await drawnWhileOpening('saved.konai', 0);
        await until('the file is open', `window.__konaiDebug.state.filePath === ${JSON.stringify(at('saved.konai'))} && !window.__konaiDebug.state.dirty`);
        await sleep(400);
        check('saving: "save" writes the change made meanwhile to its file, and then opens the file asked for', asked() === 1 && await shown() === 'A,B' && await D('s.filePath') === at('saved.konai') && await D('s.dirty') === false && onDisk('meanwhile-saved.konai') === 'MORE,NEW-WORK' && onDisk('saved.konai') === 'A,B', JSON.stringify([asked(), await shown(), await D('s.filePath'), onDisk('meanwhile-saved.konai')]));
      }
      // "Save", into the very file that is being opened: while the open waits (here: for the window that asks
      // which file — held open by this check), a new drawing is begun, saved into the file that is then chosen,
      // and changed again. The question about the change is answered with "save": the drawing open is that file
      // as it now is — what was read from it before that save is not put in its place (the page would show one
      // drawing, the file hold another).
      {
        // (Were the older text put in the drawing's place, the file would differ from it, and be taken in again as a
        // change made outside: the drawing would come right by that — so what is looked at is that none is handed over.)
        let fromOutside = 0;
        const send = wc.send;
        wc.send = (channel, ...args) => { if (channel === 'live-change') fromOutside++; return send.call(wc, channel, ...args); };
        try {
          await drawingAt('before.konai', 'A');
          let choose = null;
          stub.nextOpen = { then: (answer) => { choose = answer; } };
          menu('open');
          await waitFor('the window that asks which file is up', () => choose !== null); // (The open now waits in the main process for the file to be chosen: nothing in the page says so.)
          menu('new');
          await until('a new drawing', `window.__konaiDebug.state.elements.length === 0 && window.__konaiDebug.state.filePath === null`);
          await box('NEW-WORK');
          stub.nextSave = { canceled: false, filePath: at('very.konai') };
          menu('save');
          await until('what was drawn meanwhile is saved to a file', `window.__konaiDebug.state.filePath === ${JSON.stringify(at('very.konai'))} && !window.__konaiDebug.state.dirty`);
          stub.nextSave = null;
          // (Let the file be seen as the app's own, written and quiet, before it is changed again.)
          await sleep(1200);
          fromOutside = 0;
          await box('MORE');
          stub.msgResponse = 0;
          const before = stub.asked;
          choose({ canceled: false, filePaths: [at('very.konai')] });
          stub.nextOpen = null;
          await waitFor('the question about what was drawn meanwhile', () => stub.asked > before, 5000);
          await until('the change made meanwhile is saved to the file', `window.__konaiDebug.state.filePath === ${JSON.stringify(at('very.konai'))} && !window.__konaiDebug.state.dirty`);
          await sleep(1500);
          check('saving: "save" into the very file being opened keeps what was just saved there — what was read from the file before is not put in its place', stub.asked - before === 1 && fromOutside === 0 && await shown() === 'MORE,NEW-WORK' && await D('s.filePath') === at('very.konai') && await D('s.dirty') === false && onDisk('very.konai') === 'MORE,NEW-WORK', JSON.stringify([stub.asked - before, fromOutside, await shown(), await D('s.filePath'), await D('s.dirty'), onDisk('very.konai')]));
        } finally {
          wc.send = send;
          stub.nextOpen = null;
        }
      }
      stub.nextSave = null;
      stub.msgResponse = 2;
    });

    // ---- what is typed or begun while another drawing is waited for ----
    // Every wait on the way to another drawing (its file, its work, a template, a write) is held here, and something
    // is drawn, typed or begun meanwhile: none of it goes without a word.
    await part('typed or begun while another drawing is waited for', async () => {
      const words = () => js(`window.__konaiDebug.state.elements.map((e) => e.type === 'text' ? e.text : e.labels?.center).filter(Boolean).sort().join()`);
      const typing = () => js(`!document.getElementById('text-editor').hidden`);
      /** A text is being typed on the paper (not ended: that is the app's to do). */
      const type = async (text) => {
        await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; document.getElementById('canvas').focus(); })()`);
        // (By its button: the keys wait while a question of the app's is not over.)
        await js(`document.querySelector('[data-tool="text"]').click()`);
        await until('the text tool is on', `window.__konaiDebug.state.tool === 'text'`);
        for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x: 760, y: 560, button: 'left', clickCount: 1 });
        await waitFor('a text is being typed', typing);
        await js(`document.getElementById('text-editor').value = ${JSON.stringify(text)}`);
      };
      const mermaidOpen = () => js(`!document.getElementById('mermaid-editor').hidden`);
      /** The Mermaid editor is opened, and a diagram half written in it. */
      const writeMermaid = async () => {
        await js(`document.getElementById('more-button').click()`);
        await until('the … menu', `!!document.querySelector('#more-menu [data-item="mermaidNew"]')`);
        await js(`document.querySelector('#more-menu [data-item="mermaidNew"]').click()`);
        await waitFor('the Mermaid editor is open', mermaidOpen);
        await js(`(() => { const t = document.getElementById('mermaid-editor-text'); t.focus(); t.setRangeText('flowchart LR\\n  HALF', 0, t.value.length, 'end'); t.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' })); })()`);
      };
      const mermaidText = () => js(`document.getElementById('mermaid-editor-text').value`);
      /** The Mermaid editor closed, what was written in it given up. */
      const leaveMermaid = async () => {
        stub.msgResponse = 1; // 捨てる
        await js(`document.getElementById('mermaid-editor-close').click()`);
        await waitFor('the Mermaid editor is closed', async () => !(await mermaidOpen()));
        stub.msgResponse = 2;
      };
      const crypt = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 12);
      const ids = [...'ABCDEFGH'];
      /** `name` (a file with the box A) has changes of a time before that were not saved, KEPT — as an app that died leaves them. `changed`: the file was changed since. */
      const withKept = async (name, changed = false) => {
        await drawingAt(name, 'A');
        await drawingAt('front.konai', 'Front');
        const text = fs.readFileSync(at(name), 'utf8'), drawing = text.replace('"A"', '"KEPT"');
        const id = `01MB${ids.shift().repeat(22)}`, folder = path.join(profile, 'works', id);
        fs.mkdirSync(folder, { recursive: true });
        fs.writeFileSync(path.join(folder, 'meta.json'), JSON.stringify({ version: 1, id, name: '', createdAt: Date.now(), updatedAt: Date.now(), file: { path: at(name), real: fs.realpathSync.native(at(name)), revision: changed ? '0123456789ab' : crypt(text) }, dirty: true, touched: true, elements: 1, drawing: crypt(drawing), origin: null }));
        fs.writeFileSync(path.join(folder, 'drawing.konai'), drawing);
        return { id, held: path.join(folder, 'drawing.konai') };
      };
      const toast = () => js(`document.getElementById('toast').textContent`);
      const reading = () => waitFor('the reading is held', () => heldReads.length > 0);
      const settle = () => sleep(1000); // (Where something must not happen: the drawing must not go.)

      // The file's kept changes are looked for, then read: a text is typed meanwhile.
      // (The work is read twice: among all the works, then by itself — the first reading is let go of.)
      const opening = async (name, held) => {
        stub.nextOpen = { canceled: false, filePaths: [at(name)] };
        holdingRead = held;
        menu('open');
        await reading();
        heldReads.shift()();
        await reading();
      };
      {
        const { held } = await withKept('k1.konai');
        const before = stub.asked;
        await opening('k1.konai', held);
        await type('TYPED');
        readsGo();
        await settle();
        check('saving: a text typed while a file\'s kept changes are read is not lost: the file is not opened, and that is said', await words() === 'Front,TYPED' && await D('s.filePath') === at('front.konai') && await D('s.dirty') === true && stub.asked === before && (await toast()).includes('ファイルを開くのをやめました'), JSON.stringify([await words(), await D('s.filePath'), await toast()]));
        // The same with the Mermaid editor.
        const k2 = await withKept('k2.konai');
        await opening('k2.konai', k2.held);
        await writeMermaid();
        readsGo();
        await settle();
        check('saving: a diagram written in the Mermaid editor while a file\'s kept changes are read is not lost', await mermaidOpen() && (await mermaidText()).includes('HALF') && await words() === 'Front' && await D('s.filePath') === at('front.konai') && (await toast()).includes('ファイルを開くのをやめました'), JSON.stringify([await mermaidOpen(), await words(), await D('s.filePath'), await toast()]));
        await leaveMermaid();
      }
      // The file was changed meanwhile: its kept changes become a draft — told though the file is not opened in the
      // end —, and その下書きを開く waits for its work in the same way.
      {
        const { held } = await withKept('k6.konai', true);
        stub.nextOpen = { canceled: false, filePaths: [at('k6.konai')] };
        const before = stub.asked;
        let go = null;
        const opens = fsp.open; // (The setting aside is held as it writes the work's meta.)
        fsp.open = async (file, ...rest) => { if (!go && String(file) === path.join(path.dirname(held), 'meta.json.tmp')) await new Promise((ok) => { go = ok; }); return opens.call(fsp, file, ...rest); };
        try {
          menu('open');
          await waitFor('the kept changes are being made a draft', () => go !== null);
          await box('LATE');
        } finally {
          fsp.open = opens;
        }
        go();
        await waitFor('the question about what was drawn meanwhile', () => stub.asked > before);
        await until('the bar about the draft', `!document.getElementById('notice-bar').hidden && document.getElementById('notice-words').textContent.includes('k6（保存されなかった変更）')`);
        check('saving: kept changes that became a draft are told of, though the question is cancelled and the file not opened', stub.asked - before === 1 && await words() === 'Front,LATE' && await D('s.filePath') === at('front.konai') && await js(`!!document.querySelector('#notice-actions [data-notice="open-draft"]')`), JSON.stringify([stub.asked - before, await words(), await D('s.filePath')]));
        menu('save');
        await idle();
        stub.nextOpen = null;
        for (const [what, begin, kept] of [['a text typed', () => type('TYPED2'), async () => await words() === 'Front,LATE,TYPED2'], ['a diagram written in the Mermaid editor', writeMermaid, async () => await mermaidOpen() && (await mermaidText()).includes('HALF')]]) {
          holdingRead = held;
          await js(`document.querySelector('#notice-actions [data-notice="open-draft"]').click()`);
          await reading();
          await begin();
          readsGo();
          await settle();
          check(`saving: ${what} while その下書きを開く reads the draft is not lost`, await kept() && await D('s.filePath') === at('front.konai') && (await toast()).includes('開くのをやめました'), JSON.stringify([await words(), await mermaidOpen(), await D('s.filePath'), await toast()]));
          if (await mermaidOpen()) await leaveMermaid();
          menu('save');
          await idle();
        }
      }
      // 保存済みの中身に戻す: "yes", and the file takes a while to be read. (The Mermaid editor does not open until that is over.)
      for (const [what, begin, kept] of [
        ['drawn', () => box('AFTER'), async () => await words() === 'A,AFTER,GIVEN-UP'],
        ['typed', () => type('AFTER'), async () => await words() === 'A,AFTER,GIVEN-UP'],
      ]) {
        await drawingAt('back.konai', 'A');
        await box('GIVEN-UP');
        stub.msgResponse = 0;
        holdingRead = at('back.konai');
        const before = stub.asked;
        menu('revert');
        await waitFor('the question before going back', () => stub.asked > before);
        await reading();
        await begin();
        readsGo();
        await settle();
        stub.msgResponse = 2;
        check(`saving: what is ${what} after "go back to what is saved", while the file is read, is not lost: the drawing stays, and that is said`, await kept() && await D('s.dirty') === true && (await toast()).includes('戻すのをやめました'), JSON.stringify([await words(), await D('s.dirty'), await toast()]));
      }
      // 新規, while the draft before is written: a text typed, a diagram begun.
      for (const [what, begin, kept] of [
        ['a text typed', () => type('TYPED3'), async () => (await js(`(async () => { for (const w of await window.konai.worksList()) if (((await window.konai.workPeek(w.id)) ?? '').includes('TYPED3')) return true; return false; })()`))],
        ['a diagram written in the Mermaid editor', writeMermaid, async () => await words() === 'DRAFT' && await mermaidOpen() && (await mermaidText()).includes('HALF')],
      ]) {
        await drawingAt('front.konai', 'Front');
        menu('new');
        await until('a new drawing', `window.__konaiDebug.state.elements.length === 0 && window.__konaiDebug.state.filePath === null`);
        await box('DRAFT');
        let go = null;
        onWorkWrite = () => (go ? Promise.resolve() : new Promise((ok) => { go = ok; }));
        menu('new');
        await waitFor('the draft is being written', () => go !== null);
        await begin();
        go();
        await settle();
        onWorkWrite = null;
        check(`saving: ${what} while 新規 waits for the draft to be written is not lost`, await kept(), JSON.stringify([await words(), await mermaidOpen(), await toast()]));
        if (await mermaidOpen()) await leaveMermaid();
      }
      // 新規 twice, quickly: the draft is kept, and nothing is asked (it was not lost: another drawing had come).
      {
        await drawingAt('front.konai', 'Front');
        menu('new');
        await until('a new drawing', `window.__konaiDebug.state.elements.length === 0 && window.__konaiDebug.state.filePath === null`);
        await box('TWICE');
        const before = stub.asked, done = await js(`window.__konaiDebug.menuDone()`);
        let writes = 0, go = null;
        onWorkWrite = () => (++writes === 1 ? new Promise((ok) => { go = ok; }) : sleep(200));
        menu('new');
        menu('new');
        await waitFor('the draft is being written', () => go !== null);
        go();
        await until('both are done', `window.__konaiDebug.menuDone() >= ${done + 2} && window.__konaiDebug.state.elements.length === 0`);
        onWorkWrite = null;
        const those = () => js(`(async () => { const out = []; for (const w of await window.konai.worksList()) if (((await window.konai.workPeek(w.id)) ?? '').includes('TWICE')) out.push(w.open); return out; })()`);
        await waitFor('the draft is let go of', async () => (await those()).join() === 'false');
        check('saving: 新規 twice in a row over a draft asks nothing, and the draft is kept once', stub.asked === before && (await those()).join() === 'false' && await shown() === '', JSON.stringify([stub.asked - before, await those(), await shown()]));
      }
    });

    // ---- the file changed outside while the app writes ----
    await part('a change from outside while the file is written', async () => {
      const outside = (name, from, to) => {
        const doc = JSON.parse(fs.readFileSync(at(name), 'utf8'));
        doc.elements.find((e) => e.labels.center === from).labels.center = to;
        fs.writeFileSync(at(name), JSON.stringify(doc, null, 2));
      };
      await js(`window.__konaiDebug.state.live.autosave = false`);
      // While the writing takes its time (a slow disk): what the file is changed to meanwhile is not in what is written.
      await drawingAt('late.konai', 'A');
      await box('B');
      holding = true;
      menu('save');
      await heldIs(1);
      outside('late.konai', 'A', 'A from outside');
      await sleep(300);
      letGo();
      await waitFor('the write is done', () => written.length === 1);
      await until('the change from outside is in the drawing', `window.__konaiDebug.state.elements.some((e) => e.labels?.center === 'A from outside')`, 3000);
      await sleep(300);
      check('saving: what is changed outside while the file is written comes into the drawing, which stays unsaved', await shown() === 'A from outside,B' && await D('s.dirty') === true && onDisk('late.konai') === 'A,B', JSON.stringify([await shown(), await D('s.dirty'), onDisk('late.konai')]));
      holding = false;
      menu('save');
      await idle();
      check('saving: and the next save writes both', onDisk('late.konai') === 'A from outside,B' && await shown() === 'A from outside,B', onDisk('late.konai'));

      // A change from outside on its way to the page (who made it is being looked up) when a save is written: the
      // page hears of it before it hears that the file is saved — else it would take what it added for taken away.
      await drawingAt('told.konai', 'A');
      await box('mine');
      holdingWho = true;
      outside('told.konai', 'A', 'A2');
      await waitFor('the change is on its way to the page', () => heldReads.length > 0);
      menu('save');
      await waitFor('the write is done', () => written.length === 1);
      await sleep(400);
      readsGo();
      await until('the change from outside is in the drawing', `window.__konaiDebug.state.elements.some((e) => e.labels?.center === 'A2')`, 3000);
      await sleep(300);
      const after = await shown();
      menu('save');
      await idle();
      check('saving: a change from outside handed on while a save is written does not take away what the person added', after === 'A2,mine' && await shown() === 'A2,mine' && onDisk('told.konai') === 'A2,mine', JSON.stringify([after, await shown(), onDisk('told.konai')]));
      await js(`window.__konaiDebug.state.live.autosave = true`);
    });

    // ---- the theme and the paper are the drawing's ----
    await part('the look of the drawing', async () => {
      const file = () => JSON.parse(fs.readFileSync(at('look.konai'), 'utf8')).appState;
      await drawingAt('look.konai', 'A');
      const given = await js(`window.__konaiDebug.applyOps([{ op: 'theme', name: 'pop' }]).ok`);
      await sleep(200);
      check('saving: a theme given to the drawing, no element changed, leaves it unsaved', given && await D('s.theme') === 'pop' && await D('s.dirty') === true && (await title()).startsWith('● '), JSON.stringify([given, await D('s.theme'), await title()]));
      menu('save');
      await idle();
      check('saving: and is saved with it', file().theme === 'pop' && !(await title()).startsWith('● '));
      const paper = await js(`window.__konaiDebug.applyOps([{ op: 'paper', color: 'cream' }]).ok`);
      await sleep(200);
      check('saving: so does a paper colour given by an operation', paper && await D('s.dirty') === true && (await title()).startsWith('● '));
      menu('save');
      await idle();
      // 設定 → 使う: the drawing is in that theme from then on.
      await js(`document.getElementById('more-button').click()`);
      await until('the … menu', `!!document.querySelector('#more-menu [data-item="settings"]')`);
      await js(`document.querySelector('#more-menu [data-item="settings"]').click()`);
      await until('the 設定 window', `!!document.querySelector('#settings-tabs [data-tab="themes"]')`);
      await js(`document.querySelector('#settings-tabs [data-tab="themes"]').click()`);
      await until('its themes', `!!document.querySelector('#settings-pane .st-theme[data-theme="mono"] [data-act="use"]')`);
      await js(`document.querySelector('#settings-pane .st-theme[data-theme="mono"] [data-act="use"]').click()`);
      await sleep(300);
      check('saving: 使う in 設定 gives the drawing another theme: it is unsaved', await D('s.theme') === 'mono' && await D('s.dirty') === true && (await title()).startsWith('● '), JSON.stringify([await D('s.theme'), await D('s.dirty'), await title()]));
      menu('save');
      await idle();
      check('saving: and is saved with it', file().theme === 'mono');
      await js(`document.querySelector('#settings-pane .st-theme[data-theme="mono"] [data-act="use"]').click()`);
      await sleep(300);
      check('saving: the theme the drawing is in already, used again, is no change', await D('s.dirty') === false);
      await js(`document.getElementById('settings-close').click()`);
    });

    // ---- the settings' default template ----
    await part('the default template', async () => {
      const settings = path.join(profile, 'settings.json');
      const before = fs.existsSync(settings) ? fs.readFileSync(settings, 'utf8') : null;
      const template = path.join(profile, 'templates', 'saving-start.konai');
      try {
        await drawingAt('template.konai', 'TPL');
        fs.mkdirSync(path.dirname(template), { recursive: true });
        fs.writeFileSync(template, fs.readFileSync(at('template.konai'), 'utf8'));
        const now = before ? JSON.parse(before) : { version: 1 };
        fs.writeFileSync(settings, JSON.stringify({ ...now, defaults: { ...now.defaults, template: 'saving-start' } }));
        stub.msgResponse = 1;
        menu('new');
        await until('a new drawing from the template', `window.__konaiDebug.state.filePath === null && window.__konaiDebug.state.elements.some((e) => e.labels?.center === 'TPL')`);
        await sleep(200);
        check('saving: a new drawing starts as the default template, with nothing to save', await shown() === 'TPL' && await D('s.dirty') === false);
        // The templates take a while to be read, and something is drawn first: the template is not laid over it.
        holdingTemplates = true;
        menu('new');
        await waitFor('the templates are being read', () => heldReads.length > 0);
        await box('MINE');
        readsGo();
        await sleep(600);
        const templateTyped = async () => {
          await js(`document.getElementById('canvas').focus()`);
          await key('t');
          await until('the text tool is on', `window.__konaiDebug.state.tool === 'text'`);
          for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x: 760, y: 560, button: 'left', clickCount: 1 });
          await until('a text is being typed', `!document.getElementById('text-editor').hidden`);
          await js(`document.getElementById('text-editor').value = 'TYPED4'`);
        };
        check('saving: what is drawn before the default template has come stays, unsaved, and the template is left out', await shown() === 'MINE' && await D('s.dirty') === true && (await title()).startsWith('● '), JSON.stringify([await shown(), await D('s.dirty')]));
        // A text being typed then is somebody's too: the next 新規 keeps it as a draft.
        holdingTemplates = true;
        menu('new');
        await waitFor('the templates are being read', () => heldReads.length > 0);
        await templateTyped();
        readsGo();
        await sleep(600);
        const left = await js(`window.__konaiDebug.state.elements.length`);
        menu('new');
        await until('a new drawing from the template', `window.__konaiDebug.state.filePath === null && window.__konaiDebug.state.elements.length > 0 && window.__konaiDebug.state.elements.every((e) => e.type !== 'text')`);
        const typed = () => js(`(async () => { const out = []; for (const w of await window.konai.worksList()) if (((await window.konai.workPeek(w.id)) ?? '').includes('TYPED4')) out.push(w.elements); return out; })()`);
        await waitFor('the text typed is in a draft', async () => (await typed()).length > 0);
        check('saving: a text being typed as the default template comes stays, the template is left out, and 新規 keeps it as a draft', left === 0 && (await typed()).join() === '1', JSON.stringify([left, await typed()]));
      } finally {
        if (before === null) fs.rmSync(settings, { force: true });
        else fs.writeFileSync(settings, before);
        fs.rmSync(template, { force: true });
      }
    });

    // ---- the app's own writing is no change from outside ----
    await part("the app's own writing, and saving by itself", async () => {
      await drawingAt('own.konai', 'A');
      await box('B');
      const taken = await D('live.taken');
      holding = true;
      menu('save');
      await heldIs(1);
      await relabel('B', 'B2');
      // The watch looks every second, and at any sign of life in the folder: at a file still as it was.
      fs.writeFileSync(at('own.konai.tmp'), 'x');
      fs.rmSync(at('own.konai.tmp'));
      await sleep(1400);
      letGo();
      await waitFor('the write is done', () => written.length === 1);
      await sleep(1600);
      check('saving: however long the writing takes, it is not taken for a change from outside', await D('live.taken') === taken && await D('live.linked') === false && await D('live.conflicts.length') === 0 && await D('live.seen') === null && await shown() === 'A,B2' && await D('s.dirty') === true, JSON.stringify(await D('({ taken: live.taken, linked: live.linked, conflicts: live.conflicts.length, seen: live.seen })')));
      // What live sync holds as the file's is what was written: a change from outside then meets the person's.
      holding = false;
      const doc = JSON.parse(fs.readFileSync(at('own.konai'), 'utf8'));
      doc.elements.find((e) => e.labels.center === 'A').labels.center = 'A from outside';
      fs.writeFileSync(at('own.konai'), JSON.stringify(doc, null, 2));
      await until('the change from outside is taken in', `window.__konaiDebug.state.live.taken > ${taken}`);
      check('saving: a change from outside after that comes in, and the unsaved change stays', await shown() === 'A from outside,B2' && await D('live.conflicts.length') === 0 && await D('live.linked') === true, await shown());

      // ---- saved by itself (linked) ----
      await waitFor('the unsaved change is saved by itself', () => onDisk('own.konai') === 'A from outside,B2');
      await idle();
      await sleep(300);
      written.length = 0;
      await box('C');
      holding = true;
      await heldIs(1);
      await box('D');
      letGo();
      await waitFor('the first is written', () => written.length === 1);
      await heldIs(1);
      check('saving by itself: what was changed meanwhile is saved by the next', labels(held[0].text) === 'A from outside,B2,C,D' && await D('s.dirty') === true, labels(held[0].text));
      // Pressed while it is written, with nothing new: not written again. And no save follows a save for ever.
      menu('save');
      letGo();
      await idle();
      holding = false;
      await sleep(2500);
      check('saving by itself: two contents, two writes, and then it is quiet', written.length === 2 && held.length === 0 && onDisk('own.konai') === 'A from outside,B2,C,D' && await D('s.dirty') === false, `${written.length} written`);

      // A change from outside that comes in while the file is written: it is not in the file, and is written next.
      await box('E');
      holding = true;
      await heldIs(1);
      const change = JSON.parse(await js(`window.__konaiDebug.sceneText()`));
      change.elements = change.elements.filter((e) => e.labels.center !== 'E');
      change.elements.find((e) => e.labels.center === 'C').labels.center = 'C from outside';
      wc.send('live-change', { file: at('own.konai'), text: JSON.stringify(change), revision: 'abc123', gone: false, by: 'agent' });
      await until('the change is taken in', `window.__konaiDebug.state.elements.some((e) => e.labels?.center === 'C from outside')`);
      letGo();
      await waitFor('the write is done', () => written.length === 3);
      holding = false;
      await waitFor('both are in the file', () => onDisk('own.konai') === 'A from outside,B2,C from outside,D,E', 5000);
      check('saving by itself: a change from outside taken in meanwhile is not lost', onDisk('own.konai') === 'A from outside,B2,C from outside,D,E', onDisk('own.konai'));
      await idle();

      // The same while the person is dragging: the change waits, and is not forgotten when the save ends.
      await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; s.live.autosave = false; document.getElementById('canvas').focus(); })()`);
      await key('v');
      await box('F');
      const f = await D(`(() => { const e = s.elements.find((e) => e.labels?.center === 'F'); return [e.x + e.width / 2, e.y]; })()`);
      written.length = 0;
      holding = true;
      menu('save');
      await heldIs(1);
      const move = (type, x, y, more = {}) => wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, ...more });
      move('mouseMove', f[0], f[1]);
      move('mouseDown', f[0], f[1]);
      move('mouseMove', f[0] + 40, f[1] + 5, { modifiers: ['leftButtonDown'] });
      move('mouseMove', f[0] + 80, f[1] + 10, { modifiers: ['leftButtonDown'] });
      await until('something is being dragged', `!!window.__konaiDebug.action()`);
      const late = JSON.parse(fs.readFileSync(at('own.konai'), 'utf8'));
      late.elements.find((e) => e.labels.center === 'D').labels.center = 'D from outside';
      wc.send('live-change', { file: at('own.konai'), text: JSON.stringify(late), revision: 'abc124', gone: false, by: 'agent' });
      await until('the change waits', `!!window.__konaiDebug.state.live.waiting`);
      letGo();
      await waitFor('the write is done', () => written.length === 1);
      await sleep(300);
      move('mouseUp', f[0] + 80, f[1] + 10);
      await until('the drag is over', `!window.__konaiDebug.action()`);
      await until('the change that waited comes in', `window.__konaiDebug.state.elements.some((e) => e.labels?.center === 'D from outside')`, 3000);
      check('saving: a change from outside that waits for a drag to end is not forgotten when a save ends', (await shown()).includes('D from outside') && (await shown()).includes('F') && await D('s.dirty') === true, await shown());
      holding = false;
      menu('save');
      await idle();

      // ---- a save that fails ----
      await js(`window.__konaiDebug.state.live.autosave = true`);
      // One that fails once (a file held for a moment by another program): tried again by itself, and nothing is told.
      await js(`window.__konaiDebug.state.live.autosave = true`);
      boxes = 0;
      failNext = 1;
      await box('G0');
      await waitFor('the write that failed once is tried again by itself', () => failNext <= 0 && onDisk('own.konai').includes('G0'), 15000);
      await idle();
      check('saving by itself: a write that fails once is tried again by itself, and nothing is told of it', failNext <= 0 && boxes === 0 && onDisk('own.konai').includes('G0') && await D('s.dirty') === false, `${boxes} told`);
      failNext = 0;
      // One that goes on failing: told once, after a few tries, and then left alone.
      failing = true;
      boxes = 0;
      written.length = 0;
      await box('G');
      await waitFor('the failed save is told', () => boxes > 0, 20000);
      await sleep(6000);
      check('saving by itself: a save that fails is told once, not tried again and again; the drawing stays unsaved', boxes === 1 && await D('s.dirty') === true, `${boxes} told`);
      failing = false;
      await box('H');
      await waitFor('the next change is saved by itself', () => onDisk('own.konai').includes('H'));
      await idle();
      check('saving by itself: the next change is saved again, with what failed before', onDisk('own.konai').includes('G') && onDisk('own.konai').includes('H'));
    });
    // ---- a picture that carries its drawing ----
    await part('a picture that carries its drawing', async () => {
      await drawingAt('picture.konai', 'A');
      // The picture waits for its fonts, held here: what is changed meanwhile is neither in it nor in what it carries.
      await js(`(() => { window.__fontsAsked = 0; const held = new Promise((go) => { window.__fontsGo = () => go([]); }); document.fonts.load = () => { window.__fontsAsked++; return held; }; })()`);
      stub.nextSave = { canceled: false, filePath: at('picture.png') };
      menu('exportPng');
      await until('the picture waits for its fonts', `window.__fontsAsked > 0`);
      await box('B');
      await js(`delete document.fonts.load; window.__fontsGo()`);
      await waitFor('the picture is written', () => fs.existsSync(at('picture.png')));
      stub.nextSave = null;
      stub.msgResponse = 1;
      stub.nextOpen = { canceled: false, filePaths: [at('picture.png')] };
      menu('open');
      await until('the picture is open', `window.__konaiDebug.state.filePath === null && window.__konaiDebug.state.elements.length > 0`);
      check('export: a picture carries the drawing it shows, not what was changed while it was drawn', await shown() === 'A', await shown());
    });
    // ---- a name given without its extension ----
    // The dialog asks before a file is written over, but about the name it was given (a): the app adds the
    // extension and writes a.konai, a file the dialog never looked at. So the app asks, when that file is there.
    await part('a name given without its extension', async () => {
      const mine = (name) => labels(fs.readFileSync(at(name), 'utf8'));
      /** The save dialogs answer with `answers` in turn, then Cancel; what each was offered is kept in `offered`. */
      const offered = [];
      const dialogs = (...answers) => { offered.length = 0; stub.nextSave = (options) => { offered.push(options.defaultPath); const a = answers.shift(); return a ? { canceled: false, filePath: at(a) } : { canceled: true }; }; };
      const asked = () => stub.asked - askedBefore;
      let askedBefore = 0;
      const begin = () => { askedBefore = stub.asked; stub.lastBox = null; written.length = 0; };

      await drawingAt('there.konai', 'OLD');
      await drawingAt('first.konai', 'NEW');
      // 名前を付けて保存 as "there": there.konai is another drawing's. Asked; "no": nothing written, the dialog again.
      await relabel('NEW', 'NEW2');
      begin();
      stub.msgResponse = 1;
      dialogs('there');
      menu('saveAs');
      await waitFor('the save dialog came back after "no"', () => offered.length === 2);
      await sleep(300);
      check('save without extension: a file that is there is asked about before it is written over', asked() === 1 && String(stub.lastBox?.message).includes('there.konai') && String(stub.lastBox?.message).includes('上書き'), `${asked()} asked: ${stub.lastBox?.message}`);
      check('save without extension: "no" writes nothing, and the drawing stays unsaved, in its own file', mine('there.konai') === 'OLD' && written.length === 0 && await D('s.dirty') === true && await D('s.filePath') === at('first.konai') && !fs.existsSync(at('there')), `${mine('there.konai')}, ${written.length} written`);
      check('save without extension: after "no" the dialog comes back, at the name as it was given (not the one with the extension, which a dialog that does not ask would write over at the next 保存)', offered[1] === at('there'), String(offered[1]));
      // The dialog back, 保存 is pressed as it stands (a dialog that asks nothing itself: Linux with no portal): asked again, nothing written.
      begin();
      stub.nextSave = (options) => { offered.push(options.defaultPath); return offered.length <= 2 ? { canceled: false, filePath: offered.length === 1 ? at('there') : options.defaultPath } : { canceled: true }; };
      offered.length = 0;
      menu('saveAs');
      await waitFor('the save dialog came back after the second "no"', () => offered.length === 3);
      await sleep(300);
      check('save without extension: 保存 pressed again in the dialog that came back is asked about again, and writes nothing', asked() === 2 && mine('there.konai') === 'OLD' && written.length === 0 && await D('s.dirty') === true && await D('s.filePath') === at('first.konai'), `${asked()} asked, ${mine('there.konai')}, ${written.length} written, offered ${offered.join(' | ')}`);
      // "Yes": written over, and the drawing is that file's now.
      begin();
      stub.msgResponse = 0;
      dialogs('there');
      menu('saveAs');
      await until('the drawing is saved as there.konai', `window.__konaiDebug.state.filePath === ${JSON.stringify(at('there.konai'))} && !window.__konaiDebug.state.dirty`);
      check('save without extension: "yes" writes the file over, asked once', asked() === 1 && offered.length === 1 && mine('there.konai') === 'NEW2', `${asked()} asked, ${offered.length} dialogs, ${mine('there.konai')}`);
      // The name as the dialog gave it (with its extension) is the dialog's to ask about: the app does not ask again.
      await relabel('NEW', 'NEW3');
      begin();
      stub.msgResponse = 1;
      dialogs('first.konai');
      menu('saveAs');
      await until('the drawing is saved as first.konai', `window.__konaiDebug.state.filePath === ${JSON.stringify(at('first.konai'))} && !window.__konaiDebug.state.dirty`);
      check('save with the extension: left to the dialog, the app does not ask a second time', asked() === 0 && mine('first.konai') === 'NEW3', `${asked()} asked`);
      // The open drawing's own file, named without its extension: what 保存 writes anyway. Not asked.
      await relabel('NEW', 'NEW4');
      begin();
      dialogs('first');
      menu('saveAs');
      await until('the drawing is saved to its own file', `!window.__konaiDebug.state.dirty`);
      check('save without extension: the open drawing\'s own file is written without a question', asked() === 0 && mine('first.konai') === 'NEW4' && await D('s.filePath') === at('first.konai'), `${asked()} asked`);
      // No file of that name: nothing to ask.
      begin();
      dialogs('fresh');
      menu('saveAs');
      await until('the drawing is saved as fresh.konai', `window.__konaiDebug.state.filePath === ${JSON.stringify(at('fresh.konai'))} && !window.__konaiDebug.state.dirty`);
      check('save without extension: a new name is written without a question', asked() === 0 && mine('fresh.konai') === 'NEW4', `${asked()} asked`);
      // A drawing never saved, its first 保存, as "there".
      stub.msgResponse = 1;
      stub.nextSave = null;
      menu('new');
      await until('a new drawing', `window.__konaiDebug.state.elements.length === 0 && window.__konaiDebug.state.filePath === null`);
      await box('FIRST');
      begin();
      dialogs('there');
      menu('save');
      await waitFor('the save dialog came back after "no" (first save)', () => offered.length === 2);
      await sleep(300);
      check('first save without extension: asked, and "no" writes nothing; the drawing stays unsaved and has no file', asked() === 1 && mine('there.konai') === 'NEW2' && await D('s.dirty') === true && await D('s.filePath') === null, `${asked()} asked, ${mine('there.konai')}`);

      // The pictures: PNG and SVG, the same way.
      for (const [ext, command] of [['png', 'exportPng'], ['svg', 'exportSvg']]) {
        const file = at(`pic.${ext}`);
        fs.writeFileSync(file, 'somebody else\'s');
        begin();
        stub.msgResponse = 1;
        dialogs('pic');
        menu(command);
        await waitFor(`the ${ext} dialog came back after "no"`, () => offered.length === 2, 15000);
        await sleep(300);
        check(`export ${ext} without extension: asked, and "no" writes nothing; the dialog comes back at the name as it was given`, asked() === 1 && String(stub.lastBox?.message).includes(`pic.${ext}`) && fs.readFileSync(file, 'utf8') === 'somebody else\'s' && offered[1] === at('pic') && !fs.existsSync(at('pic')), `${asked()} asked: ${stub.lastBox?.message}; then offered ${offered[1]}`);
        begin();
        stub.msgResponse = 0;
        dialogs('pic');
        menu(command);
        await waitFor(`the ${ext} is written over`, () => fs.readFileSync(file, 'utf8') !== 'somebody else\'s', 15000);
        check(`export ${ext} without extension: "yes" writes the file over, asked once`, asked() === 1 && offered.length === 1, `${asked()} asked, ${offered.length} dialogs`);
        begin();
        stub.msgResponse = 1;
        fs.writeFileSync(file, 'somebody else\'s');
        dialogs(`pic.${ext}`);
        menu(command);
        await waitFor(`the ${ext} is written again`, () => fs.readFileSync(file, 'utf8') !== 'somebody else\'s', 15000);
        check(`export ${ext} with the extension: left to the dialog, the app does not ask a second time`, asked() === 0, `${asked()} asked`);
      }
      stub.msgResponse = 2;
    });
  } finally {
    holding = false;
    failing = false;
    for (const h of held.splice(0)) h.go();
    readsGo();
    fsp.writeFile = real;
    fsp.readFile = realRead;
    fsp.readdir = realDir;
    fsp.open = realOpen;
    delete stub.lastErrorBox;
  }
};
