// Checks the packaged app in dist/ (Linux: linux-unpacked, Windows: win-unpacked): what went into it, and that
// it starts with its fonts and answers as an MCP server. The app runs with a throwaway data folder
// (KONAI_APP_DATA), so it never touches the owner's own; on Linux it runs headless and never appears on the desktop.
// With --appimage (Linux) the file people download is checked in place of linux-unpacked: dist/*.AppImage is
// unpacked into a scratch folder, its contents are checked and started, and the MCP server is the AppImage itself.
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import kept from './noted.cjs';
import { SHELLS, pasted } from './pasted.mjs';
import { addLine } from '../src/core/aiConnect.ts';
import { tryServer } from '../src/main/aiTry.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const WINDOWS = process.platform === 'win32';
const APPIMAGE_MODE = process.argv.includes('--appimage');
/** A scratch folder taken away; on Windows a program that just ended may hold it for a moment — tried again, and no failure of the check. */
const cleared = (dir) => { try { rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 }); } catch { /* left to the system's cleaning */ } };

/** With --appimage: the one AppImage in dist/ and the scratch folder it is unpacked into (taken away when this ends). */
let appImage = null, appImageDir = null;
if (APPIMAGE_MODE) {
  if (process.platform !== 'linux') {
    console.log('FAIL --appimage は Linux でだけ使えます');
    process.exit(1);
  }
  const dist = join(ROOT, 'dist');
  const found = existsSync(dist) ? readdirSync(dist).filter((f) => f.endsWith('.AppImage')) : [];
  if (found.length !== 1) {
    console.log(`FAIL dist に AppImage が 1 つだけある必要があります（${found.length} 個：${found.join(', ')}）。dist を消してから npm run dist を実行してください`);
    process.exit(1);
  }
  appImage = join(dist, found[0]);
  chmodSync(appImage, 0o755);
  appImageDir = mkdtempSync(join(tmpdir(), 'konai-appimage-'));
  process.on('exit', () => cleared(appImageDir));
  // The AppImage unpacks itself (no FUSE needed) into ./squashfs-root.
  const unpacked = spawnSync(appImage, ['--appimage-extract'], { cwd: appImageDir, stdio: ['ignore', 'ignore', 'pipe'] });
  if (unpacked.status !== 0) {
    console.log(`FAIL ${found[0]} を展開できませんでした（${unpacked.status ?? unpacked.error?.message}）\n${String(unpacked.stderr ?? '').slice(-500)}`);
    process.exit(1);
  }
  console.log(`checking ${found[0]}`);
}
const UNPACKED = APPIMAGE_MODE ? join(appImageDir, 'squashfs-root') : join(ROOT, 'dist', WINDOWS ? 'win-unpacked' : 'linux-unpacked');
const ASAR = join(UNPACKED, 'resources', 'app.asar');
const BINARY = join(UNPACKED, WINDOWS ? 'konai-draw.exe' : 'konai-draw');
const TIMEOUT = 30000;
const FONTS = [['klee-one', 'Klee One'], ['yusei-magic', 'Yusei Magic'], ['yomogi', 'Yomogi'], ['zen-kurenaido', 'Zen Kurenaido']];
/** Excalifont and Xiaolai (konai-font) are bundled from src/assets, not packages: [folder, css, woff2 files]. */
const BUNDLED_FONTS = [['/src/assets/fonts/excalifont', 'excalifont.css', 7], ['/src/assets/fonts/xiaolai', 'xiaolai.css', 205]];

const failures = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures.push(name);
};

if (!existsSync(ASAR) || !existsSync(BINARY)) {
  console.log(`FAIL ${UNPACKED} がありません。先に npm run dist を実行してください`);
  process.exit(1);
}

// ---- what is in the package ----
// The package is compared with the working tree below, and out/ is part of it: build out/ from the
// current sources first, so a package made before a source change cannot match a stale out/.
const { listPackage, extractFile, statFile } = await import('@electron/asar');
// Which build the package says it is (out/build-info.json, written by scripts/build.mjs). The time of a build is
// written into out/, so the build below is given the package's own time: the same sources then give the same bytes.
let packaged = null;
try {
  packaged = JSON.parse(extractFile(ASAR, join('out', 'build-info.json')).toString('utf8'));
} catch { /* checked below */ }
const built = spawnSync(process.execPath, [join(ROOT, 'scripts', 'build.mjs')], { cwd: ROOT, stdio: 'inherit', env: { ...process.env, KONAI_BUILT_AT: typeof packaged?.builtAt === 'string' ? packaged.builtAt : '' } });
if (built.status !== 0) {
  console.log('FAIL npm run build が失敗しました');
  process.exit(1);
}
const entries = listPackage(ASAR).map((p) => p.replaceAll('\\', '/'));
/** A listed path as the archive is asked for it: without the first slash, with the system's separators. */
const inArchive = (p) => p.slice(1).split('/').join(sep);

