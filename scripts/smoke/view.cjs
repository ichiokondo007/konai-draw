// Smoke step: a diagram that was just made or opened can be seen — under no toolbar, behind no panel at the right
// (the AI chat, Mermaid で編集) — and a view is moved only for what is hidden, never for a margin.
// Taken in from Mermaid, made from a template, opened from a file written elsewhere (the MCP server's: no view of
// its own), written in the Mermaid で編集 pane; and what a person is looking at stays where it is when something
// is added to a drawing that holds things.
// Every wait is for a condition (see `until`), none for a time.
module.exports = async function view({ fs, path, profile, stub, sleep, check, wc, js, click, els, view }) {
  stub.msgResponse = 1; // "don't save" when asked about the drawing before
  const until = async (what, code, ms = 20000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) if (await js(code)) return true;
    check(`waited: ${what}`, false, 'not within the time');
    return false;
  };
  const count = `window.__konaiDebug.state.elements.length`;
  const START = { zoom: 1, scrollX: 0, scrollY: 0 };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const setView = (v) => js(`(() => { window.__konaiDebug.state.view = ${JSON.stringify(v)}; })()`);
  const fresh = async () => {
    wc.send('menu', 'new');
    await until('a new drawing is empty', `${count} === 0 && window.__konaiDebug.state.filePath === null`);
    await setView(START);
  };
  /**
   * Where the drawing is on the screen, and the room it can be seen in: under the toolbar's lower edge, left of the
   * open panels (the AI chat, the library, Mermaid で編集), in the window. `hidden` names the sides it cannot be
   * seen on ('' for none); `style`: how far it reaches under the style panel at the left (0: not at all).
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
    const lefts = [...document.querySelectorAll('#chat, #library, #mermaid-pane')].filter((p) => !p.hidden && p.getBoundingClientRect().width > 0).map((p) => p.getBoundingClientRect().left);
    const room = [0, Math.round(document.getElementById('topbar').getBoundingClientRect().bottom), Math.round(Math.min(window.innerWidth, ...lefts)), window.innerHeight];
    const hidden = [box[0] < room[0] ? 'left' : '', box[1] < room[1] ? 'top' : '', box[2] > room[2] ? 'right' : '', box[3] > room[3] ? 'bottom' : ''].filter(Boolean).join();
    const panel = document.getElementById('style-panel');
    const style = panel.hidden ? 0 : Math.max(0, Math.round(panel.getBoundingClientRect().right) - box[0]);
    return { box, room, hidden, style, zoom: v.zoom };
  })()`);
  const told = (s) => `drawing ${s.box.join()} in room ${s.room.join()} at ${Math.round(s.zoom * 100)}%${s.hidden ? `, hidden: ${s.hidden}` : ''}${s.style ? `, ${s.style} px under the style panel` : ''}`;
  // A picture of what is on the screen now: taken once the page has drawn it (two frames on).
  const shot = async (name) => {
    if (!process.env.KONAI_SHOT_DIR) return;
    await js(`(async () => { document.getElementById('toast').hidden = true; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); })()`);
    fs.writeFileSync(path.join(process.env.KONAI_SHOT_DIR, name), (await wc.capturePage()).toPNG());
  };
  const more = async (item) => {
    await click('#more-button');
    await until('the … menu opens', `!!document.querySelector('#more-menu [data-item="${item}"]')?.offsetParent`);
    await click(`#more-menu [data-item="${item}"]`);
  };
  const FLOW = 'flowchart LR\n  user([利用者]) --> web[Web]\n  web --> api[API]\n  api --> db[(DB)]';
  const WIDE = `flowchart LR\n${Array.from({ length: 9 }, (_, i) => `  n${i}[Step ${i}] --> n${i + 1}[Step ${i + 1}]`).join('\n')}`;
  const importMermaid = async (text, n) => {
    await more('mermaid');
    await until('the Mermaid window opens', `!document.getElementById('mermaid-import').hidden`);
    await js(`(() => { const t = document.getElementById('mermaid-import-text'); t.focus(); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await click('#mermaid-import-run');
    await until('the flowchart is taken in', `document.getElementById('mermaid-import').hidden && ${count} >= ${n}`);
  };
  const placeTemplate = async (had) => {
    await more('templates');
    await until('the template window opens', `!document.getElementById('template-window').hidden && !!document.querySelector('#template-list [data-template="three-tier"]')`);
    await click('#template-list [data-template="three-tier"]');
    await until('the template is picked', `!document.getElementById('template-run').disabled`);
    await click('#template-run');
    await until('the template is placed', `document.getElementById('template-window').hidden && ${count} > ${had}`);
  };

  // (A panel left open by a run before would make the room narrower than the checks below are written for.)
  await js(`(() => { if (!document.getElementById('chat').hidden) document.getElementById('chat-close').click(); if (!document.getElementById('library').hidden) document.getElementById('library-button').click(); })()`);
  await until('no panel is open at the right', `![...document.querySelectorAll('#chat, #library, #mermaid-pane')].some((p) => !p.hidden && p.getBoundingClientRect().width > 0)`);

  // ---- Mermaid taken into an empty drawing: put 80 px from the corner, it can be seen — the view stays ----
  await fresh();
  await importMermaid(FLOW, 7);
  let s = await sight();
  await shot('view-mermaid.png');
  check('view: a flowchart taken in from Mermaid can be seen, under the toolbar, and the view stays as it was', s.hidden === '' && same(await view(), START), `${JSON.stringify(await view())}; ${told(s)}`);

  // ---- Added to a drawing that holds things: what the person looks at stays; what was added is shown ----
  {
    // In sight already: nothing moves.
    await js(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', key: 'far', x: 6000, y: 5000, width: 100, height: 60 } }])`);
    await until('the far shape is made', `${count} === 8`);
    await setView({ zoom: 1, scrollX: 20, scrollY: 30 });
    const before = await view();
    await importMermaid(`${FLOW}\n  api --> log[Log]`, 10);
    const after = await view();
    check('view: a flowchart taken in again, in sight, leaves the view where it is (a far shape is not gone to)', same(before, after), `${JSON.stringify(before)} → ${JSON.stringify(after)}`);
    // Out of sight: the least move that shows it, at the zoom there is.
    await setView({ zoom: 1, scrollX: 20, scrollY: -30 });
    const moved = await view();
    await importMermaid(`${FLOW}\n  api --> log[Log]\n  log --> bin[Bin]`, 12);
    const shown = await view();
    s = await sight(['user', 'web', 'api', 'db', 'log', 'bin']);
    check('view: taken in again where the toolbar hides it, it is shown by the least move: the same zoom, down only, no further than needed', s.hidden === '' && shown.zoom === moved.zoom
      && shown.scrollX === moved.scrollX && shown.scrollY > moved.scrollY && shown.scrollY - moved.scrollY < 100, `${JSON.stringify(moved)} → ${JSON.stringify(shown)}; ${told(s)}`);
  }

  // ---- A template on an empty drawing (its elements start at the origin: under the toolbar at the first view) ----
  await fresh();
  await placeTemplate(0);
  s = await sight();
  await shot('view-template.png');
  check('view: a template made into an empty drawing can be seen, under the toolbar', s.hidden === '' && s.zoom <= 1, told(s));
  // Added to a drawing that holds things: it goes beside the style panel (which opens for it), and the view stays.
  {
    await setView({ zoom: 1, scrollX: 0, scrollY: -1000 });
    const before = await view(), had = (await els()).length;
    await placeTemplate(had);
    s = await sight('selected');
    check('view: a template added to a drawing is put where no panel lies over it — not under the style panel — and the view stays', s.hidden === '' && s.style === 0 && same(await view(), before), `${JSON.stringify(await view())}; ${told(s)}`);
  }

  // ---- A file written elsewhere (the MCP server's: elements from the origin, no view of its own) ----
  const file = path.join(profile, 'view-mcp.konai');
  {
    const text = await js(`(() => { const d = window.__konaiDebug; const empty = JSON.stringify({ ...JSON.parse(d.sceneText()), elements: [], files: {} }); return d.applyOpsTo(empty, [{ op: 'mermaid', text: ${JSON.stringify(FLOW)} }]); })()`);
    const data = JSON.parse(text);
    data.appState = { ...data.appState, ...START };
    fs.writeFileSync(file, JSON.stringify(data));
  }
  const open = async (p) => {
    await fresh();
    stub.nextOpen = { canceled: false, filePaths: [p] };
    wc.send('menu', 'open');
    await until('the file is open', `window.__konaiDebug.state.filePath === ${JSON.stringify(p)} && ${count} > 0`);
    stub.nextOpen = null;
  };
  /** The file's drawing changed (moved, or with another view), as another file. */
  const variant = (name, change) => {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const to = path.join(profile, name);
    fs.writeFileSync(to, JSON.stringify(change(data)));
    return to;
  };
  await open(file);
  s = await sight();
  await shot('view-file.png');
  check('view: a file written elsewhere, opened, can be seen, under the toolbar', s.hidden === '' && s.zoom <= 1, told(s));
  check('view: … and its elements are where the file has them', same((await els()).map((e) => [e.key, e.x, e.y]), JSON.parse(fs.readFileSync(file, 'utf8')).elements.map((e) => [e.key, e.x, e.y])));
  check('view: … and nothing is marked unsaved', await js(`window.__konaiDebug.state.dirty === false && !document.title.startsWith('●')`));
  // A file saved at 100 % from the origin whose drawing can be seen — near the left and the lower edge — stays as it is.
  await open(variant('view-edge.konai', (d) => ({ ...d, elements: d.elements.map((e) => ({ ...e, x: e.x + 10, y: e.y + 660 })) })));
  s = await sight();
  check('view: a file with no view of its own whose drawing can be seen (near the edges) opens on that view', s.hidden === '' && same(await view(), START), `${JSON.stringify(await view())}; ${told(s)}`);
  // A file a person left a view in comes back with that view.
  {
    const kept = { zoom: 1.5, scrollX: -40, scrollY: -30 };
    await open(variant('view-mine.konai', (d) => ({ ...d, appState: { ...d.appState, ...kept } })));
    check('view: a file saved with a view of its own opens on that view', same(await view(), kept), JSON.stringify(await view()));
  }

  // ---- Mermaid で編集: the pane stands at the right, over the canvas ----
  {
    const write = async (text, n) => {
      await js(`(() => { const t = document.getElementById('mermaid-pane-text'); t.focus(); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await until('the text is drawn', `${count} >= ${n}`);
    };
    const paneShown = `!document.getElementById('mermaid-pane').hidden`;
    await fresh();
    await more('mermaidEdit');
    await until('the Mermaid で編集 pane opens', paneShown);
    // A small flowchart goes left of the pane, where it can be seen: the view stays.
    await write(FLOW, 7);
    s = await sight();
    await shot('view-pane-small.png');
    check('view: a small flowchart written in Mermaid で編集 can be seen — not behind the pane — and the view stays as it was', s.hidden === '' && same(await view(), START), `${JSON.stringify(await view())}; ${told(s)}`);
    // Written on: the view does not go after every change.
    await write(`${FLOW}\n  db --> log[Log]\n  log --> bin[Bin]`, 11);
    check('view: written on, the flowchart grows and the view is not moved again', same(await view(), START), JSON.stringify(await view()));
    // 全体を表示 (Shift+1) puts the whole of it beside the pane.
    await click('#fit-view');
    s = await sight();
    check('view: 全体を表示 with the pane open puts all of the drawing beside the pane', s.hidden === '' && s.zoom < 1, told(s));
    // A wide flowchart as the first thing written: shown whole beside the pane, once.
    await fresh();
    await until('the pane is empty again', `document.getElementById('mermaid-pane-text').value === ''`);
    await write(WIDE, 19);
    s = await sight();
    await shot('view-pane-wide.png');
    check('view: a wide flowchart written in Mermaid で編集 is shown whole beside the pane', s.hidden === '' && s.zoom < 1 && s.zoom >= 0.1, told(s));
    await more('mermaidEdit');
    await until('the pane closes', `!(${paneShown})`);
  }

  // ---- With the AI chat's panel open: a wide flowchart is not behind it ----
  await fresh();
  await click('#chat-button');
  await until('the chat panel opens', `!document.getElementById('chat').hidden && document.getElementById('chat').getBoundingClientRect().left < window.innerWidth - 100`);
  await importMermaid(WIDE, 19);
  s = await sight();
  await shot('view-chat.png');
  check('view: with the AI chat open, a wide flowchart taken in can be seen: under the toolbar, left of the panel', s.hidden === '' && s.zoom <= 1 && s.zoom >= 0.1, told(s));
  // A template added to it goes to the middle of what is left of the panel: the view stays. (It is wider than the
  // room between the style panel and the chat: under the style panel it may lie.)
  {
    await setView({ zoom: 1, scrollX: 0, scrollY: -1000 });
    const before = await view();
    await placeTemplate(19);
    s = await sight('selected');
    await shot('view-chat-template.png');
    check('view: with the AI chat open, a template added to a drawing is not behind the panel, and the view stays', s.hidden === '' && same(await view(), before), `${JSON.stringify(before)} → ${JSON.stringify(await view())}; ${told(s)}`);
  }
  await click('#chat-close');
  await until('the chat panel closes', `document.getElementById('chat').hidden`);
};
