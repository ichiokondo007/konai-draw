// The works check, its steps md-…: a text being written in the Mermaid editor is kept with the drawing's work, and
// the editor is there again with it after the app was killed (docs/superpowers/specs/2026-12-31-mermaid-stage2-design.md
// §6). What a slow disk or a kill falls into is made by holding a write or a call, never by a time that must suffice.
//   md-new, md-file, md-draft   a new empty drawing, a saved file's diagram, a draft: written in the editor, and killed
//   md-new-after, md-file-after, md-draft-after   its card says so; chosen, the editor is there with the text. Then:
//                         new: put into the drawing, and killed once that is written; file: 更新, and killed before
//                         anything of it is written; draft: キャンセル while the text is being written, and closed
//   md-new-done, md-file-again, md-file-done   after those: neither lost nor there twice
//   md-list, md-open      the file was changed outside meanwhile: chosen in the list, or the file opened
//   md-other              … and the diagram itself was: the text comes as a new diagram
//   md-aside, md-aside-after   … with unsaved changes too (the drawing emptied): a draft, with the text
//   md-saved, md-saved-after   更新, saved, and killed before the work says either: the text does not come back
//   md-close              × : 捨てる, and the window stays: the text is kept again; 捨てる and 保存しない: nothing is
//   md-end                the system ends the app: the text is in the drawing, and not beside it too
//   md-typing             typed on and on, never a pause: kept all the same, again and again; and on a disk that does not
//                         answer the writes do not pile up
//   md-drop-fails         捨てる while the disk takes no write: tried until it does, with nothing else changed
//   md-windows            two windows, a text in each: each is kept with its own drawing
//   md-throw              捨てる on the cards: what is lost is said
const fs = require('node:fs');
const { BrowserWindow, Menu, ipcMain } = require('electron');