// A package built from older sources would pass every other check, so compare the app's own
// files (out/ and the page's files in src/) with the working tree first. (package.json is rewritten by the builder.)
const own = entries.filter((p) => !p.startsWith('/node_modules') && p !== '/package.json' && !statFile(ASAR, inArchive(p)).files);
const stale = own.filter((p) => {
  const local = join(ROOT, p.slice(1));
  return !existsSync(local) || !readFileSync(local).equals(extractFile(ASAR, inArchive(p)));
});
if (stale.length) {
  console.log(`FAIL dist が古いです。npm run dist を実行してください（違うファイル：${stale.slice(0, 5).join(', ')}）`);
  process.exit(1);
}
check('package is built from the current sources', own.length > 0, `${own.length} files compared`);
// The version is package.json's; the commit is there when git (or the CI) knows one; the time is always there.
const PKG_VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const mark = packaged?.commit ? `${packaged.commit}${packaged.dirty ? '-dirty' : ''}` : '';
// (On GitHub Actions and in a repository the commit must be there: a build that lost it would else pass.)
const commitNeeded = !!process.env.GITHUB_SHA || existsSync(join(ROOT, '.git'));
check('package says which build it is', packaged?.version === PKG_VERSION && (commitNeeded ? /^[0-9a-f]{7}$/ : /^([0-9a-f]{7})?$/).test(packaged?.commit ?? 'none') && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(packaged?.builtAt ?? ''), JSON.stringify(packaged));
const has = (p) => entries.includes(p);
const required = [
  '/out/main.cjs', '/out/preload.cjs', '/out/app.js', '/out/mcp.cjs', '/out/mermaid.cjs',
  '/src/index.html', '/src/style.css', '/src/assets/kd-draw.png',
  '/src/assets/favicon.ico', '/src/assets/apple-touch-icon.png',
  '/LICENSE', '/THIRD_PARTY_LICENSES.md', '/node_modules/roughjs/bundled/rough.esm.js',
];
const missing = required.filter((p) => !has(p));
check('package contains the app', missing.length === 0, missing.join(', '));
const fontGaps = FONTS.flatMap(([name]) => {
  const base = `/node_modules/@fontsource/${name}`;
  const gaps = [`${base}/400.css`, `${base}/LICENSE`].filter((p) => !has(p));
  if (!entries.some((p) => p.startsWith(`${base}/files/`) && p.endsWith('.woff2'))) gaps.push(`${base}/files/*.woff2`);
  return gaps;
});
for (const [dir, css, count] of BUNDLED_FONTS) {
  if (!has(`${dir}/${css}`)) fontGaps.push(`${dir}/${css}`);
  if (!has(`${dir}/OFL.txt`)) fontGaps.push(`${dir}/OFL.txt`);
  if (entries.filter((p) => p.startsWith(`${dir}/`) && p.endsWith('.woff2')).length !== count) fontGaps.push(`${dir}/*.woff2 (${count})`);
}
check('package contains the fonts and their licenses', fontGaps.length === 0, fontGaps.join(', '));
// Libraries bundled into out/ (the MCP SDK, zod, Dagre, Mermaid) ship their licence texts beside the app's assets.
const licenceGaps = ['modelcontextprotocol-typescript-sdk.txt', 'zod.txt', 'dagre.txt', 'mermaid.txt'].map((f) => `/src/assets/licenses/${f}`).filter((p) => !has(p));
check('package contains the licences of the bundled libraries', licenceGaps.length === 0, licenceGaps.join(', '));
// The TypeScript sources are bundled into out/, so none of the app's own .ts files belongs in the package
// (dependencies may ship their own .d.ts files; those are theirs).
const extra = entries.filter((p) => ['/tests/', '/scripts/', '/docs/', '/eval/', '/.superpowers/'].some((d) => p === d.slice(0, -1) || p.startsWith(d))
  || (p.endsWith('.ts') && !p.startsWith('/node_modules/')));
check('package leaves out TypeScript sources, tests, scripts and docs', extra.length === 0, extra.slice(0, 5).join(', '));

