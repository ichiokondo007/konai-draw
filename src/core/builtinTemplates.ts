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
  {
    id: 'fishbone',
    meta: { name: '石川図（特性要因図）', description: '右に結果（困っていること）、背骨から分類ごとの骨、その先に要因。原因を洗い出すときに。分類や要因の数は how を書き替えて決める。', tags: ['石川図', 'フィッシュボーン', '原因'],
      slots: [{ key: 'fishbone.effect', hint: '結果（困っていること）' }, { key: 'people', hint: '1 つ目の分類' }, { key: 'method', hint: '2 つ目の分類' }, { key: 'machine', hint: '3 つ目の分類' }, { key: 'material', hint: '4 つ目の分類' }] },
    ops: [{ op: 'fishbone', effect: '不良が増えた', causes: [
      { key: 'people', label: '人', causes: ['経験が浅い', '手順を知らない'] },
      { key: 'method', label: '方法', causes: ['手順書が古い', '確認が 1 回だけ'] },
      { key: 'machine', label: '設備', causes: ['点検の間が長い', '調整がずれる'] },
      { key: 'material', label: '材料', causes: ['仕入れ先が変わった', '保管が悪い'] }] }],
  },
  {
    id: 'json-structure',
    meta: { name: 'JSON の構造', description: 'JSON を、オブジェクトごとの表（キーと値）と、親の行から子の表への線にする。データの形を説明するときに。how の value を自分の JSON に替える。', tags: ['JSON', 'データ', '構造'], slots: [] },
    ops: [{ op: 'json', title: '注文', value: { id: 1024, status: 'shipped', customer: { name: '佐藤 花子', vip: true }, items: [{ sku: 'A-1', qty: 2 }, { sku: 'B-7', qty: 1 }], tags: ['急ぎ', '贈答'] } }],
  },
  {
    id: 'er-overview',
    meta: { name: 'ER 図（概要）', description: '表の名前と、表どうしの関係だけ（列は書かない）。データの全体を 1 枚で見せるときに。列まで描くなら tables に columns を書く。', tags: ['ER', 'データベース', '概要'],
      slots: [{ key: 'customer', hint: '表の名前' }, { key: 'order', hint: '表の名前' }, { key: 'item', hint: '表の名前' }, { key: 'product', hint: '表の名前' }, { key: 'category', hint: '表の名前' }] },
    ops: [{ op: 'er', tables: [{ key: 'customer', name: '顧客' }, { key: 'order', name: '注文' }, { key: 'item', name: '注文明細' }, { key: 'product', name: '商品' }, { key: 'category', name: 'カテゴリ' }],
      relations: [{ from: 'customer', to: 'order', kind: '1-n' }, { from: 'order', to: 'item', kind: '1-n' }, { from: 'product', to: 'item', kind: '1-n' }, { from: 'category', to: 'product', kind: '1-n' }] }],
  },
  {
    id: 'manual',
    meta: { name: '手順書（マニュアル）', description: '題、番号つきの手順（題と説明）、注意と補足の囲み、手順の横に画面の絵。操作の手引きを作るときに。手順の数や画面の部品は how を書き替えて決める。', tags: ['マニュアル', '手順書', '操作'],
      slots: [{ key: 'manual.title', hint: '手順書の題' }, { key: 'open', hint: '1 つ目の手順の題' }, { key: 'fill', hint: '2 つ目の手順の題' }, { key: 'send', hint: '3 つ目の手順の題' }] },
    ops: [{ op: 'manual', title: '経費を申請する', steps: [
      { key: 'open', title: '申請の画面を開く', text: 'メニューの「経費」から「新規申請」を押します。', screen: { title: 'メニュー', parts: [{ type: 'nav', label: '社内ポータル', items: ['ホーム', '経費'] }, { type: 'button', label: '新規申請', primary: true }] } },
      { key: 'fill', title: '金額と領収書を入れる', text: '日付・金額を書き、領収書の写真を付けます。', caution: '金額が読めない写真は差し戻されます。', screen: { title: '申請', parts: [{ type: 'input', label: '日付' }, { type: 'input', label: '金額' }, { type: 'button', label: '領収書を付ける' }] } },
      { key: 'send', title: '申請する', text: '「申請」を押すと、上長に届きます。', note: '承認は 3 営業日以内です。' }] }],
  },
  {
    id: 'wireframe',
    meta: { name: '画面設計（ワイヤーフレーム）', description: '画面ごとの枠に、見出し・入力・ボタンなどの部品を上から並べ、押した先の画面へ矢印。画面の作りと遷移を相談するときに。画面と部品は how を書き替えて決める。', tags: ['画面設計', 'ワイヤーフレーム', 'UI'],
      slots: [{ key: 'login', hint: '1 つ目の画面の名前' }, { key: 'list', hint: '2 つ目の画面の名前' }, { key: 'detail', hint: '3 つ目の画面の名前' }] },
    ops: [{ op: 'wireframe', screens: [
      { key: 'login', title: 'ログイン画面', device: 'phone', parts: [{ type: 'heading', label: 'ログイン' }, { type: 'input', label: 'メールアドレス' }, { type: 'input', label: 'パスワード' }, { type: 'button', key: 'go', label: 'ログイン', primary: true }, { type: 'link', label: 'パスワードを忘れた' }] },
      { key: 'list', title: '一覧画面', device: 'phone', parts: [{ type: 'nav', label: '注文', items: ['検索'] }, { type: 'tabs', items: ['すべて', '未発送'] }, { type: 'list', key: 'rows', items: ['注文 1024', '注文 1023', '注文 1022'] }] },
      { key: 'detail', title: '詳細画面', device: 'phone', parts: [{ type: 'heading', label: '注文 1024' }, { type: 'table', columns: ['品名', '数'], rows: [['りんご', '2'], ['みかん', '1']] }, { type: 'row', parts: [{ type: 'button', key: 'back', label: '戻る' }, { type: 'button', label: '発送する', primary: true }] }] }],
      links: [{ from: 'login.go', to: 'list', label: '成功' }, { from: 'list.rows', to: 'detail' }, { from: 'detail.back', to: 'list' }] }],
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
    // One made by a kind says how: the operation that made it, to be written over where the number of things differs.
    const how = src.ops.length === 1 && r.kinds?.length === 1 ? JSON.stringify(src.ops[0]) : undefined;
    out.push({ id: src.id, source: 'builtin', ...readTemplateMeta(src.meta, src.id, r.elements), ...(how ? { how } : {}), elements: r.elements,
      appState: { ...DEFAULT_APP_STATE, ...(r.kinds ? { kinds: r.kinds } : {}), ...(r.direction ? { diagramDirection: r.direction } : {}) }, files: {} });
  });
  made = out;
  return out;
}
