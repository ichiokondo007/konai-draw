// Replays every case's model answer and shows its numbers; with --write, keeps them as the case's expected.json
// (what tests/evalCases.test.ts compares with). Run after a look at what changed: node eval/expected.ts [--write] [case…]
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CASES_DIR, expectedOf, loadCases, replay } from './lib/cases.ts';

const args = process.argv.slice(2), write = args.includes('--write'), only = args.filter((a) => !a.startsWith('--'));
for (const kase of loadCases()) {
  if (only.length && !only.includes(kase.id)) continue;
  const { metrics, warnings } = await replay(kase);
  const m = metrics, was = expectedOf(kase.id);
  const missing = [...m.boxes.missing.map((x) => `box ${x}`), ...m.links.missing.map((x) => `link ${x}`), ...m.texts.missing.map((x) => `text ${x}`), ...m.shapes.missing.map((x) => `shape ${x}`), ...m.groups.missing.map((x) => `group ${x}`), ...m.images.missing.map((x) => `images ${x}`), ...(m.theme?.missing ?? []).map((x) => `theme ${x}`), ...(m.icons?.missing ?? []).map((x) => `icon ${x}`), ...(m.soft?.missing ?? []).map((x) => `soft ${x}`), ...(m.order?.missing ?? []).map((x) => `order ${x}`), ...(m.mark?.missing ?? []).map((x) => `mark ${x}`), ...(m.strict?.missing ?? [])];
  console.log(`${m.pass ? 'pass' : 'FAIL'} ${kase.id.padEnd(14)} elements ${String(m.elements.total).padStart(3)}  warnings ${m.warnings.total} (overlap ${m.warnings.overlap}, label ${m.warnings.label}, across ${m.warnings.lineAcross})  crossings ${m.crossings}  loose ${m.looseLines}${was && JSON.stringify(was) !== JSON.stringify(m) ? '  [changed]' : ''}`);
  if (missing.length) console.log(`     missing: ${missing.join(', ')}`);
  if (m.edit) console.log(`     edit: ${JSON.stringify(m.edit)}`);
  for (const w of warnings) console.log(`     ${w}`);
  if (write) writeFileSync(join(CASES_DIR, kase.id, 'expected.json'), `${JSON.stringify(m, null, 1)}\n`);
}