// ---- the AppImage's launcher: the sandbox stays on where the system allows it ----
// A launcher made from the AppImage (Gear Lever, AppImageLauncher) copies the arguments of Exec= in the .desktop
// file inside it. electron-builder's old default put --no-sandbox there, so the app started from the menu ran
// without Chromium's sandbox everywhere. Whether --no-sandbox is needed is decided by AppRun when the app starts
// (it asks `unshare -Ur true`: Ubuntu 24.04 and later refuse it, and the app cannot start there with the sandbox).
if (APPIMAGE_MODE) {
  const desktops = readdirSync(UNPACKED).filter((f) => f.endsWith('.desktop'));
  const execLine = desktops.length === 1 ? readFileSync(join(UNPACKED, desktops[0]), 'utf8').split('\n').find((l) => l.startsWith('Exec=')) : undefined;
  /** Exec= as a launcher runs it: the program, then its arguments without the field codes (%U). */
  const [program, ...launcherArgs] = (execLine ?? '').slice('Exec='.length).trim().split(/\s+/).filter((a) => !/^%[a-zA-Z]$/.test(a));
  check('.desktop Exec starts AppRun without --no-sandbox', program === 'AppRun' && !launcherArgs.includes('--no-sandbox'), execLine ?? `${desktops.length} .desktop files`);
  // AppRun is run with a stand-in for the app (it prints its arguments) and a stand-in for `unshare` (it answers
  // what the test says), so both kinds of system are tried on any machine and no app is started.
  const stand = mkdtempSync(join(tmpdir(), 'konai-apprun-'));
  writeFileSync(join(stand, 'konai-draw'), '#!/bin/sh\nfor a in "$@"; do echo "$a"; done\n', { mode: 0o755 });
  writeFileSync(join(stand, 'unshare'), '#!/bin/sh\nexit "$KONAI_FAKE_UNSHARE"\n', { mode: 0o755 });
  const started = (unshareStatus) => {
    const run = spawnSync(join(UNPACKED, 'AppRun'), launcherArgs, { env: { ...process.env, APPDIR: stand, APPIMAGE: '', KONAI_FAKE_UNSHARE: String(unshareStatus) }, encoding: 'utf8' });
    return run.status === 0 ? run.stdout.split('\n').filter(Boolean) : null;
  };
  const allowed = started(0), refused = started(1);
  check('from the launcher the sandbox is on where user namespaces work', !!allowed && !allowed.includes('--no-sandbox'), JSON.stringify(allowed));
  check('AppRun adds --no-sandbox where user namespaces are refused (Ubuntu 24.04 and later)', !!refused && refused.includes('--no-sandbox'), JSON.stringify(refused));
  cleared(stand);

  // ---- .konai files are konai-draw's: what a launcher made from the AppImage, and the desktop, are told ----
  // (package.json build.fileAssociations. The AppImage registers nothing by itself: a launcher made from it —
  // Gear Lever, AppImageLauncher — copies this .desktop file; docs/getting-started.md says how to do it by hand.)
  const association = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).build.fileAssociations ?? [])[0] ?? {};
  const desktopText = desktops.length === 1 ? readFileSync(join(UNPACKED, desktops[0]), 'utf8') : '';
  const mimeLine = desktopText.split('\n').find((l) => l.startsWith('MimeType=')) ?? '';
  check('.desktop says that konai-draw opens .konai drawings (MimeType)', association.ext === 'konai' && !!association.mimeType && mimeLine.slice('MimeType='.length).split(';').includes(association.mimeType), mimeLine || 'no MimeType line');
  // %U: the desktop hands a file on as a path or as a file: URL — the app reads both (main/startFile.ts).
  check('.desktop Exec hands the file on (%U, last)', /\s%U$/.test((execLine ?? '').trim()), execLine ?? '');
  const mimeFile = join(UNPACKED, 'usr', 'share', 'mime', 'packages', 'konai-draw.xml');
  const mimeXml = existsSync(mimeFile) ? readFileSync(mimeFile, 'utf8') : '';
  check('the AppImage carries the definition of the file type (*.konai)', mimeXml.includes(`<mime-type type="${association.mimeType}">`) && mimeXml.includes('<glob pattern="*.konai"/>'), mimeXml ? mimeXml.replace(/\s+/g, ' ').slice(0, 300) : `${mimeFile} is not there`);
}

