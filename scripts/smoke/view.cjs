// Smoke step: a diagram that was just made or opened is in sight — under no toolbar, behind no panel at the right.
// Taken in from Mermaid, made from a template, opened from a file written elsewhere (the MCP server's: no view of
// its own), with the AI chat's panel open; and what a person is looking at stays where it is when something is
// added to a drawing that holds things.
// Every wait is for a condition (see `until`), none for a time.
module.exports = async function view({ fs, path, profile, stub, sleep, check, wc, js, click, els, view }) {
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
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
  };
  /**
   * Where the drawing is on the screen, and the room it may be in: under the toolbar's lower edge, left of an open
   * panel. `hidden` names the sides it is out of sight on ('' for none).
   */
  const sight = (keys = null) => js(`(() => {
    const d = window.__konaiDebug, v = d.state.view, only = ${JSON.stringify(keys)};
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const el of d.state.elements) {
      if (only === 'selected' ? !d.state.selectedIds.has(el.id) : only && !only.includes(el.key)) continue;
      const xs = el.points?.length ? el.points.map((p) => el.x + p[0]) : [el.x, el.x + el.width];
      const ys = el.points?.length ? el.points.map((p) => el.y + p[1]) : [el.y, el.y + el.height];
      x0 = Math.min(x0, ...xs); x1 = Math.max(x1, ...xs); y0 = Math.min(y0, ...ys); y1 = Math.max(y1, ...ys);
    }
    const box = [(x0 + v.scrollX) * v.zoom, (y0 + v.scrollY) * v.zoom, (x1 + v.scrollX) * v.zoom, (y1 + v.scrollY) * v.zoom].map(Math.round);
    const panel = [...document.querySelectorAll('#chat, #library')].find((p) => !p.hidden && p.getBoundingClientRect().width > 0);
    const room = [0, Math.round(document.getElementById('topbar').getBoundingClientRect().bottom), Math.round(panel ? panel.getBoundingClientRect().left : window.innerWidth), window.innerHeight];
    const hidden = [box[0] < room[0] ? 'left' : '', box[1] < room[1] ? 'top' : '', box[2] > room[2] ? 'right' : '', box[3] > room[3] ? 'bottom' : ''].filter(Boolean).join();
    return { box, room, hidden, zoom: v.zoom };
  })()`);
  const told = (s) => `drawing ${s.box.join()} in room ${s.room.join()} at ${Math.round(s.zoom * 100)}%${s.hidden ? `, hidden: ${s.hidden}` : ''}`;
  const shot = async (name) => { if (process.env.KONAI_SHOT_DIR) fs.writeFileSync(path.join(process.env.KONAI_SHOT_DIR, name), (await wc.capturePage()).toPNG()); };
  const more = async (item) => {
    await click('#more-button');
    await until('the … menu opens', `!!document.querySelector('#more-menu [data-item="${item}"]')?.offsetParent`);
    await click(`#more-menu [data-item="${item}"]`);
  };
  const FLOW = 'flowchart LR\n  user([利用者]) --> web[Web]\n  web --> api[API]\n  api --> db[(DB)]';
  const importMermaid = async (text, n) => {
    await more('mermaid');
    await until('the Mermaid window opens', `!document.getElementById('mermaid-import').hidden`);
    await js(`(() => { const t = document.getElementById('mermaid-import-text'); t.focus(); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await click('#mermaid-import-run');
    await until('the flowchart is taken in', `document.getElementById('mermaid-import').hidden && ${count} >= ${n}`);
  };

  // (A panel left open by a run before would make the room narrower than the checks below are written for.)
  await js(`(() => { if (!document.getElementById('chat').hidden) document.getElementById('chat-close').click(); if (!document.getElementById('library').hidden) document.getElementById('library-button').click(); })()`);
  await until('no panel is open at the right', `![...document.querySelectorAll('#chat, #library')].some((p) => !p.hidden && p.getBoundingClientRect().width > 0)`);

  // ---- Mermaid taken into an empty drawing ----
  await fresh();
  await importMermaid(FLOW, 7);
  let s = await sight();
  await shot('view-mermaid.png');
  check('view: a flowchart taken in from Mermaid is all in sight, under the toolbar', s.hidden === '', told(s));
  check('view: … and is not made bigger than it is', s.zoom <= 1, told(s));

  // ---- Added to a drawing that holds things: what the person looks at stays; what was added is shown ----
  {
    // In sight already: nothing moves.
    await js(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', key: 'far', x: 6000, y: 5000, width: 100, height: 60 } }])`);
    await until('the far shape is made', `${count} === 8`);
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 20, scrollY: 30 }; })()`);
    const before = await view();
    await importMermaid(`${FLOW}\n  api --> log[Log]`, 10);
    const after = await view();
    check('view: a flowchart taken in again, in sight, leaves the view where it is (a far shape is not gone to)', JSON.stringify(before) === JSON.stringify(after), `${JSON.stringify(before)} → ${JSON.stringify(after)}`);
    // Out of sight: the least move that shows it, at the zoom there is.
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: s.view.scrollX, scrollY: s.view.scrollY - 60 }; })()`);
    const moved = await view();
    await importMermaid(`${FLOW}\n  api --> log[Log]\n  log --> bin[Bin]`, 12);
    const shown = await view();
    s = await sight(['user', 'web', 'api', 'db', 'log', 'bin']);
    check('view: taken in again where the toolbar hides it, it is shown by the least move: the same zoom, no further than needed', s.hidden === '' && shown.zoom === moved.zoom
      && Math.abs(shown.scrollX - moved.scrollX) < 400 && Math.abs(shown.scrollY - moved.scrollY) < 400, `${JSON.stringify(moved)} → ${JSON.stringify(shown)}; ${told(s)}`);
  }

  // ---- A template on an empty drawing (its elements start at the origin: under the toolbar at the first view) ----
  const placeTemplate = async (had) => {
    await more('templates');
    await until('the template window opens', `!document.getElementById('template-window').hidden && !!document.querySelector('#template-list [data-template="three-tier"]')`);
    await click('#template-list [data-template="three-tier"]');
    await until('the template is picked', `!document.getElementById('template-run').disabled`);
    await click('#template-run');
    await until('the template is placed', `document.getElementById('template-window').hidden && ${count} > ${had}`);
  };
  await fresh();
  await placeTemplate(0);
  s = await sight();
  await shot('view-template.png');
  check('view: a template made into an empty drawing is all in sight, under the toolbar', s.hidden === '' && s.zoom <= 1, told(s));

  // ---- A file written elsewhere (the MCP server's: elements from the origin, no view of its own) ----
  const file = path.join(profile, 'view-mcp.konai');
  {
    const text = await js(`(() => { const d = window.__konaiDebug; const empty = JSON.stringify({ ...JSON.parse(d.sceneText()), elements: [], files: {} }); return d.applyOpsTo(empty, [{ op: 'mermaid', text: ${JSON.stringify(FLOW)} }]); })()`);
    const data = JSON.parse(text);
    data.appState = { ...data.appState, zoom: 1, scrollX: 0, scrollY: 0 };
    fs.writeFileSync(file, JSON.stringify(data));
  }
  const open = async (p) => {
    await fresh();
    stub.nextOpen = { canceled: false, filePaths: [p] };
    wc.send('menu', 'open');
    await until('the file is open', `window.__konaiDebug.state.filePath === ${JSON.stringify(p)} && ${count} > 0`);
    stub.nextOpen = null;
  };
  await open(file);
  s = await sight();
  await shot('view-file.png');
  check('view: a file written elsewhere, opened, is all in sight, under the toolbar', s.hidden === '' && s.zoom <= 1, told(s));
  check('view: … and its elements are where the file has them', JSON.stringify((await els()).map((e) => [e.key, e.x, e.y])) === JSON.stringify(JSON.parse(fs.readFileSync(file, 'utf8')).elements.map((e) => [e.key, e.x, e.y])));
  // A file a person left a view in comes back with that view.
  {
    const kept = { zoom: 1.5, scrollX: -40, scrollY: -30 };
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const mine = path.join(profile, 'view-mine.konai');
    fs.writeFileSync(mine, JSON.stringify({ ...data, appState: { ...data.appState, ...kept } }));
    await open(mine);
    check('view: a file saved with a view of its own opens on that view', JSON.stringify(await view()) === JSON.stringify(kept), JSON.stringify(await view()));
  }

  // ---- With the AI chat's panel open: a wide flowchart is not behind it ----
  await fresh();
  await click('#chat-button');
  await until('the chat panel opens', `!document.getElementById('chat').hidden && document.getElementById('chat').getBoundingClientRect().left < window.innerWidth - 100`);
  const WIDE = `flowchart LR\n${Array.from({ length: 9 }, (_, i) => `  n${i}[Step ${i}] --> n${i + 1}[Step ${i + 1}]`).join('\n')}`;
  await importMermaid(WIDE, 19);
  s = await sight();
  await shot('view-chat.png');
  check('view: with the AI chat open, a wide flowchart taken in is all in sight: under the toolbar, left of the panel', s.hidden === '' && s.zoom <= 1 && s.zoom >= 0.1, told(s));
  // A template added to it goes to the middle of the canvas, part of it behind the panel: shown by the least move.
  {
    await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: -1000 }; })()`);
    const before = await view();
    await placeTemplate(19);
    const after = await view();
    s = await sight('selected');
    await shot('view-chat-template.png');
    check('view: with the AI chat open, a template added to a drawing is not behind the panel, and the view keeps its zoom', s.hidden === '' && after.zoom === before.zoom
      && Math.abs(after.scrollX - before.scrollX) < 400 && after.scrollY === before.scrollY, `${JSON.stringify(before)} → ${JSON.stringify(after)}; ${told(s)}`);
  }
  await click('#chat-close');
  await until('the chat panel closes', `document.getElementById('chat').hidden`);
};
