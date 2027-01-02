// Smoke, part of the step "usability": what a PNG is to hold is asked before its file is (issue #95). The picture
// alone is what comes chosen, every time, and nothing of the drawing is in its bytes; the drawing goes in only when
// it was chosen — never out of a drawing with a blur, also one beside what is selected, also one that came while
// the window was open. 開く shows .konai and .png at first, and says of a PNG with no drawing how to put it in.
// KONAI_PNG_SHOTS=<folder>: pictures of the window are put there.
const zlib = require('node:zlib');

module.exports = async function pngHolds({ stub, check, wc, js, key, click, sleep, fs, path, profile, until, fresh }) {
  const dir = path.join(profile, 'png-holds');
  fs.mkdirSync(dir, { recursive: true });
  const at = (name) => path.join(dir, name);
  const SECRET = '社外秘の文字ABC', ID = 'secretbox0000001';
  // (With a seed: one made up anew at every reading would be a change of the person's own, and live sync keeps those.)
  const shape = (id, x, more = {}) => ({ id, type: 'rectangle', x, y: 300, width: 200, height: 90, seed: 7, ...more });
  const blur = { id: 'blur000000000001', type: 'blur', x: 700, y: 300, width: 90, height: 60 };
  const write = (name, elements) => { fs.writeFileSync(`${at(name)}.tmp`, JSON.stringify({ type: 'konai-draw', version: 2, elements, appState: {} })); fs.renameSync(`${at(name)}.tmp`, at(name)); };
  const waitFor = async (what, cond, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) if (cond()) return true; check(`waited: ${what}`, false, 'not within the time'); return false; };
  const shown = `!document.getElementById('png-window').hidden`, gone = `document.getElementById('png-window').hidden`;
  const asks = () => js(`(() => { const q = (id) => document.getElementById(id), why = q('png-why'); return { title: q('png-title').textContent, picture: q('png-picture').checked, drawing: q('png-drawing').checked, can: !q('png-drawing').disabled, does: q('png-drawing-does').textContent, why: why.hidden ? '' : why.textContent, focus: document.activeElement.id }; })()`);
  const toast = () => js(`(() => { const t = document.getElementById('toast'); return t.hidden ? '' : t.textContent; })()`);
  const shot = async (name) => { if (process.env.KONAI_PNG_SHOTS) { await sleep(300); fs.writeFileSync(path.join(process.env.KONAI_PNG_SHOTS, name), (await wc.capturePage()).toPNG()); } };
  const open = async (name, n) => {
    stub.nextOpen = { canceled: false, filePaths: [at(name)] };
    wc.send('menu', 'open');
    await until(`${name} is open`, `window.__konaiDebug.state.elements.length === ${n} && window.__konaiDebug.state.filePath ${name.endsWith('.png') ? '=== null' : `=== ${JSON.stringify(at(name))}`}`);
    stub.nextOpen = null;
  };
  const whole = async () => { wc.send('menu', 'exportPng'); await until('the window asks what the PNG is to hold', shown); };
  const ofSelection = async (id) => {
    await js(`(() => { const d = window.__konaiDebug; d.state.view = { zoom: 1, scrollX: 0, scrollY: 0 }; d.select([${JSON.stringify(id)}]); })()`);
    const [x, y] = (await js(`window.__konaiDebug.frameOnScreen().center`)).map(Math.round);
    for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x, y, ...(type === 'mouseMove' ? {} : { button: 'right', clickCount: 1 }) });
    await until('the context menu is open', `!document.getElementById('context-menu').hidden`);
  };
  /** What a PNG file is made of: its chunks, and the drawing it carries (null: none). */
  const chunksOf = (file) => { const b = fs.readFileSync(file), out = []; for (let i = 8; i < b.length;) { const n = b.readUInt32BE(i); out.push({ type: b.toString('latin1', i + 4, i + 8), data: b.subarray(i + 8, i + 8 + n) }); i += 12 + n; } return out; };
  const carriedIn = (file) => { const c = chunksOf(file).find((k) => k.type === 'iTXt'); return c ? JSON.parse(zlib.inflateSync(c.data.subarray(15)).toString('utf8')) : null; };
  /** The picture and nothing else: no chunk but those of the pixels and the mark of who wrote it, and no word or id of the drawing in any byte. */
  const onlyPicture = (file) => {
    const all = fs.readFileSync(file), chunks = chunksOf(file);
    const odd = chunks.filter((c) => !['IHDR', 'IDAT', 'IEND', 'sRGB', 'gAMA', 'pHYs', 'sBIT'].includes(c.type) && !(c.type === 'tEXt' && c.data.toString('latin1') === 'Software\0konai-draw')).map((c) => c.type);
    const pixels = zlib.inflateSync(Buffer.concat(chunks.filter((c) => c.type === 'IDAT').map((c) => c.data)));
    const words = [SECRET, ID, 'elements', 'appState'].flatMap((w) => [Buffer.from(w, 'utf8'), Buffer.from(w, 'utf16le')]);
    return { ok: odd.length === 0 && !words.some((w) => all.includes(w) || pixels.includes(w)), odd };
  };
  /** Answered with the keys; the file is waited for until it is whole. */
  const answer = async (name, keys) => {
    fs.rmSync(at(name), { force: true });
    stub.nextSave = { canceled: false, filePath: at(name) };
    for (const k of keys) await key(k);
    await waitFor(`${name} is written`, () => fs.existsSync(at(name)) && fs.readFileSync(at(name)).subarray(-8, -4).toString('latin1') === 'IEND');
    stub.nextSave = null;
  };
  const box = shape(ID, 300, { labels: { center: SECRET } });

  stub.msgResponse = 1;
  await js(`window.__pngChoice = null`);
  try {
    await fresh();
    write('plain.konai', [box]);
    await open('plain.konai', 1);

    // The window, before any save dialog; given up, nothing is asked and nothing written.
    stub.lastSaveOptions = null;
    await whole();
    let now = await asks();
    check('png: before the save dialog the window asks what goes in: 画像のみ is chosen, and the other says that whoever gets it can change the drawing', stub.lastSaveOptions === null && now.picture && !now.drawing && now.can && now.why === '' && now.focus === 'png-picture' && now.does.includes('受け取った人が図形や文字を変更できます'), JSON.stringify(now));
    await shot('1-png-asks.png');
    await key('Delete');
    for (const name of ['new', 'undo', 'exportPng', 'exportSvg']) wc.send('menu', name);
    await sleep(300);
    check('png: while it asks, no key and no command of the menu reaches the drawing', await js(`${shown} && window.__konaiDebug.state.elements.length === 1`) && stub.lastSaveOptions === null);
    const went = [];
    for (let i = 0; i < 5; i++) { await key('Tab'); went.push(await js(`document.activeElement.id`)); }
    check('png: Tab goes round inside the window', went.join() === 'png-cancel,png-run,png-close,png-picture,png-cancel', went.join());
    await key('Escape');
    check('png: Esc gives it up: no save dialog', await until('the window is closed', gone) && stub.lastSaveOptions === null);

    // The picture alone.
    await whole();
    await answer('view.png', ['Enter']);
    const view = onlyPicture(at('view.png'));
    check('png: 画像のみ writes the pixels and konai-draw\'s mark only: no drawing, no word of it, in any byte', view.ok && carriedIn(at('view.png')) === null, JSON.stringify(view));
    // 開く: both kinds are there at first; a picture alone is not opened, and how to put it in is said.
    stub.lastErrorBox = null;
    stub.nextOpen = { canceled: false, filePaths: [at('view.png')] };
    wc.send('menu', 'open');
    await waitFor('the app says it cannot be opened', () => stub.lastErrorBox);
    stub.nextOpen = null;
    const first = stub.lastOpenOptions?.filters?.[0]?.extensions ?? [];
    check('open: the list shows .konai and .png at first', first.includes('konai') && first.includes('png'), JSON.stringify(stub.lastOpenOptions?.filters));
    check('open: a PNG with no drawing in it is not opened, and 画像を挿入 is pointed to', /図が入っていません/.test(stub.lastErrorBox) && stub.lastErrorBox.includes('「ファイル」→「画像を挿入…」') && await js(`window.__konaiDebug.state.filePath`) === at('plain.konai'), stub.lastErrorBox);

    // With the drawing; then asked anew, with 画像のみ chosen again.
    await whole();
    await key('Down');
    check('png: the arrow key chooses the other', (await asks()).drawing);
    await shot('2-png-with-drawing.png');
    await answer('edit.png', ['Enter']);
    check('png: 編集用の図を含める puts the drawing in', carriedIn(at('edit.png'))?.elements[0]?.labels?.center === SECRET);
    await whole();
    now = await asks();
    check('png: what was chosen before is not kept: 画像のみ again', now.picture && !now.drawing, JSON.stringify(now));
    await key('Escape');
    await until('the window is closed', gone);

    // It comes back, its words are changed, and it is saved as a file of its own; the picture stays as it is.
    const before = fs.readFileSync(at('edit.png'));
    await open('edit.png', 1);
    check('open: the drawing out of a picture says that it is saved as a new .konai', (await toast()).includes('edit.png に入っていた図を開きました（保存すると、新しい .konai になります）'), await toast());
    await js(`window.__konaiDebug.applyOps([{ op: 'label', id: ${JSON.stringify(ID)}, text: '直した' }])`);
    stub.nextSave = { canceled: false, filePath: at('again.konai') };
    wc.send('menu', 'save');
    await waitFor('it is saved', () => fs.existsSync(at('again.konai')));
    await until('it has its file', `window.__konaiDebug.state.filePath === ${JSON.stringify(at('again.konai'))}`);
    stub.nextSave = null;
    check('open: changed and saved, it is a file of its own, and the picture is as it was', JSON.parse(fs.readFileSync(at('again.konai'), 'utf8')).elements[0].labels.center === '直した' && before.equals(fs.readFileSync(at('edit.png'))));

    // A selection, and a blur beside it (not over it, not selected).
    await open('plain.konai', 1);
    await ofSelection(ID);
    await click('#context-menu [data-item=savePng]');
    await until('the window asks', shown);
    check('png: a selection\'s PNG is asked about too', (await asks()).picture && (await asks()).can && (await asks()).title === '選んだものを PNG で保存', JSON.stringify(await asks()));
    await answer('part.png', ['Enter']);
    check('png: a selection with 画像のみ: the pixels and the mark only', onlyPicture(at('part.png')).ok, JSON.stringify(onlyPicture(at('part.png'))));
    write('blurred.konai', [box, shape('other00000000001', 650), blur]);
    await open('blurred.konai', 3);
    await ofSelection(ID);
    await click('#context-menu [data-item=savePng]');
    await until('the window asks', shown);
    now = await asks();
    check('png: with a blur beside the selection the drawing cannot be chosen, and why is said', !now.can && now.picture && now.why.includes('選んでいないぼかし'), JSON.stringify(now));
    await shot('3-png-blur-beside-selection.png');
    await js(`document.getElementById('png-drawing').click()`);
    await answer('beside.png', ['Down', 'Enter']);
    check('png: … whatever is pressed, the picture alone is written', onlyPicture(at('beside.png')).ok, JSON.stringify(onlyPicture(at('beside.png'))));
    await whole();
    now = await asks();
    check('png: a whole drawing with a blur: it cannot be chosen, and why is said', !now.can && now.picture && now.why.includes('ぼかしがあるので選べません'), JSON.stringify(now));
    await key('Escape');
    await until('the window is closed', gone);

    // PNG としてコピー asks nothing.
    await open('plain.konai', 1);
    await ofSelection(ID);
    await click('#context-menu [data-item=copyPng]');
    await until('the copy is told', `document.getElementById('toast').textContent.startsWith('PNG を')`);
    check('png: PNG としてコピー asks nothing', await js(gone) && (await toast()) === 'PNG をコピーしました', await toast());

    // A blur put into the file from outside while the window asks: the drawing stays out, and that is said.
    await whole();
    await key('Down');
    write('plain.konai', [box, blur]);
    await until('the blur has come into the drawing', `window.__konaiDebug.state.elements.length === 2`);
    check('png: the window still asks, with the drawing chosen', await js(shown) && (await asks()).drawing);
    await answer('late.png', ['Enter']);
    await until('it is said', `document.getElementById('toast').textContent.includes('図を入れていません')`);
    check('png: a blur that came while it was asked keeps the drawing out', onlyPicture(at('late.png')).ok, JSON.stringify(onlyPicture(at('late.png'))));

    // What was selected is taken out of the file from outside while the window asks: nothing is written, and that is said.
    write('going.konai', [box, shape('other00000000001', 650)]);
    await open('going.konai', 2);
    await ofSelection(ID);
    await click('#context-menu [data-item=savePng]');
    await until('the window asks', shown);
    write('going.konai', [shape('other00000000001', 650)]);
    await until('the selected box is gone', `window.__konaiDebug.state.elements.length === 1`);
    stub.lastSaveOptions = null;
    await key('Enter');
    check('png: what was selected is gone when the answer comes: it is said, and no save dialog comes', await until('it is said', `document.getElementById('toast').textContent.includes('選んだものが無くなった')`, 5000) && stub.lastSaveOptions === null, await toast());

    // A drawing too long to go in (its text made so here: blanks after it): said, for the whole and for a selection; the picture alone is written.
    await open('plain.konai', 2);
    write('long.konai', [box]);
    await open('long.konai', 1);
    const long = async (go, name) => {
      stub.lastSaveOptions = null;
      await js(`document.getElementById('toast').textContent = ''`);
      await go();
      await until('the window asks', shown);
      await key('Down');
      await js(`(() => { const real = JSON.stringify; window.__realStringify = real; JSON.stringify = (v, ...rest) => { const t = real(v, ...rest); return v?.elements && v.appState ? t + ' '.repeat(200 * 1024 * 1024) : t; }; })()`);
      try {
        await key('Enter');
        check(`png: a drawing too long to go in (${name}): it is said that the picture alone can be written, and no save dialog comes`, await until('it is said', `/大きすぎて.*「画像のみ」なら書き出せます/.test(document.getElementById('toast').textContent)`, 5000) && stub.lastSaveOptions === null, await toast());
      } finally {
        await js(`void (JSON.stringify = window.__realStringify)`);
      }
    };
    await long(() => { wc.send('menu', 'exportPng'); }, 'the whole');
    await long(async () => { await ofSelection(ID); await click('#context-menu [data-item=savePng]'); }, 'a selection');
  } finally {
    stub.nextSave = stub.nextOpen = null;
    await js(`window.__pngChoice = 'drawing'`);
  }
};
