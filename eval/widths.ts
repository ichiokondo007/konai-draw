// What the width of text does in drawings LLMs made (B-4; docs/superpowers/specs/2026-12-21-text-width-design.md §3):
//   node eval/widths.ts <run> [--said estimate|table]   one run's drawings: what the server said of labels against what is true, …
//   node eval/widths.ts --lines <file>                   every distinct line of label and text in the stored runs (and English ones), for the smoke test to measure
// "True" is the table of widths (core/textWidth.ts), which the smoke test holds against the app's canvas.
// `--said`: how the server measured when the run was made — the estimate before the table (the default), or the table.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from '../src/core/scene.ts';
import { sceneWarnings } from '../src/core/warnings.ts';
import { measureText, refitTexts } from '../src/core/elements.ts';
import { refitNotes } from '../src/core/wrap.ts';
import { canHoldLabels, labelsFit } from '../src/core/labels.ts';
import { estimateMeasure, tableMeasure } from '../src/core/textWidth.ts';
import { RUNS_DIR } from './lib/runs.ts';
import type { DrawElement } from '../src/core/types.ts';

const args = process.argv.slice(2);
const option = (name: string): string | null => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] ?? null : null; };
const drawingsOf = (run: string): { id: string; elements: DrawElement[] }[] => {
  const out: { id: string; elements: DrawElement[] }[] = [];
  for (const f of readdirSync(join(RUNS_DIR, run), { recursive: true, encoding: 'utf8' })) {
    if (!f.endsWith('drawing.konai')) continue;
    const r = parse(readFileSync(join(RUNS_DIR, run, f), 'utf8'));
    if (r.ok) out.push({ id: f.split('/')[0], elements: r.elements });
  }
  return out;
};
const linesOf = (els: readonly DrawElement[]): string[] => els.flatMap((el) => [
  ...(canHoldLabels(el) && el.labels ? Object.values(el.labels) : []), ...((el.type === 'line' || el.type === 'arrow') && el.label ? [el.label] : []), ...(el.type === 'text' ? [el.text] : []),
]).flatMap((t) => t.split('\n')).filter((l) => l.trim());

const linesFile = option('lines');
if (linesFile) {
  const stored = new Set<string>();
  for (const run of readdirSync(RUNS_DIR)) if (run !== 'golden' && !run.startsWith('text-width')) for (const d of drawingsOf(run)) for (const l of linesOf(d.elements)) stored.add(l);
  const english = ['API GATEWAY', 'Load Balancer', 'auth-service', 'PostgreSQL', 'WWW', 'Kubernetes cluster', 'user_id: int', 'GET /api/v1/orders', 'MONGODB', 'Message Queue', 'illicit traffic filter', 'CDN / DNS', 'Web Server', 'Payment Service', 'ORDER EVENTS',
    'Redis cache', 'S3 bucket (prod)', 'HTTP 200 OK', 'Worker x 3', 'Notification', 'Admin Console', 'MySQL primary', 'Read replica', 'OAuth 2.0', 'Search (Elastic)', 'Inventory API', 'Mobile App', 'Browser', 'Firewall', 'Data Warehouse'];
  writeFileSync(linesFile, JSON.stringify({ stored: [...stored], english }));
  console.log(`${stored.size} stored lines, ${english.length} English lines → ${linesFile}`);
} else {
  const run = args.find((a) => !a.startsWith('--') && a !== option('said'));
  if (!run || !existsSync(join(RUNS_DIR, run))) throw new Error('name a run: node eval/widths.ts <run> [--said estimate|table]');
  const said = option('said') === 'table' ? tableMeasure : estimateMeasure;
  const label = (w: string): boolean => /^(label too big|line over text|text )/.test(w) || w.includes('text');
  const total = { drawings: 0, hit: 0, falseAlarm: 0, missed: 0, labelsNotFitting: 0, shapes: 0, texts: 0, textsResized: 0 };
  const titleOff: string[] = [], pad: number[] = [];
  for (const d of drawingsOf(run)) {
    total.drawings++;
    const refit = refitTexts(d.elements, tableMeasure) ?? d.elements, truth = refitNotes(refit, tableMeasure) ?? refit;
    const a = new Set(sceneWarnings(d.elements, said).filter(label)), b = new Set(sceneWarnings(truth, tableMeasure).filter(label));
    for (const w of new Set([...a, ...b])) { if (a.has(w) && b.has(w)) total.hit++; else if (a.has(w)) total.falseAlarm++; else total.missed++; }
    for (const el of d.elements) {
      if (el.type === 'text') { total.texts++; if (Math.abs(measureText(el, tableMeasure).width - el.width) >= 0.5) total.textsResized++; }
      if (!canHoldLabels(el) || !el.labels || !Object.keys(el.labels).length) continue;
      total.shapes++;
      if (!labelsFit(el, tableMeasure)) total.labelsNotFitting++;
      const one = el.labels.center;
      if (one && !one.includes('\n') && Object.keys(el.labels).length === 1) { const w = tableMeasure(one, el.labelSize ?? 20, el.labelFont ?? 'konai-font'); if (w < el.width) pad.push(el.width - w); }
    }
    // A title over the drawing: how far its middle (as wide as it really is) lies from the middle of the boxes.
    const boxes = d.elements.filter((el) => canHoldLabels(el) && el.labels);
    const title = d.elements.filter((el) => el.type === 'text').sort((x, y) => (y.type === 'text' ? y.fontSize : 0) - (x.type === 'text' ? x.fontSize : 0))[0];
    if (title && title.type === 'text' && boxes.length && (d.id === 'english' || d.id === 'other-font')) {
      const left = Math.min(...boxes.map((el) => el.x)), right = Math.max(...boxes.map((el) => el.x + el.width));
      const real = measureText(title, tableMeasure).width;
      // A text keeps its left edge when it is sized anew (a centred one its middle).
      const mid = title.textAlign === 'center' ? title.x + title.width / 2 : title.textAlign === 'right' ? title.x + title.width - real / 2 : title.x + real / 2;
      titleOff.push(`${d.id} ${Math.round(mid - (left + right) / 2)}`);
    }
  }
  const sorted = [...pad].sort((x, y) => x - y);
  console.log(JSON.stringify({ run, said: said === tableMeasure ? 'table' : 'estimate', ...total, roomBesideOneLineLabelsPx: { median: Math.round(sorted[Math.floor(sorted.length / 2)] ?? 0), p95: Math.round(sorted[Math.floor(sorted.length * 0.95)] ?? 0) }, titleOffMiddlePx: titleOff }, null, 1));
}
