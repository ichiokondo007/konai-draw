// The settings changed in two windows, each of which read them before the other wrote (works-check, step `settings`):
// neither takes back what the other wrote — settings.json, the libraries' order in it, prefs.json.
const fs = require('node:fs');
const path = require('node:path');
const { BrowserWindow, Menu } = require('electron');

module.exports = async ({ win, js, until, waitFor, check, profile, sleep, problems }) => {
  const read = (name) => { try { return JSON.parse(fs.readFileSync(path.join(profile, name), 'utf8')); } catch { return {}; } };
  const settings = () => read('settings.json'), prefs = () => read('prefs.json');
  const libraries = ['one', 'two'].map((id) => ({ id, name: id, path: path.join(profile, `lib-${id}`) }));
  for (const l of libraries) fs.mkdirSync(l.path, { recursive: true });
  // (Something this konai-draw does not know stays too.)
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ libraries, later: { a: 1 } }));
  Menu.getApplicationMenu().items[0].submenu.items.find((i) => i.label === '新しいウィンドウ').click();
  await waitFor(() => BrowserWindow.getAllWindows().length === 2, 15000);
  const win2 = BrowserWindow.getAllWindows().find((w) => w !== win), wc2 = win2.webContents;
  wc2.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') problems.push(`window 2 ${e.level}: ${e.message}`); });
  const js2 = (code) => wc2.executeJavaScript(code);
  const until2 = async (code, ms = 10000) => { const end = Date.now() + ms; for (;;) { if (await js2(code).catch(() => false)) return true; if (Date.now() > end) return false; await sleep(80); } };
  await until2('window.__konaiDebug?.started()', 30000);

  const open = `(() => { const w = document.getElementById('settings'); return !w.hidden && !!document.getElementById('settings-default-theme'); })()`;
  for (const [w, there] of [[win, until], [win2, until2]]) {
    const item = Menu.getApplicationMenu().items.find((m) => m.label === 'ファイル').submenu.items.find((i) => i.label === '設定…');
    item?.click(item, w);
    check('ファイル → 設定… opens 設定 in the window it is chosen in, on 基本', await there(open));
  }
  const tab = (id) => `document.querySelector('#settings-tabs [data-tab="${id}"]').click();`;
  const set = (id, value) => `(() => { const e = document.getElementById(${JSON.stringify(id)}); if (e.type === 'checkbox') e.checked = ${JSON.stringify(value)}; else e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); })();`;
  const press = (selector) => `document.querySelector(${JSON.stringify(selector)}).click();`;
  /** Both windows on pane `id` (the second on `id2`), each with the settings it read before the other changed them; then each does its own, one after the other. */
  const both = async (id, a, b, done, id2 = id) => {
    await Promise.all([js(`${tab(id)} 0`), js2(`${tab(id2)} 0`)]);
    await sleep(250);
    await js(`${a} 0`);
    await sleep(400);
    await js2(`${b} 0`);
    return waitFor(done, 4000);
  };

  check('基本: the theme chosen in one, the template in the other: both are kept', await both('defaults', set('settings-default-theme', 'pop'), set('settings-default-template', 'three-tier'),
    () => settings().defaults?.template === 'three-tier') && settings().defaults.theme === 'pop', JSON.stringify(settings().defaults));
  check('基本: 動き in one, 視点を追う in the other: both are kept', await both('defaults', set('settings-motion', 'off'), set('settings-live-follow', false),
    () => prefs().live?.follow === false) && prefs().live.motion === 'off', JSON.stringify(prefs().live));
  check('フォント: one hidden in each: both are hidden', await both('fonts', press('[data-font="yomogi"] [data-act="shown"]'), press('[data-font="klee-one"] [data-act="shown"]'),
    () => settings().fonts?.hidden.length === 2), JSON.stringify(settings().fonts));
  // The AI's pane is written with 保存: the fields not touched in this window are not this window's to write.
  check('AI の描き方: the direction in one, the picture\'s size in the other: both are kept', await both('ai', set('settings-default-direction', 'LR') + press('#settings-ai-save'), set('settings-render-side', '1000') + press('#settings-ai-save'),
    () => settings().mcp?.renderMaxSide === 1000) && settings().defaults.direction === 'LR', JSON.stringify([settings().defaults, settings().mcp]));
  check('テーマ: one copied in each, under the same id: both are kept', await both('themes', press('[data-theme="mono"] [data-act="copy"]') + set('settings-theme-name', 'A') + press('#settings-theme-save'), press('[data-theme="mono"] [data-act="copy"]') + set('settings-theme-name', 'B') + press('#settings-theme-save'),
    () => settings().themes?.length === 2) && settings().themes.map((t) => `${t.id}=${t.name}`).join() === 'mono-2=A,mono-3=B', JSON.stringify(settings().themes?.map((t) => `${t.id}=${t.name}`)));
  check('素材: the order changed in one, a theme removed in the other: both are so', await both('libraries', press('[data-library="two"] [data-act="up"]'), press('[data-theme="mono-3"] [data-act="delete"]'),
    () => settings().themes?.length === 1, 'themes') && settings().libraries.map((l) => l.id).join() === 'two,one', JSON.stringify([settings().libraries, settings().themes?.length]));
  const saidIn = (run) => run(`(() => { const m = document.getElementById('settings-message'); return m.hidden ? '' : m.textContent; })()`);
  // (Taken away in the second window: the first has it in its list still.)
  const before = settings().defaults.theme;
  await js(`${tab('defaults')} 0`); await js2(`${press('[data-theme="mono-2"] [data-act="delete"]')} 0`);
  await waitFor(() => settings().themes.length === 0, 4000);
  await js(`${set('settings-default-theme', 'mono-2')} 0`);
  await until(`document.getElementById('settings-message').classList.contains('st-bad')`, 4000);
  check('基本: a theme taken away in the other window is not chosen: said, and off the list', (await saidIn(js)).includes('もうありません') && settings().defaults.theme === before && !(await js(`[...document.getElementById('settings-default-theme').options].some((o) => o.value === 'mono-2')`)), `${await saidIn(js)} ${JSON.stringify(settings().defaults)}`);
  // Pressed again before the first is written: the last press is what is kept, and shown.
  await js(`${tab('fonts')} 0`);
  await sleep(250);
  const quiet = async () => { await sleep(600); return settings(); };
  const box = (id) => `document.querySelector('[data-font="${id}"] [data-act="shown"]')`;
  await js(`${box('zen-kurenaido')}.click(); ${box('zen-kurenaido')}.click(); 0`);
  const twice = (await quiet()).fonts.hidden;
  await js(`${box('zen-kurenaido')}.click(); ${box('zen-kurenaido')}.click(); ${box('zen-kurenaido')}.click(); ${box('yusei-magic')}.click(); 0`);
  const thrice = (await quiet()).fonts.hidden;
  check('フォント: taken off and put back at once, it is there; of several presses the last counts', !twice.includes('zen-kurenaido') && twice.length === 2 && thrice.includes('zen-kurenaido') && thrice.includes('yusei-magic') && await js(`${box('zen-kurenaido')}.checked === false && ${box('yomogi')}.checked === false`), JSON.stringify([twice, thrice]));
  await js(`${box('zen-kurenaido')}.click(); ${box('yusei-magic')}.click(); 0`); await quiet();
  const last = `[...document.querySelectorAll('#settings-pane [data-font]')].at(-1).dataset.font`, moved = await js(last);
  await js(`(() => { const up = document.querySelector('[data-font="${moved}"] [data-act="up"]'); up.click(); up.click(); })()`);
  const order = (await quiet()).fonts.order;
  check('フォント: ↑ pressed twice at once moves it up twice', order.indexOf(moved) === order.length - 3, JSON.stringify([moved, order]));
  await js(`${tab('defaults')} 0`); await sleep(250);
  await js(`${set('settings-default-theme', 'spec')} ${set('settings-default-theme', 'pop')} 0`);
  check('基本: another theme and back at once: the last one is kept', (await quiet()).defaults.theme === 'pop', JSON.stringify(settings().defaults));
  await js(`${set('settings-motion', 'on')} ${set('settings-motion', 'off')} 0`); await sleep(400);
  check('基本: and so with 動き', prefs().live.motion === 'off', JSON.stringify(prefs().live));
  // A file that is there and cannot be read as it is to be changed (not so on Windows, nor for root): nothing is written over it, and it is said.
  if (process.platform !== 'win32' && process.getuid() !== 0) {
    const at = (name) => path.join(profile, name);
    for (const [name, change] of [['settings.json', set('settings-default-theme', 'mono')], ['prefs.json', set('settings-motion', 'auto')]]) {
      const text = fs.readFileSync(at(name), 'utf8');
      fs.chmodSync(at(name), 0);
      await js(`${change} 0`);
      await until(`document.getElementById('settings-message').classList.contains('st-bad')`, 4000);
      const words = await saidIn(js), theme = await js(`document.getElementById('settings-default-theme').value`);
      fs.chmodSync(at(name), 0o600);
      check(`${name} cannot be read: it is left as it is, and that it was not saved is said`, fs.readFileSync(at(name), 'utf8') === text && words.includes('保存できませんでした') && theme === settings().defaults.theme, `${words} ${theme}`);
      await js(`${change} 0`);
      await sleep(600);
    }
    check('… and once it can be, the change is written with the rest as it was', settings().defaults.theme === 'mono' && settings().defaults.template === 'three-tier' && prefs().live.motion === 'auto' && prefs().live.follow === false && 'currentStyle' in prefs(), JSON.stringify([settings().defaults, prefs().live]));
    await js(`${set('settings-default-theme', 'pop')} 0`);
    await quiet();
  }
  const s = settings();
  check('what was written before is all there, and what this konai-draw does not know', s.defaults.theme === 'pop' && s.defaults.template === 'three-tier' && s.defaults.direction === 'LR' && s.fonts.hidden.length === 2 && s.mcp.renderMaxSide === 1000 && s.later?.a === 1, JSON.stringify(s));
  win2.close();
  await waitFor(() => BrowserWindow.getAllWindows().length === 1, 15000);
  await js(press('#settings-close') + ' 0');
};
