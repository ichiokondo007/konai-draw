// 設定 → AI とつなぐ in a konai-draw that runs from an AppImage (works-check, steps `connect…`; a script stands in for the
// AppImage: it notes that it was started, and starts the app of the repository). The lasting entry (main/aiEntry.ts)
// is made when the pane is shown, never before; the next AppImage opened takes it over; another's file is left alone.
// `connect-portable` (Windows): the portable konai-draw.
const fs = require('node:fs');
const path = require('node:path');
const { Menu } = require('electron');

module.exports = async ({ step, win, js, until, waitFor, check, profile, sleep }) => {
  const entry = path.join(profile, 'konai-draw-app'), image = process.env.APPIMAGE;
  const leadsTo = () => { try { return fs.realpathSync(entry); } catch { return null; } };
  const text = (id) => js(`document.getElementById('${id}')?.textContent ?? null`);
  const openPane = async () => {
    const item = Menu.getApplicationMenu().items.find((m) => m.label === 'ファイル').submenu.items.find((i) => i.label === '設定…');
    item.click(item, win);
    await until(`!!document.getElementById('settings-default-theme')`);
    await sleep(300);
  };
  if (step === 'connect-after') {
    check('a newer AppImage opened: the entry leads to it, nothing pressed', await waitFor(() => leadsTo() === image, 5000), `${leadsTo()} (wanted ${image})`);
    return;
  }
  if (step === 'connect-after-none') return;
  if (step === 'connect-portable') {
    await openPane();
    await js(`document.querySelector('#settings-tabs [data-tab="connect"]').click()`);
    await until(`!!document.getElementById('settings-connect-portable')`);
    check('the portable konai-draw: to use the installed one is all that is said, nothing to copy or try', (await text('settings-connect-portable') ?? '').includes('インストーラー版') && await js(`document.querySelectorAll('#settings-pane button').length`) === 0);
    return;
  }
  await openPane();
  if (step === 'connect') check('設定 opened, but not AI とつなぐ: nothing new in the data folder', !fs.existsSync(entry));
  await js(`document.querySelector('#settings-tabs [data-tab="connect"]').click()`);
  await until(`!!document.getElementById('settings-connect-text')`);
  if (step === 'connect-gone') {
    const pane = () => js(`(() => { const p = document.getElementById('settings-pane'); return { gone: document.getElementById('settings-connect-gone')?.textContent ?? '', buttons: p.querySelectorAll('button').length, mount: p.textContent.includes(${JSON.stringify(path.dirname(process.execPath))}) }; })()`);
    // Moved with the pane open: 試す says so, and the text goes.
    fs.renameSync(image, `${image}.moved`);
    await js(`document.getElementById('settings-connect-try').click()`);
    await until(`!!document.getElementById('settings-connect-gone')`);
    const tried = await pane();
    // And shown anew.
    await js(`document.querySelector('#settings-tabs [data-tab="fonts"]').click()`);
    await sleep(300);
    await js(`document.querySelector('#settings-tabs [data-tab="connect"]').click()`);
    await until(`!!document.getElementById('settings-connect-gone')`);
    await sleep(500);
    const shown = await pane();
    check('the AppImage moved while it is open: to open it anew is said; no text to copy, no try', [tried, shown].every((p) => p.gone.includes('開き直してください') && p.buttons === 0 && !p.mount), JSON.stringify([tried, shown]));
    fs.renameSync(`${image}.moved`, image);
    return;
  }
  const line = await text('settings-connect-text'), said = await text('settings-connect-lasting');
  if (step === 'connect-taken') {
    check('a file of the person\'s has the name: left as it is; the line starts the AppImage itself, and that is said', fs.readFileSync(entry, 'utf8') === 'mine' && line.includes(path.basename(image)) && said.includes('登録し直して'), `${line} / ${said}`);
    return;
  }
  check('AI とつなぐ shown: the entry leads to the AppImage, and the line starts the entry', leadsTo() === image && line === `claude mcp add -s user konai-draw -- '${entry.replaceAll("'", `'\\''`)}' --mcp` && said.includes('一度開けばそのまま'), `${line} / ${said}`);
  await js(`document.getElementById('settings-connect-try').click()`);
  await until(`!!document.querySelector('#settings-connect-tried.st-good, #settings-connect-tried.st-bad')`, 70000);
  const pids = fs.readFileSync(`${image}.started`, 'utf8').trim().split('\n').map(Number);
  const gone = () => pids.every((pid) => { try { process.kill(pid, 0); return false; } catch { return true; } });
  check('試す starts the entry, has its answer, and leaves nothing running', await text('settings-connect-tried') === '✓ 動きました。' && pids.length === 1 && await waitFor(gone, 5000), `${await text('settings-connect-tried')} ${pids}`);
};
