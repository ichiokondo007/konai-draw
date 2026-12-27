// Smoke step: the Mermaid で編集 pane — a flowchart's text beside the drawing. Written in the text, a change
// goes to the drawing; made in the drawing (by hand, by undo), it goes into the text; what the text no longer
// names is listed, not deleted; a kind (a sequence diagram) goes one way.
// See docs/superpowers/specs/2026-12-22-mermaid-editor-design.md.
module.exports = async function mermaid(ctx) {
  const { stub, sleep, check, wc, problems, js, key, drag, click, els } = ctx;
  const { menu, pageWait } = require('./wait.cjs')(ctx);
  stub.msgResponse = 1;
  const fresh = async () => { await menu('new'); await key('Escape'); await js(`(() => { const s = window.__konaiDebug.state; s.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`); };
  await fresh();
  const paneShown = () => js(`!document.getElementById('mermaid-pane').hidden`);
  const openMenu = async () => { await click('#more-button'); await sleep(150); };
  const toggle = async () => { await openMenu(); await click('#more-menu [data-item=mermaidEdit]'); await sleep(300); };
  const textNow = () => js(`document.getElementById('mermaid-pane-text').value`);
  const status = () => js(`(() => { const s = document.getElementById('mermaid-pane-status'); return (s.classList.contains('bad') ? '!' : '') + s.textContent; })()`);
  const badLines = () => js(`[...document.querySelectorAll('#mermaid-pane-lines span.bad')].map((s) => s.textContent).join()`);
  const left = () => js(`[...document.querySelectorAll('#mermaid-pane-left li')].map((li) => li.dataset.name).join()`);
  /**
   * The text typed whole (as a person's typing ends): taken into the drawing after the pane's wait (half a second
   * after the last letter, by a timer of the page). The wait here is kept by the page too, so the pane's timer has
   * run when it ends however busy the machine is.
   */
  const write = async (text, wait = 900) => {
    await js(`(() => { const t = document.getElementById('mermaid-pane-text'); t.focus(); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await pageWait(wait);
  };
  const keyed = async (k) => (await els()).find((e) => e.key === k);
  const keys = async () => (await els()).map((e) => e.key ?? '?').sort().join();
  const ops = (list) => js(`(() => { const r = window.__konaiDebug.applyOps(${JSON.stringify(list)}); return r.ok ? '' : r.error; })()`);
  // (The pane follows the drawing a moment after a change, by a timer of the page: waited for in the page's own time.)
  const settle = () => pageWait(350);
  const undo = async () => { await js(`document.getElementById('canvas').focus()`); await key('z', ['control']); await sleep(400); };
  const canUndo = () => js(`window.__konaiDebug.history.canUndo()`);

  // ---- Opened on an empty drawing ----
  await openMenu();
  check('pane: the … menu has Mermaid で編集', (await js(`document.querySelector('#more-menu [data-item=mermaidEdit]').textContent`)).includes('Mermaid で編集'));
  await click('#more-menu [data-item=mermaidEdit]'); await sleep(300);
  check('pane: it opens beside the drawing, empty, on a flowchart, laid out as it is written, the text focused', await paneShown()
    && await js(`document.getElementById('mermaid-pane-text').value === '' && document.getElementById('mermaid-pane-kind').value === 'flow' && document.getElementById('mermaid-pane-auto').checked && document.activeElement === document.getElementById('mermaid-pane-text')`)
    && (await js(`document.getElementById('mermaid-pane-way').textContent`)).includes('文 ⇄ 図'));
  const box = await js(`(() => { const r = document.getElementById('mermaid-pane').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; })()`);
  check('pane: it stands at the right, under the toolbar', box[0] + box[2] === 1266 && box[1] === 76 && box[2] === 380, box.join());

  // ---- The text to the drawing ----
  await write('flowchart LR\n  web[Web] --> api[API]');
  check('pane: written, the flowchart is drawn a moment later: boxes and a line, keyed by their ids', await keys() === 'api,web,web>api', await keys());
  check('pane: it says what it made', (await status()).includes('追加 3・変更 0'), await status());
  const web = await keyed('web'), api = await keyed('api');
  check('pane: laid out left to right where the person is looking', web.x >= 80 && web.y >= 80 && web.x < api.x, JSON.stringify([web.x, web.y, api.x]));
  await write('flowchart LR\n  web[Web] --> api[API]\n  api ->');
  check('pane: a line that cannot be read is marked, with why; the drawing stays', (await status()).startsWith('!3 行目') && await badLines() === '3' && (await els()).length === 3, `${await status()} / ${await badLines()}`);
  await write('flowchart LR\n  web[Web] --> api[Order API]\n  api --> db[(Orders)]');
  const api2 = await keyed('api'), db = await keyed('db');
  check('pane: mended and changed, only what differs changes: the same box with new words, a new box by its shape', api2.id === api.id && api2.labels.center === 'Order API' && db.shape === 'cylinder' && await badLines() === '' && (await status()).includes('追加 2・変更 1'), await status());
  // A letter typed in the text is a letter, not a tool.
  await js(`document.getElementById('mermaid-pane-text').focus()`);
  await key('r'); await sleep(100);
  check('pane: a key in the text is text, not a tool', await js(`window.__konaiDebug.state.tool === 'selection'`) && (await textNow()).includes('r'));
  await write('flowchart LR\n  web[Web] --> api[Order API]\n  api --> db[(Orders)]');

  // ---- The drawing to the text ----
  check('pane: the drawing changed', await ops([{ op: 'label', id: 'api', slot: 'center', text: 'Gateway' }]) === '');
  await settle();
  check('pane: a box renamed in the drawing is renamed in the text, where it stands', await textNow() === 'flowchart LR\n  web[Web] --> api[Gateway]\n  api --> db[(Orders)]', await textNow());
  check('pane: it says the text followed (and nothing was laid out again for it)', await status() === '図の変更を文に書きました', await status());
  // A box drawn by hand, left of the pane.
  await js(`document.getElementById('canvas').focus()`);
  await key('r');
  await drag([[300, 520], [380, 560], [460, 600]]);
  await key('Escape'); await settle();
  const drawn = (await els()).at(-1);
  check('pane: a box drawn by hand is written into the text under a name; the box itself is not touched', drawn.type === 'rectangle' && drawn.key === undefined && (await textNow()).endsWith('\n  n1'), await textNow());
  check('pane: a line drawn to it', await ops([{ op: 'connect', from: 'api', to: drawn.id, label: 'logs' }]) === '');
  await settle();
  check('pane: a line joined in the drawing is a line in the text', (await textNow()).endsWith('\n  n1\n  api -->|logs| n1'), await textNow());
  await js(`window.__konaiDebug.select(${JSON.stringify([drawn.id])})`);
  await js(`document.getElementById('canvas').focus()`);
  await key('Delete'); await settle();
  check('pane: a box deleted in the drawing goes out of the text, with its line', await textNow() === 'flowchart LR\n  web[Web] --> api[Gateway]\n  api --> db[(Orders)]', await textNow());
  await undo(); await settle();
  check('pane: undone in the drawing, the text has it again', (await textNow()).includes('n1') && (await textNow()).includes('api -->|logs| n1'), await textNow());
  await undo(); await undo(); await settle();

  // ---- The first change from the pane names what was drawn by hand ----
  await ops([{ op: 'create', element: { type: 'ellipse', x: 200, y: 520, labels: { center: 'Mail' } } }]);
  await settle();
  const mail = (await els()).at(-1);
  check('pane: a box with words is named by them', mail.key === undefined && (await textNow()).endsWith('\n  mail((Mail))'), await textNow());
  await write((await textNow()).replace('mail((Mail))', 'mail((Mailer))'));
  const mail2 = (await els()).find((e) => e.id === mail.id);
  check('pane: its words changed in the text: the same element, now keyed by its name', mail2.key === 'mail' && mail2.labels.center === 'Mailer' && (await els()).length === 6, JSON.stringify([mail2.key, mail2.labels]));

  // ---- Places and looks by hand stay; the list of what the text no longer names ----
  check('pane: a box moved by hand', await ops([{ op: 'move', ids: ['db'], dx: 0, dy: 160 }, { op: 'update', id: 'db', set: { backgroundColor: '#ffec99' } }]) === '');
  await settle();
  const moved = await keyed('db');
  check('pane: a box moved by hand turns the laying out off', !(await js(`document.getElementById('mermaid-pane-auto').checked`)));
  await write('flowchart LR\n  web[Web] --> api[Gateway]\n  api --> db[(Order DB)]\n  mail((Mailer))');
  const db2 = await keyed('db');
  check('pane: the text changed again: the place and colour by hand stay', db2.x === moved.x && db2.y === moved.y && db2.backgroundColor === '#ffec99' && db2.labels.center === 'Order DB', JSON.stringify([db2.x, db2.y, db2.backgroundColor]));
  await write('flowchart LR\n  web[Web] --> api[Gateway]\n  mail((Mailer))');
  check('pane: a line taken out of the text deletes nothing: the box is listed under the text', (await els()).length === 6 && await left() === 'db' && !(await js(`document.getElementById('mermaid-pane-left').hidden`)), await left());
  await click('#mermaid-pane-left li[data-name=db] button:nth-of-type(1)'); await sleep(300);
  check('pane: 文に戻す writes it back', (await textNow()).endsWith('\n  db[(Order DB)]') && await left() === 'api>db', `${await textNow()} / ${await left()}`);
  await click('#mermaid-pane-left li button:nth-of-type(1)'); await sleep(300);
  check('pane: and its line', (await textNow()).endsWith('\n  api --> db') && await left() === '', await textNow());
  await write('flowchart LR\n  web[Web] --> api[Gateway]\n  mail((Mailer))');
  await click('#mermaid-pane-left li[data-name=db] button:nth-of-type(2)'); await sleep(400);
  check('pane: 図から消す deletes it from the drawing', !(await keyed('db')) && await left() === '', await keys());
  await undo(); await settle();
  check('pane: one undo brings it back, listed again', !!(await keyed('db')) && await left() === 'db', `${await keys()} / ${await left()} / ${await status()}`);
  await js(`document.querySelector('#mermaid-pane-left h4 button')?.click()`); await sleep(400);

  // ---- A name typed again, 並べ直す ----
  await write('flowchart LR\n  web[Web] --> api[Gateway]\n  mail((Mailer))\n  api --> q');
  const q = await keyed('q');
  await write('flowchart LR\n  web[Web] --> api[Gateway]\n  mail((Mailer))\n  api --> queue');
  const queue = await keyed('queue');
  check('pane: a name typed again is the same box under its new name', !!q && queue?.id === q.id && queue.labels.center === 'queue' && !(await keyed('q')) && await left() === '', await keys());
  await ops([{ op: 'move', ids: ['mail'], dx: 40, dy: 260 }]); await settle();
  const before = await keyed('mail');
  await click('#mermaid-pane-arrange'); await sleep(400);
  const after = await keyed('mail');
  check('pane: 並べ直す lays the boxes out again', before.x !== after.x || before.y !== after.y, JSON.stringify([before.x, before.y, after.x, after.y]));
  const undone = await canUndo();
  await undo();
  check('pane: one undo takes the laying out back', undone && (await keyed('mail')).y === before.y);

  // ---- A kind goes one way ----
  await write('sequenceDiagram\n  actor U as 利用者\n  participant W as Web\n  U->>W: ログイン\n  W-->>U: ホーム画面');
  check('pane: a sequenceDiagram written: the pane is on that kind, one way', await js(`document.getElementById('mermaid-pane-kind').value`) === 'sequence' && (await js(`document.getElementById('mermaid-pane-way').textContent`)).includes('文 → 図')
    && await js(`document.getElementById('mermaid-pane-foot').dataset.oneway === ''`));
  check('pane: it is drawn by its kind, and the flowchart stays', await js(`window.__konaiDebug.state.kinds.map((k) => k.kind).join()`) === 'sequence' && !!(await keyed('U')) && !!(await keyed('web')) && (await status()).includes('図に反映しました'), await status());
  await write('sequenceDiagram\n  actor U as 利用者\n  participant W as Web\n  U->>W: ログイン\n  W-->>U: ホーム\n  U-)W');
  check('pane: a kind\'s line that cannot be read is marked', (await status()).startsWith('!6 行目') && await badLines() === '6', await status());
  await js(`(() => { const k = document.getElementById('mermaid-pane-kind'); k.value = 'flow'; k.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(300);
  check('pane: back on the flowchart, its text is there, without the kind\'s boxes', (await textNow()).startsWith('flowchart LR\n  web[Web] --> api[Gateway]') && !(await textNow()).includes('利用者') && await left() === '', await textNow());

  // ---- Closed and opened; another drawing ----
  await js(`document.querySelector('#mermaid-pane .float-close').click()`); await sleep(200);
  await openMenu();
  check('pane: × closes it; the menu offers it again', !(await paneShown()) && await js(`document.querySelector('#more-menu [data-item=mermaidEdit]').textContent`) === 'Mermaid で編集');
  await key('Escape');
  await ops([{ op: 'label', id: 'web', slot: 'center', text: 'Front' }]);
  await toggle();
  check('pane: opened again, it has what changed meanwhile', (await textNow()).startsWith('flowchart LR\n  web[Front] --> api[Gateway]'), await textNow());
  await fresh(); await sleep(300);
  check('pane: another drawing: the text is that drawing\'s (none)', await paneShown() && await textNow() === '' && await status() === '');
  // A drawing made by hand, opened in the pane: read, not changed.
  await ops([{ op: 'create', element: { type: 'rectangle', x: 100, y: 300, labels: { center: '受付' } } }, { op: 'create', element: { type: 'diamond', x: 400, y: 290, labels: { center: 'OK?' } } }]);
  const [a, b] = await els();
  await ops([{ op: 'connect', from: a.id, to: b.id }]);
  await settle();
  const steps = await js(`window.__konaiDebug.state.revision`);
  check('pane: a drawing made by hand is written as a flowchart, its boxes named', await textNow() === 'flowchart LR\n  n1[受付]\n  n2{OK?}\n  n1 --> n2\n', JSON.stringify(await textNow()));
  check('pane: reading it changed nothing in the drawing', (await els()).every((e) => e.key === undefined) && await js(`window.__konaiDebug.state.revision`) === steps);
  await toggle();
  check('no console errors', problems.length === 0, problems.join(' | '));
};
