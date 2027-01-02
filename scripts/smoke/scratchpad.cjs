// The scratchpad (src/editor/scratchpad.ts), in the library drawer: the selection dragged onto it is kept as an
// item (a file of the app's data folder) and stays in the drawing where it was; an item clicked is put into the
// drawing, selected, and Ctrl+Z takes it out again; it is there in another drawing and after the drawer is read
// again; a broken file beside it stops nothing; the right-click menu takes it away. The page holds the items'
// small pictures alone (kept beside the items, made for one that has none): an item's contents are read when it
// is placed. Used by the usability step.
// Every wait is for a condition.
module.exports = async ({ check, js, key, drag, click, fs, path, profile, wc, until }) => {
  const dir = path.join(profile, 'scratchpad');
  fs.rmSync(dir, { recursive: true, force: true });
  const filesKept = () => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.endsWith('.konai')) : []);
  const count = `window.__konaiDebug.state.elements.length`;
  const cards = `document.querySelectorAll('#scratchpad-grid .pad-card').length`;
  const idle = `!window.__konaiDebug.action()`;
  const pictures = () => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.endsWith('.png')) : []);
  /** The list is read, and every card that can have a picture has it. */
  const settled = `document.getElementById('scratchpad-grid').getAttribute('aria-busy') === 'false'`;
  const fresh = async () => {
    wc.send('menu', 'new');
    await until('a new drawing is empty', `${count} === 0 && window.__konaiDebug.state.filePath === null`);
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; document.getElementById('canvas').focus(); })()`);
    await key('v');
    await until('the selection tool is on', `window.__konaiDebug.state.tool === 'selection'`);
  };
  const shapes = () => js(`window.__konaiDebug.state.elements.map((el) => ({ id: el.id, type: el.type, x: Math.round(el.x), y: Math.round(el.y), from: el.startBinding?.elementId ?? null, to: el.endBinding?.elementId ?? null, selected: window.__konaiDebug.state.selectedIds.has(el.id) }))`);
  const open = async (on) => {
    if ((await js(`document.getElementById('library').hidden`)) === on) await click('#library-button');
    await until(`the library is ${on ? 'open' : 'closed'}`, `document.getElementById('library').hidden === ${!on}`);
  };

  await fresh();
  await js(`window.__konaiDebug.applyOps([
    { op: 'create', ref: 'a', element: { type: 'rectangle', x: 330, y: 300, width: 120, height: 70, labels: { center: '受付' } } },
    { op: 'create', ref: 'b', element: { type: 'rectangle', x: 570, y: 300, width: 120, height: 70, labels: { center: '発送' } } },
    { op: 'connect', ref: 'ab', from: 'a', to: 'b', kind: 'arrow' },
  ]).ok`);
  await js(`(() => { const d = window.__konaiDebug; d.select(d.state.elements.map((el) => el.id)); })()`);
  await open(true);
  await until('the scratchpad is shown, with nothing in it', `!!document.getElementById('scratchpad').getClientRects().length && !document.getElementById('scratchpad-hint').hidden && ${cards} === 0`);
  const before = await shapes();
  const pad = await js(`(() => { const r = document.getElementById('scratchpad').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);

  // Dragged onto the scratchpad: kept there, and in the drawing as it was.
  await drag([[390, 335], [500, 300], [pad[0] - 40, pad[1]], pad]);
  await until('the drag is over', idle);
  await until('the item is kept', `${cards} === 1`);
  const after = await shapes();
  check('scratchpad: the selection dragged onto it is kept as one item, in a file of the app\'s data folder', filesKept().length === 1 && await js(`document.getElementById('scratchpad-hint').hidden && !document.getElementById('scratchpad').classList.contains('pad-aimed')`), JSON.stringify(filesKept()));
  check('scratchpad: what was dragged stays in the drawing where it was', JSON.stringify(after) === JSON.stringify(before), JSON.stringify(after));
  await until('the item has its picture', `!!document.querySelector('#scratchpad-grid .pad-card img')?.src`);
  check('scratchpad: the item\'s small picture is kept beside it', pictures().length === 1 && pictures()[0] === filesKept()[0].replace(/\.konai$/, '.png'), JSON.stringify(pictures()));

  // A drag that ends on the canvas is a move, as ever.
  await drag([[390, 335], [410, 360], [430, 385]]);
  await until('the drag is over', idle);
  const moved = await shapes();
  check('scratchpad: a drag let go on the canvas moves the selection and keeps nothing', moved[0].x === before[0].x + 40 && moved[0].y === before[0].y + 50 && await js(`${cards} === 1`) && filesKept().length === 1, JSON.stringify(moved));

  // Clicked: put into the drawing, selected; the arrow's copy is tied to the copies; Ctrl+Z takes it out.
  await click('#scratchpad-grid .pad-card');
  await until('the item is placed', `${count} === 6`);
  const placed = await shapes();
  const fresh3 = placed.slice(3), arrow = fresh3.find((el) => el.type === 'arrow'), ids = new Set(fresh3.map((el) => el.id));
  const drawerLeft = await js(`document.getElementById('library').getBoundingClientRect().left`);
  check('scratchpad: an item clicked is put into the drawing as new elements, selected, beside the drawer', fresh3.length === 3 && fresh3.every((el) => el.selected) && placed.slice(0, 3).every((el) => !el.selected)
    && !!arrow && ids.has(arrow.from) && ids.has(arrow.to) && fresh3.every((el) => el.x >= 0 && el.x < drawerLeft), JSON.stringify(placed));
  await js(`document.getElementById('canvas').focus()`);
  await key('z', ['control']);
  await until('the undo is done', `${count} === 3`);
  check('scratchpad: Ctrl+Z takes what was placed out again, and the item is still kept', JSON.stringify((await shapes()).map((el) => el.id)) === JSON.stringify(moved.map((el) => el.id)) && await js(`${cards} === 1`));

  // In another drawing, and read again with a broken file beside it.
  await fresh();
  fs.writeFileSync(path.join(dir, '0000000001-broken.konai'), '{ not a drawing');
  // (Its picture is taken away too: as an item put into the folder by hand, it gets one made.)
  fs.rmSync(path.join(dir, pictures()[0]));
  await open(false);
  await open(true);
  await until('the list is read again: the item alone, with a picture', `${settled} && ${cards} === 1 && !!document.querySelector('#scratchpad-grid .pad-card img')?.src`);
  check('scratchpad: an item without a picture gets one made, kept beside it; the broken file gets none', pictures().length === 1 && pictures()[0] === filesKept().find((n) => !n.includes('broken')).replace(/\.konai$/, '.png'), JSON.stringify(pictures()));
  await click('#scratchpad-grid .pad-card');
  await until('the item is placed in the new drawing', `${count} === 3`);
  check('scratchpad: the item is there in another drawing, read again from its file; a broken file beside it is passed over', (await shapes()).every((el) => el.selected));

  // Folded away and shown again.
  await click('#scratchpad-toggle');
  const folded = await js(`document.getElementById('scratchpad-body').hidden && document.getElementById('scratchpad-toggle').getAttribute('aria-expanded') === 'false'`);
  await click('#scratchpad-toggle');
  check('scratchpad: its title folds the list away and shows it again', folded && await js(`!document.getElementById('scratchpad-body').hidden && ${cards} === 1`));

  // Taken away by the right-click menu.
  await js(`(() => { const c = document.querySelector('#scratchpad-grid .pad-card'), r = c.getBoundingClientRect(); c.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 })); })()`);
  await click('#scratchpad-menu [data-item="removeScratch"]');
  await until('the item is gone', `${cards} === 0`);
  check('scratchpad: the right-click menu takes the item away, with its file and its picture', filesKept().length === 1 && filesKept()[0] === '0000000001-broken.konai' && pictures().length === 0 && await js(`!document.getElementById('scratchpad-hint').hidden`), JSON.stringify(filesKept()));

  // An item whose file has gone since the list was read: a click says so and takes its card away, and nothing is placed.
  await fresh();
  await js(`(() => { const d = window.__konaiDebug; d.applyOps([{ op: 'create', element: { type: 'rectangle', x: 400, y: 300, width: 120, height: 70, labels: { center: '箱' } } }]); d.select(d.state.elements.map((el) => el.id)); })()`);
  await drag([[460, 335], [500, 300], [pad[0] - 40, pad[1]], pad]);
  await until('the drag is over', idle);
  await until('the item is kept', `${cards} === 1 && ${settled}`);
  for (const n of filesKept().filter((f) => !f.includes('broken'))) fs.rmSync(path.join(dir, n));
  await click('#scratchpad-grid .pad-card');
  await until('the card is gone', `${cards} === 0`);
  check('scratchpad: an item whose file has gone places nothing, and its card is taken away', await js(`${count} === 1`));

  fs.rmSync(dir, { recursive: true, force: true });
  await open(false);
  await fresh();
};
