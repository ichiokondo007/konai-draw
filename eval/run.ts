// Layer 2 of the evaluation set: lets a model draw every case over MCP, one headless Claude Code session each,
// and keeps what it did. Nothing is counted here (see score.ts).
//   node eval/run.ts --name 2026-12-19-light [--model sonnet] [--runs 1] [--repeat wiring=3,wiring-bus=3] [--cases web3tier,er] [--budget 0.6] [--timeout 300] [--total 12]
//   (--repeat: these cases are drawn that many times instead of --runs: the ones whose result varies most from run to run)
//   (--server /path/to/out/mcp.cjs: the sessions talk to that build's server — the main branch's, to compare with)
//   node eval/run.ts --name golden --golden        (no model: the model answers, for their pictures)
// Each session gets an empty working folder and settings folder of its own, only the konai-draw MCP server and
// only its own tools. Build first (npm run build): the server run is out/mcp.cjs.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { writeEvalTemplates } from './lib/templates.ts';
import { appExport, keepFiles, placeFiles } from './lib/exports.ts';
import { personEdits, tellSelected } from './lib/live.ts';
import { EVAL_DIR, loadCases, makeStart, replay, workspace } from './lib/cases.ts';
import type { Case } from './lib/metrics.ts';
import { RUNS_DIR } from './lib/runs.ts';
import type { RunMeta } from './lib/runs.ts';
import { stepsOf, withoutPictures } from './lib/transcript.ts';

const ROOT = join(EVAL_DIR, '..');
const TOOLS = ['describe', 'apply_ops', 'undo', 'render', 'export', 'list_icons', 'list_templates', 'guide'].map((t) => `mcp__konai-draw__${t}`);
/** The tools of Claude Code itself a case may also be given: reading and writing files of its working folder. */
const FILE_TOOLS = ['Read', 'Edit', 'Write'];

const argv = process.argv.slice(2);
const flag = (name: string): boolean => argv.includes(`--${name}`);
const option = (name: string, fallback: string): string => { const i = argv.indexOf(`--${name}`); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : fallback; };
const name = option('name', '');
if (!/^[A-Za-z0-9._-]+$/.test(name)) throw new Error('give the run a name: --name 2026-12-19-light (letters, digits, . _ -)');
const golden = flag('golden');
const model = option('model', 'sonnet'), runs = Number(option('runs', '1')), budget = Number(option('budget', '0.6')), timeout = Number(option('timeout', '300')), total = Number(option('total', '12'));
const only = option('cases', '').split(',').filter(Boolean);
/** Cases drawn another number of times than `runs` (name=times, …). */
const repeats = new Map(option('repeat', '').split(',').filter(Boolean).map((pair): [string, number] => { const [id, times] = pair.split('='); return [id, Number(times)]; }));
for (const [id, times] of repeats) if (!Number.isInteger(times) || times < 1) throw new Error(`--repeat ${id}=…: give a whole number of times`);
// --server: another build's MCP server (the main branch's, to compare with: its out/mcp.cjs); else this one's.
const server = option('server', join(ROOT, 'out', 'mcp.cjs'));
if (!existsSync(server)) throw new Error(`${server} is not there: npm run build first`);

/** The request as the model gets it: one line naming the file, then the case's own words. */
const promptOf = (kase: Case): string => `${kase.edit ? `konai-draw で \`${kase.id}.konai\` の図を直してください。` : `konai-draw で \`${kase.id}.konai\` に描いてください。`}\n\n${kase.prompt}`;

const git = (...args: string[]): string => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
const runDir = join(RUNS_DIR, name);
mkdirSync(runDir, { recursive: true });
const meta: RunMeta = {
  name, date: new Date().toISOString(), kind: golden ? 'golden' : 'llm', model: golden ? null : model, cli: golden ? null : spawnSync('claude', ['--version'], { encoding: 'utf8' }).stdout.trim() || null,
  commit: argv.includes('--server') ? `server: ${server}` : `${git('rev-parse', '--short', 'HEAD')}${git('status', '--porcelain', '--', 'src') ? '+changes' : ''}`,
  server: createHash('sha256').update(readFileSync(server)).digest('hex').slice(0, 12),
  runs: golden ? 1 : runs, budgetUsd: golden ? null : budget, timeoutSeconds: golden ? null : timeout,
};
writeFileSync(join(runDir, 'run.json'), `${JSON.stringify(meta, null, 1)}\n`);

/** One headless session in `work`; its record goes to `record` line by line, pictures left out. */
/**
 * `second`: a second request in the same conversation — the first is answered, `between` runs (a person changes
 * the drawing), then the second is asked. One process and one MCP server for both, as in a person's session.
 */
function session(prompt: string, work: string, userData: string, record: string, errors: string, files = false, second: { prompt: string; between: () => Promise<void> } | null = null): Promise<{ lines: string[]; timedOut: boolean }> {
  const config = JSON.stringify({ mcpServers: { 'konai-draw': { command: process.execPath, args: [server], env: { KONAI_USER_DATA: userData } } } });
  const said = (text: string): string => `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } })}\n`;
  const args = [...(second ? ['-p', '--input-format', 'stream-json'] : ['-p', prompt]), '--model', model, '--mcp-config', config, '--strict-mcp-config', '--tools', files ? FILE_TOOLS.join(',') : '', '--allowedTools', [...TOOLS, ...(files ? FILE_TOOLS : [])].join(','),
    '--setting-sources', 'project', '--disable-slash-commands', '--output-format', 'stream-json', '--verbose', '--max-budget-usd', String(budget), '--no-session-persistence'];
  return new Promise((resolve) => {
    const child = spawn('claude', args, { cwd: work, stdio: ['pipe', 'pipe', 'pipe'] });
    if (second) child.stdin.write(said(prompt));
    else child.stdin.end();
    let answered = 0;
    const out = createWriteStream(record), err = createWriteStream(errors);
    const lines: string[] = [];
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeout * 1000);
    createInterface({ input: child.stdout }).on('line', (line) => {
      const kept = withoutPictures(line);
      lines.push(kept);
      out.write(`${kept}\n`);
      // The first request is answered: the person makes their change, then the second is asked; after its answer the conversation ends.
      if (second && line.includes('"type":"result"') && (() => { try { return (JSON.parse(line) as { type?: string }).type === 'result'; } catch { return false; } })()) {
        answered += 1;
        if (answered === 1) void second.between().then(() => { child.stdin.write(said(second.prompt)); }, (e: unknown) => { err.write(`the person's change failed: ${e instanceof Error ? e.message : String(e)}\n`); child.stdin.end(); });
        else child.stdin.end();
      }
    });
    child.stderr.pipe(err);
    child.on('error', (e) => { err.write(`could not start claude: ${e.message}\n`); });
    child.on('close', () => { clearTimeout(timer); out.end(); resolve({ lines, timedOut }); });
  });
}

