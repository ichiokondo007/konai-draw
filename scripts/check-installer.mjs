// Checks what the Windows installer registers: .konai files are konai-draw's (package.json build.fileAssociations).
// The installer in dist/ is run for real — silently, for this user, into a scratch folder — and what it wrote is
// read back: the registry's entries for .konai, and that a .konai file opened through them (as a double click
// opens it) reaches konai-draw, a second one the konai-draw that runs. Then konai-draw is uninstalled, and the
// entries are gone.
// It installs and uninstalls konai-draw: only for the throwaway machine of a CI run (GITHUB_ACTIONS). Never on a
// person's computer — there it would replace, and then remove, the konai-draw they use.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import kept from './noted.cjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true') {
  console.log('FAIL check-installer は、CI（GitHub Actions）の Windows でだけ動かします（konai-draw をインストールして、アンインストールします）');
  process.exit(1);
}
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const association = (pkg.build.fileAssociations ?? [])[0] ?? {};
const setup = join(ROOT, 'dist', `konai-draw-${pkg.version}-windows-x64-setup.exe`);
const failures = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures.push(name);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (is, ms) => { for (const end = Date.now() + ms; Date.now() < end;) { if (is()) return true; await sleep(250); } return is(); };
if (!existsSync(setup)) {
  console.log(`FAIL ${setup} がありません。先に npm run dist を実行してください`);
  process.exit(1);
}

/** The default value of a key under HKCU\Software\Classes (null: no such key), read as text whatever the console's code page. */
function classValue(key) {
  const res = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `$k = Get-Item -LiteralPath 'HKCU:\\Software\\Classes\\${key}' -ErrorAction SilentlyContinue; if ($k) { [Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string]$k.GetValue('')))) } else { [Console]::Out.Write('-') }`,
  ], { encoding: 'utf8', windowsHide: true });
  const out = String(res.stdout ?? '').trim();
  return res.status !== 0 || out === '-' ? null : Buffer.from(out, 'base64').toString('utf8');
}

// (A folder with no space in its name: NSIS takes everything after /D= as the folder, unquoted.)
const top = mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), 'konai-installer-'));
const dir = join(top, 'app'), work = join(top, 'work'), data = join(top, 'data');
mkdirSync(work);
const exe = join(dir, 'konai-draw.exe');
const CLASS = association.name;
const before = { ext: classValue('.konai'), cls: classValue(CLASS) };
let app = null;
try {
  // ---- installed, silently, for this user ----
  const installed = spawnSync(setup, ['/S', `/D=${dir}`], { windowsVerbatimArguments: true, timeout: 300000, windowsHide: true });
  check('the installer runs to its end (silently, for this user)', installed.status === 0 && await until(() => existsSync(exe), 120000), JSON.stringify({ status: installed.status, signal: installed.signal, error: installed.error?.message, there: existsSync(exe) }));

  // ---- what it registered ----
  const ext = classValue('.konai'), described = classValue(CLASS), command = classValue(`${CLASS}\\shell\\open\\command`), icon = classValue(`${CLASS}\\DefaultIcon`);
  check('.konai is registered as konai-draw\'s kind of file', association.ext === 'konai' && !!CLASS && ext === CLASS, `.konai → ${ext} (wanted ${CLASS}; before the installation: ${before.ext})`);
  check('the kind has its name (what the Explorer shows as the type)', described === association.description, `${described} (wanted ${association.description})`);
  check('opening one starts the installed konai-draw with the file as its one argument', (command ?? '').toLowerCase() === `${exe} "%1"`.toLowerCase() || (command ?? '').toLowerCase() === `"${exe}" "%1"`.toLowerCase(), String(command));
  check('the files show konai-draw\'s icon', (icon ?? '').toLowerCase().startsWith(exe.toLowerCase()) || /\.ico$/i.test(icon ?? ''), String(icon));

  // ---- a .konai file opened as a double click opens it (through the registration) ----
  const drawingOf = (name, word) => {
    writeFileSync(join(work, name), JSON.stringify({ type: 'konai-draw', version: 2, elements: [{ id: `box-${word}`, type: 'rectangle', x: 240, y: 300, width: 160, height: 80, angle: 0, seed: 7, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100, labels: { center: word } }], appState: { viewBackgroundColor: '#ffffff' } }));
    return realpathSync.native(join(work, name));
  };
  const A = drawingOf('a 図.konai', 'A'), B = drawingOf('b.konai', 'B');
  // The app's own data folder is given by the environment, which the program started through the registration
  // inherits; should it not, the app runs over this machine's own folder (a CI machine's): looked at too, and said.
  const own = join(process.env.APPDATA ?? top, 'konai-draw');
  // (The file the drawing the app keeps by itself is of: scripts/noted.cjs reads the app's works.)
  const notedIn = (folder) => { try { return kept.noted(folder)?.file ?? null; } catch { return null; } };
  const noted = () => notedIn(data) ?? notedIn(own);
  const same = (a, b) => typeof a === 'string' && a.toLowerCase() === b.toLowerCase();
  const open = (file) => spawnSync('cmd.exe', ['/d', '/c', 'start', '""', `"${file}"`], { cwd: work, env: { ...process.env, KONAI_APP_DATA: data }, windowsVerbatimArguments: true, timeout: 60000, windowsHide: true });
  const first = open(A);
  check('a .konai file opened through the registration starts konai-draw with that drawing', first.status === 0 && await until(() => same(noted(), A), 90000), `${noted()} (wanted ${A}); start: ${first.status} ${String(first.stderr ?? '').trim().slice(-200)}`);
  const folder = notedIn(data) !== null ? data : own;
  console.log(`     (the app's data folder: ${folder === data ? 'the one given (KONAI_APP_DATA)' : `this machine's own (${own})`})`);
  const second = open(B);
  check('a second one, opened while konai-draw runs, is opened by the konai-draw that runs', second.status === 0 && await until(() => same(noted(), B), 60000), `${noted()} (wanted ${B}); start: ${second.status}`);
  await sleep(3000);
  const doors = existsSync(folder) ? readdirSync(folder).filter((name) => /^door\.[0-9a-f]{12}$/.test(name)).length : -1;
  check('one konai-draw runs over the data folder (one door)', doors === 1, `doors: ${doors}`);
} catch (err) {
  check('the check itself ran', false, err.stack ?? String(err));
} finally {
  // ---- stopped and uninstalled: the registration goes with it ----
  spawnSync('taskkill.exe', ['/IM', 'konai-draw.exe', '/F', '/T'], { windowsHide: true });
  await sleep(2000);
  const uninstaller = existsSync(dir) ? readdirSync(dir).find((name) => /^Uninstall .*\.exe$/i.test(name)) : undefined;
  if (uninstaller) {
    app = spawn(join(dir, uninstaller), ['/S'], { stdio: 'ignore', windowsHide: true });
    app.on('error', () => undefined);
    // (The uninstaller goes on as a copy of itself, and is gone before it is done: waited for by what it takes away.)
    const gone = await until(() => !existsSync(exe) && classValue(CLASS) === null, 120000);
    check('uninstalled, konai-draw is gone and so is its registration of .konai', gone && classValue(`${CLASS}\\shell\\open\\command`) === null, JSON.stringify({ exe: existsSync(exe), cls: classValue(CLASS), ext: classValue('.konai') }));
  } else {
    check('the uninstaller is there', false, existsSync(dir) ? readdirSync(dir).join(' ') : `${dir} is not there`);
  }
  try { rmSync(top, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); } catch { /* left to the machine's own end */ }
}
process.exit(failures.length ? 1 : 0);
