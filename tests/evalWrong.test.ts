// The evaluation's stricter cases (eval/cases: state, class, mermaid-edit, mermaid-release, wiring-parts,
// arranged-add): drawings that look right and are wrong must not pass. Each is the model answer with one thing
// spoilt, replayed and counted as a session's drawing is; what it fails for is said too. No LLM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { caseOps, loadCases, replay } from '../eval/lib/cases.ts';
import type { Metrics } from '../eval/lib/metrics.ts';

type Op = Record<string, unknown>;
const cases = loadCases();
const golden = (id: string): Op[] => (caseOps(id, 'golden') ?? []) as Op[];
/** Every reason a drawing did not pass for. */
const whyOf = (m: Metrics): string => [m.boxes, m.links, m.texts, m.groups, m.pinLinks, m.strict].flatMap((f) => f?.missing ?? [])
  .concat(m.edit ? [...m.edit.boxIdsKept.missing.map((x) => `gone: ${x}`), ...(m.edit.othersUnchanged?.missing ?? []).map((x) => `changed: ${x}`)] : [])
  .concat(m.looseLines ? [`loose ${m.looseLines}`] : [], m.warnings.total ? [`warnings ${m.warnings.total}`] : []).join('; ');
async function countOf(id: string, ops: Op[]): Promise<Metrics> {
  const kase = cases.find((c) => c.id === id);
  assert.ok(kase, id);
  return (await replay(kase, ops)).metrics;
}
async function fails(id: string, what: string, ops: Op[], why: RegExp): Promise<void> {
  const m = await countOf(id, ops);
  assert.equal(m.pass, false, `${id}: passes though ${what}`);
  assert.match(whyOf(m), why, `${id}: ${what}`);
}
/** The model answer of a Mermaid case with a piece of its text put otherwise. */
const text = (id: string, from: string, to: string): Op[] => golden(id).map((op) => {
  if (typeof op.text !== 'string') return op;
  assert.ok(op.text.includes(from), `${id}: no "${from}" in its model answer`);
  return { ...op, text: op.text.replace(from, to) };
});

test('a state diagram that is wrong does not pass', async () => {
  await fails('state', 'a step leads the other way', text('state', 'draft --> review: 提出', 'review --> draft: 提出'), /draft>review/);
  await fails('state', 'two steps have each other\'s words', text('state', 'review --> pub: 承認\n  review --> draft: 差し戻し', 'review --> pub: 差し戻し\n  review --> draft: 承認'), /does not say 承認/);
  await fails('state', 'there is a step nobody asked for', text('state', 'gone --> [*]', 'gone --> [*]\n  gone --> draft: 再開'), /extra line gone>draft/);
  await fails('state', 'it begins elsewhere', text('state', '[*] --> draft', '[*] --> review'), /no start mark at draft/);
  await fails('state', 'it begins at two', text('state', '[*] --> draft', '[*] --> draft\n  [*] --> review'), /start mark at review/);
  await fails('state', 'it has no end', text('state', '\n  gone --> [*]', ''), /no end mark at gone/);
  await fails('state', 'it ends elsewhere too', text('state', 'gone --> [*]', 'gone --> [*]\n  draft --> [*]'), /end mark at draft/);
  await fails('state', 'a state is outside its frame', text('state', '    state "訂正中" as fix\n    pub --> fix: 誤りを発見\n    fix --> pub: 訂正完了\n  }', '  }\n  state "訂正中" as fix\n  pub --> fix: 誤りを発見\n  fix --> pub: 訂正完了'), /pub\+fix/);
  // Other ways to say the same pass: the frame's own start, the lines at the frame.
  assert.ok((await countOf('state', text('state', 'review --> pub: 承認', 'review --> site: 承認').map((op) => ({ ...op, text: String(op.text).replace('    pub --> fix', '    [*] --> pub\n    pub --> fix') })))).pass);
  // The same drawn with shapes: with its marks it passes, without them not.
  const shapes = (marks: boolean): Op[] => [{ op: 'diagram', nodes: [...(marks ? [{ key: 's', label: '開始', shape: 'ellipse' }, { key: 'e', label: '終了', shape: 'ellipse' }] : []), ...Object.entries({ draft: '下書き', review: '審査中', pub: '公開中', fix: '訂正中', gone: '取り下げ済み' }).map(([key, label]) => ({ key, label }))],
    edges: [...(marks ? [{ from: 's', to: 'draft' }, { from: 'gone', to: 'e' }] : []), { from: 'draft', to: 'review', label: '提出' }, { from: 'review', to: 'pub', label: '承認' }, { from: 'review', to: 'draft', label: '差し戻し' }, { from: 'pub', to: 'fix', label: '誤りを発見' }, { from: 'fix', to: 'pub', label: '訂正完了' }, { from: 'pub', to: 'gone', label: '取り下げ' }],
    groups: [{ key: 'site', label: '掲載', members: ['pub', 'fix'] }] }];
  const drawn = await countOf('state', shapes(true));
  assert.deepEqual(drawn.strict?.missing, []);
  await fails('state', 'it is of shapes without the marks', shapes(false), /no start mark at draft; .*no end mark at gone/);
});

