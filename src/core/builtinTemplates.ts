// The templates that come with konai-draw: a few plain shapes of drawings people draw again and again, each
// written as the operations that make it (so they follow the kinds and the layout as they are, and need no
// files). They are the last looked at: a folder's or the user's template of the same id stands before them.
// Pure, no DOM. See docs/superpowers/specs/2026-12-20-diagram-kinds-and-templates-design.md §3.9.
import { DEFAULT_STYLE } from './elements.ts';
import type { MeasureFn } from './elements.ts';
import { applyOps } from './ops.ts';
import { readTemplateMeta } from './templates.ts';
import type { Template, TemplateMeta } from './templates.ts';
import { DEFAULT_APP_STATE } from './scene.ts';
import { DEFAULT_FONT } from './fonts.ts';

interface Source { id: string; meta: TemplateMeta; ops: unknown[] }

const SOURCES: readonly Source[] = [
  {
    id: 'three-tier',
    meta: { name: '3 層の構成図', description: '利用者 → 入口 → アプリ 2 台 → データベース。Web サービスの構成を説明するときに。', tags: ['構成図', 'web'],
      slots: [{ key: 'lb', hint: '入口（ロードバランサー、ゲートウェイなど）の名前' }, { key: 'app1', hint: 'アプリの名前（1 台目）' }, { key: 'app2', hint: 'アプリの名前（2 台目）' }, { key: 'db', hint: 'データベースの名前' }] },
    ops: [{ op: 'diagram', layout: 'LR',
      nodes: [{ key: 'user', label: '利用者', shape: 'person' }, { key: 'lb', label: 'ロードバランサー' }, { key: 'app1', label: 'アプリ 1' }, { key: 'app2', label: 'アプリ 2' }, { key: 'db', label: 'データベース', shape: 'cylinder' }],
      edges: [{ from: 'user', to: 'lb' }, { from: 'lb', to: 'app1' }, { from: 'lb', to: 'app2' }, { from: 'app1', to: 'db' }, { from: 'app2', to: 'db' }] }],
  },
  {
    id: 'approval-flow',
    meta: { name: '承認の流れ', description: '申請 → 確認 → 承認の判断 → 処理。差し戻しあり。担当ごとの帯に分けた、申請や稟議の流れを描くときに。', tags: ['業務フロー', '承認'],
      slots: [{ key: 'applicant', hint: '申請する担当の名前' }, { key: 'approver', hint: '承認する担当の名前' }, { key: 'handler', hint: '承認のあとに処理する担当の名前' },
        { key: 'apply', hint: '申請の手順' }, { key: 'check', hint: '確認の手順' }, { key: 'decide', hint: '承認の判断（問い）' }, { key: 'fix', hint: '差し戻されたときの手順' }, { key: 'process', hint: '承認のあとの処理' }] },
    ops: [{ op: 'swimlane',
      lanes: [{ key: 'applicant', label: '申請者' }, { key: 'approver', label: '承認者' }, { key: 'handler', label: '担当部署' }],
      steps: [{ key: 'apply', lane: 'applicant', label: '申請する' }, { key: 'check', lane: 'approver', label: '内容を確認する' }, { key: 'decide', lane: 'approver', label: '承認する？', shape: 'diamond' },
        { key: 'fix', lane: 'applicant', label: '申請を直す' }, { key: 'process', lane: 'handler', label: '処理する' }],
      edges: [{ from: 'apply', to: 'check' }, { from: 'check', to: 'decide' }, { from: 'decide', to: 'process', label: 'はい' }, { from: 'decide', to: 'fix', label: 'いいえ' }, { from: 'fix', to: 'check' }] }],
  },
  {
    id: 'request-reply',
    meta: { name: '画面とサーバーのやり取り', description: '利用者・画面・サーバー・データベースの 4 者が、頼んで返事をもらう順番。処理の流れを時間の順に説明するときに。', tags: ['シーケンス', 'やり取り'],
      slots: [{ key: 'screen', hint: '画面（アプリ、ブラウザなど）の名前' }, { key: 'server', hint: 'サーバーの名前' }, { key: 'store', hint: 'データを持つものの名前' }] },
    ops: [{ op: 'sequence',
      actors: [{ key: 'user', label: '利用者', shape: 'person' }, { key: 'screen', label: '画面' }, { key: 'server', label: 'サーバー' }, { key: 'store', label: 'データベース', shape: 'cylinder' }],
      messages: [{ from: 'user', to: 'screen', label: '操作する' }, { from: 'screen', to: 'server', label: '頼む' }, { from: 'server', to: 'store', label: '調べる' },
        { from: 'store', to: 'server', label: '結果', kind: 'reply' }, { from: 'server', to: 'screen', label: '返事', kind: 'reply' }, { from: 'screen', to: 'user', label: '表示する', kind: 'reply' }] }],
  },
  {
    id: 'before-after',
    meta: { name: '現状と改善案', description: '左に現状、右に改善案を並べて比べる。提案の資料に。', tags: ['比較', '提案'],
      slots: [{ key: 'before', hint: '現状の説明' }, { key: 'after', hint: '改善案の説明' }] },
    ops: [
      { op: 'create', element: { type: 'text', key: 'before-title', x: 0, y: 0, text: '現状' } },
      { op: 'create', element: { type: 'rectangle', key: 'before', x: 0, y: 50, width: 280, height: 160, labels: { center: '現状の説明' } } },
      { op: 'create', element: { type: 'text', key: 'after-title', x: 420, y: 0, text: '改善案' } },
      { op: 'create', element: { type: 'rectangle', key: 'after', x: 420, y: 50, width: 280, height: 160, labels: { center: '改善案の説明' } } },
      { op: 'connect', from: 'before', to: 'after', key: 'before>after' },
    ],
  },
  {
    id: 'idea-map',
    meta: { name: '考えの整理', description: 'まん中の主題から、3 本の枝と葉に広げる。考えや論点を洗い出すときに。', tags: ['マインドマップ', '整理'],
      slots: [{ key: 'idea-map', hint: 'まん中の主題' }, { key: 'a', hint: '1 本目の枝' }, { key: 'b', hint: '2 本目の枝' }, { key: 'c', hint: '3 本目の枝' }] },
    ops: [{ op: 'mindmap', key: 'idea-map', root: { label: '主題', children: [
      { key: 'a', label: '目的', children: [{ label: 'だれのため' }, { label: '何がよくなる' }] },
      { key: 'b', label: '方法', children: [{ label: '案 1' }, { label: '案 2' }] },
      { key: 'c', label: '課題', children: [{ label: '心配なこと' }, { label: '次にやること' }] }] } }],
  },
];

/** Text widths without a canvas: wide characters as wide as they are tall, the others a little over half (as the MCP server measures). */
const roughMeasure: MeasureFn = (text, size) => {
  let w = 0;
  for (const ch of text) w += (ch.codePointAt(0) ?? 0) > 0x2e7f ? size : size * 0.6;
  return w;
};

/** A steady source of numbers, so the templates' ids and strokes are the same every time. */
function steady(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let made: Template[] | null = null;

/** The templates that come with konai-draw (made once; one whose operations are refused is left out). */
export function builtinTemplates(): Template[] {
  if (made) return made;
  const out: Template[] = [];
  SOURCES.forEach((src, i) => {
    const r = applyOps([], src.ops, { measure: roughMeasure, now: 0, style: { ...DEFAULT_STYLE }, font: DEFAULT_FONT, rng: steady(i + 1) });
    if (!r.ok) return;
    out.push({ id: src.id, source: 'builtin', ...readTemplateMeta(src.meta, src.id, r.elements), elements: r.elements,
      appState: { ...DEFAULT_APP_STATE, ...(r.kinds ? { kinds: r.kinds } : {}), ...(r.direction ? { diagramDirection: r.direction } : {}) }, files: {} });
  });
  made = out;
  return out;
}
