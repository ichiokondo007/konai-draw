// Temporary: how often early ends of konai-draw crash. node exit-loop.mjs <times> <name=root>...
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const [times, ...roots] = process.argv.slice(2);
const electron = createRequire(join(process.cwd(), 'x.js'))('electron');
const run = (args, env) => new Promise((done) => {
  const c = spawn(electron, args, { env: { ...process.env, ...env }, stdio: 'ignore', windowsHide: true });
  const t = setTimeout(() => { c.kill('SIGKILL'); }, 60000);
  c.on('exit', (s, sig) => { clearTimeout(t); done(sig ?? s); });
});
const many = async (n, one) => { const said = {}; let i = 0; await Promise.all(Array.from({ length: 8 }, async () => { while (i++ < n) { const s = await one(); said[s] = (said[s] ?? 0) + 1; } })); return said; };
const variants = roots.map((r) => { const [name, root] = r.split('='); const data = mkdtempSync(join(tmpdir(), 'loop-')); mkdirSync(join(data, 'p')); const file = join(data, 'a.konai'); writeFileSync(file, JSON.stringify({ type: 'konai-draw', version: 2, elements: [], appState: { viewBackgroundColor: '#ffffff' } })); return { name, root: resolve(root), p: join(data, 'p'), file }; });
const total = {};
const add = (k, said) => { total[k] ??= {}; for (const [s, n] of Object.entries(said)) total[k][s] = (total[k][s] ?? 0) + n; };
const ROUND = 50;
for (let done = 0; done < Number(times); done += ROUND) for (const v of variants) add(`${v.name} about-without-file (expected 1)`, await many(ROUND, () => run([v.root, '--ozone-platform=headless', '--konai-render', '--konai-about'], { KONAI_APP_DATA: v.p })));
for (const v of variants) {
  const env = { KONAI_APP_DATA: v.p };
  const app = spawn(electron, [v.root, '--ozone-platform=headless', v.file], { env: { ...process.env, ...env }, stdio: 'ignore' });
  for (let i = 0; i < 300 && !readdirSync(v.p).some((n) => /^door\./.test(n)); i++) await new Promise((r) => setTimeout(r, 100));
  await new Promise((r) => setTimeout(r, 3000));
  add(`${v.name} hand-over (expected 0)`, await many(Number(times) / 2, () => run([v.root, '--ozone-platform=headless', v.file], env)));
  console.log(`${v.name}: the app that took them still runs: ${app.exitCode === null}`);
  app.kill('SIGKILL');
}
for (const [k, said] of Object.entries(total)) console.log(`RESULT ${k}: ${JSON.stringify(said)}`);
process.exit(0);