// ---- the packaged app, started headless ----
// The app is given its data folder (KONAI_APP_DATA: `given`). Where it would go by itself is a throwaway place
// too — the settings folder and the home it is told of are inside `config` (XDG_CONFIG_HOME, HOME) — so that this
// check never looks at, let alone touches, the folder of the person who runs it: should the app not heed the
// folder it is given, what it writes lands in `byItself`, and that is what is looked for.
// Windows takes the place from the system, not from the environment: the machine's byItself folder is looked at only
// on a CI machine (thrown away afterwards), and nowhere else.
const config = mkdtempSync(join(tmpdir(), 'konai-package-'));
const given = join(config, 'given');
const SAFE = WINDOWS ? {} : { XDG_CONFIG_HOME: config, HOME: join(config, 'home') };
if (!WINDOWS) mkdirSync(join(config, 'home'));
const byItself = WINDOWS ? (process.env.GITHUB_ACTIONS === 'true' && process.env.APPDATA ? join(process.env.APPDATA, 'konai-draw') : null) : join(config, 'konai-draw');
/** What the app keeps where it would go by itself: names and times (a CI machine's folder may have been there before). */
function ownSnapshot() {
  if (!byItself || !existsSync(byItself)) return '';
  // (The app's own files: its drawings and settings — not what the browser inside it keeps.)
  const out = [];
  for (const name of ['autosave.konai', 'autosave-file.json', 'prefs.json', 'imported.json']) if (existsSync(join(byItself, name))) out.push(`${name}:${statSync(join(byItself, name)).mtimeMs}`);
  for (const folder of ['autosave-images', 'works']) {
    if (existsSync(join(byItself, folder))) for (const name of readdirSync(join(byItself, folder), { recursive: true })) out.push(`${folder}/${name}:${statSync(join(byItself, folder, String(name))).mtimeMs}`);
  }
  return out.join('\n');
}
const before = ownSnapshot();
// ---- the program can be run as plain Node.js (Electron's RunAsNode fuse) ----
// The app runs its own program as plain Node.js (ELECTRON_RUN_AS_NODE): to read the autosaved drawing's file at
// the start (main/reopen.ts), and as the MCP server of the AI chat and of --mcp on Windows. With the fuse off the
// variable is not heeded and a whole app would start each time, so the fuse is read from the program first (the
// fuse wire: a fixed text, the wire's version and length, then one byte for each fuse — '1' is on; RunAsNode is
// the first), and the program is run that way only where it says yes: no app can come up from this check.
{
  const SENTINEL = Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX');
  const program = readFileSync(BINARY), at = program.indexOf(SENTINEL);
  const wire = at < 0 ? null : program.subarray(at + SENTINEL.length + 2, at + SENTINEL.length + 2 + program[at + SENTINEL.length + 1]);
  const fuseOn = !!wire && program[at + SENTINEL.length] === 1 && wire[0] === 0x31;
  check('the RunAsNode fuse is on', fuseOn, wire ? `fuse wire v${program[at + SENTINEL.length]}: ${wire.toString('latin1')}` : 'no fuse wire in the program');
  // As the app runs it (main/reopen.ts): the lines to run and what they are given, after "-e".
  const ran = fuseOn ? spawnSync(BINARY, ['-e', "process.stdout.write('node ' + process.argv.slice(-2).join(' '))", '--', 'a b', '図'], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', ...SAFE, KONAI_APP_DATA: given },
    encoding: 'utf8', timeout: 20000, killSignal: 'SIGKILL', windowsHide: true,
  }) : null;
  check('the program runs as plain Node.js (ELECTRON_RUN_AS_NODE)', ran?.status === 0 && ran.stdout === 'node a b 図', ran ? JSON.stringify({ status: ran.status, signal: ran.signal, out: String(ran.stdout).slice(0, 100), err: String(ran.stderr || ran.error?.message || '').slice(-200) }) : 'not run: the fuse is off');
}

const child = spawn(BINARY, ['--ozone-platform=headless', '--ozone-override-screen-size=1920,1200', '--remote-debugging-port=0'], {
  env: { ...process.env, ...SAFE, KONAI_APP_DATA: given },
  stdio: ['ignore', 'ignore', 'pipe'],
});
const timer = setTimeout(() => { console.log('FAIL 30 秒以内に確認が終わりませんでした'); child.kill('SIGKILL'); process.exit(1); }, TIMEOUT);

