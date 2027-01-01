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
  const s = settings();
  check('what was written before is all there, and what this konai-draw does not know', s.defaults.theme === 'pop' && s.defaults.template === 'three-tier' && s.defaults.direction === 'LR' && s.fonts.hidden.length === 2 && s.mcp.renderMaxSide === 1000 && s.later?.a === 1, JSON.stringify(s));
  win2.close();
  await waitFor(() => BrowserWindow.getAllWindows().length === 1, 15000);
  await js(press('#settings-close') + ' 0');
};