module.exports = async ({ step, win, js, until, waitFor, check, kept, profile, stub, held, slowDisk, sleep, noPause, draw, menu, first, said, pick, drop, now, esc, onDisk, F, work, end, gone }) => {
  const NEW = 'flowchart LR\n  half[written] --> text', NEWER = 'flowchart LR\n  half[written] --> text --> more', OLD = 'flowchart LR\n  old --> was';
  const draftIn = (w) => JSON.parse(w.text).appState.mermaidDraft ?? null;
  const works = () => kept.works(profile).map((w) => ({ id: w.id, meta: w.meta, draft: draftIn(w), codes: codesIn(w.text), texts: w.text ? JSON.parse(w.text).elements.map((el) => el.labels?.center).filter(Boolean).sort().join(',') : '' }));
  const codesIn = (text) => JSON.parse(text).elements.filter((el) => el.type === 'mermaid').map((el) => el.code);
  /** A work holds `text` as one being written, and its meta says so. */
  const keptText = (text) => waitFor(() => works().some((w) => w.draft?.text === text && w.meta?.mermaid === true));
  /** No work holds a text being written. */
  const noText = () => works().every((w) => w.draft === null && !w.meta?.mermaid);
  const editorNow = (run = js) => run(`(() => { const e = document.getElementById('mermaid-editor'); return e.hidden ? null : { title: document.getElementById('mermaid-editor-title').textContent, text: document.getElementById('mermaid-editor-text').value }; })()`);
  const shows = async (title, text) => { const e = await editorNow(); return !!e && e.title === title && e.text === text; };
  const openNew = async (run = js) => { await run(`document.getElementById('more-button').click()`); await run(`document.querySelector('#more-menu [data-item="mermaidNew"]').click()`); };
  /** The editor of the drawing's one diagram, by a double click on it. */
  const openOne = () => js(`(() => { const s = window.__konaiDebug.state, el = s.elements.find((e) => e.type === 'mermaid'), c = document.getElementById('canvas'), r = c.getBoundingClientRect(); s.view = { zoom: 1, scrollX: 200 - el.x, scrollY: 200 - el.y }; c.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: r.left + 200 + el.width / 2, clientY: r.top + 200 + el.height / 2 })); })()`);
  const type = (text, run = js) => run(`(() => { const t = document.getElementById('mermaid-editor-text'); t.focus(); t.setRangeText(${JSON.stringify(text)}, 0, t.value.length, 'end'); t.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' })); })()`);
  const press = async (button) => js(`document.getElementById('mermaid-editor-${button}').click()`);
  const put = async () => { await until(`!document.getElementById('mermaid-editor-run').disabled`); await press('run'); return until(`document.getElementById('mermaid-editor').hidden`); };
  const codes = () => js(`window.__konaiDebug.state.elements.filter((el) => el.type === 'mermaid').map((el) => el.code)`);
  const open = async (file) => { stub.nextOpen = { canceled: false, filePaths: [file] }; await menu('open'); stub.nextOpen = null; await until(`window.__konaiDebug.state.filePath === ${JSON.stringify(file)}`, 15000); };
  const marks = () => js(`[...document.querySelectorAll('.wk-card')].map((c) => c.querySelector('.wk-mark')?.textContent ?? '').join(' | ')`);
  const WRITING = '書きかけの Mermaid 図', CHANGED = '保存されなかった変更';
  const fileCodes = () => codesIn(fs.readFileSync(F, 'utf8')).join('|');
  const isMermaidBox = (box) => !!box?.message.includes(WRITING) && box.buttons === '編集に戻る/捨てる';
  /** Every question answered: the text's (`text`: 捨てる, or go on writing), the drawing's (0: 保存する, 1: 保存しない, 2: キャンセル). */
  const answers = (text, drawing) => { stub.answer = (box) => (isMermaidBox({ ...box, buttons: box.buttons.join('/') }) ? (text ? 1 : 0) : drawing); };
  const noQuestion = () => until(`!window.__konaiDebug.asking()`);

  if (step === 'md-new') {
    await openNew();
    await sleep(1500);
    check('the editor as it opens, its sample as it came: nothing is kept', (await editorNow())?.title === 'Mermaid 図' && works().length === 0, JSON.stringify(works()));
    await type(NEW);
    check('a text written over a new, empty drawing is kept a moment later', await keptText(NEW), JSON.stringify(works()));
    const s = await now();
    check('… and is no change of the drawing', s.dirty === false && s.count === 0 && s.title === '無題 1 — konai-draw' && works()[0].meta.touched === false, JSON.stringify(s));
    return gone();
  }
  if (step === 'md-new-after') {
    check('killed: the next start offers it, and its card says what it is', said(first) === 'draft:無題 1' && await marks() === WRITING, `${said(first)} [${await marks()}]`);
    check('chosen: the editor is there with the text, over the empty drawing', await pick(first[0].id) && await shows('Mermaid 図', NEW), JSON.stringify(await editorNow()));
    let s = await now();
    check('… which is as it was', s.dirty === false && s.count === 0, JSON.stringify(s));
    await sleep(1500);
    check('… and is kept on while the editor is just looked at', works().some((w) => w.draft?.text === NEW), JSON.stringify(works()));
    answers(false, 2);
    await press('cancel');
    await waitFor(() => stub.boxes.length === 1);
    await noQuestion();
    check('closed as it came back: asked about first (going on)', isMermaidBox(stub.boxes[0]) && await shows('Mermaid 図', NEW), JSON.stringify(stub.boxes));
    check('put into the drawing', await put() && (await codes()).join() === NEW, JSON.stringify(await codes()));
    check('… it is written there, and no longer beside it', await waitFor(() => works().some((w) => w.codes.join() === NEW && w.draft === null && !w.meta?.mermaid)), JSON.stringify(works()));
    return gone();
  }
  if (step === 'md-new-done') {
    check('killed right after that was written: one drawing with the diagram, nothing being written', said(first) === 'draft:無題 1' && await marks() === '' && await pick(first[0].id) && await editorNow() === null && (await codes()).join() === NEW, `${said(first)} ${JSON.stringify(await codes())}`);
    return end({});
  }
  if (step === 'md-file' || step === 'md-list' || step === 'md-open' || step === 'md-other') {
    const was = fs.readFileSync(F, 'utf8');
    await open(F);
    await openOne();
    check('the editor of a saved file\'s diagram', await shows('Mermaid を編集', OLD), JSON.stringify(await editorNow()));
    await type(NEW);
    check('what is written is kept', await keptText(NEW), JSON.stringify(works()));
    const s = await now(), w = works()[0];
    check('… with the drawing as saved: nothing unsaved, the file not written', s.dirty === false && s.title === 'f.konai — konai-draw' && w.meta.dirty === false && w.codes.join() === OLD && fs.readFileSync(F, 'utf8') === was, JSON.stringify([s, w]));
    // Back to what it was, and written again: kept, gone, kept.
    await type(OLD);
    check('written back to what the diagram has: no longer kept', await waitFor(noText), JSON.stringify(works()));
    await type(NEW);
    check('… and written again: kept', await keptText(NEW), JSON.stringify(works()));
    return gone();
  }
  if (step === 'md-file-after' || step === 'md-file-again') {
    check(step === 'md-file-after' ? 'killed: the file is in the list, its card says what of it is not saved' : 'killed after 更新, before anything of it was written: the diagram as it was, and the text', said(first) === 'file:f.konai' && await marks() === WRITING, `${said(first)} [${await marks()}]`);
    check('chosen: the editor of that diagram is there with the text', await pick(first[0].id) && await shows('Mermaid を編集', NEW) && (await codes()).join() === OLD, JSON.stringify([await editorNow(), await codes()]));
    const s = await now();
    check('… over the file\'s drawing, nothing unsaved', s.file === F && s.dirty === false && s.texts === 'one', JSON.stringify(s));
    if (step === 'md-file-after') {
      // (A write under way first: what follows it is held.)
      held.hold = (channel) => channel === 'work-write';
      check('更新', await put() && (await codes()).join() === NEW);
      await waitFor(() => held.now > 0);
      return gone();
    }
    check('更新: written, the text no longer beside it', await put() && await waitFor(() => works().some((w) => w.codes.join() === NEW && w.draft === null && !w.meta?.mermaid && w.meta?.dirty)), JSON.stringify(works()));
    return gone();
  }
  if (step === 'md-file-done') {
    check('killed right after 更新 was written: an unsaved change like any other', said(first) === 'file:f.konai' && await marks() === CHANGED && await pick(first[0].id) && await editorNow() === null && (await codes()).join() === NEW, `${said(first)} [${await marks()}] ${JSON.stringify(await codes())}`);
    menu('save');
    check('saved', await until(`window.__konaiDebug.state.dirty === false`, 15000) && fileCodes() === NEW, fileCodes());
    return end({});
  }
  if (step === 'md-draft') {
    await draw('one', 240);
    await openNew();
    await type(NEW);
    check('a text written over a draft is kept with it', await keptText(NEW) && works()[0].texts === 'one', JSON.stringify(works()));
    // A saved copy of the drawing meanwhile would not have it: the drawing's text as a file gets it.
    check('… and is not in what a file or an export gets', !(await js('window.__konaiDebug.sceneText()')).includes('mermaidDraft'));
    return gone();
  }
  if (step === 'md-draft-after') {
    check('killed: chosen in the list, the draft comes with the editor and the text', said(first) === 'draft:無題 1' && await pick(first[0].id) && await shows('Mermaid 図', NEW) && (await now()).texts === 'one', JSON.stringify([said(first), await editorNow()]));
    // More is written, and that write does not end (it has the drawing there, and not yet its meta).
    let go;
    slowDisk.metaHold = new Promise((r) => { go = r; });
    let asked = 0;
    held.hold = (channel) => { if (channel === 'work-write') asked++; return false; };
    await type(NEWER);
    await waitFor(() => slowDisk.metaHeld === 1);
    check('a write of the text is under way', asked === 1 && works().some((w) => w.draft?.text === NEWER), JSON.stringify(works()));
    answers(true, 2);
    await press('cancel');
    check('キャンセル, 捨てる: the editor is closed', await until(`document.getElementById('mermaid-editor').hidden`));
    check('… and the drawing without the text is handed over at once, behind that write', await waitFor(() => asked === 2), String(asked));
    return end({
      // The window goes on waiting for the write once it has given the page up; only then does the write end.
      closeBy: async () => {
        win.close();
        await waitFor(() => ipcMain.listenerCount('flushed') === 1);
        await waitFor(() => ipcMain.listenerCount('flushed') === 0);
        slowDisk.metaHold = null;
        go();
      },
      afterClose: () => check('the window closed while that write was under way: the text does not come back, the draft is kept', noText() && works().length === 1 && works()[0].texts === 'one' && works()[0].meta !== null, JSON.stringify(works())),
    });
  }
  if (step === 'md-list-after' || step === 'md-open-after' || step === 'md-other-after') {
    check('the file was changed outside meanwhile: it is in the list with its text', said(first) === 'file:f.konai' && await marks() === WRITING, `${said(first)} [${await marks()}]`);
    if (step === 'md-open-after') { await esc(); await open(F); } else await pick(first[0].id);
    const other = step === 'md-other-after', s = await now();
    check(`opened: the file as it is now, and the editor over it${other ? ' — a new diagram (that one was changed too)' : ''}`, await until(`!document.getElementById('mermaid-editor').hidden`) && await shows(other ? 'Mermaid 図' : 'Mermaid を編集', NEW) && s.file === F && s.dirty === false && s.texts === 'one,outside', JSON.stringify([await editorNow(), s]));
    check(other ? 'put there: beside the one that was changed outside' : '更新: that diagram, once', await put() && (await codes()).join('|') === (other ? `${OLD} --> outside|${NEW}` : NEW), JSON.stringify(await codes()));
    menu('save');
    check('saved: the file has both, and nothing of the text beside the drawing', await until(`window.__konaiDebug.state.dirty === false`, 15000) && onDisk(F) === 'one,outside' && !fs.readFileSync(F, 'utf8').includes('mermaidDraft'), onDisk(F));
    return end({ afterClose: () => check('nothing is kept as being written', noText(), JSON.stringify(works())) });
  }
  if (step === 'md-aside') {
    await open(F);
    await js(`window.__konaiDebug.applyOps([{ op: 'delete', ids: window.__konaiDebug.state.elements.map((el) => el.id) }])`);
    check('the drawing of a file is emptied', (await now()).count === 0 && (await now()).dirty === true, JSON.stringify(await now()));
    await openNew();
    await type(NEW);
    check('… and a text written over it: kept', await keptText(NEW) && works()[0].meta.dirty === true, JSON.stringify(works()));
    return gone();
  }
  if (step === 'md-aside-after') {
    await esc();
    await open(F);
    const s = await now();
    check('the file, changed outside meanwhile, is opened as it is; the changes — an empty drawing, and the text — are a draft', s.texts === 'one,outside' && s.dirty === false && s.barKind === 'aside' && await editorNow() === null && works().some((w) => w.draft?.text === NEW && w.meta?.file === null), JSON.stringify([s, works()]));
    await js(`document.querySelector('#notice-actions [data-notice="open-draft"]').click()`);
    check('その下書きを開く: the editor is there with the text', await until(`!document.getElementById('mermaid-editor').hidden`) && await shows('Mermaid 図', NEW) && (await now()).file === null, JSON.stringify(await editorNow()));
    return end({ closeBy: () => { answers(true, 1); win.close(); } });
  }
  if (step === 'md-saved') {
    await open(F);
    await openOne();
    await type(NEW);
    check('a text is kept', await keptText(NEW), JSON.stringify(works()));
    held.hold = (channel) => channel === 'work-write';
    await put();
    menu('save');
    check('更新, and saved to the file — the work says neither yet', await waitFor(() => fileCodes() === NEW) && works()[0].draft?.text === NEW, `${fileCodes()} ${JSON.stringify(works())}`);
    return gone();
  }
  if (step === 'md-saved-after') {
    check('killed then: nothing is offered', first === null, said(first));
    await open(F);
    check('… and the file is opened as saved, with no editor', await editorNow() === null && (await codes()).join() === NEW && (await now()).dirty === false, JSON.stringify([await editorNow(), await codes()]));
    return end({});
  }
  if (step === 'md-close') {
    await open(F);
    await draw('mine', 640);
    await openOne();
    await type(NEW);
    await keptText(NEW);
    answers(true, 2);
    const keptAt = [];
    stub.answer = ((was) => (box) => { keptAt.push(works().some((w) => w.draft !== null)); return was(box); })(stub.answer);
    win.close();
    check('× : asked about the text first, then about the file', await waitFor(() => stub.boxes.length === 2) && isMermaidBox(stub.boxes[0]) && stub.boxes[1].message.includes('保存していない変更'), JSON.stringify(stub.boxes));
    await noQuestion();
    check('捨てる: the text is no longer kept by the time of the second question', keptAt.join() === 'true,false', keptAt.join());
    check('… which is cancelled: the editor is there again, and its text kept again', await until(`!document.getElementById('mermaid-editor').hidden`) && await shows('Mermaid を編集', NEW) && await keptText(NEW), JSON.stringify([await editorNow(), works()]));
    return end({
      closeBy: () => { answers(true, 1); win.close(); },
      afterClose: () => check('捨てる, 保存しない: nothing is kept of either', works().length === 0 && fileCodes() === OLD, JSON.stringify(works())),
    });
  }
  if (step === 'md-end') {
    await open(F);
    await openOne();
    await type(NEW);
    await keptText(NEW);
    return end({ ending: 'system', afterClose: () => check('the system ended the app: the text is in the diagram, kept as an unsaved change — and not beside it too', works().length === 1 && works()[0].codes.join() === NEW && works()[0].meta?.dirty === true && noText(), JSON.stringify(works())) });
  }
  if (step === 'md-typing') {
    await noPause();
    await openNew();
    /** A letter more every 100 ms, by the page itself. */
    await js(`(() => { const t = document.getElementById('mermaid-editor-text'); let n = 0; t.value = 'flowchart LR\\n  typed'; window.__typing = setInterval(() => { t.value += n++ % 10; t.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' })); }, 100); })()`);
    const typed = () => works().find((w) => w.meta?.mermaid && w.draft?.text.startsWith('flowchart LR\n  typed'))?.draft.text ?? '';
    check('typed on and on without a pause: what is written is kept all the same', await waitFor(() => typed() !== ''), JSON.stringify(works()));
    const before = typed();
    check('… and again, while the typing goes on', await waitFor(() => typed().length > before.length), typed());
    // A disk that does not answer. (The latest a write is due comes sooner from here on: many of them, soon.)
    let asked = 0;
    held.hold = (channel) => { if (channel === 'work-write') asked++; return channel === 'work-write'; };
    await js(`window.__soon = 200; window.__due = 0`);
    await waitFor(() => held.now === 1);
    const due = await js('window.__due');
    await until(`window.__due > ${due + 6}`, 20000);
    const last = await js(`(() => { clearInterval(window.__typing); return document.getElementById('mermaid-editor-text').value; })()`);
    check('a write that does not end: none is handed over behind it', asked === 1, String(asked));
    held.hold = (channel) => { if (channel === 'work-write') asked++; return false; };
    for (const go of held.go.splice(0)) go();
    check('… and once it has ended, the last of what was typed is kept', await waitFor(() => typed() === last), `${typed()} / ${last}`);
    await js('window.__konaiDebug.flushWork().then(() => true)');
    // (The one that waited, one due after the last letter, and the one just asked for.)
    check('… by a write or two, not by one for each time it was due', asked <= 4, String(asked));
    return end({ closeBy: () => { answers(true, 1); win.close(); } });
  }
  if (step === 'md-drop-fails') {
    await draw('one', 240);
    await openNew();
    await type(NEW);
    check('a text written over a draft is kept with it', await keptText(NEW), JSON.stringify(works()));
    let refused = 0;
    held.refuse = () => { refused++; return true; };
    answers(true, 2);
    await press('cancel');
    check('キャンセル, 捨てる, and the disk takes no write: tried again and again, with nothing changed meanwhile', await until(`document.getElementById('mermaid-editor').hidden`) && await waitFor(() => refused >= 4), String(refused));
    check('… the text is there still', works().some((w) => w.draft?.text === NEW), JSON.stringify(works()));
    held.refuse = false;
    check('the disk takes writes again: the text is gone, the draft is kept', await waitFor(noText) && works().length === 1 && works()[0].texts === 'one', JSON.stringify(works()));
    // (Done: not written on and on.)
    let more = 0;
    await js('window.__konaiDebug.flushWork().then(() => true)');
    held.hold = (channel) => { if (channel === 'work-write') more++; return false; };
    await sleep(4000);
    check('… and nothing more is written then', more === 0, String(more));
    return end({});
  }
  if (step === 'md-windows') {
    await draw('one', 240);
    await openNew();
    await type(NEW);
    Menu.getApplicationMenu().items[0].submenu.items.find((i) => i.label === '新しいウィンドウ').click();
    await waitFor(() => BrowserWindow.getAllWindows().length === 2);
    const win2 = BrowserWindow.getAllWindows().find((w) => w !== win), js2 = (code) => win2.webContents.executeJavaScript(code);
    let there = false;
    for (let i = 0; i < 300 && !there; i++) { there = await js2(`!!window.__konaiDebug?.started() && document.title === '無題 2 — konai-draw'`).catch(() => false); if (!there) await sleep(100); }
    await openNew(js2);
    await type(NEWER, js2);
    check('a text in each of two windows: each is kept with its own drawing', await keptText(NEW) && await keptText(NEWER) && works().map((w) => `${w.meta?.name}=${w.texts}=${w.draft?.text}`).sort().join('/') === `無題 1=one=${NEW}/無題 2==${NEWER}`, JSON.stringify(works()));
    answers(true, 1);
    win2.close();
    check('the second window closed, its text given up: the first one\'s is kept', await waitFor(() => BrowserWindow.getAllWindows().length === 1) && works().filter((w) => w.draft).map((w) => w.draft.text).join() === NEW, JSON.stringify(works()));
    return end({ closeBy: () => win.close() });
  }
  if (step === 'md-throw') {
    // (The runner put them there: a draft, a file's with the text alone, one with changes too.)
    check('the list: each card says what is not saved', await marks() === [WRITING, WRITING, `${CHANGED}・${WRITING}`].join(' | '), await marks());
    stub.drop = 0;
    for (const card of first) await drop(card.id);
    check('捨てる: what is lost is said', JSON.stringify(stub.boxes.map((b) => [b.message, b.detail])) === JSON.stringify([
      ['この下書きを捨てますか？', `「無題 1」を捨てます。${WRITING}も失われます。元に戻せません。`],
      [`${WRITING}を捨てますか？`, 'f.konai はそのまま残ります。捨てた文は、元に戻せません。'],
      [`${CHANGED}と${WRITING}を捨てますか？`, 'g.konai はそのまま残ります。捨てた変更は、元に戻せません。'],
    ]) && works().length === 0, JSON.stringify(stub.boxes));
    await esc();
    return end({});
  }
  check(`a step named ${step}`, false);
};
