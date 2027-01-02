// Smoke step: the Mermaid elements (exported before they are read too; then handled by hand, as any element) — a file with one of each kind opened (their frames first, then the diagrams),
// drawn, the same when written again, and exported as a PNG and an SVG; a text that cannot be drawn keeps its place. Then each kind released into shapes, and undone.
// See docs/superpowers/specs/2026-12-31-mermaid-rebuild-design.md §4.
module.exports = async function mermaidElement(ctx) {
  const { stub, check, problems, js, els, fs, path, root, profile, key, drag, mouse, click, sleep, wc } = ctx;
  const { menu, soon, frames, until, pointerAt, picture } = require('./wait.cjs')(ctx);
  stub.msgResponse = 1;
  const sample = fs.readFileSync(path.join(root, 'tests', 'fixtures', 'mermaid-six.konai'), 'utf8');
  const open = async (name, text) => {
    const file = path.join(profile, name);
    fs.writeFileSync(file, text);
    stub.nextOpen = { canceled: false, filePaths: [file] };
    await menu('open');
    stub.nextOpen = null;
  };
  // What each frame is given to draw, kept in the order it was asked for.
  await js(`(() => { const m = window.__konaiDebug.mermaids, get = m.get; window.__seen = []; m.get = (el) => { const r = get(el); window.__seen.push(r === 'loading' ? 'loading' : r.ok ? 'drawn' : r.reason); return r; }; })()`);
  await open('six.konai', sample);
  // (That the first frame has their frames only is tests/mermaidStore.test.ts's: here it hung on how long the machine took.)
  await soon('mermaid elements: a file with the six kinds, opened, is drawn, nothing refused on the way', `window.__seen.slice(-6).join() === 'drawn,drawn,drawn,drawn,drawn,drawn' && window.__seen.every((s) => s === 'loading' || s === 'drawn')`, () => js(`window.__seen.slice(0, 12).join() + ' … ' + window.__seen.slice(-6).join()`));
  await frames();
  // Dark pixels of the canvas inside each element's box, its edge left out (a frame alone has none there).
  const dark = () => js(`(() => { const s = window.__konaiDebug.state, c = document.getElementById('canvas'), g = c.getContext('2d'), k = s.view.zoom * (window.devicePixelRatio || 1); return s.elements.map((e) => {
    const d = g.getImageData((e.x + s.view.scrollX + 3) * k, (e.y + s.view.scrollY + 3) * k, Math.max(1, (e.width - 6) * k), Math.max(1, (e.height - 6) * k)).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128 && d[i] + d[i + 1] + d[i + 2] < 200) n++; return n; }); })()`);
  const inked = await dark();
  check('mermaid elements: each of the six has its lines on the canvas', inked.length === 6 && inked.every((n) => n > 100), inked.join());
  check('mermaid elements: written again the file is the same; opening it is no change', await js(`(() => { const s = window.__konaiDebug.state, a = JSON.parse(window.__konaiDebug.sceneText()), b = JSON.parse(${JSON.stringify(sample)}); return !s.dirty && JSON.stringify(a.elements) === JSON.stringify(b.elements); })()`));

  // ---- Exported ----
  const exp = (format) => js(`window.__konaiDebug.exportDrawing(${JSON.stringify(sample)}, { format: '${format}', scale: 1 })`);
  const png = await exp('png'), svg = await exp('svg');
  const inkOf = (src) => js(`(async () => { const img = new Image(); await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = ${JSON.stringify(src)}; }); const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 300) n++; return [c.width, c.height, n]; })()`);
  const a = await inkOf(png.png), b = await inkOf(`data:image/svg+xml;base64,${Buffer.from(svg.svg).toString('base64')}`);
  check('mermaid elements: exported as a PNG and as an SVG they are the same picture', a[2] > 5000 && Math.abs(a[0] - b[0]) <= 1 && Math.abs(a[1] - b[1]) <= 1 && b[2] > a[2] * 0.6 && b[2] < a[2] * 1.6, JSON.stringify([a, b]));
  const words = await js(`[...new DOMParser().parseFromString(${JSON.stringify(svg.svg)}, 'image/svg+xml').querySelectorAll('text')].map((t) => t.textContent)`);
  check('mermaid elements: the SVG has their words as texts, an abstract method slanted, a static one underlined', ['Web', '翌日に発送', 'CUSTOMER', '聞き取り', '待機', 'Animal'].every((w) => words.includes(w)) && /font-style="italic"[^>]*>\+eat\(\)</.test(svg.svg) && />\+count\(\) : int<\/text>\n<path/.test(svg.svg), words.join(' '));

  // ---- The same picture: a PNG and an SVG, a diagram and its shapes ----
  // Their words are left out (an SVG has no fonts with it): where the SVG has them, in both pictures.
  await js(`window.__same = async (one, two, cell) => {
    const load = async (out) => { const src = out.svg ? 'data:image/svg+xml;base64,' + btoa(String.fromCharCode(...new TextEncoder().encode(out.svg))) : out.png, img = new Image(); await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = src; }); const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const x = c.getContext('2d'); x.drawImage(img, 0, 0); return x; };
    const words = (out) => { if (!out.svg) return []; const d = document.createElement('div'); d.style.cssText = 'position:fixed;left:0;top:0'; d.innerHTML = out.svg; document.body.append(d); const g = d.querySelector('svg'); g.style.cssText = 'max-width:none;width:' + g.viewBox.baseVal.width + 'px;height:' + g.viewBox.baseVal.height + 'px'; const o = g.getBoundingClientRect(), all = [...d.querySelectorAll('text')].map((t) => { const b = t.getBoundingClientRect(); const p = 12 + b.width * 0.3; return [b.left - o.left - p, b.top - o.top - 6, b.width + 2 * p, b.height + 12]; }); d.remove(); return all; };
    const pics = [await load(one.out), await load(two.out)], hide = [...words(one.words ?? one.out), ...words(two.words ?? two.out)], w = Math.min(...pics.map((p) => p.canvas.width)), h = Math.min(...pics.map((p) => p.canvas.height));
    const [a, b] = pics.map((p) => { p.fillStyle = '#ffffff'; for (const r of hide) p.fillRect(...r); return p.getImageData(0, 0, w, h).data; });
    // The mean colour of each cell; the share of the cells that have something in them whose colours differ.
    let full = 0; const off = [];
    for (let y = 0; y + cell <= h; y += cell) for (let x = 0; x + cell <= w; x += cell) { const m = [0, 0, 0, 0, 0, 0]; for (let j = y; j < y + cell; j++) for (let i = x; i < x + cell; i++) for (let k = 0; k < 3; k++) { m[k] += a[(j * w + i) * 4 + k]; m[k + 3] += b[(j * w + i) * 4 + k]; } const n = cell * cell, v = m.map((s) => s / n); if (Math.min(...v) > 250) continue; full++; if (Math.max(...[0, 1, 2].map((k) => Math.abs(v[k] - v[k + 3]))) > 40) off.push([x, y]); }
    return [full, off.length, off.slice(0, 5), pics.map((p) => [p.canvas.width, p.canvas.height].join('x')).join()];
  }; 0`);
  const six = JSON.parse(sample).elements, dress = (fillStyle) => JSON.stringify({ ...JSON.parse(sample), elements: six.map((e) => ({ ...e, backgroundColor: '#ffa8a8', fillStyle, strokeColor: '#1864ab' })) });
  for (const fillStyle of ['solid', 'hachure', 'pencil']) {
    const [full, off, ...more] = await js(`(async () => { const text = ${JSON.stringify(dress(fillStyle))}, out = (format) => window.__konaiDebug.exportDrawing(text, { format, scale: 1 }), svg = await out('svg'); return window.__same({ out: await out('png') }, { out: svg }, 4); })()`);
    check(`mermaid elements: ${fillStyle}: the PNG and the SVG are the same but for the letters`, full > 5000 && off / full < 0.01, JSON.stringify([full, off, more]));
  }
  const { code: _c, kind: _k, naturalWidth: _nw, naturalHeight: _nh, ...plain } = six[0], odd1 = { ...plain, type: 'rectangle', id: 'round', key: 'round' };
  // Released and drawn in the same place: a theme's look, colours picked, colours of the text.
  for (const [kind, over] of [
    // (Words in another colour than their box's line: it is not laid out anew.)
    ['flowchart', { code: `${six[0].code}\n  style api color:#c92a2a`, look: { box: { strokeColor: '#1864ab', backgroundColor: '#a5d8ff', fillStyle: 'hachure' }, line: { strokeColor: '#c92a2a', strokeWidth: 4 } } }],
    ['class', { backgroundColor: '#ffd8a8', strokeColor: '#2b8a3e', strokeWidth: 3 }],
    // (Made smaller, and bigger.)
    ['class', { scale: 0.5 }], ['state', { scale: 2 }],
    ['state', { code: 'stateDiagram-v2\n  [*] --> A\n  A --> B : go\n  classDef hot fill:#ff8787,stroke:#c92a2a\n  class A hot\n  classDef night fill:#1b1b4a\n  class B night' }],
  ]) {
    const { scale = 1, ...look } = over, of = six.find((e) => e.kind === kind), el = { ...of, ...look, x: 60, y: 60, width: of.width * scale, height: of.height * scale };
    // (A frame round it, so that both pictures are cut alike.)
    const round = { ...odd1, x: 0, y: 0, width: el.width + 120, height: el.height + 120 };
    await open('look.konai', JSON.stringify({ ...JSON.parse(sample), elements: [round, el] }));
    await js(`window.__konaiDebug.mermaids.whenLoaded(window.__konaiDebug.state.elements)`);
    const was = await js(`window.__konaiDebug.sceneText()`), done = await js(`window.__konaiDebug.applyOps([{ op: 'mermaid', key: ${JSON.stringify(el.key)}, release: true }]).ok`), now = await js(`window.__konaiDebug.sceneText()`);
    const [full, off, ...more] = await js(`(async () => { const out = async (text, format) => window.__konaiDebug.exportDrawing(text, { format, scale: 1 }), a = ${JSON.stringify(was)}, b = ${JSON.stringify(now)}; return window.__same({ out: await out(a, 'svg') }, { out: await out(b, 'svg') }, 16); })()`);
    check(`mermaid elements: ${kind}${scale === 1 ? '' : ` × ${scale}`}: released, it is the same picture`, done && full > 60 && off / full < 0.06, JSON.stringify([done, full, off, more]));
  }

  // ---- Texts that cannot be drawn, and one that asks for a theme ----
  const odd = JSON.parse(sample);
  odd.elements = odd.elements.slice(0, 3);
  odd.elements[0].code = 'flowchart LR\n  a -->\n';
  odd.elements[1].code = 'gantt\n  title Plan';
  odd.elements[2].code = '%%{init: {"theme":"forest"}}%%\nflowchart LR\n  a --> b';
  await js(`window.__seen.length = 0`);
  await open('odd.konai', JSON.stringify(odd));
  await soon('mermaid elements: a text that asks for a theme is drawn once it is read', `window.__seen.at(-1) === 'drawn'`, () => js(`window.__seen.join(' | ')`));
  check('mermaid elements: texts that cannot be drawn keep their elements, and stay as they were when written', (await els()).length === 3 && await js(`JSON.parse(window.__konaiDebug.sceneText()).elements.map((e) => e.code).join('§') === ${JSON.stringify(odd.elements.map((e) => e.code).join('§'))}`));
  const said = (await js(`window.__konaiDebug.exportDrawing(${JSON.stringify(JSON.stringify(odd))}, { format: 'svg' })`)).svg;
  check('mermaid elements: they say why in their frames', (said.match(/Mermaid 図を描けません/g) ?? []).length === 2 && /行目: /.test(said) && /gantt/.test(said));

  // ---- An export waits for what is not read yet ----
  // (A theme no text has asked for so far is still to be read when the export begins: not waited for, the picture
  // would have the frame alone.)
  const themed = (theme) => JSON.stringify({ ...odd, elements: [{ ...odd.elements[2], code: `%%{init: {"theme":"${theme}"}}%%\nflowchart LR\n  a[${theme} words] --> b` }] });
  const waited = (await js(`window.__konaiDebug.exportDrawing(${JSON.stringify(themed('neutral'))}, { format: 'svg' })`)).svg;
  check('mermaid elements: an SVG waits until the diagram can be drawn', waited.includes('>neutral words<'), `${waited.length}`);
  const late = await inkOf((await js(`window.__konaiDebug.exportDrawing(${JSON.stringify(themed('base'))}, { format: 'png', scale: 1 })`)).png);
  check('mermaid elements: so does a PNG', late[2] > 300, late.join());

  // ---- Handled by hand ----
  // Three diagrams: one drawn, one whose text cannot be drawn, one Mermaid is still being read for (held so here).
  const at = (id, y, code) => ({ ...odd.elements[0], id, key: id, x: 420, y, width: 300, height: 100, naturalWidth: 300, naturalHeight: 100, code });
  const three = { ...odd, elements: [at('good', 90, 'flowchart LR\n  a --> b'), at('bad', 250, 'gantt\n  title x'), at('slow', 410, 'flowchart LR\n  c --> d')] };
  await js(`(() => { const m = window.__konaiDebug.mermaids, get = m.get; m.get = (el) => (el.code.includes('c --> d') ? 'loading' : get(el)); })()`);
  await open('three.konai', JSON.stringify(three));
  await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; document.getElementById('canvas').focus(); })()`);
  await key('v');
  const find = async (id) => (await els()).find((e) => e.key === id);
  const chosen = () => js(`(() => { const s = window.__konaiDebug.state; return s.elements.filter((e) => s.selectedIds.has(e.id)).map((e) => e.key).join(); })()`);
  const frameNow = () => js(`window.__konaiDebug.frameOnScreen()`);
  const press = async (x, y) => { mouse('mouseMove', x, y); mouse('mouseDown', x, y); mouse('mouseUp', x, y); await sleep(60); };
  const near = (a, b, by = 1.5) => Math.abs(a - b) <= by;
  const undo = async (n) => { for (let i = 0; i < n; i++) await key('z', ['control']); };
  const base = JSON.stringify(await els());
  for (const [id, what] of [['good', 'a diagram'], ['bad', 'one that cannot be drawn'], ['slow', 'one not read yet']]) {
    const was = await find(id), cx = was.x + 150, cy = was.y + 50;
    await press(cx, cy);
    const picked = await chosen();
    await drag([[cx, cy], [cx + 30, cy + 10], [cx + 60, cy + 20]]);
    const moved = await find(id);
    let f = await frameNow();
    await drag([f.handles.se, [f.handles.se[0] + 20, f.handles.se[1]], [f.handles.se[0] + 60, f.handles.se[1]]]);
    const corner = await find(id);
    f = await frameNow();
    await drag([f.handles.e, [f.handles.e[0] - 30, f.handles.e[1]], [f.handles.e[0] - 60, f.handles.e[1]]]);
    const edge = await find(id);
    f = await frameNow();
    await drag([f.rotation, [f.center[0] + 60, f.center[1] - 60], [f.center[0] + 90, f.center[1]]]);
    const turned = await find(id);
    check(`mermaid elements: ${what} is picked by a press in it, moved, resized with its proportions kept (a corner and a side), and turned`,
      picked === id && near(moved.x, was.x + 60) && near(moved.y, was.y + 20) && moved.width === 300
      && near(corner.width, 360) && near(corner.width / corner.height, 3, 0.001) && near(corner.x, moved.x) && near(corner.y, moved.y)
      && near(edge.width, 300) && near(edge.width / edge.height, 3, 0.001) && near(edge.y + edge.height / 2, corner.y + corner.height / 2)
      && near(turned.angle, Math.PI / 2, 0.05) && turned.code === was.code, JSON.stringify([picked, moved, corner, edge, turned].map((e) => (typeof e === 'string' ? e : [e.x, e.y, e.width, e.height, e.angle]))));
    await undo(4);
  }
  // While a corner is dragged the diagram is not made anew, once it is let go it is. (Told by rough.js's chance: 48271 is what its numbers are made with.)
  await press(570, 140);
  const [hx, hy] = (await frameNow()).handles.se;
  await js(`(() => { const imul = Math.imul; window.__made = 0; window.__imul = imul; Math.imul = (a, b) => { if (a === 48271) window.__made++; return imul(a, b); }; })()`);
  mouse('mouseMove', hx, hy);
  mouse('mouseDown', hx, hy);
  for (const by of [20, 40, 60]) { wc.sendInputEvent({ type: 'mouseMove', x: Math.round(hx + by), y: Math.round(hy + by / 3), button: 'left', modifiers: ['leftButtonDown'] }); await pointerAt(hx + by, hy + by / 3, 'a corner dragged'); await frames(); }
  const grown = (await find('good')).width, whileHeld = await js('window.__made');
  mouse('mouseUp', hx + 60, hy + 20);
  await soon('mermaid elements: a diagram let go after its corner was dragged is made at its new size', 'window.__made > 0', () => js('window.__made'));
  check('mermaid elements: while its corner is dragged it is not made anew', grown > 340 && whileHeld === 0, `${grown} ${whileHeld}`);
  await js('Math.imul = window.__imul; 0');
  await undo(1);
  check('mermaid elements: each of these is one step back', JSON.stringify(await els()) === base);

  // The panel: its rows, nothing that does nothing to it.
  await press(570, 140);
  const rows = () => js(`[...document.querySelectorAll('#style-panel section[data-section]')].filter((s) => !s.hidden && s.offsetParent !== null).map((s) => s.dataset.section).join()`);
  check('mermaid elements: the panel has the style of its lines and boxes only', await rows() === 'strokeColor,fontFamily,labelSize,backgroundColor,strokeWidth,roughness,opacity', await rows());
  await js(`document.querySelector('.swatches[data-prop="strokeColor"][data-palette~="shape"] [data-value="#e03131"]').click()`);
  await frames();
  const red = await js(`(() => { const s = window.__konaiDebug.state, e = s.elements.find((x) => x.key === 'good'), c = document.getElementById('canvas'), k = window.devicePixelRatio || 1, d = c.getContext('2d').getImageData((e.x + 8) * k, (e.y + 8) * k, (e.width - 16) * k, (e.height - 16) * k).data; let red = 0, dark = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] > 200 && d[i + 1] < 90 && d[i + 2] < 90) red++; if (d[i] + d[i + 1] + d[i + 2] < 150) dark++; } return [e.strokeColor, red, dark]; })()`);
  check('mermaid elements: a colour picked there is the colour of its lines and words', red[0] === '#e03131' && red[1] > 100 && red[2] === 0, red.join());
  await js(`document.getElementById('canvas').focus()`);
  await undo(1);

  // Copied: Ctrl+D, and Ctrl+C, Ctrl+V; stacked; grouped; deleted; each undone.
  await key('d', ['control']);
  const twin = (await els()).at(-1);
  await key('c', ['control']);
  mouse('mouseMove', 950, 600); await pointerAt(950, 600);
  await key('v', ['control']);
  await until('the pasted diagram is there', `window.__konaiDebug.state.elements.length === 5`);
  const list = await els(), pasted = list.at(-1);
  check('mermaid elements: duplicated, and copied and pasted, with their text and size', twin.code === three.elements[0].code && twin.key === undefined && twin.id !== 'good' && near(pasted.x + 150, 950) && near(pasted.y + 50, 600) && pasted.code === twin.code && pasted.width === 300 && new Set(list.map((e) => e.id)).size === 5, JSON.stringify(list.slice(3)));
  await undo(2);
  await press(570, 140);
  await key('Up', ['control', 'shift']);
  const front = (await els()).map((e) => e.key).join();
  // A box drawn round all three takes them; grouped, a press on one takes all.
  await key('Escape');
  await drag([[400, 80], [700, 400], [760, 540]]);
  const boxed = await chosen();
  await key('g', ['control']);
  await key('Escape');
  await press(570, 300);
  const grouped = await chosen();
  await key('Delete');
  const left = (await els()).length;
  await undo(3);
  check('mermaid elements: brought to the front, taken by a box drawn round them, grouped, deleted — and all of it undone', front === 'bad,slow,good' && boxed === 'bad,slow,good' && grouped === 'bad,slow,good' && left === 0 && JSON.stringify(await els()) === base, [front, boxed, grouped, left].join(' / '));

  // An arrow drawn from one to the other is tied to both, and follows the one that is moved.
  await key('Escape');
  await key('a');
  await drag([[721, 300], [850, 250], [850, 141], [722, 141]]);
  const ends = async () => { const l = (await els()).find((e) => e.type === 'arrow'); const p = l.points.at(-1); return { from: l.startBinding?.elementId, to: l.endBinding?.elementId, end: [l.x + p[0], l.y + p[1]] }; };
  const tied = await ends();
  await key('v');
  await key('Escape');
  await press(500, 110);
  await drag([[500, 110], [480, 130], [440, 150]]);
  const after = await ends(), there = await find('good');
  check('mermaid elements: an arrow is tied to their boxes and follows when one is moved', tied.from === 'bad' && tied.to === 'good' && after.to === 'good' && there.x === 360 && near(tied.end[1], 194) && near(after.end[1], there.y + 104) && after.end[0] > there.x && after.end[0] < there.x + 300, JSON.stringify([tied, after]));

  // ---- The style panel, a style copied, a theme laid on ----
  {
    const shots = process.env.KONAI_MERMAID_SHOTS;
    const shot = async (name) => { if (shots) { await js(`document.getElementById('toast').hidden = true`); await frames(); fs.writeFileSync(path.join(shots, name), (await picture()).toPNG()); } };
    const plain = at('plan', 100, 'flowchart LR\n  subgraph 社内\n  a[受付] -->|依頼| b{確認}\n  end\n  b --> c[(台帳)]'), box = { ...odd.elements[0], type: 'rectangle', id: 'box', key: 'box', x: 420, y: 480, width: 160, height: 80, labels: { center: '四角' } };
    for (const k of ['code', 'kind', 'naturalWidth', 'naturalHeight']) delete box[k];
    const elements = [{ ...plain, width: 600, height: 150, naturalWidth: 600, naturalHeight: 150 }, { ...at('said', 280, 'flowchart LR\n  a[赤い枠] --> b[ふつう]\n  style a fill:#ffe3e3,stroke:#c92a2a'), width: 500 }, box];
    await open('look.konai', JSON.stringify({ ...odd, elements }));
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; document.getElementById('canvas').focus(); })()`);
    await key('v');
    const select = (...ids) => js(`window.__konaiDebug.select(${JSON.stringify(ids)}); 0`);
    const rows = () => js(`(() => { const p = document.getElementById('style-panel'), on = (e) => !!e.offsetParent; return { sections: [...p.querySelectorAll('section')].filter(on).map((s) => s.dataset.section).join(), hint: on(document.getElementById('mermaid-hint')), none: [...p.querySelectorAll('[data-value="transparent"]')].filter(on).map((b) => b.closest('[data-prop]').dataset.prop).join(), pressed: [...p.querySelectorAll('[aria-pressed=true]')].filter(on).map((b) => (b.closest('[data-prop]')?.dataset.prop ?? b.parentElement.id) + '=' + (b.dataset.value ?? b.dataset.angle)).join() }; })()`);
    const same = async (list) => JSON.stringify(await els()) === JSON.stringify(list), was = await els();
    await select('plan');
    const first = await rows();
    await shot('panel-before.png');
    await click('[data-prop="backgroundColor"][data-palette="shape"] [data-value="#a5d8ff"]');
    const filled = await find('plan'), second = await rows();
    check('mermaid look: the panel has the rows of a diagram, なし for the fill alone, no word of the text\'s colours where it writes none', first.sections === 'strokeColor,fontFamily,labelSize,backgroundColor,strokeWidth,roughness,opacity' && first.none === 'backgroundColor' && !first.hint && second.sections.includes('fillStyle') && second.pressed.includes('backgroundColor=#a5d8ff'), JSON.stringify([first, second]));
    check('mermaid look: a fill picked is the diagram\'s', filled.backgroundColor === '#a5d8ff' && filled.code === plain.code);
    await key('z', ['control']);
    check('mermaid look: one Ctrl+Z takes it back', await same(was));
    // With a shape: both, one step.
    await select('plan', 'box');
    await click('[data-prop="strokeColor"][data-palette~="shape"] [data-value="#2f9e44"]');
    await click('[data-prop="backgroundColor"][data-palette="shape"] [data-value="#b2f2bb"]');
    await click('[data-prop="fillStyle"] [data-value="pencil"]');
    await click('#fill-angle [data-angle="0"]');
    await click('[data-prop="strokeWidth"][data-palette~="shape"] [data-value="4"]');
    const both = [await find('plan'), await find('box')].map((e) => [e.strokeColor, e.backgroundColor, e.fillStyle, e.fillAngle, e.strokeWidth].join());
    check('mermaid look: chosen with a shape, both take what is picked', both[0] === '#2f9e44,#b2f2bb,pencil,0,4' && both[1] === both[0], both.join(' / '));
    await select('plan');
    await shot('panel-after.png');
    // A style copied to the other diagram, whose own colours stay (the panel says so).
    await key('c', ['control', 'alt']);
    await select('said');
    const hinted = await rows();
    await key('v', ['control', 'alt']);
    const [plan, said] = [await find('plan'), await find('said')];
    check('mermaid look: a style copied goes to another diagram; the panel says that the colours of its text stay', hinted.hint && ['strokeColor', 'backgroundColor', 'fillStyle', 'fillAngle', 'strokeWidth'].every((k) => said[k] === plan[k]) && !(await js(`'mermaid' in window.__konaiDebug.state.currentStyle`)), JSON.stringify([hinted, said]));
    await shot('panel-text-colours.png');
    await undo(6);
    check('mermaid look: each of it was one step', await same(was));
    // A theme laid on, as the settings window does; what is picked goes over it.
    await js(`(() => { window.__konaiDebug.select([]); window.__konaiDebug.applyOps([{ op: 'theme', name: 'pop', restyle: true }]); return 0; })()`);
    const themed = await find('plan');
    await shot('theme-pop.png');
    await select('plan');
    const shown = await rows();
    await click('[data-prop="strokeColor"][data-palette~="shape"] [data-value="#e03131"]');
    const over = await find('plan');
    check('mermaid look: a theme laid on is its look, and the panel\'s; what is picked goes over it', !!themed.look?.box?.backgroundColor && shown.sections.includes('fillStyle') && over.strokeColor === '#e03131' && !over.look.box.strokeColor && over.look.box.backgroundColor === themed.look.box.backgroundColor, JSON.stringify([themed.look, shown, over.look]));
    await undo(2);
    check('mermaid look: the theme and what was picked are undone', await same(was));
  }

  // ---- The size and the font of its words, picked in the panel; bold in a part of a line ----
  {
    const shots = process.env.KONAI_MERMAID_SHOTS;
    const shot = async (name) => { if (shots) { await js(`document.getElementById('toast').hidden = true`); await frames(); fs.writeFileSync(path.join(shots, name), (await picture()).toPNG()); } };
    await open('words.konai', JSON.stringify({ ...odd, elements: [] }));
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; window.__konaiDebug.applyOps([
      { op: 'mermaid', key: 'plan', x: 420, y: 90, text: ${JSON.stringify('flowchart LR\n  a["`注文 **bold** *sl* です`"] -->|保存| b{在庫}')} }, { op: 'create', element: { type: 'rectangle', key: 'box', x: 1000, y: 420, width: 160, height: 80, labels: { center: '四角' } } },
      { op: 'connect', key: 'tie', from: 'plan', to: 'box' }, { op: 'mermaid', key: 'sized', x: 420, y: 560, text: ${JSON.stringify('%%{init: {"themeVariables":{"fontSize":"24px"}}}%%\nflowchart LR\n  c[大きさ] --> d[そのまま]\n  style c color:#c92a2a')} }]); document.getElementById('canvas').focus(); return 0; })()`);
    await key('v');
    const select = async (name) => js(`window.__konaiDebug.select(${JSON.stringify([(await find(name)).id])}); 0`), was = await els(), plan = await find('plan');
    const slide = (v, done) => js(`(() => { const r = document.getElementById('text-size'); r.value = '${v}'; r.dispatchEvent(new Event('input')); ${done ? "r.dispatchEvent(new Event('change'));" : ''} return 0; })()`);
    const panel = () => js(`[document.getElementById('text-size').value, document.querySelector('#font-button .font-name').textContent, document.getElementById('mermaid-hint').hidden ? '' : document.getElementById('mermaid-hint').textContent].join('|')`);
    await select('plan');
    check('mermaid words: a new diagram has 20, and the panel shows it', plan.labelSize === 20 && (await panel()).startsWith('20|'), JSON.stringify([plan.labelSize, await panel()]));
    await shot('words-20.png');
    for (const v of [24, 30]) await slide(v, false);
    await slide(36, true);
    const big = await find('plan'), tie = (await els()).find((e) => e.key === 'tie');
    check('mermaid words: another size lays it out again where it stands, 1:1, and the line from outside goes with it', big.labelSize === 36 && big.x === plan.x && big.y === plan.y && big.width > plan.width && near(big.width, big.naturalWidth) && tie.points.length > 1 && JSON.stringify([tie.x, tie.y]) !== JSON.stringify((({ x, y }) => [x, y])(was.find((e) => e.key === 'tie'))), JSON.stringify([big, tie]));
    await shot('words-36.png');
    await key('z', ['control']);
    check('mermaid words: a drag of the slider is one step back', JSON.stringify(await els()) === JSON.stringify(was));
    await select('plan');
    await click('#font-button'); await sleep(200); await click('#font-menu [data-item="yusei-magic"]');
    const other = await find('plan');
    check('mermaid words: a font picked is the diagram\'s, and one step back', other.labelFont === 'yusei-magic' && other.x === plan.x && other.labelSize === 20 && other.naturalWidth !== undefined, JSON.stringify(other));
    await shot('words-font.png');
    await js(`document.getElementById('canvas').focus()`);
    await key('z', ['control']);
    check('mermaid words: … and back', JSON.stringify(await els()) === JSON.stringify(was));
    // Set by operations: the characters of the font are asked for (the words are drawn in it once they came).
    const klee = () => js(`document.fonts.check('20px "Klee One"', '注文保存在庫')`), before = await klee();
    await js(`window.__konaiDebug.applyOps([{ op: 'update', id: 'plan', set: { labelFont: 'klee-one' } }]); 0`);
    await soon('mermaid words: a font set by an operation is fetched for the words', `document.fonts.check('20px "Klee One"', '注文保存在庫')`);
    check('mermaid words: … it was not there before', !before);
    await undo(1);
    await select('sized');
    check('mermaid words: a text that says its size and a colour: the panel says that both stay', (await panel()).endsWith('|文に書いた色と大きさはそのままです'), await panel());
    await shot('words-said.png');
    // In an SVG each run begins where the one before it ends.
    const said = (await js(`window.__konaiDebug.exportDrawing(window.__konaiDebug.sceneText(), { format: 'svg' })`)).svg;
    const runs = await js(`[...new DOMParser().parseFromString(${JSON.stringify(said)}, 'image/svg+xml').querySelectorAll('text')].map((t) => [t.textContent, +t.getAttribute('x'), +(t.getAttribute('textLength') ?? 0), t.getAttribute('font-weight') ?? '', t.getAttribute('font-style') ?? '', +t.getAttribute('y')])`);
    const line = runs.slice(runs.findIndex((r) => r[0].startsWith('注文'))), of = line.filter((r) => r[5] === line[0][5] && r[0] !== '在庫').slice(0, 3);
    check('mermaid words: bold and slanted in a part of a line, one after another with no gap, in the SVG too', of.length === 3 && of[1][0] === 'bold' && of[1][3] === 'bold' && of.slice(1).every((r, i) => Math.abs(of[i][1] + of[i][2] - r[1]) < 0.1), JSON.stringify(runs));
  }

  // ---- Released by the right-click menu ----
  {
    const shots = process.env.KONAI_MERMAID_SHOTS;
    const shot = async (name) => { if (shots) { await js(`(() => { document.getElementById('toast').hidden = true; window.__konaiDebug.select([]); })()`); await frames(); fs.writeFileSync(path.join(shots, name), (await picture()).toPNG()); } };
    await open('release.konai', sample);
    await js(`(() => { window.__konaiDebug.state.view = { zoom: 1, scrollX: 0, scrollY: 0 }; document.getElementById('canvas').focus(); })()`);
    await key('v');
    const all = await els();
    /** Released from its menu, the question answered with `say`; how often one was asked. */
    const release = async (el, say) => {
      await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: ${340 - el.x}, scrollY: ${120 - el.y} }; window.__konaiDebug.select([]); document.getElementById('toast').hidden = true; })()`);
      const [x, y] = [340 + el.width / 2, 120 + el.height / 2].map(Math.round), asked = stub.asked;
      mouse('mouseMove', x, y); await pointerAt(x, y);
      for (const t of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type: t, x, y, button: 'right', clickCount: 1 });
      await until('the right-click menu opens', `!!document.querySelector('#context-menu [data-item=mermaidRelease]')?.offsetParent`);
      stub.msgResponse = say;
      await click('#context-menu [data-item=mermaidRelease]');
      await until('the question is answered', `!window.__konaiDebug.asking()`);
      return () => stub.asked - asked;
    };
    const toast = () => js(`(() => { const t = document.getElementById('toast'); return t.hidden ? '' : t.textContent; })()`);
    const [first] = all;
    let asked = await release(first, 1);
    await until('it is asked', () => asked() === 1);
    await sleep(150); // (Nothing is to happen: there is nothing to wait for.)
    check('release: キャンセル leaves the diagram', JSON.stringify(await els()) === JSON.stringify(all) && stub.lastBox.message.includes('解除'), stub.lastBox.message);
    const want = { flowchart: 'web>api:web,api', sequence: '客>店:客.life,店.life', er: 'CUSTOMER>ORDER:CUSTOMER,ORDER', mindmap: 'root>調査:root,調査', state: '待機>実行:待機,実行', class: 'Animal>Dog:Animal,Dog' };
    for (const el of all) {
      await js(`(() => { window.__konaiDebug.state.view = { zoom: 1, scrollX: ${340 - el.x}, scrollY: ${120 - el.y} }; })()`);
      await shot(`release-${el.kind}-before.png`);
      asked = await release(el, 0);
      await soon(`release: ${el.kind}: asked once, the diagram is boxes and lines`, `!window.__konaiDebug.state.elements.some((e) => e.id === ${JSON.stringify(el.id)})`);
      const now = await els(), mine = now.filter((e) => !all.some((o) => o.id === e.id)), [name, ends] = want[el.kind].split(':');
      const line = mine.find((e) => e.key === name), tied = [line?.startBinding, line?.endBinding].map((b) => mine.find((e) => e.id === b?.elementId)?.key).join();
      check(`release: ${el.kind}: called by its ids, the line tied, all of it chosen; the others as they were`, asked() === 1 && tied === ends && JSON.stringify(now.filter((e) => all.some((o) => o.id === e.id))) === JSON.stringify(all.filter((e) => e !== el))
        && await js(`window.__konaiDebug.state.selectedIds.size`) === mine.length, JSON.stringify([asked(), tied, mine.map((e) => e.key)]));
      const said = await toast();
      check(`release: ${el.kind}: it says so${el.kind === 'class' ? ', with what is not kept' : ''}`, el.kind === 'class' ? said.startsWith('図形にしました（引き継げないもの: ') && said.includes('塗った三角') : said === '図形にしました' || (el.kind === 'mindmap' && said.includes('箱の形')), said);
      if (el.kind === 'sequence') check('release: sequence: its note is there, as it was seen', mine.some((e) => [e.text, ...Object.values(e.labels ?? {})].includes('翌日に発送')) && await js(`window.__konaiDebug.state.kinds.length`) === 0);
      await shot(`release-${el.kind}-after.png`);
      await js(`document.getElementById('canvas').focus()`);
      await undo(1);
      check(`release: ${el.kind}: one Ctrl+Z brings the diagram back`, JSON.stringify(await els()) === JSON.stringify(all) && await js(`window.__konaiDebug.state.kinds.length`) === 0);
    }
    // Made smaller or bigger first: as big as it was seen — its words, and on as many lines as at 1:1 (measured here by the canvas).
    const sceneText = () => js(`window.__konaiDebug.sceneText()`);
    /** The lines of words in a picture of a drawing, and how big each is. (An export takes the window's drawing away: last of all.) */
    const wordsIn = (text) => js(`(async () => { const out = await window.__konaiDebug.exportDrawing(${JSON.stringify(text)}, { format: 'svg' });
      return [...new DOMParser().parseFromString(out.svg, 'image/svg+xml').querySelectorAll('text')].map((t) => [t.textContent, parseFloat(t.getAttribute('font-size'))]); })()`);
    const biggest = (words) => Math.max(...words.map(([, size]) => size)), corner = (list) => [Math.min(...list.map((e) => e.x)), Math.min(...list.map((e) => e.y))];
    for (const { kind, code, key: name } of six) {
      // (As one is placed now, its words 20 big.)
      const [made] = JSON.parse(await js(`window.__konaiDebug.applyOpsTo(${JSON.stringify(JSON.stringify({ ...JSON.parse(sample), elements: [] }))}, ${JSON.stringify([{ op: 'mermaid', key: name, text: code, x: 0, y: 0 }])})`)).elements;
      const one = {};
      for (const k of [1, 0.5, 2]) {
        await open(`scaled-${kind}-${k}.konai`, JSON.stringify({ ...JSON.parse(sample), elements: [{ ...made, width: made.width * k, height: made.height * k }] }));
        await js(`window.__konaiDebug.mermaids.whenLoaded(window.__konaiDebug.state.elements)`);
        const was = await els(), before = await sceneText(), look = () => js(`(() => { window.__konaiDebug.state.view = { zoom: 1, scrollX: 340, scrollY: 120 }; })()`);
        await look();
        await shot(`scaled-${kind}-${k}-before.png`);
        await release(was[0], 0);
        await until(`${kind} × ${k} to be released`, `!window.__konaiDebug.state.elements.some((e) => e.type === 'mermaid')`);
        await look();
        await shot(`scaled-${kind}-${k}-after.png`);
        const now = await els(), after = await sceneText();
        await js(`document.getElementById('canvas').focus()`);
        await undo(1);
        check(`release: ${kind} × ${k}: one Ctrl+Z brings the diagram back as big as it was`, JSON.stringify(await els()) === JSON.stringify(was));
        const seen = await wordsIn(before), words = await wordsIn(after), [left, top] = corner(now);
        if (k === 1) { Object.assign(one, { words, left, top }); continue; }
        // (A diagram's own picture is drawn k times as big: its words say their size at 1:1.)
        check(`release: ${kind} × ${k}: its words as big as they were seen, on the lines they are on at 1:1, its top left where the diagram's was`, words.length > 2 && words.length === one.words.length && words.every(([t, size], i) => t === one.words[i][0] && Math.abs(size - one.words[i][1] * k) < 0.11)
          && Math.abs(biggest(words) - biggest(seen) * k) < 0.11 && Math.abs(left - one.left * k) < 1 && Math.abs(top - one.top * k) < 1, JSON.stringify([words, seen, left, top, one]).slice(0, 1500));
      }
    }
    // Wider than the window once it is laid out konai's way, a line from outside tied to it: all of it is shown, the line named.
    const base = { ...odd.elements[0], code: undefined, kind: undefined, naturalWidth: undefined, naturalHeight: undefined };
    await open('outside.konai', JSON.stringify({ ...odd, elements: [
      { ...base, type: 'rectangle', id: 'store', key: 'store', x: 100, y: 500, width: 120, height: 60, labels: { center: '倉庫' } },
      at('plan', 100, `flowchart LR\n  ${Array.from({ length: 9 }, (_, i) => `b${i}`).join(' --> ')}`),
      { ...base, type: 'arrow', id: 'tie', key: 'tie', x: 220, y: 500, width: 200, height: -300, points: [[0, 0], [200, -300]], endArrowhead: 'arrow', startBinding: { elementId: 'store' }, endBinding: { elementId: 'plan' } },
    ] }));
    asked = await release(await find('plan'), 0);
    await soon('release: the line from outside that is tied no more is named', `(() => { const t = document.getElementById('toast'); return !t.hidden && t.textContent === '図形にしました（外からの線の結びが外れました: 「倉庫」との線）'; })()`, toast);
    const [tie, view] = [await find('tie'), await js(`window.__konaiDebug.state.view`)], [wide, high] = await js(`[innerWidth, innerHeight]`);
    const out = (await els()).filter((e) => !['store', 'tie'].includes(e.key)).filter((e) => (e.x + view.scrollX) * view.zoom < 0 || (e.x + e.width + view.scrollX) * view.zoom > wide || (e.y + view.scrollY) * view.zoom < 0 || (e.y + e.height + view.scrollY) * view.zoom > high);
    check('release: all of it is on the screen, not closer than before; the line is there', out.length === 0 && view.zoom <= 1 && tie.startBinding?.elementId === 'store' && !tie.endBinding, JSON.stringify([out.map((e) => e.key), view, tie.endBinding]));
    // One that cannot be drawn: said why, nothing asked, nothing changed.
    await open('broken.konai', JSON.stringify({ ...odd, elements: [at('bad', 100, 'gantt\n  title x')] }));
    asked = await release(await find('bad'), 0);
    await soon('release: one that cannot be drawn is left, and why is said', `(() => { const t = document.getElementById('toast'); return !t.hidden && t.textContent.includes('解除できません') && t.textContent.includes('gantt'); })()`, toast);
    check('release: nothing is asked of it', asked() === 0 && (await els())[0].type === 'mermaid');
    stub.msgResponse = 1;
  }

  // (The canvas read back by the check above is warned of.)
  const wrong = problems.filter((p) => !p.includes('willReadFrequently'));
  check('mermaid elements: nothing went wrong in the page', wrong.length === 0, wrong.join(' | '));
};