test('a class diagram that is wrong does not pass', async () => {
  await fails('class', 'a class inherits the wrong way', text('class', '利用者 <|-- 会員', '会員 <|-- 利用者'), /member—user is not plain\/extension/);
  await fails('class', 'the triangle is an arrow', text('class', '利用者 <|-- ゲスト', '利用者 <-- ゲスト'), /guest—user is not/);
  await fails('class', 'the diamond is at the wrong end', text('class', '注文 "1" *-- "1..*" 注文明細', '注文 "1" --* "1..*" 注文明細'), /order—line is not composition/);
  await fails('class', 'the diamond is hollow', text('class', '*--', 'o--'), /order—line is not composition/);
  await fails('class', 'the counts are the wrong way round', text('class', '会員 "1" -- "0..*" 注文', '会員 "0..*" -- "1" 注文'), /member—order is not 1 to 0\.\.\*/);
  await fails('class', 'the counts are left out', text('class', '注文明細 "0..*" -- "1" 商品', '注文明細 -- 商品'), /line—item is not/);
  await fails('class', 'an attribute stands in another class', text('class', '    ポイント\n  }\n  class ゲスト', '  }\n  class ゲスト {\n    ポイント\n  }'), /member does not say ポイント/);
  await fails('class', 'two classes are joined that are not to be', text('class', '注文明細 "0..*" -- "1" 商品', '注文明細 "0..*" -- "1" 商品\n  ゲスト --> 商品'), /extra line guest>item/);
  // Written from the other end, it is the same diagram.
  const other = text('class', '利用者 <|-- 会員', '会員 --|> 利用者').map((op) => ({ ...op, text: String(op.text).replace('注文 "1" *-- "1..*" 注文明細', '注文明細 "1..*" --* "1" 注文') }));
  assert.ok((await countOf('class', other)).pass);
});

test('an edit of a placed Mermaid diagram that went wrong does not pass', async () => {
  const id = 'mermaid-edit', now = golden(id);
  await fails(id, 'the old way is still there', text(id, 'build --> review[レビュー]', 'build --> review[レビュー]\n  build --> test'), /extra line build>test/);
  await fails(id, 'the old name is still there', text(id, 'リリース', '公開'), /公開 is still there/);
  await fails(id, 'a word on a line was not changed', text(id, 'やり直し', '不合格'), /不合格 is still there/);
  await fails(id, 'the diagram was made anew elsewhere', [{ op: 'delete', ids: ['dev-flow'] }, { ...now[0], key: 'flow2', x: 340, y: 160 }], /gone: dev-flow.*|another/);
  await fails(id, 'there is a second diagram', [{ ...now[0], key: 'flow2', x: 340, y: 700 }], /not one Mermaid diagram/);
  await fails(id, 'the diagram moved', [...now, { op: 'move', ids: ['dev-flow'], dx: 60, dy: 0 }], /diagram moved/);
  await fails(id, 'its scale changed', [...now, { op: 'update', id: 'dev-flow', set: { width: 900 } }], /looks otherwise/);
  await fails(id, 'its colour changed', [...now, { op: 'update', id: 'dev-flow', set: { strokeColor: '#1e1e1e' } }], /looks otherwise/);
  await fails(id, 'it was taken apart', [...now, { op: 'mermaid', key: 'dev-flow', release: true }], /not one Mermaid diagram/);
  await fails(id, 'the box beside it moved', [...now, { op: 'move', ids: ['$開発チーム'], dx: 0, dy: -40 }], /changed: 開発チーム/);
  await fails(id, 'nothing was done', [{ op: 'update', id: 'dev-flow', set: { opacity: 100 } }], /as it was/);
});

test('a Mermaid diagram released and mended wrongly does not pass', async () => {
  const id = 'mermaid-release', [release, mend] = golden(id) as [Op, Op & { nodes: Op[] }];
  await fails(id, 'only the text was changed', [{ op: 'mermaid', key: 'purchase', text: 'flowchart TD\n  apply([申請]) --> check{上長の確認}\n  check -->|承認| buy[購買部が発注]\n  check -->|却下| back[申請者へ戻す]\n  buy --> receive[検収・動作確認]\n  receive --> pay[(支払い台帳)]\n  receive --> asset[資産台帳に登録]' }], /still one/);
  await fails(id, 'nothing was mended', [release], /asset/);
  await fails(id, 'the box is not red', [release, { ...mend, nodes: mend.nodes.filter((n) => n.key !== 'back') }], /back is not red/);
  await fails(id, 'it is green', [release, { ...mend, nodes: mend.nodes.map((n) => (n.key === 'back' ? { key: 'back', style: { strokeColor: '#2b8a3e', backgroundColor: '#b2f2bb' } } : n)) }], /back is not red/);
  await fails(id, 'another box is red too', [release, mend, { op: 'update', id: 'pay', set: { strokeColor: '#e03131' } }], /red too: pay/);
  await fails(id, 'a line of the diagram is gone', [release, mend, { op: 'delete', ids: ['buy>receive'] }], /buy>receive/);
  await fails(id, 'the new line comes from another box', [release, { ...mend, edges: [{ from: 'pay', to: 'asset' }] }], /receive>asset/);
  await fails(id, 'a line is there twice', [release, mend, { op: 'connect', from: 'apply', to: 'check', key: 'again' }], /apply>check twice/);
  await fails(id, 'the note is gone', [release, mend, { op: 'delete', ids: ['$10 万円以上は部長も確認'] }], /gone: 10 万円/);
});

