// Smoke step: the Mermaid elements — a file with one of each kind opened (their frames first, then the diagrams),
// drawn, the same when written again, and exported as a PNG and an SVG; a text that cannot be drawn keeps its place.
// See docs/superpowers/specs/2026-12-31-mermaid-rebuild-design.md §4.
module.exports = async function mermaidElement(ctx) {
  const { stub, check, problems, js, els, fs, path, root, profile } = ctx;
  const { menu, soon, frames } = require('./wait.cjs')(ctx);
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
  await soon('mermaid elements: a file with the six kinds, opened, is drawn', `window.__seen.slice(-6).join() === 'drawn,drawn,drawn,drawn,drawn,drawn'`, () => js(`window.__seen.slice(-6).join(' | ')`));
  check('mermaid elements: the first frame has their frames only (Mermaid is read after it), nothing is refused on the way', await js(`window.__seen.slice(0, 6).every((s) => s === 'loading') && window.__seen.every((s) => s === 'loading' || s === 'drawn')`), await js(`window.__seen.slice(0, 12).join()`));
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

  // (The canvas read back by the check above is warned of.)
  const wrong = problems.filter((p) => !p.includes('willReadFrequently'));
  check('mermaid elements: nothing went wrong in the page', wrong.length === 0, wrong.join(' | '));
};
