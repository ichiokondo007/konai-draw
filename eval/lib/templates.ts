// The evaluation's three templates, made from operations and written into a working folder's
// konai-draw.templates/ — what a case with `templates` finds there, as a team's folder would hold them.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_STYLE } from '../../src/core/elements.ts';
import { applyOps } from '../../src/core/ops.ts';
import { PROJECT_TEMPLATES_DIR, templateText } from '../../src/core/templates.ts';
import type { TemplateMeta } from '../../src/core/templates.ts';
import { approxMeasure } from '../../src/mcp/measure.ts';

interface Source { id: string; meta: TemplateMeta; ops: unknown[] }

export const EVAL_TEMPLATES: readonly Source[] = [
  {
    id: 'three-tier',
    meta: {
      name: '3 層の構成図', description: '利用者 → 入口 → アプリ 2 台 → データベース。Web サービスの構成を説明するときに。', tags: ['構成図', 'web', '3層'],
      slots: [{ key: 'lb', hint: '入口（ロードバランサー、ゲートウェイなど）の名前' }, { key: 'app1', hint: 'アプリの名前（1 台目）' }, { key: 'app2', hint: 'アプリの名前（2 台目）' }, { key: 'db', hint: 'データベースの名前' }],
    },
    ops: [{ op: 'diagram', layout: 'LR',
      nodes: [{ key: 'user', label: '利用者', shape: 'person' }, { key: 'lb', label: 'ロードバランサー' }, { key: 'app1', label: 'アプリ 1' }, { key: 'app2', label: 'アプリ 2' }, { key: 'db', label: 'データベース', shape: 'cylinder' }],
      edges: [{ from: 'user', to: 'lb' }, { from: 'lb', to: 'app1' }, { from: 'lb', to: 'app2' }, { from: 'app1', to: 'db' }, { from: 'app2', to: 'db' }] }],
  },
  {
    id: 'approval-flow',
    meta: {
      name: '承認の流れ', description: '申請 → 確認 → 承認の判断 → 処理。差し戻しあり。担当ごとの帯に分けた、申請や稟議の流れを描くときに。', tags: ['業務フロー', '承認', 'スイムレーン'],
      slots: [{ key: 'applicant', hint: '申請する担当の名前' }, { key: 'approver', hint: '承認する担当の名前' }, { key: 'handler', hint: '承認のあとに処理する担当の名前' },
        { key: 'apply', hint: '申請の手順' }, { key: 'check', hint: '確認の手順' }, { key: 'decide', hint: '承認の判断（問い）' }, { key: 'fix', hint: '差し戻されたときの手順' }, { key: 'process', hint: '承認のあとの処理' }],
    },
    ops: [{ op: 'swimlane',
      lanes: [{ key: 'applicant', label: '申請者' }, { key: 'approver', label: '承認者' }, { key: 'handler', label: '担当部署' }],
      steps: [{ key: 'apply', lane: 'applicant', label: '申請する' }, { key: 'check', lane: 'approver', label: '内容を確認する' }, { key: 'decide', lane: 'approver', label: '承認する？', shape: 'diamond' },
        { key: 'fix', lane: 'applicant', label: '申請を直す' }, { key: 'process', lane: 'handler', label: '処理する' }],
      edges: [{ from: 'apply', to: 'check' }, { from: 'check', to: 'decide' }, { from: 'decide', to: 'process', label: 'はい' }, { from: 'decide', to: 'fix', label: 'いいえ' }, { from: 'fix', to: 'check' }] }],
  },
  {
    id: 'before-after',
    meta: {
      name: '現状と改善案', description: '左に現状、右に改善案を並べて比べる。提案の資料に。', tags: ['比較', '提案'],
      slots: [{ key: 'before', hint: '現状の説明' }, { key: 'after', hint: '改善案の説明' }],
    },
    ops: [
      { op: 'create', element: { type: 'text', key: 'before-title', x: 0, y: 0, text: '現状' } },
      { op: 'create', element: { type: 'rectangle', key: 'before', x: 0, y: 50, width: 280, height: 160, labels: { center: '現状の説明' } } },
      { op: 'create', element: { type: 'text', key: 'after-title', x: 420, y: 0, text: '改善案' } },
      { op: 'create', element: { type: 'rectangle', key: 'after', x: 420, y: 50, width: 280, height: 160, labels: { center: '改善案の説明' } } },
      { op: 'connect', from: 'before', to: 'after', key: 'before>after' },
    ],
  },
];

/** The text of one of the evaluation's templates (a .konai file with its `template`). */
export function evalTemplateText(t: Source): string {
  const r = applyOps([], t.ops, { measure: approxMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: 'konai-font' });
  if (!r.ok) throw new Error(`template ${t.id}: ${r.error}`);
  return templateText(r.elements, { ...(r.kinds ? { kinds: r.kinds } : {}), ...(r.direction ? { diagramDirection: r.direction } : {}) }, r.files, t.meta);
}

/** The three templates written into `work`'s template folder. */
export function writeEvalTemplates(work: string): void {
  const dir = join(work, PROJECT_TEMPLATES_DIR);
  mkdirSync(dir, { recursive: true });
  for (const t of EVAL_TEMPLATES) writeFileSync(join(dir, `${t.id}.konai`), evalTemplateText(t));
}
