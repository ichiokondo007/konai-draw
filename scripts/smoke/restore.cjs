// Smoke test, the restore step (see main.cjs). Pure move from the former scripts/smoke.cjs.
module.exports = async (ctx) => {
  const { app, Menu, clipboard, dialog, nativeImage, fs, path, root, profile, stub, sleep, check, failures, win, wc, problems, js, key, mouse, drag, clickAt, click, els, view, typeText, pngFile, paste, sceneFile, prefsWritten } = ctx;
  const { until, soon, menu: menuCmd, frames, pointerAt, picture, pageCpu, heldUp, cpuTold: cpuIsTold } = require('./wait.cjs')(ctx);
  /** Whether the PNG at `p` is there to its last chunk (a file is there, empty, from the moment it is made). */
  /** Waits for a picture pasted, dropped or inserted to be in the drawing with its data read (the file is read and decoded first: it comes in a moment after). `before`: how many elements there were. */
  const pictureIn = (before) => until('a picture to come into the drawing with its data', `(() => { const d = window.__konaiDebug, el = d.state.elements.at(-1); return d.state.elements.length > ${before} && !!el && el.type === 'image' && d.images.get(el.fileId) instanceof HTMLImageElement && d.images.get(el.fileId).complete; })()`);
  const toastShown = () => until('a message to be shown', `!document.getElementById('toast').hidden`);
  const wholePng = (p) => { try { const b = fs.readFileSync(p); return b.length > 20 && b.subarray(-8).toString('hex') === '49454e44ae426082'; } catch { return false; } };
  // ---- restore ----
  const near1 = (a, b) => Math.abs(a - b) <= 1;
  // What the parts after the first use as well.
  const prefsFile = prefsWritten;
  const pasteIn = async (fileExpr) => { const n = (await els()).length; await paste(fileExpr); await pictureIn(n); };
  const sel = (...ids) => js(`window.__konaiDebug.select(${JSON.stringify(ids)})`);
  const selIds = () => js(`[...window.__konaiDebug.state.selectedIds]`);
  const rightClick = async (x, y) => {
    mouse('mouseMove', x, y);
    wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'right', clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'right', clickCount: 1 });
    await sleep(300);
  };
  const menuItems = () => js(`[...document.querySelectorAll('#context-menu [data-item]')].map((b) => b.dataset.item)`);
  const disabled = (id) => js(`document.querySelector('#context-menu [data-item=${id}]')?.getAttribute('aria-disabled') === 'true'`);
  const pick = async (id) => { await click(`#context-menu [data-item=${id}]`); await sleep(300); };
  const frame = () => js(`window.__konaiDebug.frameOnScreen()`);
  const get = async (id) => (await els()).find((e) => e.id === id);
  const near = (a, b, eps) => Math.abs(a - b) <= eps;
  // The step in parts (KONAI_RESTORE_PARTS=2, or 1,3 …; all of them when not given), so that they can run side by
  // side, each in an app and a data folder of its own after a draw step of its own (scripts/run-smoke.mjs). Each
  // section below says which part it is of.
  const parts = (process.env.KONAI_RESTORE_PARTS || '1,2,3,4').split(',');
  const part = (n) => parts.includes(String(n));
  if (!part(1)) {
    // Without the first part: the draw step's drawing is chosen, the tool lock turned off and the library drawer
    // closed, as the first part does (and checks).
    await click(`[data-work-pick="${ctx.startList?.[0]?.id}"]`);
    await until('the draft to be in the window', `document.getElementById('works-window').hidden && window.__konaiDebug.workId() === ${JSON.stringify(ctx.startList?.[0]?.id)}`);
    await key('q'); await key('l', ['control']);
    await until('the tool lock off and the library drawer closed', `window.__konaiDebug.state.toolLocked === false && document.getElementById('library').hidden`);
    await prefsWritten();
  }
  // (The first part, to the sticky notes: its lines are not indented, so that they stay as they were.)
  if (part(1)) {
  // Nothing comes back by itself: the start shows the list of drafts, with the drawing the draw step left — it
  // is chosen there, and is then in the window as it was left.
  check('the start shows 下書きの一覧 with the draft the step before left, by its name', JSON.stringify((ctx.startList ?? []).map((c) => `${c.kind}:${c.name}`)) === '["draft:無題 1"]', JSON.stringify(ctx.startList));
  {
    const card = ctx.startList?.[0];
    // Its small picture is drawn from the drawing (there is no picture kept beside it): waited for, then looked at.
    await until('the card\'s small picture', `document.querySelector('#works-window img.wk-thumb')?.dataset.made === 'yes'`);
    check('its card has a small picture of the drawing', await js(`(() => { const i = document.querySelector('#works-window img.wk-thumb'); return i.src.startsWith('data:image/png') && i.naturalWidth > 0 && i.naturalWidth <= 320 && i.naturalHeight <= 320; })()`));
    if (process.env.KONAI_SHOT_WORKS) fs.writeFileSync(process.env.KONAI_SHOT_WORKS, (await wc.capturePage()).toPNG());
    await click(`[data-work-pick="${card?.id}"]`);
    await until('the draft to be in the window', `document.getElementById('works-window').hidden && window.__konaiDebug.workId() === ${JSON.stringify(card?.id)}`);
    await sleep(300);
    check('chosen, it is in the window under its name, unsaved', await js(`document.title`) === '● 無題 1 — konai-draw' && await js(`window.__konaiDebug.state.filePath`) === null);
  }
  let list = await els();
  check('drawing restored, including the edit made just before closing', list.length === 14, `${list.length} elements`);
  check('a blur comes back after a restart', list.some((e) => e.type === 'blur' && e.mode === 'mosaic' && e.strength === 'strong'));
  {
    const joined = list.find((e) => e.type === 'arrow' && e.startBinding);
    const [kr, ke] = [list.find((e) => e.type === 'rectangle' && e.x === 1000), list.find((e) => e.type === 'ellipse' && e.x === 1140)];
    check('connections come back from the autosave', !!joined && !!kr && !!ke && joined.startBinding.elementId === kr.id && joined.endBinding?.elementId === ke.id && near1(joined.x, 1084), JSON.stringify(joined && [joined.startBinding, joined.endBinding, joined.x]));
  }
  const restored = list.find((e) => e.type === 'image');
  await sleep(300);
  check('image and its data come back after restart', !!restored && await js(`window.__konaiDebug.images.get(${JSON.stringify(restored?.fileId)}) instanceof HTMLImageElement`));
  // The tool lock came back from the preferences; Q turns it off again and that is saved too.
  check('the tool lock is still on after a restart', await js(`window.__konaiDebug.state.toolLocked === true && document.getElementById('tool-lock').getAttribute('aria-pressed') === 'true'`) && (await prefsFile()).toolLocked === true);
  await key('q'); await sleep(300);
  check('Q turns the lock off and saves it', await js(`window.__konaiDebug.state.toolLocked === false`) && (await prefsFile()).toolLocked === false);
  check('the next highlight style is remembered after a restart', await js(`JSON.stringify(window.__konaiDebug.state.currentHighlightStyle)`) === '{"strokeColor":"#8ce99a","strokeWidth":28,"opacity":70}' && JSON.stringify((await prefsFile()).currentHighlightStyle) === '{"strokeColor":"#8ce99a","strokeWidth":28,"opacity":70}');
  check('the next blur style is remembered after a restart', await js(`JSON.stringify(window.__konaiDebug.state.currentBlurStyle)`) === '{"mode":"mosaic","strength":"strong"}' && (await prefsFile()).currentBlurStyle?.mode === 'mosaic' && (await prefsFile()).currentBlurStyle?.strength === 'strong');
  check('the shapes button shows the last shape after a restart', await js(`(() => { const s = window.__konaiDebug.state; const shown = [...document.querySelectorAll('#shape-button svg[data-shape]')].filter((v) => getComputedStyle(v).display !== 'none').map((v) => v.dataset.shape); return s.lastShape === 'blockArrow' && shown.join() === 'blockArrow'; })()`) && (await prefsFile()).lastShape === 'blockArrow');
  check('the next note colour (a custom one) is remembered after a restart', await js(`window.__konaiDebug.state.currentNoteStyle.backgroundColor`) === '#5c940d' && (await prefsFile()).currentNoteStyle?.backgroundColor === '#5c940d', await js(`window.__konaiDebug.state.currentNoteStyle.backgroundColor`));
  // The library drawer was left open: it is open again, then Ctrl+L closes it (saved) for the checks that follow.
  check('the library drawer is open again after a restart', await js(`!document.getElementById('library').hidden && window.__konaiDebug.state.libraryOpen === true && document.getElementById('library-button').getAttribute('aria-pressed') === 'true'`));
  await key('l', ['control']); await sleep(300);
  check('Ctrl+L closes the drawer and saves it', await js(`document.getElementById('library').hidden && window.__konaiDebug.state.libraryOpen === false`) && (await prefsFile()).libraryOpen === false);
  // The hand tool: a left drag moves the view like Space+drag and never touches the elements.
  {
    const before = JSON.stringify(await els());
    const hv = await view();
    const kr = list.find((e) => e.type === 'rectangle' && e.x === 1000);
    const at = [(kr.x + kr.width / 2 + hv.scrollX) * hv.zoom, (kr.y + kr.height / 2 + hv.scrollY) * hv.zoom];
    await key('h');
    check('H picks the hand tool with a grab cursor', await js(`window.__konaiDebug.state.tool`) === 'hand' && await js(`getComputedStyle(document.getElementById('canvas')).cursor`) === 'grab' && await js(`document.querySelector('[data-tool=hand]').getAttribute('aria-pressed') === 'true'`));
    await drag([at, [at[0] - 80, at[1] - 40], [at[0] - 150, at[1] - 80]]);
    const hv2 = await view();
    check('a hand drag moves the view by the drag', near1((hv2.scrollX - hv.scrollX) * hv.zoom, -150) && near1((hv2.scrollY - hv.scrollY) * hv.zoom, -80), `${hv2.scrollX - hv.scrollX},${hv2.scrollY - hv.scrollY}`);
    check('a hand drag selects, moves and erases nothing', JSON.stringify(await els()) === before && await js(`window.__konaiDebug.state.selectedIds.size`) === 0 && await js(`window.__konaiDebug.state.tool`) === 'hand');
    await drag([[at[0] - 150, at[1] - 80], [at[0] - 70, at[1] - 40], at]);
    check('dragging back puts the view back', near1((await view()).scrollX, hv.scrollX) && near1((await view()).scrollY, hv.scrollY));
    await key('v');
  }
  // Q and H typed into a text are letters, not the lock or the hand.
  await key('t'); await clickAt(600, 700); await sleep(150);
  await key('q'); await key('h');
  check('Q and H while typing go into the text', await js(`document.getElementById('text-editor').value`) === 'qh' && await js(`window.__konaiDebug.state.tool`) === 'text' && await js(`window.__konaiDebug.state.toolLocked`) === false);
  await js(`(() => { const t = document.getElementById('text-editor'); t.value = ''; t.dispatchEvent(new Event('input')); })()`);
  await key('Escape'); await key('v');
  // (The drawing as the app keeps it by itself: its work — src/main/works.ts.)
  const kept = require('../noted.cjs').latest(profile);
  const autosaveText = kept?.text ?? 'base64,';
  const imageDir = path.join(kept?.dir ?? profile, 'images');
  check('autosave keeps picture data out of the drawing file', !autosaveText.includes('base64,') && fs.existsSync(imageDir) && fs.readdirSync(imageDir).length === 1);

  // Undo with no history does nothing.
  await key('z', ['control']);
  check('undo with no history is a no-op', (await els()).length === list.length);

  // Images: paste while typing, a broken file, delete and undo.
  const before = (await els()).length;
  await key('t'); await clickAt(600, 700); await sleep(150);
  // Nothing is to come in: there is no state to wait for, so the time a picture takes to come in is given.
  await paste(pngFile(10, 10)); await sleep(300);
  check('paste while typing does not add an image', (await els()).filter((e) => e.type === 'image').length === 1);
  await key('Escape');
  await paste(`new File([new TextEncoder().encode('not an image')], 'fake.png', { type: 'image/png' })`); await toastShown();
  check('a broken image is refused with a message', (await els()).length === before && !(await js(`document.getElementById('toast').hidden`)));
  await key('v');
  const imgEl = (await els()).find((e) => e.type === 'image');
  const w0 = await view();
  await clickAt((imgEl.x + imgEl.width / 2 + w0.scrollX) * w0.zoom, (imgEl.y + imgEl.height / 2 + w0.scrollY) * w0.zoom);
  await key('Delete');
  check('saved text has no image data once the image is gone', Object.keys((await sceneFile()).files).length === 0 && !(await els()).some((e) => e.type === 'image'));
  await key('z', ['control']);
  check('undo brings the image back with its data', Object.keys((await sceneFile()).files).length === 1);

  // Dropping files, copies sharing one picture, aspect-keeping resize.
  const dropIn = async (fileExpr, x, y) => { const n = (await els()).length; await drop(fileExpr, x, y); await pictureIn(n); };
  const drop = (fileExpr, x, y) => js(`(async () => { const dt = new DataTransfer(); dt.items.add(${fileExpr}); const c = document.getElementById('canvas'); c.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: ${x}, clientY: ${y} })); c.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: ${x}, clientY: ${y} })); })()`);
  const v0 = await view();
  await dropIn(pngFile(40, 20, 'icon.png'), 300, 300);
  const dropped = (await els()).at(-1);
  check('dropped image is centred on the drop point', dropped.type === 'image' && dropped.x === 280 - v0.scrollX && dropped.y === 290 - v0.scrollY, `${dropped.x},${dropped.y}`);
  const svg = `new File(['<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32"><rect width="64" height="32" fill="red"/></svg>'], 'a.svg', { type: 'image/svg+xml' })`;
  await dropIn(svg, 500, 300);
  check('SVG can be dropped', (await els()).at(-1).type === 'image' && (await els()).at(-1).width === 64);
  const count = (await els()).length;
  await js(`document.getElementById('toast').hidden = true`);
  await drop(`new File(['{}'], 'x.konai', { type: '' })`, 500, 300); await toastShown();
  check('dropping a non-image is ignored with a message', (await els()).length === count && !(await js(`document.getElementById('toast').hidden`)));
  await key('Escape');
  await clickAt(dropped.x + 5 + v0.scrollX, dropped.y + 5 + v0.scrollY);
  for (let i = 0; i < 9; i++) await key('d', ['control']);
  check('ten copies share one stored image', await (async () => {
    const d = await sceneFile();
    return d.elements.filter((e) => e.fileId === dropped.fileId).length === 10 && Object.keys(d.files).length === 3;
  })(), `${Object.keys((await sceneFile()).files).length} files`);
  await key('Escape');
  // Copies sit 10px down-right and hits allow 6px of slack, so click the original's far corner.
  await clickAt(dropped.x + 2 + v0.scrollX, dropped.y + 2 + v0.scrollY);
  const [cx, cy] = [dropped.x + dropped.width + v0.scrollX + 4, dropped.y + dropped.height + v0.scrollY + 4];
  await drag([[cx, cy], [cx + 20, cy], [cx + 40, cy]]);
  const r1 = (await els()).find((e) => e.id === dropped.id);
  check('corner resize keeps the aspect ratio', Math.abs(r1.width / r1.height - 2) < 0.01 && r1.width > dropped.width + 30, `${r1.width}x${r1.height}`);
  const [cx2, cy2] = [r1.x + r1.width + v0.scrollX + 4, r1.y + r1.height + v0.scrollY + 4];
  await drag([[cx2, cy2], [cx2, cy2 + 15], [cx2, cy2 + 30]], ['shift']);
  const r2 = (await els()).find((e) => e.id === dropped.id);
  check('Shift frees the aspect ratio', Math.abs(r2.width / r2.height - 2) > 0.1, `${r2.width}x${r2.height}`);
  await key('Escape');


  // A one-character text must still be movable with the mouse.
  await typeText(600, 620, 'a');
  list = await els(); let t = list[list.length - 1];
  check('small text created', t.type === 'text' && t.width < 30, `${Math.round(t.width)}x${t.height}`);
  check('the last chosen font is remembered after restart', t.fontFamily === 'yomogi', t.fontFamily);
  await drag([[t.x + t.width / 2, t.y + t.height / 2], [t.x + 40, t.y + 30], [t.x + t.width / 2 + 100, t.y + t.height / 2 + 40]]);
  list = await els(); let t2 = list.find((e) => e.id === t.id);
  check('small text moves instead of resizing', t2.fontSize === 20 && Math.abs(t2.x - t.x - 100) < 1 && Math.abs(t2.y - t.y - 40) < 1, `x ${t.x}→${t2.x}, font ${t2.fontSize}`);

  // Holding an arrow key is one undo step.
  wc.sendInputEvent({ type: 'keyDown', keyCode: 'Right' });
  for (let i = 0; i < 5; i++) wc.sendInputEvent({ type: 'keyDown', keyCode: 'Right', modifiers: ['isAutoRepeat'] });
  wc.sendInputEvent({ type: 'keyUp', keyCode: 'Right' });
  await sleep(100);
  const t3 = (await els()).find((e) => e.id === t.id);
  check('arrow key nudges by 1px per press', t3.x === t2.x + 6, `${t2.x}→${t3.x}`);
  await key('z', ['control']);
  const t4 = (await els()).find((e) => e.id === t.id);
  check('held arrow key is a single undo step', t4.x === t2.x, `${t3.x}→${t4.x}`);

  // Keyboard still works after using the opacity slider.
  await js(`(() => { const s = document.getElementById('opacity'); s.focus(); s.value = '60'; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  check('focus returns to the canvas after the slider', await js(`document.activeElement === document.getElementById('canvas')`));
  check('slider applied opacity', (await els()).find((e) => e.id === t.id).opacity === 60);

  // Hit testing and resizing while zoomed.
  await key('Escape');
  for (let i = 0; i < 5; i++) await click('#zoom-in');
  const v = await view();
  check('zoom buttons step by 10%', Math.abs(v.zoom - 1.5) < 1e-9, String(v.zoom));
  const toScreen = (x, y) => [(x + v.scrollX) * v.zoom, (y + v.scrollY) * v.zoom];
  const ell = (await els()).find((e) => e.type === 'ellipse');
  await clickAt(...toScreen(ell.x, ell.y + ell.height / 2));
  check('zoomed click selects the ellipse by its edge', await js(`[...window.__konaiDebug.state.selectedIds][0]`) === ell.id);
  // Use the bottom-left handle: it stays inside the window whatever size the window manager gave us.
  const [hx, hy] = toScreen(ell.x, ell.y + ell.height);
  await drag([[hx, hy], [hx - 15, hy + 15], [hx - 30, hy + 30]]);
  const ell2 = (await els()).find((e) => e.id === ell.id);
  check('zoomed resize moves the corner by the scene distance', Math.abs(ell2.width - ell.width - 20) < 0.5 && Math.abs(ell2.height - ell.height - 20) < 0.5, `${ell.width}x${ell.height}→${ell2.width}x${ell2.height}`);
  await key('z', ['control']);
  check('undo restores the size', (await els()).find((e) => e.id === ell.id).width === ell.width);

  // Eraser.
  await click('#zoom-reset');
  const line = (await els()).find((e) => e.type === 'line');
  await key('e');
  await drag([[line.x + 60, line.y + 10], [line.x + 80, line.y + 35], [line.x + 100, line.y + 60]]);
  check('eraser removes the line', !(await els()).some((e) => e.type === 'line'));
  // A fast stroke: the page is told where the pointer is once a frame at most (the moves between are folded into
  // the last), so a thin line lies between two points it is told of. Here the stroke has two points only, 16 px
  // either side of the line: no wait decides this one. (The stroke above failed now and then for the same reason:
  // on a busy machine its middle point, the only one on the line, was folded into the last.)
  await key('z', ['control']);
  check('undo brings the erased line back', (await els()).some((e) => e.id === line.id));
  await drag([[line.x + 60, line.y + 10], [line.x + 100, line.y + 60]]);
  check('a fast eraser stroke removes a line it passes over between two points', !(await els()).some((e) => e.type === 'line'), JSON.stringify([line.x, line.y, line.points, await view()]));
  // Only what the stroke comes near is tried along its way (hit.ts, eraserNear), and near is told in the line's
  // own frame: the same line turned a quarter and drawn 24 px wide, crossed near its upper end — 35 px above
  // the box it had before it was turned — goes too. Each end of the stroke is 36 px from it.
  await key('z', ['control']);
  await js(`(() => { const s = window.__konaiDebug.state; s.elements = s.elements.map((e) => e.id === ${JSON.stringify(line.id)} ? { ...e, angle: Math.PI / 2, strokeWidth: 24 } : e); })()`);
  const turnedBack = (await els()).some((e) => e.id === line.id);
  await drag([[line.x + 80 + 31 - 40, line.y + 35 - 70], [line.x + 80 + 31 + 40, line.y + 35 - 70]]);
  check('a fast eraser stroke removes a turned, wide line it passes over outside the box the line had unturned', turnedBack && !(await els()).some((e) => e.type === 'line'), JSON.stringify([turnedBack, line.x, line.y, line.points]));
  await key('v');

  // Native dialogs, stubbed: insert pictures from the menu, then open a saved file and export at once.
  const iconPath = path.join(profile, 'menu-icon.png'), bigPath = path.join(profile, 'big.png');
  const iconUrl = await js(`(() => { const c = document.createElement('canvas'); c.width = 30; c.height = 30; const g = c.getContext('2d'); g.fillStyle = '#2f9e44'; g.fillRect(0, 0, 30, 30); return c.toDataURL('image/png'); })()`);
  fs.writeFileSync(iconPath, Buffer.from(iconUrl.split(',')[1], 'base64'));
  fs.writeFileSync(bigPath, Buffer.alloc(21 * 1024 * 1024));
  stub.nextOpen = { canceled: false, filePaths: [iconPath, bigPath] };
  await js(`document.getElementById('toast').hidden = true`);
  const n0 = (await els()).length;
  await menuCmd('insertImage');
  const added = (await els()).slice(n0);
  check('menu insert places the picked picture', added.length === 1 && added[0].type === 'image' && added[0].width === 30, `${added.length} added`);
  check('menu insert names pictures over 20MB', (await js(`document.getElementById('toast').textContent`)).includes('big.png'));
  // The "…" menu at the right end of the toolbar: insert a picture or pick the fill tool; the later item does nothing yet.
  {
    const centreOf = (sel) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    const moreOpen = () => js(`!document.getElementById('more-menu').hidden`);
    const moreAt = await centreOf('#more-button');
    await clickAt(...moreAt);
    // (What is not built yet is not shown: every item can be pressed, or is grey for a reason of the moment.)
    check('the … button opens its menu with ten items and the version', await moreOpen() && (await js(`[...document.querySelectorAll('#more-menu [data-item]')].map((b) => b.dataset.item).join()`)) === 'insertImage,fill,tableData,mermaidNew,paper,settings,kinds,templates,saveTemplate,effects,build');
    // The last item says which build this is: package.json's version, the commit when git knows one (with -dirty for
    // changes in no commit) and the day; pressing it copies the same as one line.
    const buildWords = await js(`document.querySelector('#more-menu [data-item=build] span').textContent`);
    const pkgVersion = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
    // The version as it is written (0.9.4-beta.1, 1.0.0-rc.1 too). On GitHub Actions and in a repository (.git is
    // there) the commit must be there: a build that lost it would else pass.
    const versionRe = pkgVersion.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const commitRe = `([0-9a-f]{7}(-dirty)?, )${process.env.GITHUB_SHA || fs.existsSync(path.join(root, '.git')) ? '' : '?'}`;
    check('the … menu ends with the version and build, after a separator', new RegExp(`^バージョン ${versionRe} \\(${commitRe}\\d{4}-\\d{2}-\\d{2}\\)$`).test(buildWords) && await js(`(() => { const p = document.querySelector('#more-menu [data-item=build]').previousElementSibling; return !!p && !p.dataset.item; })()`), buildWords);
    if (process.env.KONAI_BUILD_SHOT) fs.writeFileSync(process.env.KONAI_BUILD_SHOT, (await wc.capturePage()).toPNG());
    clipboard.clear();
    await clickAt(...(await centreOf('#more-menu [data-item=build]'))); await sleep(400);
    const buildCopied = await clipboard.readText();
    check('pressing it copies the version and build as one line, and says so', new RegExp(`^konai-draw ${versionRe} \\(${commitRe}\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z\\)$`).test(buildCopied) && !(await moreOpen()) && await js(`document.getElementById('toast').textContent`) === `バージョンをコピーしました：${buildCopied}`, buildCopied);
    await js(`document.getElementById('toast').hidden = true`);
    await clickAt(...moreAt);
    check('no item of the … menu is one that can never be pressed', await js(`[...document.querySelectorAll('#more-menu [data-item]')].every((b) => b.getAttribute('aria-disabled') !== 'true' || b.dataset.item === 'saveTemplate')`));
    await key('Escape');
    check('Escape closes the … menu', !(await moreOpen()));
    await clickAt(...moreAt);
    await clickAt(...(await centreOf('#more-menu [data-item=fill]')));
    check('the … menu\'s 塗りつぶし picks the fill tool and closes', await js(`window.__konaiDebug.state.tool`) === 'fill' && !(await moreOpen()));
    await key('Escape');
    await clickAt(...moreAt);
    await clickAt(...(await centreOf('#more-menu [data-item=effects]')));
    check('the … menu\'s 効果線を開く opens the 効果線 window; K closes it', await js(`!document.getElementById('effects').hidden`) && !(await moreOpen()));
    await key('k'); await sleep(100);
    check('K closes the 効果線 window', await js(`document.getElementById('effects').hidden`));
    stub.nextOpen = { canceled: false, filePaths: [iconPath] };
    const nMore = (await els()).length;
    await clickAt(...moreAt);
    await clickAt(...(await centreOf('#more-menu [data-item=insertImage]'))); await sleep(800);
    const fromMore = (await els()).slice(nMore);
    check('the … menu inserts a picture', fromMore.length === 1 && fromMore[0].type === 'image' && fromMore[0].width === 30 && !(await moreOpen()), `${fromMore.length} added`);
  }
  const konaiPath = path.join(profile, 'pic.konai'), pngPath = path.join(profile, 'out.png');
  fs.writeFileSync(konaiPath, await js(`(() => { const d = JSON.parse(window.__konaiDebug.sceneText()); return JSON.stringify({ ...d, elements: d.elements.filter((e) => e.id === ${JSON.stringify(added[0]?.id)}) }); })()`));
  stub.nextOpen = { canceled: false, filePaths: [konaiPath] };
  stub.nextSave = { canceled: false, filePath: pngPath };
  stub.msgResponse = 1; // "don't save" when asked about the current drawing
  // The export is sent as soon as the drawing is there (the picture in it may not be read yet): both commands are
  // then waited for until they have run to their end.
  const menusBefore = await js(`window.__konaiDebug.menuDone()`);
  wc.send('menu', 'open');
  // (The open is waited for as long as it takes: on a slow disk it is more than half a second.)
  for (let i = 0; i < 2000 && (await els()).length !== 1; i++) await sleep(5);
  wc.send('menu', 'exportPng');
  await until('the open and the export sent right after it to run to their end', `window.__konaiDebug.menuDone() >= ${menusBefore} + 2`);
  const out = fs.existsSync(pngPath) ? nativeImage.createFromPath(pngPath) : null;
  const pixel = (() => {
    if (!out || out.isEmpty()) return null;
    const { width, height } = out.getSize();
    const i = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4;
    const b = out.toBitmap(); // BGRA
    return [b[i + 2], b[i + 1], b[i]];
  })();
  check('PNG export right after opening shows the picture', !!pixel && pixel[0] === 0x2f && pixel[1] === 0x9e && pixel[2] === 0x44, JSON.stringify(pixel));

  // A file from before fonts existed: its text is re-measured in the new font, silently.
  const oldPath = path.join(profile, 'old.konai');
  fs.writeFileSync(oldPath, JSON.stringify({ type: 'konai-draw', version: 1, elements: [{ id: 'old1', type: 'text', x: 10, y: 10, width: 5, height: 25, text: '旧ファイルの文字', fontSize: 20 }], appState: {} }));
  stub.nextOpen = { canceled: false, filePaths: [oldPath] };
  await menuCmd('open');
  // (Measured once its font is loaded, a moment after the file is open.)
  const oldText = async () => (await els()).find((e) => e.id === 'old1');
  await soon('old text is re-measured in the new font', async () => { const old = await oldText(); return !!old && old.fontFamily === 'yusei-magic' && old.width > 50; }, async () => String((await oldText())?.width));
  const old = await oldText();
  check('opening an old file does not count as an unsaved change', !(await js(`window.__konaiDebug.state.dirty`)) && !(await js(`window.__konaiDebug.history.canUndo()`)));

  // A font finishing its load must not write unrecorded changes (a preview, a nudge) into the undo history.
  const recordedX = await js(`window.__konaiDebug.history.current().find((e) => e.id === 'old1').x`);
  await js(`(() => { const s = window.__konaiDebug.state; s.elements = s.elements.map((e) => (e.id === 'old1' ? { ...e, x: e.x + 50, width: 5 } : e)); document.fonts.dispatchEvent(new Event('loadingdone')); })()`);
  await sleep(100);
  check('re-measuring keeps unrecorded changes out of the undo history', await js(`window.__konaiDebug.history.current().find((e) => e.id === 'old1').x`) === recordedX && (await els()).find((e) => e.id === 'old1').width > 50);

  // ---- copy, cut, paste, stacking order and style copy from the keyboard ----
  const order = async () => (await els()).map((e) => e.id).join(',');
  const centre = (e) => [e.x + e.width / 2, e.y + e.height / 2];
  stub.msgResponse = 1;
  await menuCmd('new');
  // A picture copied, then a new drawing: pasting brings the picture data along.
  await pasteIn(pngFile(30, 20));
  const pic = (await els())[0];
  await sel(pic.id); await key('c', ['control']);
  await menuCmd('new');
  mouse('mouseMove', 640, 400); await pointerAt(640, 400); await sleep(50);
  await key('v', ['control']); await sleep(400);
  list = await els();
  check('pasted image survives a new drawing', list.length === 1 && list[0].type === 'image' && list[0].id !== pic.id && await js(`window.__konaiDebug.images.get(${JSON.stringify(pic.fileId)}) instanceof HTMLImageElement`), `${list.length} ${list[0]?.type}`);
  await menuCmd('new');
  // A (red, thick), B, C overlapping rectangles, an ellipse E and a text T, in that order.
  await key('r'); await drag([[400, 200], [450, 240], [500, 260]]);
  await click('[data-prop="strokeColor"] [data-value="#e03131"]'); await click('[data-prop="strokeWidth"] [data-value="4"]');
  await key('Escape');
  await click('[data-prop="strokeColor"] [data-value="#1e1e1e"]'); await click('[data-prop="strokeWidth"] [data-value="2"]');
  await key('r'); await drag([[420, 210], [460, 240], [520, 280]]);
  await key('r'); await drag([[440, 220], [480, 250], [540, 300]]);
  await key('o'); await drag([[700, 200], [750, 240], [800, 260]]);
  await typeText(900, 200, 'もじ');
  await sleep(300);
  const [A, B, C, E, T] = await els();
  const base = [A, B, C, E, T].map((e) => e.id).join(',');
  check('five shapes for the clipboard checks', !!T && T.type === 'text' && A.strokeColor === '#e03131' && B.strokeColor === '#1e1e1e', await order());
  await sel(A.id); await key('c', ['control']);
  mouse('mouseMove', 700, 650); await pointerAt(700, 650); await sleep(50);
  await key('v', ['control']); await sleep(300);
  list = await els(); let pasted = list.at(-1);
  check('copy then paste adds a copy under the mouse', list.length === 6 && pasted.id !== A.id && pasted.strokeColor === '#e03131' && Math.abs(centre(pasted)[0] - 700) <= 1 && Math.abs(centre(pasted)[1] - 650) <= 1 && JSON.stringify(await selIds()) === JSON.stringify([pasted.id]), `${list.length} ${centre(pasted)}`);
  await key('z', ['control']);
  check('undo removes the pasted copy', await order() === base);
  await key('Escape'); await key('c', ['control']); await key('v', ['control']); await sleep(300);
  list = await els();
  check('copy with nothing selected leaves the clipboard alone', list.length === 6 && list.at(-1).strokeColor === '#e03131' && list.at(-1).width === A.width);
  await key('z', ['control']);
  await sel(B.id); await key('x', ['control']); await sleep(200);
  const afterCut = await els();
  await key('v', ['control']); await sleep(300);
  const afterPaste = await els();
  await key('z', ['control']); await key('z', ['control']);
  check('cut removes and paste brings it back', afterCut.length === 4 && !afterCut.some((e) => e.id === B.id) && afterPaste.length === 5 && await order() === base, `${afterCut.length} ${afterPaste.length}`);
  // Stacking order.
  const ord = (...es) => es.map((e) => e.id).join(',');
  await sel(A.id);
  await key('Up', ['control', 'shift']); const o1 = await order();
  await key('Down', ['control']); const o2 = await order();
  await key('Down', ['control', 'shift']); const o3 = await order();
  await key('Up', ['control']); const o4 = await order();
  check('stacking keys move the selection', o1 === ord(B, C, E, T, A) && o2 === ord(B, C, E, A, T) && o3 === base && o4 === ord(B, A, C, E, T), [o1, o2, o3, o4].join(' / '));
  await key('z', ['control']);
  check('one undo per stacking step', await order() === base);
  await sel(T.id); await key('Up', ['control', 'shift']); await key('z', ['control']);
  check('raising the topmost adds no undo step', await order() === ord(B, C, E, A, T), await order());
  await key('z', ['control', 'shift']);
  // Style copy and paste.
  await sel(A.id); await key('c', ['control', 'alt']);
  await sel(E.id, T.id); await key('v', ['control', 'alt']); await sleep(200);
  list = await els();
  const e1 = list.find((e) => e.id === E.id), t1 = list.find((e) => e.id === T.id);
  check('style paste copies what each type shows', e1.strokeColor === '#e03131' && e1.strokeWidth === 4 && t1.strokeColor === '#e03131' && t1.strokeWidth === T.strokeWidth && t1.fontFamily === T.fontFamily, JSON.stringify([e1.strokeColor, e1.strokeWidth, t1.strokeColor, t1.fontFamily]));
  check('pasted style becomes the next style', await js(`window.__konaiDebug.state.currentStyle.strokeColor`) === '#e03131');
  await key('z', ['control']);
  list = await els();
  check('one undo restores the pasted style', list.find((e) => e.id === E.id).strokeColor === E.strokeColor && list.find((e) => e.id === T.id).strokeColor === T.strokeColor);
  // Typing keeps the ordinary text shortcuts.
  const n1 = (await els()).length;
  await key('t'); await clickAt(800, 400); await sleep(150);
  await js(`(() => { const t = document.getElementById('text-editor'); t.value = 'abc'; t.dispatchEvent(new Event('input')); })()`);
  await key('a', ['control']); await key('c', ['control']); await key('v', ['control']); await sleep(300);
  check('typing keeps its own copy and paste', (await els()).length === n1 && await js(`!!document.querySelector('#text-editor:not([hidden])')`));
  await js(`(() => { const t = document.getElementById('text-editor'); t.value = ''; t.dispatchEvent(new Event('input')); })()`);
  await key('Escape');
  // With a shape on the clipboard, Ctrl+V while typing pastes its text into the editor, not the shape.
  await sel(A.id); await key('c', ['control']);
  await key('t'); await clickAt(800, 400); await sleep(150);
  await key('v', ['control']); await sleep(300);
  check('Ctrl+V while typing pastes text, not shapes', (await els()).length === n1 && (await js(`document.getElementById('text-editor').value`)).includes('konai-draw/clipboard'));
  await js(`(() => { const t = document.getElementById('text-editor'); t.value = ''; t.dispatchEvent(new Event('input')); })()`);
  await key('Escape');

  // ---- right-click menu ----
  const menuOpen = () => js(`!document.getElementById('context-menu').hidden`);
  const OBJECT_ITEMS = 'cut,copy,paste,duplicate,delete,group,ungroup,front,forward,backward,back,copyStyle,pasteStyle,copyPng,savePng,copyNames';
  await menuCmd('new');
  await js(`window.__konaiDebug.state.copiedStyle = null`);
  // P (red) then Q (black) side by side; Q is on top.
  await key('Escape'); await click('[data-prop="strokeColor"] [data-value="#e03131"]');
  await key('r'); await drag([[400, 200], [450, 240], [500, 260]]);
  await key('Escape'); await click('[data-prop="strokeColor"] [data-value="#1e1e1e"]');
  await key('r'); await drag([[600, 200], [650, 240], [700, 260]]);
  await key('Escape');
  const [P, Q] = await els();
  await rightClick(400, 230);
  // The click is on P's left edge: its menu also offers a connection point there (see the ports checks).
  check('right-click on an unselected shape selects it and opens the object menu', await menuOpen() && (await menuItems()).join(',') === OBJECT_ITEMS.replace('pasteStyle,', 'pasteStyle,freeCurve,addPort,') && JSON.stringify(await selIds()) === JSON.stringify([P.id]), (await menuItems()).join(','));
  check('the bottom shape cannot be lowered and no style is copied yet', await disabled('back') && await disabled('backward') && await disabled('pasteStyle') && !(await disabled('front')));
  check('menu shows the keys', (await js(`document.querySelector('#context-menu [data-item=front] kbd').textContent`)) === 'Ctrl+Shift+↑');
  await key('Escape');
  check('Escape closes the menu', !(await menuOpen()));
  await sel(P.id, Q.id); await rightClick(400, 230);
  check('right-click inside a selection keeps it', (await selIds()).length === 2 && await disabled('front') && await disabled('back'), JSON.stringify([(await selIds()).length, await disabled('front'), await disabled('back'), await menuItems()]));
  await key('Escape');
  await rightClick(900, 600);
  check('right-click on empty canvas clears the selection and offers paste and select all', (await selIds()).length === 0 && (await menuItems()).join(',') === 'paste,selectAll');
  await pick('selectAll');
  check('select all from the menu', (await selIds()).length === 2 && !(await menuOpen()));
  await key('Escape');
  // Every item does what its key does.
  await rightClick(400, 230); await pick('copy');
  await rightClick(900, 600); await pick('paste');
  list = await els(); pasted = list.at(-1);
  check('menu copy and paste puts the copy where the menu was opened', list.length === 3 && Math.abs(centre(pasted)[0] - 900) <= 1 && Math.abs(centre(pasted)[1] - 600) <= 1, `${list.length} ${centre(pasted)}`);
  await key('z', ['control']); await key('Escape');
  await rightClick(400, 230); await pick('front');
  check('menu brings a shape to the front', await order() === ord(Q, P));
  await rightClick(400, 230); await pick('copyStyle');
  await rightClick(600, 230); await pick('pasteStyle');
  check('menu copies and pastes a style', (await els()).find((e) => e.id === Q.id).strokeColor === '#e03131');
  await key('z', ['control']);
  await rightClick(600, 230); await pick('delete');
  check('menu deletes', !(await els()).some((e) => e.id === Q.id));
  await key('z', ['control']);
  await rightClick(600, 230); await pick('duplicate');
  check('menu duplicates', (await els()).length === 3);
  await key('z', ['control']);
  await rightClick(600, 230); await pick('cut');
  const cutCount = (await els()).length;
  await rightClick(900, 600); await pick('paste');
  check('menu cut and paste', cutCount === 1 && (await els()).length === 2);
  await key('z', ['control']); await key('z', ['control']); await key('Escape');
  check('undo brings the cut shape back in its place', await order() === ord(Q, P));
  await rightClick(400, 230);
  check('topmost shape cannot be raised', await disabled('front') && await disabled('forward') && !(await disabled('backward')));
  // A left click outside only closes the menu.
  await clickAt(900, 600);
  check('closing click does nothing else', !(await menuOpen()) && JSON.stringify(await selIds()) === JSON.stringify([P.id]) && (await els()).length === 2);
  await rightClick(1275, 795);
  check('menu stays on screen at the corner', await js(`(() => { const r = document.getElementById('context-menu').getBoundingClientRect(); return r.right <= innerWidth && r.bottom <= innerHeight && r.left >= 0 && r.top >= 0; })()`));
  await key('Escape');
  // Keys inside the menu: Down walks the enabled items only, Enter runs one.
  await rightClick(400, 230);
  if (process.env.KONAI_MENU_SHOT) fs.writeFileSync(process.env.KONAI_MENU_SHOT, (await wc.capturePage()).toPNG());
  for (let i = 0; i < 6; i++) await key('Down');
  const focused = await js(`document.activeElement?.dataset?.item ?? null`);
  await key('Enter'); await sleep(200);
  check('arrow keys move between enabled items and Enter runs one', focused === 'backward' && !(await menuOpen()) && await order() === ord(P, Q), `${focused} ${await order()}`);
  await rightClick(400, 230); await key('t'); await key('Escape');
  check('tool keys do nothing while the menu is open', await js(`window.__konaiDebug.state.tool`) === 'selection');
  // Clipboard keys are menu-open keys too: nothing is pasted behind the menu.
  const nMenu = (await els()).length;
  await rightClick(400, 230); await key('v', ['control']); await sleep(300);
  check('Ctrl+V does nothing while the menu is open', (await els()).length === nMenu && await menuOpen());
  await key('Escape');
  // A press outside on a toolbar button only closes the menu.
  const [tbx, tby] = await js(`(() => { const r = document.getElementById('shape-button').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  await rightClick(400, 230); await clickAt(tbx, tby);
  check('closing press on a toolbar button does not press it', !(await menuOpen()) && await js(`window.__konaiDebug.state.tool`) === 'selection');
  await clickAt(tbx, tby);
  check('the next press on the button works again', await js(`(() => { const s = window.__konaiDebug.state; return s.tool === s.lastShape && ['rectangle', 'diamond', 'ellipse', 'blockArrow'].includes(s.tool); })()`));
  await key('v');
  // A menu whose clipboard check is still running when Escape is pressed never appears.
  await js(`navigator.clipboard.read = () => new Promise((ok) => setTimeout(() => ok([]), 500)); 0`);
  mouse('mouseMove', 400, 230);
  wc.sendInputEvent({ type: 'mouseDown', x: 400, y: 230, button: 'right', clickCount: 1 });
  wc.sendInputEvent({ type: 'mouseUp', x: 400, y: 230, button: 'right', clickCount: 1 });
  await sleep(50); await key('Escape'); await sleep(700);
  check('a cancelled right-click opens no late menu', !(await menuOpen()));
  await js(`delete navigator.clipboard.read`);
  // Ctrl+V goes under the mouse even after the view moved without the mouse moving.
  await sel(P.id); await key('c', ['control']);
  mouse('mouseMove', 700, 500); await pointerAt(700, 500); await sleep(50);
  await js(`(() => { const s = window.__konaiDebug.state; s.view = { ...s.view, scrollX: s.view.scrollX - 100, scrollY: s.view.scrollY - 50 }; })()`);
  const vp = await view();
  await key('v', ['control']); await sleep(300);
  pasted = (await els()).at(-1);
  const want = [700 / vp.zoom - vp.scrollX, 500 / vp.zoom - vp.scrollY];
  check('Ctrl+V after the view moved lands under the mouse', Math.abs(centre(pasted)[0] - want[0]) <= 1 && Math.abs(centre(pasted)[1] - want[1]) <= 1, `${centre(pasted)} want ${want}`);
  await key('z', ['control']);

  // ---- the selection as PNG ----
  {
    await menuCmd('new'); await key('Escape');
    // A and B side by side; C, not selected, lies over both and fills the gap between them.
    await key('r'); await drag([[400, 200], [450, 230], [500, 260]]);
    await key('r'); await drag([[600, 200], [650, 230], [700, 260]]);
    await key('r'); await drag([[480, 215], [550, 230], [620, 245]]);
    await key('Escape');
    const [A, B, C] = await els();
    await js(`(() => { const s = window.__konaiDebug.state; s.elements = s.elements.map((e) => (e.id === ${JSON.stringify(C.id)} ? { ...e, backgroundColor: '#1971c2', fillStyle: 'solid', opacity: 100 } : e)); })()`);
    const bg = await js(`window.__konaiDebug.state.background`);
    const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    const rgbAt = (img, x, y) => { const { width } = img.getSize(); const b = img.toBitmap(); const i = (Math.round(y) * width + Math.round(x)) * 4; return [b[i + 2], b[i + 1], b[i]]; };
    const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 2);
    const inked = (img) => { const b = img.toBitmap(), w = hex(bg); for (let i = 0; i < b.length; i += 4) if (!same([b[i + 2], b[i + 1], b[i]], w)) return true; return false; };
    // The box of A and B, 10px padding, twice the size; C's middle (550, 230) is at (320, 80) in it.
    const wantW = (B.x + B.width - A.x + 20) * 2, wantH = (A.height + 20) * 2;
    const cAt = [(550 - A.x + 10) * 2, (230 - A.y + 10) * 2];
    await sel(A.id, B.id);
    await rightClick(550, 204);
    check('right-click on empty space inside the selection frame keeps the selection and opens its menu', await menuOpen() && (await selIds()).length === 2 && (await menuItems()).join(',') === OBJECT_ITEMS.replace('pasteStyle,', 'pasteStyle,freeCurve,'), JSON.stringify([await selIds(), await menuItems()]));
    check('the menu has a separator before the PNG items', await js(`(() => { const p = document.querySelector('#context-menu [data-item=copyPng]').previousElementSibling; return !!p && !p.dataset.item; })()`));
    // Over a filled shape that is not selected but lies inside the frame (a screenshot under annotations),
    // the selection still stays: the PNG must be of what was selected.
    await key('Escape');
    await rightClick(550, 230);
    check('right-click on an unselected element inside the selection frame keeps the selection', await menuOpen() && (await selIds()).length === 2 && !(await selIds()).includes(C.id), JSON.stringify(await selIds()));
    // Electron 45's clipboard is the async one: the PNG item is read back and decoded here, in the main process.
    const readClipboardImage = async () => {
      const item = (await clipboard.read()).find((it) => it.types.includes('image/png'));
      return item ? nativeImage.createFromBuffer(Buffer.from(await (await item.getType('image/png')).arrayBuffer())) : nativeImage.createEmpty();
    };
    clipboard.clear();
    await pick('copyPng'); await sleep(400);
    const copied = await readClipboardImage();
    check('copy as PNG puts the selection on the clipboard at its size', !copied.isEmpty() && copied.getSize().width === wantW && copied.getSize().height === wantH, `${JSON.stringify(copied.getSize())} want ${wantW}x${wantH}`);
    check('the copied PNG leaves out the shape that was not selected', !copied.isEmpty() && same(rgbAt(copied, ...cAt), hex(bg)) && inked(copied), JSON.stringify(!copied.isEmpty() && rgbAt(copied, ...cAt)));
    check('copying says so', await js(`(() => { const t = document.getElementById('toast'); return !t.hidden && t.textContent === 'PNG をコピーしました'; })()`));
    check('copying keeps the selection', (await selIds()).length === 2);
    const selPng = path.join(profile, 'selection.png');
    stub.nextSave = { canceled: false, filePath: selPng };
    await rightClick(550, 204); await pick('savePng');
    await until('the selection\'s PNG to be written whole', () => wholePng(selPng));
    const saved = fs.existsSync(selPng) ? nativeImage.createFromPath(selPng) : null;
    check('save as PNG offers 選択範囲.png', stub.lastSaveOptions?.defaultPath === '選択範囲.png', String(stub.lastSaveOptions?.defaultPath));
    check('save as PNG writes the selection only', !!saved && !saved.isEmpty() && saved.getSize().width === wantW && saved.getSize().height === wantH && same(rgbAt(saved, ...cAt), hex(bg)), JSON.stringify(saved && saved.getSize()));
    // The file carries the mark of a konai-draw export and the drawing of what was selected — and no more.
    const carriedIn = (file) => { const b = fs.readFileSync(file); const at = b.indexOf(Buffer.from('iTXtkonai-draw\0\x01\0\0\0', 'latin1')); return at < 0 ? null : JSON.parse(require('node:zlib').inflateSync(b.subarray(at + 19, at + 4 + b.readUInt32BE(at - 4))).toString('utf8')); };
    const markedAs = (file) => fs.readFileSync(file).includes(Buffer.from('tEXtSoftware\0konai-draw', 'latin1'));
    check('the selection saved as PNG is marked as konai-draw\'s export and carries the selected elements only', fs.existsSync(selPng) && markedAs(selPng) && carriedIn(selPng)?.elements.length === (await selIds()).length, JSON.stringify(fs.existsSync(selPng) && carriedIn(selPng)?.elements.length));
    // The whole export still has everything, C included, and offers its old name.
    const allPng = path.join(profile, 'all.png');
    stub.nextSave = { canceled: false, filePath: allPng };
    await menuCmd('exportPng');
    const all = fs.existsSync(allPng) ? nativeImage.createFromPath(allPng) : null;
    check('the whole export is unchanged and shows the unselected shape', !!all && !all.isEmpty() && stub.lastSaveOptions?.defaultPath === '無題.png' && all.getSize().width === wantW && all.getSize().height === wantH && same(rgbAt(all, ...cAt), hex('#1971c2')), JSON.stringify(all && [all.getSize(), rgbAt(all, ...cAt)]));
    // Outside the frame, empty canvas clears the selection as before.
    await sel(A.id, B.id);
    await rightClick(550, 300);
    check('right-click outside the selection frame clears it', (await selIds()).length === 0 && (await menuItems()).join(',') === 'paste,selectAll', JSON.stringify([await selIds(), await menuItems()]));
    await key('Escape');
    // A copy that fails is reported, not thrown.
    const write = clipboard.write;
    clipboard.write = async () => { throw new Error('clipboard is busy'); };
    await sel(A.id, B.id);
    await rightClick(550, 204); await pick('copyPng'); await sleep(400);
    clipboard.write = write;
    check('a failed copy says so', await js(`document.getElementById('toast').textContent === 'PNG をコピーできませんでした'`), await js(`document.getElementById('toast').textContent`));
  }

  // ---- rotation ----
  await menuCmd('new');
  await key('Escape');
  // Frame of the selection on screen: its centre, the rotation handle and the eight handles.
  const mid = (e) => [e.x + e.width / 2, e.y + e.height / 2];
  const pmid = (e) => { const xs = e.points.map((p) => e.x + p[0]), ys = e.points.map((p) => e.y + p[1]); return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]; };
  const arc = (c, from, deg, steps = 24) => {
    const r = Math.hypot(from[0] - c[0], from[1] - c[1]), a0 = Math.atan2(from[1] - c[1], from[0] - c[0]);
    const pts = [];
    for (let i = 0; i <= steps; i++) { const a = a0 + (deg * Math.PI / 180) * i / steps; pts.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]); }
    return pts;
  };
  const turn = async (deg, modifiers = [], steps = 24) => { const f = await frame(); await drag(arc(f.center, f.rotation, deg, steps), modifiers); };
  await key('r'); await drag([[400, 200], [450, 220], [500, 240]]);
  const S = (await els()).at(-1);
  const f0 = await frame();
  mouse('mouseMove', ...f0.rotation); await pointerAt(...f0.rotation); await sleep(60);
  check('rotation cursor over the handle', (await js(`document.getElementById('canvas').style.cursor`)).includes('grab'));
  mouse('mouseMove', 900, 600); await pointerAt(900, 600); await sleep(60);
  check('cursor goes back away from the handle', (await js(`document.getElementById('canvas').style.cursor`)) === 'default');
  await turn(90);
  let s1 = await get(S.id);
  check('rotation handle turns the shape', near(s1.angle, Math.PI / 2, 0.05) && near(mid(s1)[0], mid(S)[0], 0.5) && near(mid(s1)[1], mid(S)[1], 0.5) && JSON.stringify(await selIds()) === JSON.stringify([S.id]), `${s1.angle} ${mid(s1)}`);
  // The label shows while the button is held.
  {
    const f = await frame(); const pts = arc(f.center, f.rotation, 30, 6);
    mouse('mouseMove', ...pts[0]); mouse('mouseDown', ...pts[0]);
    for (const [x, y] of pts.slice(1)) { wc.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y), button: 'left', modifiers: ['leftButtonDown'] }); await pointerAt(x, y); }
    const label = await js(`(() => { const l = document.getElementById('angle-label'); return { hidden: l.hidden, text: l.textContent }; })()`);
    mouse('mouseUp', ...pts.at(-1)); await sleep(120);
    check('angle label shows while turning', !label.hidden && /^\d+°$/.test(label.text), JSON.stringify(label));
    check('angle label goes away on release', await js(`document.getElementById('angle-label').hidden`));
  }
  await turn(20, ['shift']);
  s1 = await get(S.id);
  const steps15 = s1.angle / (Math.PI / 12);
  check('Shift snaps to 15 degrees', near(steps15, Math.round(steps15), 1e-9), String(s1.angle));
  const beforeSecond = await get(S.id);
  await turn(45);
  s1 = await get(S.id);
  check('second turn starts from the rotated handle', !near(s1.angle, beforeSecond.angle, 0.1) && ['x', 'y', 'width', 'height'].every((k) => near(s1[k], beforeSecond[k], 1e-6)), `${beforeSecond.angle}→${s1.angle}`);
  await key('z', ['control']); await sleep(150);
  check('one undo per turn', near((await get(S.id)).angle, beforeSecond.angle, 1e-9));
  await key('z', ['control', 'shift']); await sleep(150);
  check('redo turns it again', near((await get(S.id)).angle, s1.angle, 1e-9));
  await key('z', ['control']); await sleep(150);
  const snapped = await get(S.id);
  await turn(360, ['shift'], 48);
  s1 = await get(S.id);
  check('a full turn comes back to the same place', near(s1.angle, snapped.angle, 1e-9) && near(mid(s1)[0], mid(S)[0], 0.5) && near(mid(s1)[1], mid(S)[1], 0.5), `${snapped.angle}→${s1.angle}`);
  // Set S to exactly a quarter turn for the hit checks.
  await js(`(() => { const s = window.__konaiDebug.state; s.elements = s.elements.map((e) => e.id === ${JSON.stringify(S.id)} ? { ...e, angle: Math.PI / 2 } : e); })()`);
  const vr = await view();
  const toScr = ([x, y]) => [(x + vr.scrollX) * vr.zoom, (y + vr.scrollY) * vr.zoom];
  await clickAt(...toScr([405, 205]));
  check('rotated shape is not hit where it used to be', (await selIds()).length === 0);
  await clickAt(...toScr([450, 170]));
  check('rotated shape is hit where it is drawn', JSON.stringify(await selIds()) === JSON.stringify([S.id]));
  await drag([toScr([430, 190]), toScr([450, 200]), toScr([480, 210])]);
  await key('Right');
  s1 = await get(S.id);
  check('moving keeps the angle', near(s1.angle, Math.PI / 2, 1e-9) && near(s1.x, S.x + 51, 1), `${s1.angle} ${s1.x}`);
  // Two shapes turn together round the middle of both.
  await key('d'); await drag([[400, 450], [430, 480], [460, 500]]);
  await key('o'); await drag([[560, 450], [600, 480], [640, 500]]);
  const [D, O] = (await els()).slice(-2);
  await sel(D.id, O.id); await sleep(60);
  const gf = await frame();
  const gc = [gf.centerScene[0], gf.centerScene[1]];
  await turn(90);
  const D1 = await get(D.id), O1 = await get(O.id);
  const turned = (p) => [gc[0] - (p[1] - gc[1]), gc[1] + (p[0] - gc[0])];
  const ok = (e, e0) => near(mid(e)[0], turned(mid(e0))[0], 2) && near(mid(e)[1], turned(mid(e0))[1], 2) && near(e.angle, Math.PI / 2, 0.05);
  check('group turns around its centre', ok(D1, D) && ok(O1, O), `${mid(D1)} want ${turned(mid(D))}; ${D1.angle}`);
  await key('z', ['control']); await sleep(150);
  check('group turn is one undo', (await get(D.id)).angle === 0 && (await get(O.id)).angle === 0 && near((await get(D.id)).x, D.x, 1e-9));
  // A lone arrow shows its two end dots instead of the frame; turned with a square round its middle,
  // it keeps its points and turns by angle round its own centre.
  await key('Escape');
  await key('a'); await drag([[800, 200], [850, 200], [900, 200]]);
  const Ar = (await els()).at(-1);
  const arEnds = await js(`window.__konaiDebug.endsOnScreen()`);
  check('a lone arrow shows end dots, not the frame', !(await frame()) && !!arEnds && near(arEnds[0][0], toScr([800, 200])[0], 1) && near(arEnds[1][0], toScr([900, 200])[0], 1), JSON.stringify(arEnds));
  await key('r'); await drag([[840, 190], [850, 200], [860, 210]]);
  const Sq = (await els()).at(-1);
  await sel(Ar.id, Sq.id); await sleep(60);
  await turn(90);
  const Ar1 = await get(Ar.id);
  check('arrow turns by its angle', JSON.stringify(Ar1.points) === JSON.stringify(Ar.points) && near(Ar1.angle, Math.PI / 2, 0.05) && near(pmid(Ar1)[0], pmid(Ar)[0], 0.5) && !Ar1.startBinding && !Ar1.endBinding, `${Ar1.angle}`);
  await key('Escape');
  await clickAt(...toScr([pmid(Ar1)[0], pmid(Ar1)[1] - 40]));
  check('a turned arrow is hit on its drawn line', JSON.stringify(await selIds()) === JSON.stringify([Ar.id]));
  await key('Escape');
  // Text, pen and picture turn too.
  await typeText(800, 400, 'まわる');
  await sleep(300);
  const Tr = (await els()).at(-1);
  await sel(Tr.id); await sleep(60); await turn(45);
  await key('p'); const wave2 = []; for (let i = 0; i <= 20; i++) wave2.push([800 + i * 5, 550 + Math.sin(i / 3) * 20]); await drag(wave2);
  const Pn = (await els()).at(-1);
  await key('v'); await sel(Pn.id); await sleep(60); await turn(45);
  mouse('mouseMove', 1000, 650); await pasteIn(pngFile(80, 40));
  const Im = (await els()).at(-1);
  await sel(Im.id); await sleep(60); await turn(45);
  const kinds = await Promise.all([Tr, Pn, Im].map((e) => get(e.id)));
  check('every kind is drawn turned', Im.type === 'image' && kinds.every((e) => near(e.angle, Math.PI / 4, 0.05)), kinds.map((e) => `${e.type}:${e.angle}`).join(' '));
  if (process.env.KONAI_ROTATE_SHOT) fs.writeFileSync(process.env.KONAI_ROTATE_SHOT, (await wc.capturePage()).toPNG());

  // ---- rotated shapes: resize, export, text editing, copies, saving ----
  const setAngle = (id, a) => js(`(() => { const s = window.__konaiDebug.state; s.elements = s.elements.map((e) => e.id === ${JSON.stringify(id)} ? { ...e, angle: ${a} } : e); })()`);
  await menuCmd('new'); await key('Escape');
  await key('r'); await drag([[400, 200], [450, 220], [500, 240]]);
  const R0 = (await els()).at(-1);
  await setAngle(R0.id, Math.PI / 6); await sel(R0.id); await sleep(60);
  const rf = await frame();
  const dir = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
  const eh0 = rf.handles.e, wh0 = rf.handles.w;
  await drag([eh0, [eh0[0] + dir[0] * 25, eh0[1] + dir[1] * 25], [eh0[0] + dir[0] * 50, eh0[1] + dir[1] * 50]]);
  const R1 = await get(R0.id);
  const wh1 = (await frame()).handles.w;
  check('rotated resize follows the shape', near(R1.width, R0.width + 50, 1.5) && near(R1.height, R0.height, 1e-6) && near(R1.angle, Math.PI / 6, 1e-9) && near(wh1[0], wh0[0], 1) && near(wh1[1], wh0[1], 1), `${R0.width}→${R1.width} h ${R1.height} w ${wh0}→${wh1}`);
  await key('d'); await drag([[400, 450], [430, 480], [460, 500]]);
  await key('o'); await drag([[560, 450], [600, 480], [640, 500]]);
  const [D2, O2] = (await els()).slice(-2);
  await setAngle(D2.id, Math.PI / 4); await sel(D2.id, O2.id); await sleep(60);
  const se = (await frame()).handles.se;
  await drag([se, [se[0] + 20, se[1] + 10], [se[0] + 40, se[1] + 20]]);
  const D3 = await get(D2.id), O3 = await get(O2.id);
  check('group resize keeps angles', near(D3.angle, Math.PI / 4, 1e-9) && O3.angle === 0 && O3.width > O2.width + 10, `${D3.angle} ${O2.width}→${O3.width}`);
  await key('z', ['control']); await sleep(150);
  check('group resize is one undo', near((await get(O2.id)).width, O2.width, 1e-9) && near((await get(D2.id)).width, D2.width, 1e-9));
  // Copies keep the angle.
  await sel(R0.id); await sleep(60);
  await key('d', ['control']); await sleep(150);
  const dup = (await els()).at(-1);
  await key('c', ['control']); await sleep(150); mouse('mouseMove', 900, 600); await key('v', ['control']); await sleep(400);
  const pst = (await els()).at(-1);
  check('duplicate and paste keep the angle', dup.id !== R0.id && pst.id !== dup.id && near(dup.angle, Math.PI / 6, 1e-9) && near(pst.angle, Math.PI / 6, 1e-9), `${dup.angle} ${pst.angle}`);
  // Saving and opening keeps the angle.
  const rotPath = path.join(profile, 'rotated.konai');
  stub.nextSave = { canceled: false, filePath: rotPath };
  await menuCmd('saveAs');
  await menuCmd('new');
  stub.nextOpen = { canceled: false, filePaths: [rotPath] };
  await menuCmd('open');
  check('rotated shape saves and opens', near((await get(R0.id))?.angle ?? -1, Math.PI / 6, 1e-9));
  // Editing a turned text: the editor turns with it and the angle stays.
  await typeText(800, 300, 'かたむき');
  await sleep(300);
  const TT = (await els()).at(-1);
  await setAngle(TT.id, Math.PI / 6);
  const vt = await view();
  const tc = [(TT.x + TT.width / 2 + vt.scrollX) * vt.zoom, (TT.y + TT.height / 2 + vt.scrollY) * vt.zoom];
  await js(`document.getElementById('canvas').dispatchEvent(new MouseEvent('dblclick', { clientX: ${tc[0]}, clientY: ${tc[1]}, bubbles: true }))`);
  await sleep(200);
  const tf = await js(`(() => { const t = document.getElementById('text-editor'); return t.hidden ? null : t.style.transform; })()`);
  // The editor's top-left corner sits on the turned text's top-left corner, at zoom 1 and 1.5.
  const cornerGap = () => js(`(() => {
    const t = document.getElementById('text-editor'), s = window.__konaiDebug.state;
    const el = s.elements.find((e) => e.id === ${JSON.stringify(TT.id)});
    const m = new DOMMatrix(getComputedStyle(t).transform);
    const got = [parseFloat(t.style.left) + m.e, parseFloat(t.style.top) + m.f];
    const c = [el.x + el.width / 2, el.y + el.height / 2], a = el.angle, d = [el.x - c[0], el.y - c[1]];
    const p = [c[0] + d[0] * Math.cos(a) - d[1] * Math.sin(a), c[1] + d[0] * Math.sin(a) + d[1] * Math.cos(a)];
    const r = document.getElementById('canvas').getBoundingClientRect(), v = s.view;
    const want = [r.left + (p[0] + v.scrollX) * v.zoom, r.top + (p[1] + v.scrollY) * v.zoom];
    return Math.hypot(got[0] - want[0], got[1] - want[1]);
  })()`);
  const gap1 = await cornerGap();
  await js(`(() => { const s = window.__konaiDebug.state; s.view = { ...s.view, zoom: 1.5 }; document.getElementById('text-editor').dispatchEvent(new Event('input')); })()`); await sleep(100);
  const gap15 = await cornerGap();
  await js(`(() => { const s = window.__konaiDebug.state; s.view = { ...s.view, zoom: 1 }; document.getElementById('text-editor').dispatchEvent(new Event('input')); })()`); await sleep(100);
  check('the turned editor sits on the text', gap1 <= 2 && gap15 <= 2, `${gap1} ${gap15}`);
  await js(`(() => { const t = document.getElementById('text-editor'); t.value = 'かたむき！'; t.dispatchEvent(new Event('input')); })()`);
  await key('Escape'); await sleep(300);
  const TT2 = await get(TT.id);
  const corner = (e) => { const c = [e.x + e.width / 2, e.y + e.height / 2], d = [e.x - c[0], e.y - c[1]], a = e.angle; return [c[0] + d[0] * Math.cos(a) - d[1] * Math.sin(a), c[1] + d[0] * Math.sin(a) + d[1] * Math.cos(a)]; };
  const TTb = { ...TT, angle: Math.PI / 6 };
  check('a turned text stays put when it grows', TT2.width > TT.width + 5 && Math.hypot(corner(TT2)[0] - corner(TTb)[0], corner(TT2)[1] - corner(TTb)[1]) <= 1, `${corner(TTb)} → ${corner(TT2)}`);
  check('editing a rotated text keeps its angle', !!tf && tf.includes('rotate(') && TT2.text === 'かたむき！' && near(TT2.angle, Math.PI / 6, 1e-9), `${tf} ${TT2.text} ${TT2.angle}`);
  // PNG export covers the turned corners.
  await menuCmd('new'); await key('Escape');
  await key('r'); await drag([[400, 300], [500, 310], [600, 320]]);
  const X = (await els()).at(-1);
  await setAngle(X.id, Math.PI / 4); await sleep(60);
  const outPath = path.join(profile, 'rotated.png');
  stub.nextSave = { canceled: false, filePath: outPath };
  await menuCmd('exportPng');
  const size = fs.existsSync(outPath) ? nativeImage.createFromPath(outPath).getSize() : null;
  const side = ((X.width + X.height) / Math.SQRT2 + 20) * 2;
  check('export covers the rotated corners', !!size && near(size.width, side, 4) && near(size.height, side, 4), `${JSON.stringify(size)} want ${side}`);

  // ---- connectors ----
  await menuCmd('new'); await key('Escape');
  const vk = await view();
  const ks = ([x, y]) => [(x + vk.scrollX) * vk.zoom, (y + vk.scrollY) * vk.zoom];
  const kdrag = (pts, modifiers = []) => drag(pts.map(ks), modifiers);
  // A connected arrow has no angle, so its ends are x, y plus its first and last points.
  const tips = (e) => [[e.x + e.points[0][0], e.y + e.points[0][1]], [e.x + e.points.at(-1)[0], e.y + e.points.at(-1)[1]]];
  const middle = (e) => { const [a, b] = tips(e); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
  // How far out a point is in a shape's own (unturned) frame: 1 on its outline, a little over just outside.
  const gauge = (sh, [px, py]) => {
    const c = [sh.x + sh.width / 2, sh.y + sh.height / 2], a = -(sh.angle || 0);
    const dx0 = px - c[0], dy0 = py - c[1];
    const dx = dx0 * Math.cos(a) - dy0 * Math.sin(a), dy = dx0 * Math.sin(a) + dy0 * Math.cos(a);
    const u = Math.abs(dx) / (sh.width / 2), w = Math.abs(dy) / (sh.height / 2);
    return sh.type === 'ellipse' ? Math.hypot(u, w) : sh.type === 'diamond' ? u + w : Math.max(u, w);
  };
  const onEdge = (sh, p) => { const g = gauge(sh, p); return g > 1 && g < 1.25; };
  const bound = (e, end) => e?.[end === 'start' ? 'startBinding' : 'endBinding']?.elementId ?? null;
  // Press, move, look at the page while the button is still held, then let go.
  const hold = async (scenePts, during) => {
    const pts = scenePts.map(ks);
    mouse('mouseMove', ...pts[0]); mouse('mouseDown', ...pts[0]);
    for (const [x, y] of pts.slice(1)) { wc.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y), button: 'left', modifiers: ['leftButtonDown'] }); await pointerAt(x, y); }
    await sleep(60);
    const seen = await during();
    mouse('mouseUp', ...pts.at(-1)); await sleep(150);
    return seen;
  };
  const candidate = () => js(`window.__konaiDebug.bindCandidate()`);
  // Drag one end dot of the lone selected arrow to a scene point, through a point on the way.
  const dragEnd = async (i, to, during = candidate) => {
    const e = await js(`window.__konaiDebug.endsOnScreen()`);
    const from = [e[i][0] / vk.zoom - vk.scrollX, e[i][1] / vk.zoom - vk.scrollY];
    return hold([from, [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2], to], during);
  };
  await key('r'); await kdrag([[300, 300], [350, 340], [400, 380]]);
  await key('o'); await kdrag([[600, 300], [650, 340], [700, 380]]);
  await key('Escape');
  const [KA, KB] = await els();
  await key('a');
  const seenDraw = await hold([[350, 340], [500, 340], [650, 340]], candidate);
  let K1 = (await els()).at(-1);
  check('an arrow drawn from one shape to another connects both ends', K1.type === 'arrow' && bound(K1, 'start') === KA.id && bound(K1, 'end') === KB.id && near(tips(K1)[0][0], 404, 0.5) && near(tips(K1)[1][0], 596, 0.5), JSON.stringify([bound(K1, 'start'), bound(K1, 'end'), tips(K1)]));
  check('the shape under the end is outlined while drawing', seenDraw === KB.id && await candidate() === null, String(seenDraw));
  // Moving the ellipse: the arrow follows while dragging and after.
  await key('Escape');
  const liveTip = await hold([[700, 340], [700, 390], [700, 440]], async () => tips(await get(K1.id))[1][1]);
  const KB1 = await get(KB.id);
  K1 = await get(K1.id);
  check('a connected arrow follows its shape, live while dragging', near(KB1.y, 400, 0.5) && liveTip > 360 && onEdge(KB1, tips(K1)[1]) && bound(K1, 'end') === KB.id, `${liveTip} ${tips(K1)[1]} g=${gauge(KB1, tips(K1)[1])}`);
  // Turning the rectangle: the arrow sits on its turned edge.
  await clickAt(...ks([300, 340]));
  await turn(45);
  const KA1 = await get(KA.id);
  K1 = await get(K1.id);
  check('a connected arrow sits on the edge of a turned shape', near(KA1.angle, Math.PI / 4, 0.05) && onEdge(KA1, tips(K1)[0]) && bound(K1, 'start') === KA.id, `g=${gauge(KA1, tips(K1)[0])}`);
  // The end dot: connect to another shape, one undo step, then let go on empty canvas.
  await key('d'); await kdrag([[300, 550], [350, 590], [400, 630]]);
  await key('Escape');
  const KC = (await els()).at(-1);
  await clickAt(...ks(middle(K1)));
  check('clicking the arrow selects it alone', JSON.stringify(await selIds()) === JSON.stringify([K1.id]));
  const beforeRebind = await get(K1.id);
  const seenEnd = await dragEnd(1, [350, 590], async () => {
    if (process.env.KONAI_CONNECT_SHOT) fs.writeFileSync(process.env.KONAI_CONNECT_SHOT, (await wc.capturePage()).toPNG());
    return candidate();
  });
  K1 = await get(K1.id);
  check('dragging an end dot onto a shape connects it there', bound(K1, 'end') === KC.id && bound(K1, 'start') === KA.id && onEdge(KC, tips(K1)[1]), JSON.stringify([bound(K1, 'end'), tips(K1)[1]]));
  check('the shape under the dragged end dot is outlined', seenEnd === KC.id, String(seenEnd));
  await key('z', ['control']); await sleep(150);
  const undone = await get(K1.id);
  check('one undo per end-dot drag', bound(undone, 'end') === KB.id && JSON.stringify(undone.points) === JSON.stringify(beforeRebind.points));
  await key('z', ['control', 'shift']); await sleep(150);
  await dragEnd(1, [900, 650]);
  K1 = await get(K1.id);
  check('letting an end dot go on empty canvas disconnects it', bound(K1, 'end') === null && bound(K1, 'start') === KA.id && near(tips(K1)[1][0], 900, 1) && near(tips(K1)[1][1], 650, 1), JSON.stringify(tips(K1)));
  // Moved with its shape the arrow stays connected; moved alone it lets go.
  await sel(K1.id, KA.id);
  await key('Right');
  let mid1 = middle(await get(K1.id));
  await kdrag([mid1, [mid1[0] + 15, mid1[1]], [mid1[0] + 30, mid1[1]]]);
  const together = await get(K1.id), KA2 = await get(KA.id);
  check('moving the arrow with its shape keeps the connection', bound(together, 'start') === KA.id && near(KA2.x, KA1.x + 31, 1) && onEdge(KA2, tips(together)[0]), `${KA1.x}→${KA2.x}`);
  await sel(K1.id);
  // Off its middle: the middle of a selected straight line is its faint dot (dragging it adds a turn).
  { const [p0, p1] = tips(together); mid1 = [p0[0] + (p1[0] - p0[0]) * 0.3, p0[1] + (p1[1] - p0[1]) * 0.3]; }
  await kdrag([mid1, [mid1[0], mid1[1] + 15], [mid1[0], mid1[1] + 30]]);
  check('moving the arrow alone disconnects it', bound(await get(K1.id), 'start') === null);
  await key('Delete');
  // Deleting a shape keeps the arrow; undo brings both back connected.
  await key('a'); await kdrag([[350, 340], [500, 390], [650, 440]]);
  const K2 = (await els()).at(-1);
  check('a second arrow connects both shapes', bound(K2, 'start') === KA.id && bound(K2, 'end') === KB.id);
  await key('Escape');
  await clickAt(...ks([700, 440]));
  await key('Delete');
  const afterDelete = await get(K2.id);
  check('deleting a shape keeps the arrow and lets go of it', !(await get(KB.id)) && !!afterDelete && bound(afterDelete, 'end') === null && bound(afterDelete, 'start') === KA.id);
  await key('z', ['control']); await sleep(150);
  check('undo brings the shape and the connection back', !!(await get(KB.id)) && bound(await get(K2.id), 'end') === KB.id);
  // Copies of shapes and arrow together connect to each other; a lone copied arrow is loose.
  await sel(KA.id, KB.id, K2.id); await key('d', ['control']); await sleep(150);
  let copies = (await els()).slice(-3);
  let cArrow = copies.find((e) => e.type === 'arrow'), cA = copies.find((e) => e.type === 'rectangle'), cB = copies.find((e) => e.type === 'ellipse');
  check('duplicated shapes and arrow connect to each other', !!cArrow && cArrow.id !== K2.id && bound(cArrow, 'start') === cA?.id && bound(cArrow, 'end') === cB?.id, JSON.stringify(copies.map((e) => e.type)));
  await key('z', ['control']); await sleep(150);
  await sel(K2.id); await key('d', ['control']); await sleep(150);
  const lone = (await els()).at(-1);
  check('a duplicated arrow on its own is loose', lone.type === 'arrow' && lone.id !== K2.id && bound(lone, 'start') === null && bound(lone, 'end') === null);
  await key('z', ['control']); await sleep(150);
  await sel(KA.id, KB.id, K2.id); await key('c', ['control']);
  mouse('mouseMove', ...ks([900, 600])); await pointerAt(...ks([900, 600])); await sleep(50);
  await key('v', ['control']); await sleep(400);
  copies = (await els()).slice(-3);
  cArrow = copies.find((e) => e.type === 'arrow'); cA = copies.find((e) => e.type === 'rectangle'); cB = copies.find((e) => e.type === 'ellipse');
  check('pasted shapes and arrow connect to each other', !!cArrow && cArrow.id !== K2.id && !!cA && cA.id !== KA.id && bound(cArrow, 'start') === cA.id && bound(cArrow, 'end') === cB?.id, JSON.stringify(copies.map((e) => [e.type, e.id])));
  await key('z', ['control']); await sleep(150);
  // Nested: let go over a small shape inside a big frame and the arrow connects to the small one.
  await key('Escape');
  await key('r'); await kdrag([[850, 100], [1000, 200], [1200, 350]]);
  await key('r'); await kdrag([[1000, 200], [1030, 220], [1060, 250]]);
  await key('Escape');
  const [KF, KS] = (await els()).slice(-2);
  await key('a'); await kdrag([[650, 440], [850, 300], [1030, 225]]);
  const K3 = (await els()).at(-1);
  check('letting go over a small shape inside a big one connects to the small one', bound(K3, 'end') === KS.id && bound(K3, 'start') === KB.id && onEdge(KS, tips(K3)[1]), `${bound(K3, 'end')} frame ${KF.id} small ${KS.id}`);
  await key('Escape');
  // A big frame (or a screenshot) binds only near its outline: an arrow into its middle stays where it points.
  await key('a'); await kdrag([[650, 560], [900, 400], [1120, 300]]);
  const K4 = (await els()).at(-1);
  check('an arrow into the middle of a big frame stays free where it points', bound(K4, 'end') === null && Math.hypot(tips(K4)[1][0] - 1120, tips(K4)[1][1] - 300) < 1, `${bound(K4, 'end')} ${JSON.stringify(tips(K4)[1])}`);
  await key('Escape');
  // Holding Ctrl when letting go never connects (Alt puts an anchor: see the anchor checks).
  await key('a'); await kdrag([[650, 600], [850, 400], [1030, 225]], ['control']);
  const K5 = (await els()).at(-1);
  check('holding Ctrl when letting go does not connect', bound(K5, 'end') === null && bound(K5, 'start') === null, `${bound(K5, 'start')} ${bound(K5, 'end')}`);
  await key('Escape');
  // Saving and opening keeps the connections; ends saved off their shapes are put back without a change to save.
  const conPath = path.join(profile, 'connectors.konai');
  stub.nextSave = { canceled: false, filePath: conPath };
  await menuCmd('saveAs');
  const staleText = await js(`(() => { const d = JSON.parse(window.__konaiDebug.sceneText()); d.elements = d.elements.map((e) => (e.id === ${JSON.stringify(K2.id)} ? { ...e, x: 0, y: 0, points: [[0, 0], [10, 10]] } : e)); return JSON.stringify(d); })()`);
  await menuCmd('new');
  stub.nextOpen = { canceled: false, filePaths: [conPath] };
  await menuCmd('open');
  const reopened = await get(K2.id), reK3 = await get(K3.id);
  check('connections survive saving and opening', bound(reopened, 'start') === KA.id && bound(reopened, 'end') === KB.id && bound(reK3, 'end') === KS.id, JSON.stringify([bound(reopened, 'start'), bound(reopened, 'end')]));
  const stalePath = path.join(profile, 'stale.konai');
  fs.writeFileSync(stalePath, staleText);
  stub.nextOpen = { canceled: false, filePaths: [stalePath] };
  await menuCmd('open');
  const fixed = await get(K2.id);
  check('opening puts connected ends back on their shapes, silently', !!fixed && onEdge(await get(KA.id), tips(fixed)[0]) && onEdge(await get(KB.id), tips(fixed)[1]) && !(await js(`window.__konaiDebug.state.dirty`)) && !(await js(`window.__konaiDebug.history.canUndo()`)), JSON.stringify(fixed && tips(fixed)));

  // ---- sticky notes ----
  await menuCmd('new'); await key('Escape');
  {
    const vn = await view();
    const ns = ([x, y]) => [(x + vn.scrollX) * vn.zoom, (y + vn.scrollY) * vn.zoom];
    const S = () => js(`JSON.parse(JSON.stringify({ note: window.__konaiDebug.state.currentNoteStyle, shape: window.__konaiDebug.state.currentStyle, tool: window.__konaiDebug.state.tool }))`);
    const typeInto = (text) => js(`(() => { const t = document.getElementById('text-editor'); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input')); })()`);
    const editorOpen = () => js(`!document.getElementById('text-editor').hidden`);
    // The text box's own wrapping: its content height in lines, measured with the height let go.
    const editorLines = () => js(`(() => { const t = document.getElementById('text-editor'); const h = t.style.height; t.style.height = '0px'; const sh = t.scrollHeight; t.style.height = h; return sh / (parseFloat(getComputedStyle(t).fontSize) * 1.25); })()`);
    const noteLinesOf = (n) => Math.round((Math.max(n.height, 0) - 24 - 15) / (n.fontSize * 1.25));
    const dbl = (p) => js(`document.getElementById('canvas').dispatchEvent(new MouseEvent('dblclick', { clientX: ${p[0]}, clientY: ${p[1]}, bubbles: true }))`);
    const setField = (id, field, v) => js(`(() => { const s = window.__konaiDebug.state; s.elements = s.elements.map((e) => e.id === ${JSON.stringify(id)} ? { ...e, ${field}: ${JSON.stringify(v)} } : e); })()`);
    const ncentre = (e) => [e.x + e.width / 2, e.y + e.height / 2];
    const nbound = (e, end) => e?.[end === 'start' ? 'startBinding' : 'endBinding']?.elementId ?? null;
    const ntips = (e) => [[e.x + e.points[0][0], e.y + e.points[0][1]], [e.x + e.points.at(-1)[0], e.y + e.points.at(-1)[1]]];
    const nOnEdge = (sh, [px, py]) => { const c = ncentre(sh); const g = Math.max(Math.abs(px - c[0]) / (sh.width / 2), Math.abs(py - c[1]) / (sh.height / 2)); return g > 1 && g < 1.25; };
    const style0 = await S();

    await key('n');
    check('N picks the note tool; its button sits between text and blur', (await S()).tool === 'note' && await js(`(() => { const t = [...document.querySelectorAll('#toolbar [data-tool]')].map((b) => b.dataset.tool); return t.indexOf('note') === t.indexOf('text') + 1 && t.indexOf('blur') === t.indexOf('note') + 1 && document.querySelector('[data-tool=note]').getAttribute('aria-pressed') === 'true'; })()`));
    await clickAt(...ns([300, 150])); await sleep(200);
    const N1 = (await els()).at(-1);
    check('a click places a 200x200 note in the next note colour and opens its text box', N1?.type === 'note' && N1.width === 200 && N1.height === 200 && N1.minHeight === 200 && near(N1.x, 300, 1) && near(N1.y, 150, 1) && N1.backgroundColor === style0.note.backgroundColor && await editorOpen(), JSON.stringify(N1 && [N1.type, N1.x, N1.y, N1.width, N1.height]));
    check('the note is dated now', Math.abs(N1.createdAt - Date.now()) < 120000, String(N1.createdAt));
    const eb = await js(`(() => { const t = document.getElementById('text-editor'); return { left: parseFloat(t.style.left), top: parseFloat(t.style.top), width: parseFloat(t.style.width), ws: getComputedStyle(t).whiteSpace }; })()`);
    const inner = ns([N1.x + 12, N1.y + 12]);
    check('the note text box sits inside the padding and is as wide as the text inside', near(eb.left, inner[0], 0.5) && near(eb.top, inner[1], 0.5) && near(eb.width, N1.width - 24, 0.01) && eb.ws === 'pre-wrap', JSON.stringify(eb));
    const LONG = 'ふせんに長い文を書くと幅で折り返して下に伸びます English words wrap whole and averyveryverylongwordwithoutspaces is split';
    await typeInto(LONG); await sleep(150);
    const live = await get(N1.id);
    check('typing a long text grows the note while typing', live.height > 200 && live.text === LONG && near(live.minHeight, 200, 1e-9), String(live.height));
    const lines = await editorLines();
    check('the text box wraps into as many lines as the note draws', Math.round(lines) === noteLinesOf(live) && noteLinesOf(live) > 3, `${lines} vs ${noteLinesOf(live)}`);
    // A sentence whose 。 falls just past the line end in the real font: the text box pulls the
    // character before down with it (no 。 at a line start), and the note must wrap the same way.
    const PUNCT = await js(`(async () => {
      const t = document.getElementById('text-editor'), font = getComputedStyle(t).font, w = parseFloat(t.style.width);
      const S = 'あさからそらがあおくてかぜもここちよいひですね'.repeat(4);
      await document.fonts.load(font, S + '。');
      const c = document.createElement('canvas').getContext('2d'); c.font = font;
      const m = (s) => c.measureText(s).width;
      for (let n = S.length - 1; n > 0; n--) {
        const a = S.slice(0, n);
        if (m(a) > w || m(a + '。') <= w) continue;
        let b = '';
        for (const ch of S.slice(n)) { if (m('。' + b + ch) > w) break; b += ch; }
        if (m(a.at(-1) + '。' + b) > w) return a + '。' + b;
      }
      return null;
    })()`);
    await typeInto(PUNCT ?? ''); await sleep(150);
    const pfit = await js(`(() => { const t = document.getElementById('text-editor'); const line = parseFloat(getComputedStyle(t).fontSize) * 1.25; return { sh: t.scrollHeight, ch: t.clientHeight, line, drawn: parseFloat(t.style.height) / line }; })()`);
    const plines = await editorLines();
    // (The glyphs may stick out of the last line box by a pixel or two; a hidden line is a whole line.)
    check('a 。 at the line end: the text box hides no line', !!PUNCT && pfit.sh < pfit.ch + pfit.line / 2, JSON.stringify(pfit));
    check('a 。 at the line end: the note wraps into as many lines as the text box', !!PUNCT && Math.round(plines) === Math.round(pfit.drawn), `${plines} vs ${pfit.drawn} (${PUNCT})`);
    await typeInto(LONG); await sleep(150);
    await key('Escape'); await sleep(200);
    let n1 = await get(N1.id);
    check('finishing keeps the text, the grown height and selects the note', n1.text === LONG && near(n1.height, live.height, 0.5) && JSON.stringify(await selIds()) === JSON.stringify([N1.id]) && (await S()).tool === 'selection' && !(await editorOpen()));
    await key('z', ['control']); await sleep(150);
    check('placing and typing a note is one undo step', !(await get(N1.id)));
    await key('z', ['control', 'shift']); await sleep(150);
    check('redo brings the note back with its text', (await get(N1.id))?.text === LONG);
    // Double-click to rewrite: a short text shrinks back to the placed height, undo grows it again.
    await dbl(ns(ncentre(n1))); await sleep(200);
    check('double-clicking a note edits its text', await editorOpen() && await js(`document.getElementById('text-editor').value`) === LONG);
    await typeInto('みじかい'); await key('Escape'); await sleep(200);
    n1 = await get(N1.id);
    check('a shorter text shrinks the note back to its placed height', n1.text === 'みじかい' && n1.height === 200, String(n1.height));
    await key('z', ['control']); await sleep(150);
    n1 = await get(N1.id);
    check('undo brings the long text and its height back', n1.text === LONG && near(n1.height, live.height, 0.5), String(n1.height));
    // Emptied, the note stays.
    await dbl(ns(ncentre(n1))); await sleep(200);
    await typeInto(''); await key('Escape'); await sleep(200);
    check('a note with no text stays', (await get(N1.id))?.text === '' && (await get(N1.id)).height === 200);
    await key('z', ['control']); await sleep(150);

    // The panel: note sections, the paper colours, and next styles kept apart from the shapes'.
    await sel(N1.id); await sleep(60);
    check('a selected note shows text colour, paper, font, roughness, corners, text size and opacity', await js(`(() => { const p = document.getElementById('style-panel'); const shown = [...p.querySelectorAll('section')].filter((s) => !s.hidden).map((s) => s.dataset.section).join(); return shown === 'strokeColor,fontFamily,labelSize,backgroundColor,roughness,rounded,opacity' && !p.querySelector('[data-palette=note]').hidden && p.querySelector('[data-palette=shape]').hidden && p.querySelector('[data-section=strokeColor] h3').textContent === '文字の色'; })()`));
    await click('[data-palette="note"] [data-value="#fcc2d7"]'); await sleep(60);
    let st = await S();
    check('a paper colour colours the note and the next note, not the next shape', (await get(N1.id)).backgroundColor === '#fcc2d7' && st.note.backgroundColor === '#fcc2d7' && st.shape.backgroundColor === style0.shape.backgroundColor, JSON.stringify(st));
    await click('[data-prop="strokeColor"] [data-value="#e03131"]'); await click('[data-prop="roughness"] [data-value="2"]'); await click('[data-prop="rounded"] [data-value="false"]');
    n1 = await get(N1.id); st = await S();
    check('text colour, roughness and corners apply to the note and its next style only', n1.strokeColor === '#e03131' && n1.roughness === 2 && n1.rounded === false && st.note.strokeColor === '#e03131' && st.shape.strokeColor === style0.shape.strokeColor && st.shape.roughness === style0.shape.roughness);
    await key('Escape');
    await key('n'); await clickAt(...ns([600, 150])); await sleep(200); await key('Escape'); await sleep(100);
    const N2 = (await els()).at(-1);
    check('the next note takes the last note style', N2.type === 'note' && N2.backgroundColor === '#fcc2d7' && N2.strokeColor === '#e03131' && N2.roughness === 2);
    await key('r'); await drag([ns([900, 150]), ns([950, 200]), ns([1000, 250])]);
    const R = (await els()).at(-1);
    check('the next shape does not take the note style', R.type === 'rectangle' && R.backgroundColor === style0.shape.backgroundColor && R.strokeColor === style0.shape.strokeColor, JSON.stringify([R.backgroundColor, R.strokeColor]));
    await sel(N2.id, R.id); await sleep(60);
    check('a note with a shape shows the shape colours', await js(`!document.querySelector('[data-palette=shape]').hidden && document.querySelector('[data-palette=note]').hidden`));
    await click('[data-palette="shape"] [data-value="#a5d8ff"]'); await sleep(60);
    st = await S();
    check('a mixed selection colours both and leaves the next note colour', (await get(N2.id)).backgroundColor === '#a5d8ff' && (await get(R.id)).backgroundColor === '#a5d8ff' && st.note.backgroundColor === '#fcc2d7', JSON.stringify(st.note));
    await sel(R.id); await sleep(60);
    await click('[data-palette="shape"] [data-value="transparent"]'); await sleep(60);
    st = await S();
    check('no background for a shape leaves the next note coloured', st.shape.backgroundColor === 'transparent' && st.note.backgroundColor === '#fcc2d7');
    await key('Escape');

    // Resizing: the height dragged to is the new minHeight, the text wraps again.
    await sel(N1.id); await sleep(60);
    n1 = await get(N1.id);
    const tall0 = n1.height;
    let fr = await frame();
    await drag([fr.handles.e, [fr.handles.e[0] - 30, fr.handles.e[1]], [fr.handles.e[0] - 60, fr.handles.e[1]]]);
    let n2 = await get(N1.id);
    check('a narrower note wraps into more lines and grows', near(n2.width, n1.width - 60, 1) && n2.height > tall0 && near(n2.minHeight, n1.minHeight, 1e-9), `${n1.width}x${tall0} → ${n2.width}x${n2.height}`);
    fr = await frame();
    await drag([fr.handles.s, [fr.handles.s[0], fr.handles.s[1] + 60], [fr.handles.s[0], fr.handles.s[1] + 120]]);
    const n3 = await get(N1.id);
    check('dragging the bottom down sets a taller placed height', near(n3.height, n2.height + 120, 1) && near(n3.minHeight, n3.height, 1e-9) && near(n3.y, n2.y, 1e-9), `${n2.height} → ${n3.height} min ${n3.minHeight}`);
    fr = await frame();
    const up = n3.height - 30;
    await drag([fr.handles.s, [fr.handles.s[0], fr.handles.s[1] - up / 2], [fr.handles.s[0], fr.handles.s[1] - up]]);
    const n4 = await get(N1.id);
    check('a note cannot be made shorter than its text', near(n4.height, n2.height, 1) && n4.minHeight < n2.height && near(n4.y, n2.y, 1e-9), `${n4.height} want ${n2.height}`);
    await key('z', ['control']); await sleep(150);
    check('undo restores the size and placed height', near((await get(N1.id)).height, n3.height, 1e-9) && near((await get(N1.id)).minHeight, n3.minHeight, 1e-9));
    // A new font: the text is measured again.
    await click('#font-button'); await sleep(200); await click('#font-menu [data-item="zen-kurenaido"]'); await sleep(600);
    const nf = await get(N1.id);
    await js(`document.fonts.dispatchEvent(new Event('loadingdone'))`); await sleep(100);
    check('a font change re-measures the note and the record matches', nf.fontFamily === 'zen-kurenaido' && near((await get(N1.id)).height, nf.height, 1e-9) && near(await js(`window.__konaiDebug.history.current().find((e) => e.id === ${JSON.stringify(N1.id)}).height`), nf.height, 1e-9) && (await S()).note.fontFamily === 'zen-kurenaido');
    await key('z', ['control']); await sleep(300);
    check('undo puts the font back', (await get(N1.id)).fontFamily !== 'zen-kurenaido' && near((await get(N1.id)).height, n3.height, 1e-9));
    await key('Escape');

    // Arrows between notes follow a note as it grows.
    await menuCmd('new'); await key('Escape');
    await key('n'); await clickAt(...ns([300, 200])); await sleep(200); await key('Escape');
    await key('n'); await clickAt(...ns([800, 200])); await sleep(200); await key('Escape');
    const [NA, NB] = await els();
    await key('a'); await drag([ns([496, 300]), ns([650, 300]), ns([803, 300])]);
    const NK = (await els()).at(-1);
    check('an arrow connects two notes', NK.type === 'arrow' && nbound(NK, 'start') === NA.id && nbound(NK, 'end') === NB.id, JSON.stringify([nbound(NK, 'start'), nbound(NK, 'end')]));
    await key('Escape');
    await dbl(ns(ncentre(NB))); await sleep(200);
    await typeInto('のびる\n'.repeat(12)); await sleep(150);
    const nbLive = await get(NB.id), nkLive = await get(NK.id);
    check('the arrow follows the note while it grows', nbLive.height > 300 && nOnEdge(nbLive, ntips(nkLive)[1]), `${nbLive.height} ${JSON.stringify(ntips(nkLive)[1])}`);
    await key('Escape'); await sleep(200);
    check('and stays on it once the text is in', nOnEdge(await get(NB.id), ntips(await get(NK.id))[1]) && nbound(await get(NK.id), 'end') === NB.id);
    if (process.env.KONAI_NOTE_SHOT) fs.writeFileSync(process.env.KONAI_NOTE_SHOT, (await wc.capturePage()).toPNG());

    // Copies are new notes: today's date.
    const OLD = new Date(2020, 0, 2).getTime();
    await setField(NA.id, 'createdAt', OLD);
    await sel(NA.id); await key('d', ['control']); await sleep(150);
    const dup = (await els()).at(-1);
    check('a duplicated note is dated now', dup.type === 'note' && dup.id !== NA.id && Math.abs(dup.createdAt - Date.now()) < 120000 && (await get(NA.id)).createdAt === OLD, String(dup.createdAt));
    await key('z', ['control']); await sleep(150);
    await setField(NA.id, 'createdAt', OLD);
    await sel(NA.id); await key('c', ['control']); mouse('mouseMove', 640, 650); await pointerAt(640, 650); await sleep(50);
    await key('v', ['control']); await sleep(400);
    const pst = (await els()).at(-1);
    check('a pasted note is dated now', pst.type === 'note' && pst.id !== NA.id && Math.abs(pst.createdAt - Date.now()) < 120000, String(pst.createdAt));
    await key('z', ['control']); await sleep(150);
    await setField(NA.id, 'createdAt', OLD);

    // A note turned and zoomed is edited turned and zoomed, on its inner box.
    await setField(NA.id, 'angle', Math.PI / 6);
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { ...s.view, zoom: 1.5 }; })()`); await sleep(100);
    const vz = await view();
    const nA = await get(NA.id);
    const zc = [(nA.x + nA.width / 2 + vz.scrollX) * vz.zoom, (nA.y + nA.height / 2 + vz.scrollY) * vz.zoom];
    await dbl(zc); await sleep(200);
    const tgap = await js(`(() => {
      const t = document.getElementById('text-editor'), s = window.__konaiDebug.state;
      const el = s.elements.find((e) => e.id === ${JSON.stringify(NA.id)});
      const m = new DOMMatrix(getComputedStyle(t).transform);
      const got = [parseFloat(t.style.left) + m.e, parseFloat(t.style.top) + m.f];
      const c = [el.x + el.width / 2, el.y + el.height / 2], a = el.angle, d = [el.x + 12 - c[0], el.y + 12 - c[1]];
      const p = [c[0] + d[0] * Math.cos(a) - d[1] * Math.sin(a), c[1] + d[0] * Math.sin(a) + d[1] * Math.cos(a)];
      const v = s.view, want = [(p[0] + v.scrollX) * v.zoom, (p[1] + v.scrollY) * v.zoom];
      return { gap: Math.hypot(got[0] - want[0], got[1] - want[1]), scale: Math.hypot(m.a, m.b), turn: Math.atan2(m.b, m.a), width: parseFloat(t.style.width), want: el.width - 24 };
    })()`);
    check('a turned note at 150% is edited on its turned inner box', tgap.gap <= 2 && near(tgap.scale, 1.5, 1e-4) && near(tgap.turn, Math.PI / 6, 1e-4) && near(tgap.width, tgap.want, 0.01), JSON.stringify(tgap));
    await typeInto('かたむいた ふせん'); await key('Escape'); await sleep(200);
    check('editing a turned note keeps its angle', near((await get(NA.id)).angle, Math.PI / 6, 1e-9) && (await get(NA.id)).text === 'かたむいた ふせん');
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { ...s.view, zoom: 1 }; })()`);

    // Saving and opening keeps the notes as they are, date included.
    const before = (await els()).filter((e) => e.type === 'note');
    const notePath = path.join(profile, 'notes.konai');
    stub.nextSave = { canceled: false, filePath: notePath };
    await menuCmd('saveAs');
    await menuCmd('new');
    stub.nextOpen = { canceled: false, filePaths: [notePath] };
    await menuCmd('open');
    const after = (await els()).filter((e) => e.type === 'note');
    const keyOf = (e) => JSON.stringify([e.id, e.text, e.createdAt, e.minHeight, Math.round(e.height), e.width, e.backgroundColor, e.fontFamily]);
    check('notes save and open with their text, size and date', after.length === 2 && after.map(keyOf).join() === before.map(keyOf).join() && after[0].createdAt === OLD, after.map(keyOf).join(' '));

    // PNG export shows the paper.
    await menuCmd('new'); await key('Escape');
    // At 50%, a tap that moves 2 screen pixels is still a click: a full-size note.
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { ...s.view, zoom: 0.5 }; })()`); await sleep(100);
    await key('n'); await drag([[400, 300], [401, 301], [402, 300]]); await sleep(200);
    const tap = (await els()).at(-1);
    check('a slightly moving tap at 50% places a 200x200 note', tap?.type === 'note' && tap.width === 200 && tap.minHeight === 200, JSON.stringify(tap && [tap.width, tap.height]));
    await key('Escape'); await sleep(150); await key('z', ['control']); await sleep(150);
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { ...s.view, zoom: 1 }; })()`); await sleep(100);
    check('undo takes the tapped note away', !(await els()).some((e) => e.type === 'note'));
    await key('n'); await clickAt(...ns([400, 300])); await sleep(200); await key('Escape');
    const nPng = path.join(profile, 'note.png');
    stub.nextSave = { canceled: false, filePath: nPng };
    await menuCmd('exportPng');
    const nimg = fs.existsSync(nPng) ? nativeImage.createFromPath(nPng) : null;
    const npx = (() => {
      if (!nimg || nimg.isEmpty()) return null;
      const { width, height } = nimg.getSize();
      const i = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4;
      const b = nimg.toBitmap();
      return [b[i + 2], b[i + 1], b[i]];
    })();
    const want = (await els()).at(-1).backgroundColor;
    const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    check('PNG export shows the note paper', !!npx && hex(want).every((v, i) => Math.abs(v - npx[i]) <= 2), `${JSON.stringify(npx)} want ${want}`);
  }

  }

  // ---- blur ----
  if (part(1)) {
    stub.msgResponse = 1;
    await menuCmd('new'); await key('Escape');
    const BS = () => js(`JSON.stringify(window.__konaiDebug.state.currentBlurStyle)`);
    const getB = async (id) => (await els()).find((e) => e.id === id);
    const setEl = (id, patch) => js(`(() => { const s = window.__konaiDebug.state; s.elements = s.elements.map((e) => e.id === ${JSON.stringify(id)} ? { ...e, ...${JSON.stringify(patch)} } : e); })()`);
    const bmp = (img) => (img && !img.isEmpty() ? { w: img.getSize().width, h: img.getSize().height, b: img.toBitmap() } : null);
    const at = (m, x, y) => { const i = (y * m.w + x) * 4; return [m.b[i + 2], m.b[i + 1], m.b[i]]; };
    const dist = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
    /** The share of the pixels where `inside(x, y)` holds that differ between a and b by more than 8. */
    const changedWhere = (a, b, inside) => {
      let n = 0, k = 0;
      for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
        if (!inside(x, y)) continue;
        n++;
        const i = (y * a.w + x) * 4;
        if (Math.abs(a.b[i] - b.b[i]) > 8 || Math.abs(a.b[i + 1] - b.b[i + 1]) > 8 || Math.abs(a.b[i + 2] - b.b[i + 2]) > 8) k++;
      }
      return n ? k / n : -1;
    };
    const exportTo = async (name) => {
      const p = path.join(profile, name);
      stub.nextSave = { canceled: false, filePath: p };
      await menuCmd('exportPng');
      return fs.existsSync(p) ? bmp(nativeImage.createFromPath(p)) : null;
    };
    const readClip = async () => {
      const item = (await clipboard.read()).find((it) => it.types.includes('image/png'));
      return item ? bmp(nativeImage.createFromBuffer(Buffer.from(await (await item.getType('image/png')).arrayBuffer()))) : null;
    };
    // A screenshot with something to hide: 4px squares of many colours and red text, 240x120 at (500, 300).
    const secret = `await new Promise((ok) => { const c = document.createElement('canvas'); c.width = 240; c.height = 120; const g = c.getContext('2d'); for (let y = 0; y < 120; y += 4) for (let x = 0; x < 240; x += 4) { g.fillStyle = 'hsl(' + ((x * 37 + y * 91) % 360) + ', 70%, 50%)'; g.fillRect(x, y, 4, 4); } g.fillStyle = '#e03131'; g.font = 'bold 28px sans-serif'; g.fillText('PASS 1234', 20, 48); c.toBlob((b) => ok(new File([b], 'secret.png', { type: 'image/png' }))); })`;
    mouse('mouseMove', 620, 360); await pointerAt(620, 360); await sleep(50);
    await pasteIn(secret);
    const pic = (await els()).at(-1);
    await setEl(pic.id, { x: 500, y: 300 });
    await key('Escape');
    // The whole export is the picture's box: scene (x, y) is export pixel ((x - 490) * 2, (y - 290) * 2).
    const E = (v, o) => Math.round((v - o + 10) * 2);
    const ref = await exportTo('blur-ref.png');
    check('the reference export is the picture', !!ref && ref.w === 520 && ref.h === 280, JSON.stringify(ref && [ref.w, ref.h]));

    await key('b');
    check('B picks the blur tool; its button sits between the note and the eraser', await js(`(() => { const b = document.querySelector('#toolbar [data-tool=blur]'); return window.__konaiDebug.state.tool === 'blur' && b.getAttribute('aria-pressed') === 'true' && b.previousElementSibling.dataset.tool === 'note' && b.nextElementSibling.dataset.tool === 'eraser' && !!b.querySelector('svg'); })()`));
    check('the blur panel shows the way and the strength, no opacity', await js(`(() => { const p = document.getElementById('style-panel'); return !p.hidden && [...p.querySelectorAll('section')].filter((s) => !s.hidden).map((s) => s.dataset.section).join() === 'mode,strength'; })()`));
    await click('[data-prop="mode"] [data-value="blur"]'); await click('[data-prop="strength"] [data-value="medium"]'); await sleep(200);
    check('なめらか and 中 with the blur tool become the next blur, and are saved', await BS() === '{"mode":"blur","strength":"medium"}' && (await prefsFile()).currentBlurStyle?.mode === 'blur' && (await prefsFile()).currentBlurStyle?.strength === 'medium', await BS());
    check('the buttons show the next blur', await js(`document.querySelector('[data-prop="mode"] [data-value="blur"]').getAttribute('aria-pressed') === 'true' && document.querySelector('[data-prop="strength"] [data-value="medium"]').getAttribute('aria-pressed') === 'true'`));
    await drag([[560, 330], [561, 331]]);
    check('a click with the blur tool makes nothing', (await els()).length === 1);
    await drag([[560, 330], [620, 360], [680, 390]]);
    const bl = (await els()).at(-1);
    check('a drag places a smooth medium blur and hands back to the selection', bl.type === 'blur' && bl.x === 560 && bl.y === 330 && bl.width === 120 && bl.height === 60 && bl.mode === 'blur' && bl.strength === 'medium' && bl.opacity === 100 && await js(`window.__konaiDebug.state.tool`) === 'selection' && JSON.stringify(await selIds()) === JSON.stringify([bl.id]), JSON.stringify(bl));
    await key('Escape');
    // Export pixel boxes: inside the blur (3 scene units in from its edge), and outside it (2 out).
    const inBlur = (x, y) => x >= E(563, 500) && x < E(677, 500) && y >= E(333, 300) && y < E(387, 300);
    const outBlur = (x, y) => x < E(558, 500) || x >= E(682, 500) || y < E(328, 300) || y >= E(392, 300);
    const smooth = await exportTo('blur-smooth.png');
    check('PNG export blurs the picture inside the blur', !!smooth && changedWhere(ref, smooth, inBlur) > 0.5, String(smooth && changedWhere(ref, smooth, inBlur)));
    check('and leaves it as it was outside', !!smooth && changedWhere(ref, smooth, outBlur) === 0, String(smooth && changedWhere(ref, smooth, outBlur)));
    check('the export shows no blur outline', !!smooth && (() => { for (let y = 0; y < smooth.h; y++) for (let x = 0; x < smooth.w; x++) if (dist(at(smooth, x, y), [0x0f, 0x76, 0x6e]) <= 30) return false; return true; })());

    // Mosaic, picked on the selected blur: one undo step, and the next blur too.
    await sel(bl.id); await sleep(60);
    await click('[data-prop="mode"] [data-value="mosaic"]'); await sleep(100);
    check('モザイク on a selected blur changes it and the next blur', (await getB(bl.id)).mode === 'mosaic' && await BS() === '{"mode":"mosaic","strength":"medium"}');
    await key('z', ['control']); await sleep(100);
    check('one undo puts the way back', (await getB(bl.id)).mode === 'blur');
    await key('z', ['control', 'shift']); await sleep(100);
    await key('Escape');
    const mosaic = await exportTo('blur-mosaic.png');
    /** The median length of the runs of one colour along rows (or columns) inside the box, first and last run of each line left out. */
    const medianRun = (m, [x0, y0, x1, y1], vertical) => {
      const runs = [];
      const lines = vertical ? [x0, x1] : [y0, y1], along = vertical ? [y0, y1] : [x0, x1];
      for (let l = lines[0]; l < lines[1]; l += 5) {
        const line = [];
        let len = 1;
        for (let p = along[0] + 1; p < along[1]; p++) {
          const [a, b] = vertical ? [at(m, l, p - 1), at(m, l, p)] : [at(m, p - 1, l), at(m, p, l)];
          if (dist(a, b) <= 2) len++; else { line.push(len); len = 1; }
        }
        runs.push(...line.slice(1));
      }
      runs.sort((a, b) => a - b);
      return runs.length ? runs[Math.floor(runs.length / 2)] : 0;
    };
    const mBox = [E(563, 500), E(333, 300), E(677, 500), E(387, 300)];
    const mRuns = mosaic ? [medianRun(mosaic, mBox, false), medianRun(mosaic, mBox, true)] : [];
    check('a mosaic is one colour per 12-unit cell (24 export pixels)', !!mosaic && mRuns.every((r) => Math.abs(r - 24) <= 1) && changedWhere(ref, mosaic, outBlur) === 0, JSON.stringify(mRuns));

    // An arrow drawn after the blur lies on top of it and stays sharp.
    await key('a'); await click('[data-prop="strokeColor"] [data-value="#1e1e1e"]');
    await js(`(() => { const o = document.getElementById('opacity'); o.value = '100'; o.dispatchEvent(new Event('change')); })()`);
    await drag([[530, 360], [620, 360], [710, 360]], ['control']); await key('Escape');
    // The arrow's wobble is drawn from a seed taken at random, new each run. Under the mosaic (below) the arrow's
    // row of cells is the picture mixed with a third of ink, and how near to ink that comes depends on the wobble:
    // 44 to 77 over sixty seeds, against the 40 that counts as ink — a seed now and then came under it (the
    // failure on the CI's Linux). The seed is set to one with room (77 and 68), so every run draws the same arrow.
    await setEl((await els()).at(-1).id, { seed: 341517 });
    const arrow = (await els()).at(-1);
    const ink = [1, 3, 5].map((i) => parseInt(arrow.strokeColor.slice(i, i + 2), 16));
    const darkAt = (m, x) => { for (let y = E(354, 300); y <= E(366, 300); y++) if (dist(at(m, E(x, 500), y), ink) <= 40) return true; return false; };
    const over = await exportTo('blur-arrow.png');
    check('an arrow over the blur is not blurred', arrow.type === 'arrow' && !!over && over.w === 520 && darkAt(over, 600) && darkAt(over, 640) && !darkAt(ref, 600), JSON.stringify([arrow.strokeColor, arrow.opacity, over && over.w]));
    // Stacking order decides what is blurred.
    const noArrow = (x, y) => inBlur(x, y) && (y < E(350, 300) || y >= E(370, 300));
    await sel(bl.id); await key('Down', ['control', 'shift']); await key('Escape');
    const back = await exportTo('blur-back.png');
    check('sent to the back, the blur hides nothing', (await els())[0].id === bl.id && !!back && changedWhere(ref, back, noArrow) === 0, String(back && changedWhere(ref, back, noArrow)));
    await sel(bl.id); await key('Up', ['control', 'shift']); await key('Escape');
    const front = await exportTo('blur-front.png');
    // What each part found is said when it fails (it failed once on the CI's Linux, with nothing to tell which part).
    check('brought to the front, it blurs the arrow too', (await els()).at(-1).id === bl.id && !!front && !darkAt(front, 600) && !darkAt(front, 640) && changedWhere(ref, front, noArrow) > 0.5,
      JSON.stringify({ blurIsLast: (await els()).at(-1).id === bl.id, order: (await els()).map((e) => e.type).join(), picture: front && [front.w, front.h], darkAt600: !!front && darkAt(front, 600), darkAt640: !!front && darkAt(front, 640), changed: front && changedWhere(ref, front, noArrow), arrow: [arrow.strokeWidth, arrow.roughness, arrow.seed] }));

    // A turned blur hides the turned box, and nothing round it.
    await setEl(bl.id, { mode: 'blur', angle: Math.PI / 6 });
    const turned = await exportTo('blur-turned.png');
    const inTurned = (pad) => (x, y) => {
      const sx = x / 2 + 490, sy = y / 2 + 290, dx = sx - 620, dy = sy - 360, c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6);
      const u = dx * c + dy * s, v = -dx * s + dy * c;
      return Math.abs(u) <= 60 + pad && Math.abs(v) <= 30 + pad;
    };
    // The arrow (with its head) is not in the reference.
    const awayFromArrow = (x, y) => y < E(345, 300) || y >= E(375, 300);
    check('a turned blur blurs inside its turned box', !!turned && changedWhere(ref, turned, (x, y) => inTurned(-4)(x, y) && awayFromArrow(x, y)) > 0.5);
    check('and nothing outside it', !!turned && changedWhere(ref, turned, (x, y) => !inTurned(2)(x, y) && awayFromArrow(x, y)) === 0, String(turned && changedWhere(ref, turned, (x, y) => !inTurned(2)(x, y) && awayFromArrow(x, y))));
    await setEl(bl.id, { angle: 0 });

    // The selection as PNG keeps every blur that lies over the selection: what is hidden on screen stays hidden.
    // `ref` (the picture before any blur) is the unblurred picture at the selection PNG's size.
    const copySel = async (...ids) => { clipboard.clear(); await sel(...ids); await rightClick(720, 410); await pick('copyPng'); await sleep(400); return readClip(); };
    const saveSel = async (name) => {
      const p = path.join(profile, name);
      stub.nextSave = { canceled: false, filePath: p };
      await rightClick(720, 410); await pick('savePng');
      await until('the selection\'s PNG to be written whole', () => wholePng(p));
      return fs.existsSync(p) ? bmp(nativeImage.createFromPath(p)) : null;
    };
    const hidden = (m) => !!m && m.w === 520 && m.h === 280 && changedWhere(ref, m, inBlur) > 0.5 && changedWhere(ref, m, outBlur) === 0;
    const selPic = await copySel(pic.id);
    check('copy as PNG of the picture alone keeps the blur over it', hidden(selPic), JSON.stringify(selPic && [selPic.w, selPic.h, changedWhere(ref, selPic, inBlur), changedWhere(ref, selPic, outBlur)]));
    const savedPic = await saveSel('sel-pic.png');
    check('save as PNG of the picture alone keeps the blur over it too', hidden(savedPic), JSON.stringify(savedPic && [savedPic.w, savedPic.h, changedWhere(ref, savedPic, inBlur), changedWhere(ref, savedPic, outBlur)]));
    const selBlur = await copySel(pic.id, bl.id);
    check('copy as PNG of the picture and the blur is blurred', hidden(selBlur), JSON.stringify(selBlur && [selBlur.w, selBlur.h]));
    // A blur sticking out of the picture does not make the PNG bigger, and still hides its part of the picture.
    await setEl(bl.id, { x: 680 });
    const selOut = await copySel(pic.id);
    const inOut = (x, y) => x >= E(683, 500) && x < E(737, 500) && y >= E(333, 300) && y < E(387, 300);
    check('a blur sticking out of the selected picture leaves the PNG its size and hides its part', !!selOut && selOut.w === 520 && selOut.h === 280 && changedWhere(ref, selOut, inOut) > 0.5 && changedWhere(ref, selOut, (x, y) => x < E(678, 500)) === 0, JSON.stringify(selOut && [selOut.w, selOut.h, changedWhere(ref, selOut, inOut)]));
    await setEl(bl.id, { x: 560 });
    // A blur under the picture hides nothing on screen, so it is not added: the picture stays sharp.
    await sel(bl.id); await key('Down', ['control', 'shift']); await key('Escape');
    const selUnder = await copySel(pic.id);
    check('a blur under the selected picture is not added', (await els())[0].id === bl.id && !!selUnder && selUnder.w === 520 && changedWhere(ref, selUnder, () => true) === 0, String(selUnder && changedWhere(ref, selUnder, () => true)));
    await sel(bl.id); await key('Up', ['control', 'shift']); await key('Escape');

    // A blur that cannot be made fails closed: its box is filled with flat grey, never left showing the original.
    const grey = (m) => { if (!m) return false; for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (inBlur(x, y) && dist(at(m, x, y), [128, 128, 128]) > 2) return false; return true; };
    const closed = (m) => !!m && m.w === 520 && m.h === 280 && grey(m) && changedWhere(ref, m, outBlur) === 0;
    // The canvas filter is not applied (as on a page that does not know it).
    await js(`(() => { const p = OffscreenCanvasRenderingContext2D.prototype; window.__filter = Object.getOwnPropertyDescriptor(p, 'filter'); Object.defineProperty(p, 'filter', { configurable: true, get() { return 'none'; }, set() {} }); })()`);
    const noFilter = await copySel(pic.id);
    await js(`void Object.defineProperty(OffscreenCanvasRenderingContext2D.prototype, 'filter', window.__filter)`);
    check('a smooth blur whose filter does not apply hides its box with grey', closed(noFilter), JSON.stringify(noFilter && [noFilter.w, grey(noFilter), changedWhere(ref, noFilter, outBlur)]));
    // No scratch canvas can be made, for a smooth blur and for a mosaic.
    await js(`(() => { window.__getContext = OffscreenCanvas.prototype.getContext; OffscreenCanvas.prototype.getContext = () => null; window.__konaiDebug.forgetBlurScratch(); })()`);
    const noCtx = await copySel(pic.id);
    await setEl(bl.id, { mode: 'mosaic' });
    const noCtxMosaic = await copySel(pic.id);
    await js(`(() => { OffscreenCanvas.prototype.getContext = window.__getContext; window.__konaiDebug.forgetBlurScratch(); })()`);
    await setEl(bl.id, { mode: 'blur' });
    check('without a scratch canvas a blur and a mosaic hide their box with grey', closed(noCtx) && closed(noCtxMosaic), JSON.stringify([noCtx && grey(noCtx), noCtxMosaic && grey(noCtxMosaic)]));
    const again = await copySel(pic.id);
    check('once the canvas works again the blur is a blur again', hidden(again) && !grey(again));
    await key('Escape');

    // On screen: the same blur as in the export, and the same look at any zoom.
    await setEl(bl.id, { mode: 'mosaic' });
    await key('Escape');
    /** Canvas pixels of a box in CSS pixels, as [w, h, rgba...] read in the page. */
    const screenBox = async ([x0, y0, x1, y1]) => {
      await sleep(150);
      const r = await js(`(() => { const c = document.getElementById('canvas'), d = window.devicePixelRatio || 1; const X = Math.round(${x0} * d), Y = Math.round(${y0} * d), W = Math.round((${x1} - ${x0}) * d), H = Math.round((${y1} - ${y0}) * d); const copy = document.createElement('canvas'); copy.width = W; copy.height = H; const g = copy.getContext('2d', { willReadFrequently: true }); g.drawImage(c, X, Y, W, H, 0, 0, W, H); return { d, w: W, h: H, data: [...g.getImageData(0, 0, W, H).data] }; })()`);
      const b = Buffer.alloc(r.data.length);
      // To BGRA, like nativeImage.
      for (let i = 0; i < r.data.length; i += 4) { b[i] = r.data[i + 2]; b[i + 1] = r.data[i + 1]; b[i + 2] = r.data[i]; b[i + 3] = r.data[i + 3]; }
      return { d: r.d, w: r.w, h: r.h, b };
    };
    const runsAt = async (zoom, scrollX, scrollY) => {
      await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: ${zoom}, scrollX: ${scrollX}, scrollY: ${scrollY} }; })()`);
      await sel();
      // Inside the blur, one cell in from each side.
      const box = [(572 + scrollX) * zoom, (342 + scrollY) * zoom, (668 + scrollX) * zoom, (378 + scrollY) * zoom];
      const m = await screenBox(box);
      return { d: m.d, runs: [medianRun(m, [0, 0, m.w, m.h], false), medianRun(m, [0, 0, m.w, m.h], true)] };
    };
    const z1 = await runsAt(1, 0, 0), z2 = await runsAt(2, -450, -250);
    check('on screen a mosaic cell grows with the zoom (the same look)', [...z1.runs.map((r) => Math.abs(r - 12 * z1.d) <= 1), ...z2.runs.map((r) => Math.abs(r - 24 * z2.d) <= 1)].every(Boolean), JSON.stringify([z1, z2]));
    // A smooth blur at 200% on screen looks like the 2x export.
    await setEl(bl.id, { mode: 'blur' });
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 2, scrollX: -490, scrollY: -290 }; })()`);
    await sel();
    // Now the screen shows the export's pixels where the export has them (it starts 10 units before the picture).
    const onScreen = await screenBox([0, 0, 500, 280]);
    const smooth2 = await exportTo('blur-smooth2.png');
    const meanDiff = (() => {
      if (!smooth2 || onScreen.d !== 1) return -1;
      let sum = 0, n = 0;
      for (let y = 0; y < smooth2.h; y++) for (let x = 0; x < smooth2.w; x++) {
        if (!inBlur(x, y)) continue;
        const a = at(smooth2, x, y), b = at(onScreen, x, y);
        sum += Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]); n += 3;
      }
      return sum / n;
    })();
    check('a smooth blur on screen at 200% matches the export', meanDiff >= 0 && meanDiff < 4 && changedWhere(ref, smooth2, inBlur) > 0.5, String(meanDiff));
    // The dashed outline: shown with the blur tool or when selected, otherwise not.
    // Along the top edge, between the selection frame's corner and middle handles: pixels that are
    // not what the export has there, and pixels that differ from the picture without an outline.
    const top = (330 - 290) * 2;
    const edge = [E(572, 500), top - 3, E(610, 500), top + 4];
    const edgeBox = async () => screenBox(edge);
    const plain = await edgeBox();
    const plainVsExport = changedWhere(plain, { w: plain.w, b: (() => { const b = Buffer.alloc(plain.b.length); for (let y = 0; y < plain.h; y++) for (let x = 0; x < plain.w; x++) { const i = (y * plain.w + x) * 4, j = ((y + edge[1]) * smooth2.w + x + edge[0]) * 4; b[i] = smooth2.b[j]; b[i + 1] = smooth2.b[j + 1]; b[i + 2] = smooth2.b[j + 2]; } return b; })() }, () => true);
    await key('b'); const withTool = changedWhere(plain, await edgeBox(), () => true);
    await key('Escape'); await sel(bl.id); const selected = changedWhere(plain, await edgeBox(), () => true);
    await key('Escape');
    check('the blur outline shows only with the blur tool or when selected', plainVsExport === 0 && withTool > 0.1 && selected > 0.1, JSON.stringify([plainVsExport, withTool, selected]));
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
    // Off screen, a blur is skipped without trouble.
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: -5000, scrollY: -5000 }; })()`);
    await sel(); await sleep(150);
    // Half off the left edge and far bigger than the window: still drawn, within the window.
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 30, scrollX: -600, scrollY: -350 }; })()`);
    await sel(); await sleep(150);
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
    await sel(); await sleep(150);
    // Erasing the blur takes only the blur (the picture under it stays).
    await key('e'); await drag([[600, 350], [610, 355], [620, 360]]); await key('Escape');
    check('the eraser takes the blur and leaves the picture', !(await els()).some((e) => e.type === 'blur') && (await els()).some((e) => e.id === pic.id));
  }

  // ---- block arrows and the shapes button ----
  if (part(1)) {
    stub.msgResponse = 1;
    await menuCmd('new'); await key('Escape');
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
    await sel();
    const S = () => js(`(() => { const s = window.__konaiDebug.state; return { tool: s.tool, lastShape: s.lastShape }; })()`);
    const icon = () => js(`[...document.querySelectorAll('#shape-button svg[data-shape]')].filter((v) => getComputedStyle(v).display !== 'none').map((v) => v.dataset.shape).join()`);
    const pressed = () => js(`document.getElementById('shape-button').getAttribute('aria-pressed')`);
    const listOpen = () => js(`!document.getElementById('shape-menu').hidden`);
    const centre = (selector) => js(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    const visibleSections = () => js(`[...document.querySelectorAll('#style-panel section')].filter((s) => !s.hidden).map((s) => s.dataset.section).join()`);
    const yellow = () => js(`window.__konaiDebug.arrowHandlesOnScreen()`);
    const setEl = (id, patch) => js(`(() => { const s = window.__konaiDebug.state; s.elements = s.elements.map((e) => e.id === ${JSON.stringify(id)} ? { ...e, ...${JSON.stringify(patch)} } : e); })()`);
    /** Where the tip (front) and the middle of the tail are drawn. */
    const tipTail = (e) => {
      const c = [e.x + e.width / 2, e.y + e.height / 2], d = [Math.cos(e.angle) * e.width / 2, Math.sin(e.angle) * e.width / 2];
      return [[c[0] + d[0], c[1] + d[1]], [c[0] - d[0], c[1] - d[1]]];
    };
    const close = (a, b, eps = 1) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= eps;

    check('one shapes button stands where the rectangle, diamond and ellipse buttons were', await js(`(() => {
      const t = document.getElementById('toolbar'), b = document.getElementById('shape-button'), m = document.getElementById('shape-menu-button');
      const after = (a, z) => !!(a.compareDocumentPosition(z) & Node.DOCUMENT_POSITION_FOLLOWING);
      return !t.querySelector('[data-tool=rectangle], [data-tool=diamond], [data-tool=ellipse], [data-tool=blockArrow]') && !!b && !!m && t.contains(b)
        && after(t.querySelector('[data-tool=selection]'), b) && after(b, m) && after(m, t.querySelector('[data-tool=arrow]')) && !!b.querySelector('svg');
    })()`));
    // The keys pick each shape and the button shows it, pressed.
    const seen = [];
    for (const [k, want] of [['r', 'rectangle'], ['d', 'diamond'], ['o', 'ellipse'], ['2', 'rectangle'], ['3', 'diamond'], ['4', 'ellipse']]) {
      await key(k);
      const s = await S();
      seen.push([k, want, s.tool, s.lastShape, await icon(), await pressed()]);
    }
    check('R, D, O (and 2, 3, 4) pick the shapes and the shapes button shows each', seen.every(([, want, tool, last, ic, pr]) => tool === want && last === want && ic === want && pr === 'true'), JSON.stringify(seen));
    await key('a');
    check('another tool leaves the shapes button unpressed, still showing the last shape', await pressed() === 'false' && await icon() === 'ellipse');
    await clickAt(...await centre('#shape-button'));
    check('clicking the shapes button picks the shape it shows', (await S()).tool === 'ellipse' && await pressed() === 'true');
    await key('v');
    await clickAt(...await centre('#shape-menu-button'));
    const items = await js(`[...document.querySelectorAll('#shape-menu [data-item]')].map((b) => [b.dataset.item, !!b.querySelector('svg'), b.textContent])`);
    check('the ▾ opens the list of the eight shapes and 表, each with its picture', await listOpen() && items.map((i) => i[0]).join() === 'rectangle,diamond,circle,ellipse,triangle,blockArrow,freeshape,brace,table' && items.every((i) => i[1]) && items[2][2] === '正円' && items[4][2].includes('三角形') && items[5][2].includes('ブロック矢印') && items[6][2].includes('自由図形') && items[7][2].includes('括弧') && items[8][2].includes('表'), JSON.stringify(items));
    check('the list opens below the shapes button', await js(`(() => { const m = document.getElementById('shape-menu').getBoundingClientRect(), b = document.getElementById('shape-button').getBoundingClientRect(); return m.top >= b.bottom && m.left <= b.right; })()`));
    await click('#shape-menu [data-item=blockArrow]'); await sleep(300);
    check('picking the block arrow makes it the tool and the button\'s shape, and saves it', !(await listOpen()) && JSON.stringify(await S()) === '{"tool":"blockArrow","lastShape":"blockArrow"}' && await icon() === 'blockArrow' && (await prefsFile()).lastShape === 'blockArrow');
    await key('v');
    await rightClick(...await centre('#shape-button'));
    check('right-clicking the shapes button opens the list too', await listOpen() && (await S()).tool === 'selection');
    await key('Escape');
    check('Escape closes the list and picks nothing', !(await listOpen()) && (await S()).tool === 'selection');
    // The panel with the block arrow tool: a rectangle's rows without the corners, and the direction.
    await clickAt(...await centre('#shape-button'));
    const rows = (await visibleSections()).split(',').filter((r) => r !== 'fillStyle').join();
    check('the block arrow panel has a rectangle\'s rows without 角, with 向き', rows === 'strokeColor,backgroundColor,strokeWidth,strokeStyle,roughness,double,opacity' && await js(`[...document.querySelectorAll('[data-prop=double] button')].map((b) => b.textContent).join('|')`) === '片方向 ⇨|両方向 ⇔', rows);
    await click('[data-prop="double"] [data-value="false"]');
    await click('[data-prop="backgroundColor"][data-palette="shape"] [data-value="#a5d8ff"]');
    await click('[data-prop="fillStyle"] [data-value="solid"]');
    // Four drags: the tail is where the drag starts and the tip where it ends.
    const drags = {
      right: [[400, 200], [500, 230], [600, 260]],
      left: [[600, 320], [500, 350], [400, 380]],
      down: [[750, 150], [780, 250], [810, 350]],
      up: [[950, 350], [980, 250], [1010, 150]],
    };
    const made = {};
    for (const [name, pts] of Object.entries(drags)) {
      await clickAt(...await centre('#shape-button'));
      await drag(pts);
      made[name] = (await els()).at(-1);
    }
    const ends = Object.entries(drags).map(([name, pts]) => {
      const e = made[name], [tip, tail] = tipTail(e), [a, , b] = pts;
      const horizontal = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]);
      const wantTip = horizontal ? [b[0], (a[1] + b[1]) / 2] : [(a[0] + b[0]) / 2, b[1]];
      const wantTail = horizontal ? [a[0], (a[1] + b[1]) / 2] : [(a[0] + b[0]) / 2, a[1]];
      return [name, e.type === 'blockArrow' && close(tip, wantTip) && close(tail, wantTail) && e.width === 200 && e.height === 60];
    });
    check('dragging right, left, down and up gives arrows with the tail at the start and the tip at the end', ends.every(([, ok]) => ok), JSON.stringify(ends));
    check('a drawn block arrow hands back to the selection, selected', (await S()).tool === 'selection' && JSON.stringify(await selIds()) === JSON.stringify([made.up.id]));
    const R = made.right, D = made.down;
    check('a new block arrow has the default head and shaft, one head, and the panel\'s fill', R.headRatio === 0.35 && R.shaftRatio === 0.5 && R.double === false && R.backgroundColor === '#a5d8ff' && R.fillStyle === 'solid');
    // The yellow handles: the head's length and the shaft's width, one undo step each.
    await sel(R.id); await sleep(100);
    const h0 = await yellow();
    const f0 = await frame();
    const others = [...Object.values(f0.handles), f0.rotation];
    const clearOf = h0 && [h0.head, h0.shaft].every((p) => others.every((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) >= 14));
    check('a lone block arrow shows two yellow handles, clear of the frame\'s handles', !!h0 && clearOf, JSON.stringify(h0));
    await drag([h0.head, [h0.head[0] - 15, h0.head[1]], [h0.head[0] - 30, h0.head[1]]]);
    let r1 = await get(R.id);
    check('dragging the head handle lengthens the head', near(r1.headRatio, 0.5, 0.01) && r1.shaftRatio === 0.5 && r1.x === R.x && r1.width === R.width && JSON.stringify(await selIds()) === JSON.stringify([R.id]), String(r1.headRatio));
    await key('z', ['control']); await sleep(150);
    check('one undo puts the head back', (await get(R.id)).headRatio === 0.35);
    const h1 = await yellow();
    await drag([h1.shaft, [h1.shaft[0], h1.shaft[1] - 5], [h1.shaft[0], h1.shaft[1] - 9]]);
    r1 = await get(R.id);
    check('dragging the shaft handle widens the shaft', near(r1.shaftRatio, 0.8, 0.02) && r1.headRatio === 0.35 && r1.height === R.height, String(r1.shaftRatio));
    await key('z', ['control']); await sleep(150);
    check('one undo puts the shaft back', (await get(R.id)).shaftRatio === 0.5);
    // The frame's own handles still resize and the head keeps its share.
    await drag([f0.handles.e, [f0.handles.e[0] + 20, f0.handles.e[1]], [f0.handles.e[0] + 40, f0.handles.e[1]]]);
    r1 = await get(R.id);
    check('the frame\'s side handle still resizes a block arrow, keeping its shares', near(r1.width, 240, 0.5) && r1.headRatio === 0.35 && r1.shaftRatio === 0.5, `${r1.width} ${r1.headRatio}`);
    const h2 = await yellow();
    check('after a resize the yellow handles sit on the new shape', !!h2 && near(h2.head[0], 400 + 240 * 0.65, 1) && near(h2.head[1], 215, 1), JSON.stringify(h2));
    await key('z', ['control']); await sleep(150);
    // Turned and zoomed: the handles sit on the drawn shape and move along its own axes.
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1.5, scrollX: -300, scrollY: -50 }; })()`);
    await sel(D.id); await sleep(150);
    const hd = await yellow();
    // Pointing down: the head's inner corner is 130 along the arrow and 15 to its left (screen right).
    const scr = ([x, y]) => [(x - 300) * 1.5, (y - 50) * 1.5];
    const c = [D.x + D.width / 2, D.y + D.height / 2];
    const wantHead = scr([c[0] + 15, c[1] + 30]);
    check('on a turned arrow at 150% the head handle sits on its drawn corner', !!hd && close(hd.head, wantHead, 1.5), JSON.stringify([hd, wantHead]));
    await drag([hd.head, [hd.head[0], hd.head[1] - 15], [hd.head[0], hd.head[1] - 30]]);
    const d1 = await get(D.id);
    check('dragging it towards the tail lengthens the head by the scene distance', near(d1.headRatio, 0.45, 0.01) && d1.angle === D.angle, String(d1.headRatio));
    await key('z', ['control']); await sleep(150);
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
    // Two heads: from the panel, one undo step.
    await sel(R.id); await sleep(100);
    check('with a block arrow selected the panel shows 向き and no 角', (await visibleSections()).includes('double') && !(await visibleSections()).includes('rounded'));
    await click('[data-prop="double"] [data-value="true"]'); await sleep(100);
    check('両方向 gives the selected arrow a head at each end', (await get(R.id)).double === true && await js(`document.querySelector('[data-prop=double] [data-value=true]').getAttribute('aria-pressed')`) === 'true');
    await key('z', ['control']); await sleep(150);
    check('one undo makes it one-way again', (await get(R.id)).double === false);
    await key('z', ['control', 'shift']); await sleep(150);
    await key('Escape');
    // A connector: an arrow drawn onto the block arrow connects to its box and follows it.
    await key('a'); await drag([[500, 600], [500, 450], [500, 232]]);
    let K = (await els()).at(-1);
    const boxEdge = (e, p) => Math.abs(p[1] - (e.y + e.height)) <= 6 && p[0] >= e.x && p[0] <= e.x + e.width;
    const tipOf = (k) => [k.x + k.points.at(-1)[0], k.y + k.points.at(-1)[1]];
    check('an arrow drawn onto a block arrow connects to it at its box', K.type === 'arrow' && K.endBinding?.elementId === R.id && boxEdge(await get(R.id), tipOf(K)), JSON.stringify([K.endBinding, tipOf(K)]));
    await key('Escape');
    await drag([[500, 230], [500, 160], [500, 110]]);
    const R2 = await get(R.id);
    K = await get(K.id);
    check('moving the block arrow brings the connected arrow along', near(R2.y, 80, 0.5) && K.endBinding?.elementId === R.id && boxEdge(R2, tipOf(K)), JSON.stringify([R2.y, tipOf(K)]));
    // PNG export: the arrow is drawn filled, and the corners of its box beside the head stay background.
    await menuCmd('new'); await key('Escape');
    await clickAt(...await centre('#shape-button'));
    await drag([[300, 300], [400, 330], [500, 360]]);
    const P = (await els()).at(-1);
    await key('Escape');
    const pngPath = path.join(profile, 'block-arrow.png');
    stub.nextSave = { canceled: false, filePath: pngPath };
    await menuCmd('exportPng');
    const img = fs.existsSync(pngPath) ? nativeImage.createFromPath(pngPath) : null;
    const px = (x, y) => { const s = img.getSize(), b = img.toBitmap(), i = ((Math.round((y - P.y + 10) * 2)) * s.width + Math.round((x - P.x + 10) * 2)) * 4; return [b[i + 2], b[i + 1], b[i]]; };
    const like = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i]))) <= 24;
    const blue = [0xa5, 0xd8, 0xff];
    check('PNG export draws the block arrow', P.type === 'blockArrow' && !!img && like(px(P.x + 60, P.y + 30), blue) && like(px(P.x + 175, P.y + 30), blue) && like(px(P.x + 100, P.y + 6), [255, 255, 255]), img ? JSON.stringify([px(P.x + 60, P.y + 30), px(P.x + 100, P.y + 6)]) : 'no file');
    // The eraser takes it.
    await key('e'); await drag([[350, 320], [360, 330], [370, 340]]); await key('Escape');
    check('the eraser takes a block arrow', !(await els()).some((e) => e.id === P.id));
    void setEl;
  }

  // ---- asset library (main process IPC, called from the page) ----
  if (part(1)) {
    const libDir = path.join(profile, 'library-root');
    const outDir = path.join(profile, 'library-outside');
    for (const d of [libDir, outDir]) fs.rmSync(d, { recursive: true, force: true });
    const pngBytes = (w, h) => nativeImage.createFromBitmap(Buffer.alloc(w * h * 4, 0x80), { width: w, height: h }).toPNG();
    const svgText = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="red"/></svg>';
    const put = (rel, data) => { const f = path.join(libDir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); return f; };
    put('red.png', pngBytes(600, 300));
    put('small.png', pngBytes(100, 50));
    put('icon.svg', svgText);
    put('notes.txt', 'not an image');
    put('konai-library.json', JSON.stringify({ version: 1, generator: 'smoke', items: { 'red.png': { description: '赤い四角', tags: ['color', 'shape'], rating: 3 }, 'ghost.png': { description: 'no file' } } }));
    put('sub/blue.png', pngBytes(64, 64));
    put('sub/konai-library.json', JSON.stringify({ items: { 'blue.png': { tags: ['aws'] } } }));
    put('sub/deep/deep.svg', svgText);
    put('broken/b.png', pngBytes(10, 10));
    const brokenJson = '{ "items": { broken';
    put('broken/konai-library.json', brokenJson);
    put('linkmeta/x.png', pngBytes(10, 10));
    fs.mkdirSync(path.join(libDir, 'big'));
    fs.writeFileSync(path.join(libDir, 'big', 'huge.png'), '');
    fs.truncateSync(path.join(libDir, 'big', 'huge.png'), 21 * 1024 * 1024);
    // A small PNG whose IHDR claims 40000×40000: it must be refused from its header, never decoded.
    const zlib = require('node:zlib');
    const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td)); return Buffer.concat([len, td, crc]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(40000, 0); ihdr.writeUInt32BE(40000, 4); ihdr[8] = 8; ihdr[9] = 6;
    put('big/bomb.png', Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.alloc(1 << 20))), chunk('IEND', Buffer.alloc(0))]));
    // An SVG over 2 MB: no thumbnail, but it can still be placed.
    const largeSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20"><!-- ${'x'.repeat(3 * 1024 * 1024)} --><rect width="30" height="20" fill="blue"/></svg>`;
    put('big/large.svg', largeSvg);
    fs.mkdirSync(outDir);
    fs.writeFileSync(path.join(outDir, 'secret.png'), pngBytes(20, 20));
    const outsideMeta = JSON.stringify({ items: { 'x.png': { description: 'leak' } } });
    fs.writeFileSync(path.join(outDir, 'meta.json'), outsideMeta);
    fs.symlinkSync(outDir, path.join(libDir, 'link-out'));
    fs.symlinkSync(path.join(outDir, 'secret.png'), path.join(libDir, 'link-file.png'));
    fs.symlinkSync(path.join(outDir, 'meta.json'), path.join(libDir, 'linkmeta', 'konai-library.json'));

    // Run a window.konai call in the page; byte arrays come back as their length and a checksum.
    const lib = (call) => js(`(async () => { const k = window.konai; const r = await ${call}; return JSON.parse(JSON.stringify(r ?? null, (key, v) => v instanceof Uint8Array ? { len: v.length, sum: v.reduce((a, b) => (a + b) % 1000000007, 0) } : v)); })()`);
    const sum = (buf) => buf.reduce((a, b) => (a + b) % 1000000007, 0);
    const names = (list) => list.map((x) => x.name).join(',');

    check('library: no root yet, and listing says so', await lib('k.libraryRoot()') === null && (await lib(`k.libraryList('')`)).error === 'no-root');
    check('library: a cancelled folder dialog sets no root', await lib('k.libraryChooseRoot()') === null && !fs.existsSync(path.join(profile, 'library.json')));
    stub.nextOpen = { canceled: false, filePaths: [libDir] };
    const chosen = await lib('k.libraryChooseRoot()');
    stub.nextOpen = null;
    const libFile = () => JSON.parse(fs.readFileSync(path.join(profile, 'library.json'), 'utf8'));
    check('library: the folder dialog sets the root, saved by the main process', chosen === libDir && await lib('k.libraryRoot()') === libDir && libFile().root === libDir, JSON.stringify(chosen));

    const top = await lib(`k.libraryList('')`);
    check('library: the root lists its folders and images by name, without symlinks or other files',
      top.ok && top.path === '' && names(top.folders) === 'big,broken,linkmeta,sub' && names(top.images) === 'icon.svg,red.png,small.png' && top.metaError === null, JSON.stringify(top).slice(0, 300));
    const red = top.images?.find((i) => i.name === 'red.png');
    check('library: an image carries its metadata, path and type', red?.description === '赤い四角' && red.tags.join() === 'color,shape' && red.path === 'red.png' && red.folder === '' && red.mimeType === 'image/png' && red.size === fs.statSync(path.join(libDir, 'red.png')).size, JSON.stringify(red));
    check('library: an image without metadata has an empty description and tags', (() => { const s = top.images?.find((i) => i.name === 'small.png'); return s?.description === '' && s.tags.length === 0; })());
    const sub = await lib(`k.libraryList('sub')`);
    check('library: a subfolder lists its own images and folders', sub.ok && sub.path === 'sub' && names(sub.folders) === 'deep' && sub.folders[0].path === 'sub/deep' && names(sub.images) === 'blue.png' && sub.images[0].tags.join() === 'aws' && sub.images[0].path === 'sub/blue.png', JSON.stringify(sub).slice(0, 300));
    check('library: backslashes work as separators', (await lib(`k.libraryList('sub\\\\deep')`)).images?.[0]?.path === 'sub/deep/deep.svg');
    const broken = await lib(`k.libraryList('broken')`);
    check('library: a broken konai-library.json still lists the images and reports the error', broken.ok && names(broken.images) === 'b.png' && typeof broken.metaError === 'string' && broken.metaError.length > 0, JSON.stringify(broken));
    const linkmeta = await lib(`k.libraryList('linkmeta')`);
    check('library: a konai-library.json that is a symlink is not read', linkmeta.ok && names(linkmeta.images) === 'x.png' && linkmeta.images[0].description === '', JSON.stringify(linkmeta));

    const aws = await lib(`k.librarySearch('', 'aws')`);
    check('library: a tag finds images in subfolders', aws.ok && aws.images.map((i) => i.path).join() === 'sub/blue.png', JSON.stringify(aws).slice(0, 300));
    const deep = await lib(`k.librarySearch('deep')`);
    check('library: search goes through the subfolders and gives each image its folder', deep.ok && deep.images.length === 1 && deep.images[0].folder === 'sub/deep', JSON.stringify(deep).slice(0, 300));
    check('library: search matches descriptions', (await lib(`k.librarySearch('赤い')`)).images?.map((i) => i.path).join() === 'red.png');
    const all = await lib(`k.librarySearch('')`);
    check('library: an empty search lists the whole root', all.ok && all.images.length === 10 && all.truncated === false, JSON.stringify(all).slice(0, 400));
    const tags0 = await lib(`k.libraryTags()`);
    check('library: the tags of the whole root', tags0.ok && tags0.tags.join() === 'aws,color,shape' && tags0.truncated === false, JSON.stringify(tags0));
    // The tag list is kept until 更新 (fresh), a save or a new root: a change made on disk meanwhile is not seen.
    const subMeta = fs.readFileSync(path.join(libDir, 'sub', 'konai-library.json'), 'utf8');
    fs.writeFileSync(path.join(libDir, 'sub', 'konai-library.json'), JSON.stringify({ items: { 'blue.png': { tags: ['aws', 'zzz'] } } }));
    check('library: the tag list is kept, not read again each time', (await lib(`k.libraryTags()`)).tags?.join() === 'aws,color,shape');
    check('library: a fresh tag list reads the root again', (await lib(`k.libraryTags(true)`)).tags?.join() === 'aws,color,shape,zzz');
    fs.writeFileSync(path.join(libDir, 'sub', 'konai-library.json'), subMeta);
    check('library: and is kept again after that', (await lib(`k.libraryTags()`)).tags?.join() === 'aws,color,shape,zzz' && (await lib(`k.libraryTags(true)`)).tags?.join() === 'aws,color,shape');
    check('library: search does not follow symlinks', (await lib(`k.librarySearch('secret')`)).images?.length === 0 && !all.images.some((i) => i.path.startsWith('link-')));

    const t1 = await lib(`k.libraryThumbnail('red.png')`);
    const t1Size = t1.ok ? nativeImage.createFromDataURL(t1.dataUrl).getSize() : null;
    check('library: a PNG thumbnail is shrunk to 256 on its long side', t1.ok && t1.mimeType === 'image/png' && t1.cached === false && t1Size.width === 256 && t1Size.height === 128, JSON.stringify([t1.error, t1Size, t1.cached]));
    const t2 = await lib(`k.libraryThumbnail('red.png')`);
    check('library: the second time the thumbnail comes from the cache', t2.ok && t2.cached === true && t2.dataUrl === t1.dataUrl && fs.readdirSync(path.join(profile, 'library-thumbnails')).length >= 1);
    const ts = await lib(`k.libraryThumbnail('small.png')`);
    check('library: a small PNG keeps its size', ts.ok && JSON.stringify(nativeImage.createFromDataURL(ts.dataUrl).getSize()) === '{"width":100,"height":50}');
    // Changing the file makes a new thumbnail.
    fs.writeFileSync(path.join(libDir, 'small.png'), pngBytes(400, 100));
    const ts2 = await lib(`k.libraryThumbnail('small.png')`);
    check('library: a changed file gets a new thumbnail', ts2.ok && ts2.cached === false && JSON.stringify(nativeImage.createFromDataURL(ts2.dataUrl).getSize()) === '{"width":256,"height":64}');
    const tsvg = await lib(`k.libraryThumbnail('icon.svg')`);
    const tbomb = await lib(`k.libraryThumbnail('big/bomb.png')`);
    check('library: a PNG whose header claims 40000×40000 gets no thumbnail (too-large), from its header alone', tbomb.ok === false && tbomb.error === 'too-large', JSON.stringify(tbomb).slice(0, 200));
    const tlarge = await lib(`k.libraryThumbnail('big/large.svg')`);
    check('library: an SVG over 2 MB gets no thumbnail (too-large)', tlarge.ok === false && tlarge.error === 'too-large', JSON.stringify(tlarge).slice(0, 100));
    const rlarge = await lib(`k.libraryRead('big/large.svg')`);
    check('library: an SVG over 2 MB can still be read for placing', rlarge.ok === true && rlarge.bytes.len === Buffer.byteLength(largeSvg), JSON.stringify(rlarge).slice(0, 200));
    check('library: an SVG thumbnail is the file itself', tsvg.ok && tsvg.mimeType === 'image/svg+xml' && Buffer.from(tsvg.dataUrl.split(',')[1], 'base64').toString() === svgText);

    const rd = await lib(`k.libraryRead('sub/blue.png')`);
    const blueBytes = fs.readFileSync(path.join(libDir, 'sub', 'blue.png'));
    check('library: reading gives the bytes and the type', rd.ok && rd.name === 'blue.png' && rd.mimeType === 'image/png' && rd.bytes.len === blueBytes.length && rd.bytes.sum === sum(blueBytes), JSON.stringify(rd));
    check('library: a file over 20 MB is not read', (await lib(`k.libraryRead('big/huge.png')`)).error === 'too-large' && (await lib(`k.libraryThumbnail('big/huge.png')`)).error === 'too-large');
    check('library: a file that is not an image is not read', (await lib(`k.libraryRead('notes.txt')`)).ok === false && (await lib(`k.libraryRead('konai-library.json')`)).ok === false);

    const saved = await lib(`k.librarySaveMeta('', 'small.png', { description: '小さい', tags: ['b', 'a', ' b '] })`);
    const metaText = fs.readFileSync(path.join(libDir, 'konai-library.json'), 'utf8');
    const metaData = JSON.parse(metaText);
    const sortKeys = (v) => Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v;
    check('library: saving writes the item and keeps unknown fields and other items', saved.ok === true && metaData.generator === 'smoke' && metaData.items['red.png'].rating === 3 && metaData.items['ghost.png'].description === 'no file' && JSON.stringify(metaData.items['small.png']) === '{"description":"小さい","tags":["b","a"]}', metaText);
    check('library: the saved file has sorted keys, a 2-space indent and no temp file left', metaText === JSON.stringify(sortKeys(metaData), null, 2) + '\n' && fs.readdirSync(libDir).every((n) => !n.includes('.tmp')));
    check('library: the listing shows the saved metadata', (await lib(`k.libraryList('')`)).images?.find((i) => i.name === 'small.png')?.description === '小さい');
    const fresh = await lib(`k.librarySaveMeta('sub/deep', 'deep.svg', { description: '', tags: ['x'] })`);
    check('library: saving in a folder without the file creates it', fresh.ok && JSON.parse(fs.readFileSync(path.join(libDir, 'sub', 'deep', 'konai-library.json'), 'utf8')).items['deep.svg'].tags[0] === 'x');
    const brokenSave = await lib(`k.librarySaveMeta('broken', 'b.png', { description: 'x', tags: [] })`);
    check('library: a broken konai-library.json is not overwritten', brokenSave.ok === false && brokenSave.error === 'broken-meta' && fs.readFileSync(path.join(libDir, 'broken', 'konai-library.json'), 'utf8') === brokenJson, JSON.stringify(brokenSave));
    check('library: saving for a file that is not there is refused', (await lib(`k.librarySaveMeta('', 'ghost.png', { description: 'x', tags: [] })`)).ok === false);
    check('library: saving with a wrongly shaped edit is refused', (await lib(`k.librarySaveMeta('', 'small.png', { description: 5 })`)).error === 'invalid' && (await lib(`k.librarySaveMeta('', 'small.png', null)`)).error === 'invalid');

    // Nothing outside the root, by '..', an absolute path, a symlink or a bad argument.
    const refusals = [
      `k.libraryList('..')`, `k.libraryList('../library-outside')`, `k.libraryList('sub/../..')`, `k.libraryList(${JSON.stringify(outDir)})`, `k.libraryList('/etc')`,
      `k.libraryList('link-out')`, `k.libraryList(null)`, `k.libraryList(5)`,
      `k.libraryRead('link-file.png')`, `k.libraryRead('link-out/secret.png')`, `k.libraryRead('../library-outside/secret.png')`, `k.libraryRead(${JSON.stringify(path.join(outDir, 'secret.png'))})`, `k.libraryRead({})`,
      `k.libraryThumbnail('link-file.png')`, `k.libraryThumbnail('link-out/secret.png')`, `k.libraryThumbnail('..\\\\library-outside\\\\secret.png')`, `k.libraryThumbnail('/etc/passwd')`,
      `k.librarySaveMeta('link-out', 'secret.png', { description: 'x', tags: [] })`, `k.librarySaveMeta('..', 'library-outside', { description: 'x', tags: [] })`,
      `k.librarySaveMeta('', '../library-outside/secret.png', { description: 'x', tags: [] })`, `k.librarySaveMeta('', 'link-file.png', { description: 'x', tags: [] })`,
      `k.librarySearch(5)`, `k.librarySearch('', 7)`,
    ];
    const refused = [];
    for (const call of refusals) {
      const r = await lib(call);
      if (!r || r.ok !== false || !['invalid', 'outside-root'].includes(r.error)) refused.push(`${call} → ${JSON.stringify(r).slice(0, 80)}`);
    }
    check('library: every request outside the root is refused', refused.length === 0, refused.join(' | '));
    check('library: the symlinks to outside are refused as outside the root', (await lib(`k.libraryRead('link-file.png')`)).error === 'outside-root' && (await lib(`k.libraryList('link-out')`)).error === 'outside-root');
    check('library: a konai-library.json that is a symlink is not written through', (await lib(`k.librarySaveMeta('linkmeta', 'x.png', { description: 'x', tags: [] })`)).error === 'broken-meta' && fs.lstatSync(path.join(libDir, 'linkmeta', 'konai-library.json')).isSymbolicLink());
    check('library: nothing outside the root was written', fs.readdirSync(outDir).sort().join() === 'meta.json,secret.png' && fs.readFileSync(path.join(outDir, 'meta.json'), 'utf8') === outsideMeta);
    check('library: the page gets only the library calls, none that sets the root without the dialog', libFile().root === libDir && await js(`Object.keys(window.konai).filter((n) => n.startsWith('library')).sort().join()`) === 'libraryAdd,libraryChangeMeta,libraryChooseRoot,libraryLibraries,libraryList,libraryMissingFolders,libraryOrder,libraryRead,libraryRemove,libraryRename,libraryRoot,librarySaveMeta,librarySearch,libraryTags,libraryThumbnail');
    check('library: a save makes the tag list read again', (await lib(`k.libraryTags()`)).tags?.join() === 'a,aws,b,color,shape,x');

    // Limits on the walk: a folder with more images or folders than shown, a root with more folders than searched.
    const bigRoot = path.join(profile, 'library-big');
    fs.rmSync(bigRoot, { recursive: true, force: true });
    const tinySvg = '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>';
    fs.mkdirSync(path.join(bigRoot, 'files'), { recursive: true });
    for (let i = 0; i <= 5000; i++) fs.writeFileSync(path.join(bigRoot, 'files', `f${String(i).padStart(4, '0')}.svg`), tinySvg);
    for (let i = 0; i <= 2000; i++) fs.mkdirSync(path.join(bigRoot, 'dirs', `d${String(i).padStart(4, '0')}`), { recursive: true });
    const setRoot = async (dir) => { stub.nextOpen = { canceled: false, filePaths: [dir] }; const r = await lib('k.libraryChooseRoot()'); stub.nextOpen = null; return r === dir; };
    check('library: a big folder can be chosen as the root', await setRoot(path.join(bigRoot, 'files')));
    const many = await lib(`k.libraryList('')`);
    check('library: a folder with more than 5000 images lists 5000 and says it was cut short', many.ok && many.images.length === 5000 && many.truncated === true, JSON.stringify([many.ok, many.images?.length, many.truncated]));
    await setRoot(path.join(bigRoot, 'dirs'));
    const manyDirs = await lib(`k.libraryList('')`);
    check('library: a folder with more than 2000 folders lists 2000 and says it was cut short', manyDirs.ok && manyDirs.folders.length === 2000 && manyDirs.truncated === true, JSON.stringify([manyDirs.ok, manyDirs.folders?.length, manyDirs.truncated]));
    const dirSearch = await lib(`k.librarySearch('')`);
    check('library: a search stops after 2000 folders and says so', dirSearch.ok && dirSearch.truncated === true, JSON.stringify(dirSearch).slice(0, 200));
    check('library: a tag list stops after 2000 folders and says so', (await lib(`k.libraryTags(true)`)).truncated === true);
    const pair = await lib(`Promise.all([k.librarySearch(''), k.librarySearch('d')])`);
    check('library: a newer search stops the one still walking', pair[0].ok === false && pair[0].error === 'superseded' && pair[1].ok === true, JSON.stringify(pair).slice(0, 200));
    check('library: the root goes back', await setRoot(libDir) && (await lib(`k.libraryList('')`)).truncated === false);
    check('library: a new root reads its tag list again', (await lib(`k.libraryTags()`)).tags?.join() === 'a,aws,b,color,shape,x');
  }

  // ---- asset library drawer (the same folder as above, its root still chosen) ----
  if (part(1)) {
    const libDir = path.join(profile, 'library-root');
    fs.mkdirSync(path.join(libDir, 'empty'));
    const S = (expr) => js(`(() => { const s = window.__konaiDebug.state; return ${expr}; })()`);
    const prefsNow = prefsWritten;
    // (Waited for: a card is listed a moment after what lists it — a folder read, a search, a filter taken off.)
    const mid = (selector) => until(`${selector} to be shown`, `(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; const r = e.getBoundingClientRect(); return r.width > 0 ? [r.x + r.width / 2, r.y + r.height / 2] : null; })()`, 5000);
    const cards = () => js(`[...document.querySelectorAll('#library-grid .lib-card')].map((c) => c.dataset.kind + ':' + c.querySelector('.lib-name').textContent + (c.querySelector('.lib-folder') ? '@' + c.querySelector('.lib-folder').textContent : ''))`);
    const crumbs = () => js(`[...document.querySelectorAll('#library-crumbs [data-path]')].map((b) => b.textContent)`);
    const card = (name) => `#library-grid .lib-card[data-name=${JSON.stringify(name)}]`;
    const toastText = () => js(`(() => { const t = document.getElementById('toast'); return t.hidden ? '' : t.textContent; })()`);
    const hideToast = () => js(`document.getElementById('toast').hidden = true`);
    // (A search is made a moment after the last letter, and its answer comes from the main process: the checks after one wait for what it is to show.)
    const search = async (text) => { await js(`(() => { const i = document.getElementById('library-search'); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await sleep(500); };
    const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const boxes = () => js(`(() => { const f = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; }; return { topbar: f('topbar'), drawer: f('library'), width: window.innerWidth }; })()`);
    await menuCmd('new'); await key('Escape');
    await js(`(() => { window.__konaiDebug.state.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);

    await click('#library-button'); await sleep(800);
    check('the 素材 button opens the drawer and saves it', await S('s.libraryOpen') === true && (await prefsNow()).libraryOpen === true);
    check('the drawer shows the root folder name', (await js(`document.getElementById('library-root-name').textContent`)) === 'library-root');
    check('the root lists its folders, then its images, by name', (await cards()).join() === 'folder:big,folder:broken,folder:empty,folder:linkmeta,folder:sub,image:icon.svg,image:red.png,image:small.png', (await cards()).join());
    check('the count says how many', (await js(`document.getElementById('library-count').textContent`)).includes('3'), await js(`document.getElementById('library-count').textContent`));
    check('at the root the path shows only the root, nothing above it', (await crumbs()).join('/') === 'library-root');
    await sleep(600);
    check('thumbnails are loaded as the cards show', await js(`[...document.querySelectorAll('#library-grid .lib-card[data-kind=image] img')].every((i) => i.src.startsWith('data:image/'))`));
    // At 1280px there is no room for the top bars beside the drawer: they stay in the middle of the window, and it starts under them.
    let b = await boxes();
    check('with the drawer open the top bars stay in the middle, clear of it above it', !overlap(b.topbar, b.drawer) && Math.abs((b.topbar.left + b.topbar.right) / 2 - 640) <= 1, JSON.stringify(b));
    // Folders: in, deeper, back by the path; the path never goes above the root.
    await clickAt(...await mid(card('sub'))); await sleep(500);
    check('a folder card opens the folder', (await cards()).join() === 'folder:deep,image:blue.png' && (await crumbs()).join('/') === 'library-root/sub', (await cards()).join());
    await clickAt(...await mid(card('deep'))); await sleep(500);
    check('the path shows each folder down from the root', (await crumbs()).join('/') === 'library-root/sub/deep' && (await cards()).join() === 'image:deep.svg');
    await clickAt(...await mid('#library-crumbs [data-path="sub"]')); await sleep(500);
    check('a folder in the path goes back up to it', (await crumbs()).join('/') === 'library-root/sub');
    await clickAt(...await mid('#library-crumbs [data-path=""]')); await sleep(500);
    await clickAt(...await mid('#library-crumbs [data-path=""]')); await sleep(500);
    check('the root in the path goes back to the root and no further', (await crumbs()).join('/') === 'library-root' && (await cards()).length === 8);
    await clickAt(...await mid(card('empty'))); await sleep(500);
    check('an empty folder says so', (await cards()).length === 0 && (await js(`document.getElementById('library-message').textContent`)).includes('ありません') && await js(`document.getElementById('library-message').getClientRects().length > 0`));
    await clickAt(...await mid('#library-crumbs [data-path=""]')); await sleep(500);
    // Search: the whole root, cards showing their folder; empty → the current folder again.
    await search('赤い');
    await soon('search by description finds the image', async () => (await cards()).join() === 'image:red.png@ルート', async () => (await cards()).join());
    await search('deep');
    await soon('search goes through the subfolders and shows the folder', async () => (await cards()).join() === 'image:deep.svg@sub/deep', async () => (await cards()).join());
    await search('');
    await soon('an empty search shows the current folder again', async () => (await cards()).length === 8);
    // Two searches in quick succession: only the latest one's result is shown.
    await hideToast();
    await js(`(() => { const i = document.getElementById('library-search'); i.value = 'deep'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    // (The first search is on its way when the second is written: 210 ms is past the 200 the drawer waits after a letter.)
    await sleep(210);
    await search('赤い');
    await until('the second search\'s result to be shown', async () => (await cards()).join() === 'image:red.png@ルート');
    // Nothing more is to come (the first search's answer is not to be shown over it): the time an answer takes is given.
    await sleep(300);
    check('two quick searches show only the latest result', (await cards()).join() === 'image:red.png@ルート' && (await toastText()) === '', (await cards()).join() + ' ' + await toastText());
    await search('');
    const tags = await js(`[...document.querySelectorAll('#library-tags [data-tag]')].map((t) => t.dataset.tag)`);
    check('the tag list holds the tags of the whole root', tags.join() === 'a,aws,b,color,shape,x', tags.join());
    await clickAt(...await mid('#library-tags [data-tag="aws"]')); await sleep(500);
    check('a tag picks the images carrying it anywhere under the root', (await cards()).join() === 'image:blue.png@sub' && await js(`document.querySelector('#library-tags [data-tag="aws"]').getAttribute('aria-pressed')`) === 'true', (await cards()).join());
    await clickAt(...await mid('#library-tags [data-tag="aws"]')); await sleep(500);
    check('pressing the tag again lets it go', (await cards()).length === 8 && await js(`document.querySelector('#library-tags [data-tag="aws"]').getAttribute('aria-pressed')`) === 'false');
    // The tooltip: the description and the tags.
    // (The tooltip comes half a second after the pointer rests: waited for. The path's, where the pointer was, may still show.)
    mouse('mouseMove', ...await mid(card('red.png'))); await until('the card\'s tooltip to show', `!document.getElementById('tooltip').hidden && document.getElementById('tooltip').textContent.includes('red.png')`);
    const tipText = await js(`(() => { const t = document.getElementById('tooltip'); return t.hidden ? '' : t.textContent; })()`);
    check('a card\'s tooltip shows its description and tags', tipText.includes('赤い四角') && tipText.includes('color, shape'), tipText);
    const tipBox = await js(`(() => { const r = document.getElementById('tooltip').getBoundingClientRect(); return r.right <= window.innerWidth && r.left >= 0; })()`);
    check('the tooltip stays on screen beside the drawer', tipBox);
    // Click: centred on the canvas left of the drawer.
    const midY = await js(`window.innerHeight / 2`);
    let n = (await els()).length;
    // (A picture of the library is read by the main process, then decoded: it is in the drawing a moment after the click.)
    await clickAt(...await mid(card('red.png'))); await pictureIn(n);
    let list = await els(); let im = list.at(-1);
    check('clicking a card places the image centred on the canvas left of the drawer', list.length === n + 1 && im.type === 'image' && im.width === 600 && im.height === 300 && near1(im.x + im.width / 2, 385) && near1(im.y + im.height / 2, midY) && JSON.stringify(await S('[...s.selectedIds]')) === JSON.stringify([im.id]), JSON.stringify(im && [im.type, im.x, im.y, im.width, im.height]));
    check('the drawer stays open after placing', await S('s.libraryOpen') === true && await js(`!document.getElementById('library').hidden`));
    // Drag: lands where it is let go, at 200% and scrolled.
    await js(`(() => { window.__konaiDebug.state.view = { zoom: 2, scrollX: -100, scrollY: -50 }; })()`);
    n = (await els()).length;
    const from = await mid(card('small.png'));
    await drag([from, [from[0] - 200, from[1] + 20], [from[0] - 500, 230], [300, 250]]); await sleep(800);
    list = await els(); im = list.at(-1);
    check('dragging a card onto the canvas places it where it is let go, under zoom and scroll', list.length === n + 1 && im.type === 'image' && near1(im.x + im.width / 2, 300 / 2 + 100) && near1(im.y + im.height / 2, 250 / 2 + 50), JSON.stringify(im && [im.x, im.y, im.width, im.height]));
    check('the drag leaves no picture behind', await js(`!document.querySelector('.lib-ghost')`));
    n = (await els()).length;
    const svgAt = await mid(card('icon.svg'));
    await drag([svgAt, [svgAt[0] + 5, svgAt[1] + 30], [svgAt[0] + 10, svgAt[1] + 60]]); await sleep(500);
    check('a drag let go on the drawer places nothing', (await els()).length === n);
    // Paste with the mouse away from the canvas: centred left of the drawer too.
    await js(`(() => { window.__konaiDebug.state.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
    mouse('mouseMove', 1200, 700); await pointerAt(1200, 700); await sleep(100);
    n = (await els()).length;
    await pasteIn(pngFile(120, 60));
    im = (await els()).at(-1);
    check('a paste with the mouse off the canvas is centred left of the drawer', (await els()).length === n + 1 && near1(im.x + 60, 385) && near1(im.y + 30, midY), JSON.stringify(im && [im.x, im.y]));
    // Errors: a file gone since the list was made.
    await hideToast();
    fs.renameSync(path.join(libDir, 'small.png'), path.join(libDir, 'small.moved'));
    n = (await els()).length;
    await clickAt(...await mid(card('small.png'))); await toastShown();
    check('a card whose file is gone places nothing and says so in Japanese', (await els()).length === n && (await toastText()).includes('見つかりません'), await toastText());
    const tb = await js(`(() => { const r = document.getElementById('toast').getBoundingClientRect(); return (r.left + r.right) / 2; })()`);
    check('the toast is centred left of the drawer', Math.abs(tb - 385) <= 1, String(tb));
    fs.renameSync(path.join(libDir, 'small.moved'), path.join(libDir, 'small.png'));
    // Editing the description and tags.
    await rightClick(...(await mid(card('icon.svg'))).map(Math.round));
    check('right-clicking a card offers 説明とタグを編集…', await js(`!document.getElementById('library-menu').hidden && document.querySelector('#library-menu [data-item=editMeta]').textContent.includes('説明とタグを編集…')`));
    await click('#library-menu [data-item=editMeta]'); await sleep(300);
    check('the edit dialog opens with the file\'s description and tags', await js(`(() => { const f = document.getElementById('library-editor'); return !f.hidden && document.getElementById('library-desc').value === '' && document.getElementById('library-tag-input').value === '' && f.textContent.includes('icon.svg'); })()`));
    await js(`(() => { document.getElementById('library-desc').value = 'アイコン\\n赤い'; document.getElementById('library-tag-input').value = 'svg, 赤 ,svg'; })()`);
    await click('#library-save'); await sleep(800);
    const meta = JSON.parse(fs.readFileSync(path.join(libDir, 'konai-library.json'), 'utf8'));
    check('saving writes the description and tags to konai-library.json', JSON.stringify(meta.items['icon.svg']) === '{"description":"アイコン\\n赤い","tags":["svg","赤"]}' && await js(`document.getElementById('library-editor').hidden`), JSON.stringify(meta.items['icon.svg']));
    check('saving keeps the fields it does not know', meta.generator === 'smoke' && meta.items['red.png'].rating === 3 && meta.items['small.png'].description === '小さい');
    check('the drawer shows the saved description and the new tags', (await js(`document.querySelector(${JSON.stringify(card('icon.svg'))}).dataset.tip`)).includes('アイコン') && await js(`!!document.querySelector('#library-tags [data-tag="svg"]')`));
    await rightClick(...(await mid(card('icon.svg'))).map(Math.round));
    await click('#library-menu [data-item=editMeta]'); await sleep(300);
    check('the dialog shows what was saved', await js(`document.getElementById('library-desc').value === 'アイコン\\n赤い' && document.getElementById('library-tag-input').value === 'svg, 赤'`));
    await key('Delete');
    check('keys typed in the dialog do not reach the canvas', (await els()).length === n);
    await key('Escape'); await sleep(200);
    check('Escape closes the dialog without saving', await js(`document.getElementById('library-editor').hidden`) && fs.readFileSync(path.join(libDir, 'konai-library.json'), 'utf8').includes('アイコン'));
    // A broken konai-library.json: the folder is still listed with a message, and is never written.
    await hideToast();
    await clickAt(...await mid(card('broken'))); await sleep(600);
    check('a folder with a broken konai-library.json lists its images and says so', (await cards()).join() === 'image:b.png' && (await toastText()).includes('konai-library.json'), await toastText());
    const brokenBefore = fs.readFileSync(path.join(libDir, 'broken', 'konai-library.json'), 'utf8');
    await rightClick(...(await mid(card('b.png'))).map(Math.round));
    await click('#library-menu [data-item=editMeta]'); await sleep(300);
    await js(`document.getElementById('library-desc').value = 'x'`);
    await hideToast();
    await click('#library-save'); await sleep(600);
    check('saving into a broken konai-library.json is refused with a message', fs.readFileSync(path.join(libDir, 'broken', 'konai-library.json'), 'utf8') === brokenBefore && (await toastText()).includes('壊れて'), await toastText());
    await key('Escape');
    await clickAt(...await mid('#library-crumbs [data-path=""]')); await sleep(500);
    // Pictures too large for a thumbnail show a placeholder card, and can still be placed by clicking.
    await hideToast();
    await clickAt(...await mid(card('big'))); await until('the folder of large pictures to be listed', `document.querySelectorAll('#library-grid .lib-card.lib-unreadable').length === 3`);
    const unreadable = await js(`[...document.querySelectorAll('#library-grid .lib-card.lib-unreadable')].map((c) => c.dataset.name + ':' + c.querySelector('.lib-thumb').textContent).sort()`);
    check('pictures too large for a thumbnail show a placeholder card', unreadable.join() === 'bomb.png:大きすぎて表示できません,huge.png:大きすぎて表示できません,large.svg:大きすぎて表示できません', unreadable.join());
    n = (await els()).length;
    await clickAt(...await mid(card('large.svg'))); await pictureIn(n);
    im = (await els()).at(-1);
    check('clicking a placeholder card still places the picture', (await els()).length === n + 1 && im.type === 'image' && near1(im.width, 30) && near1(im.height, 20), JSON.stringify(im && [im.type, im.width, im.height]) + ' ' + await toastText());
    await clickAt(...await mid('#library-crumbs [data-path=""]')); await sleep(500);
    // The card size: 70–200, saved.
    await js(`(() => { const r = document.getElementById('library-size'); r.value = '150'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await soon('the size slider sets the card size and saves it', async () => await js(`document.querySelector('#library-grid .lib-card').getBoundingClientRect().width`) === 150 && (await prefsNow()).libraryCardSize === 150 && await js(`[document.getElementById('library-size').min, document.getElementById('library-size').max].join()`) === '70,200');
    // 「フォルダを変更…」 asks for a folder; cancelling keeps the root.
    await click('#library-choose'); await sleep(400); // nothing changes on a cancel: there is no state to wait for
    await soon('cancelling 「フォルダを変更…」 keeps the folder', async () => (await js(`document.getElementById('library-root-name').textContent`)) === 'library-root' && (await cards()).length === 8);
    stub.nextOpen = { canceled: false, filePaths: [path.join(libDir, 'sub')] };
    await click('#library-choose');
    await soon('「フォルダを変更…」 makes the chosen folder the root', async () => (await js(`document.getElementById('library-root-name').textContent`)) === 'sub' && (await cards()).join() === 'folder:deep,image:blue.png' && (await crumbs()).join('/') === 'sub');
    stub.nextOpen = null;
    stub.nextOpen = { canceled: false, filePaths: [libDir] };
    await click('#library-choose'); await until('the library back at its first folder', async () => (await js(`document.getElementById('library-root-name').textContent`)) === 'library-root' && (await cards()).length === 8);
    stub.nextOpen = null;
    // 更新 reads the folder again.
    fs.writeFileSync(path.join(libDir, 'new.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
    await click('#library-refresh');
    await soon('更新 reads the folder again', async () => (await cards()).includes('image:new.svg'));
    check('a folder shown in full says nothing about items left out', await js(`document.getElementById('library-message').hidden`));
    // A folder with more images than are shown says so.
    stub.nextOpen = { canceled: false, filePaths: [path.join(profile, 'library-big', 'files')] };
    await click('#library-choose');
    await soon('a folder with more items than are shown says 「表示しきれない項目があります」', async () => (await js(`document.getElementById('library-message').textContent`)) === '表示しきれない項目があります' && await js(`document.getElementById('library-message').getClientRects().length > 0`) && (await js(`document.querySelectorAll('#library-grid .lib-card').length`)) === 5000);
    stub.nextOpen = null;
    stub.nextOpen = { canceled: false, filePaths: [libDir] };
    await click('#library-choose');
    await soon('back at the first root the message is gone', async () => await js(`document.getElementById('library-message').hidden`) && (await cards()).includes('image:new.svg'));
    stub.nextOpen = null;
    // A narrow window: the drawer and the top bars still do not overlap.
    const [ww, wh] = win.getContentSize();
    win.setContentSize(700, wh); await sleep(500);
    b = await boxes();
    check('in a narrow window the drawer and the top bars do not overlap and both stay on screen', !overlap(b.topbar, b.drawer) && b.topbar.left >= 0 && b.topbar.right <= b.width && b.drawer.right === b.width && b.drawer.left >= 0, JSON.stringify(b));
    win.setContentSize(ww, wh); await sleep(500);
    b = await boxes();
    check('back at 1280px the top bars are in the middle, clear of the drawer', !overlap(b.topbar, b.drawer) && Math.abs((b.topbar.left + b.topbar.right) / 2 - 640) <= 1, JSON.stringify(b));
    // Ctrl+L: not while typing in the search box; otherwise it closes the drawer and the bars go back to the middle.
    await js(`document.getElementById('library-search').focus()`);
    await key('l', ['control']); await sleep(200);
    check('Ctrl+L does nothing while typing in the search box', await S('s.libraryOpen') === true);
    await js(`document.getElementById('canvas').focus()`);
    await key('l', ['control']); await sleep(300);
    b = await boxes();
    check('Ctrl+L closes the drawer, saves it, and the bars go back to the middle', await S('s.libraryOpen') === false && (await prefsNow()).libraryOpen === false && await js(`document.getElementById('library').hidden`) && Math.abs((b.topbar.left + b.topbar.right) / 2 - 640) <= 1, JSON.stringify(b.topbar));
  }

  // ---- colour picker and eyedropper ----
  if (part(2)) {
    const prefsNow = prefsWritten;
    check('recent colours survive a restart', await js(`JSON.stringify(window.__konaiDebug.state.recentColors)`) === '["#5c940d"]' && JSON.stringify((await prefsNow()).recentColors) === '["#5c940d"]');
    await menuCmd('new'); await key('Escape');
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
    // A picture of two colours: green on the left half, pink on the right.
    const twoTone = `await new Promise((ok) => { const c = document.createElement('canvas'); c.width = 200; c.height = 100; const g = c.getContext('2d'); g.fillStyle = '#2b8a3e'; g.fillRect(0, 0, 100, 100); g.fillStyle = '#c2255c'; g.fillRect(100, 0, 100, 100); c.toBlob((b) => ok(new File([b], 'two.png', { type: 'image/png' }))); })`;
    await pasteIn(twoTone);
    const img = (await els()).at(-1);
    check('colour checks: the two-colour picture is pasted', img?.type === 'image' && img.width === 200, JSON.stringify(img && [img.type, img.x, img.y]));
    await key('Escape');
    // A thin exact rectangle inside the green half, its top 20px below the picture's.
    await key('r');
    await click('[data-prop="roughness"] [data-value="0"]'); await click('[data-prop="strokeWidth"] [data-value="1"]'); await click('[data-prop="backgroundColor"] [data-value="transparent"]');
    const ix = img.x, iy = img.y;
    await drag([[ix + 20, iy + 20], [ix + 50, iy + 50], [ix + 80, iy + 80]]);
    const rect = (await els()).at(-1);
    check('colour checks: a rectangle is drawn and selected', rect.type === 'rectangle' && await js(`[...window.__konaiDebug.state.selectedIds].join()`) === rect.id);
    const R = async () => (await els()).find((e) => e.id === rect.id);
    // What the history holds now: a change that records nothing leaves it as it was.
    const steps = () => js(`window.__konaiDebug.history.current().length + ':' + window.__konaiDebug.history.canRedo() + ':' + JSON.stringify(window.__konaiDebug.history.current()).length`);
    const pickerBox = () => js(`(() => { const r = (el) => { const b = el.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom }; }; const p = document.getElementById('color-picker'); return { hidden: p.hidden, box: r(p), panel: r(document.getElementById('style-panel')), w: window.innerWidth, h: window.innerHeight }; })()`);
    const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const undoOnce = async () => { await key('Escape'); await js(`document.getElementById('canvas').focus()`); await key('z', ['control']); await sleep(150); };

    // The popup: the line colour has the palette without transparent; the background has all fifteen.
    await click('[data-picker="strokeColor"]'); await sleep(200);
    const content = await js(`(() => { const p = document.getElementById('color-picker'); const c = (s) => [...p.querySelectorAll(s + ' [data-color]')].map((b) => b.dataset.color); return { grid: c('.cp-grid'), shades: c('.cp-shades'), recent: c('.cp-recent'), hex: !!p.querySelector('#color-hex'), dropper: !!p.querySelector('#color-eyedropper') }; })()`);
    check('the line colour picker has 14 colours without transparent, 5 shades, a code box, the recent colours and the eyedropper', content.grid.length === 14 && !content.grid.includes('transparent') && content.shades.length === 5 && content.hex && content.dropper && content.recent.join() === '#5c940d', JSON.stringify(content));
    let pb = await pickerBox();
    check('the colour picker opens beside the style panel, on screen', !pb.hidden && !overlap(pb.box, pb.panel) && pb.box.left >= 0 && pb.box.top >= 0 && pb.box.right <= pb.w && pb.box.bottom <= pb.h, JSON.stringify(pb));
    await key('Escape');
    await click('[data-picker="backgroundColor"]'); await sleep(200);
    check('the background picker has all 15 colours, transparent first', await js(`(() => { const g = [...document.querySelectorAll('#color-picker .cp-grid [data-color]')].map((b) => b.dataset.color); return g.length === 15 && g[0] === 'transparent'; })()`));
    await key('Escape');

    // Applying: from the palette, a shade, a code and a recent colour; each one undo step.
    const before = (await R()).strokeColor;
    await click('[data-picker="strokeColor"]'); await sleep(150);
    await click('#color-picker .cp-grid [data-color="#e03131"]'); await sleep(150);
    check('a palette colour applies to the selected shape and shows on the current-colour button', (await R()).strokeColor === '#e03131' && await js(`getComputedStyle(document.querySelector('[data-picker="strokeColor"] .cp-chip')).backgroundColor`) === 'rgb(224, 49, 49)');
    const shade = await js(`document.querySelectorAll('#color-picker .cp-shades [data-color]')[0].dataset.color`);
    check('the shades follow the colour picked', shade !== '#e03131' && await js(`document.querySelectorAll('#color-picker .cp-shades [data-color]')[2].dataset.color`) === '#e03131', shade);
    await undoOnce();
    check('undo takes a palette colour back in one step', (await R()).strokeColor === before);
    await click('[data-picker="strokeColor"]'); await sleep(150);
    const shade0 = await js(`document.querySelectorAll('#color-picker .cp-shades [data-color]')[0].dataset.color`);
    await click('#color-picker .cp-shades [data-color]'); await sleep(150);
    check('a shade applies and becomes a recent colour', (await R()).strokeColor === shade0 && await js(`window.__konaiDebug.state.recentColors[0]`) === shade0, shade0);
    await undoOnce();
    check('undo takes a shade back in one step', (await R()).strokeColor === before);
    const setHex = (v) => js(`(() => { const i = document.getElementById('color-hex'); i.focus(); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input')); })()`);
    await click('[data-picker="strokeColor"]'); await sleep(150);
    await setHex('aBc'); await key('Enter'); await sleep(150);
    check('a short code without # applies as #aabbcc', (await R()).strokeColor === '#aabbcc');
    await undoOnce();
    check('undo takes a code back in one step', (await R()).strokeColor === before);
    const n1 = await steps();
    await click('[data-picker="strokeColor"]'); await sleep(150);
    await setHex('#12345g'); await key('Enter'); await sleep(150);
    check('a wrong code changes nothing and turns the box red', (await R()).strokeColor === before && await steps() === n1 && await js(`document.getElementById('color-hex').getAttribute('aria-invalid') === 'true'`));
    await setHex('#345'); await sleep(50);
    // A press outside the picker closes it and takes the code typed.
    await clickAt(900, 650);
    check('leaving the code box by pressing outside applies the code, and the press does nothing else', (await R()).strokeColor === '#334455' && await js(`document.getElementById('color-picker').hidden`) && await js(`[...window.__konaiDebug.state.selectedIds].join()`) === rect.id);
    await js(`document.getElementById('canvas').focus()`); await key('z', ['control']); await sleep(150);
    await click('[data-picker="strokeColor"]'); await sleep(150);
    const recent0 = await js(`document.querySelector('#color-picker .cp-recent [data-color]').dataset.color`);
    await click('#color-picker .cp-recent [data-color]'); await sleep(150);
    check('a recent colour applies', (await R()).strokeColor === recent0 && recent0 === '#334455', recent0);
    await undoOnce();
    check('undo takes a recent colour back in one step', (await R()).strokeColor === before);
    // Japanese input: Enter while composing does not take the code; a full-width code is taken as half width.
    await click('[data-picker="strokeColor"]'); await sleep(150);
    await setHex('＃ｆｆ０');
    await js(`document.getElementById('color-hex').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }))`); await sleep(100);
    await js(`document.getElementById('color-hex').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true, cancelable: true }))`); await sleep(100);
    check('Enter while the IME is composing does not take the code', (await R()).strokeColor === before && !(await js(`document.getElementById('color-picker').hidden`)) && await js(`document.getElementById('color-hex').getAttribute('aria-invalid')`) === null);
    await key('Enter'); await sleep(150);
    check('a full-width code (＃ｆｆ０) applies as #ffff00', (await R()).strokeColor === '#ffff00', (await R()).strokeColor);
    await undoOnce();
    check('undo takes the full-width code back', (await R()).strokeColor === before);

    // The eyedropper: the colour of the picture under the pointer, never the selection's frame or handles.
    const startDropper = async (prop) => { await click(`[data-picker="${prop}"]`); await sleep(150); await click('#color-eyedropper'); await sleep(150); };
    const dropperOn = () => js(`document.getElementById('canvas').classList.contains('eyedropper')`);
    await startDropper('strokeColor');
    check('the eyedropper closes the picker and shows its cursor', await dropperOn() && await js(`document.getElementById('color-picker').hidden && getComputedStyle(document.getElementById('canvas')).cursor.includes('crosshair')`));
    const green = [ix + 50, iy + 8];
    mouse('mouseMove', ...green); await pointerAt(...green); await sleep(150);
    const label = await js(`(() => { const l = document.getElementById('eyedropper-label'); return { hidden: l.hidden, text: l.textContent.trim(), left: l.getBoundingClientRect().left }; })()`);
    check('the eyedropper shows the colour under the pointer next to it', !label.hidden && label.text === '#2b8a3e' && label.left > green[0], JSON.stringify(label));
    await clickAt(...green);
    check('the eyedropper picks the picture\'s colour for the line and ends', (await R()).strokeColor === '#2b8a3e' && !(await dropperOn()) && await js(`window.__konaiDebug.state.recentColors[0]`) === '#2b8a3e');
    check('the eyedropper\'s click selects nothing else', await js(`[...window.__konaiDebug.state.selectedIds].join()`) === rect.id);
    await key('z', ['control']); await sleep(150);
    check('undo takes the eyedropper\'s colour back in one step', (await R()).strokeColor === before);
    // Under the top-middle handle (drawn white over the picture): the picture's green, not the handle.
    const fr = await js(`window.__konaiDebug.frameOnScreen()`);
    const under = [Math.round(fr.handles.n[0]), Math.round(fr.handles.n[1]) - 2];
    const shown = await js(`(() => { const c = document.getElementById('canvas'), d = window.devicePixelRatio || 1; const p = c.getContext('2d').getImageData(Math.floor(${under[0]} * d), Math.floor(${under[1]} * d), 1, 1).data; return [p[0], p[1], p[2]]; })()`);
    await startDropper('backgroundColor');
    await clickAt(...under);
    check('under the selection\'s handle the eyedropper picks the picture, not the handle', (await R()).backgroundColor === '#2b8a3e' && shown.join() !== '43,138,62', JSON.stringify(shown));
    await key('z', ['control']); await sleep(150);
    // At 200% and scrolled: the pink half.
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 2, scrollX: ${320 - (ix + 150)}, scrollY: ${200 - (iy + 50)} }; })()`); await sleep(150);
    await startDropper('strokeColor');
    mouse('mouseMove', 640, 400); await pointerAt(640, 400); await sleep(100);
    await clickAt(640, 400);
    check('at 200% the eyedropper picks the colour under the pointer', (await R()).strokeColor === '#c2255c', (await R()).strokeColor);
    await key('z', ['control']); await sleep(150);
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`); await sleep(150);
    // Esc and a right press stop it with nothing changed.
    const n3 = await steps();
    await startDropper('strokeColor');
    mouse('mouseMove', ...green); await pointerAt(...green); await sleep(100);
    await key('Escape');
    check('Esc stops the eyedropper and changes nothing', !(await dropperOn()) && (await R()).strokeColor === before && await steps() === n3 && await js(`document.getElementById('eyedropper-label').hidden`));
    // A move and Esc in the same frame: the next eyedropper still shows its label.
    await startDropper('strokeColor');
    await js(`(() => { const c = document.getElementById('canvas'); c.dispatchEvent(new PointerEvent('pointermove', { clientX: ${green[0]}, clientY: ${green[1]}, bubbles: true })); c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); })()`);
    await sleep(100);
    check('a move then Esc in one frame stops the eyedropper', !(await dropperOn()));
    await startDropper('strokeColor');
    mouse('mouseMove', green[0] + 5, green[1]); await pointerAt(green[0] + 5, green[1]); await sleep(150);
    {
      const l = await js(`(() => { const l = document.getElementById('eyedropper-label'); return { hidden: l.hidden, text: l.textContent.trim() }; })()`);
      check('after that the next eyedropper still shows the colour under the pointer', !l.hidden && l.text === '#2b8a3e', JSON.stringify(l));
    }
    await key('Escape');
    await startDropper('strokeColor');
    wc.sendInputEvent({ type: 'mouseDown', x: green[0], y: green[1], button: 'right', clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x: green[0], y: green[1], button: 'right', clickCount: 1 });
    await sleep(300);
    check('a right press stops the eyedropper, changes nothing and opens no menu', !(await dropperOn()) && (await R()).strokeColor === before && await steps() === n3 && await js(`document.getElementById('context-menu').hidden`), JSON.stringify([await dropperOn(), (await R()).strokeColor, await steps() === n3, await js(`document.getElementById('context-menu').hidden`)]));
    // A short window: the picker still fits on screen, beside the panel.
    const [ww, wh] = win.getContentSize();
    win.setContentSize(ww, 460); await sleep(400);
    await click('[data-picker="backgroundColor"]'); await sleep(200);
    pb = await pickerBox();
    check('in a short window the colour picker stays on screen beside the panel', !pb.hidden && pb.box.top >= 0 && pb.box.bottom <= pb.h && pb.box.right <= pb.w && pb.box.left >= pb.panel.right, JSON.stringify(pb));
    await key('Escape');
    win.setContentSize(ww, wh); await sleep(400);
  }

  // ---- highlighter ----
  if (part(2)) {
    stub.msgResponse = 1;
    await menuCmd('new'); await key('Escape');
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
    if (await js(`window.__konaiDebug.state.toolLocked`)) await key('q');
    const setEl = (id, patch) => js(`(() => { const s = window.__konaiDebug.state; s.elements = s.elements.map((e) => e.id === ${JSON.stringify(id)} ? { ...e, ...${JSON.stringify(patch)} } : e); })()`);
    const bmp = (img) => (img && !img.isEmpty() ? { w: img.getSize().width, h: img.getSize().height, b: img.toBitmap() } : null);
    const at = (m, x, y) => { const i = (y * m.w + x) * 4; return [m.b[i + 2], m.b[i + 1], m.b[i]]; };
    const dist = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
    const exportTo = async (name) => {
      const p = path.join(profile, name);
      stub.nextSave = { canceled: false, filePath: p };
      await menuCmd('exportPng');
      return fs.existsSync(p) ? bmp(nativeImage.createFromPath(p)) : null;
    };
    /** The box a PNG of `list` shows (before its 10px padding): texts by their box, highlights by their band. */
    const pngBox = (list) => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const e of list) {
        let b = { x: e.x, y: e.y, w: e.width, h: e.height };
        if (e.points) {
          const xs = e.points.map((p) => e.x + p[0]), ys = e.points.map((p) => e.y + p[1]), r = e.type === 'highlight' ? e.strokeWidth / 2 : 0;
          b = { x: Math.min(...xs) - r, y: Math.min(...ys) - r, w: Math.max(...xs) - Math.min(...xs) + 2 * r, h: Math.max(...ys) - Math.min(...ys) + 2 * r };
        }
        x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
      }
      return { x: x0, y: y0 };
    };
    /** The colour of scene point (x, y) in a 2x PNG whose box starts at `box`. */
    const sceneAt = (m, box, x, y) => at(m, Math.round((x - box.x + 10) * 2), Math.round((y - box.y + 10) * 2));
    const YELLOW = [0xff, 0xd4, 0x3b];
    const hlStyle = () => js(`JSON.stringify(window.__konaiDebug.state.currentHighlightStyle)`);
    /** A drag where each point says whether Shift is held there (the press takes the first point's). */
    const shiftDrag = async (points) => {
      const mods = (sh) => (sh ? ['shift'] : []);
      const [[x0, y0, s0]] = points;
      wc.sendInputEvent({ type: 'mouseMove', x: x0, y: y0, modifiers: mods(s0) });
      wc.sendInputEvent({ type: 'mouseDown', x: x0, y: y0, button: 'left', clickCount: 1, modifiers: mods(s0) });
      for (const [x, y, sh] of points.slice(1)) { wc.sendInputEvent({ type: 'mouseMove', x, y, button: 'left', modifiers: ['leftButtonDown', ...mods(sh)] }); await pointerAt(x, y); }
      const [xe, ye, se] = points.at(-1);
      wc.sendInputEvent({ type: 'mouseUp', x: xe, y: ye, button: 'left', clickCount: 1, modifiers: mods(se) });
      await sleep(150);
    };

    // Black text, exported alone for reference.
    await typeText(400, 300, 'MARKER マーカー');
    await sleep(300);
    const txt = (await els()).at(-1);
    await setEl(txt.id, { strokeColor: '#1e1e1e', opacity: 100 });
    const ref = await exportTo('hl-ref.png');
    const refBox = pngBox([txt]);
    check('highlighter checks: black text is there to highlight', txt.type === 'text' && !!ref, JSON.stringify(txt && [txt.type, txt.x, txt.y, txt.width]));

    // The next style came back from the restart; the swatches, widths and slider change it.
    await key('m');
    await click('[data-palette~="highlight"] [data-value="#ffd43b"]'); await click('[data-palette~="highlight"][data-prop="strokeWidth"] [data-value="28"]');
    await js(`(() => { const o = document.getElementById('opacity'); o.value = '100'; o.dispatchEvent(new Event('input')); o.dispatchEvent(new Event('change')); })()`);
    await sleep(150);
    check('yellow, 太 and 100 picked with the highlighter are the next highlight', await hlStyle() === '{"strokeColor":"#ffd43b","strokeWidth":28,"opacity":100}');
    // A click (under 3 screen pixels) makes nothing.
    const n0 = (await els()).length;
    await drag([[900, 600], [901, 601], [902, 600]]);
    check('a highlighter drag under 3 pixels makes nothing', (await els()).length === n0);
    // Across the text, from left of it to right of it, a little wavy.
    const across = []; for (let x = 380; x <= txt.x + txt.width + 20; x += 10) across.push([x, 300 + Math.sin(x / 15)]);
    await drag(across);
    const hl = (await els()).at(-1);
    check('M and a drag draw a highlight along the drag in the next style', hl.type === 'highlight' && hl.points.length > 5 && hl.x === 380 && hl.strokeColor === '#ffd43b' && hl.strokeWidth === 28 && hl.opacity === 100, JSON.stringify(hl && [hl.type, hl.points?.length, hl.x, hl.strokeColor, hl.strokeWidth, hl.opacity]));
    check('the highlighter stays picked, like the pen', await js(`window.__konaiDebug.state.tool`) === 'highlight' && await js(`window.__konaiDebug.state.selectedIds.size`) === 0);
    const hlBox = pngBox([txt, hl]);
    const marked = await exportTo('hl-text.png');
    {
      // Text pixels inside the band (dark in the reference) stay dark; blank paper in the band is the highlighter's yellow.
      let textPx = 0, textDark = 0;
      for (let y = 292; y <= 308; y += 0.5) for (let x = txt.x; x <= txt.x + txt.width; x += 0.5) {
        if (Math.max(...sceneAt(ref, refBox, x, y)) > 70) continue;
        textPx++;
        if (Math.max(...sceneAt(marked, hlBox, x, y)) <= 70) textDark++;
      }
      let blank = 0, yellow = 0;
      for (let y = 292; y <= 308; y += 1) for (let x = 384; x <= txt.x - 4; x += 1) { blank++; if (dist(sceneAt(marked, hlBox, x, y), YELLOW) <= 3) yellow++; }
      check('PNG export: text under the highlight keeps its black pixels', !!marked && textPx > 30 && textDark === textPx, `${textDark}/${textPx}`);
      check('PNG export: blank paper under the highlight is the highlight colour', !!marked && blank > 100 && yellow === blank, `${yellow}/${blank} ${JSON.stringify(marked && sceneAt(marked, hlBox, 390, 300))}`);
      check('PNG export: outside the band the paper stays white', !!marked && dist(sceneAt(marked, hlBox, 390, 320), [255, 255, 255]) <= 2 && dist(sceneAt(marked, hlBox, 370, 300), [255, 255, 255]) <= 2);
    }
    // The selection as PNG looks the same.
    {
      const ids = [txt.id, hl.id];
      await js(`window.__konaiDebug.select(${JSON.stringify(ids)})`); await sleep(100);
      const p = path.join(profile, 'hl-sel.png');
      stub.nextSave = { canceled: false, filePath: p };
      await rightClick(...(await js(`window.__konaiDebug.frameOnScreen().center`))); await pick('savePng');
      await until('the selection\'s PNG to be written whole', () => wholePng(p));
      const selPng = fs.existsSync(p) ? bmp(nativeImage.createFromPath(p)) : null;
      const same = !!selPng && !!marked && selPng.w === marked.w && selPng.h === marked.h && selPng.b.equals(marked.b);
      check('PNG of the selection shows the highlight the same way (multiply)', same, JSON.stringify(selPng && [selPng.w, selPng.h, marked && [marked.w, marked.h]]));
      await key('Escape');
    }
    // On screen the eyedropper reads the same colour as the export: yellow on paper.
    await key('v');
    await js(`window.__konaiDebug.select([${JSON.stringify(hl.id)}])`); await sleep(100);
    await click('[data-picker="strokeColor"]'); await sleep(150); await click('#color-eyedropper'); await sleep(150);
    mouse('mouseMove', 390, 300); await pointerAt(390, 300); await sleep(200);
    const dropped = await js(`document.querySelector('#eyedropper-label .cp-hex').textContent`);
    await key('Escape'); await sleep(100); await key('Escape');
    check('the eyedropper sees the highlight on paper as its yellow', dropped === '#ffd43b', dropped);
    // A shape drawn after the highlight is not multiplied: the drawing state is put back.
    await key('r');
    await drag([[385, 280], [395, 300], [405, 320]]);
    const box = (await els()).at(-1);
    await setEl(box.id, { backgroundColor: '#a5d8ff', fillStyle: 'solid', roughness: 0, opacity: 100 });
    const afterBox = await exportTo('hl-after.png');
    const abox = pngBox([txt, hl, box]);
    check('a shape drawn after a highlight is drawn plainly (no multiply leaks)', box.type === 'rectangle' && !!afterBox && dist(sceneAt(afterBox, abox, 395, 300), [0xa5, 0xd8, 0xff]) <= 2, JSON.stringify(afterBox && sceneAt(afterBox, abox, 395, 300)));
    await key('Escape');

    // One stroke over itself is no darker where it crosses: drawn once, as one band.
    stub.msgResponse = 1;
    await menuCmd('new'); await key('Escape');
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
    await key('m');
    const loop = []; for (let a = 0; a <= Math.PI * 4.4; a += 0.15) loop.push([600 + Math.cos(a) * (40 + a * 2), 400 + Math.sin(a) * (40 + a * 2)]);
    await drag(loop);
    const self = (await els()).at(-1);
    const looped = await exportTo('hl-loop.png');
    {
      let band = 0, darker = 0;
      if (looped) for (let y = 0; y < looped.h; y++) for (let x = 0; x < looped.w; x++) {
        const c = at(looped, x, y);
        if (c[2] > 200) continue;
        band++;
        // Yellow over yellow would be about (255, 176, 14); the stroke's own yellow is (255, 212, 59).
        if (c[1] < YELLOW[1] - 6 || c[2] < YELLOW[2] - 6) darker++;
      }
      check('a stroke crossing itself has the same colour where it crosses', self.type === 'highlight' && band > 5000 && darker === 0, `${darker}/${band}`);
    }
    // Erasing takes it; undo brings it back.
    await key('e'); await drag([[640, 400], [645, 402], [650, 404]]);
    check('the eraser takes a highlight', !(await els()).some((e) => e.id === self.id));
    await key('z', ['control']); await sleep(150);
    check('undo brings the erased highlight back', (await els()).some((e) => e.id === self.id));

    // Shift: a straight segment from the start to the point let go at, decided when letting go.
    await key('m');
    const wavy = (shift) => { const p = []; for (let i = 0; i <= 20; i++) p.push([300 + i * 10, 600 + (i % 2 ? 15 : -15), shift(i)]); return p; };
    await shiftDrag(wavy(() => true));
    const straight = (await els()).at(-1);
    check('Shift draws a straight highlight from the start to the end', straight.type === 'highlight' && straight.points.length === 2 && straight.x === 300 && straight.y === 585 && JSON.stringify(straight.points) === '[[0,0],[200,0]]', JSON.stringify(straight && straight.points));
    // A lone straight highlight's frame is its band: pressing in the band off its centre line moves it, and a
    // handle on the band's edge moves that edge with the pointer.
    {
      await key('v');
      await js(`window.__konaiDebug.select([${JSON.stringify(straight.id)}])`); await sleep(100);
      const f = await js(`window.__konaiDebug.frameOnScreen()`);
      check('a lone highlight\'s frame is its band', straight.strokeWidth === 28 && !!f && Math.abs(f.box.height - 28) < 1e-9 && Math.abs(f.box.width - 228) < 1e-9, JSON.stringify(f && f.box));
      await drag([[400, 591], [410, 600], [420, 611], [440, 631]]);
      const moved = (await els()).find((e) => e.id === straight.id);
      check('pressing in the middle of the band and dragging moves the highlight', moved.x === straight.x + 40 && moved.y === straight.y + 40 && JSON.stringify(moved.points) === JSON.stringify(straight.points) && moved.width === straight.width && moved.height === straight.height && moved.strokeWidth === 28, JSON.stringify(moved && [moved.x, moved.y, moved.points, moved.width, moved.height]));
      await key('z', ['control']); await sleep(150);
      // A slanted straight highlight: its bottom handle dragged 20 pixels down makes the band 20 taller.
      await key('m');
      await shiftDrag([[700, 300, true], [760, 330, true], [900, 360, true]]);
      const slant = (await els()).at(-1);
      await key('v');
      await js(`window.__konaiDebug.select([${JSON.stringify(slant.id)}])`); await sleep(100);
      const g = await js(`window.__konaiDebug.frameOnScreen()`);
      const [sx, sy] = g.handles.s;
      await drag([[sx, sy], [sx, sy + 10], [sx, sy + 20]]);
      const band = (e) => { const ys = e.points.map((p) => e.y + p[1]); return { top: Math.min(...ys) - e.strokeWidth / 2, bottom: Math.max(...ys) + e.strokeWidth / 2 }; };
      const grown = (await els()).find((e) => e.id === slant.id);
      const b0 = band(slant), b1 = band(grown);
      check('dragging a highlight\'s bottom handle 20 pixels grows its band by 20', slant.type === 'highlight' && slant.points.length === 2 && Math.abs(b1.top - b0.top) < 1e-6 && Math.abs(b1.bottom - b0.bottom - 20) < 1e-6 && grown.strokeWidth === slant.strokeWidth, JSON.stringify([b0, b1, g.box]));
      await key('z', ['control']); await sleep(150); await key('z', ['control']); await sleep(150);
      check('undo takes the slanted highlight away again', !(await els()).some((e) => e.id === slant.id));
      await key('Escape');
      await key('m');
    }
    await shiftDrag(wavy((i) => i < 12));
    const freed = (await els()).at(-1);
    check('Shift let go before the end: the drawn shape', freed.id !== straight.id && freed.type === 'highlight' && freed.points.length > 10, String(freed && freed.points.length));
    await shiftDrag(wavy((i) => i >= 12));
    const late = (await els()).at(-1);
    check('Shift pressed late in the drag: straight', late.id !== freed.id && late.points.length === 2 && JSON.stringify(late.points) === '[[0,0],[200,0]]', JSON.stringify(late && late.points));

    // A selected highlight takes a colour, width and opacity from the panel (one undo step each) and so does the next one.
    await key('v');
    await js(`window.__konaiDebug.select([${JSON.stringify(late.id)}])`); await sleep(100);
    const H = async () => (await els()).find((e) => e.id === late.id);
    await click('[data-palette~="highlight"] [data-value="#74c0fc"]'); await click('[data-palette~="highlight"][data-prop="strokeWidth"] [data-value="8"]');
    check('blue and 細 change the selected highlight and the next one', (await H()).strokeColor === '#74c0fc' && (await H()).strokeWidth === 8 && await hlStyle() === '{"strokeColor":"#74c0fc","strokeWidth":8,"opacity":100}');
    await click('[data-picker="strokeColor"]'); await sleep(150);
    await click('#color-picker .cp-grid [data-color="#e03131"]'); await sleep(150); await key('Escape');
    check('the colour picker colours a highlight too', (await H()).strokeColor === '#e03131' && JSON.parse(await hlStyle()).strokeColor === '#e03131');
    await js(`document.getElementById('canvas').focus()`); await key('z', ['control']); await sleep(150);
    check('undo puts the colour back', (await H()).strokeColor === '#74c0fc');
    // Duplicate keeps its shape and width; it never takes a line end.
    await js(`window.__konaiDebug.select([${JSON.stringify(late.id)}])`); await sleep(100);
    await key('d', ['control']); await sleep(150);
    const dup = (await els()).at(-1);
    check('a duplicated highlight keeps its shape and width', dup.id !== late.id && dup.type === 'highlight' && JSON.stringify(dup.points) === JSON.stringify(late.points) && dup.strokeWidth === 8);
    await key('Escape');
    await key('a'); await drag([[100, 700], [200, 620], [dup.x + 100, dup.y]]);
    const arrowEnd = (await els()).at(-1);
    check('an arrow end let go on a highlight connects to nothing', arrowEnd.type === 'arrow' && !arrowEnd.endBinding, JSON.stringify(arrowEnd && arrowEnd.endBinding));
    // A highlight's style pasted on a rectangle gives it a shape's width (16 → 2), and the shapes' next width is one of 1, 2, 4.
    {
      await js(`window.__konaiDebug.select([${JSON.stringify(dup.id)}])`); await sleep(100);
      await click('[data-palette~="highlight"][data-prop="strokeWidth"] [data-value="16"]'); await sleep(100);
      const marker = (await els()).find((e) => e.id === dup.id);
      await key('Escape');
      await key('r'); await drag([[900, 120], [950, 160], [1000, 200]]);
      const rect = (await els()).at(-1);
      await key('Escape');
      // Right of where the arrow above ends on it.
      const mid = [Math.round(marker.x + 180), Math.round(marker.y + 3)];
      await rightClick(...mid); await pick('copyStyle');
      await rightClick(950, 120); await pick('pasteStyle');
      const pastedRect = (await els()).find((e) => e.id === rect.id);
      const next = JSON.parse(await js(`JSON.stringify(window.__konaiDebug.state.currentStyle)`));
      const saved = (await prefsWritten()).currentStyle;
      check('a highlight\'s style pasted on a rectangle gives it a shape width (16 → 2)', marker.strokeWidth === 16 && rect.type === 'rectangle' && pastedRect.strokeWidth === 2 && pastedRect.strokeColor === marker.strokeColor, JSON.stringify(pastedRect && [pastedRect.strokeWidth, pastedRect.strokeColor, marker.strokeWidth]));
      check('the shapes\' next width from a highlight\'s style is one of 1, 2, 4, and so is the saved one', [1, 2, 4].includes(next.strokeWidth) && [1, 2, 4].includes(saved && saved.strokeWidth), JSON.stringify([next.strokeWidth, saved && saved.strokeWidth]));
      await key('Escape');
    }
    // Saved: the file holds the highlights.
    check('the saved drawing holds the highlights', (await sceneFile()).elements.filter((e) => e.type === 'highlight').length === 5);
    await key('Escape');
  }

  // ---- fill (bucket) ----
  if (part(2)) {
    const fresh = async () => {
      stub.msgResponse = 1;
      await menuCmd('new'); await key('Escape');
      await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
      if (await js(`window.__konaiDebug.state.toolLocked`)) await key('q');
    };
    await fresh();
    const setEl = (id, patch) => js(`(() => { const s = window.__konaiDebug.state; s.elements = s.elements.map((e) => e.id === ${JSON.stringify(id)} ? { ...e, ...${JSON.stringify(patch)} } : e); window.__konaiDebug.select([]); })()`);
    const bmp = (img) => (img && !img.isEmpty() ? { w: img.getSize().width, h: img.getSize().height, b: img.toBitmap() } : null);
    const at = (m, x, y) => { const i = (Math.round(y) * m.w + Math.round(x)) * 4; return [m.b[i + 2], m.b[i + 1], m.b[i]]; };
    const dist = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
    const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    const WHITE = [255, 255, 255];
    const shot = async () => bmp(await picture());
    const exportTo = async (name) => {
      const p = path.join(profile, name);
      stub.nextSave = { canceled: false, filePath: p };
      await menuCmd('exportPng');
      return fs.existsSync(p) ? bmp(nativeImage.createFromPath(p)) : null;
    };
    const tool = () => js(`window.__konaiDebug.state.tool`);
    const fillStyle = () => js(`JSON.stringify(window.__konaiDebug.state.currentFillStyle)`);
    const toastText = () => js(`document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent`);
    const clearToast = () => js(`document.getElementById('toast').hidden = true`);
    const get = async (id) => (await els()).find((e) => e.id === id);
    const nFills = async (id) => ((await get(id))?.fills ?? []).length;
    const bucket = async (x, y, modifiers = []) => {
      wc.sendInputEvent({ type: 'mouseMove', x, y, modifiers });
      wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1, modifiers });
      wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1, modifiers });
      await sleep(300);
    };
    // How long a fill takes is measured as the processor time the page's process used, not as the time that
    // passed: on a busy machine the page is kept waiting (a fill of 56 ms was measured at 174 and 478 ms, over
    // its limit of 150), while the work itself takes it no longer. The limits are the ones there were, so a
    // fill grown slow is still found. Where the system does not tell the processor time (looked at once, with
    // work whose length is known: see wait.cjs), the time that passed is taken as before.
    const cpuTold = await cpuIsTold();
    console.log(`ok   (fill: times are ${cpuTold ? 'the processor time of the page\'s process' : 'the time that passed: this system does not tell the processor time of the page\'s process'})`);
    /** A click with the fill tool sent straight to the canvas, handled before this returns; how long the page took over it: `ms` is what the limits are for, `said` both times for the log. */
    const timedBucket = async (x, y) => {
      // What was changed before is drawn first: a fill reads the canvas, and one begun with a redraw still to come
      // (of the fill before, at three device pixels) was timed with that redraw in it.
      await frames();
      const heldBefore = await heldUp();
      const from = pageCpu();
      const passed = await js(`(() => { const c = document.getElementById('canvas'); const t = performance.now(); c.dispatchEvent(new PointerEvent('pointerdown', { clientX: ${x}, clientY: ${y}, button: 0, buttons: 1, pointerId: 1, bubbles: true })); const ms = performance.now() - t; c.dispatchEvent(new PointerEvent('pointerup', { clientX: ${x}, clientY: ${y}, button: 0, pointerId: 1, bubbles: true })); return ms; })()`);
      const cpu = pageCpu() - from;
      // The processor time is counted in steps of 10 to 16 ms and for the whole process: never more than the time that passed is taken.
      const took = cpuTold && Number.isFinite(cpu) ? Math.min(cpu, passed) : passed;
      // On a busy machine the processor time grows too (a processor shared with others): the time is given for a
      // quiet machine, by how many times slower the page is just now (1 on a quiet one. See heldUp in wait.cjs).
      const held = Math.max(heldBefore, await heldUp());
      const ms = took / held;
      return { ms, said: `${Math.round(ms)} ms; ${Math.round(passed)} ms passed, ${Math.round(cpu)} ms of processor time, the page ${Math.round(held * 100) / 100} times as slow as on a quiet machine` };
    };
    /** Points round an ellipse, from angle a0 to a1 (radians), the end point included. */
    const arc = (cx, cy, rx, ry, a0, a1) => { const p = []; for (let a = a0; a < a1; a += 0.08) p.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]); p.push([cx + Math.cos(a1) * rx, cy + Math.sin(a1) * ry]); return p; };
    const loopAt = (cx, cy, rx, ry) => arc(cx, cy, rx, ry, -Math.PI / 2, Math.PI * 1.5 + 0.3);
    /** The ratio box of a fill's outer ring. */
    const ringBox = (f) => { const r = f.rings[0]; const xs = r.map((p) => p[0]), ys = r.map((p) => p[1]); return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; };
    const isColour = (m, x, y, c) => dist(at(m, x, y), rgb(c)) <= 4;
    /** The selection frame of one element, on screen, with nothing left selected. */
    const frameOf = (id) => js(`(() => { window.__konaiDebug.select([${JSON.stringify(id)}]); const f = window.__konaiDebug.frameOnScreen(); window.__konaiDebug.select([]); return f; })()`);

    // G picks the tool; the panel shows the fill colours and the tolerance.
    await key('g');
    check('fill: G picks the fill tool, with no toolbar button of its own', await tool() === 'fill' && await js(`!document.querySelector('#toolbar [data-tool=fill]')`));
    check('fill: the panel shows the colour row (five colours and the colour button) and 許容差 小・中・大', await js(`(() => { const p = document.getElementById('style-panel'); const shown = [...p.querySelectorAll('section')].filter((s) => !s.hidden).map((s) => s.dataset.section).join(); const row = p.querySelector('.swatches[data-palette~="fill"]'); const others = [...p.querySelectorAll('.swatches[data-prop="strokeColor"]')].filter((r) => r !== row && !r.hidden).length; return !p.hidden && shown === 'strokeColor,tolerance' && !!row && !row.hidden && others === 0 && row.querySelectorAll('button').length === 5 && p.querySelector('[data-picker="strokeColor"]').getClientRects().length > 0 && [...p.querySelectorAll('[data-prop="tolerance"] button')].map((b) => b.dataset.value + b.textContent).join() === '16小,32中,64大'; })()`));
    {
      const cur = await js(`getComputedStyle(document.getElementById('canvas')).cursor`);
      check('fill: the fill tool has a cursor of its own, drawn by the page', /^url\("data:image\/svg\+xml,.+"\) \d+ \d+, crosshair$/.test(cur) && !cur.includes(encodeURIComponent('M12 3v18M3 12h18')), cur.slice(0, 60));
    }
    check('fill: the next fill style came back from the restart', await fillStyle() === '{"color":"#69db7c","tolerance":64}', await fillStyle());
    await click('[data-palette~="fill"] [data-value="#4dabf7"]'); await click('[data-prop="tolerance"] [data-value="32"]'); await sleep(150);
    check('fill: a colour and 中 picked are the next fill and are saved', await fillStyle() === '{"color":"#4dabf7","tolerance":32}' && JSON.stringify((await prefsWritten()).currentFillStyle) === '{"color":"#4dabf7","tolerance":32}' && await js(`document.querySelector('[data-prop="tolerance"] [data-value="32"]').getAttribute('aria-pressed')`) === 'true');
    const BLUE = '#4dabf7', RED = '#ff8787', GREEN = '#69db7c';

    // A closed pen loop: the inside is filled up to the line.
    await key('p');
    await click('[data-prop="strokeWidth"][data-palette~="shape"] [data-value="2"]');
    await drag(loopAt(500, 350, 120, 70));
    const loop = (await els()).at(-1);
    await key('g');
    const undoBefore = await js(`window.__konaiDebug.history.canUndo()`);
    const loopMs = await timedBucket(500, 350);
    let L = await get(loop.id);
    check('fill: a click inside a closed pen loop fills it, in the next colour', loop.type === 'freedraw' && L.fills?.length === 1 && L.fills[0].color === BLUE && L.fills[0].rings[0].length >= 8, JSON.stringify(L && L.fills && L.fills.map((f) => [f.color, f.rings.length, f.rings[0].length])));
    check(`fill: one fill of a 1280×800 view takes well under a second (${Math.round(loopMs.ms)} ms)`, loopMs.ms < 1000, loopMs.said);
    check('fill: without the lock the tool stays the fill, to fill on', await tool() === 'fill');
    await key('Escape');
    check('fill: Esc goes back to the selection tool', await tool() === 'selection');
    {
      const m = await shot();
      let inside = 0, coloured = 0;
      for (let x = 500; x <= 614; x += 2) { inside++; if (isColour(m, x, 350, BLUE)) coloured++; }
      check('fill: on screen the loop is the fill colour right up to the line', inside > 50 && coloured === inside && isColour(m, 500, 350 - 64, BLUE), `${coloured}/${inside} ${JSON.stringify(at(m, 614, 350))}`);
      check('fill: outside the loop stays white', dist(at(m, 500 + 132, 350), WHITE) <= 2 && dist(at(m, 500, 350 + 80), WHITE) <= 2);
    }
    const loopFills = JSON.stringify(L.fills);
    // A filled pen loop is picked by pressing inside its fill; moving it moves the fill.
    await drag([[500, 350], [540, 370], [600, 400]]);
    L = await get(loop.id);
    check('fill: pressing inside a filled loop selects it and drags it', Math.abs(L.x - loop.x - 100) < 1e-6 && Math.abs(L.y - loop.y - 50) < 1e-6 && JSON.stringify(L.fills) === loopFills, JSON.stringify([L.x - loop.x, L.y - loop.y]));
    await key('Escape');
    {
      const m = await shot();
      check('fill: the fill moved with the loop', isColour(m, 600, 400, BLUE) && isColour(m, 600 + 110, 400, BLUE) && dist(at(m, 500, 350), WHITE) <= 2);
    }
    // Resized from its corner: the fill stretches with it.
    await js(`window.__konaiDebug.select([${JSON.stringify(loop.id)}])`); await sleep(100);
    {
      const f = await js(`window.__konaiDebug.frameOnScreen()`);
      const [hx, hy] = f.handles.se;
      await drag([[hx, hy], [hx + 50, hy + 30], [hx + 100, hy + 60]]);
      await key('Escape');
      const f2 = await frameOf(loop.id);
      const [cx, cy] = f2.center, a = f2.box.width / 2, b = f2.box.height / 2;
      const m = await shot();
      const g = (await get(loop.id));
      check('fill: the fill stretches with the loop', Math.abs(f2.box.width - f.box.width - 100) < 1 && JSON.stringify(g.fills) === loopFills && isColour(m, cx, cy, BLUE) && isColour(m, cx + a * 0.9, cy, BLUE) && dist(at(m, cx + a + 6, cy), WHITE) <= 2 && isColour(m, cx, cy + b * 0.88, BLUE), JSON.stringify([f2.box, at(m, cx + a * 0.9, cy), at(m, cx + a + 6, cy)]));
    }
    // Turned 90° (Shift snaps): the long side now runs down.
    await js(`window.__konaiDebug.select([${JSON.stringify(loop.id)}])`); await sleep(100);
    {
      const f = await js(`window.__konaiDebug.frameOnScreen()`);
      const [rx, ry] = f.rotation, [cx, cy] = f.center;
      const d = Math.hypot(rx - cx, ry - cy);
      const path90 = []; for (let a = 0; a <= 1; a += 0.1) { const t = -Math.PI / 2 + a * Math.PI / 2; path90.push([cx + Math.cos(t) * d, cy + Math.sin(t) * d]); }
      await drag(path90, ['shift']);
      await key('Escape');
      const g = await get(loop.id);
      const a = f.box.width / 2, b = f.box.height / 2;
      const m = await shot();
      check('fill: the fill turns with the loop', Math.abs(g.angle - Math.PI / 2) < 1e-6 && isColour(m, cx, cy + a * 0.9, BLUE) && dist(at(m, cx, cy + a + 6), WHITE) <= 2 && isColour(m, cx + b * 0.85, cy, BLUE) && dist(at(m, cx + b + 6, cy), WHITE) <= 2, JSON.stringify([g.angle, at(m, cx, cy + a * 0.9), at(m, cx + b + 6, cy)]));
    }
    // Turned and then resized along its own long side: still on the loop.
    await js(`window.__konaiDebug.select([${JSON.stringify(loop.id)}])`); await sleep(100);
    {
      const f = await js(`window.__konaiDebug.frameOnScreen()`);
      const [hx, hy] = f.handles.e;
      await drag([[hx, hy], [hx, hy + 30], [hx, hy + 60]]);
      await key('Escape');
      const f2 = await frameOf(loop.id);
      const [cx, cy] = f2.center, a = f2.box.width / 2, b = f2.box.height / 2;
      const m = await shot();
      check('fill: turned and resized, the fill still lines up with the loop', Math.abs(f2.box.width - f.box.width - 60) < 1 && isColour(m, cx, cy, BLUE) && isColour(m, cx, cy + a * 0.9, BLUE) && dist(at(m, cx, cy + a + 6), WHITE) <= 2 && isColour(m, cx + b * 0.85, cy, BLUE) && dist(at(m, cx + b + 6, cy), WHITE) <= 2, JSON.stringify([f.box, f2.box, at(m, cx, cy + a * 0.9), at(m, cx, cy + a + 6), at(m, cx + b * 0.85, cy)]));
    }
    // Duplicate and copy-paste carry the fill.
    await js(`window.__konaiDebug.select([${JSON.stringify(loop.id)}])`); await sleep(100);
    await key('d', ['control']); await sleep(150);
    const dupLoop = (await els()).at(-1);
    await key('c', ['control']); await sleep(150); mouse('mouseMove', 300, 300); await key('v', ['control']); await sleep(400);
    const pastedLoop = (await els()).at(-1);
    check('fill: duplicate and paste keep the fill', dupLoop.id !== loop.id && pastedLoop.id !== dupLoop.id && JSON.stringify(dupLoop.fills.map((f) => [f.color, f.rings])) === JSON.stringify(JSON.parse(loopFills).map((f) => [f.color, f.rings])) && JSON.stringify(pastedLoop.fills?.map((f) => f.rings)) === JSON.stringify(dupLoop.fills.map((f) => f.rings)));
    // The pasted copy goes again (so no two fills overlap), and the duplicate moves clear of the original.
    await key('z', ['control']); await sleep(150);
    await setEl(dupLoop.id, { x: dupLoop.x - 400 });
    {
      const f = await frameOf(dupLoop.id);
      const m = await shot();
      check('fill: the copy shows its own fill where it is', isColour(m, f.center[0], f.center[1], BLUE), JSON.stringify(at(m, f.center[0], f.center[1])));
    }

    // Gaps: a small one (about 3 screen px between the lines) does not leak; a big one is refused.
    await fresh();
    await key('p');
    const gapLoop = (cx, cy, r, gap) => arc(cx, cy, r, r, -Math.PI / 2 + gap / 2 / r, Math.PI * 1.5 - gap / 2 / r);
    await drag(gapLoop(350, 350, 70, 6));
    const small = (await els()).at(-1);
    await drag(gapLoop(750, 350, 70, 40));
    const big = (await els()).at(-1);
    await key('g'); await clearToast();
    await bucket(350, 350);
    {
      const s = await get(small.id);
      const b = s.fills?.[0] && ringBox(s.fills[0]);
      check('fill: a loop with a small gap fills without leaking', !!b && b.x0 > -0.05 && b.x1 < 1.05 && b.y0 > -0.05 && b.y1 < 1.05 && await toastText() === '', JSON.stringify(b));
    }
    await key('g'); await clearToast();
    const openMs = await timedBucket(750, 350);
    check('fill: a loop with a big gap is not filled and says why', await nFills(big.id) === 0 && await toastText() === '線で囲まれていないため塗れません' && await tool() === 'fill', await toastText());
    check(`fill: a region running to the edge of the view is refused quickly (${Math.round(openMs.ms)} ms)`, openMs.ms < 1000, openMs.said);
    // Lines (no owner) closing a triangle: nothing to hold the fill.
    await clearToast();
    for (const [a, b] of [[[300, 560], [520, 560]], [[500, 575], [400, 420]], [[420, 420], [290, 575]]]) {
      await key('l'); await drag([a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], b]);
    }
    const allBefore = JSON.stringify(await els());
    await key('g'); await clearToast();
    await bucket(405, 530);
    check('fill: a region closed only by lines says to click inside a shape', JSON.stringify(await els()) === allBefore && await toastText() === '塗れる図形の中をクリックしてください', await toastText());

    // A PNG icon (black outline, white inside, transparent round it), parted in two by a black bar.
    await fresh();
    const iconPng = `await new Promise((ok) => { const c = document.createElement('canvas'); c.width = 160; c.height = 120; const g = c.getContext('2d'); g.fillStyle = '#ffffff'; g.strokeStyle = '#000000'; g.lineWidth = 6; g.beginPath(); g.roundRect(10, 10, 140, 100, 16); g.fill(); g.stroke(); g.beginPath(); g.moveTo(80, 10); g.lineTo(80, 110); g.stroke(); c.toBlob((b) => ok(new File([b], 'icon.png', { type: 'image/png' }))); })`;
    await pasteIn(iconPng);
    const icon = (await els()).at(-1);
    await key('Escape');
    const ix = icon.x, iy = icon.y;
    await key('q');
    await key('g');
    await bucket(ix + 45, iy + 60);
    check('fill: with the lock on the fill tool stays picked', await tool() === 'fill');
    await click('[data-palette~="fill"] [data-value="#ff8787"]'); await sleep(100);
    await bucket(ix + 115, iy + 60);
    await key('q');
    let I = await get(icon.id);
    check('fill: an icon\'s two white parts take two fills of their own colours', icon.type === 'image' && icon.width === 160 && I.fills?.length === 2 && I.fills[0].color === BLUE && I.fills[1].color === RED, JSON.stringify(I && I.fills && I.fills.map((f) => [f.color, ringBox(f)])));
    {
      const m = await shot();
      check('fill: on screen the white parts are coloured and the black outline stays black', isColour(m, ix + 45, iy + 60, BLUE) && isColour(m, ix + 17, iy + 60, BLUE) && isColour(m, ix + 115, iy + 60, RED) && dist(at(m, ix + 80, iy + 60), [0, 0, 0]) <= 12 && dist(at(m, ix + 10, iy + 60), [0, 0, 0]) <= 12 && dist(at(m, ix + 150, iy + 60), [0, 0, 0]) <= 12 && dist(at(m, ix + 2, iy + 2), WHITE) <= 2, JSON.stringify([at(m, ix + 17, iy + 60), at(m, ix + 80, iy + 60), at(m, ix + 10, iy + 60)]));
    }
    // Recolour and remove, each one undo step.
    await key('g');
    await click('[data-palette~="fill"] [data-value="#69db7c"]'); await sleep(100);
    await bucket(ix + 45, iy + 60);
    I = await get(icon.id);
    check('fill: clicking a fill again gives it the new colour, no new fill', I.fills.length === 2 && I.fills[0].color === GREEN && I.fills[1].color === RED);
    await key('z', ['control']); await sleep(150);
    check('fill: undo puts the old colour back', (await get(icon.id)).fills[0].color === BLUE);
    await key('g');
    await bucket(ix + 115, iy + 60, ['shift']);
    I = await get(icon.id);
    check('fill: Shift+click takes the fill away', I.fills.length === 1 && I.fills[0].color === BLUE);
    await key('z', ['control']); await sleep(150);
    check('fill: undo brings it back', (await get(icon.id)).fills.length === 2 && (await get(icon.id)).fills[1].color === RED);
    // The export and the selection's PNG look like the screen.
    {
      const m = await shot();
      const png = await exportTo('fill-icon.png');
      const pAt = (x, y) => at(png, (x - ix + 10) * 2, (y - iy + 10) * 2);
      check('fill: the PNG export shows the fills as the screen does', !!png && dist(pAt(ix + 45, iy + 60), at(m, ix + 45, iy + 60)) <= 3 && dist(pAt(ix + 115, iy + 60), at(m, ix + 115, iy + 60)) <= 3 && dist(pAt(ix + 80, iy + 60), [0, 0, 0]) <= 12, JSON.stringify(png && [pAt(ix + 45, iy + 60), at(m, ix + 45, iy + 60), pAt(ix + 80, iy + 60)]));
      await key('v');
      await js(`window.__konaiDebug.select([${JSON.stringify(icon.id)}])`); await sleep(100);
      const p = path.join(profile, 'fill-sel.png');
      stub.nextSave = { canceled: false, filePath: p };
      await rightClick(ix + 45, iy + 60); await pick('savePng');
      await until('the selection\'s PNG to be written whole', () => wholePng(p));
      const sel = fs.existsSync(p) ? bmp(nativeImage.createFromPath(p)) : null;
      check('fill: the selection\'s PNG is the same picture', !!sel && !!png && sel.w === png.w && sel.h === png.h && sel.b.equals(png.b));
      await key('Escape');
    }
    // The eyedropper reads the fill as the screen shows it.
    await key('g');
    await click('[data-picker="strokeColor"]'); await sleep(150); await click('#color-eyedropper'); await sleep(150);
    mouse('mouseMove', ix + 115, iy + 60); await pointerAt(ix + 115, iy + 60); await sleep(250);
    {
      const dropped = await js(`document.querySelector('#eyedropper-label .cp-hex').textContent`);
      await key('Escape'); await sleep(100);
      check('fill: the eyedropper sees the fill colour', dropped === RED, dropped);
    }
    // Resized, the icon's fills follow.
    await setEl(icon.id, { width: 240, height: 180 });
    {
      const m = await shot();
      check('fill: the fills follow a resized icon', isColour(m, ix + 45 * 1.5, iy + 60 * 1.5, BLUE) && isColour(m, ix + 115 * 1.5, iy + 60 * 1.5, RED) && dist(at(m, ix + 120, iy + 90), [0, 0, 0]) <= 12, JSON.stringify([at(m, ix + 67, iy + 90), at(m, ix + 120, iy + 90)]));
    }
    // Saved and opened again: the same fills.
    {
      const before = JSON.stringify((await get(icon.id)).fills);
      const p = path.join(profile, 'fill.konai');
      stub.nextSave = { canceled: false, filePath: p };
      await menuCmd('saveAs');
      const saved = JSON.parse(fs.readFileSync(p, 'utf8')).elements.find((e) => e.id === icon.id);
      await menuCmd('new');
      stub.nextOpen = { canceled: false, filePaths: [p] };
      await menuCmd('open');
      const back = await get(icon.id);
      const m = await shot();
      check('fill: saved and opened again, the fills are the same', !!saved && JSON.stringify(saved.fills) === before && !!back && JSON.stringify(back.fills) === before && isColour(m, ix + 45 * 1.5, iy + 60 * 1.5, BLUE), JSON.stringify(back && back.fills && back.fills.length));
    }

    // A loop drawn over a screenshot: the fill goes to the loop, not the picture.
    await fresh();
    await pasteIn(pngFile(1000, 600));
    const shotEl = (await els()).at(-1);
    await key('Escape');
    await key('p');
    await click('[data-prop="strokeColor"][data-palette~="shape"] [data-value="#1e1e1e"]');
    await drag(loopAt(640, 400, 110, 80));
    const overLoop = (await els()).at(-1);
    await key('g');
    await bucket(640, 400);
    check('fill: a loop over a screenshot holds its fill, the screenshot none', shotEl.type === 'image' && shotEl.width === 1000 && await nFills(overLoop.id) === 1 && await nFills(shotEl.id) === 0, JSON.stringify([await nFills(overLoop.id), await nFills(shotEl.id)]));

    // A hatched rectangle: its whole inside is filled, hatching or not under the click.
    await fresh();
    await key('r'); await drag([[400, 250], [550, 350], [700, 450]]);
    const hatched = (await els()).at(-1);
    await setEl(hatched.id, { backgroundColor: '#ffc9c9', fillStyle: 'hachure', roughness: 1, strokeColor: '#1e1e1e', strokeWidth: 2 });
    await key('g');
    await bucket(550, 350);
    {
      const h = await get(hatched.id);
      const b = h.fills?.[0] && ringBox(h.fills[0]);
      check('fill: a hatched rectangle fills its whole inside', h.fills?.length === 1 && !!b && b.x0 < 0.04 && b.x1 > 0.96 && b.y0 < 0.06 && b.y1 > 0.94, JSON.stringify(b));
    }

    // A big, sharp view (a 1280×800 window at three device pixels per CSS px): a fill and a refusal stay quick.
    await fresh();
    await key('p');
    await drag(loopAt(640, 400, 220, 160));
    const bigLoop = (await els()).at(-1);
    await js(`(() => { window.__konaiDpr = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio'); Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => 3 }); window.dispatchEvent(new Event('resize')); })()`);
    await sleep(200);
    await key('g'); await clearToast();
    const sharpMs = await timedBucket(640, 400);
    await key('g'); await clearToast();
    const sharpOpenMs = await timedBucket(1000, 700);
    const sharpToast = await toastText();
    await js(`(() => { const d = window.__konaiDpr; if (d) Object.defineProperty(window, 'devicePixelRatio', d); else delete window.devicePixelRatio; window.dispatchEvent(new Event('resize')); })()`);
    await sleep(200);
    {
      const g = await get(bigLoop.id);
      const b = g.fills?.[0] && ringBox(g.fills[0]);
      check(`fill: at 3× device pixels a fill takes under 700 ms (${Math.round(sharpMs.ms)} ms) and still reaches the line`, sharpMs.ms < 700 && g.fills?.length === 1 && !!b && b.x0 < 0.05 && b.x1 > 0.95 && b.y0 < 0.05 && b.y1 > 0.95, `${sharpMs.said} ${JSON.stringify(b)}`);
      check(`fill: at 3× device pixels an open region is refused in under 150 ms (${Math.round(sharpOpenMs.ms)} ms)`, sharpOpenMs.ms < 150 && sharpToast === '線で囲まれていないため塗れません', `${sharpOpenMs.said} ${sharpToast}`);
    }
    await key('Escape');

    // The eraser passing through a filled loop's inside leaves it; across its line it takes it.
    await key('g'); await clearToast();
    await bucket(640, 400);
    check('fill: (eraser) the loop is filled first', await nFills(bigLoop.id) === 1);
    await key('e'); await drag([[560, 400], [600, 390], [640, 400], [680, 410], [720, 400]]); await key('Escape');
    check('fill: the eraser passing through a filled loop\'s inside leaves the loop', !!(await get(bigLoop.id)));
    await key('e'); await drag([[640, 220], [640, 240], [640, 260]]); await key('Escape');
    check('fill: the eraser across the filled loop\'s line takes it', !(await get(bigLoop.id)));

    // A rough rectangle drawn on a screenshot: its wobble may poke the region past its box, yet the fill is its own.
    await fresh();
    await pasteIn(pngFile(1000, 600));
    const under = (await els()).at(-1);
    await key('Escape');
    const SHOT = '#1971c2';
    const roughOk = [];
    // Zoomed in, the gap closing is under a scene unit while the wobble is not, so the region can reach past the box.
    await js(`(() => { window.__konaiDebug.state.view = { zoom: 2.5, scrollX: ${-under.x - 20}, scrollY: ${-under.y - 20} }; })()`);
    await key('r'); await drag([[250, 200], [600, 420], [1000, 650]]);
    const rr = (await els()).at(-1);
    check('fill: (rough) a rectangle is drawn over the screenshot', rr.type === 'rectangle', rr.type);
    for (const roughness of [1, 2]) for (let seed = 8; seed >= 1; seed--) {
      await setEl(rr.id, { roughness, strokeWidth: 1, strokeStyle: 'solid', strokeColor: '#1e1e1e', backgroundColor: 'transparent', seed, fills: [] });
      await key('g'); await clearToast();
      await bucket(620, 420);
      roughOk.push([roughness, seed, await nFills(rr.id), await nFills(under.id)]);
      await setEl(under.id, { fills: [] });
    }
    check('fill: rough rectangles over a screenshot (zoomed in) hold their fills, the screenshot none', roughOk.every(([, , r, u]) => r === 1 && u === 0), JSON.stringify(roughOk));
    {
      const before = await frameOf(rr.id);
      const color = (await get(rr.id)).fills?.[0]?.color ?? BLUE;
      await setEl(rr.id, { y: rr.y + 100 });
      const after = await frameOf(rr.id);
      const m = await shot();
      const mul = rgb(SHOT).map((c, k) => Math.round((c * rgb(color)[k]) / 255));
      check('fill: the rough rectangle\'s fill follows it when moved', dist(at(m, before.center[0], before.center[1] - 150), rgb(SHOT)) <= 4 && dist(at(m, after.center[0], after.center[1]), mul) <= 6, JSON.stringify([at(m, before.center[0], before.center[1] - 150), at(m, after.center[0], after.center[1]), mul]));
    }

    // Dashed and dotted outlines: their gaps are wider than the gap closing, yet they fill.
    await fresh();
    await key('r'); await drag([[300, 250], [380, 320], [460, 400]]);
    const dashed = (await els()).at(-1);
    await setEl(dashed.id, { strokeStyle: 'dashed', roughness: 0, strokeWidth: 1, backgroundColor: 'transparent' });
    await key('p'); await drag(loopAt(800, 330, 100, 70));
    const dotted = (await els()).at(-1);
    await setEl(dotted.id, { strokeStyle: 'dotted', strokeWidth: 1 });
    await key('g'); await clearToast();
    await bucket(380, 325);
    const dashedToast = await toastText();
    await key('g'); await clearToast();
    await bucket(800, 330);
    const dottedToast = await toastText();
    {
      const d = await get(dashed.id), p = await get(dotted.id);
      const db = d.fills?.[0] && ringBox(d.fills[0]), pb = p.fills?.[0] && ringBox(p.fills[0]);
      check('fill: a dashed rectangle fills inside its outline', dashedToast === '' && d.fills?.length === 1 && !!db && db.x0 > -0.05 && db.x1 < 1.05 && db.y0 > -0.05 && db.y1 < 1.05, `${dashedToast} ${JSON.stringify(db)}`);
      check('fill: a dotted pen loop fills inside its line', dottedToast === '' && p.fills?.length === 1 && !!pb && pb.x0 > -0.05 && pb.x1 < 1.05 && pb.y0 > -0.05 && pb.y1 < 1.05, `${dottedToast} ${JSON.stringify(pb)}`);
    }

    await key('Escape');
  }

  // ---- freeshape ----
  if (part(2)) {
    const fresh = async () => {
      stub.msgResponse = 1;
      await menuCmd('new'); await key('Escape');
      await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
      if (await js(`window.__konaiDebug.state.toolLocked`)) await key('q');
    };
    const bmp = (img) => (img && !img.isEmpty() ? { w: img.getSize().width, h: img.getSize().height, b: img.toBitmap() } : null);
    const at = (m, x, y) => { const i = (Math.round(y) * m.w + Math.round(x)) * 4; return [m.b[i + 2], m.b[i + 1], m.b[i]]; };
    const shot = async () => bmp(await picture());
    const get = async (id) => (await els()).find((e) => e.id === id);
    const S = () => js(`(() => { const s = window.__konaiDebug.state; return { tool: s.tool, lastShape: s.lastShape }; })()`);
    const toastText = () => js(`document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent`);
    const clearToast = () => js(`document.getElementById('toast').hidden = true`);
    const pickFreeshape = async () => { await click('#shape-menu-button'); await sleep(200); await click('#shape-menu [data-item=freeshape]'); await sleep(200); };
    /** The corners joined by points at most `step` apart, as a hand would trace them. */
    const trace = (vs, step = 8) => {
      const out = [vs[0]];
      for (let i = 1; i < vs.length; i++) {
        const [ax, ay] = vs[i - 1], [bx, by] = vs[i];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
        for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
      }
      return out;
    };
    /** A U, its notch (x 480..560, y 250..420) outside it, moved by dx, dy; let go 12 pixels below the start. */
    const cupAt = (dx = 0, dy = 0) => trace([[400, 250], [480, 250], [480, 420], [560, 420], [560, 250], [640, 250], [640, 520], [400, 520], [400, 262]].map(([x, y]) => [x + dx, y + dy]));
    /** Pixels in the box (step 1) that are the light pink of the hatching, faded or not, and not white. */
    const pinkIn = (m, x0, y0, x1, y1, k = 1) => {
      let n = 0;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const [r, g, b] = at(m, x * k, y * k); if (r >= 235 && r - g >= 15 && g >= 180 && Math.abs(g - b) <= 12) n++; }
      return n;
    };
    const blueish = ([r, , b]) => b - r >= 80;
    const PINK = '#ffc9c9';

    await fresh();
    // Picked from the shapes list: the tool and the button's shape, with a picture of its own.
    await click('#shape-menu-button'); await sleep(200);
    const item = await js(`(() => { const b = document.querySelector('#shape-menu [data-item=freeshape]'); const own = document.querySelector('#shape-button svg[data-shape=freeshape]'); return !!b && !!b.querySelector('svg') && !!own && b.textContent.includes('自由図形'); })()`);
    await click('#shape-menu [data-item=freeshape]'); await sleep(300);
    const shownIcon = await js(`[...document.querySelectorAll('#shape-button svg[data-shape]')].filter((v) => getComputedStyle(v).display !== 'none').map((v) => v.dataset.shape).join()`);
    check('freeshape: picked from the shapes list (自由図形, its own picture) it is the tool and the button\'s shape, saved', item && JSON.stringify(await S()) === '{"tool":"freeshape","lastShape":"freeshape"}' && shownIcon === 'freeshape' && (await prefsFile()).lastShape === 'freeshape', `${item} ${shownIcon} ${JSON.stringify(await S())}`);
    const rows = (await js(`[...document.querySelectorAll('#style-panel section')].filter((s) => !s.hidden).map((s) => s.dataset.section).join()`)).split(',').filter((r) => r !== 'fillStyle').join();
    check('freeshape: the panel has a rectangle\'s rows without 角, and 形', rows === 'strokeColor,backgroundColor,strokeWidth,strokeStyle,roughness,form,opacity', rows);
    await click('[data-prop="strokeColor"][data-palette~="shape"] [data-value="#1e1e1e"]');
    await click('[data-prop="backgroundColor"][data-palette="shape"] [data-value="#ffc9c9"]');
    await click('[data-prop="fillStyle"] [data-value="hachure"]');
    await click('[data-prop="strokeWidth"][data-palette~="shape"] [data-value="2"]');
    check('freeshape: its style is the shapes\' next style', await js(`(() => { const c = window.__konaiDebug.state.currentStyle; return c.backgroundColor === '#ffc9c9' && c.fillStyle === 'hachure'; })()`));

    // A drag under 3 pixels makes nothing and says nothing; let go far from the start, nothing and a toast.
    const n0 = (await els()).length;
    await clearToast();
    await drag([[300, 300], [301, 301], [302, 300]]);
    check('freeshape: a drag under 3 pixels makes nothing and says nothing', (await els()).length === n0 && await toastText() === '' && (await S()).tool === 'freeshape');
    await drag(trace([[400, 250], [640, 250], [640, 520], [400, 520]]));
    check('freeshape: let go far from the start, nothing is made and a toast says why', (await els()).length === n0 && await toastText() === '描き始めの近くで離すと図形になります' && (await S()).tool === 'freeshape', await toastText());
    await clearToast();

    // Closed: a dented U, hatched inside only.
    await drag(cupAt());
    const F = (await els()).at(-1);
    check('freeshape: let go near the start, a closed freeshape is made, selected, and the tool hands back', (await els()).length === n0 + 1 && F.type === 'freeshape' && F.points.length > 20 && F.backgroundColor === PINK && F.fillStyle === 'hachure' && (await S()).tool === 'selection' && JSON.stringify(await selIds()) === JSON.stringify([F.id]) && await toastText() === '', JSON.stringify([F.type, (await S()).tool]));
    await key('Escape');
    {
      const m = await shot();
      const inside = pinkIn(m, 412, 265, 468, 505) + pinkIn(m, 572, 265, 628, 505);
      const notch = pinkIn(m, 492, 262, 548, 405);
      const outside = pinkIn(m, 655, 250, 760, 520) + pinkIn(m, 400, 535, 640, 580) + pinkIn(m, 300, 250, 385, 520);
      check('freeshape: the hatching is drawn inside the outline only, not in its dent nor outside', inside > 200 && notch === 0 && outside === 0, JSON.stringify({ inside, notch, outside }));
      check('freeshape: its outline is drawn as a dark pen line, the side back to the start too', at(m, 640, 400).every((v) => v < 120) && at(m, 400, 400).every((v) => v < 120), JSON.stringify([at(m, 640, 400), at(m, 400, 400)]));
    }
    // A click inside selects it when it has a background; not in the dent.
    await clickAt(440, 400);
    const pickedInside = JSON.stringify(await selIds()) === JSON.stringify([F.id]);
    await key('Escape');
    await clickAt(520, 330);
    check('freeshape: with a background a click inside selects it, a click in its dent does not', pickedInside && (await selIds()).length === 0);

    // A see-through one: inside picks nothing, its outline picks it.
    await pickFreeshape();
    await click('[data-prop="backgroundColor"][data-palette="shape"] [data-value="transparent"]');
    await drag(trace([[850, 560], [1050, 560], [1050, 700], [850, 700], [850, 572]]));
    const T = (await els()).at(-1);
    await key('Escape');
    await clickAt(950, 630);
    const clearInside = (await selIds()).length === 0;
    await clickAt(950, 561);
    check('freeshape: see-through, a click inside picks nothing and one on its outline picks it', T.type === 'freeshape' && T.backgroundColor === 'transparent' && clearInside && JSON.stringify(await selIds()) === JSON.stringify([T.id]));
    await key('Escape');

    // A rectangle inside it moves alone; the freeshape moves alone too.
    await key('r');
    await click('[data-prop="backgroundColor"][data-palette="shape"] [data-value="#ffc9c9"]');
    await drag([[415, 440], [440, 470], [465, 500]]);
    const Rc = (await els()).at(-1);
    await drag([[440, 470], [440, 450], [440, 430]]);
    const r1 = await get(Rc.id), f1 = await get(F.id);
    check('freeshape: moving a rectangle inside it leaves the freeshape where it is', Rc.type === 'rectangle' && r1.y === Rc.y - 40 && JSON.stringify(f1) === JSON.stringify(F), JSON.stringify([r1.y - Rc.y]));
    await drag([[600, 480], [600, 500], [600, 520]]);
    const r2 = await get(Rc.id), f2 = await get(F.id);
    check('freeshape: moving the freeshape leaves the rectangle inside it where it is', f2.y === F.y + 40 && f2.x === F.x && JSON.stringify(f2.points) === JSON.stringify(F.points) && JSON.stringify(r2) === JSON.stringify(r1) && JSON.stringify(await selIds()) === JSON.stringify([F.id]), JSON.stringify([f2.y - F.y]));
    await key('Escape');

    // An arrow drawn onto it connects to its box and follows it.
    await key('a'); await drag([[820, 420], [740, 420], [645, 420]]);
    let K = (await els()).at(-1);
    const tipOf = (k) => [k.x + k.points.at(-1)[0], k.y + k.points.at(-1)[1]];
    const boxOf = (e) => { const xs = e.points.map((p) => e.x + p[0]), ys = e.points.map((p) => e.y + p[1]); return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; };
    const onRight = (e, p) => { const b = boxOf(e); return Math.abs(p[0] - (b.x1 + 4)) <= 1 && p[1] >= b.y0 && p[1] <= b.y1; };
    check('freeshape: an arrow drawn onto it connects at its box', K.type === 'arrow' && K.endBinding?.elementId === F.id && onRight(await get(F.id), tipOf(K)), JSON.stringify([K.endBinding, tipOf(K)]));
    await key('Escape');
    await drag([[520, 530], [520, 500], [520, 470]]);
    const f3 = await get(F.id);
    K = await get(K.id);
    check('freeshape: moving it brings the connected arrow along', f3.y === F.y - 20 && K.endBinding?.elementId === F.id && onRight(f3, tipOf(K)), JSON.stringify([f3.y - F.y, tipOf(K)]));
    await key('Escape');

    // The fill tool fills its inside (the hatching does not cut it up) and the fill follows it.
    await key('g');
    await click('[data-palette~="fill"] [data-value="#4dabf7"]');
    await clearToast();
    await mouse('mouseMove', 600, 470);
    mouse('mouseDown', 600, 470); mouse('mouseUp', 600, 470); await sleep(400);
    const f4 = await get(F.id);
    const rb = f4.fills?.[0] && (() => { const r = f4.fills[0].rings[0]; const xs = r.map((p) => p[0]), ys = r.map((p) => p[1]); return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; })();
    check('freeshape: the fill tool fills its whole inside, held by the freeshape', await toastText() === '' && f4.fills?.length === 1 && f4.fills[0].color === '#4dabf7' && !!rb && rb.x0 < 0.05 && rb.x1 > 0.95 && rb.y0 < 0.05 && rb.y1 > 0.95 && !((await get(Rc.id)).fills ?? []).length, `${await toastText()} ${JSON.stringify(rb)}`);
    const fillsBefore = JSON.stringify(f4.fills);
    await key('Escape'); // the fill tool stays picked: back to the selection to move it
    await drag([[600, 470], [600, 450], [600, 430]]);
    await key('Escape');
    {
      const f5 = await get(F.id);
      const m = await shot();
      check('freeshape: the fill moves with it', f5.y === f4.y - 40 && JSON.stringify(f5.fills) === fillsBefore && blueish(at(m, 600, 430)) && blueish(at(m, 440, 300)) && !blueish(at(m, 600, 495)), JSON.stringify([at(m, 600, 430), at(m, 600, 495)]));
    }

    // ---- the circle: an ellipse kept as wide as high while it is drawn (issue #76) ----
    {
      await fresh();
      const shots = process.env.KONAI_SHOT_DIR;
      const save = async (name) => { if (shots) fs.writeFileSync(path.join(shots, name), (await wc.capturePage()).toPNG()); };
      await click('#shape-menu-button'); await sleep(200);
      await save('circle-menu.png');
      await click('#shape-menu [data-item=circle]'); await sleep(300);
      const look = await js(`(() => { const b = document.getElementById('shape-button'); return [[...b.querySelectorAll('svg[data-shape]')].filter((v) => getComputedStyle(v).display !== 'none').map((v) => v.dataset.shape).join(), b.dataset.tip, b.getAttribute('aria-pressed')]; })()`);
      check('circle: picked from the shapes list it is the tool and the button\'s shape, saved', JSON.stringify(await S()) === '{"tool":"circle","lastShape":"circle"}' && look.join() === 'circle,正円,true' && (await prefsFile()).lastShape === 'circle', JSON.stringify([await S(), look]));
      await clickAt(700, 300);
      check('circle: a click alone places nothing, as with the other shapes', (await els()).length === 0 && (await S()).tool === 'circle');
      // Held in the middle of a flat drag: what is shown is round already.
      mouse('mouseMove', 700, 300); mouse('mouseDown', 700, 300);
      wc.sendInputEvent({ type: 'mouseMove', x: 840, y: 340, button: 'left', modifiers: ['leftButtonDown'] }); await pointerAt(840, 340); await sleep(100);
      const held = await js(`(() => { const { el } = window.__konaiDebug.action(); return [el.type, el.x, el.y, el.width, el.height]; })()`);
      await save('circle-drag.png');
      mouse('mouseUp', 840, 340); await sleep(150);
      const C0 = (await els()).at(-1);
      check('circle: round while dragged and when let go, an ellipse like any other; then the selection tool', held.join() === 'ellipse,700,300,140,140' && [C0.type, C0.x, C0.y, C0.width, C0.height].join() === held.join() && !(await js(`window.__konaiDebug.sceneText()`)).includes('circle') && (await S()).tool === 'selection', JSON.stringify([held, C0]));
      // Locked, it goes on being the tool; the other three ways.
      await key('q');
      await click('#shape-button'); await sleep(150);
      await drag([[600, 300], [560, 340], [540, 400]]);
      await drag([[600, 620], [560, 600], [500, 580]]);
      await drag([[700, 620], [720, 600], [740, 530]]);
      const boxes = (await els()).slice(1).map((e) => [e.type, e.x, e.y, e.width, e.height].join());
      check('circle: with the lock on it stays the tool, and is round whichever way it is dragged', boxes.join(' ') === 'ellipse,500,300,100,100 ellipse,500,520,100,100 ellipse,700,530,90,90' && (await S()).tool === 'circle', boxes.join(' '));
      await key('q');
      // O is still the ellipse, as wide and high as it is dragged.
      await key('o');
      await drag([[300, 300], [350, 320], [420, 360]]);
      const E0 = (await els()).at(-1);
      check('circle: O still draws an ellipse of the size dragged', [E0.type, E0.width, E0.height].join() === 'ellipse,120,60' && (await S()).lastShape === 'ellipse', JSON.stringify([E0.type, E0.width, E0.height]));
      await save('circle-made.png');
    }

    // ---- the triangle, and what a freeshape stroke is taken for (issue #46) ----
    {
      await fresh();
      // The triangle from the shapes list: a rectangle drawn as one; its direction under the shapes.
      await click('#shape-menu-button'); await sleep(200);
      await click('#shape-menu [data-item=triangle]'); await sleep(300);
      await drag([[700, 200], [760, 250], [840, 320]]);
      const T0 = (await els()).at(-1);
      const rowShown = await js(`!document.getElementById('triangle-direction-row').hidden && !document.querySelector('#style-panel [data-section=shape]').hidden`);
      await click('#triangle-direction-row [data-direction=down]');
      const T1 = (await els()).at(-1);
      const pressedWay = await js(`[...document.querySelectorAll('#triangle-direction-row [aria-pressed=true]')].map((b) => b.dataset.direction).join()`);
      const triRows = await js(`[...document.querySelectorAll('#style-panel section')].filter((s) => !s.hidden).map((s) => s.dataset.section).join()`);
      check('triangle: its panel has no 角 (its corners are always sharp)', triRows.split(',').includes('roughness') && triRows.split(',').includes('shape') && !triRows.split(',').includes('rounded'), triRows);
      check('triangle: picked from the shapes list and dragged, a rectangle drawn as a triangle; 向き under 形 turns its point down', T0.type === 'rectangle' && T0.shape === 'triangle' && T0.width === 140 && T0.height === 120 && T0.direction === undefined && rowShown && T1.direction === 'down' && pressedWay === 'down' && (await S()).tool === 'selection', JSON.stringify([T0.type, T0.shape, T0.width, T0.height, rowShown, T1.direction, pressedWay]));

      // A hand triangle with the freeshape tool: a triangle facing as drawn; undo gives the shape as drawn.
      await fresh();
      await pickFreeshape(); await clearToast();
      await drag(trace([[500, 200], [660, 204], [582, 330], [503, 206]]));
      const made = (await els()).at(-1);
      await key('z', ['control']); await sleep(200);
      const undone = (await els()).at(-1);
      check('freeshape: three straight sides are a triangle facing as drawn (undo: the shape as drawn)', (await els()).length === 1 && made.type === 'rectangle' && made.shape === 'triangle' && made.direction === 'down' && Math.abs(made.width - 160) < 12 && Math.abs(made.height - 128) < 12 && undone.type === 'freeshape' && undone.id === made.id && await toastText() === '', JSON.stringify([made.type, made.shape, made.direction, made.width, made.height, undone.type]));

      // A straight open stroke: a line, and the tool stays; a ＜ on its end makes it an arrow.
      await fresh();
      await pickFreeshape(); await clearToast();
      await drag(trace([[300, 500], [520, 503]]));
      const L = (await els()).at(-1);
      const kept = (await S()).tool;
      await drag(trace([[496, 482], [521, 503], [497, 522]], 4));
      const A = (await els()).at(-1);
      check('freeshape: a straight open stroke is a line (the tool stays); a ＜ drawn on its end makes it an arrow', (await els()).length === 1 && L.type === 'line' && L.endArrowhead === null && kept === 'freeshape' && A.id === L.id && A.type === 'arrow' && A.endArrowhead === 'triangle' && (await S()).tool === 'selection' && await toastText() === '', JSON.stringify([L.type, kept, A.type, A.endArrowhead, (await S()).tool, await toastText()]));
      // A ＜ on the end that has its head already: nothing is made or changed, and nothing is said.
      await pickFreeshape(); await clearToast();
      await drag(trace([[496, 482], [521, 503], [497, 522]], 4));
      const A2 = (await els()).at(-1);
      check('freeshape: a ＜ drawn on an end that has its head makes nothing and says nothing', (await els()).length === 1 && JSON.stringify(A2) === JSON.stringify(A) && await toastText() === '', JSON.stringify([(await els()).length, await toastText()]));
      // A line and its head in one stroke: an arrow to the head's point.
      await pickFreeshape(); await clearToast();
      await drag(trace([[300, 620], [520, 620], [496, 600], [520, 620], [496, 640]], 4));
      const B = (await els()).at(-1);
      check('freeshape: a line with its head drawn in the same stroke is an arrow', (await els()).length === 2 && B.type === 'arrow' && B.endArrowhead === 'triangle' && Math.abs(B.x - 300) < 3 && Math.abs(B.points[1][0] - 220) < 6 && Math.abs(B.points[1][1]) < 6, JSON.stringify([B.type, B.x, B.points]));
      // Its head to one side only (issue #74): a filled arrow, one undo from the line as drawn, two from nothing.
      await fresh();
      await pickFreeshape(); await clearToast();
      await drag(trace([[415, 339], [500, 345], [600, 358], [695, 366], [635, 411]], 6));
      const C = (await els()).at(-1), toolThen = (await S()).tool;
      await key('z', ['control']); await sleep(200);
      const D = (await els()).at(-1), nD = (await els()).length;
      await key('z', ['control']); await sleep(200);
      const nE = (await els()).length;
      check('freeshape: a line with its head to one side (ㄱ) is an arrow with a filled head; undo gives the line as drawn', C.type === 'arrow' && C.endArrowhead === 'triangle' && Math.abs(C.x - 415) < 4 && Math.abs(C.x + C.points[1][0] - 695) < 6 && Math.abs(C.y + C.points[1][1] - 366) < 6 && toolThen === 'selection' && nD === 1 && D.type === 'freedraw' && D.id === C.id && D.points.length > 20 && nE === 0 && await toastText() === '', JSON.stringify([C.type, C.endArrowhead, C.x, C.y, C.points, toolThen, nD, D?.type, nE, await toastText()]));
    }

    // At 200%, closing is measured on screen: 14 screen pixels closes, 30 does not.
    await fresh();
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 2, scrollX: 0, scrollY: 0 }; })()`);
    await pickFreeshape(); await clearToast();
    await drag(trace([[300, 300], [500, 300], [500, 450], [300, 450], [300, 314]]));
    const zoomClosed = (await els()).length === 1;
    await pickFreeshape(); await clearToast();
    await drag(trace([[700, 300], [900, 300], [900, 450], [700, 450], [700, 330]]));
    check('freeshape: at 200% the start is near by screen pixels (14 closes, 30 does not)', zoomClosed && (await els()).length === 1 && await toastText() === '描き始めの近くで離すと図形になります');
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);

    // PNG export: hatched inside, the dent and the outside plain.
    await fresh();
    await pickFreeshape();
    await drag(cupAt());
    const P = (await els()).at(-1);
    await key('Escape');
    {
      const pngPath = path.join(profile, 'freeshape.png');
      stub.nextSave = { canceled: false, filePath: pngPath };
      await menuCmd('exportPng');
      const img = fs.existsSync(pngPath) ? bmp(nativeImage.createFromPath(pngPath)) : null;
      const b = boxOf(P);
      // The export is at 2x with 10 units of padding round the drawing's box.
      const ex = (x0, y0, x1, y1) => (img ? pinkIn(img, x0 - b.x0 + 10, y0 - b.y0 + 10, x1 - b.x0 + 10, y1 - b.y0 + 10, 2) : -1);
      const inside = ex(412, 265, 468, 505), notch = ex(492, 262, 548, 405);
      check('freeshape: the PNG export hatches its inside only', !!img && inside > 200 && notch === 0, JSON.stringify({ inside, notch }));
    }

    // Saved and opened again, it is the same.
    {
      const p = path.join(profile, 'freeshape.konai');
      stub.nextSave = { canceled: false, filePath: p };
      await menuCmd('saveAs');
      await menuCmd('new');
      stub.nextOpen = { canceled: false, filePaths: [p] };
      await menuCmd('open');
      const back = await get(P.id);
      check('freeshape: saved and opened again, it is the same', !!back && JSON.stringify(back) === JSON.stringify(P) && JSON.parse(fs.readFileSync(p, 'utf8')).elements.some((e) => e.type === 'freeshape'));
    }

    // With the lock on, the tool stays picked after each freeshape.
    await fresh();
    await key('q');
    await pickFreeshape();
    await drag(cupAt(-150, 0));
    await drag(cupAt(300, 0));
    const locked = await els();
    check('freeshape: with the lock on the tool stays picked after each freeshape', locked.length === 2 && locked.every((e) => e.type === 'freeshape') && (await S()).tool === 'freeshape', JSON.stringify([locked.length, (await S()).tool]));
    await key('q');
    await key('Escape');

    // Drawn round a rectangle with a solid background, it goes below the rectangle, which stays seen.
    await fresh();
    await key('r');
    await click('[data-prop="backgroundColor"][data-palette="shape"] [data-value="#a5d8ff"]');
    await click('[data-prop="fillStyle"] [data-value="solid"]');
    await drag([[480, 330], [520, 370], [560, 410]]);
    const Rin = (await els()).at(-1);
    await pickFreeshape();
    await click('[data-prop="backgroundColor"][data-palette="shape"] [data-value="#ffc9c9"]');
    await click('[data-prop="fillStyle"] [data-value="solid"]');
    await drag(trace([[400, 250], [640, 250], [640, 520], [400, 520], [400, 262]]));
    await key('Escape');
    {
      const order = (await els()).map((e) => e.type).join();
      const m = await shot();
      check('freeshape: drawn round a rectangle it goes below it, and the rectangle stays seen', Rin.type === 'rectangle' && order === 'freeshape,rectangle' && blueish(at(m, 520, 370)) && !blueish(at(m, 450, 470)), JSON.stringify([order, at(m, 520, 370), at(m, 450, 470)]));
    }

    // Shift held: straight edges, from where it went down. [x, y, shift] per move.
    const dragShift = async (pts) => {
      const ev = (type, x, y, mods) => wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, modifiers: mods });
      ev('mouseMove', pts[0][0], pts[0][1], []);
      ev('mouseDown', pts[0][0], pts[0][1], []);
      for (const [x, y, sh] of pts.slice(1)) { ev('mouseMove', x, y, ['leftButtonDown', ...(sh ? ['shift'] : [])]); await pointerAt(x, y); }
      const [lx, ly, ls] = pts.at(-1);
      ev('mouseUp', lx, ly, ls ? ['shift'] : []);
      await sleep(120);
    };
    const wobble = (vs) => trace(vs).map(([x, y], i) => [x, y + (i % 2 ? 6 : -6), false]);
    const edge = (a, b) => trace([a, b], 12).slice(1).map(([x, y], i, all) => (i === all.length - 1 ? [x, y, true] : [x + (i % 3) * 4, y + (i % 2) * 5, true]));
    await fresh();
    await pickFreeshape();
    // A square: Shift along each side, let go of it for one move at each corner.
    const corners = [[300, 200], [520, 200], [520, 420], [300, 420]];
    await dragShift([[300, 200, false], ...edge(corners[0], corners[1]), [520, 200, false], ...edge(corners[1], corners[2]), [520, 420, false], ...edge(corners[2], corners[3]), [300, 420, false], ...edge(corners[3], [300, 212])]);
    {
      const Q = (await els()).at(-1);
      const pts = (Q?.points ?? []).map(([x, y]) => [x - Q.points[0][0], y - Q.points[0][1]]);
      const onSide = pts.every(([x, y]) => Math.min(Math.abs(x), Math.abs(x - 220), Math.abs(y), Math.abs(y - 220)) <= 1);
      check('freeshape: with Shift held along each side, a square of straight edges', Q?.type === 'freeshape' && pts.length <= 10 && onSide && Math.round(Q.width) === 220 && Math.round(Q.height) === 220, JSON.stringify(pts));
    }
    await key('Escape');
    await pickFreeshape();
    // By hand, Shift for the bottom side only, by hand again.
    await dragShift([...wobble([[650, 200], [850, 200], [850, 400]]), ...edge([850, 400], [650, 400]), ...wobble([[650, 400], [650, 212]])]);
    {
      const M = (await els()).at(-1);
      const gaps = (M?.points ?? []).slice(1).map(([x, y], i) => Math.hypot(x - M.points[i][0], y - M.points[i][1]));
      const long = gaps.filter((g) => g > 100).length;
      check('freeshape: Shift in the middle makes one straight edge, by hand before and after', M?.type === 'freeshape' && M.points.length > 40 && long === 1, JSON.stringify([M?.points.length, long]));
    }
    await key('Escape');

    // The pen (#38): Shift draws straight, from where it went down; 線の形 なめらか takes the hand's shake out and keeps the shape.
    {
      const penRow = () => js(`(() => { const s = document.querySelector('#style-panel [data-section=smooth]'); return s.hidden ? null : s.querySelector('[aria-pressed=true]')?.dataset.value ?? ''; })()`);
      const nextSmooth = () => js(`window.__konaiDebug.state.currentPenStyle.smooth`);
      const words = await js(`[...document.querySelectorAll('#style-panel [data-section=smooth] :is(h3, button)')].map((b) => b.textContent).join('／')`);
      const dark = (m, x, y) => [-2, -1, 0, 1, 2].some((d) => at(m, x, y + d).every((v) => v < 140) || at(m, x + d, y).every((v) => v < 140));
      await fresh();
      await key('p');
      const rowAtStart = await penRow();
      await dragShift([[300, 200, false], ...edge([300, 200], [520, 260])]);
      const P = (await els()).at(-1);
      check('pen: Shift held from the start draws one straight line to where it is let go', P?.type === 'freedraw' && JSON.stringify(P.points) === '[[0,0],[220,60]]' && P.x === 300 && P.y === 200, JSON.stringify(P?.points));
      await dragShift([...wobble([[300, 320], [400, 320]]), ...edge([400, 320], [600, 420]), ...wobble([[600, 420], [700, 420]])]);
      {
        const M = (await els()).at(-1);
        const gaps = (M?.points ?? []).slice(1).map(([x, y], i) => Math.hypot(x - M.points[i][0], y - M.points[i][1]));
        check('pen: Shift in the middle makes one straight section (its ends corners), by hand before and after', M?.type === 'freedraw' && M.points.length > 20 && gaps.filter((g) => g > 100).length === 1 && gaps.filter((g) => g === 0).length === 2 && (await js(`window.__konaiDebug.state.tool`)) === 'freedraw', JSON.stringify([M?.points.length, gaps.filter((g) => g > 100).length, gaps.filter((g) => g === 0).length]));
      }
      // A V by hand: it turns at (400, 580); なめらか keeps the turn (its tip a few px rounder), where a curve from end to end would pass (400, 530).
      await dragShift(trace([[300, 480], [400, 580], [500, 480]]).map(([x, y]) => [x, y, false]));
      const V = (await els()).at(-1);
      const m0 = await shot();
      const svgSharp = (await js(`window.__konaiDebug.exportDrawing(window.__konaiDebug.sceneText(), { format: 'svg' })`)).svg ?? '';
      await key('Escape');
      await js(`window.__konaiDebug.select([${JSON.stringify(V.id)}])`); await sleep(150);
      const rowSharp = await penRow();
      await click('[data-prop="smooth"] [data-value="true"]'); await sleep(200);
      const V2 = await get(V.id);
      const rowSmooth = await penRow();
      const text = await js(`window.__konaiDebug.sceneText()`);
      await key('Escape'); await sleep(150);
      const m1 = await shot();
      // Undone in one step and done again (before the SVG is made: making one here forgets the steps).
      await js(`document.getElementById('canvas').focus()`);
      await key('z', ['control']); await sleep(200);
      const undone = (await get(V.id)).smooth;
      await key('z', ['control', 'shift']); await sleep(200);
      check('pen: undo takes なめらか back in one step, redo puts it on again', undone !== true && (await get(V.id)).smooth === true, String(undone));
      const svgSmooth = (await js(`window.__konaiDebug.exportDrawing(window.__konaiDebug.sceneText(), { format: 'svg' })`)).svg ?? '';
      if (process.env.KONAI_PEN_SHOT) fs.writeFileSync(process.env.KONAI_PEN_SHOT, (await wc.capturePage()).toPNG());
      check('pen: 線の形 shows そのまま for the pen and a stroke as drawn; なめらか smooths the selected stroke, its points kept, and is the next pen stroke\'s (saved)',
        words === '線の形／そのまま／なめらか' && rowAtStart === 'false' && rowSharp === 'false' && V.smooth === undefined && V2.smooth === true && rowSmooth === 'true' && JSON.stringify(V2.points) === JSON.stringify(V.points) && await nextSmooth() === true && (await prefsFile()).currentPenStyle?.smooth === true,
        JSON.stringify([words, rowAtStart, rowSharp, V.smooth, V2.smooth, rowSmooth]));
      check('pen: なめらか keeps the corner drawn (its tip within a few px on screen, no curve cut across it), and the other strokes stay as they were', dark(m0, 400, 579) && !dark(m0, 400, 530) && dark(m1, 400, 576) && !dark(m1, 400, 530) && !dark(m1, 400, 568) && dark(m1, 410, 230) && dark(m0, 410, 230), JSON.stringify([at(m0, 400, 579), at(m0, 400, 530), at(m1, 400, 576), at(m1, 400, 530), at(m1, 400, 568)]));
      // The file and the SVG keep it: the stroke's curves are fewer in the SVG, the other strokes' paths the same.
      const curves = (svg) => (svg.match(/Q/g) ?? []).length;
      const strokes = JSON.parse(text).elements;
      check('pen: the file writes smooth for that stroke only, and the SVG is drawn with it', strokes.filter((e) => e.smooth === true).length === 1 && strokes.filter((e) => 'smooth' in e).length === 1 && curves(svgSharp) > curves(svgSmooth) + 15 && curves(svgSmooth) > 0, JSON.stringify([strokes.map((e) => e.smooth), curves(svgSharp), curves(svgSmooth)]));
      // The next stroke is なめらか; そのまま puts the next pen stroke back.
      await key('p');
      await dragShift(trace([[600, 480], [700, 580], [800, 480]]).map(([x, y]) => [x, y, false]));
      const N = (await els()).at(-1);
      const rowNext = await penRow();
      // そのまま on the stroke: the field is gone (never smooth: false), and an operation on it goes through.
      await key('Escape');
      await js(`window.__konaiDebug.select([${JSON.stringify(N.id)}])`); await sleep(150);
      await click('[data-prop="smooth"] [data-value="false"]'); await sleep(200);
      const N2 = await get(N.id);
      const op = await js(`window.__konaiDebug.applyOps([{ op: 'update', id: ${JSON.stringify(N.id)}, set: { strokeColor: '#2f9e44' } }, { op: 'duplicate', ids: [${JSON.stringify(N.id)}] }])`);
      check('pen: そのまま on a なめらか stroke takes the field away, and operations on it go through', N2 && !('smooth' in N2) && op?.ok === true && !JSON.parse(await js(`window.__konaiDebug.sceneText()`)).elements.some((e) => e.smooth === false), JSON.stringify([N2?.smooth, op?.ok, op?.error]));
      check('pen: the next stroke is なめらか once picked; そのまま puts the next one back', N?.type === 'freedraw' && N.smooth === true && N.id !== V.id && rowNext === 'true' && await nextSmooth() === false && (await prefsFile()).currentPenStyle?.smooth === false, JSON.stringify([N?.smooth, rowNext]));
      await key('Escape');
    }

    // 形: 直交 makes a shaky box level and upright, with sharp corners; undo, 手描き, a triangle, the next style.
    {
      const FS = () => js(`window.__konaiDebug.state.currentFreeshapeStyle.form`);
      const formBtn = (v) => click(`[data-prop="form"] [data-value="${v}"]`);
      const formShown = () => js(`[...document.querySelectorAll('[data-prop="form"] button')].filter((b) => b.classList.contains('active') || b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset.value).join()`);
      /** Round the corners: each cut by 14 pixels, the sides a little shaky. */
      const shakyBox = (x0, y0, x1, y1) => trace([[x0 + 14, y0], [x1 - 14, y0 + 3], [x1, y0 + 14], [x1 - 2, y1 - 14], [x1 - 14, y1], [x0 + 14, y1 - 3], [x0, y1 - 14], [x0 + 2, y0 + 14], [x0 + 14, y0 + 8]]);
      await fresh();
      await pickFreeshape();
      await click('[data-prop="backgroundColor"][data-palette="shape"] [data-value="transparent"]');
      await click('[data-prop="roughness"] [data-value="0"]');
      await drag(shakyBox(300, 200, 560, 400));
      const H = (await els()).at(-1);
      await key('Escape');
      const handShot = await shot();
      const cornerHand = at(handShot, 300, 205);
      // Selected again, 直交.
      await clickAt(430, 201);
      await formBtn('orthogonal'); await sleep(200);
      const O = await get(H.id);
      const level = O.points.every((a, i) => { const b = O.points[(i + 1) % O.points.length]; return a[0] === b[0] || a[1] === b[1]; });
      check('freeshape: 形 直交 makes a shaky box four level and upright sides, the next style too', H.form === 'hand' && O.form === 'orthogonal' && O.points.length === 4 && level && JSON.stringify(O.handPoints) === JSON.stringify(H.points) && await FS() === 'orthogonal' && (await prefsFile()).currentFreeshapeStyle?.form === 'orthogonal' && await formShown() === 'orthogonal', JSON.stringify([O.form, O.points, await formShown()]));
      await key('Escape');
      const m = await shot();
      const dark = (p) => p.every((v) => v < 140);
      const ox = O.x + Math.min(...O.points.map((p) => p[0])), oy = O.y + Math.min(...O.points.map((p) => p[1]));
      check('freeshape: its corners are drawn sharp (the hand line cut them)', !dark(cornerHand) && [-1, 0, 1].some((d) => dark(at(m, ox + d, oy + 4))) && [-1, 0, 1].some((d) => dark(at(m, ox + 4, oy + d))), JSON.stringify([cornerHand, at(m, ox, oy + 4), at(m, ox + 4, oy), ox, oy]));
      await js(`document.getElementById('canvas').focus()`);
      await key('z', ['control']); await sleep(200);
      const U1 = await get(H.id);
      check('freeshape: undo takes the form back in one step', U1.form === 'hand' && JSON.stringify(U1.points) === JSON.stringify(H.points) && U1.handPoints === undefined);
      await key('z', ['control', 'shift']); await sleep(200);
      await clickAt(ox + 100, oy);
      await formBtn('hand'); await sleep(200);
      const B = await get(H.id);
      check('freeshape: 手描き brings the hand line back', B.form === 'hand' && JSON.stringify(B.points) === JSON.stringify(H.points) && B.handPoints === undefined, JSON.stringify([B.form, B.points.length]));
      await key('Escape');
      // A right triangle (it stays a freeshape: see core/sketch.ts) asked to be 直交 becomes 直線 and says so.
      await pickFreeshape();
      await clearToast();
      await drag(trace([[700, 420], [700, 220], [900, 420], [712, 420]]));
      const Tr = (await els()).at(-1);
      await formBtn('orthogonal'); await sleep(200);
      const Tr2 = await get(Tr.id);
      check('freeshape: a right triangle asked to be 直交 becomes 直線, with a toast', Tr2.form === 'straight' && Tr2.points.length === 3 && await toastText() === '直交に整えられないため、直線にしました', JSON.stringify([Tr2.form, Tr2.points.length, await toastText()]));
      await key('Escape');
      await clearToast();
      // With 直交 as the next style, a new one is made level and upright when let go.
      await pickFreeshape();
      await formBtn('orthogonal'); await sleep(100);
      await drag(shakyBox(300, 480, 500, 640));
      const N = (await els()).at(-1);
      check('freeshape: with 直交 picked before drawing, it is made level and upright when let go', N.type === 'freeshape' && N.form === 'orthogonal' && N.points.length === 4 && await toastText() === '', JSON.stringify([N.form, N.points.length]));
      await key('Escape');
      // Its style pasted on the triangle: 直交 cannot be, so 直線, said as the panel says it.
      await clearToast();
      await sel(N.id); await key('c', ['control', 'alt']);
      await sel(Tr.id); await key('v', ['control', 'alt']); await sleep(200);
      check('freeshape: a pasted 直交 that cannot be says so too', (await get(Tr.id)).form === 'straight' && await toastText() === '直交に整えられないため、直線にしました', await toastText());
      await key('Escape');
      // 楕円: a shaky circle becomes a true circle; 角 shows for 直線・直交 only; まる rounds; a box will not be an ellipse.
      const visibleRows = () => js(`[...document.querySelectorAll('#style-panel section')].filter((s) => !s.hidden).map((s) => s.dataset.section).join()`);
      await fresh();
      await pickFreeshape();
      await formBtn('hand');
      await click('[data-prop="backgroundColor"][data-palette="shape"] [data-value="transparent"]');
      await click('[data-prop="roughness"] [data-value="0"]');
      const ring = Array.from({ length: 75 }, (_, i) => { const t = 0.4 + (i / 72) * 2 * Math.PI; return [450 + 110 * Math.cos(t) + Math.sin(i * 2.3) * 2, 330 + 104 * Math.sin(t) + Math.cos(i * 1.7) * 2]; });
      await drag(ring);
      const C = (await els()).at(-1);
      const rowsHand = await visibleRows();
      await formBtn('ellipse'); await sleep(200);
      const C2 = await get(C.id);
      const cx = C2.points.reduce((t, p) => t + p[0], 0) / C2.points.length, cy = C2.points.reduce((t, p) => t + p[1], 0) / C2.points.length;
      const radii = C2.points.map(([x, y]) => Math.hypot(x - cx, y - cy));
      check('freeshape: 楕円 makes a shaky circle a true circle (角 not shown by hand nor as an ellipse)', C.form === 'hand' && C2.form === 'ellipse' && C2.points.length === 64 && Math.max(...radii) - Math.min(...radii) < 0.01 && Math.abs(radii[0] - 107) < 6 && !rowsHand.includes('roundCorners') && !(await visibleRows()).includes('roundCorners') && rowsHand.includes('form'), JSON.stringify([C2.form, C2.points.length, radii[0], rowsHand]));
      await key('Escape');
      await pickFreeshape();
      await formBtn('orthogonal');
      await drag(shakyBox(700, 220, 960, 420));
      const Bx = (await els()).at(-1);
      const rowsBox = await visibleRows();
      await click('[data-prop="roundCorners"] [data-value="true"]'); await sleep(200);
      const Bx2 = await get(Bx.id);
      check('freeshape: 角 まる for a 直交 box, the next style too', Bx.form === 'orthogonal' && rowsBox.includes('roundCorners') && Bx2.roundCorners === true && JSON.stringify(Bx2.points) === JSON.stringify(Bx.points) && (await js(`window.__konaiDebug.state.currentFreeshapeStyle.roundCorners`)) === true && (await prefsFile()).currentFreeshapeStyle?.roundCorners === true, JSON.stringify([Bx.form, rowsBox, Bx2.roundCorners]));
      await key('Escape');
      {
        const m = await shot();
        const bx = Bx2.x + Math.min(...Bx2.points.map((p) => p[0])), by = Bx2.y + Math.min(...Bx2.points.map((p) => p[1]));
        const dark = (p) => p.every((v) => v < 140);
        const darkNear = (x, y) => [-1, 0, 1].some((d) => dark(at(m, x + d, y)));
        check('freeshape: its corners are drawn round (the corner itself left empty, the side dark further down)', !darkNear(bx, by + 4) && darkNear(bx, by + 60), JSON.stringify([at(m, bx, by + 4), at(m, bx, by + 60), bx, by]));
      }
      await clickAt(830, Bx2.y + Math.min(...Bx2.points.map((p) => p[1])));
      const picked = JSON.stringify(await selIds());
      await clearToast();
      await formBtn('ellipse'); await sleep(200);
      check('freeshape: a box asked to be 楕円 stays as it was and says so', picked === JSON.stringify([Bx.id]) && (await get(Bx.id)).form === 'orthogonal' && await toastText() === '楕円に整えられませんでした', JSON.stringify([picked, (await get(Bx.id)).form, await toastText()]));
      await key('Escape');
      await pickFreeshape();
      await formBtn('orthogonal');
      await click('[data-prop="roundCorners"] [data-value="false"]');
      await pickFreeshape();
      await formBtn('hand');
      await key('Escape');
    }
  }

  // Line なし: shapes only; drawn as background alone; the fill tool still stops at its edge.
  if (part(2)) {
    stub.msgResponse = 1;
    await menuCmd('new'); await key('Escape');
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
    if (await js(`window.__konaiDebug.state.toolLocked`)) await key('q');
    const noneShown = () => js(`(() => { const b = document.querySelector('.swatches[data-prop="strokeColor"][data-palette~="shape"] [data-value="transparent"]'); return !!b && !b.hidden && !b.closest('section').hidden; })()`);
    await key('a');
    const forArrow = await noneShown();
    await key('r');
    const forRect = await noneShown();
    await click('[data-prop="backgroundColor"][data-palette="shape"] [data-value="#ffec99"]');
    await click('[data-prop="fillStyle"] [data-value="solid"]');
    await click('[data-prop="roughness"] [data-value="0"]');
    await click('.swatches[data-prop="strokeColor"][data-palette~="shape"] [data-value="transparent"]');
    await drag([[400, 300], [500, 380], [600, 450]]);
    const R = (await els()).at(-1);
    await key('Escape');
    // An arrow drawn now has the default line, not なし.
    await key('a');
    await drag([[700, 300], [800, 320], [900, 340]]);
    const A = (await els()).at(-1);
    await key('Escape');
    const img = await picture();
    const m = { w: img.getSize().width, b: img.toBitmap() };
    const px = (x, y) => { const i = (y * m.w + x) * 4; return [m.b[i + 2], m.b[i + 1], m.b[i]]; };
    const yellowish = ([r, g, b]) => r > 240 && g > 220 && b < 190;
    check('line なし: offered for a rectangle, not for an arrow', forRect && !forArrow, JSON.stringify([forRect, forArrow]));
    check('line なし: the rectangle is its background alone, no dark edge', R.type === 'rectangle' && R.strokeColor === 'transparent' && yellowish(px(500, 380)) && yellowish(px(401, 380)) && !px(400, 380).every((v) => v < 150), JSON.stringify([px(500, 380), px(400, 380), px(401, 380)]));
    check('line なし: an arrow drawn after it has the default line', A.type === 'arrow' && A.strokeColor === '#1e1e1e', A.strokeColor);
    // The fill tool fills inside it and stays picked.
    await key('g');
    await clickAt(500, 380); await sleep(400);
    const F = (await els()).find((e) => e.id === R.id);
    // Filled at all means it did not leak (a leak is refused); the fill is its whole inside.
    const ring = (F.fills ?? [])[0]?.rings[0] ?? [];
    const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
    check('line なし: the fill tool fills inside its edge (no leak), and stays picked', (F.fills ?? []).length === 1 && Math.min(...xs) < 0.05 && Math.max(...xs) > 0.95 && Math.min(...ys) < 0.05 && Math.max(...ys) > 0.95 && await js(`window.__konaiDebug.state.tool`) === 'fill', JSON.stringify([(F.fills ?? []).length, await js(`window.__konaiDebug.state.tool`)]));
    await key('Escape');
    // A text typed while the shapes' next line is なし is seen as it is typed, and the panel shows its black.
    await key('t');
    const chip = await js(`(() => { const b = document.querySelector('button[data-picker="strokeColor"] .cp-chip'); return b ? b.classList.contains('none') : null; })()`);
    await clickAt(700, 550); await sleep(300);
    const typing = await js(`getComputedStyle(document.querySelector('textarea')).color`);
    check('line なし: a text typed after it is seen while typing, and the panel shows its line', typing === 'rgb(30, 30, 30)' && chip === false, JSON.stringify([typing, chip]));
    await key('Escape');
    await key('Escape');
    await key('r');
    await click('.swatches[data-prop="strokeColor"][data-palette~="shape"] [data-value="#1e1e1e"]');
    await key('Escape');
  }

  // The brace: picked from the shapes list, drawn in the dragged box, its point facing the 向き picked; arrows connect.
  if (part(2)) {
    stub.msgResponse = 1;
    await menuCmd('new'); await key('Escape');
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
    if (await js(`window.__konaiDebug.state.toolLocked`)) await key('q');
    await click('#shape-menu-button'); await sleep(200);
    await click('#shape-menu [data-item=brace]'); await sleep(200);
    const rows = await js(`[...document.querySelectorAll('#style-panel section')].filter((s) => !s.hidden).map((s) => s.dataset.section).join()`);
    check('brace: picked from the shapes list, the panel has a line\'s rows and 向き', await js(`window.__konaiDebug.state.tool`) === 'brace' && rows === 'strokeColor,strokeWidth,strokeStyle,roughness,direction,opacity', rows);
    await click('[data-prop="roughness"] [data-value="0"]');
    // Dragged up and to the left: the box is still the one dragged over.
    await drag([[460, 500], [430, 400], [400, 300]]);
    const B = (await els()).at(-1);
    check('brace: drawn in the dragged box, facing left, the tool hands back', B?.type === 'brace' && B.direction === 'left' && B.x === 400 && B.y === 300 && B.width === 60 && B.height === 200 && await js(`window.__konaiDebug.state.tool`) === 'selection', JSON.stringify(B && [B.type, B.direction, B.x, B.y, B.width, B.height]));
    await key('Escape');
    const img = await picture();
    const m = { w: img.getSize().width, b: img.toBitmap() };
    const px = (x, y) => { const i = (y * m.w + x) * 4; return [m.b[i + 2], m.b[i + 1], m.b[i]]; };
    const darkNear = (x, y) => [-2, -1, 0, 1, 2].some((d) => px(x + d, y).every((v) => v < 140));
    check('brace: its point at the middle of the left side, its spine half way across, nothing at the right middle', darkNear(402, 400) && darkNear(430, 340) && !darkNear(455, 400), JSON.stringify([px(402, 400), px(430, 340), px(455, 400)]));
    // Clicking inside its box away from the line picks nothing; on the line picks it.
    await clickAt(452, 360);
    const emptyInside = (await selIds()).length === 0;
    await clickAt(430, 340);
    check('brace: a click on its line picks it, inside its box does not', emptyInside && JSON.stringify(await selIds()) === JSON.stringify([B.id]));
    await click('[data-prop="direction"] [data-value="up"]'); await sleep(200);
    const U = (await els()).find((e) => e.id === B.id);
    check('brace: 向き ︷ turns its point up, and is the next brace\'s', U.direction === 'up' && await js(`window.__konaiDebug.state.currentBraceStyle.direction`) === 'up' && (await prefsFile()).currentBraceStyle?.direction === 'up', JSON.stringify([U.direction, (await prefsFile()).currentBraceStyle]));
    await key('Escape');
    // An arrow drawn onto its box connects.
    await key('a');
    await drag([[700, 400], [600, 400], [462, 400]]);
    const K = (await els()).at(-1);
    check('brace: an arrow drawn onto it connects', K.type === 'arrow' && K.endBinding?.elementId === B.id, JSON.stringify(K.endBinding));
    await key('Escape');
    await click('#shape-menu-button'); await sleep(200);
    await click('#shape-menu [data-item=brace]'); await sleep(200);
    await click('[data-prop="direction"] [data-value="left"]');
    await click('#shape-menu-button'); await sleep(200);
    await click('#shape-menu [data-item=rectangle]'); await sleep(200);
    await key('Escape');
  }

  // Line routes: an elbow arrow between two boxes, following them; its turn moved by the yellow handle; round
  // corners; a curve; a start arrowhead; a fan from one side.
  if (part(2)) {
    stub.msgResponse = 1;
    await menuCmd('new'); await key('Escape');
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
    if (await js(`window.__konaiDebug.state.toolLocked`)) await key('q');
    await js(`document.getElementById('canvas').focus()`);
    const get = async (id) => (await els()).find((e) => e.id === id);
    const seen = (el) => el.points.map(([x, y]) => [Math.round(el.x + x), Math.round(el.y + y)]);
    const rows = () => js(`[...document.querySelectorAll('#style-panel section')].filter((s) => !s.hidden).map((s) => s.dataset.section).join()`);
    const level = (pts) => pts.every((p, i) => i === 0 || p[0] === pts[i - 1][0] || p[1] === pts[i - 1][1]);
    // (Left of x 300 is the style panel: everything here is drawn right of it.)
    await key('r');
    await drag([[500, 200], [550, 230], [600, 260]]); const A = (await els()).at(-1); await key('Escape');
    await key('r'); await drag([[900, 400], [950, 430], [1000, 460]]); const B = (await els()).at(-1); await key('Escape');
    await key('a');
    const arrowRows = await rows();
    await click('[data-prop="route"] [data-value="elbow"]');
    const elbowRows = await rows();
    await drag([[550, 230], [750, 330], [950, 430]]);
    const K = (await els()).at(-1);
    check('route: the arrow tool shows ルート, 角 (not for 曲線) and the arrowhead size, no arrowheads before drawing', arrowRows === 'strokeColor,strokeWidth,strokeStyle,roughness,route,corners,arrowheadSize,opacity' && elbowRows === 'strokeColor,strokeWidth,strokeStyle,roughness,route,corners,arrowheadSize,opacity', JSON.stringify([arrowRows, elbowRows]));
    check('route: an elbow arrow between two boxes leaves the facing side\'s middle, turns twice at right angles, enters the other', K.type === 'arrow' && K.route === 'elbow' && K.startBinding?.elementId === A.id && K.endBinding?.elementId === B.id && K.points.length === 4 && level(seen(K)) && JSON.stringify(seen(K)[0]) === '[604,230]' && JSON.stringify(seen(K).at(-1)) === '[896,430]', JSON.stringify(seen(K)));
    const selectedRows = await rows();
    check('route: a drawn line shows 始点 and 終点, its own', selectedRows.includes('startArrowhead') && selectedRows.includes('endArrowhead'), selectedRows);
    // B moved down-right: the elbow is worked out again.
    await key('Escape');
    await drag([[950, 430], [980, 450], [1000, 470]]);
    const K2 = await get(K.id);
    check('route: moving a box lays the elbow out again', K2.points.length === 4 && level(seen(K2)) && JSON.stringify(seen(K2).at(-1)) === '[946,470]', JSON.stringify(seen(K2)));
    await key('Escape');
    // The yellow handle on the middle section moves the turn.
    await sel(K.id); await sleep(150);
    const mid = [Math.round((seen(K2)[1][0] + seen(K2)[2][0]) / 2), Math.round((seen(K2)[1][1] + seen(K2)[2][1]) / 2)];
    await drag([mid, [mid[0] - 40, mid[1]], [mid[0] - 80, mid[1] + 20]]);
    const K3 = await get(K.id);
    check('route: the yellow handle moves the elbow\'s turn across, its ends staying', Math.abs(seen(K3)[1][0] - (mid[0] - 80)) <= 1 && seen(K3)[1][0] === seen(K3)[2][0] && JSON.stringify(seen(K3)[0]) === JSON.stringify(seen(K2)[0]) && JSON.stringify(seen(K3).at(-1)) === JSON.stringify(seen(K2).at(-1)) && K3.bend < K2.bend, JSON.stringify([seen(K3), K3.bend]));
    await js(`document.getElementById('canvas').focus()`);
    await key('z', ['control']); await sleep(200);
    check('route: undo puts the turn back in one step', (await get(K.id)).bend === K2.bend);
    await key('z', ['control', 'shift']); await sleep(200);
    // 角 まる, then 始点 ←.
    await sel(K.id); await sleep(150);
    await click('[data-prop="corners"] [data-value="round"]');
    await click('[data-prop="startArrowhead"] [data-value="arrow"]');
    const K4 = await get(K.id);
    check('route: 角 まる and 始点 ← go on the selected arrow; まる is the next arrow\'s too', K4.corners === 'round' && K4.startArrowhead === 'arrow' && K4.endArrowhead === 'arrow' && await js(`window.__konaiDebug.state.currentLineStyle.corners`) === 'round' && (await prefsFile()).currentLineStyle?.route === 'elbow', JSON.stringify([K4.corners, K4.startArrowhead, (await prefsFile()).currentLineStyle]));
    {
      await key('Escape');
      const img = await picture();
      const m = { w: img.getSize().width, b: img.toBitmap() };
      const px = (x, y) => { const i = (y * m.w + x) * 4; return [m.b[i + 2], m.b[i + 1], m.b[i]]; };
      const dark = (x, y) => [-2, -1, 0, 1, 2].some((d) => px(x, y + d).every((v) => v < 140) || px(x + d, y).every((v) => v < 140));
      const P = seen(K4);
      // The corner point itself is cut by the round turn; the sections either side are drawn.
      check('route: round turns leave the corner itself empty, the sections drawn', !dark(P[1][0] + 3, P[1][1] - 3) && dark(P[1][0] - 30, P[1][1]) && dark(P[1][0], P[1][1] + 30), JSON.stringify([P[1], px(P[1][0] + 3, P[1][1] - 3)]));
    }
    // 曲線: an S between them, entering level.
    await sel(K.id); await sleep(150);
    await click('[data-prop="route"] [data-value="curve"]');
    const C = await get(K.id);
    const cp = seen(C);
    check('route: 曲線 makes an S from side to side, entering level', C.route === 'curve' && C.points.length === 25 && JSON.stringify(cp[0]) === '[604,230]' && Math.abs(cp[24][1] - cp[23][1]) <= 1 && !(await rows()).includes('corners'), JSON.stringify([cp[0], cp[23], cp[24]]));
    // 直線 again: just its two ends.
    await click('[data-prop="route"] [data-value="straight"]');
    const S = await get(K.id);
    check('route: back to 直線, two points, still bound', S.route === 'straight' && S.points.length === 2 && S.startBinding?.elementId === A.id && S.endBinding?.elementId === B.id, JSON.stringify([S.route, S.points.length]));
    await key('Escape');
    // A plain line can have arrowheads too.
    await key('l');
    await click('[data-prop="route"] [data-value="straight"]');
    await drag([[700, 120], [800, 120], [900, 120]]);
    const Ln = (await els()).at(-1);
    const plainRows = await rows();
    await click('[data-prop="endArrowhead"] [data-value="arrow"]');
    check('route: a line takes an arrowhead at its end', Ln.type === 'line' && (await get(Ln.id)).endArrowhead === 'arrow' && Ln.endArrowhead === null, JSON.stringify([Ln.endArrowhead]));
    // ▶ and the size: the size row only once there is a head; 大 goes on the line and the next lines, in one step.
    check('arrowheads: no size row for a line without heads; shown once it has one', !plainRows.includes('arrowheadSize') && (await rows()).includes('arrowheadSize'), JSON.stringify(plainRows));
    await click('[data-prop="endArrowhead"] [data-value="triangle"]');
    check('arrowheads: ▶ makes a filled triangle at the end', (await get(Ln.id)).endArrowhead === 'triangle' && await js(`document.querySelector('[data-prop="endArrowhead"] [data-value="triangle"]').getAttribute('aria-pressed')`) === 'true');
    await click('[data-prop="arrowheadSize"] [data-value="large"]');
    // (The preferences are written a moment after: waited for, not raced — a slow disk lost the race once on Windows.)
    for (let i = 0; i < 60 && (await prefsFile()).currentLineStyle?.arrowheadSize !== 'large'; i++) await sleep(50);
    check('arrowheads: 大 goes on the line, is the next line\'s size, and is saved', (await get(Ln.id)).arrowheadSize === 'large' && await js(`window.__konaiDebug.state.currentLineStyle.arrowheadSize`) === 'large' && (await prefsFile()).currentLineStyle?.arrowheadSize === 'large', JSON.stringify((await prefsFile()).currentLineStyle));
    await js(`document.getElementById('canvas').focus()`);
    await key('z', ['control']); await sleep(200);
    check('arrowheads: undo takes the size back in one step', (await get(Ln.id)).arrowheadSize !== 'large' && (await get(Ln.id)).endArrowhead === 'triangle');
    await key('z', ['control', 'shift']); await sleep(200);
    await key('Escape');
    await key('a'); await drag([[700, 60], [800, 60], [900, 60]]);
    check('arrowheads: the next arrow is drawn 大', (await els()).at(-1).arrowheadSize === 'large');
    await js(`document.getElementById('canvas').focus()`);
    await key('z', ['control']); await sleep(200);
    await sel(Ln.id); await sleep(150);
    await click('[data-prop="arrowheadSize"] [data-value="medium"]');
    // ● (issue #73): the fourth of each row; filled with the line's colour.
    const heads4 = await js(`['startArrowhead', 'endArrowhead'].map((p) => [...document.querySelectorAll('[data-prop="' + p + '"] button')].map((b) => b.dataset.value).join()).join('/')`);
    await click('[data-prop="startArrowhead"] [data-value="dot"]');
    const dotted = await get(Ln.id), dotPressed = await js(`document.querySelector('[data-prop="startArrowhead"] [data-value="dot"]').getAttribute('aria-pressed')`);
    await key('Escape');
    {
      const img = await picture(), w = img.getSize().width, bits = img.toBitmap();
      const dark = (x, y) => [0, 1, 2].every((k) => bits[(y * w + x) * 4 + k] < 140);
      const [x, y] = seen(dotted)[0];
      check('arrowheads: ● is the fourth of 始点 and 終点, a dot in the line\'s colour reaching back from the end', heads4 === 'none,arrow,triangle,dot/none,arrow,triangle,dot' && dotted.startArrowhead === 'dot' && dotPressed === 'true'
        && dark(x + 9, y - 5) && dark(x + 9, y + 5) && !dark(x - 4, y) && !dark(x + 9, y - 13) && !dark(x + 26, y - 5), JSON.stringify([heads4, dotted.startArrowhead, dotPressed]));
    }
    await sel(Ln.id); await sleep(150);
    await click('[data-prop="startArrowhead"] [data-value="none"]');
    await key('Escape');
    // A fan: one box's right side to three boxes in a column share their first section.
    await key('r'); await drag([[500, 560], [550, 590], [600, 620]]); const F = (await els()).at(-1); await key('Escape');
    const targets = [];
    for (const y of [520, 600, 680]) { await key('r'); await drag([[900, y], [930, y + 15], [960, y + 30]]); targets.push((await els()).at(-1)); await key('Escape'); }
    await key('a');
    await click('[data-prop="route"] [data-value="elbow"]');
    const fan = [];
    for (const t of targets) { await drag([[550, 590], [750, t.y + 15], [930, t.y + 15]]); fan.push((await els()).at(-1)); await key('Escape'); await key('a'); }
    check('route: a fan from one side to a column shares its first section', fan.every((f) => f.route === 'elbow' && JSON.stringify(seen(f)[0]) === '[604,590]' && seen(f)[1][0] === seen(fan[0])[1][0]), JSON.stringify(fan.map((f) => seen(f).slice(0, 2))));
    // Turning only free elbows: kept, and one undo step.
    {
      await key('Escape'); await key('a');
      const free = [];
      for (const y of [700, 740]) { await drag([[650, y], [750, y + 10], [850, y + 30]]); free.push((await els()).at(-1)); await key('Escape'); await key('a'); }
      await key('Escape');
      const fan = free;
      await sel(...fan.map((f) => f.id)); await sleep(150);
      const fr = await js(`window.__konaiDebug.frameOnScreen()`);
      const r = Math.hypot(fr.rotation[0] - fr.center[0], fr.rotation[1] - fr.center[1]), a0 = Math.atan2(fr.rotation[1] - fr.center[1], fr.rotation[0] - fr.center[0]);
      await drag(Array.from({ length: 13 }, (_, i) => [fr.center[0] + r * Math.cos(a0 + (Math.PI / 2) * i / 12), fr.center[1] + r * Math.sin(a0 + (Math.PI / 2) * i / 12)]));
      const turned = await Promise.all(fan.map((f) => get(f.id)));
      const kept = turned.every((t, i) => JSON.stringify(seen(t)) !== JSON.stringify(seen(fan[i])));
      await js(`document.getElementById('canvas').focus()`);
      await key('z', ['control']); await sleep(200);
      const back = await Promise.all(fan.map((f) => get(f.id)));
      check('route: turning only free elbows is kept when let go, and undone in one step', fan.every((f) => f.route === 'elbow' && !f.startBinding && !f.endBinding) && kept && back.every((t, i) => JSON.stringify(seen(t)) === JSON.stringify(seen(fan[i]))), JSON.stringify([kept, seen(turned[0]).slice(0, 2)]));
      await key('Escape');
    }
    await key('Escape');
    await key('a');
    await click('[data-prop="route"] [data-value="straight"]');
    await click('[data-prop="corners"] [data-value="sharp"]');
    await key('Escape');
  }

  // Waypoints: a straight arrow bent at its middle, rounded, made smooth; a click adds nothing; a double click
  // takes a turn away; an L from a box's side into another's top.
  if (part(2)) {
    stub.msgResponse = 1;
    await menuCmd('new'); await key('Escape');
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
    await js(`document.getElementById('canvas').focus()`);
    const get = async (id) => (await els()).find((e) => e.id === id);
    const seen = (el) => el.points.map(([x, y]) => [Math.round(el.x + x), Math.round(el.y + y)]);
    const dbl = (p) => js(`document.getElementById('canvas').dispatchEvent(new MouseEvent('dblclick', { clientX: ${p[0]}, clientY: ${p[1]}, bubbles: true }))`);
    const shotPx = async () => { const img = await picture(); const m = { w: img.getSize().width, b: img.toBitmap() }; return (x, y) => { const i = (y * m.w + x) * 4; return [m.b[i + 2], m.b[i + 1], m.b[i]]; }; };
    await key('a');
    await click('[data-prop="route"] [data-value="straight"]');
    await click('[data-prop="corners"] [data-value="sharp"]');
    await drag([[500, 150], [700, 150], [900, 150]]);
    const W = (await els()).at(-1);
    // A click on the middle's faint dot adds nothing.
    await clickAt(700, 150);
    const clicked = await get(W.id);
    await drag([[700, 150], [700, 220], [700, 300]]);
    const V = await get(W.id);
    check('waypoint: a click on a section\'s middle adds nothing; dragging it bends the line there', W.type === 'arrow' && clicked.points.length === 2 && JSON.stringify(seen(V)) === '[[500,150],[700,300],[900,150]]', JSON.stringify([clicked.points.length, seen(V)]));
    const rowsV = await js(`[...document.querySelectorAll('#style-panel section')].filter((s) => !s.hidden).map((s) => s.dataset.section).join()`);
    await click('[data-prop="corners"] [data-value="smooth"]');
    const S = await get(W.id);
    await key('Escape');
    const px = await shotPx();
    const darkNear = (x, y) => [-3, -2, -1, 0, 1, 2, 3].some((d) => px(x, y + d).every((v) => v < 140));
    check('waypoint: 角 なめらか curves inside the turn (half way down at the middle), the turn itself left empty', rowsV.includes('corners') && S.corners === 'smooth' && darkNear(700, 225) && !darkNear(700, 296), JSON.stringify([rowsV, S.corners, px(700, 225), px(700, 296)]));
    // A click on the curve picks the line.
    await clickAt(700, 225);
    check('waypoint: a click on the curve picks the line', JSON.stringify(await selIds()) === JSON.stringify([W.id]));
    // A double click on the turn takes it away; undo brings it back.
    await dbl([700, 300]); await sleep(200);
    const R = await get(W.id);
    await js(`document.getElementById('canvas').focus()`);
    await key('z', ['control']); await sleep(200);
    check('waypoint: a double click on a turn takes it away, undo brings it back', R.points.length === 2 && (await get(W.id)).points.length === 3, JSON.stringify([R.points.length]));
    // A real double click on a turn of a line not selected before only selects it; Shift+click on a selected
    // line's middle takes it out of the selection.
    await sel(W.id); await sleep(100);
    await click('[data-prop="corners"] [data-value="sharp"]');
    await key('Escape');
    const realDbl = async (x, y) => {
      for (const n of [1, 2]) { wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: n }); wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: n }); await sleep(40); }
      await sleep(300);
    };
    await realDbl(700, 300);
    // (A double click on a line also opens its label: left empty, it adds nothing.)
    const kept = await get(W.id);
    const pickedByDbl = JSON.stringify(await selIds()) === JSON.stringify([W.id]);
    await js(`document.getElementById('text-editor').blur()`); await sleep(150);
    wc.sendInputEvent({ type: 'mouseDown', x: 600, y: 225, button: 'left', clickCount: 1, modifiers: ['shift'] });
    wc.sendInputEvent({ type: 'mouseUp', x: 600, y: 225, button: 'left', clickCount: 1, modifiers: ['shift'] });
    await sleep(300);
    check('waypoint: a double click on an unselected line\'s turn keeps it; Shift+click on the middle deselects', kept.points.length === 3 && pickedByDbl && (await selIds()).length === 0 && (await get(W.id)).points.length === 3, JSON.stringify([kept.points.length, pickedByDbl, await selIds()]));
    await key('Escape');
    // An L: out of a box's right side, across, down into the other box's top.
    await key('r'); await drag([[500, 400], [540, 440], [580, 480]]); const A = (await els()).at(-1); await key('Escape');
    await key('r'); await drag([[650, 560], [690, 600], [730, 640]]); const B = (await els()).at(-1); await key('Escape');
    await key('a');
    await drag([[540, 440], [620, 520], [690, 600]]);
    const L0 = (await els()).at(-1);
    const m0 = seen(L0); const mid = [Math.round((m0[0][0] + m0[1][0]) / 2), Math.round((m0[0][1] + m0[1][1]) / 2)];
    await drag([mid, [650, 450], [690, 440]]);
    const L1 = await get(L0.id);
    check('waypoint: a bound arrow bent to the corner runs out of a side and into a top (an L)', L1.startBinding?.elementId === A.id && L1.endBinding?.elementId === B.id && JSON.stringify(seen(L1)) === '[[584,440],[690,440],[690,556]]', JSON.stringify(seen(L1)));
    await click('[data-prop="corners"] [data-value="smooth"]');
    await key('Escape');
    // B moved right: the end still comes down into its top, toward the turn.
    await drag([[700, 620], [720, 620], [740, 620]]);
    const L2 = await get(L0.id);
    check('waypoint: moving the box keeps the L, its end aimed from the turn', L2.corners === 'smooth' && JSON.stringify(seen(L2)[1]) === '[690,440]' && seen(L2)[2][1] === 556, JSON.stringify(seen(L2)));
    await key('Escape');
    await key('a');
    await click('[data-prop="corners"] [data-value="sharp"]');
    await key('Escape');
  }

  // The colour palette: opened beside the style panel; a card set on a rectangle in one undo step; one colour to
  // the line or the background; to an arrow's line; the next style when nothing is selected.
  if (part(2)) {
    stub.msgResponse = 1;
    await menuCmd('new'); await key('Escape');
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
    await js(`document.getElementById('canvas').focus()`);
    const before = await js(`JSON.parse(JSON.stringify(window.__konaiDebug.state.currentStyle))`);
    const get = async (id) => (await els()).find((e) => e.id === id);
    const open = () => js(`!document.getElementById('palette').hidden`);
    const swatch = (hue, level) => click(`#palette-grid [data-hue="${hue}"][data-level="${level}"]`);
    const mode = (m) => click(`#palette-modes [data-mode="${m}"]`);
    await key('r'); await drag([[600, 300], [650, 340], [700, 380]]);
    const R = (await els()).at(-1);
    await click('#palette-button'); await sleep(150);
    const box = await js(`(() => { const p = document.getElementById('palette').getBoundingClientRect(), s = document.getElementById('style-panel').getBoundingClientRect(); return [Math.round(p.left), Math.round(s.right), document.querySelectorAll('#palette-grid .palette-swatch').length]; })()`);
    const fits = await js(`(() => { const p = document.getElementById('style-panel'); return [p.hidden, p.scrollWidth, p.clientWidth]; })()`);
    check('the style panel of a selected rectangle needs no sideways scrolling', !fits[0] && fits[1] <= fits[2], JSON.stringify(fits));
    check('palette: the palette button opens it beside the style panel, 40 colours, saved open', await open() && box[0] > box[1] && box[2] === 40 && (await prefsFile()).paletteOpen === true, JSON.stringify(box));
    await mode('card');
    await swatch('skyBlue', 1); await sleep(150);
    const C = await get(R.id);
    check('palette: カード on Sky Blue gives the rectangle a solid 2 background and a 4 line', C.backgroundColor === '#b3e3fc' && C.strokeColor === '#1153bf' && C.fillStyle === 'solid' && (await prefsFile()).paletteMode === 'card', JSON.stringify([C.backgroundColor, C.strokeColor, C.fillStyle]));
    await js(`document.getElementById('canvas').focus()`);
    await key('z', ['control']); await sleep(200);
    const U = await get(R.id);
    check('palette: one undo takes the whole set back', U.backgroundColor === R.backgroundColor && U.strokeColor === R.strokeColor && U.fillStyle === R.fillStyle, JSON.stringify([U.backgroundColor, U.strokeColor]));
    await key('z', ['control', 'shift']); await sleep(200);
    await sel(R.id); await sleep(100);
    await mode('single');
    await swatch('red', 4); await sleep(100);
    const L4 = await get(R.id);
    await swatch('green', 2); await sleep(100);
    const L2 = await get(R.id);
    check('palette: 1色 puts 4 on the line and 2 on the background', L4.strokeColor === '#cb103d' && L4.backgroundColor === '#b3e3fc' && L2.backgroundColor === '#adf2b4' && L2.strokeColor === '#cb103d', JSON.stringify([L4.strokeColor, L2.backgroundColor]));
    await key('Escape');
    await key('a'); await drag([[750, 300], [800, 320], [850, 340]]);
    const K = (await els()).at(-1);
    await swatch('purple', 2); await sleep(100);
    check('palette: an arrow alone takes even a light step as its line', (await get(K.id)).strokeColor === '#d1c3fc', (await get(K.id)).strokeColor);
    await key('Escape');
    await key('r');
    await mode('icon');
    await swatch('yellow', 5);
    const next = await js(`JSON.parse(JSON.stringify(window.__konaiDebug.state.currentStyle))`);
    check('palette: with nothing selected, アイコン sets the next shape\'s colours', next.backgroundColor === '#fbb005' && next.strokeColor === '#77500a', JSON.stringify([next.backgroundColor, next.strokeColor]));
    await key('Escape');
    // A rectangle, an arrow and a text together: one undo step; the arrow and text take the line only.
    await key('t'); await clickAt(900, 450); await sleep(300); await js(`document.activeElement.value = 'Hi'; document.activeElement.dispatchEvent(new Event('input'))`); await key('Escape'); await sleep(200);
    const T = (await els()).at(-1);
    await sel(R.id, K.id, T.id); await sleep(100);
    const beforeMix = JSON.stringify(await els());
    await mode('card');
    await swatch('orange', 3); await sleep(150);
    const [mr, mk, mt] = await Promise.all([get(R.id), get(K.id), get(T.id)]);
    await js(`document.getElementById('canvas').focus()`);
    await key('z', ['control']); await sleep(200);
    check('palette: a set on a rectangle, an arrow and a text is one undo step; the arrow and text take its line', T.type === 'text' && mr.backgroundColor === '#fbd8a4' && mr.strokeColor === '#b96b0b' && mk.strokeColor === '#b96b0b' && mt.strokeColor === '#b96b0b' && JSON.stringify(await els()) === beforeMix, JSON.stringify([mr.backgroundColor, mk.strokeColor, mt.strokeColor]));
    await key('Escape');
    // The fill tool takes one colour: the clicked one, or a set's background.
    await key('g');
    await mode('single'); await swatch('skyBlue', 4);
    const fill1 = await js(`window.__konaiDebug.state.currentFillStyle.color`);
    await mode('card'); await swatch('green', 5);
    const fill2 = await js(`window.__konaiDebug.state.currentFillStyle.color`);
    check('palette: with the fill tool, 1色 gives the clicked colour and a set its background', fill1 === '#1153bf' && fill2 === '#adf2b4', JSON.stringify([fill1, fill2]));
    await key('Escape');
    // A narrow window with the library open: the palette stays clear of the drawer.
    {
      const [ww, wh] = win.getContentSize();
      win.setContentSize(700, wh); await sleep(400);
      await key('l', ['control']); await sleep(400);
      const clear = await js(`(() => { const p = document.getElementById('palette').getBoundingClientRect(), d = document.getElementById('library').getBoundingClientRect(); return [Math.round(p.right), Math.round(d.left)]; })()`);
      await key('l', ['control']); await sleep(300);
      win.setContentSize(ww, wh); await sleep(400);
      check('palette: in a narrow window it stays clear of the library drawer', clear[0] <= clear[1], JSON.stringify(clear));
    }
    // Put the next style back and close the palette (saved).
    await mode('single');
    await js(`window.__konaiDebug.state.currentStyle = ${JSON.stringify(before)}`);
    await click('#palette-button'); await sleep(150);
    check('palette: the button closes it, saved closed', !(await open()) && (await prefsFile()).paletteOpen === false);
  }

  // Labels: a rectangle's middle and corner texts by double click, Enter, undo; an arrow's label; the panel rows.
  if (part(2)) {
    stub.msgResponse = 1;
    await menuCmd('new'); await key('Escape');
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
    await js(`document.getElementById('canvas').focus()`);
    const get = async (id) => (await els()).find((e) => e.id === id);
    const realDbl = async (x, y) => {
      for (const n of [1, 2]) { wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: n }); wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: n }); await sleep(40); }
      await sleep(300);
    };
    const typeIn = async (text) => { await js(`(() => { const t = document.getElementById('text-editor'); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input')); })()`); await sleep(150); };
    const editing = () => js(`!document.getElementById('text-editor').hidden`);
    await key('r');
    await click('.swatches[data-prop="strokeColor"][data-palette~="shape"] [data-value="#e03131"]');
    await click('[data-prop="backgroundColor"][data-palette="shape"] [data-value="transparent"]');
    await drag([[600, 300], [700, 350], [800, 400]]);
    const R = (await els()).at(-1);
    await key('Escape');
    await realDbl(700, 350);
    const open1 = await editing();
    await typeIn('D30V30F5\n12V→5V');
    await key('Escape'); await sleep(300);
    const L1 = await get(R.id);
    check('label: a double click on a rectangle\'s middle writes its middle text, two lines', open1 && L1.labels?.center === 'D30V30F5\n12V→5V', JSON.stringify(L1.labels));
    await realDbl(792, 306);
    await typeIn('VOUT');
    {
      // While typing, the shape, its other texts and the text typed so far all show.
      const img = await picture();
      const m = { w: img.getSize().width, b: img.toBitmap() };
      const reddish = (x, y) => { const i = (y * m.w + x) * 4; const [r, g, b] = [m.b[i + 2], m.b[i + 1], m.b[i]]; return r > 150 && g < 140 && b < 140; };
      let mid = 0, corner = 0;
      for (let y = 325; y <= 375; y++) for (let x = 640; x <= 760; x++) if (reddish(x, y)) mid++;
      for (let y = 305; y <= 325; y++) for (let x = 750; x <= 795; x++) if (reddish(x, y)) corner++;
      check('label: while typing, the shape, its other texts and the new text show', mid > 80 && corner > 15, JSON.stringify({ mid, corner }));
    }
    await key('Escape'); await sleep(300);
    const L2 = await get(R.id);
    check('label: a double click near the top right corner writes there', L2.labels?.topRight === 'VOUT' && L2.labels.center === L1.labels.center, JSON.stringify(L2.labels));
    {
      const img = await picture();
      const m = { w: img.getSize().width, b: img.toBitmap() };
      const reddish = (x, y) => { const i = (y * m.w + x) * 4; const [r, g, b] = [m.b[i + 2], m.b[i + 1], m.b[i]]; return r > 150 && g < 140 && b < 140; };
      let mid = 0, corner = 0;
      for (let y = 325; y <= 375; y++) for (let x = 640; x <= 760; x++) if (reddish(x, y)) mid++;
      for (let y = 305; y <= 325; y++) for (let x = 750; x <= 795; x++) if (reddish(x, y)) corner++;
      check('label: the texts are drawn in the line colour, in the middle and the corner', mid > 80 && corner > 15, JSON.stringify({ mid, corner }));
    }
    await js(`document.getElementById('canvas').focus()`);
    await key('z', ['control']); await sleep(200);
    const U = await get(R.id);
    check('label: undo takes the last text away in one step', U.labels?.topRight === undefined && U.labels?.center === L1.labels.center, JSON.stringify(U.labels));
    await key('z', ['control', 'shift']); await sleep(200);
    // Enter on the selected rectangle edits its middle text.
    await sel(R.id); await sleep(100);
    await key('Enter'); await sleep(200);
    const value = await js(`document.getElementById('text-editor').value`);
    await key('Escape'); await sleep(200);
    check('label: Enter on a selected shape opens its middle text', value === 'D30V30F5\n12V→5V', JSON.stringify(value));
    // The panel: font and size rows for a labelled shape; size 大 makes the middle text 28.
    await sel(R.id); await sleep(100);
    const rows = await js(`[...document.querySelectorAll('#style-panel section')].filter((s) => !s.hidden).map((s) => s.dataset.section).join()`);
    await js(`(() => { const r = document.getElementById('text-size'); r.value = '28'; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')); })()`); await sleep(150);
    check('label: a labelled shape shows フォント and 文字の大きさ; the slider at 28 makes it 28', rows.includes('fontFamily') && rows.includes('labelSize') && !rows.includes('labelSide') && (await get(R.id)).labelSize === 28, rows);
    await key('Escape');
    // Moving the rectangle keeps its texts.
    await drag([[605, 380], [620, 390], [640, 400]]);
    const Mv = await get(R.id);
    check('label: moving the shape takes its texts along', Mv.x === R.x + 35 && JSON.stringify(Mv.labels) === JSON.stringify(L2.labels), JSON.stringify([Mv.x - R.x]));
    await key('Escape');
    // An arrow's label by double click, beside it; 線上 puts it on the line.
    await key('a'); await drag([[500, 550], [650, 550], [900, 550]]);
    const K = (await els()).at(-1);
    await key('Escape');
    await realDbl(700, 550);
    await typeIn('+12V→VIN');
    await key('Escape'); await sleep(300);
    const K1 = await get(K.id);
    await sel(K.id); await sleep(100);
    const lrows = await js(`[...document.querySelectorAll('#style-panel section')].filter((s) => !s.hidden).map((s) => s.dataset.section).join()`);
    await click('[data-prop="labelSide"] [data-value="on"]'); await sleep(150);
    check('label: a double click on an arrow writes its label; ラベルの位置 線上 puts it on the line', K1.label === '+12V→VIN' && lrows.includes('labelSide') && (await get(K.id)).labelSide === 'on', JSON.stringify([K1.label, lrows]));
    await key('Escape');
    // A double click on the label's text (above the line) opens it again.
    await sel(K.id); await sleep(100);
    await click('[data-prop="labelSide"] [data-value="beside"]'); await sleep(150);
    await key('Escape');
    await realDbl(700, 536);
    const lv = await js(`document.getElementById('text-editor').value`);
    await key('Escape'); await sleep(200);
    check('label: a double click on a line label\'s text opens it', lv === '+12V→VIN', JSON.stringify(lv));
    await key('Escape');
    // Emptied, a text is taken away (the rectangle has moved: its middle now).
    await realDbl(Math.round(Mv.x + Mv.width / 2), Math.round(Mv.y + Mv.height / 2));
    await typeIn('');
    await key('Escape'); await sleep(300);
    const E = await get(R.id);
    check('label: emptied, the middle text is taken away', E.labels?.center === undefined && E.labels?.topRight === 'VOUT', JSON.stringify(E.labels));
    await key('Escape');
    await key('r');
    await click('.swatches[data-prop="strokeColor"][data-palette~="shape"] [data-value="#1e1e1e"]');
    await key('Escape');
  }

  // The operations entry point: shapes, labels and a connection in one call are one undo step; a bad list
  // changes nothing; a stale revision is refused; the scene reads back for an agent.
  if (part(2)) {
    stub.msgResponse = 1;
    await menuCmd('new'); await key('Escape');
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
    const ops = [
      { op: 'create', ref: 'api', element: { type: 'rectangle', x: 500, y: 200, width: 180, height: 80, labels: { center: 'API Server' }, style: { backgroundColor: '#b3e3fc', fillStyle: 'solid' } } },
      { op: 'create', ref: 'db', element: { type: 'ellipse', x: 800, y: 400, width: 140, height: 100, labels: { center: 'MySQL' } } },
      { op: 'connect', from: 'api', to: 'db', kind: 'arrow', route: 'elbow', label: 'SQL' },
    ];
    const rev0 = await js(`window.__konaiDebug.describeScene().revision`);
    const r = await js(`window.__konaiDebug.applyOps(${JSON.stringify(ops)})`);
    const after = await els();
    const scene = await js(`window.__konaiDebug.describeScene()`);
    check('ops: two shapes with texts and an elbow arrow between them in one call', r.ok && after.length === 3 && after[2].type === 'arrow' && after[2].startBinding?.elementId === r.refs.api && after[0].labels?.center === 'API Server' && scene.revision === rev0 + 1 && scene.elements[2].from === r.refs.api, JSON.stringify(r.ok ? r.refs : r));
    {
      // (Looked at again when the page had not drawn yet: a slow machine may take a moment.)
      let blue = [255, 255, 255];
      for (let i = 0; i < 5 && !(blue[2] > 220 && blue[0] < 200); i++) {
        await sleep(i ? 300 : 100);
        const img = await wc.capturePage();
        const m = { w: img.getSize().width, b: img.toBitmap() };
        const i4 = (215 * m.w + 520) * 4;
        blue = [m.b[i4 + 2], m.b[i4 + 1], m.b[i4]];
      }
      check('ops: they are drawn (the solid pale blue box)', blue[2] > 220 && blue[0] < 200, JSON.stringify(blue));
    }
    const bad = await js(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, width: 10, height: 10 } }, { op: 'move', ids: ['nobody'], dx: 1, dy: 1 }])`);
    check('ops: a list with a bad operation changes nothing and says which and why', !bad.ok && bad.index === 1 && /nobody/.test(bad.error) && (await els()).length === 3, JSON.stringify(bad));
    const stale = await js(`window.__konaiDebug.applyOps([{ op: 'delete', ids: [${JSON.stringify(r.refs.db)}] }], { expectedRevision: ${rev0} })`);
    check('ops: a list made from an older look of the drawing is refused', !stale.ok && /revision/.test(stale.error) && (await els()).length === 3, JSON.stringify(stale));
    await js(`document.getElementById('canvas').focus()`);
    await key('z', ['control']); await sleep(200);
    check('ops: one undo takes the whole call back', (await els()).length === 0);
    await key('z', ['control', 'shift']); await sleep(200);
    check('ops: redo brings it all back', (await els()).length === 3);
    await key('Escape');
  }

  // ---- groups: グループ化 from the menu, one click chooses all, double click enters, Escape leaves ----
  if (part(3)) {
    stub.msgResponse = 1;
    await menuCmd('new');
    await js(`window.__konaiDebug.applyOps([
      { op: 'create', ref: 'a', element: { type: 'rectangle', x: 500, y: 200, width: 160, height: 80, labels: { center: 'A' } } },
      { op: 'create', ref: 'b', element: { type: 'rectangle', x: 700, y: 200, width: 160, height: 80 } },
      { op: 'create', ref: 't', element: { type: 'text', x: 520, y: 320, text: 'note' } },
      { op: 'create', ref: 'solo', element: { type: 'rectangle', x: 500, y: 420, width: 160, height: 80 } },
    ])`);
    await sleep(300);
    const gs = () => js(`window.__konaiDebug.state.editingGroupId`);
    const selN = async () => (await js(`window.__konaiDebug.state.selectedIds.size`));
    const at = async (sx, sy) => { const v = await view(); return [(sx + v.scrollX) * v.zoom, (sy + v.scrollY) * v.zoom]; };
    const dbl = (p) => js(`document.getElementById('canvas').dispatchEvent(new MouseEvent('dblclick', { clientX: ${p[0]}, clientY: ${p[1]}, bubbles: true }))`);
    const first = await els();
    const gIds = { a: first.find((e) => e.labels?.center === 'A').id, b: first.find((e) => e.type === 'rectangle' && e.x === 700).id, t: first.find((e) => e.type === 'text').id, solo: first.find((e) => e.y === 420).id };
    const byText = async () => { const l = await els(); return { a: l.find((e) => e.id === gIds.a), b: l.find((e) => e.id === gIds.b), t: l.find((e) => e.id === gIds.t), solo: l.find((e) => e.id === gIds.solo) }; };
    let E = await byText();
    await js(`window.__konaiDebug.select(${JSON.stringify([E.a.id, E.b.id, E.t.id])})`);
    await rightClick(...(await at(580, 240)));
    check('groups: the menu offers グループ化 (and not yet 解除)', (await menuItems()).includes('group') && !(await disabled('group')) && (await disabled('ungroup')));
    await pick('group');
    E = await byText();
    const gid = E.a.groupIds?.[0];
    check('groups: グループ化 makes one group of the three', !!gid && E.b.groupIds?.[0] === gid && E.t.groupIds?.[0] === gid && !E.solo.groupIds);
    await key('Escape'); await clickAt(...(await at(1100, 600)));
    await clickAt(...(await at(530, 330)));
    check('groups: one click on a member chooses the whole group', (await selN()) === 3);
    const [tx, ty] = await at(530, 330);
    await drag([[tx, ty], [tx + 20, ty + 10], [tx + 40, ty + 20]]);
    E = await byText();
    check('groups: dragging moves all of it', Math.abs(E.a.x - 500 - 40 / (await view()).zoom) < 2 && Math.abs(E.b.x - 700 - 40 / (await view()).zoom) < 2);
    const aC = await at(E.a.x + 80, E.a.y + 40);
    await clickAt(...aC); await dbl(aC); await sleep(300);
    check('groups: a double click enters the group and chooses one', (await gs()) === gid && (await selN()) === 1 && !(await js(`!!document.getElementById('text-editor') && document.activeElement === document.getElementById('text-editor')`)));
    const before = (await byText()).b.x, aBefore = (await byText()).a.x;
    // An unfilled rectangle is taken by its outline: grab its top edge (a quarter along, clear of the handles).
    const aTop = await at(aBefore + 40, (await byText()).a.y);
    await drag([aTop, [aTop[0] + 10, aTop[1]], [aTop[0] + 30, aTop[1]]]);
    E = await byText();
    check('groups: inside, dragging moves only that one', E.b.x === before && E.a.x > aBefore + 5, JSON.stringify([E.a.x, aBefore, E.b.x, before]));
    const aC2 = await at(E.a.x + 80, E.a.y + 40);
    await clickAt(...aC2); await dbl(aC2); await sleep(300);
    check('groups: inside, a double click edits the shape\'s text as before', await js(`document.activeElement === document.getElementById('text-editor')`));
    await key('Escape'); await sleep(200);
    await key('Escape'); await sleep(200);
    check('groups: Escape leaves the group and the choice is the whole group again', (await gs()) === null && (await selN()) === 3, `${await gs()} ${await selN()}`);
    E = await byText();
    const shiftClick = async (p) => {
      wc.sendInputEvent({ type: 'mouseDown', x: p[0], y: p[1], button: 'left', clickCount: 1, modifiers: ['shift'] });
      wc.sendInputEvent({ type: 'mouseUp', x: p[0], y: p[1], button: 'left', clickCount: 1, modifiers: ['shift'] });
      await sleep(200);
    };
    const soloTop = await at(E.solo.x + 80, E.solo.y), tP = await at(E.t.x + 5, E.t.y + 5);
    await clickAt(...soloTop);
    await shiftClick(tP);
    const four = await selN();
    await shiftClick(tP);
    check('groups: Shift+click on a member adds and takes away the whole group', four === 4 && JSON.stringify(await selIds()) === JSON.stringify([E.solo.id]), `${four} ${JSON.stringify(await selIds())}`);
    await key('Escape');
    // A box over half of the group chooses nothing of it.
    const p1 = await at(480, 180), p2 = await at(680, 300);
    await drag([p1, [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2], p2]);
    check('groups: a box over part of a group does not choose it', (await selN()) === 0, String(await selN()));
    await clickAt(...(await at(E.t.x + 5, E.t.y + 5)));
    await key('g', ['control', 'shift']); await sleep(200);
    E = await byText();
    check('groups: Ctrl+Shift+G takes the group apart', !E.a.groupIds && !E.b.groupIds && !E.t.groupIds && (await selN()) === 3);
    // Taken apart, one of them let go (Shift+click), then undo: the group is back and chosen whole.
    await shiftClick(await at(E.t.x + 5, E.t.y + 5));
    const two = await selN();
    await key('z', ['control']); await sleep(200);
    E = await byText();
    check('groups: one undo puts it back, chosen whole', E.a.groupIds?.[0] === gid && two === 2 && (await selN()) === 3, `${two} ${await selN()}`);
    await key('g', ['control', 'shift']); await sleep(200);
    await js(`window.__konaiDebug.select(${JSON.stringify([E.a.id, E.b.id])})`);
    await key('g', ['control']); await sleep(200);
    E = await byText();
    const g2 = E.a.groupIds?.[0];
    check('groups: Ctrl+G groups the choice', !!g2 && E.b.groupIds?.[0] === g2 && !E.t.groupIds);
    await key('d', ['control']); await sleep(300);
    const dup = (await els()).filter((e) => e.groupIds?.length && e.groupIds[0] !== g2);
    check('groups: Ctrl+D makes a group of its own', dup.length === 2 && dup[0].groupIds[0] === dup[1].groupIds[0] && (await selN()) === 2);
    // Inside the copy's group, then undo (the copy goes): out again, nothing left half chosen.
    await key('Escape');
    const cC = await at(dup[0].x + 40, dup[0].y + 20);
    await clickAt(...cC); await dbl(cC); await sleep(300);
    const inside = await gs();
    await key('z', ['control']); await sleep(300);
    check('groups: undo while inside leaves the group that is gone', inside === dup[0].groupIds[0] && (await gs()) === null, `${inside} ${await gs()} ${await selN()}`);
    // Saved and opened again, the groups are there.
    const gfile = path.join(profile, 'groups.konai');
    stub.nextSave = { canceled: false, filePath: gfile };
    await menuCmd('saveAs');
    const saved = JSON.parse(fs.readFileSync(gfile, 'utf8'));
    check('groups: saved in the file', saved.elements.filter((e) => e.groupIds?.length).length === 2, JSON.stringify(saved.elements.map((e) => e.groupIds)));
    // An element in no group still edits its text on a double click.
    const sC = await at(E.solo.x + 80, E.solo.y + 40);
    await key('Escape');
    await clickAt(...sC); await dbl(sC); await sleep(300);
    check('groups: a shape in no group edits its text on a double click as before', await js(`document.activeElement === document.getElementById('text-editor')`));
    await key('Escape'); await sleep(200);
  }

  // ---- 配置 (align, distribute, fixed spacing) in the style panel ----
  if (part(3)) {
    stub.msgResponse = 1;
    await menuCmd('new');
    await js(`window.__konaiDebug.applyOps([
      { op: 'create', ref: 'a', element: { type: 'rectangle', x: 520, y: 200, width: 100, height: 60 } },
      { op: 'create', ref: 'b', element: { type: 'rectangle', x: 560, y: 300, width: 160, height: 50 } },
      { op: 'create', ref: 'c', element: { type: 'rectangle', x: 540, y: 420, width: 120, height: 70 } },
      { op: 'create', ref: 'p', element: { type: 'rectangle', x: 800, y: 200, width: 100, height: 60 } },
      { op: 'create', ref: 'q', element: { type: 'text', x: 810, y: 210, text: 'in' } },
      { op: 'group', ref: 'g', ids: ['p', 'q'] },
    ])`);
    await sleep(300);
    const L = await els();
    const id = { a: L.find((e) => e.x === 520).id, b: L.find((e) => e.x === 560).id, c: L.find((e) => e.x === 540).id, p: L.find((e) => e.x === 800).id, q: L.find((e) => e.type === 'text').id };
    const get2 = async (k) => (await els()).find((e) => e.id === id[k]);
    const shown = () => js(`!document.querySelector('[data-section="layout"]').hidden && !document.getElementById('style-panel').hidden`);
    const pressed = (sel) => js(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b || b.disabled) return false; b.click(); return true; })()`);
    await js(`window.__konaiDebug.select(${JSON.stringify([id.a])})`); await sleep(150);
    const oneHidden = !(await shown());
    await js(`window.__konaiDebug.select(${JSON.stringify([id.p])})`); await sleep(150);
    const groupHidden = !(await shown());
    await js(`window.__konaiDebug.select(${JSON.stringify([id.a, id.b])})`); await sleep(150);
    check('layout: 配置 shows for two things, not for one shape or one group', oneHidden && groupHidden && (await shown()));
    check('layout: 均等 needs three', await js(`document.querySelector('[data-distribute="vertical"]').disabled`));
    await js(`window.__konaiDebug.select(${JSON.stringify([id.a, id.b, id.c])})`); await sleep(150);
    const undoBefore = await js(`window.__konaiDebug.history.canUndo()`);
    await pressed('[data-align="left"]'); await sleep(200);
    check('layout: 左揃え lines up the left edges', (await get2('a')).x === 520 && (await get2('b')).x === 520 && (await get2('c')).x === 520);
    await pressed('[data-align="left"]'); await sleep(200);
    await key('z', ['control']); await sleep(200);
    check('layout: one undo step, and doing it again adds none', undoBefore && (await get2('b')).x === 560, String((await get2('b')).x));
    await key('z', ['control', 'shift']); await sleep(200);
    await pressed('[data-distribute="vertical"]'); await sleep(200);
    {
      const [A, B, C] = [await get2('a'), await get2('b'), await get2('c')];
      check('layout: 均等 makes the gaps equal, the ends kept', A.y === 200 && C.y === 420 && Math.abs((B.y - (A.y + A.height)) - (C.y - (B.y + B.height))) < 0.01, JSON.stringify([A.y, B.y, C.y]));
    }
    await js(`(() => { const i = document.getElementById('layout-gap'); i.value = '20'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); })()`);
    await pressed('[data-space-dir="vertical"]');
    await pressed('#layout-apply'); await sleep(200);
    {
      const [A, B, C] = [await get2('a'), await get2('b'), await get2('c')];
      check('layout: 間隔 20 places them 20 apart from the first', A.y === 200 && B.y === 280 && C.y === 350, JSON.stringify([A.y, B.y, C.y]));
    }
    // A group moves whole.
    await js(`window.__konaiDebug.select(${JSON.stringify([id.a, id.p])})`); await sleep(150);
    await pressed('[data-align="bottom"]'); await sleep(200);
    {
      const [P, Q] = [await get2('p'), await get2('q')];
      check('layout: a group is laid out as one', P.y === 200 && Q.y === 210, JSON.stringify([P.y, Q.y]));
    }
    // No room to distribute: a toast, nothing moves.
    await js(`window.__konaiDebug.applyOps([{ op: 'update', id: ${JSON.stringify(id.b)}, set: { x: 560, y: 210 } }])`);
    await js(`window.__konaiDebug.select(${JSON.stringify([id.a, id.b, id.c])})`); await sleep(150);
    await js(`document.getElementById('toast').hidden = true`);
    await js(`window.__konaiDebug.applyOps([{ op: 'update', id: ${JSON.stringify(id.c)}, set: { y: 230 } }])`);
    await js(`window.__konaiDebug.select(${JSON.stringify([id.a, id.b, id.c])})`); await sleep(150);
    const before2 = JSON.stringify([(await get2('a')).y, (await get2('b')).y, (await get2('c')).y]);
    await pressed('[data-distribute="vertical"]'); await sleep(300);
    check('layout: with no room 均等 says so and moves nothing', JSON.stringify([(await get2('a')).y, (await get2('b')).y, (await get2('c')).y]) === before2 && (await js(`document.getElementById('toast').textContent`)).includes('余白'), await js(`document.getElementById('toast').textContent`));
    const prefs = (await prefsWritten());
    check('layout: the gap and its direction are remembered', prefs.layoutGap === 20 && prefs.layoutDirection === 'vertical', JSON.stringify([prefs.layoutGap, prefs.layoutDirection]));
    await key('Escape');
  }

  // ---- 配置 → 自動 (auto layout by the lines that connect things) ----
  if (part(3)) {
    stub.msgResponse = 1;
    await menuCmd('new');
    const made = await js(`window.__konaiDebug.applyOps([
      { op: 'create', ref: 'a', element: { type: 'rectangle', x: 600, y: 300, width: 120, height: 60 } },
      { op: 'create', ref: 'b', element: { type: 'rectangle', x: 610, y: 310, width: 120, height: 60 } },
      { op: 'create', ref: 'c', element: { type: 'rectangle', x: 620, y: 320, width: 120, height: 60 } },
      { op: 'create', ref: 'p', element: { type: 'rectangle', x: 900, y: 300, width: 100, height: 60 } },
      { op: 'create', ref: 'q', element: { type: 'text', x: 910, y: 310, text: 'in' } },
      { op: 'group', ref: 'g', ids: ['p', 'q'] },
      { op: 'connect', ref: 'ab', from: 'a', to: 'b' }, { op: 'connect', ref: 'bc', from: 'b', to: 'c', route: 'elbow', label: 'x' }, { op: 'connect', ref: 'cp', from: 'c', to: 'p' },
    ])`);
    await sleep(300);
    const id = made.refs;
    const one = async (k) => (await els()).find((e) => e.id === id[k]);
    const rowShown = () => js(`(() => { const r = document.querySelector('[data-section="layout"] .layout-auto'); return !!r && !document.querySelector('[data-section="layout"]').hidden && !document.getElementById('style-panel').hidden && r.getClientRects().length > 0; })()`);
    const press = (sel) => js(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b || b.disabled) return false; b.click(); return true; })()`);
    const apart = (A, B) => A.x + A.width <= B.x || B.x + B.width <= A.x || A.y + A.height <= B.y || B.y + B.height <= A.y;
    await js(`window.__konaiDebug.select(${JSON.stringify([id.p])})`); await sleep(150);
    const hiddenForGroup = !(await rowShown());
    await js(`window.__konaiDebug.select(${JSON.stringify([id.a, id.b, id.c, id.p, id.ab, id.bc, id.cp])})`); await sleep(150);
    check('auto layout: the 自動 row shows for two things or more, not for one group', hiddenForGroup && (await rowShown()));
    const rev0 = await js(`window.__konaiDebug.state.revision`);
    await press('[data-auto-layout="TB"]'); await sleep(250);
    {
      const [A, B, C, P, Q, BC] = [await one('a'), await one('b'), await one('c'), await one('p'), await one('q'), await one('bc')];
      check('auto layout: ↓ puts connected boxes in ranks from top to bottom, none on another', A.y < B.y && B.y < C.y && C.y < P.y && apart(A, B) && apart(B, C) && apart(C, P), JSON.stringify([A, B, C, P].map((e) => [e.x, e.y])));
      check('auto layout: a group moves whole and lines keep their route and label', Q.x - P.x === 10 && Q.y - P.y === 10 && BC.route === 'elbow' && BC.label === 'x' && BC.startBinding.elementId === id.b, JSON.stringify([Q.x - P.x, Q.y - P.y, BC.route]));
    }
    const rev1 = await js(`window.__konaiDebug.state.revision`);
    await press('[data-auto-layout="TB"]'); await sleep(250);
    const rev2 = await js(`window.__konaiDebug.state.revision`);
    check('auto layout: one undo step, and doing it again adds none', rev1 === rev0 + 1 && rev2 === rev1, JSON.stringify([rev0, rev1, rev2]));
    await key('z', ['control']); await sleep(250);
    {
      const [A, B, C] = [await one('a'), await one('b'), await one('c')];
      check('auto layout: one undo puts everything back', A.x === 600 && A.y === 300 && B.x === 610 && B.y === 310 && C.x === 620 && C.y === 320, JSON.stringify([A, B, C].map((e) => [e.x, e.y])));
    }
    await js(`window.__konaiDebug.select(${JSON.stringify([id.a, id.b, id.c, id.p])})`); await sleep(150);
    await press('[data-auto-layout="LR"]'); await sleep(250);
    {
      const [A, B, C, P] = [await one('a'), await one('b'), await one('c'), await one('p')];
      check('auto layout: → puts them in ranks from left to right', A.x < B.x && B.x < C.x && C.x < P.x && apart(A, B) && apart(B, C) && apart(C, P), JSON.stringify([A, B, C, P].map((e) => [e.x, e.y])));
    }
    // A frame drawn round two boxes: its insides are laid out and it is fitted round them (frames read from places).
    await menuCmd('new');
    const framed = await js(`window.__konaiDebug.applyOps([
      { op: 'create', ref: 'f', element: { type: 'rectangle', x: 500, y: 200, width: 500, height: 300 } },
      { op: 'create', ref: 'a', element: { type: 'rectangle', x: 520, y: 380, width: 100, height: 60 } },
      { op: 'create', ref: 'b', element: { type: 'rectangle', x: 800, y: 230, width: 100, height: 60 } },
      { op: 'create', ref: 'o', element: { type: 'rectangle', x: 500, y: 600, width: 100, height: 60 } },
      { op: 'connect', from: 'a', to: 'b' }, { op: 'connect', from: 'b', to: 'o' },
    ])`);
    await sleep(300);
    await js(`window.__konaiDebug.select(${JSON.stringify(['f', 'a', 'b', 'o'].map((k) => framed.refs[k]))})`); await sleep(150);
    await press('[data-auto-layout="TB"]'); await sleep(250);
    {
      const L = await els();
      const [F, A, B, O] = ['f', 'a', 'b', 'o'].map((k) => L.find((e) => e.id === framed.refs[k]));
      check('auto layout: a frame is fitted round its insides and stands above what follows', F.x === A.x - 24 && F.width === 100 + 48 && A.y < B.y && F.y + F.height === B.y + 60 + 24 && F.y + F.height < O.y, JSON.stringify([F, A, B, O].map((e) => [e.x, e.y, e.width, e.height])));
    }
    await key('Escape');
  }

  // ---- diagram operation: keys, one undo step, copies without a key, the direction saved with the drawing ----
  if (part(3)) {
    stub.msgResponse = 1;
    await menuCmd('new');
    const DIAGRAM = { op: 'diagram', layout: 'LR', nodes: [{ key: 'web', label: 'Web' }, { key: 'api', label: 'API' }, { key: 'db', label: 'DB', shape: 'ellipse' }], edges: [{ from: 'web', to: 'api' }, { from: 'api', to: 'db' }], groups: [{ key: 'app', label: 'APP', members: ['api'] }] };
    const rev0 = await js(`window.__konaiDebug.state.revision`);
    const made = await js(`window.__konaiDebug.applyOps([${JSON.stringify(DIAGRAM)}])`);
    await sleep(300);
    const keyOf = async (key) => (await els()).find((e) => e.key === key);
    {
      const [web, api, db, app] = [await keyOf('web'), await keyOf('api'), await keyOf('db'), await keyOf('app')];
      check('diagram: one operation draws keyed boxes, lines and a frame, left to right', made.ok && made.warnings.length === 0 && (await els()).length === 6 && web.x < api.x && api.x < db.x && app.x < api.x && db.type === 'ellipse', JSON.stringify(made).slice(0, 200));
    }
    const rev1 = await js(`window.__konaiDebug.state.revision`);
    await js(`window.__konaiDebug.applyOps([${JSON.stringify(DIAGRAM)}])`); await sleep(200);
    const rev2 = await js(`window.__konaiDebug.state.revision`);
    check('diagram: one undo step, and the same diagram again adds none', rev1 === rev0 + 1 && rev2 === rev1, JSON.stringify([rev0, rev1, rev2]));
    // A second diagram without a direction adds a box and keeps left to right.
    const webId = (await keyOf('web')).id;
    await js(`window.__konaiDebug.applyOps([{ op: 'diagram', nodes: [{ key: 'cache', label: 'Redis' }], edges: [{ from: 'db', to: 'cache' }] }])`); await sleep(250);
    {
      const [web, db, cache] = [await keyOf('web'), await keyOf('db'), await keyOf('cache')];
      check('diagram: a second one adds by key, keeps ids and the direction', web.id === webId && db.x < cache.x && Math.abs(db.y - cache.y) < 80 && (await js(`window.__konaiDebug.state.diagramDirection`)) === 'LR', JSON.stringify([web.x, db.x, cache.x, cache.y]));
    }
    // Copies carry no key: duplicate (Ctrl+D) and copy and paste.
    await js(`window.__konaiDebug.select(${JSON.stringify([webId])})`); await sleep(150);
    await key('d', ['control']); await sleep(250);
    {
      const L = await els();
      const copies = L.filter((e) => e.type === 'rectangle' && e.labels && e.labels.center === 'Web');
      check('diagram: a duplicate has no key, the original keeps it', copies.length === 2 && copies.filter((e) => e.key === 'web').length === 1 && copies.filter((e) => e.key === undefined).length === 1, JSON.stringify(copies.map((e) => e.key)));
    }
    // Saved with the drawing and back when it is read: keys and the direction.
    const text = await js(`window.__konaiDebug.sceneText()`);
    const saved = JSON.parse(text);
    check('diagram: keys and the direction are in the saved drawing', saved.appState.diagramDirection === 'LR' && saved.version === 2 && saved.elements.filter((e) => e.key).length === 8, JSON.stringify([saved.appState.diagramDirection, saved.elements.filter((e) => e.key).length]));
    await key('z', ['control']); await sleep(200); await key('z', ['control']); await sleep(200); await key('z', ['control']); await sleep(250);
    check('diagram: undo steps back through the duplicate, the second diagram and the first', (await els()).length === 0, String((await els()).length));
    await key('Escape');
  }

  // ---- render with id tags (the MCP render's showIds): tags over the picture only, nothing kept ----
  if (part(3)) {
    stub.msgResponse = 1;
    await menuCmd('new');
    await js(`window.__konaiDebug.applyOps([{ op: 'diagram', nodes: [{ key: 'web', label: 'Web' }, { key: 'api', label: 'API' }, { key: 'db', label: 'DB', shape: 'ellipse' }], edges: [{ from: 'web', to: 'api', label: 'https' }, { from: 'api', to: 'db' }], groups: [{ key: 'app', label: 'APP', members: ['api'] }] },
      { op: 'create', element: { type: 'text', x: 400, y: 40, text: 'no key' } }])`);
    await sleep(300);
    const text = await js(`window.__konaiDebug.sceneText()`);
    const count = (await els()).length;
    const size = (url) => js(`new Promise((ok) => { const i = new Image(); i.onload = () => ok([i.naturalWidth, i.naturalHeight]); i.src = ${JSON.stringify(url)}; })`);
    const plain = await js(`window.__konaiDebug.renderDrawing(${JSON.stringify(text)}, null, 1600)`);
    const off = await js(`window.__konaiDebug.renderDrawing(${JSON.stringify(text)}, null, 1600, false)`);
    const tagged = await js(`window.__konaiDebug.renderDrawing(${JSON.stringify(text)}, null, 1600, true)`);
    const tags = await js(`window.__konaiDebug.idTags ? window.__konaiDebug.idTags() : null`);
    const [pw, ph] = await size(plain), [tw, th] = await size(tagged);
    check('ids: without showIds the picture is as before', typeof plain === 'string' && plain === off);
    check('ids: with showIds the picture differs and has room for the tags round it', tagged !== plain && tw === pw + 40 && th === ph + 40, JSON.stringify([pw, ph, tw, th]));
    check('ids: one tag for each element, keys as they are and ids from their start', Array.isArray(tags) && tags.length === count && ['web', 'api', 'db', 'app', 'web>api', 'api>db'].every((k) => tags.some((t) => t.text === k)) && tags.filter((t) => t.text.length === 4 && !['web', 'api', 'app'].includes(t.text)).length === 1, JSON.stringify(tags && tags.map((t) => t.text)));
    if (Array.isArray(tags)) {
      // The ground of every tag is dark where its left padding is; its text is 12 px whatever the picture's scale.
      const dark = await js(`new Promise((ok) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(i, 0, 0); ok(${JSON.stringify(tags)}.map((t) => { const d = g.getImageData(Math.round(t.x + 2), Math.round(t.y + t.height / 2), 1, 1).data; return d[0] < 90 && d[1] < 90 && d[2] < 90; })); }; i.src = ${JSON.stringify(tagged)}; })`);
      check('ids: each tag is drawn where it was placed, inside the picture', dark.every(Boolean) && tags.every((t) => t.x >= 0 && t.y >= 0 && t.x + t.width <= tw && t.y + t.height <= th && (t.height === 16 || t.height === 20)), JSON.stringify(dark));
      const overlap = tags.some((p, i) => tags.some((q, j) => i < j && p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height));
      check('ids: no tag lies on another', !overlap);
    }
    // A region: the picture keeps the region's size; only what is in it is tagged.
    const region = { x: -50, y: -50, width: 300, height: 200 };
    const regionPlain = await js(`window.__konaiDebug.renderDrawing(${JSON.stringify(text)}, ${JSON.stringify(region)}, 1600)`);
    const regionTagged = await js(`window.__konaiDebug.renderDrawing(${JSON.stringify(text)}, ${JSON.stringify(region)}, 1600, true)`);
    const regionTags = await js(`window.__konaiDebug.idTags ? window.__konaiDebug.idTags() : []`);
    check('ids: a region keeps its size and tags only what is in it', JSON.stringify(await size(regionPlain)) === JSON.stringify(await size(regionTagged)) && regionTags.length > 0 && regionTags.length < count, JSON.stringify([await size(regionPlain), await size(regionTagged), regionTags.length]));
    // Nothing of the tags is kept: the drawing is what it was.
    const after = await els();
    check('ids: the drawing itself is untouched', after.length === count && (await js(`window.__konaiDebug.sceneText()`)).includes('"no key"') && !JSON.stringify(after).includes('"tag"'));
    await key('Escape');
  }

  // ---- box shapes: drawn as themselves, and the 形 row of the style panel changes a box's shape ----
  if (part(3)) {
    stub.msgResponse = 1;
    await menuCmd('new');
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
    const EIGHT = ['cylinder', 'cloud', 'person', 'document', 'hexagon', 'parallelogram', 'trapezoid', 'pill'];
    const made = await js(`window.__konaiDebug.applyOps([
      { op: 'create', ref: 'r', element: { type: 'rectangle', x: 300, y: 120, width: 160, height: 80, labels: { center: 'box' }, key: 'r' } },
      { op: 'create', ref: 'e', element: { type: 'ellipse', x: 500, y: 120, width: 120, height: 80, key: 'e' } },
      { op: 'create', ref: 't', element: { type: 'text', x: 700, y: 120, text: 'words', key: 't' } },
      ...${JSON.stringify(EIGHT)}.map((type, i) => ({ op: 'create', ref: type, element: { type, x: 300 + (i % 4) * 200, y: 260 + Math.floor(i / 4) * 160, width: 160, height: 110, key: type, style: { backgroundColor: 'yellow', fillStyle: 'solid' } } })),
      { op: 'connect', from: 'r', to: 'cloud', key: 'line' },
    ])`);
    await sleep(400);
    const keyed = async (k) => (await els()).find((e) => e.key === k);
    const rowShown = () => js(`(() => { const sec = document.querySelector('#style-panel [data-section="shape"]'); return !!sec && !sec.hidden && !document.getElementById('style-panel').hidden; })()`);
    const pick = async (keys) => { await js(`window.__konaiDebug.select(${JSON.stringify(await Promise.all(keys.map(async (k) => (await keyed(k)).id)))})`); await sleep(200); };
    const pressedShapes = () => js(`[...document.querySelectorAll('#shape-row [data-shape-name]')].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset.shapeName)`);
    check('shapes: the operations make all eight, each a rectangle carrying its shape', made.ok && (await Promise.all(EIGHT.map(async (k) => (await keyed(k)).type === 'rectangle' && (await keyed(k)).shape === k))).every(Boolean), JSON.stringify(made).slice(0, 200));
    // The row: for box shapes only; its buttons come from the catalogue.
    await pick(['r']);
    const forRect = await rowShown();
    const names = await js(`[...document.querySelectorAll('#shape-row [data-shape-name]')].map((b) => b.dataset.shapeName)`);
    const labelled = await js(`[...document.querySelectorAll('#shape-row [data-shape-name]')].every((b) => b.getAttribute('aria-label') && b.querySelector('svg path'))`);
    check('shapes: the 形 row shows for a rectangle with the twelve shapes of the catalogue, each with its name and picture', forRect && names.join() === 'rectangle,ellipse,diamond,cylinder,cloud,person,document,hexagon,parallelogram,trapezoid,pill,triangle' && labelled && (await pressedShapes()).join() === 'rectangle', JSON.stringify([forRect, names, await pressedShapes()]));
    await pick(['e']); const forEllipse = (await rowShown()) && (await pressedShapes()).join() === 'ellipse';
    await pick(['cylinder']); const forCylinder = (await rowShown()) && (await pressedShapes()).join() === 'cylinder';
    await pick(['t']); const forText = await rowShown();
    await pick(['r', 'line']); const withLine = await rowShown();
    await pick(['r', 'e']); const mixed = (await rowShown()) && (await pressedShapes()).length === 0;
    check('shapes: the row is for box shapes only, and marks the shape chosen (none when they differ)', forEllipse && forCylinder && !forText && !withLine && mixed, JSON.stringify([forEllipse, forCylinder, forText, withLine, mixed]));
    // Picking one changes the chosen box in place, as one undo step.
    await pick(['r']);
    const before = await keyed('r');
    const rev0 = await js(`window.__konaiDebug.state.revision`);
    await js(`document.querySelector('#shape-row [data-shape-name="cylinder"]').click()`); await sleep(250);
    const after = await keyed('r');
    const rev1 = await js(`window.__konaiDebug.state.revision`);
    check('shapes: picking 円柱 makes the rectangle a cylinder in place and marks it', after.id === before.id && after.type === 'rectangle' && after.shape === 'cylinder' && after.x === before.x && after.width === before.width && after.labels.center === 'box' && rev1 === rev0 + 1 && (await pressedShapes()).join() === 'cylinder', JSON.stringify([after.shape, rev0, rev1, await pressedShapes()]));
    await js(`document.querySelector('#shape-row [data-shape-name="cylinder"]').click()`); await sleep(250);
    const rev2 = await js(`window.__konaiDebug.state.revision`);
    await key('z', ['control']); await sleep(250);
    const undone = await keyed('r');
    check('shapes: the same shape again adds no undo step, and one undo brings the rectangle back', rev2 === rev1 && undone.type === 'rectangle' && undone.shape === undefined, JSON.stringify([rev1, rev2, undone.shape]));
    // Two boxes at once, to a shape that is an element type of its own; undo once.
    await pick(['r', 'e']);
    await js(`document.querySelector('#shape-row [data-shape-name="diamond"]').click()`); await sleep(250);
    const both = [(await keyed('r')).type, (await keyed('e')).type];
    await key('z', ['control']); await sleep(250);
    check('shapes: several boxes change together and come back with one undo', both.join() === 'diamond,diamond' && (await keyed('r')).type === 'rectangle' && (await keyed('e')).type === 'ellipse', JSON.stringify(both));
    // Drawn as themselves: ink inside each box, and a hexagon's corner left as the background.
    await js(`window.__konaiDebug.select([])`);
    const shotImg = await picture();
    const shot = shotImg.toBitmap();
    const size = shotImg.getSize();
    const zoomF = await js(`window.devicePixelRatio`);
    const rect0 = await js(`(() => { const r = document.getElementById('canvas').getBoundingClientRect(); return [r.left, r.top]; })()`);
    const pixel = (sx, sy) => { const px = Math.round((rect0[0] + sx) * zoomF), py = Math.round((rect0[1] + sy) * zoomF); const i = (py * size.width + px) * 4; return [shot[i + 2], shot[i + 1], shot[i]]; };
    const yellow = ([r, g, b]) => r > 200 && g > 180 && b < 215 && r - b > 40;
    const white = ([r, g, b]) => r > 240 && g > 240 && b > 240;
    const filledMiddle = await Promise.all(EIGHT.filter((k) => k !== 'person').map(async (k) => { const e = await keyed(k); return yellow(pixel(e.x + e.width / 2, e.y + e.height * 0.6)); }));
    const hex = await keyed('hexagon'), pill = await keyed('pill'), para = await keyed('parallelogram');
    check('shapes: each is filled inside its outline; a hexagon, a pill and a parallelogram leave their box corners empty', filledMiddle.every(Boolean) && white(pixel(hex.x + 3, hex.y + 3)) && white(pixel(pill.x + 3, pill.y + 3)) && white(pixel(para.x + 3, para.y + 3)), JSON.stringify(filledMiddle));
    // A line to the cloud ends near its outline, short of its box.
    const line = await keyed('line'), cloud = await keyed('cloud');
    const end = [line.x + line.points[line.points.length - 1][0], line.y + line.points[line.points.length - 1][1]];
    check('shapes: a line to a cloud stops at the cloud, inside its box', end[0] > cloud.x && end[0] < cloud.x + cloud.width && end[1] > cloud.y + 2 && end[1] < cloud.y + cloud.height, JSON.stringify(end));
    // Saved and read again: the shapes are kept, the file's version is 2.
    const saved = JSON.parse(await js(`window.__konaiDebug.sceneText()`));
    check('shapes: kept in the saved drawing', saved.version === 2 && EIGHT.every((k) => saved.elements.some((e) => e.key === k && e.type === 'rectangle' && e.shape === k)));
    if (process.env.KONAI_SHAPES_SHOT) { await pick(['hexagon']); require('node:fs').writeFileSync(process.env.KONAI_SHAPES_SHOT, (await wc.capturePage()).toPNG()); }
    await key('Escape');
  }

  // ---- 全体を表示 and the small map: only the view changes (T-01 … T-20 of the owner's spec) ----
  if (part(3)) {
    stub.msgResponse = 1;
    await menuCmd('new'); await key('Escape');
    const nav = () => js(`JSON.parse(JSON.stringify(window.__konaiDebug.navigator()))`);
    const setView = async (v) => { await js(`(() => { const d = window.__konaiDebug; d.state.view = ${JSON.stringify(v)}; d.select([]); })()`); await sleep(150); };
    const ops = async (list) => { const r = await js(`window.__konaiDebug.applyOps(${JSON.stringify(list)})`); await sleep(200); return r; };
    const pageSize = () => js(`[innerWidth, innerHeight]`);
    const hideToast = () => js(`document.getElementById('toast').hidden = true`);
    /** Every element's box (a line's from its points) on the screen. */
    const boxesOnScreen = async () => {
      const v = await view();
      return (await els()).map((e) => {
        const xs = e.points ? e.points.map((p) => e.x + p[0]) : [e.x, e.x + e.width], ys = e.points ? e.points.map((p) => e.y + p[1]) : [e.y, e.y + e.height];
        return { left: (Math.min(...xs) + v.scrollX) * v.zoom, right: (Math.max(...xs) + v.scrollX) * v.zoom, top: (Math.min(...ys) + v.scrollY) * v.zoom, bottom: (Math.max(...ys) + v.scrollY) * v.zoom };
      });
    };
    const allInside = async () => { const [w, h] = await pageSize(); return (await boxesOnScreen()).every((b) => b.left >= 48 - 0.5 && b.right <= w - 48 + 0.5 && b.top >= 84 - 0.5 && b.bottom <= h - 64 + 0.5); };
    const centreScene = async () => { const v = await view(); const [w, h] = await pageSize(); return [w / (2 * v.zoom) - v.scrollX, h / (2 * v.zoom) - v.scrollY]; };
    const unchanged = async () => JSON.stringify([await els(), await js(`[window.__konaiDebug.state.revision, window.__konaiDebug.state.dirty, window.__konaiDebug.history.canUndo(), window.__konaiDebug.history.canRedo(), [...window.__konaiDebug.state.selectedIds].join()]`)]);
    const fitDisabled = () => js(`document.getElementById('fit-view').disabled`);
    const zoomLabel = () => js(`document.getElementById('zoom-reset').textContent`);

    // An empty drawing: the button is off and the key does nothing.
    await setView({ zoom: 1.5, scrollX: 40, scrollY: -30 });
    await js(`document.getElementById('canvas').focus()`);
    await key('1', ['shift']); await sleep(150);
    check('nav: with nothing drawn the button is off and Shift+1 does nothing', await fitDisabled() && JSON.stringify(await view()) === JSON.stringify({ zoom: 1.5, scrollX: 40, scrollY: -30 }));

    // A small drawing far away: brought to the middle of the room at 100 %, not blown up.
    await ops([{ op: 'create', element: { type: 'rectangle', x: 900, y: 500, width: 120, height: 80 } }]);
    await setView({ zoom: 3, scrollX: 0, scrollY: 0 });
    await click('#fit-view'); await sleep(200);
    {
      const [w, h] = await pageSize(); const [b] = await boxesOnScreen(); const v = await view();
      check('nav: a small drawing is shown at 100 %, in the middle of the room under the toolbar', !(await fitDisabled()) && v.zoom === 1 && Math.abs((b.left + b.right) / 2 - w / 2) < 0.5 && Math.abs((b.top + b.bottom) / 2 - (84 + h - 64) / 2) < 0.5, JSON.stringify([v, b]));
    }

    // A drawing over positive and negative places, the view far from it: one press shows all of it; nothing else changes.
    await ops([
      { op: 'create', ref: 'a', element: { type: 'rectangle', x: -1800, y: -1400, width: 200, height: 120, labels: { center: 'far left' } } },
      { op: 'create', ref: 'b', element: { type: 'ellipse', x: 2600, y: 1500, width: 160, height: 100 } },
      { op: 'connect', from: 'a', to: 'b' },
      { op: 'create', element: { type: 'text', x: 300, y: -900, text: 'title' } },
    ]);
    await js(`window.__konaiDebug.select([window.__konaiDebug.state.elements[0].id])`);
    await js(`(() => { const d = window.__konaiDebug; d.state.view = { zoom: 2, scrollX: 9000, scrollY: 9000 }; })()`);
    const beforeFit = await unchanged();
    await click('#fit-view'); await sleep(250);
    const fitted = await view();
    check('nav: 全体を表示 from a far, empty place shows every element inside the margins (T-01, T-02)', await allInside() && fitted.zoom < 1 && fitted.zoom > 0.1, JSON.stringify(fitted));
    check('nav: the zoom label follows (T-08)', await zoomLabel() === `${Math.round(fitted.zoom * 100)}%`, await zoomLabel());
    check('nav: elements, selection, undo and the unsaved mark are as they were (T-16)', await unchanged() === beforeFit);

    // The keyboard: the button by Tab and Enter; Shift+1 on the canvas; not while a text is typed.
    await setView({ zoom: 2, scrollX: 9000, scrollY: 9000 });
    await js(`document.getElementById('fit-view').focus()`);
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }); wc.sendInputEvent({ type: 'char', keyCode: '\r' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' }); await sleep(250);
    check('nav: the button takes the focus and Enter presses it (T-20)', await js(`document.getElementById('fit-view').tabIndex === 0`) && await allInside() && (await view()).zoom < 1, JSON.stringify(await view()));
    await setView({ zoom: 2, scrollX: 9000, scrollY: 9000 });
    // (The first box chosen again, as at the click: the style panel is open, and the drawing goes beside it.)
    await js(`window.__konaiDebug.select([window.__konaiDebug.state.elements[0].id])`);
    await js(`document.getElementById('canvas').focus()`);
    await key('1', ['shift']); await sleep(250);
    check('nav: Shift+1 shows the whole drawing, and the tool stays', JSON.stringify(await view()) === JSON.stringify(fitted) && await js(`window.__konaiDebug.state.tool === 'selection'`));
    await setView({ zoom: 1, scrollX: 9000, scrollY: 9000 });
    await key('t'); await clickAt(600, 400); await sleep(150);
    await key('1', ['shift']); await sleep(150);
    check('nav: Shift+1 while a text is typed is the text\'s', (await view()).scrollX === 9000 && await js(`document.activeElement === document.getElementById('text-editor')`));
    await key('Escape'); await key('v'); await sleep(100);

    // Too big for 10 %: centred at 10 %, and said. Undo then takes the far box away as ever.
    const count = (await els()).length;
    await ops([{ op: 'create', element: { type: 'rectangle', x: 90000, y: 0, width: 100, height: 100 } }]);
    await hideToast();
    await click('#fit-view'); await sleep(250);
    {
      const v = await view(); const [cx] = await centreScene();
      check('nav: a drawing too big for 10 % is centred at 10 % with a message (T-07)', v.zoom === 0.1 && Math.abs(cx - (-1800 + 90100) / 2) < 30 && await js(`(() => { const t = document.getElementById('toast'); return !t.hidden && t.textContent.includes('10%'); })()`), JSON.stringify([v, cx]));
    }
    await hideToast();
    await js(`document.getElementById('canvas').focus()`);
    await key('z', ['control']); await sleep(250);
    check('nav: undo after it undoes the last change of the drawing, not the view (T-16)', (await els()).length === count && (await view()).zoom === 0.1);
    await click('#fit-view'); await sleep(250);

    // ---- the small map ----
    const mapShown = () => js(`(() => { const m = document.getElementById('minimap'), o = document.getElementById('minimap-open'); return [!m.hidden && getComputedStyle(m).display !== 'none', !o.hidden && getComputedStyle(o).display !== 'none']; })()`);
    check('map: closed at first — a button at the bottom right, nothing drawn', JSON.stringify(await mapShown()) === '[false,true]' && (await nav()).draws === 0 && (await nav()).shown === null);
    await click('#minimap-open'); await sleep(400);
    const opened = await nav();
    check('map: the button opens it; that is kept in the preferences', JSON.stringify(await mapShown()) === '[true,false]' && opened.open && opened.shown !== null && opened.draws > 0 && (await prefsFile()).minimapOpen === true, JSON.stringify(opened));
    const mapOrigin = () => js(`(() => { const r = document.getElementById('minimap-canvas').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()`);
    const toMap = (t, x, y) => [(x - t.x) * t.scale + t.offsetX, (y - t.y) * t.scale + t.offsetY];
    /** The frame the map should show for the view as it is. */
    const expectedFrame = async (t) => { const v = await view(); const [w, h] = await pageSize(); const [x, y] = toMap(t, -v.scrollX, -v.scrollY); return { x, y, width: w / v.zoom * t.scale, height: h / v.zoom * t.scale }; };
    const frameMatches = async () => { const n = await nav(); if (!n.shown) return false; const e = await expectedFrame(n.shown.transform); const f = n.shown.frame; return Math.abs(f.x + f.width / 2 - (e.x + e.width / 2)) < 0.01 && Math.abs(f.y + f.height / 2 - (e.y + e.height / 2)) < 0.01 && Math.abs(f.width - Math.max(6, e.width)) < 0.01 && Math.abs(f.height - Math.max(6, e.height)) < 0.01; };
    check('map: the frame is the view', await frameMatches());
    // Zoom buttons, the wheel and the hand: the frame follows each (T-08).
    await click('#zoom-in'); await sleep(200);
    const afterZoom = await frameMatches();
    wc.sendInputEvent({ type: 'mouseWheel', x: 500, y: 400, deltaX: -60, deltaY: -90, canScroll: true }); await sleep(250);
    const afterWheel = await frameMatches();
    await key('h'); await drag([[500, 400], [430, 360], [380, 300]]); await key('v'); await sleep(200);
    check('map: after the zoom button, the wheel and the hand the frame is still the view, and the label the zoom (T-08)', afterZoom && afterWheel && await frameMatches() && await zoomLabel() === `${Math.round((await view()).zoom * 100)}%`);

    // A click outside the frame: that place comes to the middle, at the same zoom (T-09).
    await setView({ zoom: 1, scrollX: 1900, scrollY: 1500 });
    const clickOnMap = async (sceneX, sceneY) => { const n = await nav(); const [mx, my] = toMap(n.shown.transform, sceneX, sceneY); const [left, top] = await mapOrigin(); mouse('mouseMove', left + mx, top + my); await clickAt(left + mx, top + my); return n.shown.transform.scale; };
    const stateBeforeMap = await unchanged();
    {
      const scale = await clickOnMap(2680, 1550);
      const [cx, cy] = await centreScene();
      check('map: a click outside the frame brings that place to the middle, zoom kept (T-09)', Math.abs(cx - 2680) <= 1 / scale && Math.abs(cy - 1550) <= 1 / scale && (await view()).zoom === 1, JSON.stringify([cx, cy, scale]));
    }
    // The room round the map (its padding) is nothing.
    {
      const v = await view(); const [left, top] = await mapOrigin();
      await clickAt(left + 2, top + 2);
      check('map: a click on the room round the map does nothing', JSON.stringify(await view()) === JSON.stringify(v));
    }
    // Far from everything, the map still shows the drawing and the view (T-11).
    await setView({ zoom: 1, scrollX: -30000, scrollY: -20000 });
    {
      const n = await nav(); const a = n.shown.area, f = n.shown.frame;
      const inMap = (b) => b.x >= -0.01 && b.y >= -0.01 && b.x + b.width <= 240.01 && b.y + b.height <= 160.01;
      check('map: far from the drawing, both the drawing and the view are on the map (T-11)', inMap(a) && inMap(f) && await frameMatches(), JSON.stringify(n.shown));
    }

    // The frame dragged: while held the map keeps its transform; let go outside the map, it is worked out again (T-10).
    await setView({ zoom: 1, scrollX: 1900, scrollY: 1500 });
    {
      const n0 = await nav(); const v0 = await view(); const t0 = n0.shown.transform; const f = n0.shown.frame;
      const [left, top] = await mapOrigin();
      const sx = left + f.x + f.width / 2, sy = top + f.y + f.height / 2;
      mouse('mouseMove', sx, sy); mouse('mouseDown', sx, sy); await sleep(60);
      const hold = (x, y) => wc.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y), button: 'left', modifiers: ['leftButtonDown'] });
      for (let k = 1; k <= 5; k++) { hold(sx + 12 * k, sy + 6 * k); await sleep(30); }
      await sleep(150);
      const n1 = await nav(); const v1 = await view();
      check('map: while the frame is held the map keeps its transform and the view moves by the drag over that scale (T-10)', n1.dragging && JSON.stringify(n1.shown.transform) === JSON.stringify(t0) && Math.abs((v0.scrollX - v1.scrollX) - 60 / t0.scale) < 0.01 && Math.abs((v0.scrollY - v1.scrollY) - 30 / t0.scale) < 0.01 && v1.zoom === 1
        && Math.abs(n1.shown.frame.x - f.x - 60) < 0.01 && Math.abs(n1.shown.frame.y - f.y - 30) < 0.01, JSON.stringify([v0, v1, t0.scale]));
      // Out of the map, to the left and up, and let go there.
      for (let k = 1; k <= 6; k++) { hold(sx - 60 * k, sy - 40 * k); await sleep(30); }
      await sleep(120);
      const v2 = await view();
      const held = await nav();
      mouse('mouseUp', sx - 360, sy - 240); await sleep(300);
      const n3 = await nav(); const v3 = await view();
      check('map: dragged outside the map the view goes on evenly; on release the map is worked out again (T-10)', held.dragging && JSON.stringify(held.shown.transform) === JSON.stringify(t0) && Math.abs((v0.scrollX - v2.scrollX) - (-360) / t0.scale) < 0.01 && Math.abs((v0.scrollY - v2.scrollY) - (-240) / t0.scale) < 0.01
        && !n3.dragging && JSON.stringify(v3) === JSON.stringify(v2) && n3.shown.transform.scale !== t0.scale && await frameMatches(), JSON.stringify([v2, v3, n3.shown.transform.scale, t0.scale]));
    }
    // A drag cut short (pointercancel): nothing is left of it (T-12).
    await setView({ zoom: 1, scrollX: 1900, scrollY: 1500 });
    {
      const n0 = await nav(); const f = n0.shown.frame; const [left, top] = await mapOrigin();
      const sx = left + f.x + f.width / 2, sy = top + f.y + f.height / 2;
      mouse('mouseMove', sx, sy); mouse('mouseDown', sx, sy); await sleep(60);
      wc.sendInputEvent({ type: 'mouseMove', x: Math.round(sx + 10), y: Math.round(sy), button: 'left', modifiers: ['leftButtonDown'] }); await sleep(80);
      const during = (await nav()).dragging;
      await js(`document.getElementById('minimap-canvas').dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, bubbles: true }))`); await sleep(150);
      const after = await nav(); const v = await view();
      wc.sendInputEvent({ type: 'mouseMove', x: Math.round(sx + 40), y: Math.round(sy), button: 'left', modifiers: ['leftButtonDown'] }); await sleep(80);
      const still = JSON.stringify(await view()) === JSON.stringify(v);
      mouse('mouseUp', sx + 40, sy); await sleep(150);
      const scale = await clickOnMap(2680, 1550);
      const [cx, cy] = await centreScene();
      check('map: a cancelled drag leaves nothing behind; the next click works (T-12)', during && !after.dragging && still && Math.abs(cx - 2680) <= 1 / scale && Math.abs(cy - 1550) <= 1 / scale, JSON.stringify([during, after.dragging, still, cx, cy]));
    }
    check('map: clicks and drags on the map changed no element, selection, undo step or unsaved mark (T-16)', await unchanged() === stateBeforeMap);

    // With the rectangle tool: the map is not the canvas (T-19).
    {
      await key('r'); await sleep(80);
      const before = await unchanged(); const [left, top] = await mapOrigin();
      await clickAt(left + 120, top + 80);
      await drag([[left + 60, top + 50], [left + 120, top + 90], [left + 180, top + 120]]);
      check('map: with a drawing tool chosen, clicks and drags on the map draw and select nothing (T-19)', await unchanged() === before && await js(`window.__konaiDebug.state.tool === 'rectangle' && window.__konaiDebug.state.selectedIds.size === ${before.includes('[""]') ? 0 : 'window.__konaiDebug.state.selectedIds.size'}`));
      await key('v'); await sleep(80);
    }

    // The drawing changes: the map and the next 全体を表示 take it in (T-13).
    await click('#fit-view'); await sleep(250);
    {
      const n0 = await nav();
      const made = await ops([{ op: 'create', ref: 'far', element: { type: 'diamond', x: 5000, y: 2500, width: 200, height: 140 } }]);
      const n1 = await nav();
      await click('#fit-view'); await sleep(250);
      const insideAfterAdd = await allInside();
      await ops([{ op: 'move', ids: [made.refs.far], dx: -14000, dy: 0 }]);
      const n2 = await nav();
      await ops([{ op: 'delete', ids: [made.refs.far] }]);
      const n3 = await nav();
      check('map: a thing made, moved and deleted changes the map each time, and 全体を表示 takes it in (T-13)', n1.groundDraws > n0.groundDraws && n1.shown.transform.scale < n0.shown.transform.scale && insideAfterAdd && n2.groundDraws > n1.groundDraws && JSON.stringify(n2.shown.area) !== JSON.stringify(n1.shown.area) && n3.groundDraws > n2.groundDraws, JSON.stringify([n0.shown.transform.scale, n1.shown.transform.scale, n2.shown.area, n3.shown.area]));
      await click('#fit-view'); await sleep(250);
    }
    // While only the view moves the shapes are not drawn again: the frame alone.
    {
      // (A view inside the drawing: the map is the drawing's box, whatever the view does in it.)
      await setView({ zoom: 1, scrollX: -200, scrollY: -100 });
      const n0 = await nav();
      await setView({ zoom: 1, scrollX: -260, scrollY: -40 }); await setView({ zoom: 1.2, scrollX: -300, scrollY: -80 });
      const n1 = await nav();
      check('map: a view that moves inside the map redraws the frame, not the shapes', n1.draws > n0.draws && n1.groundDraws === n0.groundDraws, JSON.stringify([n0.draws, n1.draws, n0.groundDraws, n1.groundDraws]));
    }

    // The window resized, and a page shown bigger (device pixel ratio 1.5): a click still lands where it shows (T-14).
    {
      const [ww, wh] = win.getContentSize();
      win.setContentSize(ww - 240, wh - 120); await sleep(500);
      await setView({ zoom: 1, scrollX: 1900, scrollY: 1500 });
      const scale = await clickOnMap(2680, 1550);
      const [cx, cy] = await centreScene();
      const resized = Math.abs(cx - 2680) <= 1 / scale && Math.abs(cy - 1550) <= 1 / scale && await frameMatches();
      win.setContentSize(700, wh); await sleep(500);
      const narrow = JSON.stringify(await mapShown()) === '[false,false]';
      win.setContentSize(ww, wh); await sleep(500);
      check('map: after the window is resized a click lands where the map shows it; a narrow window has no map (T-14)', resized && narrow && JSON.stringify(await mapShown()) === '[true,false]' && await frameMatches(), JSON.stringify([resized, narrow, cx, cy]));
      wc.setZoomFactor(1.5); await sleep(600);
      await setView({ zoom: 1, scrollX: 1900, scrollY: 1500 });
      const n = await nav(); const [mx, my] = toMap(n.shown.transform, 2680, 1550); const [left, top] = await mapOrigin();
      // Input is in the window's own px: the page's times its zoom factor.
      mouse('mouseMove', (left + mx) * 1.5, (top + my) * 1.5); await clickAt((left + mx) * 1.5, (top + my) * 1.5);
      const [zx, zy] = await centreScene();
      const dpr = await js(`[window.devicePixelRatio, document.getElementById('minimap-canvas').width, document.getElementById('minimap-canvas').height]`);
      wc.setZoomFactor(1); await sleep(600);
      check('map: at a device pixel ratio of 1.5 the map is drawn sharper and a click still lands (T-14)', dpr[0] === 1.5 && dpr[1] === 360 && dpr[2] === 240 && Math.abs(zx - 2680) <= 1.5 / n.shown.transform.scale && Math.abs(zy - 1550) <= 1.5 / n.shown.transform.scale, JSON.stringify([dpr, zx, zy]));
    }

    // Closed: nothing is drawn; opened again it shows what the drawing is now (T-15).
    {
      await click('#minimap-close'); await sleep(400);
      const closed = await nav();
      await ops([{ op: 'create', ref: 'late', element: { type: 'rectangle', x: -9000, y: 0, width: 300, height: 200 } }]);
      await click('#zoom-in'); await sleep(200);
      const still = await nav();
      const prefClosed = (await prefsFile()).minimapOpen === false;
      await click('#minimap-open'); await sleep(400);
      const again = await nav();
      const [ax] = [again.shown.area.x];
      check('map: closed it draws nothing; opened again it shows the drawing as it now is; both are kept (T-15)', JSON.stringify(await mapShown()) === '[true,false]' && !closed.open && closed.shown === null && still.draws === closed.draws && still.groundDraws === closed.groundDraws && prefClosed
        && again.groundDraws > still.groundDraws && Math.abs(toMap(again.shown.transform, -9000, 0)[0] - ax) < 0.01 && (await prefsFile()).minimapOpen === true, JSON.stringify([closed.draws, still.draws, again.shown.area]));
    }
    // An empty drawing: the map says so, and takes no clicks.
    await menuCmd('new'); await key('Escape');
    {
      const v = await view(); const [left, top] = await mapOrigin();
      await clickAt(left + 40, top + 40);
      check('map: with nothing drawn it says so and a click does nothing (T-05)', await js(`!document.getElementById('minimap-empty').hidden`) && JSON.stringify(await view()) === JSON.stringify(v) && await fitDisabled());
    }

    // A diagram wider than the window, made through the 型から作る window: shown whole by itself; a small one leaves the view.
    {
      const make = async (text) => {
        await setView({ zoom: 1, scrollX: 0, scrollY: 0 });
        await click('#more-button'); await sleep(150); await click('#more-menu [data-item=kinds]'); await sleep(200);
        await click('#kind-tabs [data-kind=sequence]');
        await js(`(() => { const t = document.getElementById('kind-text'); t.focus(); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
        await click('#kind-run'); await sleep(600);
      };
      await make(Array.from({ length: 13 }, (_, i) => `s${i} -> s${i + 1}: Step ${i + 1}`).join('\n'));
      const v = await view();
      check('nav: a diagram wider than the window is shown whole after it is made', (await els()).length === 41 && v.zoom < 1 && await allInside(), JSON.stringify([(await els()).length, v]));
      await js(`document.getElementById('canvas').focus()`);
      await key('z', ['control']); await sleep(250);
      await make('a -> b: x');
      check('nav: a diagram that is all in sight leaves the view as it is', (await els()).length === 5 && JSON.stringify(await view()) === JSON.stringify({ zoom: 1, scrollX: 0, scrollY: 0 }), JSON.stringify(await view()));
      await hideToast();
    }
    // Left closed, as it starts, for what comes after.
    await click('#minimap-close'); await sleep(300);
    await js(`document.getElementById('canvas').focus()`);
  }

  // ---- 効果線: the window, placing by click and drag, the background row, undo; moving the windows ----
  if (part(3)) {
    stub.msgResponse = 1;
    await menuCmd('new'); await key('Escape');
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
    await js(`document.getElementById('canvas').focus()`);
    const rowsNow = () => js(`[...document.querySelectorAll('#style-panel section')].filter((s) => !s.hidden).map((s) => s.dataset.section).join()`);
    await key('k'); await sleep(150);
    const opened = await js(`(() => { const w = document.getElementById('effects'); return [!w.hidden, w.querySelectorAll('#effects-grid button svg path').length > 10, document.querySelectorAll('#effects-grid button').length]; })()`);
    check('effects: K opens the window with ten pictured buttons, saved open', opened[0] && opened[1] && opened[2] === 10 && (await prefsFile()).effectsOpen === true, JSON.stringify(opened));
    await click('#effects-grid [data-effect="heart"]'); await sleep(100);
    check('effects: ハート is pressed and is the tool', await js(`window.__konaiDebug.state.tool === 'effect' && window.__konaiDebug.state.currentEffectKind === 'heart' && document.querySelector('[data-effect="heart"]').getAttribute('aria-pressed') === 'true'`) && (await prefsFile()).currentEffectKind === 'heart');
    check('effects: the panel offers a background for a heart', (await rowsNow()).includes('backgroundColor'), await rowsNow());
    const count = (await els()).length;
    await clickAt(700, 400);
    const H = (await els()).at(-1);
    check('effects: a click places a heart of the usual size centred there, selected, the tool back to selection', (await els()).length === count + 1 && H.type === 'effect' && H.kind === 'heart' && H.width === 64 && H.height === 58 && H.x === 700 - 32 && H.y === 400 - 29
      && await js(`window.__konaiDebug.state.tool === 'selection' && [...window.__konaiDebug.state.selectedIds].join() === ${JSON.stringify(H.id)}`), JSON.stringify([H.x, H.y, H.width, H.height]));
    await click('#effects-grid [data-effect="check"]'); await sleep(100);
    check('effects: no background for a tick', !(await rowsNow()).includes('backgroundColor'), await rowsNow());
    await drag([[800, 300], [850, 330], [900, 360]]);
    const C = (await els()).at(-1);
    check('effects: a drag places one the size dragged', C.type === 'effect' && C.kind === 'check' && C.width === 100 && C.height === 60 && C.x === 800, JSON.stringify([C.x, C.width, C.height]));
    await sel(H.id, C.id); await sleep(100);
    check('effects: a heart with a tick shows the background row', (await rowsNow()).includes('backgroundColor'));
    await js(`document.getElementById('canvas').focus()`);
    await key('z', ['control']); await sleep(200);
    check('effects: undo takes the last one away in one step', (await els()).length === count + 1 && !(await els()).some((e) => e.id === C.id));
    // Moving the window by its bar; it stays in the page; double click puts it back.
    const at = () => js(`(() => { const r = document.getElementById('effects').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; })()`);
    const start = await at();
    const bar = await js(`(() => { const r = document.querySelector('#effects .float-bar h3').getBoundingClientRect(); return [Math.round(r.left + 10), Math.round(r.top + r.height / 2)]; })()`);
    await clickAt(...bar);
    check('effects: a plain click on the bar leaves the window where it is', JSON.stringify(await at()) === JSON.stringify(start) && !(await prefsFile()).windowPositions?.effects, JSON.stringify([start, await at()]));
    await drag([bar, [bar[0] + 60, bar[1] + 40], [bar[0] + 120, bar[1] + 200]]);
    const moved = await at();
    check('effects: dragging the bar moves the window, and its place is saved', moved[0] === start[0] + 120 && moved[1] === start[1] + 200 && (await prefsFile()).windowPositions?.effects?.x === moved[0], JSON.stringify([start, moved, (await prefsFile()).windowPositions, bar, await js(`(() => { const e = document.elementFromPoint(${bar[0]}, ${bar[1]}); return e ? e.tagName + '#' + e.id + '.' + e.className : 'none'; })()`)]));
    const far = await js(`(() => { const r = document.querySelector('#effects .float-bar h3').getBoundingClientRect(); return [Math.round(r.left + 10), Math.round(r.top + r.height / 2)]; })()`);
    await drag([far, [far[0] + 3000, far[1] + 3000], [far[0] + 5000, far[1] + 5000]]);
    const kept = await js(`(() => { const r = document.getElementById('effects').getBoundingClientRect(); return r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5 && r.left >= 0; })()`);
    check('effects: dragged far out, the window stays in the page', kept);
    const bar2 = await js(`(() => { const r = document.querySelector('#effects .float-bar h3').getBoundingClientRect(); return [Math.round(r.left + 10), Math.round(r.top + r.height / 2)]; })()`);
    const dbl = (x, y) => { for (const n of [1, 2]) { wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: n }); wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: n }); } };
    dbl(...bar2); await sleep(300);
    check('effects: a double click on the bar puts it back in its usual place', JSON.stringify(await at()) === JSON.stringify(start) && !(await prefsFile()).windowPositions?.effects, JSON.stringify([bar2, await at(), start]));
    // The palette moves the same way.
    await click('#palette-button'); await sleep(150);
    const pStart = await js(`(() => { const r = document.getElementById('palette').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; })()`);
    const pBar = await js(`(() => { const r = document.querySelector('#palette .float-bar h3').getBoundingClientRect(); return [Math.round(r.left + 10), Math.round(r.top + r.height / 2)]; })()`);
    await drag([pBar, [pBar[0] + 100, pBar[1] + 100], [pBar[0] + 300, pBar[1] + 150]]);
    const pMoved = await js(`(() => { const r = document.getElementById('palette').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; })()`);
    check('palette: its bar moves it too, saved', pMoved[0] === pStart[0] + 300 && pMoved[1] === pStart[1] + 150 && (await prefsFile()).windowPositions?.palette?.x === pMoved[0], JSON.stringify([pStart, pMoved]));
    await js(`document.querySelector('#palette .float-bar h3').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`); await sleep(100);
    await click('#palette .float-close'); await sleep(100);
    await click('#effects .float-close'); await sleep(100);
    check('effects: × closes both windows, saved closed', await js(`document.getElementById('palette').hidden && document.getElementById('effects').hidden`) && (await prefsFile()).effectsOpen === false && (await prefsFile()).paletteOpen === false);
  }

  // ---- 表: the size grid, pasted rows, column borders, resizing ----
  if (part(3)) {
    stub.msgResponse = 1;
    await menuCmd('new'); await key('Escape');
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
    await js(`document.getElementById('canvas').focus()`);
    const centre = (sel) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    const lastTable = async () => (await els()).filter((e) => e.type === 'table').at(-1);
    await click('#shape-menu-button'); await sleep(200);
    const items = await js(`[...document.querySelectorAll('#shape-menu [data-item]')].map((b) => b.dataset.item).join()`);
    check('table: the shapes list ends with 表', items.endsWith(',table'), items);
    await clickAt(...(await centre('#shape-menu [data-item=table]'))); await sleep(150);
    check('table: 表 opens the size grid of 10 × 8', await js(`!document.getElementById('table-grid').hidden && document.querySelectorAll('#table-grid-cells button').length === 80`));
    await clickAt(...(await centre('#table-grid-cells [data-rows="2"][data-cols="3"]'))); await sleep(250);
    const T = await lastTable();
    check('table: a 2 × 3 table placed, selected, header on; the grid closed', !!T && T.cells.length === 2 && T.columnWidths.length === 3 && T.header === true
      && await js(`document.getElementById('table-grid').hidden && window.__konaiDebug.state.selectedIds.size === 1 && window.__konaiDebug.state.selectedIds.has(${JSON.stringify(T?.id)})`), JSON.stringify(T && [T.cells.length, T.columnWidths]));
    // Its first border dragged 40 px right widens the first column by 40; undo puts it back.
    const w0 = T.columnWidths[0];
    await drag([[T.x + w0, T.y + T.height / 2], [T.x + w0 + 20, T.y + T.height / 2], [T.x + w0 + 40, T.y + T.height / 2]]);
    const W = await lastTable();
    check('table: dragging a column border widens that column only', W.columnWidths[0] === w0 + 40 && W.columnWidths[1] === T.columnWidths[1] && W.width === T.width + 40 && W.x === T.x, JSON.stringify([T.columnWidths, W.columnWidths]));
    await key('z', ['control']); await sleep(150);
    check('table: undo gives the width back in one step', (await lastTable()).columnWidths[0] === w0);
    // The bottom-right corner dragged to double the width doubles each column.
    await drag([[T.x + T.width, T.y + T.height], [T.x + T.width * 1.5, T.y + T.height + 10], [T.x + T.width * 2, T.y + T.height + 30]]);
    const R = await lastTable();
    check('table: a corner resize scales every column and the rows', R.columnWidths.every((w, i) => Math.abs(w - T.columnWidths[i] * 2) <= 1) && Math.abs(R.height - (T.height + 30)) <= 1 && R.x === T.x && R.y === T.y, JSON.stringify([T.columnWidths, R.columnWidths, R.height, T.height]));
    // Rows copied from a spreadsheet, pasted on the canvas, become a table at the mouse; a plain word does not.
    const count = (await els()).length;
    mouse('mouseMove', 600, 500); await pointerAt(600, 500); await sleep(80);
    const pasteText = (text) => js(`(() => { const dt = new DataTransfer(); dt.setData('text/plain', ${JSON.stringify(text)}); document.getElementById('canvas').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); })()`);
    await pasteText('Name\tPort\r\nweb\t80\r\n'); await sleep(250);
    const P = await lastTable();
    check('table: pasted tab-separated rows make a table at the mouse, header on, selected', (await els()).length === count + 1 && P.cells.length === 2 && P.columnWidths.length === 2 && P.cells[1][1].text === '80' && P.header
      && Math.abs(P.x + P.width / 2 - 600) <= 1 && Math.abs(P.y + P.height / 2 - 500) <= 1 && await js(`window.__konaiDebug.state.selectedIds.has(${JSON.stringify(P.id)})`), JSON.stringify(P && [P.x, P.y, P.width, P.height]));
    await pasteText('hello'); await sleep(200);
    check('table: a single word pasted makes nothing', (await els()).length === count + 1);

    // ---- cells: choosing, typing, keys, colours, rows and columns, copying ----
    const byId = async (id) => (await els()).find((e) => e.id === id);
    const cellCentre = (t, r, c) => [t.x + t.columnWidths.slice(0, c).reduce((a, b) => a + b, 0) + t.columnWidths[c] / 2, t.y + t.rowHeights.slice(0, r).reduce((a, b) => a + b, 0) + t.rowHeights[r] / 2];
    const chosenCells = () => js(`JSON.parse(JSON.stringify(window.__konaiDebug.state.cellSelection))`);
    const typing = () => js(`!document.getElementById('text-editor').hidden`);
    const typeIn = (text) => js(`(() => { const t = document.getElementById('text-editor'); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input')); })()`);
    await clickAt(...cellCentre(P, 1, 0)); await sleep(100);
    let cs = await chosenCells();
    check('table: a second click on the selected table chooses that cell', !!cs && cs.id === P.id && cs.anchor.row === 1 && cs.anchor.col === 0 && cs.focus.row === 1 && cs.focus.col === 0, JSON.stringify(cs));
    check('table: with a cell chosen, its see-through text box waits with the focus (so the IME works from the first key)', await js(`document.activeElement?.id === 'text-editor' && document.activeElement.classList.contains('standby') && getComputedStyle(document.activeElement).pointerEvents === 'none'`), await js(`document.activeElement?.id + ' ' + document.activeElement?.className`));
    await key('x'); await sleep(150);
    check('table: a letter starts typing over the chosen cell', await typing() && await js(`document.getElementById('text-editor').value === 'x'`));
    await typeIn('xyz'); await key('Tab'); await sleep(150);
    let Q = await byId(P.id);
    check('table: Tab keeps the text and types in the cell to the right', Q.cells[1][0].text === 'xyz' && await typing() && (await chosenCells())?.focus.col === 1, JSON.stringify(Q.cells));
    await typeIn('443'); await key('Tab'); await sleep(150);
    Q = await byId(P.id);
    check('table: Tab on the last cell adds a row and types in its first cell', Q.cells.length === 3 && Q.cells[1][1].text === '443' && (await chosenCells())?.focus.row === 2 && await typing(), JSON.stringify(Q.cells.map((r) => r.map((c) => c.text))));
    await key('Escape'); await sleep(100);
    await key('z', ['control']); await sleep(150);
    check('table: undo takes the added row away in one step', (await byId(P.id)).cells.length === 2);
    await key('z', ['control']); await sleep(150);
    check('table: undo then gives the typed text back in one step', (await byId(P.id)).cells[1][1].text === '80' && (await byId(P.id)).cells[1][0].text === 'xyz');
    // Choose (0,0) → (1,1) with Shift+click, colour them, then clear their texts: the colour stays.
    await js(`window.__konaiDebug.select([${JSON.stringify(P.id)}])`);
    Q = await byId(P.id);
    await clickAt(...cellCentre(Q, 0, 0)); await sleep(100);
    if (!(await chosenCells())) { await clickAt(...cellCentre(Q, 0, 0)); await sleep(100); }
    mouse('mouseMove', ...cellCentre(Q, 1, 1));
    wc.sendInputEvent({ type: 'mouseDown', x: Math.round(cellCentre(Q, 1, 1)[0]), y: Math.round(cellCentre(Q, 1, 1)[1]), button: 'left', clickCount: 1, modifiers: ['shift'] });
    wc.sendInputEvent({ type: 'mouseUp', x: Math.round(cellCentre(Q, 1, 1)[0]), y: Math.round(cellCentre(Q, 1, 1)[1]), button: 'left', clickCount: 1, modifiers: ['shift'] });
    await sleep(200);
    cs = await chosenCells();
    check('table: Shift+click widens the chosen cells', !!cs && cs.anchor.row === 0 && cs.anchor.col === 0 && cs.focus.row === 1 && cs.focus.col === 1, JSON.stringify(cs));
    await click('#style-panel .swatches[data-prop="backgroundColor"][data-palette="shape"] [data-value="#ffc9c9"]'); await sleep(150);
    Q = await byId(P.id);
    check('table: a background colour with cells chosen colours those cells, not the table', Q.cells.every((r) => r.every((c) => c.fill === '#ffc9c9')) && Q.backgroundColor === P.backgroundColor, JSON.stringify(Q.cells));
    await click('#style-panel [data-prop="cellBold"] [data-value="true"]'); await sleep(150);
    check('table: 太字 makes the chosen cells bold', (await byId(P.id)).cells[1].every((c) => c.bold === true));
    await key('c', ['control']); await sleep(200);
    const copied = await js(`navigator.clipboard.readText()`);
    check('table: Ctrl+C copies the chosen cells as tab-separated text', copied === 'Name\tPort\nxyz\t80', JSON.stringify(copied));
    await key('Delete'); await sleep(150);
    Q = await byId(P.id);
    check('table: Delete clears the chosen cells\' texts and keeps the table and colours', !!Q && Q.cells.every((r) => r.every((c) => c.text === '' && c.fill === '#ffc9c9')));
    await key('z', ['control']); await sleep(150);
    // Rows pasted into a chosen cell spread from it, the table growing to take them.
    await js(`(() => { const s = window.__konaiDebug.state; s.cellSelection = { id: ${JSON.stringify(P.id)}, anchor: { row: 1, col: 1 }, focus: { row: 1, col: 1 } }; })()`);
    await pasteText('a\tb\nc\td'); await sleep(200);
    Q = await byId(P.id);
    check('table: Ctrl+V into a chosen cell spreads the rows from it, growing the table', Q.cells.length === 3 && Q.columnWidths.length === 3 && Q.cells[1][1].text === 'a' && Q.cells[2][2].text === 'd' && (await els()).length === count + 1, JSON.stringify(Q.cells.map((r) => r.map((c) => c.text))));
    await key('z', ['control']); await sleep(150);
    Q = await byId(P.id);
    // The right-click menu on a cell: its items; a row below, a column deleted, a whole row chosen.
    const rightAt = async (x, y) => { mouse('mouseMove', x, y); wc.sendInputEvent({ type: 'mouseDown', x: Math.round(x), y: Math.round(y), button: 'right', clickCount: 1 }); wc.sendInputEvent({ type: 'mouseUp', x: Math.round(x), y: Math.round(y), button: 'right', clickCount: 1 }); await sleep(300); };
    await key('Escape'); await sleep(50);
    await rightAt(...cellCentre(Q, 1, 1));
    const menu = await js(`[...document.querySelectorAll('#context-menu [data-item]')].map((b) => b.dataset.item).join()`);
    check('table: right-click on a cell offers rows and columns first', menu.startsWith('columnLeft,columnRight,deleteColumn,rowAbove,rowBelow,deleteRow,selectRow,selectColumn,tableData,tableColors,cut'), menu);
    await click('#context-menu [data-item=rowBelow]'); await sleep(200);
    Q = await byId(P.id);
    check('table: 行を下に挿入 adds an empty row below and chooses it', Q.cells.length === 3 && Q.cells[2].every((c) => c.text === '' && !c.fill) && (await chosenCells())?.focus.row === 2, JSON.stringify(Q.cells.map((r) => r.map((c) => c.text))));
    await rightAt(...cellCentre(Q, 0, 0));
    await click('#context-menu [data-item=deleteColumn]'); await sleep(200);
    Q = await byId(P.id);
    check('table: 列を削除 takes that column out; the chosen cell stays inside', Q.columnWidths.length === 1 && Q.cells[0][0].text === 'Port' && (await chosenCells())?.focus.col === 0, JSON.stringify([Q.cells.map((r) => r.map((c) => c.text)), await chosenCells()]));
    await rightAt(...cellCentre(Q, 2, 0));
    await click('#context-menu [data-item=deleteRow]'); await sleep(200);
    Q = await byId(P.id);
    cs = await chosenCells();
    check('table: deleting the row with the chosen cell keeps the choice inside the table', Q.cells.length === 2 && !!cs && cs.focus.row <= 1 && cs.anchor.row <= 1, JSON.stringify(cs));
    await rightAt(...cellCentre(Q, 1, 0));
    check('table: the only column cannot be deleted', await js(`document.querySelector('#context-menu [data-item=deleteColumn]')?.getAttribute('aria-disabled') === 'true'`));
    await click('#context-menu [data-item=selectRow]'); await sleep(150);
    cs = await chosenCells();
    check('table: 行を選択 chooses the whole row', !!cs && cs.anchor.row === 1 && cs.focus.row === 1 && cs.anchor.col === 0 && cs.focus.col === Q.columnWidths.length - 1, JSON.stringify(cs));
    // A double click on a cell types in it with its text.
    await key('Escape'); await key('Escape'); await sleep(50);
    const dblAt = (x, y) => { for (const n of [1, 2]) { wc.sendInputEvent({ type: 'mouseDown', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: n }); wc.sendInputEvent({ type: 'mouseUp', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: n }); } };
    dblAt(...cellCentre(Q, 0, 0)); await sleep(300);
    check('table: a double click on a cell types in it, starting with its text', await typing() && await js(`document.getElementById('text-editor').value === 'Port'`));
    await key('Escape'); await sleep(100);
    // ---- データから作成: the window, pasting into its grid, making a table, editing one ----
    await key('Escape'); await sleep(50);
    await click('#more-button'); await sleep(150);
    await click('#more-menu [data-item=tableData]'); await sleep(200);
    check('table: … > データから表を作成… opens the data window with a 3 × 3 grid', await js(`!document.getElementById('table-data').hidden && document.querySelectorAll('#table-data-grid textarea').length === 9 && document.getElementById('table-data-create').disabled`));
    await js(`(() => { const a = document.querySelector('#table-data-grid textarea[data-row="0"][data-col="0"]'); a.focus(); const dt = new DataTransfer(); dt.setData('text/plain', 'URL\\tVersion\\tState\\tOwner\\r\\n/v1/users\\tVersion 1\\tok\\tA\\r\\n/v2/users\\t"Version 2\\n(beta)"\\tnew\\tB\\r\\n'); a.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); })()`);
    await sleep(150);
    const gridSize = await js(`[document.querySelectorAll('#table-data-grid tr').length - 1, document.querySelectorAll('#table-data-grid tr:nth-child(2) textarea').length, document.querySelector('#table-data-grid textarea[data-row="2"][data-col="1"]').value]`);
    check('table: rows pasted into the grid fill it, growing to 3 × 4, a quoted line break kept', gridSize[0] === 3 && gridSize[1] === 4 && gridSize[2] === 'Version 2\n(beta)', JSON.stringify(gridSize));
    const before = (await els()).length;
    await click('#table-data-create'); await sleep(300);
    const D = await lastTable();
    check('table: 作成 makes that table, selected, and closes the window', (await els()).length === before + 1 && D.cells.length === 3 && D.columnWidths.length === 4 && D.cells[2][1].text === 'Version 2\n(beta)' && D.header
      && await js(`document.getElementById('table-data').hidden && window.__konaiDebug.state.selectedIds.has(${JSON.stringify(D.id)})`), JSON.stringify(D && D.cells.map((r) => r.map((c) => c.text))));
    // Colour a cell, then change another cell's text in the window: the colour stays.
    await js(`(() => { const s = window.__konaiDebug.state; s.cellSelection = { id: ${JSON.stringify(D.id)}, anchor: { row: 1, col: 2 }, focus: { row: 1, col: 2 } }; })()`);
    await click('#style-panel .swatches[data-prop="backgroundColor"][data-palette="shape"] [data-value="#b2f2bb"]'); await sleep(150);
    await rightAt(...cellCentre(await byId(D.id), 0, 0));
    await click('#context-menu [data-item=tableData]'); await sleep(200);
    check('table: データで編集… opens the window with the table\'s texts', await js(`!document.getElementById('table-data').hidden && document.getElementById('table-data-create').textContent === '更新' && document.querySelector('#table-data-grid textarea[data-row="1"][data-col="0"]').value === '/v1/users'`));
    await js(`(() => { const t = document.querySelector('#table-data-grid textarea[data-row="1"][data-col="0"]'); t.value = '/v1/members'; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await click('#table-data-create'); await sleep(250);
    const E = await byId(D.id);
    check('table: 更新 changes that cell and keeps the colour of another', E.cells[1][0].text === '/v1/members' && E.cells[1][2].fill === '#b2f2bb' && E.columnWidths[1] === D.columnWidths[1], JSON.stringify(E.cells[1]));
    await key('z', ['control']); await sleep(150);
    check('table: undo after 更新 gives the old text back in one step', (await byId(D.id)).cells[1][0].text === '/v1/users');
    await click('#more-button'); await sleep(150);
    await click('#more-menu [data-item=tableData]'); await sleep(200);
    await key('Escape'); await sleep(150);
    check('table: Escape closes the window and makes nothing', await js(`document.getElementById('table-data').hidden`) && (await els()).length === before + 1);
    // With the focus on the window's empty part, keys and pastes do nothing to the drawing behind it.
    await js(`window.__konaiDebug.select([${JSON.stringify(D.id)}])`);
    await click('#more-button'); await sleep(150);
    await click('#more-menu [data-item=tableData]'); await sleep(200);
    await clickAt(...(await centre('#table-data .td-keys'))); await sleep(100);
    await key('Delete'); await key('r'); await sleep(100);
    await js(`(() => { const dt = new DataTransfer(); dt.setData('text/plain', 'p\\tq\\n1\\t2'); document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); })()`); await sleep(200);
    check('table: keys and pastes outside its cells do nothing behind the open window', !!(await byId(D.id)) && (await els()).length === before + 1 && await js(`window.__konaiDebug.state.tool === 'selection' && !document.getElementById('table-data').hidden`));
    await key('Escape'); await sleep(150);
    check('table: Escape there still closes it', await js(`document.getElementById('table-data').hidden`));
    // A 2 × 2 block pasted into the new window's 3 × 3 grid makes a 2 × 2 table.
    await click('#more-button'); await sleep(150);
    await click('#more-menu [data-item=tableData]'); await sleep(200);
    await js(`(() => { const a = document.querySelector('#table-data-grid textarea[data-row="0"][data-col="0"]'); a.focus(); const dt = new DataTransfer(); dt.setData('text/plain', 'k\\tv\\n1\\t2'); a.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); })()`); await sleep(150);
    await click('#table-data-create'); await sleep(300);
    const two = await lastTable();
    check('table: a new table from the window leaves out the empty rows and columns at the end', two.cells.length === 2 && two.columnWidths.length === 2, JSON.stringify(two.cells.map((r) => r.map((c) => c.text))));
    // A style with a bigger text size pasted onto a table: its rows grow with the text.
    await js(`(() => { const s = window.__konaiDebug.state; s.copiedStyle = { labelSize: 28 }; s.copiedStyleFrom = 'rectangle'; })()`);
    await js(`window.__konaiDebug.select([${JSON.stringify(two.id)}])`);
    await js(`document.getElementById('canvas').focus()`);
    await key('v', ['control', 'alt']); await sleep(200);
    const big = await byId(two.id);
    check('table: a pasted style with a bigger text size makes its rows taller', big.labelSize === 28 && big.rowHeights[0] > two.rowHeights[0] && !('fontFamily' in big), JSON.stringify([two.rowHeights, big.rowHeights, big.labelSize]));
    // ---- tabs, colours from the palette, headers, row heights, line breaks ----
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
    // (Right of the palette: a table under it would be brought beside it, and is pressed by its place below.)
    mouse('mouseMove', 760, 420); await pointerAt(760, 420); await sleep(60);
    await pasteText('Key\tPayload\tNote\n1234\t{...}\tx\n4567\t{...}\ty'); await sleep(250);
    const K = await lastTable();
    const w = K.columnWidths;
    // Column B's tab, just above the table.
    await clickAt(K.x + w[0] + w[1] / 2, K.y - 12); await sleep(100);
    let ch = await chosenCells();
    check('table: the tab above column B chooses the whole column', !!ch && ch.anchor.col === 1 && ch.focus.col === 1 && Math.min(ch.anchor.row, ch.focus.row) === 0 && Math.max(ch.anchor.row, ch.focus.row) === 2, JSON.stringify(ch));
    if (await js(`document.getElementById('palette').hidden`)) { await click('#palette-button'); await sleep(150); }
    await click('#palette-modes [data-mode="single"]'); await sleep(50);
    await click('#palette .palette-swatch[data-hue="orange"][data-level="2"]'); await sleep(150);
    let KK = await byId(K.id);
    check('table: then a palette colour fills just that column', KK.cells.every((r) => r[1].fill === '#fbd8a4' && !r[0].fill && !r[2].fill), JSON.stringify(KK.cells.map((r) => r.map((c) => c.fill ?? '-'))));
    // No cells chosen: a card colours the header row and the lines.
    await key('Escape'); await sleep(50);
    await js(`window.__konaiDebug.select([${JSON.stringify(K.id)}])`);
    await click('#palette-modes [data-mode="card"]'); await sleep(50);
    await click('#palette .palette-swatch[data-hue="skyBlue"][data-level="2"]'); await sleep(150);
    KK = await byId(K.id);
    check('table: with no cells chosen, a card colour goes to the header row and the lines; the body keeps its colours', KK.cells[0].every((c) => c.fill === '#b3e3fc') && KK.strokeColor === '#1153bf' && KK.cells[1][1].fill === '#fbd8a4' && !KK.cells[1][0].fill, JSON.stringify([KK.strokeColor, KK.cells.map((r) => r.map((c) => c.fill ?? '-'))]));
    await click('#palette-modes [data-mode="single"]'); await sleep(50);
    await click('#style-panel [data-prop="tableHeader"] [data-value="both"]'); await sleep(150);
    KK = await byId(K.id);
    check('table: 見出し「両方」 gives it a header column too', KK.header === true && KK.headerColumn === true);
    // The lower line of row 1 dragged 30 px down: that row is 30 px taller and stays so.
    const yLine = K.y + KK.rowHeights[0] + KK.rowHeights[1];
    await drag([[K.x + w[0] + w[1] + 10, yLine], [K.x + w[0] + w[1] + 10, yLine + 15], [K.x + w[0] + w[1] + 10, yLine + 30]]);
    const KT = await byId(K.id);
    check('table: dragging a row line makes that row taller', KT.rowHeights[1] === KK.rowHeights[1] + 30 && KT.rowMinHeights?.[1] === KK.rowHeights[1] + 30 && KT.rowHeights[0] === KK.rowHeights[0], JSON.stringify([KK.rowHeights, KT.rowHeights, KT.rowMinHeights]));
    // Line breaks: Shift+Enter while typing in a cell; the hint shows while typing.
    await js(`window.__konaiDebug.select([${JSON.stringify(K.id)}])`);
    await clickAt(K.x + w[0] / 2, KT.y + KT.rowHeights[0] + KT.rowHeights[1] + KT.rowHeights[2] / 2); await sleep(100);
    await key('Enter'); await sleep(150);
    check('table: while typing in a cell the keys hint shows', await js(`!document.getElementById('cell-hint').hidden`));
    await js(`(() => { const t = document.getElementById('text-editor'); t.setSelectionRange(t.value.length, t.value.length); })()`);
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Enter', modifiers: ['shift'] }); wc.sendInputEvent({ type: 'char', keyCode: '\r', modifiers: ['shift'] }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Enter', modifiers: ['shift'] }); await sleep(80);
    await js(`(() => { const t = document.getElementById('text-editor'); t.setRangeText('z', t.selectionStart, t.selectionEnd, 'end'); t.dispatchEvent(new Event('input')); })()`);
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Enter', modifiers: ['alt'] }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Enter', modifiers: ['alt'] }); await sleep(80);
    await js(`(() => { const t = document.getElementById('text-editor'); t.setRangeText('w', t.selectionStart, t.selectionEnd, 'end'); t.dispatchEvent(new Event('input')); })()`);
    // A click on another cell while typing: the typing ends and that cell is chosen.
    await clickAt(K.x + w[0] + w[1] + w[2] / 2, KT.y + KT.rowHeights[0] / 2); await sleep(150);
    const KB = await byId(K.id);
    ch = await chosenCells();
    check('table: Shift+Enter and Alt+Enter put line breaks in a cell', KB.cells[2][0].text === '4567\nz\nw', JSON.stringify(KB.cells[2][0].text));
    check('table: a click on another cell while typing chooses that cell', !!ch && ch.focus.row === 0 && ch.focus.col === 2 && await js(`document.getElementById('cell-hint').hidden`), JSON.stringify(ch));
    // The data window: Shift+Enter is a line break there too.
    await key('Escape'); await sleep(50);
    await click('#more-button'); await sleep(150);
    await click('#more-menu [data-item=tableData]'); await sleep(200);
    await js(`(() => { const a = document.querySelector('#table-data-grid textarea[data-row="0"][data-col="0"]'); a.focus(); a.value = 'ab'; a.setSelectionRange(2, 2); a.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Enter', modifiers: ['shift'] }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Enter', modifiers: ['shift'] }); await sleep(80);
    const dataCell = await js(`[document.querySelector('#table-data-grid textarea[data-row="0"][data-col="0"]').value, document.activeElement.dataset.row]`);
    check('table: Shift+Enter in the data window is a line break, not a move up', dataCell[0] === 'ab\n' && dataCell[1] === '0', JSON.stringify(dataCell));
    await key('Escape'); await sleep(150);
    // A corner resize makes the rows taller too.
    await js(`window.__konaiDebug.select([${JSON.stringify(K.id)}])`);
    const KR0 = await byId(K.id);
    await drag([[KR0.x + KR0.width, KR0.y + KR0.height], [KR0.x + KR0.width * 1.2, KR0.y + KR0.height * 1.2], [KR0.x + KR0.width * 1.5, KR0.y + KR0.height * 1.5]]);
    const KR = await byId(K.id);
    check('table: a corner resize scales the rows too', Math.abs(KR.height - KR0.height * 1.5) <= 4 && Math.abs(KR.width - KR0.width * 1.5) <= 4 && KR.x === KR0.x && KR.y === KR0.y, JSON.stringify([KR0.width, KR0.height, KR.width, KR.height]));
    // The rotation handle stays visible over the column tabs; the bottom-middle handle scales every row.
    await key('Escape'); await sleep(50);
    // The table scrolled up so its frame is in the window.
    await js(`(() => { const s = window.__konaiDebug.state; const t = s.elements.find((e) => e.id === ${JSON.stringify(K.id)}); s.view = { zoom: 1, scrollX: 0, scrollY: 150 - t.y }; })()`);
    await js(`window.__konaiDebug.select([${JSON.stringify(K.id)}])`); await sleep(150);
    const fr = await js(`window.__konaiDebug.frameOnScreen()`);
    const stem = await js(`(() => { const c = document.getElementById('canvas'); const r = c.getBoundingClientRect(); const d = c.width / r.width; const f = ${JSON.stringify(fr)}; const x = f.handles.n[0], y = f.handles.n[1] - 5; const w = Math.round(7 * d); const t = document.createElement('canvas'); t.width = w; t.height = 1; const g = t.getContext('2d', { willReadFrequently: true }); g.drawImage(c, Math.round((x - 3 - r.left) * d), Math.round((y - r.top) * d), w, 1, 0, 0, w, 1); const p = g.getImageData(0, 0, w, 1).data; let min = 255; for (let i = 0; i < p.length; i += 4) min = Math.min(min, p[i]); return min; })()`);
    check('table: the rotation handle\'s stem shows over the column tabs', stem < 150, String(stem));
    // The palette window (opened above) may sit over the handle: closed first.
    if (!(await js(`document.getElementById('palette').hidden`))) { await click('#palette-button'); await sleep(150); }
    const KS0 = await byId(K.id);
    const sh = fr.handles.s;
    const under = await js(`(() => { const e = document.elementFromPoint(${sh[0]}, ${sh[1]}); return e ? e.tagName + '#' + e.id : 'none'; })()`);
    await drag([[sh[0], sh[1]], [sh[0], sh[1] + 30], [sh[0], sh[1] + 60]]);
    const KS = await byId(K.id);
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
    check('table: the bottom-middle handle makes every row taller, the width kept', KS.rowHeights.every((h, i) => h > KS0.rowHeights[i]) && KS.width === KS0.width, JSON.stringify([KS0.rowHeights, KS.rowHeights, under, sh]));

    // ---- the text size slider: a text, then a text, a labelled shape and a table together ----
    const slide = (v, done = true) => js(`(() => { const r = document.getElementById('text-size'); r.value = '${v}'; r.dispatchEvent(new Event('input')); ${done ? "r.dispatchEvent(new Event('change'));" : ''} })()`);
    await key('Escape'); await sleep(50);
    await typeText(300, 650, 'size me'); await sleep(200);
    const TX = (await els()).filter((e) => e.type === 'text').at(-1);
    await js(`window.__konaiDebug.select([${JSON.stringify(TX.id)}])`); await sleep(100);
    const shown = await js(`[[...document.querySelectorAll('#style-panel section')].filter((s) => !s.hidden).map((s) => s.dataset.section).includes('labelSize'), document.getElementById('text-size').value]`);
    check('size: the slider shows for a text, at its size', shown[0] === true && Number(shown[1]) === TX.fontSize, JSON.stringify(shown));
    const steps = await js(`window.__konaiDebug.history.undoCount?.() ?? null`);
    await slide(30, false); await slide(36, false); await slide(40); await sleep(150);
    const TX2 = await byId(TX.id);
    check('size: moving it to 40 makes the text 40 and its box bigger', TX2.fontSize === 40 && TX2.width > TX.width && TX2.height > TX.height, JSON.stringify([TX.fontSize, TX2.fontSize, TX.width, TX2.width]));
    await key('z', ['control']); await sleep(150);
    check('size: one undo gives the old size back', (await byId(TX.id)).fontSize === TX.fontSize, String(steps));
    await js(`window.__konaiDebug.applyOps([{ op: 'create', ref: 'r', element: { type: 'rectangle', x: 700, y: 600, labels: { center: 'R' } } }])`); await sleep(150);
    const RR = (await els()).filter((e) => e.type === 'rectangle').at(-1);
    await js(`window.__konaiDebug.select([${JSON.stringify(TX.id)}, ${JSON.stringify(RR.id)}, ${JSON.stringify(K.id)}])`); await sleep(100);
    await slide(30); await sleep(150);
    const [a1, a2, a3] = [await byId(TX.id), await byId(RR.id), await byId(K.id)];
    check('size: a mixed selection takes the size each in its own way', a1.fontSize === 30 && a2.labelSize === 30 && a3.labelSize === 30 && a3.rowHeights[0] > KR.rowHeights[0] - 1, JSON.stringify([a1.fontSize, a2.labelSize, a3.labelSize]));
    await js(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: 900, y: 600 } }])`); await sleep(100);
    const plainRect = (await els()).at(-1);
    await js(`window.__konaiDebug.select([${JSON.stringify(plainRect.id)}])`); await sleep(100);
    check('size: no slider for a rectangle without text', !(await js(`[...document.querySelectorAll('#style-panel section')].filter((s) => !s.hidden).map((s) => s.dataset.section).includes('labelSize')`)));

    // ---- typing in a shape: フォント and 文字の大きさ show, and using them keeps the typing going ----
    {
      const wcIn = (type, x, y, n = 1) => wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: n });
      const press = async (x, y) => { wcIn('mouseDown', x, y); wcIn('mouseUp', x, y); await sleep(250); };
      const dbl = async (x, y) => { for (const n of [1, 2]) { wcIn('mouseDown', x, y, n); wcIn('mouseUp', x, y, n); await sleep(40); } await sleep(300); };
      const sections = () => js(`[...document.querySelectorAll('#style-panel section')].filter((s) => !s.hidden).map((s) => s.dataset.section)`);
      const inBox = () => js(`document.activeElement?.id ?? ''`);
      await key('Escape'); await sleep(50);
      await js(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: 900, y: 420, width: 200, height: 100 } }])`); await sleep(150);
      const TR = (await els()).at(-1);
      await dbl(TR.x + 100, TR.y + 50);
      const typingOpen = await typing();
      const rows = await sections();
      check('typing: an empty shape being typed in shows フォント and 文字の大きさ, the size under the font', typingOpen && rows.includes('fontFamily') && rows.indexOf('labelSize') === rows.indexOf('fontFamily') + 1 && !rows.includes('labelSide'), JSON.stringify([typingOpen, rows]));
      await typeIn('大きく'); await sleep(150);
      const r = await js(`(() => { const b = document.getElementById('text-size').getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })()`);
      await press(r[0] + r[2] * 0.75, r[1] + r[3] / 2);
      const T1 = await byId(TR.id);
      const after1 = [await typing(), await inBox()];
      check('typing: the size slider changes the text being typed, and the typing goes on', after1[0] === true && after1[1] === 'text-editor' && T1.labelSize > 40 && T1.labels?.center === '大きく', JSON.stringify([after1, T1.labelSize, T1.labels]));
      await click('#font-button'); await sleep(200);
      const stillTyping = await typing();
      const fontId = await js(`(() => { const b = [...document.querySelectorAll('#font-menu [data-item]')].find((x) => !x.textContent.startsWith('✓')); return b ? b.dataset.item : null; })()`);
      await click(`#font-menu [data-item="${fontId}"]`); await sleep(200);
      const T2 = await byId(TR.id);
      const after2 = [stillTyping, await typing(), await inBox()];
      check('typing: a font picked from the list goes to the text being typed, and the typing goes on', after2.every((v) => v === true || v === 'text-editor') && T2.labelFont === fontId, JSON.stringify([after2, fontId, T2.labelFont]));
      await typeIn('大きく書く'); await sleep(100);
      await press(TR.x + 400, TR.y + 300);
      const T3 = await byId(TR.id);
      check('typing: a click elsewhere ends the typing, the text kept with its size and font', !(await typing()) && T3.labels?.center === '大きく書く' && T3.labelSize === T1.labelSize && T3.labelFont === fontId, JSON.stringify([T3.labels, T3.labelSize, T3.labelFont]));
      await key('z', ['control']); await sleep(150);
      const T4 = await byId(TR.id);
      check('typing: one undo takes back the text, its size and its font together', !T4.labels && T4.labelSize === undefined && T4.labelFont === undefined, JSON.stringify([T4.labels, T4.labelSize, T4.labelFont]));
      // A shape with text: the size changed after typing again, and nothing else typed, is still one undo step.
      await js(`window.__konaiDebug.applyOps([{ op: 'update', id: ${JSON.stringify(TR.id)}, set: { labels: { center: 'そのまま' } } }])`); await sleep(150);
      await dbl(TR.x + 100, TR.y + 50);
      const r2 = await js(`(() => { const b = document.getElementById('text-size').getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })()`);
      await press(r2[0] + r2[2] * 0.08, r2[1] + r2[3] / 2);
      await key('Escape'); await sleep(150);
      const T5 = await byId(TR.id);
      await key('z', ['control']); await sleep(150);
      const T6 = await byId(TR.id);
      check('typing: only the size changed while typing is kept, and one undo takes it back', T5.labels?.center === 'そのまま' && T5.labelSize !== undefined && T6.labelSize === undefined && T6.labels?.center === 'そのまま', JSON.stringify([T5.labelSize, T6.labelSize, T6.labels]));
      // The slider let go without a change gives the caret back; Esc on the slider ends the typing.
      await dbl(TR.x + 100, TR.y + 50);
      await js(`document.getElementById('text-size').focus()`); await sleep(100);
      const held = [await typing(), await inBox()];
      await js(`document.getElementById('text-size').dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))`); await sleep(100);
      const back = await inBox();
      await js(`document.getElementById('text-size').focus()`); await sleep(100);
      await key('Escape'); await sleep(150);
      check('typing: the slider let go unchanged gives the caret back, and Esc there ends the typing', held[0] === true && held[1] === 'text-size' && back === 'text-editor' && !(await typing()), JSON.stringify([held, back]));
      await key('Escape'); await sleep(50);
    }

    // ---- 表の色: the window of the table's four colours ----
    await key('Escape'); await sleep(50);
    // A table made while the next style has a red background starts with none.
    await js(`(() => { const s = window.__konaiDebug.state; s.currentStyle = { ...s.currentStyle, backgroundColor: '#ffc9c9' }; })()`);
    await click('#shape-menu-button'); await sleep(200);
    await clickAt(...(await centre('#shape-menu [data-item=table]'))); await sleep(150);
    await clickAt(...(await centre('#table-grid-cells [data-rows="3"][data-cols="3"]'))); await sleep(250);
    const C0 = await lastTable();
    check('colors: a new table takes no background from the next style', C0.backgroundColor === 'transparent', C0.backgroundColor);
    await js(`(() => { const s = window.__konaiDebug.state; s.currentStyle = { ...s.currentStyle, backgroundColor: 'transparent' }; })()`);
    await js(`window.__konaiDebug.applyOps([{ op: 'update', id: ${JSON.stringify(C0.id)}, set: { cells: [{ row: 1, col: 1, fill: '#fbd8a4' }] } }])`); await sleep(100);
    await js(`window.__konaiDebug.select([${JSON.stringify(C0.id)}])`); await sleep(100);
    const C1 = await byId(C0.id);
    await rightAt(...cellCentre(C1, 2, 2));
    const menuHas = await js(`!!document.querySelector('#context-menu [data-item=tableColors]')`);
    await click('#context-menu [data-item=tableColors]'); await sleep(200);
    check('colors: 表の色… in the menu opens the window', menuHas && await js(`!document.getElementById('table-colors').hidden && document.getElementById('table-colors-note').hidden`));
    const sw = (slot, color) => click(`#table-colors [data-slot="${slot}"] [data-color="${color}"]`);
    await sw('headerFill', '#b3e3fc'); await sleep(100);
    let CP = await byId(C0.id);
    check('colors: a pick shows at once', CP.cells[0].every((c) => c.fill === '#b3e3fc'), JSON.stringify(CP.cells[0]));
    // Cancelled: as before, nothing recorded.
    await key('Escape'); await sleep(150);
    CP = await byId(C0.id);
    check('colors: Esc puts the table back as it was', JSON.stringify(CP) === JSON.stringify(C1) && await js(`document.getElementById('table-colors').hidden`), JSON.stringify(CP.cells[0]));
    // 決定 with nothing changed records nothing: the undo after it takes back the cell colour set before.
    await js(`window.__konaiDebug.select([${JSON.stringify(C0.id)}])`); await click('#table-colors-open'); await sleep(150);
    await click('#table-colors-ok'); await sleep(100);
    await key('z', ['control']); await sleep(150);
    check('colors: 決定 with no change adds no undo step', !(await byId(C0.id)).cells[1][1].fill);
    await key('y', ['control']); await sleep(150);
    // The four colours and the body cells cleared, then 決定: one undo step.
    await js(`window.__konaiDebug.select([${JSON.stringify(C0.id)}])`); await sleep(100);
    await click('#table-colors-open'); await sleep(200);
    check('colors: the panel button opens the window too', await js(`!document.getElementById('table-colors').hidden`));
    await sw('headerFill', '#b3e3fc'); await sw('headerText', '#19396c'); await sw('bodyFill', '#fff2ce'); await sw('bodyText', '#1153bf');
    await click('#table-colors-clear'); await sleep(100);
    await click('#table-colors-ok'); await sleep(150);
    const CD = await byId(C0.id);
    check('colors: 決定 keeps the four colours and clears the body cells', CD.cells[0].every((c) => c.fill === '#b3e3fc') && CD.headerTextColor === '#19396c' && CD.backgroundColor === '#fff2ce' && CD.strokeColor === '#1153bf' && !CD.cells[1][1].fill,
      JSON.stringify([CD.headerTextColor, CD.backgroundColor, CD.strokeColor, CD.cells.map((r) => r.map((c) => c.fill ?? '-'))]));
    await key('z', ['control']); await sleep(150);
    check('colors: one undo takes all of it back', JSON.stringify(await byId(C0.id)) === JSON.stringify(C1));
    // While the window is open, keys on its buttons and an agent's operations leave the drawing alone; a menu
    // command closes it as 取り消し first. 決定 with no change leaves the file unchanged.
    await rightAt(...cellCentre(await byId(C0.id), 1, 1));
    await click('#context-menu [data-item=tableColors]'); await sleep(200);
    await sw('bodyFill', '#fff2ce'); await sleep(50);
    await js(`document.querySelector('#table-colors [data-slot="bodyFill"] [data-color="#fff2ce"]').focus()`);
    await key('Delete'); await key('Backspace'); await key('ArrowRight'); await key('x'); await sleep(150);
    const CK = await byId(C0.id);
    const busy = await js(`window.__konaiDebug.applyOps([{ op: 'update', id: ${JSON.stringify(C0.id)}, set: { x: 0 } }])`);
    check('colors: keys on the window\'s buttons and agent operations leave the table alone', !!CK && CK.x === C1.x && CK.cells[1][1].text === C1.cells[1][1].text && await js(`window.__konaiDebug.state.tool`) === 'selection' && busy && busy.ok === false && /busy/.test(busy.error) && await js(`document.getElementById('text-editor').hidden`),
      JSON.stringify([CK && CK.x, C1.x, busy]));
    await menuCmd('undo');
    check('colors: a menu command closes the window as 取り消し first', await js(`document.getElementById('table-colors').hidden`) && (await byId(C0.id)).backgroundColor !== '#fff2ce');
    await key('y', ['control']); await sleep(150);
    await js(`window.__konaiDebug.state.dirty = false`);
    await js(`window.__konaiDebug.select([${JSON.stringify(C0.id)}])`); await click('#table-colors-open'); await sleep(150);
    await click('#table-colors-ok'); await sleep(100);
    check('colors: 決定 with no change does not mark the file changed', !(await js(`window.__konaiDebug.state.dirty`)));
    // A table without a header: the header rows cannot be used.
    await js(`window.__konaiDebug.applyOps([{ op: 'update', id: ${JSON.stringify(C0.id)}, set: { header: false } }])`); await sleep(100);
    await js(`window.__konaiDebug.select([${JSON.stringify(C0.id)}])`); await click('#table-colors-open'); await sleep(150);
    check('colors: with no header the header rows are off and the note shows', await js(`!document.getElementById('table-colors-note').hidden && document.querySelector('#table-colors [data-slot="headerFill"] button').disabled && !document.querySelector('#table-colors [data-slot="bodyFill"] button').disabled`));
    await click('#table-colors-cancel'); await sleep(100);
  }

  // A drawing made by the MCP server (tests/fixtures/mcp/docker.konai, built from its operation list): it opens
  // whole, and saving it again changes nothing but the boxes of texts and notes (measured in their fonts).
  if (part(3)) {
    const sample = path.join(root, 'tests', 'fixtures', 'mcp', 'docker.konai');
    const made = JSON.parse(fs.readFileSync(sample, 'utf8'));
    const copy = path.join(profile, 'mcp-docker.konai'), resaved = path.join(profile, 'mcp-docker-again.konai');
    fs.copyFileSync(sample, copy);
    stub.msgResponse = 1;
    stub.nextOpen = { canceled: false, filePaths: [copy] };
    await menuCmd('open');
    check('mcp: a drawing made by the MCP server opens whole', (await els()).length === made.elements.length, `${(await els()).length} of ${made.elements.length}`);
    stub.nextSave = { canceled: false, filePath: resaved };
    await menuCmd('saveAs');
    const again = fs.existsSync(resaved) ? JSON.parse(fs.readFileSync(resaved, 'utf8')) : { elements: [] };
    const plain = (el) => (el.type === 'text' || el.type === 'note' ? { ...el, width: 0, height: 0, x: 0, y: 0 } : el);
    const same = JSON.stringify(made.elements.map(plain)) === JSON.stringify(again.elements.map(plain)) && JSON.stringify(made.files) === JSON.stringify(again.files);
    const firstDiff = made.elements.findIndex((el, i) => JSON.stringify(plain(el)) !== JSON.stringify(plain(again.elements[i] ?? {})));
    check('mcp: saving it again changes nothing but text sizes', same, same ? '' : firstDiff >= 0 ? JSON.stringify([made.elements[firstDiff], again.elements[firstDiff]]).slice(0, 400) : 'files differ');
  }

  // ---- connection points (ports), several lines on one side, a line tied to a line (a rail) ----
  if (part(3)) {
    await menuCmd('new');
    await key('Escape');
    const shotDir = process.env.KONAI_PORTS_SHOTS;
    const shot = async (name) => { if (shotDir) { await sleep(250); fs.writeFileSync(path.join(shotDir, name), (await wc.capturePage()).toPNG()); } };
    const v = await view();
    const px = ([x, y]) => [(x + v.scrollX) * v.zoom, (y + v.scrollY) * v.zoom];
    const get = async (id) => (await els()).find((e) => e.id === id);
    const tips = (e) => [[e.x + e.points[0][0], e.y + e.points[0][1]], [e.x + e.points.at(-1)[0], e.y + e.points.at(-1)[1]]];
    const at = (p, q, eps = 1) => Math.abs(p[0] - q[0]) <= eps && Math.abs(p[1] - q[1]) <= eps;
    const apply = (ops) => js(`window.__konaiDebug.applyOps(${JSON.stringify(ops)})`);
    const sel = (...ids) => js(`window.__konaiDebug.select(${JSON.stringify(ids)})`);
    const candidate = () => js(`window.__konaiDebug.bindCandidate()`);
    // Press, move, look while the button is held, let go. `mods`: keys held from the first move on (Alt is pressed
    // after the press, as a person does where the window manager takes Alt + press); `downMods`: held at the press too.
    const hold = async (scenePts, during, mods = [], downMods = []) => {
      const pts = scenePts.map(px);
      const at = (type, [x, y], modifiers) => wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, modifiers });
      at('mouseMove', pts[0], downMods); at('mouseDown', pts[0], downMods);
      for (const p of pts.slice(1)) { at('mouseMove', p, ['leftButtonDown', ...mods]); await pointerAt(p[0], p[1]); }
      await sleep(80);
      const seen = during ? await during() : null;
      at('mouseUp', pts.at(-1), mods); await sleep(200);
      return seen;
    };
    const dragEnd = async (i, to, during, mods = []) => {
      const e = await js(`window.__konaiDebug.endsOnScreen()`);
      const from = [e[i][0] / v.zoom - v.scrollX, e[i][1] / v.zoom - v.scrollY];
      return hold([from, [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2 + 30], [to[0] + 3, to[1] + 3], to], during, mods);
    };
    const rightClick = async (p) => {
      const [x, y] = px(p);
      mouse('mouseMove', x, y);
      wc.sendInputEvent({ type: 'mouseDown', x: Math.round(x), y: Math.round(y), button: 'right', clickCount: 1 });
      wc.sendInputEvent({ type: 'mouseUp', x: Math.round(x), y: Math.round(y), button: 'right', clickCount: 1 });
      await sleep(350);
    };
    const menuItems = () => js(`document.getElementById('context-menu').hidden ? [] : [...document.querySelectorAll('#context-menu [data-item]')].map((b) => b.dataset.item)`);
    const pick = async (id) => { await click(`#context-menu [data-item=${id}]`); await sleep(300); };
    // Whether the window's picture is dark at a scene point (read from a capture: reading the canvas back would warn).
    const dark = async (p) => {
      const img = await picture(), size = img.getSize(), buf = img.toBitmap();
      const k = Math.sqrt(buf.length / 4 / (size.width * size.height));
      const [x, y] = px(p);
      const i = (Math.round(y * k) * Math.round(size.width * k) + Math.round(x * k)) * 4;
      return buf[i] < 110 && buf[i + 1] < 110 && buf[i + 2] < 110;
    };
    const undo = async () => { await js(`document.getElementById('canvas').focus()`); await key('z', ['control']); await sleep(250); };

    // Two parts with pins, wired pin to pin: made as an agent would.
    const made = await apply([
      { op: 'create', ref: 'mcu', element: { type: 'rectangle', key: 'mcu', x: 300, y: 150, width: 200, height: 240, labels: { top: 'マイコン' }, ports: { left: ['VIN', 'GND'], right: ['3V3', 'GPIO4', 'GND'] } } },
      { op: 'create', ref: 'sensor', element: { type: 'rectangle', key: 'sensor', x: 660, y: 150, width: 150, height: 200, labels: { top: 'センサー' }, ports: { left: ['VCC', 'DATA', 'GND'] } } },
      { op: 'connect', ref: 'w1', key: 'w1', from: 'mcu', fromPort: '3V3', to: 'sensor', toPort: 'VCC', kind: 'line' },
      { op: 'connect', ref: 'w2', key: 'w2', from: 'mcu.GPIO4', to: 'sensor.DATA', kind: 'line' },
    ]);
    let mcu = await get(made.refs?.mcu), sensor = await get(made.refs?.sensor), w1 = await get(made.refs?.w1), w2 = await get(made.refs?.w2);
    check('ports: parts made with ports, wires tied from port to port and ending on them', made.ok && mcu.ports.length === 5 && w1.startBinding.port === '3V3' && w1.endBinding.port === 'VCC' && at(tips(w1)[0], [500, 210]) && at(tips(w1)[1], [660, 200]) && at(tips(w2)[0], [500, 270]), JSON.stringify([made.error, tips(w1), tips(w2)]));
    await sleep(200);
    check('ports: each port is drawn as a dot on the outline', await dark([500, 210]) && await dark([300, 230]) && await dark([660, 250]) && !(await dark([470, 240])));
    await shot('1-ports-dots-and-names.png');

    // Resized by hand (the bottom handle): the ports and their wires keep their share of the side.
    await sel(mcu.id); await sleep(200);
    await hold([[400, 390], [400, 440], [400, 510]]);
    mcu = await get(mcu.id); w1 = await get(w1.id); w2 = await get(w2.id);
    check('ports: resized, a port keeps its share of its side and its wire follows', mcu.height > 340 && at(tips(w1)[0], [500, 150 + mcu.height / 4]) && at(tips(w2)[0], [500, 150 + mcu.height / 2]) && w1.startBinding.port === '3V3', JSON.stringify([mcu.height, tips(w1)[0], tips(w2)[0]]));
    await shot('2-resized-ports-follow.png');
    await undo();
    mcu = await get(mcu.id);
    check('ports: the resize is one undo step', mcu.height === 240 && at(tips(await get(w1.id))[0], [500, 210]));

    // An end dragged by hand: onto a port (shown while it is held), then onto a place of the outline, which it keeps.
    await key('Escape'); await sel(w2.id); await sleep(200);
    const seenPort = await dragEnd(1, [660, 300], async () => { await shot('3-end-dragged-to-a-port.png'); return candidate(); });
    w2 = await get(w2.id);
    check('ports: an end let go on a port is tied to that port; its shape is outlined while it is held', seenPort === sensor.id && JSON.stringify(w2.endBinding) === JSON.stringify({ elementId: sensor.id, port: 'GND' }) && at(tips(w2)[1], [660, 300]), JSON.stringify([seenPort, w2.endBinding, tips(w2)[1]]));
    // Let go on the outline with no key: tied to the shape as a whole, the place the line's own (as before B-2).
    await sel(w2.id); await sleep(200);
    await dragEnd(1, [705, 152]);
    w2 = await get(w2.id);
    check('anchor: an end let go on an outline with no key is tied to the shape, its place not fixed', JSON.stringify(w2.endBinding) === JSON.stringify({ elementId: sensor.id }), JSON.stringify(w2.endBinding));
    // With Alt: the point where it is let go is the anchor — on the outline, no snapping to the port beside it.
    const anchorShots = process.env.KONAI_ANCHOR_SHOTS;
    const anchorShot = async (name) => { if (anchorShots) { await sleep(250); fs.writeFileSync(path.join(anchorShots, name), (await wc.capturePage()).toPNG()); } };
    const tie = () => js(`(() => { const a = window.__konaiDebug.action(); return a && a.tie ? JSON.parse(JSON.stringify(a.tie)) : null; })()`);
    await sel(w2.id); await sleep(200);
    const seenOnEdge = await dragEnd(1, [660, 262], async () => { await anchorShot('1-alt-held-on-the-outline.png'); return tie(); }, ['alt']);
    w2 = await get(w2.id);
    check('anchor: Alt held, the end let go on an outline is fixed on that point (no snap to the port 12 px away)', JSON.stringify(w2.endBinding) === JSON.stringify({ elementId: sensor.id, anchor: [0, 0.56] }) && at(tips(w2)[1], [660, 262], 0.6) && JSON.stringify(seenOnEdge?.anchor) === '[0,0.56]', JSON.stringify([w2.endBinding, tips(w2)[1], seenOnEdge]));
    await anchorShot('2-anchored-on-the-outline.png');
    // Inside the shape, and a big shape's inside too.
    await sel(w2.id); await sleep(200);
    await dragEnd(1, [720, 300], null, ['alt']);
    w2 = await get(w2.id);
    check('anchor: Alt held, the end let go inside a shape is fixed there', JSON.stringify(w2.endBinding) === JSON.stringify({ elementId: sensor.id, anchor: [0.4, 0.75] }) && at(tips(w2)[1], [720, 300], 0.6), JSON.stringify([w2.endBinding, tips(w2)[1]]));
    await apply([{ op: 'update', id: 'sensor', set: { width: 300, height: 300 } }]);
    w2 = await get(w2.id);
    check('anchor: resized, the end keeps its shares of the shape', at(tips(w2)[1], [660 + 0.4 * 300, 150 + 0.75 * 300], 0.6), JSON.stringify(tips(w2)[1]));
    await anchorShot('3-anchor-follows-a-resize.png');
    await undo();
    // Alt pressed while the end is already held (the window manager never sees Alt + press): the mark comes at once.
    await sel(w2.id); await sleep(200);
    const seenLate = await dragEnd(1, [770, 200], async () => {
      const before = await tie();
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'Alt', modifiers: ['alt'] }); await sleep(120);
      const held = await tie();
      await anchorShot('4-alt-pressed-while-held-inside.png');
      return [before, held];
    }, []);
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'Alt' }); await sleep(80);
    check('anchor: Alt pressed while the end is held turns the tie into an anchor at once', !!seenLate && seenLate[0] && seenLate[0].anchor === undefined && JSON.stringify(seenLate[1]?.anchor) === JSON.stringify([0.733, 0.25]), JSON.stringify(seenLate));
    // Right-click on the anchored end: back to the place the line finds by itself; one undo step each.
    await sel(w2.id); await sleep(200);
    await dragEnd(1, [720, 300], null, ['alt']);
    await sel(w2.id); await sleep(200);
    await rightClick([720, 300]);
    const endItems = await menuItems();
    await anchorShot('5-right-click-on-an-anchored-end.png');
    await pick('autoEnd');
    w2 = await get(w2.id);
    check('anchor: right-click on a placed end offers つなぐ位置を自動に戻す, which frees its place', endItems.includes('autoEnd') && JSON.stringify(w2.endBinding) === JSON.stringify({ elementId: sensor.id }), JSON.stringify([endItems, w2.endBinding]));
    await undo();
    w2 = await get(w2.id);
    check('anchor: that is one undo step', JSON.stringify(w2.endBinding?.anchor) === '[0.4,0.75]');
    await key('Escape');
    // A line newly drawn: Alt at the press fixes its start, Alt at letting go its end; Ctrl ties it to nothing.
    await key('l');
    await hold([[340, 330], [500, 420], [700, 330]], null, ['alt'], ['alt']);
    const altLine = (await els()).at(-1);
    check('anchor: a line drawn with Alt is fixed on the points where it began and ended', altLine.type === 'line' && JSON.stringify(altLine.startBinding) === JSON.stringify({ elementId: mcu.id, anchor: [0.2, 0.75] }) && JSON.stringify(altLine.endBinding) === JSON.stringify({ elementId: sensor.id, anchor: [0.267, 0.9] }) && at(tips(altLine)[0], [340, 330], 0.6), JSON.stringify([altLine.startBinding, altLine.endBinding, tips(altLine)]));
    await anchorShot('6-a-line-drawn-with-alt.png');
    await undo();
    await key('l');
    await hold([[340, 330], [500, 420], [700, 330]], null, ['control'], ['control']);
    const freeLine = (await els()).at(-1);
    check('anchor: Ctrl held, a line drawn over shapes is tied to nothing', freeLine.type === 'line' && freeLine.startBinding === null && freeLine.endBinding === null, JSON.stringify([freeLine.startBinding, freeLine.endBinding]));
    await undo();
    await key('Escape');
    // In the middle of a small shape, an end is tied to the shape as a whole, as before.
    await sel(w2.id); await sleep(200);
    await dragEnd(1, [740, 262]);
    w2 = await get(w2.id);
    check('ports: an end let go inside a shape is tied to the shape as a whole', JSON.stringify(w2.endBinding) === JSON.stringify({ elementId: sensor.id }), JSON.stringify(w2.endBinding));
    await key('Escape');

    // A table's rows: an end let go by the table's left edge takes the row there, and follows it when a row is put in above.
    const tabled = await apply([
      { op: 'create', ref: 't', element: { type: 'table', key: 'rows', x: 900, y: 420, rows: [['注文', ''], ['id', 'int'], ['顧客ID', 'int'], ['日付', 'date']] } },
      { op: 'connect', ref: 'r', key: 'rowline', from: 'sensor', to: 'rows', kind: 'line' },
    ]);
    let rowsT = await get(tabled.refs?.t), rowLine = await get(tabled.refs?.r);
    const rowY = (t, r) => t.y + t.rowHeights.slice(0, r).reduce((a, h) => a + h, 0) + t.rowHeights[r] / 2;
    await key('Escape'); await sel(rowLine.id); await sleep(200);
    const tieSeen = await dragEnd(1, [rowsT.x + 2, rowY(rowsT, 2) + 3], tie);
    // (The table as it stands now: its rows may have been measured anew in the page's fonts since it was made.)
    rowLine = await get(rowLine.id); rowsT = await get(rowsT.id);
    check('rows: an end let go by a table\'s left edge is tied to the row there', JSON.stringify(rowLine.endBinding) === JSON.stringify({ elementId: rowsT.id, side: 'left', row: 2 }) && Math.abs(tips(rowLine)[1][1] - rowY(rowsT, 2)) < 1.5 && tieSeen?.row === 2, JSON.stringify([rowLine.endBinding, tips(rowLine)[1], rowY(rowsT, 2), tieSeen]));
    await shot('3b-end-on-a-table-row.png');
    await apply([{ op: 'tableInsert', id: 'rows', row: 1 }]);
    rowsT = await get(rowsT.id); rowLine = await get(rowLine.id);
    check('rows: a row put in above, the end is on its row still (one further down)', rowLine.endBinding.row === 3 && rowsT.cells[3][0].text === '顧客ID' && Math.abs(tips(rowLine)[1][1] - rowY(rowsT, 3)) < 1.5, JSON.stringify([rowLine.endBinding, tips(rowLine)[1]]));
    await key('Escape'); await sel(rowLine.id); await sleep(200);
    await dragEnd(1, [rowsT.x + rowsT.width / 2, rowsT.y + rowsT.height / 2]);
    rowLine = await get(rowLine.id);
    check('rows: an end let go in the middle of a table is tied to the table as a whole', JSON.stringify(rowLine.endBinding) === JSON.stringify({ elementId: rowsT.id }), JSON.stringify(rowLine.endBinding));
    await key('Escape');
    await apply([{ op: 'delete', ids: ['rowline', 'rows'] }]);

    // The right-click menu on the outline: a port added there, named in the little box, one undo step.
    await rightClick([350, 390]);
    const edgeItems = await menuItems();
    await shot('4-right-click-on-the-outline.png');
    check('ports: right-click on a shape\'s outline offers ここに接続点を足す', edgeItems.includes('addPort') && !edgeItems.includes('removePort'), edgeItems.join(','));
    const stepsBefore = await js(`window.__konaiDebug.state.revision`);
    await pick('addPort');
    const boxShown = await js(`(() => { const i = document.getElementById('port-name'); return !i.hidden && document.activeElement === i ? i.value : null; })()`);
    await shot('5-port-name-box.png');
    await js(`(() => { const i = document.getElementById('port-name'); i.value = 'RST'; })()`);
    await key('Enter'); await sleep(250);
    mcu = await get(mcu.id);
    const rst = mcu.ports.find((p) => p.id === 'RST');
    check('ports: the new port is named in a box at the port and sits where the outline was clicked', boxShown === 'P1' && !!rst && rst.side === 'bottom' && Math.abs(rst.at - 0.25) < 0.02 && await js(`document.getElementById('port-name').hidden`), JSON.stringify([boxShown, mcu.ports]));
    check('ports: adding and naming it is one undo step', await js(`window.__konaiDebug.state.revision`) === stepsBefore + 1);
    await undo();
    check('ports: undo takes the new port away', (await get(mcu.id)).ports.length === 5);
    await js(`document.getElementById('canvas').focus()`); await key('z', ['control', 'shift']); await sleep(250);
    // On a port: rename and remove; a wire on a removed port stays where it was, tied to that side.
    await rightClick([500, 210]);
    const portItems = await menuItems();
    await shot('6-right-click-on-a-port.png');
    check('ports: right-click on a port offers 名前を変える and 消す', portItems.includes('renamePort') && portItems.includes('removePort') && !portItems.includes('addPort'), portItems.join(','));
    await pick('renamePort');
    await js(`(() => { const i = document.getElementById('port-name'); i.value = '3.3V'; })()`);
    await key('Enter'); await sleep(250);
    mcu = await get(mcu.id); w1 = await get(w1.id);
    check('ports: a renamed port keeps its wire', mcu.ports.some((p) => p.id === '3.3V') && !mcu.ports.some((p) => p.id === '3V3') && w1.startBinding.port === '3.3V', JSON.stringify([mcu.ports, w1.startBinding]));
    await rightClick([500, 210]);
    await pick('removePort');
    mcu = await get(mcu.id); w1 = await get(w1.id);
    check('ports: a removed port leaves its wire on that side at that place', !mcu.ports.some((p) => p.id === '3.3V') && w1.startBinding.side === 'right' && Math.abs(w1.startBinding.at - 0.25) < 1e-6 && Math.abs(tips(w1)[0][1] - 210) < 1, JSON.stringify([w1.startBinding, tips(w1)[0]]));
    await undo(); await undo();
    await key('Escape');

    // Several lines between the same two boxes no longer lie on each other.
    const pair = await apply([
      { op: 'create', ref: 'a', element: { type: 'rectangle', key: 'pa', x: 300, y: 470, width: 120, height: 70, labels: { center: 'A' } } },
      { op: 'create', ref: 'b', element: { type: 'rectangle', key: 'pb', x: 660, y: 470, width: 120, height: 70, labels: { center: 'B' } } },
      { op: 'connect', ref: 'p1', from: 'pa', to: 'pb', label: '送る' },
      { op: 'connect', ref: 'p2', from: 'pb', to: 'pa', label: '返す', labelSide: 'on' },
      { op: 'connect', ref: 'p3', from: 'pa', to: 'pb', fromSide: 'bottom', toSide: 'bottom', route: 'elbow' },
      { op: 'connect', ref: 'p4', from: 'pa', to: 'pb', fromSide: 'bottom', toSide: 'bottom', route: 'elbow' },
    ]);
    const [p1, p2, p3, p4] = await Promise.all(['p1', 'p2', 'p3', 'p4'].map((k) => get(pair.refs?.[k])));
    check('sides: two lines between the same two boxes run side by side', pair.ok && Math.abs(Math.abs(tips(p1)[0][1] - tips(p2)[1][1]) - 12) < 0.5 && Math.abs(tips(p1)[0][1] - tips(p1)[1][1]) < 0.5, JSON.stringify([tips(p1), tips(p2)]));
    check('sides: lines on one side with no place given share it out', JSON.stringify([tips(p3)[0][0], tips(p4)[0][0]].map(Math.round).sort()) === '[340,380]', JSON.stringify([tips(p3)[0], tips(p4)[0]]));
    await shot('7-several-lines-on-one-side.png');

    // A rail drawn by hand, and a wire let go on it: tied there, with a joint; the rail dragged takes it along.
    await key('l'); await hold([[280, 660], [600, 660], [900, 660]]);
    const rail = (await els()).at(-1);
    await key('l');
    const seenRail = await hold([[360, 520], [360, 600], [361, 655], [360, 659]], candidate);
    let wire = (await els()).at(-1);
    await key('Escape');
    check('bus: a line let go on a line is tied to it at that place; the line is shown while it is held', seenRail === rail.id && wire.startBinding?.elementId === pair.refs?.a && wire.endBinding?.elementId === rail.id && Math.abs(wire.endBinding.at - 80 / 620) < 0.02 && Math.abs(tips(wire)[1][1] - 660) < 1, JSON.stringify([seenRail, wire.startBinding, wire.endBinding, tips(wire)]));
    await sleep(200);
    check('bus: the joint is drawn as a dot', await dark([tips(wire)[1][0] + 2.5, 660 - 2.5]));
    await sel(rail.id); await sleep(150);
    await hold([[700, 660], [700, 675], [700, 690]]);
    wire = await get(wire.id);
    const railNow = await get(rail.id);
    check('bus: the rail dragged takes the wire\'s end along, still tied', Math.abs(railNow.y - 690) < 1 && Math.abs(tips(wire)[1][1] - 690) < 1 && wire.endBinding?.elementId === rail.id, JSON.stringify([railNow.y, tips(wire)[1], wire.endBinding]));
    await key('Escape');
    // An agent ties wires to the rail too: from a port, as an elbow.
    const onRail = await apply([{ op: 'connect', ref: 'g1', from: 'mcu', fromPort: 'GND', to: rail.id, kind: 'line', route: 'elbow' }, { op: 'connect', ref: 'g2', from: 'sensor', fromPort: 'GND', to: rail.id, kind: 'line', route: 'elbow' }]);
    const g2 = await get(onRail.refs?.g2);
    check('bus: wires connected to the rail by operations end on it', onRail.ok && g2.endBinding.elementId === rail.id && Math.abs(tips(g2)[1][1] - 690) < 1 && onRail.warnings.length === 0, JSON.stringify([onRail.error, onRail.warnings, tips(g2)]));
    await shot('8-bus-rail.png');
    await sel(rail.id); await sleep(150);
    await key('Delete'); await sleep(250);
    wire = await get(wire.id);
    check('bus: with the rail deleted its wires are loose again', wire.endBinding === null && wire.startBinding?.elementId === pair.refs?.a);
    await undo();

    // What an answer says of faults: warnings to mend, hints that may be better mended.
    const faulty = await apply([
      { op: 'create', ref: 'x', element: { type: 'rectangle', key: 'fx', x: 940, y: 150, width: 120, height: 60, labels: { center: 'X' } } },
      { op: 'create', ref: 'y', element: { type: 'rectangle', key: 'fy', x: 1120, y: 330, width: 120, height: 60, labels: { center: 'Y' } } },
      { op: 'create', ref: 'z', element: { type: 'rectangle', key: 'fz', x: 1120, y: 150, width: 120, height: 60, labels: { center: 'Z' } } },
      { op: 'create', ref: 'q', element: { type: 'rectangle', key: 'fq', x: 940, y: 330, width: 120, height: 60, labels: { center: 'Q' } } },
      { op: 'connect', from: 'fx', to: 'fy' }, { op: 'connect', from: 'fz', to: 'fq' },
      { op: 'create', element: { type: 'line', points: [[1000, 212], [1000, 328]] } },
      { op: 'create', element: { type: 'text', x: 985, y: 260, text: 'ちいさい字', fontSize: 8 } },
    ]);
    const kinds = (list) => [...new Set((list ?? []).map((w) => w.slice(0, w.indexOf(':'))))].sort().join(',');
    check('notes: an answer says warnings (to mend) and hints (may be better mended) apart', faulty.ok && kinds(faulty.warnings) === 'line over text,text too small' && kinds(faulty.hints).includes('lines cross'), JSON.stringify([faulty.error, faulty.warnings, faulty.hints]).slice(0, 600));
    // The line made by its points from X's bottom edge to Q's top edge is tied to both, where it was put.
    const drawnLine = (await els()).find((e) => e.type === 'line' && e.startBinding?.elementId === faulty.refs?.x);
    check('notes: a line made by its points is tied where its ends lie', !!drawnLine && drawnLine.startBinding.side === 'bottom' && drawnLine.endBinding?.elementId === faulty.refs?.q && drawnLine.endBinding.side === 'top', JSON.stringify(drawnLine && [drawnLine.startBinding, drawnLine.endBinding]));
    if (shotDir) fs.writeFileSync(path.join(shotDir, '9-warnings-and-hints.json'), JSON.stringify({ warnings: faulty.warnings, hints: faulty.hints }, null, 2));
    await shot('9-drawing-with-faults.png');
    // The file keeps ports and ties to lines, and reads them back.
    const saved = JSON.parse(await js(`window.__konaiDebug.sceneText()`));
    check('ports: the file keeps ports, port ties and ties to a line', saved.elements.some((e) => Array.isArray(e.ports) && e.ports.some((q) => q.id === 'GPIO4')) && saved.elements.some((e) => e.startBinding?.port === 'GPIO4') && saved.elements.some((e) => e.endBinding?.elementId === rail.id), JSON.stringify(saved.elements.filter((e) => e.type === 'line').map((e) => [e.startBinding, e.endBinding])).slice(0, 400));
  }

  // ---- settings: several asset libraries, すべて, the star, tags for several pictures at once ----
  if (part(3)) {
    await menuCmd('new');
    await key('Escape');
    const shotDir = process.env.KONAI_SETTINGS_SHOTS;
    const shot = async (name) => { if (shotDir) { await sleep(300); fs.writeFileSync(path.join(shotDir, name), (await wc.capturePage()).toPNG()); } };
    const lib = (call) => js(`(async () => { const k = window.konai; const r = await ${call}; return JSON.parse(JSON.stringify(r ?? null)); })()`);
    const settingsNow = () => JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'), 'utf8'));
    const pick = async (dir, call) => { stub.nextOpen = { canceled: false, filePaths: [dir] }; const r = await lib(call); stub.nextOpen = null; return r; };
    // Pictures of our own: plain coloured tiles with a letter.
    const tile = (fill, letter) => `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect x="4" y="4" width="56" height="56" rx="10" fill="${fill}"/><text x="32" y="42" font-size="28" text-anchor="middle" fill="#fff" font-family="sans-serif">${letter}</text></svg>`;
    const put = (dir, rel, data) => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); };
    const mine = path.join(profile, 'lib-mine'), team = path.join(profile, 'lib-team');
    for (const d of [mine, team]) fs.rmSync(d, { recursive: true, force: true });
    put(mine, 'server.svg', tile('#3b82f6', 'S')); put(mine, 'database.svg', tile('#ef4444', 'D')); put(mine, 'user.svg', tile('#8b5cf6', 'U'));
    put(mine, 'cloud/queue.svg', tile('#f59e0b', 'Q'));
    put(mine, 'konai-library.json', JSON.stringify({ items: { 'server.svg': { tags: ['サーバー', 'server'] }, 'database.svg': { tags: ['データベース'] } } }));
    put(team, 'network/router.svg', tile('#10b981', 'R')); put(team, 'network/switch.svg', tile('#14b8a6', 'W')); put(team, 'server.svg', tile('#64748b', 'T'));
    put(team, 'network/konai-library.json', JSON.stringify({ items: { 'router.svg': { tags: ['ネットワーク'] } } }));
    // Whatever the steps before left: taken off the list (the folders stay).
    for (const l of await lib('k.libraryLibraries()')) await lib(`k.libraryRemove(${JSON.stringify(l.id)})`);
    check('libraries: none listed, the first folder is gone too', (await lib('k.libraryLibraries()')).length === 0 && await lib('k.libraryRoot()') === null && (await lib(`k.libraryList('')`)).error === 'no-root');

    // The single folder of before: library.json alone is the first library, main.
    fs.writeFileSync(path.join(profile, 'library.json'), JSON.stringify({ root: mine }));
    fs.rmSync(path.join(profile, 'settings.json'), { force: true });
    let libs = await lib('k.libraryLibraries()');
    check('libraries: the one folder kept before is the first library, main', JSON.stringify(libs) === JSON.stringify([{ id: 'main', name: 'lib-mine', path: mine }]) && await lib('k.libraryRoot()') === mine, JSON.stringify(libs));
    const added = await pick(team, 'k.libraryAdd()');
    libs = await lib('k.libraryLibraries()');
    check('libraries: a folder added is another library; both are in settings.json, the first still in library.json', added?.id === 'lib-team' && libs.map((l) => l.id).join() === 'main,lib-team'
      && settingsNow().libraries.map((l) => l.id + '=' + l.path).join() === `main=${mine},lib-team=${team}` && JSON.parse(fs.readFileSync(path.join(profile, 'library.json'), 'utf8')).root === mine, JSON.stringify([added, libs]));
    check('libraries: the same folder added again is the same library', (await pick(team, 'k.libraryAdd()'))?.id === 'lib-team' && (await lib('k.libraryLibraries()')).length === 2);
    check('libraries: a cancelled dialog adds nothing', await lib('k.libraryAdd()') === null && (await lib('k.libraryLibraries()')).length === 2);
    const renamed = await lib(`k.libraryRename('lib-team', 'チーム')`);
    check('libraries: a new name, the id stays', Array.isArray(renamed) && renamed[1].id === 'lib-team' && renamed[1].name === 'チーム' && (await lib(`k.libraryRename('nope', 'x')`)).error === 'not-found' && (await lib(`k.libraryRename('main', '')`)).error === 'invalid');
    const teamTop = await lib(`k.libraryList('', 'lib-team')`), mineTop = await lib(`k.libraryList('')`);
    check('libraries: each lists its own folder; none named is the first', teamTop.ok && teamTop.images.map((i) => i.name + '@' + i.library).join() === 'server.svg@lib-team' && teamTop.folders[0].name === 'network'
      && mineTop.images.map((i) => i.name).join() === 'database.svg,server.svg,user.svg' && (await lib(`k.libraryList('', 'nope')`)).error === 'not-found', JSON.stringify([teamTop, mineTop]).slice(0, 300));
    const everywhere = await lib(`k.librarySearch('server', null, '*')`);
    check('libraries: a search of all finds pictures of both, each with its library; a tag that is the word first', everywhere.ok && everywhere.images.map((i) => i.library + ':' + i.path).join() === 'main:server.svg,lib-team:server.svg', JSON.stringify(everywhere).slice(0, 300));
    check('libraries: the tags of all, and of one', (await lib(`k.libraryTags(true, '*')`)).tags.join() === 'server,サーバー,データベース,ネットワーク' && (await lib(`k.libraryTags(true, 'lib-team')`)).tags.join() === 'ネットワーク');
    check('libraries: a picture is read from the library named', (await lib(`k.libraryRead('server.svg', 'lib-team')`)).ok === true && (await lib(`k.libraryRead('network/router.svg')`)).error === 'not-found' && (await lib(`k.libraryThumbnail('network/router.svg', 'lib-team')`)).ok === true);
    check('libraries: paths out of a library are refused in every library', (await lib(`k.libraryList('..', 'lib-team')`)).error === 'invalid' && (await lib(`k.libraryRead('../lib-mine/server.svg', 'lib-team')`)).error === 'invalid');

    // The star and tags for several at once, through the main process.
    const many = await lib(`k.libraryChangeMeta([{ folder: '', name: 'server.svg' }, { folder: '', name: 'user.svg' }, { library: 'lib-team', folder: 'network', name: 'router.svg' }], { addTags: ['構成図', 'サーバー'], removeTags: ['server'], favorite: true })`);
    // (Nothing when the file is not there yet: the main process writes it a moment after what was done in the drawer, and the checks of it wait.)
    const metaOf = (dir, rel) => { try { return JSON.parse(fs.readFileSync(path.join(dir, rel, 'konai-library.json'), 'utf8')).items; } catch { return {}; } };
    check('star and tags for several: each keeps its own tags and description; written in each folder\'s file', many.ok && many.changed === 3
      && JSON.stringify(metaOf(mine, '')['server.svg']) === JSON.stringify({ favorite: true, tags: ['サーバー', '構成図'] }) && JSON.stringify(metaOf(mine, '')['user.svg']) === JSON.stringify({ favorite: true, tags: ['構成図', 'サーバー'] })
      && JSON.stringify(metaOf(team, 'network')['router.svg']) === JSON.stringify({ favorite: true, tags: ['ネットワーク', '構成図', 'サーバー'] }) && JSON.stringify(metaOf(mine, '')['database.svg']) === JSON.stringify({ tags: ['データベース'] }), JSON.stringify([many, metaOf(mine, ''), metaOf(team, 'network')]));
    check('star and tags for several: a wrong shape or a picture that is not there changes nothing more', (await lib(`k.libraryChangeMeta([{ folder: '', name: 'ghost.svg' }], { favorite: true })`)).error === 'not-found' && (await lib(`k.libraryChangeMeta([{ folder: '', name: 'user.svg' }], { favorite: 'yes' })`)).error === 'invalid' && (await lib(`k.libraryChangeMeta('x', {})`)).error === 'invalid');
    const ranked = await lib(`k.librarySearch('', null, '*')`);
    check('the starred come first in a search', ranked.images.slice(0, 3).every((i) => i.favorite === true) && ranked.images.slice(3).every((i) => !i.favorite) && ranked.images.length === 7, JSON.stringify(ranked.images.map((i) => [i.path, i.favorite])));
    await lib(`k.libraryChangeMeta([{ folder: '', name: 'user.svg' }], { favorite: false, removeTags: ['サーバー', '構成図'] })`);
    check('the star is taken away again', metaOf(mine, '')['user.svg'] !== undefined && JSON.stringify(metaOf(mine, '')['user.svg']) === '{}');

    // The drawer.
    const S = (expr) => js(`(() => { const s = window.__konaiDebug.state; return ${expr}; })()`);
    if (await S('s.libraryOpen')) { await click('#library-button'); await sleep(300); }
    await click('#library-button'); await sleep(900);
    // Small cards, so that all of them are in sight whatever the steps before left.
    await js(`(() => { const r = document.getElementById('library-size'); r.value = '96'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(300);
    // (Waited for: a card is listed a moment after what lists it — a folder read, a search, a filter taken off.)
    const mid = (selector) => until(`${selector} to be shown`, `(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; const r = e.getBoundingClientRect(); return r.width > 0 ? [r.x + r.width / 2, r.y + r.height / 2] : null; })()`, 5000);
    const cards = () => js(`[...document.querySelectorAll('#library-grid .lib-card')].map((c) => c.dataset.kind + ':' + c.querySelector('.lib-name').textContent + (c.querySelector('.lib-star') ? '★' : '') + (c.querySelector('.lib-folder') ? '@' + c.querySelector('.lib-folder').textContent : ''))`);
    const chips = () => js(`[...document.querySelectorAll('#library-switch button')].map((b) => b.textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : ''))`);
    const card = (name) => `#library-grid .lib-card[data-name=${JSON.stringify(name)}]`;
    const rightClick = async (x, y) => { wc.sendInputEvent({ type: 'mouseDown', x: Math.round(x), y: Math.round(y), button: 'right', clickCount: 1 }); wc.sendInputEvent({ type: 'mouseUp', x: Math.round(x), y: Math.round(y), button: 'right', clickCount: 1 }); await sleep(250); };
    const menuItems = () => js(`[...document.querySelectorAll('#library-menu [data-item]')].map((b) => b.dataset.item + '=' + b.textContent.trim())`);
    const pickItem = async (id) => { await clickAt(...await mid(`#library-menu [data-item="${id}"]`)); await sleep(500); };
    const modClick = async (selector, modifiers) => { const [x, y] = await mid(selector); for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, modifiers }); await sleep(200); };
    const text = (id) => js(`document.getElementById(${JSON.stringify(id)}).textContent`);
    check('the drawer lists the libraries by name, the first shown, with すべて and ＋', (await chips()).join() === 'lib-mine*,チーム,すべて,＋' && await text('library-root-name') === 'lib-mine', (await chips()).join());
    check('the first library\'s folder: the star is on its card', (await cards()).join() === 'folder:cloud,image:database.svg,image:server.svg★,image:user.svg', (await cards()).join());
    await clickAt(...await mid('#library-switch [data-library="lib-team"]')); await sleep(700);
    check('a name in the row shows that library', (await chips()).join() === 'lib-mine,チーム*,すべて,＋' && await text('library-root-name') === 'チーム' && (await cards()).join() === 'folder:network,image:server.svg', (await cards()).join());
    await shot('3-libraries-one-library.png');
    await clickAt(...await mid('#library-switch [data-library="*"]')); await sleep(900);
    check('すべて shows the pictures of every library, the starred first, each with its library and folder', (await cards()).join() === 'image:server.svg★@lib-mine / ルート,image:router.svg★@チーム / network,image:database.svg@lib-mine / ルート,image:user.svg@lib-mine / ルート,image:queue.svg@lib-mine / cloud,image:server.svg@チーム / ルート,image:switch.svg@チーム / network'
      && await text('library-root-name') === 'すべてのライブラリ' && await js(`document.getElementById('library-choose').hidden && document.getElementById('library-crumbs').hidden`), (await cards()).join());
    await sleep(500);
    check('すべて: thumbnails of two pictures with one path are each their own', await js(`(() => { const s = [...document.querySelectorAll('#library-grid .lib-card[data-name="server.svg"] img')].map((i) => i.src); return s.length === 2 && s.every((x) => x.startsWith('data:image/')) && s[0] !== s[1]; })()`));
    await shot('3-libraries-all.png');
    const search = async (t) => { await js(`(() => { const i = document.getElementById('library-search'); i.value = ${JSON.stringify(t)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await sleep(600); };
    await search('サーバー');
    await soon('すべて: a search looks in every library', async () => (await cards()).join() === 'image:server.svg★@lib-mine / ルート,image:router.svg★@チーム / network' && (await text('library-count')).includes('すべてのライブラリ'), async () => (await cards()).join());
    await search('');
    await clickAt(...await mid('#library-starred')); await sleep(600);
    check('★ よく使う shows only the starred', (await cards()).join() === 'image:server.svg★@lib-mine / ルート,image:router.svg★@チーム / network', (await cards()).join());
    await clickAt(...await mid('#library-starred')); await sleep(600);
    // A picture of another library is placed from すべて.
    const before = (await els()).length;
    await clickAt(...await mid(card('switch.svg'))); await pictureIn(before);
    check('すべて: a click places a picture of any library', (await els()).length === before + 1 && (await els()).at(-1).type === 'image');
    // The star from the card's menu.
    await rightClick(...await mid(card('switch.svg')));
    check('a card\'s menu: its description and tags, and the star', (await menuItems()).join() === 'editMeta=説明とタグを編集…,star=よく使う印を付ける', (await menuItems()).join());
    await pickItem('star');
    await soon('the star is put on from the menu and kept in the folder\'s file', async () => (await cards()).slice(0, 3).join() === 'image:server.svg★@lib-mine / ルート,image:router.svg★@チーム / network,image:switch.svg★@チーム / network' && metaOf(team, 'network')['switch.svg'].favorite === true, async () => (await cards()).join());
    // Several chosen with Ctrl + click, tags for all of them.
    const count = (await els()).length;
    await modClick(card('database.svg'), ['control']); await modClick(card('user.svg'), ['control']); await modClick(card('queue.svg'), ['shift']);
    check('Ctrl or Shift + click chooses pictures and places nothing', (await els()).length === count && await js(`[...document.querySelectorAll('#library-grid .lib-card[aria-selected="true"]')].map((c) => c.dataset.name).join()`) === 'database.svg,user.svg,queue.svg');
    await shot('4-star-and-several-chosen.png');
    await rightClick(...await mid(card('user.svg')));
    check('the menu of chosen pictures is for all of them', (await menuItems()).join() === 'bulkTags=選んだ 3 枚にタグを付ける…,star=選んだ 3 枚によく使う印を付ける,clearChosen=選ぶのをやめる', (await menuItems()).join());
    await shot('4-menu-of-chosen-pictures.png');
    await pickItem('bulkTags');
    check('まとめてタグを付ける opens with how many', await js(`!document.getElementById('library-bulk').hidden`) && (await text('library-bulk-count')).startsWith('3 枚'));
    await js(`(() => { document.getElementById('library-bulk-add').value = '構成図, AWS'; document.getElementById('library-bulk-remove').value = 'データベース'; })()`);
    await shot('4-tags-for-several.png');
    await click('#library-bulk-save'); await sleep(900);
    await soon('the tags are added to and taken from each chosen picture', async () => JSON.stringify(metaOf(mine, '')['database.svg']) === JSON.stringify({ tags: ['構成図', 'AWS'] }) && JSON.stringify(metaOf(mine, '')['user.svg']) === JSON.stringify({ tags: ['構成図', 'AWS'] }) && JSON.stringify(metaOf(mine, 'cloud')['queue.svg']) === JSON.stringify({ tags: ['構成図', 'AWS'] })
      && await js(`document.getElementById('library-bulk').hidden`) && (await js(`[...document.querySelectorAll('#library-tags [data-tag]')].map((t) => t.dataset.tag).join()`)) === 'AWS,サーバー,ネットワーク,構成図', async () => JSON.stringify([metaOf(mine, ''), metaOf(mine, 'cloud')]));
    await shot('4-after-tags-for-several.png');
    // A library's name and taking it off the list, from its name's menu.
    await rightClick(...await mid('#library-switch [data-library="lib-team"]'));
    check('a library\'s name has a menu: its name, its folder, off the list', (await menuItems()).map((m) => m.split('=')[0]).join() === 'renameLibrary,folderOfLibrary,removeLibrary');
    await shot('3-libraries-menu.png');
    await pickItem('renameLibrary');
    await js(`(() => { document.getElementById('library-rename-input').value = 'ネットワーク班'; })()`);
    await click('#library-rename-save'); await sleep(700);
    check('a library is given another name from the drawer', (await chips()).join() === 'lib-mine,ネットワーク班,すべて*,＋' && settingsNow().libraries[1].name === 'ネットワーク班', (await chips()).join());
    stub.nextOpen = { canceled: false, filePaths: [path.join(mine, 'cloud')] };
    await clickAt(...await mid('#library-add')); await sleep(900);
    stub.nextOpen = null;
    check('＋ adds a folder as a library and shows it', (await chips()).join() === 'lib-mine,ネットワーク班,cloud*,すべて,＋' && (await cards()).join() === 'image:queue.svg', (await chips()).join() + ' ' + (await cards()).join());
    await rightClick(...await mid('#library-switch [data-library="cloud"]')); await pickItem('removeLibrary');
    await soon('a library taken off the list is gone from the row; its folder is as it was', async () => (await chips()).join() === 'lib-mine*,ネットワーク班,すべて,＋' && fs.existsSync(path.join(mine, 'cloud', 'queue.svg')) && settingsNow().libraries.length === 2, async () => (await chips()).join());
    await rightClick(...await mid('#library-switch [data-library="lib-team"]')); await pickItem('removeLibrary');
    await soon('with one library left there is no すべて', async () => (await chips()).join() === 'lib-mine*,＋' && (await cards()).join() === 'folder:cloud,image:database.svg,image:server.svg★,image:user.svg', async () => (await chips()).join() + ' ' + (await cards()).join());
    // Both drawers in four windows (rightDrawers.cjs). The library with long names and tags and many pictures.
    const wide = path.join(profile, 'lib-とても長い名前の素材のフォルダ-with-a-long-name');
    for (let i = 0; i < 14; i++) put(wide, `絵の名前がとても長いもの-${i}.svg`, tile(['#3b82f6', '#ef4444', '#8b5cf6', '#10b981'][i % 4], String(i)));
    put(wide, 'フォルダの名前もとても長いもの/one.svg', tile('#f59e0b', '1'));
    put(wide, 'konai-library.json', JSON.stringify({ items: { '絵の名前がとても長いもの-0.svg': { tags: ['とても長くて一行に入りきらないタグの名前', 'DB', 'PC', 'インターネット', 'クレヨン風', 'スマートフォン', 'データベース'] } } }));
    await pick(team, 'k.libraryAdd()'); await pick(path.join(mine, 'cloud'), 'k.libraryAdd()');
    const wideId = (await pick(wide, 'k.libraryAdd()')).id;
    await click('#library-refresh');
    await clickAt(...await mid(`#library-switch [data-library="${wideId}"]`));
    await until('the pictures with long names are listed', `document.querySelectorAll('#library-grid .lib-card').length === 15`);
    await require('./rightDrawers.cjs')({ win, js, clickAt, mid, mouse, pointerAt, pasteIn, pictureIn, els, pngFile, check, sleep, until, shot, menuCmd, picture: card('絵の名前がとても長いもの-0.svg') });
    for (const l of (await lib('k.libraryLibraries()')).filter((l) => l.path !== mine)) await lib(`k.libraryRemove(${JSON.stringify(l.id)})`);
    await click('#library-button'); await sleep(300);
    await menuCmd('new');
  }

  // ---- settings: themes through the operations, the 設定 window, handing settings on ----
  if (part(3)) {
    stub.msgResponse = 1; // "don't save" when a new drawing replaces the one before
    await menuCmd('new');
    await key('Escape');
    const shotDir = process.env.KONAI_SETTINGS_SHOTS;
    const shot = async (name) => { if (shotDir) { await sleep(350); fs.writeFileSync(path.join(shotDir, name), (await wc.capturePage()).toPNG()); } };
    const S = (expr) => js(`(() => { const s = window.__konaiDebug.state; return ${expr}; })()`);
    const apply = (ops) => js(`(() => { const r = window.__konaiDebug.applyOps(${JSON.stringify(ops)}); window.dispatchEvent(new Event('resize')); return JSON.parse(JSON.stringify(r)); })()`);
    const by = async (k) => (await els()).find((e) => e.key === k);
    const settingsFile = path.join(profile, 'settings.json');
    const settingsNow = () => JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
    const text = (sel) => js(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? null`);
    const there = (sel) => js(`!!document.querySelector(${JSON.stringify(sel)})`);
    const setValue = (sel, value, event = 'input') => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event(${JSON.stringify(event)}, { bubbles: true })); })()`);
    const toastText = () => js(`(() => { const t = document.getElementById('toast'); return t.hidden ? '' : t.textContent; })()`);
    const said = () => js(`(() => { const m = document.getElementById('settings-message'); return m.hidden ? '' : m.textContent; })()`);
    // A settings file with only what the steps before left (the libraries): themes and defaults start empty.
    const start = fs.existsSync(settingsFile) ? settingsNow() : {};
    fs.writeFileSync(settingsFile, JSON.stringify({ libraries: start.libraries ?? [] }));

    // The next style as konai-draw starts with (the steps before left their own): `standard` says nothing over it.
    await js(`(() => { const s = window.__konaiDebug.state; Object.assign(s.currentStyle, { strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'hachure', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100 }); s.currentFont = 'konai-font'; })()`);
    // The same drawing in each of the four themes that come with konai-draw.
    const DIAGRAM = { op: 'diagram', layout: 'LR', x: 140, y: 190,
      nodes: [{ key: 'user', label: '利用者', shape: 'person' }, { key: 'web', label: 'Web サーバー' }, { key: 'api', label: 'API サーバー' }, { key: 'db', label: 'データベース', shape: 'cylinder' }, { key: 'pay', label: '決済サービス', shape: 'cloud', style: 'accent' }],
      edges: [{ from: 'user', to: 'web', label: 'HTTPS' }, { from: 'web', to: 'api' }, { from: 'api', to: 'db' }, { from: 'api', to: 'pay', style: 'dashed' }],
      groups: [{ key: 'app', label: 'アプリ', members: ['web', 'api'] }] };
    const looks = {};
    for (const id of ['standard', 'mono', 'spec', 'pop']) {
      await menuCmd('new');
      const r = await apply([{ ...DIAGRAM, theme: id }, { op: 'create', element: { type: 'text', key: 'title', x: 140, y: 110, text: `テーマ：${id}`, fontSize: 28 } }, { op: 'create', element: { type: 'note', key: 'memo', x: 140, y: 470, text: '付箋もテーマの色' } }]);
      const web = await by('web'), pay = await by('pay'), frame = await by('app'), line = await by('web>api'), title = await by('title');
      looks[id] = { ok: r.ok, theme: await S('s.theme'), paper: await S('s.background'), box: [web.strokeColor, web.backgroundColor, web.roughness], accent: [pay.strokeColor, pay.backgroundColor], frame: [frame.strokeColor, frame.strokeStyle], line: [line.strokeColor, line.route], font: [title.fontFamily, web.labelFont] };
      await shot(`1-theme-${id}.png`);
    }
    check('themes: standard is the look there always was', looks.standard.ok && looks.standard.theme === 'standard' && JSON.stringify(looks.standard.box) === '["#1e1e1e","transparent",1]' && looks.standard.frame[1] === 'dashed', JSON.stringify(looks.standard));
    check('themes: mono, spec and pop give boxes, frames, lines, the stressed one and the font their own look', JSON.stringify(looks.mono.box) === '["#1c212d","#ffffff",1]' && JSON.stringify(looks.mono.accent) === '["#1c212d","#9ca3af"]'
      && JSON.stringify(looks.spec.box) === '["#1c212d","#f5f5f5",0]' && JSON.stringify(looks.spec.line) === '["#4b5563","elbow"]' && JSON.stringify(looks.spec.font) === '["klee-one","klee-one"]' && JSON.stringify(looks.spec.accent) === '["#cb103d","#fddce0"]'
      && JSON.stringify(looks.pop.box) === '["#1153bf","#b3e3fc",2]' && JSON.stringify(looks.pop.frame) === '["#4b1bb6","dashed"]' && JSON.stringify(looks.pop.font) === '["yusei-magic","yusei-magic"]' && looks.pop.theme === 'pop', JSON.stringify(looks));
    check('themes: the drawing\'s theme is saved in its file', (await sceneFile()).appState.theme === 'pop');
    const laterBox = await apply([{ op: 'create', element: { type: 'rectangle', key: 'later', x: 140, y: 420, labels: { center: 'あとから' } } }]);
    check('themes: what is made later in the drawing takes its theme', laterBox.ok && (await by('later')).backgroundColor === '#b3e3fc' && (await by('later')).labelFont === 'yusei-magic');
    check('themes: an unknown theme is refused with the ones there are', (await apply([{ op: 'theme', name: 'neon' }])).error?.includes('standard (標準)'));

    // A theme laid on a drawing that is there: one undo step.
    await menuCmd('new');
    await apply([DIAGRAM, { op: 'update', id: 'db', set: { backgroundColor: '#fde68a' } }, { op: 'create', element: { type: 'text', key: 'title', x: 140, y: 110, text: '今ある図（テーマなし）', fontSize: 28 } }]);
    await shot('2-restyle-before.png');
    const beforeDb = (await by('db')).backgroundColor;
    const laid = await apply([{ op: 'theme', name: 'ポップ', restyle: true }, { op: 'update', id: 'title', set: { text: '同じ図にテーマ「ポップ」を当て直した' } }]);
    check('a theme laid on what is there: boxes, the frame, lines and texts take its look, colours set one by one too', laid.ok && laid.theme === 'pop' && (await by('db')).backgroundColor === '#b3e3fc' && (await by('web')).strokeColor === '#1153bf'
      && (await by('app')).backgroundColor === '#e8e1fd' && (await by('web>api')).strokeColor === '#19396c' && (await by('title')).fontFamily === 'yusei-magic' && beforeDb === '#fde68a', JSON.stringify([laid.ok, await by('db')]).slice(0, 300));
    await shot('2-restyle-after.png');
    await key('z', ['control']); await sleep(300);
    check('laying a theme on is one undo step', (await by('db')).backgroundColor === '#fde68a' && (await by('web')).strokeColor === '#1e1e1e');

    // The 設定 window.
    await menuCmd('new');
    await apply([DIAGRAM]);
    await click('#more-button'); await sleep(250);
    check('the … menu has 設定…', await there('#more-menu [data-item="settings"]'));
    await click('#more-menu [data-item="settings"]'); await sleep(700);
    const tab = async (id) => { await click(`#settings-tabs [data-tab="${id}"]`); await sleep(300); };
    const act = async (theme, name) => { await click(`#settings-pane .st-theme[data-theme="${theme}"] [data-act="${name}"]`); await sleep(600); };
    const themeIds = () => js(`[...document.querySelectorAll('#settings-pane .st-theme')].map((t) => t.dataset.theme + ':' + [...t.querySelectorAll('[data-act]')].map((b) => b.dataset.act).join('/'))`);
    const tabsNow = await js(`[...document.querySelectorAll('#settings-tabs button')].map((b) => b.textContent).join()`);
    check('設定 opens on 基本, the first of its panes', await js(`!document.getElementById('settings').hidden`) && tabsNow === '基本,テーマ,テンプレート,素材,フォント,AI とつなぐ,AI の描き方,書き出し・読み込み' && await js(`document.querySelector('#settings-tabs [aria-selected="true"]').textContent`) === '基本', tabsNow);
    const options = (id) => js(`[...document.getElementById(${JSON.stringify(id)}).options].map((o) => o.text).join()`);
    check('基本: a new drawing goes on with the look used before, or starts in a theme; blank, or as a template', (await options('settings-default-theme')).startsWith('前に使った見た目のまま,標準,') && (await options('settings-default-template')).startsWith('なし（白紙）,') && (await options('settings-default-template')).split(',').length > 10, await options('settings-default-template'));
    // (The words are for people who know no technical ones: in no pane is there an id, a "render" or a token — but in the text to be pasted for an AI.)
    const technical = [];
    for (const id of ['defaults', 'themes', 'templates', 'libraries', 'fonts', 'connect', 'ai', 'handon']) { await tab(id); const words = await js(`(() => { const s = document.getElementById('settings').cloneNode(true); s.querySelectorAll('.st-code').forEach((e) => e.remove()); return s.textContent; })()`); const m = words.match(/render|トークン|MCP|既定|(^|[^a-z])id([^a-z]|$)/i); if (m) technical.push(`${id}: ${m[0]}`); }
    check('設定: no technical words in any pane', technical.length === 0, technical.join(' / '));
    await tab('themes');
    check('テーマ: the five that come with konai-draw, to use, lay on or copy (not to change or remove)', (await themeIds()).join() === 'standard:use/apply/copy,mono:use/apply/copy,spec:use/apply/copy,pop:use/apply/copy,pencil:use/apply/copy', (await themeIds()).join());
    await shot('5-settings-themes.png');
    // Copy a theme, change it, save it.
    await act('pop', 'copy');
    check('複製 opens the copy to change, under a free id', await js(`document.getElementById('settings-theme-name').value`) === 'ポップ のコピー');
    await setValue('#settings-theme-name', '社内ポップ');
    await setValue('#settings-theme-desc', '社内資料の色');
    await setValue('[data-field="box-fill"]', '#ffe4b5');
    await setValue('[data-field="box-stroke"]', '#8b4513');
    await setValue('[data-field="line-route"]', 'elbow', 'change');
    await setValue('#settings-theme-font', 'yomogi', 'change');
    await shot('5-settings-theme-edit.png');
    await click('#settings-theme-save'); await sleep(700);
    let own = settingsNow().themes;
    check('a changed copy is saved as the user\'s own theme in settings.json; what else the file holds stays', own.length === 1 && own[0].id === 'pop-2' && own[0].name === '社内ポップ' && own[0].description === '社内資料の色' && own[0].roles.box.backgroundColor === '#ffe4b5' && own[0].roles.box.strokeColor === '#8b4513'
      && own[0].roles.line.route === 'elbow' && own[0].font === 'yomogi' && JSON.stringify(settingsNow().libraries) === JSON.stringify(start.libraries ?? []) && (await said()).includes('社内ポップ'), JSON.stringify(own).slice(0, 400));
    check('the user\'s own theme can be changed and removed too', (await themeIds()).at(-1) === 'pop-2:use/apply/copy/edit/delete', (await themeIds()).at(-1));
    // Make it the default; lay it on this drawing.
    await tab('defaults');
    await setValue('#settings-default-theme', 'pop-2', 'change'); await sleep(600);
    await tab('themes');
    check('基本: the theme of a new drawing is kept in settings.json, and marked in the list', settingsNow().defaults.theme === 'pop-2' && (await text('#settings-pane .st-theme[data-theme="pop-2"] .st-badge.st-on')) === '新しい図のテーマ');
    await act('pop-2', 'apply');
    check('この図に当てる lays the theme on the drawing and closes the window', await js(`document.getElementById('settings').hidden`) && await S('s.theme') === 'pop-2' && (await by('web')).backgroundColor === '#ffe4b5' && (await by('web>api')).route === 'straight' && (await toastText()).includes('社内ポップ'), JSON.stringify(await by('web')).slice(0, 200));
    await shot('5-settings-theme-applied.png');
    await key('z', ['control']); await sleep(300);
    check('この図に当てる is one undo step', (await by('web')).backgroundColor === 'transparent');
    // A new drawing starts in the default theme: what is drawn by hand next has its look.
    await menuCmd('new');
    check('a new drawing starts in the default theme, and the next shape takes its look', await S('s.theme') === 'pop-2' && await S('s.currentStyle.backgroundColor') === '#ffe4b5' && await S('s.currentStyle.strokeColor') === '#8b4513' && await S('s.currentFont') === 'yomogi');
    const made = await apply([{ op: 'diagram', nodes: [{ key: 'n1', label: 'one' }, { key: 'n2', label: 'two' }], edges: [{ from: 'n1', to: 'n2' }] }]);
    check('the operations draw in the default theme on a new drawing, lines as it routes them', made.ok && (await by('n1')).backgroundColor === '#ffe4b5' && (await by('n1>n2')).route === 'elbow');
    // A theme made from the drawing.
    await apply([{ op: 'update', id: 'n1', set: { backgroundColor: '#c6f6d5', strokeColor: '#22543d' } }, { op: 'update', id: 'n2', set: { backgroundColor: '#c6f6d5', strokeColor: '#22543d' } }]);
    const openSettings = async () => { await click('#more-button'); await sleep(250); await click('#more-menu [data-item="settings"]'); await sleep(700); };
    await openSettings();
    await tab('themes');
    await click('#settings-theme-from-drawing'); await sleep(400);
    check('今の図からテーマを作る reads the looks most used', await js(`document.querySelector('[data-field="box-fill"]').value`) === '#c6f6d5' && await js(`document.querySelector('[data-field="box-stroke"]').value`) === '#22543d' && await js(`document.getElementById('settings-theme-name').value`) === '図から作ったテーマ' && (await said()).includes('図全体'));
    await setValue('#settings-theme-name', '緑の図');
    await click('#settings-theme-save'); await sleep(700);
    own = settingsNow().themes;
    check('the theme made from the drawing is saved', own.length === 2 && own[1].id === 'my-theme' && own[1].name === '緑の図' && own[1].roles.box.backgroundColor === '#c6f6d5');
    await act('my-theme', 'use');
    check('使う gives the next shapes the theme\'s look', await S('s.theme') === 'my-theme' && await S('s.currentStyle.backgroundColor') === '#c6f6d5' && (await toastText()).includes('緑の図'));
    // The defaults.
    await tab('defaults');
    await setValue('#settings-default-template', 'three-tier', 'change'); await sleep(600);
    check('基本: the template of a new drawing is kept, the theme stays', settingsNow().defaults.template === 'three-tier' && settingsNow().defaults.theme === 'pop-2' && (await said()).includes('テンプレートを「'), JSON.stringify(settingsNow().defaults));
    await shot('5-settings-defaults.png');
    await setValue('#settings-default-template', '', 'change'); await sleep(600);
    check('基本: なし（白紙） takes it back', !('template' in settingsNow().defaults));
    // One that is not there (any more) is shown as it is kept, and not lost.
    fs.writeFileSync(settingsFile, JSON.stringify({ ...settingsNow(), defaults: { ...settingsNow().defaults, template: 'gone-away' }, mcp: { renderMaxSide: 1200 } }));
    await click('#settings-close'); await sleep(300);
    await openSettings();
    check('基本: a template that is not there is shown, as it is kept', await js(`document.getElementById('settings-default-template').selectedOptions[0].text`) === 'gone-away（今はありません）');
    await setValue('#settings-default-template', '', 'change'); await sleep(600);
    // The fonts: order and hidden.
    await tab('fonts');
    await click('#settings-pane [data-font="klee-one"] [data-act="up"]'); await sleep(600);
    await click('#settings-pane [data-font="yusei-magic"] [data-act="shown"]'); await sleep(600);
    check('フォント: the order and what is hidden are kept in settings.json', JSON.stringify(settingsNow().fonts) === JSON.stringify({ order: ['klee-one', 'konai-font', 'yusei-magic', 'yomogi', 'zen-kurenaido'], hidden: ['yusei-magic'] }), JSON.stringify(settingsNow().fonts));
    await shot('5-settings-fonts.png');
    // The AI's items.
    await tab('ai');
    check('AI: a size a file says that is none of the three is shown, and kept when something else is saved', await js(`document.getElementById('settings-render-side').value`) === '1200' && await options('settings-render-side') === '小（1000）,ふつう（1600）,大（2400）,今の大きさ（1200）', await options('settings-render-side'));
    await setValue('#settings-default-direction', 'LR', 'change');
    await click('#settings-ai-save'); await sleep(600);
    check('AI: the direction of its boxes is kept (a diagram that names none on a drawing that has none runs that way)', settingsNow().defaults.direction === 'LR' && settingsNow().defaults.theme === 'pop-2' && settingsNow().mcp.renderMaxSide === 1200, JSON.stringify(settingsNow().defaults));
    await setValue('#settings-render-side', '1000', 'change');
    await setValue('#settings-icon-folders', 'aws\nteam:network\n');
    await setValue('#settings-instructions', 'ラベルは日本語で。色はテーマに任せる。');
    const reach = await js(`document.getElementById('settings-instructions-help')?.getBoundingClientRect().height > 0 ? document.getElementById('settings-instructions-help').textContent : ''`);
    const reachSaid = fs.readFileSync(path.join(__dirname, '..', '..', 'docs', 'mcp.md'), 'utf8').match(/入る所まで（(約 [^）]+ 字)）/)?.[1];
    check('AI: under the added instructions it says how much of them reaches the AI from the start (as docs/mcp.md has it), and that the rest is read when needed', !!reachSaid && reach.includes(reachSaid) && reach.includes('必要なとき'), `${reachSaid}: ${reach}`);
    await shot('5-settings-ai.png');
    await click('#settings-ai-save'); await sleep(600);
    check('AI: the picture\'s size, the icon folders and the added instructions are kept', JSON.stringify(settingsNow().mcp) === JSON.stringify({ renderMaxSide: 1000, iconFolders: ['aws', 'team:network'], instructions: 'ラベルは日本語で。色はテーマに任せる。' }), JSON.stringify(settingsNow().mcp));
    // The libraries, in their order.
    const libA = path.join(profile, 'lib-mine'), libB = path.join(profile, 'lib-team');
    for (const d of [libA, libB]) fs.mkdirSync(d, { recursive: true });
    const libCall = (call) => js(`(async () => { const k = window.konai; const r = await ${call}; return JSON.parse(JSON.stringify(r ?? null)); })()`);
    for (const l of await libCall('k.libraryLibraries()')) await libCall(`k.libraryRemove(${JSON.stringify(l.id)})`);
    for (const d of [libA, libB]) { stub.nextOpen = { canceled: false, filePaths: [d] }; await libCall('k.libraryAdd()'); }
    stub.nextOpen = null;
    await click('#settings-close'); await sleep(300);
    await openSettings();
    await tab('libraries');
    check('素材: the libraries in their order, the first marked', (await js(`[...document.querySelectorAll('#settings-pane [data-library]')].map((l) => l.dataset.library).join()`)) === 'main,lib-team' && (await text('#settings-pane [data-library="main"] .st-call')).includes('1 つ目'));
    await click('#settings-pane [data-library="lib-team"] [data-act="up"]'); await sleep(600);
    check('素材: ↑ moves a library up; the first is the one ids name without a library', settingsNow().libraries.map((l) => l.id).join() === 'lib-team,main' && JSON.parse(fs.readFileSync(path.join(profile, 'library.json'), 'utf8')).root === libB && settingsNow().themes.length === 2);
    await shot('5-settings-libraries.png');
    // Handing on: written out to a file, and into a folder.
    await tab('handon');
    const out = path.join(profile, 'handed.konai-settings');
    stub.nextSave = { canceled: false, filePath: out };
    await click('#settings-pane [data-export-theme="my-theme"]'); await sleep(100);
    await shot('6-export.png');
    await click('#settings-export-file'); await sleep(600);
    stub.nextSave = null;
    const handed = JSON.parse(fs.readFileSync(out, 'utf8'));
    check('書き出す: the file holds what was ticked — one theme, the defaults, the AI\'s items, the fonts — and no libraries', handed.type === 'konai-draw-settings' && handed.themes.map((t) => t.id).join() === 'pop-2' && handed.defaults.theme === 'pop-2' && handed.defaults.direction === 'LR'
      && handed.mcp.instructions.startsWith('ラベル') && handed.fonts.hidden.join() === 'yusei-magic' && !('libraries' in handed) && (await said()).includes(out), JSON.stringify(handed).slice(0, 300));
    const repo = path.join(profile, 'repo');
    fs.mkdirSync(repo, { recursive: true });
    fs.writeFileSync(path.join(repo, 'konai-draw.settings.json'), JSON.stringify({ libraries: [{ id: 'repo', name: 'r', path: 'icons' }], somethingElse: 1 }));
    stub.nextOpen = { canceled: false, filePaths: [repo] };
    await click('#settings-export-folder'); await sleep(600);
    stub.nextOpen = null;
    const inRepo = JSON.parse(fs.readFileSync(path.join(repo, 'konai-draw.settings.json'), 'utf8'));
    check('フォルダの設定として書き出す writes konai-draw.settings.json there, keeping what the file already said of other things', inRepo.themes.length === 1 && inRepo.defaults.theme === 'pop-2' && inRepo.somethingElse === 1 && inRepo.libraries[0].id === 'repo', JSON.stringify(inRepo).slice(0, 300));
    // Taking a file in: a choice per item; nothing unticked comes in.
    const other = path.join(profile, 'other.konai-settings');
    fs.writeFileSync(other, JSON.stringify({ type: 'konai-draw-settings', version: 1,
      themes: [{ id: 'pop-2', name: 'よそのポップ', roles: { box: { strokeColor: '#000000' } } }, { id: 'night', name: '夜', description: '暗い紙', background: '#1f2937', roles: { box: { strokeColor: '#e5e7eb', backgroundColor: '#374151', fillStyle: 'solid' }, line: { strokeColor: '#e5e7eb' }, text: { strokeColor: '#e5e7eb' } } }],
      defaults: { theme: 'night' }, mcp: { renderMaxSide: 600, instructions: 'Always answer in French.' } }));
    stub.nextOpen = { canceled: false, filePaths: [other] };
    await click('#settings-import'); await sleep(600);
    stub.nextOpen = null;
    const planNow = () => js(`[...document.querySelectorAll('#settings-import-plan [data-import-theme]')].map((s) => s.dataset.importTheme + '=' + s.value + '(' + [...s.options].map((o) => o.value).join('/') + ')').concat([...document.querySelectorAll('#settings-import-plan [data-import-item]')].map((c) => c.dataset.importItem + '=' + c.checked))`);
    check('読み込む shows what the file holds: a theme whose id is there is passed over unless chosen, a new one comes in; the defaults and the AI\'s items are unticked', (await planNow()).join() === 'pop-2=skip(skip/replace/add),night=add(add/skip),defaults=false,renderMaxSide=false,instructions=false', (await planNow()).join());
    await setValue('[data-import-theme="pop-2"]', 'add', 'change');
    await click('[data-import-item="renderMaxSide"]'); await sleep(100);
    await shot('6-import.png');
    await click('#settings-import-apply'); await sleep(700);
    const after = settingsNow();
    check('取り込む takes only what was chosen: the new theme, the other under another name, the picture\'s size — not the instructions, not the default', after.themes.map((t) => t.id + '=' + t.name).join() === 'pop-2=社内ポップ,my-theme=緑の図,pop-3=よそのポップ (3),night=夜'
      && after.mcp.renderMaxSide === 600 && after.mcp.instructions.startsWith('ラベル') && after.defaults.theme === 'pop-2', JSON.stringify([after.themes.map((t) => t.id + '=' + t.name), after.mcp, after.defaults]));
    const bad = path.join(profile, 'bad.konai-settings');
    fs.writeFileSync(bad, '{ not json');
    stub.nextOpen = { canceled: false, filePaths: [bad] };
    await click('#settings-import'); await sleep(500);
    stub.nextOpen = null;
    check('a file that is not settings is said and nothing changes', (await said()).includes('読めません') && settingsNow().themes.length === 4);
    await tab('themes');
    await shot('6-after-import-themes.png');
    await act('night', 'delete');
    check('消す removes the user\'s theme', settingsNow().themes.map((t) => t.id).join() === 'pop-2,my-theme,pop-3' && !(await there('#settings-pane .st-theme[data-theme="night"]')));
    // The fonts' order in the style panel's font list.
    await click('#settings-close'); await sleep(300);
    check('× closes the window', await js(`document.getElementById('settings').hidden && document.getElementById('settings-backdrop').hidden`));
    await key('t'); await sleep(200);
    await click('#font-button'); await sleep(300);
    const fontItems = await js(`[...document.querySelectorAll('#font-menu [data-item]')].map((b) => b.dataset.item).join()`);
    check('the font list is in the user\'s order, without the hidden one', fontItems === 'klee-one,konai-font,yomogi,zen-kurenaido', fontItems);
    await key('Escape'); await key('Escape'); await key('v');
    // A drawing in a folder with settings of its own: they go over the user's, and the window says so.
    const drawing = path.join(repo, 'in-repo.konai');
    // (With asset libraries of its own: a folder inside it, and one written outside it, which is passed over.)
    fs.mkdirSync(path.join(repo, 'icons'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'icons', 'gateway.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64'));
    const libsBefore = (await libCall('k.libraryLibraries()')).map((l) => l.id).join();
    fs.writeFileSync(path.join(repo, 'konai-draw.settings.json'), JSON.stringify({ defaults: { direction: 'BT' }, themes: [{ id: 'repo-theme', name: 'リポジトリの色', roles: { box: { strokeColor: '#7c2d12', backgroundColor: '#ffedd5', fillStyle: 'solid' } } }],
      libraries: [{ id: 'repo', name: 'リポジトリの絵', path: 'icons' }, { id: 'away', name: 'よそ', path: path.dirname(repo) }, { id: 'up', name: '上', path: '..' }] }));
    fs.writeFileSync(drawing, JSON.stringify({ type: 'konai-draw', version: 1, elements: [], appState: {}, files: {} }));
    stub.nextOpen = { canceled: false, filePaths: [drawing] };
    await menuCmd('open');
    stub.nextOpen = null;
    const inFolder = await apply([{ op: 'diagram', theme: 'リポジトリの色', nodes: [{ key: 'p', label: 'P' }, { key: 'q', label: 'Q' }], edges: [{ from: 'p', to: 'q' }] }]);
    const P = await by('p'), Q = await by('q');
    check('a drawing in a folder with konai-draw.settings.json takes that folder\'s themes and defaults', inFolder.ok && inFolder.theme === 'repo-theme' && P.backgroundColor === '#ffedd5' && Q.y < P.y, JSON.stringify([inFolder.ok ? inFolder.theme : inFolder.error, P?.y, Q?.y]));
    await openSettings();
    await tab('themes');
    check('設定 says that the folder\'s settings are in force, and shows its theme as the folder\'s', (await text('#settings-project')).includes(path.join(repo, 'konai-draw.settings.json')) && (await text('#settings-pane .st-theme[data-theme="repo-theme"] .st-badge')) === 'フォルダの設定'
      && (await themeIds()).find((t) => t.startsWith('repo-theme')) === 'repo-theme:use/apply/copy');
    await shot('5-settings-folder-settings.png');
    // The folder's asset libraries are listed with the user's — first, marked, and not to be changed from here.
    const libsIn = await libCall('k.libraryLibraries()');
    const found = await libCall(`k.librarySearch('gateway', null, 'repo')`);
    const renamed = await libCall(`k.libraryRename('repo', 'x')`), removed = await libCall(`k.libraryRemove('repo')`);
    await tab('libraries');
    const folderRow = await js(`(() => { const rows = [...document.querySelectorAll('#settings-pane [data-library]')]; const r = rows[0]; return r ? { id: r.dataset.library, folder: r.dataset.folder, badge: r.querySelector('.st-badge')?.textContent, buttons: r.querySelectorAll('button').length, rows: rows.length } : null; })()`);
    check('leftovers: the asset libraries of the drawing\'s folder are listed first (those inside the folder only), found in, marked in 設定, and not renamed or taken off from the app',
      libsIn[0]?.id === 'repo' && libsIn[0].folder === true && libsIn[0].name === 'リポジトリの絵' && !libsIn.some((l) => l.id === 'away' || l.id === 'up') && libsIn.slice(1).map((l) => l.id).join() === libsBefore
      && found.images?.length === 1 && found.images[0].name === 'gateway.png' && renamed.ok === false && removed.ok === false && (await libCall('k.libraryLibraries()'))[0].name === 'リポジトリの絵'
      && folderRow?.id === 'repo' && folderRow.folder === 'true' && folderRow.badge === 'フォルダの設定' && folderRow.buttons === 0, JSON.stringify([libsIn, found, renamed, folderRow]).slice(0, 600));
    await shot('5-settings-folder-libraries.png');
    await key('Escape'); await sleep(300);
    check('Escape closes the window', await js(`document.getElementById('settings').hidden`));
    await menuCmd('new');
    check('leftovers: with another drawing (none of that folder) its libraries are no longer listed', !(await libCall('k.libraryLibraries()')).some((l) => l.id === 'repo'));
    // The list of templates, with nothing having read them yet (as just after the start).
    await js(`window.__konaiDebug.state.templates = []`);
    await openSettings();
    await tab('templates');
    check('設定 → テンプレート lists the templates though nothing else has read them yet', await js(`document.querySelectorAll('#settings-pane .tpl-row').length`) >= 10);
    // A file with nothing but the default template: it can be taken in, and it is said what comes in.
    const onlyTemplate = path.join(profile, 'template.konai-settings');
    fs.writeFileSync(onlyTemplate, JSON.stringify({ type: 'konai-draw-settings', version: 1, defaults: { template: 'three-tier' } }));
    await tab('handon');
    stub.nextOpen = { canceled: false, filePaths: [onlyTemplate] };
    await click('#settings-import'); await sleep(500);
    stub.nextOpen = null;
    const planSaid = await text('#settings-import-plan'), tplName = await js(`window.__konaiDebug.state.templates.find((t) => t.id === 'three-tier').name`);
    check('読み込む: a file with only the default template can be taken in, and names it', (await planNow()).join() === 'defaults=false' && planSaid.includes(`テンプレート「${tplName}」`) && !planSaid.includes('ありません'), planSaid);
    await shot('7-import-template.png');
    if (await there('[data-import-item="defaults"]')) { await click('[data-import-item="defaults"]'); await click('#settings-import-apply'); await sleep(600); }
    check('取り込む takes the default template in; the other defaults stay', settingsNow().defaults.template === 'three-tier' && settingsNow().defaults.theme === 'pop-2', JSON.stringify(settingsNow().defaults));
    // Icon folders that are not there: kept as written, and named.
    fs.mkdirSync(path.join(libB, 'aws'), { recursive: true });
    await tab('ai');
    await setValue('#settings-icon-folders', 'aws\nawz\nmain\nmain:nowhere');
    await click('#settings-ai-save'); await sleep(600);
    check('AI: icon folders that are not there are named, and kept as written', (await said()).includes('素材に無いフォルダがあります：awz、main:nowhere') && (await text('#settings-icon-missing')) === '「awz、main:nowhere」というフォルダは素材にありません。' && !(await said()).includes('0 個') && settingsNow().mcp.iconFolders.join() === 'aws,awz,main,main:nowhere', await said());
    await setValue('#settings-icon-folders', 'awz');
    await click('#settings-ai-save'); await sleep(600);
    check('AI: with none of them there, it says that the AI has no icon left', (await said()).includes('：awz（') && (await said()).includes('0 個'), await said());
    const reds = () => js(`[...document.querySelectorAll('#settings-message .st-bad')].map((s) => s.textContent).join()`);
    check('AI: what is not found is in red, not that it is saved', (await reds()).startsWith('素材に無い') && !(await js(`document.getElementById('settings-message').classList.contains('st-bad')`)), await reds());
    await shot('7-icon-folders.png');
    await setValue('#settings-icon-folders', ['x'.repeat(300), 'n2', 'n3', 'n4', 'n5'].join('\n'));
    await click('#settings-ai-save'); await sleep(600);
    check('AI: of many that are not there the first three are named, and the message stays in the window', (await said()).includes('…、n2、n3、ほか 2 個（') && !(await said()).includes('n4')
      && await js(`document.getElementById('settings-message').getBoundingClientRect().bottom <= innerHeight`), await said());
    await shot('7-icon-folders-many.png');
    // A library's folder that does not answer: saved, said and gone on all the same; its answer, late, is not said of another time.
    {
      const fsp = require('node:fs/promises'), stat = fsp.stat;
      let answer = () => undefined;
      const answered = new Promise((r) => { answer = r; });
      let held = 0;
      fsp.stat = async (p, ...more) => { if (path.resolve(String(p)) === path.resolve(libB)) { held++; await answered; } return stat(p, ...more); };
      try {
        await setValue('#settings-icon-folders', 'awz');
        await click('#settings-ai-save'); await sleep(600);
        check('a library that does not answer: 保存 says that it is saved', held === 1 && (await said()).includes('保存しました') && !(await said()).includes('素材に無い'), `${held} ${await said()}`);
        await setValue('#settings-icon-folders', 'awz\nawy');
        stub.msgResponse = 0;
        await tab('fonts'); await sleep(500);
        stub.msgResponse = 1;
        check('a library that does not answer: 保存する of the question saves and goes on', await there('#settings-pane [data-font]') && (await said()).includes('保存しました') && settingsNow().mcp.iconFolders.join() === 'awz,awy' && !(await js(`document.getElementById('settings').inert`)), await said());
        await key('Escape'); await sleep(300);
        check('a library that does not answer: Esc closes 設定', await js(`document.getElementById('settings').hidden`));
        await openSettings();
        check('a library that does not answer is asked once, not again and again', held === 1, String(held));
      } finally {
        answer();
        fsp.stat = stat;
      }
      await sleep(600);
      check('the late answer is not said in 設定 opened again on another pane', await there('#settings-pane [data-font]') && await said() === '', await said());
      await tab('ai'); await sleep(300);
      check('AI: once it answers, what is not there is said again', (await said()).includes('：awz、awy（'), await said());
      await setValue('#settings-icon-folders', 'awz');
      await click('#settings-ai-save'); await sleep(600);
    }
    await tab('fonts'); await tab('ai');
    check('AI: it is said again as the pane is opened', (await said()).includes('：awz（'), await said());
    await click('#settings-close'); await sleep(300);
    await openSettings();
    check('AI: and as 設定 is opened again on that pane', await there('#settings-icon-folders') && (await said()).includes('：awz（'), await said());
    await setValue('#settings-icon-folders', 'aws');
    await click('#settings-ai-save'); await sleep(600);
    check('AI: with all of them there nothing is said of them', !(await said()).includes('素材に無い') && !(await js(`document.getElementById('settings-icon-missing').getBoundingClientRect().height`)) && (await said()).includes('保存しました'), await said());
    // What is written and not saved is asked about before it goes: another pane, ×, Esc, the app's window closing.
    const hidden = () => js(`document.getElementById('settings').hidden`);
    const asks = async (answer, run) => { stub.msgResponse = answer; stub.asked = 0; stub.lastBox = null; await run(); await sleep(500); stub.msgResponse = 1; return stub.asked; };
    const written = () => js(`document.getElementById('settings-instructions')?.value ?? null`);
    const SAVE = 0, DROP = 1, STAY = 2;
    check('AI: nothing changed, nothing asked', await asks(STAY, () => tab('fonts')) === 0 && await there('#settings-pane [data-font]'));
    await tab('ai');
    await setValue('#settings-instructions', '書きかけ');
    const asked1 = await asks(STAY, () => tab('fonts'));
    check('AI: another pane asks first; キャンセル leaves what is written', asked1 === 1 && stub.lastBox.buttons.join() === '保存する,保存しない,キャンセル' && stub.lastBox.message.includes('「AI の描き方」') && await written() === '書きかけ', JSON.stringify([asked1, stub.lastBox?.message, await written()]));
    const asked2 = await asks(STAY, () => click('#settings-close')), asked3 = await asks(STAY, () => key('Escape'));
    check('AI: × and Esc ask too', asked2 === 1 && asked3 === 1 && !(await hidden()) && await written() === '書きかけ', JSON.stringify([asked2, asked3]));
    const asked4 = await asks(STAY, () => win.close());
    check('AI: the app\'s window closing asks, and キャンセル keeps it open', asked4 === 1 && !win.isDestroyed() && await written() === '書きかけ', String(asked4));
    const asked6 = await asks(SAVE, () => tab('fonts'));
    check('AI: 保存する writes it, and goes on to the other pane', settingsNow().mcp.instructions === '書きかけ' && await there('#settings-pane [data-font]') && (await said()).includes('保存しました'), JSON.stringify([asked6, settingsNow().mcp]));
    await tab('ai');
    await setValue('#settings-instructions', '捨てる');
    await asks(DROP, () => click('#settings-close'));
    check('AI: 保存しない closes 設定 and writes nothing', await hidden() && settingsNow().mcp.instructions === '書きかけ');
    await openSettings();
    await tab('ai');
    check('AI: given up, it is not there again', await written() === '書きかけ');
    await tab('themes');
    await act('my-theme', 'edit');
    await setValue('#settings-theme-name', '名前を変えた');
    const asked7 = await asks(STAY, () => tab('ai')), asked8 = await asks(STAY, () => key('Escape'));
    check('テーマ: the form asks as well, and stays as it is', asked7 === 1 && asked8 === 1 && stub.lastBox.message.includes('テーマ「名前を変えた」') && await js(`document.getElementById('settings-theme-name').value`) === '名前を変えた', JSON.stringify([asked7, asked8]));
    await setValue('#settings-theme-name', ' ');
    await asks(SAVE, () => tab('ai'));
    check('テーマ: one that cannot be saved (no name) stays in its form', await there('#settings-theme-name') && (await said()).includes('名前を入れて'), await said());
    await setValue('#settings-theme-name', '名前を変えた');
    await asks(SAVE, () => click('#settings-close'));
    check('テーマ: 保存する writes it and closes', await hidden() && settingsNow().themes.find((t) => t.id === 'my-theme').name === '名前を変えた');
    // The folder's settings go over the user's: a change that does not take effect in this drawing is said to be so.
    fs.writeFileSync(path.join(repo, 'konai-draw.settings.json'), JSON.stringify({ defaults: { theme: 'spec', template: 'er-overview' }, fonts: { order: ['yomogi'] }, mcp: { renderMaxSide: 900, iconFolders: ['icons'], instructions: 'x' } }));
    stub.nextOpen = { canceled: false, filePaths: [drawing] };
    await menuCmd('open');
    stub.nextOpen = null;
    await openSettings();
    await tab('defaults');
    await setValue('#settings-default-theme', 'pop', 'change'); await sleep(600);
    check('フォルダの設定: the default theme chosen is said not to be the one in force here', (await said()).includes('「ポップ」にしました') && (await said()).includes('この図ではフォルダの設定が効いています：テーマ「仕様書向け」') && settingsNow().defaults.theme === 'pop', await said());
    check('フォルダの設定: 基本 says which are in force', (await text('#settings-pane .st-over')).includes('テーマ「仕様書向け」') && (await text('#settings-pane .st-over')).includes('テンプレート「'), await text('#settings-pane .st-over'));
    await tab('handon'); await tab('ai');
    await setValue('#settings-default-direction', 'RL', 'change');
    fs.writeFileSync(path.join(repo, 'konai-draw.settings.json'), JSON.stringify({ defaults: { theme: 'spec', template: 'er-overview' } }));
    await click('#settings-ai-save'); await sleep(500);
    check('フォルダの設定: of an item the folder does not say, nothing is said', !(await said()).includes('フォルダの設定') && settingsNow().defaults.direction === 'RL', await said());
    fs.writeFileSync(path.join(repo, 'konai-draw.settings.json'), JSON.stringify({ defaults: { theme: 'spec', template: 'er-overview' }, fonts: { order: ['yomogi'] }, mcp: { renderMaxSide: 900, iconFolders: ['icons'], instructions: 'x' } }));
    await click('#settings-close'); await sleep(300);
    await openSettings();
    await tab('ai');
    const overs = await js(`[...document.querySelectorAll('#settings-pane [data-over]')].map((p) => p.dataset.over + '=' + p.textContent)`);
    check('フォルダの設定: AI の描き方 says it at each item the folder goes over', overs.length === 3 && overs[0].includes('大きさ「900」') && overs[1].includes('icons') && overs[2].startsWith('instructions='), JSON.stringify(overs));
    await setValue('#settings-render-side', '2400', 'change');
    await click('#settings-ai-save'); await sleep(600);
    check('フォルダの設定: saving the AI\'s items says it too', (await said()).includes('効いています：確かめる絵の大きさ「900」、使わせる素材のフォルダ「icons」') && settingsNow().mcp.renderMaxSide === 2400, await said());
    await shot('7-folder-ai.png');
    // The smallest window there is (640 × 480), and the usual one: nothing of a pane is cut off at the right, the last of it can be scrolled to.
    for (const [w, h] of [[640, 440], [1280, 772]]) {
      win.setContentSize(w, h); await sleep(500);
      const cut = [];
      for (const id of ['defaults', 'themes', 'edit', 'templates', 'libraries', 'fonts', 'connect', 'ai', 'handon']) {
        if (id === 'edit') { await tab('themes'); await act('my-theme', 'edit'); } else await tab(id);
        const r = await js(`(() => { const p = document.getElementById('settings-pane'), b = p.getBoundingClientRect(), s = document.getElementById('settings').getBoundingClientRect(); p.scrollTop = p.scrollHeight; const last = p.lastElementChild.getBoundingClientRect(); const over = [...p.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > b.right + 1).map((e) => e.dataset.field || e.id || e.className || e.tagName); const ok = p.scrollWidth <= p.clientWidth && !over.length && s.left >= 0 && s.right <= innerWidth && s.bottom <= innerHeight && last.bottom <= b.bottom + 1 && b.height > 120; p.scrollTop = 0; return { ok, over: over.slice(0, 4), wide: [p.scrollWidth, p.clientWidth], high: Math.round(b.height) }; })()`);
        if (!r.ok) cut.push(`${id} ${JSON.stringify(r)}`);
        await shot(`8-${w}-${id}.png`);
      }
      check(`設定 in a window ${w} wide: no pane is cut off`, cut.length === 0, cut.join(' / '));
    }
    win.setContentSize(1280, 772); await sleep(500);
    // AI とつなぐ: what is copied, for each AI; the try starts this konai-draw as an AI does.
    await tab('connect');
    const WIN = process.platform === 'win32', shown = () => text('#settings-connect-text'), choose = async (id) => { await click(`#settings-pane [data-choice="${id}"]`); await sleep(150); };
    const copied = async (id) => { clipboard.clear(); await click(`#${id}`); await sleep(300); return clipboard.readText(); };
    const claude = await shown();
    check('AI とつなぐ: Claude Code — the line has this konai-draw\'s place, and is what コピー copies', claude.startsWith(`claude mcp add -s user konai-draw ${WIN ? "'--'" : '--'} `) && claude.includes(process.execPath) && claude.endsWith(' --mcp') && await copied('settings-connect-copy') === claude && (await said()).includes('コピーしました'), claude);
    check('AI とつなぐ: the line that takes it off is copied', await copied('settings-connect-remove') === 'claude mcp remove -s user konai-draw');
    await shot('9-connect-claude-code.png');
    check('AI とつなぐ: on Windows the shell is chosen, elsewhere there is none to choose', await there('#settings-pane [data-choice="cmd"]') === WIN && (await text('#settings-pane')).includes(WIN ? 'PowerShell に貼り付けて' : 'ターミナルに貼り付けて'));
    if (WIN) { await choose('cmd'); check('AI とつなぐ: the command prompt has a line of its own', (await shown()).includes(' -- ') && (await text('#settings-pane')).includes('コマンド プロンプトに貼り付けて'), await shown()); await choose('powershell'); }
    await choose('codex');
    check('AI とつなぐ: Codex', (await shown()).startsWith('codex mcp add konai-draw ') && await copied('settings-connect-remove') === 'codex mcp remove konai-draw', await shown());
    const tryIt = async () => { await click('#settings-connect-try'); for (let i = 0; i < 700 && !(await there('#settings-connect-tried.st-good, #settings-connect-tried.st-bad')); i++) await sleep(100); return text('#settings-connect-tried'); };
    const worked = await tryIt();
    check('AI とつなぐ: 試す starts konai-draw and has its tools', worked === '✓ 動きました。' && (await text('#settings-pane')).includes('ここでは分かりません'), worked);
    await shot('9-connect-tried.png');
    await choose('claude-desktop');
    check('AI とつなぐ: Claude Desktop — no text and no try before a folder is chosen', !(await there('#settings-connect-text')) && await js(`document.getElementById('settings-connect-try').disabled`) && await text('#settings-connect-tried') === '');
    await shot('9-connect-claude-desktop-before.png');
    const drawings = path.join(fs.realpathSync(path.dirname(profile)), `図 置き場 ${process.pid}`);
    fs.mkdirSync(drawings);
    stub.nextOpen = { canceled: false, filePaths: [drawings] };
    await click('#settings-connect-folder'); await sleep(400);
    stub.nextOpen = null;
    const entry = JSON.parse(`{${await shown()}}`)['konai-draw'], whole = JSON.parse(await copied('settings-connect-whole'));
    check('AI とつなぐ: Claude Desktop — the folder chosen is the --workdir of the entry, and of the whole file', entry.command === process.execPath && entry.args.slice(-3).join('|') === `--mcp|--workdir|${drawings}` && JSON.stringify(whole.mcpServers['konai-draw']) === JSON.stringify(entry), JSON.stringify(entry));
    const triedThere = await tryIt();
    check('AI とつなぐ: Claude Desktop — it works with that folder', triedThere === '✓ 動きました。', triedThere);
    await shot('9-connect-claude-desktop.png');
    fs.rmdirSync(drawings);
    await click('#settings-connect-try'); await sleep(700);
    check('AI とつなぐ: a folder that is gone is said in plain words', (await text('#settings-connect-tried')).startsWith('選んだフォルダが見つかりません'), await text('#settings-connect-tried'));
    await shot('9-connect-failed.png');
    await tab('ai');
    // Given up as the window closes, with the drawing's own question cancelled after it: the window stays, and so does what is written.
    await js(`(() => { window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, width: 50, height: 50 } }]); })()`);
    await setValue('#settings-instructions', '閉じる途中');
    const { dialog } = require('electron');
    const usualBox = dialog.showMessageBox, boxes = [];
    dialog.showMessageBox = async (...args) => { boxes.push(args.at(-1).message); return { response: boxes.length % 2 ? DROP : STAY }; };
    win.close(); await sleep(900);
    win.close(); await sleep(900);
    dialog.showMessageBox = usualBox;
    check('the window closing asks about 設定, then about the drawing; the one cancelled, the other is asked about again the next time', boxes.length === 4 && boxes[0].includes('「AI の描き方」') && boxes[1].includes('in-repo') && boxes[2] === boxes[0] && await written() === '閉じる途中', JSON.stringify(boxes));
    await click('#settings-close'); await sleep(300);
    await menuCmd('new');
    // Left as it was found: no themes, no defaults, no libraries of these steps.
    for (const l of await libCall('k.libraryLibraries()')) await libCall(`k.libraryRemove(${JSON.stringify(l.id)})`);
    fs.writeFileSync(settingsFile, JSON.stringify({}));
    await menuCmd('new');
    await js(`(() => { const s = window.__konaiDebug.state; s.theme = null; s.background = '#ffffff'; })()`);
  }

  // ---- corners, pencil fills, the paper: the corner's radius ----
  if (part(4)) {
    stub.msgResponse = 1;
    await menuCmd('new');
    await key('Escape');
    const shotDir = process.env.KONAI_CORNER_SHOTS;
    const shot = async (name) => { if (shotDir) { await sleep(350); fs.writeFileSync(path.join(shotDir, name), (await wc.capturePage()).toPNG()); } };
    const S = (expr) => js(`(() => { const s = window.__konaiDebug.state; return ${expr}; })()`);
    const apply = (ops) => js(`(() => { const r = window.__konaiDebug.applyOps(${JSON.stringify(ops)}); window.dispatchEvent(new Event('resize')); return JSON.parse(JSON.stringify(r)); })()`);
    const by = async (k) => (await els()).find((e) => e.key === k);
    const sel = (...keys) => js(`(() => { const d = window.__konaiDebug; d.select(d.state.elements.filter((e) => ${JSON.stringify(keys)}.includes(e.key)).map((e) => e.id)); })()`);
    const slide = async (id, value, done = true) => { await js(`(() => { const r = document.getElementById(${JSON.stringify(id)}); r.value = ${JSON.stringify(String(value))}; r.dispatchEvent(new Event('input', { bubbles: true })); ${done ? "r.dispatchEvent(new Event('change', { bubbles: true }));" : ''} })()`); await sleep(200); };
    const text = (id) => js(`document.getElementById(${JSON.stringify(id)}).textContent`);
    const shown = (section) => js(`!document.querySelector('#style-panel section[data-section="${section}"]').hidden && !document.getElementById('style-panel').hidden`);
    const press = async (prop, value) => { await click(`#style-panel [data-prop="${prop}"] [data-value="${value}"]`); await sleep(200); };
    await js(`(() => { const s = window.__konaiDebug.state; Object.assign(s.currentStyle, { strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, rounded: true, opacity: 100 }); delete s.currentStyle.cornerRadius; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);

    const rect = (k, x, label, style) => ({ op: 'create', element: { type: 'rectangle', key: k, x, y: 170, width: 220, height: 150, labels: { center: label }, style: { backgroundColor: 'skyBlue.1', ...style } } });
    const made = await apply([
      rect('r0', 60, '丸さ 0', { cornerRadius: 0 }), rect('r16', 320, '丸さ 16', { cornerRadius: 16 }), rect('r64', 580, '丸さ 64', { cornerRadius: 64 }), rect('auto', 840, '自動（今までの丸さ）', {}),
      { op: 'create', element: { type: 'note', key: 'memo', x: 60, y: 380, text: '付箋：丸さ 20', style: { cornerRadius: 20 } } },
      { op: 'create', element: { type: 'table', key: 'tbl', x: 320, y: 400, rows: [['表', '丸さ 20'], ['a', 'b']], style: { cornerRadius: 20 } } },
      { op: 'create', element: { type: 'ellipse', key: 'oval', x: 700, y: 400, width: 160, height: 100, labels: { center: '楕円' } } },
      { op: 'create', element: { type: 'text', key: 'title', x: 60, y: 100, text: '角の丸さ：0・16・64、書かなければ自動', fontSize: 28 } },
    ]);
    const corner = async (k) => { const e = await by(k); return [e.rounded, e.cornerRadius ?? null]; };
    check('corner radius: written in a style it is kept on rectangles, notes and tables; 0 is a sharp corner; none written is round as before', made.ok && JSON.stringify([await corner('r0'), await corner('r16'), await corner('r64'), await corner('auto'), await corner('memo'), await corner('tbl')]) === '[[false,null],[true,16],[true,64],[true,null],[true,20],[true,20]]'
      && !('cornerRadius' in await by('oval')), JSON.stringify(made).slice(0, 300));
    await shot('1-corner-radius-0-16-64.png');
    const file = await sceneFile();
    check('corner radius: saved with the drawing', file.elements.find((e) => e.key === 'r64').cornerRadius === 64 && !('cornerRadius' in file.elements.find((e) => e.key === 'auto')));
    // The style panel: とがり / まる and the slider.
    await sel('auto'); await sleep(200);
    check('the 角 row has a slider; with no radius written it says 自動 and stands at the roundness drawn', await shown('rounded') && await text('corner-radius-value') === '自動' && await js(`document.getElementById('corner-radius').value`) === '32');
    await slide('corner-radius', 10, false); await slide('corner-radius', 24);
    check('the slider sets the radius, as one undo step', JSON.stringify(await corner('auto')) === '[true,24]' && await text('corner-radius-value') === '24');
    await shot('1-corner-slider.png');
    await key('z', ['control']); await sleep(250);
    check('undo takes the whole slide back', JSON.stringify(await corner('auto')) === '[true,null]');
    await sel('auto'); await slide('corner-radius', 24);
    await press('rounded', 'false');
    check('とがり is a sharp corner: no radius is kept', JSON.stringify(await corner('auto')) === '[false,null]' && await text('corner-radius-value') === '0' && !('cornerRadius' in await by('auto')));
    await press('rounded', 'true');
    check('まる is round as the size gives it', JSON.stringify(await corner('auto')) === '[true,null]' && await text('corner-radius-value') === '自動');
    await slide('corner-radius', 0);
    check('the slider at 0 is a sharp corner', JSON.stringify(await corner('auto')) === '[false,null]');
    await press('rounded', 'true');
    await sel('r64'); await sleep(200);
    check('a radius of 64 shows at the slider\'s end', await js(`document.getElementById('corner-radius').value`) === '64' && await text('corner-radius-value') === '64');
    await sel('memo', 'tbl'); await slide('corner-radius', 6);
    check('notes and tables take the radius from the slider too', JSON.stringify([await corner('memo'), await corner('tbl')]) === '[[true,6],[true,6]]');
    await sel('oval'); await sleep(200);
    check('a shape without corners to round has no 角 row', !(await shown('rounded')));
    await sel('oval', 'r16'); await slide('corner-radius', 30);
    check('in a mixed selection only what has corners takes the radius', JSON.stringify(await corner('r16')) === '[true,30]' && !('cornerRadius' in await by('oval')));
    // The next rectangle: drawn with the radius the slider was left at.
    await js(`window.__konaiDebug.select([])`); await key('2'); await sleep(200);
    await slide('corner-radius', 40);
    check('with nothing selected the slider sets the next rectangle\'s radius', await S('s.currentStyle.cornerRadius') === 40 && await S('s.currentStyle.rounded') === true);
    const before = (await els()).length;
    await drag([[900, 420], [1000, 480], [1100, 560]]);
    const drawn = (await els()).at(-1);
    check('a rectangle drawn then has that radius', (await els()).length === before + 1 && drawn.type === 'rectangle' && drawn.cornerRadius === 40 && drawn.rounded === true, JSON.stringify(drawn).slice(0, 200));
    await key('Escape'); await js(`window.__konaiDebug.select([])`); await key('2'); await sleep(150);
    await press('rounded', 'true');
    check('まる for the next rectangle takes the radius away again', await S(`!('cornerRadius' in s.currentStyle) && s.currentStyle.rounded === true`));
    await key('1'); await key('Escape');
    // A line tied to a place on a much rounded side stays on the straight part of the side.
    const tied = await apply([{ op: 'create', element: { type: 'rectangle', key: 'p', x: 60, y: 620, width: 200, height: 100, style: { cornerRadius: 40 } } }, { op: 'create', element: { type: 'rectangle', key: 'q', x: 500, y: 620, width: 100, height: 60 } }, { op: 'connect', key: 'pq', from: 'p', to: 'q', fromSide: 'top', fromAt: 0, kind: 'line' }]);
    const line = await by('pq');
    check('a line tied near a corner of a much rounded side leaves from the straight part', tied.ok && Math.abs(line.x + line.points[0][0] - 100) <= 1, JSON.stringify([line.x, line.points[0]]));
    await menuCmd('new');
  }

  // ---- corners, pencil fills, the paper: pencil fills, a fill's density, an area coloured in, the 色鉛筆 theme ----
  if (part(4)) {
    stub.msgResponse = 1;
    await menuCmd('new');
    await key('Escape');
    const shotDir = process.env.KONAI_CORNER_SHOTS;
    const shot = async (name) => { if (shotDir) { await sleep(450); fs.writeFileSync(path.join(shotDir, name), (await wc.capturePage()).toPNG()); } };
    const S = (expr) => js(`(() => { const s = window.__konaiDebug.state; return ${expr}; })()`);
    const apply = (ops) => js(`(() => { const r = window.__konaiDebug.applyOps(${JSON.stringify(ops)}); window.dispatchEvent(new Event('resize')); return JSON.parse(JSON.stringify(r)); })()`);
    const by = async (k) => (await els()).find((e) => e.key === k);
    const sel = (...keys) => js(`(() => { const d = window.__konaiDebug; d.select(d.state.elements.filter((e) => ${JSON.stringify(keys)}.includes(e.key)).map((e) => e.id)); })()`);
    const slide = async (id, value, done = true) => { await js(`(() => { const r = document.getElementById(${JSON.stringify(id)}); r.value = ${JSON.stringify(String(value))}; r.dispatchEvent(new Event('input', { bubbles: true })); ${done ? "r.dispatchEvent(new Event('change', { bubbles: true }));" : ''} })()`); await sleep(200); };
    const text = (id) => js(`document.getElementById(${JSON.stringify(id)}).textContent`);
    const press = async (prop, value) => { await click(`#style-panel [data-prop="${prop}"] [data-value="${value}"]`); await sleep(200); };
    const reset = () => js(`(() => { const s = window.__konaiDebug.state; Object.assign(s.currentStyle, { strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, rounded: true, opacity: 100 }); for (const k of ['cornerRadius', 'fillDensity', 'fillAngle']) delete s.currentStyle[k]; s.currentFont = 'konai-font'; s.theme = null; s.background = '#ffffff'; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
    await reset();
    // Paint the picture before it is looked at.
    const pixel = async (x, y) => { const img = await picture(); const w = img.getSize().width, b = img.toBitmap(); const i = (Math.round(y) * w + Math.round(x)) * 4; return [b[i + 2], b[i + 1], b[i]]; };
    const inked = async (x0, y0, x1, y1) => { const img = await picture(); const w = img.getSize().width, b = img.toBitmap(); let n = 0, all = 0; for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { const i = (y * w + x) * 4; all++; if (b[i] < 250 || b[i + 1] < 250 || b[i + 2] < 250) n++; } return n / all; };

    // The four ways to fill, and the five densities.
    const FILLS = [['hachure', '斜線'], ['cross-hatch', '網掛け'], ['pencil', '色鉛筆']];
    const ops = [{ op: 'create', element: { type: 'text', key: 'title', x: 150, y: 86, text: '塗り方 4 つ（斜線・網掛け・色鉛筆・ベタ）と、塗りの濃さ 1〜5', fontSize: 24 } }];
    FILLS.forEach(([fill, name], row) => {
      for (let d = 1; d <= 5; d++) ops.push({ op: 'create', element: { type: 'rectangle', key: `${fill}-${d}`, x: 150 + (d - 1) * 190, y: 150 + row * 130, width: 170, height: 100, labels: { bottom: `${name} ${d}` }, labelSize: 14, style: { backgroundColor: '#78c5ed', fillStyle: fill, fillDensity: d } } });
    });
    ops.push({ op: 'create', element: { type: 'rectangle', key: 'solid', x: 150, y: 540, width: 170, height: 100, labels: { bottom: 'ベタ' }, labelSize: 14, style: { backgroundColor: '#78c5ed', fillStyle: 'solid' } } });
    ops.push({ op: 'create', element: { type: 'ellipse', key: 'oval', x: 340, y: 540, width: 170, height: 100, style: { backgroundColor: '#77da8a', fillStyle: 'pencil' } } });
    ops.push({ op: 'create', element: { type: 'cloud', key: 'cloud', x: 530, y: 540, width: 170, height: 100, style: { backgroundColor: '#fdc163', fillStyle: 'pencil', fillDensity: 4 } } });
    ops.push({ op: 'create', element: { type: 'table', key: 'tbl', x: 720, y: 540, rows: [['表', '色鉛筆'], ['a', 'b']], style: { backgroundColor: '#d1c3fc', fillStyle: 'pencil' } } });
    const made = await apply(ops);
    check('fills: pencil, and a density from 1 to 5, are kept on what is filled', made.ok && (await by('pencil-5')).fillStyle === 'pencil' && (await by('pencil-5')).fillDensity === 5 && (await by('hachure-1')).fillDensity === 1 && !('fillDensity' in await by('solid')) && !('fillDensity' in await by('title')), JSON.stringify(made).slice(0, 300));
    await shot('2-fill-styles-and-densities.png');
    // More of the paper is covered as the density goes up; a pencil fill covers more than a hatch.
    const cover = async (k) => { const e = await by(k); return inked(Math.round(e.x + 20), Math.round(e.y + 15), Math.round(e.x + e.width - 20), Math.round(e.y + e.height - 30)); };
    const hatch = [await cover('hachure-1'), await cover('hachure-3'), await cover('hachure-5')], pen = [await cover('pencil-1'), await cover('pencil-3'), await cover('pencil-5')];
    check('fills: a denser fill covers more of the paper; pencil covers more than a hatch of the same density', hatch[0] < hatch[1] && hatch[1] < hatch[2] && pen[0] < pen[1] && pen[1] <= pen[2] && pen[1] > hatch[1] && pen[1] > 0.6, JSON.stringify([hatch, pen]));
    const edge = await by('pencil-3');
    const outside = await inked(Math.round(edge.x + 30), Math.round(edge.y - 12), Math.round(edge.x + edge.width - 30), Math.round(edge.y - 6));
    check('fills: a pencil fill stays by its shape (nothing coloured well outside the outline)', outside < 0.02, String(outside));
    check('fills: the file keeps the fill, its density', (await sceneFile()).elements.find((e) => e.key === 'pencil-4').fillDensity === 4 && (await sceneFile()).elements.find((e) => e.key === 'pencil-4').fillStyle === 'pencil');
    // The style panel.
    await sel('hachure-2'); await sleep(200);
    check('the 塗り方 row has 色鉛筆 and, for a fill made of lines, the 塗りの濃さ slider', await js(`!!document.querySelector('#style-panel [data-prop="fillStyle"] [data-value="pencil"]') && !document.getElementById('fill-lines').hidden`) && await js(`document.getElementById('fill-density').value`) === '2');
    await press('fillStyle', 'pencil');
    check('色鉛筆 makes the fill a pencil fill; its density stays', (await by('hachure-2')).fillStyle === 'pencil' && (await by('hachure-2')).fillDensity === 2 && await js(`document.querySelector('#style-panel [data-prop="fillStyle"] [data-value="pencil"]').getAttribute('aria-pressed')`) === 'true');
    await slide('fill-density', 3, false); await slide('fill-density', 5);
    check('the slider sets the density, as one undo step', (await by('hachure-2')).fillDensity === 5 && await text('fill-density-value') === 'こい');
    await shot('2-fill-panel.png');
    await key('z', ['control']); await sleep(250);
    check('undo takes the slide back', (await by('hachure-2')).fillDensity === 2);
    await sel('solid'); await sleep(200);
    check('a solid fill has no density to set', await js(`document.getElementById('fill-lines').hidden`));
    await sel('solid', 'oval'); await slide('fill-density', 1);
    check('in a selection the density goes to everything filled', (await by('oval')).fillDensity === 1 && (await by('solid')).fillDensity === 1);
    await js(`window.__konaiDebug.select([])`); await reset();

    // An area coloured in to mark things: behind them, no warning; the palette's 色鉛筆 way.
    await menuCmd('new');
    const flow = await apply([
      { op: 'diagram', layout: 'LR', x: 160, y: 240, nodes: [{ key: 'in', label: '受付' }, { key: 'check', label: '審査', shape: 'diamond' }, { key: 'pay', label: '支払い' }, { key: 'ship', label: '発送' }], edges: [{ from: 'in', to: 'check' }, { from: 'check', to: 'pay' }, { from: 'pay', to: 'ship' }] },
      { op: 'create', element: { type: 'rectangle', key: 'mark', contains: ['check', 'pay'], labels: { topLeft: 'ここを見直す' }, style: { preset: 'pencil', color: 'yellow' } } },
      { op: 'create', element: { type: 'text', key: 'title', x: 160, y: 120, text: 'ハイライト：線なしの色鉛筆塗りで、範囲を目立たせる', fontSize: 24 } },
    ]);
    const mark = await by('mark');
    const order = (await els()).map((e) => e.key);
    check('an area coloured in with the preset pencil: no line, a pencil fill, behind what it marks, and no warning', flow.ok && flow.warnings.length === 0 && mark.strokeColor === 'transparent' && mark.fillStyle === 'pencil' && mark.backgroundColor === '#fde8a6' && order.indexOf('mark') < order.indexOf('check'), JSON.stringify([flow.warnings, order]));
    const moved = await apply([{ op: 'create', element: { type: 'rectangle', key: 'mark2', x: mark.x + mark.width - 80, y: mark.y + 40, width: 260, height: 90, style: { preset: 'pencil', color: 'green' } } }]);
    check('one laid half over a box in front of it is said, with how to send it behind', moved.ok && moved.warnings.some((w) => w.startsWith('overlap:') && w.includes('"to":"back"')), JSON.stringify(moved.warnings));
    const sent = await apply([{ op: 'reorder', ids: ['mark2'], to: 'back' }]);
    check('sent behind, it is no overlap', sent.ok && sent.warnings.length === 0, JSON.stringify(sent.warnings));
    await apply([{ op: 'delete', ids: ['mark2'] }]);
    await shot('3-highlight.png');
    if (!(await S('s.paletteOpen'))) { await click('#palette-button'); await sleep(300); }
    await click('#palette-modes [data-mode="pencil"]'); await sleep(200);
    await sel('in'); await sleep(200);
    await click('#palette-grid [data-hue="green"][data-level="3"]'); await sleep(300);
    const coloured = await by('in');
    check('the palette\'s 色鉛筆 way: a click colours the selected shape in pencil, with no line', coloured.strokeColor === 'transparent' && coloured.backgroundColor === '#77da8a' && coloured.fillStyle === 'pencil' && coloured.fillDensity === 3, JSON.stringify(coloured).slice(0, 260));
    await shot('3-highlight-palette.png');
    await click('#palette-modes [data-mode="single"]'); await click('#palette-button'); await sleep(200);
    await js(`window.__konaiDebug.select([])`);

    // The 色鉛筆 theme: the drawing of the theme samples, on cream paper.
    await menuCmd('new'); await reset();
    const DIAGRAM = { op: 'diagram', layout: 'LR', x: 140, y: 190, theme: '色鉛筆',
      nodes: [{ key: 'user', label: '利用者', shape: 'person' }, { key: 'web', label: 'Web サーバー' }, { key: 'api', label: 'API サーバー' }, { key: 'db', label: 'データベース', shape: 'cylinder' }, { key: 'pay', label: '決済サービス', shape: 'cloud', style: 'accent' }],
      edges: [{ from: 'user', to: 'web', label: 'HTTPS' }, { from: 'web', to: 'api' }, { from: 'api', to: 'db' }, { from: 'api', to: 'pay', style: 'dashed' }],
      groups: [{ key: 'app', label: 'アプリ', members: ['web', 'api'] }] };
    const themed = await apply([DIAGRAM, { op: 'create', element: { type: 'text', key: 'title', x: 140, y: 110, text: 'テーマ：色鉛筆（pencil）', fontSize: 28 } }, { op: 'create', element: { type: 'note', key: 'memo', x: 140, y: 470, text: '付箋もテーマの色' } }]);
    const web = await by('web'), app = await by('app'), pay = await by('pay');
    check('the 色鉛筆 theme: cream paper, boxes in pencil with round corners, a frame of a line only, the stressed one in another pencil colour', themed.ok && themed.theme === 'pencil' && await S('s.background') === '#fbf6e9'
      && web.fillStyle === 'pencil' && web.cornerRadius === 16 && app.backgroundColor === 'transparent' && app.cornerRadius === 24 && pay.fillStyle === 'pencil' && pay.backgroundColor === '#fe939e' && themed.warnings.length === 0, JSON.stringify([themed.ok, themed.warnings, web.fillStyle]).slice(0, 300));
    // The page draws in a frame after the operation, and the picture is of what the window shows: looked at until
    // the paper is there (taken at once it was, now and then, the white of before — on the CI's Linux).
    let paper = await pixel(700, 620), looks = 1;
    for (const end = Date.now() + 5000; JSON.stringify(paper) !== '[251,246,233]' && Date.now() < end; looks++) paper = await pixel(700, 620);
    check('the paper is drawn cream', JSON.stringify(paper) === '[251,246,233]', `${JSON.stringify(paper)} at look ${looks}`);
    await shot('5-theme-pencil.png');
    // Written out as a PNG: the same picture (paper, pencil, corners).
    const out = path.join(profile, 'pencil-export.png');
    stub.nextSave = { canceled: false, filePath: out };
    await menuCmd('exportPng');
    stub.nextSave = null;
    const png = fs.existsSync(out) ? nativeImage.createFromPath(out) : null;
    const size = png ? png.getSize() : { width: 0, height: 0 };
    const bmp = png ? png.toBitmap() : null;
    const at = (x, y) => { const i = (y * size.width + x) * 4; return [bmp[i + 2], bmp[i + 1], bmp[i]]; };
    let cream = 0, blue = 0;
    if (bmp) for (let y = 0; y < size.height; y += 3) for (let x = 0; x < size.width; x += 3) { const [r, g, b] = at(x, y); if (r === 251 && g === 246 && b === 233) cream++; else if (b > 200 && r < 190 && g > 150) blue++; }
    check('the PNG written out has the cream paper and the pencil fills', !!png && size.width > 400 && cream > 2000 && blue > 500, JSON.stringify([size, cream, blue]));
    if (shotDir && png) fs.copyFileSync(out, path.join(shotDir, '6-exported.png'));
    await reset();
    await menuCmd('new');
  }

  // ---- corners, pencil fills, the paper: the paper's colour, a fill's direction ----
  if (part(4)) {
    stub.msgResponse = 1;
    await menuCmd('new');
    await key('Escape');
    const shotDir = process.env.KONAI_CORNER_SHOTS;
    const shot = async (name) => { if (shotDir) { await sleep(450); fs.writeFileSync(path.join(shotDir, name), (await wc.capturePage()).toPNG()); } };
    const S = (expr) => js(`(() => { const s = window.__konaiDebug.state; return ${expr}; })()`);
    const apply = (ops) => js(`(() => { const r = window.__konaiDebug.applyOps(${JSON.stringify(ops)}); window.dispatchEvent(new Event('resize')); return JSON.parse(JSON.stringify(r)); })()`);
    const by = async (k) => (await els()).find((e) => e.key === k);
    const sel = (...keys) => js(`(() => { const d = window.__konaiDebug; d.select(d.state.elements.filter((e) => ${JSON.stringify(keys)}.includes(e.key)).map((e) => e.id)); })()`);
    const pixel = async (x, y) => { const img = await picture(); const w = img.getSize().width, b = img.toBitmap(); const i = (Math.round(y) * w + Math.round(x)) * 4; return [b[i + 2], b[i + 1], b[i]]; };
    await js(`(() => { const s = window.__konaiDebug.state; Object.assign(s.currentStyle, { strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, rounded: true, opacity: 100 }); for (const k of ['cornerRadius', 'fillDensity', 'fillAngle']) delete s.currentStyle[k]; s.theme = null; s.background = '#ffffff'; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);

    // A fill's direction.
    const ANGLES = [[45, '／ 45°'], [-45, '＼ −45°'], [0, '― 0°'], [90, '｜ 90°']];
    const made = await apply([
      { op: 'create', element: { type: 'text', key: 'title', x: 150, y: 110, text: '線の向き（斜線・色鉛筆）と、紙の色', fontSize: 24 } },
      ...ANGLES.map(([a, name], i) => ({ op: 'create', element: { type: 'rectangle', key: `h${a}`, x: 150 + i * 200, y: 180, width: 170, height: 100, labels: { bottom: `斜線 ${name}` }, labelSize: 14, style: { backgroundColor: '#77da8a', fillStyle: 'hachure', fillDensity: 3, fillAngle: a } } })),
      ...ANGLES.map(([a, name], i) => ({ op: 'create', element: { type: 'rectangle', key: `p${a}`, x: 150 + i * 200, y: 310, width: 170, height: 100, labels: { bottom: `色鉛筆 ${name}` }, labelSize: 14, style: { backgroundColor: '#78c5ed', fillStyle: 'pencil', fillAngle: a } } })),
      { op: 'create', element: { type: 'rectangle', key: 'plain', x: 150, y: 440, width: 170, height: 100, labels: { bottom: '向きなし（今まで）' }, labelSize: 14, style: { backgroundColor: '#fdc163', fillStyle: 'hachure' } } },
    ]);
    check('fill direction: an angle written is kept; none written is left out', made.ok && (await by('h45')).fillAngle === 45 && (await by('p90')).fillAngle === 90 && !('fillAngle' in await by('plain')), JSON.stringify(made).slice(0, 200));
    await shot('2-fill-directions.png');
    await sel('plain'); await sleep(200);
    const pressed = () => js(`[...document.querySelectorAll('#fill-angle button[aria-pressed="true"]')].map((b) => b.dataset.angle).join()`);
    check('the 線の向き row: four buttons; with none written the usual slant is marked', await js(`!document.getElementById('fill-lines').hidden && document.querySelectorAll('#fill-angle button').length === 4`) && await pressed() === '45');
    await click('#fill-angle [data-angle="90"]'); await sleep(250);
    check('a button sets the direction', (await by('plain')).fillAngle === 90 && await pressed() === '90');
    await key('z', ['control']); await sleep(250);
    check('and undo takes it back', !('fillAngle' in await by('plain')));
    await sel('h0'); await sleep(200);
    check('the row shows the selected fill\'s direction', await pressed() === '0');
    await js(`window.__konaiDebug.select([])`);
    check('the file keeps the direction', (await sceneFile()).elements.find((e) => e.key === 'h45').fillAngle === 45);

    // The paper's colour: the … menu's 紙の色…, four colours and any other; the operation.
    await click('#more-button'); await sleep(250);
    await click('#more-menu [data-item="paper"]'); await sleep(300);
    check('紙の色… opens the window with the four colours, white marked', await js(`!document.getElementById('paper').hidden`) && await js(`[...document.querySelectorAll('#paper-colors button')].map((b) => b.textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')).join()`) === '白*,クリーム,うすい灰,うすい青');
    const PAPERS = [['#ffffff', 'white'], ['#fbf6e9', 'cream'], ['#f3f4f6', 'gray'], ['#eef6fb', 'blue']];
    const seen = [];
    const hexOf = (p) => '#' + p.map((v) => v.toString(16).padStart(2, '0')).join('');
    for (const [color, name] of PAPERS) {
      await click(`#paper-colors [data-color="${color}"]`);
      // The page draws in a frame after the click, and the picture is of what the window shows: looked at until
      // the paper is there (taken after a fixed wait, it was now and then the colour of before). What was seen
      // last is kept: a paper that never comes fails the check below with its colour.
      let p = await pixel(1100, 560);
      for (const end = Date.now() + 5000; hexOf(p) !== color && Date.now() < end;) p = await pixel(1100, 560);
      seen.push([await S('s.background'), hexOf(p)]);
      await apply([{ op: 'update', id: 'title', set: { text: `線の向き（斜線・色鉛筆）と、紙の色：${name}` } }]);
      await shot(`4-paper-${name}.png`);
    }
    check('each colour becomes the drawing\'s paper and is drawn', JSON.stringify(seen) === JSON.stringify(PAPERS.map(([c]) => [c, c])), JSON.stringify(seen));
    check('the paper is saved with the drawing, and the drawing counts as changed', (await sceneFile()).appState.viewBackgroundColor === '#eef6fb' && await S('s.dirty') === true);
    await js(`(() => { const i = document.getElementById('paper-custom'); i.value = '#ffe4e1'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await sleep(250);
    check('any other colour from the colour input', await S('s.background') === '#ffe4e1' && await js(`document.querySelectorAll('#paper-colors button[aria-pressed="true"]').length`) === 0);
    await click('#paper-close'); await sleep(200);
    check('閉じる closes the window', await js(`document.getElementById('paper').hidden`));
    const op = await apply([{ op: 'paper', color: 'cream' }]);
    check('the paper operation sets the paper; an unknown colour is refused with the ones there are', op.ok && op.paper === '#fbf6e9' && await S('s.background') === '#fbf6e9' && (await apply([{ op: 'paper', color: 'sand' }])).error?.includes('white, cream, gray, blue'));
    await js(`(() => { const s = window.__konaiDebug.state; s.background = '#ffffff'; s.theme = null; })()`);
    await menuCmd('new');
  }

  // ---- diagram kinds: a sequence diagram and an ER diagram in one operation ----
  if (part(4)) {
    stub.msgResponse = 1;
    await menuCmd('new');
    await key('Escape');
    const shotDir = process.env.KONAI_KINDS_SHOTS;
    const shot = async (name) => { if (shotDir) { await sleep(450); fs.writeFileSync(path.join(shotDir, name), (await wc.capturePage()).toPNG()); } };
    const S = (expr) => js(`(() => { const s = window.__konaiDebug.state; return ${expr}; })()`);
    const apply = (ops) => js(`(() => { const r = window.__konaiDebug.applyOps(${JSON.stringify(ops)}); window.dispatchEvent(new Event('resize')); return JSON.parse(JSON.stringify(r)); })()`);
    const by = async (k) => (await els()).find((e) => e.key === k);
    await js(`(() => { const s = window.__konaiDebug.state; Object.assign(s.currentStyle, { strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, rounded: true, opacity: 100 }); for (const k of ['cornerRadius', 'fillDensity', 'fillAngle']) delete s.currentStyle[k]; s.currentFont = 'konai-font'; s.theme = null; s.background = '#ffffff'; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
    const tips = (e) => [[e.x + e.points[0][0], e.y + e.points[0][1]], [e.x + e.points.at(-1)[0], e.y + e.points.at(-1)[1]]];

    const SEQ = { op: 'sequence', x: 150, y: 120,
      actors: [{ key: 'user', label: '利用者', shape: 'person' }, { key: 'web', label: 'Web' }, { key: 'api', label: 'API' }, { key: 'db', label: 'DB', shape: 'cylinder' }],
      messages: [{ from: 'user', to: 'web', label: 'ログイン画面を開く' }, { from: 'web', to: 'api', label: '認証を依頼' }, { from: 'api', to: 'db', label: '利用者を検索' },
        { from: 'db', to: 'api', label: '利用者の情報', kind: 'reply' }, { from: 'api', to: 'api', label: 'トークンを作る' }, { from: 'api', to: 'web', label: 'トークン', kind: 'reply', key: 'token' }, { from: 'web', to: 'user', label: 'ホーム画面', kind: 'reply' }] };
    const kindsBefore = await S('s.kinds.length');
    const made = await apply([SEQ]);
    // (leftovers) What the drawing remembers of its kinds is part of the step: undone and done again with it.
    const kindsMade = await S('s.kinds.length');
    await key('z', ['control']); await sleep(200);
    const kindsUndone = await S('s.kinds.length'), goneToo = !(await by('user'));
    await key('z', ['control', 'shift']); await sleep(200);
    check('leftovers: undo takes a kind\'s memory back with its elements, redo brings both again', kindsMade === kindsBefore + 1 && kindsUndone === kindsBefore && goneToo && await S('s.kinds.length') === kindsMade && !!(await by('user')), JSON.stringify([kindsBefore, kindsMade, kindsUndone, goneToo]));
    const level = async (k) => { const [a, b] = tips(await by(k)); return Math.abs(a[1] - b[1]) < 1 ? a[1] : null; };
    const ys = [await level('m1'), await level('m2'), await level('m3'), await level('m4'), await level('token'), await level('m6')];
    check('sequence: one operation draws the actors in a row, a dashed lifeline under each and the messages level, in order from the top, with no warning', made.ok && made.warnings.length === 0 && ys.every((y, i) => y !== null && (i === 0 || y > ys[i - 1]))
      && (await by('user.life')).strokeStyle === 'dashed' && (await by('user.life')).startBinding.elementId === (await by('user')).id && (await by('m4')).strokeStyle === 'dashed' && (await by('m5')).points.length === 4, JSON.stringify([made.warnings, ys]));
    check('sequence: the drawing remembers the kind, and its file keeps it', JSON.stringify((await S('s.kinds')).map((k) => [k.key, k.kind])) === '[["sequence","sequence"]]' && (await sceneFile()).appState.kinds[0].spec.messages.length === 7);
    await shot('1-sequence.png');
    const ids = Object.fromEntries(await Promise.all(['user', 'db', 'token', 'm3', 'web.life'].map(async (k) => [k, (await by(k)).id])));
    const count = (await els()).length;
    const more = await apply([{ ...SEQ, actors: [...SEQ.actors.slice(0, 3), { key: 'cache', label: 'キャッシュ' }, SEQ.actors[3]],
      messages: [...SEQ.messages.slice(0, 2), { from: 'api', to: 'cache', label: 'セッションを確認', key: 'peek' }, { from: 'cache', to: 'api', label: 'なし', kind: 'reply', key: 'miss' }, ...SEQ.messages.slice(2)] }]);
    const same = (await Promise.all(Object.entries(ids).map(async ([k, id]) => (await by(k)).id === id))).every(Boolean);
    check('sequence given again with an actor and two messages more: what was there is the same elements, the new ones stand in their places', more.ok && more.warnings.length === 0 && same && (await els()).length === count + 4
      && (await by('cache')).x > (await by('api')).x && (await by('db')).x > (await by('cache')).x && (await level('m2')) < (await level('peek')) && (await level('miss')) < (await level('m3')), JSON.stringify(more.warnings));
    await shot('1-sequence-given-again.png');
    await key('z', ['control']); await sleep(300);
    check('sequence given again is one undo step', (await els()).length === count && !(await by('cache')));
    // By hand afterwards: an actor moved takes its lifeline and its messages' ends with it.
    const before = tips(await by('m3'));
    // An actor and its lifeline are one group (a click on either chooses both): moved, the lifeline stays upright.
    const group = (await by('db')).groupIds?.[0];
    await apply([{ op: 'move', ids: [group], dx: 60, dy: 0 }]);
    const after = tips(await by('m3')), life = tips(await by('db.life'));
    check('what a kind made is ordinary: an actor is one group with its lifeline; moved, the lifeline stays upright and the message ends go with it', !!group && (await by('db.life')).groupIds?.[0] === group
      && Math.abs(after[1][0] - before[1][0] - 60) < 2 && Math.abs(after[0][0] - before[0][0]) < 2 && Math.abs(life[0][0] - life[1][0]) < 1, JSON.stringify([before, after, life]));

    await menuCmd('new');
    const ER = { op: 'er', layout: 'LR', x: 120, y: 150, tables: [
      { key: 'customer', name: '顧客', columns: [{ name: '顧客ID', pk: true }, { name: '名前' }, { name: 'メール' }] },
      { key: 'order', name: '注文', columns: [{ name: '注文ID', pk: true }, { name: '顧客ID', fk: 'customer.顧客ID' }, { name: '注文日', type: 'date' }] },
      { key: 'item', name: '注文明細', columns: [{ name: '明細ID', pk: true }, { name: '注文ID', fk: 'order.注文ID' }, { name: '商品ID', fk: 'product.商品ID' }, { name: '数量', type: 'int' }] },
      { key: 'product', name: '商品', columns: [{ name: '商品ID', pk: true }, { name: '商品名' }, { name: '価格', type: 'int' }] }] };
    const er = await apply([ER]);
    const rowY = (t, r) => t.y + t.rowHeights.slice(0, r).reduce((a, b) => a + b, 0) + t.rowHeights[r] / 2;
    const rel = await by('order>customer'), order = await by('order'), customer = await by('customer');
    const [from, to] = tips(rel);
    check('er: one operation draws the tables with their columns, laid out, each relation a line tied at its columns\' rows, with no warning', er.ok && er.warnings.length === 0 && order.type === 'table' && order.cells.length === 4 && order.cells[2][0].italic === true && order.cells[1][0].bold === true
      && Math.abs(from[1] - rowY(order, 2)) < 2 && Math.abs(to[1] - rowY(customer, 1)) < 2 && (await els()).filter((e) => e.type === 'line').length === 3 && (await S('s.kinds'))[0].kind === 'er', JSON.stringify([er.warnings, from, rowY(order, 2)]));
    await shot('1-er.png');
    const orderId = order.id;
    const again = await apply([{ ...ER, tables: ER.tables.map((t) => (t.key === 'order' ? { ...t, columns: [t.columns[0], { name: '状態' }, ...t.columns.slice(1)] } : t)) }]);
    const order2 = await by('order');
    check('er given again with a column more: the same table has a row more, and the relation is at its column\'s row again', again.ok && again.warnings.length === 0 && order2.id === orderId && order2.cells.length === 5 && Math.abs(tips(await by('order>customer'))[0][1] - rowY(order2, 3)) < 2);
    await shot('1-er-given-again.png');
    await menuCmd('new');
  }

  // ---- diagram kinds: swimlanes and a mind map; the 型から作る window ----
  if (part(4)) {
    stub.msgResponse = 1;
    await menuCmd('new');
    await key('Escape');
    const shotDir = process.env.KONAI_KINDS_SHOTS;
    const shot = async (name) => { if (shotDir) { await sleep(450); fs.writeFileSync(path.join(shotDir, name), (await wc.capturePage()).toPNG()); } };
    const S = (expr) => js(`(() => { const s = window.__konaiDebug.state; return ${expr}; })()`);
    const apply = (ops) => js(`(() => { const r = window.__konaiDebug.applyOps(${JSON.stringify(ops)}); window.dispatchEvent(new Event('resize')); return JSON.parse(JSON.stringify(r)); })()`);
    const by = async (k) => (await els()).find((e) => e.key === k);
    const reset = () => js(`(() => { const s = window.__konaiDebug.state; Object.assign(s.currentStyle, { strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, rounded: true, opacity: 100 }); for (const k of ['cornerRadius', 'fillDensity', 'fillAngle']) delete s.currentStyle[k]; s.currentFont = 'konai-font'; s.theme = null; s.background = '#ffffff'; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
    await reset();
    const inside = (a, b) => a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height;

    const LANES = { op: 'swimlane', x: 110, y: 100,
      lanes: [{ key: 'sales', label: '営業' }, { key: 'boss', label: '上長' }, { key: 'acct', label: '経理' }],
      steps: [{ key: 'quote', lane: 'sales', label: '見積を作る' }, { key: 'ok', lane: 'boss', label: '承認する？', shape: 'diamond' }, { key: 'bill', lane: 'acct', label: '請求書を出す' },
        { key: 'send', lane: 'sales', label: '顧客に送る' }, { key: 'paid', lane: 'acct', label: '入金を確認する' }, { key: 'fix', lane: 'sales', label: '見積を直す' }],
      edges: [{ from: 'quote', to: 'ok' }, { from: 'ok', to: 'bill', label: 'はい' }, { from: 'bill', to: 'send' }, { from: 'send', to: 'paid' }, { from: 'ok', to: 'fix', label: 'いいえ' }, { from: 'fix', to: 'ok' }] };
    const lanes = await apply([LANES]);
    const [sales, boss, acct] = [await by('sales'), await by('boss'), await by('acct')];
    check('swimlane: one operation draws the lanes as bands and each step in its lane along the flow, with no warning', lanes.ok && lanes.warnings.length === 0 && Math.abs(boss.y - (sales.y + sales.height)) < 1 && Math.abs(acct.y - (boss.y + boss.height)) < 1 && sales.width === acct.width
      && inside(await by('quote'), sales) && inside(await by('ok'), boss) && inside(await by('paid'), acct) && inside(await by('fix'), sales) && (await by('ok')).type === 'diamond' && (await by('quote')).x < (await by('ok')).x
      && (await S('s.kinds'))[0].kind === 'swimlane', JSON.stringify(lanes.warnings));
    await shot('2-swimlane.png');

    await menuCmd('new');
    const MAP = { op: 'mindmap', x: 120, y: 110, theme: 'pop', root: { label: '社内勉強会', children: [
      { label: 'テーマ', children: [{ label: 'AI の使い方' }, { label: 'セキュリティ' }, { label: '図の描き方' }] },
      { label: '進め方', children: [{ label: '月 1 回' }, { label: '30 分' }] },
      { label: '準備', children: [{ label: '会議室' }, { label: '告知' }] },
      { label: '振り返り', children: [{ label: 'アンケート' }] }] } };
    const map = await apply([MAP]);
    const root = await by('mindmap'), rootX = root.x + root.width / 2;
    const branches = await Promise.all(['mindmap.1', 'mindmap.2', 'mindmap.3', 'mindmap.4'].map(by));
    check('mindmap: one operation spreads the branches to both sides of the root, each in a colour of the theme, with no warning', map.ok && map.warnings.length === 0 && branches.some((b) => b.x > rootX) && branches.some((b) => b.x + b.width < rootX)
      && new Set(branches.map((b) => b.backgroundColor)).size === 4 && (await by('mindmap>mindmap.1')).route === 'curve' && (await by('mindmap.1.1')).strokeColor === 'transparent', JSON.stringify([map.warnings, branches.map((b) => b.backgroundColor)]));
    await shot('2-mindmap.png');
    await reset();

    // The window: a kind written line by line.
    await menuCmd('new');
    await click('#more-button'); await sleep(250);
    await click('#more-menu [data-item="kinds"]'); await sleep(400);
    const tabs = () => js(`[...document.querySelectorAll('#kind-tabs button')].map((b) => b.textContent + (b.getAttribute('aria-selected') === 'true' ? '*' : '')).join()`);
    const setText = (t) => js(`(() => { const e = document.getElementById('kind-text'); e.value = ${JSON.stringify(t)}; e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    const said = () => js(`(() => { const m = document.getElementById('kind-message'); return m.hidden ? '' : m.textContent; })()`);
    check('型から作る… opens the window with the eight kinds, the first chosen, a sample shown as a hint', await js(`!document.getElementById('kind-window').hidden`) && await tabs() === 'シーケンス図*,ER 図,スイムレーン,マインドマップ,石川図,JSON,画面設計,手順書'
      && (await js(`document.getElementById('kind-text').placeholder`)).includes('->') && await js(`document.getElementById('kind-text').value`) === '');
    await setText('利用者 -> Web: ログイン画面を開く\nWeb -> API: 認証を依頼\nこれは読めない行');
    await shot('2-kind-window.png');
    await click('#kind-run'); await sleep(300);
    check('a line that cannot be read is said with its number, and nothing is made', (await said()).includes('3 行目') && (await els()).length === 0 && await js(`!document.getElementById('kind-window').hidden`));
    // One that reads but cannot be made (nine deep): the reason alone, not how an agent writes it.
    await js(`[...document.querySelectorAll('#kind-tabs button')].find((b) => b.textContent.startsWith('マインドマップ')).click()`); await sleep(200);
    await setText(Array.from({ length: 10 }, (_, i) => `${'  '.repeat(i)}段 ${i + 1}`).join('\n'));
    await click('#kind-run'); await sleep(300);
    check('one that cannot be made is refused with the reason alone, without the form for agents', /^作れませんでした: mindmap: a mindmap has at most .* deep$/.test(await said()) && (await els()).length === 0, await said());
    await js(`[...document.querySelectorAll('#kind-tabs button')].find((b) => b.textContent.startsWith('シーケンス図')).click()`); await sleep(200);
    await setText('利用者 -> Web: ログイン画面を開く\nWeb -> API: 認証を依頼\nAPI --> Web: 結果\nWeb --> 利用者: ホーム画面');
    await click('#kind-run'); await sleep(600);
    const web = await by('Web');
    check('作る makes the sequence diagram from the text and closes the window', await js(`document.getElementById('kind-window').hidden`) && !!web && (await by('m3')).strokeStyle === 'dashed' && (await els()).filter((e) => e.type === 'arrow').length === 4 && (await S('s.kinds'))[0].kind === 'sequence');
    await shot('2-kind-window-made.png');
    // A name and a colour changed by hand; then the diagram's own text, from the right-click menu.
    await js(`window.__konaiDebug.applyOps([{ op: 'update', id: 'API', set: { text: '認証 API', style: { backgroundColor: '#ffc9c9' } } }])`);
    await js(`(() => { const d = window.__konaiDebug; d.state.view = { zoom: 1, scrollX: 0, scrollY: 0 }; d.select([]); })()`);
    await rightClick(Math.round(web.x + web.width / 2), Math.round(web.y + web.height / 2)); await sleep(500);
    await shot('2-kind-menu.png');
    check('the right-click menu of a thing made from a text has 中身の文で直す…', await js(`document.querySelector('#context-menu [data-item="kindText"]')?.textContent ?? ''`) === '中身の文で直す…');
    await click('#context-menu [data-item="kindText"]'); await sleep(400);
    check('中身の文で直す… opens the window with that diagram\'s text, what was changed by hand in it, marked, and offers 作り直す', await tabs() === 'シーケンス図 ●*,ER 図,スイムレーン,マインドマップ,石川図,JSON,画面設計,手順書' && (await js(`document.getElementById('kind-text').value`)).split('\n')[2] === '認証 API --> Web: 結果' && await js(`document.getElementById('kind-run').textContent`) === '作り直す');
    await setText('利用者 -> Web: ログイン画面を開く\nWeb -> 認証 API: 認証を依頼\n認証 API -> DB: 利用者を検索\nDB --> 認証 API: 利用者の情報\n認証 API --> Web: 結果\nWeb --> 利用者: ホーム画面');
    await shot('2-kind-window-again.png');
    const count = (await els()).length;
    await click('#kind-run'); await sleep(600);
    check('作り直す changes only what differs: the same boxes, an actor and two messages more, one undo step', (await by('Web')).id === web.id && !!(await by('DB')) && (await by('API')).labels.center === '認証 API' && (await by('API')).backgroundColor === '#ffc9c9' && (await els()).filter((e) => e.type === 'arrow').length === 6 && (await els()).length > count);
    await key('z', ['control']); await sleep(300);
    check('and undo takes it back in one step', (await els()).length === count && !(await by('DB')));
    // Another kind from the window: an empty box takes the sample.
    await click('#more-button'); await sleep(250);
    await click('#more-menu [data-item="kinds"]'); await sleep(400);
    await click('#kind-tabs [data-kind="mindmap"]'); await sleep(250);
    check('another kind is chosen by its tab', await tabs() === 'シーケンス図 ●,ER 図,スイムレーン,マインドマップ*,石川図,JSON,画面設計,手順書' && (await js(`document.getElementById('kind-how').textContent`)).includes('字下げ'));
    await click('#kind-run'); await sleep(600);
    check('an empty box makes the sample of the kind, beside what is there', !!(await by('mindmap')) && (await by('mindmap')).x > (await by('Web')).x && (await S('s.kinds')).map((k) => k.kind).join() === 'sequence,mindmap');
    // A second one of a kind: nothing chosen, so a new one, beside the rest; the first is as it was.
    await js(`window.__konaiDebug.select([])`);
    const firstOne = JSON.stringify((await els()).filter((e) => ['利用者', 'Web', 'API', 'm1', 'm2'].includes(e.key)));
    await click('#more-button'); await sleep(250);
    await click('#more-menu [data-item="kinds"]'); await sleep(400);
    await click('#kind-tabs [data-kind="sequence"]'); await sleep(250);
    check('with nothing chosen the window is for a new diagram, and says how one that is there is changed', await js(`document.getElementById('kind-run').textContent`) === '作る' && await js(`document.getElementById('kind-text').value`) === '' && (await js(`document.getElementById('kind-how').textContent`)).includes('中身の文で直す…'));
    await click('#kind-run'); await sleep(600);
    await shot('2-kind-two.png');
    check('a second sequence diagram is made beside the first, which is not touched', (await S('s.kinds')).map((k) => k.key).join() === 'sequence,mindmap,sequence-2' && !!(await by('Web-2')) && (await by('Web-2')).x > (await by('mindmap')).x && JSON.stringify((await els()).filter((e) => ['利用者', 'Web', 'API', 'm1', 'm2'].includes(e.key))) === firstOne, JSON.stringify((await S('s.kinds')).map((k) => k.key)));
    // Copied and pasted: a diagram of its own, changed on its own.
    await js(`(() => { const d = window.__konaiDebug; const g = d.state.elements.filter((e) => ['利用者', 'Web', 'API', '利用者.life', 'Web.life', 'API.life', 'm1', 'm2', 'm3', 'm4'].includes(e.key)); d.select(g.map((e) => e.id)); })()`);
    await key('c', ['control']); await sleep(300); await key('v', ['control']); await sleep(500);
    check('a diagram copied and pasted is another diagram', (await S('s.kinds')).map((k) => k.key).join() === 'sequence,mindmap,sequence-2,sequence-3' && (await els()).filter((e) => e.key === 'Web-3').length === 1, JSON.stringify((await S('s.kinds')).map((k) => k.key)));
    await key('z', ['control']); await sleep(300);
    check('and undo takes the copy back with what the drawing remembers of it', (await S('s.kinds')).length === 3);
    // (The name of a row that leads to a table is that table's heading too: it follows.)
    // Opened and given back as it is: what the text cannot say stays, and what will not stay is said first.
    const sampled = async (kind) => { await menuCmd('new'); await click('#more-button'); await sleep(250); await click('#more-menu [data-item="kinds"]'); await sleep(400); await click(`#kind-tabs [data-kind="${kind}"]`); await sleep(250); await click('#kind-run'); await sleep(700); };
    const looks = async () => JSON.stringify((await els()).map(({ id, text, label, labels, cells, fontSize, strokeColor, backgroundColor, strokeStyle }) => ({ id, text, label, labels, cells, fontSize, strokeColor, backgroundColor, strokeStyle })).sort((a, b) => (a.id < b.id ? -1 : 1)));
    const reopen = async (k) => { const it = await by(k); await js(`window.__konaiDebug.select([${JSON.stringify(it.id)}])`); await click('#more-button'); await sleep(250); await click('#more-menu [data-item="kinds"]'); await sleep(400); };
    const changed = (ops) => js(`window.__konaiDebug.applyOps(${JSON.stringify(ops)}).ok`);
    for (const [kind, top, ops] of [
      ['mindmap', 'mindmap', [{ op: 'update', id: 'mindmap.2', set: { labels: { center: '　機能', topRight: '★' }, style: { backgroundColor: '#ffec99' } } }]],
      ['fishbone', 'fishbone.effect', [{ op: 'label', id: 'fishbone.1.bone', text: '主因' }, { op: 'update', id: 'fishbone.2', set: { labels: { bottomRight: '★' } } }]],
      ['manual', 'manual.title', [{ op: 'label', id: 'manual.1>manual.2', text: '次へ' }, { op: 'update', id: 'manual.2.text', set: { fontSize: 24 } }]],
      ['wireframe', 'ログイン', [{ op: 'update', id: 'ホーム.title', set: { text: 'ホーム | (新) -> 次' } }, { op: 'update', id: 'ホーム.p1.t2', set: { labels: { topRight: '3' }, style: { backgroundColor: '#ffec99' } } }]],
    ]) {
      await sampled(kind);
      const ok = await changed(ops), was = await looks();
      await reopen(top);
      const note = await said(), offered = await js(`document.getElementById('kind-run').textContent`);
      const marks = (await js(`document.getElementById('kind-how').innerText`)).split('\n').slice(1).join();
      check(`${kind}: the window explains the marks of spaces where there are any, and only there`, marks === (kind === 'mindmap' ? '⬚ は空白です' : ''), marks);
      if (kind === 'mindmap') await shot('2-kind-spaces.png');
      await click('#kind-run'); await sleep(600);
      check(`${kind}: changed by hand where the text says nothing, then opened and made again as it is: nothing but places changes`, ok && offered === '作り直す' && note === '' && await js(`document.getElementById('kind-window').hidden`) && await looks() === was, `${note} | ${was.length} | ${await said()}`);
    }
    await sampled('json');
    const twice = await changed([{ op: 'update', id: 'json', set: { cells: [{ row: 2, col: 0, text: 'items' }] } }]), before2 = await looks(), sub = (await by('json.customer')).id;
    await reopen('json');
    const note2 = await said();
    await shot('2-kind-json-twice.png');
    await click('#kind-run'); await sleep(600);
    check('json: two rows of one name are said when the window opens, and making it again loses neither', twice && note2.includes('「items」が同じ表に 2 つあります') && (await els()).length === JSON.parse(before2).length && (await by('json')).cells.map((r) => r[0].text).join() === '注文,id,items,items,tags' && (await els()).some((e) => e.id === sub && e.cells[1][1].text === '"佐藤"'), note2);
    // The kinds of the examples: each made from its sample with no warning; a wireframe written line by line and shown again as written.
    for (const [kind, made] of [['fishbone', 'fishbone.effect'], ['json', 'json'], ['manual', 'manual.title']]) {
      await menuCmd('new');
      await click('#more-button'); await sleep(250);
      await click('#more-menu [data-item="kinds"]'); await sleep(400);
      await click(`#kind-tabs [data-kind="${kind}"]`); await sleep(250);
      await click('#kind-run'); await sleep(700);
      const notes = await js(`window.__konaiDebug.applyOps([]).warnings`);
      check(`${kind}: its sample is made from the window, with no warning`, !!(await by(made)) && (await S('s.kinds')).map((k) => k.kind).join() === kind && Array.isArray(notes) && notes.length === 0, JSON.stringify([notes, (await els()).length]));
      await shot(`2-kind-${kind}.png`);
    }
    await menuCmd('new');
    await click('#more-button'); await sleep(250);
    await click('#more-menu [data-item="kinds"]'); await sleep(400);
    await click('#kind-tabs [data-kind="wireframe"]'); await sleep(250);
    const screensText = '# ログイン (phone)\n見出し: ログイン\n入力: メール\n主ボタン: 入る ->[成功] ホーム\n# ホーム (phone)\nメニュー(店): 買う, 売る\n表: 品, 数 / りんご, 2';
    await setText(screensText);
    await click('#kind-run'); await sleep(700);
    const frame = await by('ログイン'), go = (await els()).find((e) => e.type === 'arrow' && e.label === '成功');
    check('wireframe: screens written line by line are frames with their parts inside, an arrow from the button to the next screen', !!frame && !!(await by('ホーム')) && (await by('ホーム')).height === frame.height && !!go && go.endBinding?.elementId === (await by('ホーム')).id
      && (await els()).filter((e) => e.groupIds?.[0] === frame.groupIds?.[0]).length >= 6, JSON.stringify([(await els()).length, go?.endBinding]));
    await shot('2-kind-wireframe.png');
    await js(`(() => { const d = window.__konaiDebug; d.select(d.state.elements.filter((e) => e.key === 'ログイン').map((e) => e.id)); })()`);
    await click('#more-button'); await sleep(250);
    await click('#more-menu [data-item="kinds"]'); await sleep(400);
    check('wireframe: opened again, the window shows the screens as they were written', await js(`document.getElementById('kind-text').value`) === screensText && (await tabs()).includes('画面設計 ●*'), await js(`document.getElementById('kind-text').value`));
    await key('Escape'); await sleep(250);
    await menuCmd('new');
    await click('#more-button'); await sleep(250);
    await click('#more-menu [data-item="kinds"]'); await sleep(400);
    await key('Escape'); await sleep(250);
    check('Escape closes the window', await js(`document.getElementById('kind-window').hidden && document.getElementById('kind-backdrop').hidden`));
    await reset();
    await menuCmd('new');
  }

  // ---- templates: テンプレートから作る, テンプレートに保存, the settings' テンプレート ----
  if (part(4)) {
    stub.msgResponse = 1;
    await menuCmd('new');
    await key('Escape');
    const shotDir = process.env.KONAI_KINDS_SHOTS;
    const shot = async (name) => { if (shotDir) { await sleep(450); fs.writeFileSync(path.join(shotDir, name), (await wc.capturePage()).toPNG()); } };
    const S = (expr) => js(`(() => { const s = window.__konaiDebug.state; return ${expr}; })()`);
    const apply = (ops) => js(`(() => { const r = window.__konaiDebug.applyOps(${JSON.stringify(ops)}); window.dispatchEvent(new Event('resize')); return JSON.parse(JSON.stringify(r)); })()`);
    const by = async (k) => (await els()).find((e) => e.key === k);
    const more = async (item) => { await click('#more-button'); await sleep(250); await click(`#more-menu [data-item="${item}"]`); await sleep(500); };
    const cards = () => js(`[...document.querySelectorAll('#template-list .tpl-card')].map((b) => b.dataset.template + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')).join()`);
    const said = () => js(`(() => { const m = document.getElementById('template-message'); return m.hidden ? '' : m.textContent; })()`);
    const setValue = (sel, v) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    const userTemplates = path.join(profile, 'templates');
    fs.rmSync(userTemplates, { recursive: true, force: true });

    // The window: the templates that come with konai-draw, each with a picture; one picked shows its slots.
    await more('templates');
    check('テンプレートから作る… opens the window with the templates that come with konai-draw', await js(`!document.getElementById('template-window').hidden`)
      && await cards() === 'three-tier,approval-flow,request-reply,before-after,idea-map,fishbone,json-structure,er-overview,manual,wireframe' && await js(`document.getElementById('template-run').disabled`), await cards());
    await sleep(900);
    check('each template has its picture', await js(`[...document.querySelectorAll('#template-list .tpl-thumb')].every((i) => i.src.startsWith('data:image/png'))`));
    await setValue('#template-query', '承認'); await sleep(200);
    check('the search narrows the list by name, description and tag', await cards() === 'approval-flow', await cards());
    await setValue('#template-query', ''); await sleep(200);
    // An example made by a kind: its slots show the words the kind was told (a step's title, not its number).
    await click('#template-list [data-template="manual"]'); await sleep(300);
    check('an example made by a kind shows its slots with the words it holds', await js(`[...document.querySelectorAll('#template-detail input[data-slot]')].map((i) => i.dataset.slot + ':' + i.placeholder).join()`) === 'manual.title:経費を申請する,open:申請の画面を開く,fill:金額と領収書を入れる,send:申請する');
    await click('#template-list [data-template="three-tier"]'); await sleep(300);
    check('a template picked shows what it is and a box for each of its slots, the present words as a hint', await cards() === 'three-tier*,approval-flow,request-reply,before-after,idea-map,fishbone,json-structure,er-overview,manual,wireframe'
      && await js(`[...document.querySelectorAll('#template-detail input[data-slot]')].map((i) => i.dataset.slot + ':' + i.placeholder).join()`) === 'lb:ロードバランサー,app1:アプリ 1,app2:アプリ 2,db:データベース'
      && await js(`document.getElementById('template-run').textContent`) === 'この図にする');
    await setValue('#template-detail input[data-slot="lb"]', 'API ゲートウェイ');
    await setValue('#template-detail input[data-slot="db"]', 'MySQL');
    await shot('3-template-window.png');
    await click('#template-run'); await sleep(700);
    check('この図にする makes the empty drawing the template, the slots written over, as one undo step', await js(`document.getElementById('template-window').hidden`) && (await by('lb')).labels.center === 'API ゲートウェイ'
      && (await by('db')).labels.center === 'MySQL' && (await by('app1')).labels.center === 'アプリ 1' && (await els()).filter((e) => e.type === 'arrow').length === 5);
    await shot('3-template-placed.png');
    await key('z', ['control']); await sleep(300);
    check('undo takes the template away again', (await els()).length === 0);
    await key('y', ['control']); await sleep(300);

    // Placed again in a drawing that holds things: right of them, its keys under a prefix, selected.
    await more('templates');
    await click('#template-list [data-template="three-tier"]'); await sleep(300);
    check('in a drawing that holds things the button says 置く', await js(`document.getElementById('template-run').textContent`) === '置く');
    await click('#template-run'); await sleep(700);
    check('placed again, the copy has its keys under a prefix and is selected', !!(await by('t2.lb')) && (await by('t2.lb')).labels.center === 'ロードバランサー' && (await by('lb')).labels.center === 'API ゲートウェイ'
      && (await S('s.selectedIds.size')) === 10 && (await said()) === '');

    // Kept as a template: a name, when to use it, tags, and which words are slots.
    await menuCmd('new');
    await apply([{ op: 'diagram', layout: 'LR', nodes: [{ key: 'in', label: '受付' }, { key: 'mid', label: '審査' }, { key: 'out', label: '通知' }], edges: [{ from: 'in', to: 'mid' }, { from: 'mid', to: 'out' }] },
      { op: 'create', element: { type: 'rectangle', x: 0, y: 260, width: 200, height: 70, labels: { center: '補足' } } }]);
    await more('saveTemplate');
    check('この図をテンプレートに保存… opens the window with the drawing\'s words to tick as slots', await js(`document.getElementById('template-title').textContent`) === 'この図をテンプレートに保存'
      && await js(`[...document.querySelectorAll('#template-slots .tpl-slot-row label span')].map((s) => s.textContent).join()`) === '受付,審査,通知,補足');
    await click('#template-run'); await sleep(200);
    check('a template needs a name', (await said()).includes('名前'));
    await setValue('#template-name', '受付から通知まで');
    await setValue('#template-description', '受付 → 審査 → 通知 の 3 つの手順。問い合わせの流れを説明するときに。');
    await setValue('#template-tags', '業務フロー, 受付');
    await js(`(() => { const rows = [...document.querySelectorAll('#template-slots .tpl-slot-row')]; for (const i of [0, 3]) { rows[i].querySelector('input[type=checkbox]').click(); } rows[3].querySelector('input[type=text]').value = '補足の文'; })()`);
    await shot('3-template-save.png');
    await click('#template-run'); await sleep(700);
    const savedFile = path.join(userTemplates, '受付から通知まで.konai');
    const saved = fs.existsSync(savedFile) ? JSON.parse(fs.readFileSync(savedFile, 'utf8')) : null;
    check('保存 writes the drawing into the user\'s templates with its name, description, tags and slots (a slot\'s element is given a key)', !!saved && saved.template.name === '受付から通知まで'
      && saved.template.tags.join() === '業務フロー,受付' && saved.template.slots.length === 2 && saved.template.slots[0].key === 'in' && saved.template.slots[1].hint === '補足の文'
      && saved.elements.some((e) => e.key === saved.template.slots[1].key && e.labels && e.labels.center === '補足') && saved.elements.length === 6, JSON.stringify(saved && saved.template));
    await menuCmd('new');
    await more('templates');
    check('the user\'s template is listed before those that come with konai-draw', (await cards()).startsWith('受付から通知まで,three-tier'), await cards());
    await click('#template-list [data-template="受付から通知まで"]'); await sleep(300);
    await setValue('#template-detail input[data-slot="in"]', '窓口');
    await click('#template-run'); await sleep(700);
    check('the user\'s template placed with a slot written over', (await by('in')).labels.center === '窓口' && (await by('out')).labels.center === '通知');

    // The settings' テンプレート: the list, the default of a new drawing, taking one away.
    await more('settings');
    await click('#settings-tabs [data-tab="templates"]'); await sleep(900);
    const rows = () => js(`[...document.querySelectorAll('#settings-pane .tpl-row')].map((r) => r.dataset.templateRow + (r.querySelector('[data-template-delete]') ? '-' : '')).join()`);
    check('設定 → テンプレート lists them with their pictures; only the user\'s can be taken away', await rows() === '受付から通知まで-,three-tier,approval-flow,request-reply,before-after,idea-map,fishbone,json-structure,er-overview,manual,wireframe'
      && await js(`[...document.querySelectorAll('#settings-pane .tpl-thumb')].every((i) => i.src.startsWith('data:image/png'))`), await rows());
    await shot('3-template-settings.png');
    const startWith = async (id) => { await click('#settings-tabs [data-tab="defaults"]'); await sleep(300); await js(`(() => { const e = document.getElementById('settings-default-template'); e.value = ${JSON.stringify(id)}; e.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(500); await click('#settings-tabs [data-tab="templates"]'); await sleep(600); };
    await startWith('受付から通知まで');
    check('基本 keeps the user\'s template as the start of a new drawing, and the list marks it', JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'), 'utf8')).defaults.template === '受付から通知まで'
      && (await js(`document.querySelector('#settings-pane [data-template-row="受付から通知まで"] .tpl-source').textContent`)).includes('新しい図のテンプレート'));
    await click('#settings-close'); await sleep(300);
    await menuCmd('new');
    check('a new drawing starts as a copy of the default template, with nothing to save or undo', (await els()).length === 6 && (await by('in')).labels.center === '受付' && (await S('s.dirty')) === false);
    await more('settings');
    await click('#settings-tabs [data-tab="templates"]'); await sleep(600);
    await startWith('');
    await click('#settings-pane [data-template-delete="受付から通知まで"]'); await sleep(200);
    const dropAsk = () => js(`document.querySelector('#settings-pane .tpl-drop-ask p')?.textContent ?? ''`);
    const dropAsked = await dropAsk();
    await shot('save-delete-ask.png');
    check('消す asks first, and takes nothing away by itself; its button can be read', await js(`(() => { const s = getComputedStyle(document.querySelector('[data-template-delete-yes]')); return s.color !== s.backgroundColor && s.backgroundColor === 'rgb(180, 35, 24)'; })()`) && dropAsked.includes('「受付から通知まで」を消しますか') && fs.existsSync(savedFile), dropAsked);
    await click('#settings-pane [data-template-delete-no]'); await sleep(200);
    check('やめる leaves the template, and the buttons are back', fs.existsSync(savedFile) && await dropAsk() === '' && await js(`!!document.querySelector('#settings-pane [data-template-delete="受付から通知まで"]')`));
    await click('#settings-pane [data-template-delete="受付から通知まで"]'); await sleep(200);
    await click('#settings-pane [data-template-delete-yes]'); await sleep(600);
    check('消す takes the user\'s template away', !fs.existsSync(savedFile) && await rows() === 'three-tier,approval-flow,request-reply,before-after,idea-map,fishbone,json-structure,er-overview,manual,wireframe'
      && JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'), 'utf8')).defaults.template === undefined, await rows());
    await click('#settings-close'); await sleep(300);
    await menuCmd('new');

    // (leftovers) A picture's slot in the pick window: another picture is looked for in the asset libraries and put in its place.
    {
      const slotLib = path.join(profile, 'slot-library');
      fs.rmSync(slotLib, { recursive: true, force: true }); fs.mkdirSync(slotLib, { recursive: true });
      const png = await js(`(() => { const c = document.createElement('canvas'); c.width = 80; c.height = 40; const g = c.getContext('2d'); g.fillStyle = '#e03131'; g.fillRect(0, 0, 80, 40); return c.toDataURL('image/png').split(',')[1]; })()`);
      fs.writeFileSync(path.join(slotLib, 'gearwheel.png'), Buffer.from(png, 'base64'));
      stub.nextOpen = { canceled: false, filePaths: [slotLib] };
      const added = await js(`window.konai.libraryAdd()`);
      stub.nextOpen = null;
      await pasteIn(pngFile(60, 60, 'mark.png'));
      await apply([{ op: 'create', element: { type: 'rectangle', key: 'cap', x: 0, y: 200, width: 200, height: 70, labels: { center: '説明' } } }]);
      const picWas = (await els()).find((e) => e.type === 'image');
      await more('saveTemplate');
      await setValue('#template-name', '絵つき');
      await js(`(() => { const row = [...document.querySelectorAll('#template-slots .tpl-slot-row')].find((r) => r.textContent.includes('絵（')); row.querySelector('input[type=checkbox]').click(); })()`);
      await click('#template-run'); await sleep(700);
      const withPic = path.join(userTemplates, '絵つき.konai');
      const kept = fs.existsSync(withPic) ? JSON.parse(fs.readFileSync(withPic, 'utf8')) : null;
      const slotKey = kept?.template.slots.find((x) => x.what === 'icon')?.key;
      await menuCmd('new');
      await more('templates');
      await click('#template-list [data-template="絵つき"]'); await sleep(300);
      const hasRow = await js(`!!document.querySelector('#template-detail input[data-icon-slot]')`);
      // (The pictures are looked for in the libraries by the main process, a moment after the last letter.)
      await setValue('#template-detail input[data-icon-slot]', 'gearwheel'); await until('the pictures found for the slot to be listed', `!!document.querySelector('#template-detail .tpl-icon')`);
      const foundIcons = await js(`[...document.querySelectorAll('#template-detail .tpl-icon')].map((b) => b.dataset.icon).join()`);
      await click('#template-detail .tpl-icon'); await sleep(150);
      const pressed = await js(`document.querySelector('#template-detail .tpl-icon').getAttribute('aria-selected')`);
      await shot('leftovers-picture-slot.png');
      await click('#template-run'); await sleep(900);
      const picNow = (await els()).find((e) => e.type === 'image');
      check('leftovers: a picture slot in the pick window finds pictures in the asset libraries, and the one chosen stands where the template\'s picture stood',
        !!added && !!slotKey && hasRow && foundIcons === 'gearwheel.png' && pressed === 'true' && !!picNow && !!picWas && picNow.fileId !== picWas.fileId && picNow.key === slotKey
        && Math.abs(picNow.width / picNow.height - 2) < 0.01 && Math.abs(picNow.x + picNow.width / 2 - (picWas.x + picWas.width / 2)) < 1 && await js(`document.getElementById('template-window').hidden`),
        JSON.stringify([!!added, slotKey, hasRow, foundIcons, pressed, picNow && [picNow.fileId === picWas?.fileId, picNow.key, picNow.width, picNow.height], await said()]));
      fs.rmSync(withPic, { force: true });
      if (added) await js(`window.konai.libraryRemove(${JSON.stringify(added.id)})`);
      await menuCmd('new');
    }

    // ---- この図をテンプレートに保存: the name alone is asked for, what was written before is there, nothing is written over or lost unasked ----
    {
      fs.rmSync(userTemplates, { recursive: true, force: true });
      const fileOf = (id) => path.join(userTemplates, `${id}.konai`);
      const stored = (id) => (fs.existsSync(fileOf(id)) ? JSON.parse(fs.readFileSync(fileOf(id), 'utf8')) : null);
      const ids = () => (fs.existsSync(userTemplates) ? fs.readdirSync(userTemplates).sort().join() : '');
      const shown = () => js(`!document.getElementById('template-window').hidden`);
      const closed = () => until('the save window closes', `document.getElementById('template-window').hidden`);
      const fields = () => js(`(() => { const v = (id) => document.getElementById(id).value; return { name: v('template-name'), description: v('template-description'), tags: v('template-tags'), open: document.getElementById('template-more').open, filled: document.getElementById('template-filled').textContent, gone: document.getElementById('template-gone').hidden ? '' : document.getElementById('template-gone').textContent, slots: [...document.querySelectorAll('#template-slots .tpl-slot-row')].filter((r) => r.querySelector('[type=checkbox]').checked).map((r) => r.querySelector('span').textContent + ':' + r.querySelector('[type=text]').value).join() }; })()`);
      const asked = () => js(`document.getElementById('template-ask').hidden ? '' : document.getElementById('template-ask-words').textContent + '｜' + [...document.querySelectorAll('#template-ask-buttons button')].map((b) => b.textContent).join()`);
      const untilAsked = () => until('the save window asks', `!document.getElementById('template-ask').hidden`);
      const answer = async (id) => { await click(`#template-ask-buttons [data-answer="${id}"]`); await sleep(150); };
      const beside = () => js(`document.getElementById('template-backdrop').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
      const saveIt = async () => { await click('#template-run'); await sleep(300); };
      const tickSlot = (words, hint) => js(`(() => { const r = [...document.querySelectorAll('#template-slots .tpl-slot-row')].find((x) => x.querySelector('span').textContent === ${JSON.stringify(words)}); r.querySelector('[type=checkbox]').click(); r.querySelector('[type=text]').value = ${JSON.stringify(hint)}; })()`);
      const openStored = async (id) => {
        await more('settings'); await click('#settings-tabs [data-tab="templates"]');
        await until('the template is in the list', `!!document.querySelector('#settings-pane [data-template-open="${id}"]')`);
        await click(`#settings-pane [data-template-open="${id}"]`);
        await until('the template is open as a drawing', `document.getElementById('settings').hidden`); await sleep(300);
      };
      const flow = [{ op: 'diagram', layout: 'LR', nodes: [{ key: 'in', label: '受付' }, { key: 'mid', label: '審査' }, { key: 'out', label: '通知' }], edges: [{ from: 'in', to: 'mid' }, { from: 'mid', to: 'out' }] },
        { op: 'create', element: { type: 'rectangle', x: 0, y: 260, width: 200, height: 70, labels: { center: '補足' } } }];

      await apply(flow);
      await more('saveTemplate');
      const empty = await fields();
      check('save: the name alone is asked for; the rest is folded, and says it is empty', empty.open === false && empty.filled === '' && empty.name === '' && empty.gone === '' && await js(`document.activeElement.id`) === 'template-name'
        && await js(`document.getElementById('template-description').checkVisibility()`) === false, JSON.stringify(empty));
      await shot('save-1-name-only.png');
      await key('Escape'); await sleep(200);
      check('save: with nothing written, Esc closes the window unasked', !(await shown()));

      // What is written is not lost by a press beside the window, Esc or ×.
      await more('saveTemplate');
      await setValue('#template-name', '書きかけ');
      const leaves = { beside, esc: () => key('Escape'), close: () => click('#template-close') };
      for (const [how, leave] of Object.entries(leaves)) {
        await leave(); await sleep(200);
        const said = await asked();
        if (how === 'beside') await shot('save-2-leave.png');
        await key('Escape'); await sleep(200);
        check(`save: something written, and the window left (${how}): asked first, and Esc on the question goes back to what was written`, said.includes('書きかけの内容があります') && said.endsWith('｜書くのに戻る,捨てる') && await asked() === '' && await shown() && (await fields()).name === '書きかけ', said);
      }
      // (The Esc that gives up a conversion is the input method's.)
      await js(`document.getElementById('template-name').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true, cancelable: true }))`); await sleep(150);
      check('save: the Esc of a conversion does nothing to the window', await shown() && await asked() === '');
      await beside(); await sleep(150); await answer('discard');
      check('save: 捨てる closes it, and nothing was saved', !(await shown()) && ids() === '', ids());

      // Saved by its name alone; then with everything; what was written is there the next time.
      await more('saveTemplate');
      await setValue('#template-name', '名前だけ');
      await saveIt(); await closed();
      check('save: a name alone is enough', JSON.stringify(stored('名前だけ')?.template) === JSON.stringify({ name: '名前だけ', description: '', tags: [], slots: [] }), JSON.stringify(stored('名前だけ')?.template));
      await more('saveTemplate');
      await setValue('#template-name', '流れ'); await setValue('#template-description', '問い合わせの流れ'); await setValue('#template-tags', '業務, 受付');
      await tickSlot('受付', '最初の手順'); await tickSlot('補足', '補足の文');
      await js(`document.getElementById('template-more').open = true`);
      await shot('save-3-all.png');
      await saveIt(); await closed();
      const first = stored('流れ');
      await more('saveTemplate');
      const again = await fields();
      check('save: the same drawing again: what was written is there, folded, and the fold says so — also the slot of a shape that has no name of its own', again.name === '流れ' && again.description === '問い合わせの流れ' && again.tags === '業務, 受付' && again.slots === '受付:最初の手順,補足:補足の文' && !again.open
        && again.filled === '入力あり：説明・タグ・差し替える所 2' && first.template.slots.length === 2, JSON.stringify(again));
      await shot('save-4-again.png');
      await key('Escape'); await sleep(200);
      check('save: filled by itself and not written in, it closes unasked', !(await shown()));

      // Opened from the settings, changed — a slot's shape deleted —, and saved under its own name.
      await menuCmd('new');
      await openStored('流れ');
      await apply([{ op: 'delete', ids: ['in'] }]);
      await more('saveTemplate');
      const opened = await fields();
      check('save: a template opened and changed: name, description, tags and slots are as they were, and a slot whose shape is gone is told of', opened.name === '流れ' && opened.description === '問い合わせの流れ' && opened.tags === '業務, 受付' && opened.slots === '補足:補足の文'
        && opened.gone.includes('「受付」') && opened.gone.includes('図から無くなっている'), JSON.stringify(opened));
      check('save: what the drawing says of itself is kept with it (a draft, or its file)', await js(`(() => { const f = JSON.parse(window.__konaiDebug.sceneText()); return JSON.stringify([f.template, f.templateMemo]); })()`) === JSON.stringify([null, { ...first.template, id: '流れ' }]));
      await shot('save-5-slot-gone.png');
      await saveIt(); await untilAsked();
      const replaceAsked = await asked();
      await shot('save-6-replace.png');
      check('save: a name that is there is asked about, and nothing is written yet', replaceAsked.includes('「流れ」は、もうあります') && replaceAsked.includes('「受付」') && replaceAsked.endsWith('｜別の名前にする,置き換える') && JSON.stringify(stored('流れ')) === JSON.stringify(first), replaceAsked);
      await key('Return', ['control']); await sleep(200);
      check('save: Ctrl+Enter on the question replaces nothing', JSON.stringify(stored('流れ')) === JSON.stringify(first));
      if (await asked() === '') { await saveIt(); await untilAsked(); }
      await answer('rename');
      check('save: 別の名前にする goes back with a free name, the rest as it was', (await fields()).name === '流れ 2' || (await fields()).name === '流れ 3', JSON.stringify(await fields()));
      await setValue('#template-name', '流れの写し');
      await saveIt(); await closed();
      check('save: under another name it is another template, and the first is as it was', stored('流れの写し')?.template.description === '問い合わせの流れ' && JSON.stringify(stored('流れ')) === JSON.stringify(first), ids());
      await more('saveTemplate');
      await setValue('#template-name', '流れ');
      await saveIt(); await untilAsked(); await answer('replace'); await closed();
      const replaced = stored('流れ');
      check('save: 置き換える keeps the description, the tags and the slots that are left', replaced.template.description === '問い合わせの流れ' && replaced.template.tags.join() === '業務,受付' && replaced.template.slots.length === 1 && replaced.template.slots[0].hint === '補足の文'
        && !replaced.elements.some((e) => e.key === 'in') && ids() === ['名前だけ.konai', '流れ.konai', '流れの写し.konai'].sort().join(), JSON.stringify([replaced.template, ids()]));

      // Another drawing under that name: what would go with it is said.
      await menuCmd('new'); await apply(flow);
      await more('saveTemplate'); await setValue('#template-name', '流れ'); await saveIt(); await untilAsked();
      const losing = await asked();
      check('save: a drawing that says nothing of itself, over one that does: what goes is said', losing.includes('前の説明・タグ・差し替える所は無くなります'), losing);
      await key('Escape'); await sleep(200);
      // konai-draw's own cannot be replaced.
      await setValue('#template-name', '3 層の構成図'); await saveIt(); await untilAsked();
      const fixedAsked = await asked();
      await shot('save-7-builtin.png');
      await answer('rename');
      check('save: the name of one that comes with konai-draw is not taken: another is offered', fixedAsked.includes('始めから入っている見本') && fixedAsked.endsWith('｜別の名前にする') && (await fields()).name === '3 層の構成図 2', fixedAsked);
      // A file there that is no template the app can read is not written over.
      fs.writeFileSync(fileOf('壊れ'), 'not a drawing');
      await setValue('#template-name', '壊れ'); await saveIt(); await closed();
      check('save: a file that cannot be read is not written over: the template is saved beside it', fs.readFileSync(fileOf('壊れ'), 'utf8') === 'not a drawing' && stored('壊れ-2')?.template.name === '壊れ', ids());

      // One written by hand (or by an older konai-draw): a table's slot, and a tag with a comma, come through.
      const byHand = { type: 'konai-draw', version: 2, elements: [{ id: 't1', type: 'table', key: 'tbl', x: 0, y: 0, width: 200, height: 80, colWidths: [100, 100], rowHeights: [40, 40], cells: [[{ text: '品' }, { text: '数' }], [{ text: 'りんご' }, { text: '2' }]] }, { id: 'n1', type: 'text', key: 'note', x: 0, y: 120, text: '注' }],
        appState: {}, files: {}, template: { name: '表の型', description: '表', tags: ['a,b'], slots: [{ key: 'note', hint: '注の文' }, { key: 'tbl', hint: '中身', what: 'cells' }] } };
      fs.writeFileSync(fileOf('by-hand'), JSON.stringify(byHand));
      await menuCmd('new'); await openStored('by-hand');
      await more('saveTemplate'); await saveIt(); await untilAsked(); await answer('replace'); await closed();
      check('save: a template written elsewhere, opened and saved again, says of itself what it said, in its own file', JSON.stringify(stored('by-hand')?.template) === JSON.stringify(byHand.template), JSON.stringify(stored('by-hand')?.template));

      // The whole drawing chosen is the whole drawing: what the kind was told goes with it.
      await menuCmd('new');
      await apply([{ op: 'mindmap', root: { label: '主題', children: [{ label: '目的' }, { label: '費用' }] } }]);
      await js(`(() => { const d = window.__konaiDebug.state; d.selectedIds = new Set(d.elements.map((e) => e.id)); })()`);
      await more('saveTemplate'); await setValue('#template-name', '枝'); await saveIt(); await closed();
      await menuCmd('new');
      await more('templates'); await click('#template-list [data-template="枝"]'); await sleep(200); await click('#template-run'); await sleep(600);
      // (The window opens on the diagram that is chosen.)
      await js(`(() => { const d = window.__konaiDebug; d.select([d.state.elements.find((e) => e.key === 'mindmap').id]); })()`);
      await more('kinds');
      const told = await js(`document.getElementById('kind-text').value`);
      check('save: a drawing of a kind with all of it chosen is saved with its kind: placed, it can be written again', stored('枝')?.appState.kinds?.[0]?.kind === 'mindmap' && told.includes('主題') && told.includes('費用'), told);
      await key('Escape'); await sleep(200);
      // A part of the drawing: the diagram that lies whole in it goes with it, and no other.
      await menuCmd('new');
      await apply([{ op: 'mindmap', root: { label: '主題', children: [{ label: '目的' }, { label: '費用' }] } }, { op: 'fishbone', effect: '遅れる', causes: [{ label: '人', causes: ['経験不足'] }] }]);
      await js(`(() => { const d = window.__konaiDebug.state; d.selectedIds = new Set(d.elements.filter((e) => (e.key ?? '').startsWith('mindmap') || e.key === 'fishbone.1').map((e) => e.id)); })()`);
      await more('saveTemplate'); await setValue('#template-name', '一部'); await saveIt(); await closed();
      await menuCmd('new');
      await more('templates'); await click('#template-list [data-template="一部"]'); await sleep(200); await click('#template-run'); await sleep(600);
      await js(`(() => { const d = window.__konaiDebug; d.select([d.state.elements.find((e) => e.key === 'mindmap').id]); })()`);
      await more('kinds');
      const part = await js(`document.getElementById('kind-text').value`), offers = await js(`document.getElementById('kind-run').textContent`);
      check('save: a part of a drawing is saved with the diagram that lies whole in it: placed, it can be written again', (stored('一部')?.appState.kinds ?? []).map((k) => k.kind).join() === 'mindmap' && part === '主題\n  目的\n  費用' && offers === '作り直す', `${part} | ${offers}`);
      await key('Escape'); await sleep(200);

      // Two of one name: the one that was opened is the one replaced, and with none opened nobody guesses.
      fs.rmSync(userTemplates, { recursive: true, force: true });
      const outside = path.join(profile, 'save-outside');
      fs.rmSync(outside, { recursive: true, force: true }); fs.mkdirSync(outside, { recursive: true });
      await menuCmd('new'); await apply(flow);
      await more('saveTemplate'); await setValue('#template-name', '構成図');
      await js(`document.getElementById('template-name').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }))`); await sleep(250);
      const composing = ids();
      await key('Return'); await closed();
      check('save: Enter in the name saves, the Enter of a conversion does not', composing === '' && ids() === '構成図.konai', JSON.stringify([composing, ids()]));
      // (The same drawing goes on, and is a file of its own: read in, it is called by its file's name. A template of a name that is there gets a number.)
      fs.writeFileSync(path.join(outside, '注文.konai'), await js(`window.__konaiDebug.sceneText()`));
      fs.copyFileSync(fileOf('構成図'), path.join(outside, 'よそ.konai'));
      const readIn = async (name) => {
        stub.nextOpen = { canceled: false, filePaths: [path.join(outside, name)] };
        await more('settings'); await click('#settings-tabs [data-tab="templates"]'); await sleep(400);
        await click('#templates-import');
        await until('the file is taken in', `!!document.querySelector('#settings-pane [data-template-row="${name.replace('.konai', '')}"]')`);
        stub.nextOpen = null;
        const row = await js(`document.querySelector('#settings-pane [data-template-row="${name.replace('.konai', '')}"] strong').textContent`);
        await click('#settings-close'); await sleep(200);
        return row;
      };
      const ordinary = await readIn('注文.konai'), second = await readIn('よそ.konai');
      check('import: an ordinary drawing is called by its file\'s name though it was saved as a template once; a template whose name is there gets a number', ordinary === '注文' && second === '構成図 2' && stored('よそ').template.name === '構成図 2', JSON.stringify([ordinary, second]));
      // (Two of one name, as an older konai-draw let them be.)
      const twin = stored('構成図'); twin.elements = twin.elements.filter((e) => e.key !== 'out'); fs.writeFileSync(fileOf('双子'), JSON.stringify(twin));
      const firstWas = fs.readFileSync(fileOf('構成図'), 'utf8');
      await openStored('双子');
      await apply([{ op: 'create', element: { type: 'text', key: 'added', x: 0, y: 400, text: '足した' } }]);
      await more('saveTemplate'); await saveIt(); await untilAsked();
      await until('the picture of the one that goes', `document.querySelector('#template-ask-picture img')?.src.startsWith('data:image/png')`);
      await shot('save-8-which.png');
      await answer('replace'); await closed();
      check('save: of two of one name the one that was opened is replaced, and the other is as it was', fs.readFileSync(fileOf('構成図'), 'utf8') === firstWas && stored('双子').elements.some((e) => e.key === 'added'), ids());
      await menuCmd('new'); await apply(flow);
      await more('saveTemplate'); await setValue('#template-name', '構成図'); await saveIt(); await untilAsked();
      const unclear = await asked();
      check('save: with none of them opened, none is replaced: another name is asked for', unclear.includes('いくつかあります') && unclear.endsWith('｜別の名前にする'), unclear);
      await key('Escape'); await sleep(150);

      // Tab goes round in the window, both ways, the question too.
      const inside = async (n, mods) => { const on = new Set(); for (let i = 0; i < n; i++) { await key('Tab', mods); on.add(await js(`(() => { const a = document.activeElement; return document.getElementById('template-window').contains(a) ? a.id || a.tagName : 'outside'; })()`)); } return [...on]; };
      const forward = await inside(9), back = await inside(9, ['shift']);
      check('save: Tab stays in the window and goes through all of it', [forward, back].every((l) => !l.includes('outside') && ['template-name', 'SUMMARY', 'template-cancel', 'template-run', 'template-close'].every((x) => l.includes(x))), JSON.stringify([forward, back]));

      // Another drawing comes while the window is open: it was about the one before, and is closed.
      stub.nextOpen = { canceled: false, filePaths: [path.join(outside, '注文.konai')] };
      await menuCmd('open');
      await until('the other drawing is open', `!!window.__konaiDebug.state.filePath`);
      stub.nextOpen = null;
      const overIt = await shown();
      await more('saveTemplate');
      check('save: another drawing opened: the window is closed, and opened again it is about that one', overIt === false && (await fields()).name === '構成図', JSON.stringify(await fields()));
      await key('Escape'); await sleep(200);

      // A folder's of the same name and id stands before the user's: that one is not written over unseen.
      fs.mkdirSync(path.join(outside, 'konai-draw.templates'));
      fs.copyFileSync(fileOf('構成図'), path.join(outside, 'konai-draw.templates', '構成図.konai'));
      fs.rmSync(fileOf('双子'));
      await apply([{ op: 'create', element: { type: 'text', key: 'more', x: 0, y: 500, text: 'もっと' } }]);
      await more('saveTemplate'); await saveIt(); await untilAsked();
      const hidden = await asked();
      await answer('rename');
      const offered = (await fields()).name;
      await saveIt(); await closed();
      await more('templates');
      const listed = await js(`[...document.querySelectorAll('#template-list .tpl-name')].map((n) => n.textContent)`);
      check('save: where a folder\'s template hides the user\'s of that name, another name is asked for, and what was saved is in the list', hidden.includes('この図のフォルダにあるテンプレート') && hidden.endsWith('｜別の名前にする') && offered === '構成図 3' && listed.includes(offered)
        && fs.readFileSync(fileOf('構成図'), 'utf8') === firstWas, JSON.stringify([hidden, offered, listed]));
      await key('Escape'); await sleep(200);
      await menuCmd('new');
      fs.rmSync(outside, { recursive: true, force: true });
      fs.rmSync(userTemplates, { recursive: true, force: true });
    }

    await menuCmd('new');
  }

  // ---- export: a picture to hand on (the MCP server's export draws through this), and a PNG that carries its drawing ----
  if (part(4)) {
    stub.msgResponse = 1;
    await menuCmd('new');
    await key('Escape');
    const shotDir = process.env.KONAI_EXPORT_SHOTS;
    const zlib = require('node:zlib');
    const apply = (ops) => js(`(() => { const r = window.__konaiDebug.applyOps(${JSON.stringify(ops)}); return JSON.parse(JSON.stringify(r)); })()`);
    const drawn = await apply([
      { op: 'diagram', layout: 'LR', nodes: [{ key: 'web', label: 'Web' }, { key: 'api', label: 'API' }, { key: 'db', label: 'DB', shape: 'cylinder' }, { key: 'cache', label: 'Cache', shape: 'cylinder' }],
        edges: [{ from: 'api', to: 'db' }, { from: 'api', to: 'cache' }], groups: [{ key: 'data', label: 'データ層', members: ['db', 'cache'] }] },
      { op: 'connect', key: 'web>api', from: 'web', to: 'api', label: 'https', labelSide: 'on' },
    ]);
    if (!drawn.ok) throw new Error(`the drawing for the export checks was refused: ${drawn.error}`);
    await sleep(300);
    const text = await js(`window.__konaiDebug.sceneText()`);
    const bounds = await js(`(() => { const d = window.__konaiDebug; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const e of d.state.elements) { x0 = Math.min(x0, e.x); y0 = Math.min(y0, e.y); x1 = Math.max(x1, e.x + e.width); y1 = Math.max(y1, e.y + e.height); } return { width: x1 - x0, height: y1 - y0 }; })()`);
    const exp = (options) => js(`window.__konaiDebug.exportDrawing(${JSON.stringify(text)}, ${JSON.stringify(options)})`);
    const png = (r) => { if (!r || !r.png) throw new Error(`no picture: ${JSON.stringify(r)}`); return Buffer.from(r.png.slice('data:image/png;base64,'.length), 'base64'); };
    const dims = (b) => [b.readUInt32BE(16), b.readUInt32BE(20)];
    // The pixels of a picture, read in the page: [r, g, b, a] at a point, and the longest clear run along a row.
    const pixels = (r, expr) => js(`new Promise((ok) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(i, 0, 0); const at = (px, py) => [...x.getImageData(px, py, 1, 1).data]; ok(${expr}); }; i.src = ${JSON.stringify(r.png)}; })`);

    const usual = await exp({});
    const whole = await exp({ embed: true });
    const [uw, uh] = dims(png(usual));
    check('export: with nothing said the picture is the drawing at twice its size with 16 px of room, on its paper, and its drawing goes with it only when asked for', usual.scale === 2 && usual.lowered === false
      && Math.abs(uw - (bounds.width + 32) * 2) < 60 && Math.abs(uh - (bounds.height + 32) * 2) < 60 && (await pixels(usual, 'at(2, 2)')).join() === '255,255,255,255'
      && usual.drawing === null && usual.notCarried === undefined && typeof whole.drawing === 'string' && JSON.parse(whole.drawing).elements.length === whole.elements, JSON.stringify([uw, uh, bounds]));
    if (shotDir) fs.writeFileSync(path.join(shotDir, '1-export-whole.png'), png(usual));
    const bare = await exp({ scale: 1, padding: 0, background: 'transparent' });
    const [bw, bh] = dims(png(bare));
    // The line web→api carries its label on it: behind the words the line is taken away, and nothing is painted there.
    const row = await pixels(bare, `(() => { let best = 0, run = 0, opaque = 0; const y = Math.round(c.height / 2); const rows = []; for (let yy = 0; yy < c.height; yy++) { let o = 0; for (let xx = 0; xx < c.width; xx += 4) if (at(xx, yy)[3] > 0) o++; rows.push(o); } return { corner: at(0, 0), painted: rows.filter((o) => o > 0).length, whiteOpaque: (() => { let n = 0; for (let yy = 0; yy < c.height; yy += 3) for (let xx = 0; xx < c.width; xx += 3) { const p = at(xx, yy); if (p[3] === 255 && p[0] > 250 && p[1] > 250 && p[2] > 250) n++; } return n; })() }; })()`);
    check('export: scale 1 with no room and no ground is the drawing\'s own size; the ground is clear, and no white patch is painted behind a line\'s label', bare.scale === 1 && Math.abs(bw - bounds.width) < 40 && Math.abs(bh - bounds.height) < 40
      && bw < uw / 1.9 && row.corner[3] === 0 && row.painted > 20 && row.whiteOpaque < 30, JSON.stringify([bw, bh, row]));
    if (shotDir) fs.writeFileSync(path.join(shotDir, '1-export-transparent.png'), png(bare));
    const cream = await exp({ background: 'cream', padding: 40 });
    check('export: a ground named is painted, the room asked for is left', (await pixels(cream, 'at(3, 3)')).slice(0, 3).join() !== '255,255,255' && Math.abs(dims(png(cream))[0] - (bounds.width + 80) * 2) < 60);

    // A part: the frame named brings what it holds, and nothing else.
    const part = await exp({ only: ['data'], embed: true });
    const held = JSON.parse(part.drawing).elements.map((e) => e.key).sort().join();
    const [pw2] = dims(png(part));
    check('export: only a part — a frame named brings what it holds; the picture is that part\'s size and carries only that part', held === 'cache,data,db' && pw2 < uw * 0.6 && part.elements === 3, JSON.stringify([held, pw2, uw]));
    if (shotDir) fs.writeFileSync(path.join(shotDir, '2-export-part.png'), png(part));
    const two = await exp({ only: ['web', 'api'], embed: true });
    check('export: two things named bring the line between them, not the lines that leave the part', JSON.parse(two.drawing).elements.map((e) => e.key).sort().join() === 'api,web,web>api');
    check('export: a name that is none\'s, a scale that cannot be, and an empty drawing are refused with words', /no element nothing/.test((await exp({ only: ['nothing'] })).error) && /scale must be/.test((await exp({ scale: 9 })).error)
      && /empty/.test((await js(`window.__konaiDebug.exportDrawing(JSON.stringify({ type: 'konai-draw', version: 2, elements: [] }), {})`)).error));
    const big = await js(`window.__konaiDebug.exportDrawing(JSON.stringify({ type: 'konai-draw', version: 2, elements: [{ id: 'bigbox0000000001', type: 'rectangle', x: 0, y: 0, width: 6000, height: 200 }] }), { scale: 4 })`);
    check('export: a picture that would be longer than 8000 px is drawn at a lower scale, and says so', big.lowered === true && big.scale < 4 && Math.max(...dims(png(big))) <= 8000, JSON.stringify([big.scale, dims(png(big))]));

    // A drawing with a blur does not go with its picture.
    const withBlur = JSON.parse(text);
    withBlur.elements.push({ ...withBlur.elements[0], id: 'blurblurblurblur', key: undefined, type: 'blur', x: 0, y: 0, width: 60, height: 40, labels: undefined });
    const hidden = await js(`window.__konaiDebug.exportDrawing(${JSON.stringify(JSON.stringify(withBlur))}, { embed: true })`);
    check('export: a drawing with a blur is not carried in its picture', hidden.drawing === null && hidden.notCarried === 'blur' && (await exp({ embed: false })).drawing === null);

    // ---- leftovers: the same drawing as an SVG (drawn by the same code, on a context that writes it down) ----
    {
      const svgOf = (t, options) => js(`window.__konaiDebug.exportDrawing(${JSON.stringify(t)}, ${JSON.stringify({ ...options, format: 'svg' })})`);
      // An SVG read back in the page: whether it parses, what it holds, and its dark pixels when shown as a picture.
      const readSvg = (svg) => js(`(async () => { const doc = new DOMParser().parseFromString(${JSON.stringify(svg)}, 'image/svg+xml'); const count = (q) => doc.querySelectorAll(q).length;
        const img = new Image(); const shown = await new Promise((ok) => { img.onload = () => ok(true); img.onerror = () => ok(false); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(${JSON.stringify(svg)}); });
        let dark = 0, blue = 0; if (shown) { const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < d.length; i += 4) { if (d[i + 3] > 128 && d[i] + d[i + 1] + d[i + 2] < 300) dark++; if (d[i + 3] > 128 && d[i + 2] > 200 && d[i] < 215 && d[i + 2] - d[i] > 40) blue++; } }
        return { bad: count('parsererror'), paths: count('path'), texts: [...doc.querySelectorAll('text')].map((t) => t.textContent), held: count('text[textLength]'), images: count('image'), clips: count('clipPath'), filters: count('filter'), masks: count('mask'), blends: [...doc.querySelectorAll('[style]')].filter((e) => /multiply/.test(e.getAttribute('style'))).length, shown, dark, blue, width: img.naturalWidth, height: img.naturalHeight }; })()`);
      const made = await svgOf(text, {});
      const got = await readSvg(made.svg);
      const flat = await exp({ scale: 1 });
      const darkPng = await pixels(flat, `(() => { const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 300) n++; return n; })()`);
      check('leftovers: export as SVG — the drawing\'s own size with its room, paths for the lines, the words as texts held to their widths, konai-draw\'s mark; shown, it is the picture the PNG is',
        typeof made.svg === 'string' && made.svg.includes('<!-- konai-draw export -->') && got.bad === 0 && got.shown && Math.abs(made.width - (bounds.width + 32)) < 30 && got.width === made.width && got.height === made.height
        && got.paths > 10 && ['Web', 'API', 'DB', 'Cache', 'データ層', 'https'].every((w) => got.texts.includes(w)) && got.held >= 5 && got.dark > darkPng * 0.6 && got.dark < darkPng * 1.6 && made.elements === usual.elements,
        JSON.stringify([{ ...got }, darkPng, made.width, bounds]));
      if (shotDir) fs.writeFileSync(path.join(shotDir, '3-export.svg'), made.svg);
      // More kinds of things: a note (its shadow), a hatched shape drawn by hand (cut to its outline), a highlighter
      // (multiplied), a picture (inside the file), and with no ground a label on its line (the line cut behind it).
      const rich = JSON.parse(text);
      const like = rich.elements.find((e) => e.key === 'web');
      const plainEl = { ...like, key: undefined, labels: undefined, shape: undefined, ports: undefined, boundElements: undefined };
      rich.files = { pic: { mimeType: 'image/png', dataURL: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==' } };
      rich.elements.push(
        { ...plainEl, id: 'svgnote000000001', type: 'note', x: like.x, y: like.y + 300, width: 180, height: 120, text: '付箋のことば', fontSize: 18, fontFamily: 'hand', backgroundColor: '#fff3bf', createdAt: 0 },
        { ...plainEl, id: 'svghand000000001', type: 'freeshape', form: 'hand', roundCorners: false, x: like.x + 240, y: like.y + 300, width: 120, height: 90, points: [[0, 0], [120, 10], [100, 90], [10, 80]], backgroundColor: '#a5d8ff', fillStyle: 'hachure' },
        { ...plainEl, id: 'svgmark000000001', type: 'highlight', x: like.x, y: like.y + 20, width: 120, height: 10, points: [[0, 0], [60, 4], [120, 0]], strokeColor: '#ffe066', strokeWidth: 16, opacity: 60 },
        { ...plainEl, id: 'svgpic0000000001', type: 'image', fileId: 'pic', x: like.x + 420, y: like.y + 300, width: 64, height: 64 },
      );
      const richMade = await svgOf(JSON.stringify(rich), { background: 'transparent', padding: 0 });
      const richGot = richMade.svg ? await readSvg(richMade.svg) : null;
      // (The hatching's pale blue is as much as in the PNG: it is cut to the outline where the outline is, not elsewhere.)
      const richPng = await js(`window.__konaiDebug.exportDrawing(${JSON.stringify(JSON.stringify(rich))}, { scale: 1, background: 'transparent', padding: 0 })`);
      const bluePng = await pixels(richPng, `(() => { const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128 && d[i + 2] > 200 && d[i] < 215 && d[i + 2] - d[i] > 40) n++; return n; })()`);
      check('leftovers: an SVG holds a note with its shadow, a hand-drawn shape\'s hatching cut to its outline, a highlighter multiplied, a picture inside it, and — with no ground — a line cut behind its label',
        !!richGot && richGot.bad === 0 && richGot.shown && richGot.filters === 1 && richGot.clips >= 1 && richGot.blends >= 1 && richGot.images === 1 && richGot.masks === 1 && richGot.texts.includes('付箋のことば') && bluePng > 200 && richGot.blue > bluePng * 0.7 && richGot.blue < bluePng * 1.4
        && !/<path d="M0 0H[\d.]+V[\d.]+H0Z" fill="#ffffff"\/>/.test(richMade.svg.slice(0, 300)), JSON.stringify([richGot, bluePng, richMade.error]).slice(0, 600));
      if (shotDir && richMade.svg) fs.writeFileSync(path.join(shotDir, '3-export-rich.svg'), richMade.svg);
      const part2 = await svgOf(text, { only: ['data'] });
      const blurred = await js(`window.__konaiDebug.exportDrawing(${JSON.stringify(JSON.stringify(withBlur))}, { format: 'svg' })`);
      check('leftovers: an SVG of a part is that part; a drawing with a blur is refused in words (a blur is pixels), and so is a format there is not',
        part2.elements === 3 && part2.width < made.width * 0.7 && /blur.*\.png/.test(blurred.error ?? '') && /format must be png or svg/.test((await exp({ format: 'pdf' })).error ?? ''), JSON.stringify([part2.width, made.width, blurred.error]));
      // The app's own menu: a file with the mark is written where the user says.
      const svgOut = path.join(profile, 'menu-export.svg');
      const savedBefore = stub.nextSave;
      stub.nextSave = { canceled: false, filePath: svgOut };
      await exp({});
      await menuCmd('exportSvg');
      const menuSvg = fs.existsSync(svgOut) ? fs.readFileSync(svgOut, 'utf8') : '';
      stub.nextSave = savedBefore;
      check('leftovers: ファイル › SVG で書き出し writes the drawing on screen as an SVG where the user says', menuSvg.startsWith('<svg ') && menuSvg.includes('<!-- konai-draw export -->') && menuSvg.includes('>Web</text>'), menuSvg.slice(0, 200));
    }

    // The app opens a picture that carries its drawing — as a new drawing with no file — and says what it did.
    const carrying = path.join(profile, 'carrying.png'), plainPng = path.join(profile, 'plain-export.png');
    // The chunk is put in here by hand (as main.ts does when it exports): iTXt "konai-draw", compressed.
    const chunk = (type, data) => { const t = Buffer.concat([Buffer.from(type, 'latin1'), data]), len = Buffer.alloc(4), crc = Buffer.alloc(4); len.writeUInt32BE(data.length); crc.writeUInt32BE(zlib.crc32(t)); return Buffer.concat([len, t, crc]); };
    const base = png(part);
    const carriedChunk = chunk('iTXt', Buffer.concat([Buffer.from('konai-draw\0\x01\0\0\0', 'latin1'), zlib.deflateSync(Buffer.from(part.drawing, 'utf8'))]));
    fs.writeFileSync(carrying, Buffer.concat([base.subarray(0, base.length - 12), carriedChunk, base.subarray(base.length - 12)]));
    fs.writeFileSync(plainPng, base);
    await menuCmd('new');
    stub.nextOpen = { canceled: false, filePaths: [carrying] };
    await menuCmd('open');
    check('a PNG that carries its drawing opens as that drawing, with no file of its own', (await els()).map((e) => e.key).sort().join() === 'cache,data,db' && await js(`window.__konaiDebug.state.filePath`) === null);
    if (shotDir) { await sleep(400); fs.writeFileSync(path.join(shotDir, '2-png-opened-in-app.png'), (await wc.capturePage()).toPNG()); }
    await menuCmd('new');
    stub.nextOpen = { canceled: false, filePaths: [plainPng] };
    await menuCmd('open');
    check('a PNG that carries none is not opened, and the app says why', (await els()).length === 0 && /図が入っていません/.test(stub.lastErrorBox || ''), String(stub.lastErrorBox));
    stub.nextOpen = null;
    await menuCmd('new');
  }

  // ---- the app's own PNG export: marked and carrying its drawing, as the MCP server's export is ----
  if (part(4)) {
    stub.msgResponse = 1;
    await menuCmd('new');
    await key('Escape');
    const shotDir = process.env.KONAI_APP_PNG_SHOTS;
    const zlib = require('node:zlib');
    const carriedIn = (file) => { const b = fs.readFileSync(file); const at = b.indexOf(Buffer.from('iTXtkonai-draw\0\x01\0\0\0', 'latin1')); return at < 0 ? null : JSON.parse(zlib.inflateSync(b.subarray(at + 19, at + 4 + b.readUInt32BE(at - 4))).toString('utf8')); };
    const markedAs = (file) => fs.readFileSync(file).includes(Buffer.from('tEXtSoftware\0konai-draw', 'latin1'));
    const toastNow = () => js(`(() => { const t = document.getElementById('toast'); return t.hidden ? '' : t.textContent; })()`);
    const exportTo = async (file) => { fs.rmSync(file, { force: true }); stub.nextSave = { canceled: false, filePath: file }; await menuCmd('exportPng'); stub.nextSave = null; };
    const drawn = await js(`(() => { const r = window.__konaiDebug.applyOps([{ op: 'sequence', theme: 'pop', actors: [{ key: 'user', label: '利用者', shape: 'person' }, { key: 'web', label: 'Web' }, { key: 'api', label: 'API' }], messages: [{ from: 'user', to: 'web', label: '開く' }, { from: 'web', to: 'api', label: '認証' }, { from: 'api', to: 'web', label: '結果', kind: 'reply' }] }]); return JSON.parse(JSON.stringify(r)); })()`);
    if (!drawn.ok) throw new Error(`the drawing for the app's PNG checks was refused: ${drawn.error}`);
    await sleep(300);
    const count = (await els()).length;
    const appPng = path.join(profile, 'app-export.png');
    await exportTo(appPng);
    const inside = fs.existsSync(appPng) ? carriedIn(appPng) : null;
    const pic = fs.existsSync(appPng) ? nativeImage.createFromPath(appPng) : null;
    check('PNG で書き出し… writes a picture that still opens as a picture, marked as konai-draw\'s export', !!pic && !pic.isEmpty() && pic.getSize().width > 200 && markedAs(appPng), JSON.stringify(pic && pic.getSize()));
    check('the picture carries its drawing: every element, the paper, the theme and the kind it was made with', !!inside && inside.elements.length === count && inside.appState.theme === 'pop' && inside.appState.kinds?.[0]?.kind === 'sequence', JSON.stringify(inside && [inside.elements.length, count, inside.appState.theme]));
    check('nothing is said after an ordinary export', !(await toastNow()).includes('図を入れていません'));
    if (shotDir) fs.copyFileSync(appPng, path.join(shotDir, 'app-export.png'));

    // Opened again in the app: the drawing, as a new one with no file; given again, the kind goes on from it.
    await menuCmd('new');
    stub.nextOpen = { canceled: false, filePaths: [appPng] };
    await menuCmd('open');
    stub.nextOpen = null;
    check('開く with that picture opens its drawing again, with no file of its own', (await els()).length === count && await js(`window.__konaiDebug.state.filePath`) === null && await js(`window.__konaiDebug.state.kinds[0].kind`) === 'sequence'
      && (await toastNow()).includes('app-export.png に入っていた図を開きました'), await toastNow());
    if (shotDir) { await sleep(400); fs.writeFileSync(path.join(shotDir, 'app-export-opened-again.png'), (await wc.capturePage()).toPNG()); }

    // A drawing with a blur: the picture is marked (it may be written over) but carries no drawing (why is said in the window that asks: pngHolds.cjs).
    await js(`(() => { const d = window.__konaiDebug; d.select([]); })()`);
    const withBlur = JSON.parse(await js(`window.__konaiDebug.sceneText()`));
    withBlur.elements.push({ ...withBlur.elements[0], id: 'blurblurblurblur', key: undefined, type: 'blur', x: 0, y: 0, width: 60, height: 40, labels: undefined, groupIds: undefined });
    const blurFile = path.join(profile, 'with-blur.konai');
    fs.writeFileSync(blurFile, JSON.stringify(withBlur));
    stub.nextOpen = { canceled: false, filePaths: [blurFile] };
    await menuCmd('open');
    stub.nextOpen = null;
    const blurPng = path.join(profile, 'app-export-blur.png');
    await exportTo(blurPng);
    check('a drawing with a blur is exported marked but without its drawing', (await els()).some((e) => e.type === 'blur') && fs.existsSync(blurPng) && markedAs(blurPng) && carriedIn(blurPng) === null);
    if (shotDir) fs.copyFileSync(blurPng, path.join(shotDir, 'app-export-with-blur.png'));
    await menuCmd('new');
  }

  // ---- live sync, stage 1: the open drawing follows its file (changed here from outside, as an agent's server writes) ----
  if (part(4)) {
    stub.msgResponse = 1;
    await menuCmd('new');
    await key('Escape');
    const shotDir = process.env.KONAI_LIVE_SHOTS;
    const D = (expr) => js(`(() => { const d = window.__konaiDebug, s = d.state, live = s.live; return ${expr}; })()`);
    const by = async (k) => (await els()).find((e) => e.key === k);
    const noticeNow = () => js(`(() => { const n = document.getElementById('live-notice'); return n.hidden ? '' : document.getElementById('live-words').textContent; })()`);
    const toastNow = () => js(`(() => { const t = document.getElementById('toast'); return t.hidden ? '' : t.textContent; })()`);
    const dir = path.join(profile, 'live');
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir);
    const file = path.join(dir, 'arch.konai');
    /** Written as the MCP server writes: a temporary file, then a rename over the drawing. */
    const writeOver = (target, text) => { fs.writeFileSync(`${target}.tmp`, text); fs.renameSync(`${target}.tmp`, target); };
    const onDisk = () => JSON.parse(fs.readFileSync(file, 'utf8'));
    /**
     * The file changed from outside by `change` (of its parsed content); resolves when the app has taken it in (or not, within three seconds), with the time it took.
     * `held`: the person is busy and the change is to wait. It has arrived when it waits — how soon is up to the
     * system (a second where the folder cannot be watched) — and is then given a while in which it must not come in.
     */
    const outside = async (change, held = false) => {
      const doc = onDisk();
      change(doc);
      const taken = await D('live.taken');
      const t0 = Date.now();
      writeOver(file, JSON.stringify(doc, null, 2));
      while (Date.now() - t0 < 3000 && await D('live.taken') === taken && !(held && await D('!!live.waiting'))) await sleep(15);
      if (held) await sleep(400);
      return { ms: Date.now() - t0, took: await D('live.taken') !== taken };
    };
    const boxLike = (doc, k, key, dx, dy, label) => { const src = doc.elements.find((e) => e.key === k); doc.elements.push({ ...src, id: `${key}-id-0000000000`.slice(0, 16), key, x: src.x + dx, y: src.y + dy, labels: { center: label } }); };

    // A drawing made in the app and saved: from then on its file is followed.
    const made = await js(`(() => { const r = window.__konaiDebug.applyOps([{ op: 'diagram', layout: 'LR', nodes: [{ key: 'web', label: 'Web' }, { key: 'api', label: 'API' }, { key: 'db', label: 'DB', shape: 'cylinder' }], edges: [{ from: 'web', to: 'api' }, { from: 'api', to: 'db' }] }]); return JSON.parse(JSON.stringify(r)); })()`);
    if (!made.ok) throw new Error(`the drawing for live sync was refused: ${made.error}`);
    stub.nextSave = { canceled: false, filePath: file };
    await menuCmd('saveAs');
    stub.nextSave = null;
    // The drawing in the middle of the window (not under the toolbar).
    await js(`(() => { const d = window.__konaiDebug; d.state.view = { zoom: 1, scrollX: 320, scrollY: 300 }; window.dispatchEvent(new Event('resize')); })()`);
    await sleep(200);
    // This block looks at taking changes in; saving by itself (stage 2) is turned off for it, as a person may.
    await js(`window.__konaiDebug.state.live.autosave = false`);
    check('live: a drawing saved to a file follows that file from then on', await D('!!live.base && live.base.size === 5 && s.filePath') === file && await D('s.dirty') === false);

    // The file gains a box and a line and a box is renamed: taken in as it stands.
    await js(`(() => { const d = window.__konaiDebug; d.select([d.state.elements.find((e) => e.key === 'web').id]); window.__liveWeb = d.state.elements.find((e) => e.key === 'web'); window.__liveLine = d.state.elements.find((e) => e.key === 'web>api'); })()`);
    const viewBefore = await view(), selBefore = await D('[...s.selectedIds].join()');
    const first = await outside((doc) => { boxLike(doc, 'db', 'cache', 0, 160, 'Cache'); doc.elements.find((e) => e.key === 'db').labels.center = 'PostgreSQL'; });
    await sleep(150);
    check('live: a change of the file from outside comes into the open drawing by itself', first.took && (await els()).length === 6 && (await by('cache')).labels.center === 'Cache' && (await by('db')).labels.center === 'PostgreSQL', JSON.stringify(first));
    check('live: what did not change is the very object that was there (nothing is drawn anew)', await D(`s.elements.find((e) => e.key === 'web') === window.__liveWeb && s.elements.find((e) => e.key === 'web>api') === window.__liveLine`));
    check('live: the selection and the view stay as they were', await D('[...s.selectedIds].join()') === selBefore && JSON.stringify(await view()) === JSON.stringify(viewBefore), JSON.stringify([await view(), viewBefore]));
    check('live: what came in is lit and said in a line; the drawing is as saved as its file', await D('live.lit && live.lit.ids.size') === 2 && (await noticeNow()) === 'ファイルが更新されました：1 個を足し、1 個を直しました' && await D('s.dirty') === false
      && await D('JSON.stringify(live.last)').then((t) => { const l = JSON.parse(t); return l.added === 1 && l.changed === 1 && l.removed === 0 && l.conflicts === 0; }), await noticeNow());
    const litAt = await D('live.lit ? live.lit.at : null');
    if (shotDir) { await sleep(120); fs.writeFileSync(path.join(shotDir, '1-change-lit.png'), (await wc.capturePage()).toPNG()); }
    // How long the light stays is looked at by the page's own clock, from when it was lit to the first frame
    // without it: two and a half seconds, and a frame or two. (Waited for with ten seconds to spare, a light that
    // stays eight seconds went by unseen.) Three seconds on a busy machine too: the light goes by the clock, not by
    // how much work the page gets done, and only its last frame comes late (some 35 ms, five runs at once).
    const litFor = await js(`new Promise((ok) => { const live = window.__konaiDebug.state.live, at = ${JSON.stringify(litAt)}, end = performance.now() + 10000; const look = () => { if (live.lit === null) ok(performance.now() - at); else if (performance.now() > end) ok(null); else requestAnimationFrame(look); }; look(); })`);
    check('live: the light goes out by itself', typeof litAt === 'number' && litFor !== null && litFor < 3000, JSON.stringify({ litForMs: litFor === null ? 'still lit after 10 s' : Math.round(litFor) }));

    // One step of the history: undone and done again, and said.
    await key('z', ['control']); await sleep(300);
    check('live: the change from the file is one step: undo takes it away, and says what it was', (await els()).length === 5 && (await by('db')).labels.center === 'DB' && (await toastNow()) === 'ファイルからの変更を取り消しました', await toastNow());
    await key('y', ['control']); await sleep(300);
    check('live: redo brings it back', (await els()).length === 6 && (await by('db')).labels.center === 'PostgreSQL' && (await toastNow()) === 'ファイルからの変更をやり直しました', await toastNow());
    await menuCmd('save');

    // While the person drags, the change waits; when they let go, both stand: their move and the file's change.
    // (Grabbed by its top edge: an unfilled box is taken by its outline.)
    const web = await by('web');
    const at = await js(`(() => { const d = window.__konaiDebug, v = d.state.view; return [(${web.x + web.width / 2} + v.scrollX) * v.zoom, (${web.y + 1} + v.scrollY) * v.zoom]; })()`);
    await js(`window.__konaiDebug.select([])`);
    // A real drag reports the held button on every move (the app relies on that).
    const held = (x, y) => wc.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y), button: 'left', modifiers: ['leftButtonDown'] });
    await key('v');
    mouse('mouseMove', at[0], at[1]);
    mouse('mouseDown', at[0], at[1]); await sleep(60);
    held(at[0] - 30, at[1] + 20); await sleep(60);
    held(at[0] - 60, at[1] + 40); await sleep(60);
    const during = await outside((doc) => { doc.elements.find((e) => e.key === 'api').labels.center = 'Gateway'; }, true);
    check('live: while the person is dragging, a change of the file waits', !during.took && await D('!!live.waiting') && (await by('api')).labels.center === 'API');
    const midDrag = (await by('web')).x, modeNow = await D('d.state.tool + "/" + (window.__konaiDebug.action ? window.__konaiDebug.action.mode : "?")');
    const taken = await D('live.taken');
    mouse('mouseUp', at[0] - 60, at[1] + 40);
    for (let i = 0; i < 100 && await D('live.taken') === taken; i++) await sleep(20);
    await sleep(150);
    const moved = await by('web');
    check('live: when they let go it comes in, and their own move stays', (await by('api')).labels.center === 'Gateway' && Math.abs(moved.x - (web.x - 60)) < 3 && await D('s.dirty') === true, JSON.stringify([moved.x, web.x, midDrag, modeNow, at]));

    // Saving looks at the file first: a change made outside a moment ago is not written over.
    const doc = onDisk();
    boxLike(doc, 'db', 'queue', 0, -160, 'Queue');
    writeOver(file, JSON.stringify(doc, null, 2));
    await menuCmd('save');
    const saved = onDisk();
    check('live: saving takes in what the file holds first, then writes both — the person\'s move and the file\'s new box', saved.elements.some((e) => e.key === 'queue') && Math.abs(saved.elements.find((e) => e.key === 'web').x - moved.x) < 1 && !!(await by('queue')) && await D('s.dirty') === false);

    // Both changed one thing: the person's stays, and the line says so.
    await js(`window.__konaiDebug.applyOps([{ op: 'update', id: 'db', set: { label: '注文 DB' } }])`);
    const both = await outside((d2) => { d2.elements.find((e) => e.key === 'db').labels.center = 'MySQL'; d2.elements.find((e) => e.key === 'cache').labels.center = 'Redis'; });
    await sleep(150);
    check('live: what both changed stays the person\'s; the rest of the file\'s change comes in; the line says what was not taken', both.took && (await by('db')).labels.center === '注文 DB' && (await by('cache')).labels.center === 'Redis'
      && (await noticeNow()).includes('ファイルの変更のうち 1 個は、あなたが直した要素だったので取り込んでいません') && await D('live.conflicts.length') === 1 && await D('s.dirty') === true, await noticeNow());
    if (shotDir) { await sleep(120); fs.writeFileSync(path.join(shotDir, '1-conflict-kept.png'), (await wc.capturePage()).toPNG()); }
    await menuCmd('save');

    // Out of sight: the view does not move; a pointer leads there.
    const viewStill = await view();
    const far = await outside((d3) => { boxLike(d3, 'db', 'far', 6000, 3000, 'Far'); });
    await sleep(150);
    check('live: a change out of sight does not move the view; a pointer shows where', far.took && JSON.stringify(await view()) === JSON.stringify(viewStill) && await js(`!document.getElementById('live-pointer').hidden`));
    if (shotDir) { await sleep(120); fs.writeFileSync(path.join(shotDir, '1-out-of-sight-pointer.png'), (await wc.capturePage()).toPNG()); }
    // (The view slides there: by the tests' clock, a third of the way through it is between the two views.)
    // (What is shown at a time is drawn in the frame after the clock is set: waited for.)
    const liveClock = async (ms) => { await js(`(() => { const d = window.__konaiDebug; d.state.live.clock = ${ms}; window.dispatchEvent(new Event('resize')); })()`); await frames(); };
    // (A machine that asks for less motion — a Windows server does — would jump: the wish is set aside here.)
    await js(`window.__konaiDebug.state.live.osReduced = false`);
    await liveClock(1000);
    await click('#live-pointer'); await sleep(60);
    await liveClock(1100);
    const vMid = await view();
    await liveClock(1400);
    const farEl = await by('far'), v2 = await view();
    await liveClock(null);
    await js(`window.__konaiDebug.state.live.osReduced = null`);
    check('leftovers: the pointer (and 見る) slides the view there rather than jumping', vMid.scrollX < viewStill.scrollX - 100 && vMid.scrollX > v2.scrollX + 1 && await js(`window.__konaiDebug.state.live.viewTo`) === null, JSON.stringify([viewStill, vMid, v2]));
    check('live: the pointer brings it into view', (farEl.x + v2.scrollX) * v2.zoom > 0 && (farEl.x + v2.scrollX) * v2.zoom < 1280 && await js(`document.getElementById('live-pointer').hidden`));

    // Another file of the folder is nobody's business. (Nothing is to happen: the time a change takes to come in is given.)
    const countNow = (await els()).length;
    writeOver(path.join(dir, 'other.konai'), JSON.stringify(onDisk()));
    await sleep(600);
    check('live: another file of the same folder changes nothing', (await els()).length === countNow && await D('live.taken') === await D('live.taken'));

    // How long it takes: a small drawing, and a large one (2,000 boxes; then 20 pictures of half a megabyte each).
    const heldBefore1 = await heldUp();
    const times = [];
    for (let i = 0; i < 5; i++) { const t = await outside((d4) => { d4.elements.find((e) => e.key === 'api').labels.center = `API ${i}`; }); times.push(t.ms); await sleep(120); }
    const small = { toScreenMs: times.slice().sort((a, b) => a - b)[2], mergeMs: await D('live.last.ms'), elements: (await els()).length };
    const bigFile = path.join(dir, 'big.konai');
    const one = onDisk().elements.find((e) => e.key === 'api');
    const bigDoc = { type: 'konai-draw', version: 2, elements: Array.from({ length: 2000 }, (_, i) => ({ ...one, id: `big${String(i).padStart(13, '0')}`, key: `n${i}`, x: (i % 50) * 220, y: Math.floor(i / 50) * 110, labels: { center: `箱 ${i}` } })), appState: {} };
    fs.writeFileSync(bigFile, JSON.stringify(bigDoc));
    stub.nextOpen = { canceled: false, filePaths: [bigFile] };
    await menuCmd('open');
    stub.nextOpen = null;
    const bigTimes = [];
    // (How slow the page is just now is looked at before and after each of the five: what a busy machine does to
    // one of them is seen beside that one, not seconds away.)
    const heldBig = [await heldUp()];
    for (let i = 0; i < 5; i++) {
      const takenBig = await D('live.taken'), t0 = Date.now();
      const d5 = JSON.parse(fs.readFileSync(bigFile, 'utf8'));
      for (let k = 0; k < 10; k++) d5.elements.push({ ...one, id: `add${i}x${String(k).padStart(11, '0')}`, key: `a${i}-${k}`, x: k * 220, y: 4600 + i * 110, labels: { center: `追加 ${i}-${k}` } });
      const text = JSON.stringify(d5);
      const w0 = Date.now();
      writeOver(bigFile, text);
      while (Date.now() - w0 < 5000 && await D('live.taken') === takenBig) await sleep(15);
      const toScreen = Date.now() - w0, merge = await D('live.last.ms');
      await sleep(150);
      heldBig.push(await heldUp());
      bigTimes.push({ toScreen, merge, quietMerge: merge / Math.max(heldBig[i], heldBig[i + 1]) });
    }
    const middle = (list) => list.slice().sort((a, b) => a - b)[2];
    // quietMergeMs: the time on a quiet machine — each of the five over how slow the page was beside it (1 on a quiet one).
    const large = { toScreenMs: middle(bigTimes.map((t) => t.toScreen)), mergeMs: middle(bigTimes.map((t) => t.merge)), quietMergeMs: Math.round(middle(bigTimes.map((t) => t.quietMerge)) * 10) / 10, elements: (await els()).length };
    // Pictures: 20 of them, half a megabyte each (their bytes are not looked at again when only a box changes).
    const picDoc = JSON.parse(fs.readFileSync(bigFile, 'utf8'));
    picDoc.elements = picDoc.elements.slice(0, 200);
    picDoc.files = {};
    const blob = Buffer.alloc(380000, 7).toString('base64');
    for (let i = 0; i < 20; i++) { picDoc.files[`pic${i}`] = { mimeType: 'image/png', dataURL: `data:image/png;base64,${blob}` }; picDoc.elements.push({ ...one, id: `pic${String(i).padStart(13, '0')}`, key: `p${i}`, type: 'image', fileId: `pic${i}`, x: i * 120, y: -300, width: 100, height: 100, labels: undefined }); }
    const picFile = path.join(dir, 'pictures.konai');
    fs.writeFileSync(picFile, JSON.stringify(picDoc));
    stub.nextOpen = { canceled: false, filePaths: [picFile] };
    await menuCmd('open');
    stub.nextOpen = null;
    const picTimes = [];
    for (let i = 0; i < 3; i++) {
      const takenPic = await D('live.taken');
      const d6 = JSON.parse(fs.readFileSync(picFile, 'utf8'));
      d6.elements.find((e) => e.key === 'n0').labels.center = `変更 ${i}`;
      const w0 = Date.now();
      writeOver(picFile, JSON.stringify(d6));
      while (Date.now() - w0 < 5000 && await D('live.taken') === takenPic) await sleep(15);
      picTimes.push({ toScreen: Date.now() - w0, merge: await D('live.last.ms') });
      await sleep(150);
    }
    const pictures = { toScreenMs: picTimes.map((t) => t.toScreen).sort((a, b) => a - b)[1], mergeMs: picTimes.map((t) => t.merge).sort((a, b) => a - b)[1], megabytes: Math.round(fs.statSync(picFile).size / 1e5) / 10 };
    const timing = { small, large, pictures };
    console.log(`LIVE-TIMES ${JSON.stringify(timing)}`);
    if (shotDir) fs.writeFileSync(path.join(shotDir, 'times-stage1.json'), `${JSON.stringify(timing, null, 1)}\n`);
    // The limits are wide (this machine is often busy); the numbers themselves are kept with the samples.
    // They are times by the clock: on a machine busy with something else they are given as many times over as
    // the page is slower just now than on a quiet machine (1 on a quiet one: the limits as written. See heldUp
    // in wait.cjs).
    const held1 = Math.max(heldBefore1, await heldUp(), ...heldBig);
    check('live: a change is on screen within a second — a small drawing, 2,000 boxes, and 20 pictures', small.toScreenMs < 1000 * held1 && large.toScreenMs < 1500 * held1 && pictures.toScreenMs < 1500 * held1, JSON.stringify({ ...timing, heldUp: Math.round(held1 * 100) / 100 }));
    check('live: taking a change into 2,000 boxes holds the page for less than a fifth of a second', large.quietMergeMs < 200, JSON.stringify({ ...large, heldUp: heldBig.map((h) => Math.round(h * 100) / 100) }));

    // A drawing opened after it: the first one's file is followed no more.
    const keptCount = (await els()).length;
    writeOver(file, JSON.stringify({ ...onDisk(), elements: [] }));
    await sleep(700);
    check('live: the file of a drawing no longer open changes nothing', (await els()).length === keptCount && await D('s.filePath') === picFile);

    // An empty drawing's first elements are shown whole; the file gone is said, and the drawing stays.
    const emptyFile = path.join(dir, 'empty.konai');
    fs.writeFileSync(emptyFile, JSON.stringify({ type: 'konai-draw', version: 2, elements: [], appState: {} }));
    stub.nextOpen = { canceled: false, filePaths: [emptyFile] };
    await menuCmd('open');
    stub.nextOpen = null;
    const takenEmpty = await D('live.taken');
    writeOver(emptyFile, JSON.stringify({ type: 'konai-draw', version: 2, elements: [{ ...one, id: 'first00000000001', key: 'first', x: 9000, y: 7000, labels: { center: 'はじめ' } }], appState: {} }));
    await until('the change of the empty drawing\'s file to be taken in', async () => await D('live.taken') !== takenEmpty);
    // (The view goes there a moment after the change is taken in.)
    await soon('live: the first elements drawn into an empty drawing are brought into view', async () => { const v3 = await view(), firstEl = await by('first'); return !!firstEl && (firstEl.x + v3.scrollX) * v3.zoom > 0 && (firstEl.x + v3.scrollX) * v3.zoom < 1280 && (firstEl.y + v3.scrollY) * v3.zoom > 0 && (firstEl.y + v3.scrollY) * v3.zoom < 800; }, async () => JSON.stringify(await view()));
    fs.rmSync(emptyFile);
    for (let i = 0; i < 150 && !(await noticeNow()).includes('ファイルが見つかりません'); i++) await sleep(20);
    check('live: the file gone is said, the drawing stays, and it is followed no more', (await noticeNow()).includes('ファイルが見つかりません') && (await els()).length === 1 && await D('live.base') === null, await noticeNow());
    await click('#live-close'); await sleep(200);

    // A drawing being drawn, as an agent draws it: five steps a second apart, the screen kept four times a second.
    if (shotDir) {
      const drawFile = path.join(dir, 'drawn.konai');
      fs.writeFileSync(drawFile, JSON.stringify({ type: 'konai-draw', version: 2, elements: [], appState: {} }));
      stub.nextOpen = { canceled: false, filePaths: [drawFile] };
      await menuCmd('open');
      stub.nextOpen = null;
      const steps = [
        [{ op: 'diagram', layout: 'LR', nodes: [{ key: 'user', label: '利用者', shape: 'person' }, { key: 'lb', label: 'ロードバランサー' }], edges: [{ from: 'user', to: 'lb' }] }],
        [{ op: 'diagram', nodes: [{ key: 'app1', label: 'アプリ A' }, { key: 'app2', label: 'アプリ B' }], edges: [{ from: 'lb', to: 'app1' }, { from: 'lb', to: 'app2' }] }],
        [{ op: 'diagram', nodes: [{ key: 'db', label: 'データベース', shape: 'cylinder' }], edges: [{ from: 'app1', to: 'db' }, { from: 'app2', to: 'db' }] }],
        [{ op: 'diagram', nodes: [{ key: 'cache', label: 'キャッシュ', shape: 'cylinder' }], edges: [{ from: 'app1', to: 'cache' }, { from: 'app2', to: 'cache' }], groups: [{ key: 'apps', label: 'アプリ層', members: ['app1', 'app2'] }] }],
        [{ op: 'update', id: 'db', set: { style: 'accent' } }],
      ];
      // Each step is worked out in a second window's page? No: by the page's own operations on a copy, written to the file as the server would.
      let frame = 0;
      const snap = async () => { fs.writeFileSync(path.join(shotDir, `drawn-${String(frame++).padStart(2, '0')}.png`), (await wc.capturePage()).toPNG()); };
      let doc2 = { type: 'konai-draw', version: 2, elements: [], appState: {} };
      await snap();
      for (const ops of steps) {
        // The file's next state: the operations applied to what the file holds (not to the open drawing).
        const next = await js(`(() => { const d = window.__konaiDebug; const r = d.applyOpsTo(${JSON.stringify(JSON.stringify(doc2))}, ${JSON.stringify(ops)}); return r; })()`);
        if (!next) throw new Error('a step of the drawing could not be worked out');
        doc2 = JSON.parse(next);
        writeOver(drawFile, next);
        for (let i = 0; i < 4; i++) { await sleep(230); await snap(); }
      }
      const allIn = await js(`(() => { const d = window.__konaiDebug, v = d.state.view, c = document.getElementById('canvas'); return d.state.elements.every((e) => (e.x + v.scrollX) * v.zoom >= 0 && (e.x + e.width + v.scrollX) * v.zoom <= c.clientWidth && (e.y + v.scrollY) * v.zoom >= 0 && (e.y + e.height + v.scrollY) * v.zoom <= c.clientHeight); })()`);
      check('live: a drawing drawn in five steps from outside is on screen at the end, each step kept as pictures; while the person only watches, the whole of it stays in view', (await els()).length === doc2.elements.length && frame === 21 && allIn, `${frame} frames`);
    }
    stub.msgResponse = 1;
    await menuCmd('new');
  }

  // ---- live sync, stage 2: taking turns — linked, saved by itself, what is selected told, an agent's change named ----
  if (part(4)) {
    stub.msgResponse = 1;
    await menuCmd('new');
    await key('Escape');
    const shotDir = process.env.KONAI_LIVE_SHOTS;
    const crypto = require('node:crypto');
    const D = (expr) => js(`(() => { const d = window.__konaiDebug, s = d.state, live = s.live; return ${expr}; })()`);
    const by = async (k) => (await els()).find((e) => e.key === k);
    const noticeNow = () => js(`(() => { const n = document.getElementById('live-notice'); return n.hidden ? '' : document.getElementById('live-words').textContent; })()`);
    const toastNow = () => js(`(() => { const t = document.getElementById('toast'); return t.hidden ? '' : t.textContent; })()`);
    const dir = path.join(profile, 'live2');
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir);
    const file = path.join(dir, 'turns.konai');
    const stateFile = path.join(profile, 'live.json'), agentFile = path.join(profile, 'live-agent.json');
    const onDisk = () => JSON.parse(fs.readFileSync(file, 'utf8'));
    const lineOf = () => { try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')).drawings[0] ?? null; } catch { return null; } };
    // The same file, whichever way each names it (on Windows the temporary folder may be named by its short name).
    const sameFile = (a, b) => { if (a === b) return true; try { return !!a && !!b && fs.realpathSync.native(a) === fs.realpathSync.native(b); } catch { return false; } };
    /** The file changed as an agent's server changes it: written by a rename, its revision noted for the app. */
    const agent = async (change, wait = 3000) => {
      const doc = onDisk();
      change(doc);
      const text = JSON.stringify(doc, null, 2);
      fs.writeFileSync(agentFile, JSON.stringify({ version: 1, writes: [{ file, revision: crypto.createHash('sha256').update(text).digest('hex').slice(0, 12) }] }));
      const taken = await D('live.taken');
      fs.writeFileSync(`${file}.tmp`, text); fs.renameSync(`${file}.tmp`, file);
      const t0 = Date.now();
      while (Date.now() - t0 < wait && await D('live.taken') === taken) await sleep(15);
      await sleep(150);
      return await D('live.taken') !== taken;
    };
    const boxLike = (doc, k, key, dx, dy, label) => { const src = doc.elements.find((e) => e.key === k); doc.elements.push({ ...src, id: `${key}-id-0000000000`.slice(0, 16), key, x: src.x + dx, y: src.y + dy, labels: { center: label } }); };
    await js(`(() => { const d = window.__konaiDebug; d.state.live.autosave = true; d.state.view = { zoom: 1, scrollX: 320, scrollY: 300 }; window.dispatchEvent(new Event('resize')); })()`);
    const made = await js(`(() => { const r = window.__konaiDebug.applyOps([{ op: 'diagram', layout: 'LR', nodes: [{ key: 'web', label: 'Web' }, { key: 'api', label: 'API' }, { key: 'db', label: 'DB', shape: 'cylinder' }], edges: [{ from: 'web', to: 'api' }, { from: 'api', to: 'db' }] }]); return JSON.parse(JSON.stringify(r)); })()`);
    if (!made.ok) throw new Error(`the drawing for live sync was refused: ${made.error}`);
    stub.nextSave = { canceled: false, filePath: file };
    await menuCmd('saveAs');
    stub.nextSave = null;
    // (Told in a file the main process writes a moment after the save.)
    await until('the app to tell which drawing it has open', () => sameFile(lineOf()?.file, file));
    // Not linked is something that must not happen: there is nothing to wait for, so a fixed wait stays, and it is
    // looked at once after it (a drawing linked by its own save 0.4 s later went by unseen when this was waited for).
    await sleep(700);
    check('live: the app tells which drawing it has open; it is not linked until the file changes outside', sameFile(lineOf()?.file, file) && lineOf().selected.length === 0 && await D('live.linked') === false && await js(`document.getElementById('live-indicator').hidden`), JSON.stringify(lineOf()));

    // An agent's change: named as the AI's, and from then on the drawing is linked.
    const first = await agent((doc) => { boxLike(doc, 'db', 'cache', 0, 160, 'Cache'); });
    check('live: a change an agent\'s server wrote is said to be the AI\'s; the drawing is linked from then on', first && (await noticeNow()) === 'AI が 1 個を足しました' && await D('live.linked') === true
      && await js(`!document.getElementById('live-indicator').hidden && document.getElementById('live-indicator').textContent`) === '● つながっています', `${await noticeNow()} | ${await toastNow()}`);
    if (shotDir) { await sleep(120); fs.writeFileSync(path.join(shotDir, '2-linked-ai-change.png'), (await wc.capturePage()).toPNG()); }
    await key('z', ['control']); await sleep(300);
    check('live: undoing it says it was the AI\'s change', (await els()).length === 5 && (await toastNow()) === 'AI の変更を取り消しました', await toastNow());
    await key('y', ['control']); await sleep(300);

    // The person's change goes to the file by itself, a moment after they stop.
    // (What was undone and done again above is saved by itself too: that save is over before the change below is
    // made. A change made while it is on its way — on a busy machine — is written by a save of its own after it:
    // the saves counted below would then be two. What is changed while a save is written is looked at in saving.cjs.)
    await until('the save of what was done before to be over', async () => await D('s.dirty === false && live.saving === false'));
    // That save, too, is made once: one that follows it by itself must not happen, so a fixed wait stays, and the
    // saves are counted from after it. (Counted from at once, a second save 0.1 s later took the change below with
    // it, and the count came out right.)
    await sleep(400);
    const savesBefore = await D('live.saves');
    // (The change and its mark of unsaved in one go: the mark set a moment later — on a busy machine after the
    // save had begun — made the drawing unsaved again, and it was saved a second time.)
    await js(`(() => { const d = window.__konaiDebug; d.applyOps([{ op: 'update', id: 'web', set: { label: '画面' } }]); d.state.dirty = true; })()`);
    await until('the person\'s change to be saved by itself', async () => await D('live.saves') !== savesBefore);
    await until('the saved file to have the person\'s change', async () => onDisk().elements.find((e) => e.key === 'web').labels.center === '画面' && await D('s.dirty') === false);
    // Saved once, not twice: a second save must not happen, so a fixed wait stays and the count is looked at after it.
    await sleep(300);
    check('live: while linked, the person\'s change is saved to the file by itself', await D('live.saves') === savesBefore + 1 && onDisk().elements.find((e) => e.key === 'web').labels.center === '画面' && onDisk().elements.some((e) => e.key === 'cache') && await D('s.dirty') === false, JSON.stringify({ saves: await D('live.saves'), before: savesBefore }));

    // What is selected is told through the state file.
    await js(`(() => { const d = window.__konaiDebug; d.select(d.state.elements.filter((e) => e.key === 'api' || e.key === 'api>db').map((e) => e.id)); })()`);
    for (let i = 0; i < 60 && (lineOf()?.selected ?? []).length !== 2; i++) await sleep(50);
    await soon('live: what the person has selected is told to an agent\'s server, by key', async () => JSON.stringify(lineOf()?.selected) === '["api","api>db"]' && sameFile(lineOf().file, file) && Date.now() - lineOf().at < 5000, async () => JSON.stringify(lineOf()));

    // 右クリック → AI に渡す名前をコピー.
    clipboard.writeText('');
    const api = await by('api');
    const at = await js(`(() => { const v = window.__konaiDebug.state.view; return [(${api.x + api.width / 2} + v.scrollX) * v.zoom, (${api.y + 1} + v.scrollY) * v.zoom]; })()`);
    wc.sendInputEvent({ type: 'mouseDown', x: Math.round(at[0]), y: Math.round(at[1]), button: 'right', clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x: Math.round(at[0]), y: Math.round(at[1]), button: 'right', clickCount: 1 });
    await sleep(300);
    const offered = await js(`!!document.querySelector('[data-item="copyNames"]')`);
    if (offered) await click('[data-item="copyNames"]');
    for (let i = 0; i < 40 && !(await clipboard.readText()); i++) await sleep(50);
    check('live: AI に渡す名前をコピー puts the selected elements\' names and words on the clipboard', offered && (await clipboard.readText()) === 'api（API）, api>db' && (await toastNow()).includes('AI に渡す名前をコピーしました'), `${offered} ${await clipboard.readText()}`);
    await key('Escape');

    // Both changed one thing: the person's stays; AI の変更にする gives it to the file's side, as one step.
    await click('#live-indicator'); await sleep(150);
    await click('#live-autosave'); await sleep(150);
    check('live: 自動保存を止める turns the saving off, and the mark says so', await D('live.autosave') === false && await js(`document.getElementById('live-indicator').textContent`) === '● つながっています（自動保存なし）');
    await js(`window.__konaiDebug.applyOps([{ op: 'update', id: 'db', set: { label: '注文 DB' } }])`);
    await js(`window.__konaiDebug.state.dirty = true`);
    await sleep(1600);
    check('live: with the saving off, the person\'s change stays in the app', onDisk().elements.find((e) => e.key === 'db').labels.center === 'DB' && await D('s.dirty') === true);
    const both = await agent((doc) => { doc.elements.find((e) => e.key === 'db').labels.center = 'MySQL'; });
    check('live: what both changed stays the person\'s, and the line offers to take the AI\'s', both && (await by('db')).labels.center === '注文 DB' && (await noticeNow()) === 'AI の変更 1 個は、あなたが直した要素だったので取り込んでいません'
      && await js(`!document.getElementById('live-theirs').hidden && document.getElementById('live-theirs').textContent`) === 'AI の変更にする', await noticeNow());
    if (shotDir) { await sleep(120); fs.writeFileSync(path.join(shotDir, '2-conflict-offer.png'), (await wc.capturePage()).toPNG()); }
    await click('#live-theirs'); await sleep(300);
    check('live: AI の変更にする takes the AI\'s for it; undo brings the person\'s back', (await by('db')).labels.center === 'MySQL' && await js(`document.getElementById('live-notice').hidden`) && await D('live.conflicts.length') === 0);
    await key('z', ['control']); await sleep(300);
    check('live: …and that too is one step', (await by('db')).labels.center === '注文 DB');
    await key('y', ['control']); await sleep(300);

    // つながりを切る: the file is followed no more, and the app says nothing is open.
    await click('#live-indicator'); await sleep(150);
    await click('#live-cut'); await sleep(400);
    const countCut = (await els()).length;
    const after = await agent((doc) => { boxLike(doc, 'db', 'late', 0, -160, 'Late'); }, 800);
    check('live: つながりを切る ends it: a later change of the file is not taken, and the app\'s line is gone', !after && (await els()).length === countCut && await D('live.linked') === false && await js(`document.getElementById('live-indicator').hidden`) && lineOf() === null, JSON.stringify(lineOf()));
    stub.msgResponse = 1;
    await menuCmd('new');
  }

  // ---- live sync, stage 3: how it feels — what merely moved, the wait said, appearing in turn, sliding, following ----
  if (part(4)) {
    stub.msgResponse = 1;
    await menuCmd('new');
    await key('Escape');
    const shotDir = process.env.KONAI_POLISH_SHOTS;
    const crypto = require('node:crypto');
    const D = (expr) => js(`(() => { const d = window.__konaiDebug, s = d.state, live = s.live; return ${expr}; })()`);
    // What a change looks like depends on how long ago the person touched the app (a change within two seconds of
    // a touch is shown shorter; the view goes after one only three seconds after). The checks below are of a
    // person who has not touched it for a while: that is said to the app here, in place of waiting those seconds
    // by the clock each time (some forty seconds in all). Said as just over the limit — touched 2.2 s ago where
    // two seconds is the limit, 3.1 s where three is — not as long ago: a limit grown longer (a show that stays
    // short for a minute, a view that waits a minute to follow) then fails the checks, as it did when they waited.
    const untouchedFor = (ms) => D(`(live.touched = performance.now() - ${ms}, true)`);
    const by = async (k) => (await els()).find((e) => e.key === k);
    const noticeNow = () => js(`(() => { const n = document.getElementById('live-notice'); return n.hidden ? '' : document.getElementById('live-words').textContent; })()`);
    const dir = path.join(profile, 'live3');
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir);
    const file = path.join(dir, 'feel.konai');
    const agentFile = path.join(profile, 'live-agent.json');
    const onDisk = () => JSON.parse(fs.readFileSync(file, 'utf8'));
    /**
     * The file changed as an agent's server changes it; resolves when the app has taken it in (or not, within three
     * seconds). `held`: the change is to wait — resolves a while after it has arrived and waits (see `outside` above).
     */
    const agent = async (change, held = false) => {
      const doc = typeof change === 'string' ? JSON.parse(change) : onDisk();
      if (typeof change !== 'string') change(doc);
      const text = JSON.stringify(doc, null, 2);
      fs.writeFileSync(agentFile, JSON.stringify({ version: 1, writes: [{ file, revision: crypto.createHash('sha256').update(text).digest('hex').slice(0, 12) }] }));
      const taken = await D('live.taken');
      fs.writeFileSync(`${file}.tmp`, text); fs.renameSync(`${file}.tmp`, file);
      const t0 = Date.now();
      while (Date.now() - t0 < 3000 && await D('live.taken') === taken && !(held && await D('!!live.waiting'))) await sleep(15);
      await sleep(held ? 400 : 120);
      return await D('live.taken') !== taken;
    };
    /** The file's next state worked out by operations on what the file holds (as a server would), then written. */
    const agentOps = async (ops, held = false) => {
      const next = await js(`window.__konaiDebug.applyOpsTo(${JSON.stringify(fs.readFileSync(file, 'utf8'))}, ${JSON.stringify(ops)})`);
      if (!next) throw new Error('the agent\'s operations were refused');
      return agent(next, held);
    };
    const boxLike = (doc, k, key, dx, dy, label) => { const src = doc.elements.find((e) => e.key === k); doc.elements.push({ ...src, id: `${key}-id-0000000000`.slice(0, 16), key, x: src.x + dx, y: src.y + dy, labels: { center: label } }); };
    // The tests' clock: what is shown at a time can be looked at, whatever the machine's pace.
    // What is shown at a time is drawn in the frame after the clock is set: waited for (two frames of the page).
    const clock = async (ms) => { await js(`(() => { const d = window.__konaiDebug; d.state.live.clock = ${ms}; window.dispatchEvent(new Event('resize')); })()`); await frames(); };
    await js(`(() => { const d = window.__konaiDebug; d.state.live.autosave = false; d.state.live.clock = 0; d.state.live.osReduced = false; d.state.livePrefs = { motion: 'auto', reveal: true, follow: true, pinned: false }; d.state.view = { zoom: 1, scrollX: 320, scrollY: 300 }; window.dispatchEvent(new Event('resize')); })()`);
    const made = await js(`(() => { const r = window.__konaiDebug.applyOps([{ op: 'diagram', layout: 'LR', nodes: [{ key: 'web', label: 'Web' }, { key: 'api', label: 'API' }, { key: 'db', label: 'DB', shape: 'cylinder' }], edges: [{ from: 'web', to: 'api' }, { from: 'api', to: 'db' }] }]); return JSON.parse(JSON.stringify(r)); })()`);
    if (!made.ok) throw new Error(`the drawing for live sync was refused: ${made.error}`);
    stub.nextSave = { canceled: false, filePath: file };
    await menuCmd('saveAs');
    stub.nextSave = null;

    // 3-1: what merely moved is neither lit nor counted.
    await agent((doc) => { doc.elements.find((e) => e.key === 'web').x -= 120; boxLike(doc, 'db', 'cache', 0, 160, 'Cache'); });
    check('polish: a box that merely moved is not lit and not counted — the line names what was added', (await noticeNow()) === 'AI が 1 個を足しました' && await D('live.lit.ids.size') === 1 && await D('live.last.moved') === 1 && await D('live.last.changed') === 0, await noticeNow());
    await agent((doc) => { doc.elements.find((e) => e.key === 'api').y += 90; doc.elements.find((e) => e.key === 'db').y += 90; });
    check('polish: a change that only moves things says so, and lights nothing', (await noticeNow()) === 'AI が 2 個を動かしました' && await D('live.lit.ids.size') === 0, await noticeNow());
    await click('#live-close'); await sleep(100);
    await agent((doc) => { doc.elements.find((e) => e.key === 'api').x += 2; });
    check('polish: a move too small to see is taken in and not spoken of', (await noticeNow()) === '' && await D('live.last.moved') === 0 && await D('live.lit.ids.size') === 0, await noticeNow());

    // 3-1: a change that waits while the person types is said after a while, and can be taken in at a press.
    await key('t'); await sleep(150);
    await clickAt(700, 620); await sleep(150);
    await js(`(() => { const t = document.getElementById('text-editor'); t.value = '書きかけ'; t.dispatchEvent(new Event('input')); })()`); await sleep(200);
    await clock(1000);
    const waiting = await agent((doc) => { doc.elements.find((e) => e.key === 'web').labels.center = '画面'; }, true);
    check('polish: while the person types, a change waits, and nothing is said at first', !waiting && await D('!!live.waiting') && (await noticeNow()) === '' && (await by('web')).labels.center === 'Web');
    // (The page looks at its clock a few times a second: what it says then is waited for.)
    await clock(2600);
    await soon('polish: after a second and a half the wait is said (below, away from what is typed), and the mark says it waits', async () => (await noticeNow()) === 'AI の変更が待っています（操作を終えると取り込みます）' && await js(`document.getElementById('live-indicator').textContent`) === '● つながっています（自動保存なし）（待ち）'
      && await js(`document.getElementById('live-now').hidden`) && await D('!!d.state.live.waiting'), async () => `${await noticeNow()} | ${await js(`document.getElementById('live-indicator').textContent`)}`);
    if (shotDir) { await sleep(150); fs.writeFileSync(path.join(shotDir, '3-1-change-waits.png'), (await wc.capturePage()).toPNG()); }
    await clock(11200);
    await soon('polish: after ten seconds 今すぐ取り込む is offered', async () => await js(`!document.getElementById('live-now').hidden`));
    await click('#live-now'); await sleep(500);
    check('polish: 今すぐ取り込む keeps what was typed, takes the change in at once, and the mark is as before', (await els()).some((e) => e.type === 'text' && e.text === '書きかけ') && (await by('web')).labels.center === '画面' && await D('live.last.waited') === true
      && await js(`document.getElementById('live-indicator').textContent`) === '● つながっています（自動保存なし）' && await js(`document.getElementById('live-now').hidden`), JSON.stringify(await D('JSON.stringify(live.last)')));
    await key('v'); await key('Escape');
    // 3-2: what was added appears in turn — a show over the drawing, never in it.
    const shown = () => js(`JSON.parse(JSON.stringify(window.__konaiDebug.presented()))`);
    const seen = async (k) => (await shown()).find((e) => e.key === k);
    const countBefore = (await els()).length;
    // (The person has not touched anything for a while: the show takes its full time.)
    await untouchedFor(2200);
    await clock(20000);
    await agentOps([{ op: 'diagram', layout: 'keep', nodes: [{ key: 'mail', label: 'メール' }, { key: 'queue', label: 'キュー' }], edges: [{ from: 'api', to: 'queue' }, { from: 'queue', to: 'mail' }] }]);
    const motion = JSON.parse(await D('JSON.stringify(live.motion)'));
    const drawingText = await js(`window.__konaiDebug.sceneText()`);
    check('polish: a change with added elements starts a show; the drawing itself holds all of it from the start', !!motion && motion.appearing === 4 && motion.total > 150 && motion.total <= 1200 && (await els()).length === countBefore + 4
      && JSON.parse(drawingText).elements.length === countBefore + 4 && (await shown()).length === countBefore, JSON.stringify([motion, (await shown()).length, countBefore]));
    const order = [];
    for (let t = 0; t <= motion.total + 20; t += 20) { await clock(20000 + t); const now = await shown(); order.push({ t, n: now.length, faint: now.filter((e) => e.opacity < 100).map((e) => e.key) }); }
    const firstAt = (k) => order.find((o) => o.faint.includes(k))?.t ?? -1;
    check('polish: they appear one after another, each growing from faint to full — boxes along the flow, a line after both its ends; all are there within the time said', order[0].n === countBefore && order.at(-1).n === countBefore + 4 && order.at(-1).faint.length === 0
      && order.every((o, i) => i === 0 || o.n >= order[i - 1].n) && firstAt('queue') !== firstAt('mail') && Math.min(firstAt('queue'), firstAt('mail')) <= 20 && firstAt('api>queue') > firstAt('queue') && firstAt('queue>mail') > Math.max(firstAt('mail'), firstAt('queue')), JSON.stringify(order.map((o) => [o.t, o.n, o.faint.join('+')])));
    check('polish: the show over, nothing more is in motion and every element is drawn as it is', await D('live.motion') === null && (await shown()).every((e) => e.opacity === 100));
    /** A show kept as pictures: the screen at every 50 ms of the clock from `from`, as `<name>-NN.png`. */
    const film = async (name, from, total) => {
      if (!shotDir) return;
      for (let t = 0, n = 0; t <= total + 50; t += 50, n++) { await clock(from + t); await sleep(60); fs.writeFileSync(path.join(shotDir, `${name}-${String(n).padStart(2, '0')}.png`), (await wc.capturePage()).toPNG()); }
    };
    await untouchedFor(2200);
    await clock(24000);
    await agentOps([{ op: 'diagram', layout: 'keep', nodes: [{ key: 'f1', label: '検索' }, { key: 'f2', label: '索引' }, { key: 'f3', label: '集計' }], edges: [{ from: 'api', to: 'f1' }, { from: 'f1', to: 'f2' }, { from: 'f2', to: 'f3' }] }]);
    await film('3-2-appearing', 24000, JSON.parse(await D('JSON.stringify(live.motion)'))?.total ?? 600);
    await clock(26000);
    // The person's touch ends the show at once; what they then take hold of is where it will be.
    await clock(30000);
    await agentOps([{ op: 'diagram', layout: 'keep', nodes: [{ key: 'log', label: 'ログ' }], edges: [{ from: 'api', to: 'log' }] }]);
    await clock(30010);
    const midShow = (await shown()).length, allNow = (await els()).length;
    mouse('mouseMove', 1100, 700); mouse('mouseDown', 1100, 700); mouse('mouseUp', 1100, 700); await sleep(200);
    check('polish: a press of the person ends the show at once', midShow < allNow && await D('live.motion') === null && (await shown()).length === allNow, `${midShow} ${allNow}`);
    // The next change ends the show before it and begins its own.
    await untouchedFor(2200);
    await clock(40000);
    await agentOps([{ op: 'diagram', layout: 'keep', nodes: [{ key: 'm1', label: '監視' }], edges: [{ from: 'log', to: 'm1' }] }]);
    await clock(40010);
    await agentOps([{ op: 'diagram', layout: 'keep', nodes: [{ key: 'm2', label: '通知' }], edges: [{ from: 'm1', to: 'm2' }] }]);
    check('polish: the next change ends the show before it: what that one added is there, and the new one\'s show begins', !!(await seen('m1')) && (await seen('m1')).opacity === 100 && !(await seen('m2')) && await D('live.motion.appearing') === 2, JSON.stringify(await D('JSON.stringify(live.motion)')));
    await clock(42000);
    // A change that had to wait comes in at once, without show.
    await key('t'); await sleep(150);
    await clickAt(1180, 150);
    // (The text box opens a moment after the click, in a task of its own: typed into before that, the letter went nowhere.)
    await until('the text box to open', `(() => { const t = document.getElementById('text-editor'); return !t.hidden && document.activeElement === t && !t.classList.contains('standby'); })()`);
    await js(`(() => { const t = document.getElementById('text-editor'); t.value = 'x'; t.dispatchEvent(new Event('input')); })()`);
    await agentOps([{ op: 'diagram', layout: 'keep', nodes: [{ key: 'w1', label: '待った' }], edges: [{ from: 'm2', to: 'w1' }] }], true);
    await key('Escape');
    await soon('polish: a change that waited for the person comes in at once, without show', async () => !!(await by('w1')) && await D('live.motion') === null && await D('live.last.waited') === true, async () => JSON.stringify([!!(await by('w1')), await D('JSON.stringify(live.motion)'), await D('JSON.stringify(live.last)'), await D('!!live.waiting'), await D('!!d.state.live.waiting')]));
    await key('v');
    // Less motion: by the app's own setting, and by the system's wish.
    await js(`(() => { const d = window.__konaiDebug; d.state.livePrefs = { ...d.state.livePrefs, motion: 'off' }; })()`);
    await untouchedFor(2200);
    await clock(50000);
    await agentOps([{ op: 'diagram', layout: 'keep', nodes: [{ key: 'q1', label: '静か' }], edges: [{ from: 'w1', to: 'q1' }] }]);
    check('polish: with 動き off the change is there at once — still lit and said', await D('live.motion') === null && !!(await seen('q1')) && await D('live.lit.ids.size') === 2 && (await noticeNow()) === 'AI が 2 個を足しました', await noticeNow());
    await js(`(() => { const d = window.__konaiDebug; d.state.livePrefs = { ...d.state.livePrefs, motion: 'auto' }; d.state.live.osReduced = true; })()`);
    await clock(52000);
    await agentOps([{ op: 'diagram', layout: 'keep', nodes: [{ key: 'q2', label: 'OS' }], edges: [{ from: 'q1', to: 'q2' }] }]);
    check('polish: with 動き on 自動 the system\'s wish for less motion is followed', await D('live.motion') === null && !!(await seen('q2')));
    await js(`(() => { const d = window.__konaiDebug; d.state.live.osReduced = false; d.state.livePrefs = { ...d.state.livePrefs, reveal: false }; })()`);
    await clock(54000);
    await agentOps([{ op: 'diagram', layout: 'keep', nodes: [{ key: 'q3', label: '一度に' }], edges: [{ from: 'q2', to: 'q3' }] }]);
    check('polish: with 変更を順に見せる off the change is there at once', await D('live.motion') === null && !!(await seen('q3')));
    await js(`(() => { const d = window.__konaiDebug; d.state.livePrefs = { ...d.state.livePrefs, reveal: true }; })()`);
    // The settings: 既定 → 動き, kept in the preferences.
    await click('#more-button'); await sleep(250);
    await click('#more-menu [data-item="settings"]'); await sleep(500);
    await click('#settings-tabs [data-tab="defaults"]'); await sleep(300);
    await js(`(() => { const s = document.getElementById('settings-motion'); s.value = 'off'; s.dispatchEvent(new Event('change', { bubbles: true })); document.getElementById('settings-live-reveal').click(); })()`);
    await sleep(500);
    // The file may be mid-write when it is read: read again until it parses.
    const readPrefs = async () => { for (let i = 0; ; i++) { try { return (await prefsWritten()); } catch (err) { if (i > 20) throw err; await sleep(50); } } };
    const kept = (await readPrefs()).live;
    check('polish: 設定 → 既定 has 動き, 変更を順に見せる and 変更を追って視点を動かす; what is chosen is kept in the preferences', JSON.stringify(kept) === '{"motion":"off","reveal":false,"follow":true,"pinned":false}' && await D('s.livePrefs.motion') === 'off'
      && await js(`!!document.getElementById('settings-live-follow')`), JSON.stringify(kept));
    if (shotDir) { await sleep(200); fs.writeFileSync(path.join(shotDir, '3-2-settings-motion.png'), (await wc.capturePage()).toPNG()); }
    await js(`(() => { const s = document.getElementById('settings-motion'); s.value = 'auto'; s.dispatchEvent(new Event('change', { bubbles: true })); document.getElementById('settings-live-reveal').click(); })()`);
    await sleep(300);
    await click('#settings-close'); await sleep(300);
    // ---- 3-3: what merely moved slides to its place ----
    const near = (a, b, by = 1.5) => Math.abs(a - b) <= by;
    const placeNow = async (k) => { const e = await seen(k); return e ? { x: e.x, y: e.y } : null; };
    const webLine = await D(`(() => { const w = s.elements.find((e) => e.key === 'web'); return s.elements.find((e) => e.startBinding?.elementId === w.id || e.endBinding?.elementId === w.id)?.id ?? null; })()`);
    const lineNow = async () => (await shown()).find((e) => e.id === webLine);
    await untouchedFor(2200);
    await clock(60000);
    const web0 = await by('web'), line0 = await lineNow();
    await agentOps([{ op: 'move', ids: ['web'], dx: 0, dy: 200 }]);
    const slide = JSON.parse(await D('JSON.stringify(live.motion)'));
    const atStart = await placeNow('web');
    await clock(60080);
    const onWay = await placeNow('web'), lineOnWay = await lineNow();
    check('polish: a box that merely moved slides — it starts where it stood, is most of the way after a third of 240 ms, and its line comes with it',
      slide?.moving === 1 && slide?.appearing === 0 && slide?.total === 240 && near(atStart.y, web0.y) && onWay.y > web0.y + 100 && onWay.y < web0.y + 199
      && !!webLine && !!line0 && !!lineOnWay && (Math.abs(lineOnWay.y - line0.y) > 20 || Math.abs(lineOnWay.height - line0.height) > 20) && (await by('web')).y === web0.y + 200,
      JSON.stringify([slide, web0.y, atStart, onWay, line0, lineOnWay]));
    check('polish: a move is said as a move and is not lit', (await noticeNow()) === 'AI が 1 個を動かしました' && await D('live.lit.ids.size') === 0, await noticeNow());
    await clock(60250);
    check('polish: after 240 ms the box stands in its place and the show is over', await D('live.motion') === null && near((await placeNow('web')).y, web0.y + 200, 0.01));
    // The next change while one slides: the box goes on from where it is shown — whether the next change moves it again or not.
    await untouchedFor(2200);
    await clock(62000);
    await agentOps([{ op: 'move', ids: ['web'], dx: 0, dy: -200 }]);
    await film('3-3-sliding', 62000, 240);
    await clock(64000);
    await untouchedFor(2200);
    await clock(64100);
    await agentOps([{ op: 'move', ids: ['web'], dx: 0, dy: 200 }]);
    await clock(64180);
    const mid1 = await placeNow('web');
    await agentOps([{ op: 'move', ids: ['web'], dx: 300, dy: 0 }]);
    const mid2 = await placeNow('web'), again = JSON.parse(await D('JSON.stringify(live.motion)'));
    check('polish: moved again while it slides, the box goes on from where it is shown', again?.moving === 1 && near(mid2.x, mid1.x) && near(mid2.y, mid1.y) && mid1.y > web0.y + 50 && (await by('web')).x === web0.x + 300, JSON.stringify([mid1, mid2, again]));
    await clock(64260);
    const mid3 = await placeNow('web');
    await agentOps([{ op: 'diagram', layout: 'keep', nodes: [{ key: 's1', label: '滑る間に' }], edges: [{ from: 'q3', to: 's1' }] }]);
    const mid4 = await placeNow('web'), both = JSON.parse(await D('JSON.stringify(live.motion)'));
    check('polish: a change of something else while it slides does not make it jump; the slide comes first, then what was added appears', both?.moving === 1 && both?.appearing === 2 && near(mid4.x, mid3.x) && near(mid4.y, mid3.y)
      && mid3.x > web0.x + 150 && mid3.x < web0.x + 299.5 && both.total >= 240 + 120 && !(await seen('s1')), JSON.stringify([mid3, mid4, both]));
    await clock(64260 + 230); await sleep(60);
    const before240 = !(await seen('s1'));
    await clock(64260 + 300); await sleep(60);
    const s1in = await seen('s1');
    check('polish: what was added waits for the slide (240 ms), then appears', before240 && !!s1in && s1in.opacity > 0 && s1in.opacity < 100 && near((await placeNow('web')).x, web0.x + 300, 0.01), JSON.stringify([before240, s1in]));
    // A touch ends a slide too.
    await clock(66000);
    await untouchedFor(2200);
    await agentOps([{ op: 'move', ids: ['web'], dx: -300, dy: -200 }]);
    const sliding = (await D('live.motion.moving')) === 1;
    await wc.sendInputEvent({ type: 'mouseDown', x: 1180, y: 150, button: 'left', clickCount: 1 }); await wc.sendInputEvent({ type: 'mouseUp', x: 1180, y: 150, button: 'left', clickCount: 1 }); await sleep(150);
    const stood = await placeNow('web');
    check('polish: a press ends the slide — the box stands in its place', sliding && await D('live.motion') === null && near(stood.x, web0.x, 0.01) && near(stood.y, web0.y, 0.01), JSON.stringify([sliding, stood, web0.x, web0.y]));
    await key('Escape'); await sleep(100);
    // No slide: with less motion, out of sight at both ends, and a move one would not see.
    await js(`(() => { const d = window.__konaiDebug; d.state.livePrefs = { ...d.state.livePrefs, motion: 'off' }; })()`);
    await untouchedFor(2200);
    await clock(68000);
    await agentOps([{ op: 'move', ids: ['web'], dx: 0, dy: 120 }]);
    check('polish: with 動き off a moved box stands in its place at once', await D('live.motion') === null && near((await placeNow('web')).y, web0.y + 120, 0.01) && (await noticeNow()) === 'AI が 1 個を動かしました', await noticeNow());
    await js(`(() => { const d = window.__konaiDebug; d.state.livePrefs = { ...d.state.livePrefs, motion: 'auto' }; })()`);
    const viewWas = await D('JSON.stringify(s.view)');
    await js(`(() => { const d = window.__konaiDebug; d.state.view = { ...d.state.view, scrollX: d.state.view.scrollX - 30000 }; d.requestDraw?.(); window.dispatchEvent(new Event('resize')); })()`);
    await clock(70000);
    await agentOps([{ op: 'move', ids: ['web'], dx: 0, dy: -120 }]);
    check('polish: what moved out of sight is not slid (nothing would be seen)', await D('live.motion') === null && await D('live.last.moved') === 1, await D('JSON.stringify([live.motion, live.last])'));
    await js(`(() => { const d = window.__konaiDebug; d.state.view = ${viewWas}; window.dispatchEvent(new Event('resize')); })()`);
    await sleep(200);
    // ---- leftovers: the frame of a selected element slides with it; what moved and was reworded slides too ----
    await untouchedFor(2200);
    await clock(71000);
    const webS = await by('web');
    // (The frame shown is kept when the page draws: looked at after it has.)
    await js(`window.__konaiDebug.select([${JSON.stringify(webS.id)}])`); await frames();
    const frame0 = await js(`window.__konaiDebug.frameShown()`);
    await agentOps([{ op: 'move', ids: ['web'], dx: 0, dy: 160 }]);
    await clock(71060);
    const frameMid = await js(`window.__konaiDebug.frameShown()`), webMid = await placeNow('web');
    check('leftovers: while a selected box slides its selection frame is where the box is shown, not where it will stand',
      !!frame0 && !!frameMid && near(frameMid.y - frame0.y, webMid.y - webS.y, 1) && webMid.y > webS.y + 40 && webMid.y < webS.y + 159, JSON.stringify([frame0, frameMid, webS.y, webMid]));
    await clock(71300);
    const frameEnd = await js(`window.__konaiDebug.frameShown()`);
    check('leftovers: after the slide the frame stands round the box in its place', near(frameEnd.y - frame0.y, 160, 0.5) && await D('live.motion') === null, JSON.stringify(frameEnd));
    await key('Escape'); await sleep(100);
    await untouchedFor(2200);
    await clock(72000);
    await agentOps([{ op: 'update', id: 'web', set: { label: 'Web（新しい名前）', y: webS.y } }]);
    const carriedShow = JSON.parse(await D('JSON.stringify(live.motion)')), carried0 = await placeNow('web');
    await clock(72080);
    const carriedMid = await placeNow('web');
    check('leftovers: a box that moved and was reworded slides to its place too — said and lit as reworked',
      carriedShow?.moving === 1 && near(carried0.y, webS.y + 160, 2) && carriedMid.y < webS.y + 60 && carriedMid.y > webS.y + 0.5 && (await noticeNow()) === 'AI が 1 個を直しました' && await D('live.lit.ids.size') === 1,
      JSON.stringify([carriedShow, carried0, carriedMid, await noticeNow()]));
    await clock(72300);
    check('leftovers: it stands in its place when the slide is over', await D('live.motion') === null && near((await placeNow('web')).y, webS.y, 0.01));
    await agentOps([{ op: 'update', id: 'web', set: { label: 'Web' } }]);
    await sleep(300);
    // ---- 3-4: the view after a change — watching, 追いかける, off ----
    const viewNow = async () => JSON.parse(await D('JSON.stringify(s.view)'));
    const sameView = (a, b) => near(a.zoom, b.zoom, 1e-6) && near(a.scrollX, b.scrollX, 0.01) && near(a.scrollY, b.scrollY, 0.01);
    /** Where the middle of an element is on the screen, as a share of the window (0.5, 0.5: the middle). */
    const onScreen = async (k) => { const e = await by(k), v = await viewNow(); const size = await js(`[window.innerWidth, window.innerHeight]`); return [(e.x + e.width / 2 + v.scrollX) * v.zoom / size[0], (e.y + e.height / 2 + v.scrollY) * v.zoom / size[1]]; };
    const inMiddle = (p) => near(p[0], 0.5, 0.06) && near(p[1], 0.5, 0.08);
    const pointerShown = () => js(`!document.getElementById('live-pointer').hidden`);
    const farBox = (k, x, y, label) => ({ op: 'create', element: { type: 'rectangle', key: k, x, y, width: 160, height: 80, labels: { center: label } } });
    // Off (the person moved the view long ago): a change out of sight is pointed at, the view stays.
    await untouchedFor(3100);
    await clock(80000);
    const v0 = await viewNow();
    await agentOps([farBox('far0', 6000, 200, '遠く 0')]);
    check('polish: without 追いかける the view stays and a change out of sight is pointed at', sameView(await viewNow(), v0) && await D('live.follow') === 'off' && await D('live.viewTo') === null && await pointerShown()
      && await js(`document.getElementById('live-eye').hidden && document.getElementById('live-follow').textContent === '変更を追いかける'`), await D('JSON.stringify([live.follow, live.viewTo])'));
    // 追いかける: switched on in the mark's menu; an eye beside the mark; kept in the preferences.
    await click('#live-indicator'); await sleep(250);
    await click('#live-follow'); await sleep(500);
    check('polish: 追いかける is switched on in the mark\'s menu — an eye in the mark (in the dot\'s place), kept in the preferences', (await readPrefs()).live.pinned === true
      && await js(`(() => { const e = document.getElementById('live-eye'), i = document.getElementById('live-indicator'); const a = e.getBoundingClientRect(), b = i.getBoundingClientRect(); return !e.hidden && a.left >= b.left && a.right <= b.left + 34 && !i.textContent.startsWith('●') && i.textContent.startsWith('つながっています') && document.getElementById('live-follow').textContent === '追いかけるのを止める'; })()`), JSON.stringify((await readPrefs()).live));
    if (shotDir) { await click('#live-indicator'); await sleep(250); fs.writeFileSync(path.join(shotDir, '3-4-following-menu.png'), (await wc.capturePage()).toPNG()); await click('#live-indicator'); await sleep(200); }
    await untouchedFor(3100);
    await clock(82000);
    const v1 = await viewNow();
    await agentOps([farBox('far1', 5000, 3000, '遠く 1')]);
    const go = JSON.parse(await D('JSON.stringify([live.follow, live.viewTo, live.motion])'));
    const vStart = await viewNow(), hiddenYet = !(await seen('far1'));
    await clock(82100);
    const vMid = await viewNow(), stillHidden = !(await seen('far1'));
    await clock(82310);
    const vEnd = await viewNow(), far1 = await seen('far1');
    check('polish: with 追いかける the view slides (300 ms) to a change out of sight — its middle to the middle, the zoom as it was — and only then the change is shown',
      go[0] === 'pinned' && !!go[1] && go[2]?.at === 82300 && sameView(vStart, v1) && hiddenYet && stillHidden && !sameView(vMid, v1) && !sameView(vMid, go[1]) && sameView(vEnd, go[1]) && vEnd.zoom === v1.zoom
      && inMiddle(await onScreen('far1')) && !!far1 && far1.opacity > 0 && far1.opacity < 100 && !(await pointerShown()) && await D('live.viewTo') === null,
      JSON.stringify([go, v1, vMid, vEnd, await onScreen('far1'), far1]));
    await clock(84000);
    // What is all in sight already does not move the view.
    await untouchedFor(3100);
    await agentOps([{ op: 'update', id: 'far1', set: { labels: { center: 'ここ' } } }]);
    check('polish: a change that is all in sight does not move the view', sameView(await viewNow(), vEnd) && await D('live.viewTo') === null && await D('live.follow') === 'pinned');
    // Right after the person touched the app the view is left alone (3 s): the change is pointed at.
    await key('v'); await sleep(100);
    await clock(86000);
    await agentOps([farBox('far2', -4000, -2000, '遠く 2')]);
    check('polish: within 3 s of the person\'s touch the view is left alone — the change is pointed at', sameView(await viewNow(), vEnd) && await D('live.viewTo') === null && await pointerShown());
    // The person moves the view: 追いかける stays on; the next change is followed again. The film of it.
    /** The person turns the wheel: waited for until the view has moved (a busy machine takes its time). */
    const wheelAway = async () => { const was = await viewNow(); wc.sendInputEvent({ type: 'mouseWheel', x: 700, y: 500, deltaX: 0, deltaY: -240, canScroll: true }); for (let i = 0; i < 60 && sameView(await viewNow(), was); i++) await sleep(50); await sleep(300); return viewNow(); };
    const vWheeled = await wheelAway();
    await untouchedFor(3100);
    await clock(88000);
    await agentOps([{ op: 'diagram', layout: 'keep', nodes: [{ key: 'far3', label: '遠く 3' }, { key: 'far4', label: '遠く 4' }], edges: [{ from: 'far2', to: 'far3' }, { from: 'far3', to: 'far4' }] }]);
    const go2 = JSON.parse(await D('JSON.stringify([live.follow, live.viewTo])'));
    await film('3-4-following', 88000, 300 + (JSON.parse(await D('JSON.stringify(live.motion)'))?.total ?? 300));
    // (The pictures are taken only when asked for: the clock is put past the slide either way.)
    await clock(89900);
    check('polish: 追いかける stays on when the person moves the view — the next change is followed again', !sameView(vWheeled, vEnd) && go2[0] === 'pinned' && !!go2[1] && sameView(await viewNow(), go2[1]) && (await readPrefs()).live.pinned === true, JSON.stringify([vWheeled, go2, await viewNow()]));
    // The next change while the view slides: it turns to the new place from where it is.
    await clock(90000);
    await untouchedFor(3100);
    await agentOps([farBox('far5', 9000, -3000, '遠く 5')]);
    const to5 = JSON.parse(await D('JSON.stringify(live.viewTo)'));
    await clock(90120);
    const vOnWay = await viewNow();
    await agentOps([farBox('far6', -7000, 5000, '遠く 6')]);
    const to6 = JSON.parse(await D('JSON.stringify(live.viewTo)')), vTurn = await viewNow();
    await clock(90120 + 310); await sleep(60);
    check('polish: a change while the view slides turns it to the new place from where it is', !!to5 && !!to6 && !sameView(to5, to6) && sameView(vTurn, vOnWay) && !sameView(vOnWay, to5) && sameView(await viewNow(), to6) && inMiddle(await onScreen('far6')), JSON.stringify([to5, to6, vOnWay, vTurn]));
    // A touch while the view slides: it stays where it has come to.
    await clock(92000);
    await untouchedFor(3100);
    await agentOps([farBox('far7', 3000, 9000, '遠く 7')]);
    const to7 = JSON.parse(await D('JSON.stringify(live.viewTo)'));
    await clock(92100);
    const vHeld = await viewNow();
    await key('v'); await sleep(100);
    await clock(92400);
    check('polish: a touch while the view slides leaves it where it has come to', !!to7 && sameView(await viewNow(), vHeld) && !sameView(vHeld, to7) && await D('live.viewTo') === null && !!(await seen('far7')), JSON.stringify([to7, vHeld]));
    // Changes all over a big drawing (more than three screens apart): the whole drawing.
    await js(`(() => { const d = window.__konaiDebug; d.state.view = { ...d.state.view, zoom: 1 }; window.dispatchEvent(new Event('resize')); })()`);
    await untouchedFor(3100);
    await clock(94000);
    const zoomWas = (await viewNow()).zoom;
    await agentOps([farBox('wide1', -3000, 0, '左の端'), farBox('wide2', 3000, 0, '右の端')]);
    await clock(94310);
    const wideView = await viewNow(), w1 = await onScreen('wide1'), w2 = await onScreen('wide2');
    check('polish: changes more than three screens apart show the whole drawing', wideView.zoom < zoomWas && w1[0] > 0 && w1[0] < 1 && w2[0] > 0 && w2[0] < 1 && w1[1] > 0 && w1[1] < 1, JSON.stringify([zoomWas, wideView, w1, w2]));
    await clock(96000);
    // Less motion: the view is there at once.
    await js(`(() => { const d = window.__konaiDebug; d.state.livePrefs = { ...d.state.livePrefs, motion: 'off' }; d.state.view = { ...d.state.view, zoom: 1 }; })()`);
    await untouchedFor(3100);
    await agentOps([farBox('far8', 2000, -6000, '遠く 8')]);
    check('polish: with 動き off the view is on the change at once', await D('live.viewTo') === null && inMiddle(await onScreen('far8')) && await D('live.motion') === null, JSON.stringify(await onScreen('far8')));
    await js(`(() => { const d = window.__konaiDebug; d.state.livePrefs = { ...d.state.livePrefs, motion: 'auto' }; })()`);
    // 変更を追って視点を動かす off (the settings): the view never moves; the menu has no 追いかける, no eye.
    await js(`(() => { const d = window.__konaiDebug; d.state.livePrefs = { ...d.state.livePrefs, follow: false }; window.dispatchEvent(new Event('resize')); })()`);
    await untouchedFor(3100);
    const vFixed = await viewNow();
    await agentOps([farBox('far9', -3000, 7000, '遠く 9')]);
    check('polish: with 変更を追って視点を動かす off the view never moves — the change is pointed at; no 追いかける in the menu, no eye', sameView(await viewNow(), vFixed) && await D('live.follow') === 'off' && await pointerShown()
      && await js(`document.getElementById('live-eye').hidden && document.getElementById('live-follow').hidden`));
    await js(`(() => { const d = window.__konaiDebug; d.state.livePrefs = { ...d.state.livePrefs, follow: true }; window.dispatchEvent(new Event('resize')); })()`);
    await sleep(200);
    // Switched off in the menu: the view stays again.
    await click('#live-indicator'); await sleep(250);
    await click('#live-follow'); await sleep(500);
    await untouchedFor(3100);
    const vOff = await viewNow();
    await agentOps([farBox('far10', 8000, 8000, '遠く 10')]);
    check('polish: 追いかける switched off in the menu — the view stays, the eye is gone, the preferences know', sameView(await viewNow(), vOff) && await D('live.follow') === 'off' && (await readPrefs()).live.pinned === false && await js(`document.getElementById('live-eye').hidden && document.getElementById('live-indicator').textContent.startsWith('● ')`));
    // Watching: an empty drawing's first elements bring the whole into view, sliding; it stays on the whole until the person moves the view.
    const textWas = fs.readFileSync(file, 'utf8');
    await agent((doc) => { doc.elements = []; });
    await sleep(300);
    // (What the person drew themselves is theirs and stays: taken away by hand.)
    await key('a', ['control']); await sleep(150);
    await key('Delete'); await sleep(300);
    const emptied = await D('s.elements.length');
    await clock(100000);
    await agentOps([{ op: 'diagram', layout: 'LR', nodes: [{ key: 'a', label: 'はじめ' }, { key: 'b', label: 'つぎ' }], edges: [{ from: 'a', to: 'b' }] }]);
    const watch1 = JSON.parse(await D('JSON.stringify([live.follow, live.viewTo, live.motion?.at])'));
    await clock(100310);
    const vWhole = await viewNow();
    await clock(102000);
    await agentOps([farBox('c', 4000, 2500, 'はなれて')]);
    const watch2 = JSON.parse(await D('JSON.stringify([live.follow, live.viewTo])'));
    await clock(102310);
    const cAt = await onScreen('c'), aAt = await onScreen('a');
    check('polish: while the person only watches, the view slides to keep the whole drawing in sight', emptied === 0 && watch1[0] === 'watching' && !!watch1[1] && watch1[2] === 100300 && sameView(vWhole, watch1[1]) && watch2[0] === 'watching' && !!watch2[1]
      && cAt[0] > 0 && cAt[0] < 1 && cAt[1] > 0 && cAt[1] < 1 && aAt[0] > 0 && aAt[0] < 1, JSON.stringify([watch1, watch2, cAt, aAt]));
    const vMoved = await wheelAway();
    await clock(104000);
    await agentOps([farBox('e', -6000, -4000, 'もっとはなれて')]);
    check('polish: once the person moved the view it is left alone', sameView(await viewNow(), vMoved) && await D('live.follow') === 'off' && await D('live.viewTo') === null && await pointerShown());
    await agent(textWas);
    await sleep(300);
    await clock(106000);
    //POLISH-MORE
    // How it runs by the real clock: the frames while a change is shown — in this drawing, and in one of 2,000 boxes.
    const part = process.env.KONAI_POLISH_PART ?? 'x';
    /** A change written by the real clock; the time to the first sight of it, and the frames (ms apart) while it is shown. */
    const timed = async (target, ops) => {
      await js(`window.__konaiDebug.state.live.clock = null`);
      // By the real clock from here: what was being shown by the tests' clock is over at the next frame.
      await untouchedFor(3100);
      await until('the show before a timed change to be over', () => D('live.motion === null && live.viewTo === null'));
      const next = await js(`window.__konaiDebug.applyOpsTo(${JSON.stringify(fs.readFileSync(target, 'utf8'))}, ${JSON.stringify(ops)})`);
      if (!next) throw new Error('the timed change was refused');
      fs.writeFileSync(agentFile, JSON.stringify({ version: 1, writes: [{ file: target, revision: crypto.createHash('sha256').update(next).digest('hex').slice(0, 12) }] }));
      const taken = await D('live.taken');
      // The frames are counted in the page from the moment of writing.
      const frames = js(`new Promise((ok) => { const out = []; let last = performance.now(); const end = last + 1700; const tick = (t) => { out.push(Math.round((t - last) * 10) / 10); last = t; if (t < end) requestAnimationFrame(tick); else ok(out); }; requestAnimationFrame(tick); })`);
      const w0 = Date.now();
      fs.writeFileSync(`${target}.tmp`, next); fs.renameSync(`${target}.tmp`, target);
      while (Date.now() - w0 < 4000 && await D('live.taken') === taken) await sleep(10);
      const toScreen = Date.now() - w0;
      const gaps = (await frames).slice(1).sort((a, b) => a - b);
      return { toScreenMs: toScreen, mergeMs: await D('live.last.ms'), frames: gaps.length, frameMedianMs: gaps[Math.floor(gaps.length / 2)], frame95Ms: gaps[Math.floor(gaps.length * 0.95)], frameWorstMs: gaps.at(-1) };
    };
    const heldBefore3 = await heldUp();
    const smallTimes = await timed(file, [{ op: 'diagram', layout: 'keep', nodes: [{ key: 't1', label: '計測 1' }, { key: 't2', label: '計測 2' }], edges: [{ from: 'api', to: 't1' }, { from: 't1', to: 't2' }] }]);
    const bigFile = path.join(dir, 'big.konai');
    const one = onDisk().elements.find((e) => e.key === 'api');
    fs.writeFileSync(bigFile, JSON.stringify({ type: 'konai-draw', version: 2, elements: Array.from({ length: 2000 }, (_, i) => ({ ...one, id: `big${String(i).padStart(13, '0')}`, key: `n${i}`, x: (i % 50) * 220, y: Math.floor(i / 50) * 110, labels: { center: `箱 ${i}` } })), appState: {} }));
    stub.nextOpen = { canceled: false, filePaths: [bigFile] };
    await menuCmd('open');
    stub.nextOpen = null;
    await js(`window.__konaiDebug.state.live.autosave = false`);
    const bigTimes = await timed(bigFile, [{ op: 'diagram', layout: 'keep', nodes: Array.from({ length: 10 }, (_, i) => ({ key: `add${i}`, label: `追加 ${i}` })), edges: [{ from: 'n0', to: 'add0' }] }]);
    // The same again with the motion off: what the show itself costs is the difference.
    await js(`(() => { const s = window.__konaiDebug.state; s.livePrefs = { ...s.livePrefs, motion: 'off' }; })()`);
    const bigStill = await timed(bigFile, [{ op: 'diagram', layout: 'keep', nodes: Array.from({ length: 10 }, (_, i) => ({ key: `still${i}`, label: `静か ${i}` })), edges: [{ from: 'n1', to: 'still0' }] }]);
    await js(`(() => { const s = window.__konaiDebug.state; s.livePrefs = { ...s.livePrefs, motion: 'auto' }; })()`);
    // A slide in the big drawing: 150 boxes at once (timed), and more than 200 (they stand there at once).
    const bigSlide = await timed(bigFile, [{ op: 'move', ids: Array.from({ length: 150 }, (_, i) => `n${i}`), dx: 0, dy: 30 }]);
    const slidMany = await D('live.last.moved');
    await untouchedFor(2200);
    await until('the slide of 150 boxes to be over', () => D('live.motion === null'));
    const lastBefore = await D('live.taken');
    const moved300 = await js(`window.__konaiDebug.applyOpsTo(${JSON.stringify(fs.readFileSync(bigFile, 'utf8'))}, ${JSON.stringify([{ op: 'move', ids: Array.from({ length: 300 }, (_, i) => `n${i}`), dx: 0, dy: -30 }])})`);
    fs.writeFileSync(`${bigFile}.tmp`, moved300); fs.renameSync(`${bigFile}.tmp`, bigFile);
    for (let i = 0; i < 300 && await D('live.taken') === lastBefore; i++) await sleep(15);
    check('polish: up to 200 moved boxes slide; more stand in their places at once', slidMany === 150 && await D('live.last.moved') === 300 && await D('live.motion') === null, JSON.stringify([slidMany, await D('JSON.stringify([live.last, live.motion])')]));
    // 追いかける in the big drawing: the view slides across 2,000 boxes to a change far away.
    await js(`(() => { const s = window.__konaiDebug.state; s.livePrefs = { ...s.livePrefs, pinned: true }; })()`);
    const bigFollow = await timed(bigFile, [{ op: 'create', element: { type: 'rectangle', key: 'faraway', x: 9000, y: 3800, width: 160, height: 80, labels: { center: '遠く' } } }]);
    const followed = await D('live.follow');
    await js(`(() => { const s = window.__konaiDebug.state; s.livePrefs = { ...s.livePrefs, pinned: false }; })()`);
    check('polish: the view follows in the big drawing too', followed === 'pinned', String(followed));
    const polishTimes = { part, small: smallTimes, large: bigTimes, largeMotionOff: bigStill, largeSlide150: bigSlide, largeFollow: bigFollow };
    console.log(`POLISH-TIMES ${JSON.stringify(polishTimes)}`);
    if (shotDir) fs.writeFileSync(path.join(shotDir, `times-${part}.json`), `${JSON.stringify(polishTimes, null, 1)}\n`);
    // Wide limits (the machine is often busy): the numbers themselves are kept with the samples. Times by the
    // clock, given as many times over as the page is slower just now than on a quiet machine (see heldUp in wait.cjs).
    const held3 = Math.max(heldBefore3, await heldUp());
    check('polish: with the show, a change is still on screen as fast — a small drawing and 2,000 boxes — and the page keeps drawing', smallTimes.toScreenMs < 1000 * held3 && bigTimes.toScreenMs < 1500 * held3 && smallTimes.frameMedianMs < 40 * held3, JSON.stringify({ ...polishTimes, heldUp: Math.round(held3 * 100) / 100 }));
    await js(`window.__konaiDebug.state.live.clock = null`);
    stub.msgResponse = 1;
    await menuCmd('new');
  }

  // ---- text width: the MCP server's table of widths against the app's canvas ----
  if (part(4)) {
    const D = window_ => js(window_);
    const SAMPLES = ['認証サーバー', '注文を受け付ける', 'お問い合わせ窓口', 'API Gateway', 'PostgreSQL', 'Load Balancer', 'user_id: int', 'HTTP/2 200 OK', 'WWW', 'illicit', '1234567890', 'GET /api/v1/orders', 'MAMMOTH', 'created_at TIMESTAMP',
      '注文 API', 'Redis キャッシュ', 'S3 バケット (prod)', 'Web サーバー x 3', 'DB（PostgreSQL）', '認証（OAuth 2.0）', 'ステップ 1: 受付', 'CI/CD パイプライン', '→ ① ■ ※ … —'];
    const stacks = await D(`window.__konaiDebug.fontStacks()`);
    await D(`(async () => { for (const [, stack] of ${JSON.stringify(stacks)}) await document.fonts.load('20px ' + stack, ${JSON.stringify(SAMPLES.join(''))}); await document.fonts.ready; })()`);
    const widths = await D(`(() => { const out = []; for (const [id] of ${JSON.stringify(stacks)}) for (const t of ${JSON.stringify(SAMPLES)}) for (const size of [12, 20, 72]) { const [canvas, table] = window.__konaiDebug.widthsOf(t, size, id); out.push([id, t, size, canvas, table]); } return out; })()`);
    const off = widths.map(([id, t, size, canvas, table]) => ({ id, t, size, by: Math.abs(table - canvas) / canvas })).sort((a, b) => b.by - a.by);
    // (A font replaced without the table written again — npm run font-widths — shows here.)
    check('text width: the table of widths has every sample line as wide as the canvas measures it — five fonts, three sizes, within 0.5 %', stacks.length === 5 && off[0].by <= 0.005, JSON.stringify(off.slice(0, 3)));
    // A drawing as the MCP server writes it, opened in the app: its texts keep their size, and its boxes are as wide as the app itself makes them from the same operations.
    const { spawnSync } = require('node:child_process');
    const made = (flag) => JSON.parse(spawnSync('node', [path.join(root, 'scripts', 'smoke', 'mcp-drawing.ts'), ...(flag ? [flag] : [])], { encoding: 'utf8', maxBuffer: 1e8 }).stdout);
    const shotDir = process.env.KONAI_WIDTH_SHOTS;
    if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
    const dir = path.join(profile, 'width');
    fs.mkdirSync(dir, { recursive: true });
    /** The drawing opened in the app: how many of its texts the app sized anew, and how far its boxes are from the app's own. */
    const opened = async (name, flag) => {
      const m = made(flag), file = path.join(dir, `${name}.konai`);
      fs.writeFileSync(file, m.file);
      stub.msgResponse = 1;
      stub.nextOpen = { canceled: false, filePaths: [file] };
      await menuCmd('open');
      stub.nextOpen = null;
      const inFile = JSON.parse(m.file).elements;
      const inApp = await D(`window.__konaiDebug.state.elements.map((e) => ({ key: e.key ?? null, type: e.type, x: e.x, width: e.width, height: e.height }))`);
      const own = JSON.parse(await D(`window.__konaiDebug.applyOpsTo(${JSON.stringify(JSON.stringify({ type: 'konai-draw', version: 2, elements: [], appState: {} }))}, ${JSON.stringify(m.ops)})`)).elements;
      const texts = inFile.filter((e) => e.type === 'text').map((e) => { const now = inApp.find((o) => o.key === e.key); return { key: e.key, file: Math.round(e.width * 10) / 10, app: Math.round(now.width * 10) / 10 }; });
      const boxes = inFile.filter((e) => e.key && e.type !== 'text' && e.type !== 'arrow' && e.type !== 'line').map((e) => { const o = own.find((x) => x.key === e.key); return { key: e.key, mcp: Math.round(e.width), app: Math.round(o.width), xBy: Math.round(e.x - o.x) }; });
      const span = (els) => Math.round(Math.max(...els.map((e) => e.x + e.width)) - Math.min(...els.map((e) => e.x)));
      const res = { name, textsResized: texts.filter((t) => Math.abs(t.file - t.app) >= 0.5).length, texts, boxesOff: boxes.filter((b) => Math.abs(b.mcp - b.app) >= 1).length, boxWidthOffMax: Math.max(...boxes.map((b) => Math.abs(b.mcp - b.app))), boxPlaceOffMax: Math.max(...boxes.map((b) => Math.abs(b.xBy))), boxes, drawingWidth: { mcp: span(inFile), app: span(own) } };
      if (shotDir) {
        await D(`document.getElementById('fit-view')?.click()`); await sleep(500);
        fs.writeFileSync(path.join(shotDir, `${name}.png`), (await wc.capturePage()).toPNG());
        fs.writeFileSync(path.join(shotDir, `${name}.json`), `${JSON.stringify(res, null, 1)}\n`);
      }
      return res;
    };
    const after = await opened('after-table');
    check('text width: a drawing the MCP server made keeps its texts\' sizes when the app opens it, and its boxes are those the app makes itself', after.texts.length === 5 && after.textsResized === 0 && after.boxes.length === 8 && after.boxesOff === 0 && after.boxPlaceOffMax <= 1, JSON.stringify({ ...after, boxes: after.boxes.filter((b) => b.mcp !== b.app) }));
    if (shotDir && process.env.KONAI_WIDTH_LINES) {
      // For the samples only: lines people's drawings really hold (and English ones), each as the estimate, the table and the canvas have it.
      const sets = JSON.parse(fs.readFileSync(process.env.KONAI_WIDTH_LINES, 'utf8'));
      const allLines = Object.values(sets).flat();
      await D(`(async () => { for (const [, stack] of ${JSON.stringify(stacks)}) await document.fonts.load('20px ' + stack, ${JSON.stringify(allLines.join(''))}); await document.fonts.ready; })()`);
      const q = (a, p) => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) * p)];
      const pc = (x) => Math.round(x * 1000) / 10;
      const stat = (e) => ({ medianPct: pc(q(e, 0.5)), p5Pct: pc(q(e, 0.05)), p95Pct: pc(q(e, 0.95)), worstPct: [pc(q(e, 0)), pc(q(e, 1))], within2Pct: Math.round(e.filter((x) => Math.abs(x) <= 0.02).length / e.length * 100) });
      const lines = {};
      for (const [set, texts] of Object.entries(sets)) for (const [id] of stacks) {
        const m = await D(`${JSON.stringify(texts)}.map((t) => window.__konaiDebug.widthsOf(t, 20, ${JSON.stringify(id)}))`);
        const ok = m.filter(([canvas]) => canvas > 0);
        lines[`${set} / ${id}`] = { lines: ok.length, estimate: stat(ok.map(([canvas, , est]) => est / canvas - 1)), table: stat(ok.map(([canvas, table]) => table / canvas - 1)), tableWorst: texts.map((t, i) => [t, m[i][0], m[i][1]]).filter((r) => r[1] > 0).sort((x, y) => Math.abs(y[2] / y[1] - 1) - Math.abs(x[2] / x[1] - 1)).slice(0, 2) };
      }
      fs.writeFileSync(path.join(shotDir, 'lines.json'), `${JSON.stringify(lines, null, 1)}\n`);
    }
    if (shotDir) {
      // For the samples only: the same drawing as the server measured it before (the estimate).
      const before = await opened('before-estimate', '--estimate');
      fs.writeFileSync(path.join(shotDir, 'summary.json'), `${JSON.stringify({ before: { textsResized: before.textsResized, of: before.texts.length, boxesOff: before.boxesOff, of2: before.boxes.length, boxWidthOffMax: before.boxWidthOffMax, boxPlaceOffMax: before.boxPlaceOffMax, drawingWidth: before.drawingWidth }, after: { textsResized: after.textsResized, boxesOff: after.boxesOff, boxWidthOffMax: after.boxWidthOffMax, boxPlaceOffMax: after.boxPlaceOffMax, drawingWidth: after.drawingWidth }, worstSampleLine: off[0] }, null, 1)}\n`);
    }
    stub.msgResponse = 1;
    await menuCmd('new');
  }

  // ヘルプ > konai-draw について: a box with the name, version and build, licence; one button copies the version, the GitHub button opens the repository.
  if (part(4)) {
    const help = Menu.getApplicationMenu()?.items.find((m) => m.label === 'ヘルプ');
    const about = help?.submenu?.items.find((m) => m.label === 'konai-draw について');
    check('the menu bar ends with ヘルプ holding konai-draw について', !!about && Menu.getApplicationMenu().items.at(-1) === help, JSON.stringify(Menu.getApplicationMenu()?.items.map((m) => m.label)));
    const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
    const saved = stub.msgResponse;
    stub.msgResponse = 0; stub.lastBox = null; stub.openedUrl = null;
    about?.click(); await sleep(300);
    check('about shows the name, version with its build, and licence', !!stub.lastBox && stub.lastBox.message.startsWith(`konai-draw\nバージョン ${version} (`) && /\(([0-9a-f]{7}(-dirty)?, )?\d{4}-\d{2}-\d{2}\)$/.test(stub.lastBox.message) && /MIT License © 2026 KD/.test(stub.lastBox.detail) && /Electron /.test(stub.lastBox.detail) && !!stub.lastBox.icon && stub.openedUrl === null, JSON.stringify(stub.lastBox && { message: stub.lastBox.message, detail: stub.lastBox.detail }));
    stub.msgResponse = 1; stub.openedUrl = null; clipboard.clear();
    about?.click(); await sleep(300);
    const aboutCopied = await clipboard.readText();
    check('its バージョンをコピー button copies the version and build as one line', stub.lastBox?.buttons?.[1] === 'バージョンをコピー' && aboutCopied.startsWith(`konai-draw ${version} (`) && /Z\)$/.test(aboutCopied) && stub.openedUrl === null, aboutCopied);
    stub.msgResponse = 2; stub.openedUrl = null;
    about?.click(); await sleep(300);
    check('its GitHub button opens the repository', stub.openedUrl === 'https://github.com/ichiokondo007/konai-draw', String(stub.openedUrl));
    stub.msgResponse = saved;
  }

  check('no console errors', problems.length === 0, problems.join(' | '));
};