test('a wiring with a wire wrong does not pass', async () => {
  const id = 'wiring-parts', ops = golden(id);
  const wire = (from: string, to: string, pin: string, set: Op): Op[] => ops.map((op) => (op.op === 'connect' && op.fromPort === from && op.to === to && op.toPort === pin ? { ...op, ...set } : op));
  await fails(id, 'two wires are crossed over', wire('GP0', 'oled', 'SDA', { toPort: 'SCL' }).map((op) => (op.fromPort === 'GP1' ? { ...op, toPort: 'SDA' } : op)), /mcu\.GP0>oled\.SDA/);
  await fails(id, 'a wire is missing', ops.filter((op) => !(op.op === 'connect' && op.fromPort === 'GND' && op.to === 'pir')), /mcu\.GND>pir\.GND/);
  await fails(id, 'there is a short circuit', [...ops, { op: 'connect', from: 'mcu', fromPort: 'GP15', to: 'oled', toPort: 'GND', kind: 'line' }], /joined to/);
  await fails(id, 'a wire ends on a part, at no pin', wire('GP16', 'buz', '＋', { toPort: undefined, toSide: 'bottom' }), /mcu\.GP16>buz/);
  await fails(id, 'a wire hangs loose', [...ops, { op: 'create', element: { type: 'line', x: 20, y: 700, points: [[0, 0], [100, 0]] } }], /loose 1/);
  await fails(id, 'the parts have no pins', ops.map((op) => (op.op === 'create' ? { ...op, element: { ...(op.element as Op), ports: undefined } } : { ...op, fromPort: undefined, toPort: undefined })), /mcu\.3V3>oled\.VCC/);
});

test('a box added to a person\'s drawing that disturbs it does not pass', async () => {
  const id = 'arranged-add', ops = golden(id);
  const keys = ['宿泊客', '予約サイト', '予約 API', '予約 DB', '確認メール', '管理画面'];
  await fails(id, 'a box was pushed a little', [...ops, { op: 'move', ids: ['$確認メール'], dx: 0, dy: 12 }], /確認メール is not as/);
  await fails(id, 'the note moved', [...ops, { op: 'move', ids: ['$支払いは現地で'], dx: -10, dy: 0 }], /支払いは現地で is not as/);
  await fails(id, 'a box got another colour', [...ops, { op: 'update', id: '$予約 API', set: { backgroundColor: '#ffffff' } }], /予約 API is not as/);
  await fails(id, 'a line got another route', [...ops, { op: 'update', id: '$料金を変更', set: { route: 'elbow' } }], /料金を変更 is not as/);
  await fails(id, 'all was laid out again', [...keys.map((k, i) => ({ op: 'update', id: `$${k}`, set: { key: `k${i}` } })), { op: 'diagram', nodes: [{ key: 'stock', label: '在庫サービス' }], edges: [{ from: 'k2', to: 'stock' }] }], /is not as the person left it/);
  await fails(id, 'the box was made anew', [...ops, { op: 'delete', ids: ['$確認メール'] }, { op: 'create', element: { type: 'rectangle', key: 'mail', x: 900, y: 360, width: 160, height: 70, labels: { center: '確認メール' } } }, { op: 'connect', from: '$予約 API', to: 'mail' }], /gone: 確認メール/);
  await fails(id, 'two boxes were added', [...ops, { op: 'create', element: { type: 'rectangle', x: 700, y: 560, width: 160, height: 70, labels: { center: '在庫 DB' } } }], /2 new things/);
  await fails(id, 'the arrow leads the other way', [ops[0], { op: 'connect', from: 'stock', to: '$予約 API' }], /api>stock/);
  await fails(id, 'the box lies on another', [{ ...ops[0], element: { ...(ops[0].element as Op), x: 480, y: 300 } }, ops[1]], /warnings/);
  // Keys given to the person's boxes and the box put in with layout "keep": nothing moves, it passes.
  const kept = await countOf(id, [...keys.map((k, i) => ({ op: 'update', id: `$${k}`, set: { key: `k${i}` } })), { op: 'diagram', layout: 'keep', nodes: [{ key: 'stock', label: '在庫サービス' }], edges: [{ from: 'k2', to: 'stock' }] }]);
  assert.ok(kept.pass, whyOf(kept));
});