try {
  const port = await new Promise((resolve, reject) => {
    let err = '';
    child.stderr.on('data', (d) => {
      err += d;
      const m = err.match(/DevTools listening on ws:\/\/[^:]+:(\d+)\//);
      if (m) resolve(Number(m[1]));
    });
    child.on('exit', (code) => reject(new Error(`アプリが起動直後に終了しました（${code}）\n${err.slice(-500)}`)));
  });
  let page = null;
  while (!page) {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    page = list.find((t) => t.type === 'page');
    if (!page) await new Promise((r) => setTimeout(r, 200));
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let nextId = 1;
  const pending = new Map();
  const problems = [];
  let loaded = null;
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    } else if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
      problems.push(`${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description).join(' ')}`);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      problems.push(`exception: ${msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text}`);
    } else if (msg.method === 'Log.entryAdded' && ['error', 'warning'].includes(msg.params.entry.level)) {
      problems.push(`${msg.params.entry.level}: ${msg.params.entry.text}`);
    } else if (msg.method === 'Page.loadEventFired') {
      loaded?.();
    }
  };
  const send = (method, params = {}) => new Promise((resolve) => {
    const id = nextId++;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;

  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  // Reload with the listeners on, so problems while the page loads are seen too.
  await new Promise((resolve) => { loaded = resolve; send('Page.reload'); });
  await new Promise((r) => setTimeout(r, 1000));

  check('app starts', await evaluate('typeof window.__konaiDebug === "object"'));
  const fontState = await evaluate(`(async () => {
    const families = ${JSON.stringify([...FONTS.map(([, f]) => f), 'Excalifont', 'Xiaolai'])};
    await Promise.all(families.map((f) => document.fonts.load('20px "' + f + '"', f === 'Excalifont' ? 'Handwriting ABC' : '手書きのテスト')));
    return families.map((f) => [...document.fonts].some((face) => face.family.replace(/"/g, '') === f && face.status === 'loaded'));
  })()`);
  check('fonts load from the package', Array.isArray(fontState) && fontState.every(Boolean), JSON.stringify(fontState));
  const drawing = await evaluate(`(async () => {
    const { default: rough } = await import('../node_modules/roughjs/bundled/rough.esm.js');
    const inked = (c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0);
    const blank = document.createElement('canvas');
    blank.width = blank.height = 100;
    const drawn = document.createElement('canvas');
    drawn.width = drawn.height = 100;
    rough.canvas(drawn).rectangle(10, 10, 80, 80, { seed: 1 });
    return { blank: inked(blank), drawn: inked(drawn) };
  })()`);
  // The blank canvas proves the pixel test can say no.
  check('rough.js draws from the package', drawing?.drawn === true && drawing?.blank === false, JSON.stringify(drawing));
  // The … menu's last item shows the build the package says it is (the day by this machine's clock, as the app shows it).
  const at = new Date(packaged?.builtAt ?? NaN);
  const day = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
  const shown = await evaluate(`(() => { document.getElementById('more-button').click(); const b = document.querySelector('#more-menu [data-item=build] span'); const words = b ? b.textContent : null; window.dispatchEvent(new Event('resize')); return words; })()`);
  check('the … menu shows the version and build', shown === `バージョン ${PKG_VERSION} (${[mark, day].filter(Boolean).join(', ')})`, String(shown));
  // 設定 → AI とつなぐ: what an AI is told to start is this program.
  const place = await evaluate('window.konai.aiPlace()');
  check('AI とつなぐ gives the installed program as what an AI starts', place?.state === 'ready' && place.command === realpathSync.native(BINARY) && place.args.join() === '--mcp' && place.entry === null, JSON.stringify(place));
  await new Promise((r) => setTimeout(r, 300));
  check('no console errors', problems.length === 0, problems.join(' | '));
  ws.close();
} catch (err) {
  check('app starts', false, err.message);
} finally {
  clearTimeout(timer);
  child.kill();
  await new Promise((r) => child.exitCode !== null ? r() : child.once('exit', r));
}

/** A server ended as a client ends it: its input closed (it then ends by itself — on Windows the server is a child of the program started, and only this reaches it), stopped if it has not ended shortly after. */
const ended = (child) => new Promise((done) => {
  if (child.exitCode !== null) return done();
  const t = setTimeout(() => { child.kill(); done(); }, 5000);
  child.once('exit', () => { clearTimeout(t); done(); });
  child.stdin.end();
});
// ---- the lines of 設定 → AI とつなぐ, from a place with spaces, Japanese and a quote in it: pasted into the shells of this system, and what they register started ----
// (A stand-in notes what `claude mcp add` was given. Windows: the program itself lies there, as in the folder of a person so named. Linux: a link, as an AppImage's entry is — to the unpacked program: an AI hands no APPIMAGE_EXTRACT_AND_RUN on, and a CI machine has no FUSE.)
{
  const top = mkdtempSync(join(tmpdir(), 'konai-package-ai-')), home = join(top, "山田 太郎's 図 (1)");
  mkdirSync(home);
  let program;
  if (WINDOWS) {
    // (Not cpSync: Node.js 22's writes a name that is not ASCII wrongly on Windows.)
    await cp(UNPACKED, join(home, 'konai-draw'), { recursive: true });
    program = join(home, 'konai-draw', 'konai-draw.exe');
    if (!existsSync(program)) check('the program is copied to that place', false, readdirSync(top).join(' | '));
  } else {
    program = join(home, 'konai-draw-app');
    symlinkSync(realpathSync(BINARY), program);
  }
  const given = [];
  for (const [shell, kind] of SHELLS) {
    const got = pasted(addLine('claude-code', { command: program, args: ['--mcp'] }, kind), shell, join(top, 'paste'));
    if (got === null) continue;
    const at = Array.isArray(got) ? got.indexOf('--') : -1;
    given.push([shell, at < 0 ? null : got.slice(at + 1), got]);
  }
  check('the line pasted hands on the program and --mcp, whole, in every shell there is', given.length >= (WINDOWS ? 3 : 2) && given.every(([, words]) => words?.join('|') === `${program}|--mcp`), JSON.stringify(given));
  const words = given.at(-1)?.[1];
  const came = words ? await tryServer({ command: words[0], args: words.slice(1), cwd: top, env: { ...process.env, ...SAFE, KONAI_APP_DATA: join(top, 'data') }, platform: process.platform }) : null;
  check('what was registered so starts, and answers with its eight tools', came?.ok === true && came.tools === 8, JSON.stringify(came));
  cleared(top);
}

// ---- konai-draw --mcp: the MCP server from the package, drawing a file and rendering it (no window) ----
{
  const work = mkdtempSync(join(tmpdir(), 'konai-package-mcp-'));
  // With --appimage the server is the AppImage file itself, started as a downloaded one is (it unpacks itself
  // and runs: APPIMAGE_EXTRACT_AND_RUN, so no FUSE is needed).
  const mcp = spawn(appImage ?? BINARY, ['--ozone-platform=headless', '--mcp'], { cwd: work, env: { ...process.env, ...SAFE, KONAI_APP_DATA: given, ...(appImage ? { APPIMAGE_EXTRACT_AND_RUN: '1' } : {}) }, stdio: ['pipe', 'pipe', 'pipe'] });
  let buf = '', next = 1, answers = 0, tail = false;
  const waiting = new Map();
  /** Lines on the server's output that are no messages: a client reads that output line by line, so there must be none. */
  const stray = [];
  // An AppImage that unpacks itself (APPIMAGE_EXTRACT_AND_RUN) writes the names of its files to the same output
  // (its runtime does, not the app): 4096 bytes of them, then — in the middle of a name — the first answer, then
  // the rest. Only that is let through, and only for an AppImage: whole lines that are file names, the first
  // answer after the start of a name, and the one cut name after it. Anything else that is no message is kept
  // in `stray` and fails the check; Windows and every later line are read strictly.
  const fileName = (text) => /^[^{}"]*$/.test(text);
  mcp.stdout.on('data', (d) => {
    buf += d;
    for (let i; (i = buf.indexOf('\n')) >= 0;) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let text = line;
      const at = line.indexOf('{"');
      if (appImage && answers === 0 && at > 0 && line.startsWith('/') && fileName(line.slice(0, at))) {
        text = line.slice(at);
        tail = true;
      }
      let m;
      try { m = JSON.parse(text); } catch { m = null; }
      if (m && typeof m === 'object') {
        answers++;
        waiting.get(m.id)?.(m);
      } else if (appImage && fileName(line) && (line.includes('appimage_extracted_') || tail)) {
        tail = false;
      } else {
        stray.push(line.slice(0, 200));
      }
    }
  });
  const request = (method, params, ms = 40000) => new Promise((resolve) => {
    const id = next++;
    const t = setTimeout(() => resolve({ error: { message: `no answer to ${method}` } }), ms);
    waiting.set(id, (m) => { clearTimeout(t); resolve(m); });
    mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  try {
    const init = await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'check-package', version: '1' } });
    check('konai-draw --mcp names the same version and build', init.result?.serverInfo?.version === `${PKG_VERSION}${packaged?.commit ? `+${packaged.commit}${packaged.dirty ? '.dirty' : ''}` : ''}`, JSON.stringify(init.result?.serverInfo ?? init.error));
    mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    const list = await request('tools/list', {});
    check('konai-draw --mcp answers with its tools', (list.result?.tools ?? []).length === 8, JSON.stringify(list.error ?? (list.result?.tools ?? []).map((t) => t.name)));
    const made = await request('tools/call', { name: 'apply_ops', arguments: { file: 'p.konai', ops: [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0, labels: { center: 'MCP' }, style: { preset: 'card', color: 'green' } } }] } });
    const shot = await request('tools/call', { name: 'render', arguments: { file: 'p.konai' } });
    const img = shot.result?.content?.find((c) => c.type === 'image');
    // Auto layout (Dagre is bundled into out/mcp.cjs): three boxes made at 0, 0 come out in ranks.
    const laid = await request('tools/call', { name: 'apply_ops', arguments: { file: 'l.konai', ops: [
      ...['a', 'b', 'c'].map((ref) => ({ op: 'create', ref, element: { type: 'rectangle', x: 0, y: 0, labels: { center: ref } } })),
      { op: 'connect', from: 'a', to: 'b' }, { op: 'connect', from: 'b', to: 'c' }, { op: 'layout', ids: ['a', 'b', 'c'] },
    ] } });
    const laidData = laid.result?.isError ? null : JSON.parse(laid.result?.content?.[0]?.text ?? 'null');
    check('konai-draw --mcp lays out boxes with the layout operation', !!laidData && laidData.warnings.length === 0, JSON.stringify(laid).slice(0, 300));
    const diagram = await request('tools/call', { name: 'apply_ops', arguments: { file: 'g.konai', ops: [{ op: 'diagram', nodes: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }], edges: [{ from: 'a', to: 'b' }], groups: [{ key: 'g', members: ['b'] }] }] } });
    const diagramData = diagram.result?.isError ? null : JSON.parse(diagram.result?.content?.[0]?.text ?? 'null');
    check('konai-draw --mcp draws a diagram operation', !!diagramData && diagramData.warnings.length === 0 && !!diagramData.refs?.['a>b'], JSON.stringify(diagram).slice(0, 300));
    const flow = await request('tools/call', { name: 'apply_ops', arguments: { file: 'm.konai', ops: [{ op: 'mermaid', key: 'flow', text: 'flowchart LR\n  a[A] --> b[(B)]' }] } });
    const flowData = flow.result?.isError ? null : JSON.parse(flow.result?.content?.[0]?.text ?? 'null');
    check('konai-draw --mcp draws a Mermaid text with the mermaid operation (out/mermaid.cjs is read from the package)', !!flowData && flowData.warnings.length === 0 && !!flowData.refs?.flow, JSON.stringify(flow).slice(0, 300));
    const tagged = await request('tools/call', { name: 'render', arguments: { file: 'g.konai', showIds: true } });
    const taggedImg = tagged.result?.content?.find((c) => c.type === 'image');
    const tagTable = tagged.result?.content?.find((c) => c.type === 'text')?.text ?? '';
    check('konai-draw --mcp renders with id tags and their table', !!taggedImg && Buffer.from(taggedImg.data, 'base64').subarray(1, 4).toString() === 'PNG' && tagTable.includes('tag\tuse\ttype') && tagTable.includes('a>b\ta>b\tarrow'), JSON.stringify(tagged).slice(0, 300));
    check('konai-draw --mcp draws and renders a file', !made.result?.isError && !!img && Buffer.from(img.data, 'base64').subarray(1, 4).toString() === 'PNG', JSON.stringify(shot).slice(0, 300));
    check('konai-draw --mcp writes only messages to its output', stray.length === 0 && buf.trim() === '', JSON.stringify(stray.slice(0, 5)) + buf.slice(0, 200));
  } finally {
    await ended(mcp);
    cleared(work);
  }
}

