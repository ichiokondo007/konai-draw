// Smoke step: the Mermaid editor — a diagram written and put on the canvas, opened again by a double click and
// changed; errors; what was written never let go of unasked (Esc, a press outside, a kind, the app's ×, the
// session's end); the IME; the keyboard; a file an agent changes meanwhile.
// See docs/superpowers/specs/2026-12-31-mermaid-rebuild-design.md §5.
module.exports = async function mermaid(ctx) {
  const { stub, sleep, check, wc, win, problems, js, key, mouse, click, els, fs, path, profile, dialog } = ctx;
  const { menu, soon, until, frames, pageWait, pointerAt, heldUp, picture } = require('./wait.cjs')(ctx);
  const shots = process.env.KONAI_MERMAID_SHOTS;
  const shot = async (name) => { if (shots) fs.writeFileSync(path.join(shots, name), (await picture()).toPNG()); };
  const J = JSON.stringify;
  stub.msgResponse = 1;
  await menu('new');
  await key('Escape');
  await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; s.background = '#ffffff'; })()`);
  // What the app asks from here on, and the answers it gets (0: back to the writing; 1: it may go).
  const asked = [];
  let answers = [];
  dialog.showMessageBox = async (...args) => { const box = args.at(-1); asked.push(box.message); return { response: answers.length ? answers.shift() : 0 }; };
  /** What was asked while `run` ran, answered with `say`. */
  const askedIn = async (say, run) => { asked.length = 0; answers = [...say]; await run(); await sleep(150); return asked.length; };

  const OPEN = `!document.getElementById('mermaid-editor').hidden`;
  const isOpen = () => js(OPEN);
  const text = () => js(`document.getElementById('mermaid-editor-text').value`);
  const status = () => js(`(() => { const s = document.getElementById('mermaid-editor-status'); return (s.classList.contains('bad') ? '!' : '') + s.textContent; })()`);
  const bad = () => js(`document.querySelector('#mermaid-editor-lines .bad')?.textContent ?? ''`);
  const kind = () => js(`document.getElementById('mermaid-editor-kind').value`);
  const RUN = `document.getElementById('mermaid-editor-run')`;
  const READY = `${OPEN} && !${RUN}.disabled`;
  const type = (t) => js(`(() => { const e = document.getElementById('mermaid-editor-text'); e.focus(); e.value = ${J(t)}; e.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' })); })()`);
  const pick = (k) => js(`(() => { const e = document.getElementById('mermaid-editor-kind'); e.focus(); e.value = ${J(k)}; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const revision = () => js(`window.__konaiDebug.state.revision`);
  const undo = async () => { await js(`document.getElementById('canvas').focus()`); await key('z', ['control']); };
  // (Read from a copy: reading the preview itself again and again makes the browser warn, and draw it another way.)
  const PIXELS = `(() => { const c = document.getElementById('mermaid-editor-preview'), o = new OffscreenCanvas(c.width, c.height).getContext('2d', { willReadFrequently: true }); o.drawImage(c, 0, 0); return o.getImageData(0, 0, c.width, c.height).data; })()`;
  /** The darkest the preview gets, and how many pixels are other than the paper. */
  const ink = () => js(`(() => { const d = ${PIXELS}; let least = 255, n = 0; for (let i = 0; i < d.length; i += 4) { const v = (d[i] + d[i + 1] + d[i + 2]) / 3; if (v < least) least = v; if (v < 250) n++; } return { least, n }; })()`);
  const openNew = async () => { await click('#more-button'); await click('#more-menu [data-item=mermaidNew]'); await until('the editor opens, its sample drawn', READY); };
  const dbl = async (x, y) => {
    mouse('mouseMove', x, y); await pointerAt(x, y);
    for (const clickCount of [1, 2]) for (const t of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type: t, x: Math.round(x), y: Math.round(y), button: 'left', clickCount });
    await sleep(80);
  };
  const middle = (el) => js(`(() => { const v = window.__konaiDebug.state.view; return [(${el.x + el.width / 2} + v.scrollX) * v.zoom, (${el.y + el.height / 2} + v.scrollY) * v.zoom]; })()`);
  const editOf = async (el) => { await dbl(...await middle(el)); await until('a double click opens the diagram in the editor', OPEN); };
  const close = (id) => () => click(`#mermaid-editor-${id}`);

  // ---- A new diagram ----
  await openNew();
  check('editor: Mermaid 図… opens it with a flowchart to start from, drawn, the text focused', (await text()).startsWith('flowchart LR\n') && await kind() === 'flowchart' && (await ink()).n > 1000
    && await js(`document.activeElement.id === 'mermaid-editor-text' && ${RUN}.textContent === 'キャンバスに置く' && document.getElementById('mermaid-editor-title').textContent === 'Mermaid 図'`) && await status() === '');
  check('editor: six kinds to choose from', await js(`[...document.getElementById('mermaid-editor-kind').options].filter((o) => !o.hidden).map((o) => o.textContent).join()`) === 'フローチャート,シーケンス図,ER 図,マインドマップ,ステート図,クラス図');
  await shot('new.png');
  const STEPS = `['undo', 'redo'].map((b) => !document.getElementById('mermaid-editor-' + b).disabled).join()`;
  check('editor: with nothing written, 元に戻す and やり直し cannot be pressed', await js(STEPS) === 'false,false', await js(STEPS));
  for (const k of ['sequence', 'er', 'mindmap', 'state', 'class']) {
    const n = await askedIn([], async () => { await pick(k); await until(`the sample of ${k} is drawn`, `${READY} && document.getElementById('mermaid-editor-status').textContent === ''`); });
    check(`editor: the kind ${k} puts its sample in, unasked while nobody wrote`, n === 0 && await kind() === k && (await ink()).n > 1000, (await text()).split('\n')[0]);
  }
  check('editor: closed with nothing written, it asks nothing and makes nothing', await askedIn([], () => key('Escape')) === 0 && !(await isOpen()) && (await els()).length === 0 && await js(`document.activeElement.id === 'canvas'`));

  // ---- After a shape with no line ----
  // The next shape's line may be なし (picked in the panel, or by the palette's 色鉛筆; kept for the next start): a
  // diagram drawn with that had its light grounds alone, no lines and no words.
  {
    const NEXT = `window.__konaiDebug.state.currentStyle`;
    const styleWas = await js(`JSON.stringify(${NEXT})`);
    /** Dark pixels of the preview: all of them, and those of the words in the sample's first box (the left end, half way down). */
    const seen = () => js(`(() => { const c = document.getElementById('mermaid-editor-preview'), d = ${PIXELS}, w = c.width, dark = []; let l = w, r = 0, t = c.height, b = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 300) { const x = (i / 4) % w, y = Math.floor(i / 4 / w); dark.push([x, y]); l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); }
      const by = r - l, mid = (t + b) / 2; return { all: dark.length, words: dark.filter(([x, y]) => x > l + by * 0.03 && x < l + by * 0.15 && Math.abs(y - mid) < by * 0.012).length }; })()`);
    /** Dark pixels of a picture. */
    const darkOf = (src) => js(`(async () => { const img = new Image(); img.src = ${J(src)}; await img.decode(); const c = new OffscreenCanvas(img.naturalWidth, img.naturalHeight).getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, 9999, 9999); c.drawImage(img, 0, 0); const d = c.getImageData(0, 0, img.naturalWidth, img.naturalHeight).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 300) n++; return n; })()`);
    const pictures = async (scene) => {
      const png = await js(`window.__konaiDebug.exportDrawing(${J(scene)}, { format: 'png', scale: 1 })`), svg = await js(`window.__konaiDebug.exportDrawing(${J(scene)}, { format: 'svg' })`);
      return [await darkOf(png.png), await darkOf(`data:image/svg+xml;base64,${Buffer.from(svg.svg).toString('base64')}`)];
    };
    const start = async () => { await menu('new'); await js(`(() => { const s = window.__konaiDebug.state; s.background = '#ffffff'; document.getElementById('canvas').focus(); })()`); };
    const ways = {
      '線の色の透明': async () => { await key('r'); await click('.swatches[data-prop="strokeColor"][data-palette~="shape"] [data-value="transparent"]'); },
      'パレットの色鉛筆': async () => { await key('r'); await click('#palette-button'); await click('#palette-modes [data-mode="pencil"]'); await click('#palette-grid button'); await click('#palette-button'); },
    };
    // The wobble of a new diagram's lines is drawn from a seed taken at random as the editor opens, and the dark pixels
    // go with it (2296 to 3027 of the same sample). The same seed each time: the look alone can make a difference.
    const openSeeded = async () => {
      await js(`(() => { window.__random = Math.random; Math.random = () => 0.5; })()`);
      try { await openNew(); } finally { await js(`(() => { Math.random = window.__random; delete window.__random; })()`); }
    };
    await start();
    await js(`Object.assign(${NEXT}, { strokeColor: '#1e1e1e' })`);
    await openSeeded();
    const usual = await seen();
    await key('Escape');
    for (const [way, choose] of Object.entries(ways)) {
      await start();
      await js(`Object.assign(${NEXT}, { strokeColor: '#1e1e1e' })`);
      await choose();
      const next = await js(`${NEXT}.strokeColor`);
      await openSeeded();
      const now = await seen();
      await shot(`no-line-${Object.keys(ways).indexOf(way)}.png`);
      check(`editor: after a shape's ${way}, the preview has its lines and its words`, next === 'transparent' && usual.words > 30 && now.all > usual.all * 0.8 && now.words > usual.words * 0.6, J([next, usual, now]));
      await click('#mermaid-editor-run');
      await until('the diagram is on the canvas', `window.__konaiDebug.state.elements.length === 1`);
      const [el] = await els(), drawn = await pictures(await js(`window.__konaiDebug.sceneText()`));
      check(`editor: … and so has the diagram that is put, in a PNG and in an SVG`, el.strokeColor !== 'transparent' && drawn.every((n) => n > 1000), J([el.strokeColor, drawn]));
    }
    // A drawing kept with such a diagram in it (0.9.10): its lines are there when it is read.
    const kept = JSON.parse(await js(`window.__konaiDebug.sceneText()`));
    kept.elements[0].strokeColor = 'transparent';
    const drawn = await pictures(J(kept));
    check('editor: a diagram kept with no line colour is drawn with its lines', drawn.every((n) => n > 1000), J(drawn));
    await js(`Object.assign(${NEXT}, ${styleWas})`);
    await start();
  }

  // ---- Errors ----
  await openNew();
  const before = await ink();
  await type('flowchart LR\n  a[受付] --> b[発送]\n  b --> c[受け取り\n  c --> d');
  await soon('editor: a text that cannot be read: its line marked, the reason under it, 置く off', `document.getElementById('mermaid-editor-status').classList.contains('bad') && ${RUN}.disabled`, status);
  const error = await status(), line = await bad();
  check('editor: the reason names the line that is marked', /^!\d+ 行目: \S/.test(error) && error.startsWith(`!${line} 行目`), `${error} / ${line}`);
  const stale = await ink();
  check('editor: the last diagram that could be drawn stays, faint', stale.n > 500 && before.least < 60 && stale.least > 80, J([before, stale]));
  await shot('error.png');
  await key('Enter', ['control']); await sleep(100);
  check('editor: Ctrl+Enter puts nothing of it on the canvas', await isOpen() && (await els()).length === 0);
  await type('gantt\n  title 予定');
  await soon('editor: a kind that is not drawn yet is said', `document.getElementById('mermaid-editor-status').textContent.includes('gantt')`, status);
  check('editor: and the list of kinds does not name another', await kind() === '');
  await type('flowchart LR\n  a["<img src=x onerror=window.__hacked=1>"] --> b[<b>太字</b>]\n  b ->');
  await sleep(400);
  check('editor: what is written is never read as HTML', await js(`!window.__hacked && !document.querySelector('#mermaid-editor img, #mermaid-editor b')`));

  // ---- What was written is asked about ----
  const WROTE = 'flowchart LR\n  a[受付] --> b[発送]';
  await type(WROTE);
  await until('it is drawn', READY);
  const press = () => js(`document.getElementById('mermaid-editor-backdrop').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }))`);
  for (const [how, run] of [['Esc', () => key('Escape')], ['a press outside', press], ['×', close('close')], ['キャンセル', close('cancel')]]) {
    const n = await askedIn([0], run);
    check(`editor: ${how} asks once about what was written, naming the drawing; 編集に戻る: nothing is lost, the focus is back`, n === 1 && /^「.+」に、書きかけの Mermaid 図があります$/.test(asked[0]) && await isOpen() && await text() === WROTE && await js(`document.getElementById('mermaid-editor').contains(document.activeElement)`), `${n} ${asked[0]}`);
  }
  let n = await askedIn([0], () => pick('er'));
  check('editor: another kind asks too; 編集に戻る: the text and the kind stay', n === 1 && await text() === WROTE && await kind() === 'flowchart');
  n = await askedIn([1], () => pick('er'));
  await until('the sample is drawn', READY);
  check('editor: 置き換える: the sample is there', n === 1 && (await text()).startsWith('erDiagram') && await kind() === 'er');
  await js(`document.getElementById('mermaid-editor-text').focus()`);
  const ways = [await js(STEPS)];
  await key('z', ['control']);
  ways.push(await js(STEPS));
  check('editor: Ctrl+Z in the text brings back what was written; its buttons can be pressed where there is a step to go to', await text() === WROTE && ways.join(' ') === 'true,false true,true', ways.join(' '));
  await key('z', ['control', 'shift']);
  check('editor: Ctrl+Shift+Z goes on again', (await text()).startsWith('erDiagram'));
  await click('#mermaid-editor-undo');
  check('editor: the buttons do the same', await text() === WROTE);
  n = await askedIn([1], () => key('Escape'));
  check('editor: 捨てる closes it, the drawing as it was', n === 1 && !(await isOpen()) && (await els()).length === 0);

  // ---- An old text's diagram does not come over a newer one ----
  await openNew();
  // (In one go: the older text is asked to be put — it waits for Mermaid — and the text is changed before it goes on.)
  await js(`(() => { const e = document.getElementById('mermaid-editor-text'); const put = (t) => { e.value = t; e.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' })); };
    put('flowchart LR\\n  old1 --> old2'); e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true })); put('erDiagram\\n  A ||--o{ B : has\\n  C {'); })()`);
  await soon('editor: the newer text is what is shown', `document.getElementById('mermaid-editor-status').classList.contains('bad')`, status);
  check('editor: the older text, begun before, is not put on the canvas', await isOpen() && (await els()).length === 0 && await kind() === 'er');

  // ---- The IME ----
  {
    await type('flowchart LR\n  a[]');
    await until('it is looked at', `!document.getElementById('mermaid-editor-status').classList.contains('bad') || ${RUN}.disabled`);
    await js(`document.getElementById('mermaid-editor-text').setSelectionRange(17, 17)`);
    wc.debugger.attach('1.3');
    const ime = (method, params) => wc.debugger.sendCommand(`Input.${method}`, params);
    await ime('imeSetComposition', { text: 'かんじ', selectionStart: 3, selectionEnd: 3 });
    await pageWait(400);
    const during = await text();
    n = await askedIn([1, 1, 1], () => js(`(() => { const e = document.getElementById('mermaid-editor-text'); for (const key of ['Enter', 'Escape', 'Tab']) for (const ctrlKey of [false, true]) e.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey, isComposing: true, bubbles: true, cancelable: true })); })()`));
    check('editor: a word the IME is making stays while time goes by, and its Enter, Esc and Tab are not the window\'s', during === 'flowchart LR\n  a[かんじ]' && n === 0 && await isOpen() && await text() === during && await js(`document.activeElement.id === 'mermaid-editor-text'`), J([during, n]));
    await ime('insertText', { text: '漢字' });
    wc.debugger.detach();
    await soon('editor: taken, it is in the text and drawn', READY, status);
    check('editor: one step of the text\'s undo', await text() === 'flowchart LR\n  a[漢字]' && await (async () => { await key('z', ['control']); return await text() === 'flowchart LR\n  a[]'; })(), await text());
  }

  // ---- A long text ----
  {
    let long = 'flowchart LR\n';
    for (let i = 0; long.length < 19900; i++) long += `  n${i}[箱の名前 ${i}] --> n${i + 1}\n`;
    await type(long);
    await soon('editor: a text of 20,000 letters is drawn', READY, status);
    // Letters one after another: how long the page is held up by each, and how often the preview was drawn meanwhile.
    const slow = await js(`(async () => { const c = document.getElementById('mermaid-editor-preview'), x = c.getContext('2d'), fill = x.fillRect; let drawn = 0;
      x.fillRect = function (l, t, w, h) { if (w === c.width && h === c.height) drawn++; return fill.call(x, l, t, w, h); };
      const e = document.getElementById('mermaid-editor-text'); let most = 0, was = performance.now(); const from = was; let n = 0;
      while (performance.now() - from < 1500) { e.setRangeText('x', e.value.length, e.value.length, 'end'); e.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' })); n++; await new Promise((ok) => setTimeout(ok, 60)); const now = performance.now(); most = Math.max(most, now - was - 60); was = now; }
      delete x.fillRect; return [Math.round(most), n, drawn]; })()`);
    const by = await heldUp();
    check('editor: letters typed in it one after another are not held up', slow[0] < 100 * by && slow[1] >= 5 && slow[2] <= slow[1] / 4, `${slow[0]} ms at most over ${slow[1]} letters, drawn ${slow[2]} times (${by.toFixed(1)})`);
    await type('x'.repeat(20001));
    await soon('editor: over 20,000 letters it says so, and cuts nothing', `document.getElementById('mermaid-editor-status').textContent.includes('20,000 字まで')`, status);
    check('editor: the text is whole', (await text()).length === 20001);
    await askedIn([1], () => key('Escape'));
  }

  // ---- A diagram 150 boxes tall: all of it in the preview ----
  {
    await openNew();
    await type(`flowchart TB\n${Array.from({ length: 149 }, (_, i) => `  n${i} --> n${i + 1}`).join('\n')}`);
    await until('it is drawn, far smaller than the sample before it', `${READY} && parseInt(document.getElementById('mermaid-editor-reset').textContent, 10) <= 10`);
    await frames();
    /** The rows of the preview that have ink: the first and the last, and how many there are. */
    const rows = () => js(`(() => { const c = document.getElementById('mermaid-editor-preview'), d = ${PIXELS}; let first = -1, last = -1; for (let i = 0; i < d.length; i += 4) if (d[i] < 245) { last = Math.floor(i / 4 / c.width); if (first < 0) first = last; } return [first, last, c.height]; })()`);
    const zoomed = () => js(`parseInt(document.getElementById('mermaid-editor-reset').textContent, 10)`);
    const [top, bottom, tall] = await rows(), at = await zoomed();
    check('editor: a diagram 150 boxes tall is shown whole, smaller than 10 %', at > 0 && at < 10 && top > 5 && bottom < tall - 5 && bottom - top > tall * 0.8, [top, bottom, tall, at].join());
    await shot('tall.png');
    await click('#mermaid-editor-out');
    check('editor: the button for further does not bring it closer', await zoomed() === at, String(await zoomed()));
    await askedIn([1], () => key('Escape'));
  }

  // ---- The keyboard alone; nothing of it reaches the drawing ----
  {
    await js(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', key: 'box', x: 40, y: 600, labels: { center: '箱' } } }])`);
    await js(`document.getElementById('canvas').focus()`);
    await key('a', ['control']);
    await openNew();
    const was = [J(await els()), await revision(), await js(`window.__konaiDebug.state.tool`)].join();
    const round = [];
    const everything = `[...document.querySelectorAll('#mermaid-editor :is(button, select, textarea, canvas)')].filter((e) => !e.disabled).map((e) => e.id).sort().join()`;
    for (let i = 0; i < 12; i++) {
      const at = await js(`document.activeElement.id`);
      round.push(at);
      // (Not Enter or the space bar, which press a button. Once at each: a text spoiled at the end would have 置く off.)
      if (round.indexOf(at) === i) for (const [k, m] of [['Delete', []], ['a', ['control']], ['z', ['control']], ['d', ['control']], ['r', []]]) await key(k, m);
      await key('Tab');
    }
    const stops = await js(everything);
    // (元に戻す and やり直し can be pressed or not as the keys above go.)
    const steady = (ids) => ids.filter((id) => !/-(undo|redo)$/.test(id)).join();
    check('editor: Tab goes round in the window, to everything in it', steady([...new Set(round)].sort()) === steady(stops.split(',')) && round.some((id) => /-(undo|redo)$/.test(id)), round.join());
    check('editor: Delete, Ctrl+A, Ctrl+Z, Ctrl+D and letters pressed anywhere in it do nothing to the drawing behind', [J(await els()), await revision(), await js(`window.__konaiDebug.state.tool`)].join() === was);
    await js(`document.activeElement.blur()`);
    await key('Delete'); await key('z', ['control']);
    check('editor: nor with the focus on nothing', [J(await els()), await revision(), await js(`window.__konaiDebug.state.tool`)].join() === was);
    n = await askedIn([], async () => { await menu('new'); await menu('undo'); await menu('save'); });
    check('editor: the menu\'s commands wait until it is closed, and it says so', n === 0 && await isOpen() && [J(await els()), await revision()].join() === was.split(',selection')[0] && (await status()).includes('閉じてから'), await status());
    // The preview: closer, further, whole.
    await js(`document.getElementById('mermaid-editor-preview').focus()`);
    const zoom = () => js(`document.getElementById('mermaid-editor-reset').textContent`);
    const whole = await zoom(), still = await ink();
    await key('+'); await key('Right');
    const closer = await zoom();
    await key('-'); await key('-');
    const further = await zoom();
    await click('#mermaid-editor-reset');
    check('editor: the preview goes closer, further and back to the whole', parseInt(closer, 10) > parseInt(whole, 10) && parseInt(further, 10) < parseInt(whole, 10) && await zoom() === whole && J(await ink()) === J(still), [whole, closer, further].join());
    await askedIn([1], () => key('Escape'));
    await js(`window.__konaiDebug.applyOps([{ op: 'delete', ids: ['box'] }])`);
  }

  // ---- Put on the canvas; opened again; changed ----
  await openNew();
  await type(WROTE);
  await until('it is drawn', READY);
  let rev = await revision();
  await key('Enter', ['control']);
  await soon('editor: Ctrl+Enter puts it on the canvas and closes', `!(${OPEN}) && window.__konaiDebug.state.elements.length === 1`);
  const [placed] = await els();
  const [cx, cy] = await middle(placed);
  check('editor: in the middle of what is seen, selected, one step', placed.type === 'mermaid' && placed.code === WROTE && placed.kind === 'flowchart' && placed.width === placed.naturalWidth && Math.abs(cx - 640) < 2 && Math.abs(cy - 386) < 2
    && await js(`window.__konaiDebug.state.selectedIds.has(${J(placed.id)})`) && await revision() === rev + 1, J([cx, cy, placed]));
  await undo();
  check('editor: one undo takes it away', (await els()).length === 0);
  await key('y', ['control']);
  // Bigger by hand, and turned: opened again, it keeps its corner and its scale.
  await js(`window.__konaiDebug.applyOps([{ op: 'update', id: ${J(placed.id)}, set: { x: 300, y: 200, width: ${placed.width * 1.5}, strokeColor: '#1971c2' } }])`);
  const [big] = await els();
  await editOf(big);
  await until('it is drawn', READY);
  check('editor: a double click on it opens it with its text, to be 更新', await text() === WROTE && await js(`${RUN}.textContent === '更新' && document.getElementById('mermaid-editor-title').textContent === 'Mermaid を編集'`));
  await shot('edit.png');
  rev = await revision();
  n = await askedIn([], () => key('Enter', ['control']));
  check('editor: 更新 with nothing changed is no step', !(await isOpen()) && await revision() === rev && n === 0);
  await editOf(big);
  const WROTE2 = `${WROTE}\n  b --> c[受け取り]`;
  await type(WROTE2);
  await until('it is drawn', READY);
  await click('#mermaid-editor-run');
  await soon('editor: 更新 changes that diagram', `!(${OPEN}) && window.__konaiDebug.state.elements[0].code === ${J(WROTE2)}`);
  const [next] = await els();
  check('editor: the same one, its top left corner and its scale kept, one step', (await els()).length === 1 && next.id === big.id && next.x === 300 && next.y === 200 && next.strokeColor === '#1971c2' && next.naturalWidth > big.naturalWidth && Math.abs(next.width / next.naturalWidth - 1.5) < 1e-6 && await revision() === rev + 1, J(next));
  await undo();
  check('editor: one undo brings the text before back', J((await els())[0]) === J(big));

  // ---- The right-click menu ----
  {
    const [x, y] = await middle(big);
    for (const t of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type: t, x: Math.round(x), y: Math.round(y), button: 'right', clickCount: 1 });
    await until('the right-click menu opens', `!!document.querySelector('#context-menu [data-item=mermaidEdit]')`);
    await click('#context-menu [data-item=mermaidEdit]');
    await soon('editor: Mermaid を編集… in the right-click menu opens it too', `${OPEN} && document.getElementById('mermaid-editor-text').value === ${J(WROTE)}`);
    await key('Escape');
  }

  // ---- From a file: texts that cannot be drawn, dark paper; an agent changes the file meanwhile ----
  const file = path.join(profile, 'editor.konai');
  const at = (id, y, code) => ({ ...big, id, key: id, x: 420, y, width: 300, height: 100, naturalWidth: 300, naturalHeight: 100, strokeColor: '#1e1e1e', kind: undefined, code });
  const scene = JSON.parse(await js(`window.__konaiDebug.sceneText()`));
  const write = (elements, appState = {}) => fs.writeFileSync(file, J({ ...scene, elements, appState: { ...scene.appState, zoom: 1, scrollX: 0, scrollY: 0, ...appState } }));
  const broken = at('broken', 100, 'flowchart LR\r\n  a -->\r\n'), gantt = at('gantt', 300, 'gantt\n  title 予定');
  write([broken, gantt], { viewBackgroundColor: '#1f2937' });
  stub.nextOpen = { canceled: false, filePaths: [file] };
  await menu('open');
  stub.nextOpen = null;
  await editOf(broken);
  await soon('editor: a diagram whose text cannot be drawn opens, and says why', `${OPEN} && document.getElementById('mermaid-editor-status').textContent.includes('行目')`, status);
  n = await askedIn([], () => key('Escape'));
  check('editor: closed with nothing changed (its line ends are Windows\'), nothing is asked', n === 0 && !(await isOpen()));
  await editOf(gantt);
  await soon('editor: so does one of a kind that is not drawn', `${OPEN} && document.getElementById('mermaid-editor-status').textContent.includes('gantt')`, status);
  await type('mindmap\n  予定\n    春\n    夏');
  await until('mended, it is drawn', READY);
  await key('Enter', ['control']);
  await soon('editor: mended there', `window.__konaiDebug.state.elements[1].kind === 'mindmap'`);
  await openNew();
  const dark = await js(`(() => { const d = ${PIXELS}; let light = 0; for (let i = 0; i < d.length; i += 4) if (d[i] === 255 && d[i + 1] === 255 && d[i + 2] === 255) light++; return [[...d.slice(0, 3)].join(), light]; })()`);
  check('editor: on dark paper the preview is on that paper, a new diagram in light lines', dark[0] === '31,41,55' && dark[1] > 300, dark.join());
  await shot('dark.png');
  await key('Escape');

  {
    const read = () => JSON.parse(fs.readFileSync(file, 'utf8')).elements;
    const live = (field) => js(`window.__konaiDebug.state.live.${field}`);
    await menu('save');
    await until('the drawing is saved', `!window.__konaiDebug.state.dirty`);
    const now = await els();
    await editOf(now[1]);
    const taken = await live('taken');
    write([now[0], { ...now[1], code: 'mindmap\n  AI の文' }, at('new', 500, 'flowchart LR\n  n --> m')], { viewBackgroundColor: '#1f2937' });
    await soon('editor: a change of the file waits while it is open', `!!window.__konaiDebug.state.live.waiting`);
    const refused = await js(`window.__konaiDebug.applyOps([{ op: 'delete', ids: ['broken'] }])`);
    check('editor: operations are refused as busy', refused.ok === false && refused.error === 'busy: the Mermaid editor is open' && await live('taken') === taken, J(refused));
    await type('mindmap\n  人の文');
    await until('it is drawn', READY);
    await key('Enter', ['control']);
    await until('the change of the file is taken in', `window.__konaiDebug.state.live.taken === ${taken + 1}`);
    const merged = await els();
    check('editor: what the person wrote stays, the rest of the change comes in, and what was not taken is said', merged.length === 3 && merged.find((e) => e.id === 'gantt').code === 'mindmap\n  人の文' && await js(`window.__konaiDebug.state.live.conflicts.length`) === 1, J(merged.map((e) => [e.id, e.code])));
    await until('the drawing is saved by itself', `!window.__konaiDebug.state.dirty && !window.__konaiDebug.state.live.waiting && !window.__konaiDebug.state.live.saving`);
    // The diagram taken away in the file: closed without 更新, it goes; changed, it stays.
    for (const [say, left] of [['changed, the diagram stays though the file took it away', true], ['closed unchanged, it goes as the file has it', false]]) {
      const from = await live('taken');
      const one = (await els()).find((e) => e.id === 'gantt');
      await editOf(one);
      write(read().filter((e) => e.id !== 'gantt'), { viewBackgroundColor: '#1f2937' });
      await until('the change waits', `!!window.__konaiDebug.state.live.waiting`);
      if (left) { await type('mindmap\n  残す'); await until('it is drawn', READY); await key('Enter', ['control']); } else await key('Escape');
      await until('the change of the file is taken in', `window.__konaiDebug.state.live.taken === ${from + 1}`);
      check(`editor: ${say}`, (await els()).some((e) => e.id === 'gantt') === left);
      if (left) await until('the drawing is saved by itself', `!window.__konaiDebug.state.dirty && !window.__konaiDebug.state.live.waiting && !window.__konaiDebug.state.live.saving`);
    }
  }

  // ---- The app's × with the editor open ----
  {
    await js(`(() => { window.__konaiDebug.state.live.autosave = false; })()`);
    await js(`window.__konaiDebug.applyOps([{ op: 'move', ids: ['broken'], dx: 0, dy: 5 }])`);
    await openNew();
    await type(WROTE);
    n = await askedIn([0], () => { win.close(); return sleep(300); });
    check('editor: the app\'s × asks about what is written first; 編集に戻る: the window and the editor stay', n === 1 && asked[0].includes('Mermaid') && await isOpen() && await text() === WROTE, asked.join(' | '));
    n = await askedIn([1, 2], () => { win.close(); return sleep(600); });
    check('editor: 捨てる, then the usual question about the file; キャンセル there: the window stays, and the writing is there again', n === 2 && asked[1].includes('保存していない変更') && await isOpen() && await text() === WROTE, asked.join(' | '));
    // The session ends: nobody is asked, and nothing is lost.
    const count = (await els()).length;
    n = await askedIn([], async () => { wc.send('flush'); await until('the text is in the drawing', `window.__konaiDebug.state.elements.length === ${count + 1}`); });
    const works = path.join(profile, 'works');
    const kept = async () => fs.existsSync(works) && fs.readdirSync(works, { recursive: true }).some((f) => /\.(konai|json)$/.test(f) && fs.readFileSync(path.join(works, f), 'utf8').includes('発送'));
    await soon('editor: when the session ends what was written goes into the drawing and is kept, unasked', kept, () => (fs.existsSync(works) ? fs.readdirSync(works, { recursive: true }).join() : 'no works'));
    check('editor: nothing was asked, and it goes on from there should the window stay', n === 0 && await isOpen() && (await els()).at(-1).code === WROTE && await js(`${RUN}.textContent === '更新'`));
    await type('flowchart LR\n  途中 -->');
    wc.send('flush');
    await soon('editor: a text that cannot be drawn is kept too', `window.__konaiDebug.state.elements.at(-1).code.endsWith('途中 -->')`);
    await key('Escape');
    check('editor: closed then unasked', !(await isOpen()));
  }
  await frames();
  check('no console errors', problems.length === 0, problems.join(' | '));
  stub.msgResponse = 1;
};
