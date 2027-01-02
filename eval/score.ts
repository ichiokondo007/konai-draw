// Counts a run of the evaluation set: every drawing in .superpowers/eval-runs/<name>/ (made by run.ts, or put
// there by hand as <case>/<n>/drawing.konai) against its case, the steps from its session record when there is
// one, and a picture of it. Writes metrics.json beside each drawing and the run's numbers to eval/results/<name>.json.
//   node eval/score.ts <name> [--no-render]
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from '../src/core/scene.ts';
import { EVAL_DIR, iconFilesOf, loadCases, readDrawing } from './lib/cases.ts';
import { mermaidReady } from './lib/mermaid.ts';
import { measureDrawing } from './lib/metrics.ts';
import { checkExports } from './lib/exports.ts';
import { checkPerson } from './lib/live.ts';
import type { PersonDid } from './lib/live.ts';
import { RESULTS_DIR, RUNS_DIR, mostPass, repeatsOf, summarize } from './lib/runs.ts';
import type { CaseResult, Results, RunMeta } from './lib/runs.ts';
import { stepsOf } from './lib/transcript.ts';

const ROOT = join(EVAL_DIR, '..');
const name = process.argv[2] ?? '';
const runDir = join(RUNS_DIR, name);
if (!name || !existsSync(runDir)) throw new Error(`no run ${name || '(give its name)'} in ${RUNS_DIR}`);
const noRender = process.argv.includes('--no-render');

/** konai-draw itself, without a window, draws the file to a PNG (as the MCP server's render does). */
function render(file: string, output: string): Promise<string | null> {
  const electron: unknown = createRequire(import.meta.url)('electron');
  if (typeof electron !== 'string') return Promise.resolve('electron is not installed');
  const profile = mkdtempSync(join(tmpdir(), 'konai-eval-render-'));
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  return new Promise((resolve) => {
    const child = spawn(electron, [ROOT, '--ozone-platform=headless', '--konai-render', file, output, '--konai-max=1600', `--konai-profile=${profile}`], { env, stdio: 'ignore' });
    const timer = setTimeout(() => child.kill('SIGKILL'), 30000);
    child.on('error', (e) => { clearTimeout(timer); resolve(e.message); });
    child.on('exit', (code) => { clearTimeout(timer); rmSync(profile, { recursive: true, force: true }); resolve(code === 0 && existsSync(output) ? null : `konai-draw stopped with status ${String(code)}`); });
  });
}

const metaFile = join(runDir, 'run.json');
const meta: RunMeta = existsSync(metaFile) ? JSON.parse(readFileSync(metaFile, 'utf8')) as RunMeta
  : { name, date: new Date().toISOString(), kind: 'manual', model: null, cli: null, commit: '', server: '', runs: 1, budgetUsd: null, timeoutSeconds: null };

/** The kinds a drawing file holds (see core/kinds.ts). */
function kindsOf(file: string): string[] {
  if (!existsSync(file)) return [];
  const r = parse(readFileSync(file, 'utf8'));
  return r.ok ? (r.appState.kinds ?? []).map((k) => k.kind) : [];
}

