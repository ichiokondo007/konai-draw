// The report of a scored run: three numbers on top, a row for each case, and what changed against another run
// (only changes outside both runs' spread count). Writes eval/results/<name>.md (kept in Git) and, beside the
// pictures, .superpowers/eval-runs/<name>/summary.html: every case's drawing next to the model answer's and the
// other run's, for a person to look at.
//   node eval/report.ts <name> [--base <other run>] [--golden golden]
import { existsSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { loadCases } from './lib/cases.ts';
import type { Found } from './lib/metrics.ts';
import { RESULTS_DIR, RUNS_DIR, readResults, repeatsOf, spread } from './lib/runs.ts';
import type { CaseResult, Results } from './lib/runs.ts';

const argv = process.argv.slice(2);
const option = (name: string): string | null => { const i = argv.indexOf(`--${name}`); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : null; };
const name = argv[0] ?? '';
const run = readResults(name);
if (!run) throw new Error(`no numbers for ${name || '(give a run\'s name)'}: node eval/score.ts ${name} first`);
const baseName = option('base'), base = baseName ? readResults(baseName) : null;
if (baseName && !base) throw new Error(`no numbers for the base run ${baseName}`);
const goldenName = option('golden') ?? 'golden';
const cases = loadCases();

const share = (f: Found | undefined): string => (f?.total ? `${f.found}/${f.total}` : '—');
const kaseOf = (id: string) => cases.find((k) => k.id === id);
/** The cases both runs have: what a count of passes is compared over when the set has grown. */
const shared = base ? new Set(base.cases.map((c) => c.id)) : null;
const passedOf = (r: Results, pick: (c: CaseResult) => boolean): string => {
  const all = `${r.cases.filter(pick).length}/${r.cases.length}`;
  return shared && r.cases.some((c) => !shared.has(c.id)) ? `${all}（前からの ${shared.size} 題材では ${r.cases.filter((c) => shared.has(c.id) && pick(c)).length}/${shared.size}）` : all;
};
/** Passed by the rule before 2026-12-19; an older run's own pass is that rule. */
const before = (c: CaseResult): boolean => c.runs.filter((r) => r.metrics.passBefore ?? r.metrics.pass).length * 2 > c.runs.length;
/** A number over a case's repeats: the median, with the range when they differ. */
const shown = (values: number[]): string => { if (!values.length) return '—'; const s = spread(values); return s.min === s.max ? String(s.median) : `${s.median} (${s.min}–${s.max})`; };
/** Whether a number changed against the base beyond what the repeats themselves vary: ↓ fewer, ↑ more. */
function moved(now: number[], before: number[] | undefined): string {
  if (!before?.length || !now.length) return '';
  const a = spread(now), b = spread(before);
  return a.median > b.max ? ' ↑' : a.median < b.min ? ' ↓' : '';
}
const numbers = (c: CaseResult | undefined, pick: (r: CaseResult['runs'][number]) => number | null | undefined): number[] => (c?.runs ?? []).map(pick).filter((v): v is number => typeof v === 'number');
const missingOf = (c: CaseResult): string => {
  const all = new Set<string>();
  for (const r of c.runs) {
    const m = r.metrics;
    if (!m.complete) all.add('図なし');
    for (const x of m.boxes.missing) all.add(`箱 ${x}`);
    for (const x of m.links.missing) all.add(`線 ${x}`);
    for (const x of m.texts.missing) all.add(`文字 ${x}`);
    for (const x of m.images.missing) all.add(`アイコン ${x}`);
    for (const x of m.pinLinks?.missing ?? []) all.add(`ピンの線 ${x}`);
    for (const x of m.theme?.missing ?? []) all.add(`テーマ外 ${x}`);
    for (const x of m.icons?.missing ?? []) all.add(`合わないアイコン ${x}`);
    for (const x of m.soft?.missing ?? []) all.add(`やわらかさ ${x}`);
    for (const x of m.order?.missing ?? []) all.add(`順番 ${x}`);
    for (const x of m.mark?.missing ?? []) all.add(`塗られていない ${x}`);
    for (const x of m.cloud?.missing ?? []) all.add(`雲に入っていない ${x}`);
    for (const x of m.curved?.missing ?? []) all.add(`曲線でない ${x}`);
    for (const x of m.strict?.missing ?? []) all.add(x);
    if (kaseOf(c.id)?.expect.tied && m.looseLines) all.add(`浮いた線 ${m.looseLines}`);
    if ((kaseOf(c.id)?.expect.minRails ?? 0) > (m.rails ?? 0)) all.add('共通の線がない');
    if (m.edit) {
      for (const x of m.edit.boxIdsKept.missing) all.add(`作り直し ${x}`);
      if (m.edit.targetChanged === false) all.add('直す相手が違う・直っていない');
      for (const x of m.edit.othersUnchanged?.missing ?? []) all.add(`変わった ${x}`);
    }
  }
  return [...all].join('、');
};

const head = (r: Results): string => `${r.summary.passed}/${r.summary.cases}`;
const s = run.summary, b = base?.summary;
const lines: string[] = [
  `# 評価セットの結果：${run.meta.name}`,
  '',
  `- 種類：${run.meta.kind === 'llm' ? `LLM（${run.meta.model ?? '?'}、各 ${run.meta.runs} 回）` : run.meta.kind === 'golden' ? 'お手本の操作列（LLM なし）' : '手で作った図'}　日付：${run.meta.date.slice(0, 10)}　konai-draw：${run.meta.commit || '—'}　MCP サーバー：${run.meta.server || '—'}${run.meta.cli ? `　CLI：${run.meta.cli}` : ''}`,
  ...(base ? [`- 比べた相手：${base.meta.name}（${base.meta.kind === 'llm' ? base.meta.model ?? '?' : base.meta.kind}、${base.meta.date.slice(0, 10)}）${base.meta.model !== run.meta.model ? '　**モデルが違うので、差は参考です**' : ''}`] : []),
  '',
  '| | 今回 |' + (base ? ' 前回 |' : ''),
  '|---|---|' + (base ? '---|' : ''),
  `| **合格の数** | ${passedOf(run, (c) => c.pass)} |` + (base ? ` ${head(base)} |` : ''),
  `| 合格の数（前の基準：注意は重なり・ラベル・線が図形を横切る、の 3 種類だけ。ピン・浮いた線は見ない） | ${passedOf(run, before)} |` + (base ? ` ${base.cases.filter(before).length}/${base.cases.length} |` : ''),
  `| **注意の数**（1 図あたり・中央値）／線の交差 | ${s.warnings} ／ ${s.crossings} |` + (b ? ` ${b.warnings} ／ ${b.crossings} |` : ''),
  `| 手がかり（hints）の数／浮いた線の数（全図の合計） | ${s.hints ?? '—'} ／ ${s.looseLines ?? '—'} |` + (b ? ` ${b.hints ?? '—'} ／ ${b.looseLines ?? base?.cases.reduce((a, c) => a + c.runs.reduce((t, r) => t + r.metrics.looseLines, 0), 0) ?? '—'} |` : ''),
  `| **手数**：apply_ops の回数（中央値）／断られた回数（合計） | ${s.applyOps ?? '—'} ／ ${s.refused ?? '—'} |` + (b ? ` ${b.applyOps ?? '—'} ／ ${b.refused ?? '—'} |` : ''),
  `| 費用（USD）／時間（秒）／未完了 | ${s.costUsd ?? '—'} ／ ${s.seconds === null ? '—' : Math.round(s.seconds)} ／ ${s.unfinished}/${s.sessions} |` + (b ? ` ${b.costUsd ?? '—'} ／ ${b.seconds === null ? '—' : Math.round(b.seconds)} ／ ${b.unfinished}/${b.sessions} |` : ''),
  ...(run.cases.some((c) => c.runs.some((r) => r.used !== undefined)) ? [`| **型・テンプレートを使った回**（合う題材だけ） | ${run.cases.flatMap((c) => c.runs).filter((r) => r.used).length}/${run.cases.flatMap((c) => c.runs).filter((r) => r.used !== undefined).length}（${run.cases.filter((c) => c.runs.some((r) => r.used !== undefined)).map((c) => `${c.id} ${c.runs.filter((r) => r.used).length}/${c.runs.length}`).join('、')}） |` + (base ? ' — |' : '')] : []),
  '',
  '合格＝図があり、依頼した箱・線・文字（配線図はピンどうしの線も）がそろい、最後の図の注意（warnings）が 0（修正の題材は、今ある箱を作り直さず、直す相手が合っていること。配線図は浮いた線が無いこと）。手がかり（hints：線の交差・読みにくい色・偏りなど）は数えるだけ。↑↓ は、前回の繰り返しの幅を超えた変化だけ。',
  '',
  '| # | 題材 | 合格 | 前の基準 | 箱 | 線 | ピン | 形 | 枠 | 注意 | 手がかり | 交差 | 浮いた線 | apply_ops（断） | guide | render | 往復 | 秒 | USD | 足りないもの |',
  '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
];
for (const kase of cases) {
  const c = run.cases.find((x) => x.id === kase.id), o = base?.cases.find((x) => x.id === kase.id);
  if (!c) continue;
  const first = c.runs[0].metrics;
  const warn = numbers(c, (r) => r.metrics.warnings.total), cross = numbers(c, (r) => r.metrics.crossings), ops = numbers(c, (r) => r.steps?.applyOps);
  const passes = c.runs.filter((r) => r.metrics.pass).length;
  lines.push(`| ${kase.order} | ${kase.id}（${kase.title}） | ${c.pass ? '○' : '×'}${c.runs.length > 1 ? ` ${passes}/${c.runs.length}` : ''}${o ? (c.pass && !o.pass ? ' ↑' : !c.pass && o.pass ? ' ↓' : '') : ''} | ${before(c) ? '○' : '×'}${o ? (before(c) && !before(o) ? ' ↑' : !before(c) && before(o) ? ' ↓' : '') : ''} | ${share(first.boxes)} | ${share(first.links)} | ${share(first.pinLinks)} | ${share(first.shapes)} | ${share(first.groups)} | ${shown(warn)}${moved(warn, numbers(o, (r) => r.metrics.warnings.total))} | ${shown(numbers(c, (r) => r.metrics.hints?.total))} | ${shown(cross)}${moved(cross, numbers(o, (r) => r.metrics.crossings))} | ${shown(numbers(c, (r) => r.metrics.looseLines))}${moved(numbers(c, (r) => r.metrics.looseLines), numbers(o, (r) => r.metrics.looseLines))} | ${shown(ops)}${moved(ops, numbers(o, (r) => r.steps?.applyOps))}（${shown(numbers(c, (r) => r.steps?.refused))}） | ${shown(numbers(c, (r) => r.steps?.guide))} | ${shown(numbers(c, (r) => r.steps?.render))} | ${shown(numbers(c, (r) => r.steps?.turns))} | ${shown(numbers(c, (r) => r.steps?.seconds).map(Math.round))} | ${shown(numbers(c, (r) => r.steps?.costUsd).map((v) => Math.round(v * 100) / 100))} | ${missingOf(c)} |`);
}
lines.push('', '箱・線・ピン・形・枠は 1 回目の値（見つかった数／依頼した数）。注意・手がかり・交差・浮いた線・手数は繰り返しの中央値（幅）。「前の基準」は 2026-12-19 より前の合格条件で数えたもの（前の回と比べるため）。');
writeFileSync(join(RESULTS_DIR, `${name}.md`), `${lines.join('\n')}\n`);

// ---- the page of pictures ----
const esc = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const runDir = join(RUNS_DIR, name);
const picture = (runName: string, id: string, n: number, caption: string): string => {
  const file = join(RUNS_DIR, runName, id, String(n), 'render.png');
  return `<figure>${existsSync(file) ? `<a href="${esc(relative(runDir, file))}"><img loading="lazy" src="${esc(relative(runDir, file))}" alt=""></a>` : '<div class="none">絵なし</div>'}<figcaption>${esc(caption)}</figcaption></figure>`;
};
const html: string[] = [
  '<!doctype html><html lang="ja"><meta charset="utf-8"><title>評価セット ' + esc(name) + '</title>',
  '<style>body{font:14px/1.6 system-ui,sans-serif;margin:24px;color:#23272b;background:#f6f7f8}h1{font-size:20px}h2{font-size:16px;margin:0 0 4px}section{background:#fff;border-radius:10px;padding:16px 18px;margin:0 0 18px;box-shadow:0 1px 3px rgba(0,0,0,.1)}'
  + '.row{display:flex;gap:12px;flex-wrap:wrap;align-items:flex-start}figure{margin:0;flex:1 1 320px;max-width:560px}img{max-width:100%;max-height:420px;border:1px solid #e2e5e8;border-radius:6px;background:#fff}figcaption{font-size:12px;color:#6b7280}'
  + '.none{height:120px;display:grid;place-items:center;border:1px dashed #c9cfd4;border-radius:6px;color:#6b7280}.ok{color:#0f766e;font-weight:600}.ng{color:#b42318;font-weight:600}details{margin:6px 0}pre{white-space:pre-wrap;background:#f3f4f6;padding:8px 10px;border-radius:6px;font-size:12px}'
  + 'table{border-collapse:collapse;margin:8px 0}td,th{border:1px solid #e2e5e8;padding:3px 8px;font-size:12px;text-align:left}ul{margin:4px 0 0 18px;padding:0;font-size:12px;color:#6b7280}</style>',
  `<h1>評価セット：${esc(name)}${base ? `（前回：${esc(base.meta.name)}）` : ''}</h1>`,
  `<p>合格 <b>${head(run)}</b>　注意（1 図あたり）<b>${s.warnings}</b>　apply_ops（1 回あたり）<b>${s.applyOps ?? '—'}</b>　費用 ${s.costUsd ?? '—'} USD　時間 ${s.seconds === null ? '—' : Math.round(s.seconds)} 秒。数値の表は eval/results/${esc(name)}.md。</p>`,
  '<p>見る所：①依頼の内容が合っている ②流れ・関係が読み取れる ③まとまり（枠）が分かる ④形が役割に合っている ⑤文字が読める・重なっていない</p>',
];
for (const kase of cases) {
  const c = run.cases.find((x) => x.id === kase.id);
  if (!c) continue;
  const o = base?.cases.find((x) => x.id === kase.id);
  html.push(`<section id="${esc(kase.id)}"><h2>${kase.order}. ${esc(kase.title)} <small>（${esc(kase.id)}・${esc(kase.kind)}）</small> <span class="${c.pass ? 'ok' : 'ng'}">${c.pass ? '合格' : '不合格'}</span></h2>`,
    `<details><summary>依頼文と、当たる機能（${esc(kase.features.join('、'))}）</summary><pre>${esc(kase.prompt)}</pre></details>`, '<div class="row">');
  if (repeatsOf(goldenName, kase.id).length && goldenName !== name) html.push(picture(goldenName, kase.id, 1, 'お手本（人が書いた操作列）'));
  if (o && baseName) for (const r of o.runs) html.push(picture(baseName, kase.id, r.n, `前回 ${baseName} #${r.n}：${r.metrics.pass ? '合格' : '不合格'}、注意 ${r.metrics.warnings.total}`));
  for (const r of c.runs) html.push(picture(name, kase.id, r.n, `今回 #${r.n}：${r.metrics.pass ? '合格' : '不合格'}、注意 ${r.metrics.warnings.total}、交差 ${r.metrics.crossings}${r.steps ? `、apply_ops ${r.steps.applyOps}（断 ${r.steps.refused}）、render ${r.steps.render}、${r.steps.seconds ?? '?'} 秒、${r.steps.costUsd?.toFixed(3) ?? '?'} USD` : ''}`));
  html.push('</div>');
  const lacking = missingOf(c);
  const r0 = c.runs[0];
  html.push(`<table><tr><th>箱</th><th>線</th><th>文字</th><th>形</th><th>枠</th><th>要素</th><th>使った操作</th></tr><tr><td>${share(r0.metrics.boxes)}</td><td>${share(r0.metrics.links)}</td><td>${share(r0.metrics.texts)}</td><td>${share(r0.metrics.shapes)}</td><td>${share(r0.metrics.groups)}</td><td>${r0.metrics.elements.total}</td><td>${esc(r0.steps ? Object.entries(r0.steps.opKinds).map(([k, v]) => `${k}×${v}`).join(' ') : '—')}</td></tr></table>`);
  if (lacking) html.push(`<ul><li>足りないもの：${esc(lacking)}</li></ul>`);
  html.push('</section>');
}
writeFileSync(join(runDir, 'summary.html'), `${html.join('\n')}\n</html>\n`);
console.log(`eval/results/${name}.md\n${relative(process.cwd(), join(runDir, 'summary.html'))}`);
