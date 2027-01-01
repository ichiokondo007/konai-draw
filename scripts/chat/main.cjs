// The chat's check (scripts/chat-check.mjs): starts the real app with a throwaway profile, asks through the chat
// drawer and looks at what comes. The agent is a stand-in (tests/fixtures/fake-claude.mjs: the first word of a
// request says what it does), or — KONAI_CHAT_REAL — the Claude Code of this computer.
const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const profile = process.env.KONAI_PROFILE, work = process.env.KONAI_CHAT_WORK;
if (!profile || !work) throw new Error('KONAI_PROFILE and KONAI_CHAT_WORK are required');
const real = !!process.env.KONAI_CHAT_REAL;
app.setPath('userData', profile);
const stub = { nextSave: null, openedUrl: null, asked: 0 };
dialog.showMessageBox = async () => { stub.asked++; return { response: 2 }; };
dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
dialog.showSaveDialog = async () => stub.nextSave ?? { canceled: true };
dialog.showErrorBox = () => undefined;
shell.openExternal = async (url) => { stub.openedUrl = url; };
// (While the check says so — `failSave` —, a save to a file is answered as one that could not be written.)
{
  const handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, fn) => handle(channel, channel !== 'save-file' ? fn : async (...args) => (stub.failSave ? null : fn(...args)));
}
require('../../out/main.cjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures.push(name);
};

