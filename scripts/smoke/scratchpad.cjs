// The scratchpad (src/editor/scratchpad.ts), in the library drawer: the selection dragged onto it is kept as an
// item (a file of the app's data folder) and stays in the drawing where it was; an item clicked is put into the
// drawing, selected, and Ctrl+Z takes it out again; it is there in another drawing and after the drawer is read
// again; a broken file beside it stops nothing; the right-click menu takes it away. Used by the usability step.
// Every wait is for a condition.
module.exports = async ({ check, js, key, drag, click, fs, path, profile, wc, until }) => {
  const dir = path.join(profile, 'scratchpad');
  fs.rmSync(dir, { recursive: true, force: true });
  const filesKept = () => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.endsWith('.konai')) : []);
  const count = `window.__konaiDebug.state.elements.length`;
  const cards = `document.querySelectorAll('#scratchpad-grid .pad-card').length`;
  const idle = `!window.__konaiDebug.action()`;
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
  await open(false);
  await open(true);
  await until('the item is listed again', `${cards} === 1`);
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
  check('scratchpad: the right-click menu takes the item away, with its file', filesKept().length === 1 && filesKept()[0] === '0000000001-broken.konai' && await js(`!document.getElementById('scratchpad-hint').hidden`), JSON.stringify(filesKept()));

  fs.rmSync(dir, { recursive: true, force: true });
  await open(false);
  await fresh();
};
