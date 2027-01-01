// The drawers at the right of the window (the library, the chat), each in four windows, with the small map closed
// and open: the drawer is as wide as it is to be, nothing lies over anything, every button can be pressed (the
// toolbar, the style panel, the zoom, the chat's and the small map's, the drawer's own), and a picture placed
// comes to the canvas beside it. Used by the restore step, the library open on a folder with many long names.
const WIDTH = 510, LEAVES = 300;
module.exports = async ({ win, js, clickAt, mid, mouse, pointerAt, pasteIn, pictureIn, els, pngFile, check, sleep, until, shot, menuCmd, picture }) => {
  const hidden = (id) => js(`document.getElementById('${id}').hidden`);
  const press = (id) => js(`document.getElementById('${id}').click()`);
  /** What is wrong on the page as it is; the drawer's box, and how the cards stand. */
  const look = (id) => js(`(() => {
    const bad = [], $ = (i) => document.getElementById(i), box = (e) => e.getBoundingClientRect();
    const shown = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
    const name = (e) => e.id || e.dataset.tip || e.textContent.trim().slice(0, 20) || e.tagName;
    const over = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
    const d = box($('${id}'));
    // The parts of the page beside each other.
    const parts = ['history', 'toolbar', 'zoom-bar', 'style-panel', 'chat-button', 'minimap-open', 'minimap', '${id}'].map($).filter(shown);
    parts.forEach((a, i) => {
      const r = box(a);
      if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) bad.push('out of the window: ' + a.id);
      for (const b of parts.slice(i + 1)) if (over(r, box(b))) bad.push('over each other: ' + a.id + ' / ' + b.id);
    });
    // Each control, as far as it is seen (cut by the parts that scroll): in its part, over no other, and pressed.
    for (const part of parts) {
      const controls = [part, ...part.querySelectorAll('button, input, textarea, select, h2, #library-count')].filter((e) => (e !== part || e.tagName === 'BUTTON') && shown(e));
      const seen = controls.map((e) => { let { left, right, top, bottom } = box(e);
        if (part.id === '${id}' && (left < d.left || right > d.right)) bad.push('out of the drawer: ' + name(e));
        for (let p = e; p && p !== document.body; p = p.parentElement) if (p !== e && getComputedStyle(p).overflowY !== 'visible') { const r = box(p); top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom); left = Math.max(left, r.left); right = Math.min(right, r.right); }
        return { e, left, right, top, bottom }; }).filter((r) => r.bottom - r.top > 4 && r.right - r.left > 4);
      for (const r of seen) { const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2); if (!hit || !r.e.contains(hit)) bad.push('not pressed: ' + name(r.e) + ' (under ' + (hit ? hit.id || hit.className || hit.tagName : 'nothing') + ')'); }
      if (part.id === '${id}') {
        seen.forEach((r, i) => { for (const q of seen.slice(i + 1)) if (over(r, q)) bad.push('over each other: ' + name(r.e) + ' / ' + name(q.e)); });
        for (const e of [part, ...part.querySelectorAll('div, nav, form, p')]) if (shown(e) && e.scrollWidth > e.clientWidth) bad.push('wider than its room: ' + name(e));
      }
    }
    const grid = $('library-grid'), cards = [...grid.querySelectorAll('.lib-card')].filter(shown), first = cards.length ? box(cards[0]).top : 0;
    return { width: d.width, left: d.left, right: d.right, bottom: d.bottom, bars: box($('topbar')).bottom, columns: cards.filter((c) => box(c).top === first).length, bad };
  })()`);

  const [wasW, wasH] = win.getContentSize();
  const size = async (w, h) => {
    win.setContentSize(w, h);
    for (let i = 0; i < 40 && !(await js(`innerWidth === ${w} && innerHeight === ${h}`)); i++) await sleep(50);
    await sleep(300);
    return js('[innerWidth, innerHeight]');
  };
  for (const id of ['library', 'chat']) {
    if (await hidden(id)) { await press(`${id}-button`); await until(`the ${id} is open`, `!document.getElementById('${id}').hidden`); }
    check(`${id}: the other drawer is closed while it is open`, await hidden(id === 'library' ? 'chat' : 'library'));
    for (const [askW, askH] of [[640, 480], [900, 560], [1280, 772], [1920, 1080]]) {
      // (A screen smaller than the window asked for gives a smaller one: looked at as it is.)
      const [w, h] = await size(askW, askH);
      const at = `${id} at ${w} × ${h}`, want = Math.min(WIDTH, w - LEAVES);
      await menuCmd('new');
      await until('a new drawing is empty', `window.__konaiDebug.state.elements.length === 0`);
      await js(`(() => { window.__konaiDebug.state.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
      // A picture: the library's by a click on its card, with the chat a paste while the pointer is on the drawer.
      const on = id === 'library' ? await mid(picture) : [w - 60, h / 2];
      mouse('mouseMove', ...on); await pointerAt(...on.map(Math.round));
      if (id === 'library') { await clickAt(...on); await pictureIn(0); } else { await js(`document.getElementById('canvas').focus()`); await pasteIn(pngFile(1600, 500)); }
      const im = (await els()).at(-1);
      await until('the style panel is shown', `!document.getElementById('style-panel').hidden`);
      mouse('mouseMove', 5, h - 5); await sleep(200);
      let f = await look(id);
      check(`${at}: ${want}px wide at the right edge, nothing over anything, every button pressed`, f.width === want && f.right === w && f.bottom === h && !f.bad.length, JSON.stringify(f));
      if (id === 'library') check(`${at}: the pictures stand ${want < WIDTH ? 'two' : 'four'} or more abreast`, f.columns >= (want < WIDTH ? 2 : 4), String(f.columns));
      check(`${at}: a picture placed is on the canvas beside the drawer, whole`, im?.type === 'image' && im.x >= 0 && im.x + im.width <= f.left && im.y >= f.bars && im.y + im.height <= h, JSON.stringify(im && [im.x, im.y, im.width, im.height, f.left]));
      await js(`document.getElementById('toast').hidden = true`);
      await shot(`${id}-${w}x${h}.png`);
      // With the small map open (kept open from a wider window too).
      await js(`(() => { const d = window.__konaiDebug; if (!d.state.minimapOpen) { d.state.minimapOpen = true; document.getElementById('minimap').hidden = false; document.getElementById('minimap-open').hidden = true; } })()`);
      await sleep(200);
      f = await look(id);
      check(`${at}, the small map open: nothing over anything, every button pressed`, !f.bad.length, f.bad.join(' | '));
      if (w === 1280) check(`${at}: the small map is shown, with room for it`, await js(`document.getElementById('minimap').getClientRects().length > 0`));
      await js(`document.getElementById('minimap-close').click()`);
      // Closed and opened by its button while it is there.
      await press(`${id}-button`);
      check(`${at}: its button closes it, and the canvas is whole again`, await hidden(id) && await js(`getComputedStyle(document.documentElement).getPropertyValue('--drawer-width').trim() === '0px' && !document.documentElement.classList.contains('no-map-room')`));
      await press(`${id}-button`); await until(`the ${id} is open again`, `!document.getElementById('${id}').hidden`);
      if (id === 'library') await until('its pictures are listed again', `!!document.querySelector(${JSON.stringify(picture)})`);
    }
  }
  await size(wasW, wasH);
  if (await hidden('library')) { await press('library-button'); await until('the library is open', `!document.getElementById('library').hidden`); }
};