app.whenReady().then(async () => {
  await sleep(1500);
  const win = BrowserWindow.getAllWindows()[0];
  const wc = win.webContents;
  // The page is 1280 wide, as the checks of where things are suppose (see scripts/smoke/main.cjs). On Windows the
  // window is a real one and no wider than the screen: a screen too small (the CI's is 1024 wide as it comes; ci.yml
  // makes it larger) is said here, and not left to the checks of the drawer's place to fail without a reason.
  win.setContentSize(1280, 772);
  await sleep(300);
  check('the page is 1280 wide', win.getContentSize()[0] === 1280, `${win.getContentSize().join(' × ')} — a window is no wider than the screen`);
  const problems = [];
  wc.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') problems.push(`${e.level}: ${e.message}`); });
  const js = (code) => wc.executeJavaScript(code);
  for (let i = 0; i < 120 && !(await js('!!window.__konaiDebug').catch(() => false)); i++) await sleep(250);
  await sleep(500);
  // Waited for, not slept through: what is waited for is page code, or a function (the preferences' file, a stub).
  // True when it came, false when it did not within `ms` — the check that asked then fails with its own name.
  const until = async (code, ms = 10000) => { const end = Date.now() + ms; for (;;) { if (await Promise.resolve().then(() => (typeof code === 'string' ? js(code) : code())).catch(() => false)) return true; if (Date.now() > end) return false; await sleep(40); } };
  const key = async (k, modifiers = []) => { wc.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers }); wc.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers }); await sleep(120); };
  const S = (expr) => js(`(() => { const s = window.__konaiDebug.state; return ${expr}; })()`);
  const prefs = () => JSON.parse(fs.readFileSync(path.join(profile, 'prefs.json'), 'utf8'));
  const type = (text) => js(`(() => { const t = document.getElementById('chat-input'); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input')); })()`);
  const enter = (init = {}) => js(`document.getElementById('chat-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...${JSON.stringify(init)} }))`);
  const ask = async (text) => { await type(text); await enter(); };
  const idle = (ms = 10000) => until(`document.getElementById('chat-stop').hidden && !document.getElementById('chat-send').hidden && !document.querySelector('#chat-log .chat-wait')`, ms);
  const rows = (selector) => js(`[...document.querySelectorAll('#chat-log ${selector}')].map((n) => n.textContent)`);
  const last = async (selector) => (await rows(selector)).at(-1) ?? '';
  const box = (id) => js(`(() => { const n = document.getElementById(${JSON.stringify(id)}), r = n.getBoundingClientRect(); return { hidden: n.hidden, left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width }; })()`);
  const drawing = path.join(work, 'repo', 'docs', 'a.konai');
  const starts = () => (fs.existsSync(process.env.FAKE_CLAUDE_LOG) ? fs.readFileSync(process.env.FAKE_CLAUDE_LOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);

  // ---- what conversations of a run before left ----
  check('the files of conversations of a run before are taken away at the start; what is none of them stays', fs.readdirSync(path.join(profile, 'chat')).join() === 'keep.txt', fs.readdirSync(path.join(profile, 'chat')).join());

  // ---- the drawer ----
  let b = await box('chat-button');
  const map = await box('minimap-open');
  check('the チャット button sits at the bottom right, left of the small map\'s button', !b.hidden && b.right <= map.left - 6 && b.right >= map.left - 12 && await js(`document.getElementById('chat-button').dataset.tip.includes('Ctrl+J')`), JSON.stringify([b, map]));
  await js(`document.getElementById('minimap-open').click()`); await until(`!document.getElementById('minimap').hidden`);
  b = await box('chat-button');
  const open = await box('minimap');
  check('with the small map open the button is left of it', !open.hidden && b.right <= open.left - 6, JSON.stringify([b, open]));
  await js(`document.getElementById('minimap-close').click()`); await until(`document.getElementById('minimap').hidden`);
  check('the drawer is closed at first', (await box('chat')).hidden && await S('s.chatOpen') === false);
  await key('j', ['control']);
  // The drawer is open in the page at once; the preferences are written by the main process a moment after.
  await until(() => prefs().chatOpen === true);
  b = await box('chat');
  check('Ctrl+J opens the chat drawer, 510px wide at the right, and the request box has the keys', !b.hidden && b.width === 510 && b.right === 1280 && await S('s.chatOpen') === true && await js(`document.activeElement.id === 'chat-input' && document.getElementById('chat-button').getAttribute('aria-pressed') === 'true'`), JSON.stringify(b));
  check('the open drawer is saved in the preferences', prefs().chatOpen === true);
  check('the top bars stay in the middle of the window, the drawer under them', Math.abs(await js(`(() => { const r = document.getElementById('topbar').getBoundingClientRect(); return (r.left + r.right) / 2; })()`) - 640) <= 1 && b.top >= (await box('topbar')).bottom);
  check('nothing said yet: what may be asked is offered', (await rows('.chat-intro button')).length === 3);
  await js(`document.getElementById('library-button').click()`); await until(() => prefs().chatOpen === false && prefs().libraryOpen === true);
  check('opening the library closes the chat (one drawer at a time)', (await box('chat')).hidden && !(await box('library')).hidden && await S('s.chatOpen === false && s.libraryOpen === true') && prefs().chatOpen === false && prefs().libraryOpen === true);
  await js(`document.getElementById('chat-button').click()`); await until(() => prefs().chatOpen === true && prefs().libraryOpen === false);
  check('opening the chat closes the library', !(await box('chat')).hidden && (await box('library')).hidden && await S('s.chatOpen === true && s.libraryOpen === false') && prefs().libraryOpen === false && await js(`getComputedStyle(document.documentElement).getPropertyValue('--drawer-width').trim()`) === '510px');
  await key('j', ['control']); await until(() => prefs().chatOpen === false);
  check('Ctrl+J from the request box closes the drawer; the bars go back to the middle', (await box('chat')).hidden && prefs().chatOpen === false && await js(`getComputedStyle(document.documentElement).getPropertyValue('--drawer-width').trim()`) === '0px');
  await key('j', ['control']); await until(`!document.getElementById('chat').hidden`);

  // ---- a drawing with no file ----
  await js(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: 240, y: 300, width: 160, height: 80, text: 'はじめ' } }])`);
  const before = await S('s.elements.length');
  check('a box is drawn by hand first', before >= 1 && await S('s.dirty') === true, String(before));
  stub.nextSave = null;
  // The save is asked for of the main process (cancelled by the stub): the toast comes when its answer is back.
  await ask('こんにちは'); await until(`/図を保存すると、AI に頼めます/.test(document.getElementById('toast').textContent)`);
  await sleep(300); // nothing sent is something that must not happen: looked at a moment after the toast, not at the moment it shows
  check('a drawing with no file: the save is asked for; cancelled, nothing is sent and the request stays', (await rows('.chat-user')).length === 0 && await js(`document.getElementById('chat-input').value`) === 'こんにちは' && /図を保存すると、AI に頼めます/.test(await js(`document.getElementById('toast').textContent`)) && await S('s.filePath') === null);

  if (real) {
    // ---- the Claude Code of this computer: one small request ----
    stub.nextSave = { canceled: false, filePath: drawing };
    await ask('「はじめ」の右に「おわり」という四角を描いて、「はじめ」から矢印でつないでください。');
    check('the request is sent once the drawing is saved', await until(`document.querySelectorAll('#chat-log .chat-user').length === 1`) && fs.existsSync(drawing));
    const done = await idle(240000);
    await sleep(1500);
    const n = await S('s.elements.length');
    check('Claude Code answered and the drawing on the canvas changed', done && n > before && (await rows('.chat-ai')).length >= 1 && (await rows('.chat-error')).length === 0, `elements ${before} → ${n}; tools: ${(await rows('.chat-tool')).join(' / ')}; answer: ${(await last('.chat-ai')).slice(0, 200)}; errors: ${(await rows('.chat-error')).join(' / ').slice(0, 300)}`);
    check('the tools it used are told in a few words', (await rows('.chat-tool')).some((t) => t === '図を編集しています'));
    if (process.env.KONAI_SHOT) fs.writeFileSync(process.env.KONAI_SHOT, (await wc.capturePage()).toPNG());
    if (problems.length) console.log(`PROBLEMS ${problems.join(' | ')}`);
    console.log(`END ${failures.length} failed`);
    app.quit(); await sleep(3000);
    app.exit(failures.length ? 1 : 0);
    return;
  }

  // ---- a request and its answer ----
  stub.nextSave = { canceled: false, filePath: drawing };
  // Nothing is to happen at these two: there is no state to wait for, so a moment is given for a wrong send to show.
  await enter({ isComposing: true }); await sleep(300);
  check('the Enter that ends a conversion (日本語入力) does not send', (await rows('.chat-user')).length === 0 && await S('s.filePath') === null);
  await enter({ shiftKey: true }); await sleep(200);
  check('Shift+Enter does not send', (await rows('.chat-user')).length === 0);
  await enter();
  check('Enter saves the drawing and sends: the request is shown and the box is empty', await until(`document.querySelectorAll('#chat-log .chat-user').length === 1`) && await js(`document.getElementById('chat-input').value === ''`) && fs.existsSync(drawing) && await S('s.filePath') === drawing && await S('s.dirty') === false);
  check('the answer comes into the log, and the 送信 button is back', await idle() && await last('.chat-ai') === '「こんにちは」と聞きました。', await last('.chat-ai'));
  check('the offers are gone once something was said', (await rows('.chat-intro')).length === 0);
  await ask('cwd'); await idle();
  check('the agent works in the repository the drawing lies in', fs.realpathSync(await last('.chat-ai')) === fs.realpathSync(path.join(work, 'repo')), await last('.chat-ai'));
  const first = starts()[0] ?? [];
  const mcp = JSON.parse(fs.readFileSync(first[first.indexOf('--mcp-config') + 1], 'utf8')).mcpServers['konai-draw'];
  check('it was given konai-draw\'s MCP server alone, in that folder, and the drawing\'s name from there', starts().length === 1 && mcp.args[1] === '--workdir' && fs.realpathSync(mcp.args[2]) === fs.realpathSync(path.join(work, 'repo')) && mcp.env.KONAI_USER_DATA === profile && fs.existsSync(mcp.args[0]) && fs.readFileSync(first[first.indexOf('--append-system-prompt-file') + 1], 'utf8').includes('"docs/a.konai"') && first.includes('--strict-mcp-config'), JSON.stringify(mcp));

  // ---- the agent draws: the change shows on the canvas ----
  // (The view moved on, so that the new box comes to lie behind the drawer.)
  await js(`(() => { window.__konaiDebug.state.view = { zoom: 1, scrollX: 420, scrollY: 0 }; })()`);
  await ask('draw docs/a.konai');
  check('what the agent draws in the file appears on the canvas', await until(`window.__konaiDebug.state.elements.length === ${before + 1}`) && await idle());
  check('its tool is told in a few words, and marked done', JSON.stringify(await js(`[...document.querySelectorAll('#chat-log .chat-tool')].map((n) => [n.textContent, n.className])`)) === '[["図を編集しています","chat-tool done"]]');
  await until(`!document.getElementById('live-indicator').hidden`);
  b = await box('live-indicator');
  const bars = await box('topbar');
  check('the mark of the file\'s tie is left of the drawer and under the top bars, over neither', !b.hidden && b.right <= 1280 - 510 - 8 && await js(`document.getElementById('live-indicator').getBoundingClientRect().top >= document.getElementById('topbar').getBoundingClientRect().bottom`), JSON.stringify([b, bars]));
  await until(`!document.getElementById('live-pointer').hidden`);
  const way = await box('live-pointer');
  check('a change behind the drawer counts as out of sight: a pointer beside the drawer shows the way', !way.hidden && way.left >= 0 && way.right <= (await box('chat')).left, JSON.stringify(way));
  await js(`(() => { window.__konaiDebug.state.view = { zoom: 1, scrollX: 0, scrollY: 0 }; })()`);
  const notice = await box('live-notice');
  check('what was changed in the file is told beside the drawer, not over its request box', !notice.hidden && notice.left >= 0 && notice.right <= (await box('chat')).left, JSON.stringify(notice));
  check('the canvas is not held: the person may draw while the chat is open', await js(`(() => { const e = document.elementFromPoint(400, 400); return e && e.id === 'canvas'; })()`));

  // ---- a question of permission ----
  await ask('ask');
  check('a question is put as a card with what would be done', await until(`!!document.querySelector('#chat-log .chat-ask .chat-buttons')`) && await js(`(() => { const c = document.querySelector('#chat-log .chat-ask'); return c.querySelector('.chat-question').textContent === 'このコマンドを実行してよいですか？' && c.querySelector('pre').textContent === 'echo hi' && [...c.querySelectorAll('button')].map((n) => n.textContent).join() === '許可,許可しない'; })()`));
  if (process.env.KONAI_SHOT) fs.writeFileSync(process.env.KONAI_SHOT, (await wc.capturePage()).toPNG());
  await js(`document.querySelector('#chat-log .chat-ask .chat-primary').click()`);
  check('許可: the agent goes on with what it asked for', await idle() && (await last('.chat-ai')).startsWith('許可されました') && await js(`document.querySelector('#chat-log .chat-ask .chat-answer').textContent === '許可しました' && !document.querySelector('#chat-log .chat-ask button')`), await last('.chat-ai'));
  await ask('ask'); await until(`document.querySelectorAll('#chat-log .chat-ask').length === 2 && !!document.querySelector('#chat-log .chat-ask:last-of-type .chat-buttons')`);
  await js(`[...document.querySelectorAll('#chat-log .chat-ask')].at(-1).querySelectorAll('button')[1].click()`);
  check('許可しない: the agent is told no', await idle() && await last('.chat-ai') === '断られました' && await last('.chat-ask .chat-answer') === '許可しませんでした', await last('.chat-ai'));

  // ---- stopping ----
  await ask('slow');
  check('while an answer comes, 止める is offered in 送信\'s place', await until(`!document.getElementById('chat-stop').hidden && document.getElementById('chat-send').hidden && document.querySelectorAll('#chat-log .chat-ai').length >= 1`));
  // Nothing is to happen (the request is not sent): a moment is given for a wrong send to show.
  await type('二つ目'); await enter(); await sleep(300);
  check('a second request is not sent while an answer comes', (await last('.chat-user')) === 'slow' && await js(`document.getElementById('chat-input').value === '二つ目'`));
  await type('');
  await js(`document.getElementById('chat-stop').click()`);
  check('止める ends the answer and says so', await idle() && await last('.chat-note') === '止めました');
  await ask('あとで'); await idle();
  check('the conversation goes on with the same agent after a stop', await last('.chat-ai') === '「あとで」と聞きました。' && starts().length === 1);

  // ---- 終了 (the menu, Ctrl+Q), and "cancel" to the question about unsaved changes: the app stays, and so does its conversation ----
  {
    // (The drawing is tied to its file by now, and saved by itself before the window closes: that save is made
    // to fail, so that the change stays unsaved and the person is asked.)
    const asked = stub.asked;
    stub.failSave = true;
    await js(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: 240, y: 620, width: 120, height: 60 } }])`);
    await until(`window.__konaiDebug.state.dirty === true`);
    app.quit();
    check('終了 with unsaved changes: asked (and answered "cancel")', await until(() => stub.asked === asked + 1) && await until(`!window.__konaiDebug.asking()`) && !win.isDestroyed(), `${stub.asked - asked}`);
    stub.failSave = false;
    await sleep(500);
    await ask('まだ');
    await until(async () => (await last('.chat-ai')) === '「まだ」と聞きました。');
    await idle();
    check('the app stays, and the conversation goes on with the same agent (it was not ended by the quit that was cancelled)', await last('.chat-ai') === '「まだ」と聞きました。' && starts().length === 1, `${await last('.chat-ai')} ${starts().length}`);
  }

  // ---- the drawing is changed while it is saved for a request ----
  // The agent works on the file: what is drawn has to be in it when the request goes out. The writing is held
  // here (a slow disk), and something is drawn meanwhile: it is not in what was written, and is written once more.
  {
    const fsp = require('node:fs/promises');
    const realWrite = fsp.writeFile;
    let holding = true;
    const held = [];
    // (The file written is named by where the folder really is: a link followed, on Windows its long name.)
    const folder = (f) => (process.platform === 'linux' ? f : f.toLowerCase());
    const here = new Set([path.dirname(drawing), fs.realpathSync.native(path.dirname(drawing))].map(folder));
    fsp.writeFile = async (file, ...rest) => {
      if (holding && here.has(folder(path.dirname(String(file))))) await new Promise((go) => held.push(go));
      return realWrite.call(fsp, file, ...rest);
    };
    try {
      // (Not saved by itself meanwhile: the save looked at is the request's.)
      await js(`window.__konaiDebug.state.live.autosave = false`);
      const asked = (await rows('.chat-user')).length;
      await js(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: 240, y: 500, width: 160, height: 80, labels: { center: '保存の前' } } }])`);
      await ask('とちゅう');
      const begun = await until(() => held.length === 1);
      await js(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: 480, y: 500, width: 160, height: 80, labels: { center: '保存の途中' } } }])`);
      holding = false;
      for (const go of held.splice(0)) go();
      const sent = await until(`document.querySelectorAll('#chat-log .chat-user').length === ${asked + 1}`, 5000);
      const inFile = fs.readFileSync(drawing, 'utf8').includes('保存の途中');
      check('a drawing changed while it is saved for a request is saved once more: the request goes out with all of it in the file', begun && sent && inFile && await idle() && await last('.chat-ai') === '「とちゅう」と聞きました。' && await S('s.dirty') === false,
        JSON.stringify({ begun, sent, inFile, dirty: await S('s.dirty'), answer: await last('.chat-ai'), toast: await js(`document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent`) }));
    } finally {
      holding = false;
      for (const go of held.splice(0)) go();
      fsp.writeFile = realWrite;
      await js(`window.__konaiDebug.state.live.autosave = true`);
    }
  }

  // ---- the agent dies ----
  await ask('crash');
  check('an agent that dies: why is said, and the chat can be used again', await until(`!!document.querySelector('#chat-log .chat-error')`) && await idle() && /途中で終了しました/.test(await last('.chat-error')), await last('.chat-error'));
  await ask('もう一度'); await idle();
  let all = starts();
  check('the next request starts it again, going on with the conversation', await last('.chat-ai') === '「もう一度」と聞きました。' && all.length === 2 && all[1][all[1].indexOf('--resume') + 1] === 'fake-session-1', String(all.length));

  // ---- a new conversation ----
  await ask('ask'); await until(`!!document.querySelector('#chat-log .chat-ask .chat-buttons')`);
  await js(`document.getElementById('chat-new').click()`); await until(`!document.querySelector('#chat-log .chat-ask') && document.querySelectorAll('#chat-log .chat-intro button').length === 3`);
  check('新しい会話 with a question open: the log is empty, the offers are back, 送信 is back', (await rows('.chat-user')).length === 0 && (await rows('.chat-ask')).length === 0 && (await rows('.chat-intro button')).length === 3 && await idle(1000));
  await ask('はじめまして'); await idle();
  all = starts();
  check('the next request begins a new conversation with a new agent', await last('.chat-ai') === '「はじめまして」と聞きました。' && all.length === 3 && !all[2].includes('--resume'), String(all.length));

  // ---- two windows: each has its own conversation, about its own drawing, and both may run at once ----
  {
    const base = starts().length;
    require('electron').Menu.getApplicationMenu().items[0].submenu.items.find((i) => i.label === '新しいウィンドウ').click();
    await until(() => BrowserWindow.getAllWindows().length === 2, 15000);
    const win2 = BrowserWindow.getAllWindows().find((w) => w !== win), wc2 = win2.webContents;
    wc2.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') problems.push(`window 2 ${e.level}: ${e.message}`); });
    const js2 = (code) => wc2.executeJavaScript(code);
    const until2 = async (code, ms = 10000) => { const end = Date.now() + ms; for (;;) { if (await js2(code).catch(() => false)) return true; if (Date.now() > end) return false; await sleep(80); } };
    await until2(`!!window.__konaiDebug && window.__konaiDebug.started()`, 30000);
    await until2(require('../startList.cjs'), 30000);
    // (Where there is something to choose from at its start: a new drawing.)
    await js2(`document.getElementById('works-window').hidden || document.getElementById('works-new').click()`);
    await until2(`document.getElementById('works-window').hidden`);
    const ask2 = (text) => js2(`(() => { const t = document.getElementById('chat-input'); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input')); t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); })()`);
    const idle2 = (ms = 10000) => until2(`document.getElementById('chat-stop').hidden && !document.getElementById('chat-send').hidden && !document.querySelector('#chat-log .chat-wait')`, ms);
    const rows2 = (selector) => js2(`[...document.querySelectorAll('#chat-log ${selector}')].map((n) => n.textContent)`);
    const count = (of) => of(`window.__konaiDebug.state.elements.length`);
    const second = path.join(work, 'repo', 'docs', 'b.konai');
    await js2(`window.__konaiDebug.applyOps([{ op: 'create', element: { type: 'rectangle', x: 240, y: 300, width: 160, height: 80, text: 'ふたつめ' } }])`);
    // (The drawer is open there as the preferences have it; opened if it is not.)
    await js2(`document.getElementById('chat').hidden && document.getElementById('chat-button').click()`);
    await until2(`!document.getElementById('chat').hidden`);
    const mine = (await rows('.chat-user')).length, n1 = await count(js), ai1 = (await rows('.chat-ai')).length;
    stub.nextSave = { canceled: false, filePath: second };
    await ask2('ふたつめです');
    const sent2 = await until2(`document.querySelectorAll('#chat-log .chat-user').length === 1`) && await idle2();
    stub.nextSave = null;
    let all2 = starts();
    const conf = (start) => start[start.indexOf('--mcp-config') + 1], promptOf = (start) => start.find((arg) => /prompt-\d+-\d+\.txt$/.test(arg)) ?? '';
    check('a second window, its drawing saved as b.konai: its request is sent and answered — a conversation of its own, with an agent of its own, while the first window has one',
      sent2 && (await rows2('.chat-ai')).at(-1) === '「ふたつめです」と聞きました。' && (await rows2('.chat-note')).length === 0 && all2.length === base + 1 && !all2.at(-1).includes('--resume'), JSON.stringify([await rows2('.chat-ai'), await rows2('.chat-note'), all2.length - base]));
    check('each conversation is started with files of its own: the second window\'s prompt speaks of b.konai, the first\'s still of a.konai',
      conf(all2.at(-1)) !== conf(all2.at(-2)) && fs.existsSync(conf(all2.at(-2))) && promptOf(all2.at(-1)) !== promptOf(all2.at(-2)) && fs.readFileSync(promptOf(all2.at(-1)), 'utf8').includes('docs/b.konai') && fs.readFileSync(promptOf(all2.at(-2)), 'utf8').includes('docs/a.konai') && !fs.readFileSync(promptOf(all2.at(-2)), 'utf8').includes('b.konai'), JSON.stringify([conf(all2.at(-1)), conf(all2.at(-2)), promptOf(all2.at(-1)), promptOf(all2.at(-2))]));
    check('nothing of it is in the first window\'s log', (await rows('.chat-user')).length === mine && (await rows('.chat-ai')).length === ai1 && !(await rows('.chat-user')).includes('ふたつめです'), JSON.stringify(await rows('.chat-user')));
    // Both at once: the second window's answer is under way while the first asks, and is answered.
    await ask2('slow');
    const running = await until2(`!document.getElementById('chat-stop').hidden && document.querySelectorAll('#chat-log .chat-ai').length >= 2`);
    await ask('いっしょに'); 
    const answered = await until(`[...document.querySelectorAll('#chat-log .chat-ai')].at(-1)?.textContent === '「いっしょに」と聞きました。'`) && await idle();
    check('while the second window\'s answer is under way, the first window asks and is answered: both run at once', running && answered && await js2(`!document.getElementById('chat-stop').hidden`) && starts().length === base + 1, JSON.stringify([running, answered, await last('.chat-ai'), await last('.chat-note'), starts().length - base]));
    // Both answers under way: 止める in the first window ends the first's, and the second's goes on.
    const ais = (await rows('.chat-ai')).length;
    await ask('slow');
    // (Its answer has begun: a row of its own, with something in it.)
    const both = await until(`!document.getElementById('chat-stop').hidden && document.querySelectorAll('#chat-log .chat-ai').length === ${ais + 1} && [...document.querySelectorAll('#chat-log .chat-ai')].at(-1).textContent.length > 0`) && await js2(`!document.getElementById('chat-stop').hidden`);
    const said2 = () => js2(`[...document.querySelectorAll('#chat-log .chat-ai')].at(-1)?.textContent.length ?? 0`);
    await js(`document.getElementById('chat-stop').click()`);
    const stopped1 = await idle() && await last('.chat-note') === '止めました';
    const then = await said2();
    // (The second's answer comes on: more of it is there a moment later, and it was told nothing.)
    const more = await until2(`([...document.querySelectorAll('#chat-log .chat-ai')].at(-1)?.textContent.length ?? 0) > ${then}`, 5000);
    check('止める in the first window, while both answers are under way: the first\'s ends; the second\'s goes on, and is told nothing', both && stopped1 && more && await js2(`!document.getElementById('chat-stop').hidden`) && (await rows2('.chat-note')).length === 0, JSON.stringify([both, stopped1, more, then, await said2(), await rows2('.chat-note')]));
    const notes1 = (await rows('.chat-note')).filter((t) => t === '止めました').length;
    await js2(`document.getElementById('chat-stop').click()`);
    check('止める in the second window ends its answer; the first window is told nothing', await idle2() && (await rows2('.chat-note')).at(-1) === '止めました' && (await rows('.chat-note')).filter((t) => t === '止めました').length === notes1, JSON.stringify([await rows2('.chat-note'), await last('.chat-note')]));
    // What an agent draws shows in its own window's drawing, and in no other.
    const n2 = await count(js2);
    await ask2('draw docs/b.konai');
    const drawn2 = await until2(`window.__konaiDebug.state.elements.length === ${n2 + 1}`) && await idle2();
    const tools1 = (await rows('.chat-tool')).length;
    await ask('draw docs/a.konai');
    const drawn1 = await until(`window.__konaiDebug.state.elements.length === ${n1 + 1}`) && await idle();
    check('what the second window\'s agent draws shows in the second window only; what the first\'s draws, in the first only', drawn2 && drawn1 && await count(js) === n1 + 1 && await count(js2) === n2 + 1 && (await rows('.chat-tool')).length === tools1 + 1 && (await rows2('.chat-tool')).length === 1
      && JSON.parse(fs.readFileSync(second, 'utf8')).elements.length === n2 + 1 && await S('s.filePath') === drawing && await js2(`window.__konaiDebug.state.filePath`) === second, JSON.stringify([drawn2, drawn1, await count(js), n1, await count(js2), n2, await rows('.chat-tool'), await rows2('.chat-tool')]));
    // 新しい会話 in the first window ends the first's conversation alone.
    await js(`document.getElementById('chat-new').click()`); await until(`document.querySelectorAll('#chat-log .chat-intro button').length === 3`);
    await ask2('まだいます'); await idle2();
    check('新しい会話 in the first window: the second window\'s conversation goes on, with the same agent', (await rows2('.chat-ai')).at(-1) === '「まだいます」と聞きました。' && (await rows2('.chat-user')).length === 4 && starts().length === base + 1, JSON.stringify([await rows2('.chat-ai'), starts().length - base]));
    await ask('あたらしく'); await idle();
    all2 = starts();
    check('… and the first window\'s next request begins a new one', await last('.chat-ai') === '「あたらしく」と聞きました。' && all2.length === base + 2 && !all2.at(-1).includes('--resume'), `${await last('.chat-ai')} ${all2.length - base}`);
    // (Nothing is to happen to them: looked at a moment after the conversation before was ended and tidied.)
    await sleep(700);
    check('the files the new conversation was started with are still there — the tidying after the one before did not take them', fs.existsSync(conf(all2.at(-1))) && fs.existsSync(promptOf(all2.at(-1))) && conf(all2.at(-1)) !== conf(all2.at(-3)), JSON.stringify([conf(all2.at(-1)), conf(all2.at(-3))]));
    // The second window is closed: its conversation ends with it — its files are taken away —, and the first's goes on.
    const files2 = [conf(all2.at(-2)), promptOf(all2.at(-2))];
    await until2(`window.__konaiDebug.state.dirty === false`);
    win2.close();
    const closed2 = await until(() => BrowserWindow.getAllWindows().length === 1, 15000);
    const cleared = await until(() => files2.every((f) => !fs.existsSync(f)), 10000);
    await ask('ひとりで'); await idle();
    check('the second window closed: its conversation is over (its files are gone), and the first window\'s goes on with its agent', closed2 && cleared && await last('.chat-ai') === '「ひとりで」と聞きました。' && starts().length === base + 2, JSON.stringify([closed2, cleared, files2.map((f) => fs.existsSync(f)), await last('.chat-ai'), starts().length - base]));
  }

  // ---- the drawing saved in another folder ----
  const startsBefore = starts().length;
  const other = path.join(work, 'elsewhere.konai');
  stub.nextSave = { canceled: false, filePath: other };
  wc.send('menu', 'saveAs'); await until(`window.__konaiDebug.state.filePath === ${JSON.stringify(other)}`);
  await ask('cwd'); await idle();
  check('a drawing in another folder: a new conversation there, and it is said', fs.realpathSync(await last('.chat-ai')) === fs.realpathSync(work) && (await rows('.chat-note')).includes('図のフォルダが変わったので、新しい会話を始めました') && starts().length === startsBefore + 1, await last('.chat-ai'));

  // ---- Claude Code is not on this computer ----
  process.env.KONAI_CLAUDE = path.join(work, 'no-such-claude');
  process.env.PATH = path.join(work, 'empty-home');
  process.env.HOME = process.env.USERPROFILE = path.join(work, 'empty-home');
  if (process.platform !== 'win32' && fs.existsSync('/usr/local/bin/claude') || fs.existsSync('/opt/homebrew/bin/claude')) {
    console.log('ok   (Claude Code is in a system folder here: the check without it is left out)');
  } else {
    await js(`document.getElementById('chat-new').click()`);
    check('without Claude Code the drawer says how to get it', await until(`!!document.querySelector('#chat-log .chat-setup')`) && /Claude Code を使います。まだ入っていないようです/.test(await last('.chat-setup p')));
    await ask('いますか'); await idle();
    check('a request then is not sent and is not lost', (await rows('.chat-ai')).length === 0 && await js(`document.getElementById('chat-input').value === 'いますか'`) && (await rows('.chat-setup')).length === 1);
    await js(`document.querySelector('#chat-log .chat-setup .chat-primary').click()`); await until(() => stub.openedUrl !== null);
    check('入れ方を見る opens Claude Code\'s page', stub.openedUrl === 'https://claude.com/claude-code', String(stub.openedUrl));
    process.env.KONAI_CLAUDE = require('node:path').join(__dirname, '..', '..', 'tests', 'fixtures', 'fake-claude.mjs');
    await js(`[...document.querySelectorAll('#chat-log .chat-setup button')].at(-1).click()`);
    // The box goes at the click itself; that Claude Code was found is said when the main process has looked (a
    // moment after). Waited for together: looked at when only the box was gone, the note was not there yet on a
    // busy machine (the CI's Linux, once).
    check('もう一度確かめる finds it once it is there', await until(`!document.querySelector('#chat-log .chat-setup') && [...document.querySelectorAll('#chat-log .chat-note')].at(-1)?.textContent === 'Claude Code が見つかりました。'`), JSON.stringify([await rows('.chat-setup'), await rows('.chat-note')]));
  }

  check('the page reported no errors or warnings', problems.length === 0, problems.join(' | '));
  if (problems.length) console.log(`PROBLEMS ${problems.join(' | ')}`);
  // The app quits as a person would quit it: the agents it started end with it (the runner looks). It is gone
  // with status 0 before the line after is reached, whatever failed: the runner counts the FAIL lines, and takes a
  // run without the line below as one that did not reach its end.
  console.log(`END ${failures.length} failed`);
  app.quit(); await sleep(2500);
  app.exit(failures.length ? 1 : 0);
}).catch((err) => {
  console.log(`FAIL the chat check crashed — ${err && err.stack ? err.stack.split('\n').slice(0, 2).join(' ') : err}`);
  app.exit(1);
});
