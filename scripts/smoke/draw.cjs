// Smoke test, the draw step (see main.cjs). Pure move from the former scripts/smoke.cjs.
module.exports = async (ctx) => {
  const { app, Menu, clipboard, dialog, nativeImage, fs, path, root, profile, stub, sleep, check, failures, win, wc, problems, js, key, mouse, drag, clickAt, click, els, view, typeText, pngFile, paste, sceneFile, prefsWritten } = ctx;
  const { until } = require('./wait.cjs')(ctx);
  // The colour picker: a code typed for the next line colour goes into the recent colours (the restore step
  // checks they came back); black from the palette then puts the next line colour back as it was.
  await key('r');
  check('the style panel has a current-colour button after the line colours and after the background colours', await js(`(() => { const s = document.querySelector('[data-picker="strokeColor"]'), b = document.querySelector('[data-picker="backgroundColor"]'); const after = (btn, row) => !!btn && btn.getClientRects().length > 0 && btn.getBoundingClientRect().left > document.querySelector(row).getBoundingClientRect().right - 1 && !btn.closest('[data-prop]'); return after(s, '.swatches[data-prop="strokeColor"]') && after(b, '.swatches[data-palette="shape"]') && document.querySelectorAll('.swatches[data-palette="shape"] button').length === 5; })()`));
  await click('[data-picker="strokeColor"]'); await sleep(200);
  await js(`(() => { const i = document.getElementById('color-hex'); i.focus(); i.value = '#5C940D'; i.dispatchEvent(new Event('input')); })()`);
  await key('Enter'); await sleep(200);
  check('a hex code picked with no selection is the next line colour and a recent colour', await js(`(() => { const s = window.__konaiDebug.state; return s.currentStyle.strokeColor === '#5c940d' && JSON.stringify(s.recentColors) === '["#5c940d"]'; })()`));
  await click('#color-picker .cp-grid [data-color="#1e1e1e"]'); await sleep(200);
  check('a palette colour is not a recent colour', await js(`(() => { const s = window.__konaiDebug.state; return s.currentStyle.strokeColor === '#1e1e1e' && JSON.stringify(s.recentColors) === '["#5c940d"]'; })()`));
  check('the recent colours are saved in the preferences', JSON.stringify((await prefsWritten()).recentColors) === '["#5c940d"]');
  await key('Escape');
  check('Esc closes the colour picker', await js(`document.getElementById('color-picker').hidden`));
  await key('r'); await drag([[320, 180], [400, 220], [520, 300]]);
  await click('[data-prop="backgroundColor"] [data-value="#ffc9c9"]');
  check('fill section appears with a background colour', !(await js(`document.querySelector('[data-section=fillStyle]').hidden`)));
  await click('[data-prop="fillStyle"] [data-value="hachure"]');
  // Tooltips are drawn by the page: a native one opens a popup window, which on GNOME Wayland
  // could leave the mouse cursor invisible over the canvas.
  check('no native title tooltips', (await js(`document.querySelectorAll('body [title]').length`)) === 0);
  const swatch = await js(`(() => { const r = document.querySelector('[data-prop="backgroundColor"] [data-value="#b2f2bb"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  mouse('mouseMove', ...swatch);
  // The tooltip comes half a second after the pointer rests: waited for (a FAIL line says so when it never comes).
  await require('./wait.cjs')(ctx).until('the colour\'s tooltip to show', `!document.getElementById('tooltip').hidden`);
  const tip = await js(`(() => { const t = document.getElementById('tooltip'); const r = t.getBoundingClientRect(); return { hidden: t.hidden, text: t.textContent, top: r.top }; })()`);
  check('hovering a colour shows its name below it', !tip.hidden && tip.text === 'うすい緑' && tip.top > swatch[1], JSON.stringify(tip));
  mouse('mouseMove', 700, 600);
  await require('./wait.cjs')(ctx).soon('the tooltip goes away on the canvas', `document.getElementById('tooltip').hidden`);
  await key('o');
  // Drawing tools show the page-drawn cross, not the system crosshair (invisible on some Wayland desktops).
  const cursor = await js(`getComputedStyle(document.getElementById('canvas')).cursor`);
  check('drawing tools use the page-drawn cross cursor', /^url\("data:image\/svg\+xml,.+"\) 12 12, crosshair$/.test(cursor), cursor.slice(0, 40)); await drag([[640, 180], [700, 240], [820, 310]]);
  await key('a'); await drag([[530, 240], [580, 242], [630, 245]]);
  await key('d'); await drag([[330, 380], [400, 430], [480, 500]]);
  await key('l'); await drag([[540, 400], [600, 430], [700, 470]]);
  await key('p');
  const wave = []; for (let i = 0; i <= 40; i++) wave.push([760 + i * 5, 430 + Math.sin(i / 4) * 30]);
  await drag(wave);
  await typeText(330, 580, 'てがき test');
  await sleep(500);
  const typed = (await els()).find((e) => e.type === 'text');
  const loadedFace = (family) => js(`[...document.fonts].some((f) => f.family.replace(/"/g, '') === ${JSON.stringify(family)} && f.status === 'loaded')`);
  check('new text is in konai-font (Excalifont for Latin, Xiaolai for Japanese)', typed.fontFamily === 'konai-font' && await loadedFace('Excalifont') && await loadedFace('Xiaolai'));
  check('new text frame fits after fonts load', Math.abs(typed.width - await js(`(() => { const c = document.createElement('canvas').getContext('2d'); c.font = '20px "Excalifont", "Xiaolai", "Yusei Magic", sans-serif'; return c.measureText('てがき test').width; })()`)) < 0.5, String(typed.width));
  // The font button shows the font in use; its list shows each font's sample, the one in use ticked.
  const pickFont = async (id) => { await click('#font-button'); await sleep(200); await click(`#font-menu [data-item="${id}"]`); };
  await js(`window.__konaiDebug.select([${JSON.stringify(typed.id)}])`); await sleep(100);
  await click('#font-button'); await sleep(200);
  const fontList = await js(`[...document.querySelectorAll('#font-menu [data-item]')].map((b) => [b.dataset.item, b.textContent, (b.querySelector('.font-sample') || {}).style?.fontFamily || ''])`);
  const fontShown = await js(`document.querySelector('#font-button .font-name').textContent`);
  await key('Escape'); await sleep(100);
  check('the font button shows konai-font; its list has five fonts, each with its own sample, the one in use ticked', fontShown === 'konai-font' && fontList.map((f) => f[0]).join() === 'konai-font,klee-one,yusei-magic,yomogi,zen-kurenaido' && fontList[0][1].includes('✓ konai-font') && fontList.every((f) => f[1].includes('Aa あ API 認証') && f[2].length > 0) && fontList[0][2].includes('Excalifont'), JSON.stringify([fontShown, fontList]));
  // Font buttons: only texts change, one undo step, the width follows the font.
  const rectId = (await els())[0].id;
  await js(`window.__konaiDebug.select([${JSON.stringify(typed.id)}, ${JSON.stringify(rectId)}])`);
  await pickFont('yomogi'); await sleep(500);
  const after = await els();
  const t1 = after.find((e) => e.id === typed.id);
  // (konai-font and ペン happen to give this text almost the same width: the width is checked against ペン's own.)
  const yomogiWidth = await js(`(() => { const c = document.createElement('canvas').getContext('2d'); c.font = '20px "Yomogi", "Yusei Magic", sans-serif'; return c.measureText('てがき test').width; })()`);
  check('font button changes the selected text, measured in its font', t1.fontFamily === 'yomogi' && Math.abs(t1.width - yomogiWidth) < 0.5, `${typed.width}→${t1.width} (${yomogiWidth})`);
  check('font button leaves shapes alone', after.find((e) => e.id === rectId).fontFamily === undefined);
  await key('z', ['control']); await sleep(200);
  const t2 = (await els()).find((e) => e.id === typed.id);
  check('undo restores font and width', t2.fontFamily === 'konai-font' && Math.abs(t2.width - typed.width) < 0.5, `${t2.fontFamily} ${t2.width}`);
  await key('z', ['control', 'shift']); await sleep(200);
  check('redo brings the new font back with its width', (await els()).find((e) => e.id === typed.id).width === t1.width);
  await key('Escape');
  let list = await els();
  check('seven elements drawn', list.length === 7, list.map((e) => e.type).join(','));
  check('style carries to the next shape', list[1].backgroundColor === '#ffc9c9' && list[1].fillStyle === 'hachure');
  check('reverse drag is normalized', await (async () => {
    await key('r'); await drag([[200, 700], [150, 670], [100, 650]]);
    list = await els(); const r = list[list.length - 1];
    return r.x === 100 && r.y === 650 && r.width === 100 && r.height === 50;
  })());
  await key('r'); await drag([[900, 700], [901, 701]]);
  check('a 1px drag creates nothing', (await els()).length === 8);
  await key('v');
  // The drawing has no file: it is a draft, kept by the app under its name. ファイル → 下書きの一覧… shows it — as
  // the one that is open, which cannot be taken away —; Esc closes the list and the drawing stays as it is.
  // (A new drawing over a draft asks nothing, and the draft stays in that list: the works check.)
  wc.send('menu', 'works');
  for (let i = 0; i < 50 && await js(`document.getElementById('works-window').hidden`); i++) await sleep(100);
  await sleep(300);
  const listed = await js(`[...document.querySelectorAll('#works-window .wk-card')].map((c) => c.dataset.kind + ':' + c.querySelector('.wk-name').textContent + ':' + (c.dataset.open ?? '') + ':' + c.querySelector('.wk-drop').disabled).join(' | ')`);
  check('下書きの一覧 shows the drawing that is open, by its name as a draft, with no 捨てる to press', listed === 'draft:無題 1:yes:true' && await js(`document.title`) === '● 無題 1 — konai-draw', listed);
  await key('Escape'); await sleep(300);
  check('Esc closes the list: the drawing stays, and nothing was asked', await js(`document.getElementById('works-window').hidden`) && stub.asked === 0 && (await els()).length === 8, `asked=${stub.asked}`);
  if (process.env.KONAI_SHOT) fs.writeFileSync(process.env.KONAI_SHOT, (await wc.capturePage()).toPNG());
  await paste(pngFile(120, 60)); await sleep(400);
  list = await els(); const img = list[list.length - 1];
  check('pasted screenshot becomes an image at natural size', img.type === 'image' && img.width === 120 && img.height === 60, `${img.type} ${img.width}x${img.height}`);
  check('image data is in the store', await js(`Object.keys(window.__konaiDebug.images.files()).length === 1`));
  await key('Escape');
  // The toolbar: 46px buttons with 24px icons, 36px / 20px in a window under 760px wide.
  const toolbarSize = () => js(`(() => { const b = document.querySelector('#toolbar [data-tool=selection]').getBoundingClientRect(), s = document.querySelector('#toolbar [data-tool=selection] svg').getBoundingClientRect(); return [b.width, b.height, s.width]; })()`);
  const big = await toolbarSize();
  check('toolbar buttons are 46px with 24px icons', big[0] === 46 && big[1] === 46 && big[2] === 24, JSON.stringify(big));
  const [winW, winH] = win.getContentSize();
  win.setContentSize(700, winH); await sleep(300);
  const small = await toolbarSize();
  check('a narrow window keeps 36px buttons with 20px icons', small[0] === 36 && small[2] === 20, JSON.stringify(small));
  const undoSmall = await js(`(() => { const b = document.getElementById('undo').getBoundingClientRect(), t = document.getElementById('toolbar').getBoundingClientRect(); return [b.width, Math.round(t.right) <= window.innerWidth, Math.round(document.getElementById('history').getBoundingClientRect().left) >= 0]; })()`);
  check('a narrow window keeps undo/redo small and both bars on screen', undoSmall[0] === 36 && undoSmall[1] && undoSmall[2], JSON.stringify(undoSmall));
  win.setContentSize(winW, winH); await sleep(300);
  // Undo / redo sit in their own bar just left of the toolbar; the two are centred together; the zoom's bar keeps only zoom.
  const bars = await js(`(() => { const h = document.getElementById('history'), t = document.getElementById('toolbar'); const hr = h.getBoundingClientRect(), tr = t.getBoundingClientRect(); return { ids: [...h.querySelectorAll('button')].map((b) => b.id), gap: tr.left - hr.right, top: Math.abs(hr.top - tr.top), centre: Math.abs((hr.left + tr.right) / 2 - window.innerWidth / 2), footer: !!document.querySelector('#zoom-bar #undo, #zoom-bar #redo'), size: document.getElementById('undo').getBoundingClientRect().width }; })()`);
  check('undo and redo sit in their own bar just left of the toolbar', bars.ids.join(',') === 'undo,redo' && bars.gap > 0 && bars.gap <= 16 && bars.top <= 1 && bars.size === 46, JSON.stringify(bars));
  check('the two bars are centred together and the zoom\'s bar keeps only zoom', bars.centre <= 1 && !bars.footer, JSON.stringify(bars));
  check('the toolbar has lock, hand and … buttons at its ends', await js(`(() => { const b = [...document.querySelectorAll('#toolbar button')]; return b[0].id === 'tool-lock' && b[1].dataset.tool === 'hand' && b.at(-1).id === 'more-button'; })()`));
  // Tool lock: off, a shape hands back to the selection tool; on (Q), the same tool keeps drawing.
  const toolNow = () => js(`window.__konaiDebug.state.tool`);
  const nLock = (await els()).length;
  await key('r'); await drag([[260, 90], [290, 110], [320, 130]]);
  check('without the lock a shape hands back to the selection tool', await toolNow() === 'selection');
  await key('q');
  check('Q turns the tool lock on and its button shows it', await js(`window.__konaiDebug.state.toolLocked === true && document.getElementById('tool-lock').getAttribute('aria-pressed') === 'true'`));
  await key('r'); await drag([[360, 90], [390, 110], [420, 130]]); await drag([[460, 90], [490, 110], [520, 130]]);
  check('with the lock on two rectangles are drawn in a row', (await els()).length === nLock + 3 && (await els()).slice(-2).every((e) => e.type === 'rectangle') && await toolNow() === 'rectangle' && await js(`window.__konaiDebug.state.selectedIds.size`) === 0, `${(await els()).length - nLock} ${await toolNow()}`);
  await typeText(600, 100, 'lock');
  check('with the lock on the text tool stays after a text', (await els()).at(-1).type === 'text' && await toolNow() === 'text');
  // Locked text tool: one click finishes the text being typed and starts the next one there.
  await clickAt(600, 160); await sleep(150);
  await js(`(() => { const t = document.getElementById('text-editor'); t.value = 'one'; t.dispatchEvent(new Event('input')); })()`);
  const nText = (await els()).length;
  await clickAt(760, 160); await sleep(200);
  check('with the lock on one click finishes a text and starts the next', (await els()).length === nText + 1 && (await els()).at(-1).text === 'one' && !(await js(`document.getElementById('text-editor').hidden`)));
  await key('Escape');
  for (let i = 0; i < 5; i++) await key('z', ['control']);
  check('the lock checks leave the drawing as it was', (await els()).length === nLock);
  // The next note's paper colour is chosen with the note tool and nothing selected; the restore step checks it came back.
  await key('n');
  check('N with nothing selected shows the note panel with the five paper colours', await js(`(() => { const p = document.getElementById('style-panel'), note = p.querySelector('[data-palette=note]'), shape = p.querySelector('[data-palette=shape]'); return !p.hidden && !note.hidden && shape.hidden && note.querySelectorAll('button').length === 5 && p.querySelector('[data-section=fillStyle]').hidden; })()`));
  await click('[data-palette="note"] [data-value="#b2f2bb"]');
  check('a paper colour picked with the note tool is the next note colour, not the next shape colour', await js(`window.__konaiDebug.state.currentNoteStyle.backgroundColor === '#b2f2bb' && window.__konaiDebug.state.currentStyle.backgroundColor !== '#b2f2bb'`));
  // A paper colour outside the five, typed in the colour picker, is the next note's paper too (the restore step
  // checks it came back); a note placed now has it, and undo takes the note away again.
  await click('[data-picker="backgroundColor"]'); await sleep(150);
  await js(`(() => { const i = document.getElementById('color-hex'); i.focus(); i.value = '#5C940D'; i.dispatchEvent(new Event('input')); })()`);
  await key('Enter'); await sleep(150);
  await key('Escape');
  check('a custom paper colour picked with the note tool is the next note colour', await js(`window.__konaiDebug.state.currentNoteStyle.backgroundColor === '#5c940d' && window.__konaiDebug.state.currentStyle.backgroundColor !== '#5c940d'`), await js(`window.__konaiDebug.state.currentNoteStyle.backgroundColor`));
  {
    const n0 = (await els()).length;
    await clickAt(700, 480); await sleep(200);
    await key('Escape');
    const placed = (await els()).at(-1);
    check('the next note placed has the custom paper colour', (await els()).length === n0 + 1 && placed.type === 'note' && placed.backgroundColor === '#5c940d', JSON.stringify(placed && [placed.type, placed.backgroundColor]));
    await js(`document.getElementById('canvas').focus()`); await key('z', ['control']); await sleep(150);
    check('undo takes the custom-paper note away', (await els()).length === n0);
  }
  await key('Escape');
  // The blur tool: its panel has only the way and the strength; the pick is the next blur and is saved.
  await key('b');
  check('B with nothing selected shows the blur panel with only its two rows', await js(`(() => { const p = document.getElementById('style-panel'); return !p.hidden && [...p.querySelectorAll('section')].filter((s) => !s.hidden).map((s) => s.dataset.section).join() === 'mode,strength'; })()`));
  await click('[data-prop="mode"] [data-value="mosaic"]'); await click('[data-prop="strength"] [data-value="strong"]');
  check('the way and strength picked with the blur tool are the next blur', await js(`JSON.stringify(window.__konaiDebug.state.currentBlurStyle)`) === '{"mode":"mosaic","strength":"strong"}');
  // The lock is on here: the blur tool stays picked.
  await drag([[340, 200], [380, 220], [420, 240]]);
  check('a blur is drawn in the next blur style', await (async () => { const b = (await els()).at(-1); return b.type === 'blur' && b.mode === 'mosaic' && b.strength === 'strong' && b.opacity === 100 && b.width === 80 && b.height === 40; })());
  await key('Escape');
  // The highlighter: M picks it; its panel has its own colours and widths; the pick is the next highlight and is
  // saved (the restore step checks it came back). Nothing is drawn here.
  await key('m');
  check('M picks the highlighter; its button sits right of the pen', await js(`(() => { const b = document.querySelector('#toolbar [data-tool=highlight]'); return window.__konaiDebug.state.tool === 'highlight' && !!b && b.getAttribute('aria-pressed') === 'true' && b.previousElementSibling.dataset.tool === 'freedraw' && !!b.querySelector('svg') && b.dataset.tip.includes('M'); })()`));
  check('the highlighter panel shows its five colours, its three widths and the opacity', await js(`(() => {
    const p = document.getElementById('style-panel');
    const shown = (s) => [...p.querySelectorAll(s)].filter((e) => e.getClientRects().length > 0);
    const sections = shown('section').map((s) => s.dataset.section).join();
    const colours = shown('.swatches[data-prop="strokeColor"] button').map((b) => b.dataset.value).join();
    const widths = shown('[data-prop="strokeWidth"] button').map((b) => b.dataset.value + b.textContent).join();
    return !p.hidden && sections === 'strokeColor,strokeWidth,opacity' && colours === '#ffd43b,#8ce99a,#74c0fc,#faa2c1,#ffc078' && widths === '8細,16中,28太' && shown('[data-picker="strokeColor"]').length === 1;
  })()`), await js(`[...document.querySelectorAll('#style-panel section')].filter((s) => !s.hidden).map((s) => s.dataset.section).join()`));
  check('the first highlighter style is yellow, medium, opaque, and the panel shows it', await js(`JSON.stringify(window.__konaiDebug.state.currentHighlightStyle)`) === '{"strokeColor":"#ffd43b","strokeWidth":16,"opacity":100}'
    && await js(`document.querySelector('[data-palette~="highlight"] [data-value="#ffd43b"]').getAttribute('aria-pressed') === 'true' && document.querySelector('[data-palette~="highlight"][data-prop="strokeWidth"] [data-value="16"]').getAttribute('aria-pressed') === 'true'`));
  {
    const shapeStyle = await js(`JSON.stringify(window.__konaiDebug.state.currentStyle)`);
    await click('[data-palette~="highlight"] [data-value="#8ce99a"]'); await click('[data-palette~="highlight"][data-prop="strokeWidth"] [data-value="28"]');
    await js(`(() => { const o = document.getElementById('opacity'); o.value = '70'; o.dispatchEvent(new Event('input')); o.dispatchEvent(new Event('change')); })()`);
    // Waited for as a state (it was a fixed 200 ms, and the file read straight after it: at times the write was not
    // done yet — the check of the saved style below failed on the CI). The file is read once its writes are done.
    const HL = '{"strokeColor":"#8ce99a","strokeWidth":28,"opacity":70}';
    await until('the highlighter\'s next style to be the one picked', `JSON.stringify(window.__konaiDebug.state.currentHighlightStyle) === '${HL}'`);
    check('green, 太 and 70 with the highlighter are the next highlight, not the shapes\' next style', await js(`JSON.stringify(window.__konaiDebug.state.currentHighlightStyle)`) === '{"strokeColor":"#8ce99a","strokeWidth":28,"opacity":70}' && await js(`JSON.stringify(window.__konaiDebug.state.currentStyle)`) === shapeStyle);
    check('the next highlight style is saved in the preferences', JSON.stringify((await prefsWritten()).currentHighlightStyle) === '{"strokeColor":"#8ce99a","strokeWidth":28,"opacity":70}');
  }
  await key('Escape');
  // The lock stays on through the close; the restore step checks it came back.
  await key('r'); await drag([[1000, 220], [1040, 250], [1080, 280]]);
  await key('o'); await drag([[1140, 220], [1180, 250], [1220, 280]]);
  await key('a'); await drag([[1040, 250], [1110, 250], [1180, 250]]);
  await key('Escape');
  // The next fill's colour and tolerance, picked with the fill tool; the restore step checks they came back.
  await key('g');
  await click('[data-palette~="fill"] [data-value="#69db7c"]'); await click('[data-prop="tolerance"] [data-value="64"]');
  check('green and 大 picked with the fill tool are the next fill and are saved', JSON.stringify((await prefsWritten()).currentFillStyle) === '{"color":"#69db7c","tolerance":64}');
  await key('Escape');
  // The asset library drawer: the 素材 button sits just left of …; Ctrl+L opens it, and with no folder chosen
  // it offers only the folder prompt. It stays open through the close; the restore step checks it came back.
  check('the 素材 button sits just left of the … button', await js(`(() => { const b = [...document.querySelectorAll('#toolbar button')]; return b.at(-2).id === 'library-button' && !!b.at(-2).querySelector('svg') && b.at(-2).dataset.tip.includes('Ctrl+L'); })()`));
  await key('l', ['control']); await sleep(400);
  const drawerBox = await js(`(() => { const d = document.getElementById('library'), r = d.getBoundingClientRect(); return { hidden: d.hidden, left: r.left, right: r.right, width: r.width, pressed: document.getElementById('library-button').getAttribute('aria-pressed') }; })()`);
  check('Ctrl+L opens the library drawer, 170px wide at the right', !drawerBox.hidden && drawerBox.width === 170 && drawerBox.right === 1280 && drawerBox.pressed === 'true' && await js(`window.__konaiDebug.state.libraryOpen`) === true, JSON.stringify(drawerBox));
  check('the open drawer is saved in the preferences', (await prefsWritten()).libraryOpen === true);
  // 96px, the first size of the versions before, picked here: the restore step finds it as picked.
  await js(`(() => { const r = document.getElementById('library-size'); r.value = '96'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  check('a card size of 96px is saved as picked', await prefsWritten().then((p) => p.libraryCardSize === 96 && p.libraryNarrow === true));
  const shown = await js(`[...document.querySelectorAll('#library button, #library input')].filter((b) => b.getClientRects().length).map((b) => b.id)`);
  check('with no folder chosen the drawer offers only 「フォルダを変更…」', shown.join() === 'library-choose' && (await js(`document.getElementById('library-choose').textContent`)) === 'フォルダを変更…', JSON.stringify(shown));
  check('the drawer does not dim the canvas', await js(`(() => { const d = document.getElementById('library').getBoundingClientRect(); const e = document.elementFromPoint(d.left - 20, 400); return e && e.id === 'canvas'; })()`));
  // The block arrow is picked from the shapes button's list; the restore step checks it is still the button's shape.
  await click('#shape-menu-button'); await sleep(200);
  await click('#shape-menu [data-item=blockArrow]'); await sleep(200);
  check('a block arrow picked from the shapes list is the tool and the button\'s shape', await js(`(() => { const s = window.__konaiDebug.state; return s.tool === 'blockArrow' && s.lastShape === 'blockArrow'; })()`));
  // Last edit, then close at once: the app must flush it before the window goes away.
  await drag([[900, 600], [930, 630], [960, 660]]);
  // Closing the last window quits the app, so report from the quit itself;
  // otherwise the process would end with status 0 whatever the checks said.
  app.once('will-quit', () => {
    console.log('PROBLEMS ' + JSON.stringify(problems));
    fs.writeFileSync(path.join(profile, 'step-done'), 'draw');
    app.exit(failures.length || problems.length ? 1 : 0);
  });
  win.close();
  return;
};