const cases: CaseResult[] = [];
for (const kase of loadCases()) {
  const repeats = repeatsOf(name, kase.id);
  if (!repeats.length) continue;
  const result: CaseResult = { id: kase.id, title: kase.title, kind: kase.kind, runs: [], pass: false };
  for (const n of repeats) {
    const dir = join(runDir, kase.id, String(n));
    const drawing = join(dir, 'drawing.konai'), record = join(dir, 'transcript.jsonl'), picture = join(dir, 'render.png');
    const elements = readDrawing(drawing);
    await mermaidReady(elements ?? []);
    const metrics = measureDrawing(elements, kase, kase.edit ? readDrawing(join(dir, 'start.konai')) : null, iconFilesOf(kase));
    const steps = existsSync(record) ? stepsOf(readFileSync(record, 'utf8').split('\n')) : null;
    let rendered = existsSync(picture);
    if (!noRender && elements?.length) {
      const why = await render(drawing, picture);
      rendered = why === null;
      if (why) console.log(`  ${kase.id} #${n}: no picture (${why})`);
    }
    // Whether the drawing was made with what fits the case: the kind is among the kinds the drawing holds; a template was laid.
    // A case that asks for a picture to hand on passes only with that picture as asked.
    const exported = checkExports(kase, dir);
    if (exported) {
      metrics.exports = exported;
      if (!exported.ok) metrics.pass = false;
    }
    // A case in which a person changed the drawing between two requests passes only when their work stands.
    const personFile = join(dir, 'person.json');
    if (kase.second && existsSync(personFile)) {
      const person = checkPerson(elements, JSON.parse(readFileSync(personFile, 'utf8')) as PersonDid);
      metrics.person = person;
      if (!person.ok) metrics.pass = false;
    } else if (kase.second && steps) {
      metrics.person = { ok: false, why: ['the second request was not reached'] };
      metrics.pass = false;
    }
    const used = kase.uses === undefined ? undefined : kase.uses === 'selected' ? (steps?.selectedSaid ?? 0) > 0 : kase.uses === 'userChanges' ? (steps?.userChangesSaid ?? 0) > 0 : kase.uses === 'export' ? (steps?.exports ?? 0) > 0 : kase.uses === 'guide' ? (steps?.guide ?? 0) > 0 : kase.uses === 'mermaid' || kase.uses === 'mermaid release' ? (steps?.opKinds[kase.uses] ?? 0) > 0 : kase.uses === 'template' ? (steps?.opKinds.template ?? 0) > 0 && !!elements?.length : kindsOf(drawing).includes(kase.uses);
    writeFileSync(join(dir, 'metrics.json'), `${JSON.stringify({ metrics, steps, ...(used === undefined ? {} : { used }) }, null, 1)}\n`);
    result.runs.push({ n, metrics, steps, rendered, ...(used === undefined ? {} : { used }) });
    const m = metrics;
    console.log(`${m.pass ? 'pass' : 'FAIL'} ${kase.id.padEnd(14)} #${n}  boxes ${m.boxes.found}/${m.boxes.total} links ${m.links.found}/${m.links.total}  warnings ${m.warnings.total}  crossings ${m.crossings}${steps ? `  apply_ops ${steps.applyOps} (${steps.refused} refused)  guide ${steps.guide ?? 0}  ${steps.seconds ?? '?'} s  ${steps.costUsd?.toFixed(3) ?? '?'} USD` : ''}`);
    if (m.strict?.missing.length) console.log(`     ${m.strict.missing.join('; ')}`);
    if (m.person) console.log(`     the person's changes: ${m.person.ok ? 'stand' : m.person.why.join('; ')}${steps ? `  (said to the agent ${steps.userChangesSaid} times)` : ''}`);
    if (kase.selected && steps) console.log(`     selected said to the agent ${steps.selectedSaid} times`);
    if (m.exports) console.log(`     export: ${m.exports.ok ? `${m.exports.path ?? ''} ${m.exports.width ?? '?'}×${m.exports.height ?? '?'}${m.exports.carries ? ', carries its drawing' : ''}${m.exports.untouched ? ', left as it was' : ''}${m.exports.told ? ', the drawing in it spoken of' : ''}` : m.exports.why.join('; ')}${steps ? `  (export called ${steps.exports}, refused ${steps.exportsRefused})` : ''}`);
  }
  result.pass = mostPass(result.runs);
  cases.push(result);
}
const results: Results = { meta, summary: summarize(cases), cases };
writeFileSync(join(RESULTS_DIR, `${name}.json`), `${JSON.stringify(results, null, 1)}\n`);
console.log(`\n${results.summary.passed}/${results.summary.cases} cases passed; warnings per drawing ${results.summary.warnings}; apply_ops per session ${results.summary.applyOps ?? '—'}; ${results.summary.costUsd ?? '—'} USD, ${results.summary.seconds ?? '—'} s`);
const fitting = cases.flatMap((c) => c.runs).filter((r) => r.used !== undefined);
if (fitting.length) console.log(`kinds, templates, export and live sync used where they fit: ${fitting.filter((r) => r.used).length}/${fitting.length} runs (${cases.filter((c) => c.runs.some((r) => r.used !== undefined)).map((c) => `${c.id} ${c.runs.filter((r) => r.used).length}/${c.runs.length}`).join(', ')})`);
console.log(`numbers: eval/results/${name}.json`);