// ---- konai-draw <drawing>, as another app (konai-note) starts it: the package's own program, its arguments as the system hands them on ----
// (docs/architecture.md §5.31; scripts/open-check.mjs checks what the app then does with its drawing, in the app
// run from the repository.) What is open is read from outside: the file the app notes with the drawing it keeps by itself (its work: src/main/works.ts).
{
  const work = mkdtempSync(join(tmpdir(), 'konai-package-open-'));
  const data = join(work, 'data'), program = appImage ?? BINARY;
  const env = { ...process.env, ...SAFE, KONAI_APP_DATA: data, ...(appImage ? { APPIMAGE_EXTRACT_AND_RUN: '1' } : {}) };
  const HEADLESS = ['--ozone-platform=headless', '--ozone-override-screen-size=1920,1200'];
  const drawingOf = (name, word) => {
    writeFileSync(join(work, name), JSON.stringify({ type: 'konai-draw', version: 2, elements: [{ id: `box-${word}`, type: 'rectangle', x: 240, y: 300, width: 160, height: 80, angle: 0, seed: 7, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100, labels: { center: word } }], appState: { viewBackgroundColor: '#ffffff' } }));
    return realpathSync.native(join(work, name));
  };
  const A = drawingOf('a 図.konai', 'A'), B = drawingOf('b.konai', 'B');
  const both = [A, B].sort().join(' | ');
  const run = (args) => new Promise((done) => {
    // Waited for by its end, not by its output being closed: on Windows a helper of the app that just ended may hold the output a while longer (the MCP server waits so too: mcp/render.ts).
    const child = spawn(program, args, { cwd: work, env, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += d; });
    const timer = setTimeout(() => child.kill('SIGKILL'), 90000);
    child.on('error', (error) => { clearTimeout(timer); done({ status: null, signal: null, stderr, error }); });
    child.on('exit', (status, signal) => { clearTimeout(timer); done({ status, signal, stderr }); });
  });
  const said = (res) => JSON.stringify({ status: res.status, signal: res.signal, err: String(res.stderr || res.error?.message || '').trim().slice(-300) });
  /** The file of the drawing open in the app, as it last noted it (null: none). */
  const noted = () => kept.noted(data)?.file ?? null;
  /** The files of the drawings the app keeps works of (one per window with a file), in order. */
  const open = () => kept.works(data).map((w) => w.meta?.file?.path).filter(Boolean).sort().join(' | ');
  const until = async (is, ms) => { for (const end = Date.now() + ms; Date.now() < end;) { if (is()) return true; await new Promise((r) => setTimeout(r, 200)); } return is(); };

  const about = await run(['--ozone-platform=headless', '--konai-render', '--konai-about', 'about.json']);
  let told = null;
  try { told = JSON.parse(readFileSync(join(work, 'about.json'), 'utf8')); } catch { /* checked below */ }
  check('konai-draw --konai-render --konai-about says its name, version and build, and that it opens drawings', about.status === 0 && told?.name === 'konai-draw' && told.version === PKG_VERSION && told.commit === (packaged?.commit ?? '') && told.opens === true, `${JSON.stringify(told)} ${said(about)}`);
  check('it makes no data folder (no window)', !existsSync(data));

  // (The name as another app may give it: with a space and Japanese in it, from the folder it lies in.)
  // (In a group of its own where there are such: an AppImage that unpacks itself runs the app as its child, and stopping the one would leave the other.)
  const app = spawn(program, [...HEADLESS, 'a 図.konai'], { cwd: work, env, stdio: 'ignore', detached: !WINDOWS });
  try {
    check('konai-draw <drawing> opens that drawing', await until(() => noted() === A, 60000), `${noted()} (wanted ${A})`);
    const png = await run(['--ozone-platform=headless', '--konai-render', B, 'b.png']);
    check('konai-draw --konai-render writes a picture while konai-draw is open', png.status === 0 && existsSync(join(work, 'b.png')) && readFileSync(join(work, 'b.png')).subarray(1, 4).toString() === 'PNG', said(png));
    const again = await run([...HEADLESS, A]);
    check('started again with the drawing that is open, it hands it over and is gone', again.status === 0 && app.exitCode === null && noted() === A, said(again));
    const other = await run([...HEADLESS, 'b.konai']);
    check('started with another drawing, it hands it over and is gone', other.status === 0 && app.exitCode === null, said(other));
    check('the konai-draw that runs opens it — in a window of its own: the first drawing stays open', await until(() => noted() === B && open() === both, 30000), `${noted()} (wanted ${B}); open: ${open()}`);
    // As a desktop may hand a double-clicked file on: a file: URL (the space and the Japanese written with %).
    const url = pathToFileURL(A).href;
    const byUrl = await run([...HEADLESS, url]);
    check('started with the drawing as a file: URL, it hands it over and is gone', byUrl.status === 0 && app.exitCode === null, `${url} ${said(byUrl)}`);
    // (Open already: its window comes to the front, and nothing is opened a second time.)
    check('the konai-draw that runs has the file the URL names open, once', open() === both, `${open()} (${url})`);
    // The icon pressed again: no second app (one would stay, and be stopped here after 90 s with no status).
    const none = await run(HEADLESS);
    const doors = readdirSync(data).filter((name) => /^door\.[0-9a-f]{12}$/.test(name)).length;
    check('started again with no drawing, it is gone by itself — no second app; the one that runs keeps its drawings', none.status === 0 && app.exitCode === null && open() === both && doors === 1, `${said(none)} open: ${open()} doors: ${doors}`);
  } finally {
    try { if (WINDOWS) app.kill(); else process.kill(-app.pid, 'SIGKILL'); } catch { app.kill('SIGKILL'); }
    await new Promise((r) => (app.exitCode !== null || app.signalCode !== null ? r() : app.once('exit', r)));
    cleared(work);
  }
}

check('user data goes to the given folder', existsSync(join(given, 'works')) || existsSync(join(given, 'prefs.json')) || existsSync(join(given, 'live.json')) || existsSync(join(given, 'Local State')), existsSync(given) ? readdirSync(given).join(' ') : 'no such folder');
if (byItself) check('nothing is written where the app would go by itself (not the folder it was given)', ownSnapshot() === before && (WINDOWS || before === ''), ownSnapshot().slice(0, 300));
else console.log("     (this machine's own konai-draw folder is not looked at: only on a CI machine)");
cleared(config);
process.exit(failures.length ? 1 : 0);