/** The drawing a session left: the file it was asked for, else the newest .konai in the folder. */
function drawingIn(work: string, id: string): string | null {
  const asked = join(work, `${id}.konai`);
  if (existsSync(asked)) return asked;
  const others = readdirSync(work, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.konai')).map((f) => join(work, f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  return others[0] ?? null;
}

let spent = 0;
for (const kase of loadCases()) {
  if (only.length && !only.includes(kase.id)) continue;
  for (let n = 1; n <= (golden ? 1 : repeats.get(kase.id) ?? meta.runs); n++) {
    const dir = join(runDir, kase.id, String(n));
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'prompt.txt'), `${promptOf(kase)}\n`);
    if (golden) {
      const r = await replay(kase);
      if (r.startText !== null) writeFileSync(join(dir, 'start.konai'), r.startText);
      writeFileSync(join(dir, 'drawing.konai'), r.text);
      console.log(`golden ${kase.id}`);
      continue;
    }
    if (spent >= total) {
      console.log(`skip   ${kase.id} #${n}: the run's ${total} USD are spent`);
      continue;
    }
    const ws = workspace(kase.library ?? false);
    try {
      if (kase.templates) writeEvalTemplates(ws.work);
      placeFiles(kase, ws.work);
      if (await makeStart(kase, ws.work, ws.userData)) copyFileSync(join(ws.work, `${kase.id}.konai`), join(dir, 'start.konai'));
      // A picture exported before: the start drawing as the app's PNG で書き出し writes it (marked, carrying its drawing).
      if (kase.startExport && existsSync(join(ws.work, `${kase.id}.konai`))) {
        const other = loadCases().find((c) => c.id === kase.startExportOf);
        if (kase.startExportOf && !other) throw new Error(`${kase.id}: no case ${kase.startExportOf}`);
        const older = other ? join(ws.dir, 'older.konai') : null;
        if (older && other) writeFileSync(older, (await replay(other)).text);
        const why = await appExport(ROOT, older ?? join(ws.work, `${kase.id}.konai`), join(ws.work, ...kase.startExport.split('/')));
        if (why) throw new Error(`${kase.id}: the picture to start from could not be made: ${why}`);
        mkdirSync(join(dir, 'start-files'), { recursive: true });
        copyFileSync(join(ws.work, ...kase.startExport.split('/')), join(dir, 'start-files', kase.startExport.split('/').join('_')));
      }
      // Live sync: the app's line says the drawing is open and what is selected in it (renewed while the session runs).
      const telling = kase.selected ? setInterval(() => tellSelected(ws.userData, ws.work, `${kase.id}.konai`, kase.selected ?? []), 15000) : null;
      if (kase.selected) tellSelected(ws.userData, ws.work, `${kase.id}.konai`, kase.selected);
      const second = kase.second ? { prompt: kase.second.prompt, between: async () => {
        // The person's part, between the two requests (eval/lib/live.ts); what they did is kept for the scorer.
        const did = await personEdits(ws.work, `${kase.id}.konai`, kase.second?.person ?? []);
        writeFileSync(join(dir, 'person.json'), `${JSON.stringify(did, null, 1)}\n`);
        copyFileSync(join(ws.work, `${kase.id}.konai`), join(dir, 'after-person.konai'));
      } } : null;
      if (second) writeFileSync(join(dir, 'prompt.txt'), `${promptOf(kase)}\n\n--- after the person's changes ---\n\n${second.prompt}\n`);
      const { lines, timedOut } = await session(promptOf(kase), ws.work, ws.userData, join(dir, 'transcript.jsonl'), join(dir, 'stderr.txt'), kase.tools === 'files', second);
      if (telling) clearInterval(telling);
      keepFiles(ws.work, dir);
      const made = drawingIn(ws.work, kase.id);
      if (made) copyFileSync(made, join(dir, 'drawing.konai'));
      const steps = stepsOf(lines);
      spent += steps.costUsd ?? 0;
      console.log(`${timedOut ? 'TIMEOUT' : steps.finished ? 'done  ' : 'CUT   '} ${kase.id} #${n}: ${steps.applyOps} apply_ops (${steps.refused} refused), ${steps.render} render, ${steps.seconds ?? '?'} s, ${steps.costUsd?.toFixed(3) ?? '?'} USD${made ? '' : ' — no drawing'}  [${spent.toFixed(2)} USD so far]`);
    } finally {
      ws.done();
    }
  }
}
