// Smoke step: small things found while going through the acceptance steps by hand.
// - Picking with the selection tool: the side of a box where an arrow arrives moves the box (the arrow's end stops
//   4 px short of the side, inside the pick's reach, and took the press); a box without a background is picked on
//   its words; its empty inside still picks what lies behind it; a selected arrow's end dot is still dragged.
// - テンプレートから作る: Ctrl+Enter places the chosen template right after it was chosen with a click (the
//   click's card is drawn again, and the focus used to fall out of the window, where only Esc was heard).
// - PNG・SVG の書き出し: the save dialog of a drawing saved to a file starts in that file's folder, offering the
//   drawing's name (it used to start in the home folder, as 無題.png, whatever was open).
// - The top row: the drawing's name at the top left (its file's name, 無題; ● with unsaved changes; cut short
//   when long), the zoom's buttons right of the bars, nothing over anything in a narrow window; 保存 and 名前を付けて
//   保存 are the ファイル menu's (the page has no button for them).
// Every wait is for a condition (see `until`), none for a time.
module.exports = async function usability({ stub, sleep, check, wc, js, key, drag, click, fs, path, profile, win, Menu }) {
  stub.msgResponse = 1; // "don't save" when asked about the drawing before
  const until = async (what, code, ms = 20000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) if (await js(code)) return true;
    check(`waited: ${what}`, false, 'not within the time');
    return false;
  };
  const count = `window.__konaiDebug.state.elements.length`;
  const fresh = async () => {
    wc.send('menu', 'new');
    await until('a new drawing is empty', `${count} === 0 && window.__konaiDebug.state.filePath === null`);
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; document.getElementById('canvas').focus(); })()`);
    await key('v');
    await until('the selection tool is on', `window.__konaiDebug.state.tool === 'selection'`);
  };
  /** The elements by key, with the points of a line where they are drawn; and the keys of what is selected. */
  const scene = () => js(`(() => {
    const s = window.__konaiDebug.state, out = { selected: s.elements.filter((el) => s.selectedIds.has(el.id)).map((el) => el.key).sort() };
    for (const el of s.elements) out[el.key] = { x: Math.round(el.x), y: Math.round(el.y), background: el.backgroundColor, from: el.startBinding?.elementId ?? null, to: el.endBinding?.elementId ?? null, id: el.id, ends: el.points ? [el.points[0], el.points.at(-1)].map((p) => [Math.round(el.x + p[0]), Math.round(el.y + p[1])]) : null };
    return out;
  })()`);
  const selectedIs = (...keys) => `(() => { const s = window.__konaiDebug.state; return JSON.stringify(s.elements.filter((el) => s.selectedIds.has(el.id)).map((el) => el.key).sort()) === ${JSON.stringify(JSON.stringify([...keys].sort()))}; })()`;
  const idle = `!window.__konaiDebug.action()`;
  /** A press and a release at one place, done when the gesture is over. */
  const press = async (x, y) => {
    wc.sendInputEvent({ type: 'mouseMove', x, y });
    wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
    await until('the press is over', idle);
  };
  const pull = async (from, to) => {
    await drag([from, [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2], to]);
    await until('the drag is over', idle);
  };
  const undo = async (code) => { await js(`document.getElementById('canvas').focus()`); await key('z', ['control']); await until('the undo is done', code); };

  // ---- Picking ----
  // Two boxes without a background, an arrow from a's right side to b's left; b has words. Behind the empty box
  // d (drawn after it) lies the small filled box e.
  await fresh();
  const clear = { backgroundColor: 'transparent' };
  const made = await js(`window.__konaiDebug.applyOps([
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 300, y: 250, width: 160, height: 80, style: ${JSON.stringify(clear)} } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', x: 600, y: 250, width: 160, height: 80, labels: { center: 'DB' }, style: ${JSON.stringify(clear)} } },
    { op: 'connect', ref: 'ab', from: 'a', to: 'b', kind: 'arrow' },
    { op: 'create', ref: 'e', element: { type: 'rectangle', x: 340, y: 450, width: 60, height: 40, style: { backgroundColor: '#ffc9c9', fillStyle: 'solid' } } },
    { op: 'create', ref: 'd', element: { type: 'rectangle', x: 300, y: 420, width: 200, height: 120, style: ${JSON.stringify(clear)} } },
  ]).ok`);
  await until('the boxes and the arrow are there', `${count} === 5`);
  const s0 = await scene();
  check('pick: the boxes have no background, the arrow is joined to both and its ends stop short of their sides',
    made && s0.a.background === 'transparent' && s0.b.background === 'transparent' && s0.d.background === 'transparent' && s0.ab.from === s0.a.id && s0.ab.to === s0.b.id
    && s0.ab.ends[0][1] === 290 && s0.ab.ends[0][0] > 460 && s0.ab.ends[0][0] <= 466 && s0.ab.ends[1][0] < 600 && s0.ab.ends[1][0] >= 594, JSON.stringify(s0));

  // The middle of a's right side, where the arrow leaves: the box is taken and moves, the arrow's end with it.
  await pull([460, 290], [460, 350]);
  await until('the box is let go', selectedIs('a'), 3000);
  const s1 = await scene();
  check('pick: a press on the side of a box where an arrow leaves moves the box, and the arrow stays joined',
    s1.selected.join() === 'a' && s1.a.y === 310 && s1.a.x === 300 && s1.ab.from === s1.a.id && s1.ab.to === s1.b.id && s1.ab.ends[0][1] > 300, JSON.stringify([s1.selected, s1.a, s1.ab]));
  await undo(`window.__konaiDebug.state.elements.find((el) => el.key === 'a').y === 250`);
  // Where the arrow arrives at b too.
  await press(900, 650);
  await until('nothing is selected', selectedIs());
  await press(600, 290);
  await until('the box the arrow arrives at is selected', selectedIs('b'), 3000);
  check('pick: a press on the side of a box where an arrow arrives selects the box', (await scene()).selected.join() === 'b', JSON.stringify((await scene()).selected));

  // The arrow is still picked along its line, and once selected its end dot is dragged (the box stays).
  await press(530, 290);
  await until('the arrow is selected', selectedIs('ab'), 3000);
  check('pick: the arrow is picked along its line', (await scene()).selected.join() === 'ab', JSON.stringify((await scene()).selected));
  await pull(s0.ab.ends[0], [480, 380]);
  await until('the end is let go', `window.__konaiDebug.state.elements.find((el) => el.key === 'ab').startBinding === null`, 3000);
  const s2 = await scene();
  check('pick: the selected arrow\'s end dot is still dragged off its box (the box stays where it is)',
    s2.ab.from === null && Math.abs(s2.ab.ends[0][0] - 480) <= 2 && Math.abs(s2.ab.ends[0][1] - 380) <= 2 && s2.a.x === 300 && s2.a.y === 250 && s2.selected.join() === 'ab', JSON.stringify([s2.selected, s2.a, s2.ab]));
  await undo(`window.__konaiDebug.state.elements.find((el) => el.key === 'ab').startBinding !== null`);

  // The words of a box without a background pick it, and it is dragged by them.
  await press(900, 650);
  await until('nothing is selected', selectedIs());
  await pull([680, 290], [680, 350]);
  await until('the box with words is let go', selectedIs('b'), 3000);
  const s3 = await scene();
  check('pick: a box without a background is picked and dragged by its words', s3.selected.join() === 'b' && s3.b.y === 310 && s3.b.x === 600, JSON.stringify([s3.selected, s3.b]));
  await undo(`window.__konaiDebug.state.elements.find((el) => el.key === 'b').y === 250`);

  // Its empty inside is not it: beside its words nothing is picked, and what lies behind an empty box is.
  await press(900, 650);
  await press(630, 270);
  await until('nothing is selected', selectedIs());
  await press(450, 500);
  const inside = (await scene()).selected.join();
  await press(370, 470);
  await until('the box behind is selected', selectedIs('e'), 3000);
  check('pick: the empty inside of a box without a background picks nothing, and what lies behind it is picked through it', inside === '' && (await scene()).selected.join() === 'e', JSON.stringify([inside, (await scene()).selected]));

  // A short arrow seen from far: on its line the arrow is picked, on the sides it is joined to the boxes — at
  // every zoom (the press reaches 6 screen px, which is 60 px of the drawing at 10%: the boxes took the arrow whole).
  const lookAt = (x, y, zoom) => js(`(() => { const d = window.__konaiDebug; d.state.view = { zoom: ${zoom}, scrollX: ${640 / zoom - x}, scrollY: ${400 / zoom - y} }; d.select([]); })()`);
  for (const gap of [40, 24]) {
    await fresh();
    await js(`window.__konaiDebug.applyOps([
      { op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 0, width: 160, height: 80, style: ${JSON.stringify(clear)} } },
      { op: 'create', ref: 'b', element: { type: 'rectangle', x: ${160 + gap}, y: 0, width: 160, height: 80, style: ${JSON.stringify(clear)} } },
      { op: 'connect', ref: 'ab', from: 'a', to: 'b', kind: 'arrow' },
    ]).ok`);
    await until('the two boxes and the arrow are there', `${count} === 3`);
    for (const zoom of [0.1, 0.25, 0.5, 1]) {
      const got = [];
      // The middle of the arrow, the side of each box where it is joined (each brought under the same place of the screen).
      for (const [x, want] of [[160 + gap / 2, 'ab'], [160, 'a'], [160 + gap, 'b']]) {
        await lookAt(x, 40, zoom);
        await until('nothing is selected', selectedIs());
        await press(640, 400);
        await until(`${want} is selected`, selectedIs(want), 3000);
        got.push((await scene()).selected.join());
      }
      check(`pick: boxes ${gap} px apart at ${zoom * 100}%: the arrow on its line, each box on its side`, got.join() === 'ab,a,b', got.join());
    }
  }

  // ---- テンプレートから作る: Ctrl+Enter ----
  await fresh();
  const windowOpen = `!document.getElementById('template-window').hidden`;
  const focusIn = () => js(`(() => { const a = document.activeElement, w = document.getElementById('template-window'); return { inside: w.contains(a), on: a ? a.id || a.className || a.tagName : null }; })()`);
  const openPick = async () => {
    await click('#more-button');
    await until('the … menu opens', `!!document.querySelector('#more-menu [data-item="templates"]')?.offsetParent`);
    await click('#more-menu [data-item="templates"]');
    // (The list is drawn again once the folders are read, and the search box then has the focus.)
    await until('the template window is open with its list', `${windowOpen} && document.querySelectorAll('#template-list .tpl-card').length > 0 && document.activeElement?.id === 'template-query'`);
  };
  await openPick();
  check('templates: the window says Ctrl+Enter places', (await js(`document.getElementById('template-keys').textContent`)).includes('Ctrl+Enter 置く'));
  // A template chosen with a real click (the card takes the focus, and is drawn again as the chosen one).
  const card = await js(`(() => { const r = document.querySelector('#template-list .tpl-card').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
  wc.sendInputEvent({ type: 'mouseMove', x: card[0], y: card[1] });
  wc.sendInputEvent({ type: 'mouseDown', x: card[0], y: card[1], button: 'left', clickCount: 1 });
  wc.sendInputEvent({ type: 'mouseUp', x: card[0], y: card[1], button: 'left', clickCount: 1 });
  await until('a template is chosen', `document.querySelector('#template-list .tpl-card[aria-pressed="true"]') && !document.getElementById('template-run').disabled`);
  const after = await focusIn();
  check('templates: after a template is chosen with a click, the focus is still in the window', after.inside, JSON.stringify(after));
  await key('Enter', ['control']);
  const placed = await until('Ctrl+Enter right after choosing a template places it', `document.getElementById('template-window').hidden && ${count} > 0`, 5000);
  check('templates: Ctrl+Enter right after choosing a template with a click places it', placed, JSON.stringify(await focusIn()));
  if (!placed) await key('Escape');
  await until('the template window is closed', `document.getElementById('template-window').hidden`);

  // With the focus anywhere else in the window: the search box, a word to write over.
  for (const [where, focus] of [['the search box', `document.getElementById('template-query').focus()`], ['a word of the template', `(document.querySelector('#template-detail input[data-slot]') ?? document.getElementById('template-query')).focus()`]]) {
    await fresh();
    await openPick();
    await click('#template-list .tpl-card');
    await until('a template is chosen', `document.querySelector('#template-list .tpl-card[aria-pressed="true"]') && !document.getElementById('template-run').disabled`);
    await js(focus);
    await key('Enter', ['control']);
    const ok = await until(`Ctrl+Enter in ${where} places the template`, `document.getElementById('template-window').hidden && ${count} > 0`, 5000);
    check(`templates: Ctrl+Enter with the focus in ${where} places the chosen template`, ok, JSON.stringify(await focusIn()));
    if (!ok) await key('Escape');
    await until('the template window is closed', `document.getElementById('template-window').hidden`);
  }
  // Nothing chosen: Ctrl+Enter places nothing and the window stays. Something placed late would be missed by one
  // look: the page is watched for a while, and then made to answer once more (after anything it still had to do).
  const stays = async (code, ms = 1500) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) if (!(await js(code))) return false;
    await js(`new Promise((done) => requestAnimationFrame(() => setTimeout(done)))`);
    return js(code);
  };
  await fresh();
  await openPick();
  await key('Enter', ['control']);
  check('templates: Ctrl+Enter with nothing chosen places nothing and leaves the window open', await stays(`${windowOpen} && ${count} === 0`));
  // Typing Japanese: the Enter that ends a conversion places nothing, even with Ctrl held and a template chosen.
  await click('#template-list .tpl-card');
  await until('a template is chosen', `document.querySelector('#template-list .tpl-card[aria-pressed="true"]') && !document.getElementById('template-run').disabled`);
  const composing = (target) => js(`(() => { const t = ${target}; t.focus(); t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', ctrlKey: true, isComposing: true, bubbles: true, cancelable: true })); })()`);
  await composing(`document.getElementById('template-query')`);
  const inBox = await stays(`${windowOpen} && ${count} === 0`);
  // (With the focus on the page, where the window's keys are heard too.)
  await js(`document.activeElement?.blur()`);
  await composing(`document.body`);
  check('templates: an Enter that ends a conversion (isComposing) places nothing, in a box of the window or with the focus on the page', inBox && await stays(`${windowOpen} && ${count} === 0`), JSON.stringify([inBox, await js(count)]));
  await key('Escape');
  await until('Esc closes the template window', `document.getElementById('template-window').hidden`);

  // Where an export's save dialog starts, and 名前を付けて保存's. The dialog is the stub's (main.cjs): what it was asked is read, and it
  // answers Cancel unless a file is set.
  {
    const dir = path.join(profile, 'export-start'), konai = path.join(dir, 'hand.konai'), png = path.join(dir, 'hand.png');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(konai, JSON.stringify({ type: 'konai-draw', version: 2, elements: [{ id: 'box1', type: 'rectangle', x: 300, y: 200, width: 160, height: 80 }], appState: {} }));
    /** The options the save dialog is opened with by `go`; null when none opened. */
    const asked = async (go) => {
      stub.lastSaveOptions = null;
      await go();
      for (const end = Date.now() + 20000; Date.now() < end && !stub.lastSaveOptions; await sleep(25));
      return stub.lastSaveOptions;
    };
    const open = async (file, isFiles) => {
      stub.nextOpen = { canceled: false, filePaths: [file] };
      wc.send('menu', 'open');
      await until(`${path.basename(file)} is open`, `${count} === 1 && (window.__konaiDebug.state.filePath === null) === ${!isFiles}`);
      stub.nextOpen = null;
    };
    const menu = (action) => () => { wc.send('menu', action); };
    const selectionPng = async () => {
      await js(`window.__konaiDebug.select(['box1'])`);
      const [x, y] = (await js(`window.__konaiDebug.frameOnScreen().center`)).map(Math.round);
      wc.sendInputEvent({ type: 'mouseMove', x, y });
      wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'right', clickCount: 1 });
      wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'right', clickCount: 1 });
      await until('the context menu is open', `!document.getElementById('context-menu').hidden`);
      await click('#context-menu [data-item=savePng]');
    };
    stub.nextSave = null;
    await fresh();
    await open(konai, true);
    await js(`(() => { window.__konaiDebug.state.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
    const whole = await asked(menu('exportPng'));
    check('export: a saved drawing\'s PNG is offered in the drawing\'s folder, under the drawing\'s name', whole?.defaultPath === png, String(whole?.defaultPath));
    check('export: the dialog is told to ask before writing over a file', whole?.properties?.includes('showOverwriteConfirmation') === true, JSON.stringify(whole?.properties));
    const svg = await asked(menu('exportSvg'));
    check('export: a saved drawing\'s SVG is offered in the drawing\'s folder, under the drawing\'s name', svg?.defaultPath === path.join(dir, 'hand.svg'), String(svg?.defaultPath));
    // 名前を付けて保存 starts there too, offering the drawing's own file (保存 asks nothing: the file is known).
    const named = await asked(menu('saveAs'));
    check('save as: a saved drawing is offered in its folder, under its own name', named?.defaultPath === konai, String(named?.defaultPath));
    check('save as: the dialog is told to ask before writing over a file', named?.properties?.includes('showOverwriteConfirmation') === true, JSON.stringify(named?.properties));
    const part = await asked(selectionPng);
    check('export: the selection\'s PNG keeps its name (選択範囲.png), in the drawing\'s folder', part?.defaultPath === path.join(dir, '選択範囲.png'), String(part?.defaultPath));
    // A path the page says, which the user never chose: not taken (a tiny stand-in picture; the dialog is cancelled).
    const lied = await asked(() => js(`void window.konai.exportPng('data:image/png;base64,AAAA', undefined, null, ${JSON.stringify(path.join(profile, 'never-chosen', 'x.konai'))})`));
    check('export: a file the user never chose does not decide where the dialog starts', lied?.defaultPath === '無題.png', String(lied?.defaultPath));
    const liedSave = await asked(() => js(`void window.konai.saveFile('{}', null, false, ${JSON.stringify(path.join(profile, 'never-chosen', 'x.konai'))})`));
    check('save as: a file the user never chose does not decide where the dialog starts', liedSave?.defaultPath === '無題.konai', String(liedSave?.defaultPath));
    // The picture written, carrying its drawing; opened, it is a drawing with no file: 無題 again, not the picture's
    // own path (so the picture is not offered to be written over).
    stub.nextSave = { canceled: false, filePath: png };
    await asked(menu('exportPng'));
    for (const end = Date.now() + 20000; Date.now() < end && !fs.existsSync(png); await sleep(25));
    stub.nextSave = null;
    await open(png, false);
    const carried = await asked(menu('exportPng'));
    check('export: a drawing opened from a PNG that carries it has no file: 無題.png, not the PNG\'s own path', fs.existsSync(png) && carried?.defaultPath === '無題.png', String(carried?.defaultPath));
    const carriedSave = await asked(menu('saveAs'));
    check('save as: a drawing opened from a PNG that carries it has no file: it is offered under the picture\'s name, with no folder', carriedSave?.defaultPath === `${path.basename(png, '.png')}.konai`, String(carriedSave?.defaultPath));
    // The drawing's folder gone: the name alone (the dialog starts where the system says). The app watches the
    // folder of the drawing it shows, and on Windows a watched folder stays until the watch ends: another saved
    // drawing is opened first (the watch moves to its folder), and the export is asked for the first one's file —
    // one the user chose, in a folder no longer there.
    const elsewhere = path.join(profile, 'export-start-2'), other = path.join(elsewhere, 'other.konai');
    fs.mkdirSync(elsewhere, { recursive: true });
    fs.writeFileSync(other, fs.readFileSync(konai));
    await open(konai, true);
    await open(other, true);
    await until('the other drawing is the one open', `window.__konaiDebug.state.filePath === ${JSON.stringify(other)}`);
    for (const end = Date.now() + 20000; Date.now() < end && fs.existsSync(dir); await sleep(100)) try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* tried again */ }
    const gone = await asked(() => js(`void window.konai.exportPng('data:image/png;base64,AAAA', undefined, null, ${JSON.stringify(konai)})`));
    check('export: with the drawing\'s folder gone, the name alone is offered', !fs.existsSync(dir) && gone?.defaultPath === 'hand.png', `${fs.existsSync(dir) ? 'the folder is still there, ' : ''}${gone?.defaultPath}`);
    const goneSave = await asked(() => js(`void window.konai.saveFile('{}', null, false, ${JSON.stringify(konai)})`));
    check('save as: with the drawing\'s folder gone, the name alone is offered', !fs.existsSync(dir) && goneSave?.defaultPath === 'hand.konai', `${fs.existsSync(dir) ? 'the folder is still there, ' : ''}${goneSave?.defaultPath}`);
    // The drawing's folder gives no answer (a network folder gone quiet): the dialog opens all the same, with the
    // name alone, and however often the export is asked for, the folder is asked once — a question that never
    // answers holds a thread of the app's file work for good, and three of them stopped the autosave. The folder's
    // silence is made here: the app's question (fs.stat) about that one folder is never answered.
    {
      const fsp = require('node:fs/promises'), real = fsp.stat;
      let questions = 0;
      fsp.stat = (p, ...rest) => (p === elsewhere ? (questions++, new Promise(() => {})) : real(p, ...rest));
      try {
        const starts = [];
        const from = Date.now();
        for (let i = 0; i < 3; i++) starts.push((await asked(menu(i === 1 ? 'exportSvg' : 'exportPng')))?.defaultPath);
        const took = Date.now() - from;
        check('export: with the drawing\'s folder giving no answer, the dialog opens with the name alone, each time within a second or so', JSON.stringify(starts) === JSON.stringify(['other.png', 'other.svg', 'other.png']) && took < 6000, `${JSON.stringify(starts)} in ${took} ms`);
        check('export: a folder that gives no answer is asked once, however often the export is asked for', questions === 1, `${questions} questions`);
      } finally {
        fsp.stat = real;
      }
    }
    // A drawing never saved: as before.
    await fresh();
    await js(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', key: 'u', x: 300, y: 200, width: 160, height: 80 } }])`);
    await until('a box is drawn', `${count} === 1`);
    const unsaved = [await asked(menu('exportPng')), await asked(menu('exportSvg'))];
    check('export: a drawing never saved is offered as 無題.png and 無題.svg, with no folder', unsaved[0]?.defaultPath === '無題.png' && unsaved[1]?.defaultPath === '無題.svg', JSON.stringify(unsaved.map((o) => o?.defaultPath)));
    // (The name comes a moment after the drawing: waited for here — a drawing that gets none fails.)
    await until('the new drawing has its name', `window.__konaiDebug.workName() !== ''`);
    const unsavedSaves = [await asked(menu('saveAs')), await asked(menu('save'))];
    check('save as: a drawing never saved is offered under its name as a draft (無題 N.konai), with no folder (保存 and 名前を付けて保存)', /^無題 \d+\.konai$/.test(unsavedSaves[0]?.defaultPath ?? '') && unsavedSaves[1]?.defaultPath === unsavedSaves[0]?.defaultPath && unsavedSaves[0]?.defaultPath === `${await js('window.__konaiDebug.workName()')}.konai`, JSON.stringify(unsavedSaves.map((o) => o?.defaultPath)));
  }

  // ---- What a PNG is to hold, asked before its file is; what 開く shows ----
  await require('./pngHolds.cjs')({ stub, check, wc, js, key, click, sleep, fs, path, profile, until, fresh });

  // ---- The top row: the drawing's name, the bars, the zoom's buttons ----
  {
    const dir = path.join(profile, 'top-row'), hoge = path.join(dir, 'hoge.konai'), other = path.join(dir, 'other.konai');
    const long = path.join(dir, 'とても長い名前の図です-2026年12月の構成図-最終版-その2.konai');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(other, JSON.stringify({ type: 'konai-draw', version: 2, elements: [{ id: 'box1', type: 'rectangle', x: 300, y: 200, width: 160, height: 80 }], appState: {} }));
    /** What the top row shows, and where: the name as read (● before it when its mark is shown), its tooltip, the boxes. */
    const row = () => js(`(() => {
      const box = (id) => { const e = document.getElementById(id), r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, shown: !e.hidden && r.width > 0 }; };
      const name = document.getElementById('doc-name'), mark = document.getElementById('doc-name-mark'), text = document.getElementById('doc-name-text');
      return { name: (mark.hidden ? '' : mark.textContent + ' ') + text.textContent, markShown: !mark.hidden && getComputedStyle(mark).visibility === 'visible', markRoom: mark.getBoundingClientRect().width, textLeft: text.getBoundingClientRect().left, textRoom: (parseFloat(name.style.maxWidth) || 0) - 16 - 22, fontSize: getComputedStyle(name).fontSize, paper: name.style.getPropertyValue('--paper'), plate: getComputedStyle(name).backgroundColor, layer: getComputedStyle(name).zIndex, tip: name.dataset.tip, title: document.title,
        cut: text.scrollWidth > text.clientWidth || text.scrollHeight > text.clientHeight, long: name.classList.contains('long'), font: getComputedStyle(name).fontFamily,
        nameBox: box('doc-name'), bars: box('topbar'), zoom: box('zoom-bar'), low: document.getElementById('zoom-bar').classList.contains('low'), width: window.innerWidth, height: window.innerHeight,
        liveTop: getComputedStyle(document.documentElement).getPropertyValue('--live-top').trim() };
    })()`);
    // (無題: a drawing with no file bears its name as a draft — 無題 and a number, the first that is free.)
    const named = (name) => until(`the top left says ${name}`, `(() => { const m = document.getElementById('doc-name-mark'); const shown = (m.hidden ? '' : m.textContent + ' ') + document.getElementById('doc-name-text').textContent; return ${/無題$/.test(name) ? `/^${name} \\d+$/.test(shown)` : `shown === ${JSON.stringify(name)}`}; })()`);
    const over = (a, b) => a.shown && b.shown && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const saveTo = async (file, action) => {
      stub.nextSave = { canceled: false, filePath: file };
      wc.send('menu', action);
      await until(`the drawing is saved to ${path.basename(file)}`, `window.__konaiDebug.state.filePath === ${JSON.stringify(file)} && window.__konaiDebug.state.dirty === false`);
      stub.nextSave = null;
    };
    const box = (key, x) => js(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', key: ${JSON.stringify(key)}, x: ${x}, y: 300, width: 160, height: 80 } }])`);

    // The name: with every way a drawing gets its name or loses it.
    await fresh();
    await named('無題');
    let r = await row();
    check('top row: a drawing with no file bears its name as a draft (無題 N) at the top left, in the drawings\' handwriting, with no mark', /^無題 \d+$/.test(r.name) && r.name === await js('window.__konaiDebug.workName()') && !r.markShown && r.nameBox.shown && r.nameBox.left >= 0 && r.nameBox.top >= 0 && /Excalifont/.test(r.font) && /Xiaolai/.test(r.font) && r.title === `${r.name} — konai-draw`, JSON.stringify(r));
    check('top row: its tooltip says it has no file', r.tip === `${r.name}（まだファイルに保存していません）`, r.tip);
    await box('a', 300);
    await named('● 無題');
    r = await row();
    check('top row: a change not saved is marked ● before the name (as in the window\'s title)', r.markShown && /^● 無題 \d+ — konai-draw$/.test(r.title) && /保存していない変更があります/.test(r.tip), JSON.stringify(r));
    await saveTo(hoge, 'save');
    await named('hoge.konai');
    r = await row();
    check('top row: saved (ファイル → 保存), the name is the file\'s — not its path — and the mark is gone; the path is the tooltip', r.name === 'hoge.konai' && !r.markShown && r.tip === hoge && r.title === 'hoge.konai — konai-draw' && fs.existsSync(hoge), JSON.stringify(r));
    const clean = await row();
    await box('b', 520);
    await named('● hoge.konai');
    const changed = await row();
    check('top row: the mark keeps its place when it is not shown: the name\'s letters are where they were and as large, saved or changed', clean.markRoom > 0 && clean.markRoom === changed.markRoom && clean.textLeft === changed.textLeft && clean.textRoom === changed.textRoom && clean.nameBox.right === changed.nameBox.right && clean.fontSize === changed.fontSize && clean.long === changed.long, `${JSON.stringify(clean)} → ${JSON.stringify(changed)}`);
    wc.send('menu', 'save');
    await named('hoge.konai');
    check('top row: a change marks it again, and 保存 takes the mark away', (await row()).tip === hoge && JSON.parse(fs.readFileSync(hoge, 'utf8')).elements.length === 2);
    await saveTo(long, 'saveAs');
    await named(path.basename(long));
    r = await row();
    check('top row: 名前を付けて保存 names it by the new file at once', r.tip === long && fs.existsSync(long), JSON.stringify(r));
    check('top row: a long name is written smaller and cut short: it ends before the bars, and is not over them', r.long && r.cut && r.nameBox.shown && r.nameBox.right <= r.bars.left - 8 && !over(r.nameBox, r.bars), JSON.stringify(r));
    await box('c', 740);
    await named(`● ${path.basename(long)}`);
    r = await row();
    check('top row: a long name keeps its mark in sight when it is cut short', r.markShown && r.nameBox.right <= r.bars.left - 8, JSON.stringify(r));
    stub.nextOpen = { canceled: false, filePaths: [other] };
    wc.send('menu', 'open');
    await named('other.konai');
    stub.nextOpen = null;
    r = await row();
    check('top row: 開く names it by the file opened, on one line again', r.tip === other && !r.long && !r.cut && !r.markShown, JSON.stringify(r));
    await fresh();
    await named('無題');
    check('top row: 新規 makes it 無題 N again', /^無題 \d+（まだファイルに保存していません）$/.test((await row()).tip), (await row()).tip);

    // Names of every length: none is written large when saved and small when changed (the mark of unsaved changes
    // took 22 px of the name's room, so a name that just fitted went to the small two lines with every change).
    const flips = await js(`(() => {
      const s = window.__konaiDebug.state, was = [s.filePath, s.dirty], name = document.getElementById('doc-name'), out = [];
      const look = () => name.classList.contains('long') + ' ' + getComputedStyle(name).fontSize + ' ' + document.getElementById('doc-name-text').getBoundingClientRect().left;
      for (let n = 1; n <= 40; n++) {
        s.filePath = '/somewhere/' + 'n'.repeat(n) + '.konai';
        s.dirty = false; window.__konaiDebug.updateTitle(); const saved = look();
        s.dirty = true; window.__konaiDebug.updateTitle(); const changed = look();
        if (saved !== changed) out.push(n + ': ' + saved + ' → ' + changed);
      }
      const sizes = new Set();
      for (let n = 1; n <= 40; n++) { s.filePath = '/somewhere/' + 'n'.repeat(n) + '.konai'; window.__konaiDebug.updateTitle(); sizes.add(name.classList.contains('long')); }
      [s.filePath, s.dirty] = was; window.__konaiDebug.updateTitle();
      return { out, both: sizes.size };
    })()`);
    check('top row: no name, short or long, changes the size of its letters when the mark of unsaved changes comes', flips.out.length === 0 && flips.both === 2, JSON.stringify(flips));
    // A name with the signs of HTML in it is shown as it is written: letters, not elements (and nothing of it runs).
    const html = await js(`(() => {
      const s = window.__konaiDebug.state, was = [s.filePath, s.dirty], name = document.getElementById('doc-name'), text = document.getElementById('doc-name-text');
      const file = '<b id="made">bold<b><img src=x onerror="window.__nameRan=1">&amp;<script>window.__nameRan=2<script>.konai';
      s.filePath = '/somewhere/' + file; s.dirty = true; window.__konaiDebug.updateTitle();
      const out = { same: text.textContent === file, tip: name.dataset.tip, made: name.querySelectorAll('*').length, elements: !!document.getElementById('made') || name.querySelectorAll('b, img, script').length > 0, children: text.childNodes.length, kind: text.firstChild?.nodeType, title: document.title };
      [s.filePath, s.dirty] = was; window.__konaiDebug.updateTitle();
      return out;
    })()`);
    await sleep(200);
    check('top row: a name with <, >, & and quotes in it is shown as its letters: no element is made of it, and nothing in it runs', html.same && html.made === 2 && !html.elements && html.children === 1 && html.kind === 3 && html.tip.startsWith('/somewhere/<b id="made">') && await js(`window.__nameRan === undefined`), JSON.stringify(html));

    // The name's letters are a button: pressed, the list of drafts — with any tool, whatever is chosen.
    {
      const [lx, ly] = await js(`(() => { const r = document.getElementById('doc-name-text').getBoundingClientRect(); return [Math.round((r.left + r.right) / 2), Math.round((r.top + r.bottom) / 2)]; })()`);
      const press = () => { for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x: lx, y: ly, button: 'left', clickCount: 1 }); };
      const listShown = `!document.getElementById('works-window').hidden`;
      check('top row: on the name\'s letters the pointer meets the name — a button', await js(`document.elementFromPoint(${lx}, ${ly})?.id`) === 'doc-name-text' && await js(`getComputedStyle(document.getElementById('doc-name-text')).cursor`) === 'pointer');
      // (Just outside the letters' box — above it, on the plate — the press is the drawing's: the button is no wider than the letters.)
      const above = await js(`(() => { const r = document.getElementById('doc-name-text').getBoundingClientRect(), p = document.getElementById('doc-name').getBoundingClientRect(); return [Math.round((r.left + r.right) / 2), Math.round((p.top + r.top) / 2), Math.round(r.top - p.top)]; })()`);
      check('top row: the button is the letters\' box and no wider: above it, on the plate, the pointer meets the canvas', above[2] < 3 || await js(`document.elementFromPoint(${above[0]}, ${above[1]})?.id`) === 'canvas', JSON.stringify(above));
      await js(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', key: 'chosen', x: 400, y: 400, width: 100, height: 60 } }])`);
      await until('a box is drawn', `${count} === 1`);
      for (const [tool, letter, chosen] of [['selection', 'v', false], ['rectangle', 'r', false], ['selection', 'v', true], ['hand', 'h', true]]) {
        await key(letter);
        await until(`the tool is ${tool}`, `window.__konaiDebug.state.tool === ${JSON.stringify(tool)}`, 3000);
        await js(`window.__konaiDebug.select(${chosen ? `[window.__konaiDebug.state.elements[0].id]` : '[]'})`);
        press();
        const shown = await until(`the list is shown (${tool})`, listShown, 5000);
        const behind = await js(`(() => { const s = window.__konaiDebug.state; return { count: s.elements.length, chosen: s.selectedIds.size }; })()`);
        check(`top row: the name pressed with the ${tool} tool${chosen ? ', a box chosen' : ''}: the list of drafts is shown, and the drawing is as it was`, shown && behind.count === 1 && behind.chosen === (chosen ? 1 : 0), JSON.stringify(behind));
        await key('Escape');
        await until('the list is closed', `document.getElementById('works-window').hidden`, 5000);
      }
      await key('v');
      // Its tooltip over the letters, as any button's.
      wc.sendInputEvent({ type: 'mouseMove', x: 640, y: 500 });
      await sleep(100);
      wc.sendInputEvent({ type: 'mouseMove', x: lx - 1, y: ly });
      wc.sendInputEvent({ type: 'mouseMove', x: lx, y: ly });
      check('top row: the name has its tooltip over its letters too', await until('the tooltip over the letters', `(() => { const t = document.getElementById('tooltip'); return !t.hidden && t.textContent === document.getElementById('doc-name').dataset.tip; })()`, 5000));
      wc.sendInputEvent({ type: 'mouseMove', x: 640, y: 500 });
      await fresh();
      await named('無題');
    }
    // The rest of the name's plate is only read: the drawing under it (here: under the place of the mark of unsaved changes) is worked on as anywhere else.
    {
      const at = await js(`(() => { const r = document.getElementById('doc-name-mark').getBoundingClientRect(); return [Math.round((r.left + r.right) / 2), Math.round((r.top + r.bottom) / 2)]; })()`);
      const [x, y] = at;
      const S = (code) => js(`(() => { const s = window.__konaiDebug.state; return ${code}; })()`);
      const m = (type, extra = {}) => wc.sendInputEvent({ type, x, y, button: 'left', clickCount: 1, ...extra });
      check('top row: on the name\'s plate, beside its letters, the pointer meets the canvas, not the name', await js(`document.elementFromPoint(${x}, ${y})?.id`) === 'canvas' && await js(`getComputedStyle(document.getElementById('doc-name')).pointerEvents`) === 'none', JSON.stringify(at));
      // A box whose left side passes under the name: picked there, and moved from there. (A quarter down its side:
      // not on the handles of its corners and of its middle, which would change its size.)
      await js(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', key: 'under', x: ${x}, y: ${y - 30}, width: 300, height: 120 } }])`);
      await until('a box is drawn', `${count} === 1`);
      await js(`window.__konaiDebug.select([])`);
      await key('v');
      m('mouseMove'); m('mouseDown'); m('mouseUp');
      const picked = await until('the box is picked by a click on the name\'s plate', `window.__konaiDebug.state.selectedIds.size === 1`, 3000);
      // (Not a double click with the click before. The box reaches under the style panel: the view brought it beside that meanwhile.)
      await sleep(700);
      await js(`(() => { const d = window.__konaiDebug; d.state.view = { zoom: 1, scrollX: 0, scrollY: 0 }; d.select(d.state.selectedIds); })()`);
      await drag([[x, y], [x + 20, y + 15], [x + 50, y + 40]]);
      const moved = await S(`[Math.round(s.elements[0].x), Math.round(s.elements[0].y)]`);
      check('top row: a click on the name\'s plate picks the box under it, and a drag from there moves it', picked && moved[0] === x + 50 && moved[1] === y - 30 + 40, JSON.stringify(moved));
      // The wheel scrolls, Ctrl + the wheel zooms.
      await js(`window.__konaiDebug.select([])`);
      wc.sendInputEvent({ type: 'mouseWheel', x, y, deltaX: 0, deltaY: -120, canScroll: true });
      const scrolled = await until('the wheel over the name scrolls the drawing', `window.__konaiDebug.state.view.scrollY !== 0`, 3000);
      wc.sendInputEvent({ type: 'mouseWheel', x, y, deltaX: 0, deltaY: 120, canScroll: true, modifiers: ['control'] });
      const zoomedThere = await until('Ctrl + the wheel over the name zooms', `window.__konaiDebug.state.view.zoom !== 1`, 3000);
      check('top row: over the name the wheel scrolls the drawing and Ctrl + the wheel zooms it', scrolled && zoomedThere, JSON.stringify(await S('s.view')));
      await js(`(() => { window.__konaiDebug.state.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
      // The right button opens the canvas's menu.
      await js(`(() => { window.__menuAt = null; window.addEventListener('contextmenu', (e) => { window.__menuAt = e.target?.id || e.target?.tagName; }, { capture: true, once: true }); })()`);
      wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'right', clickCount: 1 });
      wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'right', clickCount: 1 });
      const menuShown = await until('the right button over the name opens the canvas\'s menu', `window.__menuAt === 'canvas' && !document.getElementById('context-menu').hidden`, 3000);
      check('top row: the right button over the name opens the canvas\'s menu', menuShown, String(await js(`window.__menuAt`)));
      await key('Escape');
      await until('the menu is closed', `document.getElementById('context-menu').hidden`);
      // The hand moves the view from there; the rectangle tool draws from there.
      await key('h');
      await drag([[x, y], [x + 30, y + 20], [x + 70, y + 50]]);
      const panned = await S(`[Math.round(s.view.scrollX), Math.round(s.view.scrollY)]`);
      check('top row: the hand moves the drawing by a drag that begins on the name', panned[0] === 70 && panned[1] === 50, JSON.stringify(panned));
      await js(`(() => { window.__konaiDebug.state.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
      await key('r');
      await drag([[x, y], [x + 60, y + 60], [x + 160, y + 130]]);
      const drawn = await until('a box is drawn by a drag that begins on the name', `${count} === 2`, 3000);
      const made = await S(`(() => { const e = s.elements[s.elements.length - 1]; return [Math.round(e.x), Math.round(e.y), Math.round(e.width), Math.round(e.height)]; })()`);
      check('top row: the rectangle tool draws a box by a drag that begins on the name', drawn && Math.abs(made[0] - x) <= 1 && Math.abs(made[1] - y) <= 1 && made[2] >= 150 && made[3] >= 120, JSON.stringify(made));
      await key('v');
      // Its tooltip all the same: shown when the pointer rests over the name, put away by a press.
      wc.sendInputEvent({ type: 'mouseMove', x: 640, y: 500 });
      await sleep(100);
      wc.sendInputEvent({ type: 'mouseMove', x: x - 1, y });
      wc.sendInputEvent({ type: 'mouseMove', x, y });
      const tipped = await until('the name\'s tooltip is shown when the pointer rests over it', `(() => { const t = document.getElementById('tooltip'); return !t.hidden && t.textContent === document.getElementById('doc-name').dataset.tip; })()`, 5000);
      const tipText = await js(`document.getElementById('tooltip').textContent`);
      await js(`window.__konaiDebug.select([])`);
      m('mouseDown'); m('mouseUp');
      const away = await until('a press puts the tooltip away', `document.getElementById('tooltip').hidden`, 3000);
      check('top row: the name still has its tooltip (the pointer resting over it), and a press puts it away', tipped && away && /^無題/.test(tipText), tipText);
      wc.sendInputEvent({ type: 'mouseMove', x: 640, y: 500 });
      await fresh();
      await named('無題');
    }
    // The name lies on the paper: under the text box, the panels and the floating windows, on a plate of the paper's colour.
    const layers = await js(`(() => {
      const name = document.getElementById('doc-name'), after = (el) => !!(name.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
      const over = [document.getElementById('text-editor'), ...document.querySelectorAll('.island, .floating, #topbar')];
      return { layer: getComputedStyle(name).zIndex, canvasBefore: !after(document.getElementById('canvas')), under: over.filter((el) => !after(el)).map((el) => el.id || el.className), count: over.length, paper: name.style.getPropertyValue('--paper'), plate: getComputedStyle(name).backgroundColor };
    })()`);
    check('top row: the name is under the text box, the panels and the floating windows (it comes right after the canvas, with no layer of its own)', layers.layer === 'auto' && layers.canvasBefore && layers.under.length === 0 && layers.count > 10, JSON.stringify(layers));
    check('top row: the name stands on a plate of the paper\'s colour', /^#[0-9a-f]{6}$/i.test(layers.paper) && layers.paper.toLowerCase() === (await js(`window.__konaiDebug.state.background`)).toLowerCase() && !/^rgba\(0, 0, 0, 0\)$|^transparent$/.test(layers.plate), JSON.stringify(layers));

    // Saving: the menu's, with its keys; the page has no button for it.
    const fileMenu = Menu.getApplicationMenu()?.items.find((i) => i.label === 'ファイル')?.submenu?.items.map((i) => [i.label, i.accelerator ?? '']) ?? [];
    const has = (label, keys) => fileMenu.some((i) => i[0] === label && i[1] === keys);
    check('top row: 保存 (Ctrl+S) and 名前を付けて保存 (Ctrl+Shift+S) are in the ファイル menu', has('保存', 'CmdOrCtrl+S') && has('名前を付けて保存…', 'CmdOrCtrl+Shift+S'), JSON.stringify(fileMenu));
    check('top row: the page has no button that saves the drawing', await js(`[...document.querySelectorAll('button')].filter((b) => /^(ファイル)?(保存|名前を付けて保存)/.test((b.textContent ?? '').trim()) && !b.closest('#library-editor, .lib-dialog, #template-window, #settings-window, #png-window')).map((b) => b.id || b.textContent).join(',')`) === '');

    // The zoom's buttons: right of the bars, in the row; the bars stay in the middle.
    r = await row();
    const [wasW, wasH] = win.getContentSize();
    check('top row: the zoom\'s buttons stand right of the bars, as high as they are, inside the window', !r.low && r.zoom.shown && r.zoom.left >= r.bars.right + 4 && r.zoom.left <= r.bars.right + 16 && Math.abs(r.zoom.top - r.bars.top) <= 1 && Math.abs(r.zoom.bottom - r.bars.bottom) <= 1 && r.zoom.right <= r.width - 8, JSON.stringify(r));
    check('top row: the bars are still in the middle, and nothing is over anything', Math.abs((r.bars.left + r.bars.right) / 2 - r.width / 2) <= 1 && !over(r.nameBox, r.bars) && !over(r.zoom, r.bars) && !over(r.nameBox, r.zoom), JSON.stringify(r));
    check('top row: the mark of the file\'s tie goes under the row, where the zoom\'s buttons are not', r.liveTop === '114px', r.liveTop);
    const zoomed = await js(`(() => { const z = () => window.__konaiDebug.state.view.zoom; const a = z(); document.getElementById('zoom-in').click(); const b = z(); document.getElementById('zoom-out').click(); const c = z(); return [a, b, c, document.getElementById('zoom-reset').textContent]; })()`);
    check('top row: the zoom\'s buttons work there', zoomed[1] > zoomed[0] && Math.abs(zoomed[2] - zoomed[0]) < 1e-9, JSON.stringify(zoomed));
    // Narrower windows: the name, the bars and the zoom's buttons are never over one another, and all are on the page.
    const laidOut = (w) => until(`the row is laid out for a window of ${w}`, `window.innerWidth <= ${w} && (() => { const b = document.getElementById('topbar').getBoundingClientRect(); return Math.abs((b.left + b.right) / 2 - window.innerWidth / 2) <= 1; })()`);
    const bad = [];
    let lowAt = null, hiddenAt = null;
    for (const w of [1200, 1100, 1040, 1000, 900, 760, 700, 640]) {
      win.setContentSize(w, wasH);
      await laidOut(w);
      await sleep(150);
      r = await row();
      if (over(r.nameBox, r.bars) || over(r.zoom, r.bars) || over(r.nameBox, r.zoom)) bad.push(`${w}: one over another ${JSON.stringify(r)}`);
      if (r.zoom.left < 0 || r.zoom.right > r.width || r.zoom.bottom > r.height || !r.zoom.shown) bad.push(`${w}: the zoom is off the page ${JSON.stringify(r.zoom)}`);
      if (r.nameBox.shown && r.nameBox.right > r.bars.left - 8) bad.push(`${w}: the name reaches the bars ${JSON.stringify(r)}`);
      if (r.nameBox.shown && r.textRoom < 90) bad.push(`${w}: the name is shown with room for a few letters only (${r.textRoom} px)`);
      if (r.low && lowAt === null) lowAt = w;
      if (!r.nameBox.shown && hiddenAt === null) hiddenAt = w;
      if (r.low && !(r.zoom.left <= 16 && r.zoom.bottom >= r.height - 16)) bad.push(`${w}: the zoom is neither in the row nor at the bottom left ${JSON.stringify(r.zoom)}`);
    }
    check('top row: in narrower windows nothing is over anything and the zoom\'s buttons stay on the page', bad.length === 0, bad.join(' | '));
    check('top row: with no room right of the bars the zoom\'s buttons go to the bottom left; with none left of them the name is not shown', lowAt !== null && hiddenAt !== null, `low at ${lowAt}, name hidden at ${hiddenAt}`);
    // With a file's name it is the same widths: no width shows 無題 and not the name of a file.
    const shownAt = async (file) => {
      await js(`(() => { const s = window.__konaiDebug.state; s.filePath = ${JSON.stringify(file)}; window.__konaiDebug.updateTitle(); })()`);
      const out = [];
      for (const w of [1230, 1180, 1120, 1060, 1000]) { win.setContentSize(w, wasH); await laidOut(w); await sleep(150); const q = await row(); out.push(`${q.width}:${q.nameBox.shown}${q.nameBox.shown && q.textRoom < 90 ? ':small' : ''}`); }
      return out.join(' ');
    };
    const untitledAt = await shownAt(null), fileAt = await shownAt('/somewhere/hoge.konai');
    await js(`(() => { const s = window.__konaiDebug.state; s.filePath = null; window.__konaiDebug.updateTitle(); })()`);
    check('top row: 無題 and a file\'s name are shown at the same widths, and never with room for a few letters only', untitledAt === fileAt && !/small/.test(fileAt) && /true/.test(fileAt) && /false/.test(fileAt), `${untitledAt} | ${fileAt}`);
    win.setContentSize(wasW, wasH);
    await until('the zoom\'s buttons are back in the row', `!document.getElementById('zoom-bar').classList.contains('low') && !document.getElementById('doc-name').hidden`);
    // A drawer beside the bars ends the row: the zoom's buttons are not under it.
    win.setContentSize(1440, wasH); await until('the page is 1440 wide', `window.innerWidth === 1440`); await js('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');
    await click('#library-button');
    await until('the library is open', `!document.getElementById('library').hidden`);
    await sleep(150);
    r = await row();
    const drawerLeft = await js(`document.getElementById('library').getBoundingClientRect().left`);
    check('top row: with the library open the zoom\'s buttons are not under the drawer (bottom left), and the name is not over the bars', r.zoom.right <= drawerLeft && r.low && !over(r.nameBox, r.bars), `${drawerLeft} ${JSON.stringify(r)}`);
    await click('#library-button');
    await until('the library is closed', `document.getElementById('library').hidden`);
    win.setContentSize(wasW, wasH); await until('the page is as wide as before', `window.innerWidth === ${wasW}`); await js('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');
    await until('the zoom\'s buttons are back in the row', `!document.getElementById('zoom-bar').classList.contains('low')`);
    // On a dark paper the name is written light.
    await js(`(() => { const s = window.__konaiDebug.state; window.__paperWas = s.background; s.background = '#1e1e1e'; })()`);
    await box('d', 300);
    await named('● 無題');
    await until('the name is told of the dark paper', `document.getElementById('doc-name').classList.contains('on-dark')`, 5000);
    const ink = await js(`getComputedStyle(document.getElementById('doc-name')).color`);
    const darkPlate = await js(`document.getElementById('doc-name').style.getPropertyValue('--paper')`);
    await js(`(() => { window.__konaiDebug.state.background = window.__paperWas; })()`);
    check('top row: on a dark paper the name is written light, on a plate of that paper', /rgb\(24\d, 24\d, 24\d\)/.test(ink) && darkPlate === '#1e1e1e', `${ink} on ${darkPlate}`);
    await fresh();
    await named('無題');
  }

  // ---- The scratchpad (scratchpad.cjs) ----
  await require('./scratchpad.cjs')({ check, js, key, drag, click, fs, path, profile, wc, until });
};
